import type { RankTier } from './types.js';

export function getRankTier(elo: number): RankTier {
  if (elo >= 1600) return 'Grandmaster';
  if (elo >= 1400) return 'Ink Master';
  if (elo >= 1225) return 'Platinum Fountain';
  if (elo >= 1075) return 'Gold Barrel';
  if (elo >= 950) return 'Silver Clip';
  return 'Bronze Nib';
}

export function calculateEloUpdate(
  eloA: number,
  eloB: number,
  outcome: 0 | 1 | 'draw',
  kFactor = 32
): {
  eloAfterA: number;
  eloAfterB: number;
  deltaA: number;
  deltaB: number;
} {
  const expectedA = 1 / (1 + Math.pow(10, (eloB - eloA) / 400));
  const expectedB = 1 - expectedA;

  const scoreA = outcome === 0 ? 1 : outcome === 1 ? 0 : 0.5;
  const scoreB = 1 - scoreA;

  const deltaA = Math.round(kFactor * (scoreA - expectedA));
  const deltaB = Math.round(kFactor * (scoreB - expectedB));

  return {
    eloAfterA: Math.max(100, eloA + deltaA),
    eloAfterB: Math.max(100, eloB + deltaB),
    deltaA,
    deltaB,
  };
}
