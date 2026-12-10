import { Body } from '../core/physics';
import { Entity, Hit, HitPart } from './entity';
import type { Game } from '../game/game';
import { ITEMS, WeaponStats, makeItem } from '../game/items';
import { carriedWeight, hasArtifact, countItem, removeItem } from '../game/profile';
import { audio } from '../core/audio';
import { TAU, clamp, turnToward, rand, angleDiff, flicker } from '../core/math';

const easeOut = (t: number) => 1 - (1 - t) ** 3;
import { makeLight } from '../render/lighting';
import { ItemDrop, Projectile, SIL, drawFlame } from './props';
import { T } from '../world/tilemap';
import { paint, limb, line, circle, ellipse, rect, poly, INK, T as P } from './paint';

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
  /** guard: held state, how raised (0..1), and how long it has been held (a fresh guard parries) */
  guarding = false;
  guard = 0;
  guardHeld = 0;
  /** the guard shudders when struck */
  guardKick = 0;
  parryT = 0;
  parryX = 0;
  parryY = 0;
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

  /** the off-hand item's shield stats, if a shield is held */
  shieldDef(g: Game) {
    const o = g.profile.equip.light;
    return o ? ITEMS[o.id].shield ?? null : null;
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
    this.sprinting = wantSprint && this.stamina > 2 && !this.guarding;
    let speed = this.creeping ? 34 : this.sprinting ? 118 : 72;
    speed *= burden;
    if (this.phase !== 'idle') speed *= 0.45;
    if (this.guarding) speed *= 0.5;
    const sh = this.shieldDef(g);
    if (sh) speed *= 1 - sh.slow;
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
    const turnRate = this.phase === 'swing' ? 0.8 : this.phase === 'windup' ? 3 : this.guarding ? 5.5 : 9;
    if (control) this.facing = turnToward(this.facing, want, turnRate * dt);

    // ---- stamina
    if (this.sprinting) { this.stamina -= 16 * dt; this.staminaDelay = 0.8; }
    this.staminaDelay -= dt;
    if (this.staminaDelay <= 0 && this.phase === 'idle') this.stamina = Math.min(this.maxStamina, this.stamina + (this.guarding ? 8 : 24) * dt);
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
      const surf = tile === T.Water ? 'water' : tile === T.Wood || tile === T.Bridge ? 'wood' : tile === T.Grass || tile === T.Moss ? 'grass' : tile === T.Dirt || tile === T.Rubble ? 'dirt' : 'stone';
      audio.step(this.x, this.y, (this.creeping ? 0.3 : this.sprinting ? 1.3 : 0.8) * (armor?.shape === 'plate' ? 1.4 : 1), surf);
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

    // ---- guard: raised with the right hand's weapon or the left's shield
    const wantGuard = control && inp.mouseDown[2] && this.phase === 'idle' && this.dodgeT <= 0 && this.frozen <= 0 && this.stamina > 0;
    if (wantGuard && !this.guarding) { this.guardHeld = 0; audio.lift(); }
    this.guarding = wantGuard;
    if (this.guarding) this.guardHeld += dt;
    this.guard += ((this.guarding ? 1 : 0) - this.guard) * (1 - Math.exp(-20 * dt));
    this.guardKick = Math.max(0, this.guardKick - dt * 5);
    this.parryT = Math.max(0, this.parryT - dt);

    // ---- actions
    this.updateAttack(dt, g);
    if (!control) return;
    if (inp.mousePressed(0) && this.phase === 'idle' && this.frozen <= 0) { this.guarding = false; this.beginAttack(g); }
    if (inp.pressed('r')) this.throwLight(g);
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
    const ld = it ? ITEMS[it.id].light : undefined;
    if (it && ld && (it.fuel ?? 0) > 0) {
      const d = ld;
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
    return !!it && (it.fuel ?? 0) > 0 && ITEMS[it.id].light?.shape === 'torch';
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
      const rest = this.facing + (w.kind === 'pierce' || w.kind === 'ranged' ? 0 : 0.9 * this.swingDir);
      // guarding with the weapon: the blade comes across in front of you
      const guardAng = this.facing - 0.95 + this.guardKick * 0.35;
      const k = this.shieldDef(g) ? 0 : this.guard;
      this.swingAngle = rest + angleDiff(rest, guardAng) * k;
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
      e.joltT = 0.16; e.joltX = dx * (2 + this.power * 1.5); e.joltY = dy * (2 + this.power * 1.5);
      if (this.power > 1.4 && 'stunned' in e) (e as unknown as { stunned: number }).stunned += (this.power - 1) * 0.7;
      if (e.isCreature) { g.hitstop(0.05 + (this.power - 1) * 0.08); g.shake((w.force / 120) * this.power); }
      else {
        // things answer back: a shove, a jolt, a short catch of the blade
        const eb = e.body;
        const heavy = !eb || eb.isStatic || eb.mass > 80;
        if (eb && !eb.isStatic) {
          eb.impulse(dx * w.force * 0.9 * this.power, dy * w.force * 0.9 * this.power);
          eb.av += (Math.random() < 0.5 ? -1 : 1) * w.force * 0.01 * this.power;
        }
        g.hitstop(0.03 + (this.power - 1) * 0.04);
        g.shake(1.2 + (w.force / 300) * this.power);
        audio.thud(tipX, tipY, 0.25 * this.power);
        g.particles.burst('dust', tipX, tipY, 4, 40, 0.6, 1.8, [80, 72, 60], false, -dx, -dy, 1);
        if (heavy) {
          // it does not give: the weapon rebounds and your arms feel it
          this.phase = 'recover'; this.phaseT = 0;
          this.body!.impulse(-dx * 1600, -dy * 1600);
          g.particles.burst('spark', tipX, tipY, 6, 160, 0.3, 1.2, [255, 220, 170], true, -dx, -dy, 1.4);
        }
      }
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
    if (!it || !ITEMS[it.id].light || (it.fuel ?? 0) <= 0) return;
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

  /**
   * Meet a blow with the guard. Returns the share of damage that gets through,
   * or -1 when nothing does and the hit is finished with.
   */
  private meetBlow(hit: Hit, g: Game): number {
    const src = hit.source;
    if (!this.guarding || this.guard < 0.5 || !src || hit.kind === 'fire' || hit.kind === 'explosion') return 1;
    const sh = this.shieldDef(g);
    const toSrc = Math.atan2(src.y - this.y, src.x - this.x);
    const cover = sh ? sh.cover : 1.1;
    if (Math.abs(angleDiff(this.facing, toSrc)) > cover) return 1;
    const cx = this.x + Math.cos(toSrc) * 14, cy = this.y + Math.sin(toSrc) * 14;
    const away = [Math.cos(toSrc), Math.sin(toSrc)];
    const stunnable = 'stunned' in src;
    if (this.guardHeld < 0.2 && stunnable) {
      // a parry: the blow is turned at the last moment and its owner is left open
      const m = src as unknown as { stunned: number; flashT: number };
      m.stunned = Math.max(m.stunned, 1.6);
      m.flashT = 0.2;
      src.body?.impulse(away[0] * 9000 * Math.min(1, src.body.mass / 60), away[1] * 9000 * Math.min(1, src.body.mass / 60));
      this.stamina = Math.min(this.maxStamina, this.stamina + 12);
      this.parryT = 0.55; this.parryX = cx; this.parryY = cy;
      this.guardKick = 1;
      this.invuln = 0.25;
      g.hitstop(0.16);
      g.shake(5);
      g.flash = Math.max(g.flash, 0.12);
      g.particles.burst('spark', cx, cy, 26, 260, 0.45, 1.6, [255, 245, 220], true, away[0], away[1], 2.6);
      g.particles.burst('spark', cx, cy, 10, 90, 0.7, 1, [255, 200, 120], true);
      audio.parry(cx, cy);
      audio.stun(src.x, src.y);
      g.noise(this.x, this.y, 160);
      return -1;
    }
    // a block: the shield stops everything, a weapon only turns half of it
    const through = sh ? 0 : this.weaponStats(g) === FISTS ? 0.75 : 0.5;
    const stopped = hit.damage * (1 - through);
    this.stamina -= stopped * (sh ? sh.cost : 1.1);
    this.staminaDelay = 1;
    this.guardKick = 1;
    this.body!.impulse(-away[0] * hit.force * 6, -away[1] * hit.force * 6);
    src.body?.impulse(away[0] * 2500, away[1] * 2500);
    g.particles.burst('spark', cx, cy, sh ? 6 : 12, 150, 0.3, 1.3, [255, 225, 180], true, away[0], away[1], 1.8);
    audio.block(cx, cy, !!sh);
    g.shake(2.5);
    g.hitstop(0.05);
    if (this.stamina <= 0) {
      // the guard breaks: arms numb, the rest of the blow lands
      this.stamina = 0;
      this.guarding = false;
      this.frozen = 0.6;
      audio.hit(this.x, this.y, 'metal', 1.2);
      return 1;
    }
    if (through <= 0) { this.invuln = 0.2; return -1; }
    return through;
  }

  takeHit(hit: Hit, g: Game, _part?: HitPart) {
    if (this.invuln > 0 || this.fallT > 0) return;
    if (hit.kind === 'fire' && hasArtifact(g.profile, 'fireward')) return;
    const share = this.meetBlow(hit, g);
    if (share < 0) return;
    const armor = g.profile.equip.armor ? ITEMS[g.profile.equip.armor.id].armor! : null;
    const protect = hit.kind === 'fire' ? 0 : armor?.protect ?? 0;
    const dmg = hit.damage * share * (1 - protect);
    this.hp -= dmg;
    this.body!.impulse(hit.dx * hit.force * 4 * share, hit.dy * hit.force * 4 * share);
    if (hit.kind !== 'fire') {
      this.invuln = 0.35;
      this.hurtFlash = share < 1 ? 0.5 : 1;
      g.shake(share < 1 ? 2 : 4 + dmg * 0.2);
      g.particles.burst('blood', this.x, this.y, share < 1 ? 4 : 8, 90, 0.6, 1.6, [70, 10, 8], false, hit.dx, hit.dy, 1.6);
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
    {
      const [gx, gy] = this.weaponLine(g);
      const sa = a + Math.PI / 2;
      const sx = b.x + Math.cos(sa) * 7, sy = b.y + Math.sin(sa) * 7;
      if (fall <= 0) {
        limb(ctx, sx, sy, gx, gy, 2.1, 1.6, P.cloth, 0);
        paint(ctx, circle(gx, gy, 1.9), P.leather, 0, 2, gx, gy, 0.6);
      }
    }
    ctx.restore();
    const rot = a + this.lean * 0.15;
    ctx.rotate(rot);
    if (this.dodgeT > 0) ctx.scale(1, 0.85);
    const bob = Math.sin(this.bob) * 0.6;
    const armor = g.profile.equip.armor ? ITEMS[g.profile.equip.armor.id].armor!.shape : null;
    const offIt = g.profile.equip.light;
    const shieldDef = offIt ? ITEMS[offIt.id].shield : undefined;
    // cloak: trails behind, swings with the stride, streams out at speed
    const spd = Math.min(b.speed, 180);
    const flow = -10.5 - spd * 0.035;
    const sw = Math.sin(this.bob * 0.5) * 1.4 + this.lean * 1.5;
    const cloak = new Path2D();
    cloak.moveTo(0.5, -9.6);
    cloak.bezierCurveTo(-4, -11.5, flow + 2, -8.5 + sw, flow, -3.5 + sw);
    cloak.lineTo(flow - 1.8, -0.8 + sw);
    cloak.lineTo(flow + 0.6, 0.6 + sw * 0.8);
    cloak.lineTo(flow - 1.2, 3.2 + sw * 0.6);
    cloak.bezierCurveTo(flow + 2, 8.5 + sw * 0.5, -4, 11.5, 0.5, 9.6);
    cloak.closePath();
    paint(ctx, cloak, P.cloak, rot, 11, -5, 0);
    ctx.globalAlpha = 0.7;
    line(ctx, INK, 0.7, -3, -5.5, flow + 3, -2.6 + sw);
    line(ctx, INK, 0.7, -3.5, 1, flow + 2.5, 1.4 + sw * 0.8);
    line(ctx, INK, 0.6, -3, 6, flow + 4, 4.5 + sw * 0.6);
    ctx.globalAlpha = 1;
    // off-hand arm: out to the light, or round to the shield
    let ohx = 5, ohy = -9;
    if (shieldDef) {
      const k = this.guard;
      ohx = 5 + (11 - this.guardKick * 3 - 2 - 5) * k; ohy = -9 + 9 * k * 0.75;
    }
    limb(ctx, 0, -7, ohx, ohy, 2, 1.6, P.cloth, rot);
    paint(ctx, circle(ohx, ohy, 1.7), P.leather, rot, 2, ohx, ohy, 0.6);
    // shoulders and torso
    const torsoTone = armor === 'plate' ? P.iron : armor === 'chain' ? P.chain : armor === 'pad' ? P.leather : P.cloth;
    const torso = ellipse(0, 0, 5.4 + bob * 0.2, armor === 'plate' ? 10.2 : 9.4);
    paint(ctx, torso, torsoTone, rot, 9);
    if (armor === 'chain') {
      ctx.save(); ctx.clip(torso);
      ctx.fillStyle = 'rgba(120,118,110,0.35)';
      for (let yy = -9; yy <= 9; yy += 1.6) for (let xx = -5 + (Math.round(yy / 1.6) & 1) * 0.8; xx <= 5; xx += 1.6) ctx.fillRect(xx, yy, 0.6, 0.6);
      ctx.restore();
    } else if (armor === 'pad') {
      ctx.globalAlpha = 0.6;
      for (const yy of [-5, -1.5, 2, 5.5]) line(ctx, P.leather.lo, 0.5, -4.5, yy, 4.5, yy);
      ctx.globalAlpha = 1;
    }
    // satchel strap across the chest, pouch at the hip
    line(ctx, '#1a120b', 1.6, -4.2, -6.5, 3.8, 6.8);
    line(ctx, 'rgba(120,90,60,0.4)', 0.4, -4.4, -6.9, 3.6, 6.4);
    paint(ctx, rect(-5.6, 6.2, 4.2, 3.4, 1), P.leather, rot, 3, -3.5, 8, 0.6);
    if (armor === 'plate') {
      for (const s2 of [-1, 1]) {
        const pd = new Path2D();
        pd.ellipse(-0.4, s2 * 7.6, 3.6, 3, 0, 0, TAU);
        paint(ctx, pd, P.iron, rot, 3.5, -0.4, s2 * 7.6, 0.7);
        line(ctx, 'rgba(0,0,0,0.6)', 0.5, -3, s2 * 6.2, 2.4, s2 * 6.2);
      }
    }
    // head in a peaked hood; a glint of face when there is flame to see it by
    const hood = new Path2D();
    hood.moveTo(-5.4, 0);
    hood.quadraticCurveTo(-3.5, -4.6, 1.4, -4.7);
    hood.arc(1.4, 0, 4.7, -Math.PI / 2, Math.PI / 2);
    hood.quadraticCurveTo(-3.5, 4.6, -5.4, 0);
    hood.closePath();
    paint(ctx, hood, P.cloak, rot, 5, 0, 0);
    line(ctx, 'rgba(0,0,0,0.55)', 0.6, -4.5, 0, -0.5, 0);
    const face = ellipse(3.9, 0, 1.6, 2.7);
    ctx.fillStyle = '#030202';
    ctx.fill(face);
    if (this.hasFlame(g)) {
      ctx.fillStyle = `rgba(255,160,90,${0.22 + flicker(g.time * 1.3, this.id) * 0.12})`;
      ctx.beginPath(); ctx.ellipse(4.3, -1.1, 0.9, 1.4, 0.3, 0, TAU); ctx.fill();
    }
    ctx.restore();
    // off-hand: a light, or a shield
    const it = g.profile.equip.light;
    if (it && fall <= 0) {
      const [hx, hy] = this.handPos();
      const sh = ITEMS[it.id].shield;
      if (sh) this.drawShield(ctx, sh.shape, hx, hy, a);
      else {
        ctx.fillStyle = '#1a140e';
        if (ITEMS[it.id].light?.shape === 'lantern') { ctx.fillRect(hx - 3, hy - 3, 6, 6); ctx.strokeStyle = '#3a3024'; ctx.strokeRect(hx - 3, hy - 3, 6, 6); }
        else { ctx.save(); ctx.translate(hx, hy); ctx.rotate(a); ctx.fillRect(-6, -1.2, 9, 2.4); ctx.restore(); }
      }
    }
  }

  /** The shield rides at the off-hand, and swings round in front when raised. */
  private drawShield(ctx: CanvasRenderingContext2D, shape: 'buckler' | 'kite' | 'tower', hx: number, hy: number, a: number) {
    const k = this.guard;
    const kick = this.guardKick;
    const fx = this.x + Math.cos(a) * (11 - kick * 3), fy = this.y + Math.sin(a) * (11 - kick * 3);
    const x = hx + (fx - hx) * k, y = hy + (fy - hy) * k;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a + (1 - k) * -0.6);
    const rot = a + (1 - k) * -0.6;
    if (shape === 'buckler') {
      paint(ctx, ellipse(0, 0, 2.8, 6.6), P.wood, rot, 6);
      ctx.strokeStyle = P.iron.base; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.ellipse(0, 0, 2.3, 6, 0, 0, TAU); ctx.stroke();
      paint(ctx, circle(0.7, 0, 1.7), P.iron, rot, 2, 0.7, 0, 0.5);
    } else if (shape === 'kite') {
      const pth = new Path2D();
      pth.moveTo(-1.5, -7.5); pth.quadraticCurveTo(3.4, -7, 3.4, 0); pth.quadraticCurveTo(3.4, 7, -1.5, 9.8);
      pth.lineTo(-1.5, -7.5); pth.closePath();
      paint(ctx, pth, P.leather, rot, 8);
      ctx.save(); ctx.clip(pth);
      ctx.fillStyle = 'rgba(90,30,20,0.55)'; ctx.fillRect(-2, -1.2, 6, 2.4);
      ctx.restore();
      line(ctx, P.iron.hi, 0.6, 1.4, -6, 1.4, 7);
    } else {
      paint(ctx, rect(-2, -12, 4.6, 24, 0.8), P.darkwood, rot, 12);
      for (const yy of [-7, 0, 7]) line(ctx, P.iron.base, 1, -1.6, yy, 2.2, yy);
      for (const yy of [-7, 0, 7]) { ctx.fillStyle = P.iron.hi; ctx.fillRect(1.6, yy - 0.4, 0.8, 0.8); }
    }
    ctx.restore();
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
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#3a342c';
    const M = P.iron, H = P.darkwood, r = ang;
    const edge = (x0: number, y0: number, x1: number, y1: number) => line(ctx, 'rgba(210,205,190,0.5)', 0.45, x0, y0, x1, y1);
    switch (w.shape) {
      case 'sword': case 'dagger': {
        paint(ctx, rect(-1, -1, 5, 2, 0.6), P.leather, r, 3, 1.5, 0, 0.6);
        paint(ctx, poly(4, -1.5, len - 3, -1.5, len + 1, 0, len - 3, 1.5, 4, 1.5), M, r, len / 2, len / 2, 0, 0.7);
        line(ctx, 'rgba(0,0,0,0.5)', 0.5, 6, 0, len - 5, 0);
        edge(5, -1.2, len - 2, -1.2);
        paint(ctx, rect(2.6, -4.2, 2, 8.4, 0.6), P.brass, r, 4, 3.6, 0, 0.6);
        break;
      }
      case 'axe': {
        paint(ctx, rect(0, -1.3, len, 2.6, 1), H, r, len / 2, len / 2, 0, 0.6);
        const hd = poly(len - 8, -0.5, len - 4, -8.5, len + 2.5, -7.5, len + 0.5, -1.5, len, 1.5);
        paint(ctx, hd, M, r, 6, len - 2, -4, 0.7);
        edge(len - 3.6, -8, len + 2, -7.2);
        break;
      }
      case 'cleaver':
        paint(ctx, rect(0, -1.5, 8, 3, 1), P.leather, r, 4, 4, 0, 0.6);
        paint(ctx, poly(8, -6.5, len, -5, len + 1, 2, 8, 2), M, r, len / 2, len / 2, -2, 0.7);
        edge(9, -6.2, len, -4.7);
        ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(len - 3, -3.2, 0.9, 0, TAU); ctx.fill();
        break;
      case 'cudgel':
        paint(ctx, poly(0, -1.5, len, -3.8, len + 1, 0, len, 3.8, 0, 1.5), H, r, len / 2, len / 2, 0, 0.7);
        for (const kx of [0.55, 0.75, 0.9]) { ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(len * kx, (kx - 0.7) * 6, 0.7, 0, TAU); ctx.fill(); }
        break;
      case 'mace':
        paint(ctx, rect(0, -1.3, len - 4, 2.6, 1), H, r, len / 2, len / 2, 0, 0.6);
        for (let i = 0; i < 6; i++) { const q = (i / 6) * TAU; paint(ctx, poly(len - 3 + Math.cos(q - 0.3) * 4, Math.sin(q - 0.3) * 4, len - 3 + Math.cos(q) * 6.4, Math.sin(q) * 6.4, len - 3 + Math.cos(q + 0.3) * 4, Math.sin(q + 0.3) * 4), M, r, 6, len - 3, 0, 0.5); }
        paint(ctx, circle(len - 3, 0, 4.4), M, r, 4.5, len - 3, 0, 0.7);
        break;
      case 'spear':
        paint(ctx, rect(-10, -1.1, len + 10, 2.2, 1), H, r, len / 2, len / 2 - 5, 0, 0.6);
        paint(ctx, poly(len + 9, 0, len + 1, -3.2, len - 2, 0, len + 1, 3.2), M, r, 5, len + 3, 0, 0.7);
        edge(len + 1.5, -2.8, len + 8, -0.3);
        line(ctx, '#4a1d14', 1.3, len - 4, -1.6, len - 4, 1.6);
        break;
      case 'sickle':
        paint(ctx, rect(0, -1.2, len * 0.55, 2.4, 1), H, r, len / 3, len / 4, 0, 0.6);
        ctx.strokeStyle = INK; ctx.lineWidth = 3.6;
        ctx.beginPath(); ctx.arc(len * 0.55 + 4, -4, 7, Math.PI * 0.55, Math.PI * 1.9, true); ctx.stroke();
        ctx.strokeStyle = M.hi; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(len * 0.55 + 4, -4, 7, Math.PI * 0.55, Math.PI * 1.9, true); ctx.stroke();
        break;
      case 'hammer':
        paint(ctx, rect(-4, -1.4, len, 2.8, 1), H, r, len / 2, len / 2 - 2, 0, 0.6);
        paint(ctx, rect(len - 6, -7.5, 9, 15, 1.2), M, r, 8, len - 1.5, 0, 0.8);
        line(ctx, 'rgba(0,0,0,0.5)', 0.6, len - 6, -3.5, len + 3, -3.5);
        line(ctx, 'rgba(0,0,0,0.5)', 0.6, len - 6, 3.5, len + 3, 3.5);
        edge(len - 5.4, -7, len + 2.4, -7);
        break;
      case 'crossbow':
        paint(ctx, rect(-4, -1.6, len, 3.2, 1), H, r, len / 2, len / 2 - 2, 0, 0.6);
        ctx.strokeStyle = INK; ctx.lineWidth = 3.2;
        ctx.beginPath(); ctx.arc(len - 10, 0, 9, -1.2, 1.2); ctx.stroke();
        ctx.strokeStyle = M.hi; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(len - 10, 0, 9, -1.2, 1.2); ctx.stroke();
        line(ctx, 'rgba(200,190,160,0.5)', 0.4, len - 10 + Math.cos(-1.2) * 9, Math.sin(-1.2) * 9, 2, 0, len - 10 + Math.cos(1.2) * 9, Math.sin(1.2) * 9);
        if (this.phase === 'idle' && countItem(g.profile, 'bolts') > 0) line(ctx, '#3a342c', 1, 0, 0, len + 2, 0);
        break;
    }
    ctx.restore();
    void makeItem;
  }

  drawEmissive(ctx: CanvasRenderingContext2D, g: Game) {
    if (this.parryT > 0) {
      // the turned blow: a ring of struck light and a four-pointed glint
      const t = 1 - this.parryT / 0.55;
      const r = 6 + easeOut(t) * 34;
      ctx.strokeStyle = `rgba(255,245,225,${(1 - t) * 0.85})`;
      ctx.lineWidth = 2.2 * (1 - t) + 0.4;
      ctx.beginPath(); ctx.arc(this.parryX, this.parryY, r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = `rgba(255,210,150,${(1 - t) * 0.5})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(this.parryX, this.parryY, r * 0.6, 0, TAU); ctx.stroke();
      const gl = (1 - t) * 16 + 3;
      ctx.fillStyle = `rgba(255,250,235,${(1 - t)})`;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * TAU + t * 0.6;
        const rr = i % 2 === 0 ? gl : gl * 0.16;
        const px = this.parryX + Math.cos(ang) * rr, py = this.parryY + Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill();
    }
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
    const ldef = ITEMS[it.id].light;
    if (!ldef) return;
    const shape = ldef.shape;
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
