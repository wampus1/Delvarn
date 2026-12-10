import { Item, makeItem, makeScrollNames, ITEMS } from './items';

export interface Equip {
  weapon: Item | null;
  armor: Item | null;
  light: Item | null;
  art1: Item | null;
  art2: Item | null;
}

export type QuestState = 'offered' | 'active' | 'done';

/** Everything that persists between descents. */
export interface Profile {
  marks: number;
  inv: Item[];
  equip: Equip;
  stash: Item[];
  quests: Record<string, QuestState>;
  known: string[]; // identified scroll ids
  scrollNames: Record<string, string>;
  runs: number;
  deaths: number;
  deepest: number;
  /** lines people have said to you that you chose to remember */
  memories: string[];
  /** the notebook: whatever you chose to write down, page by page */
  notes: string[];
  talked: Record<string, number>;
}

const KEY = 'delvarn.profile.v1';

export function newProfile(): Profile {
  const seed = Math.floor(Math.random() * 1e9);
  return {
    marks: 12,
    inv: [makeItem('torch'), makeItem('bandage', 2)],
    equip: { weapon: makeItem('cudgel'), armor: null, light: makeItem('torch'), art1: null, art2: null },
    stash: [makeItem('ration', 2)],
    quests: {},
    known: [],
    scrollNames: makeScrollNames(seed),
    runs: 0,
    deaths: 0,
    deepest: 0,
    memories: [],
    notes: Array(16).fill(''),
    talked: {},
  };
}

export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Profile;
      const valid = (it: Item | null) => !it || !!ITEMS[it.id];
      if (p.inv.every(valid) && p.stash.every(valid)) {
        const merged = { ...newProfile(), ...p };
        while (merged.notes.length < 16) merged.notes.push('');
        return merged;
      }
    }
  } catch { /* fall through */ }
  return newProfile();
}

export function saveProfile(p: Profile) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

export function wipeProfile() {
  localStorage.removeItem(KEY);
}

export function carriedWeight(p: Profile): number {
  let w = 0;
  for (const it of p.inv) w += ITEMS[it.id].weight * it.qty;
  for (const k of Object.keys(p.equip) as (keyof Equip)[]) { const it = p.equip[k]; if (it) w += ITEMS[it.id].weight; }
  return w;
}

export function countItem(p: Profile, id: string): number {
  let n = 0;
  for (const it of p.inv) if (it.id === id) n += it.qty;
  return n;
}

export function removeItem(p: Profile, id: string, qty: number): boolean {
  if (countItem(p, id) < qty) return false;
  for (let i = p.inv.length - 1; i >= 0 && qty > 0; i--) {
    const it = p.inv[i];
    if (it.id !== id) continue;
    const take = Math.min(qty, it.qty);
    it.qty -= take;
    qty -= take;
    if (it.qty <= 0) p.inv.splice(i, 1);
  }
  return true;
}

export function addItem(list: Item[], it: Item) {
  const d = ITEMS[it.id];
  if (d.stack) {
    const ex = list.find((x) => x.id === it.id);
    if (ex) { ex.qty += it.qty; return; }
  }
  list.push(it);
}

export function hasArtifact(p: Profile, effect: string): boolean {
  return [p.equip.art1, p.equip.art2].some((a) => a && ITEMS[a.id].effect === effect);
}

export function displayName(p: Profile, it: Item): string {
  const d = ITEMS[it.id];
  if (d.cat === 'scroll' && !p.known.includes(it.id)) return `Scroll marked “${p.scrollNames[it.id] ?? '???'}”`;
  return d.name;
}
