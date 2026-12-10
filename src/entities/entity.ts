import type { Body } from '../core/physics';
import type { Light } from '../render/lighting';
import type { Game } from '../game/game';
import type { DamageKind } from '../game/items';
import { distToSegment2 } from '../core/math';

export interface Hit {
  damage: number;
  kind: DamageKind | 'fire' | 'explosion' | 'bite';
  x: number;
  y: number;
  dx: number;
  dy: number;
  force: number;
  source?: Entity | null;
}

export interface HitPart {
  kind: 'body' | 'limb' | 'segment';
  index: number;
}

/** Flammability component. */
export class Fire {
  burning = false;
  heat = 0;
  light: Light | null = null;
  constructor(public fuel: number, public threshold = 1, public spread = 1, public size = 1) {}
}

let NEXT_ID = 1;

export abstract class Entity {
  id = NEXT_ID++;
  dead = false;
  body: Body | null = null;
  /** draw ordering: 0 floor, 1 props, 2 creatures, 3 overhead */
  layer = 1;
  light: Light | null = null;
  fire: Fire | null = null;
  hp = 0;
  maxHp = 0;
  isCreature = false;
  /** occludes light as an AABB (uses body box) */
  occluder = false;
  /** can be interacted with using E */
  interactive = false;
  interactRadius = 28;
  /** brief pale flash when struck */
  flashT = 0;
  /** a brief displacement when struck, drawn only */
  joltT = 0;
  joltX = 0;
  joltY = 0;
  protected _x = 0;
  protected _y = 0;

  get x() { return this.body ? this.body.x : this._x; }
  get y() { return this.body ? this.body.y : this._y; }
  set x(v: number) { if (this.body) this.body.x = v; else this._x = v; }
  set y(v: number) { if (this.body) this.body.y = v; else this._y = v; }

  /** approximate radius for culling / hit testing */
  get radius() { return this.body ? Math.max(this.body.r, this.body.hh) : 8; }

  update(_dt: number, _g: Game) {}
  draw(_ctx: CanvasRenderingContext2D, _g: Game) {}
  /** drawn additively after lighting, only if in player's sight */
  drawEmissive?(_ctx: CanvasRenderingContext2D, _g: Game): void;
  onTouch?(other: Entity | null, impulse: number): void;
  interact?(g: Game): void;
  /** returns true when the hint glyph should show */
  canInteract?(g: Game): boolean;

  /** Test a weapon line against this entity. */
  hitTestSegment(ax: number, ay: number, bx: number, by: number, thick: number): HitPart | null {
    const r = this.radius + thick;
    return distToSegment2(this.x, this.y, ax, ay, bx, by) < r * r ? { kind: 'body', index: 0 } : null;
  }
  takeHit?(hit: Hit, g: Game, part: HitPart): void;
  onBurnOut?(g: Game): void;
  onIgnite?(g: Game): void;
  onFall?(g: Game): void;
  onRemove?(g: Game): void;
}
