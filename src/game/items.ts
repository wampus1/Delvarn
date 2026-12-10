import { RNG } from '../core/math';

export type ItemCat = 'weapon' | 'armor' | 'light' | 'shield' | 'ammo' | 'currency' | 'artifact' | 'scroll' | 'quest' | 'consumable' | 'trophy';
export type DamageKind = 'slash' | 'blunt' | 'pierce' | 'ranged';

export interface WeaponStats {
  kind: DamageKind;
  reach: number;
  arc: number; // radians swept
  damage: number;
  windup: number;
  swing: number;
  recover: number;
  stamina: number;
  force: number;
  shape: 'sword' | 'axe' | 'mace' | 'spear' | 'dagger' | 'cleaver' | 'crossbow' | 'cudgel' | 'sickle' | 'hammer';
}

export interface ItemDef {
  id: string;
  name: string;
  cat: ItemCat;
  desc: string;
  value: number;
  weight: number;
  stack?: boolean;
  weapon?: WeaponStats;
  armor?: { protect: number; slow: number; shape: 'pad' | 'chain' | 'plate' };
  light?: { radius: number; fuel: number; color: [number, number, number]; shape: 'torch' | 'lantern' };
  /** held in the off-hand instead of a light. cover: half-angle guarded, cost: stamina per point of damage stopped */
  shield?: { cover: number; cost: number; shape: 'buckler' | 'kite' | 'tower'; slow: number };
  /** effect id for artifacts / scrolls / consumables */
  effect?: string;
  minDepth?: number;
}

const D: ItemDef[] = [
  // --- weapons
  { id: 'shortsword', name: 'Notched Shortsword', cat: 'weapon', desc: 'The notches are not from use. Someone counted something on it.', value: 30, weight: 2,
    weapon: { kind: 'slash', reach: 30, arc: 1.9, damage: 12, windup: 0.18, swing: 0.16, recover: 0.3, stamina: 14, force: 120, shape: 'sword' } },
  { id: 'hatchet', name: 'Woodsman\'s Hatchet', cat: 'weapon', desc: 'It still smells of resin, faintly.', value: 40, weight: 3,
    weapon: { kind: 'slash', reach: 26, arc: 1.5, damage: 18, windup: 0.28, swing: 0.14, recover: 0.4, stamina: 18, force: 180, shape: 'axe' } },
  { id: 'cleaver', name: 'Ossuary Cleaver', cat: 'weapon', desc: 'Heavy enough to argue with bone.', value: 110, weight: 6, minDepth: 2,
    weapon: { kind: 'slash', reach: 36, arc: 2.3, damage: 30, windup: 0.5, swing: 0.2, recover: 0.6, stamina: 30, force: 320, shape: 'cleaver' } },
  { id: 'cudgel', name: 'Knotted Cudgel', cat: 'weapon', desc: 'A branch that has seen things.', value: 15, weight: 3,
    weapon: { kind: 'blunt', reach: 28, arc: 1.6, damage: 11, windup: 0.25, swing: 0.16, recover: 0.35, stamina: 15, force: 300, shape: 'cudgel' } },
  { id: 'mace', name: 'Flanged Mace', cat: 'weapon', desc: 'Flanges like the petals of a cold flower.', value: 90, weight: 5,
    weapon: { kind: 'blunt', reach: 30, arc: 1.7, damage: 22, windup: 0.38, swing: 0.18, recover: 0.45, stamina: 24, force: 520, shape: 'mace' } },
  { id: 'spear', name: 'Boar Spear', cat: 'weapon', desc: 'The crossbar keeps things at a distance. Mostly.', value: 55, weight: 4,
    weapon: { kind: 'pierce', reach: 52, arc: 0.35, damage: 20, windup: 0.3, swing: 0.14, recover: 0.4, stamina: 18, force: 200, shape: 'spear' } },
  { id: 'dagger', name: 'Bodkin', cat: 'weapon', desc: 'Thin. Patient.', value: 25, weight: 1,
    weapon: { kind: 'pierce', reach: 22, arc: 0.5, damage: 10, windup: 0.08, swing: 0.08, recover: 0.16, stamina: 8, force: 60, shape: 'dagger' } },
  { id: 'crossbow', name: 'Wound Crossbow', cat: 'weapon', desc: 'Cranked tight. It hums when you breathe near it.', value: 140, weight: 5,
    weapon: { kind: 'ranged', reach: 600, arc: 0, damage: 28, windup: 0.45, swing: 0.05, recover: 1.1, stamina: 6, force: 260, shape: 'crossbow' } },

  { id: 'sickle', name: 'Reaper\'s Sickle', cat: 'weapon', desc: 'Made for cutting stalks. It has found other stalks.', value: 45, weight: 1.5,
    weapon: { kind: 'slash', reach: 24, arc: 1.7, damage: 9, windup: 0.1, swing: 0.1, recover: 0.2, stamina: 9, force: 80, shape: 'sickle' } },
  { id: 'warhammer', name: 'Gatewarden\'s Maul', cat: 'weapon', desc: 'It was made to knock on doors that would not open.', value: 160, weight: 9, minDepth: 2,
    weapon: { kind: 'blunt', reach: 34, arc: 1.4, damage: 34, windup: 0.6, swing: 0.2, recover: 0.7, stamina: 34, force: 760, shape: 'hammer' } },

  // --- armor
  { id: 'jerkin', name: 'Padded Jerkin', cat: 'armor', desc: 'Stitched over old stains.', value: 30, weight: 3, armor: { protect: 0.15, slow: 0.02, shape: 'pad' } },
  { id: 'chain', name: 'Chain Shirt', cat: 'armor', desc: 'Some rings are newer than others.', value: 120, weight: 8, armor: { protect: 0.32, slow: 0.08, shape: 'chain' } },
  { id: 'plate', name: 'Warden\'s Plate', cat: 'armor', desc: 'The last Warden did not need it any more.', value: 280, weight: 16, minDepth: 3, armor: { protect: 0.5, slow: 0.18, shape: 'plate' } },

  // --- light
  { id: 'torch', name: 'Pitch Torch', cat: 'light', desc: 'Wrapped tight. It will not last.', value: 6, weight: 1, light: { radius: 230, fuel: 150, color: [1, 0.62, 0.3], shape: 'torch' } },
  { id: 'lantern', name: 'Hooded Lantern', cat: 'light', desc: 'Its glass has a crack shaped like a river.', value: 90, weight: 2, light: { radius: 270, fuel: 360, color: [1, 0.8, 0.5], shape: 'lantern' } },

  // --- shields: they take the hand that would hold your light
  { id: 'buckler', name: 'Iron-rimmed Buckler', cat: 'shield', desc: 'Small enough to forget. Until it saves you.', value: 50, weight: 2.5, shield: { cover: 1.0, cost: 0.9, shape: 'buckler', slow: 0.0 } },
  { id: 'kite', name: 'Wayfarer\'s Kite Shield', cat: 'shield', desc: 'The sigil has been scraped away with care.', value: 120, weight: 5, minDepth: 1, shield: { cover: 1.3, cost: 0.6, shape: 'kite', slow: 0.04 } },
  { id: 'tower', name: 'Pavise of the Last Gate', cat: 'shield', desc: 'You could sleep behind it. Someone did.', value: 240, weight: 11, minDepth: 3, shield: { cover: 1.6, cost: 0.35, shape: 'tower', slow: 0.1 } },

  // --- ammo
  { id: 'bolts', name: 'Iron Bolts', cat: 'ammo', desc: 'Short, fat, fletched in grey.', value: 2, weight: 0.1, stack: true },

  // --- currency
  { id: 'marks', name: 'Tarnished Marks', cat: 'currency', desc: 'Every coin bears a different face.', value: 1, weight: 0, stack: true },

  // --- artifacts
  { id: 'eye_ossen', name: 'Eye of Ossen', cat: 'artifact', desc: 'It is warm. It is looking for something too.', value: 220, weight: 0.2, effect: 'sight', minDepth: 1 },
  { id: 'grey_heart', name: 'Grey Heart', cat: 'artifact', desc: 'Beats once for every three of yours.', value: 260, weight: 0.5, effect: 'regen', minDepth: 2 },
  { id: 'wick_stone', name: 'Wick-stone', cat: 'artifact', desc: 'Flames lean toward it, then calm.', value: 180, weight: 0.3, effect: 'fuel', minDepth: 1 },
  { id: 'hollow_bell', name: 'Clapperless Bell', cat: 'artifact', desc: 'Silent. Your footsteps feel silent too.', value: 240, weight: 0.4, effect: 'quiet', minDepth: 2 },
  { id: 'ember_seed', name: 'Ember Seed', cat: 'artifact', desc: 'A coal that refuses to finish.', value: 200, weight: 0.2, effect: 'fireward', minDepth: 2 },

  { id: 'pale_thread', name: 'Pale Thread', cat: 'artifact', desc: 'Tied round the wrist, it tugs you aside.', value: 190, weight: 0, effect: 'nimble', minDepth: 1 },
  { id: 'moth_wing', name: 'Moth Wing', cat: 'artifact', desc: 'Dust from it settles on your flame and the flame grows.', value: 170, weight: 0, effect: 'moth', minDepth: 1 },

  // --- scrolls (true names hidden until read)
  { id: 'scroll_kindle', name: 'Scroll of Kindling', cat: 'scroll', desc: 'The ink is still wet with heat.', value: 40, weight: 0.1, effect: 'kindle' },
  { id: 'scroll_return', name: 'Scroll of Return', cat: 'scroll', desc: 'It wants to go home. So do you.', value: 120, weight: 0.1, effect: 'return', minDepth: 1 },
  { id: 'scroll_sight', name: 'Scroll of Far Sight', cat: 'scroll', desc: 'The words describe a place you have not been. Yet.', value: 50, weight: 0.1, effect: 'map' },
  { id: 'scroll_still', name: 'Scroll of Stillness', cat: 'scroll', desc: 'Read it quietly.', value: 60, weight: 0.1, effect: 'still' },
  { id: 'scroll_ash', name: 'Scroll of Ash', cat: 'scroll', desc: 'Every flame near you will forget itself. Including yours.', value: 35, weight: 0.1, effect: 'ash' },
  { id: 'scroll_mend', name: 'Scroll of Mending', cat: 'scroll', desc: 'It smells of clean linen.', value: 45, weight: 0.1, effect: 'heal' },

  // --- consumables
  { id: 'bandage', name: 'Linen Bandage', cat: 'consumable', desc: 'Boiled, mostly.', value: 8, weight: 0.2, stack: true, effect: 'bandage' },
  { id: 'ration', name: 'Hard Ration', cat: 'consumable', desc: 'Bread, salt, something else.', value: 5, weight: 0.3, stack: true, effect: 'ration' },
  { id: 'oil', name: 'Oil Flask', cat: 'consumable', desc: 'Thrown, it remembers how to burn.', value: 14, weight: 0.5, stack: true, effect: 'oil' },
  { id: 'flare', name: 'Red Flare', cat: 'consumable', desc: 'Struck, it burns red and fierce and long, and sets nothing else alight.', value: 18, weight: 0.3, stack: true, effect: 'flare' },
  { id: 'salts', name: 'Bitter Salts', cat: 'consumable', desc: 'Your lungs will thank you later.', value: 12, weight: 0.1, stack: true, effect: 'salts' },

  // --- quest loot
  { id: 'signet', name: 'Ilse\'s Signet', cat: 'quest', desc: 'A heron, cut into black stone.', value: 0, weight: 0.1 },
  { id: 'pale_moss', name: 'Pale Moss', cat: 'quest', desc: 'It glows less now that it has been taken.', value: 6, weight: 0.1, stack: true },
  { id: 'drowned_bell', name: 'Drowned Bell', cat: 'quest', desc: 'Water drips from it, though it is dry.', value: 0, weight: 1.5, minDepth: 2 },

  // --- trophies (taken from the slain)
  { id: 'crawler_leg', name: 'Crawler Leg', cat: 'trophy', desc: 'It still tries to walk, sometimes.', value: 7, weight: 0.4, stack: true },
  { id: 'hollow_arm', name: 'Hollow Arm', cat: 'trophy', desc: 'Lighter than an arm should be.', value: 14, weight: 0.8, stack: true },
  { id: 'worm_flesh', name: 'Worm Segment', cat: 'trophy', desc: 'Rubbery. Ringed. Cold.', value: 5, weight: 0.5, stack: true },
  { id: 'gloam_dust', name: 'Gloam Dust', cat: 'trophy', desc: 'Darker than it should be in your palm.', value: 22, weight: 0, stack: true },
  { id: 'gem', name: 'Dull Gem', cat: 'trophy', desc: 'It shines only in the dark.', value: 35, weight: 0.1, stack: true },
  { id: 'idol', name: 'Small Idol', cat: 'trophy', desc: 'Its face has been worn smooth by thumbs.', value: 60, weight: 1 },
];

export const ITEMS: Record<string, ItemDef> = Object.fromEntries(D.map((d) => [d.id, d]));

export interface Item {
  id: string;
  qty: number;
  /** remaining fuel for lights */
  fuel?: number;
}

export function makeItem(id: string, qty = 1): Item {
  const def = ITEMS[id];
  const it: Item = { id, qty };
  if (def.light) it.fuel = def.light.fuel;
  return it;
}

export const def = (it: Item) => ITEMS[it.id];

/** Gibberish scroll names, shuffled per profile so knowledge must be earned. */
const SYLL = ['vel', 'oss', 'ar', 'nim', 'thul', 'ka', 'deth', 'ior', 'mun', 'zae', 'gor', 'ul', 'ves', 'pra', 'xen', 'lo'];
export function makeScrollNames(seed: number): Record<string, string> {
  const rng = new RNG(seed);
  const out: Record<string, string> = {};
  for (const d of D) {
    if (d.cat !== 'scroll') continue;
    const w = () => rng.pick(SYLL) + rng.pick(SYLL);
    out[d.id] = `${w()} ${w()}`.toUpperCase();
  }
  return out;
}

export interface LootCtx {
  depth: number;
  activeQuests: string[];
  rng: RNG;
}

/** Roll a loot item for a chest / drop. */
export function rollLoot(ctx: LootCtx, rich = false): Item {
  const { rng, depth } = ctx;
  // quest loot gets a chance when relevant quests are active
  if (ctx.activeQuests.includes('signet') && depth >= 1 && rng.chance(0.12)) return makeItem('signet');
  if (ctx.activeQuests.includes('bell') && depth >= 2 && rng.chance(0.15)) return makeItem('drowned_bell');
  const cat = rng.weighted<ItemCat>([
    ['currency', 30],
    ['consumable', 22],
    ['ammo', 8],
    ['scroll', 10],
    ['weapon', rich ? 10 : 6],
    ['armor', rich ? 8 : 4],
    ['artifact', rich ? 8 : 2 + depth * 0.5],
    ['light', 8],
    ['shield', rich ? 5 : 3],
    ['trophy', 6],
  ]);
  if (cat === 'currency') return makeItem('marks', rng.int(3, 10 + depth * 8) * (rich ? 2 : 1));
  if (cat === 'ammo') return makeItem('bolts', rng.int(3, 8));
  if (cat === 'trophy') return rng.chance(0.75) ? makeItem('gem', 1) : makeItem('idol');
  if (cat === 'light') return makeItem(rng.chance(0.85) ? 'torch' : 'lantern');
  const pool = D.filter((d) => d.cat === cat && (d.minDepth ?? 0) <= depth + (rich ? 1 : 0));
  const d = rng.pick(pool.length ? pool : D.filter((x) => x.id === 'ration'));
  return makeItem(d.id, d.stack ? rng.int(1, 2) : 1);
}

export { drawIcon, iconURL } from './icons';
