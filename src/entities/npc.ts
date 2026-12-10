import { Body } from '../core/physics';
import { Entity } from './entity';
import type { Game } from '../game/game';
import { TAU, turnToward, rand } from '../core/math';
import { paint, limb, line, circle, ellipse, rect, poly, T as P, Tone } from './paint';

export type NpcLook = 'apron' | 'smith' | 'archivist' | 'wanderer' | 'child';

export class Npc extends Entity {
  isCreature = false;
  layer = 2;
  interactive = true;
  interactRadius = 34;
  facing: number;
  sway = rand(0, 10);
  constructor(x: number, y: number, public npcId: string, public look: NpcLook, facing = Math.PI / 2) {
    super();
    this.body = new Body(x, y, 'circle', 9, Infinity);
    this.body.owner = this;
    this.facing = facing;
  }
  update(dt: number, g: Game) {
    this.sway += dt;
    const p = g.player;
    const d = Math.hypot(p.x - this.x, p.y - this.y);
    if (d < 90) this.facing = turnToward(this.facing, Math.atan2(p.y - this.y, p.x - this.x), 2 * dt);
  }
  interact(g: Game) {
    g.ui.openDialogue(this);
  }
  draw(ctx: CanvasRenderingContext2D) {
    const rot = this.facing + Math.sin(this.sway * 0.7) * 0.04;
    const br = 1 + Math.sin(this.sway * 1.7) * 0.025;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(rot);
    const big = this.look === 'smith' ? 1.2 : this.look === 'child' ? 0.72 : 1;
    ctx.scale(big, big * br);
    switch (this.look) {
      case 'apron': drawHedda(ctx, rot, this.sway); break;
      case 'smith': drawBrann(ctx, rot, this.sway); break;
      case 'archivist': drawIlse(ctx, rot, this.sway); break;
      case 'wanderer': drawWanderer(ctx, rot, this.sway); break;
      case 'child': drawPim(ctx, rot, this.sway); break;
    }
    ctx.restore();
  }
  drawEmissive(ctx: CanvasRenderingContext2D) {
    // Ilse's candle and Pim's jar are the only lights they carry
    const t = this.sway;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.facing + Math.sin(t * 0.7) * 0.04);
    if (this.look === 'archivist') {
      const f = 0.75 + Math.sin(t * 13) * 0.1 + Math.sin(t * 7.3) * 0.08;
      const gr = ctx.createRadialGradient(9, -7, 0, 9, -7, 7);
      gr.addColorStop(0, `rgba(255,220,150,${0.9 * f})`); gr.addColorStop(0.3, `rgba(255,160,80,${0.35 * f})`); gr.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(9, -7, 7, 0, TAU); ctx.fill();
    } else if (this.look === 'child') {
      const f = 0.5 + Math.sin(t * 1.3) * 0.2;
      ctx.scale(0.72, 0.72);
      const gr = ctx.createRadialGradient(9, 6, 0, 9, 6, 6);
      gr.addColorStop(0, `rgba(150,240,220,${0.8 * f})`); gr.addColorStop(1, 'rgba(90,200,200,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(9, 6, 6, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
}

// Each townsperson is told apart by the shape of their head and shoulders first:
// a headscarf and basket, a bald pate and a hammer, a tall hood and a book,
// a wide hat and a staff, a small head with tufts and a jar.

function head(ctx: CanvasRenderingContext2D, rot: number, x: number, r: number, tone: Tone) {
  paint(ctx, circle(x, 0, r), tone, rot, r, x, 0);
}

function drawHedda(ctx: CanvasRenderingContext2D, rot: number, t: number) {
  // shawl over a long skirt; arms forward holding a basket
  paint(ctx, ellipse(-1.5, 0, 7.5, 9.5), P.cloth, rot, 10, -1.5, 0, 1);
  const shawl = new Path2D();
  shawl.moveTo(3, -8.5); shawl.quadraticCurveTo(-7, -9, -6, 0); shawl.quadraticCurveTo(-7, 9, 3, 8.5);
  shawl.quadraticCurveTo(-1, 0, 3, -8.5); shawl.closePath();
  paint(ctx, shawl, { base: '#2a1714', hi: '#46271f', lo: '#12090a', rim: 'rgba(200,130,110,0.3)' }, rot, 9);
  ctx.globalAlpha = 0.5;
  for (let i = -6; i <= 6; i += 3) line(ctx, '#0a0505', 0.5, -5.5, i, -2, i * 0.9);
  ctx.globalAlpha = 1;
  // apron front
  paint(ctx, poly(1.5, -5, 5, -4, 5, 4, 1.5, 5), P.linen, rot, 5, 3, 0, 0.6);
  // arms to the basket
  limb(ctx, 0, -6.5, 7, -3, 1.8, 1.4, P.cloth, rot);
  limb(ctx, 0, 6.5, 7, 3, 1.8, 1.4, P.cloth, rot);
  const bsk = ellipse(9, 0, 3.6, 5.2);
  paint(ctx, bsk, P.straw, rot, 5, 9, 0, 0.8);
  ctx.save(); ctx.clip(bsk);
  for (let yy = -5; yy <= 5; yy += 1.5) line(ctx, 'rgba(20,14,6,0.6)', 0.4, 5, yy, 13, yy);
  ctx.restore();
  paint(ctx, circle(9.6, -1.6, 1.4), { base: '#3a1a12', hi: '#6a2c1e', lo: '#1a0a07' }, rot, 1.5, 9.6, -1.6, 0.4);
  paint(ctx, circle(8.4, 1.6, 1.2), { base: '#2f3018', hi: '#50522a', lo: '#14150a' }, rot, 1.2, 8.4, 1.6, 0.4);
  // head under a headscarf, bun behind
  paint(ctx, circle(-3.4, 0, 2.6), P.hair, rot, 3, -3.4, 0, 0.7);
  head(ctx, rot, 1, 4.3, { base: '#3a2320', hi: '#5a362b', lo: '#170d0b', rim: 'rgba(220,150,120,0.35)' });
  line(ctx, 'rgba(0,0,0,0.5)', 0.5, -2.2, -3.6, -2.2, 3.6);
  // knot tails of the scarf
  limb(ctx, -3, 2.5, -6 + Math.sin(t) * 0.6, 4.5, 0.9, 0.6, { base: '#3a2320', hi: '#5a362b', lo: '#170d0b' }, rot);
}

function drawBrann(ctx: CanvasRenderingContext2D, rot: number, t: number) {
  // broad back, leather apron, a hammer resting on the shoulder
  paint(ctx, ellipse(-1, 0, 6.5, 11), P.cloth, rot, 11, -1, 0, 1.1);
  paint(ctx, ellipse(1, 0, 4.5, 7.8), P.leather, rot, 8, 1, 0, 0.7);
  line(ctx, '#0d0906', 0.9, -1, -8, 3.5, -3);
  line(ctx, '#0d0906', 0.9, -1, 8, 3.5, 3);
  // thick bare forearms
  limb(ctx, -0.5, -9.5, 6, -10.5, 2.8, 2.2, P.skin, rot);
  limb(ctx, -0.5, 9.5, 5.5, 6, 2.8, 2.2, P.skin, rot);
  // hammer over the right shoulder: haft back across the body, head behind
  const k = Math.sin(t * 0.9) * 0.4;
  limb(ctx, 6, 6, -9, 10 + k, 1, 1, P.darkwood, rot);
  paint(ctx, rect(-13, 6.5 + k, 6, 7.5, 1), P.iron, rot, 5, -10, 10 + k, 0.8);
  paint(ctx, circle(5.5, 6, 2.1), P.skin, rot, 2, 5.5, 6, 0.6);
  paint(ctx, circle(6, -10.5, 2.1), P.skin, rot, 2, 6, -10.5, 0.6);
  // bald head with a full beard in front
  head(ctx, rot, 0.5, 4.6, P.skin);
  ctx.fillStyle = 'rgba(255,230,200,0.12)'; ctx.beginPath(); ctx.ellipse(-0.5, -1.6, 1.8, 1.1, -0.4, 0, TAU); ctx.fill();
  const beard = new Path2D();
  beard.moveTo(2, -3.8); beard.quadraticCurveTo(8.5, -2.5, 9.2, 0); beard.quadraticCurveTo(8.5, 2.5, 2, 3.8);
  beard.quadraticCurveTo(4, 0, 2, -3.8); beard.closePath();
  paint(ctx, beard, { base: '#2a1d14', hi: '#44301f', lo: '#0f0a07', rim: 'rgba(200,150,100,0.3)' }, rot, 4, 5, 0, 0.6);
}

function drawIlse(ctx: CanvasRenderingContext2D, rot: number, t: number) {
  // tall robe that pools on the floor behind her, a pointed hood, an open book and a candle
  const robe = new Path2D();
  robe.moveTo(3, -8); robe.bezierCurveTo(-6, -11, -12, -6, -13, 0); robe.bezierCurveTo(-12, 6, -6, 11, 3, 8);
  robe.quadraticCurveTo(5, 0, 3, -8); robe.closePath();
  paint(ctx, robe, { base: '#141622', hi: '#262a3a', lo: '#08090e', rim: 'rgba(150,160,200,0.3)' }, rot, 12, -4, 0);
  ctx.globalAlpha = 0.6;
  for (const yy of [-5, 0, 5]) line(ctx, '#05060a', 0.6, 0, yy * 0.6, -11, yy * 1.2);
  ctx.globalAlpha = 1;
  // arms to the book
  limb(ctx, 0, -6, 7, -3.5, 1.6, 1.3, { base: '#141622', hi: '#262a3a', lo: '#08090e' }, rot);
  limb(ctx, 0, 6, 7, 3.5, 1.6, 1.3, { base: '#141622', hi: '#262a3a', lo: '#08090e' }, rot);
  // open book: two pale pages and a spine
  const pg = { base: '#4e4636', hi: '#6c6250', lo: '#2a251c', rim: 'rgba(240,230,200,0.4)' };
  paint(ctx, poly(7, -0.2, 12.5, -0.6, 12.5, -6, 7, -5.4), pg, rot, 4, 10, -3, 0.6);
  paint(ctx, poly(7, 0.2, 12.5, 0.6, 12.5, 6, 7, 5.4), pg, rot, 4, 10, 3, 0.6);
  ctx.globalAlpha = 0.55;
  for (let i = 0; i < 4; i++) { line(ctx, '#1a160f', 0.35, 8, -1.6 - i * 1.1, 12, -1.8 - i * 1.1); line(ctx, '#1a160f', 0.35, 8, 1.6 + i * 1.1, 12, 1.8 + i * 1.1); }
  ctx.globalAlpha = 1;
  line(ctx, '#2a1810', 0.8, 7, 0, 12.5, 0);
  // candle stub on the book's corner
  paint(ctx, rect(8.2, -8, 1.8, 2, 0.4), P.linen, rot, 1.5, 9, -7, 0.4);
  // tall pointed hood
  const hood = new Path2D();
  hood.moveTo(-9, 0); hood.quadraticCurveTo(-4, -4.8, 1.5, -4.5); hood.arc(1.5, 0, 4.5, -Math.PI / 2, Math.PI / 2);
  hood.quadraticCurveTo(-4, 4.8, -9, 0); hood.closePath();
  paint(ctx, hood, { base: '#181a28', hi: '#2c3044', lo: '#08090e', rim: 'rgba(160,170,210,0.35)' }, rot, 6, -2, 0);
  ctx.fillStyle = '#030303'; ctx.beginPath(); ctx.ellipse(3.8, 0, 1.4, 2.5, 0, 0, TAU); ctx.fill();
  void t;
}

function drawWanderer(ctx: CanvasRenderingContext2D, rot: number, t: number) {
  // sits hunched, knees up, a staff across them, a bundle at his side, a wide hat
  paint(ctx, ellipse(-1, 0, 7.5, 8.5), P.cloak, rot, 9, -1, 0, 1);
  paint(ctx, ellipse(5, -3.4, 3.4, 2.6), P.cloth, rot, 3, 5, -3.4, 0.7);
  paint(ctx, ellipse(5, 3.4, 3.4, 2.6), P.cloth, rot, 3, 5, 3.4, 0.7);
  // bundle tied up beside him
  paint(ctx, circle(-4, 10.5, 3.6), P.linen, rot, 3.6, -4, 10.5, 0.7);
  line(ctx, 'rgba(10,8,5,0.8)', 0.6, -6.5, 9, -1.5, 12);
  // staff across the knees
  limb(ctx, 7, -15, 6, 15, 1, 1, P.darkwood, rot);
  paint(ctx, circle(7.2, -15.5, 1.6), P.darkwood, rot, 1.6, 7.2, -15.5, 0.5);
  limb(ctx, 0, -5.5, 6.4, -3, 1.6, 1.3, P.cloak, rot);
  limb(ctx, 0, 5.5, 6.2, 3, 1.6, 1.3, P.cloak, rot);
  // wide-brimmed hat, the brim dips with his breath
  const dip = Math.sin(t * 0.6) * 0.3;
  const brim = ellipse(1, 0, 7.6 + dip, 7.2);
  paint(ctx, brim, { base: '#1e1913', hi: '#352c21', lo: '#0b0907', rim: 'rgba(190,160,120,0.35)' }, rot, 8);
  ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.ellipse(1, 0, 4.4, 4.2, 0, 0, TAU); ctx.stroke();
  paint(ctx, circle(0.8, 0, 3.8), { base: '#241e17', hi: '#3d3326', lo: '#0e0b08' }, rot, 4, 0.8, 0, 0.6);
  line(ctx, '#3a1c12', 0.8, -2.8, -1.4, -2.6, 1.6);
}

function drawPim(ctx: CanvasRenderingContext2D, rot: number, t: number) {
  // a scarf too long for him trails behind, a jar held out in front
  const sw = Math.sin(t * 2.1) * 1.2;
  limb(ctx, -2, 2, -12, 4 + sw, 1.5, 1.1, { base: '#3a1a16', hi: '#5c2a21', lo: '#170908' }, rot);
  paint(ctx, ellipse(-0.5, 0, 5, 7.5), P.cloth, rot, 8, -0.5, 0, 1);
  limb(ctx, 0, -5, 7, -2, 1.6, 1.3, P.cloth, rot);
  limb(ctx, 0, 5, 7, 2, 1.6, 1.3, P.cloth, rot);
  const jar = ellipse(9, 0, 3, 3.6);
  paint(ctx, jar, { base: '#1a2c2a', hi: '#2e4a46', lo: '#0a1413', rim: 'rgba(160,240,230,0.5)' }, rot, 4, 9, 0, 0.7);
  paint(ctx, rect(10.8, -2.2, 1.6, 4.4, 0.5), P.wood, rot, 2, 11.6, 0, 0.4);
  paint(ctx, ellipse(-2, 0, 3.6, 4.2), { base: '#3a1a16', hi: '#5c2a21', lo: '#170908', rim: 'rgba(230,140,120,0.3)' }, rot, 5, -2, 0, 0.6);
  // head with tufts sticking out
  head(ctx, rot, 1.2, 4.6, P.hair);
  for (const [tx, ty, ta] of [[-2.4, -3.6, -2.2], [-3.4, 0.6, 3.1], [-1.5, 4, 2.2], [1.5, -4.6, -1.6]] as const) {
    paint(ctx, poly(tx, ty, tx + Math.cos(ta) * 2.4 - Math.sin(ta) * 0.8, ty + Math.sin(ta) * 2.4 + Math.cos(ta) * 0.8, tx + Math.cos(ta) * 2.6, ty + Math.sin(ta) * 2.6), P.hair, rot, 2, tx, ty, 0.5);
  }
}
