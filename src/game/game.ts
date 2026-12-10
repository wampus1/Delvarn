import { Input } from '../core/input';
import { Physics } from '../core/physics';
import { audio } from '../core/audio';
import { TAU, clamp, flicker, rand, RNG, lerp } from '../core/math';
import { TileMap, TILE, T } from '../world/tilemap';
import { buildTown, LevelData, ABYSS_CX, ABYSS_CY } from '../world/town';
import { buildDungeon, Decor } from '../world/dungeon';
import { renderMap } from '../render/maprender';
import { Light, visibilityPolygon, pathPoly, pointInPoly, makeLight } from '../render/lighting';
import { Particles } from '../render/particles';
import { Entity, Fire } from '../entities/entity';
import { Player } from '../entities/player';
import { ItemDrop, FirePuddle, drawFlame } from '../entities/props';
import { Flare } from '../entities/hazards';
import { Monster, spawnMonster } from '../entities/monsters';
import { Profile, loadProfile, saveProfile, addItem, removeItem, hasArtifact, Equip } from './profile';
import { Item, ITEMS, rollLoot, drawIcon, makeItem } from './items';
import type { UI } from '../ui/ui';

export type Scene = 'title' | 'town' | 'abyss';

interface Fade { a: number; target: number; speed: number; cb: (() => void) | null; color: string; }

export class Game {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  input: Input;
  profile: Profile;
  ui!: UI;
  scene: Scene = 'title';
  map: TileMap = new TileMap(4, 4);
  physics = new Physics();
  entities: Entity[] = [];
  player!: Player;
  particles = new Particles();
  burning: Entity[] = [];
  time = 0;
  depth = 0;
  ambient: [number, number, number] = [0, 0, 0];
  cam = { x: 0, y: 0, zoom: 2, shake: 0 };
  cutscene = false;
  fade: Fade = { a: 1, target: 1, speed: 1, cb: null, color: '0,0,0' };
  viewR = 520;
  softLight = true;
  private softCanvas = document.createElement('canvas');
  paused = false;
  losPoly: Float32Array = new Float32Array(0);
  private losTops: Entity[] = [];
  private lightTops: Entity[] = [];
  returnX = 0;
  returnY = 0;
  private mapCanvas: HTMLCanvasElement | null = null;
  private decalCanvas: HTMLCanvasElement | null = null;
  private decalCtx: CanvasRenderingContext2D | null = null;
  private lightCanvas: HTMLCanvasElement;
  private lightCtx: CanvasRenderingContext2D;
  private grain: HTMLCanvasElement;
  private hitstopT = 0;
  private segTmp: number[] = [];
  private activeLights: Light[] = [];
  private pickFx: { id: string; t: number }[] = [];
  private healPool = 0;
  revealT = 0;
  flash = 0;
  private dpr = 1;
  private lastHint: Entity | null = null;
  private rng = new RNG(Date.now() & 0xffff);
  private pendingReturn = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.input = new Input(canvas);
    this.profile = loadProfile();
    this.lightCanvas = document.createElement('canvas');
    this.lightCtx = this.lightCanvas.getContext('2d')!;
    this.grain = document.createElement('canvas');
    this.grain.width = this.grain.height = 256;
    const gctx = this.grain.getContext('2d')!;
    const img = gctx.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
    gctx.putImageData(img, 0, 0);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(h * this.dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.lightCanvas.width = Math.ceil(this.canvas.width / 2);
    this.lightCanvas.height = Math.ceil(this.canvas.height / 2);
    this.cam.zoom = clamp(h / 560, 1.1, 3);
  }

  // =============================================================== level loading
  private setupLevel(data: LevelData, decor: Decor[] = []) {
    for (const e of this.entities) e.onRemove?.(this);
    audio.stopAllLoops();
    this.map = data.map;
    this.physics = new Physics();
    this.entities = [];
    this.particles = new Particles();
    this.burning = [];
    this.ambient = data.ambient;
    this.returnX = data.returnX;
    this.returnY = data.returnY;
    this.revealT = 0;
    this.mapCanvas = renderMap(this.map, Math.floor(rand(0, 1000)));
    this.decalCanvas = document.createElement('canvas');
    this.decalCanvas.width = this.mapCanvas.width;
    this.decalCanvas.height = this.mapCanvas.height;
    this.decalCtx = this.decalCanvas.getContext('2d')!;
    for (const d of decor) this.drawDecor(d);
    this.player = new Player(data.spawnX, data.spawnY, this);
    this.add(this.player);
    for (const e of data.entities) this.add(e);
    this.cam.x = this.player.x;
    this.cam.y = this.player.y;
  }

  loadTown(where: 'home' | 'return' | 'wake') {
    this.scene = 'town';
    this.depth = 0;
    const data = buildTown();
    if (where === 'return') { data.spawnX = data.returnX; data.spawnY = data.returnY; }
    this.setupLevel(data);
    if (where === 'wake') this.player.hp = this.player.maxHp * 0.6;
    audio.setAmbience('town');
    this.fadeTo(0, 0.6);
    saveProfile(this.profile);
  }

  loadAbyss(depth: number) {
    this.scene = 'abyss';
    this.depth = depth;
    const hp = this.player?.hp ?? 100;
    const stamina = this.player?.stamina ?? 100;
    const data = buildDungeon(depth, Math.floor(Math.random() * 1e9), (rich) => this.rollLoot(rich));
    this.setupLevel(data, data.decor);
    this.player.hp = hp;
    this.player.stamina = stamina;
    this.profile.deepest = Math.max(this.profile.deepest, depth);
    audio.setAmbience('abyss', depth);
    // the landing
    this.shake(10);
    audio.thud(this.player.x, this.player.y, 1.5);
    this.particles.burst('dust', this.player.x, this.player.y, 30, 80, 2, 3, [80, 75, 68]);
    if (depth > 1) this.player.hp -= 10;
    this.player.frozen = 1.2;
    this.fadeTo(0, 0.35);
  }

  // =============================================================== entity mgmt
  add(e: Entity) {
    this.entities.push(e);
    if (e.body) this.physics.add(e.body);
    return e;
  }

  dropItem(item: Item, x: number, y: number, vx = 0, vy = 0) {
    this.add(new ItemDrop(x, y, item, vx, vy));
  }

  rollLoot(rich: boolean): Item {
    const active = Object.entries(this.profile.quests).filter(([, s]) => s === 'active').map(([k]) => k);
    return rollLoot({ depth: Math.max(1, this.depth), activeQuests: active, rng: this.rng }, rich);
  }

  spawnMonster(kind: string, x: number, y: number) {
    const m = spawnMonster(kind, x, y, this.depth);
    m.state = 'hunt';
    m.tx = this.player.x;
    m.ty = this.player.y;
    this.add(m);
  }

  pickup(item: Item, lit = false): boolean {
    const d = ITEMS[item.id];
    const p = this.profile;
    if (d.cat === 'currency') {
      p.marks += item.qty;
      audio.coin();
    } else if (d.cat === 'light' && lit && !p.equip.light) {
      p.equip.light = item;
      audio.pickup();
    } else {
      addItem(p.inv, item);
      audio.pickup();
    }
    this.pickFx.push({ id: item.id, t: 0 });
    this.ui?.refresh();
    return true;
  }

  // =============================================================== items
  useItemById(id: string) {
    const it = this.profile.inv.find((i) => i.id === id);
    if (it) this.useItem(it);
  }

  useItem(it: Item) {
    const d = ITEMS[it.id];
    const p = this.profile;
    const pl = this.player;
    if (d.cat === 'weapon' || d.cat === 'armor' || d.cat === 'light' || d.cat === 'shield' || d.cat === 'artifact') { this.equip(it); return; }
    const consume = () => removeItem(p, it.id, 1);
    switch (d.effect) {
      case 'bandage': if (consume()) { this.healPool += 28; audio.noiseShuffle(pl.x, pl.y); } break;
      case 'ration': if (consume()) { pl.hp = Math.min(pl.maxHp, pl.hp + 8); pl.stamina = pl.maxStamina; audio.pickup(); } break;
      case 'salts': if (consume()) { pl.stamina = pl.maxStamina; pl.staminaDelay = 0; audio.breath(1.5); } break;
      case 'flare': if (consume()) this.throwFlare(); break;
      case 'oil': {
        const l = p.equip.light;
        if (l && ITEMS[l.id].light?.shape === 'lantern' && consume()) { l.fuel = ITEMS[l.id].light!.fuel; audio.noiseShuffle(pl.x, pl.y); }
        else this.player.throwFlask(this);
        break;
      }
    }
    if (d.cat === 'scroll') this.readScroll(it);
    this.ui?.refresh();
  }

  private readScroll(it: Item) {
    const d = ITEMS[it.id];
    const p = this.profile;
    const pl = this.player;
    if (!removeItem(p, it.id, 1)) return;
    if (!p.known.includes(it.id)) p.known.push(it.id);
    audio.rune(5, pl.x, pl.y);
    this.particles.burst('rune', pl.x, pl.y, 24, 60, 1.5, 1.3, [170, 190, 255], true);
    switch (d.effect) {
      case 'kindle':
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          this.add(new FirePuddle(pl.x + Math.cos(a) * 46, pl.y + Math.sin(a) * 46, 14, true));
        }
        audio.ignite(pl.x, pl.y);
        break;
      case 'return':
        if (this.scene === 'abyss') { this.pendingReturn = 4; audio.whoosh(); }
        break;
      case 'map':
        this.revealT = 40;
        break;
      case 'still':
        for (const e of this.entities) if (e instanceof Monster && Math.hypot(e.x - pl.x, e.y - pl.y) < 360) e.frozen = 9;
        break;
      case 'heal':
        pl.hp = Math.min(pl.maxHp, pl.hp + 50);
        break;
      case 'ash':
        // every flame nearby forgets itself
        for (const e of this.entities) {
          if (!e.fire?.burning || Math.hypot(e.x - pl.x, e.y - pl.y) > 340) continue;
          e.fire.burning = false;
          e.fire.light = null;
          if (e.light && !(e instanceof Player)) e.light.enabled = false;
          this.particles.burst('smoke', e.x, e.y, 6, 15, 2, 3, [30, 30, 30]);
        }
        { const l = p.equip.light; if (l && ITEMS[l.id].light?.shape === 'torch') l.fuel = 0; }
        audio.whoosh();
        break;
    }
  }

  throwFlare() {
    const pl = this.player;
    const a = pl.facing;
    this.add(new Flare(pl.x + Math.cos(a) * 10, pl.y + Math.sin(a) * 10, Math.cos(a) * 240 + pl.body!.vx, Math.sin(a) * 240 + pl.body!.vy));
    audio.ignite(pl.x, pl.y);
    this.noise(pl.x, pl.y, 200);
  }

  /** which equipment slot an item can go in, if any (artifacts: either charm) */
  slotsFor(it: Item): (keyof Equip)[] {
    const d = ITEMS[it.id];
    return d.cat === 'weapon' ? ['weapon'] : d.cat === 'armor' ? ['armor'] : d.cat === 'light' || d.cat === 'shield' ? ['light'] : d.cat === 'artifact' ? ['art1', 'art2'] : [];
  }

  equip(it: Item) {
    const p = this.profile;
    const slots = this.slotsFor(it);
    if (!slots.length) return;
    this.equipInto(it, slots.length > 1 ? (!p.equip.art1 ? 'art1' : !p.equip.art2 ? 'art2' : 'art1') : slots[0]);
  }

  /** put an item from the pack (or elsewhere) into a given slot; what was there goes back in the pack at its place */
  equipInto(it: Item, slot: keyof Equip, from: Item[] = this.profile.inv): boolean {
    const p = this.profile;
    if (!this.slotsFor(it).includes(slot)) return false;
    const idx = from.indexOf(it);
    if (idx >= 0) from.splice(idx, 1);
    const old = p.equip[slot];
    if (old) { if (idx >= 0 && from === p.inv) p.inv.splice(idx, 0, old); else addItem(p.inv, old); }
    p.equip[slot] = it;
    if (slot === 'light') audio.stopLoop('ptorch');
    audio.equipSound();
    this.ui?.refresh();
    return true;
  }

  unequip(slot: keyof Equip) {
    const p = this.profile;
    const it = p.equip[slot];
    if (!it) return;
    p.equip[slot] = null;
    addItem(p.inv, it);
    if (slot === 'light') audio.stopLoop('ptorch');
    audio.place();
    this.ui?.refresh();
  }

  dropFromInv(it: Item) {
    const p = this.profile;
    const idx = p.inv.indexOf(it);
    if (idx < 0) return;
    p.inv.splice(idx, 1);
    const a = this.player.facing;
    this.dropItem(it, this.player.x + Math.cos(a) * 12, this.player.y + Math.sin(a) * 12, Math.cos(a) * 50, Math.sin(a) * 50);
    this.ui?.refresh();
  }

  // =============================================================== world events
  noise(x: number, y: number, r: number, magic = false) {
    for (const e of this.entities) {
      if (!(e instanceof Monster) || e.dead) continue;
      if (Math.abs(e.x - x) > r || Math.abs(e.y - y) > r) continue;
      if (Math.hypot(e.x - x, e.y - y) < r) e.hear(x, y, magic);
    }
  }

  shake(a: number) { this.cam.shake = Math.min(14, Math.max(this.cam.shake, a)); }
  hitstop(t: number) { this.hitstopT = Math.max(this.hitstopT, t); }

  decal(fn: (c: CanvasRenderingContext2D) => void) {
    if (this.decalCtx) fn(this.decalCtx);
  }
  decalSplat(x: number, y: number, r: number, rgb: [number, number, number]) {
    this.decal((c) => {
      c.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.75)`;
      for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(x + rand(-r, r), y + rand(-r, r), rand(1, r * 0.6), 0, TAU); c.fill(); }
    });
  }
  scorch(x: number, y: number, r: number) {
    this.decal((c) => {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(5,4,3,0.85)');
      g.addColorStop(1, 'rgba(5,4,3,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    });
    this.particles.burst('smoke', x, y, 8, 15, 3, 4, [30, 30, 30]);
  }
  private drawDecor(d: Decor) {
    const c = this.decalCtx!;
    c.save();
    c.translate(d.x + rand(-6, 6), d.y + rand(-6, 6));
    c.rotate(rand(0, TAU));
    switch (d.kind) {
      case 'bones':
        c.strokeStyle = 'rgba(150,140,120,0.55)'; c.lineWidth = 1.6; c.lineCap = 'round';
        c.beginPath();
        for (let i = 0; i < 4; i++) { const a = rand(0, TAU), l = rand(3, 8); const ox = rand(-5, 5), oy = rand(-5, 5); c.moveTo(ox, oy); c.lineTo(ox + Math.cos(a) * l, oy + Math.sin(a) * l); }
        c.stroke();
        if (Math.random() < 0.4) { c.fillStyle = 'rgba(150,140,120,0.55)'; c.beginPath(); c.arc(rand(-4, 4), rand(-4, 4), 3, 0, TAU); c.fill(); }
        break;
      case 'stain': {
        c.fillStyle = 'rgba(20,14,10,0.16)';
        const r0 = rand(5, 11);
        for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(rand(-r0, r0), rand(-r0 * 0.6, r0 * 0.6), rand(2, r0 * 0.7), 0, TAU); c.fill(); }
        break;
      }
      case 'crack':
        c.strokeStyle = 'rgba(10,9,8,0.7)'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(-10, 0); c.lineTo(-3, 2); c.lineTo(2, -3); c.lineTo(10, 1); c.stroke();
        break;
      case 'scratch':
        c.strokeStyle = 'rgba(15,12,10,0.6)'; c.lineWidth = 1;
        c.beginPath(); for (let i = 0; i < 4; i++) { c.moveTo(-6, i * 2.5 - 4); c.lineTo(6, i * 2.5 - 6); } c.stroke();
        break;
      case 'glyph':
        c.strokeStyle = 'rgba(90,95,120,0.5)'; c.lineWidth = 1.2;
        c.beginPath(); c.arc(0, 0, 6, 0, TAU); c.moveTo(-4, -4); c.lineTo(4, 4); c.moveTo(0, -6); c.lineTo(0, 6); c.stroke();
        break;
    }
    c.restore();
  }

  explode(x: number, y: number, r: number, dmg: number) {
    audio.explode(x, y);
    this.shake(12);
    this.noise(x, y, 700);
    this.particles.burst('ember', x, y, 60, 300, 1.2, 2, [255, 170, 80], true);
    this.particles.burst('smoke', x, y, 20, 80, 3, 6, [40, 38, 36]);
    this.scorch(x, y, r * 0.7);
    this.flash = Math.max(this.flash, 0.25);
    for (const e of this.entities) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d > r) continue;
      const k = 1 - d / r;
      const dx = (e.x - x) / (d || 1), dy = (e.y - y) / (d || 1);
      if (e.body && !e.body.isStatic) e.body.impulse(dx * k * 900 * Math.min(e.body.mass, 120), dy * k * 900 * Math.min(e.body.mass, 120));
      if (e.takeHit && (e.isCreature || e === this.player)) e.takeHit({ damage: dmg * k, kind: 'explosion', x: e.x, y: e.y, dx, dy, force: 300 * k, source: null }, this, { kind: 'body', index: 0 });
      if (e.fire && !e.fire.burning && k > 0.2) this.ignite(e);
    }
    this.add(new FirePuddle(x, y, r * 0.35, true));
  }

  ignite(e: Entity) {
    const f = e.fire;
    if (!f || f.burning) return;
    if (e.body?.inWater) return;
    f.burning = true;
    f.heat = 0;
    e.onIgnite?.(this);
    audio.ignite(e.x, e.y);
    this.noise(e.x, e.y, 160);
  }

  /** Change a tile at runtime and repaint it (floors that give way). */
  setTile(tx: number, ty: number, t: T) {
    this.map.set(tx, ty, t);
    const c = this.mapCanvas?.getContext('2d');
    if (!c) return;
    if (t === T.Chasm) {
      c.fillStyle = '#000';
      c.fillRect(tx * TILE, ty * TILE, TILE, TILE);
      c.fillStyle = 'rgba(40,36,32,0.6)';
      c.fillRect(tx * TILE, ty * TILE, TILE, 2);
    }
    this.decalCtx?.clearRect(tx * TILE, ty * TILE, TILE, TILE);
  }

  // =============================================================== perception helpers
  screenToWorld(sx: number, sy: number): [number, number] {
    const z = this.cam.zoom;
    return [(sx - window.innerWidth / 2) / z + this.cam.x, (sy - window.innerHeight / 2) / z + this.cam.y];
  }

  /** Is a world point lit by any active light that reaches it? */
  lightAt(x: number, y: number, minInt = 0.1): boolean {
    for (const L of this.activeLights) {
      const r = (L._rad ?? L.radius) * 0.75;
      if (L.intensity < minInt) continue;
      if (Math.abs(L.x - x) > r || Math.abs(L.y - y) > r) continue;
      if (Math.hypot(L.x - x, L.y - y) < r && this.map.los(L.x, L.y, x, y)) return true;
    }
    return false;
  }

  canSee(x: number, y: number): boolean {
    const p = this.player;
    if (Math.hypot(p.x - x, p.y - y) > this.viewR) return false;
    if (!this.map.los(p.x, p.y, x, y)) return false;
    return this.lightAt(x, y);
  }

  /** 0..1 how visible the player is to things in the dark. */
  playerVisibility(): number {
    const L = this.player.light!;
    if (L.radius > 60 && L.intensity > 0.3) return 1;
    return this.lightAt(this.player.x, this.player.y) ? 0.6 : 0.12;
  }

  // =============================================================== transitions
  fadeTo(target: number, speed: number, cb: (() => void) | null = null, color = '0,0,0') {
    this.fade.target = target;
    this.fade.speed = speed;
    this.fade.cb = cb;
    this.fade.color = color;
  }

  jumpIntoAbyss() {
    this.cutscene = true;
    audio.whoosh();
    this.fadeTo(1, 0.8, () => {
      this.cutscene = false;
      this.profile.runs++;
      saveProfile(this.profile);
      this.loadAbyss(1);
    });
  }

  fallDeeper() {
    this.cutscene = true;
    audio.whoosh();
    this.fadeTo(1, 0.8, () => {
      this.cutscene = false;
      this.loadAbyss(this.depth + 1);
    });
  }

  escape() {
    this.cutscene = true;
    this.flash = 1;
    audio.whoosh();
    audio.rune(12, this.player.x, this.player.y);
    this.fadeTo(1, 0.5, () => {
      this.cutscene = false;
      saveProfile(this.profile);
      this.loadTown('return');
    }, '220,230,255');
  }

  playerDied() {
    if (this.cutscene) return;
    this.cutscene = true;
    this.player.hp = 0;
    audio.heart(1.5);
    this.fadeTo(1, 0.3, () => {
      // everything you carried stays below
      const p = this.profile;
      p.inv = [];
      p.equip = { weapon: null, armor: null, light: null, art1: null, art2: null };
      p.marks = Math.floor(p.marks / 2);
      p.deaths++;
      this.cutscene = false;
      this.loadTown('wake');
    }, '30,0,0');
  }

  sleep() {
    this.cutscene = true;
    this.fadeTo(1, 0.7, () => {
      this.player.hp = this.player.maxHp;
      this.player.stamina = this.player.maxStamina;
      saveProfile(this.profile);
      this.cutscene = false;
      this.fadeTo(0, 0.4);
    });
  }

  // =============================================================== update
  update(dt: number) {
    if (this.scene === 'title') return;
    if (this.input.pressed('escape') && !this.cutscene) {
      if (this.ui.panel !== 'none' && this.ui.panel !== 'pause') this.ui.closeAll();
      else this.ui.togglePause();
    }
    if (this.paused) return;
    this.time += dt;
    // fade
    const f = this.fade;
    if (f.a !== f.target) {
      f.a = f.a < f.target ? Math.min(f.target, f.a + dt * f.speed) : Math.max(f.target, f.a - dt * f.speed);
      if (f.a === f.target && f.cb) { const cb = f.cb; f.cb = null; cb(); return; }
    }
    if (this.hitstopT > 0) { this.hitstopT -= dt; return; }
    const p = this.player;
    audio.listenerX = p.x;
    audio.listenerY = p.y;
    audio.update(this.time);
    // danger tightens the score: the nearest thing that knows where you are
    let danger = 0;
    for (const e of this.entities) {
      if (!(e instanceof Monster) || e.dead) continue;
      if (e.state !== 'hunt' && e.state !== 'attack' && e.state !== 'search') continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      danger = Math.max(danger, (1 - d / 650) * (e.state === 'search' ? 0.5 : 1));
    }
    audio.setTension(Math.max(0, danger));

    if (this.healPool > 0) { const h = Math.min(this.healPool, 7 * dt); this.healPool -= h; p.hp = Math.min(p.maxHp, p.hp + h); }
    if (this.pendingReturn > 0) { this.pendingReturn -= dt; if (this.pendingReturn <= 0 && !this.cutscene) this.escape(); }
    this.revealT = Math.max(0, this.revealT - dt);
    this.flash = Math.max(0, this.flash - dt * 1.5);

    // input that isn't the player's body
    if (!this.cutscene) {
      if (this.input.pressed('tab') || this.input.pressed('i')) this.ui.toggleInventory();
      if (this.input.pressed('n')) this.ui.toggleNotebook();
      if (this.input.pressed('e') && !this.input.uiCapture) this.tryInteract();
      if (this.input.pressed('g') && !this.input.uiCapture) this.useItemById('flare');
    }

    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (e.dead) continue;
      if (e.flashT > 0) e.flashT -= dt;
      if (e.joltT > 0) e.joltT -= dt;
      // far-off sleepers dream cheaply
      if (e instanceof Monster && (e.state === 'idle' || e.state === 'wander') && Math.abs(e.x - p.x) + Math.abs(e.y - p.y) > 1300) continue;
      e.update(dt, this);
    }
    // the abyss exhales
    if (this.scene === 'town' && Math.random() < dt * 10) {
      const a = rand(0, TAU), d = rand(0, 4.5 * TILE);
      this.particles.spawn('mote', ABYSS_CX * TILE + Math.cos(a) * d, ABYSS_CY * TILE + Math.sin(a) * d, rand(-3, 3), rand(-3, 3), rand(4, 8), rand(0.6, 1.4), [110, 130, 190], true, 0.2, 2);
    }
    this.physics.step(dt, this.map);
    this.updateFire(dt);
    this.updateChasms(dt);

    // reap
    let w = 0;
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (e.dead) {
        if (e.body) this.physics.remove(e.body);
        e.onRemove?.(this);
        if (e.fire?.light) e.fire.light = null;
        audio.stopLoop('f' + e.id);
        continue;
      }
      this.entities[w++] = e;
    }
    this.entities.length = w;

    this.particles.update(dt, (pt) => {
      if (pt.kind === 'blood') this.decal((c) => { c.fillStyle = `rgba(${pt.r},${pt.g},${pt.b},0.6)`; c.beginPath(); c.arc(pt.x, pt.y, pt.size * 0.8, 0, TAU); c.fill(); });
    });
    // motes drifting in the air: only light reveals them
    if (Math.random() < dt * 14) {
      const a = rand(0, TAU), d = rand(0, 260);
      this.particles.spawn('mote', p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, rand(-4, 4), rand(-4, 4), rand(3, 7), rand(0.5, 1), [210, 200, 180], false, 0.2);
    }

    for (const fx of this.pickFx) fx.t += dt;
    this.pickFx = this.pickFx.filter((fx) => fx.t < 1.4);

    // camera
    const [mx, my] = this.screenToWorld(this.input.mouseX, this.input.mouseY);
    const lookX = clamp((mx - p.x) * 0.18, -60, 60), lookY = clamp((my - p.y) * 0.18, -45, 45);
    const k = 1 - Math.exp(-4 * dt);
    this.cam.x += (p.x + lookX - this.cam.x) * k;
    this.cam.y += (p.y + lookY - this.cam.y) * k;
    this.cam.shake = Math.max(0, this.cam.shake - dt * 18);
  }

  private tryInteract() {
    const e = this.findInteract();
    if (e) e.interact!(this);
  }

  findInteract(): Entity | null {
    const p = this.player;
    let best: Entity | null = null, bs = Infinity;
    for (const e of this.entities) {
      if (!e.interactive || e.dead || !e.interact) continue;
      if (e.canInteract && !e.canInteract(this)) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y) - e.radius;
      if (d > e.interactRadius) continue;
      // prefer what you're facing
      const a = Math.atan2(e.y - p.y, e.x - p.x);
      const facing = Math.cos(a - p.facing);
      const score = d - facing * 12;
      if (score < bs) { bs = score; best = e; }
    }
    return best;
  }

  private updateFire(dt: number) {
    const burning: Entity[] = [];
    for (const e of this.entities) if (e.fire?.burning && !e.dead) burning.push(e);
    this.burning = burning;
    const p = this.player;
    const torch = p.hasFlame(this) ? p.handPos() : null;
    for (const e of this.entities) {
      const f = e.fire;
      if (!f || f.burning || e.dead) continue;
      let heated = false;
      for (const s of burning) {
        const sf = s.fire!;
        const reach = sf.size * 15 + e.radius + 3;
        if (Math.abs(s.x - e.x) > reach || Math.abs(s.y - e.y) > reach) continue;
        if (Math.hypot(s.x - e.x, s.y - e.y) < reach) { f.heat += dt * sf.spread; heated = true; }
      }
      if (torch) {
        const reach = e.radius + 6;
        if (Math.hypot(torch[0] - e.x, torch[1] - e.y) < reach) { f.heat += dt * 1.2; heated = true; }
      }
      if (!heated) f.heat = Math.max(0, f.heat - dt * 0.5);
      if (f.heat >= f.threshold) this.ignite(e);
    }
    for (const e of burning) {
      const f = e.fire!;
      f.fuel -= dt;
      if (e.body?.inWater && isFinite(f.fuel)) f.fuel = 0;
      if (!f.light && !e.light) f.light = makeLight(e.x, e.y, 70 + f.size * 110, [1, 0.5, 0.18], 0.9, 0.7);
      if (f.light) {
        f.light.x = e.x; f.light.y = e.y;
        if (isFinite(f.fuel)) f.light.intensity = 0.9 * clamp(f.fuel / 2, 0.2, 1);
      }
      // smoke & embers
      if (Math.random() < f.size * 0.9) this.particles.spawn('ember', e.x + rand(-6, 6) * f.size, e.y + rand(-6, 6) * f.size, rand(-15, 15), rand(-15, 15), rand(0.5, 1.4), rand(1, 2), [255, rand(100, 190), 50], true, 1, 26);
      if (Math.random() < f.size * 0.3) this.particles.spawn('smoke', e.x, e.y, rand(-6, 6), rand(-6, 6), rand(2, 4), rand(3, 6), [26, 24, 22], false, 0.6, 12);
      if (isFinite(f.fuel)) audio.loop('f' + e.id, 'fire', e.x, e.y, 0.1 * f.size);
      // it burns what touches it
      const hurtR = f.size * 12;
      for (const c of this.entities) {
        if (!c.isCreature || c.dead || !c.takeHit) continue;
        const d = Math.hypot(c.x - e.x, c.y - e.y);
        if (d < hurtR + c.radius) c.takeHit({ damage: 9 * dt, kind: 'fire', x: c.x, y: c.y, dx: 0, dy: 0, force: 0, source: e }, this, { kind: 'body', index: 0 });
      }
      if (f.fuel <= 0) {
        f.burning = false;
        f.light = null;
        audio.stopLoop('f' + e.id);
        this.particles.burst('smoke', e.x, e.y, 5, 10, 2, 4, [30, 30, 30]);
        e.onBurnOut?.(this);
      }
    }
    // the floor itself: oil, cloth, everything burns if you let it
    void Fire;
  }

  private updateChasms(dt: number) {
    const p = this.player;
    if (p.fallT > 0) {
      p.fallT += dt * 0.9;
      p.body!.vx *= 0.9; p.body!.vy *= 0.9;
      if (p.fallT >= 1 && !this.cutscene) {
        if (this.scene === 'town') this.jumpIntoAbyss();
        else this.fallDeeper();
      }
      return;
    }
    for (const e of this.entities) {
      const b = e.body;
      if (!b || b.isStatic || !b.canFall || e.dead) continue;
      if (this.map.tileAt(b.x, b.y) !== T.Chasm) continue;
      if (e === p) {
        if (this.cutscene) continue;
        p.fallT = 0.001;
        audio.whoosh();
        continue;
      }
      this.particles.burst('dust', b.x, b.y, 6, 30, 1, 2, [60, 56, 50]);
      if (e.onFall) e.onFall(this); else e.dead = true;
      if (!e.dead) e.dead = true;
      const fx = b.x, fy = b.y;
      setTimeout(() => audio.thud(fx, fy, 0.15), 1500 + Math.random() * 1500);
    }
  }

  // =============================================================== render
  render() {
    const ctx = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    if (this.scene === 'title' || !this.mapCanvas) return;
    const z = this.cam.zoom * this.dpr;
    const sh = this.cam.shake;
    const cx = this.cam.x + rand(-sh, sh) * 0.5, cy = this.cam.y + rand(-sh, sh) * 0.5;
    const ox = W / 2 - cx * z, oy = H / 2 - cy * z;
    ctx.setTransform(z, 0, 0, z, ox, oy);
    ctx.imageSmoothingEnabled = false;
    const vw = W / z, vh = H / z;
    const vx0 = cx - vw / 2, vy0 = cy - vh / 2;
    const sx = clamp(Math.floor(vx0), 0, this.mapCanvas.width), sy = clamp(Math.floor(vy0), 0, this.mapCanvas.height);
    const sw = clamp(Math.ceil(vw) + 2, 0, this.mapCanvas.width - sx), shh = clamp(Math.ceil(vh) + 2, 0, this.mapCanvas.height - sy);
    if (sw > 0 && shh > 0) {
      ctx.drawImage(this.mapCanvas, sx, sy, sw, shh, sx, sy, sw, shh);
      ctx.drawImage(this.decalCanvas!, sx, sy, sw, shh, sx, sy, sw, shh);
    }
    ctx.imageSmoothingEnabled = true;

    // entities
    const vis: Entity[] = [];
    const pad = 80;
    for (const e of this.entities) {
      if (e.x < vx0 - pad || e.x > vx0 + vw + pad || e.y < vy0 - pad || e.y > vy0 + vh + pad) continue;
      vis.push(e);
    }
    vis.sort((a, b) => a.layer - b.layer);
    // contact shadows: everything rests on something
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    for (const e of vis) {
      if (!e.body || e.layer < 1 || e.occluder) continue;
      const r = e.radius;
      ctx.beginPath(); ctx.ellipse(e.x + 1.5, e.y + 2.5, r * 1.05, r * 0.9, 0, 0, TAU); ctx.fill();
    }
    for (const e of vis) {
      const jolt = e.joltT > 0 ? (e.joltT / 0.16) ** 2 : 0;
      if (jolt) { ctx.save(); ctx.translate(e.joltX * jolt, e.joltY * jolt); }
      if (e.flashT > 0) { ctx.filter = 'invert(0.55)'; e.draw(ctx, this); ctx.filter = 'none'; }
      else e.draw(ctx, this);
      if (jolt) ctx.restore();
    }
    this.particles.draw(ctx, false);

    // ---- light
    this.renderLight(z, ox, oy, vx0, vy0, vw, vh);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'multiply';
    if (this.softLight) {
      // soften shadow edges at half resolution
      const sc = this.softCanvas, sx2 = sc.getContext('2d')!;
      if (sc.width !== this.lightCanvas.width || sc.height !== this.lightCanvas.height) { sc.width = this.lightCanvas.width; sc.height = this.lightCanvas.height; }
      sx2.filter = 'blur(1px)';
      sx2.drawImage(this.lightCanvas, 0, 0);
      sx2.filter = 'none';
      ctx.drawImage(sc, 0, 0, W, H);
    } else ctx.drawImage(this.lightCanvas, 0, 0, W, H);

    // ---- emissive, only what you can actually see
    ctx.setTransform(z, 0, 0, z, ox, oy);
    ctx.globalCompositeOperation = 'lighter';
    if (this.revealT > 0) this.drawReveal(ctx);
    ctx.save();
    pathPoly(ctx, this.losPoly);
    this.traceTops(ctx, this.losPoly, this.losTops);
    ctx.clip();
    for (const e of vis) {
      e.drawEmissive?.(ctx, this);
      // dazed: a few slow motes circle what has been left open
      if (e instanceof Monster && e.stunned > 0.3 && !e.dead) {
        const k = Math.min(1, (e.stunned - 0.3) * 2);
        for (let i = 0; i < 3; i++) {
          const ang = this.time * 3.2 + (i / 3) * TAU;
          const r = e.radius + 4;
          ctx.fillStyle = `rgba(255,235,190,${0.55 * k})`;
          ctx.beginPath(); ctx.arc(e.x + Math.cos(ang) * r, e.y + Math.sin(ang) * r * 0.5 - e.radius * 0.6, 1.3, 0, TAU); ctx.fill();
        }
      }
    }
    for (const e of this.burning) if (!(e instanceof ItemDrop) && !e.light) drawFlame(ctx, e.x, e.y, 5 + e.fire!.size * 5, this.time, e.id);
    this.particles.draw(ctx, true);
    this.drawHint(ctx);
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
    this.drawPickFx(ctx);

    // ---- post
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawPost(ctx, W, H);
  }

  private collectLights(vx0: number, vy0: number, vw: number, vh: number) {
    const out = this.activeLights;
    out.length = 0;
    for (const e of this.entities) {
      const L = e.light;
      if (L && L.enabled !== false) {
        if (!L.isStatic && e !== this.player) { L.x = e.x; L.y = e.y; }
        if (L.x + L.radius > vx0 - 200 && L.x - L.radius < vx0 + vw + 200 && L.y + L.radius > vy0 - 200 && L.y - L.radius < vy0 + vh + 200) out.push(L);
      }
      const fl = e.fire?.light;
      if (fl && e.fire!.burning && fl.x + fl.radius > vx0 && fl.x - fl.radius < vx0 + vw && fl.y + fl.radius > vy0 && fl.y - fl.radius < vy0 + vh) out.push(fl);
    }
    return out;
  }

  private occluderSegs(x: number, y: number, r: number, out: number[]) {
    for (const e of this.entities) {
      if (!e.occluder || !e.body || e.dead) continue;
      const b = e.body;
      if (Math.abs(b.x - x) > r + b.r || Math.abs(b.y - y) > r + b.hh) continue;
      // don't occlude a light from inside itself
      if (Math.abs(b.x - x) < b.r && Math.abs(b.y - y) < b.hh) continue;
      const x0 = b.x - b.r, x1 = b.x + b.r, y0 = b.y - b.hh, y1 = b.y + b.hh;
      out.push(x0, y0, x1, y0, x1, y0, x1, y1, x1, y1, x0, y1, x0, y1, x0, y0);
    }
  }

  /** Occluders are solid, so a polygon stops at their faces and their tops fall into shadow.
   *  Collect every occluder whose near face the polygon reaches, so its footprint can be added back. */
  private collectTops(poly: Float32Array, x: number, y: number, r: number, out: Entity[]) {
    out.length = 0;
    for (const e of this.entities) {
      if (!e.occluder || !e.body || e.dead) continue;
      const b = e.body;
      if (Math.abs(b.x - x) > r + b.r || Math.abs(b.y - y) > r + b.hh) continue;
      // the point of the box nearest the viewer, nudged back toward it
      const nx = clamp(x, b.x - b.r, b.x + b.r), ny = clamp(y, b.y - b.hh, b.y + b.hh);
      const d = Math.hypot(nx - x, ny - y);
      if (d > r) continue;
      if (d > 2 && !pointInPoly(poly, nx - (nx - x) / d * 1.5, ny - (ny - y) / d * 1.5)) continue;
      out.push(e);
    }
  }

  /** Append footprints as subpaths wound the same way as the polygon, so the nonzero rule
   *  unions them with it instead of punching holes or double-filling where they overlap. */
  private traceTops(ctx: CanvasRenderingContext2D, poly: Float32Array, tops: Entity[]) {
    if (!tops.length) return;
    let area = 0;
    for (let i = 0, n = poly.length; i < n; i += 2) {
      const j = (i + 2) % n;
      area += poly[i] * poly[j + 1] - poly[j] * poly[i + 1];
    }
    const cw = area > 0;
    for (const e of tops) {
      const b = e.body!;
      const x0 = b.x - b.r - 2, y0 = b.y - b.hh - 2, x1 = b.x + b.r + 2, y1 = b.y + b.hh + 2;
      ctx.moveTo(x0, y0);
      if (cw) { ctx.lineTo(x1, y0); ctx.lineTo(x1, y1); ctx.lineTo(x0, y1); }
      else { ctx.lineTo(x0, y1); ctx.lineTo(x1, y1); ctx.lineTo(x1, y0); }
      ctx.closePath();
    }
  }

  private occluderSig(x: number, y: number, r: number): number {
    let s = 0;
    for (const e of this.entities) {
      if (!e.occluder || !e.body || e.dead) continue;
      const b = e.body;
      if (Math.abs(b.x - x) > r + b.r || Math.abs(b.y - y) > r + b.hh) continue;
      s += Math.round(b.x) * 7.13 + Math.round(b.y) * 3.71 + e.id;
    }
    return s;
  }

  private polyFor(L: Light, rad: number): Float32Array {
    if (L.isStatic && L._poly && L._cx === L.x && L._cy === L.y) {
      const sig = this.occluderSig(L.x, L.y, L.radius * 1.1);
      if (sig === L._sig) return L._poly;
    }
    const segs = this.segTmp;
    segs.length = 0;
    const R = L.isStatic ? L.radius * 1.1 : rad;
    this.map.querySegments(L.x - R, L.y - R, L.x + R, L.y + R, segs);
    this.occluderSegs(L.x, L.y, R, segs);
    const poly = visibilityPolygon(L.x, L.y, R, segs, 4);
    if (L.isStatic) { L._poly = poly; L._sig = this.occluderSig(L.x, L.y, L.radius * 1.1); L._cx = L.x; L._cy = L.y; }
    return poly;
  }

  private renderLight(z: number, ox: number, oy: number, vx0: number, vy0: number, vw: number, vh: number) {
    const lc = this.lightCtx;
    const s = this.lightCanvas.width / this.canvas.width;
    lc.setTransform(1, 0, 0, 1, 0, 0);
    lc.globalCompositeOperation = 'source-over';
    const [ar, ag, ab] = this.ambient;
    lc.fillStyle = `rgb(${ar},${ag},${ab})`;
    lc.fillRect(0, 0, this.lightCanvas.width, this.lightCanvas.height);
    lc.setTransform(z * s, 0, 0, z * s, ox * s, oy * s);
    lc.globalCompositeOperation = 'lighter';
    const lights = this.collectLights(vx0, vy0, vw, vh);
    for (const L of lights) {
      const f = flicker(this.time, L.seed);
      const rad = L.radius * (1 - L.flicker * 0.06 + f * L.flicker * 0.1);
      const int = L.intensity * (1 - L.flicker * 0.22 + f * L.flicker * 0.3);
      L._rad = rad; L._int = int;
      if (int < 0.01) continue;
      const poly = this.polyFor(L, rad);
      const g = lc.createRadialGradient(L.x, L.y, 0, L.x, L.y, rad);
      const c = (k: number) => `rgb(${clamp(L.r * int * k * 255, 0, 255) | 0},${clamp(L.g * int * k * 255, 0, 255) | 0},${clamp(L.b * int * k * 255, 0, 255) | 0})`;
      g.addColorStop(0, c(1.1));
      g.addColorStop(0.25, c(0.85));
      g.addColorStop(0.55, c(0.38));
      g.addColorStop(0.8, c(0.11));
      g.addColorStop(1, 'rgb(0,0,0)');
      lc.fillStyle = g;
      pathPoly(lc, poly);
      this.collectTops(poly, L.x, L.y, rad, this.lightTops);
      this.traceTops(lc, poly, this.lightTops);
      lc.fill();
    }
    // what you cannot see is simply not there
    const p = this.player;
    const segs = this.segTmp;
    segs.length = 0;
    const vr = this.viewR + (hasArtifact(this.profile, 'sight') ? 120 : 0);
    this.map.querySegments(p.x - vr, p.y - vr, p.x + vr, p.y + vr, segs);
    this.occluderSegs(p.x, p.y, vr, segs);
    this.losPoly = visibilityPolygon(p.x, p.y, vr, segs, 7);
    lc.globalCompositeOperation = 'destination-in';
    lc.fillStyle = '#fff';
    // destination-in keeps only the last fill, so the sight mask is built as one path
    pathPoly(lc, this.losPoly);
    this.collectTops(this.losPoly, p.x, p.y, vr, this.losTops);
    this.traceTops(lc, this.losPoly, this.losTops);
    lc.fill();
    lc.globalCompositeOperation = 'destination-over';
    lc.setTransform(1, 0, 0, 1, 0, 0);
    lc.fillStyle = '#000';
    lc.fillRect(0, 0, this.lightCanvas.width, this.lightCanvas.height);
    // the Eye lets a little of the dark through
    if (hasArtifact(this.profile, 'sight')) {
      lc.globalCompositeOperation = 'lighter';
      lc.setTransform(z * s, 0, 0, z * s, ox * s, oy * s);
      lc.fillStyle = 'rgb(10,12,18)';
      pathPoly(lc, this.losPoly);
      lc.fill();
    }
    lc.globalCompositeOperation = 'source-over';
  }

  private drawReveal(ctx: CanvasRenderingContext2D) {
    const a = Math.min(1, this.revealT / 5) * 0.35;
    ctx.strokeStyle = `rgba(110,130,200,${a})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    const s = this.map.segs;
    for (let i = 0; i < this.map.segCount; i++) {
      ctx.moveTo(s[i * 4], s[i * 4 + 1]);
      ctx.lineTo(s[i * 4 + 2], s[i * 4 + 3]);
    }
    ctx.stroke();
    for (const e of this.entities) if (e.constructor.name === 'RunicCircle') { ctx.beginPath(); ctx.arc(e.x, e.y, 40, 0, TAU); ctx.stroke(); }
  }

  private drawHint(ctx: CanvasRenderingContext2D) {
    if (this.input.uiCapture || this.cutscene) return;
    const e = this.findInteract();
    if (e !== this.lastHint) this.lastHint = e;
    if (!e) return;
    // a small mark, like something remembered
    const t = this.time;
    const a = 0.35 + 0.25 * Math.sin(t * 3);
    const x = e.x, y = e.y - e.radius - 9;
    ctx.strokeStyle = `rgba(220,210,180,${a})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y - 3.5); ctx.lineTo(x + 2.5, y); ctx.lineTo(x, y + 3.5); ctx.lineTo(x - 2.5, y); ctx.closePath();
    ctx.stroke();
  }

  private drawPickFx(ctx: CanvasRenderingContext2D) {
    const p = this.player;
    for (const fx of this.pickFx) {
      const t = fx.t / 1.4;
      ctx.save();
      ctx.globalAlpha = Math.sin(t * Math.PI) * 0.9;
      ctx.translate(p.x - 6, p.y - 24 - t * 14);
      drawIcon(ctx, fx.id, 12);
      ctx.restore();
    }
  }

  private drawPost(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const p = this.player;
    // vignette
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.75)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // pain
    const hurt = clamp(1 - p.hp / p.maxHp, 0, 1);
    const pulse = hurt > 0.5 ? (Math.sin(this.time * (4 + hurt * 4)) * 0.5 + 0.5) * (hurt - 0.5) : 0;
    const red = p.hurtFlash * 0.35 + pulse * 0.5;
    if (red > 0.01) {
      const rg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.max(W, H) * 0.7);
      rg.addColorStop(0, 'rgba(90,0,0,0)');
      rg.addColorStop(1, `rgba(90,0,0,${red})`);
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
    }
    // exhaustion narrows the world
    const ex = 1 - p.stamina / p.maxStamina;
    if (ex > 0.6) {
      const eg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * (0.45 - ex * 0.2), W / 2, H / 2, Math.max(W, H) * 0.6);
      eg.addColorStop(0, 'rgba(0,0,0,0)');
      eg.addColorStop(1, `rgba(0,0,0,${(ex - 0.6) * 1.5})`);
      ctx.fillStyle = eg;
      ctx.fillRect(0, 0, W, H);
    }
    // grain
    ctx.globalAlpha = 0.045;
    ctx.globalCompositeOperation = 'overlay';
    const gx = Math.random() * 256, gy = Math.random() * 256;
    const pat = ctx.createPattern(this.grain, 'repeat')!;
    ctx.translate(-gx, -gy);
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, W + 256, H + 256);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (this.flash > 0) { ctx.fillStyle = `rgba(230,235,255,${this.flash})`; ctx.fillRect(0, 0, W, H); }
    if (this.fade.a > 0) { ctx.fillStyle = `rgba(${this.fade.color},${this.fade.a})`; ctx.fillRect(0, 0, W, H); }
  }

  // =============================================================== quests
  activeQuestIds() {
    return Object.entries(this.profile.quests).filter(([, s]) => s === 'active').map(([k]) => k);
  }
}

export { makeItem, lerp };
