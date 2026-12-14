import { sanitizeCustomArena } from '@shared/arenas';
import type { ArenaConfig, ArenaObstacle, ArenaTheme, SurfaceZone, WallEdgeType } from '@shared/types';
import { Check, Eraser, Plus, RotateCw, Save, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api/client';
import { ArenaThumbnailCanvas } from '../game/ArenaThumbnailCanvas';

interface ArenaBuilderModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: (arena: ArenaConfig) => void;
  initialArena?: ArenaConfig | null;
  isSignedIn: boolean;
  onRequireSignIn: () => void;
  themeKey: string;
}

const DEFAULT_CUSTOM: ArenaConfig = {
  id: '',
  name: 'My Custom Stadium',
  subtitle: 'Custom Tabletop Arena',
  description: 'Player-crafted PenFight stadium with custom walls and obstacles.',
  theme: 'custom',
  width: 1000,
  height: 620,
  cornerRadius: 48,
  surfaceFriction: 0.9,
  angularFriction: 0.9,
  restitution: 1.04,
  walls: { top: 'bumper', right: 'open', bottom: 'bumper', left: 'open' },
  obstacles: [
    {
      id: 'c-obs-1',
      shape: 'circle',
      material: 'bumper',
      label: 'Center Bumper',
      x: 500,
      y: 310,
      radius: 32,
      angle: 0,
      restitution: 1.24,
      color: '#ec4899',
      accentColor: '#fbcfe8',
    },
  ],
  zones: [],
  spawnA: { x: 220, y: 310, angle: Math.PI / 2 },
  spawnB: { x: 780, y: 310, angle: -Math.PI / 2 },
  isCustom: true,
  difficultyLabel: 'Custom',
};

export function ArenaBuilderModal({
  open,
  onClose,
  onSaved,
  initialArena,
  isSignedIn,
  onRequireSignIn,
  themeKey,
}: ArenaBuilderModalProps) {
  const [draft, setDraft] = useState<ArenaConfig>(() =>
    initialArena ? structuredClone(initialArena) : structuredClone(DEFAULT_CUSTOM)
  );
  const [placeTool, setPlaceTool] = useState<'bumper' | 'eraser' | 'book' | 'mug' | 'sticky' | 'slick'>('bumper');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const toggleWall = (side: keyof ArenaConfig['walls']) => {
    const order: WallEdgeType[] = ['open', 'rail', 'bumper'];
    const cur = draft.walls[side];
    const next = order[(order.indexOf(cur) + 1) % order.length];
    setDraft((prev) => ({
      ...prev,
      walls: { ...prev.walls, [side]: next },
    }));
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width;
    const ry = (e.clientY - rect.top) / rect.height;
    const worldX = Math.max(95, Math.min(draft.width - 95, Math.round(rx * (draft.width + 220) - 110)));
    const worldY = Math.max(85, Math.min(draft.height - 85, Math.round(ry * (draft.height + 220) - 110)));

    if (placeTool === 'sticky' || placeTool === 'slick') {
      if (draft.zones.length >= 4) {
        setError('Max 4 surface zones per stadium.');
        return;
      }
      const z: SurfaceZone = {
        id: `z-${Date.now()}`,
        effect: placeTool,
        label: placeTool === 'sticky' ? 'Sticky Zone' : 'Slick Patch',
        x: worldX,
        y: worldY,
        width: 170,
        height: 130,
        angle: 0,
        frictionMultiplier: placeTool === 'sticky' ? 1.65 : 0.48,
        color: placeTool === 'sticky' ? '#f59e0b' : '#22d3ee',
      };
      setError(null);
      setDraft((prev) => ({ ...prev, zones: [...prev.zones, z] }));
      return;
    }

    if (draft.obstacles.length >= 8) {
      setError('Max 8 obstacles per stadium.');
      return;
    }

    let obs: ArenaObstacle;
    if (placeTool === 'bumper') {
      obs = {
        id: `o-${Date.now()}`,
        shape: 'circle',
        material: 'bumper',
        label: 'Bumper',
        x: worldX,
        y: worldY,
        radius: 28,
        angle: 0,
        restitution: 1.25,
        color: '#ec4899',
        accentColor: '#fbcfe8',
      };
    } else if (placeTool === 'mug') {
      obs = {
        id: `o-${Date.now()}`,
        shape: 'circle',
        material: 'mug',
        label: 'Coffee Mug',
        x: worldX,
        y: worldY,
        radius: 34,
        angle: 0,
        restitution: 0.95,
        color: '#f8fafc',
        accentColor: '#78350f',
      };
    } else if (placeTool === 'eraser') {
      obs = {
        id: `o-${Date.now()}`,
        shape: 'rect',
        material: 'eraser',
        label: 'Eraser',
        x: worldX,
        y: worldY,
        width: 78,
        height: 36,
        angle: 0.25,
        restitution: 1.08,
        color: '#f472b6',
        accentColor: '#3b82f6',
      };
    } else {
      obs = {
        id: `o-${Date.now()}`,
        shape: 'rect',
        material: 'book',
        label: 'Notebook',
        x: worldX,
        y: worldY,
        width: 115,
        height: 75,
        angle: -0.15,
        restitution: 0.78,
        color: '#0f766e',
        accentColor: '#99f6e4',
      };
    }

    setError(null);
    setDraft((prev) => ({ ...prev, obstacles: [...prev.obstacles, obs] }));
  };

  const handleSave = async () => {
    const clean = sanitizeCustomArena({
      ...draft,
      id: draft.id || `custom-${Date.now()}`,
    });

    if (!isSignedIn) {
      onSaved(clean);
      onClose();
      return;
    }

    try {
      setSaving(true);
      setError(null);
      const res = await api.saveCustomArena(clean);
      onSaved(res.arena);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save custom stadium.');
    } finally {
      setSaving(false);
    }
  };

  const previewArena = sanitizeCustomArena(draft);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 backdrop-blur-sm">
      <div className="desk-card flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-card)] bg-[var(--bg-inset)] px-5 py-4">
          <div>
            <h2 className="font-display text-xl font-bold text-ink sm:text-2xl">Custom Stadium Designer</h2>
            <p className="text-xs text-muted">
              Click on the drafting canvas to place props, toggle open vs bouncy edges, and tune desk grip
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-muted hover:bg-[var(--bg-card)] hover:text-ink"
            aria-label="Close stadium designer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted">Place Item:</span>
              {(
                [
                  ['bumper', 'Bumper'],
                  ['eraser', 'Eraser'],
                  ['book', 'Text Book'],
                  ['mug', 'Coffee Mug'],
                  ['sticky', 'Sticky Zone'],
                  ['slick', 'Slick Patch'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setPlaceTool(key)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    placeTool === key
                      ? 'bg-[var(--brand-primary)] text-white'
                      : 'border border-[var(--border-card)] bg-[var(--bg-inset)] text-ink'
                  }`}
                >
                  <Plus className="mr-1 inline h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            <div
              onClick={handleCanvasClick}
              className="cursor-crosshair overflow-hidden rounded-xl border-2 border-dashed border-[var(--brand-primary)]/45 bg-[var(--bg-inset)] transition hover:border-[var(--brand-primary)]"
              title="Click anywhere on the table to place the selected item"
            >
              <ArenaThumbnailCanvas arena={previewArena} showPens={false} themeKey={themeKey} />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span>
                Obstacles: <strong className="text-ink">{draft.obstacles.length}/8</strong> • Zones:{' '}
                <strong className="text-ink">{draft.zones.length}/4</strong>
              </span>
              <div className="flex gap-2">
                {draft.obstacles.length > 0 && (
                  <button
                    onClick={() =>
                      setDraft((p) => ({
                        ...p,
                        obstacles: p.obstacles.map((o, idx) =>
                          idx === p.obstacles.length - 1 ? { ...o, angle: o.angle + 0.35 } : o
                        ),
                      }))
                    }
                    className="btn-paper inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold"
                  >
                    <RotateCw className="h-3.5 w-3.5" /> Rotate Last
                  </button>
                )}
                <button
                  onClick={() => setDraft((p) => ({ ...p, obstacles: p.obstacles.slice(0, -1) }))}
                  disabled={draft.obstacles.length === 0}
                  className="btn-paper inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold disabled:opacity-40"
                >
                  <Eraser className="h-3.5 w-3.5" /> Undo Prop
                </button>
                <button
                  onClick={() => setDraft((p) => ({ ...p, obstacles: [], zones: [] }))}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--brand-danger)]/40 bg-[var(--brand-danger-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--brand-danger)]"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-muted">Stadium Name</label>
              <input
                type="text"
                maxLength={36}
                value={draft.name}
                onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                className="desk-input w-full rounded-xl px-3.5 py-2.5 text-sm font-bold"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-muted">Surface Theme</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['custom', 'Slate Studio'],
                    ['ink-bowl', 'Ink Bowl'],
                    ['neon-stadium', 'Tournament'],
                    ['school-desk', 'School Desk'],
                    ['wooden-table', 'Mahogany'],
                    ['study-table', 'Walnut'],
                  ] as [ArenaTheme, string][]
                ).map(([theme, label]) => (
                  <button
                    key={theme}
                    onClick={() => setDraft((p) => ({ ...p, theme }))}
                    className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                      draft.theme === theme
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/12 text-[var(--brand-primary)]'
                        : 'border-[var(--border-card)] bg-[var(--bg-inset)] text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted">
                Perimeter Walls (Click to Cycle)
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['top', 'bottom', 'left', 'right'] as const).map((side) => {
                  const w = draft.walls[side];
                  return (
                    <button
                      key={side}
                      onClick={() => toggleWall(side)}
                      className="btn-paper flex items-center justify-between rounded-xl px-3 py-2 text-xs font-bold capitalize"
                    >
                      <span>{side}</span>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] uppercase ${
                          w === 'open'
                            ? 'bg-[var(--brand-danger-soft)] text-[var(--brand-danger)]'
                            : w === 'bumper'
                              ? 'bg-[var(--brand-brass)]/15 text-[var(--brand-brass)]'
                              : 'bg-[var(--bg-inset)] text-muted'
                        }`}
                      >
                        {w}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="desk-inset space-y-3 rounded-xl p-3.5">
              <div>
                <div className="mb-1 flex justify-between text-xs font-medium">
                  <span className="text-muted">Surface Friction</span>
                  <span className="font-mono-num font-bold text-[var(--brand-primary)]">
                    {draft.surfaceFriction.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.45}
                  step={0.05}
                  value={draft.surfaceFriction}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setDraft((p) => ({ ...p, surfaceFriction: v, angularFriction: v }));
                  }}
                  className="w-full accent-[var(--brand-primary)]"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs font-medium">
                  <span className="text-muted">Corner Roundness</span>
                  <span className="font-mono-num font-bold text-[var(--brand-primary)]">{draft.cornerRadius}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={120}
                  step={8}
                  value={draft.cornerRadius}
                  onChange={(e) => setDraft((p) => ({ ...p, cornerRadius: Number(e.target.value) }))}
                  className="w-full accent-[var(--brand-primary)]"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs font-medium">
                  <span className="text-muted">Collision Bounciness</span>
                  <span className="font-mono-num font-bold text-[var(--brand-primary)]">
                    {draft.restitution.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.8}
                  max={1.22}
                  step={0.02}
                  value={draft.restitution}
                  onChange={(e) => setDraft((p) => ({ ...p, restitution: Number(e.target.value) }))}
                  className="w-full accent-[var(--brand-primary)]"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-[var(--brand-danger)]/40 bg-[var(--brand-danger-soft)] px-3 py-2 text-xs text-[var(--brand-danger)]">
                {error}
              </div>
            )}

            {!isSignedIn && (
              <div className="flex items-center justify-between rounded-xl border border-[var(--brand-brass)]/40 bg-[var(--brand-brass)]/12 px-3 py-2 text-xs text-[var(--brand-brass)]">
                <span>Sign in to save to your profile, or test locally right away.</span>
                <button onClick={onRequireSignIn} className="ml-2 shrink-0 font-bold underline">
                  Sign in
                </button>
              </div>
            )}

            <button
              onClick={handleSave}
              disabled={saving}
              className="btn-brand flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold"
            >
              {saving ? (
                'Saving...'
              ) : isSignedIn ? (
                <>
                  <Save className="h-4 w-4" /> Save &amp; Select Stadium
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" /> Use Custom Stadium Now
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
