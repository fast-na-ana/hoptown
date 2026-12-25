// Menu pages that open under the top nav: LOCKER (character skins + weapon finishes, with a live
// 3D preview), ARMORY (guns, stats and attachments, see armory.js) and PROFILE (level, career
// stats, achievements and the account box). Plus the level chip in the nav.
import * as THREE from 'three';
import { EXPOSURE } from './gfx.js';
import { profile } from './profile.js';
import { SKINS, FINISHES, ACHIEVEMENTS, RARITY, unlockText, skinById, finishById } from './cosmetics.js';
import { Avatar } from './avatar.js';
import { finishTex } from './viewmodel.js';
import { ICONS } from './hud.js';
import { renderArmory, wireArmory, mountArmory, stopArmory } from './armory.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtN = (n) => n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(n);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

let ctx = null;   // { onNav, getColor, getName, getLoadout, setLoadout }
let current = null;
let preview = null;

export function initScreens(opts) {
  ctx = opts;
  paintChip();
  profile.onChange(() => { paintChip(); if (current === 'locker') refreshLocker(); else if (current) render(); });
  document.querySelectorAll('[data-screen]').forEach(b => b.addEventListener('click', () => open(b.dataset.screen)));
  $('screen').addEventListener('click', onClick);
  $('screen').addEventListener('input', onInput);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && current) { e.preventDefault(); close(); } });
  wireArmory($('screen'), () => render(), ctx);
}

export function paintChip() {
  const lv = profile.lv;
  const n = newCount();
  $('prof-chip').innerHTML = `<span class="lvl">${lv.level}</span><span class="pc-mid"><b>${esc(ctx.getName())}</b><small>${lv.max ? 'Max level' : `${fmtN(lv.into)} / ${fmtN(lv.need)} XP`}</small><i class="pc-bar"><i style="width:${lv.max ? 100 : Math.round(lv.into / lv.need * 100)}%"></i></i></span>`;
  const badge = $('nav-new'); if (badge) { badge.textContent = n; badge.style.display = n ? '' : 'none'; }
}
function newCount() { return profile.unlockList().filter(u => profile.isNew(u.id) && u.id !== 'skin:default' && u.id !== 'finish:factory').length; }

export function open(kind) {
  if (current && current !== kind) leave(current);
  current = kind;
  $('screen').hidden = false; $('screen').scrollTop = 0;
  ctx.onNav(kind);
  render();
}
// what you looked at stops being "new" once you leave its page
function leave(kind) {
  if (kind === 'locker') profile.markSeen(profile.unlockList().filter(u => u.kind !== 'gun').map(u => u.id));
  if (kind === 'armory') profile.markSeen(profile.unlockList().filter(u => u.kind === 'gun').map(u => u.id));
}
export function close() {
  if (!current) return;
  const was = current; current = null; leave(was);
  $('screen').hidden = true;
  stopPreview(); stopArmory(); peek = null;
  ctx.onNav(null); paintChip();
}

const head = (title, sub) => `<div class="scr-head"><h2>${title}</h2><span>${sub}</span></div>`;

function render() {
  const el = $('screen');
  if (current !== 'locker') stopPreview();
  if (current === 'locker') el.innerHTML = lockerHtml();
  else if (current === 'profile') el.innerHTML = profileHtml();
  else if (current === 'armory') el.innerHTML = head('Armory', 'Pick your guns and fit attachments') + renderArmory(ctx);
  if (current === 'locker') startPreview();
  if (current === 'armory') mountArmory(); else stopArmory();
}

// ---------------------------------------------------------------- LOCKER
function lock(u) { return `<span class="lockline">${ICONS.lock}${esc(unlockText(u))}</span>`; }
function skinSwatch(s) {
  return `<span class="skin-sw" style="--suit:${s.suit};--dark:${s.dark};--visor:${s.visor || ctx.getColor()};--plate:${ctx.getColor()}"><i class="h"></i><i class="v"></i><i class="b"></i>${s.glow ? `<i class="g" style="background:${s.glow}"></i>` : ''}</span>`;
}
let finishUrls = {};
function finishSwatch(f) {
  let bg = f.poly;
  if (f.tex) { const k = f.tex + (f.tint || ''); if (!finishUrls[k]) finishUrls[k] = finishTex(f.tex, f.tint).image.toDataURL(); bg = `url(${finishUrls[k]}) center/48px`; }
  return `<span class="fin-sw" style="background:${bg}"><i style="background:${f.metal}"></i>${f.shiny ? '<b class="shine"></b>' : ''}</span>`;
}
function lockerHtml() {
  const eqS = profile.skin, eqF = profile.finish;
  const card = (kind, it, eq, sw) => {
    const ok = kind === 'skin' ? profile.skinUnlocked(it.id) : profile.finishUnlocked(it.id);
    const isNew = ok && profile.isNew(kind + ':' + it.id) && !(it.id === 'default' || it.id === 'factory');
    return `<button type="button" class="lk-card${it.id === eq ? ' on' : ''}${ok ? '' : ' locked'}" data-eq="${kind}" data-id="${it.id}" style="--rar:${RARITY[it.rarity]}">
      ${sw(it)}<b>${esc(it.name)}</b><small class="rar">${cap(it.rarity)}</small>${ok ? (it.id === eq ? '<span class="eqtag">Equipped</span>' : '') : lock(it.unlock)}${isNew ? '<span class="newtag">New</span>' : ''}</button>`;
  };
  return head('Locker', 'Character skins and weapon finishes') + `<div class="lk-wrap">
    <div class="lk-prev"><canvas id="lk-canvas"></canvas><div class="lk-cap">${capHtml()}</div></div>
    <div class="lk-lists">${listsHtml(card, eqS, eqF)}</div></div>`;
}
let peek = null;   // a locked skin being previewed
function capHtml() {
  const s = skinById(peek || profile.skin);
  return `<b>${esc(s.name)}</b><small style="color:${RARITY[s.rarity]}">${cap(s.rarity)}</small>${peek ? `<span class="lockline">${ICONS.lock}Preview only. Unlocks with ${esc(unlockText(s.unlock))}</span>` : ''}<span class="mono">Drag to spin. Click any skin to try it on, even a locked one. The armour plates use your colour.</span>`;
}
function refreshLocker() {
  const el = document.querySelector('#screen .lk-lists'); if (!el) return render();
  const tmp = document.createElement('div'); tmp.innerHTML = lockerHtml();
  el.innerHTML = tmp.querySelector('.lk-lists').innerHTML;
  document.querySelector('#screen .lk-cap').innerHTML = capHtml();
}
function listsHtml(card, eqS, eqF) {
  return `
      <h3>Character <small>${SKINS.filter(x => profile.skinUnlocked(x.id)).length}/${SKINS.length}</small></h3>
      <div class="lk-grid">${SKINS.map(x => card('skin', x, eqS, skinSwatch)).join('')}</div>
      <h3>Weapon finish <small>${FINISHES.filter(x => profile.finishUnlocked(x.id)).length}/${FINISHES.length}</small></h3>
      <div class="lk-grid">${FINISHES.map(x => card('finish', x, eqF, finishSwatch)).join('')}</div>
      <p class="mono hint">Finishes recolour your own first-person guns. Skins show on your character for everyone in the match.</p>`;
}

function startPreview() {
  const canvas = $('lk-canvas'); if (!canvas) return;
  if (preview) { preview.canvas = canvas; preview.attach(); preview.setSkin(profile.skin); return; }
  preview = new SkinPreview(canvas); preview.setSkin(profile.skin);
}
function stopPreview() { if (preview) { preview.dispose(); preview = null; } }

class SkinPreview {
  constructor(canvas) {
    this.canvas = canvas; this.yaw = 0.6; this.drag = null;
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#6b6b5a', 1.6));
    const d = new THREE.DirectionalLight('#fff4e0', 2.4); d.position.set(2, 4, 3); this.scene.add(d);
    const r = new THREE.DirectionalLight('#9fd0ff', 1.2); r.position.set(-3, 2, -2); this.scene.add(r);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.95, 0.08, 32), new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.6 }));
    floor.position.y = -0.04; this.scene.add(floor);
    this.cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    this.cam.position.set(0, 1.35, 4.3); this.cam.lookAt(0, 1.0, 0);
    this.attach();
    this.t = performance.now();
    const loop = () => { if (!this.renderer) return; this.raf = requestAnimationFrame(loop); this.frame(); };
    loop();
  }
  attach() {
    if (this.renderer) this.renderer.dispose();
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.toneMapping = THREE.CustomToneMapping; this.renderer.toneMappingExposure = EXPOSURE;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const down = (e) => { this.drag = e.clientX; this.canvas.setPointerCapture(e.pointerId); };
    const move = (e) => { if (this.drag !== null) { this.yaw += (e.clientX - this.drag) * 0.012; this.drag = e.clientX; } };
    const up = () => { this.drag = null; };
    this.canvas.addEventListener('pointerdown', down); this.canvas.addEventListener('pointermove', move); this.canvas.addEventListener('pointerup', up);
  }
  setSkin(id) {
    if (this.av) this.av.dispose(this.scene);
    this.av = new Avatar(ctx.getColor(), '', id); this.av.tag.visible = false; this.scene.add(this.av.root);
    this.av.update(0.016, { pos: [0, 0, 0], yaw: this.yaw, pitch: -0.05, vel: [0, 0, 0], crouched: false, airborne: false, sliding: false, alive: true, weapon: 'rifle' });
  }
  frame() {
    const now = performance.now(), dt = Math.min(0.05, (now - this.t) / 1000); this.t = now;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w && h && (this.canvas.width !== Math.floor(w * this.renderer.getPixelRatio()) || this.canvas.height !== Math.floor(h * this.renderer.getPixelRatio()))) { this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    if (this.drag === null) this.yaw += dt * 0.5;
    if (this.av) { this.av.tag.visible = false; this.av.update(dt, { pos: [0, 0, 0], yaw: this.yaw, pitch: -0.05, vel: [0, 0, 0], crouched: false, airborne: false, sliding: false, alive: true, weapon: 'rifle' }); }
    this.renderer.render(this.scene, this.cam);
  }
  dispose() {
    cancelAnimationFrame(this.raf);
    if (this.av) this.av.dispose(this.scene);
    if (this.renderer) { this.renderer.dispose(); this.renderer.forceContextLoss && this.renderer.forceContextLoss(); this.renderer = null; }
  }
}

// ---------------------------------------------------------------- PROFILE
function profileHtml() {
  const lv = profile.lv, st = profile.d.stats;
  const kd = st.deaths ? (st.kills / st.deaths).toFixed(2) : String(st.kills);
  const hrs = Math.floor(st.playTime / 3600), mins = Math.floor(st.playTime % 3600 / 60);
  const stats = [['Kills', st.kills], ['Deaths', st.deaths], ['K/D', kd], ['Headshots', st.headshots], ['Matches', st.matches], ['Wins', st.wins],
    ['Best streak', st.bestStreak], ['Knife kills', st.knifeKills], ['Air kills', st.airKills], ['Wallbangs', st.wallbangKills], ['Objectives', st.plants + st.defuses + st.captures], ['Play time', hrs ? `${hrs}h ${mins}m` : `${mins}m`]];
  const done = ACHIEVEMENTS.filter(a => profile.d.ach[a.id]).length;
  const ach = ACHIEVEMENTS.map(a => {
    const got = !!profile.d.ach[a.id], pr = profile.achProgress(a);
    const reward = [...SKINS, ...FINISHES].filter(x => x.unlock && x.unlock.ach === a.id).map(x => x.name);
    return `<div class="ach${got ? ' got' : ''}"><span class="ach-ic">${got ? '★' : '☆'}</span><div><b>${esc(a.name)}</b><small>${esc(a.desc)}${reward.length ? ` · unlocks <i>${esc(reward.join(', '))}</i>` : ''}</small>
      <i class="ach-bar"><i style="width:${Math.round(pr * 100)}%"></i></i><span class="mono">${got ? 'Done' : `${Math.min(profile.stat(a.stat), a.goal)} / ${a.goal}`}</span></div></div>`;
  }).join('');
  return head('Profile', 'Level, career stats and achievements') + `<div class="pf-wrap">
    <div class="pf-side">
      <div class="pf-card">
        <div class="pf-lvl"><span>${lv.level}</span><small>Level</small></div>
        <div class="pf-name"><b>${esc(ctx.getName())}</b><small class="mono">${lv.max ? 'Max level' : `${lv.into} / ${lv.need} XP to level ${lv.level + 1}`}</small><i class="pc-bar big"><i style="width:${lv.max ? 100 : Math.round(lv.into / lv.need * 100)}%"></i></i></div>
      </div>
      <div class="pf-card acct">
        <h3>Account</h3>
        <p class="mono hint">Playing as a <b>guest</b>. Your progress is saved in this browser. Cloud accounts are coming soon. Until then, back up with a save code.</p>
        <button type="button" class="btn sm" disabled title="Coming soon">Sign in (coming soon)</button>
        <div class="pf-row"><button type="button" class="btn sm" data-act="export">Copy save code</button><button type="button" class="btn sm" data-act="import">Load save code</button></div>
        <textarea id="pf-code" class="mono" rows="3" placeholder="Paste a save code here, then load it" spellcheck="false"></textarea>
        <p class="mono hint" id="pf-msg"></p>
        <button type="button" class="btn sm danger" data-act="reset">Reset progress</button>
      </div>
    </div>
    <div class="pf-main">
      <h3>Career</h3>
      <div class="pf-stats">${stats.map(([k, v]) => `<div><small>${k}</small><b>${typeof v === 'number' ? fmtN(v) : v}</b></div>`).join('')}</div>
      <h3>Achievements <small>${done}/${ACHIEVEMENTS.length}</small></h3>
      <div class="ach-grid">${ach}</div>
    </div></div>`;
}

// ---------------------------------------------------------------- events
function onClick(e) {
  const t = e.target;
  const eq = t.closest('[data-eq]');
  if (eq && eq.classList.contains('locked')) {   // locked skins can still be previewed
    if (eq.dataset.eq === 'skin' && preview) { peek = eq.dataset.id; preview.setSkin(peek); const c = document.querySelector('#screen .lk-cap'); if (c) c.innerHTML = capHtml(); }
    return;
  }
  if (eq) {
    peek = null;
    profile.equip(eq.dataset.eq, eq.dataset.id);
    profile.markSeen([eq.dataset.eq + ':' + eq.dataset.id]);
    if (eq.dataset.eq === 'skin' && preview) preview.setSkin(profile.skin);
    return;
  }
  const act = t.closest('[data-act]');
  if (act) {
    const msg = $('pf-msg');
    if (act.dataset.act === 'export') {
      const code = profile.exportCode(); $('pf-code').value = code;
      navigator.clipboard && navigator.clipboard.writeText(code).then(() => { msg.textContent = 'Save code copied. Keep it somewhere safe.'; }, () => { msg.textContent = 'Copy the code above.'; });
    } else if (act.dataset.act === 'import') {
      try { profile.importCode($('pf-code').value); msg.textContent = 'Save loaded.'; } catch (err) { msg.textContent = 'That is not a valid save code.'; }
    } else if (act.dataset.act === 'reset') {
      if (confirm('Reset ALL progress (levels, stats, unlocks)? This cannot be undone.')) profile.reset();
    }
  }
}
function onInput() { }
