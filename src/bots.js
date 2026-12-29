// Bot AI: waypoint navigation (A*), target acquisition, aim with reaction time and error,
// strafing, jumping, sliding and the occasional grenade.
import { stepMovement, emptyInput } from './movement.js';
import { WEAPONS } from './config.js';
import { other } from './modes.js';

export const BOT_NAMES = ['Sprocket', 'Rivet', 'Nova', 'Bolt', 'Pixel', 'Ziggy', 'Comet', 'Gizmo', 'Blitz', 'Orbit', 'Turbo', 'Echo'];

export const DIFFICULTIES = ['easy', 'medium', 'hard', 'legendary'];
const DIFF = {
  // melee: seconds you have to be in reach before it swings · react: seconds before first shot · err: initial aim error · turn: rad/s · cone: fire when within
  // head: chance to aim for the head · spread: multiplier on weapon spread · pause: gaps between bursts
  easy:      { snipe: 0.03, melee: 1.1, react: 0.85, err: 0.16, turn: 2.4, cone: 0.06, head: 0.05, view: 38, strafe: 0.45, nade: 0.03, spread: 3.2, burst: 0.35, pause: 0.7, decay: 1.2 },
  medium:    { snipe: 0.018, melee: 0.8, react: 0.55, err: 0.1, turn: 3.6, cone: 0.05, head: 0.12, view: 52, strafe: 0.7, nade: 0.07, spread: 2.2, burst: 0.5, pause: 0.45, decay: 1.6 },
  hard:      { snipe: 0.01, melee: 0.55, react: 0.34, err: 0.06, turn: 5.5, cone: 0.04, head: 0.28, view: 68, strafe: 0.9, nade: 0.12, spread: 1.5, burst: 0.8, pause: 0.25, decay: 2.2 },
  legendary: { snipe: 0.005, melee: 0.38, react: 0.2, err: 0.035, turn: 9, cone: 0.035, head: 0.5, view: 85, strafe: 1, nade: 0.2, spread: 1.0, burst: 1.5, pause: 0.12, decay: 3 },
};
DIFF.normal = DIFF.medium;

function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }

export class Bot {
  constructor(game, p, difficulty = 'normal') {
    this.g = game; this.p = p; this.d = DIFF[difficulty] || DIFF.medium;
    this.burstT = 0; this.pauseT = 0; this.role = 'rifle';
    this.ctfRole = Math.random() < 0.65 ? 'attack' : 'defend';
    this.objT = 0;
    this.path = []; this.pi = 0; this.target = null; this.lastSeen = null; this.lastSeenT = -99;
    this.reactUntil = 0; this.meleeAt = 0; this.strafe = 1; this.strafeT = 0; this.err = [0, 0];
    this.nextThink = 0; this.stuckT = 0; this.checkPos = [0, 0, 0]; this.checkT = 0;
    this.jumpHold = 0; this.crouchHold = 0; this.wantJump = false;
    this.headAim = Math.random() < this.d.head;
    this.nextNade = 0;
  }

  setDifficulty(name) { this.d = DIFF[name] || DIFF.medium; }

  // ---- navigation
  nearestNode(pos) {
    const nodes = this.g.map.nav.nodes;
    const cand = nodes.map((n, i) => ({ i, d: Math.hypot(n.p[0] - pos[0], (n.p[1] - pos[1]) * 2.5, n.p[2] - pos[2]) })).sort((a, b) => a.d - b.d);
    for (let k = 0; k < Math.min(6, cand.length); k++) {
      const n = nodes[cand[k].i];
      if (this.g.world.lineOfSight([pos[0], pos[1] + 0.8, pos[2]], [n.p[0], n.p[1] + 0.8, n.p[2]])) return cand[k].i;
    }
    return cand[0].i;
  }

  astar(from, to) {
    const nodes = this.g.map.nav.nodes;
    const open = new Set([from]), came = new Map(), gs = new Map([[from, 0]]), fs = new Map();
    const h = (i) => { const a = nodes[i].p, b = nodes[to].p; return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); };
    fs.set(from, h(from));
    let guard = 0;
    while (open.size && guard++ < 2000) {
      let cur = null, best = Infinity;
      for (const i of open) { const f = fs.get(i); if (f < best) { best = f; cur = i; } }
      if (cur === to) {
        const out = [cur];
        while (came.has(cur)) { cur = came.get(cur); out.unshift(cur); }
        return out;
      }
      open.delete(cur);
      for (const nb of nodes[cur].links) {
        if (nodes[cur].blk && this.g.brk.edgeBlocked(cur, nb)) continue;   // shut blast door
        const a = nodes[cur].p, b = nodes[nb].p;
        const t = gs.get(cur) + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        if (t < (gs.get(nb) ?? Infinity)) { came.set(nb, cur); gs.set(nb, t); fs.set(nb, t + h(nb)); open.add(nb); }
      }
    }
    return null;
  }

  goTo(pos) {
    const a = this.nearestNode(this.p.ms.pos), b = this.nearestNode(pos);
    const path = this.astar(a, b);
    this.path = path ? path.map(i => this.g.map.nav.nodes[i].p) : [];
    if (path) this.path.push([...pos]);
    this.pi = 0;
  }

  // Maps with a sniper's nest (`perches`): a bot holding a scoped rifle climbs up there, watches the field for a while and
  // then moves on. Teams use their own side, in free for all it is whichever is closer.
  _findPerch() {
    const P = this.g.map.perches, w = this.g.loadoutOf(this.p).primary, z = this.p.ms.pos[2]; if (!P || !w || !(WEAPONS[w].scope || WEAPONS[w].marksman)) return null;
    const taken = new Set(this.g.bots.filter(b => b !== this && b.perch).map(b => b.perch)), free = P[this.p.team || (Math.abs(z - P.A[0][2]) < Math.abs(z - P.B[0][2]) ? 'A' : 'B')].filter(s => !taken.has(s));
    return free.length ? free[Math.floor(Math.random() * free.length)] : null;
  }
  _onPerch() { const s = this.perch, q = this.p.ms.pos; return !!s && Math.hypot(s[0] - q[0], s[2] - q[2]) < 2.2 && Math.abs(s[1] - q[1]) < 1.3; }

  wander() {
    this.perch = Math.random() < 0.65 ? this._findPerch() : null; this.holdT = 0;
    if (this.perch) { this.goTo(this.perch); return; }
    const enemies = [...this.g.players.values()].filter(o => o !== this.p && o.alive && !o.afk && this.g.isEnemy(this.p, o));
    if (enemies.length && Math.random() < 0.55) {
      const e = enemies[Math.floor(Math.random() * enemies.length)];
      const ep = this.g.posOf(e);
      this.goTo([ep[0], ep[1], ep[2]]);
    } else {
      const nodes = this.g.map.nav.nodes.filter(n => !n.id.includes('pad') && !n.id.includes('roof'));
      const n = nodes[Math.floor(Math.random() * nodes.length)];
      this.goTo(n.p);
    }
  }

  // Wedged somewhere the nav graph can't recover from: put the bot back on the nearest walkable node.
  _rescue() {
    const g = this.g, p = this.p, pos = p.ms.pos, R = 0.38;
    let best = null, bd = Infinity;
    for (const n of g.map.nav.nodes) {
      const d = Math.hypot(n.p[0] - pos[0], n.p[1] - pos[1], n.p[2] - pos[2]);
      if (d < 0.8 || d > bd) continue;
      if (g.world.overlaps([n.p[0] - R, n.p[1] + 0.05, n.p[2] - R], [n.p[0] + R, n.p[1] + 1.7, n.p[2] + R])) continue;
      best = n; bd = d;
    }
    if (best) { if (g.ref) g._act(p, ['J', best.p[0], best.p[1] + 0.05, best.p[2]]); else { p.ms.pos = [best.p[0], best.p[1] + 0.05, best.p[2]]; p.ms.vel = [0, 0, 0]; } p.prevPos = [...p.ms.pos]; }
    this.stuckTotal = 0; this.path = []; this.pi = 0;
  }

  // PLANT: carrier walks to the team's target site, others escort; defenders hold a site, rush a planted charge.
  plantObjective() {
    const g = this.g, P = g.plant, p = this.p;
    if (this.round !== P.round) { this.round = P.round; this.defSite = Math.random() < 0.5 ? 'A' : 'B'; this.spot = null; }
    const sites = g.map.plant.sites, site = (id) => sites.find(x => x.id === id);
    const nodeNear = (c, r) => {
      const near = g.map.nav.nodes.filter(n => Math.hypot(n.p[0] - c[0], n.p[2] - c[2]) < r && Math.abs(n.p[1] - c[1]) < 2.5);
      return near.length ? near[Math.floor(Math.random() * near.length)].p : c;
    };
    const centre = (s) => [(s.min[0] + s.max[0]) / 2, s.mark[1], (s.min[2] + s.max[2]) / 2];
    if (p.team === P.atk) {
      if (P.ch.s === 'carried' && P.ch.c === p.id) return { pos: site(P.targetSite).mark, urgent: true };
      if (P.ch.s === 'dropped') return { pos: P.ch.p, urgent: true };
      if (P.ch.s === 'planted') { if (!this.spot || this.spotFor !== 'post') { this.spot = nodeNear(P.ch.p, 9); this.spotFor = 'post'; } return { pos: this.spot, urgent: false, idle: true }; }
      return { pos: centre(site(P.targetSite)), urgent: false };
    }
    if (P.ch.s === 'planted' && P.ch.p) return { pos: P.ch.p, urgent: true };
    if (!this.spot || this.spotFor !== this.defSite) { this.spot = nodeNear(centre(site(this.defSite)), 10); this.spotFor = this.defSite; }
    return { pos: this.spot, urgent: false, idle: true };
  }

  // CTF: where should this bot be heading?
  objective() {
    const g = this.g;
    const mo = g.ctl('botObjective', this); if (mo) return mo;
    if (g.plant && this.p.team && g.map.plant) return this.plantObjective();
    if (g.mode !== 'ctf' || !g.flags || !this.p.team) return null;
    const my = this.p.team, en = other(my);
    if (g.carrying(this.p)) return { pos: g.map.flags[my], urgent: true };
    const of = g.flags[my], ef = g.flags[en];
    if (of.state === 'carried') { const c = g.players.get(of.carrier); if (c) return { pos: [...g.posOf(c)], urgent: true }; }
    if (of.state === 'dropped') return { pos: of.pos, urgent: true };
    if (this.ctfRole === 'defend') {
      const b = g.map.flags[my];
      const near = g.map.nav.nodes.filter(n => Math.hypot(n.p[0] - b[0], n.p[2] - b[2]) < 11 && Math.abs(n.p[1] - b[1]) < 1);
      const n = near.length ? near[Math.floor(Math.random() * near.length)] : null;
      return { pos: n ? n.p : b, urgent: false, idle: true };
    }
    if (ef.state === 'carried') { const c = g.players.get(ef.carrier); if (c && c !== this.p) return { pos: [...g.posOf(c)], urgent: false }; }
    return { pos: ef.pos, urgent: false };
  }

  onHurt(attackerId) {
    const a = this.g.players.get(attackerId);
    if (!a || a === this.p) return;
    if (!this.target) { const ap = this.g.posOf(a); this.lastSeen = [...ap]; this.lastSeenT = this.g.time; this.alertYaw = Math.atan2(-(ap[0] - this.p.ms.pos[0]), -(ap[2] - this.p.ms.pos[2])); }
  }

  // ---- perception (~8 Hz)
  think(t) {
    const p = this.p;
    if (!p.alive) { this.path = []; this.target = this.perch = null; return; }
    if (t < this.nextThink) return;
    this.nextThink = t + 0.12 + Math.random() * 0.05;
    if (this._onPerch()) { if (!this.holdT) this.holdT = t + 6 + Math.random() * 8; else if (t > this.holdT && !this.target) this.perch = null; }
    const eye = this.g.eyeOf(p);
    let best = null, bestD = Infinity;
    for (const o of this.g.players.values()) {
      if (o === p || !o.alive || o.afk || !this.g.isEnemy(p, o)) continue;
      if (this.g.match.phase === 'warmup') continue;
      const op = this.g.posOf(o);
      const d = Math.hypot(op[0] - eye[0], op[1] - eye[1], op[2] - eye[2]);
      if (d > this.d.view) continue;
      // field of view check (wide) unless very close or it's our current target
      const yawTo = Math.atan2(-(op[0] - eye[0]), -(op[2] - eye[2]));
      if (o !== this.target && Math.abs(angDiff(yawTo, p.yaw)) > 1.9 && d > 8) continue;
      const tgt = [op[0], op[1] + (this.g.crouchOf(o) ? 0.8 : 1.3), op[2]];
      if (!this.g.world.lineOfSight(eye, tgt)) continue;
      const score = d * (o === this.target ? 0.6 : 1);
      if (score < bestD) { bestD = score; best = o; }
    }
    if (best && best !== this.target) {
      this.reactUntil = t + this.d.react * (0.7 + Math.random() * 0.6); this.meleeAt = 0;
      this.err = [(Math.random() - 0.5) * this.d.err * 6, (Math.random() - 0.5) * this.d.err * 4];
      this.headAim = Math.random() < this.d.head;
    }
    this.target = best;
    if (best) {
      const bp = this.g.posOf(best);
      this.lastSeen = [...bp]; this.lastSeenT = t;
      const dist = bestD;
      if (!this.urgent && !this.perch && dist > 22 && (!this.path.length || this.pi >= this.path.length || Math.random() < 0.1)) this.goTo(bp);
      // grenade
      if (this.p.nades > 0 && t > this.nextNade && dist > 9 && dist < 26 && Math.random() < this.d.nade) {
        this.nextNade = t + 6;
        const dx = bp[0] - eye[0], dz = bp[2] - eye[2], dh = Math.hypot(dx, dz);
        this.g.throwGrenade(p, Math.atan2(-dx, -dz), Math.min(0.7, 0.18 + dh * 0.012));
      }
    }
    const obj = this.objective();
    this.urgent = !!(obj && obj.urgent);
    if (obj && (!best || obj.urgent)) {
      const end = this.path.length ? this.path[this.path.length - 1] : null;
      const moved = !end || Math.hypot(end[0] - obj.pos[0], end[2] - obj.pos[2]) > 4;
      const done = !this.path.length || this.pi >= this.path.length;
      if ((moved && !obj.idle) || (done && (!obj.idle || t > this.objT))) { this.goTo(obj.pos); this.objT = t + 3 + Math.random() * 4; }
    } else if (!best && this.perch && this._onPerch()) {   // nobody about: sweep the field from side to side
      if (this.alertYaw === undefined && Math.random() < 0.12) this.alertYaw = Math.atan2(p.ms.pos[0], p.ms.pos[2]) + (Math.random() - 0.5) * 1.1;
    } else if (!best && !this.perch && this.lastSeen && t - this.lastSeenT < 5) {
      if (!this.path.length || this.pi >= this.path.length) this.goTo(this.lastSeen);
    } else if (!best && (!this.path.length || this.pi >= this.path.length)) {
      this.wander();
    }
  }

  // ---- per-sim-step control
  step(dt) {
    const p = this.p, ms = p.ms, g = this.g;
    const inp = emptyInput();
    let moveYaw = p.yaw, fwd = 0, right = 0;

    // follow path
    let wp = null;
    while (this.pi < this.path.length) {
      const n = this.path[this.pi];
      const dh = Math.hypot(n[0] - ms.pos[0], n[2] - ms.pos[2]);
      if (dh < 0.9 && Math.abs(n[1] - ms.pos[1]) < 1.6) { this.pi++; continue; }
      wp = n; break;
    }
    if (wp) { moveYaw = Math.atan2(-(wp[0] - ms.pos[0]), -(wp[2] - ms.pos[2])); fwd = 1; }

    const frozen = g.frozenFor(p);
    if (frozen) { wp = null; fwd = 0; }
    let desiredYaw = wp ? moveYaw : p.yaw, desiredPitch = 0;
    if (this.alertYaw !== undefined && !this.target) { desiredYaw = this.alertYaw; if (Math.abs(angDiff(p.yaw, this.alertYaw)) < 0.1) this.alertYaw = undefined; }

    const T = this.target && this.target.alive ? this.target : null;
    if (T) {
      const eye = g.eyeOf(p), tp = g.posOf(T);
      const th = g.crouchOf(T) ? 1.15 : 1.8;
      const aimY = tp[1] + (this.headAim ? th - 0.2 : th * 0.62);
      const dx = tp[0] - eye[0], dy = aimY - eye[1], dz = tp[2] - eye[2];
      const dh = Math.hypot(dx, dz);
      desiredYaw = Math.atan2(-dx, -dz) + this.err[0];
      desiredPitch = Math.atan2(dy, dh) + this.err[1];
      // error decays while tracking
      this.err[0] *= Math.exp(-dt * this.d.decay); this.err[1] *= Math.exp(-dt * this.d.decay);
      // combat movement
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafe = Math.random() < 0.5 ? -1 : 1; this.strafeT = 0.4 + Math.random() * 0.9; if (Math.random() < 0.18 * this.d.strafe) this.wantJump = true; }
      const dist = Math.hypot(dx, dy, dz);
      if ((dist < 22 || !wp) && !(this.urgent && wp)) {
        moveYaw = Math.atan2(-dx, -dz);
        fwd = p.weapon === 'knife' ? 1 : WEAPONS[p.weapon].pellets ? (dist > 6 ? 1 : 0) : dist > 12 ? 0.6 : dist < 5 ? -0.6 : 0;
        right = this.strafe * this.d.strafe * (p.weapon === 'knife' ? 0.35 : 1);
        if (p.weapon === 'knife' && dist > 7 && ms.onGround && Math.random() < 0.02) this.wantJump = true;
        if (Math.random() < 0.003 * this.d.strafe && ms.onGround) this.crouchHold = 0.5; // slide
      }
      if (!this.urgent && this._onPerch()) {   // stay up there: step from side to side, duck behind the rail to reload
        const s = this.perch, off = Math.hypot(s[0] - ms.pos[0], s[2] - ms.pos[2]); fwd = 0; this.wantJump = false;
        if (off > 0.9) { moveYaw = Math.atan2(-(s[0] - ms.pos[0]), -(s[2] - ms.pos[2])); fwd = 0.7; right = 0; } else right = this.strafe * this.d.strafe * 0.6;
        if (g.time < p.reloadUntil) this.crouchHold = Math.max(this.crouchHold, 0.15);
      }
      // weapon logic
      const lo = g.loadoutOf(p), prim = lo.primary, sec = lo.secondary;
      const PW = prim && WEAPONS[prim];
      const want = prim && !((PW.scope || PW.marksman) && dist < 9) && !(PW.pellets && dist > 26) ? prim : sec || (prim ? prim : 'knife');
      if (p.weapon !== want && g.time >= p.reloadUntil && !(p.weapon === sec && want === prim && p.mag[prim] === 0)) g.switchWeapon(p, want);
      if (prim && p.weapon === prim && p.mag[prim] === 0 && dist < 12 && g.time < p.reloadUntil) g.switchWeapon(p, sec);
      if (p.weapon === sec && p.mag[sec] === 0 && prim) g.switchWeapon(p, prim);
      if (p.weapon === 'knife') g.switchWeapon(p, want);
      const yawErr = Math.abs(angDiff(p.yaw, desiredYaw - this.err[0]));
      const pitchErr = Math.abs(p.pitch - (desiredPitch - this.err[1]));
      const cone = this.d.cone + 0.4 / Math.max(3, dist);
      // burst / pause rhythm so lower difficulties don't laser you
      if (this.pauseT > 0) this.pauseT -= dt;
      else { this.burstT += dt; if (this.burstT > this.d.burst * (0.6 + Math.random() * 0.8)) { this.burstT = 0; this.pauseT = this.d.pause * (0.6 + Math.random() * 0.8); } }
      // melee needs a moment to get the blade out, every time, and the bot has to be facing you. Not in Infection: that
      // mode is balanced around survivors who can defend themselves in close quarters
      if (dist > 3) this.meleeAt = 0; else if (!this.meleeAt && dist < 2.1) this.meleeAt = g.time + this.d.melee * (0.7 + Math.random() * 0.6);
      const ready = g.mode === 'infect' || (this.meleeAt && g.time > this.meleeAt && yawErr < 0.6);
      if (dist < 2.1 && g.match.phase === 'play' && g.time > this.reactUntil && ready) {
        if (g.melee(p, Math.atan2(-dx, -dz), Math.atan2(dy, dh))) this.meleeAt = 0;
      } else if (g.time > this.reactUntil && this.pauseT <= 0 && yawErr < cone && pitchErr < cone && g.match.phase === 'play' && g.canShoot(p)) {
        const W = g.W(p);
        const settled = !W.scope || (g.time > this.reactUntil + 0.35 && yawErr < cone * 0.5);
        if ((W.auto || p.burstN > 0 || Math.random() < (W.marksman ? 0.18 : 0.3)) && settled) {
          const eyeNow = g.eyeOf(p);
          if (W.scope) { p.spreadAdd = this.d.snipe; g.fire(p, p.yaw, p.pitch, 1, eyeNow); p.spreadAdd = 0; }
          else { p.spreadMul = this.d.spread; g.fire(p, p.yaw, p.pitch, 0.2, eyeNow); p.spreadMul = 1; }
          p.pitch += W.recoilPitch * 0.5;
        }
      }
    } else if (WEAPONS[p.weapon].mag && p.mag[p.weapon] < WEAPONS[p.weapon].mag * 0.5) {
      const prim = g.loadoutOf(p).primary;
      if (prim && p.weapon !== prim) g.switchWeapon(p, prim);
      g.reload(p);
    }
    // plant / defuse: stop and hold when it's available and nobody is shooting at us
    if (g.plant && g.isHost && g.plant.botHold(this, dt, !!T)) { fwd = 0; right = 0; this.crouchHold = 0.05; }
    if (frozen) { fwd = 0; right = 0; this.wantJump = false; this.jumpHold = this.crouchHold = 0; this.unstickT = 0; this.stuckT = 0; }

    // turn toward desired angles at limited rate
    const turn = this.d.turn * dt * (T ? 1 : 0.7);
    const dyaw = angDiff(desiredYaw, p.yaw);
    p.yaw += Math.max(-turn, Math.min(turn, dyaw * Math.min(1, dt * 14)));
    p.pitch += (desiredPitch - p.pitch) * Math.min(1, dt * 8);
    p.pitch = Math.max(-1.4, Math.min(1.4, p.pitch));

    // stuck detection -> jump, then repath
    this.checkT += dt; if (this._onPerch()) { this.stuckT = this.stuckTotal = 0; this.checkT = 0; this.checkPos = [...ms.pos]; }
    if (this.checkT > 0.7) {
      const moved = Math.hypot(ms.pos[0] - this.checkPos[0], ms.pos[2] - this.checkPos[2]);
      if ((fwd !== 0 || right !== 0) && moved < 0.6) {
        // stuck: hop and side-step, then repath, and as a last resort snap to the nearest nav node
        this.stuckT++; this.stuckTotal = (this.stuckTotal || 0) + 1; this.wantJump = true;
        this.unstickT = 0.45; this.unstickDir = Math.random() < 0.5 ? -1 : 1;
        if (this.stuckT > 2) { this.path = []; this.pi = 0; this.stuckT = 0; }
        if (this.stuckTotal >= 6 && g.isHost) this._rescue();
      } else { this.stuckT = 0; if (moved > 1.5) this.stuckTotal = 0; }
      this.checkPos = [...ms.pos]; this.checkT = 0;
    }
    if (this.unstickT > 0) { this.unstickT -= dt; right = this.unstickDir; fwd = -0.4; }
    // occasional bunny hop when running a long path
    if (!T && wp && ms.onGround && Math.random() < 0.004) this.wantJump = true;

    if (this.wantJump) { this.jumpHold = 0.12; this.wantJump = false; }
    if (this.jumpHold > 0) { this.jumpHold -= dt; inp.jump = true; }
    if (this.crouchHold > 0) { this.crouchHold -= dt; inp.crouch = true; }

    // convert move intent (in moveYaw frame) to the movement yaw
    inp.yaw = moveYaw; inp.fwd = fwd; inp.right = right; inp.speedMul = g.speedMulOf(p); inp.noWall = true;
    if (g.ref) g._moveBot(p, inp); else stepMovement(ms, inp, dt, g.world);
  }
}
