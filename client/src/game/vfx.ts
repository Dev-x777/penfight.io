import type { PenAnimationStyle, PhysicsEvent } from '@shared/types';
import { type CameraProjection, getLocalPlaneTransform, projectPoint } from './camera';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
  shape?: 'circle' | 'petal' | 'spark' | 'star';
  rot?: number;
  vRot?: number;
}

export interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
}

export interface FloatingCallout {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface TrailDot {
  x: number;
  y: number;
  angle: number;
  alpha: number;
  color: string;
  width: number;
}

export class VfxSystem {
  public particles: Particle[] = [];
  public shockwaves: Shockwave[] = [];
  public callouts: FloatingCallout[] = [];
  public trails: TrailDot[] = [];
  public shakeAmount = 0;

  public clear(): void {
    this.particles = [];
    this.shockwaves = [];
    this.callouts = [];
    this.trails = [];
    this.shakeAmount = 0;
  }

  public addTrail(
    x: number,
    y: number,
    angle: number,
    color: string,
    width: number,
    animStyle: PenAnimationStyle = 'none'
  ): void {
    let trailColor = color;
    if (animStyle === 'prism') {
      trailColor = `hsl(${(Date.now() * 0.35) % 360}, 90%, 58%)`;
    } else if (animStyle === 'flame') {
      trailColor = Math.random() > 0.45 ? '#f97316' : '#facc15';
    } else if (animStyle === 'plasma') {
      trailColor = Math.random() > 0.4 ? '#38bdf8' : '#e0f2fe';
    } else if (animStyle === 'sakura') {
      trailColor = '#f472b6';
    } else if (animStyle === 'cosmic') {
      trailColor = Math.random() > 0.4 ? '#818cf8' : '#fde047';
    }

    this.trails.push({ x, y, angle, alpha: animStyle === 'none' ? 0.3 : 0.5, color: trailColor, width });
    if (this.trails.length > 85) this.trails.shift();

    // Extra crazy particle shedding during flight for animated pens
    if (animStyle !== 'none') {
      const a = angle + Math.PI + (Math.random() - 0.5) * 1.1;
      const spd = 40 + Math.random() * 90;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 10,
        y: y + (Math.random() - 0.5) * 10,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: animStyle === 'sakura' ? 4.5 : 3 + Math.random() * 3,
        alpha: 0.95,
        life: 0,
        maxLife: animStyle === 'sakura' ? 0.65 : 0.38,
        color: trailColor,
        shape:
          animStyle === 'sakura'
            ? 'petal'
            : animStyle === 'plasma'
              ? 'spark'
              : animStyle === 'cosmic' || animStyle === 'prism'
                ? 'star'
                : 'circle',
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 8,
      });
    }
  }

  public triggerEvent(ev: PhysicsEvent, animStyles: PenAnimationStyle[] = []): void {
    const hasStyle = (s: PenAnimationStyle) => animStyles.includes(s);
    const activeSpecial = animStyles.find((s) => s !== 'none') ?? 'none';

    if (ev.type === 'collision') {
      const intensity = Math.max(0.25, Math.min(1.4, ev.intensity));
      this.shakeAmount = Math.max(this.shakeAmount, 5 + intensity * 9);

      const waveColor =
        activeSpecial === 'flame'
          ? '#f97316'
          : activeSpecial === 'plasma'
            ? '#38bdf8'
            : activeSpecial === 'sakura'
              ? '#f472b6'
              : activeSpecial === 'cosmic'
                ? '#fde047'
                : activeSpecial === 'prism'
                  ? '#a855f7'
                  : '#fbbf24';

      this.shockwaves.push({
        x: ev.x,
        y: ev.y,
        radius: 6,
        maxRadius: (activeSpecial !== 'none' ? 48 : 34) + intensity * 46,
        alpha: 0.9,
        color: waveColor,
      });

      const count = Math.round((activeSpecial !== 'none' ? 16 : 9) + intensity * 14);
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 90 + Math.random() * 280 * intensity;
        let col = i % 2 === 0 ? '#fde047' : '#38bdf8';
        let shape: Particle['shape'] = 'circle';
        if (hasStyle('flame')) {
          col = i % 2 === 0 ? '#f97316' : '#facc15';
        } else if (hasStyle('sakura')) {
          col = i % 2 === 0 ? '#f472b6' : '#fbcfe8';
          shape = 'petal';
        } else if (hasStyle('plasma')) {
          col = i % 2 === 0 ? '#38bdf8' : '#ffffff';
          shape = 'spark';
        } else if (hasStyle('prism')) {
          col = `hsl(${(i * 28) % 360}, 92%, 60%)`;
          shape = 'star';
        } else if (hasStyle('cosmic')) {
          col = i % 2 === 0 ? '#fde047' : '#818cf8';
          shape = 'star';
        }

        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          size: shape === 'petal' ? 5.5 : 2.5 + Math.random() * 3.8,
          alpha: 1,
          life: 0,
          maxLife: shape === 'petal' ? 0.72 : 0.36 + Math.random() * 0.25,
          color: col,
          shape,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 10,
        });
      }
      if (intensity > 0.72) {
        this.callouts.push({
          x: ev.x,
          y: ev.y - 18,
          text: intensity > 1.05 ? 'SMASH!' : 'CRACK!',
          color: waveColor,
          life: 0,
          maxLife: 0.75,
        });
      }
    } else if (ev.type === 'obstacle_hit' || ev.type === 'wall_hit') {
      const color = ev.material === 'bumper' ? '#ec4899' : '#cbd5e1';
      this.shockwaves.push({
        x: ev.x,
        y: ev.y,
        radius: 4,
        maxRadius: 24 + ev.intensity * 26,
        alpha: 0.65,
        color,
      });
      if (ev.material === 'bumper') {
        this.shakeAmount = Math.max(this.shakeAmount, 4.5);
      }
      for (let i = 0; i < 6; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 60 + Math.random() * 140;
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          size: 2 + Math.random() * 2.5,
          alpha: 0.9,
          life: 0,
          maxLife: 0.26,
          color,
        });
      }
    } else if (ev.type === 'ring_out') {
      this.shakeAmount = Math.max(this.shakeAmount, 12);
      this.shockwaves.push({
        x: ev.x,
        y: ev.y,
        radius: 8,
        maxRadius: 95,
        alpha: 0.95,
        color: '#c83e2b',
      });
      this.callouts.push({
        x: ev.x,
        y: ev.y - 24,
        text: 'RING OUT!',
        color: '#ef4444',
        life: 0,
        maxLife: 1.25,
      });
      for (let i = 0; i < 22; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 80 + Math.random() * 240;
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          size: 3 + Math.random() * 4,
          alpha: 1,
          life: 0,
          maxLife: 0.5 + Math.random() * 0.35,
          color: i % 2 === 0 ? '#ef4444' : '#facc15',
        });
      }
    }
  }

  public update(dt: number): void {
    this.shakeAmount = Math.max(0, this.shakeAmount - dt * 28);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      if (p.rot !== undefined && p.vRot !== undefined) p.rot += p.vRot * dt;
      p.alpha = 1 - p.life / p.maxLife;
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.radius += (s.maxRadius - s.radius) * Math.min(1, dt * 11);
      s.alpha -= dt * 2.4;
      if (s.alpha <= 0.02) {
        this.shockwaves.splice(i, 1);
      }
    }

    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.life += dt;
      c.y -= 28 * dt;
      if (c.life >= c.maxLife) {
        this.callouts.splice(i, 1);
      }
    }

    for (let i = this.trails.length - 1; i >= 0; i--) {
      const t = this.trails[i];
      t.alpha -= dt * 1.4;
      if (t.alpha <= 0.01) {
        this.trails.splice(i, 1);
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D, proj?: CameraProjection): void {
    const toScreen = (x: number, y: number) => (proj ? projectPoint(proj, x, y, 1) : { x, y, scale: 1 });

    for (const t of this.trails) {
      ctx.save();
      if (proj) {
        const m = getLocalPlaneTransform(proj, t.x, t.y, 1);
        ctx.transform(m.a, m.b, m.c, m.d, m.ox, m.oy);
      } else {
        ctx.translate(t.x, t.y);
      }
      ctx.rotate(t.angle);
      ctx.globalAlpha = t.alpha;
      ctx.fillStyle = t.color;
      ctx.beginPath();
      ctx.roundRect(-22, -t.width * 0.35, 44, t.width * 0.7, 4);
      ctx.fill();
      ctx.restore();
    }

    for (const s of this.shockwaves) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, s.alpha);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 3;
      if (proj) {
        const m = getLocalPlaneTransform(proj, s.x, s.y, 2);
        ctx.transform(m.a, m.b, m.c, m.d, m.ox, m.oy);
        ctx.beginPath();
        ctx.arc(0, 0, s.radius, 0, Math.PI * 2);
      } else {
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.restore();
    }

    for (const p of this.particles) {
      const pt = toScreen(p.x, p.y);
      const sz = p.size * (proj ? Math.max(0.55, pt.scale * 1.15) : 1);
      ctx.save();
      ctx.translate(pt.x, pt.y);
      if (p.rot) ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;

      if (p.shape === 'petal') {
        ctx.beginPath();
        ctx.ellipse(0, 0, sz, sz * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'spark') {
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-sz, 0);
        ctx.lineTo(0, -sz * 0.5);
        ctx.lineTo(sz, 0);
        ctx.stroke();
      } else if (p.shape === 'star') {
        ctx.beginPath();
        ctx.moveTo(0, -sz);
        ctx.lineTo(sz * 0.35, -sz * 0.35);
        ctx.lineTo(sz, 0);
        ctx.lineTo(sz * 0.35, sz * 0.35);
        ctx.lineTo(0, sz);
        ctx.lineTo(-sz * 0.35, sz * 0.35);
        ctx.lineTo(-sz, 0);
        ctx.lineTo(-sz * 0.35, -sz * 0.35);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, sz, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const c of this.callouts) {
      const pt = toScreen(c.x, c.y);
      const alpha = 1 - Math.pow(c.life / c.maxLife, 1.8);
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = '800 22px "Bricolage Grotesque", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(20, 18, 16, 0.9)';
      ctx.strokeText(c.text, pt.x, pt.y);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, pt.x, pt.y);
      ctx.restore();
    }
  }
}
