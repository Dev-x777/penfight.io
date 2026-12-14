import type { ArenaConfig } from '@shared/types';

export type CameraView = 'front' | 'side' | 'top';

export interface CameraState {
  pitch: number; // 0 = top-down, ~0.82 = angled classroom view
  yaw: number; // -PI/2 = front facing chalkboard, 0 = side view
  zoom: number; // 1.0 default
}

export function getTargetCamera(view: CameraView): CameraState {
  switch (view) {
    case 'front':
      return { pitch: 0.78, yaw: -Math.PI / 2, zoom: 1.0 };
    case 'side':
      return { pitch: 0.74, yaw: 0, zoom: 1.0 };
    case 'top':
      return { pitch: 0, yaw: 0, zoom: 1.0 };
  }
}

export interface CameraProjection {
  canvasWidth: number;
  canvasHeight: number;
  arenaWidth: number;
  arenaHeight: number;
  pitch: number;
  yaw: number;
  camDist: number;
  baseScale: number;
  centerX: number;
  centerY: number;
}

export function createCameraProjection(
  canvasWidth: number,
  canvasHeight: number,
  arena: ArenaConfig,
  cam: CameraState
): CameraProjection {
  const zoom = Math.max(0.75, Math.min(1.45, cam.zoom || 1));
  const isTop = cam.pitch < 0.05;
  if (isTop) {
    const margin = 110;
    const totalW = arena.width + margin * 2;
    const totalH = arena.height + margin * 2;
    const baseScale = Math.min(canvasWidth / totalW, canvasHeight / totalH) * zoom;
    return {
      canvasWidth,
      canvasHeight,
      arenaWidth: arena.width,
      arenaHeight: arena.height,
      pitch: 0,
      yaw: cam.yaw,
      camDist: 1800,
      baseScale,
      centerX: canvasWidth * 0.5,
      centerY: canvasHeight * 0.5,
    };
  }

  const cosY = Math.abs(Math.cos(cam.yaw));
  const sinY = Math.abs(Math.sin(cam.yaw));
  const effW = arena.width * cosY + arena.height * sinY;
  const effH = arena.width * sinY + arena.height * cosY;

  const scaleX = canvasWidth / (effW * 1.44);
  const scaleY = canvasHeight / (effH * Math.sin(cam.pitch) * 1.7 + 250);
  const baseScale = Math.min(scaleX, scaleY) * zoom;

  return {
    canvasWidth,
    canvasHeight,
    arenaWidth: arena.width,
    arenaHeight: arena.height,
    pitch: cam.pitch,
    yaw: cam.yaw,
    camDist: 1480,
    baseScale,
    centerX: canvasWidth * 0.5,
    centerY: canvasHeight * 0.58,
  };
}

export function projectPoint(
  proj: CameraProjection,
  wx: number,
  wy: number,
  wz = 0
): { x: number; y: number; scale: number; cz: number } {
  const dx = wx - proj.arenaWidth * 0.5;
  const dz = wy - proj.arenaHeight * 0.5;

  const cosY = Math.cos(proj.yaw);
  const sinY = Math.sin(proj.yaw);
  const rx = dx * cosY - dz * sinY;
  const rz = dx * sinY + dz * cosY;

  if (proj.pitch < 0.02) {
    return {
      x: proj.centerX + rx * proj.baseScale,
      y: proj.centerY + (rz - wz * 0.22) * proj.baseScale,
      scale: proj.baseScale,
      cz: proj.camDist - wz,
    };
  }

  const sinP = Math.sin(proj.pitch);
  const cosP = Math.cos(proj.pitch);
  const cz = Math.max(260, proj.camDist - rz * cosP - wz * sinP);
  const pScale = proj.camDist / cz;

  const sxRaw = rx;
  const syRaw = rz * sinP - wz * cosP;

  return {
    x: proj.centerX + sxRaw * pScale * proj.baseScale,
    y: proj.centerY + syRaw * pScale * proj.baseScale,
    scale: pScale * proj.baseScale,
    cz,
  };
}

export function getLocalPlaneTransform(
  proj: CameraProjection,
  wx: number,
  wy: number,
  wz = 0
): { ox: number; oy: number; a: number; b: number; c: number; d: number } {
  const p0 = projectPoint(proj, wx, wy, wz);
  const px = projectPoint(proj, wx + 1, wy, wz);
  const py = projectPoint(proj, wx, wy + 1, wz);
  return {
    ox: p0.x,
    oy: p0.y,
    a: px.x - p0.x,
    b: px.y - p0.y,
    c: py.x - p0.x,
    d: py.y - p0.y,
  };
}

/**
 * Exact 3D pen orientation basis at (wx, wy, wz) accounting for yaw angle AND 3D pitch tiltAngle.
 * Local x-axis runs along the tilted pen spine; local y-axis runs transversely across the barrel.
 */
export function getTiltedPenTransform(
  proj: CameraProjection,
  wx: number,
  wy: number,
  wz: number,
  angle: number,
  tiltAngle = 0
): { ox: number; oy: number; a: number; b: number; c: number; d: number } {
  const p0 = projectPoint(proj, wx, wy, wz);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const cosT = Math.cos(tiltAngle);
  const sinT = Math.sin(tiltAngle);

  // Unit step along tilted pen spine
  const pAlong = projectPoint(proj, wx + cosA * cosT, wy + sinA * cosT, wz + sinT);
  // Unit step perpendicular to pen spine in horizontal plane
  const pAcross = projectPoint(proj, wx - sinA, wy + cosA, wz);

  return {
    ox: p0.x,
    oy: p0.y,
    a: pAlong.x - p0.x,
    b: pAlong.y - p0.y,
    c: pAcross.x - p0.x,
    d: pAcross.y - p0.y,
  };
}

export function screenToWorldPoint(
  proj: CameraProjection,
  sx: number,
  sy: number
): { x: number; y: number } {
  const nx = (sx - proj.centerX) / proj.baseScale;
  const ny = (sy - proj.centerY) / proj.baseScale;

  let rx = nx;
  let rz = ny;

  if (proj.pitch >= 0.02) {
    const sinP = Math.sin(proj.pitch);
    const cosP = Math.cos(proj.pitch);
    const denom = sinP * proj.camDist + ny * cosP;
    rz = Math.abs(denom) > 1e-4 ? (ny * proj.camDist) / denom : ny;
    const cz = Math.max(260, proj.camDist - rz * cosP);
    const pScale = proj.camDist / cz;
    rx = nx / pScale;
  }

  const cosY = Math.cos(proj.yaw);
  const sinY = Math.sin(proj.yaw);
  const dx = rx * cosY + rz * sinY;
  const dz = -rx * sinY + rz * cosY;

  return {
    x: dx + proj.arenaWidth * 0.5,
    y: dz + proj.arenaHeight * 0.5,
  };
}
