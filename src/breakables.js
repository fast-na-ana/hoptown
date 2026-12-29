// Dynamic map pieces: switch-operated blast doors, destructible wall panels and breakable glass.
// The host owns their state (open / closed / broken, HP) and broadcasts changes; anyone who hits
// one reports the damage to the host. Colliders are toggled with box.off so physics, bullets and
// line-of-sight all follow the current state.
// Online (game.ref) the host's changes travel in the signed record of the match (one digit per piece, see `bits`), and
// the hits come out of everybody's shots: nobody reports damage to anybody.
import * as THREE from 'three';
import { sfx } from './audio.js';
import { GRENADE } from './config.js';
import { barrelProp, boardProp, panelProp, glassProp, doorProp, switchProp } from './props.js';

export class Breakables {
  constructor(game, defs) {
    this.g = game;
    this.list = []; this.byId = new Map();
    this.group = new THREE.Group(); game.scene.add(this.group);
    for (const d of defs || []) {
      const b = { ...d, hp: d.hp, maxHp: d.hp, state: d.kind === 'door' ? 'open' : 'intact', anim: 0, meshes: [], cooldown: 0, brokenAt: 0 };
      const size = [d.max[0] - d.min[0], d.max[1] - d.min[1], d.max[2] - d.min[2]];
      const centre = [(d.min[0] + d.max[0]) / 2, (d.min[1] + d.max[1]) / 2, (d.min[2] + d.max[2]) / 2];
      const m = d.kind === 'barrel' ? barrelProp(size[0] / 2, size[1]) : d.kind === 'board' ? boardProp(size) : d.kind === 'glass' ? glassProp(size) : d.kind === 'door' ? doorProp(size) : panelProp(size);
      m.position.set(...centre);
      // light from the open side: the middle of a wall panel is inside the wall
      const thin = size[0] < size[2] ? 0 : 2, q = [...centre]; if (d.kind !== 'barrel') q[thin] += size[thin] / 2 + 0.35; else q[1] += size[1] / 2 + 0.2;
      m.relight(1, ...q); this.group.add(m); b.mesh = m; b.home = centre; b.size = size;
      if (d.kind === 'door') b.switchMeshes = (d.switches || []).map(p => { const sw = switchProp(); sw.position.set(p[0], p[1] + 1.2, p[2]); sw.relight(1, p[0], p[1] + 1.6, p[2]); this.group.add(sw); return sw; });
      for (const box of d.boxes) box.brk = b;
      this.list.push(b); this.byId.set(b.id, b);
      this._apply(b, true);
    }
    this._linkNav();
  }

  get solidCount() { return this.list.filter(b => this.isSolid(b)).length; }
  isSolid(b) { return b.kind === 'door' ? b.state === 'closed' : b.state === 'intact'; }

  // nav edges that pass through a door, a wall panel or a window are skipped by bots while it is shut or whole
  _linkNav() {
    const nav = this.g.map.nav; if (!nav) return;
    for (const n of nav.nodes) n.blk = null;
    for (const b of this.list) {
      const mn = b.min, mx = b.max;
      nav.nodes.forEach((n, i) => {
        for (const j of n.links) {
          const a = n.p, c = nav.nodes[j].p;
          // segment vs door box (slab test in XZ at waist height)
          let t0 = 0, t1 = 1, ok = Math.max(a[1], c[1]) < mx[1] && Math.max(a[1], c[1]) + 1.7 > mn[1];
          for (const ax of ok ? [0, 2] : []) {
            const d = c[ax] - a[ax];
            if (Math.abs(d) < 1e-6) { if (a[ax] < mn[ax] - 0.3 || a[ax] > mx[ax] + 0.3) { ok = false; break; } continue; }
            let u0 = (mn[ax] - 0.3 - a[ax]) / d, u1 = (mx[ax] + 0.3 - a[ax]) / d;
            if (u0 > u1) [u0, u1] = [u1, u0];
            t0 = Math.max(t0, u0); t1 = Math.min(t1, u1); if (t0 > t1) { ok = false; break; }
          }
          if (ok) (n.blk || (n.blk = new Map())).set(j, b);
        }
      });
    }
  }
  edgeBlocked(i, j) { const n = this.g.map.nav.nodes[i]; const b = n.blk && n.blk.get(j); return !!(b && this.isSolid(b)); }

  _apply(b, instant = false) {
    const solid = this.isSolid(b);
    for (const box of b.boxes) box.off = !solid;
    if (b.kind !== 'door') b.mesh.visible = solid;
    if (b.kind === 'door' && b.state === 'broken') b.mesh.visible = false;
    else if (b.kind === 'door') b.mesh.visible = true;
    if (instant) b.anim = solid ? 1 : 0;
    if (b.switchMeshes) for (const sw of b.switchMeshes) sw.tint(b.state === 'open' ? '#3ee07a' : '#ff4a3a');
  }

  // ---------------------------------------------------------------- interaction
  switchNear(p, pos = this.g.posOf(p), more = 0) {
    if (!p.alive) return null;
    for (const b of this.list) {
      if (b.kind !== 'door' || b.state === 'broken') continue;
      for (const s of b.switches || []) if (Math.hypot(pos[0] - s[0], pos[2] - s[2]) < 1.7 + more && Math.abs(pos[1] - s[1]) < 1.5) return b;
    }
    return null;
  }
  useSwitch(p) {
    const b = this.switchNear(p); if (!b) return false;
    if (this.g.isHost) this.hostToggle(b.id); else if (this.g.net) this.g.net.send('brksw', { id: b.id }, this.g.hostId);
    return true;
  }
  hostToggle(id) {
    const b = this.byId.get(id), g = this.g;
    if (!b || b.kind !== 'door' || b.state === 'broken' || g.time < b.cooldown) return;
    if (b.state === 'open') {
      // don't slam shut on someone standing in the doorway
      for (const p of g.players.values()) {
        if (!p.alive) continue;
        const q = g.posOf(p);
        if (q[0] > b.min[0] - 0.4 && q[0] < b.max[0] + 0.4 && q[2] > b.min[2] - 0.4 && q[2] < b.max[2] + 0.4 && q[1] < b.max[1]) return;
      }
      b.state = 'closed'; b.hp = b.maxHp;
    } else b.state = 'open';
    b.cooldown = g.time + 1.2;
    this._apply(b); this._send(b); this._fx(b);
  }

  // ---------------------------------------------------------------- online, called by the referee
  bits() { return this.list.map(b => (this.isSolid(b) ? '1' : b.kind === 'door' && b.state === 'broken' ? '2' : '0')).join(''); }
  // the host changed something (id: this piece was just broken, by whom)
  refSet(s, id, by) {
    this.list.forEach((b, i) => {
      const to = b.kind === 'door' ? { 1: 'closed', 2: 'broken' }[s[i]] || 'open' : s[i] === '1' ? 'intact' : 'broken'; if (to === b.state) return;
      const back = b.state === 'broken'; b.state = to; if (to !== 'broken') b.hp = b.maxHp; if (by) b.by = by; this._apply(b, back); if (!back) this._fx(b, to === 'broken');
    });
  }
  refHit(b, dmg, by) { b.hitT = this.g.time; if (this.g.isHost) this.hostDamage(b.id, dmg, by); else if (b.hp > 1) b.hp = Math.max(1, b.hp - dmg); }
  refBlast(pos, by, radius = GRENADE.radius, dmg = 260) { this.blast(pos, radius, dmg, by, true); }
  isBarrel(id) { const b = this.byId.get(id); return !!b && b.kind === 'barrel'; }
  barrelAt(id) { const h = this.byId.get(id).home; return [h[0], h[1] + 0.2, h[2]]; }
  wasHit(id) { const b = this.byId.get(id); return !!b && b.hitT !== undefined && this.g.time - b.hitT < 5; }

  // shooter side: a bullet / blast hit this piece (`shown`: online, where this only has to look right)
  hit(box, dmg, by = null, shown = false) {
    const b = box && box.brk; if (!b || !this.isSolid(b)) return;
    if (!shown) this.hostDamage(b.id, dmg, by);
    if (b.kind === 'glass') this.g.effects.burst(b.home, 10, '#dff4ff', 3, 0.6, null, 9, 0.05);
  }
  hostDamage(id, dmg, by = null) {
    const b = this.byId.get(id);
    if (!b || !this.isSolid(b)) return;
    b.hp -= dmg;
    if (by) b.by = by;
    if (b.hp <= 0) { b.hp = 0; b.state = 'broken'; b.brokenAt = this.g.time; this._apply(b); this._fx(b, true); this._send(b); }
  }
  blast(pos, radius, dmg, by = null, online = false) {   // grenades / the charge / barrels
    for (const b of this.list) {
      if (!this.isSolid(b)) continue;
      const q = [Math.max(b.min[0], Math.min(pos[0], b.max[0])), Math.max(b.min[1], Math.min(pos[1], b.max[1])), Math.max(b.min[2], Math.min(pos[2], b.max[2]))];
      const d = Math.hypot(q[0] - pos[0], q[1] - pos[1], q[2] - pos[2]);
      const n = Math.round(dmg * (1 - d / radius) + 20); if (d < radius) online ? this.refHit(b, n, by) : this.hostDamage(b.id, n, by);
    }
  }

  resetAll(quiet = false) {   // new round / new match
    this.booms = []; if (!quiet && this.g.ref && !this.g.isHost) return;   // online the host says when
    for (const b of this.list) { b.state = b.kind === 'door' ? 'open' : 'intact'; b.hp = b.maxHp; b.by = null; b.hitT = undefined; this._apply(b, true); }
    if (!quiet) this._send();
  }
  _send(b) { if (this.g.ref && this.g.isHost) this.g._refPieces(b && b.state === 'broken' ? b.id : 0, b && b.by); }

  _fx(b, broke = false) {
    const g = this.g, c = b.home;
    if (broke && b.kind === 'barrel') { if (g.ref) return;   // goes up a moment later (chains run through the queue)
      (this.booms || (this.booms = [])).push({ pos: [b.home[0], b.home[1] + 0.2, b.home[2]], by: b.by || null, t: g.time + 0.12 });
      return;
    }
    if (broke) {
      const col = b.kind === 'glass' ? '#dff4ff' : b.kind === 'door' ? '#748098' : b.kind === 'board' ? '#b27e48' : '#c9cedb';
      g.effects.burst(c, b.kind === 'glass' ? 30 : 40, col, 5, 0.9, null, 9, b.kind === 'glass' ? 0.06 : 0.1);
      g.effects.smoke(c, [0, 0.6, 0], '#bbbbbb', 1.4, 0.9, 2.5, 0.5);
      if (b.kind !== 'glass') g.effects.sparks(c, 16, null);
      if (b.kind === 'glass') sfx.shatter(c); else sfx.crumble(c);
    } else sfx.door(c, b.state === 'closed');
  }

  update(dt) {
    const g = this.g;
    if (this.booms && this.booms.length) {
      const due = this.booms.filter(x => g.time >= x.t);
      this.booms = this.booms.filter(x => g.time < x.t);
      for (const x of due) g.explode(x.pos, x.by, 'barrel');
    }
    // outside plant mode, broken panels / glass / doors come back after a while
    if (g.isHost && !g.plant) for (const b of this.list) if (b.state === 'broken' && g.time - b.brokenAt > 45) { b.state = b.kind === 'door' ? 'open' : 'intact'; b.hp = b.maxHp; this._apply(b, true); this._send(b); }
    for (const b of this.list) {
      if (b.kind !== 'door' || b.state === 'broken') continue;
      const target = b.state === 'closed' ? 1 : 0;
      b.anim += Math.sign(target - b.anim) * Math.min(Math.abs(target - b.anim), dt / 0.6);
      // door rises out of the floor slot
      b.mesh.position.y = b.home[1] - (1 - b.anim) * (b.size[1] - 0.12);
      const k = b.hp / b.maxHp; b.mesh.L.tint.set(0.455 + (1 - k) * 0.3, 0.502 * (0.55 + 0.45 * k), 0.596 * (0.5 + 0.5 * k));   // reddens with damage
    }
  }

  dispose() { this.g.scene.remove(this.group); for (const c of this.group.children) c.free(); }
}
