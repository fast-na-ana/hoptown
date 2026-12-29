// Guns on the floor (Plant & Defuse): whoever dies leaves their gun behind, and anybody can take it.
// The host keeps the list and decides who gets what; everybody else draws what they are told. Walking over a gun
// with empty hands picks it up, swapping the one you carry takes a press of the use key and leaves yours in its place.
import * as THREE from 'three';
import { PLANT, PRIMARIES, WEAPONS } from './config.js';
import { gunProp, finishLook } from './guns.js';
import { gunMat, litBy, newLight, probeAt } from './pixbox.js';

const r2 = (v) => Math.round(v * 100) / 100;
const slotOf = (w) => (PRIMARIES.includes(w) ? 'primary' : 'secondary');

export class Drops {
  constructor(mode) { this.P = mode; this.g = mode.g; this.list = []; this.n = 0; this.vis = new Map(); this.fallen = []; this.refused = new Set(); this.now = new Set(); this.took = new Set(); this.all = new Map(); this.out = 0; this.nowI = this.doneI = 0; }

  // ---------------------------------------------------------------- host
  // the gun somebody dies with: their main one, or else a sidearm better than the one everybody has. Online everybody
  // writes down who fell where with what, so a host can't lay out guns that nobody had
  fromBody(p, pos) {
    const R = this.g.ref, t = R && R.T.get(p.id), v = p.inv; if (!v || (R && !(t && R.life(t) && R.life(t).death))) return;   // (or they are in the next round already)
    const L = t && R.life(t), [a, b] = t ? R.handsAt(L, L.death.tick) : [v.primary, v.secondary], w = a || (b && b !== 'pistol' ? b : null), at = pos || this.g.posOf(p); if (!w) return;
    const f = { id: p.id, w, p: [...at], k: 0, life: L ? L.from : 0 }; if (L && this.fallen.some(o => o.id === f.id && o.life === f.life)) return; if (R) this.fallen.push(f);   // (the same death, told again with another killer)
    v[slotOf(w)] = a ? null : 'pistol';
    if ((!this.g.isHost && this.g.net) || (this.P.ph !== 'live' && this.P.ph !== 'planted' && this.P.ph !== 'post')) return;
    f.k = this.n + 1; this._put(w, this._beside(p, at), null);
  }
  // a step away from where they stood, so the gun doesn't end up under the body
  _beside(p, at) {
    const w = this.g.world; for (const a of [-0.6, 0.6, -1.6, 1.6, 0]) {
      const x = at[0] - Math.sin(p.yaw + a) * 0.85, z = at[2] - Math.cos(p.yaw + a) * 0.85; if (!w.lineOfSight([at[0], at[1] + 0.5, at[2]], [x, at[1] + 0.5, z], true)) continue;
      const h = w.raycast(x, at[1] + 0.5, z, 0, -1, 0, 0.8, true); if (h && h.t > 0.2) return [x, at[1] + 0.5 - h.t, z];
    }
    return at;
  }
  // they didn't die after all
  giveBack(p) {
    const i = this.fallen.findIndex(f => f.id === p.id), f = this.fallen[i]; if (!f) return; this.fallen.splice(i, 1); if (p.inv) p.inv[slotOf(f.w)] = f.w;
    if (this.g.isHost) { this.list = this.list.filter(o => o.k !== f.k); this.send(); this.P.econDirty = true; }
  }
  _put(w, at, m) {
    const g = this.g, down = g.world.raycast(at[0], at[1] + 0.5, at[2], 0, -1, 0, 40); if (!down) return;   // fell off the map
    let x = at[0], z = at[2], y = at[1] + 0.5 - down.t;
    // two guns never lie inside each other
    for (let k = 0; k < 8 && this.list.some(o => Math.hypot(o.p[0] - x, o.p[2] - z) < 0.7 && Math.abs(o.p[1] - y) < 1); k++) {
      const a = k * 0.785, q = [at[0] + Math.cos(a) * 0.9, at[2] + Math.sin(a) * 0.9]; if (!g.world.lineOfSight([at[0], y + 0.5, at[2]], [q[0], y + 0.5, q[1]])) continue;
      const h = g.world.raycast(q[0], y + 0.6, q[1], 0, -1, 0, 1.4); if (h) { x = q[0]; z = q[1]; y += 0.6 - h.t; }
    }
    this.list.push({ k: ++this.n, w, p: [r2(x), r2(y), r2(z)], m }); if (this.list.length > 14) this.list.shift();
    this.send();
  }
  // m: rounds left in the gun that is put down for it
  hostTake(p, k, m = null) {
    const g = this.g, i = this.list.findIndex(o => o.k === k), G = this.list[i]; if (!G || !p || !p.alive || p.afk || !p.inv || this.P.ph === 'buy') return false;
    const q = g.posOf(p), s = slotOf(G.w), old = p.inv[s]; if (old === G.w || Math.hypot(q[0] - G.p[0], q[1] - G.p[1], q[2] - G.p[2]) > PLANT.reach + (p.ms ? 0.2 : 1.4)) return false;
    this.list.splice(i, 1); if (old && old !== 'pistol') this.list.push({ k: ++this.n, w: old, p: G.p, m: Number.isFinite(m) ? Math.max(0, Math.round(m)) : null });
    this.P.applyGun(p, G.w, G.m); this.send([p.id, G.w, G.m]); this.P.econDirty = true;
    return true;
  }
  hostUpdate() {
    if (!this.list.length) return;
    for (const p of this.g.players.values()) {
      if (!p.alive || p.afk || !p.inv || p.inv.primary) continue;
      const q = this.g.posOf(p), G = this.list.find(o => slotOf(o.w) === 'primary' && Math.hypot(q[0] - o.p[0], q[2] - o.p[2]) < 1.1 && Math.abs(q[1] - o.p[1]) < 1.4);
      if (G) { this.hostTake(p, G.k); return; }
    }
  }
  send(t) { if (this.g.net && this.g.isHost) this.g.net.send('pgun', { l: this.list, t, i: this.out = Math.max(this.out, this.nowI + 100) + 1 }); }   // (whoever takes over the match goes on counting well above)
  // What the host says is lying around, and who took something. Every gun there has fallen out of somebody's hands, or was put
  // down for another one; whoever takes one was standing next to it
  onNet(d) {
    const l = (Array.isArray(d.l) ? d.l : []).filter(o => o && Number.isInteger(o.k) && WEAPONS[o.w] && !WEAPONS[o.w].melee && Array.isArray(o.p) && o.p.length === 3 && o.p.every(Number.isFinite) && !this.refused.has(o.k)).slice(0, 14);
    const T = Array.isArray(d.t) && WEAPONS[d.t[1]] ? d.t : null, g = this.g, near = (o, q) => Math.hypot(o.p[0] - q[0], o.p[2] - q[2]) < 4, by = () => T && g.players.get(T[0]), no = Math.round(+d.i) || 0; if (no < 1) return;
    const gone = () => this.list.filter(o => !l.some(n => n.k === o.k)), taken = () => { const p = by(); return p && p.inv && gone().find(o => o.w === T[1] && g._was(p, o.p, PLANT.reach + 1.6, 3)); };
    const fell = (o) => this.fallen.find(f => (!f.k || f.k === o.k) && f.w === o.w && (near(o, f.p) || g._was(g.players.get(f.id), o.p, 4, 4))), known = (o) => this.list.some(m => m.k === o.k && m.w === o.w) || !!fell(o);
    const swapped = (o) => { const G = taken(), p = by(); return !!G && near(o, G.p) && (p.owned || []).some(h => h.a === o.w || h.b === o.w); };
    // (what has been taken back in the meantime needs no proof any more, but it doesn't count either. Somebody picked it up? Then it does)
    const now = new Set(l.map(o => o.k)); if (no > this.nowI) { this.nowI = no; if (T) for (const k of this.now) if (!now.has(k)) this.took.add(k); this.now = now; } else if (T) for (const o of [...this.list, ...this.all.values()]) if (o.w === T[1] && !now.has(o.k)) this.took.add(o.k);
    // an older message that was overtaken: the newer list counts, but whoever took something still has it
    if (no < this.doneI) { if (T) g._claim(() => { const p = by(); return !!p && !!p.inv && [...this.all.values()].some(o => o.w === T[1] && g._was(p, o.p, PLANT.reach + 1.6, 3)); }, (bad) => { if (!bad && !((by().gunNo || 0) > no)) { by().gunNo = no; this.P.applyGun(by(), T[1], T[2]); } }, 'a gun that nobody dropped', 1, no); return; }
    g._claim(() => (!T || !!taken()) && l.every(o => known(o) || swapped(o) || !(this.now.has(o.k) || this.took.has(o.k))), (bad) => {
      const real = g.time < (g._unsure || 0) ? l : l.filter(o => known(o) || swapped(o));   // (just came in: I can't know yet)
      if (bad) for (const o of l) if (!real.includes(o)) this.refused.add(o.k);
      for (const o of real) { const f = !this.list.some(m => m.k === o.k) && fell(o); if (f) f.k = o.k; this.all.set(o.k, o); } this.list = real; this.doneI = Math.max(this.doneI, no); this.n = Math.max(this.n, ...l.map(o => o.k));
      if (T && !bad && by() && by().inv) { by().gunNo = no; this.P.applyGun(by(), T[1], T[2]); }
    }, 'a gun that nobody dropped', 1, no);
  }

  // ---------------------------------------------------------------- everybody
  // the gun this player could pick up from where they stand
  near(p) {
    if (!this.list.length || !p.alive || p.afk || !p.inv || this.P.ph === 'buy') return null; const q = this.g.posOf(p); let best = null, bd = PLANT.reach;
    for (const o of this.list) { if (p.inv[slotOf(o.w)] === o.w) continue; const d = Math.hypot(q[0] - o.p[0], q[1] - o.p[1], q[2] - o.p[2]); if (d < bd) { bd = d; best = o; } }
    return best;
  }
  take(p) {
    const G = this.near(p), g = this.g; if (!G) return false; const old = p.inv[slotOf(G.w)], m = old ? p.mag[old] : null;
    if (g.isHost) return this.hostTake(p, G.k, m);
    if (g.time - (this.askT || -9) > 0.4) { this.askT = g.time; g.net.send('ptake', { k: G.k, m }, g.hostId); }
    return true;
  }

  reset() { this.list = []; this.fallen = []; this.all.clear(); this._draw(); }   // a new round
  dispose() { this.list = []; this._draw(); }

  // They fall out of the hand and then just lie there, flat on their side.
  _draw() {
    const on = new Set(this.list.map(o => o.k));
    for (const [k, v] of this.vis) if (!on.has(k)) { this.g.scene.remove(v.gun); this.vis.delete(k); }
    for (const o of this.list) {
      if (this.vis.has(o.k)) continue;
      const L = newLight(); L.fin = finishLook(null); const gun = litBy(new THREE.Mesh(gunProp(o.w, PLANT.silencers[o.w] ? { muzzle: 'supp', plain: true } : null).geo, gunMat()), L);
      gun.castShadow = true; probeAt(L, o.p[0], o.p[1] + 0.3, o.p[2]);
      this.g.scene.add(gun); this.vis.set(o.k, { gun, at: this.g.time, to: this._rest(gun.geometry, o) });
    }
  }
  // how this gun comes to rest: turned some way or other, on its side, along the slope if there is one
  _rest(geo, o) {
    if (!geo.boundingBox) geo.computeBoundingBox(); const B = geo.boundingBox, yaw = o.k * 2.4, w = this.g.world, half = (B.max.z - B.min.z) / 2 - 0.05, dx = -Math.sin(yaw) * half, dz = -Math.cos(yaw) * half;
    const y = (x, z) => { const h = w.raycast(x, o.p[1] + 0.45, z, 0, -1, 0, 0.9); return h && h.t > 0.01 ? o.p[1] + 0.45 - h.t : o.p[1]; }, a = y(o.p[0] + dx, o.p[2] + dz), b = y(o.p[0] - dx, o.p[2] - dz);
    const rot = new THREE.Euler(Math.atan2(a - b, half * 2), yaw, Math.PI / 2, 'YXZ'), mid = new THREE.Vector3(B.min.x, (B.min.y + B.max.y) / 2, (B.min.z + B.max.z) / 2).applyEuler(rot);
    return { rot, pos: new THREE.Vector3(o.p[0], Math.max((a + b) / 2, o.p[1] - 0.02) + 0.005, o.p[2]).sub(mid) };
  }
  update() {
    if (!this.list.length && !this.vis.size) return; this._draw();
    for (const v of this.vis.values()) { if (v.done) continue; const a = Math.min(1, (this.g.time - v.at) / 0.3), u = 1 - a * a; v.gun.rotation.copy(v.to.rot); v.gun.rotation.z *= a; v.gun.position.copy(v.to.pos); v.gun.position.y += 0.9 * u; v.done = a >= 1; }
  }
}
