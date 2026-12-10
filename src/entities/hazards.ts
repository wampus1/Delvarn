import { paint, line, circle, rect, T as P } from './paint';
import { Body } from '../core/physics';
import { Entity, Fire, Hit } from './entity';
import type { Game } from '../game/game';
import { audio } from '../core/audio';
import { TAU, rand, clamp } from '../core/math';
import { makeLight } from '../render/lighting';
import { Crawler } from './monsters';
import { Debris, SIL, drawFlame, ItemDrop } from './props';
import { TILE, T } from '../world/tilemap';
import { makeItem } from '../game/items';

// ---------------------------------------------------------------- doors
/** A plank door. Closed, it stops bodies and light. Hollows can open it; crawlers cannot. */
export class Door extends Entity {
  interactive = true;
  interactRadius = 30;
  open = false;
  swing = 0;
  constructor(x: number, y: number, public vertical: boolean) {
    super();
    this.body = new Body(x, y, 'box', vertical ? 3.5 : TILE / 2, Infinity, vertical ? TILE / 2 : 3.5);
    this.body.owner = this;
    this.occluder = true;
    this.hp = this.maxHp = 45;
    this.fire = new Fire(16, 1.4, 0.9, 1);
  }
  setOpen(g: Game, open: boolean) {
    if (this.open === open) return;
    this.open = open;
    this.occluder = !open;
    this.body!.collides = !open;
    audio.creak(0.22, this.x, this.y);
    g.noise(this.x, this.y, 120);
  }
  interact(g: Game) { this.setOpen(g, !this.open); }
  update(dt: number) {
    this.swing += ((this.open ? 1 : 0) - this.swing) * (1 - Math.exp(-8 * dt));
  }
  takeHit(hit: Hit, g: Game) {
    if (this.open) return;
    this.hp -= hit.kind === 'blunt' ? hit.damage * 1.6 : hit.kind === 'explosion' ? hit.damage * 3 : hit.damage * 0.5;
    audio.hit(this.x, this.y, 'wood', 0.9);
    g.particles.burst('chip', hit.x, hit.y, 6, 110, 0.5, 1.6, [60, 45, 30], false, hit.dx, hit.dy, 1.4);
    if (this.hp <= 0) this.splinter(g);
  }
  splinter(g: Game) {
    this.dead = true;
    audio.hit(this.x, this.y, 'wood', 1.5);
    for (let i = 0; i < 5; i++) g.add(new Debris(this.x, this.y, 'plank', rand(-100, 100), rand(-100, 100)));
  }
  onBurnOut(g: Game) { this.dead = true; g.scorch(this.x, this.y, 16); }
  draw(ctx: CanvasRenderingContext2D) {
    const h = TILE / 2;
    ctx.save();
    ctx.translate(this.x, this.y);
    // hinge at one end; the leaf swings out of the way
    const hx = this.vertical ? 0 : -h, hy = this.vertical ? -h : 0;
    ctx.translate(hx, hy);
    ctx.rotate(this.swing * (Math.PI / 2) * 0.92);
    const burnt = this.fire!.burning;
    const L = TILE, W = 3.6;
    // planks along the leaf, iron straps across, a ring pull near the free end
    if (this.vertical) ctx.rotate(Math.PI / 2);
    const leaf = rect(0, -W, L, W * 2, 0.8);
    paint(ctx, leaf, burnt ? P.char : P.darkwood, 0, L / 2, L / 2, 0, 0.9);
    line(ctx, 'rgba(0,0,0,0.5)', 0.5, 0.5, 0, L - 0.5, 0);
    for (const k of [0.2, 0.75]) paint(ctx, rect(L * k - 1, -W, 2, W * 2, 0.3), P.iron, 0, 2, L * k, 0, 0.4);
    paint(ctx, circle(L * 0.88, 0, 1.4), P.iron, 0, 1.4, L * 0.88, 0, 0.4);
    paint(ctx, circle(0, 0, 1.8), P.iron, 0, 1.8, 0, 0, 0.5);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- traps
/** A flagstone that sits a little proud of the others. */
export class PressurePlate extends Entity {
  layer = 0;
  spikes = 0;
  cd = 0;
  pressed = false;
  constructor(x: number, y: number) {
    super();
    this._x = x; this._y = y;
  }
  get radius() { return 9; }
  update(dt: number, g: Game) {
    this.cd -= dt;
    this.spikes = Math.max(0, this.spikes - dt);
    let weight = false;
    for (const b of g.physics.query(this.x, this.y, 9)) {
      if (!b.collides || b.isStatic || b.mass < 10) continue;
      if (Math.abs(b.x - this.x) < 10 && Math.abs(b.y - this.y) < 10) { weight = true; break; }
    }
    if (weight && !this.pressed && this.cd <= 0) {
      this.pressed = true;
      this.cd = 1.6;
      audio.hit(this.x, this.y, 'stone', 0.4);
      setTimeout(() => this.fire2(g), 220);
    }
    if (!weight) this.pressed = false;
  }
  private fire2(g: Game) {
    if (this.dead) return;
    this.spikes = 0.7;
    audio.hit(this.x, this.y, 'metal', 1.1);
    g.noise(this.x, this.y, 260);
    for (const e of g.entities) {
      if (!e.isCreature || e.dead || !e.takeHit) continue;
      if (Math.abs(e.x - this.x) < 14 + e.radius * 0.5 && Math.abs(e.y - this.y) < 14 + e.radius * 0.5) {
        e.takeHit({ damage: 22, kind: 'pierce', x: e.x, y: e.y, dx: 0, dy: -1, force: 40, source: null }, g, { kind: 'body', index: 0 });
      }
    }
  }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.strokeStyle = this.pressed ? 'rgba(20,18,16,0.8)' : 'rgba(40,37,33,0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(this.x - 9, this.y - 9, 18, 18);
    ctx.fillStyle = 'rgba(15,13,12,0.6)';
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) ctx.fillRect(this.x + i * 5 - 0.6, this.y + j * 5 - 0.6, 1.2, 1.2);
    if (this.spikes > 0) {
      const k = clamp(this.spikes / 0.7 * 1.5, 0, 1);
      ctx.fillStyle = '#3a3733';
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const x = this.x + i * 5, y = this.y + j * 5;
        ctx.beginPath(); ctx.moveTo(x - 1.6, y + 1.6); ctx.lineTo(x, y - 4 * k); ctx.lineTo(x + 1.6, y + 1.6); ctx.fill();
      }
    }
  }
}

/** Floor that remembers being stood on. */
export class WeakFloor extends Entity {
  layer = 0;
  strain = 0;
  creakT = 0;
  constructor(public tx: number, public ty: number) {
    super();
    this._x = tx * TILE + TILE / 2;
    this._y = ty * TILE + TILE / 2;
  }
  get radius() { return TILE / 2; }
  update(dt: number, g: Game) {
    let load = 0;
    for (const b of g.physics.query(this.x, this.y, TILE / 2)) {
      if (b.isStatic || !b.collides) continue;
      if (Math.floor(b.x / TILE) === this.tx && Math.floor(b.y / TILE) === this.ty) load += b.mass;
    }
    if (load >= 25) {
      this.strain += dt * Math.min(3, load / 70);
      this.creakT -= dt;
      if (this.creakT <= 0) {
        this.creakT = rand(0.25, 0.5);
        audio.creak(0.12, this.x, this.y);
        g.particles.burst('dust', this.x + rand(-8, 8), this.y + rand(-8, 8), 3, 12, 0.8, 1.6, [70, 65, 58]);
      }
    } else this.strain = Math.max(0, this.strain - dt * 0.15);
    if (this.strain > 0.9) {
      this.dead = true;
      g.setTile(this.tx, this.ty, T.Chasm);
      audio.distantStone();
      audio.thud(this.x, this.y, 0.8);
      g.shake(4);
      g.particles.burst('dust', this.x, this.y, 20, 50, 1.4, 2.4, [70, 65, 58]);
      for (let i = 0; i < 3; i++) g.add(new Debris(this.x + rand(-6, 6), this.y + rand(-6, 6), 'plank', rand(-30, 30), rand(-30, 30), 5));
    }
  }
  draw(ctx: CanvasRenderingContext2D) {
    const x = this.x - TILE / 2, y = this.y - TILE / 2;
    ctx.strokeStyle = `rgba(14,12,10,${0.55 + this.strain * 0.4})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 3, y + 5); ctx.lineTo(x + 10, y + 11); ctx.lineTo(x + 8, y + 19);
    ctx.moveTo(x + 10, y + 11); ctx.lineTo(x + 19, y + 9); ctx.lineTo(x + 22, y + 3);
    ctx.moveTo(x + 19, y + 9); ctx.lineTo(x + 17, y + 21);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------- bloat pods & miasma
export class BloatPod extends Entity {
  swell = rand(0, TAU);
  constructor(x: number, y: number) {
    super();
    this.body = new Body(x, y, 'circle', 7, Infinity);
    this.body.owner = this;
    this.fire = new Fire(0.4, 0.3, 1, 0.8);
    this.hp = 1;
  }
  update(dt: number, g: Game) { this.swell += dt * 1.3; if (this.pendingPop) this.pop(g); }
  takeHit(_hit: Hit, g: Game) { this.pop(g); }
  onTouch(_o: Entity | null, imp: number) { if (imp > 140) this.pendingPop = true; }
  pendingPop = false;
  onIgnite(g: Game) { this.dead = true; g.explode(this.x, this.y, 70, 26); }
  pop(g: Game) {
    if (this.dead) return;
    this.dead = true;
    audio.hit(this.x, this.y, 'flesh', 0.6);
    audio.ignite(this.x, this.y);
    g.add(new Miasma(this.x, this.y));
    g.particles.burst('spore', this.x, this.y, 20, 60, 2, 2, [120, 140, 70], false);
  }
  draw(ctx: CanvasRenderingContext2D) {
    const s = 1 + Math.sin(this.swell) * 0.06;
    ctx.fillStyle = '#20241a';
    ctx.beginPath(); ctx.arc(this.x, this.y, 7 * s, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#3a4228';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; ctx.moveTo(this.x, this.y); ctx.lineTo(this.x + Math.cos(a) * 6 * s, this.y + Math.sin(a) * 6 * s); }
    ctx.stroke();
  }
}

/** A slow, low cloud. It does not like to be lit. */
export class Miasma extends Entity {
  layer = 3;
  life = 9;
  r = 10;
  puffs: [number, number, number][] = [];
  constructor(x: number, y: number) {
    super();
    this._x = x; this._y = y;
    this.fire = new Fire(0.3, 0.05, 3, 2.5);
    for (let i = 0; i < 9; i++) this.puffs.push([rand(-1, 1), rand(-1, 1), rand(0.5, 1)]);
  }
  get radius() { return this.r; }
  onIgnite(g: Game) { this.dead = true; g.explode(this.x, this.y, this.r + 40, 30); }
  update(dt: number, g: Game) {
    this.life -= dt;
    this.r = Math.min(46, this.r + dt * 30);
    if (this.life <= 0) this.dead = true;
    for (const e of g.entities) {
      if (!e.isCreature || e.dead || !e.takeHit) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < this.r) {
        e.takeHit({ damage: 4 * dt, kind: 'fire', x: e.x, y: e.y, dx: 0, dy: 0, force: 0, source: this }, g, { kind: 'body', index: 0 });
        if (e === g.player && Math.random() < dt * 0.8) audio.breath(1.2);
      }
    }
  }
  draw(ctx: CanvasRenderingContext2D) {
    const a = clamp(this.life / 3, 0, 1) * 0.22;
    for (const [ox, oy, s] of this.puffs) {
      ctx.fillStyle = `rgba(140,160,90,${a})`;
      ctx.beginPath(); ctx.arc(this.x + ox * this.r * 0.6, this.y + oy * this.r * 0.6, this.r * 0.55 * s, 0, TAU); ctx.fill();
    }
  }
}

// ---------------------------------------------------------------- flares
/** A thrown flare: fierce, red, long. It lights; it does not spread. */
export class Flare extends ItemDrop {
  constructor(x: number, y: number, vx: number, vy: number) {
    super(x, y, makeItem('flare'), vx, vy, false);
    this.interactive = false;
    this.fire = new Fire(45, 99, 0, 0.35);
    this.fire.burning = true;
    this.light = makeLight(x, y, 300, [1, 0.32, 0.22], 1.1, 0.35);
  }
  update(dt: number, g: Game) {
    super.update(dt, g);
    if (Math.random() < 0.7) g.particles.spawn('spark', this.x, this.y, rand(-30, 30), rand(-30, 30), rand(0.2, 0.5), 1.2, [255, 120, 90], true, 3, 10);
    if (this.fire && this.light) this.light.intensity = 1.1 * clamp(this.fire.fuel / 5, 0.1, 1);
  }
  drawEmissive(ctx: CanvasRenderingContext2D, g: Game) {
    ctx.fillStyle = 'rgba(255,150,120,0.9)';
    ctx.beginPath(); ctx.arc(this.x, this.y, 2.2, 0, TAU); ctx.fill();
    drawFlame(ctx, this.x, this.y, 3, g.time * 2, this.id);
  }
}

// ---------------------------------------------------------------- ambushers
/** Something waiting in the dark above. A little dust gives it away. */
export class Dropper extends Entity {
  layer = 3;
  triggered = false;
  t = 0;
  constructor(x: number, y: number, public depth: number) {
    super();
    this._x = x; this._y = y;
  }
  update(dt: number, g: Game) {
    const p = g.player;
    if (!this.triggered) {
      if (Math.random() < dt * 0.25) g.particles.spawn('dust', this.x + rand(-4, 4), this.y + rand(-4, 4), 0, 0, 1.2, 1, [80, 76, 70], false, 1);
      const d = Math.hypot(p.x - this.x, p.y - this.y);
      if (d < (p.creeping ? 22 : 46)) { this.triggered = true; audio.skitter(this.x, this.y); audio.skitter(this.x, this.y); }
      return;
    }
    this.t += dt;
    if (this.t > 0.7) {
      this.dead = true;
      const c = new Crawler(this.x, this.y, this.depth + 1);
      c.state = 'hunt'; c.tx = p.x; c.ty = p.y;
      g.add(c);
      audio.thud(this.x, this.y, 0.7);
      g.shake(3);
      if (Math.hypot(p.x - this.x, p.y - this.y) < 18) p.takeHit({ damage: 12, kind: 'bite', x: p.x, y: p.y, dx: 0, dy: 1, force: 40, source: c }, g);
      g.particles.burst('dust', this.x, this.y, 14, 50, 1, 2, [80, 76, 70]);
    }
  }
  draw(ctx: CanvasRenderingContext2D) {
    // threads, barely
    ctx.strokeStyle = 'rgba(170,170,160,0.12)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) { ctx.moveTo(this.x + i * 3 - 3, this.y - 2); ctx.lineTo(this.x + i * 2 - 2, this.y + 4); }
    ctx.stroke();
    if (this.triggered) {
      // its shadow grows as it falls
      const k = clamp(this.t / 0.7, 0, 1);
      ctx.fillStyle = `rgba(0,0,0,${0.2 + k * 0.5})`;
      ctx.beginPath(); ctx.ellipse(this.x, this.y, 4 + k * 12, 3 + k * 9, 0, 0, TAU); ctx.fill();
    }
  }
}

export const _sil = SIL;
