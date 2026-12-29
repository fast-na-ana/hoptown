// What the bots of a team plan together in Plant & Defuse. bots.js does the walking, aiming and shooting; this decides
// where everybody should be and why. Only the host runs it.
//
// Nobody walks in a bunch. Every attacker gets a way of their own to the site (the short one, through the middle, the long way
// round) and most rounds one of them goes to the other site instead, to keep the defenders there busy and come in from behind.
// They stop out of sight, each on their own side, then go in at the same moment behind smoke and a flash, and cover whoever plants.
// Defenders split over both sites and each watches a different way in, from high up or far off where the map allows it. They come
// over when the other site is really being hit, not at the first shot, and take a planted charge back from several sides at once.
//
// Nobody here knows more than a player would: bots learn where enemies are from what one of them sees, and from who dies where.
import { PLANT, GRENADE, SMOKE, FLASH, WEAPONS, PRIMARIES } from './config.js';
import { THROW } from './utility.js';

const BLAST = 6.8;                                  // two people further apart than this don't die to the same grenade
const RUN = 6.2;                                    // metres a second, for "can I still make it"
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const yawTo = (a, b) => Math.atan2(-(b[0] - a[0]), -(b[2] - a[2]));
const turn = (a, b) => { let d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };

export class Tactics {
  constructor(mode) { this.P = mode; this.g = mode.g; this.vis = []; this.warm = 0; this.reset(); }

  reset() {
    this.floods = new Map(); this.spots = new Map(); this.home = new Map(); this.at = 0; this.stage = 'gather'; this.first = 0; this.t0 = this.g.time;
    this.heat = { A: new Map(), B: new Map() }; this.focus = null; this.moveAt = new Map(); this.back = 'gather'; this.defuser = null; this.fetch = this.lost = null; this.save = false; this.leave = new Map(); this.saveAt = 0; this.goAt = 0; this.used = new Set(); this.busy = new Map(); this.plantAt = 0;
    this.lanes = new Map(); this.lurk = new Set(); this.cast = false; this.slot = new Map(); this.waysTo = {}; this.solid = this.g.brk.solidCount;
  }

  // ---------------------------------------------------------------- the map
  get N() { return this.g.map.nav.nodes; }
  node(pos) {
    const c = []; this.N.forEach((n, i) => { const d = Math.hypot(n.p[0] - pos[0], (n.p[1] - pos[1]) * 2.5, n.p[2] - pos[2]); if (d < 14) c.push([d, i]); }); c.sort((a, b) => a[0] - b[0]);
    for (const [, i] of c.slice(0, 5)) if (this.g.world.lineOfSight([pos[0], pos[1] + 0.8, pos[2]], [this.N[i].p[0], this.N[i].p[1] + 0.8, this.N[i].p[2]])) return i;
    return c.length ? c[0][1] : 0;
  }
  // which places can be seen from which. Slow to work out, so it is done a little every frame during the warm-up
  seen(i) {
    if (this.vis[i]) return this.vis[i]; const N = this.N, a = N[i].p, s = new Set();
    for (let j = 0; j < N.length; j++) { const b = N[j].p; if (j !== i && dist(a, b) < 36 && (this.vis[j] ? this.vis[j].has(i) : this.g.world.lineOfSight([a[0], a[1] + 1.5, a[2]], [b[0], b[1] + 1.3, b[2]]))) s.add(j); }
    return (this.vis[i] = s);
  }
  prepare() { for (let k = 0; k < 2 && this.warm < this.N.length; k++) this.seen(this.warm++); }
  // walking distance from one place to everywhere, and the way there
  flood(i) {
    let F = this.floods.get(i); if (F) return F;
    const N = this.N, d = new Float32Array(N.length).fill(1e9), par = new Int16Array(N.length).fill(-1), open = new Set([i]); d[i] = 0;
    while (open.size) {
      let c = -1; for (const j of open) if (c < 0 || d[j] < d[c]) c = j; open.delete(c);
      for (const j of N[c].links) { if (N[c].blk && this.g.brk.edgeBlocked(c, j)) continue; const t = d[c] + dist(N[c].p, N[j].p); if (t < d[j] - 1e-4) { d[j] = t; par[j] = c; open.add(j); } }
    }
    this.floods.set(i, F = { d, par }); return F;
  }
  walk(a, b) { return this.flood(this.node(b)).d[this.node(a)]; }
  // Standing at node i and expecting people to come from `from` on their way to `to`: the places where they come into view.
  entries(i, from, to) {
    const F = this.flood(from), B = this.flood(to), S = this.seen(i), here = this.N[i].p, out = [];
    for (const v of S) { const p = this.N[v].p, par = F.par[v]; if (par < 0 || S.has(par) || par === i || dist(p, here) < 4.5) continue; out.push({ p, yaw: yawTo(here, p), cost: F.d[v] + B.d[v] - F.d[to] }); }
    out.sort((a, b) => a.cost - b.cost); const pick = []; for (const e of out) if (e.cost < 26 && pick.length < 3 && !pick.some(x => turn(x.yaw, e.yaw) < 0.35)) pick.push(e);
    return pick;
  }

  // The way from one node to another when some places cost extra (mul). `list` is the nodes on it, `len` its real length
  route(a, b, mul) {
    const N = this.N, d = new Float32Array(N.length).fill(1e9), par = new Int16Array(N.length).fill(-1), open = new Set([a]); d[a] = 0;
    while (open.size) {
      let c = -1; for (const j of open) if (c < 0 || d[j] < d[c]) c = j; open.delete(c); if (c === b) break;
      for (const j of N[c].links) { if (N[c].blk && this.g.brk.edgeBlocked(c, j)) continue; const t = d[c] + dist(N[c].p, N[j].p) * (mul ? (mul[c] + mul[j]) / 2 : 1); if (t < d[j] - 1e-4) { d[j] = t; par[j] = c; open.add(j); } }
    }
    if (d[b] > 1e8) return null; const list = [b]; let i = b, len = 0; while (par[i] >= 0) { len += dist(N[i].p, N[par[i]].p); i = par[i]; list.unshift(i); } return { list, len };
  }
  // what every place costs when you would rather not walk where these other ways already go
  _crowd(ways, k) {
    const N = this.N, m = new Float32Array(N.length).fill(1);
    for (const w of ways) for (let i = 0; i < N.length; i++) if (w.some(j => Math.abs(N[j].p[1] - N[i].p[1]) < 3 && Math.hypot(N[j].p[0] - N[i].p[0], N[j].p[2] - N[i].p[2]) < BLAST)) m[i] += k;
    return m;
  }
  // a way that keeps clear of the others, unless that would be a silly detour
  _apart(a, b, others) {
    const short = this.route(a, b); if (!short || !others.length) return short;
    for (const k of [2.2, 1, 0.4]) { const w = this.route(a, b, this._crowd(others, k)); if (w && w.len < short.len * 1.8 + 8) return w; }
    return short;
  }
  // three different ways the attackers can come to a site
  ways(s) {
    if (this.waysTo[s]) return this.waysTo[s]; const a = this.node(this.P.cfg.attack[0]), b = this.node(this.mark(s)), out = [];
    for (let k = 0; k < 3; k++) { const w = this._apart(a, b, out); if (w) out.push(w.list); } return (this.waysTo[s] = out);
  }
  _mates(b) { return this.g.bots.filter(o => o !== b && o.p.team === b.p.team && o.p.alive && !o.p.afk); }
  // This bot's own way to `c`. It keeps it for as long as the errand (key) is the same
  lane(b, key, c) {
    const was = this.lanes.get(b.p.id); if (was && was.key === key) return was.list;
    const w = this._apart(this.node(b.p.ms.pos), this.node(c), this._mates(b).map(o => this.lanes.get(o.p.id)).filter(Boolean).map(l => l.list)), list = w ? w.list : [this.node(b.p.ms.pos)];
    this.lanes.set(b.p.id, { key, list }); return list;
  }
  // bots.js asks how to walk somewhere: along their own way if they have one, and not on top of the others
  path(b, from, to) {
    if (b.urgent && this.P.ph === 'planted') return null; const own = this.lanes.get(b.p.id), m = this._crowd(this._mates(b).map(o => this.lanes.get(o.p.id)).filter(Boolean).map(l => l.list), 0.5);
    if (own) for (const i of own.list) m[i] *= 0.4; const w = this.route(from, to, m); return w && w.list;
  }
  // the spots the rest of the team is in or on the way to
  _taken(b) { return [...this.spots].filter(([id]) => { const o = this.g.players.get(id); return id !== b.p.id && o && o.alive && o.team === b.p.team; }).map(([, s]) => s.pos); }
  // the closest place to node i that is fine for this and that nobody else is standing next to
  _free(b, i, fine) {
    const T = this._taken(b), ok = (j) => !T.some(q => dist(q, this.N[j].p) < BLAST); if (ok(i)) return i;
    const F = this.flood(i); let best = i, bd = 18; for (let j = 0; j < this.N.length; j++) if (F.d[j] < bd && !this.N[j].id.includes('pad') && fine(j) && ok(j)) { bd = F.d[j]; best = j; } return best;
  }

  // ---------------------------------------------------------------- places to stand
  // A spot for this bot that has an eye on `c`, between lo and hi metres from it, with as little open ground around as possible.
  // from: where the enemy is expected to come from. It keeps the spot until it is asked for another job (key).
  spot(b, key, c, lo, hi, from) {
    const was = this.spots.get(b.p.id); if (was && was.key === key) return was;
    const N = this.N, w = b.p.inv && b.p.inv.primary, W = w && WEAPONS[w], want = W && (W.scope || W.marksman) ? hi : W && W.pellets ? lo + 1.5 : (lo + hi) / 2;
    const to = this.node(c), me = this.flood(this.node(b.p.ms.pos)), taken = this._taken(b);
    const F = from.length ? this.flood(this.node(from[0])) : null; let best = null, bv = 1e9;
    for (let i = 0; i < N.length; i++) {
      const p = N[i].p, d = dist(p, c); if (d < lo || d > hi || me.d[i] > 1e8 || N[i].id.includes('pad') || taken.some(q => dist(q, p) < 3.5)) continue;
      if (!this.g.world.lineOfSight([p[0], p[1] + 1.5, p[2]], [c[0], c[1] + 0.7, c[2]])) continue;
      const v = this.seen(i).size * 0.05 + Math.abs(d - want) * 0.16 + me.d[i] * 0.035 + (F ? Math.max(0, F.d[to] - F.d[i] - 1) * 0.22 : 0) + Math.random() * 1.6 + this._space(p, taken, c) - (key[0] === 'g' ? 0 : this._high(p, c));   // the far side of it, seen from them, not out in front
      if (v < bv) { bv = v; best = i; }
    }
    const s = { key, pos: best === null ? c : N[best].p, watch: [] };
    if (best !== null) { for (const f of from) for (const e of this.entries(best, this.node(f), to)) if (!s.watch.some(y => turn(y, e.yaw) < 0.35)) s.watch.push(e.yaw); s.watch.push(yawTo(s.pos, c)); }
    this.spots.set(b.p.id, s); return s;
  }
  // How bad it is to stand here with the others where they are: close together, or looking at the same thing from the same side
  _space(p, taken, c) { let v = 0; for (const q of taken) { v += Math.max(0, BLAST + 1.5 - dist(q, p)) * 0.8; if (c && dist(q, c) < 20 && turn(yawTo(c, p), yawTo(c, q)) < 0.7) v += 1.5; } return v; }
  _high(p, c) { return Math.min(2.4, Math.max(0, p[1] - c[1]) * 0.8); }
  // A defender's place: it looks at one of the ways in, some way before the site, from cover, from high up if there is such a place,
  // and never closer to the attackers than the piece of road it watches
  guard(b, s) {
    const k = this.slot.get(b.p.id) || 0, key = 'def' + s + k, was = this.spots.get(b.p.id); if (was && was.key === key && (this.g.time < was.till || b.lastSeenT > this.g.time - 8)) return was;
    const N = this.N, m = this.mark(s), W = this.ways(s), way = W[k % W.length]; if (!way) return this.spot(b, key, m, 4, 17, [this.P.cfg.attack[0]]);
    const w = b.p.inv && b.p.inv.primary, G = w && WEAPONS[w], want = G && (G.scope || G.marksman) ? 24 : G && G.pellets ? 8 : 14, near = this.flood(this.node(m)), A = this.flood(this.node(this.P.cfg.attack[0])), me = this.flood(this.node(b.p.ms.pos)), taken = this._taken(b);
    const road = way.filter(i => near.d[i] > 5 && near.d[i] < 19); let best = null, bv = 1e9, look = null;
    for (let i = 0; i < N.length; i++) {
      const p = N[i].p; if (near.d[i] > 20 || me.d[i] > 1e8 || N[i].id.includes('pad') || taken.some(q => dist(q, p) < 3.5) || (was && dist(was.pos, p) < 3)) continue; const S = this.seen(i); let r = null, rv = 1e9;
      for (const j of road) { const d = dist(N[j].p, p); if (d < 6 || d > 32 || !S.has(j) || A.d[i] < A.d[j] + 3) continue; const v = Math.abs(d - want) * 0.14; if (v < rv) { rv = v; r = j; } } if (r === null) continue;
      const v = rv + S.size * 0.04 + near.d[i] * 0.07 + this._space(p, taken, m) - this._high(p, m) + Math.random() * 2.2; if (v < bv) { bv = v; best = i; look = r; }
    }
    if (best === null) return this.spot(b, key, m, 4, 17, [this.P.cfg.attack[0]]);
    const at = { key, pos: N[best].p, watch: [yawTo(N[best].p, N[look].p)], till: this.g.time + 16 + Math.random() * 16 };   // nobody stares at the same corner for a whole round
    for (const e of this.entries(best, this.node(this.P.cfg.attack[0]), this.node(m))) if (!at.watch.some(y => turn(y, e.yaw) < 0.35)) at.watch.push(e.yaw);
    this.spots.set(b.p.id, at); return at;
  }
  hold(s) { return { pos: s.pos, urgent: false, post: s }; }
  // out of the blast, by the shortest way
  escape(b, c) {
    const was = this.spots.get(b.p.id); if (was && was.key === 'run') return { pos: was.pos, urgent: true };
    const me = this.flood(this.node(b.p.ms.pos)); let best = null, bd = 1e9; this.N.forEach((n, i) => { if (dist(n.p, c) > PLANT.blastRadius + 2 && me.d[i] < bd) { bd = me.d[i]; best = n.p; } });
    if (!best) return null; this.spots.set(b.p.id, { key: 'run', pos: best, watch: [] }); return { pos: best, urgent: true };
  }

  // ---------------------------------------------------------------- throwing
  // Where to aim so that it goes off as close to `to` as possible: try a few arcs, the same way the real one flies.
  aim(p, kind, to) {
    const W = this.g.world, eye = this.g.eyeOf(p), y0 = yawTo(eye, to), fuse = kind === 'smoke' ? SMOKE.fuse : kind === 'flash' ? FLASH.fuse : GRENADE.fuse, dt = 1 / 25; let best = null, bd = 1e9;
    for (const pitch of [-0.12, 0.05, 0.2, 0.36, 0.55, 0.78, 1]) {
      const f = this.g.forward(y0, pitch), at = [eye[0] + f[0] * 0.5, eye[1] + f[1] * 0.5 - 0.1, eye[2] + f[2] * 0.5], v = [f[0] * GRENADE.throwSpeed, f[1] * GRENADE.throwSpeed + GRENADE.upBoost, f[2] * GRENADE.throwSpeed];
      for (let t = 0; t < fuse; t += dt) {
        v[1] -= GRENADE.gravity * dt; const mn = [at[0] - 0.1, at[1] - 0.1, at[2] - 0.1], mx = [at[0] + 0.1, at[1] + 0.1, at[2] + 0.1];
        for (const a of [0, 1, 2]) if (W.sweepAxis(mn, mx, a, v[a] * dt).hit) { v[a] *= -GRENADE.restitution; if (a === 1) { v[0] *= 0.75; v[2] *= 0.75; } }
        for (const a of [0, 1, 2]) at[a] = (mn[a] + mx[a]) / 2;
        if (kind === 'smoke' && t > 0.5 && Math.hypot(...v) < 1.3) break;
      }
      const d = dist(at, to); if (d < bd) { bd = d; best = { yaw: y0, pitch, d }; }
    }
    return best;
  }
  // lower difficulties forget about their grenades more often
  use(b, kind, to, near) {
    const p = b.p; if (!(p[THROW[kind].has] > 0) || this.g.time < (b.nextNade || 0) || Math.random() > 0.5 + b.d.nade * 3) return false;
    const a = this.aim(p, kind, to); if (!a || a.d > near) return false;
    if (!this.g.throwGrenade(p, a.yaw, a.pitch, kind)) return false;
    b.nextNade = this.g.time + 1.6; if (!b.target) b.alertYaw = a.yaw; return true;
  }
  // one of these bots throws it, whoever stands best for it
  oneOf(bots, kind, to, near) { for (const b of bots) if (this.use(b, kind, to, near)) return true; return false; }

  // ---------------------------------------------------------------- what the team knows
  sites() { return this.g.map.plant.sites; }
  mark(id) { return this.sites().find(s => s.id === id).mark; }
  closest(pos, lim = 24) { let r = null, bd = lim; for (const s of this.sites()) { const d = Math.hypot(pos[0] - s.mark[0], pos[2] - s.mark[2]); if (d < bd) { bd = d; r = s.id; } } return r; }
  onDeath(v, k, pos) {
    const P = this.P; if (!k || v.team !== P.def) return;
    const s = this.closest(pos || this.g.posOf(v)); if (s) { this.heat[s].set(k.id, this.g.time + 4); this.heat[s].set('d' + v.id, this.g.time + 4); }
  }

  update() {
    const g = this.g, P = this.P, t = g.time; if (this.warm < this.N.length) this.prepare();
    if (t < this.at || (P.ph !== 'live' && P.ph !== 'planted')) return; this.at = t + 0.35;
    const n = g.brk.solidCount; if (n !== this.solid || this.floods.size > 260) { this.solid = n; this.floods.clear(); this.waysTo = {}; }   // a door opened or a wall came down: other ways round
    const bots = (team) => g.bots.filter(b => b.p.team === team && b.p.alive && !b.p.afk), A = bots(P.atk), D = bots(P.def);
    for (const b of A.concat(D)) this._guns(b);
    for (const b of D) if (b.target && b.target.alive) { const at = g.posOf(b.target), s = this.closest(at, 22); if (s) this.heat[s].set(b.target.id, t + (P.ch.c === b.target.id ? 9 : 6)); }
    for (const b of A.concat(D)) this._pressure(b);
    if (P.ph === 'live') { this._attack(A); this._defend(D); } else { this._retake(D); }
  }
  // take a gun from the floor when it is worth it
  _guns(b) {
    const p = b.p, D = this.P.drops, near = D.near(p); b.gunAt = null; if (!D.list.length || !p.inv || b.target) return;
    const worth = (w) => PLANT.prices[w] || 0, have = p.inv.primary ? worth(p.inv.primary) : 0, better = (o) => PRIMARIES.includes(o.w) && worth(o.w) > have + (have ? 900 : 0);
    if (near && better(near)) { D.hostTake(p, near.k, p.inv.primary ? p.mag[p.inv.primary] : null); return; }
    const hurry = this.P.ph === 'planted' && p.team === this.P.def; let bd = hurry ? 5 : have ? 8 : 15;
    for (const o of D.list) { const d = dist(o.p, p.ms.pos); if (d < bd && better(o)) { bd = d; b.gunAt = o.p; } }
  }
  // somebody just went out of sight behind a corner: flash them out
  _pressure(b) {
    const t = this.g.time; if (b.target || !b.lastSeen || t - b.lastSeenT < 0.4 || t - b.lastSeenT > 2.5 || b.p.flashes <= 0) return;
    const d = dist(b.lastSeen, b.p.ms.pos); if (d > 7 && d < 22 && Math.random() < 0.3 && this.use(b, 'flash', [b.lastSeen[0], b.lastSeen[1] + 1, b.lastSeen[2]], 4)) b.nextNade = t + 5;
  }

  _attack(A) {
    const g = this.g, P = this.P, t = g.time, c = P.ch.s === 'carried' && g.players.get(P.ch.c);
    // a person with the charge decides where to go, everybody else follows
    if (!this.cast && A.length) this._cast(A, c);
    if (c && !c.isBot && c.alive) { const at = g.posOf(c), a = this.walk(at, this.mark('A')), b = this.walk(at, this.mark('B')), s = a < b * 0.62 ? 'A' : b < a * 0.62 ? 'B' : P.targetSite; if (s !== P.targetSite) { P.targetSite = s; this.spots.clear(); this.lanes.clear(); this.stage = 'gather'; this.first = 0; } }
    // the one closest to a dropped charge gets it
    this.fetch = null; if (P.ch.s === 'dropped') { let bd = 1e9; const F = this.flood(this.node(P.ch.p)); for (const q of P._alive(P.atk)) { const d = F.d[this.node(g.posOf(q))] + (q.isBot ? 0 : 4); if (d < bd) { bd = d; this.fetch = q.id; } } }
    const all = A; A = A.filter(b => !this.lurk.has(b.p.id)); if (!A.length) { A = all; this.lurk.clear(); }
    if (this.stage !== 'gather') { this._entrySmoke(A); return; } if (!A.length) return;
    const F = this.flood(this.node(this.mark(P.targetSite))), far = (q) => F.d[this.node(g.posOf(q))], arrived = A.filter(b => { const s = this.spots.get(b.p.id); return far(b.p) < 14 || (s && s.key[0] === 'g' && dist(b.p.ms.pos, s.pos) < 3); });
    if (arrived.length && !this.first) this.first = t;
    const human = c && !c.isBot && c.alive && far(c) < 17, fight = A.some(b => b.target && far(b.p) < 24), late = P.t < 38;
    if (arrived.length < A.length && !(this.first && t - this.first > 9) && !human && !fight && !late) return;
    this.stage = 'go'; this.goAt = t; this.spots.clear();
    const m = this.mark(P.targetSite); this.oneOf(arrived.length ? arrived : A, 'flash', [m[0], m[1] + 1.2, m[2]], 7); this._entrySmoke(A);
  }
  // Who does what this round. With four or more, most rounds somebody goes to the other site alone; everybody else goes to the
  // site the charge goes to, each their own way
  _cast(A, c) {
    this.cast = true; this.lurk.clear(); const free = A.filter(b => !c || b.p.id !== c.id).sort(() => Math.random() - 0.5), n = this.P._alive(this.P.atk).length;
    if (n >= 3 && Math.random() < (n > 3 ? 0.75 : 0.35)) { this.lurk.add(free[0].p.id); if (n > 5 && free[1]) this.lurk.add(free[1].p.id); }
    // whoever carries the charge picks first and gets the short way, one of the others takes the longest
    for (const b of A.slice().sort((x, y) => (c && y.p.id === c.id ? 1 : 0) - (c && x.p.id === c.id ? 1 : 0))) { const s = this.goal(b); this.lane(b, 'to' + s, this.mark(s)); }
  }
  // the site this attacker is on the way to
  goal(b) { const t = this.P.targetSite; return this.lurk.has(b.p.id) ? (t === 'A' ? 'B' : 'A') : t; }
  // Smoke for whoever plants: in the way the defenders would come and look from, or else on the mark itself. From behind a wall there
  // is no throw to be had, so they keep trying for a few seconds while they move in, one bot at a time
  _entrySmoke(A) {
    const P = this.P, t = this.g.time; if (this.used.has('smoke') || P.ch.s !== 'carried' || t - this.goAt > 9) return; const w = A.filter(b => b.p.smokes > 0); if (!w.length) return;
    const b = w[(this.turn = (this.turn || 0) + 1) % w.length], m = this.mark(P.targetSite), i = this.node(m), e = this.entries(i, this.node(P.cfg.defend[0]), i)[0]; if (dist(b.p.ms.pos, m) > 24) return;
    const k = e ? Math.min(1, 8 / dist(e.p, m)) : 0, at = e && this.turn % 2 ? [m[0] + (e.p[0] - m[0]) * k, m[1] + (e.p[1] - m[1]) * k + 0.3, m[2] + (e.p[2] - m[2]) * k] : [m[0], m[1] + 0.3, m[2]];
    if (this.use(b, 'smoke', at, 4)) this.used.add('smoke');
  }
  gatherAt() { return 25; }
  _gather(b, site = this.P.targetSite) {
    // the place on this bot's own way to the site that is about the right distance and that can be seen from as little of the site as possible
    const m = this.mark(site), key = 'g' + site, was = this.spots.get(b.p.id); if (was && was.key === key) return was;
    const to = this.node(m), F = this.flood(to), S = this.seen(to), T = this._taken(b), close = (j) => dist(this.N[j].p, m) < 14, seen = (j) => { let n = 0; for (const v of this.seen(j)) if (close(v)) n++; return n; };
    const L = this.lane(b, 'to' + site, m); let i = L[0], bv = 1e9; for (const j of L) { if (F.d[j] < 12 && bv < 1e9) continue; const v = Math.abs(F.d[j] - this.gatherAt()) * 0.35 + seen(j) + (S.has(j) ? 4 : 0) + this._space(this.N[j].p, T) * 0.6; if (v < bv) { bv = v; i = j; } }
    const at = this._free(b, i, (j) => F.d[j] > 12 && !S.has(j) && seen(j) < 3), s = { key, pos: this.N[at].p, watch: this.entries(at, this.node(this.P.cfg.defend[0]), to).map(e => e.yaw) };
    this.spots.set(b.p.id, s); return s;
  }

  _defend(D) {
    const P = this.P, t = this.g.time;
    // two and two. A little later, when people have picked a site for themselves, one bot evens it out
    const n = { A: 0, B: 0 }, fill = () => { for (const b of [...D].sort(() => Math.random() - 0.5)) { if (this.home.has(b.p.id)) continue; const s = n.A === n.B ? (Math.random() < 0.5 ? 'A' : 'B') : n.A < n.B ? 'A' : 'B'; n[s]++; this.home.set(b.p.id, s); this._slot(b, D); } };
    if (!this.home.size) { this.evenAt = t + 7; fill(); }
    else if (this.evenAt && t > this.evenAt) {
      this.evenAt = 0; if (!this.focus) { for (const b of D) n[this.home.get(b.p.id)]++; for (const q of P._alive(P.def)) if (!q.isBot && !q.afk) { const s = this.closest(this.g.posOf(q)); if (s) n[s]++; }
        const more = n.A > n.B + 1 ? 'A' : n.B > n.A + 1 ? 'B' : null, b = more && D.find(x => this.home.get(x.p.id) === more && !x.target); if (b) { this.home.set(b.p.id, more === 'A' ? 'B' : 'A'); this._slot(b, D); } }
    }
    const hot = (s) => { let n = 0; for (const [id, e] of this.heat[s]) if (e > t) n += id === P.ch.c ? 2 : 1; else this.heat[s].delete(id); return n; }, a = hot('A'), b = hot('B');
    // one enemy at a site is no reason to leave the other one: wait for a second, or for the charge
    const near = this.walk(this.mark('A'), this.mark('B')) < 60, lim = 2, f = a >= lim && a > b ? 'A' : b >= lim && b > a ? 'B' : null;
    if (!a && !b) this.leave.clear();
    if (!f) return; if (f !== this.focus) { this.focus = f; this.moveAt.clear(); }
    const away = D.filter(x => this.home.get(x.p.id) !== f), here = D.filter(x => this.home.get(x.p.id) === f && !x.target);
    away.forEach((x, i) => { if (i === 0 && D.length > 2 && ((a && b) || this.count(f) < 3)) return;   // somebody stays until most of them have been seen here
      if (!this.moveAt.has(x.p.id)) this.moveAt.set(x.p.id, t + (near ? 0.2 + Math.random() * 0.6 : 0.8 + Math.random() * 2)); else if (t > this.moveAt.get(x.p.id)) { this.home.set(x.p.id, f); this._slot(x, D); } });
    // Badly outnumbered: some hold on to the end, others give the site up, wait behind it for the rest and take it back together
    if (this.count(f) >= here.length + 2) for (const x of D) if (this.home.get(x.p.id) === f && !x.target && !this.leave.has(x.p.id)) this.leave.set(x.p.id, D.length > 1 && Math.random() < 0.5);   // never with an enemy in sight: that is a shot in the back
    if (!this.used.has('d' + f)) { const m = this.mark(f), i = this.node(m), w = this.entries(i, this.node(P.cfg.attack[0]), i)[0]; if (w && this.oneOf(here, 'smoke', w.p, 4.5)) this.used.add('d' + f); }
  }

  // which way in this defender watches: one that nobody else at the site has
  _slot(b, D) { const s = this.home.get(b.p.id), used = D.filter(o => o !== b && this.home.get(o.p.id) === s && this.slot.has(o.p.id)).map(o => this.slot.get(o.p.id)), all = [0, 1, 2].slice(0, Math.max(1, this.ways(s).length)), free = all.filter(k => !used.includes(k)), from = free.length ? free : all; this.slot.set(b.p.id, from[Math.random() < 0.6 ? 0 : Math.floor(Math.random() * from.length)]); }

  // a place on this bot's own way to `c`, just short of it
  _outside(b, key, c) {
    const was = this.spots.get(b.p.id); if (was && was.key === key) return was;
    const to = this.node(c), F = this.flood(to), S = this.seen(to); const L = this.lane(b, key, c); let k = 0; while (k < L.length - 1 && F.d[L[k]] > 15 && !S.has(L[k + 1])) k++;
    const i = this._free(b, L[k], (j) => F.d[j] > 10 && F.d[j] < 26 && !S.has(j)), s = { key, pos: this.N[i].p, watch: [F.par[i] >= 0 ? yawTo(this.N[i].p, this.N[F.par[i]].p) : b.p.yaw] }; this.spots.set(b.p.id, s); return s;
  }

  // how many attackers have been noticed around a site in the last seconds
  count(s) { let n = 0; for (const [id, e] of this.heat[s]) if (e > this.g.time && id[0] !== 'd') n++; return n; }
  // behind the site, on the way the defenders came from
  _behind(b, key, m) {
    const was = this.spots.get(b.p.id); if (was && was.key === key) return was;
    const to = this.node(m), F = this.flood(this.node(this.P.cfg.defend[0])), B = this.flood(to), S = this.seen(to); let i = to, from = to, n = 0; while (F.par[i] >= 0 && (B.d[i] < 15 || S.has(i)) && n++ < 80) { from = i; i = F.par[i]; }
    i = this._free(b, i, (j) => !S.has(j) && B.d[j] > 10); const s = { key, pos: this.N[i].p, watch: [yawTo(this.N[i].p, this.N[from].p)] }; this.spots.set(b.p.id, s); return s;
  }
  need(p) { return this.P.holdTime(p, 'defuse'); }
  _retake(D) {
    const g = this.g, P = this.P, t = g.time, c = P.ch.p; if (!c || !D.length) return;
    // hopelessly outnumbered with nobody but bots left: often it is smarter to keep the guns for the next round and let it blow
    if (!this.plantAt) { this.plantAt = t; this.spots.clear(); this.lanes.clear(); this.back = 'gather'; }
    if (!this.save && P._alive(P.atk).length >= D.length + 2 && !P._alive(P.def).some(q => !q.isBot) && t > this.saveAt) { this.saveAt = t + 6; this.save = Math.random() < 0.45; }
    const F = this.flood(this.node(c)), far = (b) => F.d[this.node(b.p.ms.pos)], way = D.map(far), people = P._alive(P.def).filter(q => !q.isBot);
    const cost = (b) => far(b) / RUN + this.need(b.p) - (b.holdT || 0);
    if (this.back === 'gather') {
      const slow = Math.max(...way) / RUN, soonest = Math.min(...D.map(cost));
      if (way.every(d => d < 20) || D.length === 1 || P.t < soonest + 6 || P.t < slow + 9 || people.some(q => F.d[this.node(g.posOf(q))] < 14)) {
        this.back = 'go'; this.spots.clear(); const near = D.filter(b => far(b) < 30);
        this.oneOf(near, 'flash', [c[0], c[1] + 1.2, c[2]], 6); this.oneOf(near, 'smoke', [c[0], c[1] + 0.2, c[2]], 3);
      }
      return;
    }
    // One defuses: the quickest, unless a person is already on it. It sticks to whoever started
    if (people.some(q => dist(g.posOf(q), c) < PLANT.defuseRange && q.ms && P.hold)) { this.defuser = null; return; }
    const cur = D.find(b => b.p.id === this.defuser); if (cur && (cur.holdT > 0 || t < this.busy.get('d'))) return;
    this.defuser = [...D].sort((x, y) => cost(x) - cost(y))[0].p.id; this.busy.set('d', t + 3);
  }

  // ---------------------------------------------------------------- one bot's job right now
  objective(b) {
    const g = this.g, P = this.P, p = b.p, atk = p.team === P.atk, c = P.ch.p; if (P.ph === 'buy' || P.ph === 'post') return { pos: p.ms.pos, urgent: false, idle: true };
    if (P.ph === 'planted' && c) {
      const away = dist(p.ms.pos, c) < PLANT.blastRadius + 1;
      if (atk) {
        const someone = P._alive(P.def).find(q => dist(g.posOf(q), c) < PLANT.defuseRange + 0.6);
        // the charge beeps differently for nobody, but you do hear feet next to it: go and stop them
        if (someone) return { pos: g.posOf(someone), urgent: !b.target };
        if (P.t < 5.5 && away) return this.escape(b, c);
        if (b.gunAt) return { pos: b.gunAt, urgent: false };
        return this.hold(this.spot(b, 'post', c, 6, 17, [P.cfg.defend[0], this.mark(P.ch.site === 'A' ? 'B' : 'A')]));
      }
      const F = this.flood(this.node(c)), d = F.d[this.node(p.ms.pos)], left = d / RUN + this.need(p) - (b.holdT || 0);
      if ((this.save && !(b.holdT > 0)) || P.t < left - 0.2 && !P._alive(P.def).some(q => q !== p && dist(g.posOf(q), c) < PLANT.defuseRange)) return away ? this.escape(b, c) : { pos: p.ms.pos, urgent: false, idle: true };   // it can't be saved any more, the gun can
      if (this.back === 'gather' && !b.target) {
        if (b.gunAt) return { pos: b.gunAt, urgent: false };
        return this.hold(this._outside(b, 'rally', c));
      }
      if (this.defuser === p.id || (this.defuser === null && !P.hold)) return { pos: c, urgent: true };
      return this.hold(this.spot(b, 'cover', c, 2.5, 11, [P.cfg.attack[0]]));
    }
    if (atk) {
      // whoever carries the charge goes in last
      if (P.ch.s === 'carried' && P.ch.c === p.id && this.stage === 'go' && (g.time > this.goAt + 2.2 || P._alive(P.atk).length < 2 || P.t < 20)) return { pos: this.mark(P.targetSite), urgent: true };
      if (P.ch.s === 'dropped') return this.fetch === p.id ? { pos: P.ch.p, urgent: true } : this.hold(this.spot(b, 'drop', P.ch.p, 3, 14, [P.cfg.defend[0]]));
      if (b.gunAt) return { pos: b.gunAt, urgent: false };
      // the one at the other site waits there out of sight, and comes in from behind once the others have been at it for a while
      if (this.lurk.has(p.id) && (this.stage === 'gather' || g.time < this.goAt + 5)) return this.hold(this._gather(b, this.goal(b)));
      if (this.stage === 'gather' || P.ch.c === p.id) return this.hold(this._gather(b));
      return this.hold(this.spot(b, 'go' + P.targetSite, this.mark(P.targetSite), 3, 15, [P.cfg.defend[0]]));
    }
    if (b.gunAt) return { pos: b.gunAt, urgent: false };
    const s = this.home.get(p.id) || 'A';
    if (P.ch.s === 'dropped' && P.ch.p && dist(P.ch.p, p.ms.pos) < 26 && g.sees(g.eyeOf(p), [P.ch.p[0], P.ch.p[1] + 0.5, P.ch.p[2]])) return this.hold(this.spot(b, 'guard', P.ch.p, 5, 16, [P.cfg.attack[0]]));
    const was = this.spots.get(p.id); if (was && was.key === 'guard' && P.ch.s === 'dropped') return this.hold(was);
    // The site was lost before this bot got there: running in alone is a free kill. Wait for the rest outside, let them plant, and take it back
    const m = this.mark(s), far = dist(p.ms.pos, m) > 12, there = P._alive(P.def).filter(q => dist(g.posOf(q), m) < 15).length; if (far && this.focus === s && (!there || this.count(s) > there + 1)) this.lost = s;
    if (this.leave.get(p.id) && !b.target) { const h = this._behind(b, 'back' + s, m); return dist(p.ms.pos, h.pos) > 2 ? { pos: h.pos, urgent: true } : this.hold(h); }
    if (this.lost === s && far) return this.hold(this._outside(b, 'rally' + s, m));
    return this.hold(this.guard(b, s));
  }
}
