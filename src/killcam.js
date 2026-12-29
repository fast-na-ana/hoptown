// Killcam: a rolling 30 Hz recording of everyone's position, aim and pose (plus shots, grenades and
// explosions), replayed from over the killer's shoulder when you die, and as a "final killcam" for
// everyone when a match ends. Grenade kills follow the grenade: the throw from behind the thrower, then
// the flight, then the blast with the victim in frame. Every client records what it saw, so nothing
// extra goes over the network.
import * as THREE from 'three';
import { Avatar } from './avatar.js';
import { PLAYER } from './config.js';
import { throwProp } from './props.js';
import { probeAt } from './pixbox.js';
import { sfx } from './audio.js';

const REC_HZ = 30, KEEP = 7;          // seconds of history kept
const HOLD = 15;                      // the last kill stays on tape this long, for the final killcam
const BEFORE = 3.2, AFTER = 0.7;      // replay window around the kill
const BULLET = 110, FLIGHT = 0.3;      // replayed bullets fly slowly enough to follow (m/s), but never longer than this (s)
const SLOW_FROM = 0.55, SLOW = 0.4;   // last moments before the kill play in slow motion
const NADE = { lead: 0.75, after: 1.35, slow: 0.4, turn: 0.1, dist: 2.7, up: 0.85, wide: 5.4, wideUp: 2.1 };   // seconds before the throw / after the blast, camera distances
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Killcam {
  constructor(game) {
    this.g = game; this.frames = []; this.shots = []; this.nades = new Map(); this.booms = []; this.lastRec = -1;
    this.active = null; this.lastKill = null; this.localAv = null;
  }

  // ---------------------------------------------------------------- recording
  record() {
    const g = this.g, t = g.time;
    // grenades are taped every frame: they are fast, and they bounce
    for (const pr of g.projectiles) if (pr.kind === 'nade' && !pr.dead) { let n = this.nades.get(pr.id); if (!n) this.nades.set(pr.id, n = { id: pr.id, owner: pr.owner, t0: t, s: [] }); n.s.push([t, pr.pos[0], pr.pos[1], pr.pos[2]]); n.t1 = t; }
    if (t - this.lastRec < 1 / REC_HZ) return;
    this.lastRec = t;
    const ps = new Map();
    for (const p of g.players.values()) {
      if (p.afk) continue;
      const pos = g.posOf(p), vel = p.ms ? p.ms.vel : p.rvel || [0, 0, 0];
      ps.set(p.id, [pos[0], pos[1], pos[2], p.yaw, p.pitch, g.crouchOf(p) ? 1 : 0, (p.ms ? !p.ms.onGround : !p.rg) ? 1 : 0, (p.ms ? p.ms.sliding : p.rs) ? 1 : 0, p.alive ? 1 : 0, p.weapon, vel[0], vel[2]]);
    }
    this.frames.push({ t, ps });
    const lk = this.lastKill, from = Math.min(t - KEEP, lk && t - lk.t < HOLD ? lk.t - 4 : Infinity);
    while (this.frames.length && this.frames[0].t < from) this.frames.shift();
    while (this.shots.length && this.shots[0].t < from) this.shots.shift();
    while (this.booms.length && this.booms[0].t < from) this.booms.shift();
    for (const [id, n] of this.nades) if (n.t1 < from) this.nades.delete(id);
  }
  // an explosion went off (id: the grenade it came from, null for a barrel)
  boom(pos, owner, id = null) { this.booms.push({ t: this.g.time, pos: [...pos], owner, id }); }
  shot(shooterId, from, ends, weapon, quiet = false) { this.shots.push({ t: this.g.time, id: shooterId, from: [...from], ends: ends.map(e => [...e]), w: weapon, quiet }); }
  swing(id) { this.shots.push({ t: this.g.time, id, swing: true }); }   // melee
  noteKill(killerId, victimId, weapon, head) {
    if (!killerId || killerId === victimId) return;
    this.lastKill = { t: this.g.time, killer: killerId, victim: victimId, w: weapon, h: head };
  }

  // ---------------------------------------------------------------- playback
  start(kill, final = false) {
    const g = this.g;
    if (!kill || !this.frames.length) return false;
    if (this.active && this.active.kill === kill) { this.active.final = final || this.active.final; return true; }
    this.stop();
    if (this.frames[0].t > kill.t - 0.5) return false;                      // no longer on tape
    const t0 = Math.max(this.frames[0].t, kill.t - BEFORE);
    this.active = { kill, final, t0, t1: kill.t + AFTER, pt: t0, shotI: 0, wait: final ? 0.4 : 0.55, nade: null };
    const k = g.players.get(kill.killer);
    g.hud.killcam({ final, killer: k ? k.name : '?', color: k ? g.displayColor(k) : '#fff', weapon: kill.w, head: kill.h });
    return true;
  }
  // Which grenade (or barrel) made this kill. Looked up when the replay starts, because online the explosion and
  // the death come from two different players and can arrive in either order.
  _findNade(A) {
    const k = A.kill; if (k.w !== 'grenade') return;
    let b = null; for (const x of this.booms) if (x.owner === k.killer && Math.abs(x.t - k.t) < 1.2 && (!b || Math.abs(x.t - k.t) < Math.abs(b.t - k.t))) b = x;
    if (!b) return;
    const n = b.id && this.nades.get(b.id), tr = n && n.s.length > 2 ? n : null;
    A.nade = { boom: b, tr, from: tr ? tr.t0 : b.t - 0.9, cam: null };
    A.t0 = A.pt = Math.max(this.frames[0].t, (tr ? tr.t0 - NADE.lead : b.t - 1.9)); A.t1 = b.t + NADE.after;
  }
  // where the grenade was; the last moments glide onto the spot where it really went off
  _nadeAt(N, t, out) {
    const B = N.boom, S = N.tr && N.tr.s; if (!S) return out.set(B.pos[0], B.pos[1], B.pos[2]);
    let lo = 0, hi = S.length - 1; const e = S[hi];
    if (t <= S[0][0]) out.set(S[0][1], S[0][2], S[0][3]);
    else if (t >= e[0]) out.set(e[1], e[2], e[3]);
    else { while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m][0] <= t) lo = m; else hi = m; } const a = S[lo], b = S[hi], k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]); out.set(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k); }
    const q = sm(B.t - 0.35, B.t, t); out.x += (B.pos[0] - e[1]) * q; out.y += (B.pos[1] - e[2]) * q; out.z += (B.pos[2] - e[3]) * q; return out;
  }
  stop() {
    if (!this.active) return;
    this.active = null; this.g.effects.bullets.clear();
    if (this.nadeMesh) this.nadeMesh.visible = false;
    this.g.hud.killcam(null);
    if (this.localAv) this.localAv.root.visible = false;
    for (const p of this.g.players.values()) if (p.avatar && p.kcHidden) { p.kcHidden = false; }
  }
  skip() { if (this.active) this.stop(); }

  _frameAt(t) {
    const F = this.frames;
    let lo = 0, hi = F.length - 1;
    if (t <= F[0].t) return [F[0], F[0], 0];
    if (t >= F[hi].t) return [F[hi], F[hi], 0];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (F[m].t <= t) lo = m; else hi = m; }
    const a = F[lo], b = F[hi];
    return [a, b, (t - a.t) / Math.max(1e-6, b.t - a.t)];
  }
  _state(a, b, k, id) {
    const s0 = a.ps.get(id), s1 = b.ps.get(id) || s0;
    if (!s0) return null;
    const L = (i) => s0[i] + (s1[i] - s0[i]) * k;
    let dy = s1[3] - s0[3]; if (dy > Math.PI) dy -= Math.PI * 2; if (dy < -Math.PI) dy += Math.PI * 2;
    return { pos: [L(0), L(1), L(2)], yaw: s0[3] + dy * k, pitch: L(4), crouched: !!s1[5], airborne: !!s1[6], sliding: !!s1[7], alive: !!(k < 0.5 ? s0[8] : s1[8]), weapon: s1[9], vel: [L(10), 0, L(11)] };
  }
  _avatarFor(p) {
    const g = this.g;
    if (!p.isLocal) return p.avatar;
    const col = g.displayColor(p), kit = g.kitOf(p), key = col + g.skinOf(p) + JSON.stringify(kit);
    if (!this.localAv || this.localAvKey !== key) {
      if (this.localAv) this.localAv.dispose(g.scene);
      this.localAv = new Avatar(col, p.name, g.skinOf(p), kit); this.localAvKey = key;
      g.scene.add(this.localAv.root);
    }
    return this.localAv;
  }

  // drives every avatar and the camera; returns false once the replay is over
  update(dt, cam) {
    const A = this.active, g = this.g;
    if (!A) return false;
    if (A.wait > 0) { A.wait -= dt; if (A.wait > 0) return 'wait'; this._findNade(A); }
    const N = A.nade, hitT = N ? N.boom.t : A.kill.t, slow = A.pt > hitT - (N ? NADE.slow : SLOW_FROM) && A.pt < hitT + (N ? 0.3 : 0.15);
    const prev = A.pt;
    A.pt += dt * (slow ? SLOW : 1);
    g.hud.killcamSlow(slow); g.effects.bullets.rate = slow ? SLOW : 1;
    if (A.pt >= A.t1) { this.stop(); return false; }
    const [a, b, k] = this._frameAt(A.pt);
    const lying = g.plant && g.plant.bodies; if (lying) lying.replay(A);
    for (const p of g.players.values()) {
      const av = this._avatarFor(p);
      if (!av) continue;
      const st = this._state(a, b, k, p.id);
      if (!st) { av.root.visible = false; continue; }
      if (N && p.id === A.kill.victim && !st.alive && !av.dead) av.hurt(N.boom.pos);   // thrown away from the blast
      st.zombie = g.ctl('isZombie', p); st.ground = g._groundY;
      av.update(dt * (slow ? SLOW : 1), st); if (lying && !st.alive && lying.covers(p.id)) av.root.visible = false;
    }
    // replay the shots fired in this slice of time
    for (const s of this.shots) {
      // a bullet leaves early by its flight time, so it lands at the moment the shot really hit
      const far = s.swing ? 0 : Math.hypot(s.ends[0][0] - s.from[0], s.ends[0][1] - s.from[1], s.ends[0][2] - s.from[2]), fly = Math.min(FLIGHT, far / BULLET), t = s.t - fly;
      if (t <= prev || t > A.pt) continue;
      const sp = g.players.get(s.id), av = sp && this._avatarFor(sp); if (s.swing) { if (av) av.melee(); continue; }
      const from = av && av.root.visible ? av.muzzleWorld().toArray() : s.from;
      s.ends.forEach((e, i) => { if (s.ends.length === 1 || i % 2 === 0) g.effects.bullet(from, e, Math.max(BULLET, far / FLIGHT), s.ends.length > 1 ? 0.7 : 1); });
      if (!s.quiet) g.effects.muzzleFlash(from, 0.7, slow ? 0.1 : 0.06);
      if (av) av.shoot();
    }
    if (N && prev < N.boom.t && A.pt >= N.boom.t) { g.effects.explosion(N.boom.pos); sfx.boom(N.boom.pos); A.shake = 0.5; }
    if (N) this._nadeMesh(N, A.pt, dt * (slow ? SLOW : 1));
    if (N && A.pt >= N.from + NADE.turn && this._nadeCam(A, a, b, k, dt, cam)) { cam.fov = (g.settings.fov || 75) * (slow ? 0.94 : 1); return true; }
    // camera over the killer's shoulder (or the victim's if the killer left)
    const ks = this._state(a, b, k, A.kill.killer) || this._state(a, b, k, A.kill.victim);
    if (ks) {
      const eye = new THREE.Vector3(ks.pos[0], ks.pos[1] + (ks.crouched ? PLAYER.crouchEye : PLAYER.eye), ks.pos[2]);
      const cp = Math.cos(ks.pitch), fwd = new THREE.Vector3(-Math.sin(ks.yaw) * cp, Math.sin(ks.pitch), -Math.cos(ks.yaw) * cp);
      const right = new THREE.Vector3(Math.cos(ks.yaw), 0, -Math.sin(ks.yaw));
      const want = eye.clone().addScaledVector(fwd, -2.3).addScaledVector(right, 0.6).add(new THREE.Vector3(0, 0.38, 0));
      const d = want.clone().sub(eye), len = d.length(); d.normalize();
      const hit = g.world.raycast(eye.x, eye.y, eye.z, d.x, d.y, d.z, len);
      const dist = hit ? Math.max(0.3, hit.t - 0.25) : len;
      if (dist < 1.1) {
        // no room behind them (backed into a wall): ride along in first person instead
        cam.position.copy(eye).addScaledVector(fwd, 0.15);
        const kp = g.players.get(A.kill.killer), kav = kp && this._avatarFor(kp);
        if (kav) kav.root.visible = false;
      } else cam.position.copy(eye).addScaledVector(d, dist);
      if (g.world.overlaps([cam.position.x - 0.05, cam.position.y - 0.05, cam.position.z - 0.05], [cam.position.x + 0.05, cam.position.y + 0.05, cam.position.z + 0.05])) cam.position.copy(eye);
      const at = eye.clone().addScaledVector(fwd, 12); cam.lookAt(at);
      if (N) N.cam = { pos: cam.position.clone(), look: eye.clone().addScaledVector(fwd, 4) };   // the grenade camera takes over from here
      cam.fov = (g.settings.fov || 75) * (slow ? 0.92 : 1);
    }
    return true;
  }

  // the replayed grenade itself, tumbling and blinking like the real one
  _nadeMesh(N, t, dt) {
    const g = this.g, on = !!N.tr && t >= N.tr.t0 + 0.06 && t < N.boom.t;
    if (!this.nadeMesh && on) { this.nadeMesh = throwProp('nade'); g.scene.add(this.nadeMesh); }
    const m = this.nadeMesh; if (!m) return;
    m.visible = on; if (!on) return;
    const was = m.position.clone(), p = this._nadeAt(N, t, m.position), sp = Math.min(30, was.distanceTo(p) / Math.max(1e-4, dt)), left = N.boom.t - t, b = left < 1.2 && (left * 6 % 1) < 0.4 ? 0.45 : 0;
    m.rotation.x -= dt * sp * 1.4; m.rotation.z += dt * sp * 0.8; m.L.flash.set(b, b * 0.3, b * 0.2); probeAt(m.L, p.x, p.y, p.z, 0.2);
    if (Math.random() < 0.4) g.effects.glow.add([p.x, p.y, p.z], [0, 0.4, 0], '#ff7b4a', 0.3, 0.09, { grav: 0, drag: 1 });
  }

  // Chases the grenade from the side away from the victim, so both are always in the same shot, and backs off
  // to a wide view as it goes off.
  _nadeCam(A, a, b, k, dt, cam) {
    const g = this.g, N = A.nade, vs = this._state(a, b, k, A.kill.victim), p = this._nadeAt(N, Math.min(A.pt, N.boom.t), new THREE.Vector3()), up = new THREE.Vector3(0, 1, 0);
    const vic = vs ? new THREE.Vector3(vs.pos[0], vs.pos[1] + 1, vs.pos[2]) : p.clone();
    if (!vs || vs.alive || !N.vic) N.vic = vic.clone();                      // stay on the spot where the victim was hit
    const wide = sm(N.boom.t - 0.4, N.boom.t + 0.05, A.pt), dir = N.vic.clone().sub(p); dir.y = 0;
    // look along grenade -> victim; when it lands right at their feet, keep the last good direction
    if (dir.length() > 0.9 || !N.dir) { if (dir.length() < 0.05) dir.set(0, 0, 1); dir.normalize(); if (!N.dir) N.dir = dir; else { N.dir.lerp(dir, 1 - Math.exp(-dt * 7)); if (N.dir.length() < 0.2) N.dir.copy(dir); N.dir.normalize(); } }
    const side = new THREE.Vector3().crossVectors(N.dir, up), dist = NADE.dist + (NADE.wide - NADE.dist) * wide, h = NADE.up + (NADE.wideUp - NADE.up) * wide;
    const look = p.clone().lerp(N.vic, 0.35 + 0.25 * wide), base = p.clone().add(new THREE.Vector3(0, 0.25, 0));
    // the clearest of a few angles, sticking with the current one unless another is much better
    let best = null; for (const [i, s] of [0.35, -0.35, 1.0, -1.0, 2.2].entries()) {
      const d = N.dir.clone().multiplyScalar(-Math.cos(s)).addScaledVector(side, Math.sin(s)).multiplyScalar(dist).addScaledVector(up, h), len = d.length(); d.divideScalar(len);
      const hit = g.world.raycast(base.x, base.y, base.z, d.x, d.y, d.z, len), free = hit ? Math.max(0.5, hit.t - 0.3) : len, q = base.clone().addScaledVector(d, free);
      const sees = !vs || g.world.lineOfSight([q.x, q.y, q.z], [N.vic.x, N.vic.y + 0.3, N.vic.z]), apart = p.clone().sub(q).angleTo(N.vic.clone().sub(q));   // grenade and victim have to fit in one picture
      const score = free / len + (sees ? 0.7 : 0) + (i === N.side ? 0.35 : 0) - i * 0.02 - Math.max(0, apart - 0.75) * 0.9;
      if (!best || score > best.score) best = { score, q, i };
    }
    N.side = best.i;
    // the camera travels with the grenade and only its angle is smoothed, so a fast throw can't outrun it
    const C = N.cam || (N.cam = { pos: best.q.clone(), look: look.clone() }), r = 8 * (A.pt > N.boom.t ? 0.4 : 1);
    if (!C.at) { C.at = p.clone(); C.po = C.pos.clone().sub(p); C.lo = C.look.clone().sub(p); }
    C.at.lerp(p, 1 - Math.exp(-dt * 26)); C.po.lerp(best.q.clone().sub(p), 1 - Math.exp(-dt * r)); C.lo.lerp(look.clone().sub(p), 1 - Math.exp(-dt * r * 1.5));
    C.pos.copy(C.at).add(C.po); C.look.copy(C.at).add(C.lo);
    // never inside a wall on the way there
    const v = C.pos.clone().sub(base), l = v.length(); if (l > 0.4) { v.divideScalar(l); const w = g.world.raycast(base.x, base.y, base.z, v.x, v.y, v.z, l); if (w) C.pos.copy(base).addScaledVector(v, Math.max(0.35, w.t - 0.22)); }
    const solid = (q) => g.world.overlaps([q.x - 0.05, q.y - 0.05, q.z - 0.05], [q.x + 0.05, q.y + 0.05, q.z + 0.05]);
    if (solid(C.pos)) C.pos.copy(!solid(best.q) ? best.q : N.safe || p); else (N.safe || (N.safe = new THREE.Vector3())).copy(C.pos);
    // whatever the walls and drops do to the camera, the grenade never leaves the picture
    const D = C.look.clone().sub(C.pos), G = p.clone().sub(C.pos), off = D.angleTo(G), lim = ((g.settings.fov || 75) * 0.47 - 9 + 5 * wide) * Math.PI / 180;
    if (off > lim && G.length() > 0.2) { const ax = new THREE.Vector3().crossVectors(D, G); if (ax.lengthSq() < 1e-9) ax.copy(up); D.applyAxisAngle(ax.normalize(), off - lim); }
    cam.position.copy(C.pos); cam.lookAt(D.add(C.pos));
    if (A.shake > 0) { A.shake = Math.max(0, A.shake - dt * 1.2); cam.rotation.x += (Math.random() - 0.5) * A.shake * 0.05; cam.rotation.y += (Math.random() - 0.5) * A.shake * 0.05; }
    return true;
  }

  dispose() { if (this.localAv) this.localAv.dispose(this.g.scene); this.localAv = null; if (this.nadeMesh) { this.g.scene.remove(this.nadeMesh); this.nadeMesh.free(); this.nadeMesh = null; } }
}
