import { OFFICIAL_ARENAS } from '@shared/arenas';
import { FREE_STARTER_PEN_IDS, getPenById, PENS } from '@shared/pens';
import type { ArenaConfig, MatchRecord, UserProfile } from '@shared/types';
import { ArrowLeft, Calendar, Check, Edit3, History, Swords, Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { ArenaThumbnailCanvas, PenPreviewCanvas } from '../game/ArenaThumbnailCanvas';
import { RankBadge } from './RankBadge';

export function ProfileView({
  username,
  currentUser,
  themeKey,
  onSelectUsername,
  onUserUpdated,
  onBack,
  onRequireSignIn,
}: {
  username: string | null;
  currentUser: UserProfile | null;
  themeKey: string;
  onSelectUsername: (username: string) => void;
  onUserUpdated: (user: UserProfile) => void;
  onBack?: () => void;
  onRequireSignIn: () => void;
}) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [customArenas, setCustomArenas] = useState<ArenaConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [savedFlag, setSavedFlag] = useState(false);

  const targetUsername = username || currentUser?.username || null;
  const isOwn = Boolean(
    currentUser?.username && targetUsername && currentUser.username.toLowerCase() === targetUsername.toLowerCase()
  );

  useEffect(() => {
    if (!targetUsername) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .getPublicProfile(targetUsername)
      .then((res) => {
        if (cancelled) return;
        setProfile(res.profile);
        setMatches(res.matches);
        setCustomArenas(res.customArenas);
        setEditName(res.profile.displayName);
      })
      .catch(() => {
        if (!cancelled) setProfile(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [targetUsername]);

  if (!targetUsername) {
    return (
      <div className="desk-card mx-auto max-w-xl rounded-2xl p-8 text-center">
        <Trophy className="mx-auto mb-3 h-10 w-10 text-[var(--brand-brass)]" />
        <h2 className="font-display text-2xl font-bold text-ink">Sign in to View Your Profile</h2>
        <p className="mt-2 text-sm text-muted">
          Track your ELO rating, knockouts, ₹ wallet balance, custom stadiums, and match history.
        </p>
        <button onClick={onRequireSignIn} className="btn-brand mt-5 rounded-xl px-6 py-3 text-sm font-bold">
          Sign In with Google
        </button>
      </div>
    );
  }

  if (loading) {
    return <div className="py-16 text-center text-muted">Loading player profile...</div>;
  }

  if (!profile) {
    return (
      <div className="desk-card mx-auto max-w-xl rounded-2xl p-8 text-center">
        <h2 className="font-display text-2xl font-bold text-ink">Player Not Found</h2>
        {onBack && (
          <button onClick={onBack} className="btn-paper mt-4 rounded-xl px-4 py-2 text-sm font-bold">
            Go Back
          </button>
        )}
      </div>
    );
  }

  const totalDecided = profile.wins + profile.losses;
  const winRate = totalDecided > 0 ? Math.round((profile.wins / totalDecided) * 100) : 0;
  const ownedSet = new Set(profile.ownedPenIds ?? FREE_STARTER_PEN_IDS);
  const ownedPens = PENS.filter((p) => p.priceRs === 0 || ownedSet.has(p.id));

  const handleSavePrefs = async (updates: { equippedPenId?: string; favoriteArenaId?: string; displayName?: string }) => {
    try {
      const res = await api.updateProfile(updates);
      setProfile(res.user);
      onUserUpdated(res.user);
      setEditing(false);
      setSavedFlag(true);
      setTimeout(() => setSavedFlag(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {onBack && (
        <button onClick={onBack} className="btn-paper inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold">
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
      )}

      <div className="desk-card rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <img
              src={profile.avatarUrl}
              alt={profile.username || ''}
              className="h-20 w-20 rounded-2xl border border-[var(--border-card)]"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-3xl font-bold text-ink">{profile.username}</h1>
                <RankBadge tier={profile.rankTier} elo={profile.elo} />
                {savedFlag && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--brand-pine-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--brand-pine)]">
                    <Check className="h-3.5 w-3.5" /> Saved
                  </span>
                )}
              </div>

              {editing ? (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    value={editName}
                    maxLength={40}
                    onChange={(e) => setEditName(e.target.value)}
                    className="desk-input rounded-lg px-2.5 py-1 text-sm"
                  />
                  <button
                    onClick={() => handleSavePrefs({ displayName: editName })}
                    className="btn-brand rounded-lg px-3 py-1 text-xs font-bold"
                  >
                    Save
                  </button>
                </div>
              ) : (
                <div className="mt-1 flex items-center gap-2 text-sm text-muted">
                  <span>{profile.displayName}</span>
                  {isOwn && (
                    <button
                      onClick={() => setEditing(true)}
                      className="text-subtle hover:text-[var(--brand-primary)]"
                      title="Edit display name"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <span>•</span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5" /> Joined {new Date(profile.createdAt).toLocaleDateString()}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div
            className={`rounded-xl border border-[var(--border-card)] p-3 ${
              getPenById(profile.equippedPenId).animationStyle !== 'none' ? 'bg-[#191815]' : 'desk-inset'
            }`}
          >
            <div
              className={`mb-1 text-[11px] font-bold uppercase tracking-wider ${
                getPenById(profile.equippedPenId).animationStyle !== 'none' ? 'text-[#ACA495]' : 'text-muted'
              }`}
            >
              Signature Pen:{' '}
              <span className="text-[var(--brand-brass)]">{getPenById(profile.equippedPenId).name}</span>
            </div>
            <PenPreviewCanvas penId={profile.equippedPenId} />
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'Ranked ELO', value: profile.elo, accent: 'text-[var(--brand-indigo)]' },
            { label: 'Wins / Losses', value: `${profile.wins} / ${profile.losses}`, accent: 'text-ink' },
            { label: 'Win Rate', value: `${winRate}%`, accent: 'text-[var(--brand-pine)]' },
            { label: 'Knockouts', value: profile.knockouts, accent: 'text-[var(--brand-brass)]' },
            { label: 'Win Streak', value: profile.winStreak, accent: 'text-[var(--brand-primary)]' },
            { label: 'Wallet', value: isOwn ? `₹${profile.walletBalanceRs}` : `${ownedPens.length} Pens`, accent: 'text-[var(--brand-pine)]' },
          ].map((stat) => (
            <div key={stat.label} className="desk-inset rounded-xl p-3.5">
              <div className="text-xs font-medium text-muted">{stat.label}</div>
              <div className={`font-mono-num mt-1 text-xl font-bold ${stat.accent}`}>{stat.value}</div>
            </div>
          ))}
        </div>

        {isOwn && (
          <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[var(--border-card)] pt-5 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted">
                Quick-Switch Owned Pen
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ownedPens.map((pen) => (
                  <button
                    key={pen.id}
                    onClick={() => handleSavePrefs({ equippedPenId: pen.id })}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      profile.equippedPenId === pen.id
                        ? 'bg-[var(--brand-primary)] text-white'
                        : 'border border-[var(--border-card)] bg-[var(--bg-inset)] text-ink'
                    }`}
                  >
                    {pen.name}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted">
                Favorite Arena
              </label>
              <div className="flex flex-wrap gap-1.5">
                {OFFICIAL_ARENAS.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => handleSavePrefs({ favoriteArenaId: a.id })}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      profile.favoriteArenaId === a.id
                        ? 'bg-[var(--brand-brass)] text-white'
                        : 'border border-[var(--border-card)] bg-[var(--bg-inset)] text-ink'
                    }`}
                  >
                    {a.name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {customArenas.length > 0 && (
        <div className="desk-card rounded-2xl p-6">
          <h2 className="font-display mb-4 text-xl font-bold text-ink">Custom Stadiums Created</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {customArenas.map((arena) => (
              <div key={arena.id} className="desk-inset overflow-hidden rounded-xl p-3">
                <ArenaThumbnailCanvas arena={arena} themeKey={themeKey} />
                <div className="mt-2.5 font-bold text-ink">{arena.name}</div>
                <div className="text-xs text-muted">
                  {arena.obstacles.length} props • Friction {arena.surfaceFriction}x
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="desk-card rounded-2xl p-6">
        <div className="mb-4 flex items-center gap-2">
          <History className="h-5 w-5 text-[var(--brand-primary)]" />
          <h2 className="font-display text-xl font-bold text-ink">Match History</h2>
        </div>

        {matches.length === 0 ? (
          <div className="desk-inset rounded-xl py-10 text-center text-sm text-muted">
            No completed matches recorded yet. Hit the desk and score your first knockout!
          </div>
        ) : (
          <div className="space-y-2.5">
            {matches.map((m) => {
              const isSideA = m.playerA.userId === profile.id;
              const me = isSideA ? m.playerA : m.playerB;
              const opp = isSideA ? m.playerB : m.playerA;
              const won = (isSideA && m.winnerSide === 0) || (!isSideA && m.winnerSide === 1);
              const drew = m.winnerSide === 'draw';

              return (
                <div
                  key={m.id}
                  className="desk-inset flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-14 rounded-lg py-1 text-center text-xs font-extrabold uppercase ${
                        won
                          ? 'bg-[var(--brand-pine-soft)] text-[var(--brand-pine)]'
                          : drew
                            ? 'bg-[var(--bg-card)] text-muted'
                            : 'bg-[var(--brand-danger-soft)] text-[var(--brand-danger)]'
                      }`}
                    >
                      {won ? 'WIN' : drew ? 'DRAW' : 'LOSS'}
                    </span>

                    <img
                      src={opp.avatarUrl}
                      alt={opp.username}
                      className="h-9 w-9 rounded-lg border border-[var(--border-card)]"
                    />
                    <div>
                      <div className="flex items-center gap-2 text-sm font-bold text-ink">
                        <span className="font-normal text-muted">vs</span>
                        {opp.isBot ? (
                          <span>{opp.username}</span>
                        ) : (
                          <button
                            onClick={() => onSelectUsername(opp.username)}
                            className="hover:text-[var(--brand-primary)] hover:underline"
                          >
                            {opp.username}
                          </button>
                        )}
                      </div>
                      <div className="text-xs text-muted">
                        {m.arenaName} • {m.mode.replace('_', ' ')} • {m.totalShots} shots
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <div className="font-mono-num text-base font-bold text-ink">
                        {me.score} - {opp.score}
                      </div>
                      <div className="text-[11px] text-subtle">{m.durationSeconds}s</div>
                    </div>

                    {m.mode === 'quick_ranked' ? (
                      <span
                        className={`min-w-[54px] rounded-lg px-2.5 py-1 text-center font-mono-num text-xs font-bold ${
                          me.eloDelta >= 0
                            ? 'bg-[var(--brand-pine-soft)] text-[var(--brand-pine)]'
                            : 'bg-[var(--brand-danger-soft)] text-[var(--brand-danger)]'
                        }`}
                      >
                        {me.eloDelta >= 0 ? '+' : ''}
                        {me.eloDelta}
                      </span>
                    ) : (
                      <span className="inline-flex min-w-[54px] items-center justify-center rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-2 py-1 text-[11px] font-semibold text-muted">
                        <Swords className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
