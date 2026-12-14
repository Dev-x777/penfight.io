import type { PenSpec } from '@shared/types';
import type { CameraProjection } from './camera';
import { projectPoint } from './camera';

type RGB = [number, number, number];

interface ProjectedPt {
  x: number;
  y: number;
  scale: number;
  cz: number;
}

interface PrimitivePoly {
  kind: 'poly';
  cz: number;
  pts: Array<{ x: number; y: number }>;
  fill: string;
  stroke?: string;
  lineWidth?: number;
  alpha?: number;
}

interface PrimitiveLine {
  kind: 'line';
  cz: number;
  pts: Array<{ x: number; y: number }>;
  stroke: string;
  lineWidth: number;
  alpha?: number;
}

interface PrimitiveCircle {
  kind: 'circle';
  cz: number;
  x: number;
  y: number;
  radius: number;
  fill: string;
  alpha?: number;
}

type Primitive = PrimitivePoly | PrimitiveLine | PrimitiveCircle;

export interface PenPose3D {
  x: number;
  y: number;
  z: number;
  angle: number;
  tiltAngle?: number;
  rollAngle?: number;
}

export interface PenRenderOptions {
  isActiveTurn?: boolean;
  playerSide?: 0 | 1;
  timeSec?: number;
}

function parseHexRgb(hex: string): RGB {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 120,
      parseInt(clean[1] + clean[1], 16) || 120,
      parseInt(clean[2] + clean[2], 16) || 120,
    ];
  }
  if (clean.length === 6) {
    const num = parseInt(clean, 16);
    if (!Number.isNaN(num)) {
      return [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff];
    }
  }
  return [100, 116, 139];
}

function hslToRgb(hDeg: number, sPct: number, lPct: number): RGB {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const s = sPct / 100;
  const l = lPct / 100;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (tIn: number) => {
    let t = tIn;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [
    Math.round(hue2rgb(h + 1 / 3) * 255),
    Math.round(hue2rgb(h) * 255),
    Math.round(hue2rgb(h - 1 / 3) * 255),
  ];
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

interface LightRig {
  vx: number;
  vy: number;
  vz: number;
  lx: number;
  ly: number;
  lz: number;
  hx: number;
  hy: number;
  hz: number;
}

function createLightRig(proj: CameraProjection): LightRig {
  const sinP = Math.sin(proj.pitch);
  const cosP = Math.cos(proj.pitch);
  const sinY = Math.sin(proj.yaw);
  const cosY = Math.cos(proj.yaw);
  const isTop = proj.pitch < 0.02;

  const vx = isTop ? 0 : sinY * cosP;
  const vy = isTop ? 0 : cosY * cosP;
  const vz = isTop ? 1 : sinP;

  // Classroom overhead skylight angled toward upper-left for consistent cylindrical shading
  const rawLx = -0.42 + vx * 0.28;
  const rawLy = -0.48 + vy * 0.28;
  const rawLz = 0.86;
  const lLen = Math.hypot(rawLx, rawLy, rawLz) || 1;
  const lx = rawLx / lLen;
  const ly = rawLy / lLen;
  const lz = rawLz / lLen;

  const hRawX = lx + vx;
  const hRawY = ly + vy;
  const hRawZ = lz + vz;
  const hLen = Math.hypot(hRawX, hRawY, hRawZ) || 1;
  return {
    vx,
    vy,
    vz,
    lx,
    ly,
    lz,
    hx: hRawX / hLen,
    hy: hRawY / hLen,
    hz: hRawZ / hLen,
  };
}

function shadeRgb(
  base: RGB,
  nx: number,
  ny: number,
  nz: number,
  light: LightRig,
  shininess: number,
  specStrength: number,
  alpha = 1
): string {
  const diff = Math.max(0, nx * light.lx + ny * light.ly + nz * light.lz);
  const bounce = Math.max(0, -(nx * light.lx + ny * light.ly + nz * light.lz)) * 0.14;
  const ndoth = Math.max(0, nx * light.hx + ny * light.hy + nz * light.hz);
  const spec = Math.pow(ndoth, shininess) * specStrength;
  const lum = 0.44 + diff * 0.62 + bounce;

  const r = Math.max(0, Math.min(255, Math.round(base[0] * lum + 255 * spec)));
  const g = Math.max(0, Math.min(255, Math.round(base[1] * lum + 255 * spec)));
  const b = Math.max(0, Math.min(255, Math.round(base[2] * lum + 255 * spec)));

  if (alpha < 0.999) {
    return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
  }
  return `rgb(${r}, ${g}, ${b})`;
}

export function drawRealisticPen3D(
  ctx: CanvasRenderingContext2D,
  proj: CameraProjection,
  spec: PenSpec,
  pose: PenPose3D,
  options: PenRenderOptions = {}
): void {
  const timeSec = options.timeSec ?? 0;
  const tilt = pose.tiltAngle ?? 0;
  const roll = pose.rollAngle ?? -0.22;
  const halfLen = spec.length * 0.5;
  const r = spec.radius;
  const fallAlpha = pose.z < -140 ? Math.max(0.28, 1 + (pose.z + 140) / 110) : 1;

  // Pen sits ON the tabletop / floor rather than sunk halfway below z=0
  const wzCenter = pose.z + r * 0.94;

  const cosA = Math.cos(pose.angle);
  const sinA = Math.sin(pose.angle);
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);

  // Orthonormal 3D spine basis (e_u along barrel, e_v lateral, e_h upward normal)
  const uX = cosA * cosT;
  const uY = sinA * cosT;
  const uZ = sinT;

  const v0X = -sinA;
  const v0Y = cosA;
  const v0Z = 0;

  const h0X = -cosA * sinT;
  const h0Y = -sinA * sinT;
  const h0Z = cosT;

  const vX = v0X * cosR + h0X * sinR;
  const vY = v0Y * cosR + h0Y * sinR;
  const vZ = v0Z * cosR + h0Z * sinR;

  const hX = -v0X * sinR + h0X * cosR;
  const hY = -v0Y * sinR + h0Y * cosR;
  const hZ = -v0Z * sinR + h0Z * cosR;

  const toWorld = (u: number, v: number, h: number): [number, number, number] => [
    pose.x + u * uX + v * vX + h * hX,
    pose.y + u * uY + v * vY + h * hY,
    wzCenter + u * uZ + v * vZ + h * hZ,
  ];

  const penPt = (u: number, v: number, h: number): ProjectedPt => {
    const [wx, wy, wz] = toWorld(u, v, h);
    return projectPoint(proj, wx, wy, wz);
  };

  const light = createLightRig(proj);
  const shade = (
    base: RGB,
    nx: number,
    ny: number,
    nz: number,
    shininess: number,
    specStrength: number,
    alpha = 1
  ) => shadeRgb(base, nx, ny, nz, light, shininess, specStrength, alpha);
  const primitives: Primitive[] = [];

  const cPrimary = parseHexRgb(spec.primaryColor);
  const cSecondary = parseHexRgb(spec.secondaryColor);
  const cAccent = parseHexRgb(spec.accentColor);
  const cTip = parseHexRgb(spec.tipColor);
  const cClip = parseHexRgb(spec.clipColor);
  const sideTeamRgb: RGB = options.playerSide === 1 ? [200, 62, 43] : [35, 57, 91];

  interface LatheRing {
    u: number;
    r: number;
    rgb?: RGB;
  }

  const pushLathe = (
    rings: LatheRing[],
    radialSides: number,
    opts: {
      defaultRgb: RGB;
      shininess?: number;
      specStrength?: number;
      alpha?: number;
      radialOffset?: number;
      capStart?: RGB | boolean;
      capEnd?: RGB | boolean;
      facetStepShade?: boolean;
      colorFn?: (ringIdx: number, sideIdx: number, theta: number, u: number) => RGB;
    }
  ) => {
    const shininess = opts.shininess ?? 20;
    const specStrength = opts.specStrength ?? 0.44;
    const alpha = (opts.alpha ?? 1) * fallAlpha;
    const offset = opts.radialOffset ?? 0;

    // Pre-project all vertices along the lathe grid
    const grid: ProjectedPt[][] = [];
    for (let i = 0; i < rings.length; i++) {
      const ring = rings[i];
      const row: ProjectedPt[] = [];
      for (let j = 0; j < radialSides; j++) {
        const th = offset + (j / radialSides) * Math.PI * 2;
        row.push(penPt(ring.u, Math.cos(th) * ring.r, Math.sin(th) * ring.r));
      }
      grid.push(row);
    }

    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = rings[i];
      const r1 = rings[i + 1];
      const du = r1.u - r0.u;
      const dr = r1.r - r0.r;
      const slopeLen = Math.hypot(du, dr) || 1;
      // Local normal components in (u, radial) plane
      const nuLocal = -dr / slopeLen;
      const nrLocal = du / slopeLen;

      for (let j = 0; j < radialSides; j++) {
        const jNext = (j + 1) % radialSides;
        const th0 = offset + (j / radialSides) * Math.PI * 2;
        const th1 = offset + ((j + 1) / radialSides) * Math.PI * 2;
        const thMid = (th0 + th1) * 0.5;

        const cTh = Math.cos(thMid);
        const sTh = Math.sin(thMid);
        const nx = nuLocal * uX + nrLocal * (cTh * vX + sTh * hX);
        const ny = nuLocal * uY + nrLocal * (cTh * vY + sTh * hY);
        const nz = nuLocal * uZ + nrLocal * (cTh * vZ + sTh * hZ);

        const p00 = grid[i][j];
        const p01 = grid[i][jNext];
        const p11 = grid[i + 1][jNext];
        const p10 = grid[i + 1][j];
        const cz = (p00.cz + p01.cz + p11.cz + p10.cz) * 0.25;

        let baseRgb = r0.rgb ?? opts.defaultRgb;
        if (opts.colorFn) {
          baseRgb = opts.colorFn(i, j, thMid, (r0.u + r1.u) * 0.5);
        } else if (opts.facetStepShade && j % 2 === 1) {
          baseRgb = mixRgb(baseRgb, [0, 0, 0], 0.08);
        }

        const fill = shade(baseRgb, nx, ny, nz, shininess, specStrength, alpha);
        primitives.push({
          kind: 'poly',
          cz,
          pts: [p00, p01, p11, p10],
          fill,
          stroke: alpha >= 0.99 ? fill : undefined,
          lineWidth: alpha >= 0.99 ? 0.65 : undefined,
        });
      }
    }

    if (opts.capStart && rings[0].r > 0.4) {
      const capRgb = typeof opts.capStart === 'object' ? opts.capStart : (rings[0].rgb ?? opts.defaultRgb);
      const pts = grid[0];
      const avgCz = pts.reduce((acc, p) => acc + p.cz, 0) / pts.length;
      const fill = shade(capRgb, -uX, -uY, -uZ, shininess, specStrength * 0.8, alpha);
      primitives.push({
        kind: 'poly',
        cz: avgCz + 0.2,
        pts,
        fill,
        stroke: alpha >= 0.99 ? fill : undefined,
        lineWidth: 0.6,
      });
    }

    if (opts.capEnd && rings[rings.length - 1].r > 0.4) {
      const last = rings[rings.length - 1];
      const capRgb = typeof opts.capEnd === 'object' ? opts.capEnd : (last.rgb ?? opts.defaultRgb);
      const pts = grid[rings.length - 1];
      const avgCz = pts.reduce((acc, p) => acc + p.cz, 0) / pts.length;
      const fill = shade(capRgb, uX, uY, uZ, shininess, specStrength * 0.8, alpha);
      primitives.push({
        kind: 'poly',
        cz: avgCz - 0.2,
        pts,
        fill,
        stroke: alpha >= 0.99 ? fill : undefined,
        lineWidth: 0.6,
      });
    }
  };

  const pushBox = (
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    h0: number,
    h1: number,
    baseRgb: RGB,
    shininess = 28,
    specStrength = 0.65,
    alpha = 1
  ) => {
    const a = alpha * fallAlpha;
    const c = [
      penPt(u0, v0, h0),
      penPt(u1, v0, h0),
      penPt(u1, v1, h0),
      penPt(u0, v1, h0),
      penPt(u0, v0, h1),
      penPt(u1, v0, h1),
      penPt(u1, v1, h1),
      penPt(u0, v1, h1),
    ];
    const faces: Array<{ idx: [number, number, number, number]; n: [number, number, number] }> = [
      { idx: [4, 5, 6, 7], n: [hX, hY, hZ] },
      { idx: [0, 3, 2, 1], n: [-hX, -hY, -hZ] },
      { idx: [0, 1, 5, 4], n: [-vX, -vY, -vZ] },
      { idx: [3, 7, 6, 2], n: [vX, vY, vZ] },
      { idx: [1, 2, 6, 5], n: [uX, uY, uZ] },
      { idx: [0, 4, 7, 3], n: [-uX, -uY, -uZ] },
    ];
    for (const f of faces) {
      const pts = f.idx.map((id) => c[id]);
      const cz = (pts[0].cz + pts[1].cz + pts[2].cz + pts[3].cz) * 0.25;
      const fill = shade(baseRgb, f.n[0], f.n[1], f.n[2], shininess, specStrength, a);
      primitives.push({
        kind: 'poly',
        cz,
        pts,
        fill,
        stroke: fill,
        lineWidth: 0.45,
      });
    }
  };

  const push3DClip = (uStart: number, uEnd: number, ornate: boolean) => {
    const clipBottom = r + 1.4;
    const clipTop = r + 3.8;
    // Barrel mount pillar connecting clip back down into barrel collar
    pushBox(uStart, uStart + 7, -2.0, 2.0, r * 0.78, clipTop, cClip, 32, 0.72);
    // Elevated sleek clip beam along top ridge
    pushBox(uStart + 3, uEnd, -1.75, 1.75, clipBottom, clipTop, cClip, 34, 0.78);
    // Subtle dark drop shadow resting along top of barrel under the raised clip
    const s0 = penPt(uStart + 3, -1.6, r + 0.18);
    const s1 = penPt(uEnd, -1.6, r + 0.18);
    const s2 = penPt(uEnd, 1.6, r + 0.18);
    const s3 = penPt(uStart + 3, 1.6, r + 0.18);
    primitives.push({
      kind: 'poly',
      cz: (s0.cz + s1.cz + s2.cz + s3.cz) * 0.25 + 0.15,
      pts: [s0, s1, s2, s3],
      fill: `rgba(2, 6, 23, ${(0.28 * fallAlpha).toFixed(3)})`,
    });

    if (ornate) {
      // Classic fountain clip ball finial dropping slightly toward barrel
      const fCenter = penPt(uEnd - 1.5, 0, clipBottom + 0.2);
      primitives.push({
        kind: 'circle',
        cz: fCenter.cz - 0.8,
        x: fCenter.x,
        y: fCenter.y,
        radius: Math.max(1.8, 3.0 * fCenter.scale),
        fill: shade(cClip, hX, hY, hZ, 36, 0.85, fallAlpha),
      });
    }
  };

  // Build authentic 3D multi-part stationery mesh per category
  if (spec.category === 'pencil') {
    // 1. Pink Rubber Eraser (domed bevel)
    pushLathe(
      [
        { u: -halfLen, r: r * 0.65 },
        { u: -halfLen + 2.5, r: r * 0.88 },
        { u: -halfLen + 14, r: r * 0.88 },
      ],
      12,
      {
        defaultRgb: [244, 114, 182],
        shininess: 8,
        specStrength: 0.15,
        capStart: [236, 72, 153],
      }
    );

    // 2. Crimped Metallic Ferrule (with proud raised crimp bands)
    pushLathe(
      [
        { u: -halfLen + 14, r: r * 0.92 },
        { u: -halfLen + 18, r: r * 0.92 },
        { u: -halfLen + 19, r: r * 0.99 },
        { u: -halfLen + 21, r: r * 0.92 },
        { u: -halfLen + 24, r: r * 0.99 },
        { u: -halfLen + 26, r: r * 0.92 },
        { u: -halfLen + 28, r: r * 0.92 },
      ],
      12,
      { defaultRgb: [203, 213, 225], shininess: 32, specStrength: 0.72 }
    );

    // 3. True 6-Facet Hexagonal Lacquered Wood Shaft
    pushLathe(
      [
        { u: -halfLen + 28, r: r * 1.02 },
        { u: halfLen - 27, r: r * 1.02 },
      ],
      6,
      {
        defaultRgb: cPrimary,
        shininess: 14,
        specStrength: 0.24,
        radialOffset: Math.PI / 6,
        facetStepShade: true,
        capStart: [161, 98, 7],
      }
    );

    // 4. Sharpened Cedar Wood Cone & Dark Graphite Lead
    pushLathe(
      [
        { u: halfLen - 27, r: r * 0.94, rgb: [228, 188, 136] },
        { u: halfLen - 8, r: 2.4, rgb: [228, 188, 136] },
        { u: halfLen - 7.8, r: 2.35, rgb: [30, 41, 59] },
        { u: halfLen, r: 0.55, rgb: [30, 41, 59] },
      ],
      12,
      { defaultRgb: [228, 188, 136], shininess: 10, specStrength: 0.14, capEnd: [15, 23, 42] }
    );
  } else if (spec.category === 'fountain') {
    const gripStart = halfLen - 46;
    const nibBase = halfLen - 21;

    // 1. Cigar-Profile Tapered Body + Twin Gold Trim Bands
    pushLathe(
      [
        { u: -halfLen, r: r * 0.42, rgb: cSecondary },
        { u: -halfLen + 5, r: r * 0.76, rgb: cPrimary },
        { u: -halfLen + 18, r: r * 0.96, rgb: cPrimary },
        { u: -halfLen + 25, r: r * 0.99, rgb: cPrimary },
        { u: -halfLen + 25.5, r: r * 1.05, rgb: cSecondary },
        { u: -halfLen + 30.5, r: r * 1.05, rgb: cSecondary },
        { u: -halfLen + 31, r: r * 1.01, rgb: cPrimary },
        { u: 0, r: r * 1.04, rgb: cPrimary },
        { u: gripStart - 7, r: r * 1.01, rgb: cPrimary },
        { u: gripStart - 6.5, r: r * 1.08, rgb: cSecondary },
        { u: gripStart, r: r * 1.08, rgb: cSecondary },
      ],
      14,
      { defaultRgb: cPrimary, shininess: 30, specStrength: 0.66, capStart: cSecondary }
    );

    // 2. Concave Sculpted Grip Section + Collar Ring
    pushLathe(
      [
        { u: gripStart, r: r * 0.88, rgb: [24, 24, 27] },
        { u: (gripStart + nibBase) * 0.5, r: r * 0.74, rgb: [24, 24, 27] },
        { u: nibBase - 2, r: r * 0.79, rgb: [24, 24, 27] },
        { u: nibBase, r: r * 0.84, rgb: cSecondary },
      ],
      14,
      { defaultRgb: [24, 24, 27], shininess: 22, specStrength: 0.45, capEnd: [24, 24, 27] }
    );

    // 3. Sculpted 3D Split Gold Fountain Nib Blade + Feed Under-Rib
    const nibTipZ = 0.8;
    const nibRidgeH = r * 0.28;
    const nBaseL = penPt(nibBase, -r * 0.52, r * 0.14);
    const nBaseC = penPt(nibBase, 0, nibRidgeH + r * 0.15);
    const nBaseR = penPt(nibBase, r * 0.52, r * 0.14);
    const nMidL = penPt(nibBase + 10, -r * 0.58, r * 0.08);
    const nMidC = penPt(nibBase + 11, 0, nibRidgeH * 0.75);
    const nMidR = penPt(nibBase + 10, r * 0.58, r * 0.08);
    const nTip = penPt(halfLen, 0, nibTipZ);

    const wingLeftCz = (nBaseL.cz + nBaseC.cz + nMidC.cz + nMidL.cz) * 0.25;
    const wingRightCz = (nBaseR.cz + nBaseC.cz + nMidC.cz + nMidR.cz) * 0.25;
    const tipLeftCz = (nMidL.cz + nMidC.cz + nTip.cz) / 3;
    const tipRightCz = (nMidR.cz + nMidC.cz + nTip.cz) / 3;

    primitives.push(
      {
        kind: 'poly',
        cz: wingLeftCz,
        pts: [nBaseL, nMidL, nMidC, nBaseC],
        fill: shade(cTip, hX * 0.8 - vX * 0.5, hY * 0.8 - vY * 0.5, hZ * 0.8, 38, 0.85, fallAlpha),
      },
      {
        kind: 'poly',
        cz: wingRightCz,
        pts: [nBaseC, nMidC, nMidR, nBaseR],
        fill: shade(cTip, hX * 0.8 + vX * 0.5, hY * 0.8 + vY * 0.5, hZ * 0.8, 38, 0.85, fallAlpha),
      },
      {
        kind: 'poly',
        cz: tipLeftCz,
        pts: [nMidL, nTip, nMidC],
        fill: shade(cTip, hX * 0.8 - vX * 0.4, hY * 0.8 - vY * 0.4, hZ * 0.8, 40, 0.9, fallAlpha),
      },
      {
        kind: 'poly',
        cz: tipRightCz,
        pts: [nMidC, nTip, nMidR],
        fill: shade(cTip, hX * 0.8 + vX * 0.4, hY * 0.8 + vY * 0.4, hZ * 0.8, 40, 0.9, fallAlpha),
      }
    );

    // Nib ink breather hole & slit seam above blade
    const hole = penPt(nibBase + 8, 0, nibRidgeH * 0.82 + 0.4);
    primitives.push(
      {
        kind: 'line',
        cz: Math.min(tipLeftCz, tipRightCz) - 0.5,
        pts: [hole, nTip],
        stroke: `rgba(69, 26, 3, ${(0.88 * fallAlpha).toFixed(3)})`,
        lineWidth: 1.2,
      },
      {
        kind: 'circle',
        cz: hole.cz - 0.6,
        x: hole.x,
        y: hole.y,
        radius: Math.max(1.2, 1.7 * hole.scale),
        fill: `rgba(69, 26, 3, ${fallAlpha.toFixed(3)})`,
      }
    );

    // Ornate ball-end 3D fountain clip
    push3DClip(-halfLen + 14, -halfLen + 56, true);
  } else if (spec.category === 'marker') {
    const capEnd = -halfLen + 18;
    const collarStart = halfLen - 34;

    // 1. Thick Polymer End Cap + Matte Cylindrical Body + Ink Label Band
    pushLathe(
      [
        { u: -halfLen, r: r * 0.84, rgb: cPrimary },
        { u: -halfLen + 3, r: r * 0.94, rgb: cPrimary },
        { u: capEnd, r: r * 0.94, rgb: cPrimary },
        { u: capEnd + 0.5, r: r, rgb: cSecondary },
        { u: -halfLen + 32, r: r, rgb: cSecondary },
        { u: -halfLen + 32.5, r: r * 1.02, rgb: cPrimary },
        { u: -halfLen + 66, r: r * 1.02, rgb: cPrimary },
        { u: -halfLen + 66.5, r: r, rgb: cSecondary },
        { u: collarStart, r: r, rgb: cSecondary },
      ],
      14,
      { defaultRgb: cSecondary, shininess: 10, specStrength: 0.2, capStart: cPrimary }
    );

    // 2. Stepped Tapered Grip Neck
    pushLathe(
      [
        { u: collarStart, r: r * 0.9, rgb: [39, 39, 42] },
        { u: collarStart + 4, r: r * 0.82, rgb: [39, 39, 42] },
        { u: halfLen - 14, r: r * 0.52, rgb: [39, 39, 42] },
      ],
      14,
      { defaultRgb: [39, 39, 42], shininess: 14, specStrength: 0.26, capEnd: [24, 24, 27] }
    );

    // 3. True 3D Angled Chisel Felt Nib Box
    const nibRgb: RGB = [24, 24, 34];
    const pBack = [
      penPt(halfLen - 14, -r * 0.28, -r * 0.34),
      penPt(halfLen - 14, r * 0.28, -r * 0.34),
      penPt(halfLen - 14, r * 0.28, r * 0.34),
      penPt(halfLen - 14, -r * 0.28, r * 0.34),
    ];
    // Angled chisel cut face: top extends to halfLen, bottom is beveled back slightly
    const pFront = [
      penPt(halfLen - 4, -r * 0.24, -r * 0.26),
      penPt(halfLen - 4, r * 0.24, -r * 0.26),
      penPt(halfLen, r * 0.24, r * 0.18),
      penPt(halfLen, -r * 0.24, r * 0.18),
    ];
    const chiselFaces: Array<{ pts: ProjectedPt[]; n: [number, number, number] }> = [
      { pts: pFront, n: [uX * 0.8 + hX * 0.4, uY * 0.8 + hY * 0.4, uZ * 0.8 + hZ * 0.4] },
      { pts: [pBack[3], pBack[2], pFront[2], pFront[3]], n: [hX, hY, hZ] },
      { pts: [pBack[0], pFront[0], pFront[1], pBack[1]], n: [-hX, -hY, -hZ] },
      { pts: [pBack[0], pBack[3], pFront[3], pFront[0]], n: [-vX, -vY, -vZ] },
      { pts: [pBack[1], pFront[1], pFront[2], pBack[2]], n: [vX, vY, vZ] },
    ];
    for (const cf of chiselFaces) {
      const cz = (cf.pts[0].cz + cf.pts[1].cz + cf.pts[2].cz + cf.pts[3].cz) * 0.25;
      const fill = shade(nibRgb, cf.n[0], cf.n[1], cf.n[2], 6, 0.1, fallAlpha);
      primitives.push({ kind: 'poly', cz, pts: cf.pts, fill, stroke: fill, lineWidth: 0.4 });
    }
  } else if (spec.category === 'gel') {
    const gripStart = halfLen - 48;
    const coneStart = halfLen - 20;

    // 1. Metallic Clicker Plunger Button + Tail Collar
    pushLathe(
      [
        { u: -halfLen - 4, r: r * 0.44, rgb: [203, 213, 225] },
        { u: -halfLen + 7, r: r * 0.48, rgb: [203, 213, 225] },
        { u: -halfLen + 7.5, r: r * 0.88, rgb: cPrimary },
        { u: -halfLen + 22, r: r * 0.94, rgb: cPrimary },
      ],
      14,
      { defaultRgb: cPrimary, shininess: 30, specStrength: 0.65, capStart: [226, 232, 240] }
    );

    // 2. Opaque Internal Ink Column Inside Translucent Gel Chamber
    pushLathe(
      [
        { u: -halfLen + 26, r: r * 0.38, rgb: cAccent },
        { u: gripStart + 2, r: r * 0.38, rgb: cAccent },
      ],
      8,
      { defaultRgb: cAccent, shininess: 14, specStrength: 0.25 }
    );

    // 3. Outer Translucent Acrylic Chamber
    pushLathe(
      [
        { u: -halfLen + 22, r: r * 0.96, rgb: cSecondary },
        { u: gripStart, r: r * 0.96, rgb: cSecondary },
      ],
      14,
      { defaultRgb: cSecondary, shininess: 32, specStrength: 0.72, alpha: 0.72 }
    );

    // 4. Sculpted Ribbed Elastomer Grip Rings
    const gripRings: LatheRing[] = [{ u: gripStart, r: r * 1.01 }];
    for (let x = gripStart + 2; x < coneStart - 3; x += 5) {
      gripRings.push({ u: x, r: r * 1.05 });
      gripRings.push({ u: x + 2.5, r: r * 0.94 });
    }
    gripRings.push({ u: coneStart, r: r * 0.98 });
    pushLathe(gripRings, 14, { defaultRgb: cPrimary, shininess: 10, specStrength: 0.16 });

    // 5. Stepped Chrome Finial & Fine Needle Tip
    pushLathe(
      [
        { u: coneStart, r: r * 0.88, rgb: [226, 232, 240] },
        { u: halfLen - 9, r: 2.7, rgb: [226, 232, 240] },
        { u: halfLen - 8.8, r: 1.35, rgb: [248, 250, 252] },
        { u: halfLen, r: 0.85, rgb: cAccent },
      ],
      12,
      { defaultRgb: [226, 232, 240], shininess: 38, specStrength: 0.85, capEnd: cAccent }
    );

    push3DClip(-halfLen + 10, -halfLen + 48, false);
  } else if (spec.category === 'stylus') {
    const gripStart = halfLen - 40;
    const tipStart = halfLen - 16;

    // 1. Carbon Weave Barrel (segmented strips alternating subtle carbon fiber facets)
    const stylusRings: LatheRing[] = [
      { u: -halfLen, r: r * 0.62, rgb: cSecondary },
      { u: -halfLen + 5, r: r * 0.92, rgb: cPrimary },
    ];
    for (let x = -halfLen + 14; x < gripStart; x += 9) {
      stylusRings.push({ u: x, r: r * 0.96, rgb: cPrimary });
      stylusRings.push({ u: Math.min(gripStart, x + 4.5), r: r * 0.96, rgb: mixRgb(cPrimary, cSecondary, 0.35) });
    }
    // Glowing accent status collar ring
    stylusRings.push(
      { u: gripStart, r: r * 1.01, rgb: cAccent },
      { u: gripStart + 3.5, r: r * 1.01, rgb: cAccent },
      { u: gripStart + 4, r: r * 0.98, rgb: cSecondary },
      { u: tipStart, r: r * 0.96, rgb: cSecondary }
    );
    pushLathe(stylusRings, 14, { defaultRgb: cPrimary, shininess: 28, specStrength: 0.62, capStart: cSecondary });

    // 2. Precision Machined Capacitive Tip Cone
    pushLathe(
      [
        { u: tipStart, r: r * 0.84, rgb: cTip },
        { u: halfLen - 3, r: 2.2, rgb: cTip },
        { u: halfLen, r: 1.5, rgb: cAccent },
      ],
      14,
      { defaultRgb: cTip, shininess: 36, specStrength: 0.82, capEnd: cAccent }
    );

    push3DClip(-halfLen + 12, -halfLen + 48, false);
  } else {
    // Classic Ballpoint (Aero Ballpoint / Prism Vortex)
    const tipStart = halfLen - 26;
    const gripStart = tipStart - 24;
    const plugEnd = -halfLen + 14;

    // 1. Vented Conical Tail End Plug
    pushLathe(
      [
        { u: -halfLen, r: r * 0.64, rgb: cPrimary },
        { u: -halfLen + 4, r: r * 0.88, rgb: cPrimary },
        { u: plugEnd, r: r * 0.9, rgb: cPrimary },
      ],
      12,
      { defaultRgb: cPrimary, shininess: 22, specStrength: 0.5, capStart: cPrimary }
    );

    if (spec.animationStyle === 'prism') {
      // Holographic crystalline rotating rainbow spectrum barrel
      const hueBase = (timeSec * 130) % 360;
      const rings: LatheRing[] = [];
      for (let i = 0; i <= 5; i++) {
        rings.push({ u: plugEnd + ((gripStart - plugEnd) * i) / 5, r: r * 0.98 });
      }
      pushLathe(rings, 10, {
        defaultRgb: cSecondary,
        shininess: 36,
        specStrength: 0.78,
        facetStepShade: true,
        colorFn: (_ri, si, _th, u) => {
          const uNorm = (u - plugEnd) / Math.max(1, gripStart - plugEnd);
          return hslToRgb(hueBase + uNorm * 140 + si * 28, 86, 56);
        },
      });
    } else {
      // Internal visible ink refill tube + tiny brass tip seat inside translucent shaft
      pushLathe(
        [
          { u: plugEnd + 6, r: r * 0.3, rgb: cPrimary },
          { u: gripStart, r: r * 0.3, rgb: cPrimary },
        ],
        8,
        { defaultRgb: cPrimary, shininess: 14, specStrength: 0.25 }
      );

      // Clear translucent 10-sided Bic Cristal / Reynolds barrel outer jacket
      pushLathe(
        [
          { u: plugEnd, r: r * 0.98, rgb: cSecondary },
          { u: gripStart, r: r * 0.98, rgb: cSecondary },
        ],
        10,
        { defaultRgb: cSecondary, shininess: 32, specStrength: 0.74, alpha: 0.74 }
      );
    }

    // 2. Molded Colored Grip Section & Proud Metallic Collar Ring
    pushLathe(
      [
        { u: gripStart, r: r * 1.02, rgb: cPrimary },
        { u: tipStart - 3.5, r: r * 1.0, rgb: cPrimary },
        { u: tipStart - 3, r: r * 1.04, rgb: cAccent },
        { u: tipStart, r: r * 1.04, rgb: cAccent },
      ],
      14,
      { defaultRgb: cPrimary, shininess: 26, specStrength: 0.56 }
    );

    // 3. Machined Conical Tip + Brass Ball Bead
    pushLathe(
      [
        { u: tipStart, r: r * 0.9, rgb: cTip },
        { u: halfLen - 2.5, r: 2.0, rgb: cTip },
        { u: halfLen, r: 1.6, rgb: cAccent },
      ],
      14,
      { defaultRgb: cTip, shininess: 38, specStrength: 0.85, capEnd: cAccent }
    );

    push3DClip(-halfLen + 10, -halfLen + 48, false);
  }

  // Player ownership jewel band tucked into tail cap crown
  const jewel = penPt(-halfLen + 8, 0, r * 0.96);
  primitives.push({
    kind: 'circle',
    cz: jewel.cz - 0.5,
    x: jewel.x,
    y: jewel.y,
    radius: Math.max(1.8, 2.7 * jewel.scale),
    fill: shade(sideTeamRgb, hX, hY, hZ, 24, 0.5, fallAlpha),
  });

  // 3D Animated Signature FX (rendered in real 3D space and cz-sorted WITH the barrel!)
  const style = spec.animationStyle;
  if (style === 'plasma') {
    for (let arc = 0; arc < 2; arc++) {
      const pts: Array<{ x: number; y: number }> = [];
      let sumCz = 0;
      const segs = 10;
      for (let i = 0; i <= segs; i++) {
        const u = -halfLen + 10 + ((spec.length - 18) * i) / segs;
        const phase = timeSec * 14 + i * 1.9 + arc * Math.PI;
        const rad = i === 0 || i === segs ? 1.5 : r + 4.5 + Math.sin(timeSec * 22 + i * 3) * 2.5;
        const p = penPt(u, Math.cos(phase) * rad, Math.sin(phase) * rad);
        pts.push(p);
        sumCz += p.cz;
      }
      primitives.push({
        kind: 'line',
        cz: sumCz / pts.length - 1.5,
        pts,
        stroke: arc === 0 ? '#38bdf8' : '#e0f2fe',
        lineWidth: arc === 0 ? 2.2 : 1.3,
        alpha: 0.92 * fallAlpha,
      });
    }
    const tipCorona = penPt(halfLen - 1, 0, 0);
    primitives.push({
      kind: 'circle',
      cz: tipCorona.cz - 2,
      x: tipCorona.x,
      y: tipCorona.y,
      radius: Math.max(2.5, (5 + Math.sin(timeSec * 16) * 2) * tipCorona.scale),
      fill: 'rgba(56, 189, 248, 0.55)',
    });
  } else if (style === 'flame') {
    const flicker = 1 + Math.sin(timeSec * 24) * 0.22 + Math.cos(timeSec * 37) * 0.14;
    const fLen = 32 * flicker;
    const planes = [0, Math.PI * 0.5];
    for (const pa of planes) {
      const cp = Math.cos(pa);
      const sp = Math.sin(pa);
      const fOuter = [
        penPt(-halfLen + 1, -r * 0.85 * cp, -r * 0.85 * sp),
        penPt(-halfLen - fLen * 0.45, -r * 0.95 * cp, -r * 0.95 * sp),
        penPt(-halfLen - fLen, Math.sin(timeSec * 20) * 2.5, 0),
        penPt(-halfLen - fLen * 0.45, r * 0.95 * cp, r * 0.95 * sp),
        penPt(-halfLen + 1, r * 0.85 * cp, r * 0.85 * sp),
      ];
      primitives.push({
        kind: 'poly',
        cz: fOuter.reduce((acc, p) => acc + p.cz, 0) / fOuter.length,
        pts: fOuter,
        fill: `rgba(239, 68, 68, ${(0.82 * fallAlpha).toFixed(3)})`,
      });

      const fInner = [
        penPt(-halfLen + 1, -r * 0.42 * cp, -r * 0.42 * sp),
        penPt(-halfLen - fLen * 0.58, Math.cos(timeSec * 26) * 1.5, 0),
        penPt(-halfLen + 1, r * 0.42 * cp, r * 0.42 * sp),
      ];
      primitives.push({
        kind: 'poly',
        cz: fInner.reduce((acc, p) => acc + p.cz, 0) / fInner.length - 0.5,
        pts: fInner,
        fill: `rgba(253, 224, 71, ${(0.94 * fallAlpha).toFixed(3)})`,
      });
    }

    for (let i = 0; i < 4; i++) {
      const t = (timeSec * 2.1 + i * 0.25) % 1;
      const p = penPt(-halfLen - 6 - t * 34, Math.sin(timeSec * 9 + i * 2) * r, Math.cos(timeSec * 7 + i) * r * 0.7);
      primitives.push({
        kind: 'circle',
        cz: p.cz - 1,
        x: p.x,
        y: p.y,
        radius: Math.max(1.2, 2.4 * (1 - t * 0.45) * p.scale),
        fill: i % 2 === 0 ? '#fb923c' : '#fef08a',
        alpha: (1 - t) * fallAlpha,
      });
    }
  } else if (style === 'sakura') {
    for (let i = 0; i < 6; i++) {
      const a = timeSec * 2.3 + (i * Math.PI * 2) / 6;
      const u = Math.cos(a) * (halfLen * 0.65);
      const rad = r + 11;
      const v = Math.sin(a) * rad;
      const h = Math.sin(a * 2 + timeSec * 1.8) * (rad * 0.75);
      const c = penPt(u, v, h);
      const p1 = penPt(u + 4.5, v - 1.5, h + 1.5);
      const p2 = penPt(u, v + 3.2, h + 2.5);
      const p3 = penPt(u - 4.5, v + 1.2, h - 1.5);
      const p4 = penPt(u, v - 3.2, h - 2.5);
      primitives.push({
        kind: 'poly',
        cz: c.cz,
        pts: [p1, p2, p3, p4],
        fill: i % 2 === 0 ? '#f472b6' : '#fbcfe8',
        alpha: 0.92 * fallAlpha,
      });
    }
  } else if (style === 'prism') {
    const hue = (timeSec * 140) % 360;
    for (let ring = 0; ring < 2; ring++) {
      const ru = ring === 0 ? -24 : 26;
      const spin = timeSec * (ring === 0 ? 3.2 : -3.2);
      const rRing = r + 6;
      const segs = 4;
      for (let s = 0; s < segs; s++) {
        const a0 = spin + (s * Math.PI * 2) / segs;
        const a1 = spin + ((s + 1) * Math.PI * 2) / segs;
        const p0 = penPt(ru, Math.cos(a0) * rRing, Math.sin(a0) * rRing);
        const p1 = penPt(ru, Math.cos(a1) * rRing, Math.sin(a1) * rRing);
        primitives.push({
          kind: 'line',
          cz: (p0.cz + p1.cz) * 0.5,
          pts: [p0, p1],
          stroke: `hsl(${(hue + ring * 140 + s * 40) % 360}, 95%, 65%)`,
          lineWidth: 2.4,
          alpha: fallAlpha,
        });
      }
    }
  } else if (style === 'cosmic') {
    const orbRadU = halfLen * 0.76;
    const orbRadV = r + 14;
    for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
      const tiltSign = ringIdx === 0 ? 1 : -1;
      const segs = 20;
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI * 2;
        const a1 = ((s + 1) / segs) * Math.PI * 2;
        const pt0 = penPt(
          Math.cos(a0) * orbRadU,
          Math.sin(a0) * orbRadV,
          Math.sin(a0) * 10 * tiltSign
        );
        const pt1 = penPt(
          Math.cos(a1) * orbRadU,
          Math.sin(a1) * orbRadV,
          Math.sin(a1) * 10 * tiltSign
        );
        primitives.push({
          kind: 'line',
          cz: (pt0.cz + pt1.cz) * 0.5,
          pts: [pt0, pt1],
          stroke: 'rgba(165, 180, 252, 0.5)',
          lineWidth: 1.2,
          alpha: fallAlpha,
        });
      }
    }

    for (let m = 0; m < 3; m++) {
      const a = timeSec * (2.5 + m * 0.45) + (m * Math.PI * 2) / 3;
      const tiltSign = m % 2 === 0 ? 1 : -1;
      const mp = penPt(
        Math.cos(a) * orbRadU,
        Math.sin(a) * orbRadV,
        Math.sin(a) * 10 * tiltSign
      );
      primitives.push({
        kind: 'circle',
        cz: mp.cz,
        x: mp.x,
        y: mp.y,
        radius: Math.max(2, (m === 0 ? 4.3 : 3.2) * mp.scale),
        fill: m === 0 ? '#fde047' : m === 1 ? '#38bdf8' : '#f472b6',
        alpha: fallAlpha,
      });
    }

    for (let s = 0; s < 4; s++) {
      const sp = penPt(-halfLen * 0.42 + s * 22, Math.sin(s * 2.2) * (r * 0.7), r + 3);
      const sc = 1.6 + Math.sin(timeSec * 8 + s * 1.9) * 1.0;
      primitives.push({
        kind: 'circle',
        cz: sp.cz - 0.6,
        x: sp.x,
        y: sp.y,
        radius: Math.max(0.8, sc * sp.scale),
        fill: '#fef08a',
        alpha: fallAlpha,
      });
    }
  }

  // Painter's algorithm sort: draw farthest primitives first, nearest last
  primitives.sort((a, b) => b.cz - a.cz);

  ctx.save();
  for (const prim of primitives) {
    if (prim.alpha !== undefined) ctx.globalAlpha = prim.alpha;
    else ctx.globalAlpha = 1;

    if (prim.kind === 'poly') {
      ctx.beginPath();
      prim.pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.closePath();
      ctx.fillStyle = prim.fill;
      ctx.fill();
      if (prim.stroke) {
        ctx.strokeStyle = prim.stroke;
        ctx.lineWidth = prim.lineWidth ?? 0.55;
        ctx.stroke();
      }
    } else if (prim.kind === 'line') {
      ctx.beginPath();
      prim.pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.strokeStyle = prim.stroke;
      ctx.lineWidth = prim.lineWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(prim.x, prim.y, prim.radius, 0, Math.PI * 2);
      ctx.fillStyle = prim.fill;
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Isolated 3D studio showcase used in PenPreviewCanvas (Play Hub, Landing Showcase & Armory Shop).
 */
export function renderPenShowcase3D(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  spec: PenSpec,
  timeSec: number,
  turntable = true
): void {
  ctx.clearRect(0, 0, width, height);

  const hasFx = spec.animationStyle !== 'none';
  const span = spec.length + (spec.animationStyle === 'flame' ? 76 : 48);
  const baseScale = Math.min(width / span, height / (spec.radius * 5.6)) * 1.05;

  const studioProj: CameraProjection = {
    canvasWidth: width,
    canvasHeight: height,
    arenaWidth: 0,
    arenaHeight: 0,
    pitch: 0.64,
    yaw: turntable ? Math.sin(timeSec * 0.7) * 0.22 : 0.16,
    camDist: 860,
    baseScale,
    centerX: width * 0.5,
    centerY: height * 0.56,
  };

  // Soft studio shadow directly underneath the floating 3D pen
  const xOffset = spec.animationStyle === 'flame' ? 14 : 0;
  const shLeft = projectPoint(studioProj, xOffset - spec.length * 0.44, 6, -spec.radius * 0.45);
  const shRight = projectPoint(studioProj, xOffset + spec.length * 0.44, 6, -spec.radius * 0.45);
  ctx.save();
  ctx.strokeStyle = 'rgba(2, 6, 23, 0.24)';
  ctx.lineWidth = Math.max(8, spec.radius * baseScale * 1.45);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(shLeft.x, shLeft.y);
  ctx.lineTo(shRight.x, shRight.y);
  ctx.stroke();
  ctx.restore();

  drawRealisticPen3D(
    ctx,
    studioProj,
    spec,
    {
      x: xOffset,
      y: 0,
      z: 0,
      angle: -0.06 + (turntable ? Math.sin(timeSec * 0.9) * 0.04 : 0),
      tiltAngle: hasFx ? 0.09 + Math.sin(timeSec * 1.5) * 0.04 : 0.09,
      rollAngle: turntable ? -0.32 + Math.sin(timeSec * 1.1) * 0.25 : -0.32,
    },
    { timeSec, isActiveTurn: false, playerSide: 0 }
  );
}
