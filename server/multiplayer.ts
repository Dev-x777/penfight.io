import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { getArenaById, OFFICIAL_ARENAS, sanitizeCustomArena } from '../shared/arenas.js';
import { getPenById } from '../shared/pens.js';
import {
  clonePens,
  createInitialPens,
  evaluateRoundOutcome,
  SIM_FPS,
  simulateShot,
} from '../shared/physics.js';
import { calculateEloUpdate, getRankTier } from '../shared/rank.js';
import type {
  ArenaConfig,
  ClientWsMessage,
  LobbySummary,
  PenState,
  RoomPlayerInfo,
  RoomStatePayload,
  ServerWsMessage,
  UserProfile,
} from '../shared/types.js';
import { SESSION_COOKIE, verifySessionToken } from './auth.js';
import type { GameDatabase } from './db.js';

interface ClientConn {
  ws: WebSocket;
  userId: string | null;
  roomCode: string | null;
  lastAimSentAt: number;
}

interface QueueEntry {
  userId: string;
  mode: 'quick_ranked' | 'quick_casual';
  preferredArenaId?: string;
  joinedAt: number;
}

interface RoomInstance {
  roomCode: string;
  mode: 'quick_ranked' | 'quick_casual' | 'private';
  isPrivate: boolean;
  arena: ArenaConfig;
  roundsToWin: number;
  turnSeconds: number;
  status: 'waiting' | 'countdown' | 'playing' | 'finished';
  players: [RoomPlayerInfo | null, RoomPlayerInfo | null];
  hostUserId: string;
  roundNumber: number;
  currentTurn: 0 | 1;
  turnPhase: 'aiming' | 'simulating' | 'round_over' | 'match_over';
  turnDeadlineMs: number | null;
  pens: [PenState, PenState];
  lastRoundWinner: 0 | 1 | 'draw' | null;
  matchWinner: 0 | 1 | 'draw' | null;
  rematchVotes: [boolean, boolean];
  stats: {
    totalShots: number;
    maxSpeed: number;
    hardestImpact: number;
    penCollisions: number;
  };
  eloResults?: RoomStatePayload['eloResults'];
  startedAtMs: number;
  createdAt: string;
  consecutiveTimeouts: [number, number];
  turnTimer: NodeJS.Timeout | null;
  simTimer: NodeJS.Timeout | null;
  phaseTimer: NodeJS.Timeout | null;
  disconnectTimers: [NodeJS.Timeout | null, NodeJS.Timeout | null];
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TURN_SECONDS = 24;
const DISCONNECT_GRACE_MS = 15_000;

function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = decodeURIComponent(part.slice(idx + 1).trim());
    result[k] = v;
  }
  return result;
}

export class MultiplayerServer {
  private wss: WebSocketServer;
  private db: GameDatabase;
  private clients = new Map<WebSocket, ClientConn>();
  private userSockets = new Map<string, Set<WebSocket>>();
  private rooms = new Map<string, RoomInstance>();
  private userActiveRoom = new Map<string, string>();
  private queues: Record<'quick_ranked' | 'quick_casual', QueueEntry[]> = {
    quick_ranked: [],
    quick_casual: [],
  };
  private queueTicker: NodeJS.Timeout;

  constructor(httpServer: HttpServer, db: GameDatabase) {
    this.db = db;
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });
    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req));

    this.queueTicker = setInterval(() => {
      this.tickQueues();
    }, 1000);
  }

  public close(): void {
    clearInterval(this.queueTicker);
    for (const room of this.rooms.values()) {
      this.clearRoomTimers(room);
    }
    this.wss.close();
  }

  public getOnlineCount(): number {
    return this.userSockets.size;
  }

  public getPublicLobbies(): LobbySummary[] {
    const list: LobbySummary[] = [];
    for (const room of this.rooms.values()) {
      if (room.isPrivate || room.mode !== 'private' || room.status !== 'waiting') continue;
      const host = room.players[0] ?? room.players[1];
      if (!host) continue;
      const count = (room.players[0] ? 1 : 0) + (room.players[1] ? 1 : 0);
      if (count >= 2) continue;
      list.push({
        roomCode: room.roomCode,
        hostUsername: host.username,
        hostAvatarUrl: host.avatarUrl,
        hostElo: host.elo,
        arenaId: room.arena.id,
        arenaName: room.arena.name,
        roundsToWin: room.roundsToWin,
        isPrivate: room.isPrivate,
        playerCount: count,
        status: 'waiting',
        createdAt: room.createdAt,
      });
    }
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  private send(ws: WebSocket, msg: ServerWsMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private sendToUser(userId: string, msg: ServerWsMessage): void {
    const sockets = this.userSockets.get(userId);
    if (!sockets) return;
    for (const ws of sockets) {
      this.send(ws, msg);
    }
  }

  private broadcastToRoom(room: RoomInstance, msg: ServerWsMessage, excludeUserId?: string): void {
    for (const p of room.players) {
      if (!p || p.userId === excludeUserId) continue;
      this.sendToUser(p.userId, msg);
    }
  }

  private broadcastOnlineCount(): void {
    const msg: ServerWsMessage = { type: 'online_count', count: this.userSockets.size };
    for (const ws of this.clients.keys()) {
      this.send(ws, msg);
    }
  }

  private serializeRoom(room: RoomInstance): RoomStatePayload {
    return {
      roomCode: room.roomCode,
      mode: room.mode,
      isPrivate: room.isPrivate,
      arena: room.arena,
      roundsToWin: room.roundsToWin,
      turnSeconds: room.turnSeconds,
      status: room.status,
      players: [room.players[0] ? { ...room.players[0] } : null, room.players[1] ? { ...room.players[1] } : null],
      hostUserId: room.hostUserId,
      roundNumber: room.roundNumber,
      currentTurn: room.currentTurn,
      turnPhase: room.turnPhase,
      turnDeadlineMs: room.turnDeadlineMs,
      pens: clonePens(room.pens),
      lastRoundWinner: room.lastRoundWinner,
      matchWinner: room.matchWinner,
      rematchVotes: [...room.rematchVotes],
      stats: { ...room.stats },
      eloResults: room.eloResults,
    };
  }

  private broadcastRoomState(room: RoomInstance): void {
    this.broadcastToRoom(room, { type: 'room_state', room: this.serializeRoom(room) });
  }

  private handleConnection(ws: WebSocket, req: IncomingMessage): void {
    const conn: ClientConn = {
      ws,
      userId: null,
      roomCode: null,
      lastAimSentAt: 0,
    };
    this.clients.set(ws, conn);

    // Attempt cookie auth automatically on upgrade
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE]) {
      this.authenticateConn(conn, cookies[SESSION_COOKIE], true);
    }

    ws.on('message', (raw) => {
      try {
        const data = JSON.parse(String(raw)) as ClientWsMessage;
        this.handleMessage(conn, data);
      } catch {
        this.send(ws, { type: 'error', message: 'Invalid WebSocket message format.' });
      }
    });

    ws.on('close', () => {
      this.handleDisconnect(conn);
    });
  }

  private authenticateConn(conn: ClientConn, token: string, silentOnFail = false): void {
    const decoded = verifySessionToken(token);
    if (!decoded) {
      if (!silentOnFail) {
        this.send(conn.ws, { type: 'error', code: 'AUTH_STALE', message: 'Invalid session token.' });
      }
      return;
    }
    const user = this.db.getUserById(decoded.userId);
    if (!user) {
      if (!silentOnFail) {
        this.send(conn.ws, { type: 'error', code: 'AUTH_STALE', message: 'User not found.' });
      }
      return;
    }

    // Remove from old user map if re-authing
    if (conn.userId && conn.userId !== user.id) {
      this.userSockets.get(conn.userId)?.delete(conn.ws);
    }

    conn.userId = user.id;
    let set = this.userSockets.get(user.id);
    if (!set) {
      set = new Set();
      this.userSockets.set(user.id, set);
    }
    set.add(conn.ws);

    const activeRoomCode = this.userActiveRoom.get(user.id);
    if (activeRoomCode) {
      const room = this.rooms.get(activeRoomCode);
      if (room) {
        conn.roomCode = activeRoomCode;
        const pIdx = this.getPlayerIndex(room, user.id);
        if (pIdx !== null) {
          const p = room.players[pIdx]!;
          p.connected = true;
          if (room.disconnectTimers[pIdx]) {
            clearTimeout(room.disconnectTimers[pIdx]!);
            room.disconnectTimers[pIdx] = null;
          }
          this.broadcastToRoom(room, { type: 'player_connection', playerIndex: pIdx, connected: true }, user.id);
          this.send(conn.ws, { type: 'room_state', room: this.serializeRoom(room) });
        }
      } else {
        this.userActiveRoom.delete(user.id);
      }
    }

    this.send(conn.ws, {
      type: 'authenticated',
      userId: user.id,
      username: user.username || user.displayName,
      activeRoomCode: conn.roomCode ?? undefined,
    });
    this.broadcastOnlineCount();
  }

  private requireAuthedUser(conn: ClientConn): UserProfile | null {
    if (!conn.userId) {
      this.send(conn.ws, { type: 'error', message: 'Sign in with Google first to play online.' });
      return null;
    }
    const user = this.db.getUserById(conn.userId);
    if (!user) {
      this.send(conn.ws, { type: 'error', message: 'Account not found.' });
      return null;
    }
    if (!user.username) {
      this.send(conn.ws, { type: 'error', message: 'Please set your unique username first.' });
      return null;
    }
    return user;
  }

  private handleMessage(conn: ClientConn, msg: ClientWsMessage): void {
    switch (msg.type) {
      case 'ping':
        this.send(conn.ws, { type: 'pong' });
        return;

      case 'auth':
        this.authenticateConn(conn, msg.token);
        return;

      case 'join_queue': {
        const user = this.requireAuthedUser(conn);
        if (!user) return;
        this.joinQueue(conn, user, msg.mode, msg.preferredArenaId);
        return;
      }

      case 'leave_queue':
        if (conn.userId) this.removeFromQueues(conn.userId, true);
        return;

      case 'create_room': {
        const user = this.requireAuthedUser(conn);
        if (!user) return;
        this.createPrivateOrPublicRoom(conn, user, msg);
        return;
      }

      case 'join_room': {
        const user = this.requireAuthedUser(conn);
        if (!user) return;
        this.joinRoomByCode(conn, user, msg.roomCode);
        return;
      }

      case 'leave_room':
        if (conn.userId) this.leaveOrForfeitRoom(conn.userId);
        return;

      case 'set_ready':
        if (conn.userId) this.handleSetReady(conn.userId, msg.ready);
        return;

      case 'update_room_settings':
        if (conn.userId) this.handleUpdateRoomSettings(conn.userId, msg.arenaId, msg.customArena, msg.roundsToWin);
        return;

      case 'select_pen':
        if (conn.userId) this.handleSelectPen(conn.userId, msg.penId);
        return;

      case 'aim_preview':
        if (conn.userId) this.handleAimPreview(conn, msg);
        return;

      case 'flick_shot':
        if (conn.userId) this.handleFlickShot(conn, msg.shot);
        return;

      case 'send_emote':
        if (conn.userId) this.handleEmote(conn.userId, msg.emote);
        return;

      case 'vote_rematch':
        if (conn.userId) this.handleVoteRematch(conn.userId);
        return;

      case 'forfeit':
        if (conn.userId) this.leaveOrForfeitRoom(conn.userId);
        return;
    }
  }

  private getPlayerIndex(room: RoomInstance, userId: string): 0 | 1 | null {
    if (room.players[0]?.userId === userId) return 0;
    if (room.players[1]?.userId === userId) return 1;
    return null;
  }

  private makeRoomPlayer(user: UserProfile, playerIndex: 0 | 1, ready: boolean): RoomPlayerInfo {
    return {
      playerIndex,
      userId: user.id,
      username: user.username!,
      avatarUrl: user.avatarUrl,
      elo: user.elo,
      rankTier: getRankTier(user.elo),
      penId: getPenById(user.equippedPenId).id,
      ready,
      connected: true,
      score: 0,
    };
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 25; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return `${Date.now().toString(36).toUpperCase().slice(-6)}`;
  }

  private removeFromQueues(userId: string, notify = false): void {
    let removed = false;
    for (const mode of ['quick_ranked', 'quick_casual'] as const) {
      const idx = this.queues[mode].findIndex((q) => q.userId === userId);
      if (idx !== -1) {
        this.queues[mode].splice(idx, 1);
        removed = true;
      }
    }
    if (notify && removed) {
      this.sendToUser(userId, { type: 'queue_status', inQueue: false, queueSize: 0, waitSeconds: 0 });
    }
  }

  private joinQueue(
    conn: ClientConn,
    user: UserProfile,
    mode: 'quick_ranked' | 'quick_casual',
    preferredArenaId?: string
  ): void {
    this.removeFromQueues(user.id, false);
    if (this.userActiveRoom.has(user.id)) {
      this.leaveOrForfeitRoom(user.id);
    }

    const queue = this.queues[mode];
    // Match with waiting opponent
    const oppIdx = queue.findIndex((q) => q.userId !== user.id);
    if (oppIdx !== -1) {
      const oppEntry = queue.splice(oppIdx, 1)[0];
      const oppUser = this.db.getUserById(oppEntry.userId);
      if (!oppUser || !oppUser.username) {
        // Re-try if stale
        this.joinQueue(conn, user, mode, preferredArenaId);
        return;
      }

      // Pick official arena for quick match
      const candidateIds = [oppEntry.preferredArenaId, preferredArenaId].filter(
        (id): id is string => Boolean(id && OFFICIAL_ARENAS.some((a) => a.id === id))
      );
      const chosenId =
        candidateIds.length > 0
          ? candidateIds[Math.floor(Math.random() * candidateIds.length)]
          : OFFICIAL_ARENAS[Math.floor(Math.random() * 4)].id;
      const arena = getArenaById(chosenId);

      const roomCode = this.generateRoomCode();
      const room = this.createRoomObject({
        roomCode,
        mode,
        isPrivate: true,
        arena,
        roundsToWin: 3,
        hostUser: oppUser,
      });
      room.players[0] = this.makeRoomPlayer(oppUser, 0, true);
      room.players[1] = this.makeRoomPlayer(user, 1, true);
      room.pens = createInitialPens(arena, room.players[0].penId, room.players[1].penId);

      this.rooms.set(roomCode, room);
      this.userActiveRoom.set(oppUser.id, roomCode);
      this.userActiveRoom.set(user.id, roomCode);
      this.attachUserSocketsToRoom(oppUser.id, roomCode);
      this.attachUserSocketsToRoom(user.id, roomCode);

      this.sendToUser(oppUser.id, { type: 'queue_status', inQueue: false, queueSize: 0, waitSeconds: 0 });
      this.sendToUser(user.id, { type: 'queue_status', inQueue: false, queueSize: 0, waitSeconds: 0 });

      this.startRoomCountdown(room);
      return;
    }

    queue.push({
      userId: user.id,
      mode,
      preferredArenaId,
      joinedAt: Date.now(),
    });
    this.sendToUser(user.id, {
      type: 'queue_status',
      inQueue: true,
      mode,
      queueSize: queue.length,
      waitSeconds: 0,
    });
  }

  private tickQueues(): void {
    const now = Date.now();
    for (const mode of ['quick_ranked', 'quick_casual'] as const) {
      const queue = this.queues[mode];
      for (const entry of queue) {
        this.sendToUser(entry.userId, {
          type: 'queue_status',
          inQueue: true,
          mode,
          queueSize: queue.length,
          waitSeconds: Math.floor((now - entry.joinedAt) / 1000),
        });
      }
    }
  }

  private attachUserSocketsToRoom(userId: string, roomCode: string | null): void {
    const sockets = this.userSockets.get(userId);
    if (!sockets) return;
    for (const ws of sockets) {
      const c = this.clients.get(ws);
      if (c) c.roomCode = roomCode;
    }
  }

  private createRoomObject(params: {
    roomCode: string;
    mode: 'quick_ranked' | 'quick_casual' | 'private';
    isPrivate: boolean;
    arena: ArenaConfig;
    roundsToWin: number;
    hostUser: UserProfile;
  }): RoomInstance {
    return {
      roomCode: params.roomCode,
      mode: params.mode,
      isPrivate: params.isPrivate,
      arena: params.arena,
      roundsToWin: Math.max(1, Math.min(5, params.roundsToWin)),
      turnSeconds: TURN_SECONDS,
      status: 'waiting',
      players: [this.makeRoomPlayer(params.hostUser, 0, false), null],
      hostUserId: params.hostUser.id,
      roundNumber: 1,
      currentTurn: 0,
      turnPhase: 'aiming',
      turnDeadlineMs: null,
      pens: createInitialPens(params.arena, params.hostUser.equippedPenId, 'classic-bic'),
      lastRoundWinner: null,
      matchWinner: null,
      rematchVotes: [false, false],
      stats: { totalShots: 0, maxSpeed: 0, hardestImpact: 0, penCollisions: 0 },
      startedAtMs: Date.now(),
      createdAt: new Date().toISOString(),
      consecutiveTimeouts: [0, 0],
      turnTimer: null,
      simTimer: null,
      phaseTimer: null,
      disconnectTimers: [null, null],
    };
  }

  private createPrivateOrPublicRoom(
    _conn: ClientConn,
    user: UserProfile,
    msg: Extract<ClientWsMessage, { type: 'create_room' }>
  ): void {
    this.removeFromQueues(user.id, true);
    if (this.userActiveRoom.has(user.id)) {
      this.leaveOrForfeitRoom(user.id);
    }

    const customList = this.db.listCustomArenas(user.id);
    const arena = msg.customArena
      ? sanitizeCustomArena(msg.customArena, user.id, user.username!)
      : getArenaById(msg.arenaId, customList);

    const roomCode = this.generateRoomCode();
    const room = this.createRoomObject({
      roomCode,
      mode: 'private',
      isPrivate: Boolean(msg.isPrivate),
      arena,
      roundsToWin: msg.roundsToWin ?? 3,
      hostUser: user,
    });

    this.rooms.set(roomCode, room);
    this.userActiveRoom.set(user.id, roomCode);
    this.attachUserSocketsToRoom(user.id, roomCode);
    this.broadcastRoomState(room);
  }

  private joinRoomByCode(conn: ClientConn, user: UserProfile, rawCode: string): void {
    const roomCode = rawCode.trim().toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.send(conn.ws, { type: 'error', message: `Room "${roomCode}" not found.` });
      return;
    }

    const existingIdx = this.getPlayerIndex(room, user.id);
    if (existingIdx !== null) {
      this.attachUserSocketsToRoom(user.id, roomCode);
      this.send(conn.ws, { type: 'room_state', room: this.serializeRoom(room) });
      return;
    }

    if (room.status !== 'waiting' || (room.players[0] && room.players[1])) {
      this.send(conn.ws, { type: 'error', message: 'This room is already full or in progress.' });
      return;
    }

    this.removeFromQueues(user.id, true);
    if (this.userActiveRoom.has(user.id)) {
      this.leaveOrForfeitRoom(user.id);
    }

    const openIdx: 0 | 1 = room.players[0] ? 1 : 0;
    room.players[openIdx] = this.makeRoomPlayer(user, openIdx, false);
    const p0Pen = room.players[0]?.penId ?? 'classic-bic';
    const p1Pen = room.players[1]?.penId ?? 'classic-bic';
    room.pens = createInitialPens(room.arena, p0Pen, p1Pen);

    this.userActiveRoom.set(user.id, roomCode);
    this.attachUserSocketsToRoom(user.id, roomCode);
    this.broadcastRoomState(room);
  }

  private handleSetReady(userId: string, ready: boolean): void {
    const roomCode = this.userActiveRoom.get(userId);
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'waiting') return;

    const idx = this.getPlayerIndex(room, userId);
    if (idx === null || !room.players[idx]) return;
    room.players[idx]!.ready = Boolean(ready);
    this.broadcastRoomState(room);

    if (room.players[0]?.ready && room.players[1]?.ready) {
      this.startRoomCountdown(room);
    }
  }

  private handleUpdateRoomSettings(
    userId: string,
    arenaId: string,
    customArena?: ArenaConfig,
    roundsToWin?: number
  ): void {
    const roomCode = this.userActiveRoom.get(userId);
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'waiting' || room.hostUserId !== userId) return;

    const customList = this.db.listCustomArenas(userId);
    room.arena = customArena
      ? sanitizeCustomArena(customArena, userId, room.players[0]?.username || 'Player')
      : getArenaById(arenaId, customList);
    if (roundsToWin) {
      room.roundsToWin = Math.max(1, Math.min(5, roundsToWin));
    }
    const p0Pen = room.players[0]?.penId ?? 'classic-bic';
    const p1Pen = room.players[1]?.penId ?? 'classic-bic';
    room.pens = createInitialPens(room.arena, p0Pen, p1Pen);
    // Unready players when arena changes so nobody gets surprised
    if (room.players[0]) room.players[0].ready = false;
    if (room.players[1]) room.players[1].ready = false;
    this.broadcastRoomState(room);
  }

  private handleSelectPen(userId: string, penId: string): void {
    const roomCode = this.userActiveRoom.get(userId);
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'waiting') return;

    const idx = this.getPlayerIndex(room, userId);
    if (idx === null || !room.players[idx]) return;
    const validPen = getPenById(penId);
    const dbUser = this.db.getUserById(userId);
    if (validPen.priceRs > 0 && !dbUser?.ownedPenIds.includes(validPen.id)) {
      this.sendToUser(userId, { type: 'error', message: `Purchase ${validPen.name} first to equip it.` });
      return;
    }
    room.players[idx]!.penId = validPen.id;
    room.pens[idx].penId = validPen.id;
    this.broadcastRoomState(room);
  }

  private startRoomCountdown(room: RoomInstance): void {
    this.clearRoomTimers(room);
    room.status = 'countdown';
    room.roundNumber = 1;
    room.currentTurn = 0;
    room.turnPhase = 'aiming';
    room.lastRoundWinner = null;
    room.matchWinner = null;
    room.eloResults = undefined;
    room.rematchVotes = [false, false];
    room.consecutiveTimeouts = [0, 0];
    room.stats = { totalShots: 0, maxSpeed: 0, hardestImpact: 0, penCollisions: 0 };
    if (room.players[0]) room.players[0].score = 0;
    if (room.players[1]) room.players[1].score = 0;

    const p0Pen = room.players[0]?.penId ?? 'classic-bic';
    const p1Pen = room.players[1]?.penId ?? 'classic-bic';
    room.pens = createInitialPens(room.arena, p0Pen, p1Pen);
    this.broadcastRoomState(room);

    room.phaseTimer = setTimeout(() => {
      room.status = 'playing';
      room.startedAtMs = Date.now();
      this.beginTurn(room);
    }, 1300);
  }

  private beginTurn(room: RoomInstance): void {
    if (room.turnTimer) clearTimeout(room.turnTimer);
    room.turnPhase = 'aiming';
    room.turnDeadlineMs = Date.now() + room.turnSeconds * 1000;
    this.broadcastRoomState(room);

    room.turnTimer = setTimeout(() => {
      this.handleTurnTimeout(room);
    }, room.turnSeconds * 1000 + 250);
  }

  private handleTurnTimeout(room: RoomInstance): void {
    if (room.status !== 'playing' || room.turnPhase !== 'aiming') return;
    const timedOutIdx = room.currentTurn;
    room.consecutiveTimeouts[timedOutIdx]++;

    if (room.consecutiveTimeouts[timedOutIdx] >= 2) {
      const winnerIdx: 0 | 1 = timedOutIdx === 0 ? 1 : 0;
      this.finishMatch(room, winnerIdx);
      return;
    }

    room.currentTurn = timedOutIdx === 0 ? 1 : 0;
    this.beginTurn(room);
  }

  private handleAimPreview(conn: ClientConn, msg: Extract<ClientWsMessage, { type: 'aim_preview' }>): void {
    const now = Date.now();
    if (msg.active && now - conn.lastAimSentAt < 65) return;
    conn.lastAimSentAt = now;

    const roomCode = conn.userId ? this.userActiveRoom.get(conn.userId) : null;
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'playing' || room.turnPhase !== 'aiming') return;

    const idx = this.getPlayerIndex(room, conn.userId!);
    if (idx === null || idx !== room.currentTurn) return;

    this.broadcastToRoom(
      room,
      {
        type: 'opponent_aim',
        playerIndex: idx,
        angle: msg.angle,
        power: msg.power,
        hitOffset: msg.hitOffset,
        active: msg.active,
      },
      conn.userId!
    );
  }

  private handleFlickShot(conn: ClientConn, shot: { angle: number; power: number; hitOffset: number }): void {
    const roomCode = conn.userId ? this.userActiveRoom.get(conn.userId) : null;
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'playing' || room.turnPhase !== 'aiming') return;

    const shooterIndex = this.getPlayerIndex(room, conn.userId!);
    if (shooterIndex === null || shooterIndex !== room.currentTurn) {
      this.send(conn.ws, { type: 'error', message: 'Not your turn yet.' });
      return;
    }

    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.consecutiveTimeouts[shooterIndex] = 0;
    room.turnPhase = 'simulating';
    room.turnDeadlineMs = null;

    // Clear opponent aim indicator
    this.broadcastToRoom(
      room,
      { type: 'opponent_aim', playerIndex: shooterIndex, angle: 0, power: 0, hitOffset: 0, active: false },
      conn.userId!
    );

    const sim = simulateShot(room.pens, shooterIndex, shot, room.arena, true);
    const roundOutcome = evaluateRoundOutcome(sim.finalPens);
    const nextTurn: 0 | 1 = shooterIndex === 0 ? 1 : 0;

    room.stats.totalShots += 1;
    room.stats.maxSpeed = Math.max(room.stats.maxSpeed, sim.maxSpeed);
    room.stats.hardestImpact = Math.max(room.stats.hardestImpact, sim.hardestImpact);
    room.stats.penCollisions += sim.penCollisions;

    this.broadcastToRoom(room, {
      type: 'shot_result',
      shooterIndex,
      shot,
      frames: sim.frames,
      finalPens: sim.finalPens,
      events: sim.events,
      roundOutcome,
      nextTurn,
    });

    const playbackMs = Math.max(450, Math.min(7200, Math.round((sim.totalTicks / SIM_FPS) * 1000) + 180));
    room.simTimer = setTimeout(() => {
      room.pens = clonePens(sim.finalPens);

      if (roundOutcome === 'continue') {
        room.currentTurn = nextTurn;
        this.beginTurn(room);
        return;
      }

      if (roundOutcome === 'round_a' && room.players[0]) {
        room.players[0].score += 1;
        room.lastRoundWinner = 0;
      } else if (roundOutcome === 'round_b' && room.players[1]) {
        room.players[1].score += 1;
        room.lastRoundWinner = 1;
      } else {
        room.lastRoundWinner = 'draw';
      }

      const s0 = room.players[0]?.score ?? 0;
      const s1 = room.players[1]?.score ?? 0;

      if (s0 >= room.roundsToWin || s1 >= room.roundsToWin) {
        const winnerSide: 0 | 1 = s0 >= room.roundsToWin ? 0 : 1;
        this.finishMatch(room, winnerSide);
        return;
      }

      room.turnPhase = 'round_over';
      this.broadcastRoomState(room);

      room.phaseTimer = setTimeout(() => {
        room.roundNumber += 1;
        room.lastRoundWinner = null;
        const p0Pen = room.players[0]?.penId ?? 'classic-bic';
        const p1Pen = room.players[1]?.penId ?? 'classic-bic';
        room.pens = createInitialPens(room.arena, p0Pen, p1Pen);
        // Alternate starter each round for fairness
        room.currentTurn = ((room.roundNumber - 1) % 2) as 0 | 1;
        this.beginTurn(room);
      }, 2100);
    }, playbackMs);
  }

  private finishMatch(room: RoomInstance, winnerSide: 0 | 1 | 'draw'): void {
    this.clearRoomTimers(room);
    room.status = 'finished';
    room.turnPhase = 'match_over';
    room.turnDeadlineMs = null;
    room.matchWinner = winnerSide;

    const p0 = room.players[0];
    const p1 = room.players[1];

    if (p0 && p1) {
      const isRanked = room.mode === 'quick_ranked';
      const eloCalc = isRanked
        ? calculateEloUpdate(p0.elo, p1.elo, winnerSide, 32)
        : {
            eloAfterA: p0.elo,
            eloAfterB: p1.elo,
            deltaA: 0,
            deltaB: 0,
          };

      room.eloResults = {
        playerA: { eloBefore: p0.elo, eloAfter: eloCalc.eloAfterA, delta: eloCalc.deltaA },
        playerB: { eloBefore: p1.elo, eloAfter: eloCalc.eloAfterB, delta: eloCalc.deltaB },
      };

      const durationSeconds = Math.max(1, Math.round((Date.now() - room.startedAtMs) / 1000));
      this.db.recordMatch({
        mode: room.mode,
        arenaId: room.arena.id,
        arenaName: room.arena.name,
        winnerSide,
        roundsToWin: room.roundsToWin,
        durationSeconds,
        maxSpeed: room.stats.maxSpeed,
        hardestImpact: room.stats.hardestImpact,
        totalShots: Math.max(1, room.stats.totalShots),
        playerA: {
          userId: p0.userId,
          username: p0.username,
          avatarUrl: p0.avatarUrl,
          penId: p0.penId,
          eloBefore: p0.elo,
          eloAfter: eloCalc.eloAfterA,
          score: p0.score,
        },
        playerB: {
          userId: p1.userId,
          username: p1.username,
          avatarUrl: p1.avatarUrl,
          penId: p1.penId,
          eloBefore: p1.elo,
          eloAfter: eloCalc.eloAfterB,
          score: p1.score,
        },
        updateElo: isRanked,
      });

      p0.elo = eloCalc.eloAfterA;
      p0.rankTier = getRankTier(p0.elo);
      p1.elo = eloCalc.eloAfterB;
      p1.rankTier = getRankTier(p1.elo);
    }

    this.broadcastRoomState(room);
  }

  private handleVoteRematch(userId: string): void {
    const roomCode = this.userActiveRoom.get(userId);
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'finished') return;

    const idx = this.getPlayerIndex(room, userId);
    if (idx === null) return;
    room.rematchVotes[idx] = true;
    this.broadcastRoomState(room);

    if (room.rematchVotes[0] && room.rematchVotes[1]) {
      this.startRoomCountdown(room);
    }
  }

  private handleEmote(userId: string, emote: string): void {
    const roomCode = this.userActiveRoom.get(userId);
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    if (!room) return;
    const idx = this.getPlayerIndex(room, userId);
    if (idx === null || !room.players[idx]) return;
    const clean = String(emote || '').slice(0, 24);
    if (!clean) return;
    this.broadcastToRoom(room, {
      type: 'emote',
      playerIndex: idx,
      username: room.players[idx]!.username,
      emote: clean,
    });
  }

  private leaveOrForfeitRoom(userId: string): void {
    const roomCode = this.userActiveRoom.get(userId);
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    this.userActiveRoom.delete(userId);
    this.attachUserSocketsToRoom(userId, null);

    if (!room) return;
    const idx = this.getPlayerIndex(room, userId);
    if (idx === null) return;

    if (room.status === 'playing' || room.status === 'countdown') {
      const winnerIdx: 0 | 1 = idx === 0 ? 1 : 0;
      if (room.players[winnerIdx]) {
        room.players[winnerIdx]!.score = room.roundsToWin;
      }
      this.finishMatch(room, winnerIdx);
      // Detach remaining player's active lock only when they leave, keep room visible for results
      return;
    }

    // Waiting or Finished room cleanup
    room.players[idx] = null;
    if (room.disconnectTimers[idx]) {
      clearTimeout(room.disconnectTimers[idx]!);
      room.disconnectTimers[idx] = null;
    }

    const otherIdx: 0 | 1 = idx === 0 ? 1 : 0;
    const other = room.players[otherIdx];
    const otherStillInRoom = other && this.userActiveRoom.get(other.userId) === roomCode;
    if (!other || !otherStillInRoom) {
      this.clearRoomTimers(room);
      this.rooms.delete(roomCode);
      return;
    }

    if (room.status === 'waiting') {
      // Promote remaining player to slot 0 & host if host left
      if (room.hostUserId === userId) {
        room.hostUserId = other.userId;
      }
      other.ready = false;
      this.broadcastRoomState(room);
    } else {
      // Finished room: remaining player gets updated state showing opponent left
      this.broadcastRoomState(room);
    }
  }

  private handleDisconnect(conn: ClientConn): void {
    this.clients.delete(conn.ws);
    if (!conn.userId) return;

    const userId = conn.userId;
    const set = this.userSockets.get(userId);
    if (set) {
      set.delete(conn.ws);
      if (set.size > 0) return; // User still has another open tab/socket
      this.userSockets.delete(userId);
    }

    this.removeFromQueues(userId, false);
    this.broadcastOnlineCount();

    const roomCode = this.userActiveRoom.get(userId);
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.userActiveRoom.delete(userId);
      return;
    }

    const idx = this.getPlayerIndex(room, userId);
    if (idx === null || !room.players[idx]) return;

    if (room.status === 'waiting' || room.status === 'finished') {
      this.leaveOrForfeitRoom(userId);
      return;
    }

    room.players[idx]!.connected = false;
    this.broadcastToRoom(room, { type: 'player_connection', playerIndex: idx, connected: false }, userId);

    if (room.disconnectTimers[idx]) clearTimeout(room.disconnectTimers[idx]!);
    room.disconnectTimers[idx] = setTimeout(() => {
      const currentRoom = this.rooms.get(roomCode);
      if (!currentRoom) return;
      const p = currentRoom.players[idx];
      if (p && !p.connected && (currentRoom.status === 'playing' || currentRoom.status === 'countdown')) {
        const oppIdx: 0 | 1 = idx === 0 ? 1 : 0;
        if (currentRoom.players[oppIdx]) {
          currentRoom.players[oppIdx]!.score = currentRoom.roundsToWin;
        }
        this.userActiveRoom.delete(userId);
        this.finishMatch(currentRoom, oppIdx);
      }
    }, DISCONNECT_GRACE_MS);
  }

  private clearRoomTimers(room: RoomInstance): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    if (room.simTimer) {
      clearTimeout(room.simTimer);
      room.simTimer = null;
    }
    if (room.phaseTimer) {
      clearTimeout(room.phaseTimer);
      room.phaseTimer = null;
    }
    for (let i = 0; i < 2; i++) {
      if (room.disconnectTimers[i]) {
        clearTimeout(room.disconnectTimers[i]!);
        room.disconnectTimers[i] = null;
      }
    }
  }
}
