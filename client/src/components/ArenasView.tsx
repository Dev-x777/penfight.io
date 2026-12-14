import { OFFICIAL_ARENAS } from '@shared/arenas';
import type { ArenaConfig } from '@shared/types';
import { Check, Play, Plus, Trash2 } from 'lucide-react';
import { ArenaThumbnailCanvas } from '../game/ArenaThumbnailCanvas';

interface ArenasViewProps {
  selectedArenaId: string;
  customArenas: ArenaConfig[];
  currentUserId?: string | null;
  themeKey: string;
  onSelectArena: (arena: ArenaConfig) => void;
  onOpenBuilder: () => void;
  onDeleteCustomArena: (arenaId: string) => void;
  onPlayNow: (arena: ArenaConfig) => void;
}

export function ArenasView({
  selectedArenaId,
  customArenas,
  currentUserId,
  themeKey,
  onSelectArena,
  onOpenBuilder,
  onDeleteCustomArena,
  onPlayNow,
}: ArenasViewProps) {
  const all = [...OFFICIAL_ARENAS, ...customArenas];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-card)] pb-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-ink">Arenas &amp; Stadiums</h1>
          <p className="mt-1 text-sm text-muted">
            Each surface changes sliding friction, rebound elasticity, props, and open drop-off edges.
          </p>
        </div>
        <button
          onClick={onOpenBuilder}
          className="btn-brass inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold"
        >
          <Plus className="h-4 w-4" /> Create Custom Stadium
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {all.map((arena) => {
          const isSelected = arena.id === selectedArenaId;
          const openSides = Object.values(arena.walls).filter((w) => w === 'open').length;
          return (
            <div
              key={arena.id}
              className={`desk-card flex flex-col justify-between rounded-2xl p-4 transition ${
                isSelected ? 'border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/20' : ''
              }`}
            >
              <div>
                <div className="relative overflow-hidden rounded-xl border border-[var(--border-card)] bg-[var(--bg-inset)]">
                  <ArenaThumbnailCanvas arena={arena} themeKey={themeKey} />
                  <div className="absolute left-2.5 top-2.5">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-bold shadow-sm ${
                        arena.isCustom
                          ? 'bg-[var(--brand-indigo)] text-white'
                          : 'border border-[var(--border-card)] bg-[var(--bg-card)]/95 text-ink'
                      }`}
                    >
                      {arena.isCustom ? 'Custom Stadium' : arena.difficultyLabel}
                    </span>
                  </div>
                  {isSelected && (
                    <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-[var(--brand-primary)] px-2 py-0.5 text-[11px] font-bold text-white shadow-sm">
                      <Check className="h-3 w-3" /> Active
                    </span>
                  )}
                </div>

                <div className="mt-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-display text-xl font-bold text-ink">{arena.name}</h3>
                      <p className="text-xs font-semibold text-[var(--brand-primary)]">{arena.subtitle}</p>
                    </div>
                    {arena.isCustom && arena.ownerId === currentUserId && (
                      <button
                        onClick={() => onDeleteCustomArena(arena.id)}
                        className="rounded-lg p-1.5 text-subtle hover:bg-[var(--brand-danger-soft)] hover:text-[var(--brand-danger)]"
                        title="Delete custom stadium"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted">{arena.description}</p>
                </div>

                <div className="desk-inset mt-3 grid grid-cols-3 gap-2 rounded-xl p-2.5 text-center text-[11px]">
                  <div>
                    <div className="text-muted">Grip</div>
                    <div className="font-mono-num font-bold text-ink">{arena.surfaceFriction.toFixed(2)}x</div>
                  </div>
                  <div>
                    <div className="text-muted">Bounce</div>
                    <div className="font-mono-num font-bold text-[var(--brand-brass)]">
                      {arena.restitution.toFixed(2)}x
                    </div>
                  </div>
                  <div>
                    <div className="text-muted">Open Edges</div>
                    <div className="font-mono-num font-bold text-[var(--brand-danger)]">{openSides}/4</div>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex gap-2">
                <button
                  onClick={() => onSelectArena(arena)}
                  className={`flex-1 rounded-xl py-2 text-xs font-bold transition ${
                    isSelected
                      ? 'border border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/12 text-[var(--brand-primary)]'
                      : 'btn-paper'
                  }`}
                >
                  {isSelected ? 'Selected' : 'Select Arena'}
                </button>
                <button
                  onClick={() => onPlayNow(arena)}
                  className="btn-brand inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold"
                >
                  <Play className="h-3.5 w-3.5" /> Play Solo
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
