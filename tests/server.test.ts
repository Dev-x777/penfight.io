import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createAppServer } from '../server/index.js';
import type { ServerWsMessage } from '../shared/types.js';

function createWsMsgWaiter(ws: WebSocket) {
  const queue: ServerWsMessage[] = [];
  const waiters: Array<{
    pred: (m: ServerWsMessage) => boolean;
    resolve: (m: ServerWsMessage) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  }> = [];

  ws.on('message', (raw) => {
    const msg = JSON.parse(String(raw)) as ServerWsMessage;
    const idx = waiters.findIndex((w) => w.pred(msg));
    if (idx !== -1) {
      const w = waiters.splice(idx, 1)[0];
      clearTimeout(w.timer);
      w.resolve(msg);
    } else {
      queue.push(msg);
    }
  });

  return (pred: (m: ServerWsMessage) => boolean, timeoutMs = 6000): Promise<ServerWsMessage> => {
    const existingIdx = queue.findIndex(pred);
    if (existingIdx !== -1) {
      return Promise.resolve(queue.splice(existingIdx, 1)[0]);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const wIdx = waiters.findIndex((w) => w.timer === timer);
        if (wIdx !== -1) waiters.splice(wIdx, 1);
        reject(new Error('Timed out waiting for WebSocket message'));
      }, timeoutMs);
      waiters.push({ pred, resolve, reject, timer });
    });
  };
}

describe('Backend API, Auth, Profiles, and Real-Time Multiplayer Sync', () => {
  let baseUrl = '';
  let wsUrl = '';
  let closeServer: () => void;

  let tokenA = '';
  let tokenB = '';

  beforeAll(async () => {
    const { httpServer, db, mp } = createAppServer({ dbPath: ':memory:' });
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
    closeServer = () => {
      mp.close();
      httpServer.close();
      db.db.close();
    };
  });

  afterAll(() => {
    closeServer();
  });

  it('registers Google demo users, enforces unique usernames, and serves profiles + leaderboard', async () => {
    const resA = await fetch(`${baseUrl}/api/auth/google-demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@gmail.com', displayName: 'Alice' }),
    });
    expect(resA.status).toBe(200);
    const dataA = (await resA.json()) as { token: string; needsUsername: boolean };
    expect(dataA.needsUsername).toBe(true);
    tokenA = dataA.token;

    // Set unique username for Alice
    const setA = await fetch(`${baseUrl}/api/users/username`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ username: 'AliceFlicker' }),
    });
    expect(setA.status).toBe(200);

    // Register Bob and verify case-insensitive username collision rejection
    const resB = await fetch(`${baseUrl}/api/auth/google-demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@gmail.com', displayName: 'Bob' }),
    });
    const dataB = (await resB.json()) as { token: string };
    tokenB = dataB.token;

    const dupCheck = await fetch(`${baseUrl}/api/users/check-username?username=aliceflicker`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const dupJson = (await dupCheck.json()) as { available: boolean };
    expect(dupJson.available).toBe(false);

    const setBConflict = await fetch(`${baseUrl}/api/users/username`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ username: 'aliceflicker' }),
    });
    expect(setBConflict.status).toBe(409);

    const setB = await fetch(`${baseUrl}/api/users/username`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ username: 'BobSpinKing' }),
    });
    expect(setB.status).toBe(200);

    // Save a custom stadium
    const saveArena = await fetch(`${baseUrl}/api/arenas/custom`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        name: 'Alice Lab Table',
        walls: { top: 'bumper', right: 'open', bottom: 'bumper', left: 'open' },
        obstacles: [{ id: 'o1', shape: 'circle', material: 'bumper', x: 500, y: 310, radius: 30, angle: 0, restitution: 1.2, color: '#06b6d4' }],
      }),
    });
    expect(saveArena.status).toBe(200);

    const lbRes = await fetch(`${baseUrl}/api/leaderboard`);
    const lbData = (await lbRes.json()) as { entries: Array<{ username: string; rank: number }> };
    const bobFull = lbData.entries.find((e) => e.username === 'BobSpinKing');
    expect(lbData.entries.some((e) => e.username === 'AliceFlicker')).toBe(true);
    expect(bobFull).toBeDefined();

    const lbSearchRes = await fetch(`${baseUrl}/api/leaderboard?search=BobSpinKing`);
    const lbSearchData = (await lbSearchRes.json()) as { entries: Array<{ username: string; rank: number }> };
    expect(lbSearchData.entries[0]?.rank).toBe(bobFull?.rank);

    // Verify ownership enforcement & ₹25-₹100 animated pen purchase flow
    const equipUnowned = await fetch(`${baseUrl}/api/users/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ equippedPenId: 'dragon-flame' }),
    });
    expect(equipUnowned.status).toBe(403);

    const buyRes = await fetch(`${baseUrl}/api/shop/purchase-pen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ penId: 'dragon-flame', paymentMethod: 'wallet' }),
    });
    expect(buyRes.status).toBe(200);
    const buyJson = (await buyRes.json()) as {
      priceRs: number;
      user: { walletBalanceRs: number; equippedPenId: string; ownedPenIds: string[] };
    };
    expect(buyJson.priceRs).toBe(45);
    expect(buyJson.user.walletBalanceRs).toBe(105); // 150 - 45
    expect(buyJson.user.equippedPenId).toBe('dragon-flame');
    expect(buyJson.user.ownedPenIds).toContain('dragon-flame');

    // Duplicate purchase is blocked cleanly
    const dupBuy = await fetch(`${baseUrl}/api/shop/purchase-pen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ penId: 'dragon-flame', paymentMethod: 'wallet' }),
    });
    expect(dupBuy.status).toBe(400);
  });

  it('matches two players in real time and synchronizes authoritative flick_shot simulation', async () => {
    const wsA = new WebSocket(wsUrl);
    const wsB = new WebSocket(wsUrl);
    const waitA = createWsMsgWaiter(wsA);
    const waitB = createWsMsgWaiter(wsB);

    await Promise.all([
      new Promise<void>((r) => wsA.once('open', () => r())),
      new Promise<void>((r) => wsB.once('open', () => r())),
    ]);

    wsA.send(JSON.stringify({ type: 'auth', token: tokenA }));
    wsB.send(JSON.stringify({ type: 'auth', token: tokenB }));

    await Promise.all([
      waitA((m) => m.type === 'authenticated'),
      waitB((m) => m.type === 'authenticated'),
    ]);

    // Join matchmaking queue
    wsA.send(JSON.stringify({ type: 'join_queue', mode: 'quick_ranked', preferredArenaId: 'school-desk' }));
    await waitA((m) => m.type === 'queue_status' && m.inQueue);

    wsB.send(JSON.stringify({ type: 'join_queue', mode: 'quick_ranked', preferredArenaId: 'school-desk' }));

    const [roomMsgA, roomMsgB] = await Promise.all([
      waitA((m) => m.type === 'room_state' && m.room.status === 'playing'),
      waitB((m) => m.type === 'room_state' && m.room.status === 'playing'),
    ]);

    expect(roomMsgA.type).toBe('room_state');
    expect(roomMsgB.type).toBe('room_state');
    if (roomMsgA.type === 'room_state' && roomMsgB.type === 'room_state') {
      expect(roomMsgA.room.roomCode).toBe(roomMsgB.room.roomCode);
      expect(roomMsgA.room.currentTurn).toBe(0);
    }

    // Player 0 (Alice) flicks her pen
    wsA.send(
      JSON.stringify({
        type: 'flick_shot',
        shot: { angle: 0, power: 0.72, hitOffset: 0.2 },
      })
    );

    const [shotA, shotB] = await Promise.all([
      waitA((m) => m.type === 'shot_result'),
      waitB((m) => m.type === 'shot_result'),
    ]);

    expect(shotA.type).toBe('shot_result');
    expect(shotB.type).toBe('shot_result');
    if (shotA.type === 'shot_result' && shotB.type === 'shot_result') {
      expect(shotA.frames.length).toBeGreaterThan(15);
      expect(shotA.frames.length).toBe(shotB.frames.length);
      expect(shotA.finalPens[0].x).toBe(shotB.finalPens[0].x);
      expect(shotA.finalPens[0].angle).toBe(shotB.finalPens[0].angle);
    }

    // Wait for turn to pass to player 1 after shot simulation completes
    const nextRoomB = await waitB(
      (m) =>
        m.type === 'room_state' &&
        m.room.status === 'playing' &&
        m.room.turnPhase === 'aiming' &&
        m.room.stats.totalShots === 1
    );
    if (nextRoomB.type === 'room_state') {
      expect(nextRoomB.room.currentTurn).toBe(1);
    }

    // Player 1 forfeits -> Alice wins and ranked ELO + Match History persist
    wsB.send(JSON.stringify({ type: 'forfeit' }));
    const finishedA = await waitA(
      (m) => m.type === 'room_state' && m.room.status === 'finished'
    );
    expect(finishedA.type).toBe('room_state');
    if (finishedA.type === 'room_state') {
      expect(finishedA.room.matchWinner).toBe(0);
      expect(finishedA.room.eloResults?.playerA.delta).toBeGreaterThan(0);
      expect(finishedA.room.eloResults?.playerB.delta).toBeLessThan(0);
    }

    const aliceProfRes = await fetch(`${baseUrl}/api/users/AliceFlicker`);
    const aliceProf = (await aliceProfRes.json()) as {
      profile: { wins: number; elo: number };
      matches: Array<{ arenaName: string; mode: string }>;
    };
    expect(aliceProf.profile.wins).toBe(1);
    expect(aliceProf.profile.elo).toBeGreaterThan(1000);
    expect(aliceProf.matches.length).toBe(1);
    expect(aliceProf.matches[0].mode).toBe('quick_ranked');

    wsA.close();
    wsB.close();
  });

  it('supports public lobby creation, listing, joining by room code, and ready-up start', async () => {
    const wsA = new WebSocket(wsUrl);
    const wsB = new WebSocket(wsUrl);
    const waitA = createWsMsgWaiter(wsA);
    const waitB = createWsMsgWaiter(wsB);

    await Promise.all([
      new Promise<void>((r) => wsA.once('open', () => r())),
      new Promise<void>((r) => wsB.once('open', () => r())),
    ]);

    wsA.send(JSON.stringify({ type: 'auth', token: tokenA }));
    wsB.send(JSON.stringify({ type: 'auth', token: tokenB }));
    await Promise.all([waitA((m) => m.type === 'authenticated'), waitB((m) => m.type === 'authenticated')]);

    wsA.send(JSON.stringify({ type: 'create_room', arenaId: 'wooden-table', roundsToWin: 2, isPrivate: false }));
    const createdA = await waitA((m) => m.type === 'room_state' && m.room.status === 'waiting');
    expect(createdA.type).toBe('room_state');
    const code = createdA.type === 'room_state' ? createdA.room.roomCode : '';
    expect(code.length).toBe(6);

    const lobbiesRes = await fetch(`${baseUrl}/api/lobbies`);
    const lobbiesJson = (await lobbiesRes.json()) as { lobbies: Array<{ roomCode: string; arenaId: string }> };
    expect(lobbiesJson.lobbies.some((l) => l.roomCode === code && l.arenaId === 'wooden-table')).toBe(true);

    wsB.send(JSON.stringify({ type: 'join_room', roomCode: code }));
    await waitB((m) => m.type === 'room_state' && Boolean(m.room.players[1]));

    wsA.send(JSON.stringify({ type: 'set_ready', ready: true }));
    wsB.send(JSON.stringify({ type: 'set_ready', ready: true }));

    const [startedA, startedB] = await Promise.all([
      waitA((m) => m.type === 'room_state' && m.room.status === 'playing'),
      waitB((m) => m.type === 'room_state' && m.room.status === 'playing'),
    ]);
    expect(startedA.type).toBe('room_state');
    expect(startedB.type).toBe('room_state');

    wsA.close();
    wsB.close();
  });
});
