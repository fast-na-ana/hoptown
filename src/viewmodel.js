// First-person weapons: spring-driven recoil, sway, bob, reloads, inspects, knife and throws.
// The models themselves are built in guns.js; this file only moves them.
import * as THREE from 'three';
import { WEAPONS } from './config.js';
import { firstPersonSet, firstPersonGun, fitKey, GUN_IDS, shellGeo, shellMat, VML } from './guns.js';
import { flashSprites } from './pixart.js';
import { KATANA, STICKS, TIMES, curve, mirror, poseQuat } from './melee.js';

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

// the arc a blade leaves in the air: a ribbon between two points of the weapon over the last moments of the swing
const TRAIL = 14;
function trailMesh() {
  const g = new THREE.BufferGeometry(), idx = []; for (let i = 0; i < TRAIL - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL * 8), 4).setUsage(THREE.DynamicDrawUsage)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); m.frustumCulled = false; m.visible = false; m.renderOrder = 4; return m;
}
const _Z = new THREE.Vector3(0, 0, 1), L_HITS = STICKS.hits.map(mirror), L_EQUIP = mirror(STICKS.equip), L_INSPECT = mirror(STICKS.inspect), L_GUARD = mirror([[0, ...STICKS.guard]])[0].slice(1);
const _p = [], _q = new THREE.Quaternion(), _a = new THREE.Vector3(), _b = new THREE.Vector3();

export class ViewModel {
  constructor(accent = '#3ec1ff', att = null) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
    this.holder = new THREE.Group(); this.scene.add(this.holder);
    const set = firstPersonSet(accent, att);
    this.models = {}; this.rig = set.rig; this.P = set.P;
    for (const k in set.models) this._adopt(k, set.models[k], false);
    this.current = 'rifle'; this.models.rifle.g.visible = true; this.melee = 'knife'; this.combo = -1; this.comboT = 0;
    this.trail = trailMesh(); this.holder.add(this.trail);
    this.rig.g.scale.setScalar(0.72); this.scene.add(this.rig.g);
    this.throwT = -1; this.throwDur = 0.36; this.throwRelease = 0.28;
    this.posSpring = new Spring(170, 0.6); this.rotSpring = new Spring(140, 0.55);
    this.moveSpring = new Spring(60, 0.7);
    this.swayX = 0; this.swayY = 0; this.bob = 0; this.bobAmt = 0; this.ads = 0;
    this.action = null; this.actionT = 0; this.actionDur = 0;
    this.slideKick = 0; this.time = 0; this.prevVy = 0;
    // muzzle flash: a few pixel-art frames, picked and turned at random. It sits at the tip of the barrel, so the gun covers whatever is behind it
    this.flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashSprites()[0], depthWrite: false, transparent: true, toneMapped: false }));
    this.flashSprite.visible = false; this.flashSprite.renderOrder = 5; this.scene.add(this.flashSprite);
    this.flashT = 0; this.flashSize = 0.16;
    this.shells = [];
    this.brass = shellGeo(false); this.redShell = shellGeo(true);
    for (let i = 0; i < 20; i++) { const m = new THREE.Mesh(this.brass, shellMat()); m.visible = false; this.scene.add(m); this.shells.push({ m, v: new THREE.Vector3(), t: 0, spin: 0 }); }
    this.shellIdx = 0;
  }

  // the match is over: free every gun, the hands and the shells on the graphics card
  dispose() { this.scene.traverse(o => { if (o.isMesh && !o.geometry.userData.shared) o.geometry.dispose(); }); this.brass.dispose(); this.redShell.dispose(); }

  // take in a model: where its moving parts rest
  _adopt(k, m, visible) {
    this.models[k] = m; m.g.visible = visible; m.g.scale.setScalar(m.scale); this.holder.add(m.g);
    if (m.mag) m.magHome = m.mag.position.clone();
    if (m.left) m.leftHome = m.left.position.clone();
    if (m.slide) m.slideHome = m.slide.position.clone();
    if (m.charge) m.chargeHome = m.charge.position.clone();
    if (m.bolt) m.boltHome = m.bolt.position.clone();
    if (m.pump) m.pumpHome = m.pump.position.clone();
    if (m.knife) m.knifeRot = m.knife.rotation.clone();
  }
  get busy() { return this.action === 'slash' || this.action === 'quick' || this.action === 'stab'; }

  // the infected use their claws instead of a knife
  setClaws(on) { if (this.claws === on) return; if (this.current === 'knife' && this.action) { this.action = null; this._resetParts(); } this.claws = on; if (this.current === 'knife') this._show('knife'); }   // (you may turn in the middle of looking at your knife)
  // what is in the melee slot right now
  get blade() { return this.claws ? 'claws' : this.melee; }
  setMelee(id, quiet) { this.melee = id; this.combo = -1; if (this.current !== 'knife' || this.claws) return; this._show('knife'); if (!quiet) this._start('equip', TIMES[id].equip); else this.action = null; }
  _show(id) { if (id === 'knife') id = this.blade; for (const k in this.models) this.models[k].g.visible = k === id; this.trail.visible = false; }

  setWeapon(id, instant = false) {
    if (id === this.current && !instant) return;
    this.current = id; this._show(id);
    this._resetParts();
    if (!instant) this._start('equip', id === 'knife' ? TIMES[this.blade].equip : 0.32); else this.action = null;
  }

  _resetParts() {
    for (const k in this.models) {
      const m = this.models[k];
      if (m.mag) { m.mag.position.copy(m.magHome); m.mag.rotation.x = 0; m.mag.visible = true; }
      if (m.left) { m.left.position.copy(m.leftHome); m.left.visible = true; }
      if (m.slide) m.slide.position.copy(m.slideHome);
      if (m.charge) m.charge.position.copy(m.chargeHome);
      if (m.bolt) { m.bolt.position.copy(m.boltHome); m.bolt.rotation.set(0, 0, 0); }
      if (m.pump) m.pump.position.copy(m.pumpHome);
      if (m.hshell) m.hshell.visible = false;
      if (m.knife) m.knife.rotation.copy(m.knifeRot);
    }
  }

  _start(action, dur) { this.action = action; this.actionT = 0; this.actionDur = dur; const m = this.models[this.blade]; if (m.pose) for (const w of m.parts) { const u = w.userData; if (action === 'equip') u.now = u.hit = null; u.from = u.now ? [...u.now] : null; } }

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
  // fit a gun with these attachments (rebuilds it, and only when something changed)
  setAttachments(id, att) {
    const m = this.models[id]; if (!m || !GUN_IDS.includes(id) || m.key === fitKey(id, att)) return;
    if (id === this.current && this.action && this.action !== 'equip' && this.action !== 'twist') { this.action = null; this._resetParts(); }
    const n = firstPersonGun(id, att, this.P); this.holder.remove(m.g); m.g.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
    this._adopt(id, n, m.g.visible);
  }
  pump(dur) { if (this.current === 'shotgun') this._start('pump', dur); }
  inspect() {
    if (this.action || this.ads > 0.2 || (this.current === 'knife' && this.claws)) return;   // claws are part of you, there is nothing to look at
    this._start('inspect', this.current === 'knife' ? TIMES[this.blade].inspect : 2.3); return true;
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
  // screw a silencer on or off: the gun comes in and the off hand works at the muzzle
  twist(dur) { this._start('twist', dur); }
  cancelTwist() { if (this.action === 'twist') { this.action = null; this._resetParts(); } }
  slash() { this._swing('slash'); }
  // a new swing: the next cut of the combo, and whether it lands (decided the moment you click)
  _swing(action) {
    this.clawSide = 1 - (this.clawSide || 0); this.combo = this.time - this.comboT < 1.3 ? this.combo + 1 : 0; this.comboT = this.time; this.landed = this._hit; this._hit = null; this.jolt = 0;
    this._start(action, TIMES[this.blade][action]);
    if (this.blade === 'sticks') { const h = this.combo % 2, w = this.models.sticks.parts[h]; w.userData.hit = { t: 0, v: (this.combo >> 1) % 2 }; }
  }
  // true: hit somebody, false: hit a wall
  meleeHit(flesh) { this._hit = flesh ? 'hit' : 'wall'; }
  // Off-hand flick; purely visual and runs alongside whatever the gun is doing.
  throwItem(kind = 'nade') {
    const blink = kind === 'blink';
    this.throwT = 0; this.throwDur = blink ? 0.3 : 0.36; this.throwRelease = blink ? 0.27 : 0.28;
    this.throwKind = blink ? 'disc' : this.rig[kind] ? kind : 'nade';
    for (const k of ['nade', 'smoke', 'flash', 'disc']) this.rig[k].visible = k === this.throwKind;
    this.rig.g.visible = true;
  }
  quickKnife() {
    const f = this.models[this.current] && this.models[this.current].fit;
    if (f && f.muzzle && f.muzzle.id === 'spike') { this.landed = this._hit; this._hit = null; this._resetParts(); this._start('stab', 0.46); return; }   // a blade under the barrel: stab with the gun itself
    this._show('knife'); this._swing('quick');
  }

  update(dt, { ads, speed, onGround, mouseDX, mouseDY, sliding, vy = 0 }) {
    dt = Math.max(0, dt);
    this.time += dt;
    const id = this.action === 'quick' ? 'knife' : this.current;
    const m = this.models[id === 'knife' ? this.blade : id];
    const canAds = id !== 'knife' && this.action !== 'reload' && this.action !== 'twist';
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
      if (m.pose && this.action !== 'quick') { /* katana and sticks have their own movements, below */
      } else if (this.action === 'equip') {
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
      } else if (this.action === 'twist') {
        const h = smooth(0, 0.2, k) * (1 - smooth(0.8, 1, k)), at = smooth(0.06, 0.24, k) * (1 - smooth(0.74, 0.92, k)), wring = Math.sin(smooth(0.22, 0.74, k) * Math.PI * 6);
        pos.x -= h * 0.075; pos.y += h * 0.035; pos.z += h * 0.1; rx += h * 0.16; ry += h * 0.62; rz += h * (0.1 + wring * 0.05);
        if (m.toMuzzle) { const H = m.leftHome, M = m.toMuzzle; m.left.position.set(H.x + (M.x + wring * 0.006) * at, H.y + (M.y + wring * 0.004) * at, H.z + M.z * at); }
      } else if (this.action === 'inspect') {
        this._inspectAnim(id, m, k, pos, (a, b, c) => { rx += a; ry += b; rz += c; });
      } else if (this.action === 'stab') {
        const pull = smooth(0, 0.14, k), out = smooth(0.13, 0.27, k), back = smooth(0.42, 1, k), S = out * (1 - back), W = pull * (1 - out);
        pos.x -= S * 0.085 * (1 - A); pos.y -= S * 0.056 + W * 0.012; pos.z += W * 0.085 - S * 0.12; rx += W * 0.09 + S * 0.085; ry += S * 0.11 - W * 0.05; rz += W * 0.12 - S * 0.14;
        if (this.landed && k > 0.24) { this.posSpring.kick(0, 0.2, this.landed === 'wall' ? 1.6 : 0.7); this.landed = null; }
      } else if (m.claws || m.pose) { /* posed below */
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
        if (this.landed && k > 0.3) { this.posSpring.kick(0, 0.2, this.landed === 'wall' ? 1.1 : 0.5); this.rotSpring.kick(this.landed === 'wall' ? 3 : -1.5, 0, 0); this.landed = null; }
      }
      if (this.actionT >= D) {
        const was = this.action; this.action = null; this._resetParts();
        if (was === 'quick') { this._show(this.current); this._start('equip', 0.28); }
      }
    }
    if (m.claws) this._clawPose(m, pos);
    if (m.pose) this._meleePose(m, dt, pos); else this.trail.visible = false;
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
        R[this.throwKind].visible = held;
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
      VML.uFlash.value.set(0.09, 0.06, 0.02);
    } else { this.flashSprite.visible = false; this.flashT = 0; VML.uFlash.value.set(0, 0, 0); }

    for (const s of this.shells) {
      if (s.t <= 0) continue;
      s.t -= dt; s.v.y -= 6 * dt;
      s.m.position.addScaledVector(s.v, dt);
      s.m.rotation.x += s.spin * dt; s.m.rotation.y += s.spin * 0.5 * dt;
      if (s.t <= 0) s.m.visible = false;
    }
  }

  // two hands held out, breathing and swaying; a swipe leads with one hand, then the other
  _clawPose(m) {
    const k = this.action === 'slash' ? this.actionT / this.actionDur : 0;
    m.claws.forEach((h, i) => {
      const s = i ? 1 : -1, lead = i === (this.clawSide || 0), d = lead ? 0 : 0.12, q = lead ? 1 : 0.5, wind = smooth(d, d + 0.16, k) * q, swing = smooth(d + 0.14, d + 0.36, k) * q, back = k > 0 ? smooth(0.62, 1, k) : 0, S = swing * (1 - back), W = wind * (1 - swing);
      h.position.set((i ? 0 : -0.53) + s * W * 0.1 - s * S * 0.36, Math.sin(this.time * 1.9 + i * 2) * 0.012 + W * 0.2 - S * 0.12, W * 0.08 - S * 0.2);
      h.rotation.set(0.1 + W * 0.7 - S * 0.75 + Math.sin(this.time * 1.4 + i) * 0.03, s * (0.12 + S * 0.55), s * (-0.12 - W * 0.5 + S * 0.7));
    });
  }

  // Katana and sticks. The key poses are in melee.js; this picks the right ones, bends them together and aims the arms.
  _meleePose(m, dt, pos) {
    const kat = m.pose === 'katana', act = this.action, k = act ? this.actionT / this.actionDur : 1, cutting = act === 'slash' || act === 'quick';
    // the blow sticks for a moment when it lands
    if (cutting && this.landed && k > 0.19) { this.actionT -= dt * 0.72; this.jolt = (this.jolt || 0) + dt; if (this.jolt > 0.075 || k > 0.26) { this.posSpring.kick(0, this.landed === 'wall' ? 0.3 : -0.15, this.landed === 'wall' ? 0.9 : -0.35); this.rotSpring.kick(this.landed === 'wall' ? 4 : -2, 0, 0); this.landed = null; } }
    if (act === 'quick') { const appear = smooth(0, 0.07, k) * (1 - smooth(0.82, 1, k)); pos.y -= (1 - appear) * 0.3; }
    let trail = null;
    m.parts.forEach((w, i) => {
      const u = w.userData; let K = null, t = k;
      if (kat) K = cutting ? KATANA.cuts[act === 'quick' ? 0 : this.combo % 3] : act === 'equip' ? KATANA.equip : act === 'inspect' ? KATANA.inspect : null;
      else {
        const L = i === 1, h = u.hit;
        if (h) { h.t += dt / (act === 'quick' ? TIMES.sticks.quick : TIMES.sticks.slash); if (h.t >= 1) u.hit = null; else { K = (L ? L_HITS : STICKS.hits)[h.v]; t = h.t; } }   // each hand finishes its own swing
        if (!K && act === 'equip') { K = L ? L_EQUIP : STICKS.equip; t = Math.max(0, Math.min(1, k * 1.12 - i * 0.12)); }
        if (!K && act === 'inspect') { K = L ? L_INSPECT : STICKS.inspect; t = L && k > 0.5 ? Math.max(0.5, k - 0.05) : k; }
      }
      const now = K ? curve(K, t, u.p || (u.p = [])) : kat || i === 0 ? (kat ? KATANA : STICKS).guard : L_GUARD;
      const bl = u.from && act ? smooth(0, 0.06, this.actionT) : 1, n = u.now || (u.now = [...now]);   // ease out of whatever it was doing before
      if (bl >= 1) { u.from = null; if (act || K) for (let j = 0; j < 9; j++) n[j] = now[j]; else { const q = damp(20, dt); for (let j = 0; j < 9; j++) n[j] += (now[j] - n[j]) * q; } } else for (let j = 0; j < 9; j++) n[j] = u.from[j] + (now[j] - u.from[j]) * bl;
      w.position.set(n[0], n[1] + Math.sin(this.time * 1.9 + i * 2.2) * 0.0035, n[2]); poseQuat(n, w.quaternion);
      if (K && (cutting || u.hit) && t > 0.1 && t < 0.56) trail = { K, t, i };
    });
    if (m.glint) { const g = act === 'inspect' ? (k - 0.24) / 0.2 : act === 'equip' ? (k - 0.5) / 0.4 : -1; m.glint.visible = g > 0 && g < 1; if (m.glint.visible) m.glint.position.set(0, 0.002 + g * g * 0.05, -0.04 - g * 0.6); }
    for (const r of m.arms) { _a.copy(r.at).applyQuaternion(r.part.quaternion).multiplyScalar(0.64).add(r.part.position); r.a.position.copy(_a); _b.copy(r.elbow).sub(_a).normalize(); r.a.quaternion.setFromUnitVectors(_Z, _b); }
    this._trail(m, trail);
  }
  _trail(m, T) {
    this.trail.visible = !!T; if (!T) return;
    const P = this.trail.geometry.attributes.position.array, C = this.trail.geometry.attributes.color.array, kat = m.pose === 'katana', span = kat ? 0.13 : 0.16, t0 = Math.max(0.085, T.t - span), fade = 1 - smooth(0.36, 0.56, T.t), [near, tip] = m.blade;
    for (let i = 0; i < TRAIL; i++) {
      const u = i / (TRAIL - 1), t = t0 + (T.t - t0) * u; curve(T.K, t, _p); poseQuat(_p, _q);
      for (const [o, z] of [[0, near + (tip - near) * (0.62 - u * 0.5)], [1, tip]]) { _a.set(0, kat ? 0.09 * (z / tip) ** 2 : 0, z).applyQuaternion(_q).multiplyScalar(0.64); const j = i * 6 + o * 3; P[j] = _a.x + _p[0]; P[j + 1] = _a.y + _p[1]; P[j + 2] = _a.z + _p[2]; }
      const a = Math.floor(u * u * 5 + 0.6) / 5 * fade * (kat ? 0.85 : 0.6); for (const o of [0, 1]) { const j = i * 8 + o * 4; C[j] = kat ? 0.86 : 1; C[j + 1] = kat ? 0.95 : 0.95; C[j + 2] = kat ? 1 : 0.85; C[j + 3] = a * (o ? 1 : 0.25); }
    }
    this.trail.geometry.attributes.position.needsUpdate = this.trail.geometry.attributes.color.needsUpdate = true;
  }

  // Reloads. The gun comes up and rolls so the work happens where you can see it: the off hand strips the old
  // magazine, brings a new one, slaps it home, then works the action. Key moments line up with the reload
  // sounds (magazine out at 16 % of the time, in at 58 %, action at 78 %).
  _reloadAnim(id, m, k, pos, rot) {
    const kind = m.anim || id, up = smooth(0, 0.13, k) * (1 - smooth(0.85, 1, k)), over = smooth(0.62, 0.71, k), A = up * (1 - over), B = up * over;
    const bump = (at, len) => { const t = (k - at) / len; return t <= 0 || t >= 1 ? 0 : Math.sin(Math.pow(t, 0.5) * Math.PI); };
    const H = m.leftHome, L = m.left.position, ease = (t) => t * t * (3 - 2 * t);
    if (kind === 'shotgun') return this._shellAnim(m, k, pos, rot);
    const pistol = kind === 'pistol' || kind === 'hcannon', sniper = kind === 'sniper', seat = bump(0.572, 0.1), snap = sniper ? 0 : bump(0.79, 0.11);
    // ---- the gun itself
    if (pistol) { pos.x -= 0.06 * A + 0.03 * B; pos.y += 0.082 * A + 0.045 * B; pos.z += 0.015 * A; rot(0.38 * A + 0.12 * B, 0.3 * A + 0.1 * B, -0.42 * A + 0.12 * B); }
    else { pos.x -= 0.055 * A + 0.012 * B; pos.y += 0.082 * A + 0.02 * B; pos.z += 0.01 * A; rot(0.17 * A + 0.04 * B, 0.24 * A + 0.14 * B, -0.66 * A + (m.sideCharge || sniper ? 0.36 : m.slap ? -0.16 : 0.26) * B); }
    pos.y += seat * 0.02 - snap * 0.006; pos.z += snap * 0.012; rot(seat * 0.075 - snap * 0.05, 0, seat * -0.05 + snap * 0.07);
    // ---- magazine: out, off screen, a new one in
    const dist = m.magDrop || (pistol ? 0.3 : 0.4), t0 = 0.15, t1 = pistol ? 0.27 : 0.31, t2 = 0.42, t3 = 0.578;
    let ox = 0, oy = 0, oz = 0, tilt = 0;
    if (k < t2) { const u = Math.max(0, Math.min(1, (k - t0) / (t1 - t0))), d = pistol ? u * u : ease(u) * 0.35 + u * u * 0.65; ox = -0.06 * d * (pistol ? 0.3 : 1); oy = -dist * d; oz = (pistol ? 0.24 * dist : 0.05) * d; tilt = pistol ? 0 : 0.35 * d; m.mag.visible = u < 1; }
    else { const u = 1 - Math.max(0, Math.min(1, (k - t2) / (t3 - t2))), d = u < 0.25 ? u * u * 2.2 : 0.1375 + (u - 0.25) * 1.15; ox = -0.05 * d; oy = -dist * d; oz = (pistol ? 0.24 * dist : 0.06) * d; tilt = pistol ? 0 : 0.3 * Math.max(0, d - 0.15); m.mag.visible = true; }
    m.mag.position.set(m.magHome.x + ox, m.magHome.y + oy, m.magHome.z + oz); m.mag.rotation.x = tilt;
    // ---- the off hand: to the magazine, along with it, to the action, back to its grip
    const M = m.toMag, toMag = pistol ? smooth(0.1, 0.34, k) : smooth(0.02, 0.13, k), home = smooth(0.85, 0.96, k);
    let x = M.x + ox, y = M.y + oy, z = M.z + oz; if (pistol && k < t2) { x = M.x - 0.05; y = M.y - dist * 0.95 * smooth(0.1, 0.3, k); z = M.z + 0.07; }
    x *= toMag; y *= toMag; z *= toMag;
    const handle = !sniper && m.toHandle && (!pistol || kind === 'hcannon' || m.anim === 'pistol'), T = m.toHandle, go = smooth(0.6, 0.73, k);
    const pull = smooth(0.738, 0.785, k) * (1 - smooth(0.795, 0.825, k)), travel = m.slide ? (kind === 'hcannon' ? 0.055 : 0.04) : m.sideCharge ? 0.065 : 0.075;
    if (handle) { const arc = Math.sin(go * Math.PI) * 0.05; x = x * (1 - go) + T.x * go - arc; y = y * (1 - go) + T.y * go + arc * 0.6; z = z * (1 - go) + (T.z + (m.slap ? 0 : pull * travel + smooth(0.795, 0.84, k) * 0.05)) * go; if (m.slap) x += (smooth(0.7, 0.76, k) * (1 - smooth(0.765, 0.785, k)) * -0.045 + snap * 0.004) * go; } else { x *= 1 - go; y *= 1 - go; z *= 1 - go; }
    L.set(H.x + x * (1 - home), H.y + y * (1 - home), H.z + z * (1 - home));
    // ---- action
    if (m.charge && !sniper) m.charge.position.z = m.chargeHome.z + pull * travel;
    if (m.slide) m.slide.position.z = m.slideHome.z + Math.max(smooth(0.04, 0.09, k) * (1 - smooth(0.795, 0.82, k)) * 0.036, pull * travel);
    if (sniper) {   // bolt up and back first, home again once the magazine is in
      const open = smooth(0.05, 0.11, k) * (1 - smooth(0.86, 0.92, k)), back = smooth(0.1, 0.16, k) * (1 - smooth(0.78, 0.845, k));
      m.bolt.rotation.z = open * 1.15; m.bolt.position.z = m.boltHome.z + back * 0.09; const c = bump(0.83, 0.1); rot(c * -0.04, 0, c * 0.06); pos.z += c * 0.01;
    }
  }

  // Pump guns: roll the loading port up, thumb the shells in one at a time, rack once at the end.
  _shellAnim(m, k, pos, rot) {
    const W = this.reloadW || WEAPONS.shotgun, D = this.actionDur, n = Math.max(1, this.reloadShells || 1), t = k * D;
    const hold = smooth(0, W.reloadStart, t) * (1 - smooth(D - W.reloadEnd * 0.8, D, t)), H = m.leftHome;
    pos.x -= hold * 0.05; pos.y += hold * 0.075; pos.z += hold * 0.01; rot(hold * 0.14, hold * 0.24, hold * -0.72);
    const cycT = t - W.reloadStart, i = Math.floor(cycT / W.reload);
    if (cycT > 0 && i < n) {
      const c = (cycT - i * W.reload) / W.reload, down = smooth(0, 0.3, c) * (1 - smooth(0.36, 0.66, c)), push = smooth(0.62, 0.84, c), away = 1 - smooth(0.9, 1, c) * (i === n - 1 ? 1 : 0);
      m.hshell.visible = c > 0.3 && c < 0.86;
      m.left.position.set(H.x - down * 0.07, H.y - 0.045 - down * 0.17 + push * 0.012, H.z + (0.235 - push * 0.045) * away);
      const nudge = c > 0.76 && c < 0.94 ? Math.sin((c - 0.76) / 0.18 * Math.PI) : 0; pos.y += nudge * 0.008; rot(nudge * 0.03, 0, 0);
    } else {
      m.hshell.visible = false; m.left.position.copy(H);
      if (cycT > 0 && t > D - W.reloadEnd) {
        const r = (t - (D - W.reloadEnd)) / W.reloadEnd, back = smooth(0.1, 0.4, r) * (1 - smooth(0.48, 0.76, r));
        m.pump.position.z = m.pumpHome.z + back * 0.11; rot(back * 0.06, 0, back * -0.08);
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
