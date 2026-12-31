// On-screen controls for phones and tablets, laid out like Call of Duty: Mobile's default screen.
//
// The touch layer only ever fills in game.input, the same object the keyboard and mouse fill in, so the
// movement and gun code neither knows nor cares where the input came from.
//
// Aim assist and auto-fire live in this file and nowhere else. They need ALL of these at the same moment:
//   1. device.js is certain this is a phone,
//   2. the browser itself reports real fingers on the glass right now (synthetic events are ignored),
//   3. no mouse or keyboard has been used since the match started (one touch of either ends it).
// The mouse code path never calls them, so there is nothing on a PC to switch on.
import { ICONS, meleeWord } from './hud.js';
import { WEAPONS, MOVE, PLAYER } from './config.js';
import { view } from './view.js';

const $ = (id) => document.getElementById(id);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const stop = (e) => { if (e.cancelable) e.preventDefault(); };
const svg = (d) => `<svg viewBox="0 0 32 32" aria-hidden="true">${d}</svg>`;
const line = 'fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"';
const BULLET = svg('<path d="M12 27V13c0-5 4-10 4-10s4 5 4 10v14z"/><path class="cut" d="M11 22h10v2.4H11z"/>');
const I = {
  fire: BULLET, lfire: BULLET,
  aim: svg(`<circle cx="16" cy="16" r="8.5" ${line}/><path d="M16 2.5v7M16 22.5v7M2.5 16h7M22.5 16h7" ${line}/>`),
  jump: svg('<circle cx="17" cy="5" r="3.6"/><path d="M8 7.5 13.5 11h6L25 7l1.8 2.4-5.8 5V19l4 4.5-2.4 2.2-5.6-5.4-3 1.6-3.2 5.6-2.8-1.6 3.6-7 1-4.6L6.4 10z"/>'),
  crouch: svg('<circle cx="18.5" cy="7" r="3.8"/><path d="M10 13.500l6.5-2 4 1.5 1.5 5 5 .8v3l-7.6-.8-1.6-2.7-2 2.2 5 3V29h-3.400v-3.600L11.5 23 9 29H5.200l3.4-9.300z"/>'),
  reload: svg('<path d="M12 4h9l-1.5 17H9.500z"/><path class="cut" d="M12.5 8.500h6M12 12.500h6M11.6 16.500h6" stroke-width="1.6"/><path d="M9.2 23h10.200l-.4 5H8.700z"/>'),
  use: svg('<path d="M9 15V7.500a2 2 0 0 1 4 0V13 5a2 2 0 0 1 4 0v8-6.500a2 2 0 0 1 4 0V15v-4.500a2 2 0 0 1 4 0V20c0 5-3.5 9-8.5 9-4 0-6-2-8-5.500l-3.3-6a2 2 0 0 1 3.3-2z"/>'),
  pause: svg('<path fill-rule="evenodd" d="M13.3 6.2 L13.4 2.3 L18.6 2.3 L18.7 6.2 L21.0 7.1 L23.9 4.4 L27.6 8.1 L24.9 11.0 L25.8 13.3 L29.7 13.4 L29.7 18.6 L25.8 18.7 L24.9 21.0 L27.6 23.9 L23.9 27.6 L21.0 24.9 L18.7 25.8 L18.6 29.7 L13.4 29.7 L13.3 25.8 L11.0 24.9 L8.1 27.6 L4.4 23.9 L7.1 21.0 L6.2 18.7 L2.3 18.6 L2.3 13.4 L6.2 13.3 L7.1 11.0 L4.4 8.1 L8.1 4.4 L11.0 7.1zM16 11.200a4.8 4.8 0 1 0 0 9.600a4.8 4.8 0 1 0 0-9.600z"/>'),
  chat: svg('<path d="M4 5h24v17H15l-7 6v-6H4z"/>'),
  guns: svg('<path d="M11 9V8a5 5 0 0 1 10 0v1h5l1.5 19h-23L6 9zm3 0h4V8a2 2 0 0 0-4 0z"/>'),
};

// Default positions in units of --tu (a 390 px tall screen is 39 units): side, distance of the centre
// from that side and from the bottom, radius. The arrangement follows CoD Mobile's default: hip-fire
// above the stick, fire and jump on the right, aim at middle-right, stance and reload at bottom-right,
// grenade beside the weapon bar, skill under the map, knife and use as pop-ups.
export const LAYOUT = {
  lfire:  { side: 'l', x: 6.4,  y: 22.8, r: 3.0, name: 'Hip fire' },
  fire:   { side: 'r', x: 13.0, y: 13.2, r: 4.1, name: 'Fire' },
  aim:    { side: 'r', x: 5.0,  y: 20.9, r: 2.9, name: 'Aim' },
  jump:   { side: 'r', x: 4.0,  y: 13.0, r: 3.1, name: 'Jump' },
  crouch: { side: 'r', x: 5.4,  y: 4.9,  r: 2.9, name: 'Slide' },
  reload: { side: 'r', x: 12.0, y: 4.5,  r: 2.5, name: 'Reload' },
  nade:   { side: 'r', x: 18.6, y: 4.5,  r: 2.6, name: 'Frag' },
  smoke:  { side: 'r', x: 18.9, y: 19.6, r: 2.2, name: 'Smoke' },
  flash:  { side: 'r', x: 18.9, y: 9.7,  r: 2.2, name: 'Flash' },
  blink:  { side: 'r', x: 13.2, y: 23.0, r: 2.8, name: 'Blink' },
  knife:  { side: 'r', x: 20.6, y: 13.8, r: 2.8, name: 'Knife' },
  use:    { side: 'r', x: 26.6, y: 13.8, r: 2.9, name: 'Use' },
};
const STICK = { x: 11, y: 11, r: 6.2 };
const KEY = { jump: 'Space', crouch: 'ShiftLeft', reload: 'KeyR', nade: 'KeyG', smoke: 'Digit4', flash: 'Digit5', blink: 'KeyQ', knife: 'KeyV', use: 'KeyF' };

// how strong the aim assist is, all in one place
const ASSIST = { range: 42, cone: 0.055, slow: 0.35, follow: 0.24, pull: 0.05, autoDelay: 0.1 };

export class TouchControls {
  // hooks: getGame, pause(), onForeignInput()
  constructor(device, store, hooks) {
    this.device = device; this.store = store; this.hooks = hooks;
    this.opt = { sens: 1, adsSens: 1, fireMode: 'ads', aimMode: 'tap', assist: true, autoFire: false, opacity: 0.85, layout: {}, ...store.get('touch', {}) };
    this.el = document.createElement('div'); this.el.id = 'touch';
    const btn = (id) => `<div class="tb tb-${id}" data-b="${id}"><span class="ring"></span>${id === 'nade' ? ICONS.grenade : ICONS[id] || I[id]}<em>${LAYOUT[id].name}</em>${id === 'nade' || id === 'flash' ? '<span class="pips"><i></i><i></i></span>' : ''}</div>`;
    this.el.innerHTML = `<div class="stick"><i class="lock">${svg('<path d="M8 14h2V10a6 6 0 0 1 12 0v4h2v14H8zm5 0h6v-4a3 3 0 0 0-6 0z"/>')}</i><i class="knob"></i></div>${Object.keys(LAYOUT).map(btn).join('')}
      <div class="sq" data-b="pause" aria-label="Pause">${I.pause}</div><div class="sq guns" data-b="guns" aria-label="Loadout">${I.guns}</div><div class="sq chat" data-b="chat" aria-label="Chat">${I.chat}</div>
      <div class="rejoin" data-b="rejoin">Rejoin the match</div>
      <div class="ed-bar"><b>Drag the buttons where you want them</b><label>Size <input type="range" min="0.7" max="1.5" step="0.05" value="1"></label><button type="button" data-e="reset">Reset</button><button type="button" class="on" data-e="done">Done</button></div>`;
    this.home();
    this.rot = document.createElement('div'); this.rot.id = 'rotate';
    this.rot.innerHTML = `<div>${svg(`<rect x="9" y="3" width="14" height="26" rx="2.5" ${line}/><path d="M14 25h4" ${line}/>`)}<b>Turn your phone sideways</b><span>Hoptown plays in landscape. If the screen doesn't turn, switch off rotation lock.</span></div>`;
    document.body.appendChild(this.rot);
    this.b = {}; for (const id of Object.keys(LAYOUT)) this.b[id] = this.el.querySelector('.tb-' + id);
    this.stickEl = this.el.querySelector('.stick'); this.knob = this.el.querySelector('.knob');
    this.fresh = new Set(); this.letGo = new Set();
    this.t = new Map();          // finger id -> what it is doing
    this.reset(); this.applyLayout();
    const L = { passive: false };
    this.el.addEventListener('touchstart', (e) => this._start(e), L);
    this.el.addEventListener('touchmove', (e) => this._move(e), L);
    this.el.addEventListener('touchend', (e) => this._end(e), L);
    this.el.addEventListener('touchcancel', (e) => this._end(e), L);
    this.el.addEventListener('contextmenu', (e) => stop(e));
    $('weapon').addEventListener('touchstart', (e) => this._weaponBar(e), L);
    $('minimap').addEventListener('touchstart', (e) => this._hudTap(e, 'KeyM'), L);
    $('topbar').addEventListener('touchstart', (e) => this._hudTap(e, 'score'), L);
    $('plantbar').addEventListener('touchstart', (e) => this._hudTap(e, 'score'), L);
    $('scoreboard').addEventListener('click', () => { this.scores = false; });
    $('bigmap').addEventListener('click', () => { const g = this.g; if (g && g.minimap.open) g.minimap.toggle(false); });
    // a mouse or a keyboard on a phone: no assists for the rest of this match
    const foreign = (e) => { if (this.g && e.isTrusted && e.target.id !== 'chat-in' && (e.type === 'keydown' || e.pointerType === 'mouse')) this._foreign(); };
    for (const t of ['pointerdown', 'pointermove']) document.addEventListener(t, foreign, true);
    document.addEventListener('keydown', (e) => { if (/^(Key|Digit|Arrow|Space|Shift|Control|Alt)/.test(e.code || '')) foreign(e); }, true);
    this.el.querySelector('.ed-bar input').addEventListener('input', (e) => { if (this.sel) { this._lay(this.sel).s = +e.target.value; this.applyLayout(); this.save(); } });
    this.el.querySelector('.ed-bar').addEventListener('click', (e) => { const b = e.target.closest('[data-e]'); if (!b) return; if (b.dataset.e === 'reset') { this.opt.layout = {}; this.applyLayout(); this.save(); this._select(null); } else this.edit(false); });
    this.resize();
  }

  // inside the HUD during play (so the weapon bar and the map sit above it), on top of everything while editing
  home() { if (this.editing) document.body.appendChild(this.el); else $('hud').insertBefore(this.el, $('tl')); }
  get g() { return this.hooks.getGame(); }
  // the one gate in front of both assists
  _assistAllowed() { return this.device.phone === true && this.clean && this.t.size > 0; }
  _foreign() { if (!this.clean) return; this.clean = false; this.hooks.onForeignInput(); }

  save() { const { layout, ...o } = this.opt; this.store.set('touch', { ...o, layout }); }
  set(k, v) { this.opt[k] = v; this.save(); if (k === 'opacity') this.applyLayout(); }

  // a new match starts clean
  begin() { this.clean = true; this.reset(); this.el.classList.toggle('online', !!this.g.net); this.scores = false; this.names = 22; this._sig = ''; }
  reset() {
    this.t.clear(); this.fresh.clear(); this.letGo.clear(); this.stick = null; this.runLock = false; this.ads = false; this.fireHold = null; this.scopeShot = 0; this.adsTail = 0; this.pend = false;
    this.crouchOn = false; this.crouchAuto = false; this.lx = this.ly = 0; this.autoT = 0; this.autoOn = 0; this.prevT = null;
    if (this.el) { this.el.querySelectorAll('.down').forEach(e => e.classList.remove('down')); this._drawStick(null); this.stickEl.classList.remove('locked', 'far'); }
    const g = this.hooks.getGame(); if (g) { g.input.keys.clear(); g.input.mouseL = g.input.mouseR = g.input.clickL = false; g.input.stick = null; }
  }

  resize() {
    const { w, h } = view, long = Math.max(w, h), short = Math.min(w, h);
    this.u = clamp(Math.min(short / 39, long / 82), 7.4, 13);
    document.documentElement.style.setProperty('--tu', this.u.toFixed(2) + 'px');
  }
  _lay(id) { return this.opt.layout[id] || (this.opt.layout[id] = { x: 0, y: 0, s: 1 }); }
  applyLayout() {
    for (const [id, d] of Object.entries(LAYOUT)) {
      const o = this.opt.layout[id] || { x: 0, y: 0, s: 1 }, el = this.b[id], r = d.r * clamp(o.s || 1, 0.7, 1.5);
      el.style.cssText = `width:${2 * r}em;height:${2 * r}em;${d.side === 'l' ? 'left' : 'right'}:calc(var(--s${d.side}) + ${(d.x + o.x - r).toFixed(2)}em);bottom:calc(var(--sb) + ${(d.y + o.y - r).toFixed(2)}em)`;
    }
    this.el.style.setProperty('--op', this.opt.opacity);
  }

  // ---------------------------------------------------------------- fingers
  _start(e) {
    if (!e.isTrusted) return;
    if (this.editing) return this._editStart(e);
    stop(e); const a = document.activeElement; if (a && a.id === 'chat-in') a.blur();
    const g = this.g; if (!g || !g.touchOn) return;
    g.input.lastInput = performance.now();
    this._sync(e);
    for (const c of e.changedTouches) {
      const hit = c.target.closest ? c.target.closest('[data-b]') : null, id = hit && hit.dataset.b;
      const f = { id, x: c.clientX, y: c.clientY, x0: c.clientX, y0: c.clientY, t0: performance.now(), el: hit, look: false };
      if (id) hit.classList.add('down');
      const left = !id && c.clientX - view.x < view.w * 0.42;
      if ((!g.local.alive || (g.killcam.active && g.killcam.active.final)) && id !== 'pause' && id !== 'guns' && id !== 'rejoin' && id !== 'chat') { g.input.clickL = true; if (!left) { f.dead = true; this.t.set(c.identifier, f); continue; } }   // skip the killcam / next teammate
      if (id === 'pause') { this.reset(); this.hooks.pause(); return; }
      if (id === 'guns') { g.input.pressed.add('KeyB'); continue; }
      if (id === 'chat') { this.t.set(c.identifier, { id, el: hit, dead: true }); continue; }   // opens when the finger lifts: phones only show the keyboard then
      if (id === 'rejoin') { g.input.pressed.add('Enter'); continue; }
      if (id) { f.look = true; f.slop = true; this._press(g, id); }
      else if (left) {
        for (const o of this.t.values()) if (o.stick) o.stick = false;
        f.stick = true; this.runLock = false; this._stickBase(f); this._moveStick(f);
      } else f.look = true;
      this.t.set(c.identifier, f);
    }
  }
  _move(e) {
    if (!e.isTrusted) return;
    if (this.editing) return this._editMove(e);
    stop(e);
    const g = this.g; if (!g) return;
    g.input.lastInput = performance.now();
    for (const c of e.changedTouches) {
      const f = this.t.get(c.identifier); if (!f) continue;
      const dx = c.clientX - f.x, dy = c.clientY - f.y; f.x = c.clientX; f.y = c.clientY;
      if (f.stick) this._moveStick(f);
      else if (f.look) {
        // a small dead zone on buttons, so a tap on Jump doesn't nudge the aim
        if (f.slop) { if (Math.hypot(f.x - f.x0, f.y - f.y0) < 7) continue; f.slop = false; continue; }
        this.lx += dx; this.ly += dy;
      }
    }
  }
  _end(e) {
    if (!e.isTrusted) return;
    if (this.editing) { this.drag = null; return; }
    stop(e);
    for (const c of e.changedTouches) { const f = this.t.get(c.identifier); this._lift(c.identifier); if (f && f.id === 'chat' && e.type === 'touchend') this.hooks.chat(); }
    this._sync(e);
  }
  // fingers the browser no longer reports are gone, even if their end event got lost
  _sync(e) { const on = new Set([...e.touches].map(t => t.identifier)); for (const id of [...this.t.keys()]) if (!on.has(id)) this._lift(id); }
  _lift(tid) {
    const f = this.t.get(tid); if (!f) return;
    this.t.delete(tid);
    if (f.el) f.el.classList.remove('down');
    const g = this.g; if (!g || f.dead) return;
    if (f.stick) { this.stick = null; if (this.farUp) { this.runLock = true; this.stick = { f: 1, r: 0 }; } this.farUp = false; this.stickEl.classList.toggle('locked', this.runLock); this.stickEl.classList.remove('far'); this._drawStick(null); }
    else if (f.id) this._release(g, f.id, performance.now() - f.t0);
  }

  // ---------------------------------------------------------------- the stick
  _stickBase(f) {
    const u = this.u, r = STICK.r * u;
    f.bx = clamp(f.x0, view.x + r * 0.7, view.x + view.w * 0.42); f.by = clamp(f.y0, view.y + r, view.y + view.h - r * 0.7);
    this.stickEl.style.transform = 'none';
    const b = this.stickEl.getBoundingClientRect();
    this.stickEl.style.transform = `translate(${f.bx - (b.left + b.width / 2)}px, ${f.by - (b.top + b.height / 2)}px)`;
  }
  _moveStick(f) {
    const r = STICK.r * this.u * 0.72, dx = f.x - f.bx, dy = f.y - f.by, d = Math.hypot(dx, dy);
    this.farUp = -dy > r * 2.1 && Math.abs(dx) < -dy * 0.5;            // pulled well past the top: lock running
    this.stickEl.classList.toggle('far', this.farUp);
    if (d < r * 0.2) this.stick = null;
    else {
      let a = Math.atan2(dx, -dy);                                     // 0 = straight ahead
      const near = Math.round(a / (Math.PI / 2)) * (Math.PI / 2); if (Math.abs(a - near) < 0.2) a = near;   // easy to run dead straight
      this.stick = { f: Math.abs(Math.cos(a)) < 1e-6 ? 0 : Math.cos(a), r: Math.abs(Math.sin(a)) < 1e-6 ? 0 : Math.sin(a) };
    }
    const k = d > r ? r / d : 1; this._drawStick([dx * k, dy * k]);
  }
  _drawStick(p) {
    if (!p) this.stickEl.style.transform = 'none';
    this.stickEl.classList.toggle('on', !!p);
    this.knob.style.transform = p ? `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px)` : this.runLock ? `translate(0, ${(-STICK.r * this.u * 0.72).toFixed(1)}px)` : 'none';
  }

  // ---------------------------------------------------------------- buttons
  _press(g, id) {
    const inp = g.input, W = g.W(g.local);
    if (id === 'fire' || id === 'lfire') {
      const aimed = id === 'fire' && this.opt.fireMode === 'ads' && !W.melee && !this.ads;
      this.fireHold = { aimed, scope: aimed && !!W.scope };
      if (!this.fireHold.scope) { if (aimed && !W.auto) this.pend = true; else inp.clickL = true; }
      return;
    }
    if (id === 'aim') { this.ads = this.opt.aimMode === 'hold' || !this.ads; return; }
    if (id === 'crouch') {
      if (this.crouchOn) { this.crouchOn = false; inp.keys.delete('ShiftLeft'); this.standing = true; return; }
      const v = g.local.ms.vel; this.standing = false;
      this.crouchAuto = Math.hypot(v[0], v[2]) > MOVE.slideMinSpeed || !g.local.ms.onGround;   // moving: a tap is a slide
      this.crouchT = 0; inp.keys.add('ShiftLeft'); return;
    }
    if (id === 'jump' && (this.crouchOn || this.crouchAuto)) { this.crouchOn = this.crouchAuto = false; inp.keys.delete('ShiftLeft'); }
    inp.keys.add(KEY[id]); inp.pressed.add(KEY[id]); this.fresh.add(KEY[id]); this.letGo.delete(KEY[id]);
  }
  _release(g, id, held) {
    const inp = g.input;
    if (id === 'fire' || id === 'lfire') {
      const f = this.fireHold; if (!f) return;
      const other = [...this.t.values()].some(o => o.id === 'fire' || o.id === 'lfire');
      if (f.scope) this.scopeShot = 0.6;                               // snipers: hold to scope, let go to shoot
      else if (f.aimed) this.adsTail = 0.22;
      if (!other) this.fireHold = null;
      return;
    }
    if (id === 'aim') return;
    if (id === 'crouch') {
      if (this.standing || this.crouchAuto) return;                    // tick() lets go when the slide is over
      if (held < 260) this.crouchOn = true; else inp.keys.delete('ShiftLeft');   // tap = stay down, hold = while held
      return;
    }
    if (this.fresh.has(KEY[id])) this.letGo.add(KEY[id]); else inp.keys.delete(KEY[id]);   // even the quickest tap lasts one frame
  }
  _weaponBar(e) {
    const g = this.g; if (!e.isTrusted || !g || !g.touchOn) return;
    stop(e); e.stopPropagation(); g.input.lastInput = performance.now();
    if (e.target.closest('#wpn-sil')) { g.input.pressed.add('KeyT'); return; }
    const s = e.target.closest('.slot'); if (!s) { g.input.pressed.add('KeyR'); return; }
    if (s.classList.contains('charge')) { g.input.pressed.add('KeyX'); return; }
    const w = s.id.replace('slot-', ''); g.input.pressed.add(w === 'knife' ? 'Digit3' : WEAPONS[w].kind === 'secondary' ? 'Digit2' : 'Digit1');
  }
  _hudTap(e, what) {
    const g = this.g; if (!e.isTrusted || !g || !g.touchOn) return;
    stop(e); e.stopPropagation(); g.input.lastInput = performance.now();
    if (what === 'score') this.scores = !this.scores; else g.minimap.toggle();
  }

  // ---------------------------------------------------------------- every frame, just before game.update
  tick(dt) {
    const g = this.g; if (!g) return;
    const inp = g.input, L = g.local, W = g.W(L), v = g.view, on = !!g.touchOn;
    if (!on) { inp.stick = null; this.lx = this.ly = 0; return; }
    if (!L.alive) { if (this.ads || this.fireHold || this.crouchOn || this.crouchAuto || this.runLock) { this.ads = this.crouchOn = this.crouchAuto = this.runLock = false; this.fireHold = null; this.scopeShot = this.adsTail = 0; this.pend = false; inp.keys.delete('ShiftLeft'); this.stickEl.classList.remove('locked'); this._drawStick(null); } }
    for (const k of this.letGo) if (!this.fresh.has(k)) { inp.keys.delete(k); this.letGo.delete(k); }
    this.fresh.clear();
    inp.stick = this.runLock ? { f: 1, r: 0 } : this.stick;
    if (this.scores) inp.keys.add('Tab'); else inp.keys.delete('Tab');

    // stance: let go once the slide has run its course (or never started)
    if (this.crouchAuto) {
      this.crouchT += dt; const m = L.ms;
      if (m.sliding) this.slid = true;
      if ((this.slid && !m.sliding) || (!this.slid && m.onGround && this.crouchT > 0.25) || this.crouchT > 3) { this.crouchAuto = this.slid = false; inp.keys.delete('ShiftLeft'); }
    } else this.slid = false;

    // firing and aiming
    if (this.opt.aimMode === 'hold') this.ads = [...this.t.values()].some(f => f.id === 'aim');   // as long as a finger is on the button
    if (W.melee) this.ads = false;
    this.adsTail = Math.max(0, this.adsTail - dt); this.scopeShot = Math.max(0, this.scopeShot - dt);
    let shoot = !!(this.fireHold && !this.fireHold.scope);
    if (this.pend && v.ads > 0.6) { inp.clickL = true; this.pend = false; }
    if (this.pend && !this.fireHold && this.adsTail <= 0) this.pend = false;
    if (this.scopeShot > 0 && v.ads > 0.93) { inp.clickL = true; this.scopeShot = 0; this.adsTail = 0.12; }
    const target = this._assistTarget(g, L, W);
    if (this._autoFire(g, L, W, dt, inp)) shoot = true;
    inp.mouseL = shoot;
    inp.mouseR = !W.melee && (this.ads || !!(this.fireHold && this.fireHold.aimed) || this.scopeShot > 0 || this.adsTail > 0);
    if (!W.melee && !W.scope && L.alive && L.mag[L.weapon] === 0 && g.time >= L.reloadUntil) inp.pressed.add('KeyR');   // empty: reload by itself, like CoD Mobile

    // looking around
    let dx = this.lx, dy = this.ly; this.lx = this.ly = 0;
    const speed = Math.hypot(dx, dy) / Math.max(dt * 1000, 4), gain = clamp(0.8 + speed * 0.28, 0.8, 1.55);   // quick flicks turn further
    const k = 0.0056 * this.opt.sens * (v.ads > 0.5 ? this.opt.adsSens : 1) * gain * (390 / clamp(Math.min(view.h, view.w), 320, 560));
    let yaw = dx * k, pitch = dy * k;                                    // radians, mouse sign
    if (target) {
      yaw *= 1 - ASSIST.slow * target.t; pitch *= 1 - ASSIST.slow * target.t;
      const add = this._assistPull(g, target, dt, dx !== 0 || dy !== 0 || shoot);
      const ads = v.ads > 0.5 ? W.adsFov * 0.85 : 1;                     // the game scales look input while aiming; the assist is already an angle
      yaw += add[0] / ads; pitch += add[1] / ads * (g.settings.invert ? -1 : 1);
    } else this.prevT = null;
    const s = 0.0022 * (g.settings.sens || 1);
    inp.dx += yaw / s; inp.dy += pitch / s;
    this._paint(g, L, W, dt);
  }

  // The enemy nearest the crosshair, if one is close enough to it, in range and in plain sight.
  _assistTarget(g, L, W) {
    if (!this.opt.assist || !this._assistAllowed() || !L.alive || W.melee || g.match.phase === 'end' || g.util.blind(L) > 0.5) return null;
    const eye = g.eyeOf(L), ay = g.view.yaw + g.view.recoilYaw, ap = g.view.pitch + g.view.recoil;
    let best = null;
    for (const o of g.players.values()) {
      if (o === L || !o.alive || o.afk || !g.isEnemy(L, o) || g.time < o.protectUntil) continue;
      const p = g.posOf(o), h = (g.crouchOf(o) ? PLAYER.crouchHeight : PLAYER.height) * 0.68;
      const x = p[0] - eye[0], y = p[1] + h - eye[1], z = p[2] - eye[2], dist = Math.hypot(x, y, z);
      if (dist > ASSIST.range || dist < 0.5) continue;
      const ty = Math.atan2(-x, -z), tp = Math.asin(clamp(y / dist, -1, 1)), ey = wrap(ty - ay), ep = tp - ap;
      const off = Math.hypot(ey * Math.cos(ap), ep), body = Math.atan(PLAYER.radius * 1.15 / dist);
      const t = 1 - (off - body) / ASSIST.cone;
      if (t <= 0 || (best && best.off <= off)) continue;
      if (!g.sees(eye, [p[0], p[1] + h, p[2]])) continue;
      best = { id: o.id, off, body, t: Math.min(1, t), ey, ep, ty, tp };
    }
    return best;
  }
  // Follows part of the target's own movement across the screen, plus a slow drift toward it. Both only
  // while the player is actually dragging or shooting: hands still means the view stays still.
  _assistPull(g, t, dt, active) {
    const p = this.prevT; this.prevT = { id: t.id, ty: t.ty, tp: t.tp };
    if (!active) return [0, 0];
    let yaw = 0, pitch = 0;
    if (p && p.id === t.id) { const a = wrap(t.ty - p.ty), b = t.tp - p.tp; if (Math.abs(a) < 0.06 && Math.abs(b) < 0.06) { yaw += a * ASSIST.follow * t.t; pitch += b * ASSIST.follow * 0.6 * t.t; } }
    const step = ASSIST.pull * t.t * dt;
    if (Math.abs(t.ey) > t.body * 0.45) yaw += clamp(t.ey, -step, step);
    if (Math.abs(t.ep) > t.body * 1.1) pitch += clamp(t.ep, -step * 0.6, step * 0.6);
    return [-yaw, -pitch];                                                // to mouse sign
  }
  // Off by default. Shoots after a short human-like pause while the crosshair is right on an enemy.
  _autoFire(g, L, W, dt, inp) {
    if (!this.opt.autoFire || !this._assistAllowed() || !L.alive || L.afk || W.scope || g.match.phase !== 'play' || g.time < L.reloadUntil || g.panelOpen || g.util.blind(L) > 0.5) { this.autoT = 0; return false; }
    const eye = g.eyeOf(L), d = g.forward(g.view.yaw + g.view.recoilYaw, g.view.pitch + g.view.recoil), tr = g._trace(L, eye, d);
    const reach = W.melee ? g.meleeOf(L).range : W.pellets ? 14 : ASSIST.range;
    const hit = tr.target && !tr.layers.length && tr.t < reach && !g.util.blocks(eye, tr.point) && g.time >= tr.target.protectUntil;
    this.autoT = hit ? this.autoT + dt : 0;
    if (this.autoT < ASSIST.autoDelay) return false;
    if (!W.auto && !W.melee && g.time >= L.nextShot) inp.clickL = true;
    return true;
  }

  // ---------------------------------------------------------------- what the buttons show (about 12 times a second)
  _paint(g, L, W, dt) {
    this._pt = (this._pt || 0) - dt; if (this._pt > 0) return; this._pt = 0.08;
    if (this.names > 0) this.names -= 0.08;
    const c = (el, k, v) => { if (el['_' + k] !== v) { el['_' + k] = v; el.classList.toggle(k, v); } };
    const sb = $('scoreboard').style.display === 'flex';
    c(this.el, 'names', this.names > 0); c(this.el, 'dead', !L.alive); c(this.el, 'afk', !!L.afk);
    c(this.el, 'quiet', sb || g.minimap.open || !!g.panelOpen); c(this.el, 'endcard', sb && g.match.phase === 'end');
    c(this.b.aim, 'act', this.ads); c(this.b.crouch, 'act', this.crouchOn); c(this.b.aim, 'gone', !!W.melee);
    const noNade = !!g.ctl('noNades', L), n = L.nades || 0;
    c(this.b.nade, 'gone', noNade); c(this.b.nade, 'empty', n <= 0);
    const pips = (id, k) => { if (this['_n' + id] !== k) { this['_n' + id] = k; this.b[id].querySelectorAll('.pips i').forEach((p, i) => p.classList.toggle('on', i < k)); } };
    pips('nade', n); pips('flash', L.flashes || 0);
    for (const id of ['smoke', 'flash']) c(this.b[id], 'gone', !g.plant || !(id === 'smoke' ? L.smokes : L.flashes));   // only while you have one
    const active = !!(L.blink && !L.blink.dead); c(this.b.blink, 'act', active); c(this.b.blink, 'empty', !active && (L.blinkCd > 0 || L.blinks <= 0));
    const cd = Math.round(clamp(L.blinkCd / 6, 0, 1) * 100); if (this._cd !== cd) { this._cd = cd; this.b.blink.style.setProperty('--p', cd + '%'); }
    const rl = g.time < L.reloadUntil ? Math.round((L.reloadUntil - g.time) / (L.reloadDur || 1) * 100) : 0; if (this._rl !== rl) { this._rl = rl; this.b.reload.style.setProperty('--p', rl + '%'); }
    if (this._mi !== g.hud.meleeIc) { this._mi = g.hud.meleeIc; const s = this.b.knife.querySelector('svg'); if (s) s.outerHTML = ICONS[this._mi]; this.b.knife.querySelector('em').textContent = meleeWord(this._mi); }
    c(this.b.reload, 'gone', !!W.melee); c(this.b.lfire, 'gone', !!W.melee);
    c(this.b.use, 'show', !!(L.alive && ((g.plant && (g.plant.actionAvailable(L) || g.plant.drops.near(L))) || g.brk.switchNear(L))));
    c(this.b.knife, 'show', !W.melee && L.alive && this._closeEnemy(g, L));
  }
  // the knife button pops up when someone is in reach and in view
  _closeEnemy(g, L) {
    const eye = g.eyeOf(L), f = g.forward(g.view.yaw, 0);
    for (const o of g.players.values()) {
      if (o === L || !o.alive || o.afk || !g.isEnemy(L, o)) continue;
      const p = g.posOf(o), x = p[0] - eye[0], y = p[1] + 1 - eye[1], z = p[2] - eye[2], d = Math.hypot(x, z);
      if (d > 4 || Math.abs(y) > 2.2 || (d > 0.6 && (x * f[0] + z * f[2]) / d < 0.45)) continue;
      if (g.sees(eye, [p[0], p[1] + 1.2, p[2]])) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- layout editor
  edit(on) {
    this.editing = on; this.drag = null; this.el.classList.toggle('editing', on); document.body.classList.toggle('touch-edit', on); this.home();
    if (on) { this.resize(); this._select('fire'); } else this._select(null);
  }
  _select(id) { this.sel = id; for (const k in this.b) this.b[k].classList.toggle('sel', k === id); if (id) this.el.querySelector('.ed-bar input').value = (this.opt.layout[id] || { s: 1 }).s; }
  _editStart(e) {
    const c = e.changedTouches[0], hit = c.target.closest('.tb'); if (!hit) return;
    stop(e); const id = hit.dataset.b; this._select(id); const o = this._lay(id);
    this.drag = { id, x: c.clientX, y: c.clientY, ox: o.x, oy: o.y, k: c.identifier };
  }
  _editMove(e) {
    const d = this.drag; if (!d) return; stop(e);
    for (const c of e.changedTouches) if (c.identifier === d.k) {
      const L = LAYOUT[d.id], o = this._lay(d.id), W = view.w / this.u, H = view.h / this.u, dx = (c.clientX - d.x) / this.u, dy = (c.clientY - d.y) / this.u;
      const nx = d.ox + (L.side === 'l' ? dx : -dx), ny = d.oy - dy;
      o.x = clamp(L.x + nx, L.r * 0.8, W - L.r) - L.x; o.y = clamp(L.y + ny, L.r * 0.8, H - L.r) - L.y;
      this.applyLayout();
    }
    this.save();
  }
}
