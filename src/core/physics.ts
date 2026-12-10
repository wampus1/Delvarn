import { TileMap, TILE, isSolidTile, T, CHAMFER_TRI } from '../world/tilemap';
import type { Entity } from '../entities/entity';

export type Shape = 'circle' | 'box';

export class Body {
  vx = 0;
  vy = 0;
  invMass: number;
  /** linear damping per second (friction against the floor) */
  drag = 5;
  restitution = 0.15;
  /** extra drag applied this frame (webs, water) */
  extraDrag = 0;
  angle = 0;
  av = 0;
  /** does it collide with other bodies */
  collides = true;
  /** does it collide with fences (small things fly over) */
  hitsFences = true;
  canFall = true;
  falling = 0; // >0 while falling into a chasm
  inWater = false;
  owner: Entity | null = null;
  /** last impact speed against something; used for sounds/damage */
  impact = 0;
  touchingWall = false;

  constructor(
    public x: number,
    public y: number,
    public shape: Shape,
    public r: number, // radius or half-width
    public mass: number,
    public hh = r, // half-height for boxes
  ) {
    this.invMass = mass > 0 && isFinite(mass) ? 1 / mass : 0;
  }

  get isStatic() {
    return this.invMass === 0;
  }
  impulse(ix: number, iy: number) {
    this.vx += ix * this.invMass;
    this.vy += iy * this.invMass;
  }
  get speed() {
    return Math.hypot(this.vx, this.vy);
  }
  left() { return this.shape === 'circle' ? this.x - this.r : this.x - this.r; }
  right() { return this.x + this.r; }
}

export class Physics {
  bodies: Body[] = [];

  add(b: Body) {
    this.bodies.push(b);
    return b;
  }
  remove(b: Body) {
    const i = this.bodies.indexOf(b);
    if (i >= 0) this.bodies.splice(i, 1);
  }

  step(dt: number, map: TileMap) {
    const sub = 2;
    const h = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (const b of this.bodies) {
        if (b.isStatic || b.falling > 0) continue;
        const tile = map.tileAt(b.x, b.y);
        b.inWater = tile === T.Water;
        const drag = b.drag + b.extraDrag + (b.inWater ? 4 : 0);
        const f = Math.exp(-drag * h);
        b.vx *= f;
        b.vy *= f;
        b.av *= Math.exp(-3 * h);
        b.x += b.vx * h;
        b.y += b.vy * h;
        b.angle += b.av * h;
        b.touchingWall = false;
        this.collideTiles(b, map);
      }
      this.collidePairs();
    }
    for (const b of this.bodies) b.extraDrag = 0;
  }

  private collideTiles(b: Body, map: TileMap) {
    const r = b.r, hh = b.shape === 'box' ? b.hh : b.r;
    const x0 = Math.floor((b.x - r) / TILE), x1 = Math.floor((b.x + r) / TILE);
    const y0 = Math.floor((b.y - hh) / TILE), y1 = Math.floor((b.y + hh) / TILE);
    for (let ty = y0; ty <= y1; ty++)
      for (let tx = x0; tx <= x1; tx++) {
        const t = map.get(tx, ty);
        if (!isSolidTile(t)) continue;
        if (t === T.Fence && !b.hitsFences) continue;
        const rx = tx * TILE, ry = ty * TILE;
        const sh = map.shapeAt(tx, ty);
        if (sh && b.shape === 'circle') {
          this.circleTri(b, rx, ry, CHAMFER_TRI[sh]);
          continue;
        }
        if (b.shape === 'circle') {
          const cx = Math.max(rx, Math.min(b.x, rx + TILE));
          const cy = Math.max(ry, Math.min(b.y, ry + TILE));
          let dx = b.x - cx, dy = b.y - cy;
          const d2 = dx * dx + dy * dy;
          if (d2 >= r * r) continue;
          let d = Math.sqrt(d2);
          if (d < 1e-4) {
            // centre inside tile: push out along shortest axis
            const l = b.x - rx, rr = rx + TILE - b.x, u = b.y - ry, dd = ry + TILE - b.y;
            const m = Math.min(l, rr, u, dd);
            if (m === l) { dx = -1; dy = 0; d = -l; } else if (m === rr) { dx = 1; dy = 0; d = -rr; } else if (m === u) { dx = 0; dy = -1; d = -u; } else { dx = 0; dy = 1; d = -dd; }
            const pen = r - d;
            b.x += dx * pen; b.y += dy * pen;
            this.bounce(b, dx, dy);
            continue;
          }
          const nx = dx / d, ny = dy / d;
          const pen = r - d;
          b.x += nx * pen;
          b.y += ny * pen;
          this.bounce(b, nx, ny);
        } else {
          const ox = Math.min(b.x + r, rx + TILE) - Math.max(b.x - r, rx);
          const oy = Math.min(b.y + hh, ry + TILE) - Math.max(b.y - hh, ry);
          if (ox <= 0 || oy <= 0) continue;
          if (ox < oy) {
            const nx = b.x < rx + TILE / 2 ? -1 : 1;
            b.x += nx * ox;
            this.bounce(b, nx, 0);
          } else {
            const ny = b.y < ry + TILE / 2 ? -1 : 1;
            b.y += ny * oy;
            this.bounce(b, 0, ny);
          }
        }
      }
  }

  /** Circle against a solid triangle (unit coords scaled to the tile). */
  private circleTri(b: Body, rx: number, ry: number, tri: number[]) {
    const px: number[] = [], py: number[] = [];
    for (let i = 0; i < 3; i++) { px.push(rx + tri[i * 2] * TILE); py.push(ry + tri[i * 2 + 1] * TILE); }
    // signed area for winding
    const area = (px[1] - px[0]) * (py[2] - py[0]) - (py[1] - py[0]) * (px[2] - px[0]);
    const wind = area > 0 ? 1 : -1;
    let inside = true;
    let bestD = Infinity, bnx = 0, bny = 0, bcx = 0, bcy = 0;
    for (let i = 0; i < 3; i++) {
      const ax = px[i], ay = py[i], qx = px[(i + 1) % 3], qy = py[(i + 1) % 3];
      const ex = qx - ax, ey = qy - ay;
      const len = Math.hypot(ex, ey);
      // outward normal
      const nx = (ey / len) * wind, ny = (-ex / len) * wind;
      const side = (b.x - ax) * nx + (b.y - ay) * ny;
      if (side > 0) inside = false;
      let t = ((b.x - ax) * ex + (b.y - ay) * ey) / (len * len);
      t = Math.max(0, Math.min(1, t));
      const cx = ax + ex * t, cy = ay + ey * t;
      const d = Math.hypot(b.x - cx, b.y - cy);
      if (d < bestD) { bestD = d; bcx = cx; bcy = cy; bnx = nx; bny = ny; }
    }
    if (inside) {
      // pushed out through the nearest face
      const pen = b.r + bestD;
      b.x += bnx * pen; b.y += bny * pen;
      this.bounce(b, bnx, bny);
      return;
    }
    if (bestD >= b.r) return;
    const nx = (b.x - bcx) / (bestD || 1), ny = (b.y - bcy) / (bestD || 1);
    b.x += nx * (b.r - bestD);
    b.y += ny * (b.r - bestD);
    this.bounce(b, nx, ny);
  }

  private bounce(b: Body, nx: number, ny: number) {
    const vn = b.vx * nx + b.vy * ny;
    b.touchingWall = true;
    if (vn < 0) {
      b.impact = Math.max(b.impact, -vn);
      const j = -(1 + b.restitution) * vn;
      b.vx += j * nx;
      b.vy += j * ny;
    }
  }

  private collidePairs() {
    const arr = this.bodies.filter((b) => b.collides && b.falling <= 0);
    arr.sort((a, b) => a.x - a.r - (b.x - b.r));
    const n = arr.length;
    for (let i = 0; i < n; i++) {
      const a = arr[i];
      const aRight = a.x + a.r;
      for (let j = i + 1; j < n; j++) {
        const b = arr[j];
        if (b.x - b.r > aRight) break;
        if (a.isStatic && b.isStatic) continue;
        this.resolve(a, b);
      }
    }
  }

  private resolve(a: Body, b: Body) {
    let nx = 0, ny = 0, pen = 0;
    if (a.shape === 'circle' && b.shape === 'circle') {
      const dx = b.x - a.x, dy = b.y - a.y;
      const rs = a.r + b.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rs * rs) return;
      const d = Math.sqrt(d2) || 0.001;
      nx = dx / d; ny = dy / d; pen = rs - d;
    } else if (a.shape === 'box' && b.shape === 'box') {
      const ox = a.r + b.r - Math.abs(b.x - a.x);
      const oy = a.hh + b.hh - Math.abs(b.y - a.y);
      if (ox <= 0 || oy <= 0) return;
      if (ox < oy) { nx = Math.sign(b.x - a.x) || 1; pen = ox; } else { ny = Math.sign(b.y - a.y) || 1; pen = oy; }
    } else {
      const box = a.shape === 'box' ? a : b;
      const cir = a.shape === 'box' ? b : a;
      const cx = Math.max(box.x - box.r, Math.min(cir.x, box.x + box.r));
      const cy = Math.max(box.y - box.hh, Math.min(cir.y, box.y + box.hh));
      let dx = cir.x - cx, dy = cir.y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= cir.r * cir.r) return;
      let d = Math.sqrt(d2);
      if (d < 1e-4) {
        const ox = box.r - Math.abs(cir.x - box.x), oy = box.hh - Math.abs(cir.y - box.y);
        if (ox < oy) { dx = Math.sign(cir.x - box.x) || 1; dy = 0; d = -ox; } else { dx = 0; dy = Math.sign(cir.y - box.y) || 1; d = -oy; }
        pen = cir.r - d;
      } else {
        dx /= d; dy /= d;
        pen = cir.r - d;
      }
      // normal from box to circle
      if (box === a) { nx = dx; ny = dy; } else { nx = -dx; ny = -dy; }
    }
    const im = a.invMass + b.invMass;
    if (im === 0) return;
    const corr = pen / im;
    a.x -= nx * corr * a.invMass;
    a.y -= ny * corr * a.invMass;
    b.x += nx * corr * b.invMass;
    b.y += ny * corr * b.invMass;
    const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
    const vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      const e = Math.min(a.restitution, b.restitution);
      const j = (-(1 + e) * vn) / im;
      a.vx -= j * nx * a.invMass;
      a.vy -= j * ny * a.invMass;
      b.vx += j * nx * b.invMass;
      b.vy += j * ny * b.invMass;
      const imp = -vn;
      a.impact = Math.max(a.impact, imp);
      b.impact = Math.max(b.impact, imp);
      a.owner?.onTouch?.(b.owner, imp);
      b.owner?.onTouch?.(a.owner, imp);
    } else {
      a.owner?.onTouch?.(b.owner, 0);
      b.owner?.onTouch?.(a.owner, 0);
    }
  }

  /** Bodies within radius of a point. */
  query(x: number, y: number, r: number): Body[] {
    const out: Body[] = [];
    for (const b of this.bodies) {
      const rr = r + b.r;
      if (Math.abs(b.x - x) < rr && Math.abs(b.y - y) < rr) out.push(b);
    }
    return out;
  }
}
