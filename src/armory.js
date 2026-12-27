// ARMORY page: every gun by class and the melee weapons, a live 3D preview, real stats, and each gun's own set of
// attachments, which unlock with kills. Equip a primary, a sidearm and a melee weapon for the loadout modes.
import * as THREE from 'three';
import { WEAPONS, MELEE, PRIMARIES, SECONDARIES, GUN_CLASS } from './config.js';
import { ICONS } from './hud.js';
import { profile } from './profile.js';
import { GUN_UNLOCKS, finishById } from './cosmetics.js';
import { SLOTS, MAX_FITTED, attachmentsFor, effectiveWeapon, gunMastery, attOf } from './attachments.js';
import { gunModel, partModel, fitKey, applyFinish, VML } from './guns.js';

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const GUN_DESC = {
  rifle: 'All-rounder. Learn the spray and it wins most fights.',
  burst: 'Three rounds per click. Two bursts drop anyone at mid range.',
  brute: 'Slow, hard-hitting full auto. Big kick, four-shot kill.',
  smg: 'Fast hands, fast feet. Melts up close, falls off at range.',
  lmg: '75 rounds to hold a lane. Heavy, but it never stops.',
  shotgun: 'One pump, one kill — if you are close enough to smell them.',
  autosg: 'Drum-fed auto shotgun. Less punch per shot, no pump between.',
  sniper: 'One headshot from anywhere. Bolt action, scope in to be accurate.',
  dmr: 'Semi-auto marksman rifle. Three body shots or one to the head up close.',
  pistol: 'Reliable sidearm. Quick to draw, accurate on the move.',
  hcannon: 'Two body shots. Make every one count.',
  mpistol: 'Full-auto sidearm with a stick mag. Panic button.',
  knife: 'Quick, light and reliable. Good at everything a blade has to do.',
  sticks: 'A rattan stick in each hand. The fastest swing and the lightest on your feet, but you have to get close.',
  katana: 'Reaches a little past a knife. Slower between cuts, so make the first one count.',
};
const CLASS_ORDER = ['RIFLE', 'SMG', 'LMG', 'SHOTGUN', 'SNIPER', 'MARKSMAN', 'PISTOL', 'MACHINE PISTOL'];
const CLASS_NAME = { RIFLE: 'Rifles', SMG: 'Submachine guns', LMG: 'Machine guns', SHOTGUN: 'Shotguns', SNIPER: 'Sniper rifles', MARKSMAN: 'Marksman rifles', PISTOL: 'Pistols', 'MACHINE PISTOL': 'Machine pistols' };
const CLASS_ONE = { RIFLE: 'Rifle', SMG: 'Submachine gun', LMG: 'Machine gun', SHOTGUN: 'Shotgun', SNIPER: 'Sniper rifle', MARKSMAN: 'Marksman rifle', PISTOL: 'Pistol', 'MACHINE PISTOL': 'Machine pistol' };

// 0..1 stat bars derived from the real numbers
export function gunStats(W) {
  const dmg = (W.damage || 0) * (W.pellets || 1);
  const rpm = W.burst ? 60 / ((W.interval * W.burst + W.burstDelay) / W.burst) : 60 / W.interval;
  const range = W.falloffEnd >= 999 ? 1 : Math.min(1, (W.falloffStart + W.falloffEnd) / 110);
  return {
    damage: Math.min(1, dmg / 110),
    rate: Math.min(1, rpm / 950),
    range,
    control: Math.max(0.05, 1 - Math.min(1, (W.recoilPitch * (W.patternScale || 1) * 18 + W.spreadHip * 8 + (W.bloomMax || 0) * 6))),
    aim: Math.max(0.05, Math.min(1, (W.scope ? 11 : 14) * (W.adsK || 1) / 24)),
    mobility: Math.max(0.03, Math.min(1, ((W.speedMul || 1) - 0.8) / 0.32)),
  };
}
function ttk(W) {   // body-shot time to kill at close range
  const per = (W.damage || 0) * (W.pellets ? W.pellets * 0.8 : 1);
  if (!per) return null;
  const shots = Math.ceil(100 / per);
  if (W.burst) { const bursts = Math.floor((shots - 1) / W.burst); return bursts * (W.interval * (W.burst - 1) + W.interval + W.burstDelay) + ((shots - 1) % W.burst) * W.interval; }
  return (shots - 1) * W.interval;
}

let sel = null;        // gun or melee weapon shown in the detail panel
let slotSel = 'muzzle';   // attachment slot whose parts are listed
let peek = null;       // a locked part being tried on
let full = false;      // tried to fit a sixth part
let prev = null;       // GunPreview
let ctx = null;

export function renderArmory(c) {
  ctx = c; const lo = ctx.getLoadout();
  if (!sel || !(WEAPONS[sel] || MELEE[sel])) sel = lo.primary;
  const slotOf = (w) => MELEE[w] ? 'melee' : PRIMARIES.includes(w) ? 'primary' : 'secondary';
  const row = (w) => {
    const ok = profile.gunUnlocked(w), on = lo[slotOf(w)] === w, ms = MELEE[w] ? null : gunMastery(w, (id) => profile.attUnlocked(w, id));
    return `<button type="button" class="ar-row${w === sel ? ' sel' : ''}${ok ? '' : ' locked'}" data-arm-sel="${w}">${ICONS[w] || ''}<b>${esc((MELEE[w] || WEAPONS[w]).name)}</b>
      ${!ok ? `<span class="lockline">${ICONS.lock}Lv ${GUN_UNLOCKS[w]}</span>` : on ? '<span class="eqtag">Equipped</span>' : ms ? `<span class="ms" title="Attachments unlocked">${ms.got}/${ms.total}</span>` : ''}
      ${GUN_UNLOCKS[w] && ok && profile.isNew('gun:' + w) ? '<span class="newtag">New</span>' : ''}</button>`;
  };
  const list = (guns) => CLASS_ORDER.map(c => { const g = guns.filter(w => GUN_CLASS[w] === c); return g.length ? `<div class="ar-cls">${CLASS_NAME[c]}</div>${g.map(row).join('')}` : ''; }).join('');
  return `<div class="ar-wrap2">
    <div class="ar-list"><h3>Primary</h3>${list(PRIMARIES)}<h3>Sidearm</h3>${list(SECONDARIES)}<h3>Melee</h3>${Object.keys(MELEE).map(row).join('')}</div>
    <div class="ar-detail">${MELEE[sel] ? meleeHtml(sel, lo) : detailHtml(sel, lo)}</div></div>
    <p class="hint ar-hint">You can also swap weapons in a match with the loadout key. Plant &amp; Defuse uses its buy menu and Gun Game hands out the guns, but your attachments, finish and melee weapon work in every mode.</p>`;
}
const topHtml = (w, lo, slot, kind, name) => {
  const ok = profile.gunUnlocked(w), as = { primary: 'primary', secondary: 'sidearm', melee: 'melee weapon' }[slot];
  return `<div class="ad-top"><div><small>${kind}</small><h2>${esc(name)}</h2><p>${esc(GUN_DESC[w] || '')}</p></div>
      <div class="ad-eq">${!ok ? `<span class="lockline big">${ICONS.lock}Unlocks at level ${GUN_UNLOCKS[w]}</span>` : lo[slot] === w ? '<span class="eqtag big">Equipped</span>' : `<button type="button" class="btn go" data-arm-equip="${w}" data-slot="${slot}">Equip as ${as}</button>`}</div></div>`;
};
const numsHtml = (nums) => `<div class="ad-nums">${nums.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('')}</div>`;

function meleeHtml(w, lo) {
  const M = MELEE[w], bar = (k, v) => `<div class="st"><small>${k}</small><i><i style="width:${Math.round(v * 100)}%"></i></i></div>`, n = profile.stat('knifeKills');
  return topHtml(w, lo, 'melee', 'Melee weapon', M.name) + `
    <div class="ad-mid"><div class="ad-prev" id="ar-prev-slot"><span class="ad-drag">Drag to turn</span></div>
      <div class="ad-stats"><div class="ar-stats">${bar('Reach', M.range / 3.2)}${bar('Speed', 0.3 / M.cooldown)}${bar('Mobility', (M.speedMul - 0.95) / 0.17)}</div>
        ${numsHtml([['Damage', 'One hit'], ['Reach', `${M.range.toFixed(1)} m`], ['Swings/min', Math.round(60 / M.cooldown)], ['Run speed', `+${Math.round((M.speedMul - 1) * 100)}%`]])}
        <div class="ad-mast"><small>Melee kills: ${n}</small></div></div></div>
    <p class="hint">Take it out to run faster, or use it with a gun in your hand with the quick melee key. The handle takes your weapon finish.</p>`;
}

function detailHtml(w, lo) {
  const B = WEAPONS[w], slot = PRIMARIES.includes(w) ? 'primary' : 'secondary', has = (id) => profile.attUnlocked(w, id);
  const att = profile.attachments(w), W = effectiveWeapon(w, att), st0 = gunStats(B), st = gunStats(W), kills = profile.gunKills(w), ms = gunMastery(w, has);
  const bar = (k, key) => {
    const a = st0[key], b = st[key], d = b - a;
    return `<div class="st"><small>${k}</small><i><i style="width:${Math.round(Math.min(a, b) * 100)}%"></i>${d > 0.005 ? `<i class="up" style="left:${Math.round(a * 100)}%;width:${Math.round(d * 100)}%"></i>` : d < -0.005 ? `<i class="dn" style="left:${Math.round(b * 100)}%;width:${Math.round(-d * 100)}%"></i>` : ''}</i></div>`;
  };
  const t = ttk(W);
  const nums = [['Damage', W.pellets ? `${W.damage}×${W.pellets}` : Math.round(W.damage)], ['Headshot', `×${W.headMul}`], [W.burst ? 'Burst' : 'Rounds/min', W.burst ? `${W.burst} shots` : Math.round(60 / W.interval)], ['Magazine', W.mag], ['Reload', W.reload ? `${(W.shells ? W.reload * W.mag : W.reload).toFixed(1)}s` : '—'], ['Time to kill', t !== null ? `${Math.round(t * 1000)}ms` : '—']];
  return topHtml(w, lo, slot, CLASS_ONE[GUN_CLASS[w]], B.name) + `
    <div class="ad-mid"><div class="ad-prev" id="ar-prev-slot"><span class="ad-drag">Drag to turn</span></div>
      <div class="ad-stats"><div class="ar-stats">${bar('Damage', 'damage')}${bar('Fire rate', 'rate')}${bar('Range', 'range')}${bar('Control', 'control')}${bar('Aim speed', 'aim')}${bar('Mobility', 'mobility')}</div>
        ${numsHtml(nums)}
        <div class="ad-mast"><small>${kills} kill${kills === 1 ? '' : 's'} with this gun, ${ms.got} of ${ms.total} parts unlocked</small>${ms.next ? `<i class="pc-bar"><i style="width:${Math.round(Math.min(1, kills / ms.next.kills) * 100)}%"></i></i><small>Next: ${esc(ms.next.name)} at ${ms.next.kills} kills</small>` : '<small>Everything unlocked</small>'}</div></div></div>
    <div id="at-box">${attHtml(w)}</div>`;
}

// the attachment picker: seven slots, and the parts for the one you are looking at
function attHtml(w) {
  const att = profile.attachments(w), all = attachmentsFor(w), n = Object.keys(att).length, open = profile.gunUnlocked(w), kills = profile.gunKills(w), slots = SLOTS.filter(S => all.some(a => a.slot === S.id));
  if (!slots.some(S => S.id === slotSel)) slotSel = slots[0].id;
  const card = (a) => {
    const got = profile.attUnlocked(w, a.id), on = att[a.slot] === a.id;
    return `<button type="button" class="att${on ? ' on' : ''}${got ? '' : ' locked'}${peek === a.id ? ' peek' : ''}" data-part="${a.id}"${open ? '' : ' disabled'}><img class="at-pic" data-pic="${a.id}" alt=""><b>${esc(a.name)}</b><small>${esc(a.kind)}</small>
      <span class="pro">${a.pros.map(esc).join('<br>')}</span><span class="con">${a.cons.map(esc).join('<br>')}</span>${got ? on ? '<span class="eqtag">Fitted</span>' : '' : `<span class="lockline">${ICONS.lock}${Math.min(kills, a.kills)} / ${a.kills} kills</span>`}</button>`;
  };
  return `<div class="at-head"><h3>Attachments</h3><span class="at-n${full ? ' full' : ''}">${full ? 'Five parts at most. Take one off first.' : `<b>${n}</b> of ${MAX_FITTED} fitted`}</span>${n ? '<button type="button" class="att-clear" data-clear="1">Remove all</button>' : ''}</div>
    <div class="at-slots">${slots.map(S => { const on = att[S.id] && attOf(w, att[S.id]), l = all.filter(a => a.slot === S.id); return `<button type="button" class="at-slot${S.id === slotSel ? ' on' : ''}${on ? ' set' : ''}" data-atslot="${S.id}"><small>${S.name}</small><b>${on ? esc(on.name) : 'Empty'}</b><i>${l.filter(a => profile.attUnlocked(w, a.id)).length}/${l.length}</i></button>`; }).join('')}</div>
    <div class="at-list">${all.filter(a => a.slot === slotSel).map(card).join('')}</div>
    <p class="hint">Kills with this gun unlock its parts. Pick a part to fit it or take it off. You can try on locked ones here too.</p>`;
}
function repaintAtt() { const b = document.getElementById('at-box'); if (b) { b.innerHTML = attHtml(sel); pictures(); } refit(); }
function pictures() { if (prev) document.querySelectorAll('#at-box [data-pic]').forEach(i => { i.src = prev.picture(sel, i.dataset.pic); }); }
// what the 3D gun wears: your build, plus a locked part you are trying on
function refit() { if (!prev || !sel) return; const a = MELEE[sel] ? null : profile.attachments(sel); if (a && peek) { const s = attOf(sel, peek).slot; a[s] = peek; const k = Object.keys(a); if (k.length > MAX_FITTED) delete a[k.find(x => x !== s)]; } prev.show(sel, a, MELEE[sel] ? null : slotSel); }

// mount the 3D preview into the freshly rendered page
export function mountArmory() {
  const slot = document.getElementById('ar-prev-slot'); if (!slot) { stopArmory(); return; }
  if (!prev) { prev = new GunPreview(); applyFinish(finishById(profile.finish)); }
  slot.appendChild(prev.canvas); pictures(); refit();
}
export function stopArmory() { if (prev) { prev.dispose(); prev = null; } peek = null; full = false; }

export function wireArmory(root, rerender) {
  root.addEventListener('click', (e) => {
    if (!ctx || !root.querySelector('.ar-wrap2')) return;
    const s = e.target.closest('[data-arm-sel]');
    if (s) { sel = s.dataset.armSel; peek = null; full = false; profile.markSeen(['gun:' + sel]); rerender(); return; }
    const b = e.target.closest('[data-arm-equip]');
    if (b) { ctx.setLoadout({ [b.dataset.slot]: b.dataset.armEquip }); rerender(); return; }
    const t = e.target.closest('[data-atslot]');
    if (t) { slotSel = t.dataset.atslot; peek = null; full = false; repaintAtt(); return; }
    if (e.target.closest('[data-clear]')) { peek = null; full = false; for (const k in profile.attachments(sel)) profile.setAttachment(sel, k, null); return; }
    const p = e.target.closest('[data-part]');
    if (p && !p.disabled) {
      const id = p.dataset.part, a = attOf(sel, id); if (!a) return; full = false;
      if (!profile.attUnlocked(sel, id)) { peek = peek === id ? null : id; repaintAtt(); return; }
      peek = null; const cur = profile.attachments(sel)[a.slot];   // click a fitted part again to take it off
      if (!profile.setAttachment(sel, a.slot, cur === id ? null : id)) { full = true; repaintAtt(); }   // otherwise the page re-renders by itself (profile.onChange)
    }
  });
}

const pics = new Map();
// the visible parts only: a laser beam would throw the framing off
function bounds(g) {
  const bx = new THREE.Box3(), tmp = new THREE.Box3(); g.updateMatrixWorld(true);
  g.traverse(o => { if (!o.isMesh || o.userData.beam) return; for (let q = o; q; q = q.parent) if (!q.visible) return; o.geometry.computeBoundingBox(); tmp.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); bx.union(tmp); }); return bx;
}
class GunPreview {
  constructor() {
    this.canvas = document.createElement('canvas'); this.canvas.className = 'ar-canvas';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(30, 2, 0.05, 20);
    this.cam.position.set(0, 0.25, 2.6); this.cam.lookAt(0, 0, 0);
    this.pivot = new THREE.Group(); this.scene.add(this.pivot);
    this.yaw = 0; this.drag = null; this.t = performance.now();
    this.canvas.addEventListener('pointerdown', (e) => { this.drag = e.clientX; this.canvas.setPointerCapture(e.pointerId); });
    this.canvas.addEventListener('pointermove', (e) => { if (this.drag !== null) { this.yaw += (e.clientX - this.drag) * 0.012; this.drag = e.clientX; } });
    this.canvas.addEventListener('pointerup', () => { this.drag = null; });
    const loop = () => { if (!this.renderer) return; this.raf = requestAnimationFrame(loop); this.frame(); };
    loop();
  }
  // slot: which part of the gun to look at (it slides towards the middle and comes a little closer)
  show(id, att, slot = null) {
    const color = ctx.getColor(), key = id + ':' + color + ':' + (att ? fitKey(id, att) : '');
    if (this.key !== key) {
      const fresh = this.id !== id; this.key = key; this.id = id; this._free(this.gun); this.gun = gunModel(id, att, color);
      const bx = bounds(this.gun.g), c = bx.getCenter(new THREE.Vector3()), sz = bx.getSize(new THREE.Vector3());
      this.box = { c, sz }; this.gun.g.position.set(0, 0, 0);
      const k = (MELEE[id] ? 2.3 : 1.95) / Math.max(sz.z, sz.y * 2.3, 0.3); this.wrap = new THREE.Group(); this.wrap.add(this.gun.g); this.pivot.clear(); this.pivot.add(this.wrap);
      this.k1 = k; if (fresh) { this.k = k * 0.94; this.mid = c.clone(); this.yaw = 0; }
    }
    const { c, sz } = this.box, z0 = c.z - sz.z / 2, f = { muzzle: 0.06, barrel: 0.2, sight: 0.52, grip: 0.36, mag: 0.55, stock: 0.9, core: 0.55 }[slot];
    this.to = f === undefined ? c.clone() : new THREE.Vector3(c.x, c.y + (slot === 'sight' ? 0.18 : slot === 'mag' ? -0.18 : 0) * sz.y, z0 + sz.z * (0.5 + (f - 0.5) * 0.26)); this.kTo = this.k1 * (f === undefined ? 1 : 1.05);
  }
  _free(m) { if (m) m.g.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); }
  // a small picture of one attachment, drawn from its real model
  picture(gun, id) {
    const key = `${gun}:${id}:${ctx.getColor()}:${profile.finish}`; if (pics.has(key)) return pics.get(key);
    const W = 168, H = 104, r = this.renderer, g = partModel(gun, id, ctx.getColor()), sc = new THREE.Scene(); sc.add(g);
    const bx = bounds(g), c = bx.getCenter(new THREE.Vector3()), slot = attOf(gun, id).slot, d = new THREE.Vector3(...({ sight: [-0.75, 0.32, 1], muzzle: [-1, 0.32, -0.75], barrel: [-1, 0.3, -0.4] }[slot] || [-1, 0.26, -0.5])).normalize();
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 20); cam.position.copy(c).addScaledVector(d, 5); cam.lookAt(c); cam.updateMatrixWorld();
    const v = new THREE.Vector3(), b2 = new THREE.Box2(); for (const x of [bx.min.x, bx.max.x]) for (const y of [bx.min.y, bx.max.y]) for (const z of [bx.min.z, bx.max.z]) { v.set(x, y, z).applyMatrix4(cam.matrixWorldInverse); b2.expandByPoint(v); }
    const mx = (b2.min.x + b2.max.x) / 2, my = (b2.min.y + b2.max.y) / 2, half = Math.max((b2.max.x - b2.min.x) / 2, (b2.max.y - b2.min.y) / 2 * W / H, 0.03) * 1.14;
    cam.left = mx - half; cam.right = mx + half; cam.top = my + half * H / W; cam.bottom = my - half * H / W; cam.updateProjectionMatrix();
    const rt = this.rt || (this.rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 })), px = new Uint8Array(W * H * 4);
    VML.uProbe.value.set(1, 1, 0, 1); VML.uNRot.value.identity(); VML.uFlash.value.set(0, 0, 0);
    r.setRenderTarget(rt); r.setClearColor(0, 0); r.clear(); r.render(sc, cam); r.readRenderTargetPixels(rt, 0, 0, W, H, px); r.setRenderTarget(null); this._free({ g });
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x2 = cv.getContext('2d'), im = x2.createImageData(W, H); for (let y = 0; y < H; y++) im.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4); x2.putImageData(im, 0, 0);
    const u = cv.toDataURL('image/png'); pics.set(key, u); return u;
  }
  frame() {
    const now = performance.now(), dt = Math.min(0.05, (now - this.t) / 1000); this.t = now;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const pr = this.renderer.getPixelRatio();
    if (w && h && (this.canvas.width !== Math.floor(w * pr) || this.canvas.height !== Math.floor(h * pr))) { this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    if (this.drag === null) this.yaw += dt * 0.35;
    if (this.wrap) { const q = 1 - Math.exp(-dt * 8); this.k += (this.kTo - this.k) * q; this.mid.lerp(this.to, q); this.wrap.scale.setScalar(this.k * Math.min(1, this.cam.aspect * 0.61));   // narrow frames (phones) pull back until it all fits
      this.gun.g.position.copy(this.mid).negate(); }
    // side-on view that slowly turns; barrel points left at yaw 0
    this.pivot.rotation.set(0.12 + Math.sin(now / 1400) * 0.03, Math.PI / 2 + Math.sin(this.yaw) * 0.75, 0);
    VML.uProbe.value.set(1, 1, 0, 1); VML.uNRot.value.identity(); VML.uFlash.value.set(0, 0, 0);
    this.renderer.render(this.scene, this.cam);
  }
  dispose() {
    cancelAnimationFrame(this.raf); if (this.rt) this.rt.dispose(); this._free(this.gun);
    if (this.renderer) { this.renderer.dispose(); this.renderer.forceContextLoss && this.renderer.forceContextLoss(); this.renderer = null; }
    if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
  }
}
