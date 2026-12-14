import { FREE_STARTER_PEN_IDS, PENS } from '@shared/pens';
import type { ArenaConfig, RoomStatePayload, UserProfile } from '@shared/types';
import { OFFICIAL_ARENAS } from '@shared/arenas';
import { Check, Copy, DoorOpen, Play, ShieldCheck, Swords } from 'lucide-react';
import { useState } from 'react';
import { ArenaThumbnailCanvas, PenPreviewCanvas } from '../game/ArenaThumbnailCanvas';
import { RankBadge } from './RankBadge';

interface LobbyRoomViewProps {
  room: RoomStatePayload;
  currentUser: UserProfile;
  customArenas: ArenaConfig[];
  themeKey: string;
  onSetReady: (ready: boolean) => void;
  onSelectPen: (penId: string) => void;
  onUpdateSettings: (arenaId: string, customArena?: ArenaConfig, roundsToWin?: number) => void;
  onLeave: () => void;
}

export function LobbyRoomView({
  room,
  currentUser,
  customArenas,
  themeKey,
  onSetReady,
  onSelectPen,
  onUpdateSettings,
  onLeave,
}: LobbyRoomViewProps) {
  const [copied, setCopied] = useState(false);

  const me = room.players.find((p) => p?.userId === currentUser.id) ?? null;
  const isHost = room.hostUserId === currentUser.id;
  const allArenas = [...OFFICIAL_ARENAS, ...customArenas];
  const ownedSet = new Set(currentUser.ownedPenIds ?? FREE_STARTER_PEN_IDS);
  const ownedPens = PENS.filter((p) => p.priceRs === 0 || ownedSet.has(p.id));

  const handleCopy = () => {
    navigator.clipboard?.writeText(room.roomCode).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="desk-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--brand-primary)] text-white shadow-[0_2px_0_var(--brand-primary-lip)]">
            <Swords className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-2xl font-bold text-ink">Match Lobby</h2>
              <span className="desk-inset rounded-md px-2.5 py-0.5 text-xs font-bold uppercase text-[var(--brand-primary)]">
                {room.isPrivate ? 'Private' : 'Public'}
              </span>
            </div>
            <p className="text-xs text-muted">Share the room code with a friend or wait for a challenger</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={handleCopy}
            className="btn-paper flex items-center gap-2 rounded-xl px-4 py-2 font-mono-num text-base font-bold tracking-widest text-[var(--brand-primary)]"
          >
            <span>{room.roomCode}</span>
            {copied ? <Check className="h-4 w-4 text-[var(--brand-pine)]" /> : <Copy className="h-4 w-4" />}
          </button>

          <button
            onClick={onLeave}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--brand-danger)]/40 bg-[var(--brand-danger-soft)] px-4 py-2 text-sm font-bold text-[var(--brand-danger)]"
          >
            <DoorOpen className="h-4 w-4" /> Leave
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {[0, 1].map((idx) => {
          const p = room.players[idx];
          const isMe = p?.userId === currentUser.id;
          return (
            <div
              key={idx}
              className={`desk-card relative rounded-2xl p-5 transition ${
                p?.ready ? 'border-[var(--brand-pine)] ring-2 ring-[var(--brand-pine)]/20' : ''
              }`}
            >
              <div className="mb-3 flex items-center justify-between">
                <span
                  className={`rounded-md px-2.5 py-0.5 text-xs font-bold uppercase ${
                    idx === 0
                      ? 'bg-[var(--brand-indigo-soft)] text-[var(--brand-indigo)]'
                      : 'bg-[var(--brand-danger-soft)] text-[var(--brand-primary)]'
                  }`}
                >
                  Player {idx + 1} {p?.userId === room.hostUserId ? '• Host' : ''}
                </span>
                {p && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold ${
                      p.ready ? 'bg-[var(--brand-pine-soft)] text-[var(--brand-pine)]' : 'bg-[var(--bg-inset)] text-muted'
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {p.ready ? 'READY' : 'NOT READY'}
                  </span>
                )}
              </div>

              {p ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-3">
                    <img
                      src={p.avatarUrl}
                      alt={p.username}
                      className="h-14 w-14 rounded-xl border border-[var(--border-card)]"
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-lg font-bold text-ink">{p.username}</span>
                        {isMe && (
                          <span className="rounded bg-[var(--brand-indigo-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--brand-indigo)]">
                            YOU
                          </span>
                        )}
                      </div>
                      <div className="mt-1">
                        <RankBadge tier={p.rankTier} elo={p.elo} />
                      </div>
                    </div>
                  </div>

                  <div className="desk-inset rounded-xl p-3">
                    <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted">Equipped Pen</div>
                    <PenPreviewCanvas penId={p.penId} />
                    {isMe && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {ownedPens.map((pen) => (
                          <button
                            key={pen.id}
                            onClick={() => onSelectPen(pen.id)}
                            className={`rounded-lg px-2 py-1 text-xs font-bold transition ${
                              p.penId === pen.id
                                ? 'bg-[var(--brand-primary)] text-white'
                                : 'border border-[var(--border-card)] bg-[var(--bg-card)] text-ink'
                            }`}
                          >
                            {pen.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="desk-inset flex h-44 flex-col items-center justify-center rounded-xl text-center">
                  <div className="mb-2 h-3 w-3 animate-ping rounded-full bg-[var(--brand-primary)]" />
                  <p className="font-bold text-ink">Waiting for opponent...</p>
                  <p className="mt-1 text-xs text-muted">Share code {room.roomCode}</p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="desk-card grid grid-cols-1 gap-5 rounded-2xl p-5 md:grid-cols-12">
        <div className="md:col-span-5">
          <ArenaThumbnailCanvas arena={room.arena} themeKey={themeKey} />
        </div>
        <div className="flex flex-col justify-between gap-4 md:col-span-7">
          <div className="space-y-3">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[var(--brand-primary)]">
                Selected Arena
              </div>
              <h3 className="font-display text-2xl font-bold text-ink">{room.arena.name}</h3>
              <p className="text-xs text-muted">{room.arena.description}</p>
            </div>

            {isHost ? (
              <div className="space-y-3 pt-1">
                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted">
                    Change Arena (Host)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {allArenas.map((a) => (
                      <button
                        key={a.id}
                        onClick={() => onUpdateSettings(a.id, a.isCustom ? a : undefined, room.roundsToWin)}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                          room.arena.id === a.id
                            ? 'bg-[var(--brand-primary)] text-white'
                            : 'border border-[var(--border-card)] bg-[var(--bg-inset)] text-ink'
                        }`}
                      >
                        {a.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted">
                    First to Win (Knockouts)
                  </label>
                  <div className="flex gap-2">
                    {[1, 2, 3, 5].map((n) => (
                      <button
                        key={n}
                        onClick={() =>
                          onUpdateSettings(room.arena.id, room.arena.isCustom ? room.arena : undefined, n)
                        }
                        className={`rounded-lg px-3.5 py-1.5 font-mono-num text-xs font-bold transition ${
                          room.roundsToWin === n
                            ? 'bg-[var(--brand-brass)] text-white'
                            : 'border border-[var(--border-card)] bg-[var(--bg-inset)] text-ink'
                        }`}
                      >
                        {n} KO{n > 1 ? 's' : ''}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="desk-inset rounded-xl px-3.5 py-2.5 text-xs text-ink">
                First to <strong className="text-[var(--brand-brass)]">{room.roundsToWin} KOs</strong> • Host controls
                arena &amp; rules
              </div>
            )}
          </div>

          {me && (
            <button
              onClick={() => onSetReady(!me.ready)}
              disabled={!room.players[0] || !room.players[1]}
              className={`flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-base font-bold transition disabled:opacity-45 ${
                me.ready
                  ? 'border border-[var(--brand-pine)] bg-[var(--brand-pine-soft)] text-[var(--brand-pine)]'
                  : 'btn-brand'
              }`}
            >
              <Play className="h-5 w-5" />
              {!room.players[0] || !room.players[1]
                ? 'Waiting for Second Player...'
                : me.ready
                  ? 'Ready! Waiting for Rival (Click to Unready)'
                  : 'Ready Up & Start Duel!'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
