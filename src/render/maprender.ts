import { TileMap, T, TILE, isSolidTile, CHAMFER_TRI } from '../world/tilemap';
import { hash2, vnoise } from '../core/math';

type RGB = [number, number, number];
const BASE: Record<number, RGB> = {
  [T.Rock]: [22, 20, 19],
  [T.Wall]: [34, 31, 29],
  [T.Floor]: [92, 86, 76],
  [T.Water]: [22, 34, 42],
  [T.Chasm]: [0, 0, 0],
  [T.Rubble]: [78, 70, 60],
  [T.Wood]: [82, 62, 42],
  [T.Cobble]: [84, 80, 74],
  [T.Grass]: [52, 60, 44],
  [T.Dirt]: [72, 63, 52],
  [T.Moss]: [52, 66, 54],
  [T.Fence]: [60, 55, 46],
  [T.Bridge]: [70, 52, 34],
};

/** Pre-render the static tile layer once per level. */
export function renderMap(map: TileMap, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = map.w * TILE;
  c.height = map.h * TILE;
  const ctx = c.getContext('2d')!;
  const fill = (x: number, y: number, w: number, h: number, rgb: RGB, k = 1) => {
    ctx.fillStyle = `rgb(${rgb[0] * k | 0},${rgb[1] * k | 0},${rgb[2] * k | 0})`;
    ctx.fillRect(x, y, w, h);
  };
  for (let ty = 0; ty < map.h; ty++)
    for (let tx = 0; tx < map.w; tx++) {
      let t = map.get(tx, ty);
      const x = tx * TILE, y = ty * TILE;
      const h = hash2(tx, ty, seed);
      const n = 0.85 + vnoise(tx * 0.35, ty * 0.35, seed) * 0.3;
      // fences and bridges sit on something
      const under = t === T.Fence ? T.Dirt : t;
      if (t === T.Fence) t = T.Fence;
      fill(x, y, TILE, TILE, BASE[under === T.Fence ? T.Dirt : under], n);
      switch (t) {
        case T.Floor: {
          // flagstones
          ctx.strokeStyle = 'rgba(20,18,16,0.55)';
          ctx.lineWidth = 1;
          const off = (ty % 2) * 12;
          ctx.beginPath();
          ctx.moveTo(x, y + 0.5); ctx.lineTo(x + TILE, y + 0.5);
          ctx.moveTo(x + ((off + 6) % TILE) + 0.5, y); ctx.lineTo(x + ((off + 6) % TILE) + 0.5, y + TILE);
          ctx.stroke();
          if (h < 0.15) { ctx.beginPath(); ctx.moveTo(x + 4, y + 6); ctx.lineTo(x + 12, y + 14); ctx.lineTo(x + 10, y + 20); ctx.stroke(); }
          break;
        }
        case T.Wood: {
          ctx.strokeStyle = 'rgba(25,17,10,0.7)';
          ctx.lineWidth = 1;
          for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x, y + k * 6 + 0.5); ctx.lineTo(x + TILE, y + k * 6 + 0.5); ctx.stroke(); }
          ctx.beginPath(); ctx.moveTo(x + (h * TILE | 0) + 0.5, y); ctx.lineTo(x + (h * TILE | 0) + 0.5, y + 6); ctx.stroke();
          break;
        }
        case T.Cobble: {
          for (let k = 0; k < 5; k++) {
            const sx = x + hash2(tx * 5 + k, ty, seed + 1) * TILE, sy = y + hash2(tx, ty * 5 + k, seed + 2) * TILE;
            fill(sx - 3, sy - 2, 6, 4, BASE[T.Cobble], 0.7 + hash2(k, tx + ty, 3) * 0.2);
          }
          break;
        }
        case T.Grass: {
          ctx.strokeStyle = 'rgba(30,38,24,0.8)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const sx = x + hash2(tx * 7 + k, ty, seed) * TILE, sy = y + hash2(tx, ty * 7 + k, seed) * TILE;
            ctx.moveTo(sx, sy); ctx.lineTo(sx + 1, sy - 3);
          }
          ctx.stroke();
          break;
        }
        case T.Rubble: {
          for (let k = 0; k < 5; k++) {
            const sx = x + hash2(tx * 3 + k, ty, seed + 4) * TILE, sy = y + hash2(tx, ty * 3 + k, seed + 5) * TILE;
            fill(sx - 2, sy - 2, 3 + k % 3, 3, [40, 37, 34]);
          }
          break;
        }
        case T.Moss: case T.Dirt: {
          for (let k = 0; k < 3; k++) {
            const sx = x + hash2(tx * 3 + k, ty, seed + 8) * TILE, sy = y + hash2(tx, ty * 3 + k, seed + 9) * TILE;
            fill(sx, sy, 2, 2, BASE[t], 0.7);
          }
          break;
        }
        case T.Water: {
          ctx.strokeStyle = 'rgba(70,90,100,0.25)';
          ctx.beginPath();
          ctx.moveTo(x + 3, y + 8 + h * 6); ctx.quadraticCurveTo(x + 12, y + 5 + h * 6, x + 21, y + 8 + h * 6);
          ctx.stroke();
          break;
        }
        case T.Chasm: {
          // edges crumble into nothing
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nt = map.get(tx + dx, ty + dy);
            if (nt === T.Chasm || isSolidTile(nt)) continue;
            const g = ctx.createLinearGradient(x + TILE / 2 + dx * TILE / 2, y + TILE / 2 + dy * TILE / 2, x + TILE / 2 - dx * 2, y + TILE / 2 - dy * 2);
            g.addColorStop(0, 'rgba(40,36,32,1)');
            g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = g;
            ctx.fillRect(x, y, TILE, TILE);
          }
          break;
        }
        case T.Bridge: {
          fill(x, y, TILE, TILE, [0, 0, 0]);
          const vertical = map.get(tx, ty - 1) === T.Bridge || map.get(tx, ty + 1) === T.Bridge || !(map.get(tx - 1, ty) === T.Bridge || map.get(tx + 1, ty) === T.Bridge);
          for (let k = 0; k < 4; k++) {
            if (hash2(tx + k, ty * 4 + k, seed) < 0.08) continue; // a missing plank
            if (vertical) fill(x + 2, y + k * 6 + 1, TILE - 4, 4, BASE[T.Bridge], 0.8 + hash2(k, tx, ty) * 0.3);
            else fill(x + k * 6 + 1, y + 2, 4, TILE - 4, BASE[T.Bridge], 0.8 + hash2(k, tx, ty) * 0.3);
          }
          break;
        }
        case T.Fence: {
          fill(x + 8, y + 8, 8, 8, [40, 34, 26]);
          ctx.strokeStyle = '#2e271d';
          ctx.lineWidth = 2;
          ctx.beginPath();
          if (map.get(tx + 1, ty) === T.Fence) { ctx.moveTo(x + 12, y + 12); ctx.lineTo(x + TILE, y + 12); }
          if (map.get(tx - 1, ty) === T.Fence) { ctx.moveTo(x + 12, y + 12); ctx.lineTo(x, y + 12); }
          if (map.get(tx, ty + 1) === T.Fence) { ctx.moveTo(x + 12, y + 12); ctx.lineTo(x + 12, y + TILE); }
          if (map.get(tx, ty - 1) === T.Fence) { ctx.moveTo(x + 12, y + 12); ctx.lineTo(x + 12, y); }
          // diagonal neighbours (round railings)
          for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
            if (map.get(tx + dx, ty + dy) === T.Fence && map.get(tx + dx, ty) !== T.Fence && map.get(tx, ty + dy) !== T.Fence) { ctx.moveTo(x + 12, y + 12); ctx.lineTo(x + 12 + dx * 12, y + 12 + dy * 12); }
          }
          ctx.stroke();
          break;
        }
        case T.Wall: {
          ctx.strokeStyle = 'rgba(10,9,8,0.9)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let k = 0; k < 3; k++) {
            const yy = y + k * 8 + 0.5;
            ctx.moveTo(x, yy); ctx.lineTo(x + TILE, yy);
            const o = (k + ty) % 2 ? 6 : 18;
            ctx.moveTo(x + o + 0.5, yy); ctx.lineTo(x + o + 0.5, yy + 8);
          }
          ctx.stroke();
          break;
        }
        case T.Rock: {
          const sh = map.shapeAt(tx, ty);
          if (sh) {
            // the open half shows the ground beside it
            const ny = sh <= 2 ? ty - 1 : ty + 1;
            const nb = map.get(tx, ny);
            fill(x, y, TILE, TILE, BASE[nb] ?? BASE[T.Dirt], n);
            const tri = CHAMFER_TRI[sh];
            ctx.fillStyle = `rgb(${BASE[T.Rock][0] * n | 0},${BASE[T.Rock][1] * n | 0},${BASE[T.Rock][2] * n | 0})`;
            ctx.beginPath();
            ctx.moveTo(x + tri[0] * TILE, y + tri[1] * TILE);
            ctx.lineTo(x + tri[2] * TILE, y + tri[3] * TILE);
            ctx.lineTo(x + tri[4] * TILE, y + tri[5] * TILE);
            ctx.closePath(); ctx.fill();
          }
          ctx.fillStyle = 'rgba(40,37,34,0.6)';
          for (let k = 0; k < 3; k++) {
            const sx = x + hash2(tx * 3 + k, ty, seed + 11) * TILE, sy = y + hash2(tx, ty * 3 + k, seed + 12) * TILE;
            ctx.fillRect(sx, sy, 3, 2);
          }
          break;
        }
      }
    }
  // rims: the thin face of stone that light can catch
  for (let ty = 0; ty < map.h; ty++)
    for (let tx = 0; tx < map.w; tx++) {
      const t = map.get(tx, ty);
      if (t !== T.Rock && t !== T.Wall) continue;
      const x = tx * TILE, y = ty * TILE;
      const sh = map.shapeAt(tx, ty);
      const col = t === T.Wall ? 'rgba(96,88,78,0.9)' : 'rgba(78,72,64,0.9)';
      ctx.fillStyle = col;
      const open = (dx: number, dy: number) => !isSolidTile(map.get(tx + dx, ty + dy));
      if (sh) {
        const tri = CHAMFER_TRI[sh];
        // diagonal face
        const [ax, ay, bx, by] = sh === 1 || sh === 4 ? [0, 0, 1, 1] : [1, 0, 0, 1];
        void tri;
        ctx.strokeStyle = col;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(x + ax * TILE, y + ay * TILE); ctx.lineTo(x + bx * TILE, y + by * TILE); ctx.stroke();
        continue;
      }
      const R = 3;
      if (open(0, -1)) ctx.fillRect(x, y, TILE, R);
      if (open(0, 1)) ctx.fillRect(x, y + TILE - R, TILE, R);
      if (open(-1, 0)) ctx.fillRect(x, y, R, TILE);
      if (open(1, 0)) ctx.fillRect(x + TILE - R, y, R, TILE);
    }
  // grain over everything
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const g = (Math.random() - 0.5) * 14;
    d[i] += g; d[i + 1] += g; d[i + 2] += g;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
