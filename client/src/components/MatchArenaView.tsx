import { AI_OPPONENTS, computeAIShot } from '@shared/ai';
import { generateAvatarDataUri } from '@shared/avatar';
import { getPenById } from '@shared/pens';
import {
  clonePens,
  createInitialPens,
  evaluateRoundOutcome,
  simulateShot,
} from '@shared/physics';
import type {
  AIDifficulty,
  ArenaConfig,
  PenState,
  RoomStatePayload,
  ShotInput,
  SimulationFrame,
  UserProfile,
} from '@shared/types';
import {
  Bot,
  Camera,
  Check,
  Copy,
  Flag,
  Home,
  Menu,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import type { ActiveShotBroadcast, EmoteBanner } from '../api/useMultiplayerSocket';
import { soundEngine } from '../audio/soundEngine';
import type { CameraView } from '../game/camera';
import { PenFightCanvas } from '../game/PenFightCanvas';
import { RankBadge } from './RankBadge';

interface MatchArenaViewProps {
  mode: 'online' | 'ai' | 'local';
  arena: ArenaConfig;
  roundsToWin: number;
  currentUser: UserProfile | null;
  playerPenId: string;
  aiDifficulty?: AIDifficulty;
  room?: RoomStatePayload | null;
  activeShot?: ActiveShotBroadcast | null;
  opponentAim?: { playerIndex: 0 | 1; angle: number; power: number; hitOffset: number; active: boolean } | null;
  lastEmote?: EmoteBanner | null;
  onClearShot?: () => void;
  onSendAim?: (aim: { angle: number; power: number; hitOffset: number; active: boolean }) => void;
  onSendShot?: (shot: ShotInput) => void;
  onSendEmote?: (emote: string) => void;
  onVoteRematch?: () => void;
  onExit: () => void;
  onUserUpdated?: (u: UserProfile) => void;
}

const EMOTES = ['🔥', '🎯', '👏', '💥', '😎', '😅'];
const CAMERA_ORDER: CameraView[] = ['front', 'side', 'top'];
const CAMERA_LABELS: Record<CameraView, string> = {
  front: 'Front Desk',
  side: 'Side Aisle',
  top: 'Top-Down',
};

export function MatchArenaView({
  mode,
  arena: propArena,
  roundsToWin: propRoundsToWin,
  currentUser,
  playerPenId,
  aiDifficulty = 'medium',
  room,
  activeShot,
  opponentAim,
  lastEmote,
  onClearShot,
  onSendAim,
  onSendShot,
  onSendEmote,
  onVoteRematch,
  onExit,
  onUserUpdated,
}: MatchArenaViewProps) {
  const arena = mode === 'online' && room ? room.arena : propArena;
  const roundsToWin = mode === 'online' && room ? room.roundsToWin : propRoundsToWin;
  const aiProfile = AI_OPPONENTS[aiDifficulty];

  const [localPens, setLocalPens] = useState<[PenState, PenState]>(() =>
    createInitialPens(arena, playerPenId, mode === 'ai' ? aiProfile.penId : 'neon-gel')
  );
  const [localTurn, setLocalTurn] = useState<0 | 1>(0);
  const [localPhase, setLocalPhase] = useState<'aiming' | 'simulating' | 'round_over' | 'match_over'>('aiming');
  const [localRound, setLocalRound] = useState(1);
  const [localScores, setLocalScores] = useState<[number, number]>([0, 0]);
  const [localLastWinner, setLocalLastWinner] = useState<0 | 1 | 'draw' | null>(null);
  const [localMatchWinner, setLocalMatchWinner] = useState<0 | 1 | 'draw' | null>(null);
  const [localStats, setLocalMatchStats] = useState({
    totalShots: 0,
    maxSpeed: 0,
    hardestImpact: 0,
    penCollisions: 0,
  });
  const [localPlayback, setLocalPlayback] = useState<{
    id: number;
    frames: SimulationFrame[];
    finalPens: [PenState, PenState];
    outcome: 'continue' | 'round_a' | 'round_b' | 'round_draw';
    shooter: 0 | 1;
  } | null>(null);
  const [aiPreviewAim, setAiPreviewAim] = useState<{
    playerIndex: 0 | 1;
    angle: number;
    power: number;
    hitOffset: number;
    active: boolean;
  } | null>(null);

  const localStartRef = useRef<number>(Date.now());
  const shotIdRef = useRef(0);
  const recordedMatchRef = useRef(false);

  const [hitOffset, setHitOffset] = useState(0);
  const [cameraView, setCameraView] = useState<CameraView>('front');
  const [cameraResetToken, setCameraResetToken] = useState(0);
  const [isOrbited, setIsOrbited] = useState(false);
  const [orbitNudge, setOrbitNudge] = useState<{ deltaYaw: number; token: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [visibleEmote, setVisibleEmote] = useState<EmoteBanner | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (mode !== 'online') return;
    const id = window.setInterval(() => setNowTick(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [mode]);

  useEffect(() => {
    if (!lastEmote) return;
    setVisibleEmote(lastEmote);
    const t = window.setTimeout(() => setVisibleEmote(null), 2600);
    return () => window.clearTimeout(t);
  }, [lastEmote]);

  const myIndex: 0 | 1 = useMemo(() => {
    if (mode === 'online' && room && currentUser) {
      return room.players[1]?.userId === currentUser.id ? 1 : 0;
    }
    return 0;
  }, [mode, room, currentUser]);

  const activeTurn: 0 | 1 | null =
    mode === 'online'
      ? room?.status === 'playing' && room.turnPhase === 'aiming'
        ? room.currentTurn
        : null
      : localPhase === 'aiming'
        ? localTurn
        : null;

  const canControl =
    mode === 'online'
      ? Boolean(
          room &&
            room.status === 'playing' &&
            room.turnPhase === 'aiming' &&
            room.currentTurn === myIndex &&
            !activeShot
        )
      : mode === 'local'
        ? localPhase === 'aiming' && !localPlayback
        : localPhase === 'aiming' && localTurn === 0 && !localPlayback;

  const displayPens = mode === 'online' && room ? room.pens : localPens;
  const playbackFrames = mode === 'online' ? activeShot?.frames ?? null : localPlayback?.frames ?? null;
  const playbackId = mode === 'online' ? activeShot?.id ?? 0 : localPlayback?.id ?? 0;

  const prevOnlineStatusRef = useRef<string | undefined>(undefined);
  const prevOnlineRoundWinnerRef = useRef<0 | 1 | 'draw' | null>(null);

  useEffect(() => {
    if (mode !== 'online' || !room) return;
    if (
      room.turnPhase === 'round_over' &&
      room.lastRoundWinner !== null &&
      room.lastRoundWinner !== prevOnlineRoundWinnerRef.current
    ) {
      soundEngine.playRoundScore(room.lastRoundWinner === myIndex);
    }
    prevOnlineRoundWinnerRef.current = room.lastRoundWinner;

    if (room.status === 'finished' && prevOnlineStatusRef.current !== 'finished') {
      soundEngine.playMatchEnd(room.matchWinner === myIndex);
    }
    prevOnlineStatusRef.current = room.status;
  }, [mode, room, myIndex]);

  // AI Turn with visible penfight.xyz aiming guide before release!
  useEffect(() => {
    if (mode !== 'ai' || localPhase !== 'aiming' || localTurn !== 1 || localPlayback) {
      setAiPreviewAim(null);
      return;
    }

    const plannedShot = computeAIShot(localPens, 1, arena, aiDifficulty);
    const aimTimer = window.setTimeout(() => {
      setAiPreviewAim({
        playerIndex: 1,
        angle: plannedShot.angle,
        power: plannedShot.power,
        hitOffset: plannedShot.hitOffset,
        active: true,
      });
    }, 320);

    const fireTimer = window.setTimeout(() => {
      setAiPreviewAim(null);
      soundEngine.playFlick(plannedShot.power);
      const sim = simulateShot(localPens, 1, plannedShot, arena, true);
      const outcome = evaluateRoundOutcome(sim.finalPens);
      shotIdRef.current += 1;

      setLocalMatchStats((s) => ({
        totalShots: s.totalShots + 1,
        maxSpeed: Math.max(s.maxSpeed, sim.maxSpeed),
        hardestImpact: Math.max(s.hardestImpact, sim.hardestImpact),
        penCollisions: s.penCollisions + sim.penCollisions,
      }));
      setLocalPhase('simulating');
      setLocalPlayback({
        id: shotIdRef.current,
        frames: sim.frames,
        finalPens: sim.finalPens,
        outcome,
        shooter: 1,
      });
    }, 980);

    return () => {
      window.clearTimeout(aimTimer);
      window.clearTimeout(fireTimer);
    };
  }, [mode, localPhase, localTurn, localPlayback, localPens, arena, aiDifficulty]);

  const handleLocalShot = (shot: ShotInput) => {
    if (mode === 'online') {
      onSendShot?.(shot);
      return;
    }

    const sim = simulateShot(localPens, localTurn, shot, arena, true);
    const outcome = evaluateRoundOutcome(sim.finalPens);
    shotIdRef.current += 1;

    setLocalMatchStats((s) => ({
      totalShots: s.totalShots + 1,
      maxSpeed: Math.max(s.maxSpeed, sim.maxSpeed),
      hardestImpact: Math.max(s.hardestImpact, sim.hardestImpact),
      penCollisions: s.penCollisions + sim.penCollisions,
    }));
    setLocalPhase('simulating');
    setLocalPlayback({
      id: shotIdRef.current,
      frames: sim.frames,
      finalPens: sim.finalPens,
      outcome,
      shooter: localTurn,
    });
  };

  const handlePlaybackComplete = () => {
    if (mode === 'online') {
      onClearShot?.();
      return;
    }

    if (!localPlayback) return;
    const { finalPens, outcome, shooter } = localPlayback;
    setLocalPens(clonePens(finalPens));
    setLocalPlayback(null);

    if (outcome === 'continue') {
      const nextTurn: 0 | 1 = shooter === 0 ? 1 : 0;
      setLocalTurn(nextTurn);
      setLocalPhase('aiming');
      soundEngine.playTurnChime(mode === 'local' || nextTurn === 0);
      return;
    }

    const nextScores: [number, number] = [...localScores];
    if (outcome === 'round_a') {
      nextScores[0] += 1;
      setLocalLastWinner(0);
      soundEngine.playRoundScore(true);
    } else if (outcome === 'round_b') {
      nextScores[1] += 1;
      setLocalLastWinner(1);
      soundEngine.playRoundScore(mode === 'local');
    } else {
      setLocalLastWinner('draw');
    }
    setLocalScores(nextScores);

    if (nextScores[0] >= roundsToWin || nextScores[1] >= roundsToWin) {
      const winner: 0 | 1 = nextScores[0] >= roundsToWin ? 0 : 1;
      setLocalMatchWinner(winner);
      setLocalPhase('match_over');
      soundEngine.playMatchEnd(mode === 'local' || winner === 0);

      if (mode === 'ai' && currentUser?.username && !recordedMatchRef.current) {
        recordedMatchRef.current = true;
        api
          .recordSoloMatch({
            arenaId: arena.id,
            winnerSide: winner,
            roundsToWin,
            playerScore: nextScores[0],
            botScore: nextScores[1],
            playerPenId,
            botPenId: aiProfile.penId,
            botName: `${aiProfile.name} (${aiDifficulty.toUpperCase()})`,
            durationSeconds: Math.max(1, Math.round((Date.now() - localStartRef.current) / 1000)),
            maxSpeed: localStats.maxSpeed,
            hardestImpact: localStats.hardestImpact,
            totalShots: localStats.totalShots,
          })
          .then((res) => {
            if (res.user) onUserUpdated?.(res.user);
          })
          .catch(() => {});
      }
      return;
    }

    setLocalPhase('round_over');
    window.setTimeout(() => {
      const nextRound = localRound + 1;
      setLocalRound(nextRound);
      setLocalLastWinner(null);
      setLocalPens(createInitialPens(arena, playerPenId, mode === 'ai' ? aiProfile.penId : 'neon-gel'));
      setLocalTurn(((nextRound - 1) % 2) as 0 | 1);
      setLocalPhase('aiming');
    }, 1850);
  };

  const resetOfflineMatch = () => {
    recordedMatchRef.current = false;
    localStartRef.current = Date.now();
    setLocalPens(createInitialPens(arena, playerPenId, mode === 'ai' ? aiProfile.penId : 'neon-gel'));
    setLocalTurn(0);
    setLocalPhase('aiming');
    setLocalRound(1);
    setLocalScores([0, 0]);
    setLocalLastWinner(null);
    setLocalMatchWinner(null);
    setLocalPlayback(null);
    setLocalMatchStats({ totalShots: 0, maxSpeed: 0, hardestImpact: 0, penCollisions: 0 });
  };

  const p0Info =
    mode === 'online' && room?.players[0]
      ? {
          name: room.players[0].username,
          avatar: room.players[0].avatarUrl,
          elo: room.players[0].elo,
          tier: room.players[0].rankTier,
          score: room.players[0].score,
          penName: getPenById(room.players[0].penId).name,
          connected: room.players[0].connected,
        }
      : {
          name: currentUser?.username || (mode === 'local' ? 'Player 1' : 'You'),
          avatar: currentUser?.avatarUrl || generateAvatarDataUri(mode === 'local' ? 'Player 1' : 'You'),
          elo: currentUser?.elo ?? 1000,
          tier: currentUser?.rankTier ?? ('Silver Clip' as const),
          score: localScores[0],
          penName: getPenById(playerPenId).name,
          connected: true,
        };

  const p1Info =
    mode === 'online' && room?.players[1]
      ? {
          name: room.players[1].username,
          avatar: room.players[1].avatarUrl,
          elo: room.players[1].elo,
          tier: room.players[1].rankTier,
          score: room.players[1].score,
          penName: getPenById(room.players[1].penId).name,
          connected: room.players[1].connected,
        }
      : mode === 'ai'
        ? {
            name: aiProfile.name,
            avatar: generateAvatarDataUri(aiProfile.name, true),
            elo: null,
            tier: null,
            score: localScores[1],
            penName: getPenById(aiProfile.penId).name,
            connected: true,
          }
        : {
            name: 'Player 2',
            avatar: generateAvatarDataUri('Player 2'),
            elo: null,
            tier: null,
            score: localScores[1],
            penName: getPenById('neon-gel').name,
            connected: true,
          };

  const isMatchOver = mode === 'online' ? room?.status === 'finished' : localPhase === 'match_over';
  const isRoundOver = mode === 'online' ? room?.turnPhase === 'round_over' : localPhase === 'round_over';
  const lastRoundWinner = mode === 'online' ? room?.lastRoundWinner ?? null : localLastWinner;
  const matchWinner = mode === 'online' ? room?.matchWinner ?? null : localMatchWinner;
  const roundNum = mode === 'online' ? room?.roundNumber ?? 1 : localRound;
  const stats = mode === 'online' && room ? room.stats : localStats;

  const remainingSec =
    mode === 'online' && room?.turnDeadlineMs && room.turnPhase === 'aiming'
      ? Math.max(0, Math.ceil((room.turnDeadlineMs - nowTick) / 1000))
      : null;

  const cycleCamera = () => {
    soundEngine.playUiClick();
    setCameraView((prev) => CAMERA_ORDER[(CAMERA_ORDER.indexOf(prev) + 1) % CAMERA_ORDER.length]);
    setCameraResetToken((c) => c + 1);
  };

  const nudgeCamera = (deltaYaw: number) => {
    soundEngine.playUiClick();
    setOrbitNudge((prev) => ({ deltaYaw, token: (prev?.token ?? 0) + 1 }));
  };

  const resetOrbit = () => {
    soundEngine.playUiClick();
    setCameraResetToken((c) => c + 1);
  };

  const toggleMute = () => {
    const next = !muted;
    soundEngine.setMuted(next);
    setMuted(next);
  };

  const handleRequestExit = () => {
    if (isMatchOver) {
      onExit();
      return;
    }
    setMenuOpen(false);
    setConfirmExitOpen(true);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-2 sm:space-y-3">
      {/* Compact Mobile Match Strip (< sm) so the Chalkboard inside the canvas stays 100% unobstructed */}
      <div className="desk-card flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 sm:hidden">
        <div className={`flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-0.5 ${activeTurn === 0 ? 'bg-[var(--brand-indigo-soft)]' : ''}`}>
          <img src={p0Info.avatar} alt={p0Info.name} className="h-6 w-6 shrink-0 rounded-md border border-[var(--border-card)]" />
          <div className="min-w-0">
            <div className="max-w-[82px] truncate text-[11px] font-extrabold text-ink">{p0Info.name}</div>
            <div className="truncate text-[9px] font-bold text-[var(--brand-brass)]">{p0Info.penName}</div>
          </div>
          <span className="font-mono-num ml-1 text-sm font-extrabold text-[var(--brand-indigo)]">{p0Info.score}</span>
        </div>

        <span className="text-[10px] font-extrabold text-subtle">VS</span>

        <div className={`flex min-w-0 flex-row-reverse items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-right ${activeTurn === 1 ? 'bg-[var(--brand-danger-soft)]' : ''}`}>
          <img src={p1Info.avatar} alt={p1Info.name} className="h-6 w-6 shrink-0 rounded-md border border-[var(--border-card)]" />
          <div className="min-w-0">
            <div className="max-w-[82px] truncate text-[11px] font-extrabold text-ink">{p1Info.name}</div>
            <div className="truncate text-[9px] font-bold text-muted">{p1Info.penName}</div>
          </div>
          <span className="font-mono-num mr-1 text-sm font-extrabold text-[var(--brand-primary)]">{p1Info.score}</span>
        </div>
      </div>

      {/* Immersive Classroom Stage with Corner Floating Player Badges (penfight.xyz style) */}
      <div className="relative">
        <PenFightCanvas
          arena={arena}
          pens={displayPens}
          activeTurn={activeTurn}
          canControl={canControl}
          cameraView={cameraView}
          cameraResetToken={cameraResetToken}
          orbitNudge={orbitNudge}
          scoreboard={{
            playerAName: p0Info.name,
            playerBName: p1Info.name,
            scoreA: p0Info.score,
            scoreB: p1Info.score,
            roundsToWin,
          }}
          playbackFrames={playbackFrames}
          playbackId={playbackId}
          opponentAim={mode === 'online' ? opponentAim : aiPreviewAim}
          hitOffset={hitOffset}
          onHitOffsetChange={setHitOffset}
          onOrbitChange={setIsOrbited}
          onAimChange={mode === 'online' ? onSendAim : undefined}
          onShoot={handleLocalShot}
          onPlaybackComplete={handlePlaybackComplete}
        />

        {/* Top-Left Player 1 Corner Portrait Card + Pencil Box Pen Badge (Desktop >= sm) */}
        <div className="pointer-events-none absolute left-3 top-3 z-10 hidden flex-col items-start gap-1.5 sm:flex sm:left-4 sm:top-4">
          <div
            className={`pointer-events-auto flex items-center gap-2 rounded-xl border px-2 py-1.5 shadow-lg backdrop-blur-sm transition ${
              activeTurn === 0
                ? 'border-white/80 bg-[#23395B]/95 ring-2 ring-[#FDE047]/60'
                : 'border-white/25 bg-[#1B1A17]/80'
            }`}
          >
            <img src={p0Info.avatar} alt={p0Info.name} className="h-9 w-9 rounded-lg border border-white/25" />
            <div className="min-w-0 pr-1">
              <div className="max-w-[92px] truncate text-xs font-extrabold uppercase tracking-wide text-white">
                {p0Info.name}
              </div>
              <div className="flex items-center gap-1 text-[10px] font-bold text-[#93C5FD]">
                <span>Score: {p0Info.score}</span>
                {!p0Info.connected && <span className="text-amber-300">• DC</span>}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-[#9A4B18] bg-[#E87A35] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-[#1B1A17] shadow-md">
            {p0Info.penName}
          </div>

          {mode === 'online' && room && (
            <button
              onClick={() => {
                navigator.clipboard?.writeText(room.roomCode).catch(() => {});
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 1200);
              }}
              className="pointer-events-auto inline-flex items-center gap-1 rounded-md border border-white/25 bg-black/55 px-2 py-0.5 font-mono-num text-[10px] font-bold text-white backdrop-blur-sm hover:bg-black/75"
            >
              Room {room.roomCode}
              {copiedCode ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
            </button>
          )}
        </div>

        {/* Top-Right Opponent Portrait Card + Circular Camera / Menu Controls */}
        <div className="pointer-events-none absolute right-2 top-2 z-10 flex flex-col items-end gap-1.5 sm:right-4 sm:top-4 sm:gap-2">
          <div
            className={`pointer-events-auto hidden flex-row-reverse items-center gap-2 rounded-xl border px-2 py-1.5 text-right shadow-lg backdrop-blur-sm transition sm:flex ${
              activeTurn === 1
                ? 'border-white/80 bg-[#9B2922]/95 ring-2 ring-[#FDE047]/60'
                : 'border-white/25 bg-[#1B1A17]/80'
            }`}
          >
            <img src={p1Info.avatar} alt={p1Info.name} className="h-9 w-9 rounded-lg border border-white/25" />
            <div className="min-w-0 pl-1">
              <div className="flex items-center justify-end gap-1 text-xs font-extrabold uppercase tracking-wide text-white">
                {mode === 'ai' && <Bot className="h-3 w-3 text-amber-300" />}
                <span className="max-w-[92px] truncate">{p1Info.name}</span>
              </div>
              <div className="text-[10px] font-bold text-[#FCA5A5]">
                Score: {p1Info.score} • {p1Info.penName}
              </div>
            </div>
          </div>

          <div className="pointer-events-auto flex flex-col items-end gap-1.5">
            <button
              onClick={() => setMenuOpen((o) => !o)}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-[#1B1A17]/75 text-white shadow-md backdrop-blur-sm transition hover:bg-[#1B1A17]"
              title="Match menu"
              aria-label="Open match menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            <button
              onClick={cycleCamera}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-[#1B1A17]/75 px-3 py-2 text-xs font-bold text-white shadow-md backdrop-blur-sm transition hover:bg-[#1B1A17]"
              title="Walk round the desk (change camera preset)"
            >
              <Camera className="h-3.5 w-3.5 text-[#FDE047]" />
              <span className="hidden sm:inline">{CAMERA_LABELS[cameraView]}</span>
            </button>

            {isOrbited && (
              <button
                onClick={resetOrbit}
                className="inline-flex items-center gap-1 rounded-full border border-amber-300/45 bg-[#1B1A17]/85 px-2.5 py-2 text-xs font-bold text-[#FDE047] shadow-md backdrop-blur-sm transition hover:bg-[#1B1A17]"
                title="Reset 3D camera orbit & zoom"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Reset 3D</span>
              </button>
            )}

            {remainingSec !== null && (
              <div
                className={`rounded-full border px-2.5 py-1 font-mono-num text-xs font-bold shadow-md backdrop-blur-sm ${
                  remainingSec <= 6
                    ? 'animate-pulse border-rose-400 bg-rose-950/90 text-rose-200'
                    : 'border-white/25 bg-[#1B1A17]/75 text-white'
                }`}
              >
                {remainingSec}s
              </div>
            )}
          </div>
        </div>

        {/* Floating Bottom-Center Turn Pill inside Stage */}
        {!isMatchOver && !isRoundOver && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2">
            <div className="rounded-full border border-white/25 bg-[#1B1A17]/80 px-4 py-1.5 text-xs font-bold text-white shadow-lg backdrop-blur-sm">
              {canControl ? (
                <span>👉 {mode === 'local' ? `Player ${localTurn + 1}'s turn` : 'Your turn'}</span>
              ) : playbackFrames ? (
                <span className="text-amber-300">Pen in motion...</span>
              ) : mode === 'ai' && localTurn === 1 ? (
                <span className="text-rose-300">{aiProfile.name} is aiming...</span>
              ) : (
                <span className="text-slate-300">Round {roundNum} • Opponent&apos;s turn</span>
              )}
            </div>
          </div>
        )}

        {/* Torn-Edge Ruled Notebook In-Match Menu (inspired by penfight.xyz step_52) */}
        {menuOpen && (
          <div
            className="absolute right-3 top-28 z-30 w-64 rounded-xl border border-[#CFC4B0] bg-[#FAF6EC] p-4 text-[#1B1A17] shadow-2xl sm:right-4"
            style={{
              backgroundImage:
                'linear-gradient(to right, transparent 26px, rgba(200, 62, 43, 0.35) 26px, rgba(200, 62, 43, 0.35) 27.5px, transparent 27.5px), repeating-linear-gradient(to bottom, transparent, transparent 27px, rgba(35, 57, 91, 0.12) 27px, rgba(35, 57, 91, 0.12) 28px)',
            }}
          >
            <div className="mb-2 flex items-center justify-between pl-6">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#5E5B52]">Match Notes</span>
              <button onClick={() => setMenuOpen(false)} className="rounded p-1 text-[#5E5B52] hover:text-[#1B1A17]">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 pl-6 text-sm font-bold text-[#23395B]">
              <div className="border-b border-[#23395B]/15 pb-2">
                <div className="mb-1 text-[10px] uppercase tracking-wider text-[#5E5B52]">Walk Round Desk</div>
                <div className="flex flex-wrap gap-1">
                  {CAMERA_ORDER.map((cv) => (
                    <button
                      key={cv}
                      onClick={() => {
                        soundEngine.playUiClick();
                        setCameraView(cv);
                        setCameraResetToken((c) => c + 1);
                      }}
                      className={`rounded px-2 py-1 text-xs ${
                        cameraView === cv && !isOrbited ? 'bg-[#23395B] text-white' : 'bg-white/70 text-[#23395B]'
                      }`}
                    >
                      {CAMERA_LABELS[cv]}
                    </button>
                  ))}
                </div>
                <div className="mt-1.5 flex items-center gap-1">
                  <button
                    onClick={() => nudgeCamera(-0.55)}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-white/70 px-2 py-1 text-[11px] font-bold text-[#23395B] hover:bg-white"
                    title="Orbit camera left"
                  >
                    <RotateCcw className="h-3 w-3" /> Orbit L
                  </button>
                  <button
                    onClick={() => nudgeCamera(0.55)}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-white/70 px-2 py-1 text-[11px] font-bold text-[#23395B] hover:bg-white"
                    title="Orbit camera right"
                  >
                    Orbit R <RotateCw className="h-3 w-3" />
                  </button>
                  {isOrbited && (
                    <button
                      onClick={resetOrbit}
                      className="rounded bg-[#C83E2B] px-2 py-1 text-[11px] font-bold text-white"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <button
                onClick={toggleMute}
                className="flex w-full items-center justify-between border-b border-[#23395B]/15 py-1.5 text-left hover:text-[#C83E2B]"
              >
                <span>Game Sounds</span>
                {muted ? <VolumeX className="h-4 w-4 text-[#C83E2B]" /> : <Volume2 className="h-4 w-4" />}
              </button>

              <button
                onClick={handleRequestExit}
                className="flex w-full items-center justify-between py-1.5 text-left text-[#C83E2B] hover:underline"
              >
                <span>{mode === 'online' ? 'Forfeit & Leave' : 'Put Match Down'}</span>
                <Flag className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Torn-Paper "PUT THIS MATCH DOWN?" Confirmation Modal */}
        {confirmExitOpen && (
          <div className="absolute inset-0 z-30 flex items-center justify-center rounded-2xl bg-black/45 p-4 backdrop-blur-sm">
            <div
              className="w-full max-w-sm rounded-xl border border-[#CFC4B0] bg-[#FAF6EC] p-6 text-center text-[#1B1A17] shadow-2xl"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(to bottom, transparent, transparent 27px, rgba(35, 57, 91, 0.1) 27px, rgba(35, 57, 91, 0.1) 28px)',
              }}
            >
              <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-[#23395B]">
                Put This Match Down?
              </h3>
              <p className="mt-2 text-xs font-medium text-[#5E5B52]">
                {mode === 'online'
                  ? 'Leaving mid-match awards the victory to your opponent.'
                  : 'Your current round progress will be discarded.'}
              </p>
              <div className="mt-5 flex gap-2.5">
                <button
                  onClick={() => setConfirmExitOpen(false)}
                  className="flex-1 rounded-xl border border-[#23395B] bg-white py-2.5 text-xs font-bold text-[#23395B]"
                >
                  Keep Playing
                </button>
                <button
                  onClick={onExit}
                  className="flex-1 rounded-xl bg-[#C83E2B] py-2.5 text-xs font-bold text-white"
                >
                  Leave Match
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Countdown Overlay */}
        {mode === 'online' && room?.status === 'countdown' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-2xl bg-black/35 backdrop-blur-[2px]">
            <div className="desk-card animate-bounce rounded-2xl px-8 py-4 text-center">
              <div className="text-xs font-bold uppercase tracking-widest text-[var(--brand-primary)]">Get Ready</div>
              <div className="font-display text-3xl font-bold text-ink">DUEL STARTING!</div>
            </div>
          </div>
        )}

        {/* Round Over Banner */}
        {isRoundOver && !isMatchOver && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-2xl bg-black/25">
            <div className="desk-card rounded-2xl border-[var(--brand-brass)] px-7 py-4 text-center">
              <div className="font-display text-2xl font-bold text-[var(--brand-brass)] sm:text-3xl">
                {lastRoundWinner === 'draw'
                  ? 'DOUBLE RING-OUT!'
                  : `${lastRoundWinner === 0 ? p0Info.name : p1Info.name} SCORES A KO!`}
              </div>
              <div className="mt-1 text-xs font-medium text-muted">Resetting pens on desk...</div>
            </div>
          </div>
        )}

        {/* Floating Emote Toast */}
        {visibleEmote && (
          <div
            className={`desk-card pointer-events-none absolute bottom-14 ${
              visibleEmote.playerIndex === 0 ? 'left-4' : 'right-4'
            } flex items-center gap-2 rounded-xl px-3.5 py-2`}
          >
            <span className="text-2xl">{visibleEmote.emote}</span>
            <span className="text-xs font-bold text-ink">{visibleEmote.username}</span>
          </div>
        )}

        {/* Match Results Scorecard Overlay */}
        {isMatchOver && (
          <div className="absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-black/50 p-4 backdrop-blur-sm">
            <div className="desk-card w-full max-w-lg rounded-2xl p-6 text-center shadow-2xl">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--brand-brass)]/40 bg-[var(--brand-brass)]/15 text-[var(--brand-brass)]">
                <Trophy className="h-7 w-7" />
              </div>

              <div className="text-xs font-bold uppercase tracking-widest text-[var(--brand-brass)]">
                Match Complete
              </div>
              <h2 className="font-display mt-1 text-3xl font-bold text-ink">
                {matchWinner === 'draw'
                  ? 'Draw Match!'
                  : `${matchWinner === 0 ? p0Info.name : p1Info.name} Wins!`}
              </h2>
              <p className="mt-1 text-sm text-muted">
                Final Score: <strong className="text-[var(--brand-indigo)]">{p0Info.score}</strong> —{' '}
                <strong className="text-[var(--brand-primary)]">{p1Info.score}</strong> on {arena.name}
              </p>

              {mode === 'online' && room?.eloResults && room.mode === 'quick_ranked' && (
                <div className="desk-inset mt-4 rounded-xl p-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-[var(--brand-indigo)]">
                    Ranked ELO Update
                  </div>
                  <div className="mt-1 flex items-center justify-center gap-3 font-mono-num text-lg font-bold text-ink">
                    <span>
                      {(myIndex === 0 ? room.eloResults.playerA : room.eloResults.playerB).eloBefore}
                    </span>
                    <span className="text-subtle">→</span>
                    <span>
                      {(myIndex === 0 ? room.eloResults.playerA : room.eloResults.playerB).eloAfter}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-sm ${
                        (myIndex === 0 ? room.eloResults.playerA : room.eloResults.playerB).delta >= 0
                          ? 'bg-[var(--brand-pine-soft)] text-[var(--brand-pine)]'
                          : 'bg-[var(--brand-danger-soft)] text-[var(--brand-danger)]'
                      }`}
                    >
                      {(myIndex === 0 ? room.eloResults.playerA : room.eloResults.playerB).delta >= 0 ? '+' : ''}
                      {(myIndex === 0 ? room.eloResults.playerA : room.eloResults.playerB).delta}
                    </span>
                  </div>
                </div>
              )}

              <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
                <div className="desk-inset rounded-xl p-2.5">
                  <div className="text-[11px] text-muted">Total Flicks</div>
                  <div className="font-mono-num text-base font-bold text-ink">{stats.totalShots}</div>
                </div>
                <div className="desk-inset rounded-xl p-2.5">
                  <div className="text-[11px] text-muted">Collisions</div>
                  <div className="font-mono-num text-base font-bold text-[var(--brand-indigo)]">
                    {stats.penCollisions}
                  </div>
                </div>
                <div className="desk-inset rounded-xl p-2.5">
                  <div className="text-[11px] text-muted">Peak Velocity</div>
                  <div className="font-mono-num text-base font-bold text-[var(--brand-brass)]">
                    {Math.round(stats.maxSpeed)}
                  </div>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap gap-3">
                {mode === 'online' ? (
                  <button
                    onClick={onVoteRematch}
                    disabled={Boolean(room?.rematchVotes[myIndex])}
                    className="btn-brand flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold disabled:opacity-55"
                  >
                    <RotateCcw className="h-4 w-4" />
                    {room?.rematchVotes[myIndex]
                      ? 'Rematch Requested...'
                      : room?.rematchVotes[myIndex === 0 ? 1 : 0]
                        ? 'Accept Rematch!'
                        : 'Vote Rematch'}
                  </button>
                ) : (
                  <button
                    onClick={resetOfflineMatch}
                    className="btn-brand flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold"
                  >
                    <RotateCcw className="h-4 w-4" /> Play Again
                  </button>
                )}

                <button
                  onClick={onExit}
                  className="btn-paper flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold"
                >
                  <Home className="h-4 w-4" /> Back to Hub
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Compact Controls Bar */}
      <div className="desk-card flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2 sm:gap-3 sm:px-4 sm:py-2.5">
        <div className="hidden items-center gap-2 text-xs text-muted sm:flex">
          {p0Info.tier && <RankBadge tier={p0Info.tier} elo={p0Info.elo ?? undefined} compact />}
          <span>Drag pen to flick (off-center for spin) • Right-drag / Shift+drag to orbit 3D · Scroll zoom</span>
        </div>

        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
          <div className="desk-inset flex items-center gap-2 rounded-xl px-3 py-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[var(--brand-brass)]" />
            <span className="text-xs font-semibold text-muted">Strike:</span>
            <button
              onClick={() => setHitOffset(-0.75)}
              className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition ${
                hitOffset <= -0.4 ? 'bg-[var(--brand-brass)] text-white' : 'text-ink hover:bg-[var(--bg-card)]'
              }`}
            >
              Tail
            </button>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.05}
              value={hitOffset}
              onChange={(e) => setHitOffset(Number(e.target.value))}
              className="w-20 accent-[var(--brand-primary)] sm:w-24"
              aria-label="Pen strike spin offset"
            />
            <button
              onClick={() => setHitOffset(0)}
              className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition ${
                Math.abs(hitOffset) < 0.2 ? 'bg-[var(--brand-primary)] text-white' : 'text-ink hover:bg-[var(--bg-card)]'
              }`}
            >
              Center
            </button>
            <button
              onClick={() => setHitOffset(0.75)}
              className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition ${
                hitOffset >= 0.4 ? 'bg-[var(--brand-brass)] text-white' : 'text-ink hover:bg-[var(--bg-card)]'
              }`}
            >
              Tip
            </button>
          </div>

          {mode === 'online' && onSendEmote && (
            <div className="desk-inset flex items-center gap-1 rounded-xl px-2 py-1">
              {EMOTES.map((em) => (
                <button
                  key={em}
                  onClick={() => onSendEmote(em)}
                  className="rounded-lg px-1.5 py-0.5 text-base transition hover:scale-125 hover:bg-[var(--bg-card)]"
                  title="Send quick reaction"
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          <button
            onClick={handleRequestExit}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--brand-danger)]/35 bg-[var(--brand-danger-soft)] px-3 py-1.5 text-xs font-bold text-[var(--brand-danger)]"
          >
            <Flag className="h-3.5 w-3.5" />
            {mode === 'online' && !isMatchOver ? 'Forfeit' : 'Exit'}
          </button>
        </div>
      </div>
    </div>
  );
}
