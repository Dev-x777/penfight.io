import { getPenById } from './pens.js';
import { evaluateRoundOutcome, getPenEndpoints, simulateShot } from './physics.js';
import type { AIDifficulty, ArenaConfig, PenState, ShotInput } from './types.js';

export interface AIProfile {
  difficulty: AIDifficulty;
  name: string;
  title: string;
  penId: string;
  description: string;
}

export const AI_OPPONENTS: Record<AIDifficulty, AIProfile> = {
  easy: {
    difficulty: 'easy',
    name: 'Scribble Bot',
    title: 'Class Rookie',
    penId: 'carpenter-pencil',
    description: 'Plays loose casual flicks and occasionally over-shoots edges.',
  },
  medium: {
    difficulty: 'medium',
    name: 'Ruler Rick',
    title: 'Study Tactician',
    penId: 'classic-bic',
    description: 'Aims solidly for knockouts and avoids obvious self-ring-outs.',
  },
  hard: {
    difficulty: 'hard',
    name: 'Fountain Vega',
    title: 'Desk Champion',
    penId: 'neon-gel',
    description: 'Uses spin shots, edge traps, and rebound angles with precision.',
  },
  insane: {
    difficulty: 'insane',
    name: 'Grandmaster Nib',
    title: 'Ink Singularity',
    penId: 'brass-fountain',
    description: 'Physics-simulated perfection. Punishes any exposed edge ruthlessly.',
  },
};

function distanceToNearestOpenEdge(x: number, y: number, arena: ArenaConfig): number {
  let minD = 9999;
  if (arena.walls.left === 'open') minD = Math.min(minD, x);
  if (arena.walls.right === 'open') minD = Math.min(minD, arena.width - x);
  if (arena.walls.top === 'open') minD = Math.min(minD, y);
  if (arena.walls.bottom === 'open') minD = Math.min(minD, arena.height - y);
  return minD;
}

function scoreOutcome(
  pensBefore: [PenState, PenState],
  pensAfter: [PenState, PenState],
  aiIndex: 0 | 1,
  arena: ArenaConfig,
  penCollisions: number,
  hardestImpact: number,
  totalTicks: number
): number {
  const targetIndex: 0 | 1 = aiIndex === 0 ? 1 : 0;
  const outcome = evaluateRoundOutcome(pensAfter);

  const aiWonRound = (aiIndex === 0 && outcome === 'round_a') || (aiIndex === 1 && outcome === 'round_b');
  const aiLostRound = (aiIndex === 0 && outcome === 'round_b') || (aiIndex === 1 && outcome === 'round_a');

  if (aiWonRound) {
    return 12000 - totalTicks * 0.4 + (pensAfter[aiIndex].isOut ? -1500 : 500);
  }
  if (aiLostRound) {
    return -12000;
  }
  if (outcome === 'round_draw') {
    return -3500;
  }

  const aiAfter = pensAfter[aiIndex];
  const targetAfter = pensAfter[targetIndex];
  const targetBefore = pensBefore[targetIndex];

  const targetEdgeBefore = distanceToNearestOpenEdge(targetBefore.x, targetBefore.y, arena);
  const targetEdgeAfter = distanceToNearestOpenEdge(targetAfter.x, targetAfter.y, arena);
  const aiEdgeAfter = distanceToNearestOpenEdge(aiAfter.x, aiAfter.y, arena);

  let score = 0;

  // Reward knocking opponent closer to an open edge
  const edgePush = targetEdgeBefore - targetEdgeAfter;
  score += edgePush * 3.8;
  score += Math.max(0, 260 - targetEdgeAfter) * 2.6;

  // Reward keeping AI pen away from perilous edges
  if (aiEdgeAfter < 45) score -= (45 - aiEdgeAfter) * 22;
  else score += Math.min(aiEdgeAfter, 180) * 0.9;

  // Reward making physical contact & hard impacts
  if (penCollisions > 0) {
    score += 260 + Math.min(hardestImpact, 900) * 0.45;
  } else {
    // Small proximity bonus if no contact was found
    const dist = Math.hypot(aiAfter.x - targetAfter.x, aiAfter.y - targetAfter.y);
    score -= dist * 0.35;
  }

  return score;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function computeAIShot(
  pens: [PenState, PenState],
  aiIndex: 0 | 1,
  arena: ArenaConfig,
  difficulty: AIDifficulty
): ShotInput {
  const targetIndex: 0 | 1 = aiIndex === 0 ? 1 : 0;
  const aiPen = pens[aiIndex];
  const targetPen = pens[targetIndex];
  const targetSpec = getPenById(targetPen.penId);
  const targetEnds = getPenEndpoints(targetPen, targetSpec);

  // Key aim points on opponent: center, tail, tip
  const aimTargets = [
    { x: targetPen.x, y: targetPen.y },
    targetEnds.a,
    targetEnds.b,
  ];

  // Also add lead aim toward nearest open edge push vector
  const centerAngle = Math.atan2(targetPen.y - aiPen.y, targetPen.x - aiPen.x);

  const candidates: ShotInput[] = [];

  if (difficulty === 'easy') {
    const offsets = [-0.28, -0.14, 0, 0.14, 0.28];
    const powers = [0.5, 0.78];
    for (const da of offsets) {
      for (const p of powers) {
        candidates.push({ angle: centerAngle + da, power: p, hitOffset: 0 });
      }
    }
  } else if (difficulty === 'medium') {
    const offsets = [-0.24, -0.11, -0.04, 0, 0.04, 0.11, 0.24];
    const powers = [0.48, 0.72, 0.94];
    for (const da of offsets) {
      for (const p of powers) {
        candidates.push({ angle: centerAngle + da, power: p, hitOffset: 0 });
      }
    }
  } else {
    // Hard & Insane search across center + tips + wider tactical angles & spin offsets
    const baseAngles = new Set<number>();
    for (const pt of aimTargets) {
      const a = Math.atan2(pt.y - aiPen.y, pt.x - aiPen.x);
      for (const d of [-0.14, -0.06, -0.02, 0, 0.02, 0.06, 0.14]) {
        baseAngles.add(Number((a + d).toFixed(3)));
      }
    }
    // Check wall bank angles if top/bottom rails exist
    if (arena.walls.top !== 'open') {
      const mirrorY = -targetPen.y;
      baseAngles.add(Math.atan2(mirrorY - aiPen.y, targetPen.x - aiPen.x));
    }
    if (arena.walls.bottom !== 'open') {
      const mirrorY = arena.height * 2 - targetPen.y;
      baseAngles.add(Math.atan2(mirrorY - aiPen.y, targetPen.x - aiPen.x));
    }

    const powers = difficulty === 'insane' ? [0.42, 0.62, 0.82, 1.0] : [0.5, 0.75, 0.98];
    const spins = difficulty === 'insane' ? [-0.55, 0, 0.55] : [0];

    for (const angle of baseAngles) {
      for (const power of powers) {
        for (const hitOffset of spins) {
          candidates.push({ angle, power, hitOffset });
        }
      }
    }
  }

  let scored: { shot: ShotInput; score: number }[] = candidates.map((shot) => {
    const res = simulateShot(pens, aiIndex, shot, arena, false);
    return {
      shot,
      score: scoreOutcome(pens, res.finalPens, aiIndex, arena, res.penCollisions, res.hardestImpact, res.totalTicks),
    };
  });

  scored.sort((a, b) => b.score - a.score);

  // Refinement pass for Hard and Insane around top candidate
  if (difficulty === 'hard' || difficulty === 'insane') {
    const top = scored[0].shot;
    const fineAngles = [-0.035, -0.014, 0, 0.014, 0.035];
    const finePowers = [-0.08, 0, 0.08];
    const fineSpins = difficulty === 'insane' ? [-0.55, 0, 0.55] : [0];

    for (const da of fineAngles) {
      for (const dp of finePowers) {
        for (const hs of fineSpins) {
          const shot: ShotInput = {
            angle: top.angle + da,
            power: Math.max(0.12, Math.min(1, top.power + dp)),
            hitOffset: hs,
          };
          const res = simulateShot(pens, aiIndex, shot, arena, false);
          const sc = scoreOutcome(
            pens,
            res.finalPens,
            aiIndex,
            arena,
            res.penCollisions,
            res.hardestImpact,
            res.totalTicks
          );
          if (sc > scored[0].score) {
            scored[0] = { shot, score: sc };
          }
        }
      }
    }
  }

  let chosen = scored[0].shot;
  if (difficulty === 'easy') {
    const pool = scored.slice(0, Math.min(3, scored.length));
    chosen = pool[Math.floor(Math.random() * pool.length)].shot;
    return {
      angle: chosen.angle + randRange(-0.18, 0.18),
      power: Math.max(0.2, Math.min(1, chosen.power + randRange(-0.16, 0.14))),
      hitOffset: randRange(-0.3, 0.3),
    };
  }
  if (difficulty === 'medium') {
    return {
      angle: chosen.angle + randRange(-0.065, 0.065),
      power: Math.max(0.18, Math.min(1, chosen.power + randRange(-0.07, 0.07))),
      hitOffset: randRange(-0.15, 0.15),
    };
  }
  if (difficulty === 'hard') {
    return {
      angle: chosen.angle + randRange(-0.02, 0.02),
      power: Math.max(0.14, Math.min(1, chosen.power + randRange(-0.025, 0.025))),
      hitOffset: chosen.hitOffset,
    };
  }

  // Insane
  return {
    angle: chosen.angle + randRange(-0.004, 0.004),
    power: Math.max(0.12, Math.min(1, chosen.power)),
    hitOffset: chosen.hitOffset,
  };
}
