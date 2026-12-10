import { TAU } from '../core/math';

export interface Light {
  x: number;
  y: number;
  radius: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
  /** 0..1 how much it flickers */
  flicker: number;
  seed: number;
  /** if true, the polygon is cached until dynamic occluders nearby move */
  isStatic?: boolean;
  /** computed per frame */
  _poly?: Float32Array;
  _sig?: number;
  _cx?: number;
  _cy?: number;
  /** effective radius/intensity this frame (after flicker) */
  _rad?: number;
  _int?: number;
  enabled?: boolean;
}

export function makeLight(x: number, y: number, radius: number, color: [number, number, number], intensity = 1, flicker = 0, isStatic = false): Light {
  return { x, y, radius, r: color[0], g: color[1], b: color[2], intensity, flicker, seed: Math.random() * 1000, isStatic, enabled: true };
}

const EPS = 0.00012;
const angles: number[] = [];
const pts: number[] = [];

/**
 * Compute a visibility polygon by casting rays at every segment endpoint.
 * segs is a flat list x1,y1,x2,y2... Returns a flat polygon (x,y pairs) sorted by angle.
 * `push` extends hits beyond walls a little so wall rims catch light.
 */
export function visibilityPolygon(ox: number, oy: number, radius: number, segs: number[], push = 4): Float32Array {
  // bounding box segments
  const R = radius;
  const bx0 = ox - R, by0 = oy - R, bx1 = ox + R, by1 = oy + R;
  segs.push(bx0, by0, bx1, by0, bx1, by0, bx1, by1, bx1, by1, bx0, by1, bx0, by1, bx0, by0);
  const n = segs.length / 4;
  angles.length = 0;
  for (let i = 0; i < n; i++) {
    for (let e = 0; e < 2; e++) {
      const px = segs[i * 4 + e * 2], py = segs[i * 4 + e * 2 + 1];
      const a = Math.atan2(py - oy, px - ox);
      angles.push(a - EPS, a, a + EPS);
    }
  }
  angles.sort((a, b) => a - b);
  pts.length = 0;
  let lastA = -999;
  for (let k = 0; k < angles.length; k++) {
    const a = angles[k];
    if (a - lastA < EPS * 0.25) continue;
    lastA = a;
    const dx = Math.cos(a), dy = Math.sin(a);
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const sx = segs[i * 4], sy = segs[i * 4 + 1];
      const ex = segs[i * 4 + 2] - sx, ey = segs[i * 4 + 3] - sy;
      const den = dx * ey - dy * ex;
      if (den > -1e-9 && den < 1e-9) continue;
      const qx = sx - ox, qy = sy - oy;
      const t = (qx * ey - qy * ex) / den;
      if (t < 0 || t >= best) continue;
      const u = (qx * dy - qy * dx) / den;
      if (u < -1e-6 || u > 1 + 1e-6) continue;
      best = t;
    }
    if (!isFinite(best)) best = R;
    best = Math.min(best + push, R * 1.42);
    pts.push(ox + dx * best, oy + dy * best);
  }
  segs.length -= 16;
  return new Float32Array(pts);
}

export function pathPoly(ctx: CanvasRenderingContext2D, poly: Float32Array) {
  ctx.beginPath();
  if (poly.length < 6) return;
  ctx.moveTo(poly[0], poly[1]);
  for (let i = 2; i < poly.length; i += 2) ctx.lineTo(poly[i], poly[i + 1]);
  ctx.closePath();
}

/** Point in star-shaped polygon (around origin) via ray-casting test. */
export function pointInPoly(poly: Float32Array, x: number, y: number): boolean {
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2], yi = poly[i * 2 + 1], xj = poly[j * 2], yj = poly[j * 2 + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export const FULL_CIRCLE = TAU;
