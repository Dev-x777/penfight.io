import type {
  ArenaConfig,
  ClientWsMessage,
  PhysicsEvent,
  RoomStatePayload,
  ServerWsMessage,
  ShotInput,
  SimulationFrame,
} from '@shared/types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getStoredToken, setStoredToken } from './client';

export interface ActiveShotBroadcast {
  id: number;
  shooterIndex: 0 | 1;
  frames: SimulationFrame[];
  events: PhysicsEvent[];
  roundOutcome: 'continue' | 'round_a' | 'round_b' | 'round_draw';
}

export interface EmoteBanner {
  id: number;
  playerIndex: 0 | 1;
  username: string;
  emote: string;
}

export function useMultiplayerSocket(userId: string | null) {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const shotCounterRef = useRef(0);
  const emoteCounterRef = useRef(0);

  const [connected, setConnected] = useState(false);
  const [onlineCount, setOnlineCount] = useState(1);
  const [wsError, setWsError] = useState<string | null>(null);
  const [queueStatus, setQueueStatus] = useState<{
    inQueue: boolean;
    mode?: 'quick_ranked' | 'quick_casual';
    queueSize: number;
    waitSeconds: number;
  }>({ inQueue: false, queueSize: 0, waitSeconds: 0 });

  const [room, setRoom] = useState<RoomStatePayload | null>(null);
  const [activeShot, setActiveShot] = useState<ActiveShotBroadcast | null>(null);
  const [opponentAim, setOpponentAim] = useState<{
    playerIndex: 0 | 1;
    angle: number;
    power: number;
    hitOffset: number;
    active: boolean;
  } | null>(null);
  const [lastEmote, setLastEmote] = useState<EmoteBanner | null>(null);

  const sendMsg = useCallback((msg: ClientWsMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted) return;
        setConnected(true);
        const token = getStoredToken();
        if (token) {
          ws.send(JSON.stringify({ type: 'auth', token }));
        }
      };

      ws.onmessage = (event) => {
        if (unmounted) return;
        try {
          const msg = JSON.parse(String(event.data)) as ServerWsMessage;
          switch (msg.type) {
            case 'online_count':
              setOnlineCount(Math.max(1, msg.count));
              break;
            case 'error':
              if (msg.code === 'AUTH_STALE') {
                setStoredToken(null);
              } else {
                setWsError(msg.message);
              }
              break;
            case 'queue_status':
              setQueueStatus({
                inQueue: msg.inQueue,
                mode: msg.mode,
                queueSize: msg.queueSize,
                waitSeconds: msg.waitSeconds,
              });
              break;
            case 'room_state':
              setRoom(msg.room);
              if (msg.room.turnPhase === 'aiming' || msg.room.status === 'waiting') {
                setOpponentAim(null);
              }
              break;
            case 'opponent_aim':
              setOpponentAim({
                playerIndex: msg.playerIndex,
                angle: msg.angle,
                power: msg.power,
                hitOffset: msg.hitOffset,
                active: msg.active,
              });
              break;
            case 'shot_result':
              shotCounterRef.current += 1;
              setOpponentAim(null);
              setActiveShot({
                id: shotCounterRef.current,
                shooterIndex: msg.shooterIndex,
                frames: msg.frames,
                events: msg.events,
                roundOutcome: msg.roundOutcome,
              });
              break;
            case 'emote':
              emoteCounterRef.current += 1;
              setLastEmote({
                id: emoteCounterRef.current,
                playerIndex: msg.playerIndex,
                username: msg.username,
                emote: msg.emote,
              });
              break;
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setConnected(false);
        reconnectTimerRef.current = window.setTimeout(connect, 1800);
      };
    };

    connect();
    const pingTimer = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }));
      }
    }, 20000);

    return () => {
      unmounted = true;
      window.clearInterval(pingTimer);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, []);

  // Re-authenticate socket whenever user signs in/out
  useEffect(() => {
    const token = getStoredToken();
    if (userId && token && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'auth', token }));
    }
    if (!userId) {
      setRoom(null);
      setQueueStatus({ inQueue: false, queueSize: 0, waitSeconds: 0 });
    }
  }, [userId]);

  const clearShot = useCallback(() => setActiveShot(null), []);
  const clearError = useCallback(() => setWsError(null), []);

  const joinQueue = useCallback(
    (mode: 'quick_ranked' | 'quick_casual', preferredArenaId?: string) => {
      sendMsg({ type: 'join_queue', mode, preferredArenaId });
    },
    [sendMsg]
  );

  const leaveQueue = useCallback(() => {
    sendMsg({ type: 'leave_queue' });
  }, [sendMsg]);

  const createRoom = useCallback(
    (arenaId: string, opts?: { customArena?: ArenaConfig; roundsToWin?: number; isPrivate?: boolean }) => {
      sendMsg({
        type: 'create_room',
        arenaId,
        customArena: opts?.customArena,
        roundsToWin: opts?.roundsToWin,
        isPrivate: opts?.isPrivate,
      });
    },
    [sendMsg]
  );

  const joinRoom = useCallback(
    (roomCode: string) => {
      sendMsg({ type: 'join_room', roomCode });
    },
    [sendMsg]
  );

  const leaveRoom = useCallback(() => {
    sendMsg({ type: 'leave_room' });
    setRoom(null);
    setActiveShot(null);
    setOpponentAim(null);
  }, [sendMsg]);

  const setReady = useCallback((ready: boolean) => sendMsg({ type: 'set_ready', ready }), [sendMsg]);

  const updateRoomSettings = useCallback(
    (arenaId: string, customArena?: ArenaConfig, roundsToWin?: number) => {
      sendMsg({ type: 'update_room_settings', arenaId, customArena, roundsToWin });
    },
    [sendMsg]
  );

  const selectPen = useCallback((penId: string) => sendMsg({ type: 'select_pen', penId }), [sendMsg]);

  const sendAim = useCallback(
    (aim: { angle: number; power: number; hitOffset: number; active: boolean }) => {
      sendMsg({ type: 'aim_preview', ...aim });
    },
    [sendMsg]
  );

  const sendShot = useCallback((shot: ShotInput) => sendMsg({ type: 'flick_shot', shot }), [sendMsg]);
  const sendEmote = useCallback((emote: string) => sendMsg({ type: 'send_emote', emote }), [sendMsg]);
  const voteRematch = useCallback(() => sendMsg({ type: 'vote_rematch' }), [sendMsg]);

  return {
    connected,
    onlineCount,
    wsError,
    clearError,
    queueStatus,
    room,
    activeShot,
    clearShot,
    opponentAim,
    lastEmote,
    joinQueue,
    leaveQueue,
    createRoom,
    joinRoom,
    leaveRoom,
    setReady,
    updateRoomSettings,
    selectPen,
    sendAim,
    sendShot,
    sendEmote,
    voteRematch,
  };
}
