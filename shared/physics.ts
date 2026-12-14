import { getPenById } from './pens.js';
import type {
  ArenaConfig,
  ArenaObstacle,
  PenSpec,
  PenState,
  PhysicsEvent,
  ShotInput,
  SimulationFrame,
  SimulationResult,
  Vec2,
} from './types.js';

export const SIM_FPS = 60;
export const FRAME_DT = 1 / SIM_FPS;
export const SUBSTEPS = 4;
export const SUB_DT = FRAME_DT / SUBSTEPS;
export const MAX_SIM_FRAMES = 420; // 7 seconds max per shot

const MAX_FLICK_IMPULSE = 1220;
const MIN_FLICK_POWER = 0.08;
const BASE_LINEAR_VISCOUS = 0.72;
const BASE_LINEAR_COULOMB = 415;
const BASE_ANGULAR_VISCOUS = 1.25;
const BASE_ANGULAR_COULOMB = 7.8;

const STOP_LIN_SPEED = 5.0;
const STOP_ANG_SPEED = 0.085;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dot(ax: number, ay: number, bx: number, by: number): number {
  return ax * bx + ay * by;
}

export function getPenMassAndInertia(spec: PenSpec): { mass: number; inertia: number; halfSeg: number } {
  const halfSeg = Math.max(8, (spec.length - spec.radius * 2) * 0.5);
  const mass = spec.mass;
  const inertia = (1 / 12) * mass * (spec.length * spec.length * 0.74 + 4 * spec.radius * spec.radius);
  return { mass, inertia, halfSeg };
}

export function getPenEndpoints(pen: PenState, spec: PenSpec): { a: Vec2; b: Vec2; dir: Vec2; halfSeg: number } {
  const { halfSeg } = getPenMassAndInertia(spec);
  const cos = Math.cos(pen.angle);
  const sin = Math.sin(pen.angle);
  return {
    a: { x: pen.x - cos * halfSeg, y: pen.y - sin * halfSeg },
    b: { x: pen.x + cos * halfSeg, y: pen.y + sin * halfSeg },
    dir: { x: cos, y: sin },
    halfSeg,
  };
}

export function createInitialPens(arena: ArenaConfig, penAId: string, penBId: string): [PenState, PenState] {
  return [
    {
      playerIndex: 0,
      penId: penAId,
      x: arena.spawnA.x,
      y: arena.spawnA.y,
      angle: arena.spawnA.angle,
      vx: 0,
      vy: 0,
      omega: 0,
      isOut: false,
      fellAtTick: null,
      zHeight: 0,
      vz: 0,
      fallTilt: 0,
      tiltAngle: 0,
      tiltOmega: 0,
    },
    {
      playerIndex: 1,
      penId: penBId,
      x: arena.spawnB.x,
      y: arena.spawnB.y,
      angle: arena.spawnB.angle,
      vx: 0,
      vy: 0,
      omega: 0,
      isOut: false,
      fellAtTick: null,
      zHeight: 0,
      vz: 0,
      fallTilt: 0,
      tiltAngle: 0,
      tiltOmega: 0,
    },
  ];
}

export function clonePens(pens: [PenState, PenState]): [PenState, PenState] {
  return [{ ...pens[0] }, { ...pens[1] }];
}

export function sanitizeShot(shot: ShotInput): ShotInput {
  const angle = Number.isFinite(shot.angle) ? shot.angle : 0;
  const power = clamp(Number.isFinite(shot.power) ? shot.power : 0.5, MIN_FLICK_POWER, 1.0);
  const hitOffset = clamp(Number.isFinite(shot.hitOffset) ? shot.hitOffset : 0, -1.0, 1.0);
  return { angle, power, hitOffset };
}

/**
 * Applies a flick impulse at the strike offset along the pen spine (plus subtle lateral english
 * if flicked straight along the barrel), naturally transferring both linear velocity and torque.
 */
export function applyFlickToPen(pen: PenState, shotInput: ShotInput): void {
  if (pen.isOut) return;
  const spec = getPenById(pen.penId);
  const shot = sanitizeShot(shotInput);
  const { mass, inertia, halfSeg } = getPenMassAndInertia(spec);

  // Power curve: gentle quadratic ramp gives better low-power finesse and punchy max power
  const scaledPower = 0.14 + 0.86 * Math.pow(shot.power, 1.15);
  const impulseMag = MAX_FLICK_IMPULSE * scaledPower * Math.sqrt(mass);

  const fx = Math.cos(shot.angle) * impulseMag;
  const fy = Math.sin(shot.angle) * impulseMag;

  const cos = Math.cos(pen.angle);
  const sin = Math.sin(pen.angle);

  // Primary strike point along pen spine (-1 = tail, +1 = tip)
  const spineDist = shot.hitOffset * halfSeg * 0.78;
  // Subtle lateral english so straight-along-barrel flicks can still impart spin when desired
  const perpX = -Math.sin(shot.angle);
  const perpY = Math.cos(shot.angle);
  const lateralOffset = shot.hitOffset * (spec.radius * 0.85);

  const rx = cos * spineDist + perpX * lateralOffset;
  const ry = sin * spineDist + perpY * lateralOffset;

  pen.vx += fx / mass;
  pen.vy += fy / mass;
  const torqueImpulse = rx * fy - ry * fx;
  pen.omega += torqueImpulse / inertia;
}

function closestPointOnSegmentToPoint(ax: number, ay: number, bx: number, by: number, px: number, py: number): Vec2 {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= 1e-9) return { x: ax, y: ay };
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  return { x: ax + abx * t, y: ay + aby * t };
}

/**
 * Closest points between two line segments P1-Q1 and P2-Q2 (Ericson algorithm),
 * plus centered contact handling for nearly parallel overlapping pens.
 */
function closestPointsSegmentSegment(
  p1x: number,
  p1y: number,
  q1x: number,
  q1y: number,
  p2x: number,
  p2y: number,
  q2x: number,
  q2y: number
): { c1: Vec2; c2: Vec2; distSq: number } {
  const d1x = q1x - p1x;
  const d1y = q1y - p1y;
  const d2x = q2x - p2x;
  const d2y = q2y - p2y;
  const rx = p1x - p2x;
  const ry = p1y - p2y;

  const a = d1x * d1x + d1y * d1y;
  const e = d2x * d2x + d2y * d2y;
  const f = d2x * rx + d2y * ry;

  // Check near-parallel overlap to center contact points cleanly
  const len1 = Math.sqrt(a);
  const len2 = Math.sqrt(e);
  if (len1 > 1e-6 && len2 > 1e-6) {
    const crossNorm = Math.abs((d1x * d2y - d1y * d2x) / (len1 * len2));
    if (crossNorm < 0.06) {
      const u1x = d1x / len1;
      const u1y = d1y / len1;
      const projP2 = (p2x - p1x) * u1x + (p2y - p1y) * u1y;
      const projQ2 = (q2x - p1x) * u1x + (q2y - p1y) * u1y;
      const min2 = Math.min(projP2, projQ2);
      const max2 = Math.max(projP2, projQ2);
      const ovStart = Math.max(0, min2);
      const ovEnd = Math.min(len1, max2);
      if (ovEnd > ovStart + 1) {
        const sMid = 0.5 * (ovStart + ovEnd);
        const c1 = { x: p1x + u1x * sMid, y: p1y + u1y * sMid };
        const c2 = closestPointOnSegmentToPoint(p2x, p2y, q2x, q2y, c1.x, c1.y);
        const dx = c1.x - c2.x;
        const dy = c1.y - c2.y;
        return { c1, c2, distSq: dx * dx + dy * dy };
      }
    }
  }

  let s = 0;
  let t = 0;

  if (a <= 1e-9 && e <= 1e-9) {
    const dx = p1x - p2x;
    const dy = p1y - p2y;
    return { c1: { x: p1x, y: p1y }, c2: { x: p2x, y: p2y }, distSq: dx * dx + dy * dy };
  }
  if (a <= 1e-9) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = d1x * rx + d1y * ry;
    if (e <= 1e-9) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = d1x * d2x + d1y * d2y;
      const denom = a * e - b * b;
      s = denom !== 0 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }

  const c1x = p1x + d1x * s;
  const c1y = p1y + d1y * s;
  const c2x = p2x + d2x * t;
  const c2y = p2y + d2y * t;
  const dx = c1x - c2x;
  const dy = c1y - c2y;
  return {
    c1: { x: c1x, y: c1y },
    c2: { x: c2x, y: c2y },
    distSq: dx * dx + dy * dy,
  };
}

function resolveRigidBodyStaticContact(
  pen: PenState,
  spec: PenSpec,
  contactX: number,
  contactY: number,
  nx: number,
  ny: number,
  penetration: number,
  restitution: number,
  mu = 0.22
): number {
  const { mass, inertia } = getPenMassAndInertia(spec);

  // Positional correction
  if (penetration > 0) {
    pen.x += nx * penetration * 0.88;
    pen.y += ny * penetration * 0.88;
  }

  const rx = contactX - pen.x;
  const ry = contactY - pen.y;

  const vxC = pen.vx - pen.omega * ry;
  const vyC = pen.vy + pen.omega * rx;

  const relN = vxC * nx + vyC * ny;
  if (relN >= 0) return 0;

  const rCrossN = rx * ny - ry * nx;
  const denom = 1 / mass + (rCrossN * rCrossN) / inertia;
  const effRestitution = Math.abs(relN) < 28 ? 0 : restitution;

  const jn = (-(1 + effRestitution) * relN) / denom;
  pen.vx += (jn / mass) * nx;
  pen.vy += (jn / mass) * ny;
  pen.omega += (rCrossN * jn) / inertia;

  // Tangential friction impulse
  const vxC2 = pen.vx - pen.omega * ry;
  const vyC2 = pen.vy + pen.omega * rx;
  const tx = -ny;
  const ty = nx;
  const relT = vxC2 * tx + vyC2 * ty;
  const rCrossT = rx * ty - ry * tx;
  const denomT = 1 / mass + (rCrossT * rCrossT) / inertia;
  let jt = -relT / denomT;
  const maxFriction = mu * Math.abs(jn);
  jt = clamp(jt, -maxFriction, maxFriction);

  pen.vx += (jt / mass) * tx;
  pen.vy += (jt / mass) * ty;
  pen.omega += (rCrossT * jt) / inertia;

  return Math.abs(relN);
}

function resolvePenVsPen(
  penA: PenState,
  penB: PenState,
  arena: ArenaConfig
): { hit: boolean; x: number; y: number; impactSpeed: number } {
  if (penA.isOut || penB.isOut) return { hit: false, x: 0, y: 0, impactSpeed: 0 };

  const specA = getPenById(penA.penId);
  const specB = getPenById(penB.penId);
  const endA = getPenEndpoints(penA, specA);
  const endB = getPenEndpoints(penB, specB);

  const { c1, c2, distSq } = closestPointsSegmentSegment(
    endA.a.x,
    endA.a.y,
    endA.b.x,
    endA.b.y,
    endB.a.x,
    endB.a.y,
    endB.b.x,
    endB.b.y
  );

  const minDist = specA.radius + specB.radius;
  if (distSq >= minDist * minDist) return { hit: false, x: 0, y: 0, impactSpeed: 0 };

  const dist = Math.sqrt(distSq);
  let nx = 1;
  let ny = 0;
  if (dist > 1e-6) {
    nx = (c2.x - c1.x) / dist;
    ny = (c2.y - c1.y) / dist;
  } else {
    const dx = penB.x - penA.x;
    const dy = penB.y - penA.y;
    const cd = Math.hypot(dx, dy);
    if (cd > 1e-6) {
      nx = dx / cd;
      ny = dy / cd;
    }
  }

  const penetration = minDist - dist;
  const { mass: mA, inertia: iA } = getPenMassAndInertia(specA);
  const { mass: mB, inertia: iB } = getPenMassAndInertia(specB);
  const invMA = 1 / mA;
  const invMB = 1 / mB;
  const invSum = invMA + invMB;

  // Separate bodies proportionally by inverse mass
  const corr = penetration * 0.85;
  penA.x -= nx * corr * (invMA / invSum);
  penA.y -= ny * corr * (invMA / invSum);
  penB.x += nx * corr * (invMB / invSum);
  penB.y += ny * corr * (invMB / invSum);

  const contactX = 0.5 * (c1.x + c2.x);
  const contactY = 0.5 * (c1.y + c2.y);

  const rAx = contactX - penA.x;
  const rAy = contactY - penA.y;
  const rBx = contactX - penB.x;
  const rBy = contactY - penB.y;

  const vAx = penA.vx - penA.omega * rAy;
  const vAy = penA.vy + penA.omega * rAx;
  const vBx = penB.vx - penB.omega * rBy;
  const vBy = penB.vy + penB.omega * rBx;

  const relVx = vBx - vAx;
  const relVy = vBy - vAy;
  const relN = relVx * nx + relVy * ny;

  if (relN >= 0) {
    return { hit: false, x: contactX, y: contactY, impactSpeed: 0 };
  }

  const rACrossN = rAx * ny - rAy * nx;
  const rBCrossN = rBx * ny - rBy * nx;
  const denom = invSum + (rACrossN * rACrossN) / iA + (rBCrossN * rBCrossN) / iB;

  const restitution =
    Math.abs(relN) < 22 ? 0 : Math.min(0.95, Math.min(specA.restitution, specB.restitution) * arena.restitution);
  const jn = (-(1 + restitution) * relN) / denom;

  penA.vx -= (jn * invMA) * nx;
  penA.vy -= (jn * invMA) * ny;
  penA.omega -= (rACrossN * jn) / iA;

  penB.vx += (jn * invMB) * nx;
  penB.vy += (jn * invMB) * ny;
  penB.omega += (rBCrossN * jn) / iB;

  // Tangential friction for realistic glancing spin
  const vAx2 = penA.vx - penA.omega * rAy;
  const vAy2 = penA.vy + penA.omega * rAx;
  const vBx2 = penB.vx - penB.omega * rBy;
  const vBy2 = penB.vy + penB.omega * rBx;
  const tx = -ny;
  const ty = nx;
  const relT = (vBx2 - vAx2) * tx + (vBy2 - vAy2) * ty;
  const rACrossT = rAx * ty - rAy * tx;
  const rBCrossT = rBx * ty - rBy * tx;
  const denomT = invSum + (rACrossT * rACrossT) / iA + (rBCrossT * rBCrossT) / iB;
  let jt = -relT / denomT;
  const maxF = 0.28 * Math.abs(jn);
  jt = clamp(jt, -maxF, maxF);

  penA.vx -= (jt * invMA) * tx;
  penA.vy -= (jt * invMA) * ty;
  penA.omega -= (rACrossT * jt) / iA;

  penB.vx += (jt * invMB) * tx;
  penB.vy += (jt * invMB) * ty;
  penB.omega += (rBCrossT * jt) / iB;

  // Subtle 3D vertical collision hop on high-energy impacts
  const impactMag = Math.abs(relN);
  if (impactMag > 260) {
    const hop = Math.min(115, (impactMag - 260) * 0.16);
    penA.vz = Math.max(penA.vz, hop * 0.65);
    penB.vz = Math.max(penB.vz, hop);
    penB.tiltOmega = (penB.tiltOmega ?? 0) + (Math.abs(rBCrossN) > 15 ? 2.4 : 1.1);
  }

  return { hit: true, x: contactX, y: contactY, impactSpeed: impactMag };
}

function closestPointOnLocalAABB(lx: number, ly: number, hw: number, hh: number): Vec2 {
  return {
    x: clamp(lx, -hw, hw),
    y: clamp(ly, -hh, hh),
  };
}

function resolvePenVsObstacle(
  pen: PenState,
  obs: ArenaObstacle,
  arena: ArenaConfig
): { hit: boolean; x: number; y: number; impactSpeed: number; material: string } {
  if (pen.isOut) return { hit: false, x: 0, y: 0, impactSpeed: 0, material: obs.material };
  const spec = getPenById(pen.penId);
  const { a, b } = getPenEndpoints(pen, spec);
  const e = clamp(obs.restitution * spec.restitution * arena.restitution, 0.45, 1.32);

  if (obs.shape === 'circle') {
    const obsR = obs.radius ?? 28;
    const closest = closestPointOnSegmentToPoint(a.x, a.y, b.x, b.y, obs.x, obs.y);
    const dx = closest.x - obs.x;
    const dy = closest.y - obs.y;
    const dist = Math.hypot(dx, dy);
    const minDist = spec.radius + obsR;
    if (dist < minDist) {
      const nx = dist > 1e-6 ? dx / dist : 1;
      const ny = dist > 1e-6 ? dy / dist : 0;
      const impact = resolveRigidBodyStaticContact(pen, spec, closest.x, closest.y, nx, ny, minDist - dist, e, 0.2);
      if (impact > 0) {
        return {
          hit: true,
          x: obs.x + nx * obsR,
          y: obs.y + ny * obsR,
          impactSpeed: impact,
          material: obs.material,
        };
      }
    }
    return { hit: false, x: 0, y: 0, impactSpeed: 0, material: obs.material };
  }

  // Oriented Rectangular Obstacle: sample 5 points along capsule spine in obstacle local space
  const hw = (obs.width ?? 80) * 0.5;
  const hh = (obs.height ?? 40) * 0.5;
  const cos = Math.cos(-obs.angle);
  const sin = Math.sin(-obs.angle);
  const wCos = Math.cos(obs.angle);
  const wSin = Math.sin(obs.angle);

  let maxImpact = 0;
  let bestHitX = 0;
  let bestHitY = 0;

  // 5 points across pen spine handle corner, edge, and broadside contacts accurately
  const ts = [0, 0.25, 0.5, 0.75, 1];
  for (const t of ts) {
    const px = a.x + (b.x - a.x) * t;
    const py = a.y + (b.y - a.y) * t;
    const relX = px - obs.x;
    const relY = py - obs.y;
    const lx = relX * cos - relY * sin;
    const ly = relX * sin + relY * cos;

    const clamped = closestPointOnLocalAABB(lx, ly, hw, hh);
    let dx = lx - clamped.x;
    let dy = ly - clamped.y;
    let dist = Math.hypot(dx, dy);

    let lnx = 0;
    let lny = 0;
    let penetration = 0;

    if (dist > 1e-6 && dist < spec.radius) {
      lnx = dx / dist;
      lny = dy / dist;
      penetration = spec.radius - dist;
    } else if (dist <= 1e-6) {
      // Sample center is strictly inside the box; push out via nearest face
      const penLeft = lx + hw;
      const penRight = hw - lx;
      const penTop = ly + hh;
      const penBottom = hh - ly;
      const m = Math.min(penLeft, penRight, penTop, penBottom);
      if (m === penLeft) lnx = -1;
      else if (m === penRight) lnx = 1;
      else if (m === penTop) lny = -1;
      else lny = 1;
      penetration = m + spec.radius;
    }

    if (penetration > 0) {
      const nx = lnx * wCos - lny * wSin;
      const ny = lnx * wSin + lny * wCos;
      const worldContactX = obs.x + clamped.x * wCos - clamped.y * wSin;
      const worldContactY = obs.y + clamped.x * wSin + clamped.y * wCos;
      const impact = resolveRigidBodyStaticContact(pen, spec, worldContactX, worldContactY, nx, ny, penetration, e, 0.25);
      if (impact > maxImpact) {
        maxImpact = impact;
        bestHitX = worldContactX;
        bestHitY = worldContactY;
      }
    }
  }

  return {
    hit: maxImpact > 0,
    x: bestHitX,
    y: bestHitY,
    impactSpeed: maxImpact,
    material: obs.material,
  };
}

function resolvePenVsWallsAndEdges(
  pen: PenState,
  arena: ArenaConfig,
  tick: number,
  dt: number
): { wallHit?: { x: number; y: number; impactSpeed: number; wallType: string }; fellOut?: boolean } {
  if (pen.isOut) return {};
  const spec = getPenById(pen.penId);
  const { a, b } = getPenEndpoints(pen, spec);
  const mid = { x: pen.x, y: pen.y };
  const samplePts = [a, mid, b];

  let bestWallHit: { x: number; y: number; impactSpeed: number; wallType: string } | undefined;

  const testWall = (
    enabled: boolean,
    wallType: 'rail' | 'bumper',
    checkPt: (p: Vec2) => { penDepth: number; nx: number; ny: number; cx: number; cy: number } | null
  ) => {
    if (!enabled) return;
    const e = wallType === 'bumper' ? 1.16 : 0.78;
    for (const p of samplePts) {
      const res = checkPt(p);
      if (res && res.penDepth > 0) {
        const impact = resolveRigidBodyStaticContact(pen, spec, res.cx, res.cy, res.nx, res.ny, res.penDepth, e, 0.18);
        if (impact > (bestWallHit?.impactSpeed ?? 0)) {
          bestWallHit = { x: res.cx, y: res.cy, impactSpeed: impact, wallType };
        }
      }
    }
  };

  const W = arena.width;
  const H = arena.height;
  const r = spec.radius;

  testWall(arena.walls.top !== 'open', arena.walls.top === 'bumper' ? 'bumper' : 'rail', (p) =>
    p.y < r ? { penDepth: r - p.y, nx: 0, ny: 1, cx: p.x, cy: 0 } : null
  );
  testWall(arena.walls.bottom !== 'open', arena.walls.bottom === 'bumper' ? 'bumper' : 'rail', (p) =>
    p.y > H - r ? { penDepth: p.y - (H - r), nx: 0, ny: -1, cx: p.x, cy: H } : null
  );
  testWall(arena.walls.left !== 'open', arena.walls.left === 'bumper' ? 'bumper' : 'rail', (p) =>
    p.x < r ? { penDepth: r - p.x, nx: 1, ny: 0, cx: 0, cy: p.y } : null
  );
  testWall(arena.walls.right !== 'open', arena.walls.right === 'bumper' ? 'bumper' : 'rail', (p) =>
    p.x > W - r ? { penDepth: p.x - (W - r), nx: -1, ny: 0, cx: W, cy: p.y } : null
  );

  // Check if Center of Mass crossed past an open edge (including rounded corners)
  const cr = arena.cornerRadius;
  const hx = W * 0.5 - cr;
  const hy = H * 0.5 - cr;
  const cx = pen.x - W * 0.5;
  const cy = pen.y - H * 0.5;
  const dx = Math.max(Math.abs(cx) - hx, 0);
  const dy = Math.max(Math.abs(cy) - hy, 0);

  let signedOutside = -999;
  let outNx = 0;
  let outNy = 0;

  if (dx > 0 && dy > 0) {
    const cornerDist = Math.hypot(dx, dy);
    signedOutside = cornerDist - cr;
    outNx = Math.sign(cx) * (dx / cornerDist);
    outNy = Math.sign(cy) * (dy / cornerDist);
  } else {
    const distLeft = -pen.x;
    const distRight = pen.x - W;
    const distTop = -pen.y;
    const distBottom = pen.y - H;
    const maxEdge = Math.max(distLeft, distRight, distTop, distBottom);
    signedOutside = maxEdge;
    if (maxEdge === distLeft) outNx = -1;
    else if (maxEdge === distRight) outNx = 1;
    else if (maxEdge === distTop) outNy = -1;
    else outNy = 1;
  }

  // Only allow falling out when the outward direction points toward an open edge
  const canFallHere =
    (outNx < -0.2 && arena.walls.left === 'open') ||
    (outNx > 0.2 && arena.walls.right === 'open') ||
    (outNy < -0.2 && arena.walls.top === 'open') ||
    (outNy > 0.2 && arena.walls.bottom === 'open');

  if (canFallHere) {
    // Realistic 3D teeter & nose-dip when pen body/CoM hangs over an open edge
    if (signedOutside > -26 && signedOutside <= 4) {
      const tipRatio = clamp((signedOutside + 26) / 30, 0, 1);
      const axisDot = Math.cos(pen.angle) * outNx + Math.sin(pen.angle) * outNy;
      pen.tiltAngle = tipRatio * 0.36 * (Math.abs(axisDot) > 0.2 ? Math.sign(axisDot) : 1);
    } else if (signedOutside <= -26) {
      pen.tiltAngle = 0;
    }

    if (signedOutside > -5 && signedOutside <= 4) {
      pen.vx += outNx * 195 * dt;
      pen.vy += outNy * 195 * dt;
    }
    if (signedOutside > 4) {
      pen.isOut = true;
      pen.fellAtTick = tick;
      pen.vz = -45;
      pen.tiltOmega = (pen.omega >= 0 ? 1 : -1) * (4.2 + Math.min(5, Math.hypot(pen.vx, pen.vy) * 0.006));
      return { wallHit: bestWallHit, fellOut: true };
    }
  } else if (pen.zHeight === 0) {
    pen.tiltAngle = 0;
  }

  return { wallHit: bestWallHit };
}

function getZoneModifiers(pen: PenState, arena: ArenaConfig): { frictionMult: number; boostX: number; boostY: number } {
  let frictionMult = 1.0;
  let boostX = 0;
  let boostY = 0;

  for (const z of arena.zones) {
    const cos = Math.cos(-z.angle);
    const sin = Math.sin(-z.angle);
    const rx = pen.x - z.x;
    const ry = pen.y - z.y;
    const lx = rx * cos - ry * sin;
    const ly = rx * sin + ry * cos;
    if (Math.abs(lx) <= z.width * 0.5 && Math.abs(ly) <= z.height * 0.5) {
      frictionMult *= z.frictionMultiplier;
      if (z.effect === 'boost' && z.boostVec) {
        boostX += z.boostVec.x;
        boostY += z.boostVec.y;
      }
    }
  }

  return { frictionMult, boostX, boostY };
}

const FLOOR_Z = -205;

function stepPenMotion(pen: PenState, arena: ArenaConfig, dt: number): boolean {
  const spec = getPenById(pen.penId);

  if (pen.isOut) {
    pen.x += pen.vx * dt;
    pen.y += pen.vy * dt;
    pen.angle += pen.omega * dt;
    pen.tiltAngle = (pen.tiltAngle ?? 0) + (pen.tiltOmega ?? 3.5) * dt;
    pen.vz -= 1320 * dt;
    pen.zHeight += pen.vz * dt;
    pen.fallTilt = Math.min(1, pen.fallTilt + 2.4 * dt);
    pen.vx *= Math.exp(-0.45 * dt);
    pen.vy *= Math.exp(-0.45 * dt);
    pen.omega *= Math.exp(-0.55 * dt);

    if (pen.zHeight <= FLOOR_Z) {
      pen.zHeight = FLOOR_Z;
      if (Math.abs(pen.vz) > 140) {
        // Crisp single rebound off the classroom tile floor
        pen.vz = -pen.vz * 0.28;
        pen.vx *= 0.62;
        pen.vy *= 0.62;
        pen.omega *= 0.55;
        pen.tiltOmega = (pen.tiltOmega ?? 0) * 0.35;
      } else {
        pen.vz = 0;
        pen.vx = 0;
        pen.vy = 0;
        pen.omega = 0;
        pen.tiltOmega = 0;
        pen.tiltAngle = 0;
        return false;
      }
    }
    return true;
  }

  // Handle subtle 3D collision hop back onto the desk surface
  if (pen.zHeight > 0 || pen.vz > 0) {
    pen.vz -= 1400 * dt;
    pen.zHeight += pen.vz * dt;
    pen.tiltAngle = (pen.tiltAngle ?? 0) + (pen.tiltOmega ?? 0) * dt;
    if (pen.zHeight <= 0) {
      pen.zHeight = 0;
      pen.vz = 0;
      pen.tiltAngle = 0;
      pen.tiltOmega = 0;
    }
  }

  const { frictionMult, boostX, boostY } = getZoneModifiers(pen, arena);
  const speed = Math.hypot(pen.vx, pen.vy);
  let boosted = false;

  if ((boostX !== 0 || boostY !== 0) && speed > 14) {
    pen.vx += boostX * dt * 2.1;
    pen.vy += boostY * dt * 2.1;
    boosted = true;
  }

  const effFriction = arena.surfaceFriction * spec.gripBonus * frictionMult;
  const effAngFriction = arena.angularFriction * spec.gripBonus * (0.7 + 0.3 * frictionMult);

  // Linear viscous + kinetic friction
  const vis = Math.exp(-BASE_LINEAR_VISCOUS * effFriction * dt);
  pen.vx *= vis;
  pen.vy *= vis;

  const postVisSpeed = Math.hypot(pen.vx, pen.vy);
  const linDecel = BASE_LINEAR_COULOMB * effFriction * dt;
  if (postVisSpeed <= linDecel) {
    pen.vx = 0;
    pen.vy = 0;
  } else if (postVisSpeed > 1e-6) {
    const scale = (postVisSpeed - linDecel) / postVisSpeed;
    pen.vx *= scale;
    pen.vy *= scale;
  }

  // Angular viscous + kinetic friction
  pen.omega *= Math.exp(-BASE_ANGULAR_VISCOUS * effAngFriction * dt);
  const angDecel = BASE_ANGULAR_COULOMB * effAngFriction * dt;
  if (Math.abs(pen.omega) <= angDecel) {
    pen.omega = 0;
  } else {
    pen.omega -= Math.sign(pen.omega) * angDecel;
  }

  pen.x += pen.vx * dt;
  pen.y += pen.vy * dt;
  pen.angle += pen.omega * dt;

  return boosted;
}

export function arePensAtRest(pens: [PenState, PenState]): boolean {
  for (const p of pens) {
    if (p.isOut) {
      if (p.zHeight > FLOOR_Z + 1 || Math.abs(p.vz) > 10 || Math.hypot(p.vx, p.vy) > STOP_LIN_SPEED) return false;
      continue;
    }
    if (p.zHeight > 0.5 || Math.hypot(p.vx, p.vy) > STOP_LIN_SPEED || Math.abs(p.omega) > STOP_ANG_SPEED) {
      return false;
    }
  }
  return true;
}

/**
 * Simulates an entire shot deterministically from initial pens state until both pens come to rest
 * (or finish falling off the table). Used by both server authoritative sim and client/AI preview.
 */
export function simulateShot(
  initialPens: [PenState, PenState],
  shooterIndex: 0 | 1,
  shotInput: ShotInput,
  arena: ArenaConfig,
  recordFrames = true
): SimulationResult {
  const pens = clonePens(initialPens);
  applyFlickToPen(pens[shooterIndex], shotInput);

  const frames: SimulationFrame[] = [];
  const allEvents: PhysicsEvent[] = [];
  const outOrder: (0 | 1)[] = [];

  if (pens[0].isOut) outOrder.push(0);
  if (pens[1].isOut) outOrder.push(1);

  let maxSpeed = Math.max(Math.hypot(pens[0].vx, pens[0].vy), Math.hypot(pens[1].vx, pens[1].vy));
  let hardestImpact = 0;
  let penCollisions = 0;

  let lastPenHitFrame = -10;
  let lastObsHitFrame: Record<string, number> = {};
  let lastWallHitFrame: Record<number, number> = {};
  let lastBoostFrame: Record<number, number> = {};

  if (recordFrames) {
    frames.push({
      tick: 0,
      pens: clonePens(pens),
      events: [],
    });
  }

  let totalTicks = 0;
  for (let frame = 1; frame <= MAX_SIM_FRAMES; frame++) {
    totalTicks = frame;
    const frameEvents: PhysicsEvent[] = [];

    for (let sub = 0; sub < SUBSTEPS; sub++) {
      // 1. Advance positions & friction
      for (const p of pens) {
        const boosted = stepPenMotion(p, arena, SUB_DT);
        if (boosted && frame - (lastBoostFrame[p.playerIndex] ?? -20) >= 12) {
          lastBoostFrame[p.playerIndex] = frame;
          frameEvents.push({
            tick: frame,
            type: 'boost',
            x: p.x,
            y: p.y,
            intensity: 0.65,
            playerIndex: p.playerIndex,
          });
        }
        if (!p.isOut) {
          const spd = Math.hypot(p.vx, p.vy);
          if (spd > maxSpeed) maxSpeed = spd;
        }
      }

      // 2. Pen vs Pen collision
      const pHit = resolvePenVsPen(pens[0], pens[1], arena);
      if (pHit.hit && pHit.impactSpeed > 18) {
        hardestImpact = Math.max(hardestImpact, pHit.impactSpeed);
        if (frame - lastPenHitFrame >= 3) {
          lastPenHitFrame = frame;
          penCollisions++;
          frameEvents.push({
            tick: frame,
            type: 'collision',
            x: pHit.x,
            y: pHit.y,
            intensity: clamp(pHit.impactSpeed / 750, 0.12, 1.4),
          });
        }
      }

      // 3. Pens vs Obstacles
      for (const p of pens) {
        for (const obs of arena.obstacles) {
          const oHit = resolvePenVsObstacle(p, obs, arena);
          if (oHit.hit && oHit.impactSpeed > 18) {
            hardestImpact = Math.max(hardestImpact, oHit.impactSpeed);
            const key = `${p.playerIndex}:${obs.id}`;
            if (frame - (lastObsHitFrame[key] ?? -10) >= 4) {
              lastObsHitFrame[key] = frame;
              frameEvents.push({
                tick: frame,
                type: 'obstacle_hit',
                x: oHit.x,
                y: oHit.y,
                intensity: clamp(oHit.impactSpeed / 700, 0.12, 1.3),
                material: obs.material,
                playerIndex: p.playerIndex,
              });
            }
          }
        }
      }

      // 4. Pens vs Walls & Open Drop-Offs
      for (const p of pens) {
        const wRes = resolvePenVsWallsAndEdges(p, arena, frame, SUB_DT);
        if (wRes.wallHit && wRes.wallHit.impactSpeed > 18) {
          hardestImpact = Math.max(hardestImpact, wRes.wallHit.impactSpeed);
          if (frame - (lastWallHitFrame[p.playerIndex] ?? -10) >= 4) {
            lastWallHitFrame[p.playerIndex] = frame;
            frameEvents.push({
              tick: frame,
              type: 'wall_hit',
              x: wRes.wallHit.x,
              y: wRes.wallHit.y,
              intensity: clamp(wRes.wallHit.impactSpeed / 700, 0.12, 1.3),
              material: wRes.wallHit.wallType,
              playerIndex: p.playerIndex,
            });
          }
        }
        if (wRes.fellOut) {
          if (!outOrder.includes(p.playerIndex)) outOrder.push(p.playerIndex);
          frameEvents.push({
            tick: frame,
            type: 'ring_out',
            x: p.x,
            y: p.y,
            intensity: 1.0,
            playerIndex: p.playerIndex,
          });
        }
      }
    }

    for (const ev of frameEvents) allEvents.push(ev);

    if (recordFrames) {
      frames.push({
        tick: frame,
        pens: clonePens(pens),
        events: frameEvents,
      });
    }

    if (frame > 4 && arePensAtRest(pens)) {
      // Snap micro velocities to exact zero on settle
      for (const p of pens) {
        if (!p.isOut) {
          p.vx = 0;
          p.vy = 0;
          p.omega = 0;
        }
      }
      if (recordFrames && frames.length > 0) {
        frames[frames.length - 1].pens = clonePens(pens);
      }
      break;
    }
  }

  // Final settle clamp if max frames reached
  for (const p of pens) {
    if (!p.isOut) {
      p.vx = 0;
      p.vy = 0;
      p.omega = 0;
    }
  }

  return {
    frames,
    finalPens: pens,
    events: allEvents,
    maxSpeed,
    hardestImpact,
    penCollisions,
    totalTicks,
    outOrder,
  };
}

export function evaluateRoundOutcome(
  pens: [PenState, PenState]
): 'continue' | 'round_a' | 'round_b' | 'round_draw' {
  const aOut = pens[0].isOut;
  const bOut = pens[1].isOut;
  if (!aOut && !bOut) return 'continue';
  if (aOut && !bOut) return 'round_b';
  if (bOut && !aOut) return 'round_a';
  // Both fell off in the same shot: whoever fell FIRST loses! If same exact tick, draw.
  const tickA = pens[0].fellAtTick ?? 9999;
  const tickB = pens[1].fellAtTick ?? 9999;
  if (tickA === tickB) return 'round_draw';
  return tickA > tickB ? 'round_a' : 'round_b';
}
