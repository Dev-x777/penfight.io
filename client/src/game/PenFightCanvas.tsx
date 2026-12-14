import { getPenById } from '@shared/pens';
import { getPenEndpoints, SIM_FPS } from '@shared/physics';
import type { ArenaConfig, PenState, PhysicsEvent, ShotInput, SimulationFrame } from '@shared/types';
import { useEffect, useRef } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { type CameraState, type CameraView, getTargetCamera } from './camera';
import { type AimOverlayState, renderArenaScene, type ScoreboardInfo, screenToWorld } from './renderer';
import { VfxSystem } from './vfx';

interface PenFightCanvasProps {
  arena: ArenaConfig;
  pens: [PenState, PenState];
  activeTurn: 0 | 1 | null;
  canControl: boolean;
  cameraView: CameraView;
  cameraResetToken?: number;
  orbitNudge?: { deltaYaw: number; token: number } | null;
  scoreboard: ScoreboardInfo;
  playbackFrames: SimulationFrame[] | null;
  playbackId: number;
  opponentAim?: { playerIndex: 0 | 1; angle: number; power: number; hitOffset: number; active: boolean } | null;
  hitOffset: number;
  onHitOffsetChange: (offset: number) => void;
  onOrbitChange?: (isOrbited: boolean) => void;
  onAimChange?: (aim: { angle: number; power: number; hitOffset: number; active: boolean }) => void;
  onShoot: (shot: ShotInput) => void;
  onPlaybackComplete?: () => void;
}

const MAX_PULL_WORLD = 195;
const CANCEL_PULL_WORLD = 18;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function interpolatePen(a: PenState, b: PenState, t: number): PenState {
  return {
    ...b,
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    angle: lerpAngle(a.angle, b.angle, t),
    zHeight: lerp(a.zHeight, b.zHeight, t),
    tiltAngle: lerp(a.tiltAngle ?? 0, b.tiltAngle ?? 0, t),
    vx: lerp(a.vx, b.vx, t),
    vy: lerp(a.vy, b.vy, t),
    omega: lerp(a.omega, b.omega, t),
  };
}

function projectPointToPenSpine(px: number, py: number, pen: PenState): { dist: number; offset: number } {
  const spec = getPenById(pen.penId);
  const { a, b, halfSeg } = getPenEndpoints(pen, spec);
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) return { dist: Math.hypot(px - pen.x, py - pen.y), offset: 0 };
  const t = Math.max(0, Math.min(1, ((px - a.x) * abx + (py - a.y) * aby) / lenSq));
  const cx = a.x + abx * t;
  const cy = a.y + aby * t;
  const dist = Math.hypot(px - cx, py - cy);
  const offset = Math.max(-1, Math.min(1, (t * 2 - 1) * (halfSeg / Math.max(1, halfSeg * 0.85))));
  return { dist, offset };
}

export function PenFightCanvas({
  arena,
  pens,
  activeTurn,
  canControl,
  cameraView,
  cameraResetToken = 0,
  orbitNudge,
  scoreboard,
  playbackFrames,
  playbackId,
  opponentAim,
  hitOffset,
  onHitOffsetChange,
  onOrbitChange,
  onAimChange,
  onShoot,
  onPlaybackComplete,
}: PenFightCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const vfxRef = useRef<VfxSystem>(new VfxSystem());
  const cameraRef = useRef<CameraState>(getTargetCamera(cameraView));

  const orbitOverrideRef = useRef<{ active: boolean; yaw: number; pitch: number; zoom: number }>({
    active: false,
    yaw: 0,
    pitch: 0.85,
    zoom: 1,
  });
  const orbitDragRef = useRef<{ active: boolean; pointerId: number; lastX: number; lastY: number }>({
    active: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
  });
  const lastOrbitTokenRef = useRef<number>(0);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    anchorX: number;
    anchorY: number;
    angle: number;
    power: number;
    hitOffset: number;
    canceling: boolean;
  }>({
    active: false,
    pointerId: -1,
    anchorX: 0,
    anchorY: 0,
    angle: 0,
    power: 0,
    hitOffset: 0,
    canceling: true,
  });

  const latestPropsRef = useRef({
    arena,
    pens,
    activeTurn,
    canControl,
    cameraView,
    scoreboard,
    opponentAim,
    hitOffset,
    onHitOffsetChange,
    onOrbitChange,
    onAimChange,
    onShoot,
    onPlaybackComplete,
  });
  latestPropsRef.current = {
    arena,
    pens,
    activeTurn,
    canControl,
    cameraView,
    scoreboard,
    opponentAim,
    hitOffset,
    onHitOffsetChange,
    onOrbitChange,
    onAimChange,
    onShoot,
    onPlaybackComplete,
  };

  useEffect(() => {
    orbitOverrideRef.current.active = false;
    latestPropsRef.current.onOrbitChange?.(false);
  }, [cameraView, cameraResetToken]);

  useEffect(() => {
    if (!orbitNudge || orbitNudge.token === lastOrbitTokenRef.current) return;
    lastOrbitTokenRef.current = orbitNudge.token;
    if (!orbitOverrideRef.current.active) {
      orbitOverrideRef.current = {
        active: true,
        yaw: cameraRef.current.yaw,
        pitch: cameraRef.current.pitch,
        zoom: cameraRef.current.zoom,
      };
      latestPropsRef.current.onOrbitChange?.(true);
    }
    orbitOverrideRef.current.yaw += orbitNudge.deltaYaw;
  }, [orbitNudge]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!orbitOverrideRef.current.active) {
        orbitOverrideRef.current = {
          active: true,
          yaw: cameraRef.current.yaw,
          pitch: cameraRef.current.pitch,
          zoom: cameraRef.current.zoom,
        };
        latestPropsRef.current.onOrbitChange?.(true);
      }
      const nextZoom = Math.max(0.76, Math.min(1.42, orbitOverrideRef.current.zoom - e.deltaY * 0.0011));
      orbitOverrideRef.current.zoom = nextZoom;
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  const playbackStateRef = useRef<{
    frames: SimulationFrame[] | null;
    startTimeMs: number;
    processedFrameIdx: number;
    completed: boolean;
    lastPlaybackId: number;
  }>({
    frames: null,
    startTimeMs: 0,
    processedFrameIdx: -1,
    completed: false,
    lastPlaybackId: -1,
  });

  useEffect(() => {
    if (playbackFrames && playbackFrames.length > 0 && playbackId !== playbackStateRef.current.lastPlaybackId) {
      playbackStateRef.current = {
        frames: playbackFrames,
        startTimeMs: performance.now(),
        processedFrameIdx: -1,
        completed: false,
        lastPlaybackId: playbackId,
      };
      dragRef.current.active = false;
    } else if (!playbackFrames) {
      playbackStateRef.current.frames = null;
    }
  }, [playbackFrames, playbackId]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(240, Math.floor(rect.width * dpr));
      const h = Math.max(220, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };

    resize();
    const obs = new ResizeObserver(resize);
    obs.observe(container);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTimeMs = performance.now();

    const triggerAudioAndVfx = (ev: PhysicsEvent) => {
      const styles = latestPropsRef.current.pens.map((p) => getPenById(p.penId).animationStyle);
      vfxRef.current.triggerEvent(ev, styles);
      if (ev.type === 'collision') {
        soundEngine.playPenCollision(ev.intensity);
      } else if (ev.type === 'obstacle_hit') {
        soundEngine.playObstacleHit(ev.material, ev.intensity);
      } else if (ev.type === 'wall_hit') {
        soundEngine.playWallHit(ev.material, ev.intensity);
      } else if (ev.type === 'ring_out') {
        soundEngine.playRingOut();
      }
    };

    const frameLoop = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastTimeMs) / 1000));
      lastTimeMs = nowMs;

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const cssW = canvas.width / dpr;
          const cssH = canvas.height / dpr;

          const {
            arena: curArena,
            pens: restPens,
            activeTurn: turn,
            cameraView: targetView,
            scoreboard: curScoreboard,
            opponentAim: oppAim,
            onPlaybackComplete: onDone,
          } = latestPropsRef.current;

          // Smoothly interpolate camera pitch, yaw, & zoom ("Walk Round the Desk" + free 360° orbit)
          const goalCam = orbitOverrideRef.current.active
            ? {
                pitch: orbitOverrideRef.current.pitch,
                yaw: orbitOverrideRef.current.yaw,
                zoom: orbitOverrideRef.current.zoom,
              }
            : getTargetCamera(targetView);
          const camLerp = Math.min(1, dt * (orbitDragRef.current.active ? 18 : 8.5));
          cameraRef.current.pitch = lerp(cameraRef.current.pitch, goalCam.pitch, camLerp);
          cameraRef.current.yaw = lerpAngle(cameraRef.current.yaw, goalCam.yaw, camLerp);
          cameraRef.current.zoom = lerp(cameraRef.current.zoom, goalCam.zoom, camLerp);

          let drawPens = restPens;
          const pb = playbackStateRef.current;

          if (pb.frames && pb.frames.length > 0) {
            const elapsedSec = (nowMs - pb.startTimeMs) / 1000;
            const floatIdx = elapsedSec * SIM_FPS;
            const maxIdx = pb.frames.length - 1;
            const i0 = Math.min(maxIdx, Math.max(0, Math.floor(floatIdx)));
            const i1 = Math.min(maxIdx, i0 + 1);
            const frac = Math.max(0, Math.min(1, floatIdx - i0));

            for (let k = pb.processedFrameIdx + 1; k <= i0; k++) {
              const f = pb.frames[k];
              for (const ev of f.events) {
                triggerAudioAndVfx(ev);
              }
              if (k % 2 === 0) {
                for (const p of f.pens) {
                  if (!p.isOut && Math.hypot(p.vx, p.vy) > 220) {
                    const spec = getPenById(p.penId);
                    vfxRef.current.addTrail(
                      p.x,
                      p.y,
                      p.angle,
                      p.playerIndex === 0 ? '#23395B' : '#C83E2B',
                      spec.radius * 1.4,
                      spec.animationStyle
                    );
                  }
                }
              }
            }
            pb.processedFrameIdx = Math.max(pb.processedFrameIdx, i0);

            const f0 = pb.frames[i0];
            const f1 = pb.frames[i1];
            drawPens = [interpolatePen(f0.pens[0], f1.pens[0], frac), interpolatePen(f0.pens[1], f1.pens[1], frac)];

            if (floatIdx >= maxIdx && !pb.completed) {
              pb.completed = true;
              onDone?.();
            }
          }

          vfxRef.current.update(dt);

          let aimOverlay: AimOverlayState | null = null;
          if (dragRef.current.active && turn !== null && !pb.frames) {
            aimOverlay = {
              active: true,
              playerIndex: turn,
              angle: dragRef.current.angle,
              power: dragRef.current.power,
              hitOffset: dragRef.current.hitOffset,
              canceling: dragRef.current.canceling,
            };
          } else if (oppAim?.active && !pb.frames) {
            aimOverlay = {
              active: true,
              playerIndex: oppAim.playerIndex,
              angle: oppAim.angle,
              power: oppAim.power,
              hitOffset: oppAim.hitOffset,
              isOpponent: true,
            };
          }

          ctx.save();
          ctx.scale(dpr, dpr);
          renderArenaScene(ctx, cssW, cssH, curArena, drawPens, {
            timeSec: nowMs / 1000,
            activeTurn: pb.frames ? null : turn,
            aim: aimOverlay,
            vfx: vfxRef.current,
            camera: cameraRef.current,
            scoreboard: curScoreboard,
          });
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(frameLoop);
    };

    rafId = requestAnimationFrame(frameLoop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    soundEngine.unlock();
    if (e.button === 2 && dragRef.current.active) {
      dragRef.current.active = false;
      latestPropsRef.current.onAimChange?.({ angle: 0, power: 0, hitOffset: 0, active: false });
      return;
    }

    const { canControl: allowed, activeTurn: turn, pens: curPens, arena: curArena, hitOffset: curHitOffset } =
      latestPropsRef.current;
    const isPlayback = Boolean(playbackStateRef.current.frames);
    const wantsOrbit =
      e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey) || !allowed || turn === null || isPlayback;

    const canvas = canvasRef.current;
    if (!canvas) return;

    if (wantsOrbit) {
      canvas.setPointerCapture(e.pointerId);
      orbitDragRef.current = {
        active: true,
        pointerId: e.pointerId,
        lastX: e.clientX,
        lastY: e.clientY,
      };
      return;
    }

    const myPen = curPens[turn];
    if (myPen.isOut) return;

    canvas.setPointerCapture(e.pointerId);

    const world = screenToWorld(canvas, e.clientX, e.clientY, curArena, cameraRef.current);
    const proj = projectPointToPenSpine(world.x, world.y, myPen);

    let chosenOffset = curHitOffset;
    let anchorX = world.x;
    let anchorY = world.y;

    if (proj.dist < 62) {
      chosenOffset = Number(proj.offset.toFixed(2));
      latestPropsRef.current.onHitOffsetChange(chosenOffset);
      anchorX = myPen.x;
      anchorY = myPen.y;
    }

    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      anchorX,
      anchorY,
      angle: 0,
      power: 0,
      hitOffset: chosenOffset,
      canceling: true,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const orbit = orbitDragRef.current;
    if (orbit.active && orbit.pointerId === e.pointerId) {
      const dx = e.clientX - orbit.lastX;
      const dy = e.clientY - orbit.lastY;
      orbit.lastX = e.clientX;
      orbit.lastY = e.clientY;
      if (!orbitOverrideRef.current.active) {
        orbitOverrideRef.current = {
          active: true,
          yaw: cameraRef.current.yaw,
          pitch: cameraRef.current.pitch,
          zoom: cameraRef.current.zoom,
        };
        latestPropsRef.current.onOrbitChange?.(true);
      }
      orbitOverrideRef.current.yaw += dx * 0.0075;
      orbitOverrideRef.current.pitch = Math.max(0.02, Math.min(1.32, orbitOverrideRef.current.pitch + dy * 0.006));
      return;
    }

    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const world = screenToWorld(canvas, e.clientX, e.clientY, latestPropsRef.current.arena, cameraRef.current);
    const dx = drag.anchorX - world.x;
    const dy = drag.anchorY - world.y;
    const dist = Math.hypot(dx, dy);

    drag.canceling = dist < CANCEL_PULL_WORLD;
    drag.angle = Math.atan2(dy, dx);
    drag.power = Math.max(0.08, Math.min(1, (dist - CANCEL_PULL_WORLD) / (MAX_PULL_WORLD - CANCEL_PULL_WORLD)));
    drag.hitOffset = latestPropsRef.current.hitOffset;

    latestPropsRef.current.onAimChange?.({
      angle: drag.angle,
      power: drag.power,
      hitOffset: drag.hitOffset,
      active: !drag.canceling,
    });
  };

  const finishDrag = (e: React.PointerEvent<HTMLCanvasElement>, cancelOnly: boolean) => {
    const orbit = orbitDragRef.current;
    if (orbit.active && orbit.pointerId === e.pointerId) {
      orbit.active = false;
      const canvas = canvasRef.current;
      if (canvas && canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      return;
    }

    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    drag.active = false;

    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }

    latestPropsRef.current.onAimChange?.({ angle: 0, power: 0, hitOffset: 0, active: false });

    if (cancelOnly || drag.canceling) return;
    soundEngine.playFlick(drag.power);
    latestPropsRef.current.onShoot({
      angle: drag.angle,
      power: drag.power,
      hitOffset: latestPropsRef.current.hitOffset,
    });
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full mx-auto overflow-hidden rounded-2xl border border-[var(--border-card)] bg-[#2B2823] shadow-lg h-[54vh] min-h-[310px] sm:h-[min(68vh,660px)] sm:min-h-[400px]"
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, false)}
        onPointerCancel={(e) => finishDrag(e, true)}
        onContextMenu={(e) => {
          e.preventDefault();
          if (dragRef.current.active) {
            dragRef.current.active = false;
            latestPropsRef.current.onAimChange?.({ angle: 0, power: 0, hitOffset: 0, active: false });
          }
        }}
        className={`block h-full w-full select-none ${canControl ? 'cursor-crosshair' : 'cursor-default'}`}
        style={{ touchAction: 'none' }}
      />
    </div>
  );
}
