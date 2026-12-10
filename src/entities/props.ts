import { Body } from '../core/physics';
import { Entity, Fire, Hit, HitPart } from './entity';
import type { Game } from '../game/game';
import { makeLight } from '../render/lighting';
import { audio } from '../core/audio';
import { rand, TAU, clamp, flicker, angleDiff, distToSegment2 } from '../core/math';
import { Item, ITEMS, drawIcon, makeItem } from '../game/items';
import { TILE } from '../world/tilemap';
import { paint, limb, line, circle, ellipse, rect, block, hash, INK, T as P } from './paint';

export const SIL = '#0b0a09';
export const EDGE = '#2c2721';

function box(ctx: CanvasRenderingContext2D, x: number, y: number, hw: number, hh: number, fill: string, stroke = EDGE) {
  ctx.fillStyle = fill;
  ctx.fillRect(x - hw, y - hh, hw * 2, hh * 2);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x - hw + 0.75, y - hh + 0.75, hw * 2 - 1.5, hh * 2 - 1.5);
}

function charred(ctx: CanvasRenderingContext2D, e: Entity, base: string): string {
  if (!e.fire) return base;
  return e.fire.burning ? '#1a0f08' : base;
}

// ---------------------------------------------------------------- crates & barrels
export class Crate extends Entity {
  occluder = true;
  constructor(x: number, y: number, public size = 10, public lootChance = 0.25) {
    super();
    this.body = new Body(x, y, 'box', size, size * size * 0.3, size);
    this.body.drag = 7;
    this.body.restitution = 0.05;
    this.body.owner = this;
    this.fire = new Fire(10 + size, 0.9, 1.0, 1.1);
    this.hp = this.maxHp = 24 + size;
  }
  draw(ctx: CanvasRenderingContext2D) {
    const b = this.body!;
    const x = b.x, y = b.y, hw = b.r, hh = b.hh;
    const burnt = this.fire!.burning;
    const dep = Math.max(2.2, hh * 0.3);
    block(ctx, x, y, hw, hh, burnt ? P.char : P.wood, burnt ? P.char : P.darkwood, dep, 0.8);
    const t = y - hh, bot = y + hh - dep;
    // planks across the top, a frame, and a brace
    ctx.globalAlpha = 0.75;
    for (let k = 1; k < 3; k++) line(ctx, P.wood.lo, 0.6, x - hw + 1.5, t + ((bot - t) * k) / 3, x + hw - 1.5, t + ((bot - t) * k) / 3);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = P.darkwood.lo; ctx.lineWidth = 1.4;
    ctx.strokeRect(x - hw + 1.8, t + 1.8, hw * 2 - 3.6, bot - t - 3.6);
    line(ctx, P.darkwood.base, 1.6, x - hw + 2.4, bot - 2.4, x + hw - 2.4, t + 2.4);
    line(ctx, 'rgba(200,160,110,0.18)', 0.5, x - hw + 2.4, bot - 3.4, x + hw - 3.4, t + 2.4);
    // iron corners and nails
    for (const [cx, cy, sx, sy] of [[x - hw, t, 1, 1], [x + hw, t, -1, 1], [x - hw, bot, 1, -1], [x + hw, bot, -1, -1]]) {
      ctx.fillStyle = P.iron.base;
      ctx.fillRect(Math.min(cx, cx + sx * 3.2), Math.min(cy, cy + sy * 1.2), 3.2, 1.2);
      ctx.fillRect(Math.min(cx, cx + sx * 1.2), Math.min(cy, cy + sy * 3.2), 1.2, 3.2);
      ctx.fillStyle = P.iron.hi; ctx.fillRect(cx + sx * 1.6 - 0.35, cy + sy * 1.6 - 0.35, 0.7, 0.7);
    }
    // the front face shows its planks too
    ctx.globalAlpha = 0.6;
    line(ctx, P.darkwood.lo, 0.5, x - hw + 1, bot + dep * 0.5, x + hw - 1, bot + dep * 0.5);
    ctx.globalAlpha = 1;
  }
  onTouch(_o: Entity | null, imp: number) {
    if (imp > 70) audio.hit(this.x, this.y, 'wood', imp / 200);
  }
  takeHit(hit: Hit, g: Game) {
    this.body!.impulse(hit.dx * hit.force * 0.6, hit.dy * hit.force * 0.6);
    this.hp -= hit.kind === 'blunt' ? hit.damage * 1.5 : hit.kind === 'pierce' ? hit.damage * 0.3 : hit.damage;
    audio.hit(this.x, this.y, 'wood', 0.8);
    g.particles.burst('chip', hit.x, hit.y, 5, 120, 0.5, 1.6, [60, 45, 30], false, hit.dx, hit.dy, 1.4);
    if (this.hp <= 0) this.smash(g);
  }
  smash(g: Game) {
    if (this.dead) return;
    this.dead = true;
    audio.hit(this.x, this.y, 'wood', 1.4);
    for (let i = 0; i < 5; i++) g.add(new Debris(this.x + rand(-6, 6), this.y + rand(-6, 6), 'plank', rand(-90, 90), rand(-90, 90)));
    if (Math.random() < this.lootChance) g.dropItem(g.rollLoot(false), this.x, this.y, rand(-40, 40), rand(-40, 40));
  }
  onBurnOut(g: Game) {
    this.dead = true;
    g.scorch(this.x, this.y, this.body!.r * 1.6);
    if (Math.random() < this.lootChance * 0.5) g.dropItem(makeItem('marks', Math.ceil(rand(1, 6))), this.x, this.y, 0, 0);
  }
  onFall() { this.dead = true; }
}

export class Barrel extends Entity {
  oil: boolean;
  exploded = false;
  constructor(x: number, y: number, oil = false) {
    super();
    this.oil = oil;
    this.body = new Body(x, y, 'circle', 8, 25);
    this.body.drag = 4;
    this.body.restitution = 0.25;
    this.body.owner = this;
    this.fire = new Fire(oil ? 2.2 : 9, oil ? 0.5 : 1, 1.2, oil ? 1.4 : 1);
    this.hp = this.maxHp = 20;
  }
  draw(ctx: CanvasRenderingContext2D) {
    const b = this.body!;
    const x = b.x, y = b.y, r = b.r;
    const burnt = this.fire!.burning;
    // the bulge of the side, then the lid seen from above
    paint(ctx, ellipse(x, y + 1.2, r, r), burnt ? P.char : P.darkwood, 0, r, x, y + 1.2);
    const lid = circle(x, y - 0.6, r - 0.8);
    paint(ctx, lid, burnt ? P.char : this.oil ? P.oilwood : P.wood, 0, r, x, y - 0.6, 0);
    ctx.save(); ctx.clip(lid);
    ctx.translate(x, y - 0.6); ctx.rotate(b.angle);
    ctx.globalAlpha = 0.7;
    for (let k = -2; k <= 2; k++) line(ctx, P.wood.lo, 0.5, -r, k * 2.6, r, k * 2.6);
    ctx.globalAlpha = 1;
    if (this.oil) {
      ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(2.4, -2, 1.5, 0, TAU); ctx.fill();
      // a black slick creeping from the bung
      ctx.fillStyle = 'rgba(5,4,2,0.7)'; ctx.beginPath(); ctx.ellipse(1, 0.5, 2.6, 4, 0.6, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(160,150,120,0.25)'; ctx.beginPath(); ctx.ellipse(0.4, -0.4, 0.8, 1.6, 0.6, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = P.wood.lo; ctx.beginPath(); ctx.arc(-2.6, 2, 0.9, 0, TAU); ctx.fill();
    }
    ctx.restore();
    // iron hoops: the rim and a band round the belly
    ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(x, y - 0.6, r - 1, 0, TAU); ctx.stroke();
    ctx.strokeStyle = P.iron.base; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y - 0.6, r - 1, 0, TAU); ctx.stroke();
    ctx.strokeStyle = P.iron.hi; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.arc(x, y - 0.6, r - 1, Math.PI * 1.05, Math.PI * 1.6); ctx.stroke();
    ctx.strokeStyle = P.iron.base; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.arc(x, y + 1.2, r - 0.3, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
  }
  onTouch(_o: Entity | null, imp: number) {
    if (imp > 80) audio.hit(this.x, this.y, 'wood', imp / 250);
  }
  takeHit(hit: Hit, g: Game) {
    this.body!.impulse(hit.dx * hit.force * 0.7, hit.dy * hit.force * 0.7);
    this.hp -= hit.damage;
    audio.hit(this.x, this.y, 'wood', 0.7);
    if (this.hp <= 0) {
      this.dead = true;
      for (let i = 0; i < 4; i++) g.add(new Debris(this.x, this.y, 'plank', rand(-80, 80), rand(-80, 80)));
      if (this.oil) g.add(new FirePuddle(this.x, this.y, 26, false));
    }
  }
  onBurnOut(g: Game) {
    this.dead = true;
    if (this.oil) g.explode(this.x, this.y, 90, 40);
    else g.scorch(this.x, this.y, 14);
  }
  onFall() { this.dead = true; }
}

export class Boulder extends Entity {
  constructor(x: number, y: number, r = rand(12, 18)) {
    super();
    this.body = new Body(x, y, 'circle', r, r * r * 1.2);
    this.body.drag = 5;
    this.body.restitution = 0.1;
    this.body.owner = this;
  }
  draw(ctx: CanvasRenderingContext2D) {
    const b = this.body!;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle);
    const p = new Path2D();
    const pts: [number, number][] = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU, rr = b.r * (0.82 + hash(this.id * 13 + i) * 0.2);
      pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
    }
    p.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i <= pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i % pts.length];
      p.quadraticCurveTo(x0 * 1.06, y0 * 1.06, (x0 + x1) / 2, (y0 + y1) / 2);
    }
    p.closePath();
    paint(ctx, p, P.stone, b.angle, b.r);
    // a facet, cracks and some lichen
    ctx.save(); ctx.clip(p);
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    ctx.beginPath(); ctx.moveTo(-b.r, -b.r); ctx.lineTo(b.r * 0.3, -b.r * 0.2); ctx.lineTo(-b.r * 0.2, b.r * 0.4); ctx.closePath(); ctx.fill();
    line(ctx, 'rgba(0,0,0,0.6)', 0.7, -b.r * 0.1, -b.r * 0.7, b.r * 0.15, -b.r * 0.1, b.r * 0.05, b.r * 0.35);
    line(ctx, 'rgba(0,0,0,0.5)', 0.5, b.r * 0.15, -b.r * 0.1, b.r * 0.6, b.r * 0.05);
    ctx.fillStyle = 'rgba(80,95,60,0.35)';
    for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc((hash(this.id + i) - 0.5) * b.r, b.r * 0.3 + hash(this.id * 3 + i) * b.r * 0.5, 0.8 + hash(i + this.id * 7) * 1.4, 0, TAU); ctx.fill(); }
    ctx.restore();
    ctx.restore();
  }
  update() {
    const b = this.body!;
    b.av = (b.vx + b.vy) / (b.r * 2);
  }
  onTouch(_o: Entity | null, imp: number) {
    if (imp > 60) audio.thud(this.x, this.y, imp / 200);
  }
  takeHit(hit: Hit) {
    this.body!.impulse(hit.dx * hit.force * 0.5, hit.dy * hit.force * 0.5);
    audio.hit(this.x, this.y, 'stone', 0.6);
  }
  onFall() { this.dead = true; audio.thud(this.x, this.y, 0.5); }
}

// ---------------------------------------------------------------- containers
export class Chest extends Entity {
  occluder = true;
  interactive = true;
  open = false;
  constructor(x: number, y: number, public rich = false, public fixed: Item[] = []) {
    super();
    this.body = new Body(x, y, 'box', 11, Infinity, 8);
    this.body.owner = this;
  }
  canInteract() { return !this.open; }
  interact(g: Game) {
    if (this.open) return;
    this.open = true;
    audio.chest(this.x, this.y);
    const items = this.fixed.length ? this.fixed : Array.from({ length: Math.floor(rand(2, this.rich ? 5 : 4)) }, () => g.rollLoot(this.rich));
    for (const it of items) {
      const a = Math.atan2(g.player.y - this.y, g.player.x - this.x) + rand(-1.2, 1.2);
      g.dropItem(it, this.x + Math.cos(a) * 12, this.y + Math.sin(a) * 12, Math.cos(a) * rand(60, 140), Math.sin(a) * rand(60, 140));
    }
    g.noise(this.x, this.y, 160);
  }
  draw(ctx: CanvasRenderingContext2D) {
    const b = this.body!;
    const x = b.x, y = b.y, hw = b.r, hh = b.hh;
    const band = this.rich ? P.brass : P.iron;
    const dep = 3.5;
    if (!this.open) {
      // front face with the lock, a curved lid above it
      paint(ctx, rect(x - hw, y + hh - dep - 1, hw * 2, dep + 1, 1), P.darkwood, 0, hw, x, y + hh);
      const lid = rect(x - hw, y - hh, hw * 2, hh * 2 - dep, 2.2);
      paint(ctx, lid, this.rich ? P.redwood : P.wood, 0, hw, x, y - 1.5);
      ctx.save(); ctx.clip(lid);
      const lg = ctx.createLinearGradient(0, y - hh, 0, y + hh - dep);
      lg.addColorStop(0, 'rgba(0,0,0,0.35)'); lg.addColorStop(0.45, 'rgba(255,220,170,0.06)'); lg.addColorStop(1, 'rgba(0,0,0,0.3)');
      ctx.fillStyle = lg; ctx.fillRect(x - hw, y - hh, hw * 2, hh * 2);
      ctx.restore();
      ctx.globalAlpha = 0.6;
      for (const k of [-0.5, 0.5]) line(ctx, P.wood.lo, 0.5, x - hw + 1, y - 1.5 + k * 5, x + hw - 1, y - 1.5 + k * 5);
      ctx.globalAlpha = 1;
      for (const bx of [x - hw * 0.62, x + hw * 0.62]) {
        paint(ctx, rect(bx - 1.3, y - hh, 2.6, hh * 2, 0.5), band, 0, 3, bx, y, 0.5);
        ctx.fillStyle = band.hi; ctx.fillRect(bx - 0.4, y - hh + 1.5, 0.8, 0.8); ctx.fillRect(bx - 0.4, y + hh - 2.5, 0.8, 0.8);
      }
      paint(ctx, rect(x - 2.2, y + hh - dep - 2.4, 4.4, 4.6, 0.8), band, 0, 3, x, y + hh - 2, 0.6);
      ctx.fillStyle = INK; ctx.fillRect(x - 0.5, y + hh - dep - 0.8, 1, 2);
    } else {
      // lid thrown back, the dark inside showing its walls
      paint(ctx, rect(x - hw, y - hh - 5.5, hw * 2, 6, 1.5), this.rich ? P.redwood : P.wood, 0, hw, x, y - hh - 2.5);
      for (const bx of [x - hw * 0.62, x + hw * 0.62]) paint(ctx, rect(bx - 1.3, y - hh - 5.5, 2.6, 6, 0.4), band, 0, 2, bx, y - hh - 2.5, 0.4);
      paint(ctx, rect(x - hw, y - hh, hw * 2, hh * 2, 1), P.darkwood, 0, hw, x, y);
      ctx.fillStyle = '#040302';
      ctx.fillRect(x - hw + 2.2, y - hh + 2.2, hw * 2 - 4.4, hh * 2 - 4.4 - dep * 0.6);
      ctx.fillStyle = 'rgba(60,45,30,0.6)';
      ctx.fillRect(x - hw + 2.2, y - hh + 2.2, hw * 2 - 4.4, 1.6);
      for (const bx of [x - hw * 0.62, x + hw * 0.62]) paint(ctx, rect(bx - 1.3, y + hh - dep - 1, 2.6, dep + 1, 0.4), band, 0, 2, bx, y + hh - 1, 0.4);
    }
  }
}

export class Sarcophagus extends Entity {
  occluder = true;
  interactive = true;
  opened = false;
  lidOff = 0;
  constructor(x: number, y: number, public vertical: boolean, public occupant: 'loot' | 'hollow' | 'empty') {
    super();
    this.body = new Body(x, y, 'box', vertical ? 9 : 20, Infinity, vertical ? 20 : 9);
    this.body.owner = this;
  }
  canInteract() { return !this.opened; }
  interact(g: Game) {
    if (this.opened) return;
    this.opened = true;
    audio.creak(0.3, this.x, this.y);
    audio.thud(this.x, this.y, 0.6);
    g.noise(this.x, this.y, 220);
    if (this.occupant === 'loot') {
      for (let i = 0; i < 2; i++) g.dropItem(g.rollLoot(true), this.x + rand(-4, 4), this.y + rand(-4, 4), rand(-30, 30), rand(-30, 30));
    } else if (this.occupant === 'hollow') {
      setTimeout(() => { if (!this.dead) g.spawnMonster('hollow', this.x + (this.vertical ? 22 : 0), this.y + (this.vertical ? 0 : 22)); }, 1400);
    }
  }
  update(dt: number) {
    if (this.opened) this.lidOff = Math.min(1, this.lidOff + dt * 1.5);
  }
  draw(ctx: CanvasRenderingContext2D) {
    const b = this.body!;
    const x = b.x, y = b.y, hw = b.r, hh = b.hh;
    block(ctx, x, y, hw, hh, P.stone, P.stonedark, 3, 1.5);
    ctx.fillStyle = '#040303';
    ctx.fillRect(x - hw + 2.5, y - hh + 2.5, hw * 2 - 5, hh * 2 - 5.5);
    const ox = this.vertical ? this.lidOff * 12 : 0, oy = this.vertical ? 0 : this.lidOff * 12;
    const lx = x + ox, ly = y + oy - 1.2;
    const lw = hw - 0.8, lh = hh - 1.6;
    const lid = rect(lx - lw, ly - lh, lw * 2, lh * 2, 2.5);
    paint(ctx, lid, P.stonelid, 0, Math.max(lw, lh), lx, ly);
    // a figure carved on the lid: head, folded hands, the fall of a robe
    ctx.save(); ctx.translate(lx, ly); if (this.vertical) ctx.rotate(Math.PI / 2);
    const L = Math.max(lw, lh);
    ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.arc(-L + 5.5, 0, 2.6, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-L + 8.2, -3.5); ctx.quadraticCurveTo(0, -5, L - 3, -2); ctx.lineTo(L - 3, 2); ctx.quadraticCurveTo(0, 5, -L + 8.2, 3.5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-L + 11, -3); ctx.lineTo(-3, 0.5); ctx.moveTo(-L + 11, 3); ctx.lineTo(-3, -0.5); ctx.stroke();
    ctx.strokeStyle = 'rgba(200,195,180,0.15)';
    ctx.beginPath(); ctx.arc(-L + 5.3, -0.3, 2.6, Math.PI, Math.PI * 1.6); ctx.stroke();
    ctx.restore();
  }
}

export class Shelf extends Entity {
  occluder = true;
  interactive = true;
  searched = false;
  constructor(x: number, y: number, horizontal: boolean) {
    super();
    this.body = new Body(x, y, 'box', horizontal ? 22 : 6, Infinity, horizontal ? 6 : 22);
    this.body.owner = this;
    this.fire = new Fire(22, 1.6, 0.8, 1.2);
  }
  canInteract() { return !this.searched; }
  interact(g: Game) {
    if (this.searched) return;
    this.searched = true;
    audio.noiseShuffle(this.x, this.y);
    if (Math.random() < 0.55) {
      const ids = ['scroll_kindle', 'scroll_sight', 'scroll_still', 'scroll_mend', 'scroll_ash', 'scroll_return'];
      const id = ids[Math.floor(Math.random() * (g.depth >= 2 ? 6 : 5))];
      g.dropItem(makeItem(id), this.x, this.y, (g.player.x - this.x) * 1.5, (g.player.y - this.y) * 1.5);
    } else g.particles.burst('dust', this.x, this.y, 12, 30, 1.5, 2, [90, 85, 75]);
  }
  draw(ctx: CanvasRenderingContext2D) {
    const b = this.body!;
    const horiz = b.r > b.hh;
    const x = b.x, y = b.y, hw = b.r, hh = b.hh;
    const burnt = this.fire!.burning;
    block(ctx, x, y, hw, hh, burnt ? P.char : P.darkwood, P.darkwood, horiz ? 2.5 : 1.5, 0.8);
    if (burnt) return;
    // rows of book-tops on the shelf: leaning, uneven, a few gone if searched
    const cols = ['#3a1a14', '#1f2a20', '#2c2414', '#1d1e2c', '#3a2c1a', '#2a1820', '#30301e'];
    const len = horiz ? hw * 2 - 3 : hh * 2 - 3;
    let p = -len / 2, i = 0;
    ctx.save(); ctx.translate(x, y - (horiz ? 1 : 0)); if (!horiz) ctx.rotate(Math.PI / 2);
    const depth = (horiz ? hh : hw) * 2 - 4.5;
    while (p < len / 2 - 1) {
      const w = 1.4 + hash(this.id * 31 + i) * 1.8;
      const gone = this.searched && hash(this.id + i * 7) < 0.4;
      if (!gone) {
        const d = depth * (0.7 + hash(this.id * 5 + i) * 0.3);
        ctx.fillStyle = cols[Math.floor(hash(this.id * 3 + i) * cols.length)];
        ctx.fillRect(p, -depth / 2, Math.min(w, len / 2 - p), d);
        ctx.fillStyle = 'rgba(210,200,170,0.12)'; ctx.fillRect(p, -depth / 2, 0.45, d);
        ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(p + w - 0.35, -depth / 2, 0.35, d);
      }
      p += w + 0.15; i++;
    }
    if (this.searched) { ctx.fillStyle = '#3a2c1a'; ctx.save(); ctx.rotate(0.5); ctx.fillRect(-2, depth * 0.2, 6, 2); ctx.restore(); }
    ctx.restore();
  }
  onBurnOut(g: Game) { this.dead = true; g.scorch(this.x, this.y, 22); }
}

export class Altar extends Entity {
  occluder = true;
  interactive = true;
  constructor(x: number, y: number, public item: Item | null) {
    super();
    this.body = new Body(x, y, 'box', 14, Infinity, 9);
    this.body.owner = this;
  }
  canInteract() { return !!this.item; }
  interact(g: Game) {
    if (!this.item) return;
    g.pickup(this.item);
    this.item = null;
    // something notices
    g.noise(this.x, this.y, 600);
    audio.groan();
  }
  draw(ctx: CanvasRenderingContext2D) {
    const b = this.body!;
    const x = b.x, y = b.y, hw = b.r, hh = b.hh;
    block(ctx, x, y, hw, hh, P.stone, P.stonedark, 3.5, 1.2);
    // a runner of old cloth across it, carvings on the front
    paint(ctx, rect(x - 5, y - hh - 0.5, 10, hh * 2 - 2.5, 0.5), P.altarcloth, 0, 6, x, y, 0.4);
    ctx.globalAlpha = 0.5;
    line(ctx, '#d8c090', 0.4, x - 4, y - hh + 1, x - 4, y + hh - 4);
    line(ctx, '#d8c090', 0.4, x + 4, y - hh + 1, x + 4, y + hh - 4);
    ctx.globalAlpha = 1;
    for (let k = -2; k <= 2; k++) { ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x + k * 5 - 0.6, y + hh - 3, 1.2, 2.2); }
    for (const [cx, cy] of [[x - hw + 2.5, y - hh + 2.5], [x + hw - 2.5, y - hh + 2.5]]) {
      ctx.fillStyle = 'rgba(80,70,55,0.6)'; ctx.beginPath(); ctx.arc(cx, cy, 1.7, 0, TAU); ctx.fill();
      paint(ctx, circle(cx, cy, 1), P.linen, 0, 1, cx, cy, 0.3);
    }
    if (this.item) {
      ctx.save();
      ctx.translate(x - 8, y - 9.5);
      drawIcon(ctx, this.item.id, 16);
      ctx.restore();
    }
  }
  drawEmissive(ctx: CanvasRenderingContext2D, g: Game) {
    if (!this.item) return;
    const a = 0.25 + 0.15 * Math.sin(g.time * 2);
    const gr = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, 26);
    gr.addColorStop(0, `rgba(150,180,210,${a})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(this.x - 26, this.y - 26, 52, 52);
  }
}

// ---------------------------------------------------------------- lights & fire
export class Brazier extends Entity {
  constructor(x: number, y: number, lit = true, public tall = false) {
    super();
    this.body = new Body(x, y, 'circle', 9, Infinity);
    this.body.owner = this;
    this.fire = new Fire(Infinity, 0.6, 0.5, 0.55);
    if (lit) this.fire.burning = true;
  }
  update(_dt: number, g: Game) {
    if (this.fire!.burning && !this.light) {
      this.light = makeLight(this.x, this.y, 210, [1, 0.55, 0.25], 1.05, 0.5, true);
    }
    if (this.light) this.light.enabled = this.fire!.burning;
    if (this.fire!.burning) audio.loop('br' + this.id, 'fire', this.x, this.y, 0.12);
    if (this.fire!.burning && Math.random() < 0.5) g.particles.spawn('ember', this.x + rand(-4, 4), this.y + rand(-4, 4), rand(-8, 8), rand(-8, 8), rand(0.5, 1.4), 1.3, [255, rand(120, 180), 60], true, 1, 22);
  }
  onRemove() { audio.stopLoop('br' + this.id); }
  draw(ctx: CanvasRenderingContext2D) {
    const x = this.x, y = this.y;
    // three splayed legs, then the bowl and its rim
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.5;
      limb(ctx, x + Math.cos(a) * 5, y + Math.sin(a) * 5, x + Math.cos(a) * 11.5, y + Math.sin(a) * 11.5 + 1.5, 1.1, 1.3, P.iron);
    }
    paint(ctx, circle(x, y + 1, 9), P.iron, 0, 9, x, y + 1);
    const rim = circle(x, y, 8.4);
    paint(ctx, rim, P.iron, 0, 9, x, y, 0.6);
    const lit = this.fire!.burning;
    const inner = circle(x, y, 6.4);
    ctx.fillStyle = lit ? '#2b1206' : '#0d0b09'; ctx.fill(inner);
    ctx.save(); ctx.clip(inner);
    for (let i = 0; i < 9; i++) {
      const cx = x + (hash(this.id * 9 + i) - 0.5) * 9, cy = y + (hash(this.id * 4 + i) - 0.5) * 9;
      ctx.fillStyle = lit ? (i % 3 ? '#1a0d06' : '#4a1c08') : (i % 2 ? '#1d1b18' : '#121110');
      ctx.beginPath(); ctx.arc(cx, cy, 1.4 + hash(i + this.id) * 1.3, 0, TAU); ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(220,210,190,0.25)'; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.arc(x, y, 7.6, Math.PI * 1.05, Math.PI * 1.65); ctx.stroke();
  }
  drawEmissive(ctx: CanvasRenderingContext2D, g: Game) {
    if (!this.fire!.burning) return;
    drawFlame(ctx, this.x, this.y, 7, g.time, this.id);
  }
  takeHit(hit: Hit, g: Game) {
    audio.hit(this.x, this.y, 'metal', 0.6);
    if (this.fire!.burning) g.particles.burst('ember', this.x, this.y, 14, 140, 0.8, 1.5, [255, 150, 60], true, hit.dx, hit.dy, 1.2);
  }
}

export function drawFlame(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, time: number, seed: number) {
  const f = flicker(time, seed);
  const s = size * (0.8 + f * 0.4);
  const gr = ctx.createRadialGradient(x, y, 0, x, y, s * 2.2);
  gr.addColorStop(0, 'rgba(255,230,170,0.95)');
  gr.addColorStop(0.3, 'rgba(255,150,60,0.6)');
  gr.addColorStop(1, 'rgba(120,30,0,0)');
  ctx.fillStyle = gr;
  ctx.beginPath(); ctx.arc(x, y, s * 2.2, 0, TAU); ctx.fill();
}

export class Candles extends Entity {
  layer = 0;
  offs: [number, number][] = [];
  constructor(x: number, y: number) {
    super();
    this._x = x; this._y = y;
    const n = Math.floor(rand(2, 6));
    for (let i = 0; i < n; i++) this.offs.push([rand(-7, 7), rand(-7, 7)]);
    this.light = makeLight(x, y, 90, [1, 0.7, 0.4], 0.55, 0.35, true);
    this.fire = new Fire(Infinity, 1, 0.3, 0.25);
    this.fire.burning = true;
  }
  draw(ctx: CanvasRenderingContext2D) {
    for (let i = 0; i < this.offs.length; i++) {
      const [ox, oy] = this.offs[i];
      const x = this.x + ox, y = this.y + oy;
      const h = 1.4 + hash(this.id * 7 + i) * 1.6;
      // a puddle of old wax, the stub, its lit top
      ctx.fillStyle = 'rgba(92,84,70,0.55)';
      ctx.beginPath(); ctx.ellipse(x + 0.4, y + 1, 2.4 + hash(i) * 1.2, 1.8, hash(i + 3), 0, TAU); ctx.fill();
      paint(ctx, rect(x - 1.25, y - h, 2.5, h + 1.2, 0.6), P.wax, 0, 2, x, y, 0.4);
      paint(ctx, ellipse(x, y - h, 1.25, 0.8), P.waxtop, 0, 1.2, x, y - h, 0);
      ctx.fillStyle = INK; ctx.fillRect(x - 0.2, y - h - 0.9, 0.4, 0.9);
    }
  }
  drawEmissive(ctx: CanvasRenderingContext2D, g: Game) {
    for (let i = 0; i < this.offs.length; i++) {
      const [ox, oy] = this.offs[i];
      const f = flicker(g.time, this.id + i);
      ctx.fillStyle = `rgba(255,${190 + f * 50},120,${0.6 + f * 0.4})`;
      ctx.beginPath(); ctx.arc(this.x + ox, this.y + oy, 1.4 + f, 0, TAU); ctx.fill();
    }
  }
}

export class Lamppost extends Entity {
  constructor(x: number, y: number, lit: boolean) {
    super();
    this.body = new Body(x, y, 'circle', 4, Infinity);
    this.body.owner = this;
    if (lit) this.light = makeLight(x, y, 240, [0.95, 0.78, 0.5], 0.9, 0.12, true);
  }
  draw(ctx: CanvasRenderingContext2D) {
    const x = this.x, y = this.y;
    // a stepped plinth, the iron post, and the lantern cage seen from above
    paint(ctx, rect(x - 5.5, y - 4.5, 11, 11, 1), P.stone, 0, 6, x, y + 1);
    paint(ctx, circle(x, y + 1.5, 3.2), P.iron, 0, 3, x, y + 1.5, 0.6);
    const cage = rect(x - 4, y - 4.5, 8, 8, 1.2);
    paint(ctx, cage, P.iron, 0, 5, x, y - 0.5);
    ctx.fillStyle = this.light ? '#5a4526' : '#100e0c';
    ctx.fillRect(x - 2.6, y - 3.1, 5.2, 5.2);
    line(ctx, P.iron.base, 0.8, x - 2.6, y - 0.5, x + 2.6, y - 0.5);
    line(ctx, P.iron.base, 0.8, x, y - 3.1, x, y + 2.1);
    paint(ctx, circle(x, y - 0.5, 1.4), P.iron, 0, 1.5, x, y - 0.5, 0.4);
  }
  drawEmissive(ctx: CanvasRenderingContext2D, g: Game) {
    if (!this.light) return;
    const f = flicker(g.time * 0.3, this.id);
    ctx.fillStyle = `rgba(255,220,150,${0.5 + f * 0.3})`;
    ctx.beginPath(); ctx.arc(this.x, this.y, 3, 0, TAU); ctx.fill();
  }
}

/** A bare light source (windows, shafts from above, the abyss glow). */
export class GlowPoint extends Entity {
  layer = 0;
  constructor(x: number, y: number, radius: number, color: [number, number, number], intensity: number, flick = 0.05, public pulse = 0) {
    super();
    this._x = x; this._y = y;
    this.light = makeLight(x, y, radius, color, intensity, flick, true);
  }
  update(_dt: number, g: Game) {
    if (this.pulse && this.light) this.light.intensity = 0.6 + Math.sin(g.time * this.pulse) * 0.25;
  }
}

export class Fungus extends Entity {
  layer = 0;
  interactive = true;
  harvested = false;
  caps: [number, number, number][] = [];
  constructor(x: number, y: number) {
    super();
    this._x = x; this._y = y;
    const n = Math.floor(rand(3, 8));
    for (let i = 0; i < n; i++) this.caps.push([rand(-10, 10), rand(-10, 10), rand(1.5, 4)]);
    this.light = makeLight(x, y, 85, [0.35, 0.9, 0.85], 0.5, 0, true);
    this.fire = new Fire(3, 0.5, 1.4, 0.8);
  }
  canInteract() { return !this.harvested; }
  interact(g: Game) {
    if (this.harvested) return;
    this.harvested = true;
    g.pickup(makeItem('pale_moss'));
    this.light!.intensity = 0.18;
    g.particles.burst('spore', this.x, this.y, 16, 30, 3, 1.4, [120, 230, 220], true);
  }
  update(_dt: number, g: Game) {
    if (!this.harvested && this.light) this.light.intensity = 0.42 + Math.sin(g.time * 0.8 + this.id) * 0.1;
    if (Math.random() < 0.02) g.particles.spawn('spore', this.x + rand(-8, 8), this.y + rand(-8, 8), rand(-5, 5), rand(-5, 5), rand(2, 5), 1, [120, 230, 220], true, 0.5, 3);
  }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = '#1d2624';
    for (const [ox, oy, r] of this.caps) { ctx.beginPath(); ctx.arc(this.x + ox, this.y + oy, r, 0, TAU); ctx.fill(); }
  }
  drawEmissive(ctx: CanvasRenderingContext2D) {
    const a = this.harvested ? 0.15 : 0.55;
    for (const [ox, oy, r] of this.caps) {
      ctx.fillStyle = `rgba(110,230,210,${a})`;
      ctx.beginPath(); ctx.arc(this.x + ox, this.y + oy, r * 0.55, 0, TAU); ctx.fill();
    }
  }
  onBurnOut(g: Game) { this.dead = true; g.scorch(this.x, this.y, 12); }
}

export class Web extends Entity {
  layer = 0;
  strands: number[] = [];
  constructor(x: number, y: number, public r = rand(16, 30)) {
    super();
    this._x = x; this._y = y;
    this.fire = new Fire(1.2, 0.15, 2.5, 0.9);
    const n = Math.floor(rand(6, 10));
    for (let i = 0; i < n; i++) this.strands.push((i / n) * TAU + rand(-0.2, 0.2));
  }
  get radius() { return this.r; }
  update(_dt: number, g: Game) {
    for (const b of g.physics.query(this.x, this.y, this.r)) {
      if (b.owner && (b.owner as Entity & { webImmune?: boolean }).webImmune) continue;
      if ((b.x - this.x) ** 2 + (b.y - this.y) ** 2 < this.r * this.r) b.extraDrag += 9;
    }
  }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.strokeStyle = 'rgba(190,190,180,0.35)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (const a of this.strands) { ctx.moveTo(this.x, this.y); ctx.lineTo(this.x + Math.cos(a) * this.r, this.y + Math.sin(a) * this.r); }
    for (let k = 1; k <= 3; k++) {
      const rr = (this.r * k) / 3.5;
      for (let i = 0; i < this.strands.length; i++) {
        const a = this.strands[i], b = this.strands[(i + 1) % this.strands.length];
        ctx.moveTo(this.x + Math.cos(a) * rr, this.y + Math.sin(a) * rr);
        ctx.lineTo(this.x + Math.cos(b) * rr, this.y + Math.sin(b) * rr);
      }
    }
    ctx.stroke();
  }
  hitTestSegment(ax: number, ay: number, bx: number, by: number) {
    return distToSegment2(this.x, this.y, ax, ay, bx, by) < (this.r * 0.6) ** 2 ? { kind: 'body' as const, index: 0 } : null;
  }
  takeHit(hit: Hit) {
    if (hit.kind === 'slash') { this.r *= 0.6; if (this.r < 8) this.dead = true; }
  }
  onBurnOut() { this.dead = true; }
}

export class FirePuddle extends Entity {
  layer = 0;
  constructor(x: number, y: number, public r: number, lit = true) {
    super();
    this._x = x; this._y = y;
    this.fire = new Fire(9, 0.1, 2, r / 14);
    this.fire.burning = lit;
  }
  get radius() { return this.r; }
  update(_dt: number, g: Game) {
    if (!this.stained) { this.stained = true; g.decal((c) => { c.fillStyle = 'rgba(10,8,4,0.55)'; c.beginPath(); c.arc(this.x, this.y, this.r, 0, TAU); c.fill(); }); }
  }
  stained = false;
  onBurnOut() { this.dead = true; }
}

export class Statue extends Entity {
  occluder = true;
  facing = rand(0, TAU);
  constructor(x: number, y: number) {
    super();
    this.body = new Body(x, y, 'box', 10, Infinity, 10);
    this.body.owner = this;
  }
  update(_dt: number, g: Game) {
    // they only move when unobserved
    if (Math.abs(g.player.x - this.x) + Math.abs(g.player.y - this.y) < 900 && !g.canSee(this.x, this.y)) {
      const want = Math.atan2(g.player.y - this.y, g.player.x - this.x);
      if (Math.abs(angleDiff(this.facing, want)) > 0.3) this.facing = want;
    }
  }
  draw(ctx: CanvasRenderingContext2D) {
    block(ctx, this.x, this.y, 10, 10, P.stone, P.stonedark, 3, 1.5);
    ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 0.6;
    ctx.strokeRect(this.x - 8, this.y - 8, 16, 13);
    ctx.save();
    ctx.translate(this.x, this.y - 1.5);
    const rot = this.facing;
    ctx.rotate(rot);
    // a robed figure, hands together, head bowed toward you
    paint(ctx, ellipse(-0.5, 0, 5, 7.6), P.stonelid, rot, 8);
    ctx.globalAlpha = 0.6;
    for (const yy of [-4, 0, 4]) line(ctx, '#0a0a09', 0.5, -4.5, yy, -1, yy * 0.8);
    ctx.globalAlpha = 1;
    limb(ctx, 0, -5, 4.5, -1, 1.4, 1.1, P.stonelid, rot);
    limb(ctx, 0, 5, 4.5, 1, 1.4, 1.1, P.stonelid, rot);
    paint(ctx, circle(2.2, 0, 3.4), P.stonelid, rot, 3.5, 2.2, 0, 0.7);
    ctx.fillStyle = '#060606';
    ctx.fillRect(4, -1.5, 1.1, 1); ctx.fillRect(4, 0.5, 1.1, 1);
    // moss where water runs
    ctx.fillStyle = 'rgba(70,90,55,0.35)'; ctx.beginPath(); ctx.ellipse(-3, 3, 2, 1.2, 0.5, 0, TAU); ctx.fill();
    ctx.restore();
  }
}

export class Bed extends Entity {
  interactive = true;
  occluder = false;
  constructor(x: number, y: number) {
    super();
    this.body = new Body(x, y, 'box', 9, Infinity, 16);
    this.body.owner = this;
  }
  interact(g: Game) { g.sleep(); }
  draw(ctx: CanvasRenderingContext2D) {
    const x = this.x, y = this.y;
    // frame with posts, a straw tick, a pillow, a heavy blanket turned down
    paint(ctx, rect(x - 9, y - 16, 18, 32, 1), P.darkwood, 0, 16, x, y);
    for (const [px, py] of [[x - 8, y - 15], [x + 8, y - 15], [x - 8, y + 15], [x + 8, y + 15]]) paint(ctx, circle(px, py, 1.6), P.wood, 0, 1.6, px, py, 0.5);
    paint(ctx, rect(x - 7.2, y - 14, 14.4, 28, 2), P.linen, 0, 14, x, y, 0.5);
    paint(ctx, rect(x - 5.5, y - 13, 11, 5.5, 2.5), P.pillow, 0, 6, x, y - 10, 0.5);
    line(ctx, 'rgba(0,0,0,0.3)', 0.5, x - 3, y - 10.5, x + 2, y - 10);
    const bl = new Path2D();
    bl.moveTo(x - 7.4, y - 5); bl.quadraticCurveTo(x, y - 6.5, x + 7.4, y - 4.5); bl.lineTo(x + 7.4, y + 14.5); bl.lineTo(x - 7.4, y + 14.5); bl.closePath();
    paint(ctx, bl, P.blanket, 0, 14, x, y + 5, 0.6);
    paint(ctx, rect(x - 7.4, y - 5.6, 14.8, 2.6, 1), P.linen, 0, 7, x, y - 4.3, 0.4);
    ctx.globalAlpha = 0.6;
    line(ctx, '#0b0806', 0.6, x - 3, y - 1, x - 1.5, y + 13);
    line(ctx, '#0b0806', 0.5, x + 3.5, y + 1, x + 2.5, y + 12);
    ctx.globalAlpha = 1;
  }
}

export class StashChest extends Chest {
  constructor(x: number, y: number) {
    super(x, y, false);
  }
  canInteract() { return true; }
  interact(g: Game) { audio.chest(this.x, this.y); g.ui.openStash(); }
}

/** A training dummy for testing weapons. Its arms can be cut off; someone ties new ones on. */
export class Dummy extends Entity {
  arms = [true, true];
  regrow = 0;
  wobble = 0;
  wobbleV = 0;
  constructor(x: number, y: number) {
    super();
    this.body = new Body(x, y, 'circle', 8, Infinity);
    this.body.owner = this;
    this.fire = new Fire(14, 1.5, 0.8, 0.9);
  }
  armPos(i: number): [number, number, number, number] {
    const s = i === 0 ? -1 : 1;
    const a = this.wobble;
    const ax = this.x + Math.cos(a + (s * Math.PI) / 2) * 7, ay = this.y + Math.sin(a + (s * Math.PI) / 2) * 7;
    const bx = this.x + Math.cos(a + (s * Math.PI) / 2) * 20, by = this.y + Math.sin(a + (s * Math.PI) / 2) * 20;
    return [ax, ay, bx, by];
  }
  update(dt: number, g: Game) {
    this.wobbleV += -this.wobble * 30 * dt;
    this.wobbleV *= Math.exp(-3 * dt);
    this.wobble += this.wobbleV * dt;
    if (!this.arms[0] || !this.arms[1]) {
      this.regrow += dt;
      if (this.regrow > 25 && !g.canSee(this.x, this.y)) { this.arms = [true, true]; this.regrow = 0; }
    }
  }
  hitTestSegment(ax: number, ay: number, bx: number, by: number, thick: number): HitPart | null {
    for (let i = 0; i < 2; i++) {
      if (!this.arms[i]) continue;
      const [x1, y1, x2, y2] = this.armPos(i);
      const mx = (x1 + x2) / 2 + (x2 - x1) * 0.2, my = (y1 + y2) / 2 + (y2 - y1) * 0.2;
      if (distToSegment2(mx, my, ax, ay, bx, by) < (4 + thick) ** 2) return { kind: 'limb', index: i };
    }
    return super.hitTestSegment(ax, ay, bx, by, thick);
  }
  takeHit(hit: Hit, g: Game, part: HitPart) {
    this.wobbleV += (Math.random() < 0.5 ? -1 : 1) * hit.force * 0.02;
    g.particles.burst('straw', hit.x, hit.y, 10, 90, 0.9, 1.2, [150, 130, 80], false, hit.dx, hit.dy, 1.6);
    audio.hit(this.x, this.y, 'wood', 0.7);
    if (part.kind === 'limb' && hit.kind === 'slash' && hit.damage >= 10) {
      this.arms[part.index] = false;
      const [x1, y1, x2, y2] = this.armPos(part.index);
      g.add(new Debris((x1 + x2) / 2, (y1 + y2) / 2, 'straw', hit.dx * 90, hit.dy * 90, Math.hypot(x2 - x1, y2 - y1)));
      audio.sever(this.x, this.y);
    }
  }
  draw(ctx: CanvasRenderingContext2D) {
    const burnt = this.fire!.burning;
    const straw = burnt ? P.char : P.straw;
    for (let i = 0; i < 2; i++) {
      if (!this.arms[i]) continue;
      const [x1, y1, x2, y2] = this.armPos(i);
      limb(ctx, x1, y1, x2, y2, 2.4, 1.8, straw);
      // twine bindings
      for (const k of [0.35, 0.75]) {
        const mx = x1 + (x2 - x1) * k, my = y1 + (y2 - y1) * k;
        const a = Math.atan2(y2 - y1, x2 - x1) + Math.PI / 2;
        line(ctx, '#20170c', 0.8, mx + Math.cos(a) * 2.4, my + Math.sin(a) * 2.4, mx - Math.cos(a) * 2.4, my - Math.sin(a) * 2.4);
      }
      ctx.strokeStyle = 'rgba(120,100,60,0.6)'; ctx.lineWidth = 0.4;
      ctx.beginPath();
      for (let s = -1; s <= 1; s++) { const a = Math.atan2(y2 - y1, x2 - x1); ctx.moveTo(x2, y2); ctx.lineTo(x2 + Math.cos(a + s * 0.4) * 3, y2 + Math.sin(a + s * 0.4) * 3); }
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.wobble);
    // a burlap sack stuffed with straw, stitched with a target
    paint(ctx, circle(0, 0, 8), burnt ? P.char : P.burlap, this.wobble, 8);
    ctx.strokeStyle = 'rgba(20,14,8,0.6)'; ctx.lineWidth = 0.5;
    ctx.setLineDash([1, 1]);
    ctx.beginPath(); ctx.arc(0, 0, 5.2, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    line(ctx, 'rgba(90,20,14,0.7)', 0.8, -2.5, -2.5, 2.5, 2.5);
    line(ctx, 'rgba(90,20,14,0.7)', 0.8, -2.5, 2.5, 2.5, -2.5);
    paint(ctx, circle(0, 0, 1.6), P.darkwood, this.wobble, 1.6, 0, 0, 0.5);
    ctx.restore();
  }
  onBurnOut(g: Game) { this.dead = true; g.scorch(this.x, this.y, 14); }
}

// ---------------------------------------------------------------- loose things
/** Detached pieces: severed limbs, planks, straw. Twitches for a while. */
export class Debris extends Entity {
  layer = 0;
  life: number;
  twitch: number;
  interactive: boolean;
  pts: number[];
  constructor(x: number, y: number, public kind: 'leg' | 'arm' | 'worm' | 'plank' | 'straw', vx: number, vy: number, public len = 14) {
    super();
    this.body = new Body(x, y, 'circle', kind === 'worm' ? 5 : 3, 3);
    this.body.collides = false;
    this.body.hitsFences = false;
    this.body.drag = 4;
    this.body.vx = vx; this.body.vy = vy;
    this.body.av = rand(-12, 12);
    this.body.angle = rand(0, TAU);
    this.body.owner = this;
    this.life = kind === 'plank' || kind === 'straw' ? rand(14, 30) : 9999;
    this.twitch = kind === 'leg' || kind === 'worm' || kind === 'arm' ? rand(4, 9) : 0;
    this.interactive = kind === 'leg' || kind === 'arm' || kind === 'worm';
    this.pts = kind === 'leg' ? [-len / 2, 0, 0, -3, len / 2, 2] : kind === 'arm' ? [-len / 2, 0, 0, 2, len / 2, 0] : [-len / 2, 0, len / 2, 0];
    if (kind === 'plank' || kind === 'straw') { this.fire = new Fire(2, 0.4, 0.6, 0.4); }
  }
  update(dt: number, g: Game) {
    const b = this.body!;
    this.life -= dt;
    if (this.life <= 0) this.dead = true;
    if (this.twitch > 0) {
      this.twitch -= dt;
      if (Math.random() < dt * 6) {
        b.av += rand(-20, 20);
        b.impulse(rand(-12, 12), rand(-12, 12));
        if (Math.random() < 0.3) audio.skitter(this.x, this.y);
        if (this.kind !== 'plank' && Math.random() < 0.5) g.particles.spawn('blood', this.x, this.y, rand(-20, 20), rand(-20, 20), 0.4, 1.2, [32, 40, 26], false, 6);
      }
    }
  }
  canInteract() { return this.interactive; }
  interact(g: Game) {
    const id = this.kind === 'leg' ? 'crawler_leg' : this.kind === 'arm' ? 'hollow_arm' : 'worm_flesh';
    g.pickup(makeItem(id));
    this.dead = true;
  }
  draw(ctx: CanvasRenderingContext2D) {
    const b = this.body!;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle);
    ctx.strokeStyle = this.kind === 'plank' ? '#2e2216' : this.kind === 'straw' ? '#4a3c22' : SIL;
    ctx.lineWidth = this.kind === 'worm' ? 8 : this.kind === 'plank' ? 3 : 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(this.pts[0], this.pts[1]);
    for (let i = 2; i < this.pts.length; i += 2) ctx.lineTo(this.pts[i], this.pts[i + 1]);
    ctx.stroke();
    ctx.restore();
  }
  onFall() { this.dead = true; }
}

export class ItemDrop extends Entity {
  layer = 0;
  interactive = true;
  interactRadius = 22;
  glint = rand(0, 10);
  lit: boolean;
  constructor(x: number, y: number, public item: Item, vx = 0, vy = 0, lit = false) {
    super();
    this.body = new Body(x, y, 'circle', 4, 2);
    this.body.collides = false;
    this.body.hitsFences = false;
    this.body.drag = 3.2;
    this.body.vx = vx; this.body.vy = vy;
    this.body.owner = this;
    this.body.angle = rand(0, TAU);
    this.lit = lit && (item.fuel ?? 0) > 0;
    if (this.lit) {
      this.fire = new Fire(item.fuel ?? 30, 99, 1, 0.6);
      this.fire.burning = true;
      this.light = makeLight(x, y, ITEMS[item.id].light!.radius * 0.8, ITEMS[item.id].light!.color, 0.9, 0.5);
    }
  }
  interact(g: Game) {
    if (this.fire?.burning) this.item.fuel = this.fire.fuel;
    if (g.pickup(this.item, this.lit)) this.dead = true;
  }
  update(dt: number, g: Game) {
    const b = this.body!;
    b.angle += b.speed * dt * 0.05;
    if (this.fire?.burning) {
      if (Math.random() < 0.4) g.particles.spawn('ember', this.x + Math.cos(b.angle) * 6, this.y + Math.sin(b.angle) * 6, rand(-6, 6), rand(-6, 6), rand(0.4, 1), 1.2, [255, 160, 60], true, 1, 20);
      audio.loop('it' + this.id, 'fire', this.x, this.y, 0.06);
    }
  }
  onRemove() { audio.stopLoop('it' + this.id); }
  onBurnOut() {
    // the torch is spent; it becomes a stub nobody wants
    this.dead = true;
  }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.body!.angle);
    ctx.translate(-7, -7);
    drawIcon(ctx, this.item.id, 14);
    ctx.restore();
  }
  drawEmissive(ctx: CanvasRenderingContext2D, g: Game) {
    if (this.fire?.burning) {
      const b = this.body!;
      drawFlame(ctx, this.x + Math.cos(b.angle - Math.PI / 4) * 6, this.y + Math.sin(b.angle - Math.PI / 4) * 6, 4, g.time, this.id);
      return;
    }
    // a slow glint, only when you are looking
    const t = (g.time + this.glint) % 4;
    if (t < 0.25) {
      const a = Math.sin((t / 0.25) * Math.PI) * 0.6;
      ctx.fillStyle = `rgba(255,240,210,${a})`;
      ctx.fillRect(this.x - 3, this.y - 0.4, 6, 0.8);
      ctx.fillRect(this.x - 0.4, this.y - 3, 0.8, 6);
    }
  }
  onFall() { this.dead = true; }
}

/** Bolts, thrown flasks. Simple swept motion against tiles and hit-testable entities. */
export class Projectile extends Entity {
  layer = 3;
  life = 3;
  z = 0;
  vz = 0;
  constructor(x: number, y: number, public vx: number, public vy: number, public kind: 'bolt' | 'flask', public damage: number, public owner: Entity | null) {
    super();
    this._x = x; this._y = y;
    if (kind === 'flask') { this.z = 8; this.vz = 110; }
  }
  update(dt: number, g: Game) {
    this.life -= dt;
    const steps = 4;
    for (let s = 0; s < steps; s++) {
      const h = dt / steps;
      const ox = this._x, oy = this._y;
      this._x += this.vx * h;
      this._y += this.vy * h;
      if (this.kind === 'flask') {
        this.vz -= 320 * h;
        this.z += this.vz * h;
        if (this.z <= 0) return this.shatter(g);
      }
      if (g.map.solidAt(this._x, this._y)) {
        if (this.kind === 'flask') return this.shatter(g, ox, oy);
        audio.hit(ox, oy, 'stone', 0.5);
        g.particles.burst('spark', ox, oy, 5, 90, 0.3, 1.2, [255, 220, 160], true);
        if (Math.random() < 0.6) g.dropItem(makeItem('bolts', 1), ox, oy, -this.vx * 0.05, -this.vy * 0.05);
        this.dead = true;
        return;
      }
      if (this.kind === 'bolt') {
        for (const e of g.entities) {
          if (e === this.owner || e.dead || !e.takeHit || e === this) continue;
          if (!e.isCreature && !e.occluder && !(e instanceof Barrel)) continue;
          if (Math.abs(e.x - this._x) > 40 || Math.abs(e.y - this._y) > 40) continue;
          const part = e.hitTestSegment(ox, oy, this._x, this._y, 1);
          if (part) {
            const sp = Math.hypot(this.vx, this.vy);
            e.takeHit({ damage: this.damage, kind: 'pierce', x: this._x, y: this._y, dx: this.vx / sp, dy: this.vy / sp, force: 160, source: this.owner }, g, part);
            this.dead = true;
            return;
          }
        }
      }
    }
    if (this.life <= 0) this.dead = true;
  }
  shatter(g: Game, x = this._x, y = this._y) {
    this.dead = true;
    audio.hit(x, y, 'metal', 0.4);
    audio.ignite(x, y);
    g.particles.burst('spark', x, y, 10, 100, 0.4, 1.2, [255, 200, 120], true);
    g.add(new FirePuddle(x, y, 22, true));
    g.noise(x, y, 200);
  }
  draw(ctx: CanvasRenderingContext2D) {
    if (this.kind === 'bolt') {
      const a = Math.atan2(this.vy, this.vx);
      ctx.strokeStyle = '#1a1814';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(this._x, this._y);
      ctx.lineTo(this._x - Math.cos(a) * 12, this._y - Math.sin(a) * 12);
      ctx.stroke();
    } else {
      const s = 1 + this.z / 60;
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath(); ctx.arc(this._x, this._y, 3, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2b2a22';
      ctx.beginPath(); ctx.arc(this._x, this._y - this.z, 3.5 * s, 0, TAU); ctx.fill();
    }
  }
}

/** The way back. It must be woken and it is loud about it. */
export class RunicCircle extends Entity {
  layer = 0;
  interactive = true;
  interactRadius = 40;
  charge = 0;
  active = false;
  done = false;
  lastStep = -1;
  readonly R = 46;
  readonly RUNES = 12;
  readonly TIME = 28;
  constructor(x: number, y: number) {
    super();
    this._x = x; this._y = y;
    this.light = makeLight(x, y, 60, [0.5, 0.6, 1], 0.15, 0, false);
  }
  canInteract() { return !this.active; }
  interact(g: Game) {
    if (this.active) return;
    this.active = true;
    audio.rune(0, this.x, this.y);
    g.noise(this.x, this.y, 900, true);
  }
  update(dt: number, g: Game) {
    const L = this.light!;
    const p = g.player;
    const inside = Math.hypot(p.x - this.x, p.y - this.y) < this.R;
    if (this.active && !this.done) {
      // it feeds on presence; it starves without it
      if (Math.hypot(p.x - this.x, p.y - this.y) < this.R * 3) this.charge += dt / this.TIME;
      else this.charge = Math.max(0, this.charge - dt / (this.TIME * 2));
      const step = Math.floor(this.charge * this.RUNES);
      if (step !== this.lastStep) {
        if (step > this.lastStep) audio.rune(step * 2, this.x, this.y);
        this.lastStep = step;
      }
      audio.loop('rc' + this.id, 'hum', this.x, this.y, 0.05 + this.charge * 0.15);
      if (Math.random() < dt * 0.6) g.noise(this.x, this.y, 500 + this.charge * 800, true);
      if (Math.random() < this.charge * 0.6) {
        const a = rand(0, TAU);
        g.particles.spawn('rune', this.x + Math.cos(a) * this.R, this.y + Math.sin(a) * this.R, -Math.cos(a) * 20, -Math.sin(a) * 20, 1.5, 1.2, [150, 180, 255], true, 0.5, 0);
      }
      if (this.charge >= 1) {
        this.charge = 1;
        if (inside) {
          this.done = true;
          audio.stopLoop('rc' + this.id);
          g.escape();
        }
      }
    }
    const c = this.active ? this.charge : 0;
    L.radius = 60 + c * 260;
    L.intensity = 0.15 + c * 1.1;
  }
  onRemove() { audio.stopLoop('rc' + this.id); }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.strokeStyle = '#2b2a30';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(this.x, this.y, this.R, 0, TAU); ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(this.x, this.y, this.R - 8, 0, TAU); ctx.stroke();
    this.drawRunes(ctx, '#24232a', 1);
  }
  private drawRunes(ctx: CanvasRenderingContext2D, color: string, lit: number) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    const n = Math.floor(this.RUNES * lit);
    for (let i = 0; i < n; i++) {
      const a = (i / this.RUNES) * TAU - Math.PI / 2;
      const cx = this.x + Math.cos(a) * (this.R - 4), cy = this.y + Math.sin(a) * (this.R - 4);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a + Math.PI / 2);
      ctx.beginPath();
      const k = (i * 37) % 5;
      ctx.moveTo(-2.5, -3); ctx.lineTo(k > 2 ? 2.5 : 0, 0); ctx.lineTo(-2.5, 3);
      if (k % 2) { ctx.moveTo(2, -3); ctx.lineTo(2, 3); }
      ctx.stroke();
      ctx.restore();
    }
  }
  drawEmissive(ctx: CanvasRenderingContext2D, g: Game) {
    const base = 0.05 + 0.04 * Math.sin(g.time * 0.7);
    if (!this.active) {
      ctx.globalAlpha = base * 3;
      this.drawRunes(ctx, 'rgb(120,140,220)', 1);
      ctx.globalAlpha = 1;
      return;
    }
    const pulse = 0.7 + 0.3 * Math.sin(g.time * (3 + this.charge * 8));
    ctx.globalAlpha = clamp(pulse, 0, 1);
    this.drawRunes(ctx, 'rgb(170,195,255)', this.charge);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = `rgba(150,180,255,${this.charge * 0.6 * pulse})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(this.x, this.y, this.R, -Math.PI / 2, -Math.PI / 2 + this.charge * TAU); ctx.stroke();
  }
}

export const TILE_SIZE = TILE;
