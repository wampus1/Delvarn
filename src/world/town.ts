import { TileMap, T, TILE } from './tilemap';
import { RNG, vnoise } from '../core/math';
import type { Entity } from '../entities/entity';
import { Crate, Barrel, Brazier, Lamppost, GlowPoint, Bed, StashChest, Dummy, Shelf, Candles, Web, Boulder } from '../entities/props';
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

  // ground
  for (let y = 2; y < H - 2; y++)
    for (let x = 2; x < W - 2; x++) {
      const n = vnoise(x * 0.15, y * 0.15, 7);
      map.set(x, y, n < 0.45 ? T.Dirt : T.Grass);
    }
  // the town wall, fallen in places
  for (let x = 2; x < W - 2; x++) { map.set(x, 2, T.Wall); map.set(x, H - 3, T.Wall); }
  for (let y = 2; y < H - 2; y++) { map.set(2, y, T.Wall); map.set(W - 3, y, T.Wall); }

  const road = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (map.get(x, y) !== T.Wall) map.set(x, y, T.Cobble);
  };
  road(3, 34, W - 4, 37);
  road(46, 3, 49, H - 4);
  road(3, 14, W - 4, 15);
  road(3, 56, W - 4, 57);
  road(20, 3, 21, H - 4);
  road(74, 3, 75, H - 4);

  // plaza and the abyss
  const cx = ABYSS_CX, cy = ABYSS_CY;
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

  // lots between roads
  const xs: [number, number][] = [[4, 19], [23, 45], [51, 73], [77, W - 5]];
  const ys: [number, number][] = [[4, 13], [17, 33], [39, 55], [59, H - 5]];
  const lots: Rect[] = [];
  for (const [x0, x1] of xs) for (const [y0, y1] of ys) {
    // split wide cells
    if (x1 - x0 > 16) {
      const mid = Math.floor((x0 + x1) / 2);
      lots.push({ x: x0, y: y0, w: mid - x0, h: y1 - y0 + 1 }, { x: mid + 1, y: y0, w: x1 - mid, h: y1 - y0 + 1 });
    } else lots.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  const free = lots.filter((l) => {
    const lx = l.x + l.w / 2, ly = l.y + l.h / 2;
    return Math.hypot(lx - cx, ly - cy) > 14;
  });
  free.sort((a, b) => Math.hypot(a.x + a.w / 2 - cx, a.y + a.h / 2 - cy) - Math.hypot(b.x + b.w / 2 - cx, b.y + b.h / 2 - cy));
  const roles = ['shop', 'smith', 'yard', 'archive', 'home'];

  let spawnX = 0, spawnY = 0;
  free.forEach((lot, i) => {
    const role = roles[i] ?? 'abandoned';
    if (role === 'yard') {
      buildYard(map, ents, lot);
      return;
    }
    const bw = Math.min(lot.w - 2, rng.int(8, 12)), bh = Math.min(lot.h - 2, rng.int(7, 10));
    if (bw < 5 || bh < 5) return;
    const bx = lot.x + rng.int(1, Math.max(1, lot.w - bw - 1)), by = lot.y + rng.int(1, Math.max(1, lot.h - bh - 1));
    const r: Rect = { x: bx, y: by, w: bw, h: bh };
    const abandoned = role === 'abandoned';
    const door = buildHouse(map, r, rng, abandoned);
    const inX = px(door[0] + door[2]), inY = px(door[1] + door[3]);
    const ccx = px(r.x + r.w / 2), ccy = px(r.y + r.h / 2);
    if (role === 'shop') {
      ents.push(new Npc(ccx, ccy, 'hedda', 'apron', Math.atan2(inY - ccy, inX - ccx)));
      ents.push(new GlowPoint(ccx, ccy - 6, 150, [1, 0.7, 0.4], 0.7, 0.2));
      ents.push(new Crate(px(r.x + 1.5), px(r.y + 1.5), 9, 0), new Barrel(px(r.x + r.w - 2), px(r.y + 1.5)), new Barrel(px(r.x + r.w - 2), px(r.y + 2.6), true));
      ents.push(new Lamppost(inX, inY + (door[3] > 0 ? 18 : door[3] < 0 ? -18 : 0), true));
    } else if (role === 'smith') {
      const fx = px(r.x + 2), fy = px(r.y + 2);
      ents.push(new Brazier(fx, fy, true));
      ents.push(new Npc(fx + 30, fy + 10, 'brann', 'smith', 0));
      ents.push(new GlowPoint(ccx, ccy, 120, [1, 0.45, 0.2], 0.6, 0.4));
      ents.push(new Crate(px(r.x + r.w - 2), px(r.y + r.h - 2), 10, 0));
    } else if (role === 'archive') {
      ents.push(new Npc(ccx, ccy, 'ilse', 'archivist', Math.atan2(inY - ccy, inX - ccx)));
      for (let k = 1; k < r.w - 2; k += 3) ents.push(new Shelf(px(r.x + k + 0.5), px(r.y + 1) + 2, true));
      ents.push(new Candles(ccx + 20, ccy + 10), new Candles(ccx - 22, ccy - 4));
    } else if (role === 'home') {
      ents.push(new Bed(px(r.x + 1) + 6, px(r.y + 2)));
      ents.push(new StashChest(px(r.x + r.w - 2), px(r.y + 1) + 4));
      ents.push(new Candles(px(r.x + r.w - 2), px(r.y + r.h - 2)));
      spawnX = px(r.x + 2) + 8; spawnY = px(r.y + 3);
    } else {
      // left as they left it
      for (let k = 0; k < rng.int(1, 4); k++) ents.push(new Crate(px(r.x + rng.int(1, r.w - 2)), px(r.y + rng.int(1, r.h - 2)), rng.range(7, 11), 0.15));
      if (rng.chance(0.5)) ents.push(new Web(px(r.x + 1), px(r.y + 1), rng.range(14, 22)));
      if (rng.chance(0.3)) ents.push(new Boulder(px(r.x + rng.int(1, r.w - 2)), px(r.y + rng.int(1, r.h - 2)), 11));
    }
  });

  // wanderer at the lip of the abyss
  ents.push(new Npc(px(cx + 5), px(cy + 5), 'wanderer', 'wanderer', Math.atan2(cy - (cy + 5), cx - (cx + 5))));
  ents.push(new Npc(px(cx - 9), px(cy - 4), 'pim', 'child', 0));

  // street lamps, some long dead
  for (let x = 6; x < W - 6; x += 9) {
    if (Math.abs(x - cx) < 12) continue;
    ents.push(new Lamppost(px(x), px(33), rng.chance(0.5)));
  }
  for (let y = 6; y < H - 6; y += 9) {
    if (Math.abs(y - cy) < 12) continue;
    ents.push(new Lamppost(px(45), px(y), rng.chance(0.45)));
  }

  map.buildSegments();
  return { map, entities: ents, spawnX, spawnY, ambient: [16, 18, 28], returnX: px(cx), returnY: px(cy + 8) };
}

function buildHouse(map: TileMap, r: Rect, rng: RNG, abandoned: boolean): [number, number, number, number] {
  for (let y = r.y; y < r.y + r.h; y++)
    for (let x = r.x; x < r.x + r.w; x++) {
      const edge = x === r.x || y === r.y || x === r.x + r.w - 1 || y === r.y + r.h - 1;
      map.set(x, y, edge ? T.Wall : abandoned && rng.chance(0.15) ? T.Rubble : T.Wood);
    }
  // door toward the abyss
  const ccx = r.x + r.w / 2, ccy = r.y + r.h / 2;
  const dx = ABYSS_CX - ccx, dy = ABYSS_CY - ccy;
  let door: [number, number, number, number];
  if (Math.abs(dx) > Math.abs(dy)) {
    const x = dx > 0 ? r.x + r.w - 1 : r.x;
    const y = Math.floor(ccy);
    map.set(x, y, T.Wood); map.set(x, y - 1, T.Wood);
    door = [x, y, dx > 0 ? 1 : -1, 0];
  } else {
    const y = dy > 0 ? r.y + r.h - 1 : r.y;
    const x = Math.floor(ccx);
    map.set(x, y, T.Wood); map.set(x - 1, y, T.Wood);
    door = [x, y, 0, dy > 0 ? 1 : -1];
  }
  if (abandoned) {
    // walls have given way
    const holes = rng.int(0, 3);
    for (let i = 0; i < holes; i++) {
      const side = rng.int(0, 3);
      const x = side < 2 ? rng.int(r.x + 1, r.x + r.w - 2) : side === 2 ? r.x : r.x + r.w - 1;
      const y = side >= 2 ? rng.int(r.y + 1, r.y + r.h - 2) : side === 0 ? r.y : r.y + r.h - 1;
      map.set(x, y, T.Rubble);
    }
  }
  return door;
}

function buildYard(map: TileMap, ents: Entity[], lot: Rect) {
  const px = (tx: number) => tx * TILE + TILE / 2;
  const r = { x: lot.x + 1, y: lot.y + 1, w: Math.min(14, lot.w - 2), h: Math.min(11, lot.h - 2) };
  for (let y = r.y; y < r.y + r.h; y++)
    for (let x = r.x; x < r.x + r.w; x++) {
      const edge = x === r.x || y === r.y || x === r.x + r.w - 1 || y === r.y + r.h - 1;
      map.set(x, y, edge ? T.Fence : T.Dirt);
    }
  const ccx = r.x + r.w / 2, ccy = r.y + r.h / 2;
  const gapX = ABYSS_CX > ccx ? r.x + r.w - 1 : r.x;
  for (let y = Math.floor(ccy) - 1; y <= Math.floor(ccy) + 1; y++) map.set(gapX, y, T.Dirt);
  ents.push(new Dummy(px(r.x + 3), px(r.y + 3)), new Dummy(px(r.x + 6), px(r.y + 3)), new Dummy(px(r.x + 9), px(r.y + 3)));
  ents.push(new Crate(px(r.x + 3), px(r.y + r.h - 3), 10, 0), new Crate(px(r.x + 4), px(r.y + r.h - 3), 8, 0));
  ents.push(new Barrel(px(r.x + 7), px(r.y + r.h - 3)), new Barrel(px(r.x + 8), px(r.y + r.h - 3), true));
  ents.push(new Brazier(px(ccx), px(ccy + 1), true));
}
