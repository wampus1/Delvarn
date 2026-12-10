// Town furniture: what tells one doorway from another before anyone speaks.
import { Body } from '../core/physics';
import { Entity, Fire } from './entity';
import type { Game } from '../game/game';
import { audio } from '../core/audio';
import { TAU, rand } from '../core/math';
import { paint, limb, line, circle, ellipse, rect, poly, hash, INK, T as P } from './paint';

function fixed(e: Entity, x: number, y: number, hw: number, hh = 0) {
  e.body = hh ? new Body(x, y, 'box', hw, Infinity, hh) : new Body(x, y, 'circle', hw, Infinity);
  e.body.owner = e;
}

export type SignKind = 'lantern' | 'anvil' | 'book' | 'mug' | 'bell' | 'none';

/** A board on an iron arm, hung out over the street. It swings when struck or in wind. */
export class Sign extends Entity {
  layer = 3;
  swing = 0;
  swingV = 0;
  constructor(x: number, y: number, public kind: SignKind, public dir = 1) {
    super();
    fixed(this, x, y, 3.2);
  }
  update(dt: number, g: Game) {
    this.swingV += (-this.swing * 18 + Math.sin(g.time * 0.7 + this.id) * 0.6) * dt;
    this.swingV *= Math.exp(-1.4 * dt);
    this.swing += this.swingV * dt;
  }
  takeHit() { this.swingV += rand(-4, 4); audio.creak(0.2, this.x, this.y); }
  draw(ctx: CanvasRenderingContext2D) {
    const x = this.x, y = this.y, d = this.dir;
    paint(ctx, circle(x, y, 3), P.darkwood, 0, 3, x, y, 0.8);
    // the arm reaches out; the board hangs from it on two chains
    line(ctx, INK, 2.2, x, y, x + d * 16, y);
    line(ctx, P.iron.base, 1.2, x, y, x + d * 16, y);
    line(ctx, P.iron.base, 0.8, x + d * 2, y - 0.2, x + d * 7, y - 4);
    ctx.save();
    ctx.translate(x + d * 10, y + 1);
    ctx.rotate(this.swing * 0.25);
    ctx.scale(1.4, 1.4);
    const board = rect(-7, 0.5, 14, 9, 1.2);
    line(ctx, '#2a2621', 0.5, -5, 0, -5, 1.5);
    line(ctx, '#2a2621', 0.5, 5, 0, 5, 1.5);
    paint(ctx, board, P.wood, this.swing * 0.25, 7, 0, 5, 0.8);
    ctx.globalAlpha = 0.5;
    line(ctx, P.wood.lo, 0.5, -6.5, 5, 6.5, 5);
    ctx.globalAlpha = 1;
    // a painted emblem, flaking
    ctx.translate(0, 5);
    ctx.fillStyle = '#b89a60'; ctx.strokeStyle = '#b89a60'; ctx.lineWidth = 0.8;
    switch (this.kind) {
      case 'lantern':
        ctx.strokeRect(-1.8, -2.6, 3.6, 4.8); ctx.fillStyle = '#e0b060'; ctx.fillRect(-1, -1.6, 2, 2.6);
        ctx.beginPath(); ctx.moveTo(-1, -2.6); ctx.lineTo(0, -3.8); ctx.lineTo(1, -2.6); ctx.stroke(); break;
      case 'anvil':
        ctx.beginPath(); ctx.moveTo(-4, -1.6); ctx.lineTo(3, -1.6); ctx.lineTo(4.2, -2.6); ctx.lineTo(3.4, -0.2); ctx.lineTo(1, 0.2);
        ctx.lineTo(1.6, 2.4); ctx.lineTo(-2, 2.4); ctx.lineTo(-1.4, 0.2); ctx.lineTo(-3, -0.4); ctx.closePath(); ctx.fill(); break;
      case 'book':
        ctx.beginPath(); ctx.moveTo(0, -2); ctx.lineTo(-4, -2.6); ctx.lineTo(-4, 2); ctx.lineTo(0, 2.6); ctx.lineTo(4, 2); ctx.lineTo(4, -2.6); ctx.closePath(); ctx.fill();
        line(ctx, '#3a2a18', 0.5, 0, -2, 0, 2.6); break;
      case 'mug':
        ctx.fillRect(-2.6, -2.4, 4, 5); ctx.beginPath(); ctx.arc(1.8, 0, 1.6, -1.2, 1.2); ctx.stroke();
        ctx.fillStyle = '#e8dcc0'; ctx.fillRect(-2.9, -3, 4.6, 1.2); break;
      case 'bell':
        ctx.beginPath(); ctx.moveTo(-3, 2); ctx.quadraticCurveTo(-2.6, -3, 0, -3); ctx.quadraticCurveTo(2.6, -3, 3, 2); ctx.closePath(); ctx.fill(); break;
    }
    ctx.fillStyle = 'rgba(30,20,12,0.5)';
    for (let i = 0; i < 4; i++) ctx.fillRect(-6 + hash(this.id + i) * 12, -3 + hash(this.id * 3 + i) * 6, 1.2, 0.8);
    ctx.restore();
  }
}

/** A market stall: a trestle of wares under a striped cloth. */
export class Stall extends Entity {
  occluder = false;
  constructor(x: number, y: number, public hw = 18, public hh = 11) {
    super();
    fixed(this, x, y, hw, hh);
    this.fire = new Fire(18, 1, 0.9, 1);
  }
  draw(ctx: CanvasRenderingContext2D, g: Game) {
    const x = this.x, y = this.y, hw = this.hw, hh = this.hh;
    const burnt = this.fire!.burning;
    // trestle and the goods on it, showing under the cloth's front edge
    paint(ctx, rect(x - hw, y - hh + 4, hw * 2, hh * 2 - 4, 1), P.darkwood, 0, hw, x, y + 2);
    const goods = ['#3a1a12', '#2f3018', '#4a3a20', '#2a2a30', '#3d3220'];
    for (let i = 0; i < 7; i++) {
      const gx = x - hw + 4 + i * ((hw * 2 - 8) / 6), gy = y + hh - 3.5;
      paint(ctx, circle(gx, gy, 1.8 + hash(this.id + i) * 0.8), { base: goods[i % goods.length], hi: '#5a4a34', lo: '#120c08' }, 0, 2, gx, gy, 0.4);
    }
    // the canopy: striped, sagging between the poles, stirring
    const sag = Math.sin(g.time * 0.9 + this.id) * 0.6;
    const can = new Path2D();
    can.moveTo(x - hw - 2, y - hh - 2);
    can.lineTo(x + hw + 2, y - hh - 2);
    can.lineTo(x + hw + 2, y + hh - 6);
    for (let i = 4; i >= 0; i--) {
      const sx = x - hw - 2 + ((hw * 2 + 4) * i) / 4;
      can.quadraticCurveTo(sx + (hw + 2) / 4, y + hh - 3.5 + sag, sx, y + hh - 6);
    }
    can.closePath();
    paint(ctx, can, burnt ? P.char : P.linen, 0, hw, x, y - 3);
    if (!burnt) {
      ctx.save(); ctx.clip(can);
      ctx.fillStyle = 'rgba(110,30,24,0.75)';
      for (let sx = x - hw - 2; sx < x + hw + 2; sx += 8) ctx.fillRect(sx, y - hh - 2, 4, hh * 2 + 4);
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x - hw - 2, y - 1, hw * 2 + 4, 0.8);
      ctx.restore();
    }
    for (const sx of [x - hw - 1.5, x + hw + 1.5]) paint(ctx, circle(sx, y - hh - 1.5, 1.5), P.darkwood, 0, 1.5, sx, y - hh - 1.5, 0.5);
  }
  onBurnOut(g: Game) { this.dead = true; g.scorch(this.x, this.y, 20); }
}

export class Anvil extends Entity {
  occluder = false;
  constructor(x: number, y: number) { super(); fixed(this, x, y, 9, 5); }
  takeHit(_h: unknown, g: Game) { audio.hit(this.x, this.y, 'metal', 1.2); g.particles.burst('spark', this.x, this.y, 6, 120, 0.3, 1, [255, 200, 120], true); }
  draw(ctx: CanvasRenderingContext2D) {
    const x = this.x, y = this.y;
    paint(ctx, rect(x - 6, y - 6, 12, 12, 1.5), P.darkwood, 0, 6, x, y);
    const a = new Path2D();
    a.moveTo(x - 10, y - 3); a.lineTo(x + 5, y - 3.5); a.quadraticCurveTo(x + 10, y - 3, x + 11, y);
    a.quadraticCurveTo(x + 10, y + 3, x + 5, y + 3.5); a.lineTo(x - 10, y + 3); a.closePath();
    paint(ctx, a, P.iron, 0, 10);
    line(ctx, 'rgba(230,220,200,0.35)', 0.6, x - 9, y - 2.6, x + 5, y - 3);
    ctx.fillStyle = INK; ctx.fillRect(x - 7, y - 0.8, 1.6, 1.6);
  }
}

/** A rack of tools and blades against a wall. */
export class Rack extends Entity {
  occluder = false;
  constructor(x: number, y: number, public vertical = false) { super(); fixed(this, x, y, vertical ? 4 : 16, vertical ? 16 : 4); }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.save(); ctx.translate(this.x, this.y); if (this.vertical) ctx.rotate(Math.PI / 2);
    paint(ctx, rect(-16, -3.5, 32, 7, 1), P.darkwood, 0, 16);
    for (let i = 0; i < 5; i++) {
      const sx = -12 + i * 6, kind = Math.floor(hash(this.id * 7 + i) * 3);
      if (kind === 0) paint(ctx, poly(sx - 1, -6, sx + 1, -6, sx + 1, 7, sx, 9, sx - 1, 7), P.iron, 0, 6, sx, 1, 0.5);
      else if (kind === 1) { line(ctx, P.darkwood.hi, 1.2, sx, -6, sx, 8); paint(ctx, rect(sx - 2.5, -8, 5, 3.5, 0.6), P.iron, 0, 3, sx, -6, 0.5); }
      else { line(ctx, P.darkwood.hi, 1, sx, -6, sx, 8); paint(ctx, poly(sx, 6, sx + 3.5, 4, sx + 3.5, 10), P.iron, 0, 3, sx + 2, 7, 0.5); }
    }
    ctx.restore();
  }
}

export class Table extends Entity {
  occluder = false;
  constructor(x: number, y: number, public hw = 14, public hh = 9, public clutter: 'mugs' | 'papers' | 'tools' | 'bare' = 'bare') {
    super();
    fixed(this, x, y, hw, hh);
    this.fire = new Fire(16, 1, 0.9, 1);
  }
  draw(ctx: CanvasRenderingContext2D) {
    const x = this.x, y = this.y, hw = this.hw, hh = this.hh;
    const burnt = this.fire!.burning;
    paint(ctx, rect(x - hw, y - hh, hw * 2, hh * 2, 1.5), burnt ? P.char : P.wood, 0, Math.max(hw, hh), x, y);
    ctx.globalAlpha = 0.6;
    for (let k = -hh + 4; k < hh; k += 4) line(ctx, P.wood.lo, 0.5, x - hw + 1, y + k, x + hw - 1, y + k);
    ctx.globalAlpha = 1;
    for (let i = 0; i < 4; i++) {
      const cx = x + (hash(this.id * 5 + i) - 0.5) * (hw * 1.4), cy = y + (hash(this.id * 9 + i) - 0.5) * (hh * 1.3);
      if (this.clutter === 'mugs') {
        paint(ctx, circle(cx, cy, 2), P.darkwood, 0, 2, cx, cy, 0.5);
        ctx.fillStyle = '#0a0806'; ctx.beginPath(); ctx.arc(cx, cy, 1.2, 0, TAU); ctx.fill();
      } else if (this.clutter === 'papers') {
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(hash(i + this.id) - 0.5);
        paint(ctx, rect(-3, -2, 6, 4.2, 0.2), P.linen, 0, 3, 0, 0, 0.3);
        ctx.globalAlpha = 0.5; for (let k = -1; k <= 1; k++) line(ctx, '#2a241a', 0.3, -2, k, 2, k); ctx.globalAlpha = 1;
        ctx.restore();
      } else if (this.clutter === 'tools' && i < 2) {
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(hash(i * 3 + this.id) * 3);
        line(ctx, P.darkwood.hi, 1, -4, 0, 3, 0); paint(ctx, rect(2, -1.8, 3, 3.6, 0.4), P.iron, 0, 2, 3.5, 0, 0.4);
        ctx.restore();
      }
    }
  }
  onBurnOut(g: Game) { this.dead = true; g.scorch(this.x, this.y, 16); }
}

export class Grave extends Entity {
  occluder = false;
  constructor(x: number, y: number, public style = Math.floor(rand(0, 3)), public tilt = rand(-0.2, 0.2)) { super(); fixed(this, x, y, 6.5, 4); }
  draw(ctx: CanvasRenderingContext2D) {
    const x = this.x, y = this.y;
    // a mound in front, then the stone
    ctx.fillStyle = 'rgba(30,26,20,0.7)';
    ctx.beginPath(); ctx.ellipse(x, y + 11, 5.5, 8, 0, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(x, y); ctx.rotate(this.tilt); ctx.scale(1.35, 1.35);
    if (this.style === 0) {
      const s = new Path2D(); s.moveTo(-5, 3); s.lineTo(-5, -1); s.quadraticCurveTo(-5, -4, 0, -4); s.quadraticCurveTo(5, -4, 5, -1); s.lineTo(5, 3); s.closePath();
      paint(ctx, s, P.stonelid, this.tilt, 5);
      line(ctx, 'rgba(0,0,0,0.5)', 0.5, -2.5, -0.5, 2.5, -0.5);
    } else if (this.style === 1) {
      paint(ctx, poly(-1.2, -6, 1.2, -6, 1.2, -2.5, 4.5, -2.5, 4.5, 0, 1.2, 0, 1.2, 3, -1.2, 3, -1.2, 0, -4.5, 0, -4.5, -2.5, -1.2, -2.5), P.stonelid, this.tilt, 5);
    } else {
      paint(ctx, rect(-4.5, -3, 9, 6, 0.6), P.stone, this.tilt, 5);
      ctx.fillStyle = 'rgba(70,90,55,0.4)'; ctx.beginPath(); ctx.ellipse(2, 1, 2.5, 1.5, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
}

/** A dead tree: trunk, then bare branches spreading over everything. */
export class Tree extends Entity {
  occluder = true;
  branches: [number, number, number, number][] = [];
  constructor(x: number, y: number, public size = rand(30, 46)) {
    super();
    fixed(this, x, y, 6);
    this.layer = 3;
    const n = 5 + Math.floor(rand(0, 3));
    for (let i = 0; i < n; i++) this.branches.push([(i / n) * TAU + rand(-0.3, 0.3), size * rand(0.55, 1), rand(-0.5, 0.5), rand(2, 3)]);
    this.fire = new Fire(40, 1.2, 0.6, 1.4);
  }
  draw(ctx: CanvasRenderingContext2D, g: Game) {
    const x = this.x, y = this.y;
    const burnt = this.fire!.burning;
    const tone = burnt ? P.char : P.bark;
    const sway = Math.sin(g.time * 0.5 + this.id) * 0.03;
    // roots
    for (const [a] of this.branches) limb(ctx, x, y, x + Math.cos(a + 0.4) * 10, y + Math.sin(a + 0.4) * 10, 2, 0.6, tone);
    paint(ctx, circle(x, y, 6.5), tone, 0, 6.5, x, y);
    // branches fork twice; drawn faint so what is beneath still reads
    ctx.globalAlpha = 0.92;
    for (const [a0, len, bend, w] of this.branches) {
      const a = a0 + sway;
      const mx = x + Math.cos(a) * len * 0.5, my = y + Math.sin(a) * len * 0.5;
      limb(ctx, x + Math.cos(a) * 4, y + Math.sin(a) * 4, mx, my, w, w * 0.6, tone);
      for (const s of [-1, 1]) {
        const b = a + bend * 0.6 + s * 0.45;
        const ex = mx + Math.cos(b) * len * 0.5, ey = my + Math.sin(b) * len * 0.5;
        limb(ctx, mx, my, ex, ey, w * 0.6, 0.4, tone);
        line(ctx, INK, 0.5, (mx + ex) / 2, (my + ey) / 2, (mx + ex) / 2 + Math.cos(b + s) * 6, (my + ey) / 2 + Math.sin(b + s) * 6);
      }
    }
    ctx.globalAlpha = 1;
  }
  onBurnOut(g: Game) { this.dead = true; g.scorch(this.x, this.y, 18); }
}

export class Well extends Entity {
  occluder = false;
  constructor(x: number, y: number) { super(); fixed(this, x, y, 15); }
  draw(ctx: CanvasRenderingContext2D) {
    const x = this.x, y = this.y;
    paint(ctx, circle(x, y + 1.5, 15), P.stonedark, 0, 15, x, y + 1.5);
    const ring = circle(x, y, 14.5);
    paint(ctx, ring, P.stone, 0, 15);
    ctx.save(); ctx.clip(ring);
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 0.6;
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * 9.5, y + Math.sin(a) * 9.5); ctx.lineTo(x + Math.cos(a) * 15, y + Math.sin(a) * 15); ctx.stroke(); }
    ctx.restore();
    ctx.fillStyle = '#020203'; ctx.beginPath(); ctx.arc(x, y, 9.5, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(60,80,100,0.18)'; ctx.beginPath(); ctx.ellipse(x + 2, y + 3, 4, 2, 0, 0, TAU); ctx.fill();
    // the winch beam and its posts, and a rope down into dark
    for (const sx of [-13, 13]) paint(ctx, rect(x + sx - 2, y - 2, 4, 4, 0.6), P.darkwood, 0, 2, x + sx, y, 0.6);
    paint(ctx, rect(x - 13, y - 1.2, 26, 2.4, 1), P.wood, 0, 13, x, y, 0.6);
    paint(ctx, rect(x - 3, y - 2.2, 6, 4.4, 1.2), P.darkwood, 0, 3, x, y, 0.5);
    line(ctx, '#4a3e2a', 0.7, x + 1, y + 2, x + 1.5, y + 6);
  }
}

export class Pillar extends Entity {
  occluder = true;
  constructor(x: number, y: number, public broken = false) { super(); fixed(this, x, y, 7); }
  draw(ctx: CanvasRenderingContext2D) {
    const x = this.x, y = this.y;
    paint(ctx, rect(x - 8.5, y - 8.5, 17, 17, 1.5), P.stonedark, 0, 9, x, y);
    paint(ctx, circle(x, y, 7), P.stonelid, 0, 7, x, y);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 0.6;
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * 3.5, y + Math.sin(a) * 3.5); ctx.lineTo(x + Math.cos(a) * 6.6, y + Math.sin(a) * 6.6); ctx.stroke(); }
    if (this.broken) { ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.moveTo(x - 7, y - 2); ctx.lineTo(x + 1, y - 5); ctx.lineTo(x + 6, y + 3); ctx.lineTo(x - 2, y + 7); ctx.fill(); }
  }
}

/** A cart left where its wheel broke. */
export class Cart extends Entity {
  occluder = false;
  constructor(x: number, y: number) {
    super();
    fixed(this, x, y, 17, 11);
    this.fire = new Fire(24, 1, 0.8, 1.2);
  }
  draw(ctx: CanvasRenderingContext2D) {
    const x = this.x, y = this.y;
    const burnt = this.fire!.burning;
    ctx.save(); ctx.translate(x, y); ctx.rotate(0.08);
    // shafts out front, wheels at the sides, the bed with sacks
    limb(ctx, 14, -5, 30, -7, 1.2, 1, P.darkwood, 0.08);
    limb(ctx, 14, 5, 30, 4, 1.2, 1, P.darkwood, 0.08);
    paint(ctx, rect(-6, -13, 12, 3.5, 1.4), P.darkwood, 0.08, 6, 0, -11, 0.7);
    paint(ctx, rect(-4, 9.5, 9, 3, 1.4), P.darkwood, 0.08, 5, 0, 11, 0.7);
    paint(ctx, rect(-16, -10, 32, 20, 1.2), burnt ? P.char : P.wood, 0.08, 16);
    ctx.globalAlpha = 0.6;
    for (let k = -6; k <= 6; k += 4) line(ctx, P.wood.lo, 0.5, -15, k, 15, k);
    ctx.globalAlpha = 1;
    if (!burnt) {
      paint(ctx, ellipse(-7, -2, 6, 4.5, 0.3), P.burlap, 0.08, 6, -7, -2, 0.6);
      paint(ctx, ellipse(1, 3, 5.5, 4, -0.2), P.burlap, 0.08, 6, 1, 3, 0.6);
      line(ctx, 'rgba(20,14,8,0.6)', 0.6, -10, -4, -9, -0.5);
    }
    ctx.restore();
  }
  onBurnOut(g: Game) { this.dead = true; g.scorch(this.x, this.y, 22); }
}

/** A woodpile against a wall: logs stacked end-on. */
export class Woodpile extends Entity {
  occluder = false;
  constructor(x: number, y: number) { super(); fixed(this, x, y, 14, 6); this.fire = new Fire(30, 1, 0.7, 1.3); }
  draw(ctx: CanvasRenderingContext2D) {
    const x = this.x, y = this.y;
    for (let row = 0; row < 2; row++)
      for (let i = 0; i < 6 - row; i++) {
        const cx = x - 11.5 + i * 4.6 + row * 2.3, cy = y + 2 - row * 4;
        const r = 2.3 + hash(this.id + i * 3 + row) * 0.4;
        paint(ctx, circle(cx, cy, r), this.fire!.burning ? P.char : P.endgrain, 0, r, cx, cy, 0.5);
        ctx.strokeStyle = 'rgba(40,28,16,0.6)'; ctx.lineWidth = 0.3;
        ctx.beginPath(); ctx.arc(cx, cy, r * 0.5, 0, TAU); ctx.stroke();
      }
  }
  onBurnOut(g: Game) { this.dead = true; g.scorch(this.x, this.y, 16); }
}
