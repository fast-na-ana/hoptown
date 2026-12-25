// ARMORY page: every gun by class, a live 3D preview, real stats, and per-gun attachments that
// unlock with kills. Equip a primary + sidearm for the loadout modes.
import * as THREE from 'three';
import { EXPOSURE } from './gfx.js';
import { WEAPONS, PRIMARIES, SECONDARIES, GUN_CLASS } from './config.js';
import { ICONS } from './hud.js';
import { profile } from './profile.js';
import { GUN_UNLOCKS } from './cosmetics.js';
import { SLOTS, attachmentsFor, effectiveWeapon, gunMastery, ATT_BY_ID } from './attachments.js';
import { gunModel } from './viewmodel.js';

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
    mobility: Math.max(0.03, Math.min(1, ((W.speedMul || 1) - 0.85) / 0.25)),
  };
}
function ttk(W) {   // body-shot time to kill at close range
  const per = (W.damage || 0) * (W.pellets ? W.pellets * 0.8 : 1);
  if (!per) return null;
  const shots = Math.ceil(100 / per);
  if (W.burst) { const bursts = Math.floor((shots - 1) / W.burst); return bursts * (W.interval * (W.burst - 1) + W.interval + W.burstDelay) + ((shots - 1) % W.burst) * W.interval; }
  return (shots - 1) * W.interval;
}

let sel = null;        // gun shown in the detail panel
let prev = null;       // GunPreview

export function renderArmory(ctx) {
  const lo = ctx.getLoadout();
  if (!sel || !WEAPONS[sel]) sel = lo.primary;
  const slotOf = (w) => PRIMARIES.includes(w) ? 'primary' : 'secondary';
  const row = (w) => {
    const W = WEAPONS[w], ok = profile.gunUnlocked(w), on = lo[slotOf(w)] === w, ms = gunMastery(w, profile.gunKills(w));
    return `<button type="button" class="ar-row${w === sel ? ' sel' : ''}${ok ? '' : ' locked'}" data-arm-sel="${w}">${ICONS[w] || ''}<b>${esc(W.name)}</b>
      ${!ok ? `<span class="lockline">${ICONS.lock}Lv ${GUN_UNLOCKS[w]}</span>` : on ? '<span class="eqtag">Equipped</span>' : `<span class="ms" title="Attachments unlocked">${ms.got}/${ms.total}</span>`}
      ${GUN_UNLOCKS[w] && ok && profile.isNew('gun:' + w) ? '<span class="newtag">New</span>' : ''}</button>`;
  };
  const list = (guns) => CLASS_ORDER.map(c => { const g = guns.filter(w => GUN_CLASS[w] === c); return g.length ? `<div class="ar-cls">${CLASS_NAME[c]}</div>${g.map(row).join('')}` : ''; }).join('');
  return `<div class="ar-wrap2">
    <div class="ar-list"><h3>Primary</h3>${list(PRIMARIES)}<h3>Sidearm</h3>${list(SECONDARIES)}</div>
    <div class="ar-detail">${detailHtml(sel, lo)}</div></div>
    <p class="hint ar-hint">You can also swap guns in a match with the loadout key. Plant &amp; Defuse uses its buy menu and Gun Game hands out the guns, but attachments work in every mode.</p>`;
}

function detailHtml(w, lo) {
  const B = WEAPONS[w], ok = profile.gunUnlocked(w), slot = PRIMARIES.includes(w) ? 'primary' : 'secondary';
  const att = profile.attachments(w), W = effectiveWeapon(w, att);
  const st0 = gunStats(B), st = gunStats(W);
  const kills = profile.gunKills(w), ms = gunMastery(w, kills);
  const bar = (k, key) => {
    const a = st0[key], b = st[key], d = b - a;
    return `<div class="st"><small>${k}</small><i><i style="width:${Math.round(Math.min(a, b) * 100)}%"></i>${d > 0.005 ? `<i class="up" style="left:${Math.round(a * 100)}%;width:${Math.round(d * 100)}%"></i>` : d < -0.005 ? `<i class="dn" style="left:${Math.round(b * 100)}%;width:${Math.round(-d * 100)}%"></i>` : ''}</i></div>`;
  };
  const rpm = Math.round(W.burst ? 60 / W.interval : 60 / W.interval);
  const t = ttk(W);
  const nums = [['Damage', W.pellets ? `${W.damage}×${W.pellets}` : W.damage], ['Headshot', `×${W.headMul}`], [W.burst ? 'Burst' : 'Rounds/min', W.burst ? `${W.burst} shots` : rpm], ['Magazine', W.mag], ['Reload', W.reload ? `${(W.shells ? W.reload * W.mag : W.reload).toFixed(1)}s` : '—'], ['Time to kill', t !== null ? `${Math.round(t * 1000)}ms` : '—']];
  const slots = SLOTS.map(S => {
    const opts = attachmentsFor(w).filter(a => a.slot === S.id);
    if (!opts.length) return '';
    const chip = (a) => {
      const got = kills >= a.kills, on = att[S.id] === a.id;
      return `<button type="button" class="att${on ? ' on' : ''}${got ? '' : ' locked'}" ${got && ok ? `data-att="${a.id}" data-gun="${w}" data-slot="${S.id}"` : 'disabled'} title="${esc([...a.pros.map(x => '+ ' + x), ...a.cons.map(x => '− ' + x)].join('\n'))}">
        <b>${esc(a.name)}</b><span class="pro">${esc(a.pros.join(' · '))}</span><span class="con">${esc(a.cons.join(' · '))}</span>${got ? '' : `<span class="lockline">${ICONS.lock}${Math.min(kills, a.kills)} / ${a.kills} kills</span>`}</button>`;
    };
    return `<div class="att-slot"><div class="att-h">${S.name}${att[S.id] ? ` <button type="button" class="att-clear" data-att="" data-gun="${w}" data-slot="${S.id}">Remove</button>` : ''}</div><div class="att-row">${opts.map(chip).join('')}</div></div>`;
  }).join('');
  const equipped = lo[slot] === w;
  return `<div class="ad-top"><div><small>${CLASS_ONE[GUN_CLASS[w]]}</small><h2>${esc(B.name)}</h2><p>${esc(GUN_DESC[w] || '')}</p></div>
      <div class="ad-eq">${!ok ? `<span class="lockline big">${ICONS.lock}Unlocks at level ${GUN_UNLOCKS[w]}</span>` : equipped ? '<span class="eqtag big">Equipped</span>' : `<button type="button" class="btn go" data-arm-equip="${w}" data-slot="${slot}">Equip as ${slot === 'primary' ? 'primary' : 'sidearm'}</button>`}</div></div>
    <div class="ad-mid"><div class="ad-prev" id="ar-prev-slot"><span class="ad-drag">Drag to turn</span></div>
      <div class="ad-stats"><div class="ar-stats">${bar('Damage', 'damage')}${bar('Fire rate', 'rate')}${bar('Range', 'range')}${bar('Control', 'control')}${bar('Mobility', 'mobility')}</div>
        <div class="ad-nums">${nums.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('')}</div>
        <div class="ad-mast"><small>Mastery: ${kills} kill${kills === 1 ? '' : 's'}</small><span class="ms-pips">${Array.from({ length: ms.total }, (_, i) => `<i class="${i < ms.got ? 'on' : ''}"></i>`).join('')}</span>${ms.next ? `<i class="pc-bar"><i style="width:${Math.round(kills / ms.next.kills * 100)}%"></i></i><small>Next: ${esc(ms.next.name)} at ${ms.next.kills} kills</small>` : '<small>All attachments unlocked</small>'}</div></div></div>
    <h3>Attachments <small>Get kills with this gun to unlock them. One per slot.</small></h3><div class="att-grid">${slots}</div>`;
}

// mount the 3D preview into the freshly rendered page
export function mountArmory() {
  const slot = document.getElementById('ar-prev-slot'); if (!slot) { stopArmory(); return; }
  if (!prev) prev = new GunPreview();
  slot.appendChild(prev.canvas);
  prev.show(sel, profile.attachments(sel));
}
export function stopArmory() { if (prev) { prev.dispose(); prev = null; } }

export function wireArmory(root, rerender, ctx) {
  root.addEventListener('click', (e) => {
    const s = e.target.closest('[data-arm-sel]');
    if (s) { sel = s.dataset.armSel; profile.markSeen(['gun:' + sel]); rerender(); return; }
    const b = e.target.closest('[data-arm-equip]');
    if (b) { ctx.setLoadout({ [b.dataset.slot]: b.dataset.armEquip }); rerender(); return; }
    const a = e.target.closest('[data-att]');
    if (a && a.dataset.gun) {
      const cur = profile.attachments(a.dataset.gun)[a.dataset.slot];
      const id = a.dataset.att && cur !== a.dataset.att ? a.dataset.att : null;   // click again to remove
      if (id && !ATT_BY_ID[id]) return;
      profile.setAttachment(a.dataset.gun, a.dataset.slot, id);   // triggers a re-render via onChange
    }
  });
}

class GunPreview {
  constructor() {
    this.canvas = document.createElement('canvas'); this.canvas.className = 'ar-canvas';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.toneMapping = THREE.CustomToneMapping; this.renderer.toneMappingExposure = EXPOSURE;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#5a5a50', 1.7));
    const d = new THREE.DirectionalLight('#fff4e0', 2.6); d.position.set(1.5, 3, 2.5); this.scene.add(d);
    const r = new THREE.DirectionalLight('#9fd0ff', 1.4); r.position.set(-2.5, 1, -2); this.scene.add(r);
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
  show(id, att) {
    if (this.id !== id) {
      if (this.gun) this.pivot.remove(this.gun.g);
      this.gun = gunModel(id); this.id = id;
      // centre and scale the gun to the frame
      // bounds of the visible parts only (hidden attachments, like the laser beam, would skew it)
      const bx = new THREE.Box3(), tmp = new THREE.Box3();
      this.gun.g.updateMatrixWorld(true);
      this.gun.g.traverse(o => { if (!o.isMesh) return; for (let q = o; q; q = q.parent) if (!q.visible) return; o.geometry.computeBoundingBox(); tmp.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); bx.union(tmp); });
      const c = bx.getCenter(new THREE.Vector3()), sz = bx.getSize(new THREE.Vector3());
      this.gun.g.position.sub(c);
      const k = 1.55 / Math.max(sz.z, sz.y * 2.2, 0.3);
      this.wrap = new THREE.Group(); this.wrap.add(this.gun.g); this.wrap.scale.setScalar(k);
      this.pivot.clear(); this.pivot.add(this.wrap);
      this.yaw = 0;
    }
    this.gun.setAtt(att);
  }
  frame() {
    const now = performance.now(), dt = Math.min(0.05, (now - this.t) / 1000); this.t = now;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const pr = this.renderer.getPixelRatio();
    if (w && h && (this.canvas.width !== Math.floor(w * pr) || this.canvas.height !== Math.floor(h * pr))) { this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    if (this.drag === null) this.yaw += dt * 0.35;
    // side-on view that slowly turns; barrel points left at yaw 0
    this.pivot.rotation.set(0.12 + Math.sin(now / 1400) * 0.03, Math.PI / 2 + Math.sin(this.yaw) * 0.75, 0);
    this.renderer.render(this.scene, this.cam);
  }
  dispose() {
    cancelAnimationFrame(this.raf);
    if (this.renderer) { this.renderer.dispose(); this.renderer.forceContextLoss && this.renderer.forceContextLoss(); this.renderer = null; }
    if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
  }
}
