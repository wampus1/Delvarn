import { ITEMS } from './items';

/**
 * Painted item icons. Every icon is authored on a 64×64 board centred on 0,0,
 * lit from the upper left: a dark ink outline, a material fill (graded metal,
 * grained wood, oiled leather), then edge highlights and wear. The board is
 * rendered once per item and cached as an image.
 */

const INK = '#0a0806';
type Stops = [number, string][];
type C = CanvasRenderingContext2D;

const lin = (c: C, x0: number, y0: number, x1: number, y1: number, stops: Stops) => {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  for (const [o, col] of stops) g.addColorStop(o, col);
  return g;
};
const rad = (c: C, x: number, y: number, r0: number, r1: number, stops: Stops) => {
  const g = c.createRadialGradient(x, y, r0, x, y, r1);
  for (const [o, col] of stops) g.addColorStop(o, col);
  return g;
};

// materials: across the short axis of a part, light side first
const STEEL: Stops = [[0, '#e4e0d6'], [0.28, '#a29e95'], [0.55, '#55524c'], [0.8, '#3a3834'], [1, '#6d6961']];
const IRON: Stops = [[0, '#8f8a80'], [0.4, '#55504a'], [1, '#2a2724']];
const BRASS: Stops = [[0, '#f0d79a'], [0.4, '#b08a45'], [1, '#5a4120']];
const WOOD: Stops = [[0, '#8a6440'], [0.5, '#5e3f22'], [1, '#3a2512']];
const DARKWOOD: Stops = [[0, '#5e4430'], [1, '#2a1a0e']];
const LEATHER: Stops = [[0, '#7a5638'], [0.6, '#4a3020'], [1, '#2e1d12']];
const LINEN: Stops = [[0, '#efe6cf'], [0.6, '#c9bb98'], [1, '#8a7d60']];
const BONE: Stops = [[0, '#ece3cc'], [0.6, '#bfb293'], [1, '#7c705a']];
const PARCH: Stops = [[0, '#e6d6ae'], [0.7, '#c3ab78'], [1, '#8f7a4f']];

/** outline then fill: the ink line sits outside the shape */
function part(c: C, p: Path2D, fill: string | CanvasGradient, ink = 3.2) {
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.lineWidth = ink;
  c.strokeStyle = INK;
  c.stroke(p);
  c.fillStyle = fill;
  c.fill(p);
}
function hl(c: C, d: string, w = 1.4, a = 0.75) {
  c.lineCap = 'round';
  c.lineWidth = w;
  c.strokeStyle = `rgba(255,248,230,${a})`;
  c.stroke(new Path2D(d));
}
function shade(c: C, d: string, w = 1.4, a = 0.45) {
  c.lineCap = 'round';
  c.lineWidth = w;
  c.strokeStyle = `rgba(10,6,4,${a})`;
  c.stroke(new Path2D(d));
}
function dot(c: C, x: number, y: number, r: number, fill: string | CanvasGradient, ink = 2) {
  const p = new Path2D();
  p.arc(x, y, r, 0, Math.PI * 2);
  part(c, p, fill, ink);
}
/** pale rim along the light side of a round thing */
function rimArc(c: C, x: number, y: number, r: number, a = 0.6) {
  c.lineWidth = 1.3;
  c.strokeStyle = `rgba(255,248,230,${a})`;
  c.beginPath();
  c.arc(x, y, r, Math.PI * 1.05, Math.PI * 1.55);
  c.stroke();
}
/** fine grain or scratches inside a path */
function grain(c: C, p: Path2D, lines: number, x0: number, y0: number, x1: number, y1: number, col = 'rgba(20,10,4,0.35)', seed = 1) {
  c.save();
  c.clip(p);
  c.strokeStyle = col;
  c.lineWidth = 0.7;
  let s = seed * 9301;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < lines; i++) {
    const t = i / lines;
    c.beginPath();
    c.moveTo(x0 + (x1 - x0) * t + r() * 2, y0);
    c.bezierCurveTo(x0 + (x1 - x0) * t + r() * 3, y0 + (y1 - y0) * 0.3, x0 + (x1 - x0) * t - r() * 3, y0 + (y1 - y0) * 0.7, x0 + (x1 - x0) * t + r() * 2, y1);
    c.stroke();
  }
  c.restore();
}
/** a diagonal composition: things are laid at 45°, tip to the upper right */
function diag(c: C, fn: () => void) {
  c.save();
  c.rotate(Math.PI / 4);
  fn();
  c.restore();
}

// ---------------------------------------------------------------- weapons
function sword(c: C, long = true) {
  diag(c, () => {
    const L = long ? 30 : 20;
    const blade = new Path2D(`M -3.6 8 L -3.6 ${-L + 7} L 0 ${-L} L 3.6 ${-L + 7} L 3.6 8 Z`);
    part(c, blade, lin(c, -3.6, 0, 3.6, 0, STEEL));
    shade(c, `M 0.6 6 L 0.6 ${-L + 8}`, 1, 0.5); // fuller
    hl(c, `M -2.4 6 L -2.4 ${-L + 7.5} L 0 ${-L + 1.5}`, 1, 0.8);
    // nicks counted along the edge
    if (long) for (let i = 0; i < 4; i++) shade(c, `M 3.6 ${-4 - i * 4} l -1.3 0.8`, 0.9, 0.8);
    const guard = new Path2D(long ? 'M -12 8 Q -13 11 -10 12 L 10 12 Q 13 11 12 8 Z' : 'M -8 8 L 8 8 L 7 11.5 L -7 11.5 Z');
    part(c, guard, lin(c, 0, 8, 0, 12, IRON));
    hl(c, long ? 'M -10 9 L 10 9' : 'M -6 9 L 6 9', 0.9, 0.5);
    const grip = new Path2D(`M -2.6 12 L 2.6 12 L 2.6 ${long ? 24 : 19} L -2.6 ${long ? 24 : 19} Z`);
    part(c, grip, lin(c, -2.6, 0, 2.6, 0, LEATHER));
    for (let y = 13.5; y < (long ? 24 : 19); y += 2.4) shade(c, `M -2.6 ${y} L 2.6 ${y + 1.6}`, 0.9, 0.6);
    dot(c, 0, long ? 27 : 21.5, long ? 3.8 : 3, rad(c, -1, (long ? 26 : 20.5), 0.5, 4, BRASS));
  });
}
function axe(c: C) {
  diag(c, () => {
    const haft = new Path2D('M -2.4 28 Q -3 0 -2 -24 L 2.2 -24 Q 3 0 2.6 28 Z');
    part(c, haft, lin(c, -2.4, 0, 2.6, 0, WOOD));
    grain(c, haft, 3, -2, -24, 2, 28, 'rgba(30,15,5,0.4)', 3);
    hl(c, 'M -1.2 24 Q -1.6 0 -0.9 -20', 0.8, 0.35);
    const head = new Path2D('M 1.5 -24 L 6 -25 Q 18 -27 20 -14 Q 21 -6 17 -2 Q 11 -9 6 -10 L 1.5 -12 Z');
    part(c, head, lin(c, 4, -26, 18, -4, STEEL));
    hl(c, 'M 18.4 -15 Q 18 -6 16 -3.5', 1.4, 0.9); // the bright bit
    shade(c, 'M 6 -22 Q 10 -17 6 -12', 1, 0.5);
    const poll = new Path2D('M -2 -24 L -7 -23 L -7 -14 L -2 -13 Z');
    part(c, poll, lin(c, -7, -24, -2, -13, IRON));
  });
}
function cleaver(c: C) {
  diag(c, () => {
    const grip = new Path2D('M -2.8 8 L 2.8 8 L 2.4 27 L -2.4 27 Z');
    part(c, grip, lin(c, -2.8, 0, 2.8, 0, DARKWOOD));
    for (const y of [12, 18, 24]) dot(c, 0, y, 0.9, '#b8b0a0', 0.8);
    const blade = new Path2D('M -4 8 L -4 -28 L 9 -26 Q 13 -24 12 -18 L 12 6 Q 10 9 6 9 Z');
    part(c, blade, lin(c, -4, 0, 12, 0, STEEL));
    hl(c, 'M 11 -22 L 11 5', 1.5, 0.9);
    shade(c, 'M -1 -24 L -1 6', 1, 0.35);
    // dark wear near the spine and a hanging hole
    c.fillStyle = 'rgba(40,20,10,0.35)';
    c.fill(new Path2D('M -4 -10 Q 0 -6 -4 -2 Z'));
    dot(c, 2, -22, 2, '#0b0907', 0.8);
  });
}
function cudgel(c: C) {
  diag(c, () => {
    const club = new Path2D('M -2.4 28 L -3 6 Q -7 -6 -6 -20 Q -4 -29 2 -28 Q 8 -27 8 -18 Q 7 -6 3 6 L 2.6 28 Z');
    part(c, club, lin(c, -7, 0, 8, 0, WOOD));
    grain(c, club, 5, -6, -28, 7, 28, 'rgba(30,15,5,0.45)', 7);
    for (const [x, y] of [[-5, -14], [6, -20], [5, -6], [-4, -2]]) dot(c, x, y, 2.2, lin(c, x - 2, y - 2, x + 2, y + 2, DARKWOOD), 1.4);
    hl(c, 'M -4.5 -18 Q -3 -26 1 -26.5', 1.2, 0.5);
    const wrap = new Path2D('M -2.8 18 L 2.8 18 L 2.8 26 L -2.8 26 Z');
    part(c, wrap, lin(c, -3, 0, 3, 0, LEATHER), 2);
  });
}
function mace(c: C) {
  diag(c, () => {
    const haft = new Path2D('M -2 28 L -2 -12 L 2 -12 L 2 28 Z');
    part(c, haft, lin(c, -2, 0, 2, 0, IRON));
    for (let y = 16; y < 28; y += 2.2) shade(c, `M -2 ${y} L 2 ${y + 1.4}`, 0.9, 0.6);
    // flanges like petals
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      c.save();
      c.translate(0, -18);
      c.rotate(a);
      const f = new Path2D('M -2 0 L 2 0 L 1.2 -11 Q 0 -12.5 -1.2 -11 Z');
      part(c, f, lin(c, -2, 0, 2, -10, STEEL), 2.2);
      c.restore();
    }
    dot(c, 0, -18, 4, rad(c, -1.5, -19.5, 0.5, 5, STEEL), 2);
    rimArc(c, 0, -18, 4, 0.8);
  });
}
function spear(c: C) {
  diag(c, () => {
    const shaft = new Path2D('M -1.8 30 L -1.6 -12 L 1.6 -12 L 1.8 30 Z');
    part(c, shaft, lin(c, -1.8, 0, 1.8, 0, WOOD));
    hl(c, 'M -0.8 26 L -0.7 -8', 0.7, 0.35);
    const head = new Path2D('M 0 -31 Q 5 -22 4 -13 L -4 -13 Q -5 -22 0 -31 Z');
    part(c, head, lin(c, -4, 0, 4, 0, STEEL));
    hl(c, 'M -2.6 -15 Q -3.2 -23 0 -29', 1, 0.85);
    shade(c, 'M 0.3 -27 L 0.3 -14', 0.8, 0.45);
    const bar = new Path2D('M -8 -10 L 8 -10 L 8 -7.5 L -8 -7.5 Z');
    part(c, bar, lin(c, 0, -10, 0, -7, IRON), 2.2);
    const lash = new Path2D('M -2.3 -13 L 2.3 -13 L 2.3 -10 L -2.3 -10 Z');
    part(c, lash, lin(c, -2, 0, 2, 0, LEATHER), 1.8);
  });
}
function dagger(c: C) {
  diag(c, () => {
    const blade = new Path2D('M -2 6 L 0 -24 L 2 6 Z');
    part(c, blade, lin(c, -2, 0, 2, 0, STEEL));
    hl(c, 'M -0.9 4 L 0 -20', 0.8, 0.9);
    const guard = new Path2D('M -7 6 L 7 6 L 6 8.5 L -6 8.5 Z');
    part(c, guard, lin(c, 0, 6, 0, 9, IRON), 2.2);
    const grip = new Path2D('M -2 8.5 L 2 8.5 L 2 20 L -2 20 Z');
    part(c, grip, lin(c, -2, 0, 2, 0, LEATHER), 2.2);
    for (let y = 10; y < 20; y += 2) shade(c, `M -2 ${y} L 2 ${y + 1.2}`, 0.8, 0.6);
    dot(c, 0, 22.5, 2.6, rad(c, -0.8, 21.6, 0.3, 3, IRON), 1.8);
  });
}
function crossbow(c: C) {
  const stock = new Path2D('M -3 28 L -3.5 -8 Q -3.5 -14 0 -16 Q 3.5 -14 3.5 -8 L 3 28 Z');
  part(c, stock, lin(c, -3.5, 0, 3.5, 0, WOOD));
  grain(c, stock, 3, -3, -16, 3, 28, 'rgba(30,15,5,0.4)', 2);
  const bow = new Path2D('M -27 -2 Q -14 -16 0 -16 Q 14 -16 27 -2 L 25 0 Q 13 -12 0 -12 Q -13 -12 -25 0 Z');
  part(c, bow, lin(c, 0, -16, 0, 0, IRON));
  hl(c, 'M -22 -6 Q -12 -14.5 0 -14.6', 1, 0.6);
  c.strokeStyle = '#cfc6b0';
  c.lineWidth = 0.9;
  c.beginPath(); c.moveTo(-26, -1); c.lineTo(0, 6); c.lineTo(26, -1); c.stroke();
  const latch = new Path2D('M -2.5 6 L 2.5 6 L 2.5 10 L -2.5 10 Z');
  part(c, latch, lin(c, 0, 6, 0, 10, BRASS), 1.8);
  const trig = new Path2D('M 3 14 Q 8 16 6 22');
  c.lineWidth = 3; c.strokeStyle = INK; c.stroke(trig);
  c.lineWidth = 1.6; c.strokeStyle = '#6d6961'; c.stroke(trig);
}
function sickle(c: C) {
  diag(c, () => {
    const grip = new Path2D('M -2.6 28 L -2.4 4 L 2.4 4 L 2.6 28 Z');
    part(c, grip, lin(c, -2.6, 0, 2.6, 0, WOOD));
    grain(c, grip, 2, -2, 4, 2, 28, 'rgba(30,15,5,0.4)', 5);
    const ferrule = new Path2D('M -3 1 L 3 1 L 3 5 L -3 5 Z');
    part(c, ferrule, lin(c, 0, 1, 0, 5, IRON), 1.8);
    const blade = new Path2D('M -1.5 2 Q -4 -18 10 -26 Q 24 -30 26 -18 Q 20 -24 12 -21 Q 2 -16 2 2 Z');
    part(c, blade, lin(c, -2, -28, 20, -10, STEEL));
    hl(c, 'M 1 -2 Q 1.5 -16 11 -22 Q 19 -25.5 24 -21', 1.1, 0.8);
  });
}
function hammer(c: C) {
  diag(c, () => {
    const haft = new Path2D('M -2.6 30 L -2.2 -14 L 2.2 -14 L 2.6 30 Z');
    part(c, haft, lin(c, -2.6, 0, 2.6, 0, DARKWOOD));
    for (const y of [-2, 10]) part(c, new Path2D(`M -3 ${y} L 3 ${y} L 3 ${y + 3} L -3 ${y + 3} Z`), lin(c, 0, y, 0, y + 3, IRON), 1.6);
    const head = new Path2D('M -15 -27 L 15 -27 L 16 -13 L -16 -13 Z');
    part(c, head, lin(c, 0, -27, 0, -13, STEEL));
    hl(c, 'M -14 -25.5 L 14 -25.5', 1.2, 0.8);
    shade(c, 'M -15 -16 L 15 -16', 1.2, 0.45);
    const spike = new Path2D('M 16 -23 L 23 -20 L 16 -17 Z');
    part(c, spike, lin(c, 16, -23, 23, -17, IRON), 2);
    for (const x of [-10, -4, 4, 10]) dot(c, x, -20, 1.1, '#8f8a80', 0.8);
  });
}

// ---------------------------------------------------------------- armour & shields
function armour(c: C, kind: 'pad' | 'chain' | 'plate') {
  const body = new Path2D('M -12 -22 Q -6 -26 0 -24 Q 6 -26 12 -22 L 22 -15 L 18 -2 L 14 -4 L 15 22 Q 0 26 -15 22 L -14 -4 L -18 -2 L -22 -15 Z');
  const fill = kind === 'pad' ? lin(c, -20, -22, 20, 22, [[0, '#8a7350'], [0.6, '#5c4a32'], [1, '#3a2e1e']])
    : kind === 'chain' ? lin(c, -20, -22, 20, 22, [[0, '#9a968e'], [0.5, '#5c5953'], [1, '#33312d']])
    : lin(c, -20, -22, 20, 22, STEEL);
  part(c, body, fill);
  c.save();
  c.clip(body);
  if (kind === 'pad') {
    for (let x = -12; x <= 12; x += 6) shade(c, `M ${x} -22 Q ${x + 1} 0 ${x} 24`, 1, 0.45);
    for (let x = -12; x <= 12; x += 6) for (let y = -16; y < 22; y += 6) hl(c, `M ${x - 1.5} ${y} l 3 0`, 0.6, 0.25);
  } else if (kind === 'chain') {
    c.strokeStyle = 'rgba(15,12,10,0.55)';
    c.lineWidth = 0.7;
    for (let y = -24; y < 26; y += 2.6) for (let x = -22 + ((y / 2.6) % 2) * 1.3; x < 22; x += 2.6) { c.beginPath(); c.arc(x, y, 1.2, 0, Math.PI * 2); c.stroke(); }
    hl(c, 'M -18 -14 Q -10 -20 0 -21', 1.2, 0.45);
  } else {
    shade(c, 'M 0 -23 L 0 24', 1.2, 0.55);
    for (const y of [-6, 4, 14]) { shade(c, `M -15 ${y} Q 0 ${y + 3} 15 ${y}`, 1.4, 0.6); hl(c, `M -14 ${y - 1.2} Q 0 ${y + 1.6} 14 ${y - 1.2}`, 0.8, 0.5); }
    for (const [x, y] of [[-10, -16], [10, -16]]) dot(c, x, y, 1.3, '#d8d0c0', 0.8);
    hl(c, 'M -20 -15 L -11 -21', 1.4, 0.8);
  }
  c.restore();
  // belt and neck
  const belt = new Path2D('M -15 12 L 15 12 L 15 16 L -15 16 Z');
  part(c, belt, lin(c, 0, 12, 0, 16, LEATHER), 1.8);
  part(c, new Path2D('M -2.5 11.5 L 2.5 11.5 L 2.5 16.5 L -2.5 16.5 Z'), lin(c, 0, 11, 0, 17, BRASS), 1.4);
  shade(c, 'M -6 -23.5 Q 0 -18 6 -23.5', 1.6, 0.6);
}
function shield(c: C, shape: 'buckler' | 'kite' | 'tower') {
  if (shape === 'buckler') {
    dot(c, 0, 0, 24, rad(c, -8, -8, 2, 28, [[0, '#7a5a3a'], [0.7, '#4a321e'], [1, '#2a1c10']]), 3.2);
    c.lineWidth = 3.4; c.strokeStyle = lin(c, -20, -20, 20, 20, STEEL); c.beginPath(); c.arc(0, 0, 22, 0, Math.PI * 2); c.stroke();
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; dot(c, Math.cos(a) * 22, Math.sin(a) * 22, 1.1, '#cfc8b8', 0.6); }
    dot(c, 0, 0, 7.5, rad(c, -2.5, -2.5, 0.5, 8, STEEL), 2.4);
    rimArc(c, 0, 0, 7.5, 0.85);
    rimArc(c, 0, 0, 23, 0.5);
    grain(c, (() => { const p = new Path2D(); p.arc(0, 0, 20, 0, Math.PI * 2); return p; })(), 6, -20, -20, 20, 20, 'rgba(25,12,4,0.35)', 4);
  } else if (shape === 'kite') {
    const p = new Path2D('M -20 -24 Q 0 -29 20 -24 Q 22 2 0 30 Q -22 2 -20 -24 Z');
    part(c, p, lin(c, -20, -24, 20, 24, [[0, '#5e6a74'], [0.5, '#3a434c'], [1, '#20262c']]));
    c.save(); c.clip(p);
    // the sigil, scraped away
    c.fillStyle = 'rgba(200,190,160,0.18)';
    c.fill(new Path2D('M -4 -14 L 4 -14 L 6 -2 L 0 8 L -6 -2 Z'));
    for (let i = 0; i < 9; i++) shade(c, `M ${-8 + i * 2} ${-16 + (i % 3)} l ${3 + (i % 2)} ${5 + (i % 4)}`, 0.7, 0.4);
    c.restore();
    c.lineWidth = 2.6; c.strokeStyle = lin(c, -20, -24, 20, 24, BRASS); c.stroke(new Path2D('M -18.5 -22.5 Q 0 -27 18.5 -22.5 Q 20 2 0 28 Q -20 2 -18.5 -22.5 Z'));
    hl(c, 'M -17 -20 Q -16 0 -4 20', 1.2, 0.5);
  } else {
    const p = new Path2D('M -18 -28 L 18 -28 L 20 26 L -20 26 Z');
    part(c, p, lin(c, -18, -28, 20, 26, WOOD));
    grain(c, p, 6, -18, -28, 20, 26, 'rgba(25,12,4,0.45)', 9);
    for (const x of [-6, 6]) shade(c, `M ${x} -28 L ${x * 1.1} 26`, 1.4, 0.6);
    for (const y of [-18, 0, 18]) {
      part(c, new Path2D(`M -19 ${y - 2} L 19 ${y - 2} L 19.6 ${y + 2} L -19.6 ${y + 2} Z`), lin(c, 0, y - 2, 0, y + 2, IRON), 1.6);
      for (const x of [-14, 0, 14]) dot(c, x, y, 1, '#b8b0a0', 0.6);
    }
    hl(c, 'M -16.5 -26 L -18.3 24', 1.2, 0.4);
  }
}

// ---------------------------------------------------------------- lights
function torch(c: C) {
  diag(c, () => {
    const stick = new Path2D('M -2.4 28 L -2.8 -8 L 2.8 -8 L 2.4 28 Z');
    part(c, stick, lin(c, -2.8, 0, 2.8, 0, WOOD));
    const wrap = new Path2D('M -5 -8 Q -6 -14 -4 -18 L 4 -18 Q 6 -14 5 -8 Z');
    part(c, wrap, lin(c, -5, 0, 5, 0, [[0, '#4a3a28'], [1, '#1a120a']]));
    for (let y = -16; y < -8; y += 2.4) shade(c, `M -5 ${y} L 5 ${y + 1.4}`, 0.9, 0.7);
  });
  // flame, upright
  c.save();
  c.translate(-12, -12);
  c.shadowColor = 'rgba(255,150,60,0.8)';
  c.shadowBlur = 10;
  c.fillStyle = rad(c, 0, 2, 1, 14, [[0, '#fff4d0'], [0.35, '#ffb050'], [0.8, '#c04a18'], [1, 'rgba(120,30,0,0)']]);
  c.fill(new Path2D('M 0 -14 Q 9 -4 6 4 Q 3 9 0 9 Q -3 9 -6 4 Q -9 -4 0 -14 Z'));
  c.shadowBlur = 0;
  c.fillStyle = 'rgba(255,248,220,0.9)';
  c.fill(new Path2D('M 0 -4 Q 3 1 2 5 Q 0 7 -2 5 Q -3 1 0 -4 Z'));
  c.restore();
}
function lantern(c: C) {
  const ring = new Path2D(); ring.arc(0, -25, 4, Math.PI, 0);
  c.lineWidth = 3.6; c.strokeStyle = INK; c.stroke(ring);
  c.lineWidth = 1.8; c.strokeStyle = '#6d6961'; c.stroke(ring);
  part(c, new Path2D('M -13 -18 L 13 -18 L 9 -24 L -9 -24 Z'), lin(c, 0, -24, 0, -18, IRON));
  const glass = new Path2D('M -11 -18 L 11 -18 L 11 15 L -11 15 Z');
  c.lineWidth = 3.2; c.strokeStyle = INK; c.stroke(glass);
  c.save();
  c.shadowColor = 'rgba(255,190,90,0.9)';
  c.shadowBlur = 12;
  c.fillStyle = rad(c, 0, 0, 1, 16, [[0, '#fff1c8'], [0.4, '#e8a850'], [1, '#6a3a14']]);
  c.fill(glass);
  c.restore();
  // the crack shaped like a river
  c.strokeStyle = 'rgba(255,250,235,0.7)'; c.lineWidth = 0.7;
  c.stroke(new Path2D('M -8 -14 Q -4 -8 -6 -3 Q -7 2 -2 6 Q 1 9 -1 13'));
  for (const x of [-11, 11]) part(c, new Path2D(`M ${x - 1.6} -18 L ${x + 1.6} -18 L ${x + 1.6} 15 L ${x - 1.6} 15 Z`), lin(c, x - 2, 0, x + 2, 0, IRON), 1.6);
  part(c, new Path2D('M -2 -18 L 2 -18 L 2 15 L -2 15 Z'), lin(c, -2, 0, 2, 0, IRON), 1.4);
  part(c, new Path2D('M -14 15 L 14 15 L 12 21 L -12 21 Z'), lin(c, 0, 15, 0, 21, IRON));
  hl(c, 'M -12 16.5 L 12 16.5', 0.9, 0.5);
}

// ---------------------------------------------------------------- small things
function coins(c: C) {
  const coin = (x: number, y: number, r: number, face: number) => {
    c.save();
    c.translate(x, y);
    part(c, new Path2D(`M ${-r} 0 A ${r} ${r * 0.55} 0 0 0 ${r} 0 L ${r} 2.5 A ${r} ${r * 0.55} 0 0 1 ${-r} 2.5 Z`), '#4a3a1c', 2.4);
    const top = new Path2D(); top.ellipse(0, 0, r, r * 0.55, 0, 0, Math.PI * 2);
    part(c, top, lin(c, -r, -r, r, r, BRASS), 2.4);
    c.strokeStyle = 'rgba(70,50,20,0.7)'; c.lineWidth = 0.8;
    c.beginPath(); c.ellipse(0, 0, r * 0.7, r * 0.38, 0, 0, Math.PI * 2); c.stroke();
    // every coin a different face
    c.fillStyle = 'rgba(70,50,20,0.6)';
    c.beginPath(); c.ellipse(face, -0.5, r * 0.22, r * 0.18, 0, 0, Math.PI * 2); c.fill();
    hl(c, `M ${-r * 0.8} -1.5 Q ${-r * 0.3} ${-r * 0.5} ${r * 0.2} ${-r * 0.52}`, 1, 0.8);
    c.restore();
  };
  coin(-10, 14, 11, -1);
  coin(8, 12, 10, 1);
  coin(-2, 6, 11, 0);
  coin(4, -2, 10, -1.5);
  coin(-6, -10, 10, 1.2);
}
function bolts(c: C) {
  for (let i = -1; i <= 1; i++) {
    c.save();
    c.translate(i * 9, i * 2);
    c.rotate(Math.PI / 4 + i * 0.12);
    part(c, new Path2D('M -1.3 22 L -1.3 -14 L 1.3 -14 L 1.3 22 Z'), lin(c, -1.3, 0, 1.3, 0, WOOD), 2.4);
    part(c, new Path2D('M 0 -24 L 3 -14 L -3 -14 Z'), lin(c, -3, 0, 3, 0, IRON), 2.2);
    part(c, new Path2D('M -1 14 L -5 22 L -1 20 Z M 1 14 L 5 22 L 1 20 Z'), '#8a8478', 1.6);
    c.restore();
  }
}
function scroll(c: C, seal: string) {
  diag(c, () => {
    const sheet = new Path2D('M -12 -20 L 12 -20 L 12 20 L -12 20 Z');
    part(c, sheet, lin(c, -12, -20, 12, 20, PARCH));
    c.save(); c.clip(sheet);
    c.strokeStyle = 'rgba(60,40,20,0.55)'; c.lineWidth = 0.9;
    for (let y = -14; y < 14; y += 3.4) { c.beginPath(); c.moveTo(-8, y); for (let x = -8; x < 8; x += 2) c.lineTo(x + 2, y + Math.sin(x * 2 + y) * 0.7); c.stroke(); }
    c.fillStyle = 'rgba(90,60,20,0.18)';
    c.beginPath(); c.arc(6, 10, 6, 0, Math.PI * 2); c.fill();
    c.restore();
    for (const y of [-20, 20]) {
      const roll = new Path2D(`M -14 ${y - 3.5} L 14 ${y - 3.5} Q 16.5 ${y} 14 ${y + 3.5} L -14 ${y + 3.5} Q -16.5 ${y} -14 ${y - 3.5} Z`);
      part(c, roll, lin(c, 0, y - 3.5, 0, y + 3.5, PARCH), 2.4);
      hl(c, `M -13 ${y - 2} L 13 ${y - 2}`, 0.8, 0.6);
    }
    // the cord and seal
    c.strokeStyle = '#4a2a1a'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(-12, 4); c.lineTo(12, 4); c.stroke();
    dot(c, 0, 4, 5, rad(c, -1.5, 2.5, 0.5, 6, [[0, '#ffffff22'], [0.01, seal], [1, '#1a0a08']]), 2);
    c.strokeStyle = 'rgba(0,0,0,0.4)'; c.lineWidth = 0.8;
    c.beginPath(); c.arc(0, 4, 2.6, 0, Math.PI * 2); c.stroke();
    rimArc(c, 0, 4, 4.4, 0.5);
  });
}
function bandage(c: C) {
  const roll = new Path2D(); roll.ellipse(-6, -2, 15, 15, 0, 0, Math.PI * 2);
  part(c, roll, rad(c, -10, -6, 1, 18, LINEN));
  c.strokeStyle = 'rgba(110,95,70,0.6)'; c.lineWidth = 0.9;
  for (const r of [4, 7.5, 11]) { c.beginPath(); c.arc(-6, -2, r, 0.4, 5.8); c.stroke(); }
  dot(c, -6, -2, 2.2, '#2a2218', 1.2);
  const tail = new Path2D('M 7 4 Q 16 6 26 18 L 20 24 Q 12 12 3 11 Z');
  part(c, tail, lin(c, 3, 4, 24, 22, LINEN), 2.6);
  c.fillStyle = 'rgba(120,30,25,0.55)';
  c.fill(new Path2D('M 15 12 Q 19 14 20 18 Q 16 17 14 14 Z'));
}
function ration(c: C) {
  const cloth = new Path2D('M -24 6 Q -20 -8 -4 -10 L 22 -6 Q 26 6 20 16 L -18 18 Q -26 14 -24 6 Z');
  part(c, cloth, lin(c, -24, -10, 22, 18, [[0, '#8f7e5c'], [1, '#4a3f2c']]));
  const loaf = new Path2D('M -14 4 Q -14 -12 2 -14 Q 18 -14 18 2 Q 16 8 2 9 Q -12 9 -14 4 Z');
  part(c, loaf, rad(c, -2, -8, 2, 20, [[0, '#d9a868'], [0.6, '#9a6630'], [1, '#5a3818']]));
  for (const x of [-6, 1, 8]) shade(c, `M ${x - 2} -9 Q ${x + 1} -4 ${x - 1} 3`, 1.2, 0.55);
  hl(c, 'M -10 -4 Q -8 -11 0 -12', 1.1, 0.6);
  for (const [x, y] of [[-3, 0], [6, -4], [10, 2]]) dot(c, x, y, 0.8, '#f2e6c8', 0.4);
}
function flask(c: C) {
  part(c, new Path2D('M -4 -24 L 4 -24 L 4 -18 L -4 -18 Z'), lin(c, -4, 0, 4, 0, DARKWOOD), 2.4);
  const body = new Path2D('M -3.5 -18 L 3.5 -18 L 4 -12 Q 16 -6 16 8 Q 16 22 0 23 Q -16 22 -16 8 Q -16 -6 -4 -12 Z');
  part(c, body, rad(c, -6, 0, 2, 22, [[0, '#6a7a6a'], [0.5, '#2e3a30'], [1, '#141a16']]));
  c.save(); c.clip(body);
  c.fillStyle = lin(c, 0, 2, 0, 23, [[0, '#c98a30'], [1, '#6a3a10']]);
  c.fill(new Path2D('M -20 4 Q 0 1 20 4 L 20 30 L -20 30 Z'));
  hl(c, 'M -12 4 Q 0 2 12 4', 0.8, 0.5);
  c.restore();
  hl(c, 'M -11 -2 Q -14 6 -11 14', 1.6, 0.6);
  // a rag wick, ready to light
  part(c, new Path2D('M 1 -24 Q 6 -30 10 -27 Q 7 -26 4 -22 Z'), lin(c, 0, -30, 10, -22, LINEN), 1.6);
}
function flare(c: C) {
  diag(c, () => {
    const tube = new Path2D('M -4 22 L -4 -14 L 4 -14 L 4 22 Z');
    part(c, tube, lin(c, -4, 0, 4, 0, [[0, '#c0503a'], [0.5, '#7a2418'], [1, '#3a0e08']]));
    for (const y of [-6, 14]) part(c, new Path2D(`M -4.3 ${y} L 4.3 ${y} L 4.3 ${y + 2.5} L -4.3 ${y + 2.5} Z`), '#d8c8a0', 1.2);
    hl(c, 'M -2.4 20 L -2.4 -12', 0.9, 0.45);
    part(c, new Path2D('M -4 -14 L 4 -14 L 3 -20 L -3 -20 Z'), lin(c, 0, -20, 0, -14, [[0, '#f0d0a0'], [1, '#9a7a50']]), 2);
    // striker
    part(c, new Path2D('M -2 -20 L 2 -20 L 2 -23 L -2 -23 Z'), '#3a3028', 1.4);
  });
}
function salts(c: C) {
  const cork = new Path2D('M -6 -24 L 6 -24 L 5 -16 L -5 -16 Z');
  part(c, cork, lin(c, -6, -24, 6, -16, [[0, '#b08a60'], [1, '#5a4028']]));
  const jar = new Path2D('M -8 -16 L 8 -16 L 10 -12 L 10 20 Q 0 24 -10 20 L -10 -12 Z');
  part(c, jar, lin(c, -10, 0, 10, 0, [[0, '#9ab0b0'], [0.4, '#56706e'], [1, '#2a3a3a']]));
  c.save(); c.clip(jar);
  c.fillStyle = 'rgba(235,235,225,0.85)';
  c.fill(new Path2D('M -12 4 Q -4 1 0 3 Q 6 5 12 3 L 12 26 L -12 26 Z'));
  for (let i = 0; i < 12; i++) dot(c, -8 + (i * 5.3) % 16, 6 + (i * 3.7) % 14, 0.7, '#ffffff', 0.3);
  c.restore();
  hl(c, 'M -7 -10 L -7 16', 1.6, 0.5);
  const label = new Path2D('M -10 -6 L 10 -6 L 10 0 L -10 0 Z');
  part(c, label, lin(c, 0, -6, 0, 0, PARCH), 1.4);
  c.strokeStyle = 'rgba(60,40,20,0.7)'; c.lineWidth = 0.8;
  c.stroke(new Path2D('M -6 -3 L 6 -3'));
}

// ---------------------------------------------------------------- artifacts & trophies
function eye(c: C) {
  const outer = new Path2D('M -24 0 Q -12 -16 0 -16 Q 12 -16 24 0 Q 12 16 0 16 Q -12 16 -24 0 Z');
  part(c, outer, lin(c, 0, -16, 0, 16, BONE));
  dot(c, 0, 0, 10, rad(c, -3, -3, 1, 11, [[0, '#d8c070'], [0.5, '#8a5a20'], [1, '#3a1a08']]), 2);
  c.strokeStyle = 'rgba(40,20,5,0.5)'; c.lineWidth = 0.6;
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; c.beginPath(); c.moveTo(Math.cos(a) * 5, Math.sin(a) * 5); c.lineTo(Math.cos(a) * 9.5, Math.sin(a) * 9.5); c.stroke(); }
  dot(c, 0, 0, 4.2, '#060404', 1);
  dot(c, -3.5, -3.5, 1.8, 'rgba(255,255,255,0.9)', 0.1);
  shade(c, 'M -20 -2 Q -10 -14 0 -14 Q 10 -14 20 -2', 1.4, 0.4);
}
function heart(c: C) {
  const p = new Path2D('M 0 22 Q -26 4 -20 -10 Q -14 -22 -2 -14 L 0 -12 L 2 -14 Q 14 -22 20 -10 Q 26 4 0 22 Z');
  part(c, p, rad(c, -7, -8, 2, 28, [[0, '#c4c2bc'], [0.45, '#7c7a74'], [1, '#2e2d2a']]));
  c.save(); c.clip(p);
  c.strokeStyle = 'rgba(30,30,28,0.55)'; c.lineWidth = 1;
  c.stroke(new Path2D('M -4 -10 Q -8 0 -2 8 M 6 -12 Q 10 -2 4 6 Q 0 12 2 18 M -14 -6 Q -10 2 -12 8'));
  c.restore();
  // vessels, stumped
  part(c, new Path2D('M -4 -14 L -6 -24 L -1 -24 L 0 -13 Z'), lin(c, -6, -24, 0, -13, IRON), 2);
  part(c, new Path2D('M 3 -14 L 6 -22 L 10 -20 L 6 -12 Z'), lin(c, 3, -22, 10, -12, IRON), 2);
  hl(c, 'M -16 -10 Q -12 -17 -5 -13', 1.3, 0.6);
}
function wickstone(c: C) {
  const p = new Path2D('M -16 8 Q -20 -6 -8 -14 Q 4 -20 14 -12 Q 22 -2 16 10 Q 8 20 -4 18 Q -14 16 -16 8 Z');
  part(c, p, rad(c, -4, -6, 2, 24, [[0, '#6a625a'], [0.6, '#38332e'], [1, '#1a1714']]));
  c.save(); c.clip(p);
  c.strokeStyle = 'rgba(255,170,80,0.8)'; c.lineWidth = 1.2;
  c.shadowColor = 'rgba(255,140,40,0.9)'; c.shadowBlur = 6;
  c.stroke(new Path2D('M -12 2 Q -4 -2 0 4 Q 4 10 12 4 M 0 4 Q 2 -6 8 -10'));
  c.restore();
  hl(c, 'M -14 0 Q -14 -10 -6 -13', 1.2, 0.4);
}
function bell(c: C, wet = false) {
  const p = new Path2D('M -16 14 Q -16 -18 0 -20 Q 16 -18 16 14 L 20 18 L -20 18 Z');
  part(c, p, lin(c, -18, 0, 18, 0, wet ? [[0, '#8aa0a0'], [0.4, '#4a6064'], [1, '#1e2a2c']] : BRASS));
  c.save(); c.clip(p);
  for (const y of [-6, 6]) shade(c, `M -18 ${y} Q 0 ${y + 2} 18 ${y}`, 1.2, 0.5);
  c.restore();
  hl(c, 'M -11 10 Q -12 -12 -2 -16', 1.6, 0.6);
  const loop = new Path2D(); loop.arc(0, -22, 4, Math.PI, 0);
  c.lineWidth = 4; c.strokeStyle = INK; c.stroke(loop);
  c.lineWidth = 2; c.strokeStyle = wet ? '#5a7074' : '#9a7a40'; c.stroke(loop);
  if (wet) {
    for (const [x, y] of [[-12, 22], [4, 25], [14, 21]]) {
      c.fillStyle = 'rgba(150,190,200,0.85)';
      c.fill(new Path2D(`M ${x} ${y - 4} Q ${x + 2} ${y} ${x} ${y + 1.5} Q ${x - 2} ${y} ${x} ${y - 4} Z`));
    }
  }
}
function emberSeed(c: C) {
  c.save();
  c.shadowColor = 'rgba(255,120,40,0.9)'; c.shadowBlur = 14;
  dot(c, 0, 0, 12, rad(c, -2, -2, 1, 13, [[0, '#ffe0a0'], [0.4, '#ff8030'], [0.8, '#a02a0a'], [1, '#3a0a04']]), 2.4);
  c.restore();
  c.strokeStyle = 'rgba(30,8,2,0.75)'; c.lineWidth = 1.4;
  c.stroke(new Path2D('M -8 -4 Q -2 -2 0 4 Q 2 8 8 6 M 0 4 Q 4 -4 2 -10'));
  rimArc(c, 0, 0, 10, 0.6);
}
function thread(c: C) {
  c.lineCap = 'round';
  const d = 'M -24 14 C -10 -24 0 30 10 -6 S 22 -18 26 -10';
  c.lineWidth = 4.5; c.strokeStyle = INK; c.stroke(new Path2D(d));
  c.lineWidth = 2.2; c.strokeStyle = '#e8e4d8'; c.stroke(new Path2D(d));
  const knot = new Path2D(); knot.ellipse(4, 6, 4, 3, 0.6, 0, Math.PI * 2);
  part(c, knot, '#d8d2c2', 2);
  hl(c, 'M -20 6 C -14 -10 -8 -4 -4 6', 0.8, 0.8);
}
function moth(c: C) {
  const wing = new Path2D('M 0 -2 Q -8 -26 -26 -18 Q -30 -4 -18 4 Q -26 14 -16 22 Q -6 22 0 6 Z');
  const fill = lin(c, -26, -20, 0, 20, [[0, '#cfc2a4'], [0.6, '#8a7e66'], [1, '#4a4236']]);
  part(c, wing, fill);
  c.save(); c.clip(wing);
  dot(c, -14, -10, 4, rad(c, -14, -10, 0.5, 4, [[0, '#2a2218'], [0.5, '#6a5a40'], [1, '#cfc2a4']]), 0.1);
  c.strokeStyle = 'rgba(40,30,20,0.4)'; c.lineWidth = 0.7;
  c.stroke(new Path2D('M 0 0 L -22 -14 M 0 2 L -20 0 M 0 6 L -16 18'));
  c.restore();
  // a single torn wing: the dust is the point
  for (let i = 0; i < 14; i++) dot(c, 6 + (i * 7.3) % 18, -14 + (i * 5.1) % 28, 0.7, 'rgba(230,220,190,0.8)', 0.1);
  part(c, new Path2D('M -1 -6 Q 2 -8 2 0 Q 2 10 0 14 Q -2 10 -2 0 Z'), '#3a3026', 1.6);
}
function signet(c: C) {
  c.lineWidth = 9; c.strokeStyle = INK;
  c.beginPath(); c.ellipse(0, 8, 14, 12, 0, 0, Math.PI * 2); c.stroke();
  c.lineWidth = 5; c.strokeStyle = lin(c, -14, 0, 14, 0, [[0, '#d8d4cc'], [0.5, '#8a8680'], [1, '#4a4844']]);
  c.beginPath(); c.ellipse(0, 8, 14, 12, 0, 0, Math.PI * 2); c.stroke();
  const stone = new Path2D(); stone.ellipse(0, -6, 11, 9, 0, 0, Math.PI * 2);
  part(c, stone, rad(c, -3, -9, 1, 12, [[0, '#4a4a4e'], [1, '#08080a']]));
  // the heron
  c.strokeStyle = 'rgba(200,200,190,0.75)'; c.lineWidth = 1;
  c.stroke(new Path2D('M -4 0 L -2 -8 Q 0 -12 3 -11 L 6 -12 M -2 -8 L 2 -4 L 0 0'));
  rimArc(c, 0, -6, 10, 0.4);
}
function moss(c: C) {
  c.save();
  c.shadowColor = 'rgba(170,230,190,0.6)'; c.shadowBlur = 8;
  for (const [x, y, r] of [[-10, 4, 9], [6, -4, 10], [8, 10, 7], [-4, -10, 7], [-14, -6, 5]]) dot(c, x, y, r, rad(c, x - r * 0.3, y - r * 0.3, 0.5, r, [[0, '#e6f6e0'], [0.6, '#9cc0a0'], [1, '#4a6a50']]), 2);
  c.restore();
  for (let i = 0; i < 16; i++) dot(c, -14 + (i * 7.7) % 26, -12 + (i * 5.3) % 24, 0.8, 'rgba(240,255,240,0.8)', 0.1);
}
function crawlerLeg(c: C) {
  const seg = (d: string, w: number) => { c.lineCap = 'round'; c.lineWidth = w + 3; c.strokeStyle = INK; c.stroke(new Path2D(d)); c.lineWidth = w; c.strokeStyle = lin(c, -20, 20, 20, -20, [[0, '#5a4a3c'], [1, '#2a2018']]); c.stroke(new Path2D(d)); };
  seg('M -24 20 L -6 2', 5);
  seg('M -6 2 L 12 -6', 3.6);
  seg('M 12 -6 L 24 -24', 2.4);
  for (const [x, y] of [[-6, 2], [12, -6]]) dot(c, x, y, 3.2, '#3a2e24', 1.6);
  for (const [x, y] of [[-16, 12], [2, -2], [18, -14]]) hl(c, `M ${x - 2} ${y - 3} l 3 -1`, 0.8, 0.5);
  c.fillStyle = 'rgba(110,20,14,0.85)';
  c.fill(new Path2D('M -26 18 Q -28 24 -22 24 Q -20 20 -26 18 Z'));
}
function hollowArm(c: C) {
  const arm = new Path2D('M -24 22 Q -20 10 -8 4 L 4 -6 Q 8 -14 10 -22 L 14 -24 L 13 -18 L 18 -22 L 15 -14 L 20 -14 L 12 -8 Q 6 2 -4 10 Q -14 18 -18 26 Z');
  part(c, arm, lin(c, -24, 20, 20, -20, [[0, '#8a8478'], [0.5, '#5a564e'], [1, '#2a2824']]));
  shade(c, 'M -14 16 Q -4 6 6 -4', 1, 0.4);
  hl(c, 'M -20 18 Q -12 8 -4 4', 1, 0.35);
  c.fillStyle = 'rgba(30,25,20,0.8)';
  c.fill(new Path2D('M -24 22 Q -22 26 -18 26 Q -20 22 -24 22 Z'));
}
function worm(c: C) {
  for (let i = -2; i <= 2; i++) {
    const x = i * 9, y = Math.sin(i * 1.1) * 6;
    const p = new Path2D(); p.ellipse(x, y, 7, 8.5, 0.3, 0, Math.PI * 2);
    part(c, p, rad(c, x - 2, y - 3, 1, 10, [[0, '#d8a89a'], [0.6, '#8a5a52'], [1, '#3a2220']]), 2.6);
    shade(c, `M ${x - 3} ${y - 6} Q ${x - 5} ${y} ${x - 3} ${y + 6}`, 0.9, 0.5);
  }
  hl(c, 'M -20 -4 Q -10 -10 0 -6', 0.9, 0.4);
}
function gloamDust(c: C) {
  const pile = new Path2D('M -22 14 Q -12 -10 0 -12 Q 12 -10 22 14 Q 0 20 -22 14 Z');
  part(c, pile, rad(c, 0, 4, 2, 24, [[0, '#1a1a22'], [1, '#050508']]));
  for (let i = 0; i < 18; i++) dot(c, -16 + (i * 7.3) % 32, -6 + (i * 4.7) % 18, 0.7, 'rgba(120,120,150,0.8)', 0.1);
  // and something in it looks back
  dot(c, -4, 2, 1.4, '#c8c8d8', 0.4);
  dot(c, 4, 2, 1.4, '#c8c8d8', 0.4);
}
function gem(c: C) {
  const p = new Path2D('M 0 -22 L 18 -6 L 0 22 L -18 -6 Z');
  part(c, p, lin(c, -18, -22, 18, 22, [[0, '#b0c4e0'], [0.5, '#4a5e88'], [1, '#141c30']]));
  c.strokeStyle = 'rgba(220,230,255,0.45)'; c.lineWidth = 0.9;
  c.stroke(new Path2D('M -18 -6 L 18 -6 M -8 -6 L 0 -22 L 8 -6 M -8 -6 L 0 22 L 8 -6'));
  hl(c, 'M -14 -7 L -2 -19', 1.4, 0.8);
}
function idol(c: C) {
  const p = new Path2D('M -6 -24 Q 6 -26 8 -16 Q 9 -10 6 -8 Q 14 -2 14 10 L 16 24 L -16 24 L -14 10 Q -14 -2 -6 -8 Q -9 -10 -8 -16 Q -8 -22 -6 -24 Z');
  part(c, p, lin(c, -16, -24, 16, 24, [[0, '#a89a7c'], [0.6, '#6a5e48'], [1, '#3a3226']]));
  // a face worn smooth by thumbs
  c.fillStyle = 'rgba(255,248,230,0.25)';
  c.beginPath(); c.ellipse(-1, -16, 4, 5, 0, 0, Math.PI * 2); c.fill();
  shade(c, 'M -10 4 Q 0 8 10 4 M -12 14 Q 0 18 12 14', 1, 0.45);
  hl(c, 'M -11 10 Q -12 0 -6 -6', 1.1, 0.45);
}

const SEALS: Record<string, string> = { scroll_kindle: '#c04a1a', scroll_return: '#3a6a8a', scroll_sight: '#6a4a9a', scroll_still: '#4a7a5a', scroll_ash: '#5a5a5a', scroll_mend: '#a89a4a' };

/** Draw one icon into a square of side s at the current origin. */
export function drawIcon(ctx: CanvasRenderingContext2D, id: string, s: number) {
  const d = ITEMS[id];
  if (!d) return;
  ctx.save();
  ctx.translate(s / 2, s / 2);
  ctx.scale(s / 64, s / 64);
  const w = d.weapon, a = d.armor, l = d.light, sh = d.shield;
  if (w) {
    switch (w.shape) {
      case 'sword': sword(ctx, true); break;
      case 'dagger': dagger(ctx); break;
      case 'axe': axe(ctx); break;
      case 'cleaver': cleaver(ctx); break;
      case 'cudgel': cudgel(ctx); break;
      case 'mace': mace(ctx); break;
      case 'spear': spear(ctx); break;
      case 'sickle': sickle(ctx); break;
      case 'hammer': hammer(ctx); break;
      case 'crossbow': crossbow(ctx); break;
    }
  } else if (a) armour(ctx, a.shape);
  else if (sh) shield(ctx, sh.shape);
  else if (l) { if (l.shape === 'torch') torch(ctx); else lantern(ctx); }
  else if (d.cat === 'scroll') scroll(ctx, SEALS[id] ?? '#7a2a1a');
  else switch (id) {
    case 'marks': coins(ctx); break;
    case 'bolts': bolts(ctx); break;
    case 'bandage': bandage(ctx); break;
    case 'ration': ration(ctx); break;
    case 'oil': flask(ctx); break;
    case 'flare': flare(ctx); break;
    case 'salts': salts(ctx); break;
    case 'eye_ossen': eye(ctx); break;
    case 'grey_heart': heart(ctx); break;
    case 'wick_stone': wickstone(ctx); break;
    case 'hollow_bell': bell(ctx); break;
    case 'drowned_bell': bell(ctx, true); break;
    case 'ember_seed': emberSeed(ctx); break;
    case 'pale_thread': thread(ctx); break;
    case 'moth_wing': moth(ctx); break;
    case 'signet': signet(ctx); break;
    case 'pale_moss': moss(ctx); break;
    case 'crawler_leg': crawlerLeg(ctx); break;
    case 'hollow_arm': hollowArm(ctx); break;
    case 'worm_flesh': worm(ctx); break;
    case 'gloam_dust': gloamDust(ctx); break;
    case 'gem': gem(ctx); break;
    case 'idol': idol(ctx); break;
    default: dot(ctx, 0, 0, 12, '#7d7462');
  }
  ctx.restore();
}

const iconCache = new Map<string, string>();
/** A cached 128px image of an item, with a soft shadow so it sits in its pocket. */
export function iconURL(id: string): string {
  let u = iconCache.get(id);
  if (!u) {
    const S = 128;
    const art = document.createElement('canvas');
    art.width = art.height = S;
    drawIcon(art.getContext('2d')!, id, S * 0.86);
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const x = c.getContext('2d')!;
    x.shadowColor = 'rgba(0,0,0,0.7)';
    x.shadowBlur = 8;
    x.shadowOffsetX = 3;
    x.shadowOffsetY = 5;
    x.drawImage(art, S * 0.07, S * 0.07);
    u = c.toDataURL();
    iconCache.set(id, u);
  }
  return u;
}
