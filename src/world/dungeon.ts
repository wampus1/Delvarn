import { TileMap, T, TILE, isSolidTile } from './tilemap';
import { RNG, vnoise } from '../core/math';
import type { Entity } from '../entities/entity';
import type { LevelData } from './town';
import {
  Crate, Barrel, Boulder, Chest, Brazier, Candles, Fungus, Web, Statue, Sarcophagus, Shelf, Altar, GlowPoint, RunicCircle, ItemDrop,
} from '../entities/props';
import { spawnMonster } from '../entities/monsters';
import { Door, PressurePlate, WeakFloor, BloatPod, Dropper } from '../entities/hazards';
import { Item, makeItem, ITEMS } from '../game/items';

export type RoomKind =
  | 'landing' | 'runic' | 'crypt' | 'storage' | 'pillars' | 'flooded' | 'grotto' | 'nest' | 'chasm'
  | 'shrine' | 'library' | 'collapsed' | 'forge' | 'burrow' | 'barracks' | 'gallery' | 'cavern' | 'stream'
  | 'trapped' | 'gloamden' | 'ossuary' | 'bloom';

const CAVE_KINDS = new Set<RoomKind>(['landing', 'grotto', 'nest', 'collapsed', 'burrow', 'cavern', 'stream', 'gloamden', 'bloom']);

export interface Room {
  x: number; y: number; w: number; h: number;
  kind: RoomKind;
  cave: boolean;
  cx: number; cy: number;
}

export interface Decor { x: number; y: number; kind: 'bones' | 'stain' | 'crack' | 'scratch' | 'glyph'; }

export interface DungeonData extends LevelData {
  rooms: Room[];
  decor: Decor[];
}

const MAP = 86;

export function buildDungeon(depth: number, seed: number, rollLoot: (rich: boolean) => Item): DungeonData {
  const rng = new RNG(seed);
  const map = new TileMap(MAP, MAP, T.Rock);
  const ents: Entity[] = [];
  const decor: Decor[] = [];
  const rooms: Room[] = [];

  // ------------------------------------------------ place rooms
  const target = rng.int(14, 18);
  for (let tries = 0; tries < 600 && rooms.length < target; tries++) {
    const cave = rooms.length === 0 ? true : rng.chance(0.45);
    const w = cave ? rng.int(10, 18) : rng.int(7, 15);
    const h = cave ? rng.int(10, 16) : rng.int(7, 13);
    const x = rng.int(3, MAP - w - 4), y = rng.int(3, MAP - h - 4);
    if (rooms.some((r) => x < r.x + r.w + 3 && x + w + 3 > r.x && y < r.y + r.h + 3 && y + h + 3 > r.y)) continue;
    rooms.push({ x, y, w, h, cave, kind: 'cavern', cx: Math.floor(x + w / 2), cy: Math.floor(y + h / 2) });
  }

  // ------------------------------------------------ assign kinds
  rooms[0].kind = 'landing';
  let far = 1, fd = 0;
  for (let i = 1; i < rooms.length; i++) {
    const d = Math.hypot(rooms[i].cx - rooms[0].cx, rooms[i].cy - rooms[0].cy);
    if (d > fd) { fd = d; far = i; }
  }
  rooms[far].kind = 'runic';
  const caveKinds: RoomKind[] = ['grotto', 'nest', 'collapsed', 'burrow', 'cavern', 'stream', 'chasm', 'bloom', ...(depth >= 2 ? ['gloamden' as RoomKind] : [])];
  const dungKinds: RoomKind[] = ['crypt', 'storage', 'pillars', 'flooded', 'chasm', 'shrine', 'library', 'forge', 'barracks', 'gallery', 'trapped', 'ossuary'];
  const used = new Map<RoomKind, number>();
  for (let i = 1; i < rooms.length; i++) {
    if (i === far) continue;
    const r = rooms[i];
    const pool = r.cave ? caveKinds : dungKinds;
    // prefer variety
    let k: RoomKind = rng.pick(pool);
    for (let t = 0; t < 4 && (used.get(k) ?? 0) > 0; t++) k = rng.pick(pool);
    if (k === 'shrine' && (used.get('shrine') ?? 0) > 0) k = 'storage';
    if (k === 'gloamden' && (used.get('gloamden') ?? 0) > 0) k = 'cavern';
    if (k === 'chasm' && (used.get('chasm') ?? 0) > 1) k = r.cave ? 'cavern' : 'pillars';
    used.set(k, (used.get(k) ?? 0) + 1);
    r.kind = k;
  }
  // guarantee a way further down
  if (!rooms.some((r) => r.kind === 'chasm')) {
    const cand = rooms.find((r, i) => i > 0 && i !== far);
    if (cand) cand.kind = 'chasm';
  }

  // ------------------------------------------------ carve rooms
  for (const r of rooms) {
    if (r.cave) carveCave(map, r, rng);
    else for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) map.set(x, y, T.Floor);
  }

  // ------------------------------------------------ connect (MST + extras)
  const n = rooms.length;
  const inTree = new Set<number>([0]);
  const edges: [number, number][] = [];
  while (inTree.size < n) {
    let best: [number, number] | null = null, bd = Infinity;
    for (const a of inTree) for (let b = 0; b < n; b++) {
      if (inTree.has(b)) continue;
      const d = Math.hypot(rooms[a].cx - rooms[b].cx, rooms[a].cy - rooms[b].cy);
      if (d < bd) { bd = d; best = [a, b]; }
    }
    if (!best) break;
    edges.push(best);
    inTree.add(best[1]);
  }
  for (let i = 0; i < Math.floor(n * 0.3); i++) {
    const a = rng.int(0, n - 1), b = rng.int(0, n - 1);
    if (a !== b && Math.hypot(rooms[a].cx - rooms[b].cx, rooms[a].cy - rooms[b].cy) < 40) edges.push([a, b]);
  }
  for (const [a, b] of edges) {
    const A = rooms[a], B = rooms[b];
    if (!A.cave && !B.cave) corridor(map, A.cx, A.cy, B.cx, B.cy, rng);
    else tunnel(map, A.cx, A.cy, B.cx, B.cy, rng);
  }

  // ------------------------------------------------ brick walls around built floors
  for (let y = 0; y < MAP; y++)
    for (let x = 0; x < MAP; x++) {
      if (map.get(x, y) !== T.Rock) continue;
      let built = false;
      for (let dy = -1; dy <= 1 && !built; dy++) for (let dx = -1; dx <= 1; dx++) if (map.get(x + dx, y + dy) === T.Floor) { built = true; break; }
      if (built) map.set(x, y, T.Wall);
    }

  // ------------------------------------------------ room dressing
  const occupied: [number, number][] = [];
  const free = (tx: number, ty: number, rad = 1.2) => !occupied.some(([ox, oy]) => Math.hypot(ox - tx, oy - ty) < rad);
  const px = (t: number) => t * TILE + TILE / 2;
  const spot = (r: Room, margin = 1, rad = 1.2): [number, number] | null => {
    for (let t = 0; t < 40; t++) {
      const tx = rng.int(r.x + margin, r.x + r.w - 1 - margin), ty = rng.int(r.y + margin, r.y + r.h - 1 - margin);
      const tt = map.get(tx, ty);
      if (isSolidTile(tt) || tt === T.Chasm || tt === T.Water) continue;
      // keep away from walls a little
      if (isSolidTile(map.get(tx + 1, ty)) && isSolidTile(map.get(tx - 1, ty))) continue;
      if (!free(tx, ty, rad)) continue;
      occupied.push([tx, ty]);
      return [px(tx), px(ty)];
    }
    return null;
  };
  const landing = rooms[0];
  const monsterBudget = (r: Room) => (r.kind === 'landing' ? 0 : Math.hypot(r.cx - landing.cx, r.cy - landing.cy) < 14 ? 0 : rng.int(0, 1) + (depth >= 2 ? rng.int(0, 1) : 0) + (depth >= 4 ? 1 : 0));
  const spawn = (kind: string, r: Room) => { const s = spot(r, 2, 2); if (s) ents.push(spawnMonster(kind, s[0], s[1], depth)); };
  const randomMonster = () => rng.weighted<string>([['crawler', 50], ['worm', 25], ['hollow', depth >= 2 ? 30 : 8], ['gloam', depth >= 3 ? 14 : 0]]);

  for (const r of rooms) {
    const cx = px(r.cx), cy = px(r.cy);
    switch (r.kind) {
      case 'landing': {
        ents.push(new GlowPoint(cx, cy, 160, [0.55, 0.6, 0.78], 0.55, 0.02));
        occupied.push([r.cx, r.cy]);
        for (let i = 0; i < 4; i++) { const s = spot(r); if (s) decor.push({ x: s[0], y: s[1], kind: 'stain' }); }
        if (rng.chance(0.6)) { const s = spot(r); if (s) ents.push(new ItemDrop(s[0], s[1], makeItem('torch'))); }
        break;
      }
      case 'runic': {
        for (let y = r.cy - 3; y <= r.cy + 3; y++) for (let x = r.cx - 3; x <= r.cx + 3; x++) if (Math.hypot(x - r.cx, y - r.cy) < 3.4) map.set(x, y, r.cave ? T.Moss : T.Floor);
        for (let y = r.cy - 4; y <= r.cy + 4; y++) for (let x = r.cx - 4; x <= r.cx + 4; x++) occupied.push([x, y]);
        ents.push(new RunicCircle(cx, cy));
        for (let i = 0; i < 2; i++) { const s = spot(r, 1); if (s) ents.push(new Statue(s[0], s[1])); }
        break;
      }
      case 'crypt': {
        const vertical = r.h > r.w;
        for (let i = 0; i < rng.int(3, 7); i++) {
          const s = spot(r, 2, 2.5);
          if (!s) continue;
          const occ = rng.weighted<'loot' | 'hollow' | 'empty'>([['loot', 4], ['hollow', depth >= 2 ? 3 : 1], ['empty', 4]]);
          ents.push(new Sarcophagus(s[0], s[1], vertical, occ));
        }
        for (let i = 0; i < 2; i++) { const s = spot(r); if (s) ents.push(new Candles(s[0], s[1])); }
        for (let i = 0; i < 6; i++) { const s = spot(r, 1, 0.5); if (s) decor.push({ x: s[0], y: s[1], kind: 'bones' }); }
        break;
      }
      case 'storage': {
        for (let i = 0; i < rng.int(8, 16); i++) { const s = spot(r, 1, 0.9); if (s) ents.push(new Crate(s[0], s[1], rng.range(8, 12), 0.3)); }
        for (let i = 0; i < rng.int(3, 6); i++) { const s = spot(r, 1, 0.9); if (s) ents.push(new Barrel(s[0], s[1], rng.chance(0.3))); }
        if (rng.chance(0.7)) { const s = spot(r, 1); if (s) ents.push(new Chest(s[0], s[1])); }
        break;
      }
      case 'pillars': {
        for (let y = r.y + 2; y < r.y + r.h - 1; y += 3) for (let x = r.x + 2; x < r.x + r.w - 1; x += 3) { map.set(x, y, T.Wall); occupied.push([x, y]); }
        occupied.push([r.cx, r.cy]);
        if (map.get(r.cx, r.cy) === T.Floor) ents.push(new Brazier(cx, cy, rng.chance(0.5)));
        break;
      }
      case 'flooded': {
        for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (vnoise(x * 0.3, y * 0.3, seed) > 0.32) map.set(x, y, T.Water);
        map.set(r.cx, r.cy, T.Floor);
        if (rng.chance(0.6)) { occupied.push([r.cx, r.cy]); ents.push(new Chest(cx, cy, rng.chance(0.3))); }
        spawn('worm', r);
        break;
      }
      case 'grotto': {
        for (let i = 0; i < rng.int(4, 9); i++) { const s = spot(r, 1, 2); if (s) ents.push(new Fungus(s[0], s[1])); }
        for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (map.get(x, y) === T.Dirt && rng.chance(0.6)) map.set(x, y, T.Moss);
        break;
      }
      case 'nest': {
        for (let i = 0; i < rng.int(6, 12); i++) { const s = spot(r, 1, 1.5); if (s) ents.push(new Web(s[0], s[1])); }
        for (let i = 0; i < rng.int(2, 3 + Math.min(depth, 3)); i++) spawn('crawler', r);
        if (rng.chance(0.7)) { const s = spot(r, 2); if (s) { ents.push(new Chest(s[0], s[1], true)); ents.push(new Web(s[0], s[1], 26)); } }
        for (let i = 0; i < 5; i++) { const s = spot(r, 1, 0.5); if (s) decor.push({ x: s[0], y: s[1], kind: 'bones' }); }
        break;
      }
      case 'chasm': {
        const horiz = r.w > r.h;
        for (let y = r.y + 1; y < r.y + r.h - 1; y++)
          for (let x = r.x + 1; x < r.x + r.w - 1; x++) {
            const t = map.get(x, y);
            if (isSolidTile(t)) continue;
            const d = horiz ? Math.abs(x - r.cx) : Math.abs(y - r.cy);
            if (d < 2 + vnoise(x * 0.4, y * 0.4, seed + 5) * 2.5) map.set(x, y, T.Chasm);
          }
        // a bridge, old
        const bw = rng.chance(0.5) ? 2 : 1;
        if (horiz) for (let x = r.x; x < r.x + r.w; x++) for (let k = 0; k < bw; k++) { if (map.get(x, r.cy + k) === T.Chasm) map.set(x, r.cy + k, T.Bridge); }
        else for (let y = r.y; y < r.y + r.h; y++) for (let k = 0; k < bw; k++) { if (map.get(r.cx + k, y) === T.Chasm) map.set(r.cx + k, y, T.Bridge); }
        for (let i = 0; i < rng.int(1, 3); i++) { const s = spot(r, 1, 1.5); if (s) ents.push(new Boulder(s[0], s[1])); }
        break;
      }
      case 'shrine': {
        const s = [cx, px(r.y + 2)];
        occupied.push([r.cx, r.y + 2]);
        const arts = Object.values(ITEMS).filter((d) => d.cat === 'artifact' && (d.minDepth ?? 0) <= depth + 1);
        ents.push(new Altar(s[0], s[1], makeItem(rng.pick(arts).id)));
        ents.push(new Candles(s[0] - 26, s[1] + 4), new Candles(s[0] + 26, s[1] + 4));
        for (let i = 0; i < 2; i++) { const p = spot(r, 2); if (p) ents.push(new Statue(p[0], p[1])); }
        for (let i = 0; i < 3; i++) { const p = spot(r, 1, 0.5); if (p) decor.push({ x: p[0], y: p[1], kind: 'glyph' }); }
        break;
      }
      case 'library': {
        const horiz = r.w >= r.h;
        if (horiz) for (let y = r.y + 2; y < r.y + r.h - 2; y += 3) for (let x = r.x + 2; x < r.x + r.w - 3; x += 3) { if (rng.chance(0.8)) { ents.push(new Shelf(px(x) + 12, px(y), true)); occupied.push([x, y], [x + 1, y]); } }
        else for (let x = r.x + 2; x < r.x + r.w - 2; x += 3) for (let y = r.y + 2; y < r.y + r.h - 3; y += 3) { if (rng.chance(0.8)) { ents.push(new Shelf(px(x), px(y) + 12, false)); occupied.push([x, y], [x, y + 1]); } }
        { const s = spot(r, 1); if (s) ents.push(new Candles(s[0], s[1])); }
        break;
      }
      case 'collapsed': {
        for (let i = 0; i < rng.int(4, 8); i++) { const s = spot(r, 1, 1.6); if (s) ents.push(new Boulder(s[0], s[1])); }
        for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (map.get(x, y) === T.Dirt && rng.chance(0.4)) map.set(x, y, T.Rubble);
        break;
      }
      case 'forge': {
        for (let i = 0; i < 2; i++) { const s = spot(r, 2, 2); if (s) ents.push(new Brazier(s[0], s[1], false)); }
        for (let i = 0; i < rng.int(2, 5); i++) { const s = spot(r, 1); if (s) ents.push(new Crate(s[0], s[1], 9, 0.4)); }
        { const s = spot(r, 1); if (s) ents.push(new Chest(s[0], s[1], true, [rollWeapon(rng, depth)])); }
        for (let i = 0; i < 4; i++) { const s = spot(r, 1, 0.5); if (s) decor.push({ x: s[0], y: s[1], kind: 'stain' }); }
        break;
      }
      case 'burrow': {
        for (let i = 0; i < rng.int(1, 3); i++) spawn('worm', r);
        for (let i = 0; i < 6; i++) { const s = spot(r, 1, 0.5); if (s) decor.push({ x: s[0], y: s[1], kind: 'scratch' }); }
        break;
      }
      case 'barracks': {
        for (let i = 0; i < rng.int(3, 6); i++) { const s = spot(r, 1, 1.5); if (s) ents.push(new Crate(s[0], s[1], 8, 0.4)); }
        { const s = spot(r, 1); if (s) ents.push(new Chest(s[0], s[1], false)); }
        if (depth >= 1 && rng.chance(0.6)) spawn('hollow', r);
        for (let i = 0; i < 3; i++) { const s = spot(r, 1, 0.5); if (s) decor.push({ x: s[0], y: s[1], kind: 'bones' }); }
        break;
      }
      case 'gallery': {
        for (let i = 0; i < rng.int(4, 8); i++) { const s = spot(r, 2, 2.4); if (s) ents.push(new Statue(s[0], s[1])); }
        { const s = spot(r, 1); if (s) ents.push(new Candles(s[0], s[1])); }
        break;
      }
      case 'cavern': {
        for (let i = 0; i < rng.int(0, 3); i++) { const s = spot(r, 1, 1.5); if (s) ents.push(new Boulder(s[0], s[1])); }
        if (rng.chance(0.4)) { const s = spot(r, 1); if (s) ents.push(new Fungus(s[0], s[1])); }
        break;
      }
      case 'trapped': {
        // the chest is real. so is everything between you and it
        const back = spot(r, 1, 2);
        if (back) ents.push(new Chest(back[0], back[1], true));
        for (let i = 0; i < rng.int(6, 11); i++) { const s = spot(r, 1, 1.1); if (s) ents.push(new PressurePlate(s[0], s[1])); }
        for (let i = 0; i < 4; i++) { const s = spot(r, 1, 0.5); if (s) decor.push({ x: s[0], y: s[1], kind: 'bones' }); }
        break;
      }
      case 'gloamden': {
        // nothing burns here. nothing has, for a long time
        for (let i = 0; i < rng.int(2, 3 + Math.min(2, depth - 2)); i++) spawn('gloam', r);
        { const s = spot(r, 2); if (s) ents.push(new ItemDrop(s[0], s[1], makeItem('gem', rng.int(1, 3)))); }
        for (let i = 0; i < 5; i++) { const s = spot(r, 1, 0.5); if (s) decor.push({ x: s[0], y: s[1], kind: 'scratch' }); }
        break;
      }
      case 'ossuary': {
        // a prize on a floor that should not hold it
        occupied.push([r.cx, r.cy]);
        ents.push(new Chest(cx, cy, true));
        for (let y = r.cy - 2; y <= r.cy + 2; y++)
          for (let x = r.cx - 2; x <= r.cx + 2; x++) {
            if (x === r.cx && y === r.cy) continue;
            if (map.get(x, y) === T.Floor && rng.chance(0.5)) { ents.push(new WeakFloor(x, y)); occupied.push([x, y]); }
          }
        for (let i = 0; i < 8; i++) { const s = spot(r, 1, 0.5); if (s) decor.push({ x: s[0], y: s[1], kind: 'bones' }); }
        { const s = spot(r, 1); if (s) ents.push(new Candles(s[0], s[1])); }
        break;
      }
      case 'bloom': {
        for (let i = 0; i < rng.int(4, 8); i++) { const s = spot(r, 1, 1.6); if (s) ents.push(new BloatPod(s[0], s[1])); }
        for (let i = 0; i < rng.int(1, 3); i++) { const s = spot(r, 1, 2); if (s) ents.push(new Fungus(s[0], s[1])); }
        for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (map.get(x, y) === T.Dirt && rng.chance(0.4)) map.set(x, y, T.Moss);
        break;
      }
      case 'stream': {
        let sx = r.x + 1, sy = r.cy;
        for (let i = 0; i < r.w * 2; i++) {
          for (let dy = -1; dy <= 0; dy++) if (!isSolidTile(map.get(sx, sy + dy))) map.set(sx, sy + dy, T.Water);
          sx += rng.chance(0.7) ? 1 : 0;
          sy += rng.int(-1, 1);
          sy = Math.max(r.y + 1, Math.min(r.y + r.h - 2, sy));
          if (sx >= r.x + r.w - 1) break;
        }
        if (rng.chance(0.5)) spawn('worm', r);
        break;
      }
    }
    // general population
    if (r.kind !== 'landing' && r.kind !== 'nest' && r.kind !== 'burrow') {
      const nb = monsterBudget(r);
      for (let i = 0; i < nb; i++) spawn(randomMonster(), r);
    }
    // something waits above
    if (r.kind !== 'landing' && r.kind !== 'runic' && rng.chance(Math.min(0.35, 0.08 + depth * 0.06))) { const s = spot(r, 1, 1.5); if (s) ents.push(new Dropper(s[0], s[1], depth)); }
    // a weak patch of floor, here and there
    if (!r.cave && r.kind !== 'landing' && rng.chance(0.15)) { const s = spot(r, 1, 1); if (s) ents.push(new WeakFloor(Math.floor(s[0] / TILE), Math.floor(s[1] / TILE))); }
    // scattered things; light is rare
    if (r.kind !== 'landing' && rng.chance(0.12)) { const s = spot(r, 1); if (s) ents.push(new ItemDrop(s[0], s[1], makeItem('torch'))); }
    if (rng.chance(0.18)) { const s = spot(r, 1); if (s) ents.push(new ItemDrop(s[0], s[1], rollLoot(false))); }
    if (rng.chance(0.15) && r.kind !== 'runic') { const s = spot(r, 1); if (s) ents.push(new Chest(s[0], s[1], rng.chance(0.2))); }
    for (let i = 0; i < 2; i++) { const s = spot(r, 1, 0.3); if (s && rng.chance(0.5)) decor.push({ x: s[0], y: s[1], kind: rng.pick(['crack', 'stain', 'scratch'] as const) }); }
  }

  // ------------------------------------------------ doors at the mouths of built rooms
  const doorAt = new Set<number>();
  for (const r of rooms) {
    if (r.cave || r.kind === 'landing') continue;
    const tryDoor = (x: number, y: number, vertical: boolean) => {
      if (map.get(x, y) !== T.Floor || doorAt.has(y * MAP + x)) return;
      const sideA = vertical ? map.get(x, y - 1) : map.get(x - 1, y);
      const sideB = vertical ? map.get(x, y + 1) : map.get(x + 1, y);
      if (sideA !== T.Wall || sideB !== T.Wall) return;
      if (!free(x, y, 1)) return;
      if (!rng.chance(0.45)) return;
      doorAt.add(y * MAP + x);
      occupied.push([x, y]);
      ents.push(new Door(px(x), px(y), vertical));
    };
    for (let x = r.x; x < r.x + r.w; x++) { tryDoor(x, r.y - 1, false); tryDoor(x, r.y + r.h, false); }
    for (let y = r.y; y < r.y + r.h; y++) { tryDoor(r.x - 1, y, true); tryDoor(r.x + r.w, y, true); }
  }

  // ------------------------------------------------ prune unreachable pockets
  const seen = new Uint8Array(MAP * MAP);
  const stack = [landing.cy * MAP + landing.cx];
  seen[stack[0]] = 1;
  while (stack.length) {
    const c = stack.pop()!;
    const x = c % MAP, y = (c / MAP) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!map.inBounds(nx, ny)) continue;
      const k = ny * MAP + nx;
      if (seen[k] || isSolidTile(map.get(nx, ny))) continue;
      seen[k] = 1;
      stack.push(k);
    }
  }
  for (let i = 0; i < MAP * MAP; i++) if (!seen[i] && !isSolidTile(map.tiles[i])) map.tiles[i] = T.Rock;
  const reachable = ents.filter((e) => seen[Math.floor(e.y / TILE) * MAP + Math.floor(e.x / TILE)]);

  map.chamfer();
  map.buildSegments();
  const amb = Math.max(2, 7 - depth);
  return {
    map, entities: reachable, rooms, decor,
    spawnX: px(landing.cx), spawnY: px(landing.cy),
    ambient: [amb, amb, amb + 2],
    returnX: 0, returnY: 0,
  };
}

function rollWeapon(rng: RNG, depth: number): Item {
  const pool = Object.values(ITEMS).filter((d) => (d.cat === 'weapon' || d.cat === 'armor') && (d.minDepth ?? 0) <= depth + 1);
  return makeItem(rng.pick(pool).id);
}

function carveCave(map: TileMap, r: Room, rng: RNG) {
  const w = r.w, h = r.h;
  let g = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = rng.chance(0.56) ? 1 : 0;
  const at = (a: Uint8Array, x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : a[y * w + x]);
  for (let it = 0; it < 4; it++) {
    const ng = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) c += at(g, x + dx, y + dy);
      ng[y * w + x] = c >= 5 ? 1 : 0;
    }
    g = ng;
  }
  // always open the heart
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const x = Math.floor(w / 2) + dx, y = Math.floor(h / 2) + dy;
    if (x >= 0 && y >= 0 && x < w && y < h) g[y * w + x] = 1;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y * w + x]) map.set(r.x + x, r.y + y, T.Dirt);
}

function corridor(map: TileMap, x0: number, y0: number, x1: number, y1: number, rng: RNG) {
  const wide = rng.chance(0.35);
  const carve = (x: number, y: number) => {
    if (map.get(x, y) === T.Rock || map.get(x, y) === T.Wall) map.set(x, y, T.Floor);
    if (wide && (map.get(x + 1, y + 1) === T.Rock || map.get(x + 1, y + 1) === T.Wall)) map.set(x + 1, y + 1, T.Floor);
  };
  if (rng.chance(0.5)) {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) carve(x, y0);
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) carve(x1, y);
  } else {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) carve(x0, y);
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) carve(x, y1);
  }
}

function tunnel(map: TileMap, x0: number, y0: number, x1: number, y1: number, rng: RNG) {
  let x = x0, y = y0;
  for (let guard = 0; guard < 600; guard++) {
    for (let dy = -1; dy <= 0; dy++) for (let dx = -1; dx <= 0; dx++) {
      const t = map.get(x + dx, y + dy);
      if (t === T.Rock || t === T.Wall) map.set(x + dx, y + dy, T.Dirt);
    }
    if (x === x1 && y === y1) break;
    if (rng.chance(0.25)) { x += rng.int(-1, 1); y += rng.int(-1, 1); }
    else if (Math.abs(x1 - x) > Math.abs(y1 - y) || (Math.abs(x1 - x) === Math.abs(y1 - y) && rng.chance(0.5))) x += Math.sign(x1 - x);
    else y += Math.sign(y1 - y);
    x = Math.max(2, Math.min(MAP - 3, x));
    y = Math.max(2, Math.min(MAP - 3, y));
  }
}
