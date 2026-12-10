export const TILE = 24;

export const enum T {
  Rock = 0,
  Wall = 1,
  Floor = 2,
  Water = 3,
  Chasm = 4,
  Rubble = 5,
  Wood = 6,
  Cobble = 7,
  Grass = 8,
  Dirt = 9,
  Moss = 10,
  Fence = 11,
  Bridge = 12,
}

const SOLID = new Uint8Array(32);
const OPAQUE = new Uint8Array(32);
SOLID[T.Rock] = SOLID[T.Wall] = SOLID[T.Fence] = 1;
OPAQUE[T.Rock] = OPAQUE[T.Wall] = 1;

export const isSolidTile = (t: number) => SOLID[t] === 1;
export const isOpaqueTile = (t: number) => OPAQUE[t] === 1;
export const isWalkable = (t: number) => !SOLID[t] && t !== T.Chasm;

const BUCKET = 8;
export const CHAMFER_OPEN: Record<number, string[]> = { 1: ['n', 'e'], 2: ['n', 'w'], 3: ['s', 'e'], 4: ['s', 'w'] };
/** Solid triangle of a chamfered tile in unit coordinates. */
export const CHAMFER_TRI: Record<number, number[]> = {
  1: [0, 0, 1, 1, 0, 1],
  2: [1, 0, 1, 1, 0, 1],
  3: [0, 0, 1, 0, 0, 1],
  4: [0, 0, 1, 0, 1, 1],
}; // tiles per segment bucket

/** Grid of tiles plus merged occluding wall segments for raycasting. */
export class TileMap {
  tiles: Uint8Array;
  /** 0 = full tile; 1..4 = a rock tile cut diagonally (open NE, NW, SE, SW) */
  shape: Uint8Array;
  /** Flat segment array: x1,y1,x2,y2 per segment. */
  segs: Float32Array = new Float32Array(0);
  segCount = 0;
  private buckets: number[][] = [];
  private bw = 0;
  private bh = 0;
  private stamp: Uint32Array = new Uint32Array(0);
  private stampId = 1;

  constructor(public w: number, public h: number, fill: T = T.Rock) {
    this.tiles = new Uint8Array(w * h).fill(fill);
    this.shape = new Uint8Array(w * h);
  }

  inBounds(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return T.Rock;
    return this.tiles[y * this.w + x];
  }
  set(x: number, y: number, t: T) {
    if (this.inBounds(x, y)) this.tiles[y * this.w + x] = t;
  }
  tileAt(px: number, py: number) {
    return this.get(Math.floor(px / TILE), Math.floor(py / TILE));
  }
  solidAt(px: number, py: number) {
    return isSolidTile(this.tileAt(px, py));
  }
  opaque(x: number, y: number) {
    return isOpaqueTile(this.get(x, y));
  }

  shapeAt(x: number, y: number) {
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : this.shape[y * this.w + x];
  }

  /** Opacity as seen from one side of the tile ('n','s','e','w'). Chamfered tiles are open on their cut sides. */
  private opqSide(x: number, y: number, side: string) {
    if (!this.opaque(x, y)) return false;
    const sh = this.shapeAt(x, y);
    if (!sh) return true;
    const open = CHAMFER_OPEN[sh];
    return !open.includes(side);
  }

  /** Cut convex rock corners diagonally so caves read as natural stone. */
  chamfer() {
    const solid = (x: number, y: number) => isSolidTile(this.get(x, y));
    for (let y = 1; y < this.h - 1; y++)
      for (let x = 1; x < this.w - 1; x++) {
        if (this.get(x, y) !== T.Rock) continue;
        const n = !solid(x, y - 1), s = !solid(x, y + 1), e = !solid(x + 1, y), w = !solid(x - 1, y);
        let sh = 0;
        if (n && e && !s && !w && !solid(x + 1, y - 1)) sh = 1;
        else if (n && w && !s && !e && !solid(x - 1, y - 1)) sh = 2;
        else if (s && e && !n && !w && !solid(x + 1, y + 1)) sh = 3;
        else if (s && w && !n && !e && !solid(x - 1, y + 1)) sh = 4;
        this.shape[y * this.w + x] = sh;
      }
  }

  /** Build merged edges between opaque and non-opaque tiles. */
  buildSegments() {
    const out: number[] = [];
    const W = this.w, H = this.h;
    // Horizontal edges: between row y-1 and y
    for (let y = 0; y <= H; y++) {
      let runTop = -1; // edge where opaque is above, open below (faces down)
      let runBot = -1; // opaque below, open above
      for (let x = 0; x <= W; x++) {
        const above = x < W ? this.opqSide(x, y - 1, 's') : false;
        const below = x < W ? this.opqSide(x, y, 'n') : false;
        const faceDown = x < W && above && !below && y < H;
        const faceUp = x < W && below && !above && y > 0;
        if (faceDown) { if (runTop < 0) runTop = x; } else if (runTop >= 0) { out.push(runTop * TILE, y * TILE, x * TILE, y * TILE); runTop = -1; }
        if (faceUp) { if (runBot < 0) runBot = x; } else if (runBot >= 0) { out.push(runBot * TILE, y * TILE, x * TILE, y * TILE); runBot = -1; }
      }
    }
    for (let x = 0; x <= W; x++) {
      let runL = -1, runR = -1;
      for (let y = 0; y <= H; y++) {
        const left = y < H ? this.opqSide(x - 1, y, 'e') : false;
        const right = y < H ? this.opqSide(x, y, 'w') : false;
        const a = y < H && left && !right && x < W;
        const b = y < H && right && !left && x > 0;
        if (a) { if (runL < 0) runL = y; } else if (runL >= 0) { out.push(x * TILE, runL * TILE, x * TILE, y * TILE); runL = -1; }
        if (b) { if (runR < 0) runR = y; } else if (runR >= 0) { out.push(x * TILE, runR * TILE, x * TILE, y * TILE); runR = -1; }
      }
    }
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const sh = this.shape[y * W + x];
        if (!sh) continue;
        const x0 = x * TILE, y0 = y * TILE, x1 = x0 + TILE, y1 = y0 + TILE;
        if (sh === 1 || sh === 4) out.push(x0, y0, x1, y1);
        else out.push(x1, y0, x0, y1);
      }
    this.segs = new Float32Array(out);
    this.segCount = out.length / 4;
    this.bw = Math.ceil(W / BUCKET);
    this.bh = Math.ceil(H / BUCKET);
    this.buckets = Array.from({ length: this.bw * this.bh }, () => []);
    const bs = BUCKET * TILE;
    for (let i = 0; i < this.segCount; i++) {
      const x1 = out[i * 4], y1 = out[i * 4 + 1], x2 = out[i * 4 + 2], y2 = out[i * 4 + 3];
      const bx0 = Math.max(0, Math.floor((Math.min(x1, x2) - 1) / bs)), bx1 = Math.min(this.bw - 1, Math.floor((Math.max(x1, x2) + 1) / bs));
      const by0 = Math.max(0, Math.floor((Math.min(y1, y2) - 1) / bs)), by1 = Math.min(this.bh - 1, Math.floor((Math.max(y1, y2) + 1) / bs));
      for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++) this.buckets[by * this.bw + bx].push(i);
    }
    this.stamp = new Uint32Array(this.segCount);
  }

  /** Append segments overlapping AABB to out (flat). */
  querySegments(x0: number, y0: number, x1: number, y1: number, out: number[]) {
    const bs = BUCKET * TILE;
    const id = ++this.stampId;
    const bx0 = Math.max(0, Math.floor(x0 / bs)), bx1 = Math.min(this.bw - 1, Math.floor(x1 / bs));
    const by0 = Math.max(0, Math.floor(y0 / bs)), by1 = Math.min(this.bh - 1, Math.floor(y1 / bs));
    const s = this.segs;
    for (let by = by0; by <= by1; by++)
      for (let bx = bx0; bx <= bx1; bx++) {
        const b = this.buckets[by * this.bw + bx];
        for (let k = 0; k < b.length; k++) {
          const i = b[k];
          if (this.stamp[i] === id) continue;
          this.stamp[i] = id;
          const ax = s[i * 4], ay = s[i * 4 + 1], bx2 = s[i * 4 + 2], by2 = s[i * 4 + 3];
          if (Math.max(ax, bx2) < x0 || Math.min(ax, bx2) > x1 || Math.max(ay, by2) < y0 || Math.min(ay, by2) > y1) continue;
          out.push(ax, ay, bx2, by2);
        }
      }
  }

  /** Line of sight through opaque tiles (grid DDA). */
  los(x0: number, y0: number, x1: number, y1: number): boolean {
    let tx = Math.floor(x0 / TILE), ty = Math.floor(y0 / TILE);
    const ex = Math.floor(x1 / TILE), ey = Math.floor(y1 / TILE);
    const dx = x1 - x0, dy = y1 - y0;
    const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
    const tDeltaX = dx !== 0 ? Math.abs(TILE / dx) : Infinity;
    const tDeltaY = dy !== 0 ? Math.abs(TILE / dy) : Infinity;
    let tMaxX = dx !== 0 ? ((stepX > 0 ? (tx + 1) * TILE - x0 : x0 - tx * TILE) / Math.abs(dx)) : Infinity;
    let tMaxY = dy !== 0 ? ((stepY > 0 ? (ty + 1) * TILE - y0 : y0 - ty * TILE) / Math.abs(dy)) : Infinity;
    let guard = 0;
    while ((tx !== ex || ty !== ey) && guard++ < 400) {
      if (tMaxX < tMaxY) { tMaxX += tDeltaX; tx += stepX; } else { tMaxY += tDeltaY; ty += stepY; }
      if (tx === ex && ty === ey) return true;
      if (this.opaque(tx, ty)) return false;
    }
    return true;
  }

  /** Walkability for monster pathing (no chasm, no water preference handled by cost). */
  walkable(x: number, y: number) {
    return isWalkable(this.get(x, y));
  }
}
