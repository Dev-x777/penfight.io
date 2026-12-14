import { AI_OPPONENTS } from '@shared/ai';
import { getArenaById, OFFICIAL_ARENAS } from '@shared/arenas';
import { FREE_STARTER_PEN_IDS, getPenById, PENS } from '@shared/pens';
import type { AIDifficulty, ArenaConfig, LobbySummary, UserProfile } from '@shared/types';
import {
  Bot,
  Check,
  Globe,
  IndianRupee,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Map as MapIcon,
  Moon,
  PenTool,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Sun,
  Swords,
  Trophy,
  User as UserIcon,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, setStoredToken } from './api/client';
import { useMultiplayerSocket } from './api/useMultiplayerSocket';
import { soundEngine } from './audio/soundEngine';
import { ArenaBuilderModal } from './components/ArenaBuilderModal';
import { ArenasView } from './components/ArenasView';
import { ArmoryView } from './components/ArmoryView';
import { AuthModal } from './components/AuthModal';
import { BrandMark } from './components/BrandMark';
import { LeaderboardView } from './components/LeaderboardView';
import { LobbyRoomView } from './components/LobbyRoomView';
import { MatchArenaView } from './components/MatchArenaView';
import { ProfileView } from './components/ProfileView';
import { RankBadge } from './components/RankBadge';
import { UsernameModal } from './components/UsernameModal';
import { ArenaThumbnailCanvas, PenPreviewCanvas } from './game/ArenaThumbnailCanvas';

type NavTab = 'play' | 'arenas' | 'armory' | 'leaderboard' | 'profile';
type PenFilter = 'all' | 'starter' | 'animated';
type ThemeMode = 'light' | 'dark';

export function App() {
  const [tab, setTab] = useState<NavTab>('play');
  const [penFilter, setPenFilter] = useState<PenFilter>('all');
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('pf_theme');
      if (saved === 'dark' || saved === 'light') return saved;
      return 'light';
    } catch {
      return 'light';
    }
  });

  const [user, setUser] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [usernameModalOpen, setUsernameModalOpen] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);

  const [customArenas, setCustomArenas] = useState<ArenaConfig[]>([]);
  const [selectedArenaId, setSelectedArenaId] = useState<string>(() => {
    try {
      return localStorage.getItem('pf_selected_arena') || 'school-desk';
    } catch {
      return 'school-desk';
    }
  });
  const [equippedPenId, setEquippedPenId] = useState<string>('classic-bic');
  const [aiDifficulty, setAiDifficulty] = useState<AIDifficulty>('medium');
  const [roundsToWin, setRoundsToWin] = useState<number>(3);

  const [offlineMatch, setOfflineMatch] = useState<{
    mode: 'ai' | 'local';
    arena: ArenaConfig;
    roundsToWin: number;
    difficulty: AIDifficulty;
  } | null>(null);

  const [lobbies, setLobbies] = useState<LobbySummary[]>([]);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [viewedProfileUsername, setViewedProfileUsername] = useState<string | null>(null);
  const [muted, setMuted] = useState(() => soundEngine.isMuted());

  const mp = useMultiplayerSocket(user?.id ?? null);

  // Sync light/dark theme attribute cleanly
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('pf_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const loadInitialData = useCallback(async () => {
    try {
      const me = await api.getMe();
      if (me.user) {
        setUser(me.user);
        setEquippedPenId(me.user.equippedPenId);
        if (!me.user.username) {
          setUsernameModalOpen(true);
        }
      } else {
        setStoredToken(null);
      }
    } catch {
      // unauthenticated
    }
    try {
      const arenasRes = await api.getCustomArenas();
      setCustomArenas(arenasRes.arenas);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  const refreshLobbies = useCallback(async () => {
    try {
      const res = await api.getLobbies();
      setLobbies(res.lobbies);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (tab === 'play' && !mp.room && !offlineMatch) {
      refreshLobbies();
      const id = window.setInterval(refreshLobbies, 5000);
      return () => window.clearInterval(id);
    }
  }, [tab, mp.room, offlineMatch, refreshLobbies]);

  const selectedArena = getArenaById(selectedArenaId, customArenas);

  useEffect(() => {
    try {
      localStorage.setItem('pf_selected_arena', selectedArenaId);
    } catch {
      // ignore
    }
  }, [selectedArenaId]);

  const selectedPen = getPenById(user?.equippedPenId ?? equippedPenId);

  const requireSignedInReady = (): boolean => {
    if (!user) {
      setAuthModalOpen(true);
      return false;
    }
    if (!user.username) {
      setUsernameModalOpen(true);
      return false;
    }
    return true;
  };

  const handleSelectPen = async (penId: string) => {
    soundEngine.playUiClick();
    setEquippedPenId(penId);
    if (user) {
      try {
        const res = await api.updateProfile({ equippedPenId: penId });
        setUser(res.user);
      } catch {
        // ignore
      }
    }
  };

  const handleSavedCustomArena = (arena: ArenaConfig) => {
    setCustomArenas((prev) => {
      const exists = prev.some((a) => a.id === arena.id);
      return exists ? prev.map((a) => (a.id === arena.id ? arena : a)) : [arena, ...prev];
    });
    setSelectedArenaId(arena.id);
  };

  const handleDeleteCustomArena = async (id: string) => {
    try {
      await api.deleteCustomArena(id);
      setCustomArenas((prev) => prev.filter((a) => a.id !== id));
      if (selectedArenaId === id) setSelectedArenaId('school-desk');
    } catch {
      // ignore
    }
  };

  const startSoloOrLocal = (mode: 'ai' | 'local', arenaOverride?: ArenaConfig) => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    setOfflineMatch({
      mode,
      arena: arenaOverride ?? selectedArena,
      roundsToWin,
      difficulty: aiDifficulty,
    });
  };

  const handleQuickMatch = (mode: 'quick_ranked' | 'quick_casual') => {
    soundEngine.unlock();
    if (!requireSignedInReady()) return;
    mp.joinQueue(mode, selectedArena.isCustom ? undefined : selectedArena.id);
  };

  const handleCreateLobby = (isPrivate: boolean) => {
    soundEngine.unlock();
    if (!requireSignedInReady()) return;
    mp.createRoom(selectedArena.id, {
      customArena: selectedArena.isCustom ? selectedArena : undefined,
      roundsToWin,
      isPrivate,
    });
  };

  const handleJoinByCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCodeInput.trim()) return;
    if (!requireSignedInReady()) return;
    mp.joinRoom(joinCodeInput.trim().toUpperCase());
  };

  const handleLogout = async () => {
    mp.leaveRoom();
    mp.leaveQueue();
    await api.logout();
    setUser(null);
  };

  const toggleMute = () => {
    const next = !muted;
    soundEngine.setMuted(next);
    setMuted(next);
  };

  const toggleTheme = () => {
    soundEngine.playUiClick();
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = next;
      return next;
    });
  };

  const inOnlineLobby = mp.room && mp.room.status === 'waiting';
  const inOnlineMatch = mp.room && mp.room.status !== 'waiting';

  return (
    <div className="paper-canvas-bg min-h-screen flex flex-col">
      {/* Header */}
      <header className="desk-header sticky top-0 z-30">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button
            onClick={() => {
              if (!inOnlineMatch && !offlineMatch) setTab('play');
            }}
            className="flex items-center gap-2.5 text-left"
          >
            <BrandMark className="h-10 w-10 shrink-0 shadow-[0_2px_0_var(--brand-primary-lip)] rounded-xl" />
            <div>
              <div className="font-display text-xl font-extrabold leading-none tracking-tight text-ink">
                PenFight <span className="text-[var(--brand-primary)]">Arena</span>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-muted">
                <span
                  className={`h-2 w-2 rounded-full ${
                    mp.connected ? 'bg-[var(--brand-pine)]' : 'bg-[var(--brand-brass)]'
                  }`}
                />
                <span>{mp.onlineCount} online</span>
              </div>
            </div>
          </button>

          {!inOnlineMatch && !inOnlineLobby && !offlineMatch && (
            <nav className="order-3 grid w-full grid-cols-5 gap-1 pt-1 md:order-2 md:flex md:w-auto md:items-center md:pt-0">
              {(
                [
                  ['play', 'Play', 'Play', Swords],
                  ['arenas', 'Arenas', 'Arenas', MapIcon],
                  ['armory', 'Armory', 'Armory', PenTool],
                  ['leaderboard', 'Leaderboard', 'Ranks', Trophy],
                  ['profile', 'Profile', 'Profile', UserIcon],
                ] as const
              ).map(([id, label, shortLabel, Icon]) => (
                <button
                  key={id}
                  onClick={() => {
                    soundEngine.playUiClick();
                    if (id === 'profile') setViewedProfileUsername(null);
                    setTab(id);
                  }}
                  className={`inline-flex flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1.5 text-[11px] font-bold transition md:flex-row md:gap-1.5 md:px-3.5 md:py-2 md:text-sm ${
                    tab === id
                      ? 'bg-[var(--bg-inset)] text-[var(--brand-primary)] ring-1 ring-[var(--border-card)]'
                      : 'text-muted hover:bg-[var(--bg-hover)] hover:text-ink'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="hidden md:inline">{label}</span>
                  <span className="md:hidden">{shortLabel}</span>
                </button>
              ))}
            </nav>
          )}

          <div className="order-2 flex items-center gap-2 md:order-3">
            {/* Dark / Light Mode Toggle */}
            <button
              onClick={toggleTheme}
              className="btn-paper rounded-xl p-2.5"
              title={theme === 'dark' ? 'Switch to Daylight Paper' : 'Switch to Midnight Study (Dark Mode)'}
              aria-label="Toggle dark mode"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-[var(--brand-brass)]" />
              ) : (
                <Moon className="h-4 w-4 text-[var(--brand-indigo)]" />
              )}
            </button>

            <button
              onClick={toggleMute}
              className="btn-paper rounded-xl p-2.5"
              title={muted ? 'Unmute audio' : 'Mute audio'}
              aria-label="Toggle audio"
            >
              {muted ? (
                <VolumeX className="h-4 w-4 text-[var(--brand-danger)]" />
              ) : (
                <Volume2 className="h-4 w-4 text-[var(--brand-indigo)]" />
              )}
            </button>

            {user ? (
              <div className="desk-inset flex items-center gap-2 rounded-xl py-1 pl-1.5 pr-2">
                <button
                  onClick={() => {
                    if (!inOnlineMatch && !inOnlineLobby && !offlineMatch) {
                      setViewedProfileUsername(user.username);
                      setTab('profile');
                    }
                  }}
                  className="flex items-center gap-2 text-left"
                >
                  <img
                    src={user.avatarUrl}
                    alt={user.username || user.displayName}
                    className="h-8 w-8 rounded-lg border border-[var(--border-card)]"
                  />
                  <div className="hidden sm:block">
                    <div className="text-xs font-bold leading-tight text-ink">
                      {user.username || user.displayName}
                    </div>
                    <div className="font-mono-num text-[10px] font-bold text-[var(--brand-brass)]">
                      {user.elo} ELO • ₹{user.walletBalanceRs}
                    </div>
                  </div>
                </button>
                <button
                  onClick={handleLogout}
                  className="ml-0.5 rounded-lg p-1.5 text-muted hover:bg-[var(--bg-card)] hover:text-[var(--brand-danger)]"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setAuthModalOpen(true)}
                className="btn-brand inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold sm:text-sm"
              >
                <LogIn className="h-4 w-4" /> Sign in with Google
              </button>
            )}
          </div>
        </div>
      </header>

      {mp.wsError && (
        <div className="mx-auto mt-3 flex max-w-xl items-center justify-between gap-3 rounded-xl border border-[var(--brand-danger)]/40 bg-[var(--brand-danger-soft)] px-4 py-2.5 text-sm font-medium text-[var(--brand-danger)] shadow-sm">
          <span>{mp.wsError}</span>
          <button onClick={mp.clearError} className="hover:opacity-75">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <main className="flex-1 px-4 py-6 sm:px-6">
        {inOnlineMatch && mp.room ? (
          <MatchArenaView
            mode="online"
            arena={mp.room.arena}
            roundsToWin={mp.room.roundsToWin}
            currentUser={user}
            playerPenId={selectedPen.id}
            room={mp.room}
            activeShot={mp.activeShot}
            opponentAim={mp.opponentAim}
            lastEmote={mp.lastEmote}
            onClearShot={mp.clearShot}
            onSendAim={mp.sendAim}
            onSendShot={mp.sendShot}
            onSendEmote={mp.sendEmote}
            onVoteRematch={mp.voteRematch}
            onExit={() => {
              mp.leaveRoom();
              loadInitialData();
            }}
          />
        ) : inOnlineLobby && mp.room && user ? (
          <LobbyRoomView
            room={mp.room}
            currentUser={user}
            customArenas={customArenas}
            themeKey={theme}
            onSetReady={mp.setReady}
            onSelectPen={mp.selectPen}
            onUpdateSettings={mp.updateRoomSettings}
            onLeave={mp.leaveRoom}
          />
        ) : offlineMatch ? (
          <MatchArenaView
            mode={offlineMatch.mode}
            arena={offlineMatch.arena}
            roundsToWin={offlineMatch.roundsToWin}
            currentUser={user}
            playerPenId={selectedPen.id}
            aiDifficulty={offlineMatch.difficulty}
            onExit={() => setOfflineMatch(null)}
            onUserUpdated={(u) => setUser(u)}
          />
        ) : tab === 'arenas' ? (
          <ArenasView
            selectedArenaId={selectedArena.id}
            customArenas={customArenas}
            currentUserId={user?.id}
            themeKey={theme}
            onSelectArena={(a) => {
              soundEngine.playUiClick();
              setSelectedArenaId(a.id);
            }}
            onOpenBuilder={() => setBuilderOpen(true)}
            onDeleteCustomArena={handleDeleteCustomArena}
            onPlayNow={(a) => {
              setSelectedArenaId(a.id);
              startSoloOrLocal('ai', a);
            }}
          />
        ) : tab === 'armory' ? (
          <ArmoryView
            equippedPenId={selectedPen.id}
            user={user}
            onSelectPen={handleSelectPen}
            onUserUpdated={(u) => {
              setUser(u);
              setEquippedPenId(u.equippedPenId);
            }}
            onRequireSignIn={() => setAuthModalOpen(true)}
          />
        ) : tab === 'leaderboard' ? (
          <LeaderboardView
            currentUsername={user?.username}
            onSelectUsername={(uname) => {
              setViewedProfileUsername(uname);
              setTab('profile');
            }}
          />
        ) : tab === 'profile' ? (
          <ProfileView
            username={viewedProfileUsername}
            currentUser={user}
            themeKey={theme}
            onSelectUsername={(uname) => setViewedProfileUsername(uname)}
            onUserUpdated={(u) => setUser(u)}
            onBack={viewedProfileUsername ? () => setTab('leaderboard') : undefined}
            onRequireSignIn={() => setAuthModalOpen(true)}
          />
        ) : (
          <div className="mx-auto max-w-6xl space-y-6">
            {/* Hero Desk Showcase (Classic Composition) */}
            <div className="desk-card grid grid-cols-1 gap-6 rounded-2xl p-6 lg:grid-cols-12">
              <div className="flex flex-col justify-between gap-5 lg:col-span-7">
                <div>
                  <div className="desk-inset inline-flex items-center gap-2 rounded-md px-2.5 py-1 text-xs font-bold text-muted">
                    <span>Real-Time Physics Tabletop Brawler</span>
                  </div>
                  <h1 className="font-display mt-3 text-3xl font-extrabold tracking-tight text-ink sm:text-5xl">
                    Flick. Spin. <span className="text-[var(--brand-primary)]">Knock Them Off!</span>
                  </h1>
                  <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-muted sm:text-base">
                    Authentic 3D pen collisions, off-center spin torque, classroom desk obstacles, and real-time
                    server-synchronized 1v1 duels.
                  </p>
                </div>

                {/* Active Loadout Strip */}
                <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                  <button
                    onClick={() => {
                      document.getElementById('home-stadiums')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="btn-paper flex items-center gap-3 rounded-xl px-3.5 py-2 text-left"
                  >
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-subtle">Active Arena</div>
                      <div className="text-sm font-bold text-ink">{selectedArena.name}</div>
                    </div>
                    <span className="desk-inset rounded-md px-2 py-0.5 text-xs font-bold text-[var(--brand-primary)]">
                      Change
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      document.getElementById('home-pens')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="btn-paper flex items-center gap-3 rounded-xl px-3.5 py-2 text-left"
                  >
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-subtle">Equipped Pen</div>
                      <div className="text-sm font-bold text-ink">{selectedPen.name}</div>
                    </div>
                    <span className="desk-inset rounded-md px-2 py-0.5 text-xs font-bold text-[var(--brand-brass)]">
                      Armory
                    </span>
                  </button>

                  {user && (
                    <div className="flex items-center gap-2">
                      <RankBadge tier={user.rankTier} elo={user.elo} />
                      <button
                        onClick={() => setTab('armory')}
                        className="desk-inset inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-mono-num text-xs font-bold text-[var(--brand-pine)]"
                      >
                        <Wallet className="h-3.5 w-3.5" /> ₹{user.walletBalanceRs}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="desk-inset flex flex-col justify-between gap-2.5 rounded-2xl p-3 lg:col-span-5">
                <ArenaThumbnailCanvas arena={selectedArena} themeKey={theme} />
                <div className="flex items-center justify-between gap-2 px-1">
                  <div
                    className={`rounded-lg px-2 ${
                      selectedPen.animationStyle !== 'none' ? 'bg-[#191815]' : ''
                    }`}
                  >
                    <PenPreviewCanvas penId={selectedPen.id} alwaysSpin className="w-40" />
                  </div>
                  <button
                    onClick={() => setBuilderOpen(true)}
                    className="btn-paper inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold"
                  >
                    <Plus className="h-3.5 w-3.5 text-[var(--brand-brass)]" /> Custom Stadium
                  </button>
                </div>
              </div>
            </div>

            {/* Classic 3-Column Mode Cards (Online Matchmaking | VS AI Duel | Custom Rooms & 2P) */}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {/* Card 1: Online Matchmaking */}
              <div className="desk-card flex flex-col justify-between rounded-2xl p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-card)] bg-[var(--bg-inset)] text-[var(--brand-primary)]">
                      <Globe className="h-5 w-5" />
                    </div>
                    <span className="rounded-md bg-[var(--brand-indigo-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--brand-indigo)]">
                      Server-Synced
                    </span>
                  </div>
                  <h2 className="font-display mt-4 text-xl font-bold text-ink">Online Matchmaking</h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted">
                    Queue against live opponents worldwide. Ranked matches adjust your global ELO and earn ₹15 + ₹5 per
                    KO!
                  </p>
                </div>

                {mp.queueStatus.inQueue ? (
                  <div className="desk-inset mt-5 rounded-xl p-4 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-[var(--brand-primary)]" />
                    <div className="mt-1.5 text-xs font-bold text-ink">
                      Searching {mp.queueStatus.mode === 'quick_ranked' ? 'Ranked 1v1' : 'Casual 1v1'}...
                    </div>
                    <div className="mt-0.5 font-mono-num text-[11px] text-muted">
                      {mp.queueStatus.waitSeconds}s • In queue: {mp.queueStatus.queueSize}
                    </div>
                    <button
                      onClick={mp.leaveQueue}
                      className="mt-2.5 w-full rounded-lg border border-[var(--brand-danger)]/40 bg-[var(--brand-danger-soft)] py-1.5 text-xs font-bold text-[var(--brand-danger)]"
                    >
                      Cancel Search
                    </button>
                  </div>
                ) : (
                  <div className="mt-5 space-y-2.5">
                    <button
                      onClick={() => handleQuickMatch('quick_ranked')}
                      className="btn-brand flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold sm:text-sm"
                    >
                      <Shield className="h-4 w-4" /> Find Ranked Match (ELO)
                    </button>
                    <button
                      onClick={() => handleQuickMatch('quick_casual')}
                      className="btn-paper flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold sm:text-sm"
                    >
                      <Swords className="h-4 w-4 text-muted" /> Find Casual Match
                    </button>
                  </div>
                )}
              </div>

              {/* Card 2: VS AI Duel */}
              <div className="desk-card flex flex-col justify-between rounded-2xl p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-card)] bg-[var(--bg-inset)] text-[var(--brand-brass)]">
                      <Bot className="h-5 w-5" />
                    </div>
                    <span className="rounded-md bg-[var(--brand-brass)]/15 px-2.5 py-1 text-[11px] font-bold text-[var(--brand-brass)]">
                      Single Player
                    </span>
                  </div>
                  <h2 className="font-display mt-4 text-xl font-bold text-ink">VS AI Duel</h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted">
                    Challenge physics-simulating bots across 4 difficulty tiers on any arena or custom stadium.
                  </p>

                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {(['easy', 'medium', 'hard', 'insane'] as const).map((diff) => (
                      <button
                        key={diff}
                        onClick={() => setAiDifficulty(diff)}
                        className={`rounded-xl border p-2 text-left transition ${
                          aiDifficulty === diff
                            ? 'border-[var(--brand-brass)] bg-[var(--brand-brass)]/14'
                            : 'border-[var(--border-card)] bg-[var(--bg-inset)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <div className="text-[11px] font-extrabold capitalize text-ink">{diff}</div>
                        <div className="truncate text-[10px] font-medium text-muted">
                          {AI_OPPONENTS[diff].name}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-muted">Match Length:</span>
                    <div className="desk-inset flex items-center gap-1 rounded-lg p-0.5 text-[11px]">
                      {[1, 2, 3, 5].map((n) => (
                        <button
                          key={n}
                          onClick={() => setRoundsToWin(n)}
                          className={`rounded-md px-2 py-0.5 font-mono-num font-bold ${
                            roundsToWin === n
                              ? 'bg-[var(--brand-brass)] text-white shadow-sm'
                              : 'text-muted hover:text-ink'
                          }`}
                        >
                          FT{n}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    onClick={() => startSoloOrLocal('ai')}
                    className="btn-brass flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold sm:text-sm"
                  >
                    <Play className="h-4 w-4" /> Fight {AI_OPPONENTS[aiDifficulty].name}
                  </button>
                </div>
              </div>

              {/* Card 3: Custom Rooms & 2P */}
              <div className="desk-card flex flex-col justify-between rounded-2xl p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-card)] bg-[var(--bg-inset)] text-[var(--brand-pine)]">
                      <Users className="h-5 w-5" />
                    </div>
                    <span className="rounded-md bg-[var(--brand-pine-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--brand-pine)]">
                      Friends &amp; Local
                    </span>
                  </div>
                  <h2 className="font-display mt-4 text-xl font-bold text-ink">Custom Rooms &amp; 2P</h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted">
                    Host a custom stadium room with friends or play 2-player pass-and-play right here.
                  </p>

                  <form onSubmit={handleJoinByCode} className="mt-3.5 flex gap-2">
                    <input
                      type="text"
                      maxLength={8}
                      placeholder="ROOM CODE (E.G. INK42X)"
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                      className="desk-input min-w-0 flex-1 rounded-xl px-3 py-2 font-mono-num text-xs font-bold uppercase tracking-wider"
                    />
                    <button type="submit" className="btn-brand rounded-xl px-3.5 py-2 text-xs font-bold">
                      Join
                    </button>
                  </form>
                </div>

                <div className="mt-4 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => handleCreateLobby(false)}
                      className="btn-paper rounded-xl py-2 text-xs font-bold"
                    >
                      Host Public Room
                    </button>
                    <button
                      onClick={() => handleCreateLobby(true)}
                      className="btn-paper rounded-xl py-2 text-xs font-bold"
                    >
                      Host Private Code
                    </button>
                  </div>
                  <button
                    onClick={() => startSoloOrLocal('local')}
                    className="btn-paper flex w-full items-center justify-center gap-1.5 rounded-xl border-[var(--brand-indigo)]/30 py-2 text-xs font-bold text-[var(--brand-indigo)]"
                  >
                    <Users className="h-3.5 w-3.5" /> Local 2P Pass &amp; Play
                  </button>
                </div>
              </div>
            </div>

            {/* Different 3D Pens Showcase directly on Landing Page */}
            <section id="home-pens" className="desk-card rounded-2xl p-5 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-bold text-ink sm:text-2xl">
                    3D Pen Collection
                  </h2>
                  <p className="text-xs text-muted">
                    Click any starter 3D model to equip now, or unlock ₹25–₹100 animated Signature Pens.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="desk-inset flex items-center gap-1 rounded-xl p-1 text-xs">
                    {(
                      [
                        ['all', 'All Pens'],
                        ['starter', 'Starters'],
                        ['animated', 'Signature FX'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        onClick={() => setPenFilter(id)}
                        className={`rounded-lg px-2.5 py-1 font-bold transition ${
                          penFilter === id
                            ? 'bg-[var(--bg-card)] text-ink shadow-sm'
                            : 'text-muted hover:text-ink'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => setTab('armory')}
                    className="btn-paper rounded-xl px-3 py-1.5 text-xs font-bold text-[var(--brand-primary)]"
                  >
                    Full Armory →
                  </button>
                </div>
              </div>

              {(() => {
                const ownedSet = new Set(user?.ownedPenIds ?? FREE_STARTER_PEN_IDS);
                const visiblePens = PENS.filter((p) => {
                  if (penFilter === 'starter') return p.priceRs === 0;
                  if (penFilter === 'animated') return p.priceRs > 0;
                  return true;
                });
                return (
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                    {visiblePens.map((pen) => {
                      const isEquipped = selectedPen.id === pen.id;
                      const isOwned = pen.priceRs === 0 || ownedSet.has(pen.id);
                      const isAnimated = pen.animationStyle !== 'none';
                      return (
                        <button
                          key={pen.id}
                          onClick={() => {
                            if (isOwned) {
                              handleSelectPen(pen.id);
                            } else {
                              soundEngine.playUiClick();
                              setTab('armory');
                            }
                          }}
                          className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition hover:-translate-y-0.5 ${
                            isEquipped
                              ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 ring-1 ring-[var(--brand-primary)]/35'
                              : isAnimated
                                ? 'border-[var(--brand-brass)]/50 bg-[var(--bg-inset)] hover:border-[var(--brand-brass)]'
                                : 'border-[var(--border-card)] bg-[var(--bg-inset)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="rounded bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted border border-[var(--border-card)]">
                                {pen.category}
                              </span>
                              {isEquipped ? (
                                <span className="inline-flex items-center gap-0.5 rounded bg-[var(--brand-primary)] px-2 py-0.5 text-[10px] font-bold text-white">
                                  <Check className="h-3 w-3" /> Equipped
                                </span>
                              ) : isAnimated && !isOwned ? (
                                <span className="inline-flex items-center gap-0.5 rounded bg-[var(--brand-brass)] px-2 py-0.5 font-mono-num text-[10px] font-extrabold text-white">
                                  <IndianRupee className="h-2.5 w-2.5" />
                                  {pen.priceRs}
                                </span>
                              ) : isAnimated ? (
                                <span className="inline-flex items-center gap-1 rounded bg-[var(--brand-pine-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--brand-pine)]">
                                  <Sparkles className="h-2.5 w-2.5" /> Owned
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold text-subtle">Free</span>
                              )}
                            </div>

                            <div
                              className={`my-2.5 flex items-center justify-center rounded-lg py-1.5 ${
                                isAnimated ? 'bg-[#191815]' : 'bg-[var(--bg-card)] border border-[var(--border-card)]'
                              }`}
                            >
                              <PenPreviewCanvas penId={pen.id} className="w-full max-w-[210px]" />
                            </div>

                            <div className="font-display text-base font-bold text-ink">{pen.name}</div>
                            <div className="mt-0.5 line-clamp-1 text-[11px] text-muted">{pen.tagline}</div>
                          </div>

                          <div className="mt-2.5 flex items-center justify-between border-t border-[var(--border-card)] pt-2 text-[10px] font-mono-num text-muted">
                            <span>PWR {pen.powerRating}</span>
                            <span>SPN {pen.spinRating}</span>
                            <span>CTL {pen.controlRating}</span>
                            <span className="font-sans font-bold text-[var(--brand-primary)]">
                              {isEquipped ? 'Active' : isOwned ? 'Equip' : (
                                <span className="inline-flex items-center gap-0.5 text-[var(--brand-brass)]">
                                  <Lock className="h-2.5 w-2.5" /> Shop
                                </span>
                              )}
                            </span>
                          </div>
                        </button>
                      );
                    })}

                    {penFilter === 'all' && (
                      <button
                        onClick={() => setTab('armory')}
                        className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--brand-brass)]/60 bg-[var(--bg-inset)] p-4 text-center transition hover:bg-[var(--bg-hover)]"
                      >
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--brand-brass)]/15 text-[var(--brand-brass)]">
                          <Sparkles className="h-5 w-5" />
                        </div>
                        <div className="font-display text-base font-bold text-ink">Signature Pen Vault</div>
                        <p className="text-[11px] text-muted">
                          Compare 3D stats, preview live FX, or top up wallet in Armory Shop.
                        </p>
                        <span className="btn-brass mt-1 rounded-lg px-3.5 py-1.5 text-xs font-bold">
                          Open Armory →
                        </span>
                      </button>
                    )}
                  </div>
                );
              })()}
            </section>

            {/* Stadiums & Open Lobbies Row */}
            <div id="home-stadiums" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section className="desk-card rounded-2xl p-5 sm:p-6 lg:col-span-8">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-xl font-bold text-ink sm:text-2xl">
                      Stadiums &amp; Desks
                    </h2>
                    <p className="text-xs text-muted">
                      Choose a surface or build your own obstacle course — physics change per desk.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setBuilderOpen(true)}
                      className="btn-brass inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold"
                    >
                      <Plus className="h-3.5 w-3.5" /> Custom Stadium
                    </button>
                    <button
                      onClick={() => setTab('arenas')}
                      className="btn-paper rounded-xl px-3 py-1.5 text-xs font-bold text-[var(--brand-primary)]"
                    >
                      All &amp; Builder →
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  {[...OFFICIAL_ARENAS, ...customArenas.slice(0, 3)].map((a) => {
                    const isSelected = selectedArena.id === a.id;
                    const openSides = Object.values(a.walls).filter((w) => w === 'open').length;
                    return (
                      <div
                        key={a.id}
                        className={`flex flex-col justify-between rounded-xl border p-2.5 transition ${
                          isSelected
                            ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 ring-1 ring-[var(--brand-primary)]/35'
                            : 'border-[var(--border-card)] bg-[var(--bg-inset)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <button
                          onClick={() => {
                            soundEngine.playUiClick();
                            setSelectedArenaId(a.id);
                          }}
                          className="text-left"
                        >
                          <div className="relative overflow-hidden rounded-lg border border-[var(--border-card)]">
                            <ArenaThumbnailCanvas arena={a} themeKey={theme} />
                            <span
                              className={`absolute left-2 top-2 rounded px-1.5 py-0.5 text-[10px] font-bold shadow-sm ${
                                a.isCustom
                                  ? 'bg-[var(--brand-indigo)] text-white'
                                  : 'bg-[var(--bg-card)]/90 text-ink border border-[var(--border-card)]'
                              }`}
                            >
                              {a.isCustom ? 'Custom' : a.difficultyLabel}
                            </span>
                            {isSelected && (
                              <span className="absolute right-2 top-2 inline-flex items-center gap-0.5 rounded bg-[var(--brand-primary)] px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm">
                                <Check className="h-2.5 w-2.5" /> Active
                              </span>
                            )}
                          </div>
                          <div className="mt-2 font-display text-sm font-bold text-ink">{a.name}</div>
                          <div className="truncate text-[11px] text-muted">{a.subtitle}</div>
                        </button>

                        <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--border-card)] pt-2">
                          <span className="font-mono-num text-[10px] text-muted">
                            Grip {a.surfaceFriction.toFixed(1)}x • {openSides}/4 Open
                          </span>
                          <button
                            onClick={() => {
                              setSelectedArenaId(a.id);
                              startSoloOrLocal('ai', a);
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-[var(--brand-primary)] px-2 py-0.5 text-[10px] font-bold text-white transition hover:opacity-90"
                          >
                            <Play className="h-2.5 w-2.5" /> Play
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Right Column: Open Multiplayer Lobbies */}
              <div className="desk-card flex flex-col justify-between rounded-2xl p-5 lg:col-span-4">
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <h2 className="font-display text-lg font-bold text-ink">Open Lobbies</h2>
                      <p className="text-xs text-muted">Join a player-hosted desk</p>
                    </div>
                    <button
                      onClick={refreshLobbies}
                      className="btn-paper inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Refresh
                    </button>
                  </div>

                  {lobbies.length === 0 ? (
                    <div className="desk-inset flex flex-col items-center gap-2.5 rounded-xl px-4 py-8 text-center text-xs text-muted">
                      <span>No open rooms waiting right now.</span>
                      <button
                        onClick={() => handleCreateLobby(false)}
                        className="btn-paper rounded-lg px-3.5 py-1.5 text-xs font-bold text-[var(--brand-primary)]"
                      >
                        + Host Open Room
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {lobbies.map((lobby) => (
                        <div
                          key={lobby.roomCode}
                          className="desk-inset flex items-center justify-between gap-2.5 rounded-xl p-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <img
                              src={lobby.hostAvatarUrl}
                              alt={lobby.hostUsername}
                              className="h-9 w-9 rounded-lg border border-[var(--border-card)]"
                            />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-bold text-ink">{lobby.hostUsername}</div>
                              <div className="truncate text-xs text-muted">
                                {lobby.arenaName} • FT{lobby.roundsToWin}
                              </div>
                            </div>
                          </div>
                          <button
                            onClick={() => {
                              if (!requireSignedInReady()) return;
                              mp.joinRoom(lobby.roomCode);
                            }}
                            className="btn-brand shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold"
                          >
                            Join {lobby.roomCode}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 rounded-xl border border-[var(--border-card)] bg-[var(--bg-inset)] p-3 text-xs text-muted">
                  Tip: Drag back from your pen to aim &amp; spin, and{' '}
                  <strong className="text-ink">Right-drag / Shift+drag</strong> inside any match to orbit 360° around
                  the 3D classroom!
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(loggedUser, needsUsername) => {
          setUser(loggedUser);
          setEquippedPenId(loggedUser.equippedPenId);
          setAuthModalOpen(false);
          if (needsUsername) setUsernameModalOpen(true);
        }}
      />

      <UsernameModal
        open={usernameModalOpen}
        user={user}
        onComplete={(updated) => {
          setUser(updated);
          setUsernameModalOpen(false);
        }}
      />

      <ArenaBuilderModal
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        onSaved={handleSavedCustomArena}
        isSignedIn={Boolean(user?.username)}
        onRequireSignIn={() => {
          setBuilderOpen(false);
          setAuthModalOpen(true);
        }}
        themeKey={theme}
      />
    </div>
  );
}
