// Killcam: a rolling 30 Hz recording of everyone's position, aim and pose (plus shots), replayed
// from over the killer's shoulder when you die, and as a "final killcam" for everyone when a match
// ends. Every client records what it saw, so nothing extra goes over the network.
import * as THREE from 'three';
import { Avatar } from './avatar.js';
import { PLAYER } from './config.js';

const REC_HZ = 30, KEEP = 7;          // seconds of history kept
const BEFORE = 3.2, AFTER = 0.7;      // replay window around the kill
const SLOW_FROM = 0.55, SLOW = 0.4;   // last moments before the kill play in slow motion

export class Killcam {
  constructor(game) {
    this.g = game; this.frames = []; this.shots = []; this.lastRec = -1;
    this.active = null; this.lastKill = null; this.localAv = null;
  }

  // ---------------------------------------------------------------- recording
  record() {
    const g = this.g, t = g.time;
    if (t - this.lastRec < 1 / REC_HZ) return;
    this.lastRec = t;
    const ps = new Map();
    for (const p of g.players.values()) {
      if (p.afk) continue;
      const pos = g.posOf(p), vel = p.ms ? p.ms.vel : p.rvel || [0, 0, 0];
      ps.set(p.id, [pos[0], pos[1], pos[2], p.yaw, p.pitch, g.crouchOf(p) ? 1 : 0, (p.ms ? !p.ms.onGround : !p.rg) ? 1 : 0, (p.ms ? p.ms.sliding : p.rs) ? 1 : 0, p.alive ? 1 : 0, p.weapon, vel[0], vel[2]]);
    }
    this.frames.push({ t, ps });
    while (this.frames.length && this.frames[0].t < t - KEEP) this.frames.shift();
    while (this.shots.length && this.shots[0].t < t - KEEP) this.shots.shift();
  }
  shot(shooterId, from, ends, weapon) { this.shots.push({ t: this.g.time, id: shooterId, from: [...from], ends: ends.map(e => [...e]), w: weapon }); }
  noteKill(killerId, victimId, weapon, head) {
    if (!killerId || killerId === victimId) return;
    this.lastKill = { t: this.g.time, killer: killerId, victim: victimId, w: weapon, h: head };
  }

  // ---------------------------------------------------------------- playback
  start(kill, final = false) {
    const g = this.g;
    if (!kill || !this.frames.length) return false;
    if (this.active && this.active.kill === kill) { this.active.final = this.active.final || final; return true; }
    this.stop();
    const t0 = Math.max(this.frames[0].t, kill.t - BEFORE);
    this.active = { kill, final, t0, t1: kill.t + AFTER, pt: t0, shotI: 0, wait: final ? 0.4 : 0.55 };
    const k = g.players.get(kill.killer);
    g.hud.killcam({ final, killer: k ? k.name : '?', color: k ? g.displayColor(k) : '#fff', weapon: kill.w, head: kill.h });
    return true;
  }
  stop() {
    if (!this.active) return;
    this.active = null;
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
    const col = g.displayColor(p), key = col + g.skinOf(p);
    if (!this.localAv || this.localAvKey !== key) {
      if (this.localAv) this.localAv.dispose(g.scene);
      this.localAv = new Avatar(col, p.name, g.skinOf(p)); this.localAvKey = key;
      g.scene.add(this.localAv.root);
    }
    return this.localAv;
  }

  // drives every avatar and the camera; returns false once the replay is over
  update(dt, cam) {
    const A = this.active, g = this.g;
    if (!A) return false;
    if (A.wait > 0) { A.wait -= dt; if (A.wait > 0) return 'wait'; }
    const slow = A.pt > A.kill.t - SLOW_FROM && A.pt < A.kill.t + 0.15;
    const prev = A.pt;
    A.pt += dt * (slow ? SLOW : 1);
    g.hud.killcamSlow(slow);
    if (A.pt >= A.t1) { this.stop(); return false; }
    const [a, b, k] = this._frameAt(A.pt);
    for (const p of g.players.values()) {
      const av = this._avatarFor(p);
      if (!av) continue;
      const st = this._state(a, b, k, p.id);
      if (!st) { av.root.visible = false; continue; }
      st.zombie = g.ctl('isZombie', p); st.ground = g._groundY;
      av.update(dt * (slow ? SLOW : 1), st);
    }
    // replay the shots fired in this slice of time
    for (const s of this.shots) {
      if (s.t <= prev || s.t > A.pt) continue;
      const sp = g.players.get(s.id), av = sp && this._avatarFor(sp), from = av && av.root.visible ? av.muzzleWorld().toArray() : s.from;
      s.ends.forEach((e, i) => { if (s.ends.length === 1 || i % 2 === 0) g.effects.tracer(from, e, s.ends.length > 1 ? 0.6 : 1); });
      g.effects.muzzleFlash(from, 0.6);
      if (av) av.shoot();
    }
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
      cam.lookAt(eye.clone().addScaledVector(fwd, 12));
      cam.fov = (g.settings.fov || 75) * (slow ? 0.92 : 1);
    }
    return true;
  }

  dispose() { if (this.localAv) this.localAv.dispose(this.g.scene); this.localAv = null; }
}
