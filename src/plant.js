// PLANT & DEFUSE: attackers carry a charge to one of two sites, defenders stop or defuse it.
// One life per round, money between rounds, sides swap at half time. The host is authoritative
// for the round state, the charge and everyone's money / inventory; clients mirror it. Online they don't take its word for
// it: who planted, defused or died is in the signed record (ref.js), and everybody keeps the books on everybody's money.
// Everybody is equal here: the same standard guns and knife for all, whatever they have unlocked or picked elsewhere.
import * as THREE from 'three';
import { PLANT, WEAPONS, PRIMARIES } from './config.js';
import { TEAMS, other } from './modes.js';
import { sfx } from './audio.js';
import { ICONS } from './hud.js';
import { buyHtml, ITEM_ICONS } from './panels.js';
import { siteProp, chargeProp } from './props.js';
import { gunProp } from './guns.js';

const r2 = (v) => Math.round(v * 100) / 100;
const BUY = [
  ...['mpistol', 'hcannon', 'smg', 'autosg', 'shotgun', 'burst', 'rifle', 'brute', 'lmg', 'dmr', 'sniper'].map(id => ({ id, kind: 'gun' })),
  { id: 'armour', name: 'Armour' }, { id: 'nade', name: 'Frag grenade' }, { id: 'kit', name: 'Defuse kit' },
];
// one fixed object per gun: effectiveWeapon remembers its answer by object
const SILENCED = Object.fromEntries(Object.keys(PLANT.silencers).map(w => [w, { muzzle: 'supp', plain: true }]));
const kits = new Map();

export class PlantMode {
  constructor(game) {
    this.g = game;
    this.cfg = game.map.plant;
    this.ph = 'wait'; this.t = 0; this.round = 0;
    this.score = { A: 0, B: 0 }; this.atk = 'A'; this.loss = { A: 0, B: 0 };
    this.ch = { s: 'none', c: null, p: null, site: null };
    this.planted = false; this.last = null; this.hold = null; this.lastSend = -9; this.econDirty = false;
    this.targetSite = 'A'; this.spec = null; this.beepT = 0; this.joinedLate = false; this.places = {};
    for (const p of game.players.values()) this.initPlayer(p);
    this._buildVisuals();
  }

  // ---------------------------------------------------------------- helpers
  get frozen() { return this.ph === 'buy'; }
  get underWay() { return this.g.match.phase === 'play' && (this.ph === 'live' || this.ph === 'planted' || this.ph === 'post'); }
  get def() { return other(this.atk); }
  get half() { return Math.max(1, this.g.rules.limit - 1); }
  roleOf(p) { return p.team === this.atk ? 'attack' : 'defend'; }
  initPlayer(p) { if (!p.inv) { p.inv = { primary: null, secondary: 'pistol', armour: 0, nades: 0, kit: false }; p.money = PLANT.startMoney; this._own(p); } }
  _resetInv(p) { p.inv = { primary: null, secondary: 'pistol', armour: 0, nades: 0, kit: false }; }
  siteAt(pos, pad = 0.3) {
    for (const s of this.cfg.sites) if (pos[0] > s.min[0] - pad && pos[0] < s.max[0] + pad && pos[2] > s.min[2] - pad && pos[2] < s.max[2] + pad && pos[1] > s.min[1] - 0.5 && pos[1] < s.max[1]) return s.id;
    return null;
  }
  _alive(team) { return [...this.g.players.values()].filter(p => p.team === team && p.alive && !p.afk); }
  _members(team) { return [...this.g.players.values()].filter(p => p.team === team && !p.afk); }
  carrier() { return this.ch.s === 'carried' ? this.g.players.get(this.ch.c) : null; }
  chargePos() { const c = this.carrier(); if (c) { const p = this.g.posOf(c); return [p[0], p[1], p[2]]; } return this.ch.p; }

  // What F does for this player right now ('plant' | 'defuse' | null).
  actionAvailable(p) {
    if (!p.alive || this.frozen) return null;
    const pos = this.g.posOf(p);
    if (this.ph === 'live' && this.ch.s === 'carried' && this.ch.c === p.id && p.team === this.atk && this.siteAt(pos) && (p.ms ? p.ms.onGround : true)) return 'plant';
    if (this.ph === 'planted' && p.team === this.def && this.ch.p && Math.hypot(pos[0] - this.ch.p[0], pos[1] - this.ch.p[1], pos[2] - this.ch.p[2]) < PLANT.defuseRange) return 'defuse';
    return null;
  }
  holdTime(p, kind) { return kind === 'plant' ? PLANT.plantTime : (p.inv && p.inv.kit ? PLANT.kitDefuseTime : PLANT.defuseTime); }

  // ---------------------------------------------------------------- standard guns
  // Which silencers are on is each player's own choice and stays that way from round to round.
  silenced(p, w) { return w in SILENCED && (p.sil && w in p.sil ? p.sil[w] : PLANT.silencers[w]); }
  partsOn(p, w) { return this.silenced(p, w) ? SILENCED[w] : null; }
  // what somebody's weapons look like: only the weapon finish is their own
  kitOf(p, own) {
    const on = Object.keys(SILENCED).filter(w => this.silenced(p, w)), key = own.f + on;
    if (!kits.has(key)) kits.set(key, { f: own.f, m: 'knife', a: Object.fromEntries(on.map(w => [w, SILENCED[w]])) });
    return kits.get(key);
  }
  setSilencer(p, w, on) {
    if (!(w in SILENCED) || this.silenced(p, w) === on) return;
    p.sil = { ...p.sil, [w]: on };
    if (p.avatar) p.avatar.setKit(this.g.kitOf(p));
    if (p.isLocal) this.g.refreshAttachments();
  }
  // Takes a moment. Firing, throwing or changing weapon breaks it off.
  toggleSilencer(p) {
    const g = this.g, w = p.weapon, T = PLANT.silencerTime;
    if (!p.alive || p.twist || !(w in SILENCED) || g.time < p.reloadUntil || g.match.phase === 'end') return;
    p.twist = { w, on: !this.silenced(p, w), at: g.time + T * 0.6, end: g.time + T };
    if (p.isLocal) { g.vm.twist(T); sfx.twist(p.twist.on, T); }
  }
  _twisting(p) {
    const t = p.twist, g = this.g; if (!t) return;
    if (!p.alive || p.weapon !== t.w) { g._stopTwist(p); return; }
    if (g.time >= t.at && this.silenced(p, t.w) !== t.on) { if (g.ref && p.ms) g._act(p, ['Z', t.w, t.on ? 1 : 0]); this.setSilencer(p, t.w, t.on); }
    if (g.time >= t.end) p.twist = null;
  }
  // for the line under the weapon name: null when the gun in your hands doesn't take one
  silencerInfo(p) { return p.weapon in SILENCED ? { on: this.silenced(p, p.weapon), busy: !!p.twist } : null; }
  // build the silenced guns ahead of time, so nobody's first look at one costs a frame
  prewarm(later = false) { const go = () => { for (const w in SILENCED) { gunProp(w); gunProp(w, SILENCED[w]); } }; if (later) setTimeout(go, 400); else go(); }

  // ---------------------------------------------------------------- visuals
  _buildVisuals() {
    const g = this.g;
    this.group = new THREE.Group(); g.scene.add(this.group);
    for (const s of this.cfg.sites) this.group.add(siteProp(s));
    // the charge: a chunky box with a screen and a blinking light
    const c = this.chargeMesh = chargeProp(); c.visible = false; this.group.add(c);
  }

  dispose() { if (this.group) { this.g.scene.remove(this.group); for (const c of this.group.children) c.free(); } }

  // ---------------------------------------------------------------- host: match + rounds
  resetMatch() {
    this.round = 0; this.score = { A: 0, B: 0 }; this.atk = 'A'; this.loss = { A: 0, B: 0 }; this._got = false;
    this.ch = { s: 'none', c: null, p: null, site: null }; this.ph = 'wait'; this.last = null; this.planted = false;
    for (const p of this.g.players.values()) { this._resetInv(p); p.money = PLANT.startMoney; }
    this.econDirty = true;
  }

  startMatch() { this.resetMatch(); this._startRound(); }

  // what everybody still owns when a new round begins. True at half time: sides swapped, everything back to the start
  _refit() {
    const g = this.g; let swap = false;
    if (this.round === this.half + 1) {   // half time: swap sides, fresh economy
      this.atk = other(this.atk); this.loss = { A: 0, B: 0 };
      for (const p of g.players.values()) { this._resetInv(p); p.money = PLANT.startMoney; }
      swap = true;
    } else {
      for (const p of g.players.values()) {
        if (!p.inv) this.initPlayer(p);
        if (!p.alive || p.afk) this._resetInv(p);
        else { p.inv.armour = Math.round(p.ms ? (p.armour || 0) : (p.rArmour ?? p.inv.armour)); p.inv.nades = Math.min(p.inv.nades, PLANT.maxNades); }
      }
    }
    for (const p of g.players.values()) { if (p.team !== this.def) p.inv.kit = false; this._own(p); }
    return swap;
  }
  _startRound() {
    const g = this.g;
    this.round++; if (this._refit()) this._event('swap');
    const atk = this._members(this.atk);
    const humans = atk.filter(p => !p.isBot);
    const pickFrom = humans.length && Math.random() < 0.7 ? humans : atk;
    const carrier = pickFrom.length ? pickFrom[Math.floor(Math.random() * pickFrom.length)] : null;
    this.ch = carrier ? { s: 'carried', c: carrier.id, p: null, site: null } : { s: 'none', c: null, p: null, site: null };
    this.targetSite = Math.random() < 0.5 ? 'A' : 'B';
    this.planted = false; this.last = null;
    g.brk.resetAll();      // doors open, panels + glass whole again
    this.ph = 'buy'; this.t = PLANT.buyTime;
    this.places = Object.fromEntries([...g.startPlaces()].map(([id, s]) => [id, s.map(r2)]));   // the host gives everybody their own place
    this._send('round'); for (const b of g.bots) this._botBuy(b); this._sendEcon();   // in this order: the others clear out last round's things first
    this._onRound();
  }

  _endRound(w, why) {
    if (this.ph === 'post') return;
    this._settle(w); this.last = { w, why };
    this.ph = 'post'; this.t = PLANT.post;
    this._sendEcon(); this._send('end');
    this._onEnd();
  }
  _settle(w) {
    const g = this.g, l = other(w); this.score[w]++;
    for (const p of g.players.values()) {
      if (!p.team) continue;
      if (p.team === w) p.money += PLANT.win;
      else p.money += Math.min(PLANT.lossMax, PLANT.lossBase + PLANT.lossStep * this.loss[l]);
      if (p.team === this.atk && l === this.atk && this.planted) p.money += PLANT.plantTeamBonus;
      p.money = Math.min(PLANT.maxMoney, p.money);
    }
    this.loss[l] = Math.min(4, this.loss[l] + 1); this.loss[w] = 0;
  }
  _earn(p, n) { if (p) p.money = Math.min(PLANT.maxMoney, (p.money || 0) + n); }

  // ---------------------------------------------------------------- online: does it add up?
  refQuiet() { return this.ph === 'buy' ? ['AB', 'AB', 'r' + this.round] : null; }   // nobody moves or shoots while buying
  // could somebody who stood there for `still` ticks have planted (1), defused (2) or defused with a kit (3)?
  refDeed(kind, pos, still, ground) {
    if (kind === 1) return ground && still > (PLANT.plantTime - 0.4) * 120 && this.siteAt(pos, 0.6);
    const d = this._deed(1); if ((kind !== 2 && kind !== 3) || !d || d.blown) return null;
    return Math.hypot(pos[0] - d.pos[0], pos[1] - d.pos[1], pos[2] - d.pos[2]) < PLANT.defuseRange + 0.3 && still > ((kind === 3 ? PLANT.kitDefuseTime : PLANT.defuseTime) - 0.4) * 120 && d.site;
  }
  // attackers start at one end, defenders at the other
  refSide(q) { const far = (l) => Math.min(...l.map(s => Math.hypot(s[0] - q.pos[0], s[2] - q.pos[2]))); return !!q.team && (q.team === this.atk) === far(this.cfg.attack) < far(this.cfg.defend); }
  refKit(id) { const p = this.g.players.get(id); return (p && p.owned && p.owned.some(o => o.kit)) || null; }
  // what somebody owned within the last seconds, by the books
  _own(p) { const g = this.g, i = p.inv; if (!g.ref || !i) return; const l = p.owned || (p.owned = []); l.push({ t: g.time, a: i.primary || null, b: i.secondary || null, n: i.nades, arm: i.armour, kit: i.kit }); while (l.length > 1 && (l.length > 12 || g.time - l[1].t > 8)) l.shift(); }
  refGuns(id, [a, b, n, arm]) { const p = this.g.players.get(id); return (p && p.owned && p.owned.some(o => o.a === (a || null) && o.b === (b || null) && n <= o.n && arm <= o.arm + 1)) || null; }
  onDeed(id, x) { if (this.g.isHost) this.hostAction(id, x.kind === 1 ? 'plant' : 'defuse', x.pos, x); }
  _deed(kind, id) { const R = this.g.ref; return R.deeds.find(x => (kind === 1 ? x.kind === 1 : x.kind > 1) && (!id || x.id === id) && x.tick > R.round && !(x.L && x.L.death && x.L.death.tick < x.tick)); }
  refOver(early) { return Math.max(this.score.A, this.score.B) >= this.g.rules.limit || this._stuck(early); }
  // a round that is long decided but goes on and on
  _stuck(early) { if (early) return false; const g = this.g, d = this._deed(1); return (this.ph === 'live' && this.t < -6) || (this.ph === 'planted' && d && g.ref.clock - d.tick > (PLANT.fuse + 8) * 120) || (/^(live|planted)$/.test(this.ph) && this._members(this.def).length > 0 && !this._alive(this.def).length) || (this.ph === 'live' && this._members(this.atk).length > 0 && !this._alive(this.atk).length); }
  _wiped(team) { const g = this.g; return g.players.size > 0 && [...g.players.values()].every(p => p.team !== team || !p.alive || p.afk); }
  // the host says: next stage. Is that what my own record says?
  _fits(d) {
    const g = this.g, was = g.time - (this._phT ?? -1e9), c = d.ch || {}, last = d.last || {};
    if (d.ph !== this.ph) {
      if (d.ph === 'buy') return (this.ph === 'post' && was > PLANT.post - 2.5 && d.r === this.round + 1) || (this.ph === 'wait' && d.r === 1);
      if (d.ph === 'live') return this.ph === 'buy' && was > PLANT.buyTime - 3;
      if (d.ph === 'planted') { const x = this._deed(1, d.by); return this.ph === 'live' && !!x && x.team === this.atk && Math.hypot(c.p[0] - x.pos[0], c.p[2] - x.pos[2]) < 0.5; }
      if (d.ph !== 'post' || !/^(live|planted)$/.test(this.ph) || d.r !== this.round || !(last.w in this.score)) return false; const def = last.w === this.def, x = this._deed(1);
      return { elim: () => this._wiped(other(last.w)) && !(def && x), time: () => def && !x && was > g.rules.time - 4, blown: () => !def && !!x && !!x.blown, defused: () => def && !!this._deed(2) }[last.why]();
    }
    if (d.r !== this.round || d.atk !== this.atk) return false; const a = this.ch; if (c.s === a.s && (c.c || null) === (a.c || null)) return true; const P = (id) => g.players.get(id);
    if (c.s === 'carried') return this.ph === 'buy' || (a.s === 'dropped' && !!P(c.c) && P(c.c).team === this.atk && g._was(P(c.c), a.p, PLANT.pickup + 1.5, 4));
    if (c.s === 'dropped') return a.s === 'carried' && (!P(a.c) || g._was(P(a.c), c.p, 5, 60)); return c.s === 'none' || c.s === 'blown' || c.s === 'defused';
  }

  hostUpdate(dt) {
    const g = this.g, m = g.match;
    if (m.phase === 'warmup') { m.t -= dt; if (m.t <= 0) { m.phase = 'play'; m.t = 0; g._onPhase('play'); this.startMatch(); g._sendMatch(); } return; }
    if (m.phase === 'end') { m.t -= dt; if (m.t <= 0) g._startWarmup(); return; }
    if (this.ph === 'wait') { this.startMatch(); return; }
    this.t -= dt; m.t = this.t;
    // carrier left, went AFK or died without a death event: drop the charge where they were
    if (this.ch.s === 'carried') {
      const c = g.players.get(this.ch.c);
      if (!c || c.afk || (!c.alive && this.ph !== 'buy') || c.team !== this.atk) {
        const alt = this._alive(this.atk).filter(p => p !== c);
        if (this.ph === 'buy' && alt.length) this.ch = { s: 'carried', c: alt[0].id, p: null, site: null };
        else this.ch = { s: 'dropped', c: null, p: c && !c.afk ? [...g.posOf(c)] : [...(this.cfg.attack[0])], site: null };
        this._send('drop');
      }
    }
    if (this.ph === 'buy') { if (this.t <= 0) { this.ph = 'live'; this.t = g.rules.time; this._send('live'); this._onLive(); } }
    else if (this.ph === 'live' || this.ph === 'planted') {
      // charge pickup
      if (this.ch.s === 'dropped') {
        for (const p of this._alive(this.atk)) {
          if (this.ch.np === p.id && g.time < this.ch.npT) continue;   // the dropper can't instantly re-grab it
          const pp = g.posOf(p);
          if (Math.hypot(pp[0] - this.ch.p[0], pp[1] - this.ch.p[1], pp[2] - this.ch.p[2]) < PLANT.pickup) { this.ch = { s: 'carried', c: p.id, p: null, site: null }; this._send('pick', p.id); break; }
        }
      }
      const aAlive = this._alive(this.atk).length, dAlive = this._alive(this.def).length;
      const aAny = this._members(this.atk).length, dAny = this._members(this.def).length;
      if (this.ph === 'live') {
        if (aAny && !aAlive) this._endRound(this.def, 'elim');
        else if (dAny && !dAlive) this._endRound(this.atk, 'elim');
        else if (this.t <= 0) this._endRound(this.def, 'time');
      } else {
        if (dAny && !dAlive) this._endRound(this.atk, 'elim');
        else if (this.t <= 0) { this.ch.s = 'blown'; const d = g.ref && this._deed(1); if (d) g._act(g.local, ['C', d.id, d.tick]); this._send('blown'); if (!g.ref) this._blast(); this._endRound(this.atk, 'blown'); }
      }
    } else if (this.ph === 'post' && this.t <= 0) {
      const lim = g.rules.limit;
      const w = this.score.A >= lim ? 'A' : this.score.B >= lim ? 'B' : null;
      if (w) {
        m.phase = 'end'; m.t = g.vote.breakTime; m.winnerTeam = w; m.winner = null;
        for (const p of g.players.values()) if (p.team === w) p.wins++;
        g._onPhase('end'); g._sendMatch();
      } else this._startRound();
    }
    if (this.econDirty && g.time - (this._econT || 0) > 0.25) this._sendEcon();
    if (g.net && g.time - this.lastSend > 1) this._send();
  }

  // ---------------------------------------------------------------- host: actions
  hostAction(id, kind, pos, deed = null) {
    const g = this.g, p = g.players.get(id);
    if (!p || !p.alive) return;
    if (kind === 'plant') {
      if (this.ph !== 'live' || this.ch.s !== 'carried' || this.ch.c !== id) return; if (deed && deed.tick <= g.ref.round) return;
      const site = this.siteAt(pos, 0.6);
      if (!site) return;
      this.ch = { s: 'planted', c: null, p: [r2(pos[0]), r2(pos[1]), r2(pos[2])], site };
      this.planted = true; this.ph = 'planted'; this.t = PLANT.fuse - (deed ? (g.ref.clock - deed.tick) / 120 : 0);
      this._send('planted', id);
      this._onPlanted(id);
    } else if (kind === 'defuse') {
      if (this.ph !== 'planted' || p.team !== this.def || !this.ch.p) return;
      const pp = deed ? deed.pos : g.posOf(p);
      if (Math.hypot(pp[0] - this.ch.p[0], pp[1] - this.ch.p[1], pp[2] - this.ch.p[2]) > PLANT.defuseRange + 1) return;
      this.ch.s = 'defused';
      this._send('defused', id);
      this._onDefused(id);
      this._endRound(this.def, 'defused');
    }
  }

  // buy item index i for player p (host applies; clients ask the host)
  buy(p, i) {
    const g = this.g;
    if (!g.isHost) { if (g.net) g.net.send('buy', { i }, g.hostId); return; }
    this.hostBuy(p, i);
  }
  hostBuy(p, i) {
    const it = BUY[i];
    if (!it || !p || !p.inv || this.ph !== 'buy' || !p.team) return false;
    const price = PLANT.prices[it.id], inv = p.inv;
    if (p.money < price) return false;
    if (it.kind === 'gun') {
      const prim = PRIMARIES.includes(it.id);
      if ((prim ? inv.primary : inv.secondary) === it.id) return false;
      if (prim) inv.primary = it.id; else inv.secondary = it.id;
    } else if (it.id === 'armour') { if (inv.armour >= 100) return false; inv.armour = 100; }
    else if (it.id === 'nade') { if (inv.nades >= PLANT.maxNades) return false; inv.nades++; }
    else if (it.id === 'kit') { if (inv.kit || p.team !== this.def) return false; inv.kit = true; }
    p.money -= price;
    this._applyInv(p, true);
    this.econDirty = true; if (!p.isBot) this._sendEcon();
    return true;
  }

  _botBuy(b) {
    const p = b.p, inv = p.inv; if (!inv || !p.team) return;
    const buy = (id) => this.hostBuyRaw(p, id);
    const pistolRound = this.round === 1 || this.round === this.half + 1;
    const wantSniper = b.role === 'sniper';
    if (!inv.primary) {
      if (wantSniper && p.money >= PLANT.prices.sniper + PLANT.prices.armour) { buy('sniper'); buy('armour'); }
      else if (p.money >= PLANT.prices.rifle + PLANT.prices.armour) { buy(Math.random() < 0.75 ? 'rifle' : 'shotgun'); buy('armour'); }
      else if (p.money >= 2000 || (!pistolRound && p.money >= PLANT.prices.smg && Math.random() < 0.5)) { buy(p.money >= PLANT.prices.rifle ? 'rifle' : 'smg'); }
      else if (pistolRound) { if (Math.random() < 0.5) buy('armour'); else buy('hcannon'); }
    } else if (inv.armour < 50 && p.money >= PLANT.prices.armour) buy('armour');
    if (p.money > 1200 && Math.random() < 0.6) buy('nade');
    if (p.team === this.def && p.money > 900 && Math.random() < 0.6) buy('kit');
    this._applyInv(p, true);
  }
  hostBuyRaw(p, id) { const i = BUY.findIndex(x => x.id === id); if (i < 0) return; const ph = this.ph; this.ph = 'buy'; this.hostBuy(p, i); this.ph = ph; }

  // inventory -> live state of a simulated player (weapon, nades, armour)
  _applyInv(p, equip) {
    if (!p.inv) return;
    this._own(p); if (!this.g.ref) { p.armour = p.inv.armour; p.nades = p.inv.nades; }
    if (!this.g.simulatedHere(p)) return;
    const own = this.g.ownedWeapons(p);
    if (this.g.ref) {
      const t = this.g.ref.T.get(p.id), L = t && this.g.ref.life(t); if (!L || !p.alive || p.afk) return; const has = [t.own[0] || null, t.own[1] || null].join() === [p.inv.primary || null, p.inv.secondary || null].join();
      if (!has || t.nades !== p.inv.nades || p.inv.armour > L.arm) this.g._refRearm(p, equip || !own.includes(p.weapon) ? own[0] : p.weapon); if (p.isLocal) { if (!has) this.g.vm.setWeapon(p.weapon); this.g.hud.setSlots(own); } return;
    }
    if (equip || !own.includes(p.weapon)) {
      const w = own[0];
      if (p.weapon !== w) { p.weapon = w; p.mag[w] = this.g.W(p, w).mag; if (p.isLocal) this.g.vm.setWeapon(w); }
    }
    if (p.isLocal) this.g.hud.setSlots(own);
  }

  // ---------------------------------------------------------------- net
  _send(ev = null, by = null) {
    const g = this.g; this.lastSend = g.time;
    if (!g.net) return;
    g.net.send('pl', { ph: this.ph, t: r2(this.t), r: this.round, sc: this.score, atk: this.atk, ch: this.ch, ts: this.targetSite, last: this.last, pl: this.planted ? 1 : 0, at: this.ph === 'buy' ? this.places : undefined, ev, by });
  }
  _sendEcon() {
    const g = this.g; this.econDirty = false; this._econT = g.time;
    if (!g.net) return;
    const e = {};
    for (const p of g.players.values()) if (p.inv) e[p.id] = [p.money, p.inv.primary || 0, p.inv.secondary, p.inv.armour, p.inv.nades, p.inv.kit ? 1 : 0];
    g.net.send('pinv', e);
  }

  onNet(d) {   // client: what the host says about the round
    const g = this.g; if (!this._got) { this._apply(d); return; }
    if (d.ph === this.ph && d.r === this.round && !(g._claims && g._claims.length) && this._fits(d)) this._apply(d); else g._claim(() => this._fits(d), (bad) => this._apply(d, bad), `round ${d.r}: ${d.ph} ${(d.last && d.ph === 'post' && d.last.why) || (d.ch && d.ch.s) || ''}`);
  }
  _apply(d, bad = false) {   // bad: it didn't happen like that. The round goes on as announced, but nobody gets anything for it
    const prevPh = this.ph, prevCh = this.ch.s;
    const first = !this._got; this._got = true;
    if (d.ph !== prevPh) { this._phT = this.g.time; if (!bad) this.g._phaseAt(d.ph); }
    if (first) this.score = d.sc; else if (d.ph === 'post' && prevPh !== 'post' && !bad) this._settle(d.last.w);
    this.ph = d.ph; this.t = d.t; if (!first && d.r !== this.round) { this.round = d.r; if (this._refit()) this._event('swap'); } this.round = d.r; this.atk = d.atk; this.ch = d.ch; this.targetSite = d.ts; this.last = d.last; this.planted = !!d.pl; this.places = d.at || {};
    this.g.match.t = d.t;
    if (first && d.ph !== 'buy') { this.joinedLate = true; for (const p of this.g.players.values()) if (this.g.simulatedHere(p)) { p.alive = false; p.respawnAt = Infinity; } }
    if (d.ev === 'round' || (d.ph === 'buy' && prevPh !== 'buy')) this._onRound();
    if (d.ev === 'live' || (d.ph === 'live' && prevPh === 'buy')) this._onLive();
    if (d.ev === 'planted' || (d.ph === 'planted' && prevPh !== 'planted')) this._onPlanted(d.by);
    if (d.ev === 'defused') this._onDefused(d.by);
    if (d.ev === 'end' || (d.ph === 'post' && prevPh !== 'post')) this._onEnd();
    if (d.ev === 'drop' && d.by) { const p = this.g.players.get(d.by); if (p && p.team === this.g.local.team) this.g.hud.feedText(`${p.name} dropped the charge`, '#ffd60a'); }
    if (d.ev === 'pick') { const p = this.g.players.get(d.by); if (p && p.team === this.g.local.team) this.g.hud.feedText(`${p.name} picked up the charge`, '#ffd60a'); }
  }
  // Money and purchases. Everybody keeps everybody's books, so what the host sends only says who bought what
  onEcon(e) {
    const g = this.g, first = !this._books && g._late; this._books = true; if (first) this._ledger(e, true); else g._claim(() => Object.entries(e).every(([id, v]) => { const p = g.players.get(id); return !p || !p.inv || this._cost(p, v) <= (p.money || 0); }), (bad) => this._ledger(e, false, bad), 'bought something without the money');
  }
  _cost(p, v) { const i = p.inv, P = PLANT.prices; return (v[1] && v[1] !== i.primary ? P[v[1]] : 0) + (v[2] && v[2] !== 'pistol' && v[2] !== i.secondary ? P[v[2]] : 0) + (v[3] > i.armour + 1 ? P.armour : 0) + Math.max(0, v[4] - i.nades) * P.nade + (v[5] && !i.kit ? P.kit : 0); }
  _ledger(e, first, bad = false) {
    for (const [id, v] of Object.entries(e)) {
      const p = this.g.players.get(id); if (!p) continue; if (!p.inv) this.initPlayer(p); const cost = this._cost(p, v); if (bad && cost > (p.money || 0) + 300) continue;   // (one kill I may not have heard of)
      const prevPrim = p.inv && p.inv.primary, prevSec = p.inv && p.inv.secondary;
      p.money = first ? v[0] : Math.max(0, (p.money || 0) - cost);
      p.inv = { primary: v[1] || null, secondary: v[2] || 'pistol', armour: v[3], nades: v[4], kit: !!v[5] };
      if (this.ph === 'buy' || !p.alive) this._applyInv(p, p.inv.primary !== prevPrim || p.inv.secondary !== prevSec);
    }
  }

  // ---------------------------------------------------------------- shared reactions
  _onRound() {
    const g = this.g;
    this.hold = null; this.spec = null; this._phT = g.time;
    for (const pr of g.projectiles) pr.dead = true;
    g.effects.clearHoles();
    for (const p of g.players.values()) {
      if (!p.inv) this.initPlayer(p);
      if (g.simulatedHere(p) && !p.afk && p.team) { const at = this.places[p.id]; g.spawn(p, Array.isArray(at) && at.length === 3 && at.every(Number.isFinite) ? at : null); this._applyInv(p, true); }
    }
    this.joinedLate = false;
    const L = g.local;
    if (L.team) {
      const role = L.team === this.atk ? 'ATTACK' : 'DEFEND';
      g.hud.announce(`ROUND ${this.round} · ${role}`, L.team === this.atk ? (this.ch.c === L.id ? `You carry the charge. Hold ${g.hud.key('use')} at A or B to plant.` : `Get the charge to a site. ${g.hud.key('buy')} to buy.`) : `Hold both sites. ${g.hud.key('buy')} to buy.`);
      if (!g.panelOpen) g.setPanel('buy');
    }
    sfx.tick();
  }
  _onLive() {
    const g = this.g; this._phT = g.time;
    if (g.panelOpen === 'buy') g.setPanel(null);
    sfx.go();
  }
  _onPlanted(by) {
    const g = this.g, p = g.players.get(by); this._phT = g.time; this._earn(p, PLANT.plantBonus); this.econDirty = true;
    if (p) { p.mObj = (p.mObj || 0) + 1; if (p.isLocal) g.onLocalObjective('plant'); }
    g.hud.announce('CHARGE PLANTED', `Site ${this.ch.site} · ${PLANT.fuse}s`);
    if (p) g.hud.feedText(`${p.name} planted the charge at ${this.ch.site}`, '#ff6b3d');
    sfx.planted();
  }
  _onDefused(by) {
    const g = this.g, p = g.players.get(by); this._earn(p, PLANT.defuseBonus);
    if (p) { p.mObj = (p.mObj || 0) + 1; if (p.isLocal) g.onLocalObjective('defuse'); }
    if (p) g.hud.feedText(`${p.name} defused the charge`, '#3ec1ff');
    sfx.defused();
  }
  _onEnd() {
    const g = this.g, L = g.local;
    if (!this.last) return;
    const { w, why } = this.last;
    const txt = { elim: 'Team eliminated', time: 'Time ran out', blown: 'The charge detonated', defused: 'The charge was defused' }[why] || '';
    g.hud.announce(w === L.team ? 'ROUND WON' : `${TEAMS[w].name} WINS THE ROUND`, `${txt} · ${TEAMS.A.name} ${this.score.A} – ${this.score.B} ${TEAMS.B.name}`);
    if (w === L.team) sfx.medal(); else sfx.alert();
    if (this.round === this.half && Math.max(this.score.A, this.score.B) < this.g.rules.limit) setTimeout(() => g.hud.announce('HALF TIME', 'Teams swap sides · money resets'), 2600);
  }
  _event(ev) { if (ev === 'swap') this.g.hud.feedText('Half time: teams swapped sides', '#ffd60a'); }

  // charge detonation: big boom, everyone near it takes heavy damage (online the referee works that part out)
  _blast(c = this.ch.p) {
    const g = this.g; if (!c) return;
    g.effects.explosion([c[0], c[1] + 0.5, c[2]], true);
    sfx.bigBoom(c);
    g.view.shake = 1; if (g.ref) return; g.brk.blast(c, PLANT.blastRadius, 1500);
    for (const p of g.players.values()) {
      if (!p.alive) continue;
      const pp = g.posOf(p), d = Math.hypot(pp[0] - c[0], pp[1] + 1 - c[1], pp[2] - c[2]);
      if (d > PLANT.blastRadius) continue;
      const dmg = d < PLANT.blastKill ? 999 : Math.round(150 * (1 - (d - PLANT.blastKill) / (PLANT.blastRadius - PLANT.blastKill)) + 10);
      g.damage(p, dmg, null, 'charge', false, c);
    }
  }

  // kill rewards + charge drop (every client runs this from onDeath; only the host changes money)
  onDeath(v, k, weapon, pos) {
    const g = this.g;
    if (k && k.team && v.team && k.team !== v.team && (this.ph === 'live' || this.ph === 'planted')) { this._earn(k, weapon === 'knife' ? PLANT.knifeKill : PLANT.kill); this.econDirty = true; }
    if (g.isHost) {
      if (this.ch.s === 'carried' && this.ch.c === v.id) {
        this.ch = { s: 'dropped', c: null, p: pos ? [pos[0], pos[1], pos[2]] : [...g.posOf(v)], site: null };
        this._send('drop');
      }
    }
    if (v.isLocal) { this.hold = null; }
  }

  // ---------------------------------------------------------------- local per-frame
  // returns true when the local player is busy planting/defusing (movement + shooting locked)
  updateLocal(dt, keys) {
    const g = this.g, L = g.local;
    const act = this.actionAvailable(L);
    const want = act && keys.has('KeyF');
    if (want) {
      if (!this.hold || this.hold.kind !== act) { this.hold = { kind: act, t: 0, need: this.holdTime(L, act) }; if (g.net) g.net.send('plp', { id: L.id, k: act }); sfx.plantStart(); }
      if (this._moving(L)) this.hold.t = 0; this.hold.t += dt;
      if (Math.floor(this.hold.t * 4) !== Math.floor((this.hold.t - dt) * 4)) sfx.plantTick();
      if (this.hold.t >= this.hold.need) {
        const pos = [...L.ms.pos];
        this.hold = null;
        if (g.ref) g._act(L, ['X', act === 'plant' ? 1 : L.inv && L.inv.kit ? 3 : 2]); else this.hostAction(L.id, act, pos);
      }
    } else this.hold = null;
    return !!this.hold;
  }

  // X: throw the charge a couple of metres ahead so a teammate can grab it
  drop(p) {
    if (this.ch.s !== 'carried' || this.ch.c !== p.id || this.ph === 'post') return;
    const g = this.g;
    if (g.isHost) this.hostDrop(p.id); else if (g.net) g.net.send('pdrop', {}, g.hostId);
  }
  hostDrop(id) {
    const g = this.g, p = g.players.get(id);
    if (!p || this.ch.s !== 'carried' || this.ch.c !== id) return;
    const pos = g.posOf(p), fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    let x = pos[0], z = pos[2];
    for (let d = 1.8; d > 0; d -= 0.3) {     // as far ahead as the walls allow
      const h = g.world.raycast(pos[0], pos[1] + 0.6, pos[2], fx, 0, fz, d + 0.3);
      if (!h) { x = pos[0] + fx * d; z = pos[2] + fz * d; break; }
    }
    const down = g.world.raycast(x, pos[1] + 0.6, z, 0, -1, 0, 6);
    const y = down ? pos[1] + 0.6 - down.t : pos[1];
    this.ch = { s: 'dropped', c: null, p: [r2(x), r2(y), r2(z)], site: null, np: id, npT: g.time + 1.2 };
    this._send('drop', id);
  }

  _moving(p) { const t = this.g.ref && this.g.ref.T.get(p.id); return !!t && t.tick - t.still < 4; }   // online it counts from the moment you stand still

  // bots: host drives their plant / defuse holds
  botHold(b, dt, busy) {
    const p = b.p, act = this.actionAvailable(p);
    if (!act || busy) { b.holdT = 0; return false; }
    if (this._moving(p)) b.holdT = 0; b.holdT = (b.holdT || 0) + dt;
    if (b.holdT >= this.holdTime(p, act)) { b.holdT = 0; if (this.g.ref) this.g._act(p, ['X', act === 'plant' ? 1 : p.inv && p.inv.kit ? 3 : 2]); else this.hostAction(p.id, act, [...p.ms.pos]); }
    return true;
  }

  update(dt) {
    const g = this.g;
    for (const p of g.players.values()) if (p.twist) this._twisting(p);
    if (!g.isHost && g.match.phase === 'play') this.t -= dt;
    // charge mesh + beeping
    const cp = this.chargePos();
    const show = this.ch.s === 'planted' || this.ch.s === 'dropped' || (this.ch.s === 'carried' && this.carrier() && !this.carrier().isLocal);
    this.chargeMesh.visible = !!(show && cp);
    if (this.chargeMesh.visible) {
      if (this.ch.s === 'carried') { const c = this.carrier(); this.chargeMesh.position.set(cp[0] + Math.sin(c.yaw) * 0.3, cp[1] + (g.crouchOf(c) ? 0.75 : 1.15), cp[2] + Math.cos(c.yaw) * 0.3); this.chargeMesh.rotation.set(0, c.yaw, 0.0); }
      else { this.chargeMesh.position.set(cp[0], cp[1] + 0.02, cp[2]); this.chargeMesh.rotation.set(0, 0.4, 0); }
      this.chargeMesh.relight(0.2);
    }
    if (this.ch.s === 'planted' && this.ph === 'planted') {
      const k = Math.max(0, this.t / PLANT.fuse);
      const interval = 0.12 + 0.9 * k;
      this.beepT -= dt;
      if (this.beepT <= 0) { this.beepT = interval; sfx.beep(cp, k); this.blink = 0.09; g.effects.light([cp[0], cp[1] + 0.45, cp[2]], 5, [0.95, 0.16, 0.12], 0.16); }
      this.blink = Math.max(0, (this.blink || 0) - dt);
      this.chargeMesh.tint(this.blink > 0 ? '#ff4a3a' : '#6b1c1c');
    } else this.chargeMesh.tint(this.ch.s === 'defused' ? '#3ee07a' : '#6b1c1c');
  }

  // ---------------------------------------------------------------- HUD data
  buyItems(p) {
    const inv = p.inv || {};
    return BUY.map(it => {
      const price = PLANT.prices[it.id];
      const name = it.kind === 'gun' ? WEAPONS[it.id].name : it.name;
      const icon = it.kind === 'gun' ? ICONS[it.id] : ITEM_ICONS[it.id];
      let owned = false, off = (p.money ?? 0) < price, sub = '';
      if (it.kind === 'gun') { owned = inv.primary === it.id || inv.secondary === it.id; if (it.id in PLANT.silencers) sub = PLANT.silencers[it.id] ? 'silenced' : 'fits silencer'; }
      if (it.id === 'armour') owned = inv.armour >= 100;
      if (it.id === 'nade') { owned = inv.nades >= PLANT.maxNades; sub = `${inv.nades || 0}/${PLANT.maxNades}`; }
      if (it.id === 'kit') { owned = !!inv.kit; if (p.team !== this.def) { off = true; sub = 'defenders only'; } }
      return { id: it.id, name, icon, price, owned, off: off || owned, sub };
    });
  }
  buyHtml(p) {
    return buyHtml({ money: p.money ?? 0, items: this.buyItems(p), timeLeft: this.ph === 'buy' ? this.t : 0, role: p.team === this.atk ? 'ATTACK' : 'DEFEND' });
  }
}
