// First-person weapons: spring-driven recoil, sway, bob, reloads, inspects, knife and throws.
// The models themselves are built in guns.js; this file only moves them.
import * as THREE from 'three';
import { WEAPONS } from './config.js';
import { firstPersonSet, shellGeo, shellMat, VML } from './guns.js';
import { flashSprites } from './pixart.js';

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const easeOut = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);   // same smoothing at any frame rate

// ------------------------------------------------------------------ spring
class Spring {
  constructor(k = 160, damp = 0.62) { this.k = k; this.c = 2 * Math.sqrt(k) * damp; this.x = new THREE.Vector3(); this.v = new THREE.Vector3(); }
  kick(x, y, z) { this.v.x += x; this.v.y += y; this.v.z += z; }
  update(dt) {
    const steps = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.v.x += (-this.k * this.x.x - this.c * this.v.x) * h;
      this.v.y += (-this.k * this.x.y - this.c * this.v.y) * h;
      this.v.z += (-this.k * this.x.z - this.c * this.v.z) * h;
      this.x.addScaledVector(this.v, h);
    }
  }
}

export class ViewModel {
  constructor(accent = '#3ec1ff') {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
    this.holder = new THREE.Group(); this.scene.add(this.holder);
    const set = firstPersonSet(accent);
    this.models = set.models; this.rig = set.rig;
    for (const k in this.models) {
      const m = this.models[k];
      if (m.mag) m.magScale = m.mag.scale.clone();
      m.g.visible = false; m.g.scale.setScalar(m.scale); this.holder.add(m.g);
      if (m.mag) m.magHome = m.mag.position.clone();
      if (m.left) m.leftHome = m.left.position.clone();
      if (m.slide) m.slideHome = m.slide.position.clone();
      if (m.charge) m.chargeHome = m.charge.position.clone();
      if (m.bolt) m.boltHome = m.bolt.position.clone();
      if (m.pump) m.pumpHome = m.pump.position.clone();
      if (m.knife) m.knifeRot = m.knife.rotation.clone();
    }
    this.current = 'rifle'; this.models.rifle.g.visible = true;
    this.rig.g.scale.setScalar(0.72); this.scene.add(this.rig.g);
    this.throwT = -1; this.throwDur = 0.36; this.throwRelease = 0.28;
    this.posSpring = new Spring(170, 0.6); this.rotSpring = new Spring(140, 0.55);
    this.moveSpring = new Spring(60, 0.7);
    this.swayX = 0; this.swayY = 0; this.bob = 0; this.bobAmt = 0; this.ads = 0;
    this.action = null; this.actionT = 0; this.actionDur = 0;
    this.slideKick = 0; this.time = 0; this.prevVy = 0;
    // muzzle flash: a few pixel-art frames, picked and turned at random
    this.flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashSprites()[0], depthWrite: false, depthTest: false, transparent: true, toneMapped: false }));
    this.flashSprite.visible = false; this.flashSprite.renderOrder = 5; this.scene.add(this.flashSprite);
    this.flashT = 0; this.flashSize = 0.16;
    this.shells = [];
    this.brass = shellGeo(false); this.redShell = shellGeo(true);
    for (let i = 0; i < 20; i++) { const m = new THREE.Mesh(this.brass, shellMat()); m.visible = false; this.scene.add(m); this.shells.push({ m, v: new THREE.Vector3(), t: 0, spin: 0 }); }
    this.shellIdx = 0;
  }

  get busy() { return this.action === 'slash' || this.action === 'quick'; }

  _show(id) { for (const k in this.models) this.models[k].g.visible = k === id; }

  setWeapon(id, instant = false) {
    if (id === this.current && !instant) return;
    this.current = id; this._show(id);
    this._resetParts();
    if (!instant) this._start('equip', id === 'knife' ? 0.22 : 0.32); else this.action = null;
  }

  _resetParts() {
    for (const k in this.models) {
      const m = this.models[k];
      if (m.mag) { m.mag.position.copy(m.magHome); m.mag.visible = true; }
      if (m.left) { m.left.position.copy(m.leftHome); m.left.visible = true; }
      if (m.slide) m.slide.position.copy(m.slideHome);
      if (m.charge) m.charge.position.copy(m.chargeHome);
      if (m.bolt) { m.bolt.position.copy(m.boltHome); m.bolt.rotation.set(0, 0, 0); }
      if (m.pump) m.pump.position.copy(m.pumpHome);
      if (m.hshell) m.hshell.visible = false;
      if (m.knife) m.knife.rotation.copy(m.knifeRot);
    }
  }

  _start(action, dur) { this.action = action; this.actionT = 0; this.actionDur = dur; }

  fire(weapon, W = null) {
    if (this.action === 'inspect') { this.action = null; this._resetParts(); }
    // [up kick, back kick, pitch kick, flash time, flash size]
    const K = { pistol: [0.25, 0.9, 6, 0.045, 0.11], hcannon: [0.55, 1.5, 13, 0.06, 0.2], sniper: [0.4, 1.6, 9, 0.06, 0.11], shotgun: [0.5, 2.0, 11, 0.07, 0.2], smg: [0.08, 0.5, 1.8, 0.04, 0.12], rifle: [0.12, 0.7, 2.6, 0.045, 0.16],
      burst: [0.1, 0.65, 2.4, 0.04, 0.15], dmr: [0.3, 1.2, 7, 0.055, 0.17], lmg: [0.1, 0.6, 2.2, 0.045, 0.17], autosg: [0.3, 1.4, 7, 0.06, 0.19], brute: [0.18, 0.95, 3.6, 0.05, 0.18], mpistol: [0.07, 0.45, 1.6, 0.035, 0.1] }[weapon] || [0.12, 0.7, 2.6, 0.045, 0.14];
    const rk = W && W.recoilPitch && WEAPONS[weapon] ? Math.min(1.3, W.recoilPitch / WEAPONS[weapon].recoilPitch) : 1;
    const adsK = (1 - this.ads * 0.55) * rk;
    this.posSpring.kick((Math.random() - 0.5) * 0.06 * adsK, K[0] * adsK, K[1] * adsK);
    this.rotSpring.kick(K[2] * adsK, (Math.random() - 0.5) * 1.2 * adsK, (Math.random() - 0.5) * (weapon === 'hcannon' ? 4 : 1.6) * adsK);
    const fm = W ? (W.flashMul ?? 1) : 1;
    this.flashT = fm > 0 ? K[3] : 0; this.flashSize = K[4] * 1.9 * Math.sqrt(fm); this._newFlash = true;
    const m = this.models[weapon];
    if (m && m.slide) this.slideKick = 0.06;
    if (weapon === 'autosg') this._ejectShell(true);
    else if (weapon !== 'sniper' && weapon !== 'shotgun') this._ejectShell();
  }
  // show the equipped attachments on a gun model
  setAttachments(id, att) {
    const m = this.models[id]; if (!m || !m.attParts) return;
    const a = att || {};
    for (const k in m.attParts) m.attParts[k].visible = a.muzzle === k || a.grip === k;
    const dev = m.attParts[a.muzzle];
    m.muzzle.position.copy(m.muzzleHome); if (dev && dev.visible) m.muzzle.position.z -= dev.userData.len;
    if (m.mag) { m.mag.scale.copy(m.magScale); if (a.mag === 'ext') m.mag.scale.y *= 1.32; }
  }
  pump(dur) { if (this.current === 'shotgun') this._start('pump', dur); }
  inspect() {
    if (this.action || this.ads > 0.2) return;
    this._start('inspect', this.current === 'knife' ? 1.6 : 2.3);
  }

  _ejectShell(red = false) {
    const m = this.models[this.current];
    if (!m.eject) return;
    const s = this.shells[this.shellIdx]; this.shellIdx = (this.shellIdx + 1) % this.shells.length;
    s.m.geometry = red ? this.redShell : this.brass;
    s.m.scale.setScalar(red ? 1.9 : this.current === 'hcannon' ? 1.3 : 0.95);
    this.holder.updateMatrixWorld(true);
    m.eject.getWorldPosition(s.m.position);
    s.v.set(0.9 + Math.random() * 0.5, 0.9 + Math.random() * 0.5, 0.2 + Math.random() * 0.2);
    s.t = 0.6; s.spin = 20 + Math.random() * 15; s.m.visible = true;
  }

  startReload(dur, shells = 0, W = null) { if (this.current !== 'knife') { this.reloadShells = shells; this.reloadW = W; this._start('reload', dur); } }
  bolt(dur) { if (this.current === 'sniper') this._start('bolt', dur); }
  cancelReload() { if (this.action === 'reload' || this.action === 'inspect') { this.action = null; this._resetParts(); } }
  slash() { this._start('slash', 0.42); }
  // Off-hand flick; purely visual and runs alongside whatever the gun is doing.
  throwItem(kind = 'nade') {
    const blink = kind === 'blink';
    this.throwT = 0; this.throwDur = blink ? 0.3 : 0.36; this.throwRelease = blink ? 0.27 : 0.28;
    this.rig.nade.visible = !blink; this.rig.disc.visible = blink; this.rig.g.visible = true;
  }
  quickKnife() { this._show('knife'); this._start('quick', 0.5); }

  update(dt, { ads, speed, onGround, mouseDX, mouseDY, sliding, vy = 0 }) {
    dt = Math.max(0, dt);
    this.time += dt;
    const id = this.action === 'quick' ? 'knife' : this.current;
    const m = this.models[id];
    const canAds = id !== 'knife' && this.action !== 'reload';
    if (ads && this.action === 'inspect') { this.action = null; this._resetParts(); }
    this.ads += (((ads && canAds) ? 1 : 0) - this.ads) * damp(16, dt);
    const A = this.ads;
    this.posSpring.update(dt); this.rotSpring.update(dt);

    const tx = Math.max(-0.035, Math.min(0.035, -mouseDX * 0.00045));
    const ty = Math.max(-0.035, Math.min(0.035, mouseDY * 0.00045));
    this.swayX += (tx - this.swayX) * damp(9, dt);
    this.swayY += (ty - this.swayY) * damp(9, dt);
    const dvy = vy - this.prevVy; this.prevVy = vy;
    if (Math.abs(dvy) < 30) this.moveSpring.kick(0, -dvy * 0.004, 0);
    this.moveSpring.update(dt);
    const moving = onGround && !sliding ? Math.min(1, speed / 7.6) : 0;
    this.bobAmt += (moving - this.bobAmt) * damp(8, dt);
    this.bob += dt * (4 + speed * 1.05);
    const bk = this.bobAmt * (1 - A * 0.88);

    const pos = new THREE.Vector3().lerpVectors(m.hip, m.ads, A);
    let rx = 0, ry = 0, rz = 0;
    const swayK = 1 - A * 0.75;
    pos.x += Math.sin(this.bob) * 0.011 * bk + this.swayX * swayK;
    pos.y += -Math.abs(Math.cos(this.bob)) * 0.009 * bk + this.swayY * swayK + this.moveSpring.x.y;
    rz += Math.sin(this.bob) * 0.025 * bk;
    pos.y += Math.sin(this.time * 1.7) * 0.0025 * (1 - A);
    rx += Math.sin(this.time * 1.3) * 0.004 * (1 - A);
    pos.x += this.posSpring.x.x * 0.02; pos.y += this.posSpring.x.y * 0.02; pos.z += this.posSpring.x.z * 0.05;
    rx += this.rotSpring.x.x * 0.02; ry += this.rotSpring.x.y * 0.02; rz += this.rotSpring.x.z * 0.02;
    if (sliding) { pos.x -= 0.03 * (1 - A); pos.y -= 0.02; rz += 0.22 * (1 - A); }
    if (!onGround) pos.y -= 0.01;

    if (this.action) {
      this.actionT += dt;
      const t = this.actionT, D = this.actionDur, k = t / D;
      if (this.action === 'equip') {
        const e = easeOut(k);
        pos.y -= (1 - e) * 0.22; rx -= (1 - e) * 0.9; rz += (1 - e) * 0.3;
      } else if (this.action === 'reload') {
        this._reloadAnim(id, m, k, pos, (a, b, c) => { rx += a; ry += b; rz += c; });
      } else if (this.action === 'bolt' && m.bolt) {
        const up = smooth(0.12, 0.3, k) * (1 - smooth(0.78, 0.94, k));
        const back = smooth(0.3, 0.5, k) * (1 - smooth(0.56, 0.76, k));
        m.bolt.rotation.z = up * 1.15;
        m.bolt.position.z = m.boltHome.z + back * 0.09;
        rz += up * 0.12; rx += back * 0.04; pos.y -= up * 0.012;
        if (k > 0.5 && !this._shellOut) { this._shellOut = true; this._ejectShell(); }
        if (k < 0.5) this._shellOut = false;
      } else if (this.action === 'pump' && m.pump) {
        const back = smooth(0.08, 0.42, k) * (1 - smooth(0.5, 0.88, k));
        m.pump.position.z = m.pumpHome.z + back * 0.11;
        rx += back * 0.05; rz -= back * 0.06; pos.y -= back * 0.01;
        if (k > 0.4 && !this._shellOut) { this._shellOut = true; this._ejectShell(true); }
        if (k < 0.4) this._shellOut = false;
      } else if (this.action === 'inspect') {
        this._inspectAnim(id, m, k, pos, (a, b, c) => { rx += a; ry += b; rz += c; });
      } else if (this.action === 'slash' || this.action === 'quick') {
        const wind = smooth(0, 0.18, k), swing = smooth(0.18, 0.42, k), back = smooth(0.6, 1, k);
        const s = swing - back * swing;
        pos.x += wind * 0.06 - s * 0.2;
        pos.y += wind * 0.04 - s * 0.02;
        pos.z += -s * 0.08;
        ry += wind * 0.7 - s * 1.7;
        rz += -wind * 0.5 + s * 1.1;
        rx += wind * 0.2 - s * 0.3;
        if (this.action === 'quick') { const appear = smooth(0, 0.1, k) * (1 - smooth(0.85, 1, k)); pos.y -= (1 - appear) * 0.25; }
      }
      if (this.actionT >= D) {
        const was = this.action; this.action = null; this._resetParts();
        if (was === 'quick') { this._show(this.current); this._start('equip', 0.28); }
      }
    }
    if (this.throwT >= 0) {
      this.throwT += dt;
      const k = this.throwT / this.throwDur, R = this.rig;
      if (k >= 1) { this.throwT = -1; R.g.visible = false; if (m.left) m.left.visible = true; }
      else {
        const up = easeOut(k / 0.3);                 // hand rises into a cocked pose
        const flick = smooth(0.2, 0.42, k);          // snap forward, item leaves the hand mid-snap
        const out = smooth(0.45, 1, k);              // follow-through, drop out of view
        R.g.position.set(-0.27 + up * 0.07 + flick * 0.19 + out * 0.07, -0.44 + up * 0.36 + flick * 0.05 - out * 0.52, -0.25 - flick * 0.25 + out * 0.05);
        R.g.rotation.set(-0.75 * up * (1 - flick) + flick * 0.55 + out * 0.35, 0.45 - flick * 0.55, 0.3 - flick * 0.45);
        const held = k < this.throwRelease;
        R.nade.visible = held && this.throwDur > 0.32; R.disc.visible = held && this.throwDur <= 0.32;
        const dip = smooth(0, 0.14, k) * (1 - smooth(0.55, 1, k));
        pos.y -= dip * 0.07; pos.x += dip * 0.035; rz -= dip * 0.28; rx -= dip * 0.12;
        if (m.left) m.left.visible = dip < 0.25;
      }
    }
    if (m.slide && this.action !== 'reload') {
      this.slideKick = Math.max(0, this.slideKick - dt * 0.9);
      m.slide.position.z = m.slideHome.z + (this.slideKick > 0.03 ? 0.035 : this.slideKick * 1.1);
    }

    this.holder.position.copy(pos);
    this.holder.rotation.set(rx, ry, rz);

    if (this.flashT > 0 && m.eject) {
      this.flashT -= dt;
      this.holder.updateMatrixWorld(true);
      m.muzzle.getWorldPosition(this.flashSprite.position);
      if (this._newFlash) {   // one frame of art per shot: quarter turns only, so the pixels stay square to the screen
        this._newFlash = false; const F = flashSprites(), mt = this.flashSprite.material;
        mt.map = F[Math.floor(Math.random() * F.length)]; mt.rotation = Math.floor(Math.random() * 4) * Math.PI / 2;
        this.flashSprite.scale.setScalar(this.flashSize * (0.88 + Math.random() * 0.24));
      }
      this.flashSprite.visible = true;
      VML.uFlash.value.set(0.2, 0.14, 0.05);
    } else { this.flashSprite.visible = false; this.flashT = 0; VML.uFlash.value.set(0, 0, 0); }

    for (const s of this.shells) {
      if (s.t <= 0) continue;
      s.t -= dt; s.v.y -= 6 * dt;
      s.m.position.addScaledVector(s.v, dt);
      s.m.rotation.x += s.spin * dt; s.m.rotation.y += s.spin * 0.5 * dt;
      if (s.t <= 0) s.m.visible = false;
    }
  }

  // Magazine swap shared by rifle / SMG / pistols: drop, reach, insert, seat.
  _magSwap(m, k, t0, t1, t2, dropDist, handOut) {
    const drop = smooth(t0, t0 + 0.14, k), insert = smooth(t1, t2, k);
    const gone = k > t0 + 0.14 && k < t1;
    m.mag.visible = !gone;
    if (k < t1) m.mag.position.set(m.magHome.x, m.magHome.y - drop * dropDist, m.magHome.z + drop * 0.03);
    else m.mag.position.set(m.magHome.x, m.magHome.y - (1 - insert) * dropDist * 0.75, m.magHome.z + (1 - insert) * 0.03);
    const reach = smooth(t0 - 0.06, t0 + 0.1, k) * (1 - smooth(t1 - 0.08, t1 + 0.06, k));
    const guide = smooth(t1 - 0.06, t1 + 0.04, k) * (1 - smooth(t2, t2 + 0.1, k));
    m.left.position.set(m.leftHome.x - reach * handOut[0], m.leftHome.y - reach * handOut[1] - guide * 0.05, m.leftHome.z + reach * handOut[2] + guide * 0.2);
    return smooth(t2 - 0.02, t2 + 0.02, k) * (1 - smooth(t2 + 0.02, t2 + 0.08, k));   // seat bump
  }

  _reloadAnim(id, m, k, pos, rot) {
    const tilt = smooth(0, 0.12, k) * (1 - smooth(0.86, 1, k));
    const kind = m.anim || id;
    if (kind === 'rifle' || kind === 'smg') {
      const smg = kind === 'smg' || !!m.sideCharge;
      pos.y -= tilt * 0.035; pos.x -= tilt * 0.02; rot(tilt * 0.12, tilt * 0.18, tilt * (smg ? 0.6 : 0.45));
      const seat = this._magSwap(m, k, 0.14, 0.46, 0.64, m.magDrop || 0.42, [0.05, 0.35, 0.12]);
      pos.y += seat * 0.014; rot(seat * 0.04, 0, 0);
      // charge: rifle pulls the rear handle, SMG slaps the side handle
      const pull = smooth(0.72, 0.78, k) * (1 - smooth(0.78, 0.86, k));
      m.charge.position.z = m.chargeHome.z + pull * (smg ? 0.06 : 0.07);
      if (smg) m.left.position.x -= pull * 0.03;
      rot(pull * -0.06, pull * 0.05, pull * 0.1);
    } else if (kind === 'sniper') {
      pos.y -= tilt * 0.03; rot(tilt * 0.1, tilt * 0.12, tilt * 0.42);
      // bolt open first, then mag swap, then close the bolt
      const open = smooth(0.06, 0.14, k) * (1 - smooth(0.82, 0.92, k));
      const back = smooth(0.12, 0.2, k) * (1 - smooth(0.78, 0.84, k));
      m.bolt.rotation.z = open * 1.15; m.bolt.position.z = m.boltHome.z + back * 0.09;
      const seat = this._magSwap(m, k, 0.24, 0.5, 0.66, 0.35, [0, 0.3, 0.25]);
      pos.y += seat * 0.012;
      rot(back * 0.03, 0, open * 0.06);
    } else if (kind === 'pistol' || kind === 'hcannon') {
      const heavy = kind === 'hcannon';
      pos.y -= tilt * 0.02; rot(tilt * 0.25, tilt * 0.12, tilt * (heavy ? 0.5 : 0.35));
      // wrist flick to drop the mag
      const flick = smooth(0.08, 0.14, k) * (1 - smooth(0.14, 0.26, k));
      rot(0, 0, -flick * 0.3);
      const seat = this._magSwap(m, k, 0.12, 0.4, 0.66, m.magDrop || 0.3, [0.04, 0.25, 0.05]);
      pos.y += seat * 0.016; rot(seat * 0.06, 0, 0);
      const locked = smooth(0.05, 0.1, k) * (1 - smooth(0.8, 0.84, k));
      m.slide.position.z = m.slideHome.z + locked * (heavy ? 0.045 : 0.035);
      if (heavy) {   // left hand racks the big slide
        const rack = smooth(0.74, 0.8, k) * (1 - smooth(0.8, 0.88, k));
        m.left.position.set(m.leftHome.x + rack * 0.02, m.leftHome.y + rack * 0.1, m.leftHome.z + rack * 0.06);
        m.slide.position.z += rack * 0.02;
      }
      const snap = smooth(0.8, 0.84, k) * (1 - smooth(0.84, 0.95, k));
      rot(snap * -0.1, 0, 0);
    } else if (kind === 'shotgun') {
      // tilt to show the loading port, feed shells one by one, rack at the end
      const W = this.reloadW || WEAPONS.shotgun, D = this.actionDur, n = Math.max(1, this.reloadShells || 1);
      const t = k * D;
      const hold = smooth(0, W.reloadStart, t) * (1 - smooth(D - W.reloadEnd * 0.8, D, t));
      pos.y -= hold * 0.03; pos.x -= hold * 0.02; rot(hold * 0.2, hold * 0.25, hold * 0.65);
      const cycT = t - W.reloadStart, i = Math.floor(cycT / W.reload);
      if (cycT > 0 && i < n) {
        const c = (cycT - i * W.reload) / W.reload;
        const down = smooth(0, 0.35, c) * (1 - smooth(0.35, 0.7, c));
        const push = smooth(0.55, 0.85, c);
        m.hshell.visible = c > 0.25 && c < 0.88;
        m.left.position.set(m.leftHome.x + down * 0.02, m.leftHome.y - down * 0.18 - push * 0.02, m.leftHome.z + 0.2 * smooth(0, 0.3, c) * (1 - smooth(0.9, 1, c)) + push * 0.05);
        if (c > 0.82 && c < 0.9) pos.y += 0.006;
      } else {
        m.hshell.visible = false;
        m.left.position.copy(m.leftHome);
        if (cycT > 0 && t > D - W.reloadEnd) {   // rack
          const r = (t - (D - W.reloadEnd)) / W.reloadEnd;
          const back = smooth(0.1, 0.45, r) * (1 - smooth(0.5, 0.9, r));
          m.pump.position.z = m.pumpHome.z + back * 0.11;
        }
      }
    }
  }

  _inspectAnim(id, m, k, pos, rot) {
    const inn = smooth(0, 0.16, k), out = smooth(0.84, 1, k), h = inn * (1 - out);
    if (id === 'knife') {
      // flip the knife and catch it
      pos.x -= h * 0.08; pos.y += h * 0.04; pos.z -= h * 0.03;
      rot(h * 0.4, h * 0.6, -h * 0.5);
      const spin = smooth(0.25, 0.65, k);
      m.knife.rotation.set(m.knifeRot.x + spin * Math.PI * 2, m.knifeRot.y, m.knifeRot.z);
      pos.y += Math.sin(spin * Math.PI) * 0.05;
      return;
    }
    // bring the gun in, turn it to show the side, tilt up to admire the top, return
    const side = smooth(0.12, 0.38, k) * (1 - smooth(0.52, 0.7, k));
    const top = smooth(0.55, 0.72, k) * (1 - smooth(0.82, 0.98, k));
    pos.x -= h * 0.09; pos.y += h * 0.03 + top * 0.02; pos.z += h * 0.04;
    rot(h * 0.05 + top * 0.55, h * 0.45 + side * 0.55, -h * 0.2 - side * 0.35 + top * 0.2);
    if (m.slide) m.slide.position.z = m.slideHome.z + smooth(0.6, 0.66, k) * (1 - smooth(0.7, 0.76, k)) * 0.03;
    if (m.charge && id !== 'smg' && !m.sideCharge) m.charge.position.z = m.chargeHome.z + smooth(0.6, 0.66, k) * (1 - smooth(0.68, 0.74, k)) * 0.05;
    if (m.pump) m.pump.position.z = m.pumpHome.z + smooth(0.6, 0.66, k) * (1 - smooth(0.68, 0.76, k)) * 0.06;
  }

  setAspect(a) { this.camera.aspect = a; this.camera.updateProjectionMatrix(); }
}
