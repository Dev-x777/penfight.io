import type { RankTier } from '@shared/types';
import { Award, Crown, Flame, Shield, Sparkles, Trophy } from 'lucide-react';

const TIER_STYLES: Record<RankTier, { cls: string; icon: typeof Trophy }> = {
  'Bronze Nib': {
    cls: 'bg-[#C26A2D]/15 text-[#9A4B18] border-[#C26A2D]/35',
    icon: Shield,
  },
  'Silver Clip': {
    cls: 'bg-[var(--bg-inset)] text-muted border-[var(--border-card)]',
    icon: Award,
  },
  'Gold Barrel': {
    cls: 'bg-[var(--brand-brass)]/15 text-[var(--brand-brass)] border-[var(--brand-brass)]/35',
    icon: Trophy,
  },
  'Platinum Fountain': {
    cls: 'bg-[var(--brand-indigo-soft)] text-[var(--brand-indigo)] border-[var(--brand-indigo)]/35',
    icon: Sparkles,
  },
  'Ink Master': {
    cls: 'bg-[var(--brand-pine-soft)] text-[var(--brand-pine)] border-[var(--brand-pine)]/35',
    icon: Flame,
  },
  Grandmaster: {
    cls: 'bg-[var(--brand-danger-soft)] text-[var(--brand-primary)] border-[var(--brand-primary)]/40',
    icon: Crown,
  },
};

export function RankBadge({ tier, elo, compact = false }: { tier: RankTier; elo?: number; compact?: boolean }) {
  const style = TIER_STYLES[tier] ?? TIER_STYLES['Bronze Nib'];
  const Icon = style.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-bold ${style.cls}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {!compact && <span>{tier}</span>}
      {typeof elo === 'number' && <span className="font-mono-num opacity-95">{elo}</span>}
    </span>
  );
}
