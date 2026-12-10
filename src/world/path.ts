import { TileMap, TILE, T } from './tilemap';

/** Grid A* with a binary heap. Returns world-space waypoints (tile centres) or null. */
export function findPath(map: TileMap, sx: number, sy: number, tx: number, ty: number, maxNodes = 3000): number[] | null {
  const W = map.w, H = map.h;
  const s = Math.floor(sy / TILE) * W + Math.floor(sx / TILE);
  const gx = Math.floor(tx / TILE), gy = Math.floor(ty / TILE);
  if (!map.walkable(gx, gy)) return null;
  const goal = gy * W + gx;
  if (s === goal) return [tx, ty];
  const gScore = new Map<number, number>();
  const came = new Map<number, number>();
  const heap: [number, number][] = [];
  const push = (n: number, f: number) => {
    heap.push([f, n]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = (): number => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top[1];
  };
  const h = (n: number) => {
    const x = n % W, y = (n / W) | 0;
    const dx = Math.abs(x - gx), dy = Math.abs(y - gy);
    return Math.max(dx, dy) + 0.41 * Math.min(dx, dy);
  };
  gScore.set(s, 0);
  push(s, h(s));
  let expanded = 0;
  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.41], [1, -1, 1.41], [-1, 1, 1.41], [-1, -1, 1.41]];
  while (heap.length && expanded++ < maxNodes) {
    const cur = pop();
    if (cur === goal) {
      const out: number[] = [];
      let c: number | undefined = cur;
      while (c !== undefined && c !== s) {
        out.push((c % W) * TILE + TILE / 2, ((c / W) | 0) * TILE + TILE / 2);
        c = came.get(c);
      }
      const pts: number[] = [];
      for (let i = out.length - 2; i >= 0; i -= 2) pts.push(out[i], out[i + 1]);
      return pts;
    }
    const cx = cur % W, cy = (cur / W) | 0;
    const g0 = gScore.get(cur)!;
    for (const [dx, dy, cost] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (!map.walkable(nx, ny)) continue;
      if (dx && dy && (!map.walkable(cx + dx, cy) || !map.walkable(cx, cy + dy))) continue;
      const n = ny * W + nx;
      const extra = map.get(nx, ny) === T.Water ? 2 : 0;
      const ng = g0 + cost + extra;
      const old = gScore.get(n);
      if (old !== undefined && old <= ng) continue;
      gScore.set(n, ng);
      came.set(n, cur);
      push(n, ng + h(n));
    }
  }
  return null;
}

/** True if a straight walk between two points crosses no wall or chasm. */
export function clearWalk(map: TileMap, x0: number, y0: number, x1: number, y1: number, r = 6): boolean {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.ceil(d / 8);
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    for (const [ox, oy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
      if (!map.walkable(Math.floor((x + ox) / TILE), Math.floor((y + oy) / TILE))) return false;
    }
  }
  return true;
}
