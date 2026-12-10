import { Body } from '../core/physics';
import { Entity, Hit, HitPart } from './entity';
import type { Game } from '../game/game';
import { audio } from '../core/audio';
import { TAU, rand, clamp, angleDiff, distToSegment2, turnToward, lerp } from '../core/math';
import { findPath, clearWalk } from '../world/path';
import { Debris, SIL } from './props';
import { Door } from './hazards';
import { TILE } from '../world/tilemap';
import { makeItem } from '../game/items';

type State = 'idle' | 'wander' | 'hunt' | 'search' | 'attack' | 'wary' | 'flee';

/** Shared perception, pathing and steering. */
export abstract class Monster extends Entity {
  isCreature = true;
  layer = 2;
  state: State = 'idle';
  tx = 0;
  ty = 0;
  heading = rand(0, TAU);
  path: number[] | null = null;
  pathIdx = 0;
  pathT = 0;
  pathGoalX = 0;
  pathGoalY = 0;
  stateT = 0;
  awareness = 0;
  attackT = 0;
  attackCd = 0;
  stunned = 0;
  blood: [number, number, number] = [30, 40, 26];
  sightRange = 260;
  hearing = 1;
  accel = 4;
  frozen = 0;
  abstract baseSpeed: number;

  hear(x: number, y: number, magic: boolean) {
    if (this.state === 'attack' || this.state === 'flee') return;
    if (magic || Math.random() < this.hearing) {
      this.tx = x + rand(-20, 20);
      this.ty = y + rand(-20, 20);
      if (this.state !== 'hunt' && this.state !== 'wary') { this.state = 'hunt'; this.stateT = 0; this.onAlert(); }
    }
  }
  onAlert() {}

  canSeePlayer(g: Game): boolean {
    const p = g.player;
    const d = Math.hypot(p.x - this.x, p.y - this.y);
    const lit = g.playerVisibility();
    const range = lit * this.sightRange + 60;
    if (d > range) return false;
    return g.map.los(this.x, this.y, p.x, p.y);
  }

  moveToward(g: Game, x: number, y: number, speed: number, dt: number): boolean {
    const b = this.body!;
    let wx = x, wy = y;
    if (!clearWalk(g.map, b.x, b.y, x, y, b.r * 0.7)) {
      this.pathT -= dt;
      if (!this.path || this.pathT <= 0 || Math.hypot(x - this.pathGoalX, y - this.pathGoalY) > TILE * 2) {
        this.path = findPath(g.map, b.x, b.y, x, y, 2500);
        this.pathIdx = 0;
        this.pathT = 0.8 + Math.random() * 0.4;
        this.pathGoalX = x; this.pathGoalY = y;
      }
      if (this.path && this.pathIdx < this.path.length) {
        // skip ahead to the furthest visible waypoint
        while (this.pathIdx + 2 < this.path.length && clearWalk(g.map, b.x, b.y, this.path[this.pathIdx + 2], this.path[this.pathIdx + 3], b.r * 0.7)) this.pathIdx += 2;
        wx = this.path[this.pathIdx]; wy = this.path[this.pathIdx + 1];
        if (Math.hypot(wx - b.x, wy - b.y) < 10) this.pathIdx += 2;
      } else {
        return false;
      }
    } else this.path = null;
    const want = Math.atan2(wy - b.y, wx - b.x);
    this.heading = turnToward(this.heading, want, 5 * dt);
    this.steer(speed, dt);
    return Math.hypot(x - b.x, y - b.y) < 14;
  }

  steer(speed: number, dt: number) {
    const b = this.body!;
    const k = 1 - Math.exp(-this.accel * dt);
    b.vx += (Math.cos(this.heading) * speed - b.vx) * k;
    b.vy += (Math.sin(this.heading) * speed - b.vy) * k;
  }

  brake(dt: number) {
    const b = this.body!;
    const k = 1 - Math.exp(-6 * dt);
    b.vx -= b.vx * k;
    b.vy -= b.vy * k;
  }

  wander(g: Game, dt: number, speed: number) {
    if (this.state === 'idle') {
      this.brake(dt);
      if (this.stateT > rand(3, 9)) {
        const a = rand(0, TAU), d = rand(40, 140);
        const x = this.x + Math.cos(a) * d, y = this.y + Math.sin(a) * d;
        if (clearWalk(g.map, this.x, this.y, x, y, 6)) { this.tx = x; this.ty = y; this.state = 'wander'; this.stateT = 0; }
      }
    } else if (this.state === 'wander') {
      if (this.moveToward(g, this.tx, this.ty, speed * 0.4, dt) || this.stateT > 6) { this.state = 'idle'; this.stateT = 0; }
    }
  }

  bleed(g: Game, hit: Hit, n = 8) {
    g.particles.burst('blood', hit.x, hit.y, n, 110, 0.6, 1.6, this.blood, false, hit.dx, hit.dy, 1.5);
  }

  baseUpdate(dt: number, g: Game) {
    this.stateT += dt;
    this.attackCd -= dt;
    this.stunned = Math.max(0, this.stunned - dt);
    this.frozen = Math.max(0, this.frozen - dt);
    if (this.hp <= 0 && !this.dead) this.die(g);
    // the wounded leave a trail
    if (this.hp < this.maxHp * 0.5 && Math.random() < dt * (1.5 + (1 - this.hp / this.maxHp) * 3)) {
      g.particles.spawn('blood', this.x + rand(-3, 3), this.y + rand(-3, 3), rand(-10, 10), rand(-10, 10), 0.25, 1.1, this.blood, false, 6);
    }
  }

  abstract die(g: Game): void;

  onFall(g: Game) {
    this.dead = true;
    audio.moan(this.x, this.y);
    void g;
  }

  nearestFire(g: Game, range: number): [number, number, number] | null {
    let best: [number, number, number] | null = null;
    const p = g.player;
    if (p.hasFlame(g)) {
      const d = Math.hypot(p.x - this.x, p.y - this.y);
      if (d < range) best = [p.x, p.y, d];
    }
    for (const e of g.burning) {
      const d = Math.hypot(e.x - this.x, e.y - this.y);
      if (d < range && (!best || d < best[2])) best = [e.x, e.y, d];
    }
    return best;
  }
}

// ======================================================================= Crawler
interface Leg {
  side: number; // -1 left, 1 right
  along: number; // position along body
  attached: boolean;
  fx: number; fy: number; // planted foot
  sx: number; sy: number; // step start
  ex: number; ey: number; // step end
  t: number; // 0..1 while stepping, -1 planted
  hp: number;
}

export class Crawler extends Monster {
  baseSpeed: number;
  legs: Leg[] = [];
  s: number;
  L: number;
  lungeT = 0;
  bitten = false;
  courage = 0;
  skitterT = 0;
  constructor(x: number, y: number, depth: number) {
    super();
    const s = (this.s = clamp(rand(0.75, 1.0) + depth * 0.08, 0.7, 1.6));
    this.body = new Body(x, y, 'circle', 8 * s, 30 * s * s);
    this.body.drag = 0;
    this.body.owner = this;
    this.hp = this.maxHp = 22 * s * s;
    this.baseSpeed = 95 / Math.sqrt(s);
    this.L = 15 * s;
    const n = 4;
    for (let side = -1; side <= 1; side += 2)
      for (let i = 0; i < n; i++) {
        const along = lerp(-0.9, 0.9, i / (n - 1));
        this.legs.push({ side, along, attached: true, fx: x, fy: y, sx: x, sy: y, ex: x, ey: y, t: -1, hp: 1 });
      }
    for (const l of this.legs) { const [rx, ry] = this.restPos(l, 0, 0); l.fx = rx; l.fy = ry; }
    this.sightRange = 280;
    this.blood = [28, 38, 22];
  }

  hip(l: Leg): [number, number] {
    const a = this.heading, s = this.s;
    const ax = Math.cos(a), ay = Math.sin(a), px = -ay, py = ax;
    return [this.x + ax * l.along * 6 * s + px * l.side * 4 * s, this.y + ay * l.along * 6 * s + py * l.side * 4 * s];
  }
  restPos(l: Leg, vx: number, vy: number): [number, number] {
    const a = this.heading, s = this.s;
    const ax = Math.cos(a), ay = Math.sin(a), px = -ay, py = ax;
    const fwd = l.along * 11 * s, side = l.side * 13 * s;
    return [this.x + ax * fwd + px * side + vx * 0.18, this.y + ay * fwd + py * side + vy * 0.18];
  }
  knee(l: Leg, hx: number, hy: number, fx: number, fy: number): [number, number] {
    const a = this.L * 0.55, b = this.L * 0.6;
    const dx = fx - hx, dy = fy - hy;
    const d = clamp(Math.hypot(dx, dy), 1, a + b - 0.01);
    const ang = Math.atan2(dy, dx);
    const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
    const k = Math.acos(cosA) * (l.side > 0 ? -1 : 1) * -1;
    return [hx + Math.cos(ang + k) * a, hy + Math.sin(ang + k) * a];
  }

  get legFactor() {
    let n = 0;
    for (const l of this.legs) if (l.attached) n++;
    return n / this.legs.length;
  }

  update(dt: number, g: Game) {
    this.baseUpdate(dt, g);
    if (this.dead) return;
    const b = this.body!;
    const p = g.player;
    const lf = this.legFactor;
    const speed = this.baseSpeed * (lf < 0.4 ? lf * 0.5 : lf) * (b.inWater ? 0.5 : 1);
    const dp = Math.hypot(p.x - this.x, p.y - this.y);
    const sees = this.canSeePlayer(g);
    if (this.frozen > 0) { this.brake(dt); this.animateLegs(dt, g); return; }
    if (sees && this.state !== 'attack' && this.state !== 'flee') {
      this.tx = p.x; this.ty = p.y;
      if (this.state === 'idle' || this.state === 'wander' || this.state === 'search') { this.state = 'hunt'; this.stateT = 0; audio.skitter(this.x, this.y); }
    }
    const fire = this.nearestFire(g, 125);
    if (this.stunned > 0) this.brake(dt);
    else switch (this.state) {
      case 'idle': case 'wander':
        this.wander(g, dt, speed);
        break;
      case 'hunt': {
        if (fire && !(this.courage > 1)) { this.state = 'wary'; this.stateT = 0; break; }
        const arrived = this.moveToward(g, this.tx, this.ty, speed, dt);
        if (sees && dp < 34 * this.s + 10 && this.attackCd <= 0) { this.state = 'attack'; this.stateT = 0; this.lungeT = 0; this.bitten = false; }
        else if (arrived && !sees) { this.state = 'search'; this.stateT = 0; }
        if (this.stateT > 20 && !sees) { this.state = 'idle'; this.stateT = 0; }
        break;
      }
      case 'search':
        this.heading += Math.sin(g.time * 3 + this.id) * dt * 3;
        this.steer(speed * 0.3, dt);
        if (this.stateT > 4) { this.state = 'idle'; this.stateT = 0; }
        break;
      case 'wary': {
        // circles at the edge of the light, hissing, waiting for it to die
        this.courage += dt * rand(0.02, 0.09);
        if (!fire) { this.state = 'hunt'; this.stateT = 0; break; }
        const away = Math.atan2(this.y - fire[1], this.x - fire[0]);
        const want = fire[2] < 105 ? away : away + Math.PI / 2 * (this.id % 2 ? 1 : -1);
        this.heading = turnToward(this.heading, want, 4 * dt);
        this.steer(fire[2] < 105 ? speed : speed * 0.45, dt);
        if (this.courage > 1) { this.state = 'hunt'; this.stateT = 0; }
        if (Math.random() < dt * 0.5) audio.skitter(this.x, this.y);
        break;
      }
      case 'flee': {
        const src = fire ?? [p.x, p.y, dp];
        this.heading = turnToward(this.heading, Math.atan2(this.y - src[1], this.x - src[0]), 6 * dt);
        this.steer(speed * 1.1, dt);
        if (this.stateT > 1.5) { this.state = fire ? 'wary' : 'hunt'; this.stateT = 0; }
        break;
      }
      case 'attack': {
        const want = Math.atan2(p.y - this.y, p.x - this.x);
        if (this.lungeT === 0) {
          // rear back
          this.heading = turnToward(this.heading, want, 8 * dt);
          this.steer(-20, dt);
          if (this.stateT > 0.38) {
            this.lungeT = 0.001;
            b.impulse(Math.cos(this.heading) * b.mass * 300, Math.sin(this.heading) * b.mass * 300);
            audio.skitter(this.x, this.y);
          }
        } else {
          this.lungeT += dt;
          if (!this.bitten && dp < b.r + 14) {
            this.bitten = true;
            const dx = (p.x - this.x) / (dp || 1), dy = (p.y - this.y) / (dp || 1);
            p.takeHit({ damage: 9 * this.s, kind: 'bite', x: p.x, y: p.y, dx, dy, force: 60, source: this }, g, { kind: 'body', index: 0 });
          }
          if (this.lungeT > 0.35) { this.state = 'hunt'; this.stateT = 0; this.attackCd = rand(0.6, 1.4); }
        }
        break;
      }
    }
    if (b.speed > 30 && Math.random() < dt * 1.5) audio.skitter(this.x, this.y);
    this.animateLegs(dt, g);
  }

  private animateLegs(dt: number, g: Game) {
    const b = this.body!;
    const stepDur = clamp(0.14 - b.speed * 0.0003, 0.06, 0.14);
    const n = this.legs.length / 2;
    for (let i = 0; i < this.legs.length; i++) {
      const l = this.legs[i];
      if (!l.attached) continue;
      if (l.t >= 0) {
        l.t += dt / stepDur;
        if (l.t >= 1) { l.t = -1; l.fx = l.ex; l.fy = l.ey; }
        continue;
      }
      const [rx, ry] = this.restPos(l, b.vx, b.vy);
      const d = Math.hypot(l.fx - rx, l.fy - ry);
      const idx = i % n;
      const groupA = (idx + (l.side > 0 ? 1 : 0)) % 2 === 0;
      const phaseOk = groupA === (Math.floor(g.time / stepDur) % 2 === 0);
      if (d > this.L * 0.55 || (d > this.L * 0.25 && phaseOk)) {
        // neighbours on same side must be planted
        const nb1 = this.legs[i - 1], nb2 = this.legs[i + 1];
        const busy = (nb1 && nb1.side === l.side && nb1.t >= 0) || (nb2 && nb2.side === l.side && nb2.t >= 0);
        if (!busy || d > this.L) {
          l.sx = l.fx; l.sy = l.fy; l.ex = rx; l.ey = ry; l.t = 0;
        }
      }
    }
  }

  footPos(l: Leg): [number, number, number] {
    if (l.t < 0) return [l.fx, l.fy, 0];
    const t = l.t;
    return [lerp(l.sx, l.ex, t), lerp(l.sy, l.ey, t), Math.sin(t * Math.PI)];
  }

  hitTestSegment(ax: number, ay: number, bx: number, by: number, thick: number): HitPart | null {
    let best = -1, bestD = Infinity;
    for (let i = 0; i < this.legs.length; i++) {
      const l = this.legs[i];
      if (!l.attached) continue;
      const [hx, hy] = this.hip(l);
      const [fx, fy] = this.footPos(l);
      const [kx, ky] = this.knee(l, hx, hy, fx, fy);
      for (const [px, py] of [[kx, ky], [(kx + fx) / 2, (ky + fy) / 2], [fx, fy]]) {
        const d = distToSegment2(px, py, ax, ay, bx, by);
        if (d < (2 + thick) ** 2 && d < bestD) { bestD = d; best = i; }
      }
    }
    const bodyHit = distToSegment2(this.x, this.y, ax, ay, bx, by) < (this.body!.r + thick) ** 2;
    if (best >= 0) return { kind: 'limb', index: best };
    return bodyHit ? { kind: 'body', index: 0 } : null;
  }

  takeHit(hit: Hit, g: Game, part: HitPart) {
    const b = this.body!;
    if (part.kind === 'limb' && (hit.kind === 'slash' || (hit.kind === 'pierce' && Math.random() < 0.25))) {
      const l = this.legs[part.index];
      if (l.attached) {
        l.attached = false;
        const [hx, hy] = this.hip(l);
        const [fx, fy] = this.footPos(l);
        g.add(new Debris((hx + fx) / 2, (hy + fy) / 2, 'leg', hit.dx * 120 + rand(-30, 30), hit.dy * 120 + rand(-30, 30), this.L * 1.1));
        audio.sever(this.x, this.y);
        this.hp -= hit.damage * 0.3;
        this.bleed(g, hit, 10);
        g.decalSplat(hx, hy, 5, this.blood);
      }
    } else {
      this.hp -= hit.damage * (part.kind === 'limb' ? 0.6 : 1) * (hit.kind === 'blunt' ? 1.1 : 1);
      this.bleed(g, hit);
      audio.hit(this.x, this.y, 'flesh', 0.8);
      g.decalSplat(this.x, this.y, 4, this.blood);
    }
    b.impulse(hit.dx * hit.force * b.mass * 0.03, hit.dy * hit.force * b.mass * 0.03);
    this.stunned = hit.kind === 'blunt' ? 0.5 : 0.15;
    if (hit.kind === 'fire' || (hit.source === g.player && g.player.hasFlame(g) && Math.random() < 0.5)) { this.state = 'flee'; this.stateT = 0; }
    else if (this.state !== 'attack') { this.state = 'hunt'; this.tx = g.player.x; this.ty = g.player.y; }
  }

  die(g: Game) {
    this.dead = true;
    audio.skitter(this.x, this.y);
    audio.hit(this.x, this.y, 'flesh', 1);
    const legs = this.legs.filter((l) => l.attached).map((l) => {
      const [hx, hy] = this.hip(l);
      return [hx, hy, l.side, l.along] as const;
    });
    const h = this.heading, x = this.x, y = this.y, s = this.s, blood = this.blood;
    g.decal((c) => {
      c.fillStyle = `rgba(${blood[0]},${blood[1]},${blood[2]},0.7)`;
      c.beginPath(); c.arc(x, y, 12 * s, 0, TAU); c.fill();
      c.fillStyle = '#080807';
      c.beginPath(); c.ellipse(x, y, 9 * s, 6 * s, h, 0, TAU); c.fill();
      c.strokeStyle = '#080807'; c.lineWidth = 1.6 * s; c.lineCap = 'round';
      for (const [hx, hy, side, along] of legs) {
        const a = h + side * (Math.PI / 2) + along * 0.5;
        c.beginPath(); c.moveTo(hx, hy);
        c.quadraticCurveTo(hx + Math.cos(a) * 9 * s, hy + Math.sin(a) * 9 * s, hx + Math.cos(a + side * 1.6) * 5 * s, hy + Math.sin(a + side * 1.6) * 5 * s);
        c.stroke();
      }
    });
    if (Math.random() < 0.25) g.dropItem(g.rollLoot(false), x, y, rand(-20, 20), rand(-20, 20));
  }

  draw(ctx: CanvasRenderingContext2D) {
    const s = this.s;
    ctx.strokeStyle = SIL;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const l of this.legs) {
      if (!l.attached) continue;
      const [hx, hy] = this.hip(l);
      const [fx, fy, lift] = this.footPos(l);
      const [kx, ky] = this.knee(l, hx, hy, fx, fy);
      ctx.lineWidth = 2.2 * s;
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(kx, ky); ctx.stroke();
      ctx.lineWidth = (1.5 + lift) * s;
      ctx.beginPath(); ctx.moveTo(kx, ky); ctx.lineTo(fx, fy); ctx.stroke();
    }
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.heading);
    const rear = this.state === 'attack' && this.lungeT === 0 ? -2 * s : 0;
    ctx.fillStyle = SIL;
    // abdomen
    ctx.beginPath(); ctx.ellipse(-8 * s + rear, 0, 8 * s, 6.2 * s, 0, 0, TAU); ctx.fill();
    // thorax
    ctx.beginPath(); ctx.ellipse(1 * s + rear, 0, 6 * s, 4.8 * s, 0, 0, TAU); ctx.fill();
    // mandibles
    ctx.strokeStyle = SIL; ctx.lineWidth = 1.4 * s;
    const open = this.state === 'attack' ? 0.6 : 0.25 + Math.sin(this.stateT * 9) * 0.08;
    ctx.beginPath();
    ctx.moveTo(6 * s + rear, -2 * s); ctx.lineTo(10 * s + rear, -2 * s - open * 4 * s);
    ctx.moveTo(6 * s + rear, 2 * s); ctx.lineTo(10 * s + rear, 2 * s + open * 4 * s);
    ctx.stroke();
    ctx.strokeStyle = '#1f2219'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.ellipse(-8 * s + rear, 0, 8 * s, 6.2 * s, 0, 0, TAU); ctx.stroke();
    ctx.restore();
  }

  drawEmissive(ctx: CanvasRenderingContext2D, g: Game) {
    const s = this.s;
    const a = this.heading;
    const rearing = this.state === 'attack' && this.lungeT === 0;
    const glow = this.state === 'hunt' || this.state === 'attack' || this.state === 'wary' ? 0.95 : 0.4;
    const blink = Math.sin(g.time * 0.7 + this.id * 3) > 0.97 ? 0 : 1;
    ctx.fillStyle = rearing ? 'rgba(255,90,60,1)' : `rgba(200,30,20,${glow * blink})`;
    const er = rearing ? 1.5 : 0.9;
    const ax = Math.cos(a), ay = Math.sin(a), px = -ay, py = ax;
    for (const [f, sd] of [[5.5, 1.4], [5.5, -1.4], [4.2, 2.6], [4.2, -2.6]]) {
      ctx.beginPath(); ctx.arc(this.x + ax * f * s + px * sd * s, this.y + ay * f * s + py * sd * s, er * s, 0, TAU); ctx.fill();
    }
  }
}

// ======================================================================= Worm
interface Seg { x: number; y: number; }

export class Worm extends Monster {
  baseSpeed = 55;
  segs: Seg[];
  spacing: number;
  wiggle = rand(0, 10);
  lungeT = 0;
  bitten = false;
  growlT = rand(2, 6);
  thick: number;
  constructor(x: number, y: number, depth: number, segs?: Seg[], hp?: number) {
    super();
    this.thick = clamp(0.9 + depth * 0.08, 0.9, 1.5);
    this.spacing = 6.5 * this.thick;
    const n = segs ? segs.length : Math.floor(rand(12, 18));
    this.segs = segs ?? Array.from({ length: n }, (_, i) => ({ x: x - i * this.spacing, y }));
    this.body = new Body(this.segs[0].x, this.segs[0].y, 'circle', 6.5 * this.thick, 60 * this.thick);
    this.body.drag = 0;
    this.body.owner = this;
    this.hp = this.maxHp = hp ?? 8 + n * 3;
    this.blood = [40, 18, 32];
    this.hearing = 1;
    this.sightRange = 0; // blind
    this.accel = 3;
  }

  segR(i: number) {
    const n = this.segs.length;
    const t = i / Math.max(1, n - 1);
    return (6.5 - t * 3.5) * this.thick * (i === 0 ? 0.95 : 1);
  }

  canSeePlayer(g: Game): boolean {
    // it cannot see. it feels you when you are close or when you are loud
    const p = g.player;
    return Math.hypot(p.x - this.x, p.y - this.y) < 50 && g.map.los(this.x, this.y, p.x, p.y);
  }

  update(dt: number, g: Game) {
    this.baseUpdate(dt, g);
    if (this.dead) return;
    const b = this.body!;
    const p = g.player;
    const dp = Math.hypot(p.x - this.x, p.y - this.y);
    const sees = this.canSeePlayer(g);
    if (sees) { this.tx = p.x; this.ty = p.y; if (this.state !== 'attack' && this.state !== 'hunt') { this.state = 'hunt'; this.stateT = 0; } }
    this.wiggle += dt * (2 + b.speed * 0.05);
    const speed = this.baseSpeed * (0.8 + 0.4 * Math.max(0, Math.sin(this.wiggle * 0.7))) * (b.inWater ? 1.3 : 1);
    this.growlT -= dt;
    if (this.growlT < 0) { this.growlT = rand(3, 8); audio.wormSound(this.x, this.y); }
    if (this.frozen > 0) this.brake(dt);
    else if (this.stunned > 0) this.brake(dt);
    else switch (this.state) {
      case 'idle': case 'wander': case 'wary': case 'flee':
        if (this.state === 'wary' || this.state === 'flee') this.state = 'idle';
        this.wander(g, dt, speed);
        break;
      case 'hunt': case 'search': {
        const arrived = this.moveToward(g, this.tx, this.ty, speed, dt);
        if (sees && dp < 34 && this.attackCd <= 0) { this.state = 'attack'; this.stateT = 0; this.lungeT = 0; this.bitten = false; }
        else if (arrived) { this.state = 'idle'; this.stateT = 0; }
        if (this.stateT > 15) { this.state = 'idle'; this.stateT = 0; }
        break;
      }
      case 'attack': {
        const want = Math.atan2(p.y - this.y, p.x - this.x);
        if (this.lungeT === 0) {
          this.heading = turnToward(this.heading, want, 6 * dt);
          this.steer(-25, dt);
          if (this.stateT > 0.45) {
            this.lungeT = 0.001;
            b.impulse(Math.cos(this.heading) * b.mass * 260, Math.sin(this.heading) * b.mass * 260);
            audio.wormSound(this.x, this.y);
          }
        } else {
          this.lungeT += dt;
          if (!this.bitten && dp < b.r + 13) {
            this.bitten = true;
            p.takeHit({ damage: 12 * this.thick, kind: 'bite', x: p.x, y: p.y, dx: Math.cos(this.heading), dy: Math.sin(this.heading), force: 90, source: this }, g, { kind: 'body', index: 0 });
          }
          if (this.lungeT > 0.4) { this.state = 'hunt'; this.stateT = 0; this.attackCd = rand(1, 2); }
        }
        break;
      }
    }
    // squirm: lateral oscillation
    const lat = Math.sin(this.wiggle * 2.2) * 0.9 * Math.min(1, b.speed / 30);
    this.heading += lat * dt;
    this.followChain(g);
  }

  private followChain(g: Game) {
    const b = this.body!;
    this.segs[0].x = b.x; this.segs[0].y = b.y;
    for (let i = 1; i < this.segs.length; i++) {
      const a = this.segs[i - 1], s = this.segs[i];
      const dx = s.x - a.x, dy = s.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      let nx = a.x + (dx / d) * this.spacing, ny = a.y + (dy / d) * this.spacing;
      if (g.map.solidAt(nx, ny)) { nx = s.x; ny = s.y; if (d > this.spacing * 1.6) { nx = a.x + (dx / d) * this.spacing * 1.5; ny = a.y + (dy / d) * this.spacing * 1.5; } }
      s.x = nx; s.y = ny;
    }
    // the body pushes you
    const p = g.player;
    for (let i = 2; i < this.segs.length; i += 2) {
      const s = this.segs[i];
      const r = this.segR(i) + 9;
      const dx = p.x - s.x, dy = p.y - s.y;
      const d = Math.hypot(dx, dy);
      if (d < r && d > 0.01) { p.body!.x += (dx / d) * (r - d) * 0.5; p.body!.y += (dy / d) * (r - d) * 0.5; }
    }
  }

  get radius() { return 6 * this.thick; }

  hitTestSegment(ax: number, ay: number, bx: number, by: number, thick: number): HitPart | null {
    let best = -1, bestD = Infinity;
    for (let i = 0; i < this.segs.length; i++) {
      const s = this.segs[i];
      const d = distToSegment2(s.x, s.y, ax, ay, bx, by);
      const r = this.segR(i) + thick;
      if (d < r * r && d < bestD) { bestD = d; best = i; }
    }
    return best >= 0 ? { kind: 'segment', index: best } : null;
  }

  takeHit(hit: Hit, g: Game, part: HitPart) {
    const b = this.body!;
    const i = part.index;
    this.bleed(g, { ...hit, x: this.segs[i]?.x ?? hit.x, y: this.segs[i]?.y ?? hit.y }, 10);
    audio.hit(hit.x, hit.y, 'flesh', 0.9);
    g.decalSplat(hit.x, hit.y, 5, this.blood);
    const n = this.segs.length;
    if (hit.kind === 'slash' && i >= 2 && i <= n - 2 && hit.damage >= 9) {
      // cut in two. the tail does not know it is meant to die
      const tail = this.segs.slice(i + 1);
      this.segs = this.segs.slice(0, i);
      audio.sever(hit.x, hit.y);
      const share = this.hp * (tail.length / n);
      this.hp -= share + hit.damage * 0.3;
      if (tail.length >= 4) {
        tail.reverse();
        const w = new Worm(tail[0].x, tail[0].y, 0, tail, Math.max(6, share));
        w.thick = this.thick;
        w.spacing = this.spacing;
        w.heading = Math.atan2(tail[0].y - tail[1].y, tail[0].x - tail[1].x);
        w.state = 'hunt'; w.tx = g.player.x; w.ty = g.player.y;
        g.add(w);
      } else {
        for (const s of tail) if (Math.random() < 0.6) g.add(new Debris(s.x, s.y, 'worm', rand(-50, 50), rand(-50, 50), 6));
      }
      if (this.segs.length < 4) this.hp = 0;
    } else {
      this.hp -= hit.damage * (i === 0 ? 1.3 : 1);
    }
    if (i < 3) b.impulse(hit.dx * hit.force * b.mass * 0.02, hit.dy * hit.force * b.mass * 0.02);
    this.stunned = hit.kind === 'blunt' ? 0.6 : 0.1;
    this.tx = g.player.x; this.ty = g.player.y;
    if (this.state !== 'attack') this.state = 'hunt';
  }

  die(g: Game) {
    this.dead = true;
    audio.wormSound(this.x, this.y);
    for (let i = 0; i < this.segs.length; i += 3) {
      const s = this.segs[i];
      if (Math.random() < 0.5) g.add(new Debris(s.x, s.y, 'worm', rand(-40, 40), rand(-40, 40), 6));
      g.decalSplat(s.x, s.y, 6, this.blood);
    }
  }

  onFall(g: Game) {
    super.onFall(g);
  }

  draw(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = SIL;
    for (let i = this.segs.length - 1; i >= 0; i--) {
      const s = this.segs[i];
      ctx.beginPath(); ctx.arc(s.x, s.y, this.segR(i), 0, TAU); ctx.fill();
    }
    // ring creases
    ctx.strokeStyle = '#1e1a1d';
    ctx.lineWidth = 0.8;
    for (let i = 1; i < this.segs.length; i += 1) {
      const s = this.segs[i], a = this.segs[i - 1];
      const ang = Math.atan2(s.y - a.y, s.x - a.x) + Math.PI / 2;
      const r = this.segR(i) * 0.9;
      ctx.beginPath();
      ctx.moveTo(s.x + Math.cos(ang) * r, s.y + Math.sin(ang) * r);
      ctx.lineTo(s.x - Math.cos(ang) * r, s.y - Math.sin(ang) * r);
      ctx.stroke();
    }
    // mouth
    const h = this.segs[0];
    const open = this.state === 'attack' ? 0.9 : 0.3;
    ctx.fillStyle = '#2a1520';
    ctx.beginPath(); ctx.arc(h.x + Math.cos(this.heading) * 3, h.y + Math.sin(this.heading) * 3, 2.8 * open * this.thick, 0, TAU); ctx.fill();
  }
}

// ======================================================================= Hollow
export class Hollow extends Monster {
  baseSpeed = 38;
  arms = [true, true];
  swingT = -1;
  swingArm = 0;
  gait = rand(0, 10);
  moanT = rand(3, 8);
  hitDone = false;
  constructor(x: number, y: number, depth: number) {
    super();
    this.body = new Body(x, y, 'circle', 9, 90);
    this.body.drag = 0;
    this.body.owner = this;
    this.hp = this.maxHp = 40 + depth * 8;
    this.blood = [24, 22, 20];
    this.sightRange = 200;
    this.accel = 2.5;
    this.hearing = 0.6;
  }

  /** It goes toward light. Any light that moves. */
  seekLight(g: Game): [number, number] | null {
    let best: [number, number] | null = null, bd = 420;
    const p = g.player;
    const pl = p.light!;
    if (pl.radius > 60) {
      const d = Math.hypot(p.x - this.x, p.y - this.y);
      if (d < bd && g.map.los(this.x, this.y, p.x, p.y)) { bd = d * 1.15; best = [p.x, p.y]; }
    }
    for (const e of g.burning) {
      if (e.layer === 0 && e.radius < 6) continue;
      const d = Math.hypot(e.x - this.x, e.y - this.y);
      if (d < bd && g.map.los(this.x, this.y, e.x, e.y)) { bd = d; best = [e.x, e.y]; }
    }
    return best;
  }

  armPos(i: number): [number, number, number, number, number, number] {
    const s = i === 0 ? -1 : 1;
    const a = this.heading;
    const sx = this.x + Math.cos(a + (s * Math.PI) / 2) * 7, sy = this.y + Math.sin(a + (s * Math.PI) / 2) * 7;
    let reach = a + s * 0.35 + Math.sin(this.gait * 2 + i * Math.PI) * 0.15;
    if (this.swingT >= 0 && this.swingArm === i) {
      const t = this.swingT;
      reach = t < 0.6 ? a + s * (0.35 + t * 2.5) : a + s * (1.85 - (t - 0.6) * 6);
    }
    const ex = sx + Math.cos(reach) * 13, ey = sy + Math.sin(reach) * 13;
    const hx = ex + Math.cos(reach - s * 0.4) * 12, hy = ey + Math.sin(reach - s * 0.4) * 12;
    return [sx, sy, ex, ey, hx, hy];
  }

  update(dt: number, g: Game) {
    this.baseUpdate(dt, g);
    if (this.dead) return;
    const p = g.player;
    const dp = Math.hypot(p.x - this.x, p.y - this.y);
    this.gait += dt * (1 + this.body!.speed * 0.06);
    this.moanT -= dt;
    if (this.moanT < 0) { this.moanT = rand(5, 12); audio.moan(this.x, this.y); }
    const lurch = 0.4 + 0.6 * Math.abs(Math.sin(this.gait * 1.5));
    const speed = this.baseSpeed * lurch * (this.body!.inWater ? 0.6 : 1);
    const light = this.seekLight(g);
    if (this.frozen > 0 || this.stunned > 0) { this.brake(dt); return; }
    if (this.swingT >= 0) {
      this.swingT += dt / 0.9;
      this.brake(dt);
      this.heading = turnToward(this.heading, Math.atan2(p.y - this.y, p.x - this.x), 2 * dt);
      if (this.swingT > 0.62 && !this.hitDone) {
        this.hitDone = true;
        const [, , , , hx, hy] = this.armPos(this.swingArm);
        if (Math.hypot(hx - p.x, hy - p.y) < 18 || dp < 24) {
          const armed = this.arms[this.swingArm];
          p.takeHit({ damage: armed ? 15 : 4, kind: 'blunt', x: p.x, y: p.y, dx: Math.cos(this.heading), dy: Math.sin(this.heading), force: armed ? 120 : 50, source: this }, g, { kind: 'body', index: 0 });
        }
      }
      if (this.swingT >= 1) { this.swingT = -1; this.attackCd = rand(0.8, 1.6); }
      return;
    }
    if (light) {
      this.tx = light[0]; this.ty = light[1];
      if (this.state !== 'hunt') { this.state = 'hunt'; this.stateT = 0; }
    } else if (this.canSeePlayer(g)) { this.tx = p.x; this.ty = p.y; this.state = 'hunt'; }
    if (this.state === 'hunt') {
      // it knows how doors work. it remembers that much
      for (const e of g.entities) if (e instanceof Door && !e.open && Math.hypot(e.x - this.x, e.y - this.y) < 26) e.setOpen(g, true);
      const arrived = this.moveToward(g, this.tx, this.ty, speed, dt);
      if (dp < 30 && this.attackCd <= 0) {
        this.swingT = 0; this.hitDone = false;
        this.swingArm = this.arms[0] && this.arms[1] ? (Math.random() < 0.5 ? 0 : 1) : this.arms[0] ? 0 : 1;
      } else if (arrived && !light) { this.state = 'idle'; this.stateT = 0; }
      // drawn to a light that is not you: it stands there, swaying
      if (arrived && light && dp > 60) this.brake(dt);
    } else this.wander(g, dt, speed);
  }

  hitTestSegment(ax: number, ay: number, bx: number, by: number, thick: number): HitPart | null {
    for (let i = 0; i < 2; i++) {
      if (!this.arms[i]) continue;
      const [, , ex, ey, hx, hy] = this.armPos(i);
      for (const [px, py] of [[ex, ey], [(ex + hx) / 2, (ey + hy) / 2]]) {
        if (distToSegment2(px, py, ax, ay, bx, by) < (2.5 + thick) ** 2) return { kind: 'limb', index: i };
      }
    }
    return distToSegment2(this.x, this.y, ax, ay, bx, by) < (9 + thick) ** 2 ? { kind: 'body', index: 0 } : null;
  }

  takeHit(hit: Hit, g: Game, part: HitPart) {
    const b = this.body!;
    if (part.kind === 'limb' && hit.kind === 'slash' && this.arms[part.index] && hit.damage >= 11) {
      this.arms[part.index] = false;
      const [sx, sy, , , hx, hy] = this.armPos(part.index);
      g.add(new Debris((sx + hx) / 2, (sy + hy) / 2, 'arm', hit.dx * 110, hit.dy * 110, 24));
      audio.sever(this.x, this.y);
      audio.moan(this.x, this.y);
      this.hp -= hit.damage * 0.4;
      g.decalSplat(sx, sy, 5, this.blood);
    } else {
      this.hp -= hit.damage * (part.kind === 'limb' ? 0.5 : 1);
      audio.hit(this.x, this.y, 'flesh', 0.8);
    }
    this.bleed(g, hit, 6);
    b.impulse(hit.dx * hit.force * b.mass * 0.015, hit.dy * hit.force * b.mass * 0.015);
    this.stunned = hit.kind === 'blunt' ? 0.7 : 0.1;
    if (this.swingT >= 0 && hit.kind === 'blunt') this.swingT = -1;
    this.state = 'hunt'; this.tx = g.player.x; this.ty = g.player.y;
  }

  die(g: Game) {
    this.dead = true;
    audio.moan(this.x, this.y);
    const x = this.x, y = this.y, h = this.heading;
    g.decal((c) => {
      c.fillStyle = '#090908';
      c.beginPath(); c.ellipse(x, y, 11, 6, h + 0.3, 0, TAU); c.fill();
      c.beginPath(); c.arc(x + Math.cos(h) * 10, y + Math.sin(h) * 10, 4.5, 0, TAU); c.fill();
    });
    if (Math.random() < 0.5) g.dropItem(g.rollLoot(Math.random() < 0.3), x, y, rand(-20, 20), rand(-20, 20));
  }

  draw(ctx: CanvasRenderingContext2D) {
    ctx.strokeStyle = SIL;
    ctx.lineCap = 'round';
    for (let i = 0; i < 2; i++) {
      if (!this.arms[i]) {
        const [sx, sy] = this.armPos(i);
        ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(this.heading) * 3, sy + Math.sin(this.heading) * 3); ctx.stroke();
        continue;
      }
      const [sx, sy, ex, ey, hx, hy] = this.armPos(i);
      ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy); ctx.stroke();
      // fingers
      ctx.lineWidth = 1;
      const fa = Math.atan2(hy - ey, hx - ex);
      ctx.beginPath();
      for (const o of [-0.5, 0, 0.5]) { ctx.moveTo(hx, hy); ctx.lineTo(hx + Math.cos(fa + o) * 5, hy + Math.sin(fa + o) * 5); }
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.heading + Math.sin(this.gait * 1.5) * 0.08);
    ctx.fillStyle = SIL;
    ctx.beginPath(); ctx.ellipse(-1, 0, 6, 10, 0, 0, TAU); ctx.fill();
    // head hangs forward, too far forward
    ctx.beginPath(); ctx.arc(6, 0, 4.4, 0, TAU); ctx.fill();
    ctx.restore();
  }

  drawEmissive(ctx: CanvasRenderingContext2D, g: Game) {
    const hx = this.x + Math.cos(this.heading) * 7, hy = this.y + Math.sin(this.heading) * 7;
    const a = 0.12 + 0.06 * Math.sin(g.time * 1.3 + this.id);
    ctx.strokeStyle = `rgba(210,215,230,${a})`;
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(hx, hy, 2.2, 0, TAU); ctx.stroke();
  }
}

// ======================================================================= Gloam
/** It is made of the dark between lights. Light unmakes it. It moves only where nothing shines. */
export class Gloam extends Monster {
  baseSpeed = 125;
  lit = false;
  wisp = rand(0, 10);
  touchCd = 0;
  constructor(x: number, y: number, depth: number) {
    super();
    this.body = new Body(x, y, 'circle', 8, 20);
    this.body.drag = 0;
    this.body.owner = this;
    this.hp = this.maxHp = 26 + depth * 4;
    this.blood = [12, 12, 16];
    this.accel = 5;
    this.hearing = 1;
  }
  canSeePlayer(g: Game): boolean {
    const p = g.player;
    return Math.hypot(p.x - this.x, p.y - this.y) < 420;
  }
  update(dt: number, g: Game) {
    this.baseUpdate(dt, g);
    if (this.dead) return;
    const p = g.player;
    this.wisp += dt;
    this.touchCd -= dt;
    this.lit = g.lightAt(this.x, this.y, 0.3);
    if (this.lit) {
      // it cannot move while seen by light, and it comes apart
      this.brake(dt * 3);
      this.hp -= dt * 7;
      if (Math.random() < 0.5) g.particles.spawn('smoke', this.x + rand(-5, 5), this.y + rand(-5, 5), rand(-8, 8), rand(-8, 8), rand(0.8, 1.6), rand(2, 4), [8, 8, 10], false, 1, 8);
      return;
    }
    if (this.frozen > 0 || this.stunned > 0) { this.brake(dt); return; }
    if (this.canSeePlayer(g)) {
      this.moveToward(g, p.x, p.y, this.baseSpeed, dt);
      const d = Math.hypot(p.x - this.x, p.y - this.y);
      if (d < 20 && this.touchCd <= 0) {
        this.touchCd = 0.9;
        p.takeHit({ damage: 7, kind: 'bite', x: p.x, y: p.y, dx: (p.x - this.x) / (d || 1), dy: (p.y - this.y) / (d || 1), force: 20, source: this }, g);
        // it drinks the flame
        const l = g.profile.equip.light;
        if (l && l.fuel !== undefined) l.fuel = Math.max(0, l.fuel - 10);
        audio.breath(1);
      }
    } else this.wander(g, dt, this.baseSpeed);
  }
  takeHit(hit: Hit, g: Game) {
    this.hp -= hit.damage * (hit.kind === 'fire' ? 2.5 : 0.6);
    this.body!.impulse(hit.dx * hit.force * this.body!.mass * 0.04, hit.dy * hit.force * this.body!.mass * 0.04);
    g.particles.burst('smoke', hit.x, hit.y, 6, 30, 1.2, 3, [8, 8, 10]);
    audio.noiseShuffle(this.x, this.y);
  }
  die(g: Game) {
    this.dead = true;
    audio.groan();
    g.particles.burst('smoke', this.x, this.y, 20, 40, 2, 4, [10, 10, 12]);
    g.dropItem(makeItem('gloam_dust'), this.x, this.y, 0, 0);
  }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = 'rgba(4,4,6,0.85)';
    for (let i = 0; i < 6; i++) {
      const a = this.wisp * (0.8 + i * 0.2) + i;
      ctx.beginPath();
      ctx.arc(this.x + Math.cos(a) * 3.5, this.y + Math.sin(a * 1.3) * 3.5, 5 + Math.sin(a * 2) * 1.5, 0, TAU);
      ctx.fill();
    }
  }
  drawEmissive(ctx: CanvasRenderingContext2D) {
    if (this.lit) return;
    const a = Math.atan2(this.body!.vy, this.body!.vx);
    ctx.fillStyle = 'rgba(235,235,255,0.85)';
    for (const sd of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(this.x + Math.cos(a) * 3 + Math.cos(a + Math.PI / 2) * sd * 2.4, this.y + Math.sin(a) * 3 + Math.sin(a + Math.PI / 2) * sd * 2.4, 0.9, 0, TAU);
      ctx.fill();
    }
  }
}

export function spawnMonster(kind: string, x: number, y: number, depth: number): Monster {
  if (kind === 'gloam') return new Gloam(x, y, depth);
  if (kind === 'worm') return new Worm(x, y, depth);
  if (kind === 'hollow') return new Hollow(x, y, depth);
  return new Crawler(x, y, depth);
}

export const _unused = angleDiff;
