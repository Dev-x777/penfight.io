import { getPenById } from '@shared/pens';
import { getPenMassAndInertia } from '@shared/physics';
import type { ArenaConfig, ArenaObstacle, PenSpec, PenState, SurfaceZone, WallEdgeType } from '@shared/types';
import {
  type CameraProjection,
  type CameraState,
  createCameraProjection,
  getLocalPlaneTransform,
  getTargetCamera,
  getTiltedPenTransform,
  projectPoint,
  screenToWorldPoint,
} from './camera';
import { drawRealisticPen3D } from './penRenderer';
import type { VfxSystem } from './vfx';

export const WORLD_MARGIN = 110;

export interface AimOverlayState {
  active: boolean;
  playerIndex: 0 | 1;
  angle: number;
  power: number;
  hitOffset: number;
  isOpponent?: boolean;
  canceling?: boolean;
}

export interface ScoreboardInfo {
  playerAName: string;
  playerBName: string;
  scoreA: number;
  scoreB: number;
  roundsToWin: number;
}

function isDarkThemeActive(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
}

function getThemeColors(arena: ArenaConfig, isDark = isDarkThemeActive()): {
  floorBg: string;
  floorTileLine: string;
  wallBg: string;
  tableTop: string;
  tableBottom: string;
  edgeRim: string;
  grainColor: string;
  isNeon: boolean;
} {
  switch (arena.theme) {
    case 'school-desk':
      return {
        floorBg: isDark ? '#2B2823' : '#C9C0AE',
        floorTileLine: isDark ? 'rgba(20, 18, 15, 0.45)' : 'rgba(92, 82, 68, 0.28)',
        wallBg: isDark ? '#242B22' : '#737D66',
        tableTop: '#C99357',
        tableBottom: '#B27C41',
        edgeRim: '#704721',
        grainColor: 'rgba(105, 60, 20, 0.14)',
        isNeon: false,
      };
    case 'study-table':
      return {
        floorBg: isDark ? '#24211D' : '#C4BAA8',
        floorTileLine: isDark ? 'rgba(15, 13, 11, 0.48)' : 'rgba(85, 74, 60, 0.28)',
        wallBg: isDark ? '#222624' : '#656D62',
        tableTop: '#6b3e26',
        tableBottom: '#4e2a18',
        edgeRim: '#2e160b',
        grainColor: 'rgba(255, 220, 180, 0.06)',
        isNeon: false,
      };
    case 'classroom':
      return {
        floorBg: isDark ? '#262925' : '#C6C5B8',
        floorTileLine: isDark ? 'rgba(16, 18, 15, 0.45)' : 'rgba(72, 78, 68, 0.28)',
        wallBg: isDark ? '#222B23' : '#6C7A63',
        tableTop: '#D4AA72',
        tableBottom: '#BE9157',
        edgeRim: '#7C5123',
        grainColor: 'rgba(115, 70, 28, 0.12)',
        isNeon: false,
      };
    case 'wooden-table':
      return {
        floorBg: isDark ? '#24201E' : '#C7BCB0',
        floorTileLine: isDark ? 'rgba(15, 12, 10, 0.48)' : 'rgba(88, 72, 58, 0.28)',
        wallBg: isDark ? '#29221F' : '#75685C',
        tableTop: '#8f3f21',
        tableBottom: '#692913',
        edgeRim: '#3f1508',
        grainColor: 'rgba(35, 10, 4, 0.16)',
        isNeon: false,
      };
    case 'ink-bowl':
      return {
        floorBg: isDark ? '#141720' : '#242C3D',
        floorTileLine: 'rgba(255, 255, 255, 0.07)',
        wallBg: '#161B26',
        tableTop: '#16213e',
        tableBottom: '#0f172a',
        edgeRim: '#06b6d4',
        grainColor: 'rgba(56, 189, 248, 0.07)',
        isNeon: true,
      };
    case 'neon-stadium':
      return {
        floorBg: isDark ? '#14131E' : '#232036',
        floorTileLine: 'rgba(255, 255, 255, 0.07)',
        wallBg: '#151224',
        tableTop: '#13112b',
        tableBottom: '#0b0a1d',
        edgeRim: '#a855f7',
        grainColor: 'rgba(168, 85, 247, 0.09)',
        isNeon: true,
      };
    case 'custom':
    default:
      return {
        floorBg: isDark ? '#22201D' : '#C8C1B4',
        floorTileLine: isDark ? 'rgba(16, 14, 12, 0.45)' : 'rgba(72, 68, 60, 0.25)',
        wallBg: isDark ? '#1F2429' : '#6D7678',
        tableTop: '#334155',
        tableBottom: '#1e293b',
        edgeRim: '#0f172a',
        grainColor: 'rgba(255, 255, 255, 0.07)',
        isNeon: true,
      };
  }
}

function sampleRoundedRectPerimeter(w: number, h: number, cr: number): Array<{ x: number; y: number }> {
  const r = Math.min(cr, w * 0.48, h * 0.48);
  if (r <= 1) {
    return [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ];
  }
  const pts: Array<{ x: number; y: number }> = [];
  const steps = 6;
  const corners = [
    { cx: w - r, cy: r, start: -Math.PI / 2, end: 0 },
    { cx: w - r, cy: h - r, start: 0, end: Math.PI / 2 },
    { cx: r, cy: h - r, start: Math.PI / 2, end: Math.PI },
    { cx: r, cy: r, start: Math.PI, end: Math.PI * 1.5 },
  ];
  for (const c of corners) {
    for (let i = 0; i <= steps; i++) {
      const a = c.start + ((c.end - c.start) * i) / steps;
      pts.push({ x: c.cx + Math.cos(a) * r, y: c.cy + Math.sin(a) * r });
    }
  }
  return pts;
}

function traceWorldPolygon(
  ctx: CanvasRenderingContext2D,
  proj: CameraProjection,
  pts: Array<{ x: number; y: number }>,
  wz = 0
): void {
  ctx.beginPath();
  pts.forEach((pt, idx) => {
    const p = projectPoint(proj, pt.x, pt.y, wz);
    if (idx === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
}

function applyPlaneTransform(
  ctx: CanvasRenderingContext2D,
  proj: CameraProjection,
  wx: number,
  wy: number,
  wz = 0
): void {
  const m = getLocalPlaneTransform(proj, wx, wy, wz);
  ctx.transform(m.a, m.b, m.c, m.d, m.ox, m.oy);
}

function drawClippedWorldLine(
  ctx: CanvasRenderingContext2D,
  proj: CameraProjection,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  wz: number
): void {
  if (proj.pitch < 0.02) {
    const p1 = projectPoint(proj, x1, y1, wz);
    const p2 = projectPoint(proj, x2, y2, wz);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    return;
  }

  const cosY = Math.cos(proj.yaw);
  const sinY = Math.sin(proj.yaw);
  const sinP = Math.sin(proj.pitch);
  const cosP = Math.cos(proj.pitch);

  const toCam = (wx: number, wy: number) => {
    const dx = wx - proj.arenaWidth * 0.5;
    const dz = wy - proj.arenaHeight * 0.5;
    const rx = dx * cosY - dz * sinY;
    const rz = dx * sinY + dz * cosY;
    const cz = proj.camDist - rz * cosP - wz * sinP;
    return { rx, rz, cz };
  };

  let a = toCam(x1, y1);
  let b = toCam(x2, y2);
  const minCz = 320;
  if (a.cz < minCz && b.cz < minCz) return;
  if (a.cz < minCz) {
    const t = (minCz - a.cz) / (b.cz - a.cz);
    a = { rx: a.rx + (b.rx - a.rx) * t, rz: a.rz + (b.rz - a.rz) * t, cz: minCz };
  } else if (b.cz < minCz) {
    const t = (minCz - b.cz) / (a.cz - b.cz);
    b = { rx: b.rx + (a.rx - b.rx) * t, rz: b.rz + (a.rz - b.rz) * t, cz: minCz };
  }

  const projCam = (c: { rx: number; rz: number; cz: number }) => {
    const pScale = proj.camDist / c.cz;
    return {
      x: proj.centerX + c.rx * pScale * proj.baseScale,
      y: proj.centerY + (c.rz * sinP - wz * cosP) * pScale * proj.baseScale,
    };
  };

  const p1 = projCam(a);
  const p2 = projCam(b);
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();
}

function drawClassroomBackdrop(
  ctx: CanvasRenderingContext2D,
  proj: CameraProjection,
  arena: ArenaConfig,
  colors: ReturnType<typeof getThemeColors>,
  scoreboard?: ScoreboardInfo
): void {
  const W = proj.canvasWidth;
  const H = proj.canvasHeight;

  // Flat or near-top-down mode renders clean simple tiled floor
  if (proj.pitch < 0.08) {
    ctx.fillStyle = colors.floorBg;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = colors.floorTileLine;
    ctx.lineWidth = 1;
    for (let gx = 0; gx < W; gx += 44) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, H);
      ctx.stroke();
    }
    for (let gy = 0; gy < H; gy += 44) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(W, gy);
      ctx.stroke();
    }
    return;
  }

  // Horizon / classroom wall baseboard line adapts smoothly with camera pitch
  const wallY = Math.round(H * 0.23 * Math.min(1.05, Math.max(0.22, proj.pitch / 0.85)));

  // Back Classroom Wall
  ctx.fillStyle = colors.wallBg;
  ctx.fillRect(0, 0, W, wallY);

  // Wall subtle ambient vignette
  const wallShade = ctx.createLinearGradient(0, 0, 0, wallY);
  wallShade.addColorStop(0, 'rgba(0,0,0,0.18)');
  wallShade.addColorStop(1, 'rgba(0,0,0,0.03)');
  ctx.fillStyle = wallShade;
  ctx.fillRect(0, 0, W, wallY);

  // Wall baseboard trim
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, wallY - 5, W, 5);

  // Classroom Tiled Floor
  ctx.fillStyle = colors.floorBg;
  ctx.fillRect(0, wallY, W, H - wallY);

  // Perspective floor tile lines anchored to the floor plane wz = -210
  const floorZ = -210;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, wallY, W, H - wallY);
  ctx.clip();

  ctx.strokeStyle = colors.floorTileLine;
  ctx.lineWidth = 1.3;
  const tileStep = 140;
  const minX = -4200;
  const maxX = arena.width + 4200;
  const minY = -4200;
  const maxY = arena.height + 4200;
  for (let wx = minX; wx <= maxX; wx += tileStep) {
    drawClippedWorldLine(ctx, proj, wx, minY, wx, maxY, floorZ);
  }
  for (let wy = minY; wy <= maxY; wy += tileStep) {
    drawClippedWorldLine(ctx, proj, minX, wy, maxX, wy, floorZ);
  }

  // Neighboring classroom wooden benches depth-sorted by camera cz
  if (!colors.isNeon) {
    const benches = [
      { bx: -640, by: 60, bw: 320, bh: 480 },
      { bx: arena.width + 320, by: 60, bw: 320, bh: 480 },
    ]
      .map((b) => ({
        ...b,
        cz: projectPoint(proj, b.bx + b.bw * 0.5, b.by + b.bh * 0.5, -40).cz,
      }))
      .sort((a, b) => b.cz - a.cz);

    for (const { bx, by, bw, bh } of benches) {
      const bPts = [
        { x: bx, y: by },
        { x: bx + bw, y: by },
        { x: bx + bw, y: by + bh },
        { x: bx, y: by + bh },
      ];
      const topPts = bPts.map((c) => projectPoint(proj, c.x, c.y, 0));
      const minCz = Math.min(...topPts.map((p) => p.cz));
      const minSx = Math.min(...topPts.map((p) => p.x));
      const maxSx = Math.max(...topPts.map((p) => p.x));
      // Skip neighboring benches clipped behind camera or whose slab lies completely offscreen
      if (minCz < 460 || maxSx < 18 || minSx > W - 18) continue;

      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      traceWorldPolygon(ctx, proj, bPts, floorZ + 2);
      ctx.fill();

      const benchLegs = bPts
        .map((c) => ({
          top: projectPoint(proj, c.x, c.y, -10),
          bot: projectPoint(proj, c.x, c.y, floorZ),
        }))
        .sort((a, b) => b.top.cz - a.top.cz);

      ctx.lineCap = 'round';
      for (const leg of benchLegs) {
        ctx.strokeStyle = '#141414';
        ctx.lineWidth = Math.max(3, 5 * leg.top.scale);
        ctx.beginPath();
        ctx.moveTo(leg.top.x, leg.top.y);
        ctx.lineTo(leg.bot.x, leg.bot.y);
        ctx.stroke();
      }
      ctx.fillStyle = '#5c3818';
      traceWorldPolygon(ctx, proj, bPts, -18);
      ctx.fill();
      ctx.fillStyle = '#8b572a';
      traceWorldPolygon(ctx, proj, bPts, 0);
      ctx.fill();
    }
  }

  // Main Desk Floor Shadow & Depth-Sorted 3D Tubular Metal Desk Frame
  const legInset = 36;
  const legCorners = [
    { x: legInset, y: legInset },
    { x: arena.width - legInset, y: legInset },
    { x: arena.width - legInset, y: arena.height - legInset },
    { x: legInset, y: arena.height - legInset },
  ];
  const shadowPoly = [
    { x: 52, y: 62 },
    { x: arena.width + 62, y: 62 },
    { x: arena.width + 78, y: arena.height + 68 },
    { x: 68, y: arena.height + 68 },
  ];
  ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
  traceWorldPolygon(ctx, proj, shadowPoly, floorZ + 2);
  ctx.fill();

  interface FrameBar {
    p1: { x: number; y: number; scale: number; cz: number };
    p2: { x: number; y: number; scale: number; cz: number };
    cz: number;
    width: number;
    isLeg: boolean;
  }

  const frameBars: FrameBar[] = [];
  for (const lc of legCorners) {
    const top = projectPoint(proj, lc.x, lc.y, -16);
    const bot = projectPoint(proj, lc.x, lc.y, floorZ);
    frameBars.push({
      p1: top,
      p2: bot,
      cz: (top.cz + bot.cz) * 0.5,
      width: 11,
      isLeg: true,
    });
  }

  // Upper apron rails under the desk slab (wz = -28)
  for (let i = 0; i < 4; i++) {
    const a = legCorners[i];
    const b = legCorners[(i + 1) % 4];
    const p1 = projectPoint(proj, a.x, a.y, -28);
    const p2 = projectPoint(proj, b.x, b.y, -28);
    frameBars.push({ p1, p2, cz: (p1.cz + p2.cz) * 0.5, width: 7.5, isLeg: false });
  }

  // Lower H-stretcher bars for realistic school desk tubular frame (wz = -142)
  const leftSide1 = projectPoint(proj, legCorners[0].x, legCorners[0].y, -142);
  const leftSide2 = projectPoint(proj, legCorners[3].x, legCorners[3].y, -142);
  const rightSide1 = projectPoint(proj, legCorners[1].x, legCorners[1].y, -142);
  const rightSide2 = projectPoint(proj, legCorners[2].x, legCorners[2].y, -142);
  const midLeft = projectPoint(proj, legCorners[0].x, arena.height * 0.5, -142);
  const midRight = projectPoint(proj, legCorners[1].x, arena.height * 0.5, -142);
  frameBars.push(
    { p1: leftSide1, p2: leftSide2, cz: (leftSide1.cz + leftSide2.cz) * 0.5, width: 6.5, isLeg: false },
    { p1: rightSide1, p2: rightSide2, cz: (rightSide1.cz + rightSide2.cz) * 0.5, width: 6.5, isLeg: false },
    { p1: midLeft, p2: midRight, cz: (midLeft.cz + midRight.cz) * 0.5, width: 6.5, isLeg: false }
  );

  frameBars.sort((a, b) => b.cz - a.cz);
  ctx.lineCap = 'round';
  for (const bar of frameBars) {
    const avgScale = (bar.p1.scale + bar.p2.scale) * 0.5;
    const w = Math.max(3.5, bar.width * avgScale);
    if (bar.isLeg) {
      // Rubber floor cap at leg foot
      ctx.fillStyle = '#09090b';
      ctx.beginPath();
      ctx.ellipse(bar.p2.x, bar.p2.y, w * 0.68, w * 0.44, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(bar.p1.x, bar.p1.y);
    ctx.lineTo(bar.p2.x, bar.p2.y);
    ctx.stroke();

    // Subtle steel specular highlight along bar
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = Math.max(1.2, w * 0.24);
    ctx.beginPath();
    ctx.moveTo(bar.p1.x - w * 0.16, bar.p1.y);
    ctx.lineTo(bar.p2.x - w * 0.16, bar.p2.y);
    ctx.stroke();
  }
  ctx.restore();

  // Classroom Green Chalkboard mounted on back wall with LIVE SCOREBOARD!
  const boardW = W < 640 ? Math.min(296, W * 0.77) : Math.min(480, W * 0.46);
  const boardH = Math.max(92, wallY * 0.84);
  const boardX = W < 640 ? 12 : (W - boardW) * 0.5;
  const boardY = Math.max(6, (wallY - boardH) * 0.42);

  ctx.save();
  // Board shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(boardX + 4, boardY + 6, boardW, boardH);

  // Wooden frame
  ctx.fillStyle = '#4A2C16';
  ctx.beginPath();
  ctx.roundRect(boardX - 6, boardY - 6, boardW + 12, boardH + 12, 4);
  ctx.fill();

  // Chalkboard green surface
  ctx.fillStyle = '#193125';
  ctx.fillRect(boardX, boardY, boardW, boardH);

  // Chalk tray at bottom
  ctx.fillStyle = '#5E391E';
  ctx.fillRect(boardX - 8, boardY + boardH + 3, boardW + 16, 6);
  // Two white chalk sticks
  ctx.fillStyle = '#F3F4F6';
  ctx.fillRect(boardX + boardW * 0.42, boardY + boardH + 1, 16, 3);
  ctx.fillRect(boardX + boardW * 0.49, boardY + boardH + 1, 12, 3);

  // Chalk content
  ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
  ctx.font = `600 ${Math.max(9, Math.round(boardH * 0.1))}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText('Std. 9 - A', boardX + 12, boardY + 16);
  ctx.textAlign = 'right';
  ctx.fillText('Sub : Pen Fight', boardX + boardW - 12, boardY + 16);

  if (boardW > 280) {
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(241, 245, 249, 0.58)';
    ctx.font = `italic 500 ${Math.max(9, Math.round(boardH * 0.095))}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('"Practice makes a man perfect"', boardX + boardW * 0.52, boardY + 26);
  }

  if (scoreboard) {
    const sx = boardX + 16;
    const sy = boardY + boardH * 0.44;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.font = `700 ${Math.max(11, Math.round(boardH * 0.13))}px "Bricolage Grotesque", sans-serif`;
    ctx.fillText(`PEN FIGHT  ·  best of ${scoreboard.roundsToWin * 2 - 1}`, sx, sy);

    ctx.font = `600 ${Math.max(10, Math.round(boardH * 0.13))}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#93C5FD';
    ctx.fillText(scoreboard.playerAName.slice(0, 10), sx, sy + boardH * 0.22);
    ctx.fillStyle = '#FCA5A5';
    ctx.fillText(scoreboard.playerBName.slice(0, 10), sx, sy + boardH * 0.42);

    const scoreX = sx + boardW * 0.43;
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(String(scoreboard.scoreA), scoreX, sy + boardH * 0.22);
    ctx.fillText(String(scoreboard.scoreB), scoreX, sy + boardH * 0.42);

    // Chalk round boxes
    const boxSize = Math.max(9, Math.round(boardH * 0.12));
    const boxesStart = scoreX + 26;
    for (let i = 0; i < scoreboard.roundsToWin; i++) {
      const bx = boxesStart + i * (boxSize + 4);
      ctx.strokeStyle = 'rgba(241,245,249,0.55)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx, sy + boardH * 0.11, boxSize, boxSize);
      if (i < scoreboard.scoreA) {
        ctx.fillStyle = '#60A5FA';
        ctx.fillRect(bx + 2, sy + boardH * 0.11 + 2, boxSize - 4, boxSize - 4);
      }

      ctx.strokeRect(bx, sy + boardH * 0.31, boxSize, boxSize);
      if (i < scoreboard.scoreB) {
        ctx.fillStyle = '#F87171';
        ctx.fillRect(bx + 2, sy + boardH * 0.31 + 2, boxSize - 4, boxSize - 4);
      }
    }
  }
  ctx.restore();
}

function drawSurfaceZone(ctx: CanvasRenderingContext2D, zone: SurfaceZone, timeSec: number): void {
  ctx.save();
  ctx.translate(zone.x, zone.y);
  ctx.rotate(zone.angle);

  const hw = zone.width * 0.5;
  const hh = zone.height * 0.5;

  if (zone.effect === 'sticky') {
    if (zone.label?.toLowerCase().includes('note')) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      ctx.fillRect(-hw + 4, -hh + 5, zone.width, zone.height);
      ctx.fillStyle = zone.color;
      ctx.fillRect(-hw, -hh, zone.width, zone.height);
      ctx.strokeStyle = 'rgba(161, 98, 7, 0.22)';
      ctx.lineWidth = 1;
      for (let ly = -hh + 22; ly < hh - 8; ly += 18) {
        ctx.beginPath();
        ctx.moveTo(-hw + 10, ly);
        ctx.lineTo(hw - 10, ly);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = zone.color;
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, zone.width, zone.height, 14);
      ctx.fill();
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-hw + 8, -hh + 8, zone.width - 16, zone.height - 16, 10);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  } else if (zone.effect === 'slick') {
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = zone.color;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, zone.width, zone.height, 18);
    ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-hw + 22, hh - 16);
    ctx.lineTo(-hw + 68, -hh + 16);
    ctx.moveTo(-hw + 52, hh - 16);
    ctx.lineTo(-hw + 98, -hh + 16);
    ctx.stroke();
  } else if (zone.effect === 'boost') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, zone.width, zone.height, 12);
    ctx.fill();
    ctx.strokeStyle = zone.color;
    ctx.lineWidth = 2;
    ctx.stroke();

    const dir = zone.boostVec && zone.boostVec.x < 0 ? -1 : 1;
    const offset = ((timeSec * 60) % 28) * dir;
    ctx.strokeStyle = zone.color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let x = -hw + 24; x < hw - 20; x += 28) {
      const cx = x + offset;
      if (cx < -hw + 14 || cx > hw - 14) continue;
      ctx.beginPath();
      ctx.moveTo(cx - 7 * dir, -10);
      ctx.lineTo(cx + 6 * dir, 0);
      ctx.lineTo(cx - 7 * dir, 10);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawObstacleShadow(ctx: CanvasRenderingContext2D, proj: CameraProjection, obs: ArenaObstacle): void {
  ctx.save();
  applyPlaneTransform(ctx, proj, obs.x + 5, obs.y + 7, 0.5);
  ctx.rotate(obs.angle);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.30)';
  if (obs.shape === 'circle') {
    const r = obs.radius ?? 28;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.04, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const w = obs.width ?? 80;
    const h = obs.height ?? 40;
    ctx.beginPath();
    ctx.roundRect(-w * 0.5, -h * 0.5, w, h, 6);
    ctx.fill();
  }
  ctx.restore();
}

function getObstacleHeight(obs: ArenaObstacle): number {
  if (obs.material === 'mug') return 36;
  if (obs.material === 'lamp_base') return 26;
  if (obs.shape === 'circle') return 15;
  if (obs.material === 'book') return 22;
  if (obs.material === 'pencil_case') return 20;
  if (obs.material === 'eraser') return 14;
  if (obs.material === 'ruler') return 5;
  return 16;
}

function drawObstacle3D(ctx: CanvasRenderingContext2D, proj: CameraProjection, obs: ArenaObstacle): void {
  const obsH = getObstacleHeight(obs);
  const lightX = -0.58;
  const lightY = -0.62;

  if (obs.shape === 'circle') {
    const r = obs.radius ?? 28;
    const cosA = Math.cos(obs.angle);
    const sinA = Math.sin(obs.angle);
    const centerCz = projectPoint(proj, obs.x, obs.y, obsH * 0.5).cz;

    const drawMugHandle = () => {
      if (obs.material !== 'mug') return;
      const anchorX = obs.x + (r - 2) * cosA;
      const anchorY = obs.y + (r - 2) * sinA;
      const pts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const th = -Math.PI * 0.45 + t * Math.PI * 0.9;
        const ext = Math.cos(th) * 14;
        const z = obsH * 0.52 + Math.sin(th) * (obsH * 0.34);
        const p = projectPoint(proj, anchorX + ext * cosA, anchorY + ext * sinA, z);
        pts.push({ x: p.x, y: p.y });
      }
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.lineWidth = Math.max(4.5, 8.5 * projectPoint(proj, anchorX, anchorY, obsH * 0.5).scale);
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      ctx.strokeStyle = obs.color;
      ctx.lineWidth = Math.max(3.5, 6.8 * projectPoint(proj, anchorX, anchorY, obsH * 0.5).scale);
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.restore();
    };

    const handleCz = projectPoint(proj, obs.x + (r + 8) * cosA, obs.y + (r + 8) * sinA, obsH * 0.5).cz;
    if (handleCz > centerCz) drawMugHandle();

    if (proj.pitch >= 0.06) {
      const segs = 28;
      interface CylQuad {
        ta: { x: number; y: number; cz: number };
        tb: { x: number; y: number; cz: number };
        ba: { x: number; y: number; cz: number };
        bb: { x: number; y: number; cz: number };
        cz: number;
        light: number;
      }
      const quads: CylQuad[] = [];
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const am = (a0 + a1) * 0.5;
        const x0 = obs.x + Math.cos(a0) * r;
        const y0 = obs.y + Math.sin(a0) * r;
        const x1 = obs.x + Math.cos(a1) * r;
        const y1 = obs.y + Math.sin(a1) * r;
        const ta = projectPoint(proj, x0, y0, obsH);
        const tb = projectPoint(proj, x1, y1, obsH);
        const ba = projectPoint(proj, x0, y0, 0);
        const bb = projectPoint(proj, x1, y1, 0);
        const cz = (ta.cz + tb.cz + ba.cz + bb.cz) * 0.25;
        const light = Math.cos(am) * lightX + Math.sin(am) * lightY;
        quads.push({ ta, tb, ba, bb, cz, light });
      }
      quads.sort((a, b) => b.cz - a.cz);
      for (const q of quads) {
        ctx.beginPath();
        ctx.moveTo(q.ta.x, q.ta.y);
        ctx.lineTo(q.tb.x, q.tb.y);
        ctx.lineTo(q.bb.x, q.bb.y);
        ctx.lineTo(q.ba.x, q.ba.y);
        ctx.closePath();
        ctx.fillStyle = obs.color;
        ctx.fill();
        if (q.light > 0.1) {
          ctx.fillStyle = `rgba(255, 255, 255, ${(q.light * 0.24).toFixed(3)})`;
          ctx.fill();
        } else {
          ctx.fillStyle = `rgba(0, 0, 0, ${(Math.max(0.08, -q.light * 0.34 + 0.08)).toFixed(3)})`;
          ctx.fill();
        }
      }
    }

    // Top circular face at wz = obsH
    ctx.save();
    applyPlaneTransform(ctx, proj, obs.x, obs.y, obsH);
    ctx.rotate(obs.angle);

    if (obs.material === 'mug') {
      ctx.fillStyle = obs.color;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Recessed hot coffee + ceramic rim lip
      ctx.fillStyle = obs.accentColor ?? '#451a03';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(254, 243, 199, 0.48)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(-4, -3, r * 0.5, -0.7, 1.3);
      ctx.stroke();
    } else if (obs.material === 'lamp_base') {
      ctx.fillStyle = obs.color;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = obs.accentColor ?? '#fbbf24';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = obs.accentColor ?? '#fbbf24';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      // Short brass neck post rising slightly above base
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(-2, -2, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = obs.color;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = obs.accentColor ?? '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.arc(-r * 0.22, -r * 0.22, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    if (handleCz <= centerCz) drawMugHandle();
    return;
  }

  // Rectangular / chamfered 3D prism obstacles (book, eraser, ruler, pencil_case)
  const w = obs.width ?? 80;
  const h = obs.height ?? 40;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const ch = obs.material === 'ruler' ? 1.8 : 4.2;

  const localPts: Array<{ lx: number; ly: number }> = [
    { lx: -hw + ch, ly: -hh },
    ...(obs.material === 'eraser' ? [{ lx: 0, ly: -hh }] : []),
    { lx: hw - ch, ly: -hh },
    { lx: hw, ly: -hh + ch },
    { lx: hw, ly: hh - ch },
    { lx: hw - ch, ly: hh },
    ...(obs.material === 'eraser' ? [{ lx: 0, ly: hh }] : []),
    { lx: -hw + ch, ly: hh },
    { lx: -hw, ly: hh - ch },
    { lx: -hw, ly: -hh + ch },
  ];

  const cosA = Math.cos(obs.angle);
  const sinA = Math.sin(obs.angle);
  const worldPts = localPts.map((pt) => ({
    lx: pt.lx,
    ly: pt.ly,
    wx: obs.x + pt.lx * cosA - pt.ly * sinA,
    wy: obs.y + pt.lx * sinA + pt.ly * cosA,
  }));

  if (proj.pitch >= 0.05) {
    interface PrismQuad {
      ta: { x: number; y: number; cz: number };
      tb: { x: number; y: number; cz: number };
      ba: { x: number; y: number; cz: number };
      bb: { x: number; y: number; cz: number };
      cz: number;
      light: number;
      midLx: number;
      midLy: number;
    }
    const quads: PrismQuad[] = [];
    for (let i = 0; i < worldPts.length; i++) {
      const a = worldPts[i];
      const b = worldPts[(i + 1) % worldPts.length];
      const ta = projectPoint(proj, a.wx, a.wy, obsH);
      const tb = projectPoint(proj, b.wx, b.wy, obsH);
      const ba = projectPoint(proj, a.wx, a.wy, 0);
      const bb = projectPoint(proj, b.wx, b.wy, 0);
      const edx = b.wx - a.wx;
      const edy = b.wy - a.wy;
      const elen = Math.hypot(edx, edy) || 1;
      // Local points are clockwise in screen/world Y-down -> outward normal is (edy, -edx)
      const nx = edy / elen;
      const ny = -edx / elen;
      const light = nx * lightX + ny * lightY;
      quads.push({
        ta,
        tb,
        ba,
        bb,
        cz: (ta.cz + tb.cz + ba.cz + bb.cz) * 0.25,
        light,
        midLx: (a.lx + b.lx) * 0.5,
        midLy: (a.ly + b.ly) * 0.5,
      });
    }
    quads.sort((a, b) => b.cz - a.cz);

    for (const q of quads) {
      let sideColor = obs.color;
      if (obs.material === 'book') {
        // Spine stays cover color; the three page edges show cream paper sheets
        sideColor = q.midLx < -hw * 0.85 ? obs.color : '#f3eee2';
      } else if (obs.material === 'eraser') {
        sideColor = q.midLx >= 0 ? (obs.accentColor ?? '#3b82f6') : obs.color;
      } else if (obs.material === 'ruler') {
        sideColor = '#94a3b8';
      }

      ctx.beginPath();
      ctx.moveTo(q.ta.x, q.ta.y);
      ctx.lineTo(q.tb.x, q.tb.y);
      ctx.lineTo(q.bb.x, q.bb.y);
      ctx.lineTo(q.ba.x, q.ba.y);
      ctx.closePath();
      ctx.fillStyle = sideColor;
      ctx.fill();

      if (q.light > 0.05) {
        ctx.fillStyle = `rgba(255, 255, 255, ${(q.light * 0.22).toFixed(3)})`;
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(0.42, 0.14 - q.light * 0.25).toFixed(3)})`;
        ctx.fill();
      }

      // Page sheet lines on 3D book page walls
      if (obs.material === 'book' && q.midLx >= -hw * 0.85) {
        ctx.strokeStyle = 'rgba(120, 113, 108, 0.28)';
        ctx.lineWidth = 0.8;
        for (const f of [0.28, 0.52, 0.76]) {
          ctx.beginPath();
          ctx.moveTo(q.ta.x + (q.ba.x - q.ta.x) * f, q.ta.y + (q.ba.y - q.ta.y) * f);
          ctx.lineTo(q.tb.x + (q.bb.x - q.tb.x) * f, q.tb.y + (q.bb.y - q.tb.y) * f);
          ctx.stroke();
        }
      }
    }
  }

  // Top surface at wz = obsH
  ctx.save();
  applyPlaneTransform(ctx, proj, obs.x, obs.y, obsH);
  ctx.rotate(obs.angle);

  if (obs.material === 'eraser') {
    ctx.fillStyle = obs.color;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, w, h, 5);
    ctx.fill();
    ctx.fillStyle = obs.accentColor ?? '#3b82f6';
    ctx.beginPath();
    ctx.roundRect(0, -hh, hw, h, [0, 5, 5, 0]);
    ctx.fill();
    // Subtle sleeve bevel highlight
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(-hw + 3, -hh + 3, w - 6, h * 0.28);
    ctx.strokeStyle = 'rgba(255,255,255,0.38)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(-hw + 1, -hh + 1, w - 2, h - 2);
  } else if (obs.material === 'ruler') {
    const grad = ctx.createLinearGradient(-hw, -hh, -hw, hh);
    grad.addColorStop(0, '#f1f5f9');
    grad.addColorStop(0.55, '#cbd5e1');
    grad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, w, h, 2.5);
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.4;
    for (let tx = -hw + 10; tx <= hw - 10; tx += 10) {
      const tickH = tx % 30 === 0 ? 9 : 5;
      ctx.beginPath();
      ctx.moveTo(tx, hh);
      ctx.lineTo(tx, hh - tickH);
      ctx.stroke();
    }
  } else if (obs.material === 'book') {
    ctx.fillStyle = obs.color;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, w, h, 4);
    ctx.fill();
    // Spine groove
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(-hw + 12, -hh + 1, 3, h - 2);
    ctx.fillStyle = obs.accentColor ?? '#ffffff';
    ctx.globalAlpha = 0.28;
    ctx.fillRect(-hw + 4, -hh + 3, 7, h - 6);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(-hw + 20, -hh + 9, w - 30, h - 18);
  } else {
    ctx.fillStyle = obs.color;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, w, h, 8);
    ctx.fill();
    ctx.strokeStyle = obs.accentColor ?? '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(-hw + 12, 0);
    ctx.lineTo(hw - 12, 0);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawWallEdge(
  ctx: CanvasRenderingContext2D,
  wallType: WallEdgeType,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  isNeon: boolean
): void {
  if (wallType === 'open') {
    ctx.save();
    ctx.strokeStyle = isNeon ? 'rgba(244, 63, 94, 0.45)' : 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 10]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.lineCap = 'round';
  if (wallType === 'bumper') {
    ctx.strokeStyle = '#ec4899';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.strokeStyle = '#fbcfe8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  } else {
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawDeskEtchings(ctx: CanvasRenderingContext2D, arena: ArenaConfig): void {
  if (arena.theme !== 'school-desk' && arena.theme !== 'classroom') return;
  ctx.save();
  ctx.strokeStyle = 'rgba(72, 42, 14, 0.24)';
  ctx.fillStyle = 'rgba(72, 42, 14, 0.24)';
  ctx.lineWidth = 1.6;

  // Coffee / water bottle ring stain
  ctx.beginPath();
  ctx.arc(arena.width * 0.72, arena.height * 0.24, 24, 0, Math.PI * 2);
  ctx.stroke();

  // Tic-tac-toe "#" doodle
  const tx = arena.width * 0.18;
  const ty = arena.height * 0.22;
  ctx.beginPath();
  ctx.moveTo(tx - 10, ty - 4);
  ctx.lineTo(tx + 10, ty - 4);
  ctx.moveTo(tx - 10, ty + 4);
  ctx.lineTo(tx + 10, ty + 4);
  ctx.moveTo(tx - 4, ty - 10);
  ctx.lineTo(tx - 4, ty + 10);
  ctx.moveTo(tx + 4, ty - 10);
  ctx.lineTo(tx + 4, ty + 10);
  ctx.stroke();

  // "LAST BENCH" etched text & subtle scratches
  ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('LAST BENCH', arena.width * 0.76, arena.height * 0.78);

  ctx.strokeStyle = 'rgba(255, 240, 210, 0.14)';
  ctx.lineWidth = 1.2;
  const scratches = [
    [180, 410, 260, 445],
    [610, 180, 675, 225],
    [350, 290, 405, 265],
    [790, 390, 845, 360],
  ];
  for (const [x1, y1, x2, y2] of scratches) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawAimGuidePerspective(
  ctx: CanvasRenderingContext2D,
  proj: CameraProjection,
  pen: PenState,
  aim: AimOverlayState
): void {
  if (!aim.active || pen.isOut) return;
  const spec = getPenById(pen.penId);
  const { halfSeg } = getPenMassAndInertia(spec);

  const cosP = Math.cos(pen.angle);
  const sinP = Math.sin(pen.angle);
  const spineDist = aim.hitOffset * halfSeg * 0.78;
  const strikeX = pen.x + cosP * spineDist;
  const strikeY = pen.y + sinP * spineDist;

  const pStrike = projectPoint(proj, strikeX, strikeY, 3);
  const isOpp = Boolean(aim.isOpponent);

  ctx.save();

  // Signature white circular contact ring at exact strike point on the pen (penfight.xyz feel!)
  ctx.strokeStyle = aim.canceling ? 'rgba(255,255,255,0.45)' : isOpp ? 'rgba(255,255,255,0.75)' : '#FFFFFF';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(pStrike.x, pStrike.y, isOpp ? 5 : 7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = aim.canceling ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.28)';
  ctx.fill();

  if (aim.canceling) {
    ctx.font = '700 12px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.fillText('Drag further to flick', pStrike.x, pStrike.y - 18);
    ctx.restore();
    return;
  }

  const dirX = Math.cos(aim.angle);
  const dirY = Math.sin(aim.angle);
  const pullLen = 28 + aim.power * 165;
  const pPullEnd = projectPoint(proj, strikeX - dirX * pullLen, strikeY - dirY * pullLen, 3);

  // Clean white dashed pullback line fading out like penfight.xyz
  const grad = ctx.createLinearGradient(pStrike.x, pStrike.y, pPullEnd.x, pPullEnd.y);
  grad.addColorStop(0, isOpp ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.95)');
  grad.addColorStop(1, 'rgba(255,255,255,0.2)');

  ctx.strokeStyle = grad;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.setLineDash([7, 8]);
  ctx.beginPath();
  ctx.moveTo(pStrike.x, pStrike.y);
  ctx.lineTo(pPullEnd.x, pPullEnd.y);
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle forward sight line + small arrowhead so direction & spin are crystal clear
  if (!isOpp) {
    const fwdLen = 36 + aim.power * 90;
    const pFwd = projectPoint(proj, strikeX + dirX * fwdLen, strikeY + dirY * fwdLen, 3);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(pStrike.x, pStrike.y);
    ctx.lineTo(pFwd.x, pFwd.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Subtle spin curl indicator around strike point
    if (Math.abs(aim.hitOffset) > 0.16) {
      const pPen = projectPoint(proj, pen.x, pen.y, 4);
      const torqueSign = Math.sign((strikeX - pen.x) * dirY - (strikeY - pen.y) * dirX || aim.hitOffset) || 1;
      ctx.strokeStyle = '#FBBF24';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pPen.x, pPen.y, 20, -0.6 * torqueSign, 0.6 * torqueSign, torqueSign < 0);
      ctx.stroke();
    }

    // Compact power pill near cursor end
    const pct = Math.round(aim.power * 100);
    ctx.fillStyle = 'rgba(24, 24, 27, 0.82)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(pPullEnd.x - 22, pPullEnd.y + 10, 44, 21, 6);
    ctx.fill();
    ctx.stroke();
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${pct}%`, pPullEnd.x, pPullEnd.y + 20.5);
  }

  ctx.restore();
}

function drawPenGroundShadow(
  ctx: CanvasRenderingContext2D,
  proj: CameraProjection,
  pen: PenState,
  floorZ = -205
): void {
  const spec = getPenById(pen.penId);
  const surfaceZ = pen.isOut ? floorZ : 0.6;
  const heightAbove = Math.max(0, pen.zHeight - (pen.isOut ? floorZ : 0));
  const foreshorten = Math.max(0.52, Math.abs(Math.cos(pen.tiltAngle ?? 0)));
  const shadowLen = spec.length * foreshorten;
  const offset = 4 + Math.min(28, heightAbove * 0.14);

  ctx.save();
  applyPlaneTransform(ctx, proj, pen.x + offset, pen.y + offset * 1.25, surfaceZ);
  ctx.rotate(pen.angle);
  ctx.globalAlpha = Math.max(0.06, 0.28 - heightAbove * 0.0014);
  ctx.fillStyle = '#020617';
  ctx.beginPath();
  ctx.roundRect(-shadowLen * 0.5, -spec.radius * 0.9, shadowLen, spec.radius * 1.8, spec.radius * 0.9);
  ctx.fill();
  ctx.restore();
}

function drawTiltedPen3D(
  ctx: CanvasRenderingContext2D,
  proj: CameraProjection,
  pen: PenState,
  isActiveTurn: boolean,
  timeSec: number
): void {
  const spec = getPenById(pen.penId);

  // Subtle dashed tabletop turn selector ring resting under active pen
  if (isActiveTurn && !pen.isOut && pen.zHeight >= -2) {
    const halfLen = spec.length * 0.5;
    const r = spec.radius;
    ctx.save();
    const m = getTiltedPenTransform(proj, pen.x, pen.y, pen.zHeight + 0.6, pen.angle, pen.tiltAngle ?? 0);
    ctx.transform(m.a, m.b, m.c, m.d, m.ox, m.oy);
    ctx.strokeStyle = pen.playerIndex === 0 ? 'rgba(255, 255, 255, 0.85)' : 'rgba(200, 62, 43, 0.88)';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.roundRect(-halfLen - 6, -r - 6, spec.length + 12, r * 2 + 12, r + 6);
    ctx.stroke();
    ctx.restore();
  }

  drawRealisticPen3D(
    ctx,
    proj,
    spec,
    {
      x: pen.x,
      y: pen.y,
      z: pen.zHeight,
      angle: pen.angle,
      tiltAngle: pen.tiltAngle ?? 0,
    },
    {
      isActiveTurn,
      playerSide: pen.playerIndex,
      timeSec,
    }
  );
}

export function renderArenaScene(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  arena: ArenaConfig,
  pens: [PenState, PenState],
  options: {
    timeSec: number;
    activeTurn?: 0 | 1 | null;
    aim?: AimOverlayState | null;
    vfx?: VfxSystem | null;
    showSpawnMarkers?: boolean;
    isDark?: boolean;
    camera?: CameraState;
    scoreboard?: ScoreboardInfo;
  }
): void {
  const cam = options.camera ?? getTargetCamera('top');
  const proj = createCameraProjection(canvasWidth, canvasHeight, arena, cam);
  const colors = getThemeColors(arena, options.isDark ?? isDarkThemeActive());

  ctx.save();

  // Camera screen shake
  const shake = options.vfx?.shakeAmount ?? 0;
  const sx = shake > 0.2 ? (Math.random() * 2 - 1) * shake : 0;
  const sy = shake > 0.2 ? (Math.random() * 2 - 1) * shake : 0;
  ctx.translate(sx, sy);

  // 1. Classroom Wall, Chalkboard Scoreboard, Tile Floor, Neighboring Benches & 3D Tubular Steel Frame
  drawClassroomBackdrop(ctx, proj, arena, colors, options.scoreboard);

  const floorZ = -205;
  const outBehindPens: PenState[] = [];
  const outFrontPens: PenState[] = [];
  for (const pen of pens) {
    if (!pen.isOut) continue;
    drawPenGroundShadow(ctx, proj, pen, floorZ);
    const clampedX = Math.max(0, Math.min(arena.width, pen.x));
    const clampedY = Math.max(0, Math.min(arena.height, pen.y));
    const penPlaneCz = projectPoint(proj, pen.x, pen.y, 0).cz;
    const edgePlaneCz = projectPoint(proj, clampedX, clampedY, 0).cz;
    if (penPlaneCz > edgePlaneCz + 4) {
      outBehindPens.push(pen);
    } else {
      outFrontPens.push(pen);
    }
  }

  // 2. Render fallen pens BEHIND the desk slab first so desk overlaps them naturally
  outBehindPens.sort(
    (a, b) => projectPoint(proj, b.x, b.y, b.zHeight).cz - projectPoint(proj, a.x, a.y, a.zHeight).cz
  );
  for (const pen of outBehindPens) {
    drawTiltedPen3D(ctx, proj, pen, false, options.timeSec);
  }

  // 3. 3D Wooden Tabletop Slab (Depth-sorted lit edge bevel quads + bottom cap)
  const perim = sampleRoundedRectPerimeter(arena.width, arena.height, arena.cornerRadius);
  const slabThickness = proj.pitch > 0.08 ? 20 : 12;

  ctx.save();
  ctx.fillStyle = colors.edgeRim;
  traceWorldPolygon(ctx, proj, perim, -slabThickness);
  ctx.fill();

  interface SlabQuad {
    ta: { x: number; y: number; cz: number };
    tb: { x: number; y: number; cz: number };
    ba: { x: number; y: number; cz: number };
    bb: { x: number; y: number; cz: number };
    cz: number;
    light: number;
  }
  const slabQuads: SlabQuad[] = [];
  for (let i = 0; i < perim.length; i++) {
    const a = perim[i];
    const b = perim[(i + 1) % perim.length];
    const ta = projectPoint(proj, a.x, a.y, 0);
    const tb = projectPoint(proj, b.x, b.y, 0);
    const ba = projectPoint(proj, a.x, a.y, -slabThickness);
    const bb = projectPoint(proj, b.x, b.y, -slabThickness);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = dy / len;
    const ny = -dx / len;
    const light = nx * -0.55 + ny * -0.65;
    slabQuads.push({
      ta,
      tb,
      ba,
      bb,
      cz: (ta.cz + tb.cz + ba.cz + bb.cz) * 0.25,
      light,
    });
  }
  slabQuads.sort((a, b) => b.cz - a.cz);
  for (const q of slabQuads) {
    ctx.beginPath();
    ctx.moveTo(q.ta.x, q.ta.y);
    ctx.lineTo(q.tb.x, q.tb.y);
    ctx.lineTo(q.bb.x, q.bb.y);
    ctx.lineTo(q.ba.x, q.ba.y);
    ctx.closePath();
    ctx.fillStyle = colors.edgeRim;
    ctx.fill();
    if (q.light > 0.05) {
      ctx.fillStyle = `rgba(255, 255, 255, ${(q.light * 0.16).toFixed(3)})`;
      ctx.fill();
    } else {
      ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(0.32, 0.08 - q.light * 0.22).toFixed(3)})`;
      ctx.fill();
    }
  }
  ctx.restore();

  // Clipped Tabletop Surface (exact tabletop plane wz = 0, ZERO global affine skew)
  ctx.save();
  traceWorldPolygon(ctx, proj, perim, 0);
  ctx.clip();

  const pTL = projectPoint(proj, 0, 0, 0);
  const pBR = projectPoint(proj, arena.width, arena.height, 0);
  const surfGrad = ctx.createLinearGradient(pTL.x, pTL.y, pBR.x, pBR.y);
  surfGrad.addColorStop(0, colors.tableTop);
  surfGrad.addColorStop(1, colors.tableBottom);
  ctx.fillStyle = surfGrad;
  traceWorldPolygon(ctx, proj, perim, 0);
  ctx.fill();

  const drawWorldLine = (x1: number, y1: number, x2: number, y2: number) => {
    const a = projectPoint(proj, x1, y1, 0);
    const b = projectPoint(proj, x2, y2, 0);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };

  if (colors.isNeon) {
    ctx.strokeStyle = colors.grainColor;
    ctx.lineWidth = 1.4;
    for (let x = 40; x < arena.width; x += 60) {
      drawWorldLine(x, 0, x, arena.height);
    }
    for (let y = 40; y < arena.height; y += 60) {
      drawWorldLine(0, y, arena.width, y);
    }
    ctx.save();
    applyPlaneTransform(ctx, proj, arena.width * 0.5, arena.height * 0.5, 0);
    ctx.strokeStyle = colors.edgeRim;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 90, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else {
    ctx.strokeStyle = colors.grainColor;
    ctx.lineWidth = 1.8;
    for (let y = 16; y < arena.height; y += 24) {
      ctx.beginPath();
      const segs = 6;
      for (let s = 0; s <= segs; s++) {
        const wx = (arena.width * s) / segs;
        const wy = y + Math.sin(y * 0.05 + (s / segs) * Math.PI * 2) * 5;
        const p = projectPoint(proj, wx, wy, 0);
        if (s === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }

    if (arena.theme === 'school-desk') {
      ctx.save();
      applyPlaneTransform(ctx, proj, arena.width * 0.5, 40, 0);
      ctx.fillStyle = 'rgba(92, 52, 18, 0.24)';
      ctx.beginPath();
      ctx.roundRect(-arena.width * 0.26, -6, arena.width * 0.52, 12, 6);
      ctx.fill();
      ctx.restore();
    } else if (arena.theme === 'classroom') {
      ctx.strokeStyle = 'rgba(92, 52, 18, 0.24)';
      ctx.lineWidth = 3;
      drawWorldLine(arena.width * 0.5, 0, arena.width * 0.5, arena.height);
    } else if (arena.theme === 'wooden-table') {
      const sheen = ctx.createLinearGradient(pTL.x, pTL.y, pBR.x, pBR.y);
      sheen.addColorStop(0, 'rgba(255,255,255,0.13)');
      sheen.addColorStop(0.45, 'rgba(255,255,255,0.03)');
      sheen.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen;
      traceWorldPolygon(ctx, proj, perim, 0);
      ctx.fill();
    } else if (arena.theme === 'study-table') {
      const pLamp = projectPoint(proj, arena.width * 0.3, arena.height * 0.3, 0);
      const lamp = ctx.createRadialGradient(pLamp.x, pLamp.y, 24, pLamp.x, pLamp.y, canvasWidth * 0.5);
      lamp.addColorStop(0, 'rgba(253, 224, 71, 0.14)');
      lamp.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
      ctx.fillStyle = lamp;
      traceWorldPolygon(ctx, proj, perim, 0);
      ctx.fill();
    }

    // Etchings centered at arena center so doodles align accurately in all camera views
    ctx.save();
    applyPlaneTransform(ctx, proj, arena.width * 0.5, arena.height * 0.5, 0);
    ctx.translate(-arena.width * 0.5, -arena.height * 0.5);
    drawDeskEtchings(ctx, arena);
    ctx.restore();
  }

  for (const zone of arena.zones) {
    ctx.save();
    applyPlaneTransform(ctx, proj, zone.x, zone.y, 0);
    drawSurfaceZone(ctx, { ...zone, x: 0, y: 0 }, options.timeSec);
    ctx.restore();
  }

  if (options.showSpawnMarkers) {
    for (const [idx, sp] of [arena.spawnA, arena.spawnB].entries()) {
      ctx.save();
      applyPlaneTransform(ctx, proj, sp.x, sp.y, 0);
      ctx.strokeStyle = idx === 0 ? 'rgba(35,57,91,0.45)' : 'rgba(200,62,43,0.45)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Contact shadows on the tabletop surface (clipped neatly inside desk bounds)
  for (const obs of arena.obstacles) {
    drawObstacleShadow(ctx, proj, obs);
  }
  for (const pen of pens) {
    if (!pen.isOut) {
      drawPenGroundShadow(ctx, proj, pen, floorZ);
    }
  }

  const cr = arena.cornerRadius;
  const drawWallWorld = (wallType: WallEdgeType, x1: number, y1: number, x2: number, y2: number) => {
    const a = projectPoint(proj, x1, y1, 1);
    const b = projectPoint(proj, x2, y2, 1);
    drawWallEdge(ctx, wallType, a.x, a.y, b.x, b.y, colors.isNeon);
  };
  drawWallWorld(arena.walls.top, cr, 0, arena.width - cr, 0);
  drawWallWorld(arena.walls.bottom, cr, arena.height, arena.width - cr, arena.height);
  drawWallWorld(arena.walls.left, 0, cr, 0, arena.height - cr);
  drawWallWorld(arena.walls.right, arena.width, cr, arena.width, arena.height - cr);

  ctx.restore(); // End surface clip

  // Subtle rim highlight around tabletop edge
  ctx.save();
  ctx.strokeStyle = colors.isNeon ? colors.edgeRim : 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1.6;
  traceWorldPolygon(ctx, proj, perim, 0);
  ctx.stroke();
  ctx.restore();

  // 4. Depth-Sorted 3D Obstacles + Active Tilted Realistic Pens ON the table
  type RenderEntity =
    | { kind: 'obs'; cz: number; obs: ArenaObstacle }
    | { kind: 'pen'; cz: number; pen: PenState };

  const entities: RenderEntity[] = [];
  for (const obs of arena.obstacles) {
    const obsH = getObstacleHeight(obs);
    entities.push({
      kind: 'obs',
      cz: projectPoint(proj, obs.x, obs.y, obsH * 0.4).cz,
      obs,
    });
  }
  for (const pen of pens) {
    if (!pen.isOut) {
      entities.push({
        kind: 'pen',
        cz: projectPoint(proj, pen.x, pen.y, Math.max(0, pen.zHeight) + 6).cz,
        pen,
      });
    }
  }
  entities.sort((a, b) => b.cz - a.cz);

  for (const ent of entities) {
    if (ent.kind === 'obs') {
      drawObstacle3D(ctx, proj, ent.obs);
    } else {
      drawTiltedPen3D(ctx, proj, ent.pen, options.activeTurn === ent.pen.playerIndex, options.timeSec);
    }
  }

  // 4b. Fallen pens in FRONT of / off the near edge of the desk (visible falling onto floor)
  outFrontPens.sort(
    (a, b) => projectPoint(proj, b.x, b.y, b.zHeight).cz - projectPoint(proj, a.x, a.y, a.zHeight).cz
  );
  for (const pen of outFrontPens) {
    drawTiltedPen3D(ctx, proj, pen, false, options.timeSec);
  }

  if (options.vfx) {
    options.vfx.render(ctx, proj);
  }

  // 5. Perspective Slingshot Aim Guide
  if (options.aim?.active) {
    const targetPen = pens[options.aim.playerIndex];
    drawAimGuidePerspective(ctx, proj, targetPen, options.aim);
  }

  ctx.restore();
}

export function screenToWorld(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  arena: ArenaConfig,
  camera: CameraState = getTargetCamera('top')
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  const sx = clientX - rect.left;
  const sy = clientY - rect.top;
  const proj = createCameraProjection(rect.width, rect.height, arena, camera);
  return screenToWorldPoint(proj, sx, sy);
}
