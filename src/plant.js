// PLANT & DEFUSE: attackers carry a charge to one of two sites, defenders stop or defuse it.
// One life per round, money between rounds, sides swap at half time. The host is authoritative
// for the round state, the charge and everyone's money / inventory; clients mirror it.
// Everybody is equal here: the same standard guns and knife for all, whatever they have unlocked or picked elsewhere.
import * as THREE from 'three';
import { PLANT, WEAPONS, PRIMARIES } from './config.js';
import { TEAMS, other } from './modes.js';
import { sfx } from './audio.js';
import { ICONS } from './hud.js';
import { buyHtml, ITEM_ICONS } from './panels.js';
import { siteProp, chargeProp } from './props.js';
import { THROW } from './utility.js';
import { Drops } from './drops.js';
import { Bodies } from './bodies.js';
import { Tactics } from './tactics.js';
import { gunProp } from './guns.js';

const r2 = (v) => Math.round(v * 100) / 100;
const BUY = [
  ...['mpistol', 'hcannon', 'smg', 'autosg', 'shotgun', 'burst', 'rifle', 'brute', 'lmg', 'dmr', 'sniper'].map(id => ({ id, kind: 'gun' })),
  { id: 'armour', name: 'Armour' }, ...Object.values(THROW).map(({ id, name }) => ({ id, name, kind: 'throw' })), { id: 'kit', name: 'Defuse kit' },
];
// one fixed object per gun: effectiveWeapon remembers its answer by object
const SILENCED = Object.fromEntries(Object.keys(PLANT.silencers).map(w => [w, { muzzle: 'supp', plain: true }]));
const kits = new Map();
const freshInv = () => ({ primary: null, secondary: 'pistol', armour: 0, nades: 0, smokes: 0, flashes: 0, kit: false });
const slotOf = (w) => (PRIMARIES.includes(w) ? 'primary' : 'secondary');

export class PlantMode {
  constructor(game) {
    this.g = game;
    this.cfg = game.map.plant;
    this.ph = 'wait'; this.t = 0; this.round = 0;
    this.score = { A: 0, B: 0 }; this.atk = 'A'; this.loss = { A: 0, B: 0 };
    this.ch = { s: 'none', c: null, p: null, site: null };
    this.planted = false; this.last = null; this.hold = null; this.lastSend = -9; this.econDirty = false;
    this.targetSite = 'A'; this.spec = null; this.beepT = 0; this.joinedLate = false; this.places = {};
    this.lone = {}; this.asks = new Map(); this.askT = new Map(); this.asked = new Set(); this.askAt = 0; this.camAt = 0; this.tickS = 0;
    for (const p of game.players.values()) this.initPlayer(p);
    this._buildVisuals(); this.drops = new Drops(this); this.bodies = new Bodies(this); this.tac = new Tactics(this);
  }

  // ---------------------------------------------------------------- helpers
  get frozen() { return this.ph === 'buy'; }
  get underWay() { return this.g.match.phase === 'play' && (this.ph === 'live' || this.ph === 'planted' || this.ph === 'post'); }
  get def() { return other(this.atk); }
  get half() { return Math.max(1, this.g.rules.limit - 1); }
  roleOf(p) { return p.team === this.atk ? 'attack' : 'defend'; }
  initPlayer(p) { if (!p.inv) { p.inv = freshInv(); p.money = PLANT.startMoney; } }
  _resetInv(p) { p.inv = freshInv(); }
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
    if (g.time >= t.at) this.setSilencer(p, t.w, t.on);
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

  dispose() { this.g.util.clear(); this.drops.dispose(); this.bodies.clear(); if (this.group) { this.g.scene.remove(this.group); for (const c of this.group.children) c.free(); } }

  // ---------------------------------------------------------------- host: match + rounds
  resetMatch() {
    this.round = 0; this.score = { A: 0, B: 0 }; this.atk = 'A'; this.loss = { A: 0, B: 0 };
    this.ch = { s: 'none', c: null, p: null, site: null }; this.ph = 'wait'; this.last = null; this.planted = false;
    for (const p of this.g.players.values()) { this._resetInv(p); p.money = PLANT.startMoney; }
    this.econDirty = true;
  }

  startMatch() { this.resetMatch(); this._startRound(); }

  _startRound() {
    const g = this.g;
    this.round++;
    if (this.round === this.half + 1) {   // half time: swap sides, fresh economy
      this.atk = other(this.atk); this.loss = { A: 0, B: 0 };
      for (const p of g.players.values()) { this._resetInv(p); p.money = PLANT.startMoney; }
      this._event('swap');
    } else {
      for (const p of g.players.values()) {
        if (!p.inv) this.initPlayer(p);
        if (!p.alive || p.afk) this._resetInv(p);
        else { p.inv.armour = Math.round(p.ms ? (p.armour || 0) : (p.rArmour ?? p.inv.armour)); for (const { has, max } of Object.values(THROW)) p.inv[has] = Math.min(p.inv[has] || 0, max); }
      }
    }
    for (const p of g.players.values()) if (p.team !== this.def) p.inv.kit = false;
    const atk = this._members(this.atk);
    const humans = atk.filter(p => !p.isBot);
    const pickFrom = humans.length && Math.random() < 0.7 ? humans : atk;
    const carrier = pickFrom.length ? pickFrom[Math.floor(Math.random() * pickFrom.length)] : null;
    this.ch = carrier ? { s: 'carried', c: carrier.id, p: null, site: null } : { s: 'none', c: null, p: null, site: null };
    this.targetSite = Math.random() < 0.5 ? 'A' : 'B';
    this.planted = false; this.last = null; this.lone = {}; this.drops.clear();
    for (const p of g.players.values()) p.rk = p.rh = p.rp = 0;
    this.asks.clear(); this.asked.clear(); for (const b of g.bots) this._botBuy(b);
    g.brk.resetAll();      // doors open, panels + glass whole again
    this.ph = 'buy'; this.t = PLANT.buyTime;
    this.places = Object.fromEntries([...g.startPlaces()].map(([id, s]) => [id, s.map(r2)]));   // the host gives everybody their own place
    this.tac.reset(); this._sendEcon(); this._send('round');
    this._onRound();
  }

  _endRound(w, why) {
    const g = this.g, l = other(w);
    if (this.ph === 'post') return;
    this.score[w]++;
    this.last = { w, why, ...this._starOf(w, why) };
    for (const p of g.players.values()) {
      if (!p.team) continue;
      if (p.team === w) p.money += PLANT.win;
      else p.money += Math.min(PLANT.lossMax, PLANT.lossBase + PLANT.lossStep * this.loss[l]);
      if (p.team === this.atk && l === this.atk && this.planted) p.money += PLANT.plantTeamBonus;
      p.money = Math.min(PLANT.maxMoney, p.money);
    }
    this.loss[l] = Math.min(4, this.loss[l] + 1); this.loss[w] = 0;
    this.ph = 'post'; this.t = PLANT.post + (this._replays() ? PLANT.replay : 0);
    this._sendEcon(); this._send('end');
    this._onEnd();
  }

  hostUpdate(dt) {
    const g = this.g, m = g.match; this.tac.update();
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
    if (this.ph !== 'buy') this.drops.hostUpdate();
    if (this.ph === 'buy' && this.t > 0 && g.time > this.askAt) { this.askAt = g.time + 0.4; this._botAsks(); }
    if (this.ph === 'buy') { if (this.t <= 0) { this.asks.clear(); this.ph = 'live'; this.t = g.rules.time; this._send('live'); this._onLive(); } }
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
        else if (this.t <= 0) { this.ch.s = 'blown'; this._send('blown'); this._blast(); this._endRound(this.atk, 'blown'); }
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
  hostAction(id, kind, pos) {
    const g = this.g, p = g.players.get(id);
    if (!p || !p.alive) return;
    if (kind === 'plant') {
      if (this.ph !== 'live' || this.ch.s !== 'carried' || this.ch.c !== id) return;
      const site = this.siteAt(pos, 0.6);
      if (!site) return;
      this.ch = { s: 'planted', c: null, p: [r2(pos[0]), r2(pos[1]), r2(pos[2])], site };
      this.planted = true; this.ph = 'planted'; this.t = PLANT.fuse;
      p.money = Math.min(PLANT.maxMoney, p.money + PLANT.plantBonus); p.rp = 1; this.econDirty = true;
      this._send('planted', id);
      this._onPlanted(id);
    } else if (kind === 'defuse') {
      if (this.ph !== 'planted' || p.team !== this.def || !this.ch.p) return;
      const pp = g.posOf(p);
      if (Math.hypot(pp[0] - this.ch.p[0], pp[1] - this.ch.p[1], pp[2] - this.ch.p[2]) > PLANT.defuseRange + 1) return;
      this.ch.s = 'defused';
      p.money = Math.min(PLANT.maxMoney, p.money + PLANT.defuseBonus); p.rp = 2;
      this._send('defused', id);
      this._onDefused(id);
      this._endRound(this.def, 'defused');
    }
  }

  // ---------------------------------------------------------------- host: who made the round
  // a round won by a kill ends with a replay of it, except the one that decides the match: the final killcam shows that
  _replays() { return !!this.last && this.last.why === 'elim' && Math.max(this.score.A, this.score.B) < this.g.rules.limit; }
  // somebody is the last of their team: one against n
  _checkLast(team) {
    const left = this._alive(team), n = this._alive(other(team)).length;
    if (this.lone[team] || left.length !== 1 || !n || this._members(team).length < 2 || (this.ph !== 'live' && this.ph !== 'planted')) return;
    this.lone[team] = { id: left[0].id, n };
    this._send('last', left[0].id, n); this._onLast(left[0].id, n);
  }
  // the best player of the winning team, for the card at the end of the round
  _starOf(w, why) {
    const one = this.lone[w], clutch = (p) => (one && one.id === p.id && one.n > 1 ? one.n : 0); let best = null, bv = 0;
    for (const p of this.g.players.values()) {
      if (p.team !== w) continue;
      const v = (p.rk || 0) * 100 + (p.rh || 0) * 20 + (p.rp === 2 ? 180 : p.rp === 1 ? (why === 'blown' ? 150 : 60) : 0) + clutch(p) * 90;
      if (v > bv) { bv = v; best = p; }
    }
    return best ? { m: best.id, k: best.rk || 0, x: best.rp || 0, n: clutch(best) } : {};
  }

  // ---------------------------------------------------------------- buying
  // buy item index i for player p (host applies; clients ask the host)
  buy(p, i) { const g = this.g; if (g.isHost) this.hostBuy(p, i); else if (g.net) g.net.send('buy', { i }, g.hostId); }
  // Ask the team for a gun; asking for the same one again takes it back. Any teammate with the money can say yes and pays for it
  ask(p, i) { const g = this.g; if (g.isHost) this.hostAsk(p, i); else if (g.net) g.net.send('buy', { i, q: 1 }, g.hostId); }
  accept(p, id) { const g = this.g; if (g.isHost) this.hostAccept(p, id); else if (g.net) g.net.send('buy', { f: id }, g.hostId); }
  hostAsk(p, i) {
    const it = BUY[i]; if (!it || it.kind !== 'gun' || !p || !p.inv || !p.team || !p.alive || p.afk || this.ph !== 'buy' || this._cant(p, it)) return false;
    this._setAsk(p, this.asks.get(p.id) === i ? null : i); this._sendEcon(); return true;
  }
  hostAccept(p, id) { const i = this.asks.get(id); return i !== undefined && id !== (p && p.id) && this.hostBuy(p, i, id); }
  _setAsk(p, i) {
    const was = this.asks.get(p.id), L = this.g.local; if (i === null || i === undefined) { this.asks.delete(p.id); return; } if (was === i) return; this.asks.set(p.id, i); this.askT.set(p.id, this.g.time);
    if (p !== L && p.team === L.team && L.inv && !this.g.panelOpen && L.money >= PLANT.prices[BUY[i].id]) this.g.hud.feedText(`${p.name} asks for: ${WEAPONS[BUY[i].id].name}. Buy it for them in the buy menu (${this.g.hud.key('buy')})`, '#ffd60a');
  }
  // Why somebody can't have this right now: 'have' (enough of it), 'no' (not for them), or null if they can
  _cant(q, it) {
    const inv = q.inv;
    if (it.kind === 'gun') return inv[slotOf(it.id)] === it.id ? 'have' : null;
    if (it.id === 'armour') return inv.armour >= 100 ? 'have' : null;
    if (it.kind === 'throw') { const K = THROW[it.id]; return inv[K.has] >= K.max ? 'have' : null; }
    return inv.kit ? 'have' : q.team !== this.def ? 'no' : null;
  }
  // to: the teammate whose request this answers (p pays)
  hostBuy(p, i, to = null) {
    const it = BUY[i], q = to && to !== (p && p.id) ? this.g.players.get(to) : p;
    if (!it || !p || !q || !q.inv || this.ph !== 'buy' || !p.team || q.team !== p.team || (q !== p && (!q.alive || q.afk))) return false;
    const price = PLANT.prices[it.id], inv = q.inv;
    if (!(p.money >= price) || this._cant(q, it)) return false;
    if (it.kind === 'gun') inv[slotOf(it.id)] = it.id;
    else if (it.id === 'armour') inv.armour = 100;
    else if (it.kind === 'throw') inv[THROW[it.id].has]++;
    else inv.kit = true;
    p.money -= price; if (it.kind === 'gun' && (q !== p || this.asks.get(q.id) === i)) this.asks.delete(q.id);
    this._applyInv(q, true);
    this.econDirty = true; this._sendEcon();
    if (q !== p) { this._send('gift', p.id, { q: q.id, i }); this._onGift(p.id, q.id, i); }
    return true;
  }
  _onGift(from, to, i) {
    const g = this.g, a = g.players.get(from), b = g.players.get(to), it = BUY[i]; if (!a || !b || !it) return;
    const what = it.kind === 'gun' ? WEAPONS[it.id].name : it.name;
    if (b.isLocal) { g.hud.notice(`${a.name} bought you: ${what}`); sfx.pickup(); }
    else if (a.isLocal) { g.hud.feedText(`You bought ${b.name}: ${what}`, '#4ade6b'); sfx.pickup(); }
  }

  _botBuy(b) {
    const p = b.p, inv = p.inv; if (!inv || !p.team) return;
    const P = PLANT.prices, buy = (id) => this.hostBuyRaw(p, id);
    const pistolRound = this.round === 1 || this.round === this.half + 1;
    const wantSniper = b.role === 'sniper';
    if (!inv.primary) {
      if (wantSniper && p.money >= P.sniper + P.armour) { buy('sniper'); buy('armour'); }
      else if (p.money >= P.rifle + P.armour) { buy(Math.random() < 0.75 ? 'rifle' : 'shotgun'); buy('armour'); }
      else if (p.money >= 2000 || (!pistolRound && p.money >= P.smg && Math.random() < 0.5)) { buy(p.money >= P.rifle ? 'rifle' : 'smg'); }
      else if (pistolRound) { if (Math.random() < 0.5) buy('armour'); else buy('hcannon'); }
    } else if (inv.armour < 50 && p.money >= P.armour) buy('armour');
    if (p.team === this.def && p.money > 900 && Math.random() < 0.6) buy('kit');
    if (p.money > 700 && Math.random() < 0.6) buy('smoke');
    if (p.money > 700 && Math.random() < 0.6) buy('flash');
    if (p.money > 1200 && Math.random() < 0.6) buy('nade');
    this._applyInv(p, true);
  }
  // Bots use the same requests: the ones who can't afford a gun ask for one, the ones with money left say yes. People are helped
  // first and quickly; a bot's request waits a while, so that a person can answer it
  _botAsks() {
    const g = this.g, t = g.time, price = (i) => PLANT.prices[BUY[i].id], members = (p) => this._members(p.team).filter(q => q !== p && q.alive && q.inv);
    for (const b of g.bots) {
      const p = b.p; if (!p.team || !p.inv || p.inv.primary || this.asks.has(p.id) || this.asked.has(p.id) || this.t > PLANT.buyTime - 1.5 || Math.random() > 0.2) continue;
      const w = Math.random() < 0.6 ? 'rifle' : 'smg', i = BUY.findIndex(x => x.id === w); if (p.money >= price(i) || !members(p).some(q => q.money >= price(i) + (q.isBot ? 1000 : 0))) continue;
      this.asked.add(p.id); this.hostAsk(p, i);
    }
    for (const [id, i] of this.asks) {
      const q = g.players.get(id); if (!q || !q.team || q.afk) { this.asks.delete(id); this.econDirty = true; continue; } if (t - this.askT.get(id) < (q.isBot ? 5 : 1.2)) continue;
      const rich = members(q).filter(m => m.isBot && m.inv.primary && m.money >= price(i) + (q.isBot ? 1000 : 0)).sort((x, y) => y.money - x.money)[0]; if (rich) this.hostAccept(rich, id);
    }
  }
  hostBuyRaw(p, id, to = null) { const i = BUY.findIndex(x => x.id === id); if (i < 0) return; const ph = this.ph; this.ph = 'buy'; this.hostBuy(p, i, to); this.ph = ph; }

  // inventory -> live state of a simulated player (weapon, nades, armour)
  _applyInv(p, equip) {
    if (!p.inv) return;
    p.armour = p.inv.armour; for (const { has } of Object.values(THROW)) p[has] = p.inv[has];
    if (!this.g.simulatedHere(p)) return;
    const own = this.g.ownedWeapons(p);
    if (equip || !own.includes(p.weapon)) {
      const w = own[0];
      if (p.weapon !== w) { p.weapon = w; p.mag[w] = this.g.W(p, w).mag; if (p.isLocal) this.g.vm.setWeapon(w); }
    }
    if (p.isLocal) this.g.hud.setSlots(own);
  }

  // a gun from the floor, into the hands: only the gun changes. m = rounds in it (null: full)
  applyGun(p, w, m = null) {
    const g = this.g; p.inv[slotOf(w)] = w; if (!g.simulatedHere(p) || !p.alive) return;
    const full = g.W(p, w).mag; p.mag[w] = Number.isFinite(m) ? Math.max(0, Math.min(full, m)) : full;
    if (p.isLocal) { g.hud.setSlots(g.ownedWeapons(p)); sfx.pickup(); }
    g.switchWeapon(p, w);
  }

  // ---------------------------------------------------------------- net
  _send(ev = null, by = null, x = undefined) {
    const g = this.g; this.lastSend = g.time;
    if (!g.net) return;
    g.net.send('pl', { ph: this.ph, t: r2(this.t), r: this.round, sc: this.score, atk: this.atk, ch: this.ch, ts: this.targetSite, last: this.last, pl: this.planted ? 1 : 0, at: this.ph === 'buy' ? this.places : undefined, ev, by, x });
  }
  _sendEcon() {
    const g = this.g; this.econDirty = false; this._econT = g.time;
    if (!g.net) return;
    const e = {};
    for (const p of g.players.values()) if (p.inv) e[p.id] = [p.money, p.inv.primary || 0, p.inv.secondary, p.inv.armour, p.inv.nades, p.inv.kit ? 1 : 0, p.inv.smokes, p.inv.flashes, this.asks.has(p.id) ? this.asks.get(p.id) + 1 : 0];
    g.net.send('pinv', e);
  }

  onNet(d) {   // client: authoritative round state from the host
    const prevPh = this.ph, prevCh = this.ch.s;
    const first = !this._got; this._got = true;
    this.ph = d.ph; this.t = d.t; this.round = d.r; this.score = d.sc; this.atk = d.atk; this.ch = d.ch; this.targetSite = d.ts; this.last = d.last; this.planted = !!d.pl; this.places = d.at || {};
    this.g.match.t = d.t;
    if (first && d.ph !== 'buy') { this.joinedLate = true; for (const p of this.g.players.values()) if (this.g.simulatedHere(p)) { p.alive = false; p.respawnAt = Infinity; } }
    if (d.ev === 'round' || (d.ph === 'buy' && prevPh !== 'buy')) this._onRound();
    if (d.ev === 'live' || (d.ph === 'live' && prevPh === 'buy')) this._onLive();
    if (d.ev === 'planted' || (d.ph === 'planted' && prevPh !== 'planted')) this._onPlanted(d.by);
    if (d.ev === 'defused') this._onDefused(d.by);
    if (d.ev === 'blown' || (this.ch.s === 'blown' && prevCh !== 'blown')) this._blast();
    if (d.ev === 'end' || (d.ph === 'post' && prevPh !== 'post')) this._onEnd();
    if (d.ev === 'swap') this._event('swap');
    if (d.ev === 'last') this._onLast(d.by, +d.x || 1);
    if (d.ev === 'gift' && d.x) this._onGift(d.by, d.x.q, d.x.i);
    if (d.ev === 'drop' && d.by) { const p = this.g.players.get(d.by); if (p && p.team === this.g.local.team) this.g.hud.feedText(`${p.name} dropped the charge`, '#ffd60a'); }
    if (d.ev === 'pick') { const p = this.g.players.get(d.by); if (p && p.team === this.g.local.team) this.g.hud.feedText(`${p.name} picked up the charge`, '#ffd60a'); }
  }
  onEcon(e) {
    for (const [id, v] of Object.entries(e)) {
      const p = this.g.players.get(id); if (!p) continue;
      const prevPrim = p.inv && p.inv.primary, prevSec = p.inv && p.inv.secondary;
      p.money = v[0];
      p.inv = { primary: v[1] || null, secondary: v[2] || 'pistol', armour: v[3], nades: v[4], kit: !!v[5], smokes: v[6] || 0, flashes: v[7] || 0 }; this._setAsk(p, this.ph === 'buy' && v[8] ? v[8] - 1 : null);
      if (this.ph === 'buy' || !p.alive) this._applyInv(p, p.inv.primary !== prevPrim || p.inv.secondary !== prevSec);
    }
  }

  // ---------------------------------------------------------------- shared reactions
  _onRound() {
    const g = this.g;
    this.hold = null; this.spec = null; this.camAt = 0; this.tickS = 0; this.solo = null; if (!this.g.isHost) this.asks.clear();
    for (const pr of g.projectiles) pr.dead = true;
    g.effects.clearHoles(); g.util.clear(); this.bodies.clear(); g.hud.roundCard(null);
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
    const g = this.g;
    if (g.panelOpen === 'buy') g.setPanel(null);
    sfx.go();
  }
  _onPlanted(by) {
    const g = this.g, p = g.players.get(by);
    if (p) { p.mObj = (p.mObj || 0) + 1; if (p.isLocal) g.onLocalObjective('plant'); }
    g.hud.announce('CHARGE PLANTED', `Site ${this.ch.site} · ${PLANT.fuse}s`);
    if (p) g.hud.feedText(`${p.name} planted the charge at ${this.ch.site}`, '#ff6b3d');
    sfx.planted();
  }
  _onDefused(by) {
    const g = this.g, p = g.players.get(by);
    if (p) { p.mObj = (p.mObj || 0) + 1; if (p.isLocal) g.onLocalObjective('defuse'); }
    if (p) g.hud.feedText(`${p.name} defused the charge`, '#3ec1ff');
    sfx.defused();
  }
  _onEnd() {
    const g = this.g, L = g.local;
    if (!this.last) return;
    const { w, why } = this.last; this.solo = null; g.endT = g.time;
    const txt = { elim: 'Team eliminated', time: 'Time ran out', blown: 'The charge detonated', defused: 'The charge was defused' }[why] || '';
    g.hud.announce(w === L.team ? 'ROUND WON' : `${TEAMS[w].name} WINS THE ROUND`, `${txt} · ${TEAMS.A.name} ${this.score.A} – ${this.score.B} ${TEAMS.B.name}`);
    if (w === L.team) sfx.medal(); else sfx.alert();
    // the player of the round, and a replay of the kill that ended it (a moment later, so the end itself is seen live first)
    const l = this.last, star = l.m && g.players.get(l.m);
    if (star) {
      const did = [l.n > 1 ? `won a 1 v ${l.n}` : '', l.x === 2 ? 'defused the charge' : l.x === 1 ? 'planted the charge' : '', l.k ? `${l.k} kill${l.k === 1 ? '' : 's'}` : ''].filter(Boolean);
      g.hud.roundCard({ title: l.n > 1 ? 'Clutch' : 'Player of the round', name: star.name, color: g.displayColor(star), me: star.isLocal, text: did.join(', ') });
      if (l.n > 1) { star.mClutch = Math.max(star.mClutch || 0, l.n); star.score += l.n * 100; if (star.isLocal) { g.onLocalObjective('clutch'); sfx.streak(); } }
    }
    if (this._replays() && g.settings.killcam !== false) this.camAt = g.time + 0.9;
    if (this.round === this.half && Math.max(this.score.A, this.score.B) < this.g.rules.limit) setTimeout(() => g.hud.announce('HALF TIME', 'Teams swap sides · money resets'), 2600);
  }
  // the last one standing. The words come from Infection's last survivor (game.js lastOne)
  _onLast(id, n) {
    const g = this.g, p = g.players.get(id); if (!p) return;
    this.solo = { id, n, beat: 0 };
    g.lastOne(p, `1 V ${n}`, n > 1 ? 'You are the last one standing' : 'Just the two of you', n > 1 ? `${p.name} is the last one standing: 1 v ${n}` : null, g.displayColor(p));
  }
  _event(ev) { if (ev === 'swap') this.g.hud.feedText('Half time: teams swapped sides', '#ffd60a'); }

  // charge detonation: big boom, everyone near it takes heavy damage (owners apply it)
  _blast() {
    const g = this.g, c = this.ch.p; if (!c) return;
    g.effects.explosion([c[0], c[1] + 0.5, c[2]], true);
    sfx.bigBoom(c);
    g.brk.blast(c, PLANT.blastRadius, 1500); this.bodies.blast(c, PLANT.blastRadius, 13);
    g.view.shake = 1;
    for (const p of g.players.values()) {
      if (!p.alive || !g.ownsDamage(p)) continue;
      const pp = g.posOf(p), d = Math.hypot(pp[0] - c[0], pp[1] + 1 - c[1], pp[2] - c[2]);
      if (d > PLANT.blastRadius) continue;
      const dmg = d < PLANT.blastKill ? 999 : Math.round(150 * (1 - (d - PLANT.blastKill) / (PLANT.blastRadius - PLANT.blastKill)) + 10);
      g.damage(p, dmg, null, 'charge', false, c);
    }
  }

  // kill rewards + charge drop (every client runs this from onDeath; only the host changes money)
  onDeath(v, k, weapon, pos, head) {
    const g = this.g;
    if (this.solo && this.solo.id === v.id) this.solo = null;
    this.bodies.add(v, k, pos);
    if (g.isHost) {
      if (k && k.team !== v.team) { k.rk = (k.rk || 0) + 1; if (head) k.rh = (k.rh || 0) + 1; }
      this.drops.fromBody(v, pos); this._checkLast(v.team); this.tac.onDeath(v, k, pos);
      if (k && k.team && v.team && k.team !== v.team && (this.ph === 'live' || this.ph === 'planted')) {
        k.money = Math.min(PLANT.maxMoney, k.money + (weapon === 'knife' ? PLANT.knifeKill : PLANT.kill)); this.econDirty = true;
      }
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
      this.hold.t += dt;
      if (Math.floor(this.hold.t * 4) !== Math.floor((this.hold.t - dt) * 4)) sfx.plantTick();
      if (this.hold.t >= this.hold.need) {
        const pos = [...L.ms.pos];
        this.hold = null;
        if (g.isHost) this.hostAction(L.id, act, pos); else if (g.net) g.net.send('pla', { k: act, p: pos.map(r2) }, g.hostId);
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

  // bots: host drives their plant / defuse holds
  botHold(b, dt, busy) {
    const p = b.p, act = this.actionAvailable(p);
    if (!act || busy) { b.holdT = 0; return false; }
    b.holdT = (b.holdT || 0) + dt;
    if (b.holdT >= this.holdTime(p, act)) { b.holdT = 0; this.hostAction(p.id, act, [...p.ms.pos]); }
    return true;
  }

  // The last ten seconds, of the round clock and of the charge: a tick every second, then a heartbeat that gets faster.
  _tense(dt) {
    const g = this.g, L = g.local, S = this.solo;
    if (this.camAt && g.time >= this.camAt) { this.camAt = 0; const k = g.killcam.lastKill; if (this.ph === 'post' && k && g.time - k.t < 2.5) g.killcam.start(k, 'round'); }
    if (S && S.id === L.id && L.alive && (this.ph === 'live' || this.ph === 'planted') && (S.beat -= dt) <= 0) { S.beat = 1.05; sfx.heart(); }
    const s = this.ph === 'live' || this.ph === 'planted' ? Math.ceil(this.t) : 99;
    if (s > 10 || s <= 0 || s === this.tickS) return;
    this.tickS = s; sfx.tick();
    if (this.ph !== 'planted') { if (s === 10) g.hud.notice(L.team === this.atk ? '10 seconds left to plant' : 'Hold on for 10 more seconds'); return; }
    if (s === 10) g.hud.notice('10 seconds until it blows');
    if (s <= 5) { sfx.heart(1 + (5 - s) * 0.12); const c = this.ch.p, q = L.alive && L.ms.pos; if (q && Math.hypot(q[0] - c[0], q[2] - c[2]) < PLANT.blastRadius) g.view.shake = Math.max(g.view.shake, 0.1 + (5 - s) * 0.05); }
  }
  // what to tell somebody standing near a charge that is about to blow: null when there is nothing to worry about
  warning(p) {
    if (this.ph !== 'planted' || this.t > 10 || !this.ch.p || !p.alive) return null;
    const q = this.g.posOf(p), c = this.ch.p; if (Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]) > PLANT.blastRadius) return null;
    const need = this.holdTime(p, 'defuse') - (this.hold ? this.hold.t : 0);
    return p.team === this.def ? (this.t < need ? 'Too late to defuse. Get clear!' : null) : this.t < 7 ? 'Get clear of the blast!' : null;
  }

  update(dt) {
    const g = this.g;
    for (const p of g.players.values()) if (p.twist) this._twisting(p);
    this._tense(dt); this.drops.update(dt); this.bodies.update(dt);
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
    return BUY.map((it, i) => {
      const price = PLANT.prices[it.id], why = this._cant(p, it), gun = it.kind === 'gun', name = gun ? WEAPONS[it.id].name : it.name, icon = gun ? ICONS[it.id] : ITEM_ICONS[it.id];
      let sub = '';
      if (gun && it.id in PLANT.silencers) sub = PLANT.silencers[it.id] ? 'silenced' : 'fits silencer';
      if (it.kind === 'throw') { const K = THROW[it.id]; sub = `${p.inv[K.has] || 0}/${K.max}`; }
      if (it.id === 'kit' && why === 'no') sub = 'defenders only';
      return { id: it.id, gear: !gun, name, icon, price, owned: why === 'have', off: !!why || (p.money ?? 0) < price, sub, ask: gun && why !== 'have', asked: this.asks.get(p.id) === i };
    });
  }
  buyHtml(p) {
    if (!p.inv) this.initPlayer(p);
    const wants = (m) => { const i = this.asks.get(m.id); if (i === undefined) return null; const id = BUY[i].id, price = PLANT.prices[id]; return { name: WEAPONS[id].name, icon: ICONS[id], price, ok: (p.money ?? 0) >= price }; };
    const team = this._members(p.team).filter(q => q !== p && q.inv && q.alive).map(m => ({ id: m.id, name: m.name, money: m.money ?? 0, gun: ICONS[m.inv.primary || m.inv.secondary], armour: m.inv.armour > 0, bare: !m.inv.primary, want: wants(m) })).sort((a, b) => (a.id < b.id ? -1 : 1));
    return buyHtml({ money: p.money ?? 0, items: this.buyItems(p), team, role: p.team === this.atk ? 'ATTACK' : 'DEFEND' });
  }
}
