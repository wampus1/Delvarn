// Shared painting for figures and props: an ink outline, a soft form shade
// with the light from the upper left, and a rim of light along the lit edge.
// Things stay dark (the world is lit by the light pass) but read as objects,
// not stickers.

export const INK = '#060504';
/** world-space light direction: from the upper left */
const LIGHT = Math.atan2(-1.25, -1);

export interface Tone { base: string; hi: string; lo: string; rim?: string }

export const T = {
  cloth: { base: '#16130f', hi: '#2a241c', lo: '#0a0907', rim: 'rgba(150,135,110,0.35)' },
  cloak: { base: '#13110e', hi: '#25201a', lo: '#080706', rim: 'rgba(140,125,105,0.3)' },
  leather: { base: '#22180f', hi: '#3d2c1b', lo: '#100b07', rim: 'rgba(170,130,90,0.35)' },
  skin: { base: '#3a2b22', hi: '#5c4636', lo: '#1e1510', rim: 'rgba(220,170,130,0.35)' },
  hair: { base: '#120e0b', hi: '#2a2019', lo: '#060504', rim: 'rgba(150,120,90,0.3)' },
  wood: { base: '#2b2016', hi: '#45331f', lo: '#150f0a', rim: 'rgba(190,150,100,0.35)' },
  darkwood: { base: '#1d150e', hi: '#33261a', lo: '#0c0906', rim: 'rgba(170,130,90,0.3)' },
  chain: { base: '#1d1d1b', hi: '#3a3935', lo: '#0c0c0b', rim: 'rgba(190,190,180,0.4)' },
  iron: { base: '#25241f', hi: '#4a4740', lo: '#0f0e0d', rim: 'rgba(200,195,180,0.45)' },
  brass: { base: '#3d3018', hi: '#6e5a30', lo: '#1a140a', rim: 'rgba(240,210,140,0.5)' },
  stone: { base: '#22211f', hi: '#3a3834', lo: '#0f0e0e', rim: 'rgba(190,185,175,0.3)' },
  linen: { base: '#3b362c', hi: '#585042', lo: '#1f1c17', rim: 'rgba(230,220,190,0.35)' },
  straw: { base: '#3d3220', hi: '#5e4e31', lo: '#1f190f', rim: 'rgba(230,200,140,0.35)' },
  char: { base: '#140d08', hi: '#24160c', lo: '#070403', rim: 'rgba(255,120,40,0.25)' },
  oilwood: { base: '#1e1a12', hi: '#322b1d', lo: '#0c0a07', rim: 'rgba(170,150,110,0.3)' },
  redwood: { base: '#2c1610', hi: '#4a261a', lo: '#120806', rim: 'rgba(220,140,100,0.35)' },
  stonedark: { base: '#171615', hi: '#262523', lo: '#0a0a09', rim: 'rgba(160,155,145,0.2)' },
  stonelid: { base: '#292826', hi: '#44423d', lo: '#121110', rim: 'rgba(200,195,185,0.35)' },
  altarcloth: { base: '#2c1214', hi: '#4a2024', lo: '#12070a', rim: 'rgba(220,150,150,0.3)' },
  wax: { base: '#5a5244', hi: '#7a705c', lo: '#2e2a22', rim: 'rgba(250,240,210,0.4)' },
  waxtop: { base: '#6e6552', hi: '#8a806a', lo: '#4a4438' },
  pillow: { base: '#4a4436', hi: '#655c4a', lo: '#27231c', rim: 'rgba(240,230,200,0.35)' },
  blanket: { base: '#221a24', hi: '#382a3a', lo: '#0e0a0f', rim: 'rgba(190,160,200,0.3)' },
  burlap: { base: '#3a3020', hi: '#584a32', lo: '#1c160d', rim: 'rgba(230,200,150,0.35)' },
  bark: { base: '#17120d', hi: '#2b2219', lo: '#080605', rim: 'rgba(160,140,110,0.3)' },
  endgrain: { base: '#4a3a26', hi: '#6a5434', lo: '#231a10', rim: 'rgba(230,200,150,0.35)' },
} satisfies Record<string, Tone>;

/**
 * Paint a path in the current transform. `rot` is the rotation already applied,
 * so the light stays in the upper left of the world; `r` is the rough size.
 */
export function paint(ctx: CanvasRenderingContext2D, path: Path2D, tone: Tone, rot = 0, r = 8, cx = 0, cy = 0, outline = 1.1) {
  const la = LIGHT - rot;
  const lx = Math.cos(la), ly = Math.sin(la);
  if (outline > 0) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = outline * 2;
    ctx.strokeStyle = INK;
    ctx.stroke(path);
  }
  const g = ctx.createLinearGradient(cx + lx * r, cy + ly * r, cx - lx * r, cy - ly * r);
  g.addColorStop(0, tone.hi);
  g.addColorStop(0.45, tone.base);
  g.addColorStop(1, tone.lo);
  ctx.fillStyle = g;
  ctx.fill(path);
  if (tone.rim) {
    ctx.save();
    ctx.clip(path);
    const rg = ctx.createLinearGradient(cx + lx * r, cy + ly * r, cx, cy);
    rg.addColorStop(0, tone.rim);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.strokeStyle = rg;
    ctx.lineWidth = 1.6;
    ctx.stroke(path);
    ctx.restore();
  }
}

export function ellipse(x: number, y: number, rx: number, ry: number, a = 0) {
  const p = new Path2D();
  p.ellipse(x, y, rx, ry, a, 0, Math.PI * 2);
  return p;
}
export function circle(x: number, y: number, r: number) { return ellipse(x, y, r, r); }
export function rect(x: number, y: number, w: number, h: number, rr = 0) {
  const p = new Path2D();
  if (rr > 0) p.roundRect(x, y, w, h, rr); else p.rect(x, y, w, h);
  return p;
}
export function poly(...pts: number[]) {
  const p = new Path2D();
  p.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]);
  p.closePath();
  return p;
}

/** a thin line of a given colour */
export function line(ctx: CanvasRenderingContext2D, color: string, w: number, ...pts: number[]) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.stroke();
}

/** A limb from a to b, tapering, with a rounded end. */
export function limb(ctx: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number, w0: number, w1: number, tone: Tone, rot = 0) {
  const a = Math.atan2(by - ay, bx - ax);
  const nx = -Math.sin(a), ny = Math.cos(a);
  const p = new Path2D();
  p.moveTo(ax + nx * w0, ay + ny * w0);
  p.lineTo(bx + nx * w1, by + ny * w1);
  p.arc(bx, by, w1, a + Math.PI / 2, a - Math.PI / 2, true);
  p.lineTo(ax - nx * w0, ay - ny * w0);
  p.arc(ax, ay, w0, a - Math.PI / 2, a + Math.PI / 2, true);
  p.closePath();
  paint(ctx, p, tone, rot, Math.hypot(bx - ax, by - ay) * 0.5 + w0, (ax + bx) / 2, (ay + by) / 2, 0.8);
}

/** Overhead prop: a top face and a sliver of the front face beneath it. */
export function block(ctx: CanvasRenderingContext2D, x: number, y: number, hw: number, hh: number, top: Tone, front: Tone, depth = 3, rr = 1) {
  const front_ = rect(x - hw, y + hh - depth - rr, hw * 2, depth + rr, rr);
  paint(ctx, front_, front, 0, hw, x, y + hh);
  const top_ = rect(x - hw, y - hh, hw * 2, hh * 2 - depth, rr);
  paint(ctx, top_, top, 0, Math.max(hw, hh), x, y - depth / 2);
}

/** cheap deterministic hash for fixed per-object details */
export function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
