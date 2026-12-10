import { rand } from '../core/math';

export type PKind = 'ember' | 'smoke' | 'dust' | 'blood' | 'spark' | 'straw' | 'chip' | 'mote' | 'spore' | 'rune' | 'drip';

export interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; max: number; size: number;
  r: number; g: number; b: number;
  kind: PKind;
  emissive: boolean;
  drag: number;
  rise: number;
}

/** Simple pooled particle system. */
export class Particles {
  list: Particle[] = [];
  private pool: Particle[] = [];

  spawn(kind: PKind, x: number, y: number, vx: number, vy: number, life: number, size: number, color: [number, number, number], emissive = false, drag = 2, rise = 0) {
    if (this.list.length > 1800) return;
    const p = this.pool.pop() ?? ({} as Particle);
    p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life; p.size = size;
    p.r = color[0]; p.g = color[1]; p.b = color[2]; p.kind = kind; p.emissive = emissive; p.drag = drag; p.rise = rise;
    this.list.push(p);
  }

  burst(kind: PKind, x: number, y: number, n: number, speed: number, life: number, size: number, color: [number, number, number], emissive = false, dirX = 0, dirY = 0, spread = Math.PI * 2) {
    const base = Math.atan2(dirY, dirX);
    for (let i = 0; i < n; i++) {
      const a = dirX || dirY ? base + rand(-spread / 2, spread / 2) : rand(0, Math.PI * 2);
      const s = speed * rand(0.3, 1);
      this.spawn(kind, x, y, Math.cos(a) * s, Math.sin(a) * s, life * rand(0.6, 1.2), size * rand(0.6, 1.3), color, emissive, kind === 'blood' ? 6 : 3);
    }
  }

  update(dt: number, onLand?: (p: Particle) => void) {
    const l = this.list;
    for (let i = l.length - 1; i >= 0; i--) {
      const p = l[i];
      p.life -= dt;
      if (p.life <= 0) {
        if (onLand && (p.kind === 'blood' || p.kind === 'drip')) onLand(p);
        l[i] = l[l.length - 1];
        l.pop();
        this.pool.push(p);
        continue;
      }
      const f = Math.exp(-p.drag * dt);
      p.vx *= f; p.vy *= f;
      p.vy -= p.rise * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'mote' || p.kind === 'spore') { p.vx += rand(-8, 8) * dt; p.vy += rand(-8, 8) * dt; }
    }
  }

  draw(ctx: CanvasRenderingContext2D, emissivePass: boolean) {
    for (const p of this.list) {
      if (p.emissive !== emissivePass) continue;
      const t = p.life / p.max;
      let a = p.kind === 'smoke' ? t * 0.35 : p.kind === 'mote' ? Math.sin(t * Math.PI) * 0.6 : Math.min(1, t * 2);
      if (p.kind === 'ember' || p.kind === 'spark') a = t;
      const s = p.kind === 'smoke' ? p.size * (2 - t) : p.size;
      ctx.fillStyle = `rgba(${p.r},${p.g},${p.b},${a})`;
      if (p.kind === 'spark' || p.kind === 'ember') {
        ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}
