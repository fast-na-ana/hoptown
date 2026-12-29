// HTML for the in-game panels: loadout picker (FFA/TDM/CTF) and buy menu (plant mode).
import { WEAPONS, MELEE, PRIMARIES, SECONDARIES, GUN_CLASS } from './config.js';
import { ICONS, niceName } from './hud.js';

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ARMOUR = '<svg viewBox="0 0 32 32"><path d="M16 2l12 5v8c0 8-5 13-12 15C9 28 4 23 4 15V7z"/></svg>';
const KIT = '<svg viewBox="0 0 32 32"><path d="M4 9h24v17H4zM11 5h10v4h-3V7h-4v2h-3zM14 12h4v4h4v4h-4v4h-4v-4h-4v-4h4z"/></svg>';
export const ITEM_ICONS = { armour: ARMOUR, kit: KIT, nade: ICONS.grenade, smoke: ICONS.smoke, flash: ICONS.flash };

export const LOADOUT_KEYS = [...PRIMARIES, ...SECONDARIES, ...Object.keys(MELEE)];
export const MELEE_NOTE = { knife: 'All-round', sticks: 'Fast, short reach', katana: 'Long reach, slow' };

let closeKey = 'B';
export function setPanelKey(k) { closeKey = k; }   // null on touch screens
const click = () => (closeKey === null ? 'Tap' : 'Click');
// only: a mode that hands out its own guns lists what is left to choose (Snipers: a scoped rifle and a melee weapon)
export function loadoutHtml(lo, pending, immediate, lockedAt = () => 0, only = null) {
  const can = (w) => !only || only.includes(w), cur = pending || lo;
  const grid = (list, from, cls) => `<div class="gp-grid ${cls}">${list.map((w, i) => (can(w) ? item(w, i + from) : '')).join('')}</div>`;
  const item = (w, i) => {
    const m = MELEE[w], slot = m ? 'melee' : PRIMARIES.includes(w) ? 'primary' : 'secondary', lk = lockedAt(w);
    return `<div class="gp-item${cur[slot] === w ? ' gp-on' : ''}${lk ? ' gp-off' : ''}" ${lk ? '' : `data-i="${i}"`}>${ICONS[w]}<b>${esc((m || WEAPONS[w]).name)}</b><span>${lk ? `${ICONS.lock} Level ${lk}` : m ? MELEE_NOTE[w] : GUN_CLASS[w].length < 4 ? GUN_CLASS[w] : niceName(GUN_CLASS[w])}</span></div>`;
  };
  return `<div class="gp-head"><h3>Loadout</h3><span class="mono">${pending && !immediate ? 'Applies on your next spawn' : click() + ' to equip'}</span></div>
    <div class="gp-sec">Primary</div>${grid(PRIMARIES, 0, only ? 'three' : 'five')}
    <div class="gp-two">${SECONDARIES.some(can) ? `<div><div class="gp-sec">Sidearm</div>${grid(SECONDARIES, PRIMARIES.length, 'three')}</div>` : ''}
      <div><div class="gp-sec">Melee</div>${grid(Object.keys(MELEE), PRIMARIES.length + SECONDARIES.length, 'three')}</div></div>
    <div class="gp-foot"><span>${closeKey === null ? 'Tap outside to close' : `Click outside or press <kbd>${esc(closeKey)}</kbd> to close`}</span><button type="button" class="gp-close">Done</button></div>`;
}

// items: [{ id, name, icon, price, owned, off, sub, gear, ask, asked }]
// team: [{ id, name, money, gun, armour, bare, want: { name, icon, price, ok } }]. want: the gun this teammate asks for, ok: you can pay for it
// The seconds are filled in from outside (.gp-left), so that the panel is only rebuilt when something in it changes
export function buyHtml({ money, items, team, role }) {
  const req = (it, i) => (it.ask && team.length ? `<button type="button" class="gp-req${it.asked ? ' on' : ''}" data-ask="${i}">${it.asked ? 'Requested' : 'Request'}</button>` : '');
  const card = (it, i) => `<div class="gp-item${it.owned ? ' gp-owned' : ''}${it.off ? ' gp-off' : ''}${it.asked ? ' gp-asked' : ''}" data-i="${i}">${it.icon}<b>${esc(it.name)}</b><span>${it.price ? '$' + it.price : 'Free'}${it.sub ? ', ' + esc(it.sub) : ''}</span>${req(it, i)}</div>`;
  const grid = (gear) => `<div class="gp-grid${gear ? ' five' : ''}">${items.map((it, i) => (!!it.gear === gear ? card(it, i) : '')).join('')}</div>`;
  const want = (m) => (m.want ? `<span class="w">${m.want.icon}Wants ${esc(m.want.name)}</span><button type="button" class="gp-give" data-give="${esc(m.id)}"${m.want.ok ? '' : ' disabled'}>${m.want.ok ? `Buy for ${esc(m.name)}, $${m.want.price}` : `You need $${m.want.price}`}</button>` : '');
  const mate = (m) => `<div class="gp-mate${m.want ? ' ask' : ''}"><b>${esc(m.name)}</b><span class="m">$${m.money}</span><span class="g${m.bare ? ' bare' : ''}">${m.gun || ''}${m.armour ? ARMOUR : ''}</span>${want(m)}</div>`;
  return `<div class="gp-head"><h3>Buy menu</h3><span class="mono">${niceName(role)} round, <span class="gp-left"></span>s left to buy</span><span class="money">$${money}</span></div>
    <div class="gp-buy${team.length ? '' : ' solo'}"><div>${grid(false)}<div class="gp-sec">Gear</div>${grid(true)}</div>
      ${team.length ? `<div class="gp-team"><div class="gp-sec">Your team</div><div class="gp-mates">${team.map(mate).join('')}</div></div>` : ''}</div>
    <div class="gp-foot"><span>${click()} to buy. ${team.length ? (closeKey === null ? 'Tap Request to ask your team for a gun' : 'Right-click a gun to request it from your team') : 'You can carry one primary at a time'}</span><button type="button" class="gp-close">Done</button></div>`;
}
