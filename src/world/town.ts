import { TileMap, T, TILE } from './tilemap';
import { RNG, vnoise } from '../core/math';
import type { Entity } from '../entities/entity';
import { Crate, Barrel, Brazier, Lamppost, GlowPoint, Bed, StashChest, Dummy, Shelf, Candles, Web, Boulder, Altar } from '../entities/props';
import { Sign, Stall, Anvil, Rack, Table, Grave, Tree, Well, Pillar, Cart, Woodpile } from '../entities/decor';
import { Npc } from '../entities/npc';

export interface LevelData {
  map: TileMap;
  entities: Entity[];
  spawnX: number;
  spawnY: number;
  ambient: [number, number, number];
  /** where you land coming back from below */
  returnX: number;
  returnY: number;
  rooms?: unknown;
}

interface Rect { x: number; y: number; w: number; h: number; }

export const TOWN_W = 96, TOWN_H = 72;
export const ABYSS_CX = 48, ABYSS_CY = 36;

export function buildTown(): LevelData {
  const rng = new RNG(1123);
  const map = new TileMap(TOWN_W, TOWN_H, T.Rock);
  const ents: Entity[] = [];
  const W = TOWN_W, H = TOWN_H;
  const px = (tx: number) => tx * TILE + TILE / 2;
  const cx = ABYSS_CX, cy = ABYSS_CY;

  // ground
  for (let y = 2; y < H - 2; y++)
    for (let x = 2; x < W - 2; x++) {
      const n = vnoise(x * 0.15, y * 0.15, 7);
      map.set(x, y, n < 0.45 ? T.Dirt : T.Grass);
    }
  // the town wall, fallen in places
  for (let x = 2; x < W - 2; x++) { map.set(x, 2, T.Wall); map.set(x, H - 3, T.Wall); }
  for (let y = 2; y < H - 2; y++) { map.set(2, y, T.Wall); map.set(W - 3, y, T.Wall); }
  for (const [x, y] of [[30, 2], [31, 2], [W - 3, 50], [W - 3, 51], [2, 20], [64, H - 3]]) map.set(x, y, T.Rubble);

  const road = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (map.get(x, y) !== T.Wall) map.set(x, y, T.Cobble);
  };
  /** a worn lane: cobbles along a path, ragged at the edges */
  const lane = (pts: number[]) => {
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const [x0, y0, x1, y1] = [pts[i], pts[i + 1], pts[i + 2], pts[i + 3]];
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
      for (let k = 0; k <= n; k++) {
        const x = x0 + ((x1 - x0) * k) / n, y = y0 + ((y1 - y0) * k) / n;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const tx = Math.round(x + dx * 0.7), ty = Math.round(y + dy * 0.7);
          const edge = dx !== 0 || dy !== 0;
          if (edge && vnoise(tx * 0.9, ty * 0.9, 3) < 0.4) continue;
          if (map.get(tx, ty) === T.Grass || map.get(tx, ty) === T.Dirt) map.set(tx, ty, T.Cobble);
        }
      }
    }
  };
  road(3, 34, W - 4, 37);
  road(46, 3, 49, H - 4);
  lane([16, 20, 16, 27, 24, 31, 30, 33]);
  lane([36, 24, 42, 25, 45, 26]);
  lane([65, 32, 65, 33]);
  lane([84, 13, 84, 22, 76, 29, 72, 33]);
  lane([64, 38, 64, 41]);
  lane([36, 47, 41, 47, 45, 50]);
  lane([14, 38, 14, 56]);
  lane([50, 58, 58, 60, 74, 58, 81, 52]);

  // plaza and the abyss
  for (let y = cy - 13; y <= cy + 13; y++)
    for (let x = cx - 13; x <= cx + 13; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d < 11.5) map.set(x, y, T.Cobble);
      if (d < 4.8) map.set(x, y, T.Chasm);
      else if (d < 6.0 && d >= 5.1) {
        const a = Math.atan2(y + 0.5 - cy, x + 0.5 - cx);
        // the railing has a gap. it has always had a gap
        if (Math.abs(a - Math.PI / 2) > 0.38) map.set(x, y, T.Fence);
      }
    }
  ents.push(new GlowPoint(cx * TILE, cy * TILE, 150, [0.35, 0.45, 0.8], 0.55, 0, 0.6));
  ents.push(new Brazier(px(cx - 3), px(cy + 7), true));
  ents.push(new Brazier(px(cx + 3), px(cy + 7), true));

  // ---------------------------------------------------------------- the archive: a long hall with a porch
  house(map, rng, [{ x: 7, y: 5, w: 17, h: 10 }, { x: 12, y: 14, w: 7, h: 6 }], T.Floor, [[15, 19], [16, 19]]);
  for (const sx of [9.5, 13, 18, 21.5]) ents.push(new Shelf(px(sx), px(6) + 2, true));
  for (const sx of [9.5, 21.5]) ents.push(new Shelf(px(sx), px(10), true));
  ents.push(new Table(px(15.5), px(10.5), 20, 10, 'papers'));
  ents.push(new Npc(px(15.5), px(13), 'ilse', 'archivist', Math.PI / 2));
  ents.push(new Candles(px(8.2), px(13)), new Candles(px(22.6), px(13)));
  ents.push(new GlowPoint(px(15.5), px(11), 140, [1, 0.75, 0.45], 0.55, 0.15));
  ents.push(new Pillar(px(11), px(20.5)), new Pillar(px(20), px(20.5)));
  ents.push(new Sign(px(19.2), px(19) + 8, 'book', 1));

  // ---------------------------------------------------------------- a house that burned
  house(map, rng, [{ x: 29, y: 5, w: 9, h: 7 }], T.Wood, [[33, 11]], 0.4, 3);
  ents.push(new Table(px(31.5), px(8), 12, 8), new Boulder(px(35), px(9), 10), new Web(px(30), px(6), 16));

  // ---------------------------------------------------------------- the smithy and its open forge
  house(map, rng, [{ x: 27, y: 21, w: 9, h: 8 }], T.Floor, [[35, 24], [35, 25]]);
  for (let y = 20; y <= 27; y++) for (let x = 36; x <= 41; x++) map.set(x, y, T.Floor);
  ents.push(new Brazier(px(38.2), px(21.2), true));
  ents.push(new Barrel(px(40.6), px(20.8)));
  ents.push(new Anvil(px(38.8), px(24.8)));
  ents.push(new Npc(px(40.8), px(23.4), 'brann', 'smith', Math.PI));
  ents.push(new GlowPoint(px(38.5), px(22.5), 130, [1, 0.45, 0.2], 0.6, 0.4));
  ents.push(new Rack(px(32), px(22) + 2), new Table(px(29.4), px(26), 9, 12, 'tools'), new Crate(px(33.5), px(26.6), 8, 0));
  ents.push(new Woodpile(px(31.5), px(20) - 2));
  ents.push(new Sign(px(36) + 4, px(27.6), 'anvil', 1));

  // ---------------------------------------------------------------- Hedda's shop: an L with a storeroom
  house(map, rng, [{ x: 60, y: 22, w: 11, h: 10 }, { x: 66, y: 16, w: 5, h: 7 }], T.Wood, [[63, 31], [64, 31]]);
  ents.push(new Npc(px(63.5), px(26.5), 'hedda', 'apron', Math.PI / 2));
  ents.push(new Table(px(67), px(27), 10, 16, 'mugs'));
  ents.push(new Shelf(px(62.5), px(23) + 2, true));
  ents.push(new Crate(px(67.5), px(17.5), 9, 0), new Barrel(px(69.2), px(17.6)), new Barrel(px(69.2), px(19), true), new Crate(px(67.4), px(19.5), 7, 0));
  ents.push(new GlowPoint(px(64), px(27), 150, [1, 0.7, 0.4], 0.7, 0.2));
  ents.push(new Stall(px(60.6), px(32.6)));
  ents.push(new Sign(px(66.2), px(32.2), 'lantern', 1));
  ents.push(new Lamppost(px(68.5), px(32.6), true));

  // ---------------------------------------------------------------- the house left to you, its garden gone to seed
  house(map, rng, [{ x: 77, y: 6, w: 9, h: 7 }, { x: 77, y: 12, w: 4, h: 4 }], T.Wood, [[83, 12], [84, 12]]);
  ents.push(new Bed(px(78) + 6, px(8) + 2));
  ents.push(new StashChest(px(83.6), px(7) + 4));
  ents.push(new Table(px(81), px(10), 10, 7, 'papers'));
  ents.push(new Candles(px(78.5), px(13.8)));
  ents.push(new Woodpile(px(88), px(7)));
  for (let x = 86; x <= 91; x++) { map.set(x, 13, T.Fence); map.set(x, 19, T.Fence); }
  for (let y = 13; y <= 19; y++) if (y !== 16 && y !== 15) map.set(86, y, T.Fence);
  for (let y = 13; y <= 19; y++) map.set(91, y, T.Fence);
  for (let y = 14; y <= 18; y++) for (let x = 87; x <= 90; x++) map.set(x, y, T.Dirt);
  ents.push(new Tree(px(89), px(22), 40));
  const spawnX = px(83), spawnY = px(8.5);

  // ---------------------------------------------------------------- boarded up, and nobody says why
  house(map, rng, [{ x: 59, y: 5, w: 11, h: 8 }], T.Wood, []);
  ents.push(new Crate(px(61), px(7), 9, 0.3), new Crate(px(66), px(10), 10, 0.3), new Web(px(68), px(6), 20));
  ents.push(new Sign(px(70) + 4, px(13), 'none', 1));

  // north, between the roads
  house(map, rng, [{ x: 38, y: 7, w: 7, h: 8 }], T.Wood, [[44, 11], [44, 12]], 0.2, 2);
  ents.push(new Crate(px(40), px(9), 8, 0.2));
  house(map, rng, [{ x: 51, y: 6, w: 7, h: 6 }, { x: 51, y: 11, w: 4, h: 4 }], T.Wood, [[51, 13], [51, 12]], 0.15, 1);
  ents.push(new Table(px(54), px(8), 10, 7), new Barrel(px(56), px(9.5)));
  ents.push(new Tree(px(28), px(15), 38), new Tree(px(57), px(19), 34));

  // ---------------------------------------------------------------- west
  house(map, rng, [{ x: 4, y: 23, w: 8, h: 8 }], T.Wood, [[11, 27], [11, 28]], 0.3, 2);
  ents.push(new Crate(px(6), px(25), 9, 0.2), new Web(px(5), px(24), 18));
  ents.push(new Tree(px(18), px(30), 44), new Cart(px(9), px(32.6)));

  // ---------------------------------------------------------------- the yard
  buildYard(map, ents, { x: 22, y: 41, w: 15, h: 12 });

  // a house fallen in on itself
  house(map, rng, [{ x: 4, y: 40, w: 9, h: 9 }, { x: 4, y: 48, w: 5, h: 5 }], T.Wood, [[12, 43], [12, 44]], 0.45, 4);
  ents.push(new Boulder(px(7), px(43), 12), new Boulder(px(9), px(46), 9), new Crate(px(6), px(50), 8, 0.2));

  // ---------------------------------------------------------------- the graves
  for (let x = 4; x <= 21; x++) { map.set(x, 57, x === 12 || x === 13 ? T.Dirt : T.Fence); map.set(x, 67, T.Fence); }
  for (let y = 57; y <= 67; y++) { map.set(4, y, T.Fence); map.set(21, y, T.Fence); }
  for (let gx = 6; gx <= 19; gx += 3)
    for (let gy = 59; gy <= 64; gy += 4) {
      if (Math.abs(gx - 12.5) < 1 || rng.chance(0.15)) continue;
      ents.push(new Grave(px(gx), px(gy), rng.int(0, 2), rng.range(-0.25, 0.25)));
    }
  ents.push(new Tree(px(18.5), px(65.5), 42), new Candles(px(9), px(61)));

  // a cottage by the graves
  house(map, rng, [{ x: 26, y: 58, w: 9, h: 7 }], T.Wood, [[30, 58], [31, 58]], 0.1, 0);
  ents.push(new Bed(px(27) + 6, px(61) + 4), new Table(px(32.5), px(62), 9, 7, 'mugs'));
  ents.push(new Tree(px(39), px(55), 36));

  // ---------------------------------------------------------------- the tavern, shut
  house(map, rng, [{ x: 58, y: 42, w: 15, h: 10 }, { x: 58, y: 51, w: 6, h: 5 }], T.Wood, [[64, 42], [65, 42]]);
  ents.push(new Table(px(61), px(45.5), 14, 9, 'mugs'), new Table(px(68), px(45.5), 14, 9, 'mugs'), new Table(px(66), px(49.3), 18, 8, 'mugs'));
  ents.push(new Brazier(px(71), px(49.5), false));
  ents.push(new Barrel(px(59.6), px(52.5)), new Barrel(px(61), px(52.6)), new Barrel(px(59.6), px(54)), new Woodpile(px(70.4), px(43.4)));
  ents.push(new Sign(px(66.6), px(41), 'mug', 1));

  // east
  house(map, rng, [{ x: 78, y: 42, w: 9, h: 8 }], T.Wood, [[78, 45], [78, 46]], 0.3, 2);
  ents.push(new Crate(px(84), px(44), 10, 0.2), new Crate(px(84.6), px(47), 8, 0.2));
  ents.push(new Tree(px(90), px(39), 40), new Tree(px(76), px(26), 36));

  // ---------------------------------------------------------------- the chapel, roofless
  house(map, rng, [{ x: 74, y: 56, w: 13, h: 10 }, { x: 79, y: 53, w: 4, h: 4 }], T.Floor, [[80, 53], [81, 53]], 0.25, 3);
  ents.push(new Pillar(px(77), px(59), true), new Pillar(px(84), px(59)), new Pillar(px(77), px(63)), new Pillar(px(84), px(63), true));
  ents.push(new Altar(px(80.5), px(64), null), new Candles(px(78.5), px(64)), new Candles(px(82.6), px(64.2)));
  ents.push(new Sign(px(83) + 4, px(52.5), 'bell', 1));

  // the square to the south: a well, and a cart nobody came back for
  ents.push(new Well(px(54), px(61)));
  ents.push(new Cart(px(42), px(62)));

  // wanderer at the lip of the abyss; the boy on the plaza
  ents.push(new Npc(px(cx + 5), px(cy + 5), 'wanderer', 'wanderer', Math.atan2(cy - (cy + 5), cx - (cx + 5))));
  ents.push(new Npc(px(cx - 9), px(cy - 4), 'pim', 'child', 0));

  // street lamps, some long dead
  for (const x of [8, 18, 27, 36, 78, 87]) ents.push(new Lamppost(px(x), px(33), rng.chance(0.55)));
  for (const x of [13, 23, 32, 70, 80, 89]) ents.push(new Lamppost(px(x), px(38), rng.chance(0.45)));
  for (const y of [7, 17, 55, 65]) ents.push(new Lamppost(px(45), px(y), rng.chance(0.5)));
  for (const y of [12, 22, 51, 61]) ents.push(new Lamppost(px(50), px(y), rng.chance(0.5)));

  // nothing may stand in a wall
  const keep = ents.filter((e) => {
    const b = e.body;
    if (!b) return true;
    const hw = b.shape === 'box' ? b.r : b.r, hh = b.shape === 'box' ? b.hh : b.r;
    for (let y = Math.floor((b.y - hh + 1) / TILE); y <= Math.floor((b.y + hh - 1) / TILE); y++)
      for (let x = Math.floor((b.x - hw + 1) / TILE); x <= Math.floor((b.x + hw - 1) / TILE); x++) {
        const t = map.get(x, y);
        if (t === T.Wall || t === T.Rock || t === T.Fence || t === T.Chasm) {
          console.warn('town: removed', e.constructor.name, 'stuck at', x, y);
          return false;
        }
      }
    return true;
  });

  map.buildSegments();
  return { map, entities: keep, spawnX, spawnY, ambient: [16, 18, 28], returnX: px(cx), returnY: px(cy + 8) };
}

/**
 * A building from a union of rectangles: the outline becomes wall, the rest floor.
 * `ruin` is the share of floor that has fallen to rubble; `holes` breaks the walls.
 */
function house(map: TileMap, rng: RNG, rects: Rect[], floor: T, doors: [number, number][], ruin = 0, holes = 0) {
  const inside = (x: number, y: number) => rects.some((r) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h);
  const walls: [number, number][] = [];
  for (const r of rects)
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) {
        let edge = false;
        for (let dy = -1; dy <= 1 && !edge; dy++) for (let dx = -1; dx <= 1; dx++) if (!inside(x + dx, y + dy)) { edge = true; break; }
        if (edge) { map.set(x, y, T.Wall); walls.push([x, y]); }
        else map.set(x, y, ruin > 0 && rng.chance(ruin) ? T.Rubble : floor);
      }
  for (const [x, y] of doors) map.set(x, y, floor);
  for (let i = 0; i < holes; i++) {
    const [x, y] = walls[rng.int(0, walls.length - 1)];
    // corners hold; only straight runs give way
    const straight = (map.get(x - 1, y) === T.Wall && map.get(x + 1, y) === T.Wall) || (map.get(x, y - 1) === T.Wall && map.get(x, y + 1) === T.Wall);
    if (straight) map.set(x, y, T.Rubble);
  }
}

function buildYard(map: TileMap, ents: Entity[], r: Rect) {
  const px = (tx: number) => tx * TILE + TILE / 2;
  for (let y = r.y; y < r.y + r.h; y++)
    for (let x = r.x; x < r.x + r.w; x++) {
      const edge = x === r.x || y === r.y || x === r.x + r.w - 1 || y === r.y + r.h - 1;
      map.set(x, y, edge ? T.Fence : T.Dirt);
    }
  const gx = r.x + r.w - 1, gy = r.y + Math.floor(r.h / 2);
  for (let y = gy - 1; y <= gy + 1; y++) map.set(gx, y, T.Dirt);
  ents.push(new Dummy(px(r.x + 3), px(r.y + 3)), new Dummy(px(r.x + 6.5), px(r.y + 3)), new Dummy(px(r.x + 10), px(r.y + 3)));
  ents.push(new Crate(px(r.x + 2), px(r.y + r.h - 3), 10, 0), new Crate(px(r.x + 3.2), px(r.y + r.h - 2.4), 8, 0));
  ents.push(new Barrel(px(r.x + 6), px(r.y + r.h - 2.4)), new Barrel(px(r.x + 7.2), px(r.y + r.h - 2.4), true));
  ents.push(new Rack(px(r.x + 11), px(r.y + r.h - 2) + 4));
  ents.push(new Brazier(px(r.x + 8), px(r.y + 7), true));
}
