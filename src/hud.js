// DOM heads-up display. Everything here is cached or pooled: elements are only touched when a value
// changes, and one-shot effects use the Web Animations API so they never force a page layout.
import { sfx } from './audio.js';
import { TEAMS } from './modes.js';
import { SECONDARIES, MELEE, GRENADE, PLANT } from './config.js';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const ICONS = {
  rifle: '<svg viewBox="0 0 64 24"><path d="M2 9h34l3-3h10v3h13v4H49l-2 2H35l-3 7h-6l2-7h-6l-3 5h-6l2-5H2z"/></svg>',
  pistol: '<svg viewBox="0 0 40 28"><path d="M3 4h32v7H17l-3 13H6l3-13H3z"/></svg>',
  sniper: '<svg viewBox="0 0 80 22"><path d="M1 9h6l2-2h26V4h18v3h6v2h20v3H58l-3 2H40l-3 6h-5l1-6h-8l-4 5h-6l3-5H9L7 13H1z"/></svg>',
  smg: '<svg viewBox="0 0 56 26"><path d="M2 8h8V5h6v3h20l2-2h8v3h8v4h-8l-2 2h-6l-1 10h-6l1-10h-4l-3 6h-6l2-6H16v2h-4v-2H2z"/></svg>',
  shotgun: '<svg viewBox="0 0 84 20"><path d="M1 6h50v-2h30v4H51v2h22v4H51l-2 1H34l-3 5h-6l2-5H19l-4 3H3l2-4H1z"/></svg>',
  hcannon: '<svg viewBox="0 0 44 30"><path d="M2 3h38v9H22l-3 15h-9l3-15H8v2H5v-2H2z"/></svg>',
  burst: '<svg viewBox="0 0 66 24"><path d="M2 8h10V5h34l3-2h6v5h9v4h-9v2H45l-3 8h-6l1-8h-7l-1 4h-7l1-4h-5l-3 5h-6l2-5H2z"/></svg>',
  dmr: '<svg viewBox="0 0 78 24"><path d="M1 10h8l2-2h20V5h4V2h16v3h4v3h22v3H57l-2 2H44l-3 7h-5l1-7h-6l-4 6h-6l3-6H11l-2 2H1z"/></svg>',
  lmg: '<svg viewBox="0 0 74 28"><path d="M1 8h10l2-2h30V3h6v3h24v4H49v3H38v5c0 4-3 8-9 8h-4v-13h-4l-3 7h-6l2-7h-4l-2 3H1z"/></svg>',
  autosg: '<svg viewBox="0 0 70 26"><path d="M1 7h14l2-2h26l2-2h24v6H45v4H34v11h-9V13h-5l-3 6h-6l2-6H5l-2 2H1z"/></svg>',
  brute: '<svg viewBox="0 0 64 26"><path d="M1 9h11l2-3h24V3h8v3h4v3h12v5H50l-2 2H36l-1 9h-8l2-9h-6l-3 6h-7l2-6H3l-2 2z"/></svg>',
  mpistol: '<svg viewBox="0 0 44 32"><path d="M2 4h36v4h4v4h-4v1H21l-1 4h3v12h-7V17h-4l-2 9H3l3-13H2z"/></svg>',
  knife: '<svg viewBox="0 0 48 20"><path d="M2 8h14v5H2zM16 6h3v9h-3zM19 8h18c5 0 9 2 9 2s-5 3-12 3H19z"/></svg>',
  katana: '<svg viewBox="0 0 72 22"><path d="M1 15l3-3 16 3-1 4zM20 11h4v10h-4zM24 14l22-2 18-5 7-5-3 6-10 6-18 4-16 2z"/></svg>',
  sticks: '<svg viewBox="0 0 48 28"><path d="M2 24l3 3L44 6l-3-4zM1 21l4-2 4 6-4 3zM46 24l-3 3L4 6l3-4zM47 21l-4-2-4 6 4 3z"/></svg>',
  claws: '<svg viewBox="0 0 40 30"><path d="M4 2l5 1 3 12-1 13-5-12zM15 1l5 1 2 13-1 14-5-13zM26 2l5 1 2 12-2 13-4-12z"/></svg>',
  grenade: '<svg viewBox="0 0 32 32"><circle cx="15" cy="19" r="10"/><path d="M12 6h8v5h-8zM20 7l6-3 1 2-6 3z"/></svg>',
  smoke: '<svg viewBox="0 0 32 32"><path d="M4 14h3v-3h3V8h5V6h7v3h4v4h3v7h-3v2H6v-2H3v-4h1z"/><path d="M7 24h6v3H7zM16 24h9v3h-9z" opacity=".6"/></svg>',
  flash: '<svg viewBox="0 0 32 32"><path d="M14 1h4v8h-4zM14 23h4v8h-4zM1 14h8v4H1zM23 14h8v4h-8zM5 7l3-3 5 5-3 3zM19 23l3-3 5 5-3 3zM24 4l3 3-5 5-3-3zM10 20l3 3-5 5-3-3zM12 12h8v8h-8z"/></svg>',
  blink: '<svg viewBox="0 0 32 32"><ellipse cx="16" cy="16" rx="13" ry="5" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="16" cy="16" r="3.5"/><path d="M16 1l4 6h-8zM16 31l-4-6h8z"/></svg>',
  charge: '<svg viewBox="0 0 32 24"><path d="M3 6h26v14H3zM8 2h6v4H8zM20 9h6v4h-6z"/></svg>',
  hs: '<svg class="hs" viewBox="0 0 24 24"><path d="M8 5h8v2h2v7h-2v3H8v-3H6V7h2zM11 0h2v4h-2zM11 19h2v5h-2zM0 10h5v2H0zM19 10h5v2h-5zM9 9v2h2V9zM13 9v2h2V9z" fill-rule="evenodd"/></svg>',
  lock: '<svg class="ic" viewBox="0 0 16 16"><path d="M4 7V4h1V2h2V1h2v1h2v2h1v3h1v8H3V7zm2 0h4V5H9V3H7v2H6zm1 3v3h2v-3z" fill-rule="evenodd"/></svg>',
  star: '<svg class="ic" viewBox="0 0 16 16"><path d="M7 1h2v4h6v2h-2v2h-1v2h1v4h-2v-1H9v-1H7v1H5v1H3v-4h1V9H3V7H1V5h6z"/></svg>',
};

const title = (s) => { s = String(s).toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
export const niceName = (s) => String(s).toLowerCase().replace(/(^|[\s&]+)(\w)/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Ffa|Tdm)\b/g, (m) => m.toUpperCase()).replace(/\b(For|The)\b/g, (m) => m.toLowerCase());
const ord = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
// restartable one-shot animation (transform / opacity only)
function play(el, frames, ms, easing = 'ease-out') {
  if (el._an) el._an.cancel();
  return (el._an = el.animate(frames, { duration: ms, easing }));
}
// chunky pixel artwork for full-screen effects: painted tiny, scaled up without smoothing
function pixelImage(w, h, fn) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), id = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = fn(x, y), o = (y * w + x) * 4; id.data[o] = p[0]; id.data[o + 1] = p[1]; id.data[o + 2] = p[2]; id.data[o + 3] = p[3]; }
  g.putImageData(id, 0, 0);
  return c.toDataURL();
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// small tag that says what a player is on
export const pfTag = (pf) => pf === 'm' ? ' <i class="tagbot pf m">Mobile</i>' : pf === 'p' ? ' <i class="tagbot pf">PC</i>' : '';

// one word for what is in the melee slot: Knife, Sticks, Katana, Claws
export const meleeWord = (id) => MELEE[id] ? MELEE[id].name.split(' ').pop() : 'Claws';
export class Hud {
  constructor() {
    this.el = $('hud'); this.meleeIc = 'knife';
    this.feed = $('killfeed');
    this.cross = $('crosshair');
    this.hitm = $('hitmarker');
    this.promptText = '';
    this._cache = {}; this._els = {};
    // ability tiles are built once
    $('abilities').innerHTML = [
      ['nade', 'G', 'grenade', 'FRAG', 'Throw a grenade'],
      ['smoke', '4', 'smoke', 'SMOKE', 'Nobody sees through it'],
      ['flash', '5', 'flash', 'FLASH', 'Blinds enemies who look at it'],
      ['blink', 'Q', 'blink', 'BLINK', 'Throw, press again to warp'],
      ['melee', 'V', 'knife', 'KNIFE', 'One-hit melee'],
    ].map(([id, key, icon, name, sub]) => `
      <div class="ab" id="ab-${id}">
        <div class="ab-ring"></div>
        <div class="ab-icon">${ICONS[icon]}</div>
        <div class="ab-key">${key}</div>
        <div class="ab-text"><b>${name}</b><span id="ab-${id}-sub">${sub}</span></div>
        <div class="ab-pips" id="ab-${id}-pips"></div>
      </div>`).join('');
    // red screen edges (hurt + low health): dithered pixels, darkest in the corners
    const edge = pixelImage(96, 54, (x, y) => {
      const dx = Math.abs(x + 0.5 - 48) / 48, dy = Math.abs(y + 0.5 - 27) / 27;
      const k = Math.max(0, Math.pow(Math.max(dx, dy) * 0.55 + Math.hypot(dx, dy) * 0.45, 3.2) - 0.3) * 1.15;
      const a = Math.floor(Math.min(1, k) * 5 + (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16) / 5;
      return [214 - 60 * a, 22, 26, Math.round(Math.min(1, a) * 235)];
    });
    $('lowhp').innerHTML = `<div class="tint" style="background-image:url(${edge})"></div>`;
    $('vignette').style.backgroundImage = `url(${edge})`;
    // damage direction arcs
    const arc = pixelImage(44, 12, (x, y) => {
      const dx = x + 0.5 - 22, r = Math.hypot(dx, y + 0.5 - 44), on = r > 34.5 && r < 40.5 && Math.abs(dx) < 19, rim = r > 33.5 && r < 41.5 && Math.abs(dx) < 20;
      return on ? (r > 38.6 ? [255, 120, 96, 255] : [255, 62, 48, 255]) : rim ? [40, 6, 8, 170] : [0, 0, 0, 0];
    });
    this.arcs = Array.from({ length: 6 }, () => { const d = document.createElement('div'); d.className = 'dmg-ind'; d.style.backgroundImage = `url(${arc})`; $('dmg-layer').appendChild(d); return d; });
    this.arcN = 0;
    this.setSlots(['rifle', 'pistol', 'knife']);
  }
  show(v) { this.el.style.display = v ? 'block' : 'none'; }
  // current key labels per action (from the player's keybinds)
  key(id) { return (this.keys && this.keys[id]) || ({ use: 'F', buy: 'B', drop: 'X', reload: 'R', blink: 'Q', grenade: 'G', quickknife: 'V', silencer: 'T', help: 'H', map: 'M', chat: 'Y', scores: 'TAB', back2: 'ENTER', jump: 'SPACE', crouch: 'SHIFT', left: 'A', right: 'D', forward: 'W', primary: '1', sidearm: '2', knife: '3', smoke: '4', flash: '5' }[id]); }
  kb(id) { return `<kbd>${esc(this.key(id))}</kbd>`; }
  setKeys(labels) {
    this.keys = labels; this.dropKey = this.key('drop');
    const ab = { nade: 'grenade', smoke: 'smoke', flash: 'flash', blink: 'blink', melee: 'quickknife' };
    for (const [el, act] of Object.entries(ab)) { const k = document.querySelector(`#ab-${el} .ab-key`); if (k) k.textContent = this.key(act); }
    document.querySelectorAll('.mm-key').forEach(k => { k.textContent = this.key('map'); });
    this._slots = null;
    const kb = (id) => this.kb(id);
    $('help').innerHTML = `<h4>How to play <span>${esc(this.key('help'))} to hide</span></h4><ul>
      <li>${kb('jump')} jump, again in the air to <b>double jump</b>, hold to <b>bunny hop</b></li>
      <li>${kb('crouch')} while running to <b>slide</b>. Jump out of a slide to keep the speed</li>
      <li>${kb('left')}/${kb('right')} and turn the mouse in the air to <b>air strafe</b> faster</li>
      <li>Jump along a tall wall holding ${kb('forward')} to <b>wall run</b>, then ${kb('jump')} to <b>wall jump</b></li>
      <li>${kb('grenade')} <b>frag grenade</b>, 2 per life. The blast also knocks you back</li>
      <li>${kb('smoke')} <b>smoke</b>, ${kb('flash')} <b>flash</b> (Plant &amp; Defuse, from the buy menu)</li>
      <li>${kb('blink')} throw the <b>blink</b> disc, ${kb('blink')} again to teleport to it</li>
      <li>${kb('quickknife')} <b>quick melee</b>, one hit kills at close range</li>
      <li>${kb('primary')} primary, ${kb('sidearm')} sidearm, ${kb('knife')} melee, <kbd>RMB</kbd> aim, ${kb('reload')} reload</li>
      <li>${kb('buy')} loadout or buy menu, ${kb('use')} inspect, plant, defuse, take a gun, ${kb('drop')} drop the charge</li>
      <li>${kb('silencer')} <b>silencer</b> on or off (Plant &amp; Defuse: Hornet, Stinger, K-12)</li>
      <li>${kb('scores')} scores, ${kb('map')} big map, ${kb('chat')} chat. Change keys in Settings</li>
    </ul>`;
  }
  // what is in the melee slot: knife, katana, sticks or claws
  setMelee(id) {
    if (this.meleeIc === id) return; this.meleeIc = id; const l = this.slotList, ch = this._slots && this._slots.endsWith('+c'); this._slots = null; if (l) this.setSlots(l, ch);
    const ab = $('ab-melee'); ab.querySelector('.ab-icon').innerHTML = ICONS[id]; ab.querySelector('.ab-text b').textContent = meleeWord(id).toUpperCase();
  }
  // owned weapons in key order (1 primary, 2 sidearm, 3 melee)
  setSlots(list, charge = false) {
    const key = list.join(',') + (charge ? '+c' : '');
    if (this._slots === key) return;
    this._slots = key; this.slotList = list;
    const slotKey = (w) => w === 'knife' ? 3 : SECONDARIES.includes(w) ? 2 : 1;
    $('slots').innerHTML = list.map((w) => `<div class="slot" id="slot-${w}"><i>${slotKey(w)}</i>${ICONS[w === 'knife' ? this.meleeIc : w]}</div>`).join('')
      + (charge ? `<div class="slot charge" title="You carry the charge"><i>${this.dropKey || 'X'} drop</i>${ICONS.charge}</div>` : '');
    for (const k in this._cache) if (k.startsWith('slot-')) delete this._cache[k];
    for (const k in this._els) if (k.startsWith('slot-')) delete this._els[k];
  }

  _e(id) { return this._els[id] || (this._els[id] = $(id)); }
  _cls(el, cls, on) {
    const key = (el.id || el) + '.' + cls;
    if (this._cache[key] === on) return;
    this._cache[key] = on; el.classList.toggle(cls, on);
  }
  _set(id, prop, val) {
    const key = id + prop;
    if (this._cache[key] === val) return false;
    this._cache[key] = val;
    const el = this._e(id);
    if (prop === 'html') el.innerHTML = val; else if (prop === 'text') el.textContent = val; else el.style.setProperty(prop, val);
    return true;
  }
  _show(id, mode) { return this._set(id, 'display', mode); }   // mode: 'none' | 'flex' | 'block' | …

  setVitals(hp, max, armour = null) {
    this._show('armour-row', armour === null ? 'none' : 'flex');
    if (armour !== null) {
      const a = Math.max(0, Math.round(armour)), row = this._e('armour-row');
      if (this._lastAr !== undefined && a < this._lastAr) play(this._e('ar-bar'), [{ filter: 'brightness(2.4)', transform: 'scaleY(1.7)' }, { filter: 'none', transform: 'none' }], 280);
      this._lastAr = a;
      this._set('ar-num', 'text', String(a));
      this._set('ar-fill', 'width', a + '%');
      this._cls(row, 'empty', a <= 0);
    }
    const h = Math.max(0, Math.ceil(hp)), w = Math.max(0, Math.round(hp / max * 1000) / 10) + '%';
    this._set('hp-num', 'text', String(h));
    this._set('hp-fill', 'width', w); this._set('hp-ghost', 'width', w);
    this._set('hp-fill', 'background', hp > 60 ? '#4ade6b' : hp > 30 ? '#ffd60a' : '#ff4a3d');
  }
  setSpeed(v) { this._set('speed', 'text', (Math.round(v * 10) / 10).toFixed(1)); }

  setWeapon(id, name, mag, magMax, reloading, reloadPct) {
    this._set('wpn-name', 'text', name);
    if (id === 'knife') this._set('ammo', 'html', '<span class="inf">Melee</span>');
    else if (reloading) {
      if (this._set('ammo', 'html', '<span class="reload">Reloading<i><i></i></i></span>')) { this._rl = this._e('ammo').querySelector('i i'); this._rlP = -1; }
      const p = Math.round(reloadPct * 200) / 200;
      if (p !== this._rlP) { this._rlP = p; this._rl.style.transform = `scaleX(${p})`; }
    }
    else this._set('ammo', 'html', `<b class="${mag <= Math.ceil(magMax * 0.25) ? 'low' : ''}">${mag}</b><span class="max">/ ${magMax}</span>`);
    for (const w of this.slotList || []) { const el = this._e('slot-' + w); if (el) this._cls(el, 'on', w === id); }
  }

  // the line under the weapon name for guns with a silencer (Plant & Defuse); on a phone you tap it
  setSilencer(s) {
    this._show('wpn-sil', s ? 'inline-flex' : 'none'); if (!s) return;
    this._set('wpn-sil', 'html', `${this.touch ? '' : `<kbd>${esc(this.key('silencer'))}</kbd>`}Silencer ${s.busy ? '…' : s.on ? 'on' : 'off'}`); this._cls(this._e('wpn-sil'), 'on', s.on);
  }

  setAbilities(a) {
    // grenades
    for (const [id, n, max] of [['nade', a.nades, GRENADE.max], ['smoke', a.smokes, PLANT.maxSmokes], ['flash', a.flashes, PLANT.maxFlashes]]) {
      const el = this._e('ab-' + id), key = 'ab-' + id;
      this._cls(el, 'ready', n > 0); this._cls(el, 'empty', !n); this._cls(el, 'off', id === 'nade' ? !!a.noNades : !a.bought);
      this._set(key + '-pips', 'html', Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join(''));
      this._set(key + '-sub', 'text', n > 0 ? `${n} ready` : a.bought ? 'buy in the shop' : 'more when you respawn');
    }
    // blink
    const b = this._e('ab-blink');
    this._cls(b, 'ready', a.blink === 'ready'); this._cls(b, 'active', a.blink === 'active'); this._cls(b, 'empty', a.blink === 'cooldown' || a.blink === 'used');
    this._set('ab-blink-pips', 'html', Number.isFinite(a.blinks) ? `<i class="${a.blinks > 0 ? 'on' : ''}"></i>` : '');
    this._set('ab-blink', '--p', (a.blink === 'cooldown' ? Math.round(a.blinkPct * 100) : 0) + '%');
    const bk = this.key('blink');
    this._set('ab-blink-sub', 'text', a.blink === 'active' ? `${bk} again: WARP!` : a.blink === 'used' ? 'one per round' : a.blink === 'cooldown' ? `cooldown ${Math.ceil(a.blinkCd)}s` : `throw · ${bk} again warps`);
    // knife
    const m = this._e('ab-melee');
    this._cls(m, 'ready', a.knifeReady); this._cls(m, 'empty', !a.knifeReady);
    this._set('ab-melee-sub', 'text', a.knifeSub || 'One-hit melee');
  }

  setScope(on, cycling) {
    const el = this._e('scope');
    this._cls(el, 'on', on); this._cls(el, 'cycling', !!cycling);
  }

  // blinded by a flash grenade: k = 1 is all white
  flash(k) { this._set('flash', 'opacity', String(Math.round(k * 50) / 50)); }
  // end of a round: who made it, on the same kind of card as the awards at the end of a match
  roundCard(c) {
    this._show('roundcard', c ? 'block' : 'none'); if (!c) return;
    this._set('roundcard', 'html', `<div class="aw mvp${c.me ? ' me' : ''}"><small>${ICONS.star}${esc(c.title)}</small><b style="color:${c.color}">${esc(c.name)}</b><span>${esc(c.text)}</span></div>`);
  }

  setLowHealth(on) { this._cls(this._e('lowhp'), 'on', on); }
  // red flash at the screen edges, stronger for bigger hits
  hurt(dmg) { play(this._e('vignette'), [{ opacity: Math.min(0.9, 0.3 + dmg / 70) }, { opacity: 0 }], 420, 'ease-in'); }

  setCrosshair(spread, visible, knife) {
    const gap = Math.round(4 + spread * 900);
    this._set('crosshair', '--gap', gap + 'px');
    this._set('crosshair', 'opacity', visible ? '1' : '0');
    this._cls(this.cross, 'knife', !!knife);
  }

  hitmarker(head, kill) {
    this.hitm.className = (head ? 'head' : '') + (kill ? ' kill' : '');
    const s = kill ? 1.35 : head ? 1.12 : 1;
    play(this.hitm, [{ opacity: 1, transform: `scale(${s * 1.5})` }, { opacity: 1, transform: `scale(${s})`, offset: kill ? 0.18 : 0.3 }, { opacity: 1, transform: `scale(${s})`, offset: 0.65 }, { opacity: 0, transform: `scale(${s * 0.9})` }], kill ? 420 : 190);
  }
  // running damage total beside the crosshair; restarts when you switch target or stop hitting
  damage(id, dmg, head, kill) {
    const n = this._e('dmg-num'), now = performance.now();
    const same = this._dId === id && now - (this._dT || 0) < 1300;
    this._dSum = (same ? this._dSum : 0) + dmg; this._dHead = (same && this._dHead) || head; this._dId = kill ? null : id; this._dT = now;
    n.textContent = String(Math.round(this._dSum));
    n.className = kill ? 'kill' : this._dHead ? 'head' : '';
    play(n, [{ opacity: 1, transform: 'scale(1.35)' }, { opacity: 1, transform: 'scale(1)', offset: 0.1 }, { opacity: 1, transform: 'scale(1)', offset: 0.72 }, { opacity: 0, transform: 'translateY(-.35em)' }], 1000);
  }

  // top bar: you against the leader (or whoever is chasing you), or the two teams
  setMatch({ myKills, rank, total, leaderName, leaderKills, leaderColor, leading, roomCode, players, isHost, teams, scoreA, scoreB, myTeam, teamsLabel }) {
    const L = this._e('match'), R = this._e('match-r');
    if (teams) {
      const side = (t, score) => { const n = `<div class="tn"><small>${esc(teamsLabel ? title(teamsLabel) : myTeam === t ? 'Your team' : 'Enemy team')}</small><span class="n">${esc(TEAMS[t].name)}</span></div>`; return t === 'A' ? `${n}<b>${score}</b>` : `<b>${score}</b>${n}`; };
      this._set('match', 'html', side('A', scoreA)); this._set('match-r', 'html', side('B', scoreB));
    } else {
      this._set('match', 'html', `<div class="tn"><small>${ord(rank)} of ${total}</small><span class="n">You</span></div><b>${myKills}</b>`);
      this._set('match-r', 'html', leaderName ? `<b>${leaderKills}</b><div class="tn"><small>${leading ? 'Second' : 'Leader'}</small><span class="n" style="color:${leaderColor}">${esc(leaderName)}</span></div>` : '');
    }
    this._cls(L, 'A', !!teams); this._cls(R, 'B', !!teams);
    this._cls(L, 'me', !teams || myTeam === 'A'); this._cls(R, 'me', !!teams && myTeam === 'B');
    this._show('room-pill', roomCode ? 'block' : 'none');
    if (roomCode) this._set('room-pill', 'html', `<span class="live"></span><b>${esc(roomCode)}</b>${players} player${players === 1 ? '' : 's'}${isHost ? ', you host' : ''}`);
  }

  // objective side card (Infection rounds): round pips, goal, progress, a footer line
  objective(o) {
    this._show('objcard', o ? 'block' : 'none');
    if (!o) return;
    this._set('objcard', 'html', `<div class="oc-top"><b>Round ${o.round} of ${o.rounds}</b><span>${esc(title(o.kind))}</span></div>
      <div class="oc-pips">${o.pips.map(p => `<i class="${p}"></i>`).join('')}</div>
      <div class="oc-main"><i class="oc-ic">${o.icon || '◆'}</i><div><b>${esc(o.title)}</b><small>${esc(o.sub || '')}</small></div></div>
      ${o.prog != null ? `<div class="oc-prog${o.warn ? ' warn' : ''}"><i style="width:${Math.round(Math.max(0, Math.min(1, o.prog)) * 100)}%"></i></div>` : ''}
      ${o.foot ? `<div class="oc-foot">${o.foot}</div>` : ''}`);
    this._cls(this._e('objcard'), 'inf', !!o.infected);
  }
  // screen-space markers: [{ x, y, off, label, dist, color }] (x/y in px, off = clamped to the edge)
  waypoints(list) {
    const el = this._e('waypoints');
    const key = list.length ? list.map(w => `${w.label}|${w.color}|${w.icon || ''}`).join(';') : '';
    if (key !== (this._wpKey || '')) {
      el.innerHTML = list.map(w => `<div class="wp"><i style="--c:${w.color}"><span>${w.icon || ''}</span></i><b></b><small></small></div>`).join('');
      this._wpKey = key; this._wpD = [];
    }
    const kids = el.children;
    for (let i = 0; i < list.length; i++) {
      const w = list[i], k = kids[i]; if (!k) continue;
      k.style.transform = `translate(${w.x.toFixed(1)}px, ${w.y.toFixed(1)}px)`;
      const d = Math.round(w.dist), st = (w.off ? 'o' : 'i') + d + w.label;
      if (this._wpD[i] === st) continue;
      this._wpD[i] = st; k.classList.toggle('off', !!w.off); k.children[1].textContent = w.label; k.children[2].textContent = d + 'm';
    }
  }

  // big top-centre match clock (every mode except Plant & Defuse, which has its own bar)
  setClock(c) {
    this._show('topclock', c ? 'flex' : 'none');
    if (!c) return;
    const el = this._e('topclock');
    this._set('tc-time', 'text', c.text);
    this._set('tc-label', 'text', c.label || '');
    this._cls(el, 'urgent', !!c.urgent);
    this._cls(el, 'warm', !!c.warm);
    this._set('topclock', '--tc', c.tone || '#d6deea');
  }

  // killcam banner + letterbox; hides the live HUD while it plays
  killcam(info) {
    const el = this._e('killcam');
    this._cls(this.el, 'kc', !!info);
    if (!info) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    el.innerHTML = `<div class="kc-bar top"></div><div class="kc-bar bot"></div>
      <div class="kc-tag"><b>${info.final === 'round' ? 'Round-winning kill' : info.final ? 'Final killcam' : 'Killcam'}</b><span class="kc-who" style="color:${info.color}">${esc(info.killer)}<span class="kc-w">${ICONS[info.weapon] || ''}${info.head ? ICONS.hs : ''}</span></span></div>
      <div class="kc-skip">${this.touch ? 'Tap to skip' : `<kbd>${esc(this.key('jump'))}</kbd> or click to skip`}</div><div class="kc-slow">Slow motion</div>`;
  }
  killcamSlow(on) { const el = document.querySelector('#killcam .kc-slow'); if (el) el.classList.toggle('on', on); }

  _toast(cls, html) {
    const t = document.createElement('div');
    t.className = 'toast ' + cls; t.innerHTML = html;
    $('toasts').appendChild(t);
    setTimeout(() => t.classList.add('out'), 4200); setTimeout(() => t.remove(), 4800);
  }
  achievement(a) { this._toast('ach', `<i>${a.icon ? esc(a.icon) : ICONS.star}</i><div><small>${esc(a.label || 'Achievement unlocked')}</small><b>${esc(a.name)}</b><span>${esc(a.desc)}</span></div>`); }
  levelUp(lv) { this._toast('lvl', `<i>${lv}</i><div><small>Level up</small><b>Level ${lv}</b><span>Check the Locker and Armory for new unlocks</span></div>`); }
  // awards + XP summary shown with the end-of-match scoreboard
  endCard(info) {
    if (!info || (!info.awards && !info.xp)) { this._set('sb-extra', 'html', ''); return; }
    if (this._cache['sb-extrahtml'] && this._endInfo === info.xp && this._endAw === info.awards) return;
    if (info.awards && this._endAw !== info.awards) info.awards.forEach((_, i) => sfx.card(i, 0.05 + i * 0.1));   // in step with the cards appearing
    this._endInfo = info.xp; this._endAw = info.awards;
    const aw = (info.awards || []).map((a, i) => `<div class="aw${a.me ? ' me' : ''}${i === 0 ? ' mvp' : ''}" style="animation-delay:${i * 0.1}s"><small>${esc(a.title === 'MVP' ? 'MVP' : title(a.title))}</small><b style="color:${a.color}">${esc(a.name)}</b><span>${esc(a.text)}</span></div>`).join('');
    let xp = '';
    const X = info.xp;
    if (X) {
      const pct = X.need ? Math.round(X.into / X.need * 100) : 100;
      const lines = X.lines.map(([k, v]) => `<span>${esc(k)} <b>+${v}</b></span>`).join('');
      const unl = [...X.achievements.map(a => a.name), ...X.unlocks.map(u => u.name)];
      xp = `<div class="xpbox"><div class="xp-l"><span class="lvl">${X.level}</span><div><b>+${X.xp} XP</b>${X.level > X.fromLevel ? '<em>Level up!</em>' : ''}<i class="pc-bar"><i style="width:${pct}%"></i></i><small>${X.into} / ${X.need} to level ${X.level + 1}</small></div></div><div class="xp-lines">${lines}</div>${unl.length ? `<div class="xp-unl"><small>Unlocked</small>${unl.map(u => `<span>${esc(u)}</span>`).join('')}</div>` : ''}</div>`;
    }
    this._set('sb-extra', 'html', (aw ? `<div class="awards">${aw}</div>` : '') + xp);
  }

  // gun game ladder: current gun, the next one and progress
  setGunGame(info) {
    this._show('ggbar', info ? 'flex' : 'none');
    if (!info) return;
    const pips = info.per > 1 ? `<span class="gg-pips">${Array.from({ length: info.per }, (_, i) => `<i class="${i < info.prog ? 'on' : ''}"></i>`).join('')}</span>` : '';
    const lad = Array.from({ length: info.total }, (_, i) => `<i class="${i < info.level ? 'done' : i === info.level ? 'cur' : ''}"></i>`).join('');
    this._set('ggbar', 'html', `<div class="gg-top"><b>Gun ${info.level + 1}<small> of ${info.total}</small></b>${pips}<span class="gg-next">${info.next ? `Next ${ICONS[info.next] || ''}` : 'A melee kill wins'}</span></div><div class="gg-lad">${lad}</div>`);
  }

  setFlags(f) {
    this._show('flagbar', f ? 'flex' : 'none');
    if (!f) return;
    const chip = (t, name) => {
      const s = f[t].state;
      const who = s === 'carried' ? f.names(f[t].carrier) : '';
      return `<div class="fchip ${t} ${s}${f.mine === t ? ' mine' : ''}"><i></i><b>${name}</b><span>${s === 'home' ? 'at base' : s === 'carried' ? 'taken by ' + esc(who) : 'dropped'}</span></div>`;
    };
    this._set('flagbar', 'html', chip('A', 'Ember flag') + chip('B', 'Tide flag'));
  }

  // plant & defuse bar: alive pips per team, round clock or charge state, your role
  setPlant(st) {
    this._show('plantbar', st ? 'flex' : 'none');
    this._cls(this.el, 'plant', !!st);
    if (!st) return;
    const pips = (t) => st.alive[t].map(a => `<span class="pip${a ? '' : ' dead'}"></span>`).join('');
    const m = Math.max(0, Math.floor(st.t / 60)), sec = Math.max(0, Math.floor(st.t % 60));
    const last = (st.ph === 'planted' || st.ph === 'live') && st.t > 0 && st.t <= 10;   // the last ten seconds count in tenths
    const clock = last ? st.t.toFixed(1) : `${m}:${String(sec).padStart(2, '0')}`;
    this._cls(this._e('plantbar'), 'last', last);
    const mid = st.ph === 'planted' ? `<div class="pb-mid planted"><big>${clock}</big><small>Charge at site ${st.site}</small></div>`
      : `<div class="pb-mid"><big>${st.ph === 'post' ? '--:--' : clock}</big><small>${st.ph === 'buy' ? 'Buy time' : st.ph === 'post' ? 'Round over' : 'Round ' + st.round}</small></div>`;
    this._set('plantbar', 'html', `<div class="pb-team A">${pips('A')}<b>${st.score.A}</b></div>${mid}<div class="pb-team B"><b>${st.score.B}</b>${pips('B')}</div><div class="pb-role ${st.role === 'ATTACK' ? 'atk' : 'def'}">${title(st.role)}${st.carrying ? ', you have the charge' : ''}</div>`);
  }
  setMoney(v, sub = '') {
    this._show('money', v === null ? 'none' : 'block');
    if (v !== null) this._set('money', 'html', `$${v}${sub ? `<small>${esc(sub)}</small>` : ''}`);
  }
  setAction(label, pct, kind) {
    this._show('actbar', label === null ? 'none' : 'block');
    if (label === null) return;
    this._cls(this._e('actbar'), 'defuse', kind === 'defuse');
    this._set('act-label', 'text', label);
    this._set('act-fill', 'transform', `scaleX(${Math.round(pct * 1000) / 1000})`);
  }

  setStreak(n) {
    this._show('streak', n >= 2 ? 'flex' : 'none');
    if (this._set('streak-n', 'text', String(n)) && n >= 2) play(this._e('streak'), [{ transform: 'translateX(-50%) scale(1.4)' }, { transform: 'translateX(-50%) scale(1)' }], 220);
  }

  prompt(text) {
    text = text || '';
    if (text === this.promptText) return;
    this.promptText = text;
    const el = this._e('prompt');
    if (text) el.innerHTML = text;
    el.style.opacity = text ? 1 : 0;
  }

  addFeed(killer, kcolor, victim, vcolor, weapon, head, mine = false) {
    const row = document.createElement('div');
    row.className = 'feed-row' + (mine ? ' mine' : '');
    const icon = weapon === 'fall' ? '<span>fell</span>' : (ICONS[weapon] || ICONS.rifle);
    row.innerHTML = `${killer ? `<b style="color:${kcolor}">${esc(killer)}</b>` : ''}<span class="w">${icon}${head ? ICONS.hs : ''}</span><b style="color:${vcolor}">${esc(victim)}</b>`;
    this._feed(row, 5000);
  }
  feedText(text, color = '#fff') {
    const row = document.createElement('div');
    row.className = 'feed-row info'; row.innerHTML = `<i class="dot" style="background:${color}"></i><span>${esc(text)}</span>`;
    this._feed(row, 4200);
  }
  _feed(row, ms) {
    this.feed.prepend(row);
    while (this.feed.children.length > 6) this.feed.lastChild.remove();
    setTimeout(() => row.classList.add('fade'), ms);
    setTimeout(() => row.remove(), ms + 900);
  }
  announce(text, sub = '') {
    const a = this._e('announce');
    a.innerHTML = `<div>${esc(text)}</div>${sub ? `<small>${esc(sub)}</small>` : ''}`;
    play(a, [{ opacity: 0, transform: 'translateX(-50%) scale(1.4)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.06 }, { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.84 }, { opacity: 0, transform: 'translateX(-50%) translateY(-.6em)' }], 2700);
  }
  notice(text) {
    const n = this._e('notice');
    n.textContent = text;
    play(n, [{ opacity: 1, transform: 'translateX(-50%) scale(1.18)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.1 }, { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.85 }, { opacity: 0, transform: 'translateX(-50%) scale(1)' }], 1700);
  }
  // small "+1 KILL" chip under the crosshair; quick multi-kills stack into one chip
  killPop(reward, head) {
    const n = this._e('killpop'), now = performance.now();
    this.kpN = now - (this.kpT || 0) < 1600 ? (this.kpN || 0) + 1 : 1; this.kpT = now;
    n.innerHTML = `<b>+${this.kpN} KILL${this.kpN > 1 ? 'S' : ''}</b>${head ? ICONS.hs : ''}${reward ? `<span>${esc(reward)}</span>` : ''}`;
    play(n, [{ opacity: 0, transform: 'translateX(-50%) scale(1.6)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.09 }, { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.75 }, { opacity: 0, transform: 'translateX(-50%) translateY(-.7em)' }], 1300);
  }
  damageFrom(angle) {
    const d = this.arcs[this.arcN]; this.arcN = (this.arcN + 1) % this.arcs.length;
    const at = `translate(-50%,-50%) rotate(${angle.toFixed(3)}rad) translateY(-9.5em)`;
    play(d, [{ opacity: 0.4, transform: `${at} scale(1.2)` }, { opacity: 1, transform: `${at} scale(1)`, offset: 0.08 }, { opacity: 0.9, transform: `${at} scale(1)`, offset: 0.55 }, { opacity: 0, transform: `${at} scale(1)` }], 950, 'linear');
  }
  death(killerName, color, respawnIn) {
    this._show('death', killerName === null ? 'none' : 'flex');
    if (killerName === null) return;
    this._set('death-by', 'html', killerName ? `Eliminated by <b style="color:${color}">${esc(killerName)}</b>` : 'You died');
    this._set('death-timer', 'text', typeof respawnIn === 'string' ? respawnIn : respawnIn > 0 ? `Respawning in ${respawnIn.toFixed(1)}s${this.touch ? '' : `, ${this.key('buy')} to change loadout`}` : 'Respawning…');
  }
  center(text) {
    text = text || '';
    if (this._set('centerbig', 'text', text) && text) play(this._e('centerbig'), [{ opacity: 0, transform: 'translateX(-50%) scale(1.6)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.2 }, { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.8 }, { opacity: 0.85, transform: 'translateX(-50%) scale(.94)' }], 950);
    this._show('centerbig', text ? 'block' : 'none');
  }
  help(show) { this._cls(this._e('help'), 'show', show); }
  panel(html) {
    this._show('panel', html === null ? 'none' : 'block');
    if (html === null) { this._cache.panelhtml = null; return; }
    this._set('panel', 'html', html);
  }
  buyLeft(t) { const e = this._e('panel').querySelector('.gp-left'), s = String(Math.max(0, Math.ceil(t))); if (e && e.textContent !== s) e.textContent = s; }
  setAfk(on) { this._cls(this._e('afk-banner'), 'on', on); this._cls(this._e('abilities'), 'off', on); this._cls(this._e('weapon'), 'off', on); }
  // the next map: a vote among real players, or just what is coming up when voting is off
  endVote(v, leave) {
    const side = this._e('sb-side'), on = !!v; if (side.hidden === on) side.hidden = !on;
    if (!v) return;
    this._set('sb-leave', 'text', leave); this._show('sb-now', v.host ? '' : 'none');
    const nm = (id) => niceName((v.maps.find(m => m.id === id) || { name: id }).name), vote = v.on && v.many;
    const sw = v.host && v.many ? `<button type="button" class="vlink" data-votesw="${v.on ? 0 : 1}">${v.on ? 'Turn voting off' : 'Let players vote'}</button>` : '';
    const card = (m, i) => `<button type="button" class="vcard${v.mine === m.id ? ' mine' : ''}${v.next === m.id ? ' won' : ''}${v.next && v.next !== m.id ? ' lost' : ''}" data-vote="${m.id}"${v.open ? '' : ' disabled'}><span class="thumb" style="background-image:url(assets/maps/${m.id}.webp)"></span><b>${this.touch ? '' : `<kbd>${i + 1}</kbd>`}${esc(niceName(m.name))}</b>${m.id === v.cur ? '<small>Just played</small>' : ''}<span class="vdots">${m.dots.map(c => `<i style="background:${c}"></i>`).join('')}</span></button>`;
    this._set('sb-vote', 'html', vote
      ? `<div class="vote-h"><b>${v.next ? `Next: ${esc(nm(v.next))}` : this.touch ? 'Vote for next map' : 'Vote for the next map'}</b><small>${v.next ? '' : v.of > 1 ? `${v.voted} of ${v.of} voted` : v.mine ? `${this.touch ? 'Tap' : 'Click'} another to change` : 'No vote keeps the map'}</small></div><div class="vote-grid n${v.maps.length}">${v.maps.map(card).join('')}</div>${sw}`
      : `<div class="vote-h"><b>Next: ${esc(nm(v.cur))}</b><small>Same map</small></div>${sw}`);
  }
  scoreboard(show, rows, heading = 'Scoreboard', footer = '', end = false) {
    this._show('scoreboard', show ? 'flex' : 'none'); this._cls(this.el, 'ended', !!(show && end));
    if (!show) return;
    this._cls(this._e('scoreboard'), 'end', !!end);
    if (!end) this.endVote(null);
    this._set('sb-title', 'text', heading);
    this._set('sb-footer', 'text', footer);
    let rank = 0;
    this._set('sb-body', 'html', rows.map((r) => r.header
      ? `<tr class="team-h"><td colspan="8"><span class="dot" style="background:${r.color}"></span>${esc(r.label)}${r.mine ? ' <i class="tagbot host">Your team</i>' : ''}<b>${r.score}</b></td></tr>`
      : `<tr class="${r.me ? 'me' : ''}">
      <td class="rk">${++rank}</td><td><span class="dot" style="background:${r.color}"></span>${esc(r.name)}${r.bot ? ' <i class="tagbot">Bot</i>' : ''}${pfTag(r.pf)}${r.host ? ' <i class="tagbot host">Host</i>' : ''}${r.afk ? ' <i class="tagbot afk">AFK</i>' : ''}${r.money !== undefined ? ` <i class="tagbot money">$${r.money}</i>` : ''}</td>
      <td>${r.score}</td><td>${r.kills}</td><td>${r.deaths}</td><td>${r.best}</td><td>${r.wins}</td><td class="ping">${r.ping ?? ''}</td></tr>`).join(''));
  }
}
