import { Body } from '../core/physics';
import { Entity, Hit, HitPart } from './entity';
import type { Game } from '../game/game';
import { ITEMS, WeaponStats, makeItem } from '../game/items';
import { carriedWeight, hasArtifact, countItem, removeItem } from '../game/profile';
import { audio } from '../core/audio';
import { TAU, clamp, turnToward, rand, angleDiff, flicker } from '../core/math';
import { makeLight } from '../render/lighting';
import { ItemDrop, Projectile, SIL, drawFlame } from './props';
import { T } from '../world/tilemap';

type Phase = 'idle' | 'windup' | 'swing' | 'recover';

const FISTS: WeaponStats = { kind: 'blunt', reach: 16, arc: 1.0, damage: 4, windup: 0.15, swing: 0.1, recover: 0.25, stamina: 10, force: 140, shape: 'cudgel' };

export class Player extends Entity {
  isCreature = true;
  layer = 2;
  facing = 0;
  stamina = 100;
  maxStamina = 100;
  staminaDelay = 0;
  phase: Phase = 'idle';
  phaseT = 0;
  swingDir = 1;
  swingAngle = 0;
  thrust = 0;
  hitSet = new Set<number>();
  stepAcc = 0;
  hurtFlash = 0;
  invuln = 0;
  breathT = 0;
  heartT = 0;
  shoveCd = 0;
  dodgeT = 0;
  dodgeCd = 0;
  charge = 0;
  power = 1;
  /** recent weapon lines for the swing smear: ax,ay,bx,by,age */
  trail: number[][] = [];
  lean = 0;
  sprinting = false;
  creeping = false;
  noiseLevel = 0;
  bob = 0;
  frozen = 0;
  /** 0..1 while falling into the dark */
  fallT = 0;
  constructor(x: number, y: number, g: Game) {
    super();
    this.body = new Body(x, y, 'circle', 9, 70);
    this.body.drag = 0;
    this.body.restitution = 0;
    this.body.owner = this;
    this.hp = this.maxHp = 100;
    this.light = makeLight(x, y, 230, [1, 0.62, 0.3], 1, 0.45);
    void g;
  }

  weaponStats(g: Game): WeaponStats {
    const w = g.profile.equip.weapon;
    return w ? ITEMS[w.id].weapon! : FISTS;
  }

  /** world position of the off-hand (where the light is held) */
  handPos(): [number, number] {
    const a = this.facing;
    return [this.x + Math.cos(a) * 5 + Math.cos(a - Math.PI / 2) * 9, this.y + Math.sin(a) * 5 + Math.sin(a - Math.PI / 2) * 9];
  }

  weaponLine(g: Game): [number, number, number, number] {
    const w = this.weaponStats(g);
    const a = this.swingAngle;
    const hx = this.x + Math.cos(this.facing + Math.PI / 2) * 6, hy = this.y + Math.sin(this.facing + Math.PI / 2) * 6;
    if (w.kind === 'pierce' || w.kind === 'ranged') {
      const base = 6 + this.thrust * w.reach * 0.55;
      const len = w.kind === 'ranged' ? 16 : w.reach * 0.75;
      return [hx + Math.cos(a) * base * 0.3, hy + Math.sin(a) * base * 0.3, hx + Math.cos(a) * (base + len * 0.6), hy + Math.sin(a) * (base + len * 0.6)];
    }
    return [hx + Math.cos(a) * 6, hy + Math.sin(a) * 6, hx + Math.cos(a) * (w.reach + 6), hy + Math.sin(a) * (w.reach + 6)];
  }

  update(dt: number, g: Game) {
    const b = this.body!;
    const inp = g.input;
    const prof = g.profile;
    if (this.fallT > 0) return;
    this.invuln = Math.max(0, this.invuln - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2);
    this.shoveCd = Math.max(0, this.shoveCd - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.frozen = Math.max(0, this.frozen - dt);

    const armor = prof.equip.armor ? ITEMS[prof.equip.armor.id].armor! : null;
    const weight = carriedWeight(prof);
    const burden = clamp(1 - (armor?.slow ?? 0) - Math.max(0, weight - 18) * 0.012, 0.45, 1);

    // ---- movement
    let mx = 0, my = 0;
    const control = !inp.uiCapture && !g.cutscene;
    if (control) {
      if (inp.isDown('w') || inp.isDown('arrowup')) my -= 1;
      if (inp.isDown('s') || inp.isDown('arrowdown')) my += 1;
      if (inp.isDown('a') || inp.isDown('arrowleft')) mx -= 1;
      if (inp.isDown('d') || inp.isDown('arrowright')) mx += 1;
    }
    const ml = Math.hypot(mx, my);
    if (ml > 0) { mx /= ml; my /= ml; }
    this.creeping = control && (inp.isDown('control') || inp.isDown('c'));
    const wantSprint = control && inp.isDown('shift') && ml > 0 && !this.creeping;
    this.sprinting = wantSprint && this.stamina > 2;
    let speed = this.creeping ? 34 : this.sprinting ? 118 : 72;
    speed *= burden;
    if (this.phase !== 'idle') speed *= 0.45;
    if (b.inWater) speed *= 0.6;
    if (this.hp < this.maxHp * 0.25) speed *= 0.85;
    if (this.dodgeT > 0) {
      // committed: the body carries itself until it lands
      this.dodgeT -= dt;
      const k = Math.exp(-3.5 * dt);
      b.vx *= k; b.vy *= k;
      if (this.dodgeT <= 0) g.particles.burst('dust', this.x, this.y, 5, 25, 0.8, 2.2, [70, 65, 58]);
    } else {
      const accel = 1 - Math.exp(-(ml > 0 ? 5.5 : 7) * dt);
      b.vx += (mx * speed - b.vx) * accel;
      b.vy += (my * speed - b.vy) * accel;
    }
    // lean into motion
    const side = -Math.sin(this.facing) * b.vx + Math.cos(this.facing) * b.vy;
    this.lean += (clamp(side / 120, -1, 1) - this.lean) * (1 - Math.exp(-8 * dt));

    // ---- facing: heavy, follows the cursor
    const [wx, wy] = g.screenToWorld(inp.mouseX, inp.mouseY);
    const want = Math.atan2(wy - this.y, wx - this.x);
    const turnRate = this.phase === 'swing' ? 0.8 : this.phase === 'windup' ? 3 : 9;
    if (control) this.facing = turnToward(this.facing, want, turnRate * dt);

    // ---- stamina
    if (this.sprinting) { this.stamina -= 16 * dt; this.staminaDelay = 0.8; }
    this.staminaDelay -= dt;
    if (this.staminaDelay <= 0 && this.phase === 'idle') this.stamina = Math.min(this.maxStamina, this.stamina + 24 * dt);
    if (this.stamina < 0) this.stamina = 0;

    // ---- noise
    const sp = b.speed;
    this.noiseLevel = this.creeping ? 0 : sp > 100 ? 240 : sp > 20 ? 90 : 0;
    if (hasArtifact(prof, 'quiet')) this.noiseLevel *= 0.45;
    if (this.noiseLevel > 0 && Math.random() < dt * 3) g.noise(this.x, this.y, this.noiseLevel);

    // ---- footsteps
    this.stepAcc += sp * dt;
    this.bob += sp * dt * 0.25;
    const stride = this.sprinting ? 30 : 24;
    if (this.stepAcc > stride) {
      this.stepAcc = 0;
      const tile = g.map.tileAt(this.x, this.y);
      audio.step(this.x, this.y, (this.creeping ? 0.3 : this.sprinting ? 1.3 : 0.8) * (armor?.shape === 'plate' ? 1.4 : 1), tile === T.Water);
      if (tile === T.Water) g.particles.burst('drip', this.x, this.y, 3, 30, 0.4, 1.5, [60, 70, 80]);
      else if (this.sprinting) g.particles.burst('dust', this.x, this.y, 2, 15, 0.8, 2, [70, 65, 58]);
    }

    // ---- light & fuel
    this.updateLight(dt, g);

    // ---- breathing & heart: the body tells you
    this.breathT -= dt;
    const exhaustion = 1 - this.stamina / this.maxStamina;
    if (this.breathT <= 0 && exhaustion > 0.5) { this.breathT = 1.4 - exhaustion * 0.6; audio.breath(exhaustion); }
    const hurt = 1 - this.hp / this.maxHp;
    this.heartT -= dt;
    if (this.heartT <= 0 && hurt > 0.5) { this.heartT = 1.3 - hurt * 0.6; audio.heart((hurt - 0.4) * 1.6); }

    // ---- artifacts
    if (hasArtifact(prof, 'regen') && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + 0.5 * dt);

    // ---- actions
    this.updateAttack(dt, g);
    if (!control) return;
    if (inp.mousePressed(0) && this.phase === 'idle' && this.frozen <= 0) this.beginAttack(g);
    if (inp.mousePressed(2)) this.throwLight(g);
    if (inp.pressed('f')) this.throwFlask(g);
    if (inp.pressed(' ')) { if (ml > 0) this.dodge(g, mx, my); else this.shove(g); }
    if (inp.pressed('q')) g.useItemById('bandage');
  }

  private updateLight(dt: number, g: Game) {
    const prof = g.profile;
    const L = this.light!;
    const it = prof.equip.light;
    const [hx, hy] = this.handPos();
    L.x = hx; L.y = hy;
    if (it && (it.fuel ?? 0) > 0) {
      const d = ITEMS[it.id].light!;
      const rate = hasArtifact(prof, 'fuel') ? 0.55 : 1;
      if (g.scene === 'abyss') it.fuel = (it.fuel ?? 0) - dt * rate;
      if (this.body!.inWater && d.shape === 'torch' && g.map.tileAt(hx, hy) === T.Water && Math.random() < dt * 0.1) it.fuel = 0;
      const f = it.fuel ?? 0;
      const dying = clamp(f / 25, 0, 1);
      L.enabled = true;
      L.radius = d.radius * (0.45 + 0.55 * dying) * (hasArtifact(prof, 'moth') ? 1.25 : 1);
      L.r = d.color[0]; L.g = d.color[1]; L.b = d.color[2];
      L.intensity = 0.95 * (0.6 + 0.4 * dying);
      L.flicker = d.shape === 'torch' ? 0.45 + (1 - dying) * 0.5 : 0.12 + (1 - dying) * 0.6;
      if (d.shape === 'torch' && Math.random() < 0.5) g.particles.spawn('ember', hx + rand(-2, 2), hy + rand(-2, 2), rand(-6, 6) + this.body!.vx * 0.3, rand(-6, 6) + this.body!.vy * 0.3, rand(0.3, 0.9), 1.1, [255, rand(120, 190), 60], true, 1, 18);
      if (d.shape === 'torch') audio.loop('ptorch', 'fire', hx, hy, 0.05);
      if (f <= 0) {
        // spent. it falls dark without ceremony
        audio.stopLoop('ptorch');
        g.particles.burst('smoke', hx, hy, 6, 10, 2, 3, [40, 40, 40]);
        if (d.shape === 'torch') prof.equip.light = null;
      }
    } else {
      // no light: only the faintest sense of your own body
      audio.stopLoop('ptorch');
      L.enabled = true;
      L.radius = 46;
      L.intensity = 0.16;
      L.flicker = 0;
      L.r = 0.55; L.g = 0.6; L.b = 0.75;
      L.x = this.x; L.y = this.y;
    }
  }

  hasFlame(g: Game): boolean {
    const it = g.profile.equip.light;
    return !!it && (it.fuel ?? 0) > 0 && ITEMS[it.id].light!.shape === 'torch';
  }

  private beginAttack(g: Game) {
    const w = this.weaponStats(g);
    if (this.stamina < 4) { audio.breath(1); return; }
    if (w.kind === 'ranged' && countItem(g.profile, 'bolts') <= 0) { audio.hit(this.x, this.y, 'metal', 0.2); return; }
    this.phase = 'windup';
    this.phaseT = 0;
    this.hitSet.clear();
    this.swingDir = -this.swingDir;
    this.charge = 0;
    this.power = 1;
    this.stamina -= w.stamina;
    this.staminaDelay = 0.9;
  }

  private updateAttack(dt: number, g: Game) {
    const w = this.weaponStats(g);
    const exhausted = this.stamina <= 0 ? 1.5 : 1;
    this.phaseT += dt;
    for (const tr of this.trail) tr[4] += dt;
    this.trail = this.trail.filter((tr) => tr[4] < 0.18);
    const half = w.arc / 2;
    if (this.phase === 'idle') {
      this.swingAngle = this.facing + (w.kind === 'pierce' || w.kind === 'ranged' ? 0 : 0.9 * this.swingDir);
      this.thrust = 0;
      return;
    }
    if (this.phase === 'windup') {
      const t = clamp(this.phaseT / (w.windup * exhausted), 0, 1);
      if (w.kind === 'pierce') { this.thrust = -0.3 * t; this.swingAngle = this.facing; }
      else if (w.kind === 'ranged') { this.thrust = 0; this.swingAngle = this.facing; }
      else this.swingAngle = this.facing - this.swingDir * (half + 0.4 * t);
      // holding the blow gathers weight behind it
      const holding = g.input.mouseDown[0] && !g.input.uiCapture && w.kind !== 'ranged' && this.stamina > 0;
      if (t >= 1 && holding && this.charge < 1) {
        const before = this.charge;
        this.charge = Math.min(1, this.charge + dt / 0.85);
        if (before < 1 && this.charge >= 1) audio.hit(this.x, this.y, 'metal', 0.15);
        const tremble = Math.sin(g.time * 70) * 0.025 * this.charge;
        if (w.kind === 'pierce') this.thrust = -0.3 - 0.25 * this.charge;
        else this.swingAngle = this.facing - this.swingDir * (half + 0.4 + 0.35 * this.charge) + tremble;
        this.staminaDelay = 0.9;
      } else if (t >= 1) {
        this.power = 1 + this.charge * 0.85;
        this.stamina -= this.charge * w.stamina * 0.6;
        this.phase = 'swing';
        this.phaseT = 0;
        audio.swing(this.x, this.y, (w.force / 300) * this.power);
        g.noise(this.x, this.y, 110);
        // commit your weight to it
        this.body!.impulse(Math.cos(this.facing) * w.force * 0.6 * this.power, Math.sin(this.facing) * w.force * 0.6 * this.power);
        if (this.charge > 0.5) g.shake(2 * this.charge);
        if (w.kind === 'ranged') this.fireBolt(g, w);
      }
    } else if (this.phase === 'swing') {
      const t = clamp(this.phaseT / w.swing, 0, 1);
      if (w.kind === 'pierce') { this.thrust = -0.3 + 1.3 * t; this.swingAngle = this.facing; }
      else if (w.kind === 'ranged') { this.thrust = 0; }
      else this.swingAngle = this.facing - this.swingDir * half + this.swingDir * w.arc * t;
      if (w.kind !== 'ranged') { this.sweep(g, w); this.trail.push([...this.weaponLine(g), 0]); }
      if (t >= 1) { this.phase = 'recover'; this.phaseT = 0; }
    } else if (this.phase === 'recover') {
      const t = clamp(this.phaseT / (w.recover * exhausted), 0, 1);
      if (w.kind === 'pierce') this.thrust = 1 - t;
      if (t >= 1) this.phase = 'idle';
    }
  }

  private sweep(g: Game, w: WeaponStats) {
    const [ax, ay, bx, by] = this.weaponLine(g);
    for (const e of g.entities) {
      if (e === this || e.dead || !e.takeHit || this.hitSet.has(e.id)) continue;
      if (Math.abs(e.x - this.x) > 90 || Math.abs(e.y - this.y) > 90) continue;
      const part: HitPart | null = e.hitTestSegment(ax, ay, bx, by, 3);
      if (!part) continue;
      // swings don't pass through walls
      if (!g.map.los(this.x, this.y, e.x, e.y)) continue;
      this.hitSet.add(e.id);
      let dx = e.x - this.x, dy = e.y - this.y;
      const dl = Math.hypot(dx, dy) || 1;
      dx /= dl; dy /= dl;
      const tipX = (ax + bx * 2) / 3, tipY = (ay + by * 2) / 3;
      const dmg = w.damage * this.power * rand(0.85, 1.15) * (this.stamina <= 0 ? 0.6 : 1);
      e.takeHit({ damage: dmg, kind: w.kind, x: tipX, y: tipY, dx, dy, force: w.force * this.power, source: this }, g, part);
      e.flashT = 0.09;
      if (this.power > 1.4 && 'stunned' in e) (e as unknown as { stunned: number }).stunned += (this.power - 1) * 0.7;
      if (e.isCreature) { g.hitstop(0.05 + (this.power - 1) * 0.08); g.shake((w.force / 120) * this.power); }
      g.particles.burst('spark', tipX, tipY, w.kind === 'blunt' ? 3 : 5, 120, 0.25, 1.2, [255, 230, 190], true, dx, dy, 1.2);
      // a blunt weapon stops on what it hits
      if (w.kind === 'blunt' && e.isCreature) { this.phase = 'recover'; this.phaseT = 0; }
    }
  }

  private fireBolt(g: Game, w: WeaponStats) {
    if (!removeItem(g.profile, 'bolts', 1)) return;
    const a = this.facing + rand(-0.03, 0.03);
    const [, , bx, by] = this.weaponLine(g);
    g.add(new Projectile(bx, by, Math.cos(a) * 640, Math.sin(a) * 640, 'bolt', w.damage, this));
    audio.hit(this.x, this.y, 'metal', 0.6);
    g.shake(1.5);
  }

  throwLight(g: Game) {
    const it = g.profile.equip.light;
    if (!it || (it.fuel ?? 0) <= 0) return;
    g.profile.equip.light = null;
    audio.stopLoop('ptorch');
    const [hx, hy] = this.handPos();
    const a = this.facing;
    const drop = new ItemDrop(hx, hy, it, Math.cos(a) * 280 + this.body!.vx, Math.sin(a) * 280 + this.body!.vy, true);
    drop.body!.av = rand(-14, 14);
    g.add(drop);
    audio.swing(this.x, this.y, 0.4);
  }

  throwFlask(g: Game) {
    if (!removeItem(g.profile, 'oil', 1)) return;
    const [wx, wy] = g.screenToWorld(g.input.mouseX, g.input.mouseY);
    const d = clamp(Math.hypot(wx - this.x, wy - this.y), 30, 240);
    const a = this.facing;
    const t = 0.69; // time of flight for vz=110, gravity=320
    g.add(new Projectile(this.x + Math.cos(a) * 10, this.y + Math.sin(a) * 10, (Math.cos(a) * d) / t, (Math.sin(a) * d) / t, 'flask', 0, this));
    audio.swing(this.x, this.y, 0.3);
  }

  dodge(g: Game, mx: number, my: number) {
    if (this.dodgeCd > 0 || this.dodgeT > 0 || this.stamina < 14 || this.frozen > 0) return;
    const armor = g.profile.equip.armor ? ITEMS[g.profile.equip.armor.id].armor! : null;
    const heavy = 1 - (armor?.slow ?? 0) * 1.6;
    const cost = hasArtifact(g.profile, 'nimble') ? 9 : 18;
    this.stamina -= cost;
    this.staminaDelay = 0.8;
    this.dodgeT = 0.32;
    this.dodgeCd = 0.55;
    this.invuln = Math.max(this.invuln, 0.24 * heavy);
    if (this.phase === 'windup') { this.phase = 'idle'; this.charge = 0; }
    const v = 250 * heavy;
    this.body!.vx = mx * v;
    this.body!.vy = my * v;
    audio.swing(this.x, this.y, 0.3);
    audio.step(this.x, this.y, 1.2);
    g.noise(this.x, this.y, 130);
  }

  shove(g: Game) {
    if (this.shoveCd > 0 || this.stamina < 8) return;
    this.shoveCd = 0.7;
    this.stamina -= 12;
    this.staminaDelay = 0.8;
    const a = this.facing;
    const fx = Math.cos(a), fy = Math.sin(a);
    let any = false;
    for (const b of g.physics.query(this.x + fx * 14, this.y + fy * 14, 18)) {
      if (b === this.body || b.isStatic) continue;
      const dx = b.x - this.x, dy = b.y - this.y;
      const d = Math.hypot(dx, dy) || 1;
      if ((dx * fx + dy * fy) / d < 0.3) continue;
      b.impulse(fx * 4200 * Math.min(1, b.mass / 40), fy * 4200 * Math.min(1, b.mass / 40));
      const o = b.owner;
      if (o && o.isCreature && o.takeHit) o.takeHit({ damage: 2, kind: 'blunt', x: b.x, y: b.y, dx: fx, dy: fy, force: 80, source: this }, g, { kind: 'body', index: 0 });
      any = true;
    }
    this.body!.impulse(-fx * 800, -fy * 800);
    audio.thud(this.x, this.y, any ? 0.6 : 0.2);
    g.noise(this.x, this.y, 120);
  }

  takeHit(hit: Hit, g: Game, _part?: HitPart) {
    if (this.invuln > 0 || this.fallT > 0) return;
    if (hit.kind === 'fire' && hasArtifact(g.profile, 'fireward')) return;
    const armor = g.profile.equip.armor ? ITEMS[g.profile.equip.armor.id].armor! : null;
    const protect = hit.kind === 'fire' ? 0 : armor?.protect ?? 0;
    const dmg = hit.damage * (1 - protect);
    this.hp -= dmg;
    this.body!.impulse(hit.dx * hit.force * 4, hit.dy * hit.force * 4);
    if (hit.kind !== 'fire') {
      this.invuln = 0.35;
      this.hurtFlash = 1;
      g.shake(4 + dmg * 0.2);
      g.particles.burst('blood', this.x, this.y, 8, 90, 0.6, 1.6, [70, 10, 8], false, hit.dx, hit.dy, 1.6);
      audio.hit(this.x, this.y, armor && armor.shape !== 'pad' ? 'metal' : 'flesh', 0.9);
      // interrupt
      if (this.phase === 'windup') { this.phase = 'recover'; this.phaseT = 0; }
    }
    if (this.hp <= 0) g.playerDied();
  }

  draw(ctx: CanvasRenderingContext2D, g: Game) {
    const b = this.body!;
    const a = this.facing;
    const fall = this.fallT;
    ctx.save();
    ctx.translate(b.x, b.y);
    if (fall > 0) { ctx.scale(1 - fall * 0.9, 1 - fall * 0.9); ctx.rotate(fall * 4); }
    const w = this.weaponStats(g);
    // feet: they step where the body goes, not where it looks
    if (fall <= 0) {
      const mv = Math.atan2(b.vy, b.vx);
      const spd = b.speed;
      const stride = Math.min(1, spd / 70) * 4.5;
      ctx.fillStyle = SIL;
      for (const sd of [-1, 1]) {
        const ph = Math.sin(this.bob + (sd > 0 ? Math.PI : 0)) * stride;
        const ang = spd > 8 ? mv : a;
        const fx = Math.cos(ang) * ph + Math.cos(ang + Math.PI / 2) * sd * 3.6;
        const fy = Math.sin(ang) * ph + Math.sin(ang + Math.PI / 2) * sd * 3.6;
        ctx.beginPath(); ctx.ellipse(fx, fy, 3, 1.8, ang, 0, TAU); ctx.fill();
      }
    }
    // the smear of a swing
    if (this.trail.length > 1) {
      ctx.save();
      ctx.translate(-b.x, -b.y);
      for (let i = 1; i < this.trail.length; i++) {
        const p0 = this.trail[i - 1], p1 = this.trail[i];
        const al = (1 - p1[4] / 0.18) * 0.22 * this.power;
        ctx.fillStyle = `rgba(170,165,150,${al})`;
        ctx.beginPath();
        ctx.moveTo(p0[0] + (p0[2] - p0[0]) * 0.45, p0[1] + (p0[3] - p0[1]) * 0.45);
        ctx.lineTo(p0[2], p0[3]); ctx.lineTo(p1[2], p1[3]);
        ctx.lineTo(p1[0] + (p1[2] - p1[0]) * 0.45, p1[1] + (p1[3] - p1[1]) * 0.45);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    // weapon (drawn under the body)
    ctx.save();
    ctx.translate(-b.x, -b.y);
    this.drawWeapon(ctx, g, w);
    ctx.restore();
    ctx.rotate(a + this.lean * 0.15);
    if (this.dodgeT > 0) ctx.scale(1, 0.85);
    const bob = Math.sin(this.bob) * 0.6;
    const armor = g.profile.equip.armor ? ITEMS[g.profile.equip.armor.id].armor!.shape : null;
    // cloak
    ctx.fillStyle = SIL;
    ctx.beginPath();
    ctx.moveTo(-3, -9);
    ctx.quadraticCurveTo(-15 - b.speed * 0.04, bob * 3, -3, 9);
    ctx.closePath();
    ctx.fill();
    // shoulders
    ctx.beginPath();
    ctx.ellipse(0, 0, 5.5, armor === 'plate' ? 10.5 : 9.5, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = armor === 'plate' ? '#4a4844' : armor === 'chain' ? '#3a3a3a' : '#27231e';
    ctx.lineWidth = 1;
    ctx.stroke();
    // off-hand arm toward light
    ctx.strokeStyle = SIL;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(1, -7); ctx.lineTo(5, -9); ctx.stroke();
    // head + hood
    ctx.fillStyle = '#0e0d0c';
    ctx.beginPath(); ctx.arc(1.5, 0, 4.6, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#2b2620';
    ctx.stroke();
    ctx.restore();
    // held light
    const it = g.profile.equip.light;
    if (it && fall <= 0) {
      const [hx, hy] = this.handPos();
      ctx.fillStyle = '#1a140e';
      if (ITEMS[it.id].light!.shape === 'lantern') { ctx.fillRect(hx - 3, hy - 3, 6, 6); }
      else { ctx.save(); ctx.translate(hx, hy); ctx.rotate(a); ctx.fillRect(-6, -1.2, 9, 2.4); ctx.restore(); }
    }
  }

  private drawWeapon(ctx: CanvasRenderingContext2D, g: Game, w: WeaponStats) {
    const [ax, ay, bx, by] = this.weaponLine(g);
    const ang = Math.atan2(by - ay, bx - ax);
    const len = Math.hypot(bx - ax, by - ay);
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(ang);
    ctx.fillStyle = SIL;
    ctx.strokeStyle = '#2f2a24';
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    // arm reaching to grip
    ctx.strokeStyle = SIL; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(0, 0); ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#3a342c';
    const metal = '#2d2b28';
    switch (w.shape) {
      case 'sword': case 'dagger':
        ctx.fillStyle = metal; ctx.fillRect(4, -1.6, len - 4, 3.2); ctx.strokeRect(4, -1.6, len - 4, 3.2);
        ctx.fillStyle = SIL; ctx.fillRect(2, -4, 2.5, 8); break;
      case 'axe':
        ctx.fillStyle = '#1e170f'; ctx.fillRect(0, -1.3, len, 2.6);
        ctx.fillStyle = metal; ctx.beginPath(); ctx.moveTo(len - 8, 0); ctx.lineTo(len - 2, -8); ctx.lineTo(len + 2, -7); ctx.lineTo(len, 0); ctx.fill(); ctx.stroke(); break;
      case 'cleaver':
        ctx.fillStyle = '#1e170f'; ctx.fillRect(0, -1.5, 8, 3);
        ctx.fillStyle = metal; ctx.fillRect(8, -6, len - 8, 8); ctx.strokeRect(8, -6, len - 8, 8); break;
      case 'cudgel':
        ctx.fillStyle = '#1e170f'; ctx.beginPath(); ctx.moveTo(0, -1.5); ctx.lineTo(len, -3.5); ctx.lineTo(len, 3.5); ctx.lineTo(0, 1.5); ctx.fill(); ctx.stroke(); break;
      case 'mace':
        ctx.fillStyle = '#1e170f'; ctx.fillRect(0, -1.3, len - 4, 2.6);
        ctx.fillStyle = metal; ctx.beginPath(); ctx.arc(len - 3, 0, 4.5, 0, TAU); ctx.fill(); ctx.stroke(); break;
      case 'spear':
        ctx.fillStyle = '#1e170f'; ctx.fillRect(-10, -1.1, len + 10, 2.2);
        ctx.fillStyle = metal; ctx.beginPath(); ctx.moveTo(len + 8, 0); ctx.lineTo(len, -3); ctx.lineTo(len, 3); ctx.fill(); ctx.stroke();
        ctx.fillRect(len - 3, -4, 1.5, 8); break;
      case 'sickle':
        ctx.fillStyle = '#1e170f'; ctx.fillRect(0, -1.2, len * 0.55, 2.4);
        ctx.strokeStyle = metal; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(len * 0.55 + 4, -4, 7, Math.PI * 0.55, Math.PI * 1.9, true); ctx.stroke(); break;
      case 'hammer':
        ctx.fillStyle = '#1e170f'; ctx.fillRect(-4, -1.4, len, 2.8);
        ctx.fillStyle = metal; ctx.fillRect(len - 6, -7, 9, 14); ctx.strokeRect(len - 6, -7, 9, 14); break;
      case 'crossbow':
        ctx.fillStyle = '#1e170f'; ctx.fillRect(-4, -1.5, len, 3);
        ctx.strokeStyle = '#2d2b28'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(len - 10, 0, 9, -1.2, 1.2); ctx.stroke();
        if (this.phase === 'idle' && countItem(g.profile, 'bolts') > 0) { ctx.strokeStyle = '#3a342c'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len + 2, 0); ctx.stroke(); }
        break;
    }
    ctx.restore();
    void makeItem;
  }

  drawEmissive(ctx: CanvasRenderingContext2D, g: Game) {
    if (this.charge > 0.98 && this.phase === 'windup') {
      const [, , bx, by] = this.weaponLine(g);
      const a = 0.5 + 0.5 * Math.sin(g.time * 30);
      ctx.strokeStyle = `rgba(255,240,210,${a * 0.8})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(bx - 4, by); ctx.lineTo(bx + 4, by); ctx.moveTo(bx, by - 4); ctx.lineTo(bx, by + 4); ctx.stroke();
    }
    const it = g.profile.equip.light;
    if (!it || (it.fuel ?? 0) <= 0 || this.fallT > 0) return;
    const [hx, hy] = this.handPos();
    const shape = ITEMS[it.id].light!.shape;
    const dying = clamp((it.fuel ?? 0) / 25, 0.2, 1);
    if (shape === 'torch') drawFlame(ctx, hx + Math.cos(this.facing) * 3, hy + Math.sin(this.facing) * 3, 4.5 * dying, g.time, 7);
    else {
      const f = flicker(g.time, 3);
      ctx.fillStyle = `rgba(255,220,150,${0.6 + f * 0.3})`;
      ctx.fillRect(hx - 2, hy - 2, 4, 4);
    }
    void angleDiff;
  }
}
