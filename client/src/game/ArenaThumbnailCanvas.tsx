import { getPenById } from '@shared/pens';
import { createInitialPens } from '@shared/physics';
import type { ArenaConfig } from '@shared/types';
import { useEffect, useRef, useState } from 'react';
import { renderArenaScene } from './renderer';
import { renderPenShowcase3D } from './penRenderer';

export function ArenaThumbnailCanvas({
  arena,
  className = '',
  showPens = true,
  themeKey = 'light',
}: {
  arena: ArenaConfig;
  className?: string;
  showPens?: boolean;
  themeKey?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pens = createInitialPens(arena, 'classic-bic', 'neon-gel');
    if (!showPens) {
      pens[0].isOut = true;
      pens[0].zHeight = -999;
      pens[1].isOut = true;
      pens[1].zHeight = -999;
    }
    renderArenaScene(ctx, canvas.width, canvas.height, arena, pens, {
      timeSec: 0.4,
      activeTurn: null,
      showSpawnMarkers: !showPens,
      isDark: themeKey === 'dark',
    });
  }, [arena, showPens, themeKey]);

  return (
    <canvas
      ref={canvasRef}
      width={480}
      height={320}
      className={`block w-full h-auto rounded-xl ${className}`}
    />
  );
}

export function PenPreviewCanvas({
  penId,
  className = '',
  alwaysSpin = false,
}: {
  penId: string;
  className?: string;
  alwaysSpin?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const spec = getPenById(penId);
    const shouldAnimate = spec.animationStyle !== 'none' || alwaysSpin || hovered;

    if (!shouldAnimate) {
      renderPenShowcase3D(ctx, canvas.width, canvas.height, spec, 0.45, false);
      return;
    }

    let rafId = 0;
    const loop = (now: number) => {
      renderPenShowcase3D(ctx, canvas.width, canvas.height, spec, now / 1000, true);
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [penId, alwaysSpin, hovered]);

  return (
    <canvas
      ref={canvasRef}
      width={260}
      height={88}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`block ${className}`}
    />
  );
}
