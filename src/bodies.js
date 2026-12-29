// Bodies (Plant & Defuse): whoever dies stays lying there until the next round, in their own skin.
// A body is a dozen points held together at fixed distances. The points fall, bounce off the same boxes players walk
// on, and the character's parts are laid over them. It stops bullets, a hit makes it twitch and an explosion throws it.
// You can walk through one, so nobody gets stuck in a doorway. Every client works out its own.
import * as THREE from 'three';
import { Avatar, HIPS, THIGH, SHIN, FOOT, TORSO, HEAD, UPARM, FOREARM, EYES, TOP } from './avatar.js';
import { probeAt } from './pixbox.js';
import { PLAYER } from './config.js';

const DT = 1 / 60, GRAV = 18, N = 13, NAP = 0.35, LONGEST = 6;
const HIP = [0, 1], SHO = [2, 3], HED = 4, KNEE = [5, 6], ANK = [7, 8], ELB = [9, 10], HAND = [11, 12];   // the points; pairs are [left, right]
const R = [0.13, 0.13, 0.14, 0.14, 0.19, 0.09, 0.09, 0.085, 0.085, 0.075, 0.075, 0.075, 0.075];           // how fat each one is
// [a, b, distance]: the bones
const BONE = [[0, 1, 0.23], [2, 3, 0.6], [0, 2, 0.524], [1, 3, 0.524], [0, 3, 0.642], [1, 2, 0.642], [2, 4, 0.414], [3, 4, 0.414], [0, 5, 0.38], [1, 6, 0.38], [5, 7, 0.34], [6, 8, 0.34], [2, 9, 0.28], [3, 10, 0.28], [9, 11, 0.29], [10, 12, 0.29]];
// [a, b, closest, furthest]: what keeps it from folding up or doing the splits
const LIMIT = [[0, 4, 0.7, 9], [1, 4, 0.7, 9], [0, 7, 0.6, 9], [1, 8, 0.6, 9], [2, 11, 0.24, 9], [3, 12, 0.24, 9], [2, 5, 0.76, 9], [3, 6, 0.76, 9], [5, 6, 0.2, 0.55], [7, 8, 0.2, 0.85], [0, 9, 0.3, 9], [1, 10, 0.3, 9], [0, 11, 0.2, 9], [1, 12, 0.2, 9], [0, 12, 0.24, 9], [1, 11, 0.24, 9]];
// [a, b, radius]: what a bullet can hit (a and b are the points at its ends)
const SOLID = [[2, 3, 0.15], [0, 2, 0.15], [1, 3, 0.15], [0, 1, 0.14], [4, 4, 0.22], [0, 5, 0.1], [1, 6, 0.1], [5, 7, 0.09], [6, 8, 0.09], [2, 9, 0.08], [3, 10, 0.08], [9, 11, 0.075], [10, 12, 0.075]];

const _m = new THREE.Matrix4(), _h = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _p = new THREE.Vector3();

export class Bodies {
  constructor(mode) { this.g = mode.g; this.list = []; this.booms = []; }

  // takes over the character exactly as it stood; the player gets a fresh one for the next round
  add(p, killer, at, weapon) {
    const g = this.g, now = g.time, had = this.list.find(b => b.id === p.id); if (had) return had;   // (the same death, told again)
    let av = p.avatar; const pos = at || g.posOf(p), low = g.crouchOf(p), st = { pos, yaw: p.yaw, pitch: p.pitch, vel: [0, 0, 0], crouched: low, alive: true, weapon: p.weapon };
    if (av && av.litOnce && !av.dead) { p.avatar = null; g._newAvatar(p); }
    else { av = new Avatar(g.displayColor(p), p.name, g.skinOf(p), g.kitOf(p)); av.crouch = low ? 1 : 0; g.scene.add(av.root); av.update(0.016, st); }
    const b = { id: p.id, av, t: now, p: new Float64Array(N * 3), q: new Float64Array(N * 3), o: new Float64Array(N * 3), n: new Float64Array(N * 3), acc: 0, still: 0, awake: 0, on: true, c: [0, 0, 0] };
    av.tag.visible = av.gun.visible = false; if (av.gun2) av.gun2.visible = false; av.L.gone = 0; av.L.flash.set(0, 0, 0); av.root.visible = true;
    this._stand(b, pos, low);
    // the way it goes down: what it was doing, a shove away from whoever did it, and knees that give way
    const v = p.ms ? p.ms.vel : p.rvel || [0, 0, 0], hit = this.booms.filter(o => now - o.t < (weapon === 'grenade' || weapon === 'charge' ? 2 : 0.25)).slice(-1), keep = hit.length ? 0.2 : 0.6, k = killer && killer !== p ? g.posOf(killer) : null;
    let dx = Math.sin(p.yaw), dz = Math.cos(p.yaw); if (k) { const l = Math.hypot(pos[0] - k[0], pos[2] - k[2]); if (l > 0.1) { dx = (pos[0] - k[0]) / l; dz = (pos[2] - k[2]) / l; } }
    const side = (Math.random() - 0.5) * 1.6;
    for (let i = 0; i < N; i++) {
      const up = i === HED ? 3.2 : i === 2 || i === 3 ? 2.6 : i < 2 ? 1.1 : ANK.includes(i) ? 0 : 0.8, bend = KNEE.includes(i) ? 0.8 : 0, s = i === SHO[0] || i === ELB[0] ? side : i === SHO[1] || i === ELB[1] ? -side : 0;
      this._kick(b, i, Math.max(-8, Math.min(8, v[0])) * keep + dx * (up + s) - Math.sin(p.yaw) * bend, Math.max(-6, Math.min(5, v[1])) * keep, Math.max(-8, Math.min(8, v[2])) * keep + dz * (up + s) - Math.cos(p.yaw) * bend);
    }
    for (const o of hit) this._throw(b, o);
    this.list.push(b); this._lay(b, 1); return b;
  }

  // the points, read off the character where it stands. Each one starts inside the space the player filled, so none begins in a wall
  _stand(b, pos, low) {
    const a = b.av.bones, root = b.av.root, w = this.g.world; root.position.set(pos[0], pos[1], pos[2]); root.updateMatrixWorld(true); const M = root.matrixWorld, set = (i, bone, x, y, z) => { _p.set(x, y, z).applyMatrix4(_m.fromArray(a, bone * 16)).applyMatrix4(M); b.n[i * 3] = _p.x; b.n[i * 3 + 1] = _p.y; b.n[i * 3 + 2] = _p.z; };
    for (let i = 0; i < 2; i++) { set(HIP[i], THIGH[i], 0, 0, 0); set(KNEE[i], SHIN[i], 0, 0, 0); set(ANK[i], FOOT[i], 0, 0, 0); set(SHO[i], UPARM[i], 0, 0, 0); set(ELB[i], FOREARM[i], 0, 0, 0); set(HAND[i], FOREARM[i], 0, -0.29, 0); }
    set(HED, HEAD, 0, 0.21, 0); for (let i = 0; i < 6; i++) this._hold(b.n, false);
    const top = low ? PLAYER.crouchHeight : PLAYER.height;
    for (let i = 0; i < N; i++) {
      const r = R[i], k = i * 3, y = Math.max(pos[1] + r + 0.02, Math.min(pos[1] + top - r, b.n[k + 1])), mn = [pos[0] - r, y - r, pos[2] - r], mx = [pos[0] + r, y + r, pos[2] + r];
      w.sweepAxis(mn, mx, 0, b.n[k] - pos[0]); w.sweepAxis(mn, mx, 2, b.n[k + 2] - pos[2]); w.sweepAxis(mn, mx, 1, b.n[k + 1] - y);
      for (let j = 0; j < 3; j++) b.p[k + j] = b.q[k + j] = b.o[k + j] = (mn[j] + mx[j]) / 2;
    }
  }
  _kick(b, i, x, y, z) { const k = i * 3; b.q[k] -= x * DT; b.q[k + 1] -= y * DT; b.q[k + 2] -= z * DT; }
  _wake(b) { b.on = true; b.awake = 0; b.still = 0; }

  // ---------------------------------------------------------------- what pushes them
  // an explosion. Remembered for a moment: the death it causes can come in just after it
  blast(pos, radius, power) { const o = { t: this.g.time, pos: [...pos], radius, power }; this.booms = this.booms.filter(x => o.t - x.t < 2); this.booms.push(o); for (const b of this.list) this._throw(b, o); }
  _throw(b, o) {
    const P = b.p, cx = (P[0] + P[3] + P[6] + P[9]) / 4, cy = (P[1] + P[4] + P[7] + P[10]) / 4, cz = (P[2] + P[5] + P[8] + P[11]) / 4, d = Math.hypot(cx - o.pos[0], cy - o.pos[1], cz - o.pos[2]);
    if (d > o.radius || (d > 1.5 && !this.g.world.lineOfSight([o.pos[0], o.pos[1] + 0.25, o.pos[2]], [cx, cy + 0.25, cz]))) return;
    this._wake(b); const w = o.power * (1 - d / o.radius);
    for (let i = 0; i < N; i++) { const k = i * 3, x = P[k] - o.pos[0], y = P[k + 1] - o.pos[1] + 0.7, z = P[k + 2] - o.pos[2], l = Math.hypot(x, y, z) || 1, f = w * (1.25 - 0.35 * Math.min(1, l / 2)) / l; this._kick(b, i, x * f, y * f, z * f); }
  }
  // the nearest body on this line: { b, t, i }
  ray(e, d, max) {
    let best = null;
    for (const b of this.list) {
      const cx = b.c[0] - e[0], cy = b.c[1] - e[1], cz = b.c[2] - e[2], m = cx * d[0] + cy * d[1] + cz * d[2]; if (cx * cx + cy * cy + cz * cz - m * m > 2) continue;
      for (const [i, j, r] of SOLID) {
        const P = b.p, a = i * 3, c = j * 3, ux = P[c] - P[a], uy = P[c + 1] - P[a + 1], uz = P[c + 2] - P[a + 2], wx = P[a] - e[0], wy = P[a + 1] - e[1], wz = P[a + 2] - e[2];
        const uu = ux * ux + uy * uy + uz * uz, ud = ux * d[0] + uy * d[1] + uz * d[2], uw = ux * wx + uy * wy + uz * wz, dw = d[0] * wx + d[1] * wy + d[2] * wz, D = uu - ud * ud;
        const s = D > 1e-7 ? Math.max(0, Math.min(1, (ud * dw - uw) / D)) : 0, t = dw + ud * s, x = wx + ux * s - d[0] * t, y = wy + uy * s - d[1] * t, z = wz + uz * s - d[2] * t, h = r * r - x * x - y * y - z * z;
        if (h < 0) continue; const at = t - Math.sqrt(h); if (at > 0 && at < max) { max = at; best = { b, t: at, i: s < 0.5 ? i : j }; }
      }
    }
    return best;
  }
  shot(h, d, k = 1) { if (h.on !== undefined) h = h.on; if (h) this._jolt(h, d, k); }   // (.on: online the shooter says how far the bullet got; here it may just miss)
  _jolt(h, d, k) { this._wake(h.b); this._kick(h.b, h.i, d[0] * 5 * k, d[1] * 5 * k + 0.8, d[2] * 5 * k); }

  // ---------------------------------------------------------------- the physics
  // pull the points back to their distances; soft = also the limits on how far joints go
  _hold(n, soft = true) {
    const pull = (a, b, want) => { a *= 3; b *= 3; const x = n[b] - n[a], y = n[b + 1] - n[a + 1], z = n[b + 2] - n[a + 2], l = Math.hypot(x, y, z) || 1e-6, f = (l - want) / l / 2; n[a] += x * f; n[a + 1] += y * f; n[a + 2] += z * f; n[b] -= x * f; n[b + 1] -= y * f; n[b + 2] -= z * f; };
    for (const [a, b, d] of BONE) pull(a, b, d);
    if (!soft) return;
    for (const [a, b, lo, hi] of LIMIT) { const l = Math.hypot(n[b * 3] - n[a * 3], n[b * 3 + 1] - n[a * 3 + 1], n[b * 3 + 2] - n[a * 3 + 2]); if (l < lo) pull(a, b, lo); else if (l > hi) pull(a, b, hi); }
    // knees bend forward, elbows bend back
    this._front(n, _z); for (let s = 0; s < 2; s++) { this._joint(n, HIP[s], KNEE[s], ANK[s], -1); this._joint(n, SHO[s], ELB[s], HAND[s], 1); }
  }
  // out = the character's back direction
  _front(n, out) { _x.set(n[9] - n[6], n[10] - n[7], n[11] - n[8]); _y.set(n[6] + n[9] - n[0] - n[3], n[7] + n[10] - n[1] - n[4], n[8] + n[11] - n[2] - n[5]); return out.crossVectors(_x, _y).normalize(); }
  _joint(n, a, m, e, way) {
    a *= 3; m *= 3; e *= 3; const s = ((n[m] - (n[a] + n[e]) / 2) * _z.x + (n[m + 1] - (n[a + 1] + n[e + 1]) / 2) * _z.y + (n[m + 2] - (n[a + 2] + n[e + 2]) / 2) * _z.z) * way; if (s >= 0) return;
    const f = -s * way * 0.4; for (const [i, k] of [[m, f], [a, -f / 2], [e, -f / 2]]) { n[i] += _z.x * k; n[i + 1] += _z.y * k; n[i + 2] += _z.z * k; }
  }
  _step(b) {
    const { p, q, n, o } = b, w = this.g.world; o.set(p); let most = 0;
    for (let i = 0; i < N * 3; i++) n[i] = p[i] + Math.max(-0.3, Math.min(0.3, (p[i] - q[i]) * 0.985)) - (i % 3 === 1 ? GRAV * DT * DT : 0);
    for (let k = 0; k < 6; k++) this._hold(n);
    for (let i = 0; i < N; i++) {
      const r = R[i], k = i * 3, mn = [p[k] - r, p[k + 1] - r, p[k + 2] - r], mx = [p[k] + r, p[k + 1] + r, p[k + 2] + r], hit = [false, false, false];
      for (const ax of [1, 0, 2]) hit[ax] = !!w.sweepAxis(mn, mx, ax, n[k + ax] - p[k + ax]).hit;
      for (let j = 0; j < 3; j++) { const x = (mn[j] + mx[j]) / 2, v = x - p[k + j]; q[k + j] = x - (hit[j] ? 0 : hit[1] ? v * 0.72 : v); p[k + j] = x; most = Math.max(most, Math.abs(v)); }   // the floor takes the speed out of it
    }
    b.awake += DT; b.still = most < 0.0025 ? b.still + DT : 0;
    if (b.still > NAP || b.awake > LONGEST) { b.on = false; o.set(p); q.set(p); }
  }

  // ---------------------------------------------------------------- drawing
  // lay the character's parts over the points
  _lay(b, k) {
    const { p, o, n, av } = b, a = av.bones, rt = av.root; for (let i = 0; i < N * 3; i++) n[i] = o[i] + (p[i] - o[i]) * k;
    const X = (n[0] + n[3]) / 2, Y = (n[1] + n[4]) / 2, Z = (n[2] + n[5]) / 2, at = (i, v) => v.set(n[i * 3] - X, n[i * 3 + 1] - Y, n[i * 3 + 2] - Z), put = (bone, M) => M.toArray(a, bone * 16);
    b.c[0] = X; b.c[1] = Y; b.c[2] = Z; rt.position.set(X, Y, Z); rt.rotation.set(0, 0, 0);
    // a frame whose Y runs along `y`, X as close to `x` as it can be
    const frame = (x, y, org, M) => { const yy = _b.copy(y).normalize(), xx = _c.copy(x).addScaledVector(yy, -x.dot(yy)); if (xx.lengthSq() < 1e-6) xx.set(yy.y, -yy.x, 0.01); xx.normalize(); return M.makeBasis(xx, yy, _a.crossVectors(xx, yy)).setPosition(org.x, org.y, org.z); };
    const h = [at(0, new THREE.Vector3()), at(1, new THREE.Vector3())], s = [at(2, new THREE.Vector3()), at(3, new THREE.Vector3())], hx = h[1].clone().sub(h[0]), sx = s[1].clone().sub(s[0]), sm = s[0].clone().add(s[1]).multiplyScalar(0.5), up = sm.clone().normalize();
    put(HIPS, frame(hx, up, _p.copy(up).multiplyScalar(0.045), _m)); frame(sx, up, _p.copy(sm).addScaledVector(up, -0.385), _h); put(TORSO, _h);
    const neck = new THREE.Vector3(0, 0.46, 0).applyMatrix4(_h), hd = at(HED, new THREE.Vector3()).sub(neck); frame(sx, hd, neck, _h); put(HEAD, _h);
    put(EYES, _m.makeScale(1, 0.25, 1).setPosition(0, 0.215, 0).premultiply(_h)); put(TOP, _m.makeTranslation(0, 0.42, 0).premultiply(_h));
    const seg = (bone, from, to, x) => frame(x, _y.copy(from).sub(to), from, _m).toArray(a, bone * 16);
    for (let i = 0; i < 2; i++) {
      const kn = at(KNEE[i], new THREE.Vector3()), an = at(ANK[i], new THREE.Vector3()), el = at(ELB[i], new THREE.Vector3()), ha = at(HAND[i], new THREE.Vector3());
      seg(THIGH[i], h[i], kn, hx); seg(SHIN[i], kn, an, hx); seg(UPARM[i], s[i], el, sx); seg(FOREARM[i], el, ha, sx);
      // feet hang loose, but never with the toes in the floor
      for (const f of [0.45, 0.8, 1.15, 1.45]) { frame(hx, _y.copy(kn).sub(an), an, _h).multiply(_m.makeRotationX(-f)); _p.set(0, 0, -0.2).applyMatrix4(_h); if (_p.y > an.y - 0.06) break; }
      put(FOOT[i], _h);
    }
  }
  update(dt) {
    if (!this.list.length) return; const show = !this.g.kcDriving;
    for (const b of [...this.list]) { const p = this.g.players.get(b.id); if (b.p[1] < -30 || (p && p.alive)) this.remove(b.id); }   // fell off the map, or it turned out they didn't die after all
    for (const b of this.list) {
      if (show) b.av.root.visible = true; if (!b.on && b.drawn) continue;
      b.acc = Math.min(b.acc + dt, DT * 4); while (b.on && b.acc >= DT) { b.acc -= DT; this._step(b); }
      this._lay(b, b.on ? b.acc / DT : 1); b.drawn = !b.on;
      const L = b.av.L, W = b.L || (b.L = b.av.want); if (W) { probeAt(W, b.c[0], b.c[1] + 0.5, b.c[2]); L.probe.lerp(W.probe, b.on ? 1 - Math.exp(-dt * 9) : 1); }
    }
  }

  // a replay shows the death itself; the body is only there once it has happened
  replay(A) { for (const b of this.list) b.av.root.visible = b.t < A.t0 || A.pt > b.t + 0.9; }
  // does this player's body take their place in the picture?
  covers(id) { return this.list.some(b => b.id === id && b.av.root.visible); }
  shadows(B, floor) { for (const b of this.list) if (b.av.root.visible) for (const i of [HIP[0], SHO[0], HED]) { const k = i * 3, j = i === HED ? k : k + 3, x = (b.p[k] + b.p[j]) / 2, y = (b.p[k + 1] + b.p[j + 1]) / 2, z = (b.p[k + 2] + b.p[j + 2]) / 2; if (!b.fl || b.on) b.fl = floor(x, y, z); B.add(x, b.fl, z, Math.max(0, y - 0.2 - b.fl)); } }

  remove(id) { for (const b of this.list) if (b.id === id) b.av.dispose(this.g.scene); this.list = this.list.filter(b => b.id !== id); }
  clear() { for (const b of this.list) b.av.dispose(this.g.scene); this.list = []; this.booms = []; }
}
