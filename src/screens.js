// Menu pages that open under the top nav: LOCKER (character skins + weapon finishes, tried on live on
// your character or any of your weapons), ARMORY (guns, stats and attachments, see armory.js) and PROFILE (level, career
// stats, achievements and the account box). Plus the level chip in the nav.
import * as THREE from 'three';
import { studioLight } from './gfx.js';
import { profile } from './profile.js';
import { SKINS, FINISHES, ACHIEVEMENTS, RARITY, unlockText, skinById, finishById } from './cosmetics.js';
import { WEAPONS, MELEE } from './config.js';
import { gunModel, applyFinish, VML } from './guns.js';
import { packKit, readKit } from './kit.js';
import { Avatar } from './avatar.js';
import { make } from './props.js';
import { PLATE, GLOW } from './pixbox.js';
import { thumb, thumbsReady, buildThumbs } from './thumbs.js';
import { ICONS } from './hud.js';
import { account } from './account.js';
import { accountHtml, onAccountClick } from './signin.js';
import { renderArmory, wireArmory, mountArmory, stopArmory } from './armory.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtN = (n) => n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(n);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

let ctx = null;   // { onNav, getColor, getName, getLoadout, setLoadout }
let current = null;
let preview = null;
// portraits are drawn once per player colour: in a quiet moment after the page loads, or when the locker opens
export function warmThumbs() { if (!thumbsReady(ctx.getColor())) buildThumbs(ctx.getColor(), finishById(profile.finish)); }

export function initScreens(opts) {
  ctx = opts;
  paintChip();
  profile.onChange(() => { paintChip(); if (current === 'locker') refreshLocker(); else if (current) render(); });
  account.onChange(() => { paintChip(); if (current === 'profile') render(); });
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
  stopPreview(); stopArmory(); peek = peekF = null; view3d = 'char'; studioLight(false);
  ctx.onNav(null); paintChip();
}

const head = (title, sub) => `<div class="scr-head"><h2>${title}</h2><span>${sub}</span></div>`;

function render() {
  const el = $('screen');
  if (current !== 'locker') stopPreview();
  if (current === 'locker') warmThumbs();
  studioLight(current === 'locker' || current === 'armory');
  const list = el.querySelector('.ar-list'), at = list ? list.scrollTop : 0;
  if (current === 'locker') el.innerHTML = lockerHtml();
  else if (current === 'profile') el.innerHTML = profileHtml();
  else if (current === 'armory') el.innerHTML = head('Armory', 'Pick your guns and fit attachments') + renderArmory(ctx);
  if (current === 'locker') startPreview();
  if (current === 'armory') { mountArmory(); const l = el.querySelector('.ar-list'); if (l) l.scrollTop = at; } else stopArmory();
}

// ---------------------------------------------------------------- LOCKER
function lock(u) { return `<span class="lockline">${ICONS.lock}${esc(unlockText(u))}</span>`; }
const skinSwatch = (s) => `<img class="th sk" src="${thumb('skin', s.id)}" alt="">`;
const finishSwatch = (f) => `<img class="th fn" src="${thumb('finish', f.id)}" alt="">`;
function lockerHtml() {
  const eqS = profile.skin, eqF = profile.finish;
  const card = (kind, it, eq, sw) => {
    const ok = kind === 'skin' ? profile.skinUnlocked(it.id) : profile.finishUnlocked(it.id);
    const isNew = ok && profile.isNew(kind + ':' + it.id) && !(it.id === 'default' || it.id === 'factory');
    return `<button type="button" class="lk-card${it.id === eq ? ' on' : ''}${ok ? '' : ' locked'}${it.id === (kind === 'skin' ? peek : peekF) ? ' peek' : ''}" data-eq="${kind}" data-id="${it.id}" style="--rar:${RARITY[it.rarity]}">
      ${sw(it)}<b>${esc(it.name)}</b><small class="rar">${cap(it.rarity)}</small>${ok ? (it.id === eq ? '<span class="eqtag">Equipped</span>' : '') : lock(it.unlock)}${isNew ? '<span class="newtag">New</span>' : ''}</button>`;
  };
  return head('Locker', 'Character skins and weapon finishes') + `<div class="lk-wrap">
    <div class="lk-prev"><canvas id="lk-canvas"></canvas><div class="seg lk-view" id="lk-view">${VIEWS.map(([v, n]) => `<button type="button" data-view="${v}"${v === view3d ? ' class="on"' : ''}>${n}</button>`).join('')}</div><div class="lk-cap">${capHtml()}</div></div>
    <div class="lk-lists">${listsHtml(card, eqS, eqF)}</div></div>`;
}
let peek = null, peekF = null;   // a locked skin / finish being tried on
const VIEWS = [['char', 'Character'], ['primary', 'Primary'], ['secondary', 'Sidearm'], ['melee', 'Melee']];
let view3d = 'char';             // what the preview shows
const lockedNote = (u) => `<span class="lockline">${ICONS.lock}Preview only. ${u.level ? 'Unlocks at level ' + u.level : 'Unlocks with the ' + esc(unlockText(u))}</span>`;
function capHtml() {
  const s = skinById(peek || profile.skin), f = finishById(peekF || profile.finish), lo = ctx.getLoadout(), gun = view3d !== 'char' && lo[view3d], it = gun ? f : s, locked = gun ? peekF : peek;
  return `<b>${esc(it.name)}</b><small style="color:${RARITY[it.rarity]}">${cap(it.rarity)}${gun ? ` finish on your ${esc((MELEE[gun] || WEAPONS[gun]).name)}` : ''}</small>${locked ? lockedNote(it.unlock) : ''}<span class="mono">Drag to spin. Pick any skin or finish to try it on, even a locked one. Everyone in the match sees both.</span>`;
}
function setView(v) { view3d = v; document.querySelectorAll('#lk-view button').forEach(b => b.classList.toggle('on', b.dataset.view === v)); if (preview) preview.dress(); const c = document.querySelector('#screen .lk-cap'); if (c) c.innerHTML = capHtml(); }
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
      <p class="mono hint">A finish goes on all your guns and your melee weapon. Other players see it, along with the attachments you fitted.</p>`;
}

function startPreview() {
  const canvas = $('lk-canvas'); if (!canvas) return;
  if (preview) { preview.canvas = canvas; preview.attach(); preview.dress(); return; }
  preview = new SkinPreview(canvas); preview.dress();
}
function stopPreview() { if (preview) { preview.dispose(); preview = null; applyFinish(finishById(profile.finish)); } }

class SkinPreview {
  constructor(canvas) {
    this.canvas = canvas; this.yaw = Math.PI - 0.55; this.drag = null;
    this.scene = new THREE.Scene();
    this.stand = make((B) => { B(1.7, 0.1, 1.7, '#3b465c', PLATE, 0, -0.05, 0); B(1.9, 0.08, 1.9, '#2a3345', PLATE, 0, -0.13, 0); for (const e of [-1, 1]) { B(1.72, 0.03, 0.05, 'tint', GLOW, 0, -0.03, e * 0.85); B(0.05, 0.03, 1.72, 'tint', GLOW, e * 0.85, -0.03, 0); } }, { tpm: 16 });
    this.stand.tint(ctx.getColor()); this.scene.add(this.stand);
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
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const down = (e) => { this.drag = e.clientX; this.canvas.setPointerCapture(e.pointerId); };
    const move = (e) => { if (this.drag !== null) { this.yaw += (e.clientX - this.drag) * 0.012; this.drag = e.clientX; } };
    const up = () => { this.drag = null; };
    this.canvas.addEventListener('pointerdown', down); this.canvas.addEventListener('pointermove', move); this.canvas.addEventListener('pointerup', up);
  }
  // put on what is equipped or being tried on: the character holding your primary, or one weapon up close
  dress() {
    const lo = ctx.getLoadout(), color = ctx.getColor(), fin = peekF || profile.finish, gun = view3d !== 'char' ? lo[view3d] : null;
    if (this.av) { this.av.dispose(this.scene); this.av = null; } if (this.gun) { this.scene.remove(this.gun); this.gun.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); this.gun = null; }
    applyFinish(finishById(fin)); this.stand.tint(color); this.stand.visible = !gun; this.held = lo.primary;
    if (gun) {
      const m = gunModel(gun, MELEE[gun] ? null : profile.attachments(gun), color), bx = new THREE.Box3(), t = new THREE.Box3(); m.g.updateMatrixWorld(true);
      m.g.traverse(o => { if (o.isMesh && !o.userData.beam) { o.geometry.computeBoundingBox(); bx.union(t.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)); } });
      const c = bx.getCenter(new THREE.Vector3()), z = bx.getSize(new THREE.Vector3()), k = 1.72 / Math.max(z.z, z.y * 1.6, 0.3); this.gun = new THREE.Group(); m.g.position.copy(c).multiplyScalar(-1); const w = new THREE.Group(); w.scale.setScalar(k); w.add(m.g); this.gun.add(w); this.gun.position.set(0, 1.05, 0); this.scene.add(this.gun);
    } else {
      this.av = new Avatar(color, '', peek || profile.skin, readKit(packKit(fin, lo.melee, profile.d.equip.att))); this.av.tag.visible = false; this.av.noBeam = true; this.scene.add(this.av.root);
      this.av.update(0.016, { pos: [0, 0, 0], yaw: this.yaw, pitch: -0.05, vel: [0, 0, 0], crouched: false, airborne: false, sliding: false, alive: true, weapon: this.held });
    }
  }
  frame() {
    const now = performance.now(), dt = Math.min(0.05, (now - this.t) / 1000); this.t = now;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w && h && (this.canvas.width !== Math.floor(w * this.renderer.getPixelRatio()) || this.canvas.height !== Math.floor(h * this.renderer.getPixelRatio()))) { this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    if (this.drag === null) this.yaw += dt * 0.5;
    this.stand.rotation.y = this.yaw;
    if (this.av) { this.av.tag.visible = false; this.av.update(dt, { pos: [0, 0, 0], yaw: this.yaw, pitch: -0.05, vel: [0, 0, 0], crouched: false, airborne: false, sliding: false, alive: true, weapon: this.held }); }
    if (this.gun) { this.gun.rotation.set(Math.sin(now / 1500) * 0.05, this.yaw + Math.PI / 2, 0); this.gun.position.y = 1.05 + Math.sin(now / 900) * 0.02; VML.uProbe.value.set(1, 1, 0, 1); VML.uNRot.value.identity(); VML.uFlash.value.set(0, 0, 0); }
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
    ['Best streak', st.bestStreak], ['Melee kills', st.knifeKills], ['Air kills', st.airKills], ['Wallbangs', st.wallbangKills], ['Objectives', st.plants + st.defuses + st.captures], ['Play time', hrs ? `${hrs}h ${mins}m` : `${mins}m`]];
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
        ${accountHtml()}
        <div class="pf-row"><button type="button" class="btn sm" data-act="export">Copy save code</button><button type="button" class="btn sm" data-act="import">Load save code</button></div>
        <textarea id="pf-code" class="mono" rows="3" placeholder="Paste a save code here, then load it" spellcheck="false"></textarea>
        <p class="mono hint" id="pf-msg"></p>
        <button type="button" class="btn sm danger" data-act="reset">Reset progress</button>
        ${account.uid ? '<button type="button" class="btn sm danger" data-acct="delete">Delete account</button>' : ''}
        ${account.available ? '<p class="hint"><a href="privacy.html" target="_blank" rel="noopener">What is stored, and who can see it</a></p>' : ''}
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
  const vw = t.closest('[data-view]');
  if (vw) { setView(vw.dataset.view); return; }
  if (eq) {   // show what was clicked on the thing it belongs to; locked ones can be tried on too
    const skin = eq.dataset.eq === 'skin', id = eq.dataset.id, locked = eq.classList.contains('locked'), v = skin ? 'char' : view3d === 'char' ? 'primary' : view3d;
    if (skin) peek = locked ? id : null; else peekF = locked ? id : null;
    if (!locked) { profile.equip(eq.dataset.eq, id); profile.markSeen([eq.dataset.eq + ':' + id]); } else refreshLocker();
    setView(v); return;
  }
  if (onAccountClick(e)) return;
  const act = t.closest('[data-act]');
  if (act) {
    const msg = $('pf-msg');
    if (act.dataset.act === 'export') {
      const code = profile.exportCode(); $('pf-code').value = code;
      navigator.clipboard && navigator.clipboard.writeText(code).then(() => { msg.textContent = 'Save code copied. Keep it somewhere safe.'; }, () => { msg.textContent = 'Copy the code above.'; });
    } else if (act.dataset.act === 'import') {
      try { const code = $('pf-code').value; if (profile.codeXp(code) < profile.d.xp && !confirm('This save code has less progress than you have now. Replace it anyway?')) return; profile.importCode(code); $('pf-msg').textContent = 'Save loaded.'; } catch (err) { msg.textContent = 'That is not a valid save code.'; }
    } else if (act.dataset.act === 'reset') {
      if (confirm(`Reset ALL progress (levels, stats, unlocks)${account.uid ? ' in your account, on every device' : ''}? This cannot be undone.`)) profile.reset();
    }
  }
}
function onInput() { }
