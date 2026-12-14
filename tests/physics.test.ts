import { describe, expect, it } from 'vitest';
import { computeAIShot } from '../shared/ai.js';
import { getArenaById, OFFICIAL_ARENAS, sanitizeCustomArena } from '../shared/arenas.js';
import { PENS } from '../shared/pens.js';
import { createInitialPens, evaluateRoundOutcome, simulateShot } from '../shared/physics.js';
import { calculateEloUpdate, getRankTier } from '../shared/rank.js';

describe('PenFight 2D Rigid-Body Physics Engine', () => {
  it('slides cleanly and stops with deterministic physics', () => {
    const arena = getArenaById('school-desk');
    const pens = createInitialPens(arena, 'classic-bic', 'neon-gel');

    const res1 = simulateShot(pens, 0, { angle: 0, power: 0.65, hitOffset: 0 }, arena, true);
    const res2 = simulateShot(pens, 0, { angle: 0, power: 0.65, hitOffset: 0 }, arena, true);

    expect(res1.totalTicks).toBeGreaterThan(20);
    expect(res1.totalTicks).toBeLessThan(350);
    expect(res1.finalPens[0].vx).toBe(0);
    expect(res1.finalPens[0].vy).toBe(0);
    expect(res1.finalPens[0].omega).toBe(0);
    // Exact determinism
    expect(res1.finalPens[0].x).toBe(res2.finalPens[0].x);
    expect(res1.finalPens[0].y).toBe(res2.finalPens[0].y);
    expect(res1.finalPens[0].angle).toBe(res2.finalPens[0].angle);
  });

  it('generates realistic rotation (angular momentum) when hit off-center', () => {
    const arena = getArenaById('school-desk');
    const pens = createInitialPens(arena, 'classic-bic', 'neon-gel');
    // Pen A spawns vertical (angle = pi/2), flick right (angle = 0) at tip (+0.85)
    const res = simulateShot(pens, 0, { angle: 0, power: 0.7, hitOffset: 0.85 }, arena, true);

    const maxOmega = Math.max(...res.frames.map((f) => Math.abs(f.pens[0].omega)));
    expect(maxOmega).toBeGreaterThan(5);
    expect(Math.abs(res.finalPens[0].angle - pens[0].angle)).toBeGreaterThan(0.5);
  });

  it('detects pen-on-pen collision, transfers momentum, and knocks opponent off the desk', () => {
    const arena = getArenaById('wooden-table');
    const pens = createInitialPens(arena, 'brass-fountain', 'carpenter-pencil');
    // Place Pen B near the right edge so a full power hit sends it flying off
    pens[1].x = 770;
    pens[1].y = 320;

    const res = simulateShot(pens, 0, { angle: 0, power: 1.0, hitOffset: 0.1 }, arena, true);

    expect(res.penCollisions).toBeGreaterThanOrEqual(1);
    expect(res.hardestImpact).toBeGreaterThan(200);
    expect(res.finalPens[1].isOut).toBe(true);
    expect(evaluateRoundOutcome(res.finalPens)).toBe('round_a');
  });

  it('glides farther on Wooden Table (low friction) than Study Table felt mat', () => {
    const wooden = getArenaById('wooden-table');
    const study = getArenaById('study-table');

    const wPens = createInitialPens(wooden, 'classic-bic', 'classic-bic');
    wPens[1].y = 560; // move target out of path
    const sPens = createInitialPens(study, 'classic-bic', 'classic-bic');
    sPens[0].y = 310;
    sPens[1].y = 560;

    const wRes = simulateShot(wPens, 0, { angle: 0, power: 0.65, hitOffset: 0 }, wooden, false);
    const sRes = simulateShot(sPens, 0, { angle: 0, power: 0.65, hitOffset: 0 }, study, false);

    const wDist = wRes.finalPens[0].x - wPens[0].x;
    const sDist = sRes.finalPens[0].x - sPens[0].x;
    expect(wDist).toBeGreaterThan(sDist * 1.25);
  });

  it('rebounds off rails/bumpers on guarded walls instead of falling out', () => {
    const arena = getArenaById('classroom');
    const pens = createInitialPens(arena, 'classic-bic', 'classic-bic');
    // Shoot straight up toward Classroom's guarded top chalk-tray rail
    const res = simulateShot(pens, 0, { angle: -Math.PI / 2, power: 0.9, hitOffset: 0 }, arena, true);

    expect(res.finalPens[0].isOut).toBe(false);
    expect(res.events.some((e) => e.type === 'wall_hit')).toBe(true);
    expect(res.finalPens[0].y).toBeGreaterThan(20);
  });

  it('all official arenas are valid and custom arena sanitization prevents completely closed boxes', () => {
    expect(OFFICIAL_ARENAS.length).toBeGreaterThanOrEqual(6);
    const custom = sanitizeCustomArena({
      name: 'Locked Box',
      walls: { top: 'rail', right: 'rail', bottom: 'rail', left: 'rail' },
    });
    const openCount = Object.values(custom.walls).filter((w) => w === 'open').length;
    expect(openCount).toBeGreaterThanOrEqual(1);
  });
});

describe('AI Opponent & Rank/ELO System', () => {
  it('Insane AI consistently finds knockout or high-impact shots', () => {
    const arena = getArenaById('school-desk');
    const pens = createInitialPens(arena, 'classic-bic', 'brass-fountain');
    // Put player pen dangerously near left edge
    pens[0].x = 130;
    pens[0].y = 310;
    pens[1].x = 450;
    pens[1].y = 310;

    const start = performance.now();
    const shot = computeAIShot(pens, 1, arena, 'insane');
    const elapsedMs = performance.now() - start;

    const sim = simulateShot(pens, 1, shot, arena, false);
    expect(elapsedMs).toBeLessThan(200);
    expect(sim.penCollisions).toBeGreaterThanOrEqual(1);
    expect(sim.finalPens[0].isOut).toBe(true);
  });

  it('ELO updates symmetrically and maps rank tiers properly', () => {
    const upd = calculateEloUpdate(1000, 1000, 0, 32);
    expect(upd.deltaA).toBe(16);
    expect(upd.deltaB).toBe(-16);
    expect(getRankTier(1650)).toBe('Grandmaster');
    expect(getRankTier(1000)).toBe('Silver Clip');
  });

  it('animated signature pens are purchase-only strictly priced between ₹25 and ₹100', () => {
    const animated = PENS.filter((p) => p.animationStyle !== 'none');
    expect(animated.length).toBeGreaterThanOrEqual(5);
    for (const pen of animated) {
      expect(pen.priceRs).toBeGreaterThanOrEqual(25);
      expect(pen.priceRs).toBeLessThanOrEqual(100);
    }
  });
});
