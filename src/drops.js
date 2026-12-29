// Guns on the floor (Plant & Defuse): whoever dies leaves their gun behind, and anybody can take it.
// The host keeps the list and decides who gets what; everybody else draws what they are told. Walking over a gun
// with empty hands picks it up, swapping the one you carry takes a press of the use key and leaves yours in its place.
import * as THREE from 'three';
import { PLANT, PRIMARIES, WEAPONS } from './config.js';
import { gunProp, finishLook } from './guns.js';
import { gunMat, litBy, newLight, probeAt } from './pixbox.js';
import { ringProp } from './props.js';

const r2 = (v) => Math.round(v * 100) / 100;
const slotOf = (w) => (PRIMARIES.includes(w) ? 'primary' : 'secondary');

export class Drops {
  constructor(mode) { this.P = mode; this.g = mode.g; this.list = []; this.n = 0; this.vis = new Map(); }

  // ---------------------------------------------------------------- host
  // the gun somebody dies with: their main one, or else a sidearm better than the one everybody has
  fromBody(p, pos) {
    const v = p.inv; if (!v || (this.P.ph !== 'live' && this.P.ph !== 'planted' && this.P.ph !== 'post')) return;
    const w = v.primary || (v.secondary !== 'pistol' ? v.secondary : null); if (!w) return;
    v[slotOf(w)] = v.primary ? null : 'pistol'; this._put(w, pos || this.g.posOf(p), null);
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
  send(t) { if (this.g.net && this.g.isHost) this.g.net.send('pgun', { l: this.list, t }); }
  onNet(d) {
    this.list = (Array.isArray(d.l) ? d.l : []).filter(o => o && WEAPONS[o.w] && Array.isArray(o.p) && o.p.length === 3 && o.p.every(Number.isFinite)); this.n = Math.max(this.n, ...this.list.map(o => o.k || 0));
    if (!d.t || !WEAPONS[d.t[1]]) return; const p = this.g.players.get(d.t[0]); if (p && p.inv) this.P.applyGun(p, d.t[1], d.t[2]);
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

  clear() { this.list = []; this._draw(); this.send(); }
  dispose() { this.list = []; this._draw(); }

  // They float a little above the floor and turn, with a ring under them, so you see one from across a yard.
  _draw() {
    const on = new Set(this.list.map(o => o.k));
    for (const [k, v] of this.vis) if (!on.has(k)) { this.g.scene.remove(v.gun, v.ring); v.ring.free(); this.vis.delete(k); }
    for (const o of this.list) {
      if (this.vis.has(o.k)) continue;
      const L = newLight(); L.fin = finishLook(null); const gun = litBy(new THREE.Mesh(gunProp(o.w, PLANT.silencers[o.w] ? { muzzle: 'supp', plain: true } : null).geo, gunMat()), L), ring = ringProp(0.42, '#ffd23e', 0.07, 0.02);
      gun.castShadow = true; ring.position.set(o.p[0], o.p[1] + 0.02, o.p[2]); ring.relight(1); probeAt(L, o.p[0], o.p[1] + 0.6, o.p[2]);
      this.g.scene.add(gun, ring); this.vis.set(o.k, { gun, ring, at: this.g.time, o });
    }
  }
  update() {
    if (!this.list.length && !this.vis.size) return; this._draw(); const t = this.g.time;
    for (const v of this.vis.values()) { const a = Math.min(1, (t - v.at) / 0.35), p = v.o.p; v.gun.position.set(p[0], p[1] + 0.16 + 0.34 * a + Math.sin(t * 2.2 + v.o.k) * 0.04, p[2]); v.gun.rotation.set(0, t * 1.3 + v.o.k, 0.12); }
  }
}
