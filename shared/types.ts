export interface Vec2 {
  x: number;
  y: number;
}

export type PenCategory = 'ballpoint' | 'gel' | 'fountain' | 'pencil' | 'marker' | 'stylus';

export type PenAnimationStyle = 'none' | 'plasma' | 'flame' | 'sakura' | 'prism' | 'cosmic';

export interface PenSpec {
  id: string;
  name: string;
  tagline: string;
  category: PenCategory;
  length: number; // total visual length in world px
  radius: number; // half-thickness in world px
  mass: number;
  restitution: number; // bounce factor 0..1
  gripBonus: number; // slight friction multiplier (1.0 = neutral)
  powerRating: number; // UI rating 1..10
  spinRating: number; // UI rating 1..10
  controlRating: number; // UI rating 1..10
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  tipColor: string;
  clipColor: string;
  unlockElo: number; // 0 = unlocked for everyone
  priceRs: number; // 0 = free starter; 25..100 = purchase-only animated pen
  animationStyle: PenAnimationStyle;
  fxDescription?: string;
}

export type WallEdgeType = 'open' | 'rail' | 'bumper';

export type ObstacleShape = 'rect' | 'circle';
export type ObstacleMaterial = 'eraser' | 'book' | 'ruler' | 'mug' | 'bumper' | 'pencil_case' | 'lamp_base';

export interface ArenaObstacle {
  id: string;
  shape: ObstacleShape;
  material: ObstacleMaterial;
  label?: string;
  x: number;
  y: number;
  width?: number; // for rect
  height?: number; // for rect
  radius?: number; // for circle
  angle: number; // radians
  restitution: number;
  color: string;
  accentColor?: string;
}

export type ZoneEffect = 'sticky' | 'slick' | 'boost';

export interface SurfaceZone {
  id: string;
  effect: ZoneEffect;
  label?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  frictionMultiplier: number;
  boostVec?: Vec2; // force vector for 'boost' zones
  color: string;
}

export type ArenaTheme =
  | 'school-desk'
  | 'study-table'
  | 'classroom'
  | 'wooden-table'
  | 'neon-stadium'
  | 'ink-bowl'
  | 'custom';

export interface ArenaConfig {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  theme: ArenaTheme;
  width: number;
  height: number;
  cornerRadius: number;
  surfaceFriction: number; // higher = stops faster
  angularFriction: number;
  restitution: number; // multiplier for collisions
  walls: {
    top: WallEdgeType;
    right: WallEdgeType;
    bottom: WallEdgeType;
    left: WallEdgeType;
  };
  obstacles: ArenaObstacle[];
  zones: SurfaceZone[];
  spawnA: { x: number; y: number; angle: number };
  spawnB: { x: number; y: number; angle: number };
  isCustom?: boolean;
  ownerId?: string;
  ownerUsername?: string;
  difficultyLabel: 'Classic' | 'Technical' | 'Fast' | 'Chaotic' | 'Custom';
}

export interface PenState {
  playerIndex: 0 | 1;
  penId: string;
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  omega: number;
  isOut: boolean;
  fellAtTick: number | null;
  zHeight: number; // 0 on table, >0 during collision hop, drops to -205 on classroom floor
  vz: number;
  fallTilt: number;
  tiltAngle?: number; // 3D pitch angle in radians (tips over edge / tumbles while falling)
  tiltOmega?: number;
}

export interface ShotInput {
  angle: number;
  power: number; // 0.08..1.0
  hitOffset: number; // -1.0..1.0 along pen / english
}

export type PhysicsEventType = 'collision' | 'obstacle_hit' | 'wall_hit' | 'ring_out' | 'boost';

export interface PhysicsEvent {
  tick: number;
  type: PhysicsEventType;
  x: number;
  y: number;
  intensity: number; // normalized 0..1+
  material?: string;
  playerIndex?: 0 | 1;
}

export interface SimulationFrame {
  tick: number;
  pens: [PenState, PenState];
  events: PhysicsEvent[];
}

export interface SimulationResult {
  frames: SimulationFrame[];
  finalPens: [PenState, PenState];
  events: PhysicsEvent[];
  maxSpeed: number;
  hardestImpact: number;
  penCollisions: number;
  totalTicks: number;
  outOrder: (0 | 1)[];
}

export type AIDifficulty = 'easy' | 'medium' | 'hard' | 'insane';

export type GameMode = 'ai' | 'local' | 'quick_ranked' | 'quick_casual' | 'private';

export type RankTier =
  | 'Bronze Nib'
  | 'Silver Clip'
  | 'Gold Barrel'
  | 'Platinum Fountain'
  | 'Ink Master'
  | 'Grandmaster';

export interface UserProfile {
  id: string;
  email: string;
  googleSub: string;
  displayName: string;
  username: string | null;
  avatarUrl: string;
  equippedPenId: string;
  ownedPenIds: string[];
  walletBalanceRs: number;
  elo: number;
  wins: number;
  losses: number;
  draws: number;
  knockouts: number;
  totalMatches: number;
  winStreak: number;
  bestStreak: number;
  favoriteArenaId: string;
  createdAt: string;
  rankTier: RankTier;
}

export interface MatchParticipantSummary {
  userId: string | null;
  username: string;
  avatarUrl: string;
  penId: string;
  eloBefore: number;
  eloAfter: number;
  eloDelta: number;
  score: number;
  isBot?: boolean;
}

export interface MatchRecord {
  id: string;
  mode: GameMode;
  arenaId: string;
  arenaName: string;
  winnerSide: 0 | 1 | 'draw';
  roundsToWin: number;
  durationSeconds: number;
  maxSpeed: number;
  hardestImpact: number;
  totalShots: number;
  createdAt: string;
  playerA: MatchParticipantSummary;
  playerB: MatchParticipantSummary;
}

export interface LeaderboardEntry {
  rank: number;
  id: string;
  username: string;
  avatarUrl: string;
  elo: number;
  rankTier: RankTier;
  wins: number;
  losses: number;
  knockouts: number;
  winStreak: number;
  equippedPenId: string;
}

export interface LobbySummary {
  roomCode: string;
  hostUsername: string;
  hostAvatarUrl: string;
  hostElo: number;
  arenaId: string;
  arenaName: string;
  roundsToWin: number;
  isPrivate: boolean;
  playerCount: number;
  status: 'waiting' | 'playing';
  createdAt: string;
}

export interface RoomPlayerInfo {
  playerIndex: 0 | 1;
  userId: string;
  username: string;
  avatarUrl: string;
  elo: number;
  rankTier: RankTier;
  penId: string;
  ready: boolean;
  connected: boolean;
  score: number;
}

export interface RoomStatePayload {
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
  eloResults?: {
    playerA: { eloBefore: number; eloAfter: number; delta: number };
    playerB: { eloBefore: number; eloAfter: number; delta: number };
  };
}

export type ClientWsMessage =
  | { type: 'auth'; token: string }
  | { type: 'join_queue'; mode: 'quick_ranked' | 'quick_casual'; preferredArenaId?: string }
  | { type: 'leave_queue' }
  | { type: 'create_room'; arenaId: string; customArena?: ArenaConfig; roundsToWin?: number; isPrivate?: boolean }
  | { type: 'join_room'; roomCode: string }
  | { type: 'leave_room' }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'update_room_settings'; arenaId: string; customArena?: ArenaConfig; roundsToWin?: number }
  | { type: 'select_pen'; penId: string }
  | { type: 'aim_preview'; angle: number; power: number; hitOffset: number; active: boolean }
  | { type: 'flick_shot'; shot: ShotInput }
  | { type: 'send_emote'; emote: string }
  | { type: 'vote_rematch' }
  | { type: 'forfeit' }
  | { type: 'ping' };

export type ServerWsMessage =
  | { type: 'authenticated'; userId: string; username: string; activeRoomCode?: string }
  | { type: 'error'; message: string; code?: string }
  | { type: 'queue_status'; inQueue: boolean; mode?: 'quick_ranked' | 'quick_casual'; queueSize: number; waitSeconds: number }
  | { type: 'room_state'; room: RoomStatePayload }
  | { type: 'opponent_aim'; playerIndex: 0 | 1; angle: number; power: number; hitOffset: number; active: boolean }
  | {
      type: 'shot_result';
      shooterIndex: 0 | 1;
      shot: ShotInput;
      frames: SimulationFrame[];
      finalPens: [PenState, PenState];
      events: PhysicsEvent[];
      roundOutcome: 'continue' | 'round_a' | 'round_b' | 'round_draw';
      nextTurn: 0 | 1;
    }
  | { type: 'emote'; playerIndex: 0 | 1; username: string; emote: string }
  | { type: 'player_connection'; playerIndex: 0 | 1; connected: boolean }
  | { type: 'online_count'; count: number }
  | { type: 'pong' };
