import { Body } from '../core/physics';
import { Entity } from './entity';
import type { Game } from '../game/game';
import { TAU, turnToward, rand } from '../core/math';
import { SIL } from './props';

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
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.facing + Math.sin(this.sway * 0.7) * 0.04);
    ctx.fillStyle = SIL;
    const big = this.look === 'smith' ? 1.25 : this.look === 'child' ? 0.7 : 1;
    ctx.scale(big, big);
    switch (this.look) {
      case 'apron':
        ctx.beginPath(); ctx.ellipse(0, 0, 6, 9.5, 0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.ellipse(3, 0, 4, 6, 0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(1, 0, 4.4, 0, TAU); ctx.fill();
        // bun
        ctx.beginPath(); ctx.arc(-3, 0, 2.6, 0, TAU); ctx.fill();
        break;
      case 'smith':
        ctx.beginPath(); ctx.ellipse(0, 0, 6.5, 11, 0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(1.5, 0, 4.6, 0, TAU); ctx.fill();
        ctx.strokeStyle = SIL; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, 9); ctx.lineTo(9, 12); ctx.stroke();
        ctx.fillRect(8, 9, 6, 6);
        break;
      case 'archivist':
        // tall, robed, with a long hood
        ctx.beginPath(); ctx.ellipse(-2, 0, 9, 8, 0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.moveTo(4, -4); ctx.lineTo(9, 0); ctx.lineTo(4, 4); ctx.lineTo(-6, 0); ctx.fill();
        ctx.strokeStyle = SIL; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(4, 7); ctx.lineTo(14, 9); ctx.stroke();
        break;
      case 'wanderer':
        // sits at the edge, hood up, a staff across the knees
        ctx.beginPath(); ctx.ellipse(0, 0, 8, 8, 0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(2, 0, 4.8, 0, TAU); ctx.fill();
        ctx.strokeStyle = SIL; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(5, -14); ctx.lineTo(4, 14); ctx.stroke();
        break;
      case 'child':
        ctx.beginPath(); ctx.ellipse(0, 0, 5, 8, 0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(1, 0, 4.5, 0, TAU); ctx.fill();
        break;
    }
    ctx.restore();
  }
}
