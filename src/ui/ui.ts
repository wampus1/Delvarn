import type { Game } from '../game/game';
import { ITEMS, Item, iconURL, makeItem, ItemDef } from '../game/items';
import { Equip, displayName, addItem, countItem, removeItem, saveProfile, carriedWeight, wipeProfile } from '../game/profile';
import { NPCS, QUESTS, QuestDef } from '../game/dialogue';
import type { Npc } from '../entities/npc';
import { audio } from '../core/audio';

type Panel = 'none' | 'inventory' | 'dialogue' | 'shop' | 'stash' | 'pause' | 'notebook';

/** where a dragged thing came from */
interface Src { kind: 'inv' | 'stash' | 'shop' | 'equip'; item: Item; slot?: keyof Equip }
/** somewhere a dragged thing may land */
interface Target { accept(s: Src): boolean; drop(s: Src): void }

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

const NOTE_PAGES = 16;

/** grain textures, generated once and shared by the stylesheet */
function installTextures() {
  const noise = (freq: number, alpha: number, oct = 3) => {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='${oct}' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${alpha} 0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  };
  const root = document.documentElement.style;
  root.setProperty('--grain', noise(0.85, 0.5));
  root.setProperty('--leather', noise(0.32, 0.55, 4));
  root.setProperty('--fibre', noise(0.06, 0.12, 2));
  root.setProperty('--paper', noise(0.7, 0.16, 3));
}

/** A faint chalk figure on the inside of the flap: where the things you wear go. */
const DOLL = `<svg viewBox="0 0 240 330" class="dollsvg">
  <g fill="none" stroke="rgba(214,196,160,0.22)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M120 30 C 98 30 92 52 96 70 C 99 82 108 90 120 90 C 132 90 141 82 144 70 C 148 52 142 30 120 30 Z"/>
    <path d="M96 64 C 88 40 104 18 120 18 C 136 18 152 40 144 64" stroke-dasharray="3 5"/>
    <path d="M104 92 C 80 96 64 104 56 122 L 40 196 L 54 200 L 74 140 L 80 214 L 160 214 L 166 140 L 186 200 L 200 196 L 184 122 C 176 104 160 96 136 92"/>
    <path d="M80 214 L 70 312 L 112 312 L 120 236 L 128 312 L 170 312 L 160 214"/>
    <path d="M56 122 C 40 170 34 240 50 300" stroke-dasharray="2 6"/>
    <path d="M184 122 C 200 170 206 240 190 300" stroke-dasharray="2 6"/>
  </g>
</svg>`;

/**
 * DOM panels, made to look like things you hold: a satchel, a notebook,
 * a merchant's counter, the inside of a chest. Items are carried between them
 * by hand: pick one up, and put it down where it should go.
 */
export class UI {
  root: HTMLElement;
  panel: Panel = 'none';
  private npc: Npc | null = null;
  private tip: HTMLElement;
  private justOpened = false;
  private srcs = new WeakMap<HTMLElement, Src>();
  private targets = new WeakMap<HTMLElement, Target>();
  private clicks = new WeakMap<HTMLElement, () => void>();
  // drag state
  private pending: { src: Src; el: HTMLElement; x: number; y: number } | null = null;
  private drag: { src: Src; el: HTMLElement; ghost: HTMLElement; x: number; y: number; tx: number; ty: number; vx: number; over: HTMLElement | null } | null = null;
  private dirty = false;
  private spread = 0;
  private saveTimer = 0;
  private lastScribble = 0;

  constructor(public g: Game) {
    installTextures();
    this.root = document.getElementById('ui')!;
    this.tip = h('div', 'tip');
    document.body.appendChild(this.tip);
    window.addEventListener('keydown', (e) => {
      if (this.panel !== 'dialogue') return;
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= 9) this.root.querySelectorAll<HTMLButtonElement>('.opts button')[n - 1]?.click();
    });
    document.addEventListener('mousemove', (e) => {
      this.tip.style.left = Math.min(innerWidth - 300, e.clientX + 18) + 'px';
      this.tip.style.top = Math.min(innerHeight - 160, e.clientY + 14) + 'px';
    });
    this.root.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ================================================================ panels
  private open(p: Panel) {
    const changed = p !== this.panel;
    this.panel = p;
    this.g.input.uiCapture = p !== 'none';
    this.g.paused = p === 'pause';
    this.root.classList.toggle('dim', p === 'pause' || p === 'notebook');
    this.justOpened = changed;
    this.render();
  }
  closeAll() {
    const was = this.panel;
    this.npc = null;
    this.cancelDrag();
    if (was === 'inventory' || was === 'stash' || was === 'shop') audio.bag(false);
    if (was === 'notebook') { audio.paper(); this.flushNotes(); }
    // let the panel go the way it came
    const old = this.root.firstElementChild as HTMLElement | null;
    this.panel = 'none';
    this.g.input.uiCapture = false;
    this.g.paused = false;
    this.root.classList.remove('dim');
    this.hideTip();
    if (old) {
      old.classList.add('leaving');
      setTimeout(() => { if (old.parentElement && this.panel === 'none') old.remove(); }, 260);
    }
  }
  toggleInventory() {
    if (this.panel === 'inventory') this.closeAll();
    else if (this.panel === 'none') { audio.bag(true); this.open('inventory'); }
  }
  toggleNotebook() {
    if (this.panel === 'notebook') this.closeAll();
    else if (this.panel === 'none') { audio.paper(); this.open('notebook'); }
  }
  openDialogue(n: Npc) { this.npc = n; audio.ui(); this.open('dialogue'); }
  openStash() { audio.chest(this.g.player.x, this.g.player.y); this.open('stash'); }
  togglePause() {
    if (this.panel === 'pause') this.closeAll();
    else { audio.ui(); this.npc = null; this.open('pause'); }
  }
  refresh() {
    if (this.panel === 'none' || this.panel === 'notebook' || this.panel === 'pause') return;
    if (this.drag) { this.dirty = true; return; }
    this.render();
  }

  render() {
    this.root.innerHTML = '';
    this.hideTip();
    if (this.panel === 'none') return;
    const wrap = h('div', 'panel ' + this.panel + (this.justOpened ? ' enter' : ''));
    this.justOpened = false;
    this.root.appendChild(wrap);
    if (this.panel === 'inventory') this.renderInventory(wrap);
    else if (this.panel === 'dialogue') this.renderDialogue(wrap);
    else if (this.panel === 'shop') this.renderShop(wrap);
    else if (this.panel === 'stash') this.renderStash(wrap);
    else if (this.panel === 'pause') this.renderPause(wrap);
    else if (this.panel === 'notebook') this.renderNotebook(wrap);
  }

  // ================================================================ tooltips
  private hideTip() { this.tip.classList.remove('on'); }
  private showTip(it: Item, price?: number, verb?: string) {
    if (this.drag) return;
    const d = ITEMS[it.id];
    const p = this.g.profile;
    this.tip.innerHTML = '';
    this.tip.appendChild(h('div', 'tname', displayName(p, it) + (it.qty > 1 ? ` ×${it.qty}` : '')));
    const known = d.cat !== 'scroll' || p.known.includes(it.id);
    this.tip.appendChild(h('div', 'tdesc', known ? d.desc : 'The script is unfamiliar. It might do anything.'));
    const pips = this.pips(d, it);
    if (pips) this.tip.appendChild(pips);
    if (price !== undefined) {
      const pr = h('div', 'tprice');
      pr.innerHTML = `<span class="coin"></span>${price}${verb ? ` <i>${verb}</i>` : ''}`;
      this.tip.appendChild(pr);
    }
    this.tip.classList.remove('on');
    void this.tip.offsetWidth;
    this.tip.classList.add('on');
  }

  private pips(d: ItemDef, it: Item): HTMLElement | null {
    const rows: [string, number][] = [];
    if (d.weapon) {
      const w = d.weapon;
      rows.push(['harm', Math.round(w.damage / 6)], ['reach', w.kind === 'ranged' ? 6 : Math.round(w.reach / 10)], ['pace', Math.max(1, 6 - Math.round((w.windup + w.recover) * 5))]);
      rows.push([w.kind === 'slash' ? 'cuts' : w.kind === 'blunt' ? 'breaks' : w.kind === 'pierce' ? 'pierces' : 'looses', 0]);
    }
    if (d.armor) rows.push(['ward', Math.round(d.armor.protect * 10)], ['burden', Math.round(d.armor.slow * 30)]);
    if (d.shield) rows.push(['cover', Math.round(d.shield.cover * 3)], ['steadfast', Math.round((1 - d.shield.cost) * 8)]);
    if (d.light) rows.push(['reach', Math.round(d.light.radius / 50)], ['left', Math.ceil(((it.fuel ?? 0) / d.light.fuel) * 6)]);
    if (d.weight >= 1) rows.push(['heft', Math.min(8, Math.round(d.weight / 2))]);
    if (!rows.length) return null;
    const box = h('div', 'pips');
    for (const [label, n] of rows) {
      const r = h('div', 'piprow');
      r.appendChild(h('span', 'plabel', label));
      r.appendChild(h('span', 'pdots', n > 0 ? '•'.repeat(Math.min(10, n)) : ''));
      box.appendChild(r);
    }
    return box;
  }

  // ================================================================ pockets
  /** One place an item can sit. Items in it can be lifted (src); things can be put into it (target). */
  private pocket(it: Item | null, src: Src | null, target: Target | null, o: { cls?: string; price?: number; verb?: string; click?: () => void; use?: () => void; delay?: number } = {}): HTMLElement {
    const s = h('div', 'pocket ' + (o.cls ?? ''));
    if (target) { this.targets.set(s, target); s.dataset.drop = '1'; }
    if (it) {
      const img = h('img');
      img.src = iconURL(it.id);
      img.draggable = false;
      if (o.delay !== undefined) img.style.animationDelay = o.delay + 'ms';
      s.appendChild(img);
      if (it.qty > 1) s.appendChild(h('span', 'qty', String(it.qty)));
      const d = ITEMS[it.id];
      if (d.light && it.fuel !== undefined) {
        const bar = h('span', 'fuel');
        bar.style.width = Math.max(0, (it.fuel / d.light.fuel) * 100) + '%';
        s.appendChild(bar);
      }
      if (src) this.srcs.set(s, src);
      if (o.click) this.clicks.set(s, o.click);
      s.onmouseenter = () => this.showTip(it, o.price, o.verb);
      s.onmouseleave = () => this.hideTip();
      if (o.use) {
        s.ondblclick = () => o.use!();
        s.oncontextmenu = (e) => { e.preventDefault(); o.use!(); };
      }
    } else s.classList.add('empty');
    return s;
  }

  /** A pack pocket: lift from it, drop into it (reorder, unequip, take from chest or counter). */
  private packPocket(i: number, delay: number, sellTo?: { buys: string[] }): HTMLElement {
    const p = this.g.profile;
    const it = p.inv[i] ?? null;
    const target: Target = {
      accept: (s) => s.kind !== 'shop' || p.marks >= this.priceOf(s.item, 'buy'),
      drop: (s) => this.intoPack(s, i),
    };
    const sells = sellTo && it && sellTo.buys.includes(ITEMS[it.id].cat) && ITEMS[it.id].value > 0;
    return this.pocket(it, it ? { kind: 'inv', item: it } : null, target, {
      delay,
      cls: sellTo && it && !sells ? 'nope' : '',
      price: sellTo ? (sells ? this.priceOf(it!, 'sell') : undefined) : undefined,
      verb: sellTo && sells ? 'they would pay' : undefined,
      use: it ? () => this.useOrWear(it) : undefined,
      click: it && this.panel === 'stash' ? () => this.moveTo(it, p.inv, p.stash) : it && sells ? () => this.sell(it) : undefined,
    });
  }

  private intoPack(s: Src, at: number) {
    const g = this.g, p = g.profile;
    if (s.kind === 'inv') {
      const from = p.inv.indexOf(s.item);
      if (from < 0) return;
      // put it where it was set down; what was there takes its old place
      if (at < p.inv.length && at !== from) { const other = p.inv[at]; p.inv[at] = s.item; p.inv[from] = other; }
      else if (at >= p.inv.length) { p.inv.splice(from, 1); p.inv.push(s.item); }
      audio.place(0.7);
    } else if (s.kind === 'equip') {
      p.equip[s.slot!] = null;
      if (s.slot === 'light') audio.stopLoop('ptorch');
      if (at < p.inv.length && !ITEMS[s.item.id].stack) p.inv.splice(at, 0, s.item); else addItem(p.inv, s.item);
      audio.place();
    } else if (s.kind === 'stash') {
      this.moveTo(s.item, p.stash, p.inv, at);
      return;
    } else if (s.kind === 'shop') {
      this.buy(s.item.id);
      return;
    }
    saveProfile(p);
    this.render();
  }

  private useOrWear(it: Item) {
    const g = this.g;
    const d = ITEMS[it.id];
    if (['quest', 'trophy', 'currency', 'ammo'].includes(d.cat)) { audio.ui(); return; }
    g.useItem(it);
    this.render();
  }

  private moveTo(it: Item, from: Item[], to: Item[], at?: number) {
    const i = from.indexOf(it);
    if (i < 0) return;
    from.splice(i, 1);
    if (at !== undefined && at < to.length && !ITEMS[it.id].stack) to.splice(at, 0, it); else addItem(to, it);
    audio.place();
    saveProfile(this.g.profile);
    this.render();
  }

  private priceOf(it: Item, way: 'buy' | 'sell') {
    const v = ITEMS[it.id].value;
    return way === 'buy' ? Math.ceil(v * 1.4) : Math.max(1, Math.floor(v * 0.5));
  }
  private buy(id: string) {
    const p = this.g.profile;
    const price = this.priceOf(makeItem(id), 'buy');
    if (p.marks < price) { audio.hit(0, 0, 'metal', 0.1); return; }
    p.marks -= price;
    addItem(p.inv, makeItem(id, 1));
    audio.coin();
    audio.place();
    saveProfile(p);
    this.render();
  }
  private sell(it: Item) {
    const p = this.g.profile;
    if (!removeItem(p, it.id, 1)) return;
    p.marks += this.priceOf(it, 'sell');
    audio.coin();
    saveProfile(p);
    this.render();
  }

  private pack(wrap: HTMLElement, sellTo?: { buys: string[] }) {
    const p = this.g.profile;
    const grid = h('div', 'pack');
    const n = Math.max(20, Math.ceil((p.inv.length + 1) / 5) * 5);
    for (let i = 0; i < n; i++) grid.appendChild(this.packPocket(i, 40 + i * 18, sellTo));
    // the open mouth of the pack takes anything set down on it
    this.targets.set(grid, { accept: (s) => s.kind !== 'inv' && (s.kind !== 'shop' || p.marks >= this.priceOf(s.item, 'buy')), drop: (s) => this.intoPack(s, p.inv.length) });
    grid.dataset.drop = '1';
    wrap.appendChild(grid);
  }

  private purse(): HTMLElement {
    const m = h('div', 'purse');
    m.innerHTML = `<span class="coin"></span><span class="coin b"></span>${this.g.profile.marks}`;
    return m;
  }

  // ================================================================ satchel
  private renderInventory(wrap: HTMLElement) {
    const g = this.g, p = g.profile;
    const flap = h('div', 'flap');
    const doll = h('div', 'doll');
    doll.innerHTML = DOLL;
    // the figure itself: set something on it and it is worn, or used
    this.targets.set(doll, {
      accept: (s) => s.kind === 'inv' && !['quest', 'trophy', 'currency', 'ammo'].includes(ITEMS[s.item.id].cat),
      drop: (s) => this.useOrWear(s.item),
    });
    doll.dataset.drop = '1';
    const slots: [keyof Equip, string][] = [['weapon', 'hand'], ['light', 'offhand'], ['armor', 'chest'], ['art1', 'charm1'], ['art2', 'charm2']];
    for (const [k, place] of slots) {
      const it = p.equip[k];
      const target: Target = {
        accept: (s) => g.slotsFor(s.item).includes(k) && (s.kind === 'inv' || s.kind === 'stash' || s.kind === 'equip'),
        drop: (s) => {
          if (s.kind === 'equip') {
            // charms trade places
            const a = p.equip[s.slot!], b = p.equip[k];
            p.equip[k] = a; p.equip[s.slot!] = b;
            audio.equipSound();
          } else g.equipInto(s.item, k, s.kind === 'stash' ? p.stash : p.inv);
          saveProfile(p);
          this.render();
        },
      };
      const pk = this.pocket(it, it ? { kind: 'equip', item: it, slot: k } : null, target, {
        cls: 'worn ' + place,
        use: it ? () => { g.unequip(k); this.render(); } : undefined,
      });
      doll.appendChild(pk);
    }
    flap.appendChild(doll);
    const right = h('div', 'packside');
    this.pack(right);
    const foot = h('div', 'satchelfoot');
    foot.appendChild(this.purse());
    // burden: a strap that pulls tighter
    const w = carriedWeight(p);
    const strap = h('div', 'strap');
    const fill = h('div', 'strapfill');
    fill.style.width = Math.min(100, (w / 30) * 100) + '%';
    if (w > 18) strap.classList.add('heavy');
    strap.appendChild(fill);
    for (let i = 1; i < 6; i++) { const n = h('i'); n.style.left = i * 16.6 + '%'; strap.appendChild(n); }
    foot.appendChild(strap);
    right.appendChild(foot);
    right.appendChild(h('div', 'hint', 'lift and set down · twice to use · out of the satchel to leave it'));
    flap.appendChild(right);
    wrap.appendChild(flap);
  }

  // ================================================================ notebook
  private renderNotebook(wrap: HTMLElement) {
    const p = this.g.profile;
    while (p.notes.length < NOTE_PAGES) p.notes.push('');
    const book = h('div', 'book');
    const spine = h('div', 'spine');
    book.appendChild(spine);
    for (const side of [0, 1]) {
      const idx = this.spread * 2 + side;
      const page = h('div', 'page ' + (side ? 'right' : 'left'));
      if (this.turnIn && ((this.turnIn === 1 && side === 0) || (this.turnIn === -1 && side === 1))) page.classList.add(this.turnIn === 1 ? 'flipin-l' : 'flipin-r');
      const ta = h('textarea') as HTMLTextAreaElement;
      ta.spellcheck = false;
      ta.value = p.notes[idx] ?? '';
      ta.placeholder = idx === 0 && !p.notes.some((n) => n) ? '…' : '';
      ta.oninput = () => {
        p.notes[idx] = ta.value;
        const now = performance.now();
        if (now - this.lastScribble > 90) { audio.scribble(); this.lastScribble = now; }
        clearTimeout(this.saveTimer);
        this.saveTimer = window.setTimeout(() => saveProfile(p), 600);
      };
      page.appendChild(ta);
      page.appendChild(h('div', 'folio', String(idx + 1)));
      const canTurn = side ? this.spread < NOTE_PAGES / 2 - 1 : this.spread > 0;
      if (canTurn) {
        const ear = h('div', 'dogear');
        ear.onclick = () => this.turn(side ? 1 : -1, page);
        page.appendChild(ear);
      }
      book.appendChild(page);
    }
    book.appendChild(h('div', 'ribbon'));
    wrap.appendChild(book);
    this.turnIn = 0;
    setTimeout(() => (book.querySelector('textarea') as HTMLTextAreaElement | null)?.focus({ preventScroll: true }), 30);
  }
  private turnIn = 0;
  private turn(dir: number, page: HTMLElement) {
    this.flushNotes();
    audio.paper();
    page.classList.add(dir > 0 ? 'flipout-r' : 'flipout-l');
    setTimeout(() => {
      this.spread = Math.max(0, Math.min(NOTE_PAGES / 2 - 1, this.spread + dir));
      this.turnIn = dir;
      if (this.panel === 'notebook') this.render();
    }, 230);
  }
  private flushNotes() { clearTimeout(this.saveTimer); saveProfile(this.g.profile); }

  // ================================================================ dialogue
  private renderDialogue(wrap: HTMLElement) {
    const g = this.g, p = g.profile;
    const n = this.npc!;
    const def = NPCS[n.npcId];
    const talked = p.talked[def.id] ?? 0;
    const who = h('div', 'who');
    who.appendChild(h('span', '', def.name));
    wrap.appendChild(who);
    const lines = p.runs >= 4 && talked % 3 === 2 ? def.late : def.lines;
    const text = h('div', 'say');
    wrap.appendChild(text);
    this.ink(text, this.pendingLine ?? lines[talked % lines.length]);
    this.pendingLine = null;
    const opts = h('div', 'opts');
    let k = 0;
    const opt = (label: string, fn: () => void) => {
      const b = h('button', '');
      b.innerHTML = `<em>${++k}</em>${label}`;
      b.style.animationDelay = 300 + k * 90 + 'ms';
      b.onclick = () => { audio.ui(); fn(); };
      opts.appendChild(b);
    };
    const q = this.questFor(def.id);
    if (q) {
      const st = p.quests[q.id];
      if (!st) opt('“Is there something you need?”', () => { p.quests[q.id] = 'active'; this.say(q.ask); saveProfile(p); });
      else if (st === 'active' && countItem(p, q.need.id) >= q.need.qty) opt(`Offer the ${ITEMS[q.need.id].name.toLowerCase()}`, () => this.complete(q));
    }
    if (def.shop) opt('Trade', () => { audio.bag(true); this.justOpened = true; this.open('shop'); });
    opt('Leave', () => { p.talked[def.id] = talked + 1; this.closeAll(); });
    wrap.appendChild(opts);
  }

  private pendingLine: string | null = null;
  private say(line: string) { this.pendingLine = line; this.render(); }

  /** words arrive as ink does: each letter bleeds in after the last */
  private ink(el: HTMLElement, text: string) {
    const frag = document.createDocumentFragment();
    let delay = 0;
    for (const ch of text) {
      const s = h('span', 'ch');
      s.textContent = ch;
      s.style.animationDelay = delay + 'ms';
      delay += ch === ',' || ch === '.' || ch === '—' ? 140 : ch === ' ' ? 18 : 24;
      frag.appendChild(s);
    }
    el.appendChild(frag);
    el.onclick = () => el.classList.add('done');
  }

  private questFor(npc: string): QuestDef | null {
    const p = this.g.profile;
    for (const q of QUESTS) {
      if (q.giver !== npc) continue;
      if (p.quests[q.id] === 'done') continue;
      if (q.after && p.quests[q.after] !== 'done') continue;
      return q;
    }
    return null;
  }

  private complete(q: QuestDef) {
    const p = this.g.profile;
    if (!removeItem(p, q.need.id, q.need.qty)) return;
    p.quests[q.id] = 'done';
    if (q.reward.marks) { p.marks += q.reward.marks; audio.coin(); }
    for (const [id, n] of q.reward.items ?? []) addItem(p.inv, makeItem(id, n));
    saveProfile(p);
    this.say(q.thanks);
  }

  // ================================================================ counter
  private renderShop(wrap: HTMLElement) {
    const p = this.g.profile;
    const def = NPCS[this.npc!.npcId];
    const shop = def.shop!;
    const sign = h('div', 'sign');
    sign.appendChild(h('span', '', def.name));
    wrap.appendChild(sign);
    const top = h('div', 'countertop');
    const felt = h('div', 'felt');
    shop.sells.forEach((id, i) => {
      const it = makeItem(id, 1);
      const price = this.priceOf(it, 'buy');
      const cell = h('div', 'ware');
      cell.appendChild(this.pocket(it, { kind: 'shop', item: it }, null, {
        cls: p.marks < price ? 'dear' : '', price, verb: 'to buy', delay: 60 + i * 30,
        click: () => this.buy(id), use: () => this.buy(id),
      }));
      const tag = h('div', 'tag');
      tag.innerHTML = `<span class="coin"></span>${price}`;
      cell.appendChild(tag);
      felt.appendChild(cell);
    });
    // set your things down on their cloth to sell them
    this.targets.set(felt, { accept: (s) => s.kind === 'inv' && shop.buys.includes(ITEMS[s.item.id].cat) && ITEMS[s.item.id].value > 0, drop: (s) => this.sell(s.item) });
    felt.dataset.drop = '1';
    top.appendChild(felt);
    const bag = h('div', 'packside');
    this.pack(bag, shop);
    const foot = h('div', 'satchelfoot');
    foot.appendChild(this.purse());
    const back = h('button', 'plain', 'Enough');
    back.onclick = () => { audio.bag(false); this.open('dialogue'); };
    foot.appendChild(back);
    bag.appendChild(foot);
    top.appendChild(bag);
    wrap.appendChild(top);
  }

  // ================================================================ chest
  private renderStash(wrap: HTMLElement) {
    const p = this.g.profile;
    const box = h('div', 'chestbox');
    const inside = h('div', 'chestin');
    const n = Math.max(15, Math.ceil((p.stash.length + 1) / 5) * 5);
    for (let i = 0; i < n; i++) {
      const it = p.stash[i] ?? null;
      inside.appendChild(this.pocket(it, it ? { kind: 'stash', item: it } : null, {
        accept: (s) => s.kind === 'inv' || s.kind === 'equip' || s.kind === 'stash',
        drop: (s) => {
          if (s.kind === 'stash') {
            const a = p.stash.indexOf(s.item);
            if (i < p.stash.length) { const o = p.stash[i]; p.stash[i] = s.item; p.stash[a] = o; } else { p.stash.splice(a, 1); p.stash.push(s.item); }
            audio.place(0.7); saveProfile(p); this.render();
          } else if (s.kind === 'equip') { p.equip[s.slot!] = null; addItem(p.stash, s.item); audio.place(); saveProfile(p); this.render(); }
          else this.moveTo(s.item, p.inv, p.stash, i);
        },
      }, { delay: 40 + i * 14, click: it ? () => this.moveTo(it, p.stash, p.inv) : undefined }));
    }
    box.appendChild(inside);
    wrap.appendChild(box);
    const bag = h('div', 'packside');
    this.pack(bag);
    const foot = h('div', 'satchelfoot');
    foot.appendChild(this.purse());
    bag.appendChild(foot);
    wrap.appendChild(bag);
  }

  // ================================================================ pause
  private wipeArmed = false;
  private renderPause(wrap: HTMLElement) {
    const g = this.g;
    const card = h('div', 'card');
    card.appendChild(h('div', 'still', 'still'));
    const opts = h('div', 'popts');
    const btn = (label: string, fn: () => void) => { const b = h('button', 'plain', label); b.onclick = () => { audio.ui(); fn(); }; opts.appendChild(b); return b; };
    btn('Return', () => this.closeAll());
    btn(g.softLight ? 'Soft shadows: on' : 'Soft shadows: off', () => { g.softLight = !g.softLight; this.render(); });
    for (const [label, node, def] of [['all', audio.master, 0.8], ['music', audio.music, 0.55]] as const) {
      const vol = h('label', 'vol', label);
      const range = h('input') as HTMLInputElement;
      range.type = 'range'; range.min = '0'; range.max = '1'; range.step = '0.05';
      range.value = String(node?.gain.value ?? def);
      range.oninput = () => { if (node) node.gain.value = parseFloat(range.value); };
      vol.appendChild(range);
      opts.appendChild(vol);
    }
    btn(this.wipeArmed ? 'Forget everything? (again to confirm)' : 'Forget everything', () => {
      if (this.wipeArmed) { wipeProfile(); location.reload(); return; }
      this.wipeArmed = true;
      this.render();
    });
    card.appendChild(opts);
    const keys = h('div', 'keyhelp');
    keys.innerHTML = [
      ['wasd', 'walk'], ['shift', 'run'], ['ctrl', 'creep'], ['space', 'dodge · shove when still'],
      ['left mouse', 'strike · hold to gather'], ['right mouse', 'guard · parry just before a blow'], ['r', 'throw your light'], ['e', 'touch'],
      ['f', 'oil'], ['g', 'flare'], ['q', 'bandage'], ['tab', 'satchel'], ['n', 'notebook'],
    ].map(([k, v]) => `<div><span>${k}</span>${v}</div>`).join('');
    card.appendChild(keys);
    wrap.appendChild(card);
  }

  // ================================================================ carrying things by hand
  private onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    const el = (e.target as HTMLElement).closest('.pocket') as HTMLElement | null;
    if (!el) return;
    const src = this.srcs.get(el);
    if (!src) { const c = this.clicks.get(el); if (c) { audio.ui(); c(); } return; }
    this.pending = { src, el, x: e.clientX, y: e.clientY };
  }

  private onMove(e: PointerEvent) {
    if (this.pending && !this.drag && Math.hypot(e.clientX - this.pending.x, e.clientY - this.pending.y) > 5) this.beginDrag(e);
    const d = this.drag;
    if (!d) return;
    d.tx = e.clientX; d.ty = e.clientY;
    const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const over = (under?.closest('[data-drop]') as HTMLElement | null) ?? null;
    if (over !== d.over) {
      d.over?.classList.remove('over', 'refuse');
      d.over = over;
      if (over && over !== d.el) {
        const t = this.targets.get(over);
        over.classList.add(t && t.accept(d.src) ? 'over' : 'refuse');
      }
    }
    const outside = !under?.closest('.panel');
    d.ghost.classList.toggle('away', outside && this.canLeave(d.src));
  }

  private beginDrag(e: PointerEvent) {
    const pd = this.pending!;
    this.pending = null;
    this.hideTip();
    const ghost = h('div', 'ghost');
    const img = h('img');
    img.src = iconURL(pd.src.item.id);
    ghost.appendChild(img);
    document.body.appendChild(ghost);
    pd.el.classList.add('lifted');
    this.drag = { src: pd.src, el: pd.el, ghost, x: e.clientX, y: e.clientY, tx: e.clientX, ty: e.clientY, vx: 0, over: null };
    audio.lift();
    const step = () => {
      const d = this.drag;
      if (!d || d.ghost !== ghost) return;
      // the hand lags a little; heavy things lag more
      const k = 0.42 / (1 + ITEMS[d.src.item.id].weight * 0.04);
      const nx = d.x + (d.tx - d.x) * k;
      d.vx = d.vx * 0.7 + (nx - d.x) * 0.3;
      d.x = nx;
      d.y += (d.ty - d.y) * k;
      ghost.style.transform = `translate(${d.x - 36}px, ${d.y - 36}px) rotate(${Math.max(-25, Math.min(25, d.vx * 2.2))}deg)`;
      requestAnimationFrame(step);
    };
    step();
  }

  /** only what you carry can be left on the ground */
  private canLeave(s: Src) { return this.panel === 'inventory' && (s.kind === 'inv' || s.kind === 'equip'); }

  private onUp(e: PointerEvent) {
    if (this.pending && !this.drag) {
      // a plain click
      const c = this.clicks.get(this.pending.el);
      this.pending = null;
      if (c) { audio.ui(); c(); }
      return;
    }
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    d.over?.classList.remove('over', 'refuse');
    const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const t = d.over ? this.targets.get(d.over) : undefined;
    const settle = (x: number, y: number, ok: boolean) => {
      d.ghost.classList.add(ok ? 'settle' : 'back');
      d.ghost.style.transform = `translate(${x - 36}px, ${y - 36}px) rotate(0deg) scale(${ok ? 0.8 : 1})`;
      setTimeout(() => d.ghost.remove(), 180);
    };
    if (t && d.over !== d.el && t.accept(d.src)) {
      const r = d.over!.getBoundingClientRect();
      settle(r.left + r.width / 2, r.top + r.height / 2, true);
      t.drop(d.src);
      this.dirty = false;
      this.render();
      return;
    }
    if (!under?.closest('.panel') && this.canLeave(d.src)) {
      // let it fall: it lands at your feet in the world
      d.ghost.classList.add('fall');
      setTimeout(() => d.ghost.remove(), 400);
      const p = this.g.profile;
      if (d.src.kind === 'equip') { p.equip[d.src.slot!] = null; if (d.src.slot === 'light') audio.stopLoop('ptorch'); p.inv.push(d.src.item); }
      this.g.dropFromInv(d.src.item);
      audio.thud(this.g.player.x, this.g.player.y, 0.3);
      this.render();
      return;
    }
    if (t && d.over !== d.el) audio.hit(0, 0, 'wood', 0.15);
    const r = d.el.getBoundingClientRect();
    settle(r.left + r.width / 2, r.top + r.height / 2, false);
    d.el.classList.remove('lifted');
    if (this.dirty) { this.dirty = false; this.render(); }
  }

  private cancelDrag() {
    this.pending = null;
    if (this.drag) { this.drag.ghost.remove(); this.drag = null; }
  }
}
