import type { Game } from '../game/game';
import { ITEMS, Item, iconURL, makeItem, ItemDef } from '../game/items';
import { Equip, displayName, addItem, countItem, removeItem, saveProfile } from '../game/profile';
import { NPCS, QUESTS, QuestDef } from '../game/dialogue';
import type { Npc } from '../entities/npc';
import { audio } from '../core/audio';
import { wipeProfile } from '../game/profile';

type Panel = 'none' | 'inventory' | 'dialogue' | 'shop' | 'stash' | 'pause';

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** DOM overlay panels. They do not pause the world. */
export class UI {
  root: HTMLElement;
  panel: Panel = 'none';
  private npc: Npc | null = null;
  private selected: Item | null = null;
  private tip: HTMLElement;

  constructor(public g: Game) {
    this.root = document.getElementById('ui')!;
    this.tip = h('div', 'tip');
    document.body.appendChild(this.tip);
    window.addEventListener('keydown', (e) => {
      if (this.panel !== 'dialogue') return;
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= 9) {
        const btn = this.root.querySelectorAll<HTMLButtonElement>('.opts button')[n - 1];
        btn?.click();
      }
    });
    document.addEventListener('mousemove', (e) => {
      this.tip.style.left = e.clientX + 16 + 'px';
      this.tip.style.top = e.clientY + 12 + 'px';
    });
  }

  private open(p: Panel) {
    this.panel = p;
    this.g.input.uiCapture = p !== 'none';
    this.g.paused = p === 'pause';
    this.selected = null;
    this.render();
  }
  closeAll() {
    this.npc = null;
    this.open('none');
    this.hideTip();
  }
  toggleInventory() {
    if (this.panel === 'inventory') this.closeAll();
    else if (this.panel === 'none') { audio.ui(); this.open('inventory'); }
  }
  openDialogue(n: Npc) { this.npc = n; audio.ui(); this.open('dialogue'); }
  openStash() { this.open('stash'); }
  togglePause() {
    if (this.panel === 'pause') this.closeAll();
    else { audio.ui(); this.npc = null; this.open('pause'); }
  }
  refresh() { if (this.panel !== 'none') this.render(); }

  private hideTip() { this.tip.style.display = 'none'; }
  private showTip(it: Item, price?: number) {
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
      pr.innerHTML = `<span class="coin"></span>${price}`;
      this.tip.appendChild(pr);
    }
    this.tip.style.display = 'block';
  }

  private pips(d: ItemDef, it: Item): HTMLElement | null {
    const rows: [string, number][] = [];
    if (d.weapon) {
      const w = d.weapon;
      rows.push(['harm', Math.round(w.damage / 6)], ['reach', w.kind === 'ranged' ? 6 : Math.round(w.reach / 10)], ['pace', Math.max(1, 6 - Math.round((w.windup + w.recover) * 5))]);
      rows.push([w.kind === 'slash' ? 'cuts' : w.kind === 'blunt' ? 'breaks' : w.kind === 'pierce' ? 'pierces' : 'looses', 0]);
    }
    if (d.armor) rows.push(['ward', Math.round(d.armor.protect * 10)], ['burden', Math.round(d.armor.slow * 30)]);
    if (d.light) rows.push(['reach', Math.round(d.light.radius / 50)], ['left', Math.ceil(((it.fuel ?? 0) / d.light.fuel) * 6)]);
    if (d.weight >= 1) rows.push(['heft', Math.min(8, Math.round(d.weight / 2))]);
    if (!rows.length) return null;
    const box = h('div', 'pips');
    for (const [label, n] of rows) {
      const r = h('div', 'piprow');
      r.appendChild(h('span', 'plabel', label));
      const dots = h('span', 'pdots');
      dots.textContent = n > 0 ? '•'.repeat(Math.min(10, n)) : '';
      r.appendChild(dots);
      box.appendChild(r);
    }
    return box;
  }

  private slot(it: Item | null, onClick: () => void, price?: number, cls = '', onDouble?: () => void, onRight?: () => void): HTMLElement {
    const s = h('div', 'slot ' + cls);
    if (it) {
      const img = h('img');
      img.src = iconURL(it.id);
      s.appendChild(img);
      if (it.qty > 1) s.appendChild(h('span', 'qty', String(it.qty)));
      const d = ITEMS[it.id];
      if (d.light && it.fuel !== undefined) {
        const bar = h('span', 'fuel');
        bar.style.width = Math.max(0, (it.fuel / d.light.fuel) * 100) + '%';
        s.appendChild(bar);
      }
      if (this.selected === it) s.classList.add('sel');
      s.onmouseenter = () => this.showTip(it, price);
      s.onmouseleave = () => this.hideTip();
      s.onclick = () => { audio.ui(); onClick(); };
      if (onDouble) s.ondblclick = () => onDouble();
      s.oncontextmenu = (e) => { e.preventDefault(); onRight?.(); };
    } else s.classList.add('empty');
    return s;
  }

  private marks(): HTMLElement {
    const m = h('div', 'marks');
    m.innerHTML = `<span class="coin"></span>${this.g.profile.marks}`;
    return m;
  }

  render() {
    this.root.innerHTML = '';
    this.hideTip();
    if (this.panel === 'none') return;
    const wrap = h('div', 'panel ' + this.panel);
    this.root.appendChild(wrap);
    if (this.panel === 'inventory') this.renderInventory(wrap);
    else if (this.panel === 'dialogue') this.renderDialogue(wrap);
    else if (this.panel === 'shop') this.renderShop(wrap);
    else if (this.panel === 'stash') this.renderStash(wrap);
    else if (this.panel === 'pause') this.renderPause(wrap);
  }

  // --------------------------------------------------------------- inventory
  private renderInventory(wrap: HTMLElement) {
    const g = this.g, p = g.profile;
    const cols = h('div', 'cols');
    const eq = h('div', 'equip');
    const slots: [keyof Equip, string][] = [['weapon', '⚔'], ['armor', '⛨'], ['light', '✦'], ['art1', '◇'], ['art2', '◇']];
    for (const [k, glyph] of slots) {
      const row = h('div', 'eqrow');
      row.appendChild(h('span', 'glyph', glyph));
      row.appendChild(this.slot(p.equip[k], () => g.unequip(k), undefined, 'eqslot'));
      eq.appendChild(row);
    }
    cols.appendChild(eq);
    const grid = h('div', 'grid');
    for (const it of p.inv) grid.appendChild(this.slot(it, () => { this.selected = it; this.render(); }, undefined, '',
      () => { if (['quest', 'trophy', 'currency', 'ammo'].includes(ITEMS[it.id].cat)) return; g.useItem(it); this.selected = null; this.render(); },
      () => { g.dropFromInv(it); this.selected = null; this.render(); }));
    for (let i = p.inv.length; i < 20; i++) grid.appendChild(this.slot(null, () => {}));
    cols.appendChild(grid);
    wrap.appendChild(cols);
    const actions = h('div', 'actions');
    const sel = this.selected;
    if (sel && p.inv.includes(sel)) {
      const d = ITEMS[sel.id];
      const verb = d.cat === 'scroll' ? 'Read' : ['weapon', 'armor', 'light', 'artifact'].includes(d.cat) ? 'Hold' : d.cat === 'consumable' ? 'Use' : null;
      if (verb) { const b = h('button', '', verb); b.onclick = () => { g.useItem(sel); this.selected = null; this.render(); }; actions.appendChild(b); }
      const dr = h('button', '', 'Leave it'); dr.onclick = () => { g.dropFromInv(sel); this.selected = null; this.render(); };
      actions.appendChild(dr);
    }
    wrap.appendChild(actions);
    const foot = h('div', 'foot');
    foot.appendChild(this.marks());
    const mem = h('div', 'memories');
    for (const q of QUESTS) if (p.quests[q.id] === 'active') mem.appendChild(h('div', 'mem', q.remember));
    foot.appendChild(mem);
    wrap.appendChild(foot);
  }

  // --------------------------------------------------------------- dialogue
  private renderDialogue(wrap: HTMLElement) {
    const g = this.g, p = g.profile;
    const n = this.npc!;
    const def = NPCS[n.npcId];
    const talked = p.talked[def.id] ?? 0;
    wrap.appendChild(h('div', 'who', def.name));
    const lines = p.runs >= 4 && talked % 3 === 2 ? def.late : def.lines;
    const text = h('div', 'say');
    wrap.appendChild(text);
    this.type(text, this.pendingLine ?? lines[talked % lines.length]);
    this.pendingLine = null;
    const opts = h('div', 'opts');
    const opt = (label: string, fn: () => void) => { const b = h('button', '', label); b.onclick = () => { audio.ui(); fn(); }; opts.appendChild(b); };
    // quests
    const q = this.questFor(def.id);
    if (q) {
      const st = p.quests[q.id];
      if (!st) opt('“Is there something you need?”', () => { p.quests[q.id] = 'active'; this.say(q.ask); saveProfile(p); });
      else if (st === 'active' && countItem(p, q.need.id) >= q.need.qty) opt(`Offer the ${ITEMS[q.need.id].name.toLowerCase()}`, () => this.complete(q));
    }
    if (def.shop) opt('Trade', () => this.open('shop'));
    opt('Leave', () => { p.talked[def.id] = talked + 1; this.closeAll(); });
    wrap.appendChild(opts);
  }

  private pendingLine: string | null = null;
  private say(line: string) { this.pendingLine = line; this.render(); }

  private type(el: HTMLElement, text: string) {
    let i = 0;
    const step = () => {
      if (!el.isConnected) return;
      i += 2;
      el.textContent = text.slice(0, i);
      if (i < text.length) setTimeout(step, 22);
    };
    step();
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

  // --------------------------------------------------------------- shop
  private renderShop(wrap: HTMLElement) {
    const g = this.g, p = g.profile;
    const def = NPCS[this.npc!.npcId];
    const shop = def.shop!;
    wrap.appendChild(h('div', 'who', def.name));
    const cols = h('div', 'cols');
    const left = h('div', 'shopcol');
    left.appendChild(h('div', 'colhead', 'theirs'));
    const lg = h('div', 'grid');
    for (const id of shop.sells) {
      const it = makeItem(id, 1);
      const price = Math.ceil(ITEMS[id].value * 1.4);
      const s = this.slot(it, () => {
        if (p.marks < price) { audio.hit(0, 0, 'metal', 0.1); return; }
        p.marks -= price;
        addItem(p.inv, makeItem(id, 1));
        audio.coin();
        this.render();
      }, price, p.marks < price ? 'dear' : '');
      lg.appendChild(s);
    }
    left.appendChild(lg);
    const right = h('div', 'shopcol');
    right.appendChild(h('div', 'colhead', 'yours'));
    const rg = h('div', 'grid');
    for (const it of p.inv) {
      const d = ITEMS[it.id];
      const buys = shop.buys.includes(d.cat) && d.value > 0;
      const price = Math.max(1, Math.floor(d.value * 0.5));
      rg.appendChild(this.slot(it, () => {
        if (!buys) return;
        removeItem(p, it.id, 1);
        p.marks += price;
        audio.coin();
        this.render();
      }, buys ? price : undefined, buys ? '' : 'nope'));
    }
    right.appendChild(rg);
    cols.appendChild(left);
    cols.appendChild(right);
    wrap.appendChild(cols);
    const foot = h('div', 'foot');
    foot.appendChild(this.marks());
    const back = h('button', '', 'Enough');
    back.onclick = () => this.open('dialogue');
    foot.appendChild(back);
    wrap.appendChild(foot);
  }

  // --------------------------------------------------------------- pause
  private wipeArmed = false;
  private renderPause(wrap: HTMLElement) {
    const g = this.g;
    wrap.appendChild(h('div', 'who', 'still'));
    const opts = h('div', 'popts');
    const btn = (label: string, fn: () => void) => { const b = h('button', '', label); b.onclick = () => { audio.ui(); fn(); }; opts.appendChild(b); return b; };
    btn('Return', () => this.closeAll());
    btn(g.softLight ? 'Soft shadows: on' : 'Soft shadows: off', () => { g.softLight = !g.softLight; this.render(); });
    const vol = h('label', 'vol', 'volume ');
    const range = h('input') as HTMLInputElement;
    range.type = 'range'; range.min = '0'; range.max = '1'; range.step = '0.05';
    range.value = String(audio.master?.gain.value ?? 0.8);
    range.oninput = () => { if (audio.master) audio.master.gain.value = parseFloat(range.value); };
    vol.appendChild(range);
    opts.appendChild(vol);
    btn(this.wipeArmed ? 'Forget everything? (again to confirm)' : 'Forget everything', () => {
      if (this.wipeArmed) { wipeProfile(); location.reload(); return; }
      this.wipeArmed = true;
      this.render();
    });
    wrap.appendChild(opts);
    const keys = h('div', 'keyhelp');
    keys.innerHTML = [
      ['wasd', 'walk'], ['shift', 'run'], ['ctrl', 'creep'], ['space', 'dodge · shove when still'],
      ['left mouse', 'strike · hold to gather'], ['right mouse', 'throw your light'], ['e', 'touch'], ['f', 'oil'], ['g', 'flare'], ['q', 'bandage'], ['tab', 'what you carry'],
    ].map(([k, v]) => `<div><span>${k}</span>${v}</div>`).join('');
    wrap.appendChild(keys);
  }

  // --------------------------------------------------------------- stash
  private renderStash(wrap: HTMLElement) {
    const p = this.g.profile;
    const cols = h('div', 'cols');
    const mk = (title: string, from: Item[], to: Item[]) => {
      const c = h('div', 'shopcol');
      c.appendChild(h('div', 'colhead', title));
      const gr = h('div', 'grid');
      for (const it of from) gr.appendChild(this.slot(it, () => {
        from.splice(from.indexOf(it), 1);
        addItem(to, it);
        saveProfile(p);
        this.render();
      }));
      for (let i = from.length; i < 15; i++) gr.appendChild(this.slot(null, () => {}));
      c.appendChild(gr);
      return c;
    };
    cols.appendChild(mk('kept', p.stash, p.inv));
    cols.appendChild(mk('carried', p.inv, p.stash));
    wrap.appendChild(cols);
    const foot = h('div', 'foot');
    foot.appendChild(this.marks());
    wrap.appendChild(foot);
  }
}
