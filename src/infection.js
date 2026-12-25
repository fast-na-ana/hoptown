// INFECTION — a 5-round match on Hollow Pines (Call of Duty style: the infected respawn).
//
// Every round the lobby is reshuffled: 30 % start infected (rounded, at least one each side), the
// rest are survivors. Anyone the infected kill turns. Rounds:
//   1–2  SURVIVAL    survivors win if anyone is still human at the buzzer
//   3–4  GENERATOR   survivors carry 3 parts from the outer ring to the generator room, then hold
//                    the room while it powers up (progress pauses while infected are inside).
//                    Power before the buzzer or the infected win.
//   5    EXTRACTION  the landing zone is announced with 60 s left, the helicopter lands at 30 s and
//                    takes off at 0:00 — survivors inside the zone are extracted (worth 2 points).
// The infected also win any round by turning everyone. Points go to the side a player STARTED the
// round on: a survivor who got turned gets nothing when the infected win (and no win if the
// survivors do), but still earns half XP for their kills and infections.
// The host runs the rounds and objectives and broadcasts 'ist'; team changes travel with the roster.
import * as THREE from 'three';
import { TEAMS } from './modes.js';
import { sfx } from './audio.js';

export const ROUNDS = [
  { type: 'survive', time: 120, name: 'SURVIVAL' },
  { type: 'survive', time: 120, name: 'SURVIVAL' },
  { type: 'generator', time: 180, name: 'GENERATOR' },
  { type: 'generator', time: 180, name: 'GENERATOR' },
  { type: 'extract', time: 180, name: 'EXTRACTION' },
];
// the infected get a little stronger every round
export const ZOMBIE = { hp: [120, 130, 140, 150, 160], respawn: [3, 2.75, 2.25, 2, 1.75], speed: [1.1, 1.12, 1.15, 1.18, 1.2], regen: 1.6, claw: 60 };   // claws: two hits turn a survivor
// survivors heal slower as the night goes on (regen delay x, regen rate x), and carrying a part slows you
export const SURV = { regenDelay: [1, 1.25, 1.5, 1.75, 2], regenRate: [1, 0.8, 0.6, 0.5, 0.45], carrySpeed: 0.85 };
export const INF = { pre: 7, post: 7, share: 0.3, parts: 3, pick: 1.7, hold: [30, 30, 30, 40, 40], announce: 60, land: 30 };
const r2 = (v) => Math.round(v * 100) / 100;
const ZONE_C = { NW: [-44, 0, -35], NE: [44, 0, -35], SW: [-44, 0, 35], SE: [44, 0, 35] };

export function infectedCount(n) { return n < 2 ? 0 : Math.max(1, Math.min(n - 1, Math.round(n * INF.share))); }

export class Infection {
  constructor(game) {
    this.g = game;
    this.ownsRounds = true;
    this.st = this._fresh();
    this.lastSend = -9;
    this.vis = null;
  }
  get cfg() { return (this.g.map && this.g.map.infection) || null; }
  _fresh() { return { r: 0, ph: 'wait', t: 0, gen: null, lz: 0, res: [], last: null }; }
  get round() { return ROUNDS[Math.min(this.st.r, ROUNDS.length - 1)]; }
  get live() { return this.g.match.phase === 'play' && this.st.ph === 'live'; }

  // ---------------------------------------------------------------- player rules
  isZombie(p) { return p.team === 'B'; }
  loadout(p) { return this.isZombie(p) ? { primary: null, secondary: null } : null; }
  noNades(p) { return this.isZombie(p); }
  maxHp(p) { return this.isZombie(p) ? ZOMBIE.hp[this.st.r] || 130 : 0; }
  speedMul(p) { return this.isZombie(p) ? ZOMBIE.speed[this.st.r] || 1.12 : p.carry ? SURV.carrySpeed : 1; }
  meleeDamage(p) { return this.isZombie(p) ? ZOMBIE.claw : 0; }
  regenMul(p) { return this.isZombie(p) ? ZOMBIE.regen : SURV.regenRate[this.st.r] || 1; }
  regenDelayMul(p) { return this.isZombie(p) ? 1 : SURV.regenDelay[this.st.r] || 1; }
  respawnTime(p) { return this.isZombie(p) ? ZOMBIE.respawn[this.st.r] || 2.5 : 0; }   // 0 = the normal delay (a survivor who just turned)
  frozen(p) { return this.g.match.phase === 'play' && this.st.ph === 'pre' && this.isZombie(p); }   // infected wait at their spawn during the countdown
  noDamage() { return this.g.match.phase === 'play' && this.st.ph !== 'live'; }
  counts() {
    const c = { A: 0, B: 0 };
    for (const p of this.g.players.values()) if (p.team && !p.afk) c[p.team]++;
    return c;
  }
  spawnPool(p) {
    const g = this.g, cfg = this.cfg;
    if (!cfg) return g.map.spawns;
    if (!this.isZombie(p)) return cfg.survivors;
    const keys = Object.keys(cfg.zones);
    if (this.st.ph === 'pre' && p.zoneKey && cfg.zones[p.zoneKey]) return cfg.zones[p.zoneKey];
    // live: respawn in the corner furthest from the survivors
    const surv = [...g.players.values()].filter(o => o.team === 'A' && o.alive && !o.afk).map(o => g.posOf(o));
    if (!surv.length) return Object.values(cfg.zones).flat();
    let best = keys[0], bd = -1;
    for (const k of keys) {
      const c = ZONE_C[k] || cfg.zones[k][0];
      const d = Math.min(...surv.map(s => Math.hypot(s[0] - c[0], s[2] - c[2])));
      if (d > bd) { bd = d; best = k; }
    }
    return cfg.zones[best];
  }
  rankKey(p) { return (p.mpts || 0) * 100000 + (p.kills || 0) * 100 + (p.mInf || 0); }

  // ---------------------------------------------------------------- teams
  // Before the first round everyone is human; anyone who joins a live match comes in infected.
  balance() {
    const g = this.g;
    const pre = g.match.phase === 'warmup' || this.st.ph === 'wait';
    for (const p of g.players.values()) {
      if (!p.team) { g.setTeam(p, pre ? 'A' : 'B'); if (!pre) p.side0 = null; }
      else if (pre && p.team === 'B') g.setTeam(p, 'A');
    }
    if (g.net) g._sendRoster(true);
  }

  onPhase(ph) {
    const g = this.g;
    if (ph === 'warmup') {
      this.st = this._fresh();
      for (const p of g.players.values()) { p.mpts = 0; p.rw = 0; p.side0 = null; p.timesZ = 0; p.turned = false; p.carry = null; }
      if (g.isHost) { for (const p of g.players.values()) g.setTeam(p, 'A'); if (g.net) g._sendRoster(true); }
      this._clearVis();
    }
  }

  // a survivor who dies turns (the host flips their team); the infected just respawn
  onDeath(v, k) {
    const g = this.g;
    if (!this.live || v.team !== 'A') return;
    v.turned = true;
    if (k && k.team === 'B') k.score += 50;
    if (v.isLocal) g.hud.announce('INFECTED', `${k && k !== v ? k.name + ' got you' : 'You turned'} · your kills now earn half XP`);
    else g.hud.feedText(`${v.name} was infected`, TEAMS.B.color);
    if (g.isHost) {
      g.setTeam(v, 'B');
      if (g.net) g._sendRoster(true);
      const c = this.counts();
      if (c.A === 1) { const last = [...g.players.values()].find(p => p.team === 'A' && !p.afk); if (last) { this._send('last', last.id); this._lastSurvivor(last); } }
    }
  }
  _lastSurvivor(p) {
    const g = this.g;
    if (p.isLocal) { g.hud.announce('LAST SURVIVOR', 'Everyone is coming for you'); sfx.streak(); }
    else g.hud.feedText(`${p.name} is the last survivor!`, TEAMS.A.color);
  }

  // ---------------------------------------------------------------- host: the round loop
  hostMatch(dt) {
    const g = this.g, m = g.match, st = this.st;
    if (m.phase === 'warmup') { m.t -= dt; if (m.t <= 0) { m.phase = 'play'; m.t = 0; g._onPhase('play'); this._startRound(0); g._sendMatch(); } return; }
    if (m.phase === 'end') { m.t -= dt; if (m.t <= 0) g._startWarmup(); return; }
    if (st.ph === 'wait') { this._startRound(0); return; }
    st.t -= dt; m.t = Math.max(0, st.t);
    if (st.ph === 'pre') { if (st.t <= 0) this._goLive(); }
    else if (st.ph === 'live') { this._hostObjectives(dt); this._checkRound(); }
    else if (st.ph === 'post' && st.t <= 0) { if (st.r + 1 < ROUNDS.length) this._startRound(st.r + 1); else this._finishMatch(); }
    if (g.time - this.lastSend > 1) this._send();
  }

  _startRound(i) {
    const g = this.g, st = this.st, cfg = this.cfg;
    st.r = i; st.ph = 'pre'; st.t = INF.pre; st.last = null;
    // reshuffle: 30 % infected, picking whoever has started infected least often
    const pool = [...g.players.values()].filter(p => !p.afk);
    for (const p of pool) { g.setTeam(p, 'A'); p.turned = false; p.carry = null; }
    const n = infectedCount(pool.length);
    const order = pool.map(p => ({ p, k: (p.timesZ || 0) + Math.random() * 0.9 })).sort((a, b) => a.k - b.k).map(o => o.p);
    const keys = cfg ? Object.keys(cfg.zones).sort(() => Math.random() - 0.5) : [];
    order.slice(0, n).forEach((p, j) => { p.timesZ = (p.timesZ || 0) + 1; p.zoneKey = keys[j % (keys.length || 1)]; g.setTeam(p, 'B'); });
    for (const p of g.players.values()) p.side0 = p.afk ? null : p.team;
    // objectives
    const R = ROUNDS[i];
    st.gen = null;
    if (R.type === 'generator' && cfg) {
      const spots = cfg.parts.slice().sort(() => Math.random() - 0.5).slice(0, INF.parts);
      st.gen = { parts: spots.map(s => ({ id: s.id, name: s.name, home: [...s.pos], pos: [s.pos[0], s.pos[1], s.pos[2]], s: 'home', c: null })), d: 0, pr: 0, pw: false, ct: false };
    }
    st.lz = cfg ? Math.floor(Math.random() * cfg.lz.length) : 0;
    g.brk.resetAll();
    if (g.net) g._sendRoster(true);
    this._send('round');
    this._onRound();
  }
  _goLive() { this.st.ph = 'live'; this.st.t = this.round.time; this._send('live'); this._onLive(); }

  _checkRound() {
    const g = this.g, st = this.st, R = this.round, c = this.counts();
    if (c.A === 0 && c.B > 0) return this._endRoundWith('B', 'turned');
    if (R.type === 'generator' && st.gen && st.gen.pw) return this._endRoundWith('A', 'power');
    if (st.t > 0) return;
    if (R.type === 'survive') return this._endRoundWith('A', 'survived');
    if (R.type === 'generator') return this._endRoundWith('B', 'dark');
    if (R.type === 'extract') {
      const out = this.inLZ().map(p => p.id);
      return out.length ? this._endRoundWith('A', 'extracted', out) : this._endRoundWith('B', 'stranded');
    }
  }
  inLZ() {
    const g = this.g, z = this.cfg && this.cfg.lz[this.st.lz];
    if (!z) return [];
    return [...g.players.values()].filter(p => p.team === 'A' && p.alive && !p.afk && (() => { const q = g.posOf(p); return Math.hypot(q[0] - z.pos[0], q[2] - z.pos[2]) <= z.r && q[1] > z.pos[1] - 1 && q[1] < z.pos[1] + 4; })());
  }

  _endRoundWith(w, why, extracted = null) {
    const g = this.g, st = this.st, R = this.round;
    const pts = R.type === 'extract' ? 2 : 1;
    // winners: survivors still human (extraction: only the ones on board) / everyone who started infected
    const winners = [...g.players.values()].filter(p => !p.afk && (w === 'A' ? (extracted ? extracted.includes(p.id) : p.team === 'A') : p.side0 === 'B')).map(p => p.id);
    for (const id of winners) { const p = g.players.get(id); p.mpts = (p.mpts || 0) + pts; p.rw = (p.rw || 0) + 1; }
    st.ph = 'post'; st.t = INF.post; st.res[st.r] = w;
    st.last = { w, why, win: winners, pts };
    if (g.net) g._sendRoster(true);
    this._send('end');
    this._onRoundEnd();
  }

  _finishMatch() {
    const g = this.g;
    const top = g.ranking()[0];
    g._endRound(top ? { winner: top.id } : null);
  }

  // host: parts, delivery and the generator hold
  _hostObjectives(dt) {
    const g = this.g, st = this.st, gen = st.gen;
    if (!gen || gen.pw) return;
    const zone = this.cfg.generator.zone;
    const inZone = (q) => q[0] > zone.min[0] && q[0] < zone.max[0] && q[2] > zone.min[2] && q[2] < zone.max[2] && q[1] > zone.min[1] - 0.5 && q[1] < zone.max[1];
    for (const part of gen.parts) {
      if (part.s === 'in') continue;
      if (part.s === 'carried') {
        const c = g.players.get(part.c);
        if (!c || !c.alive || c.team !== 'A' || c.afk) {
          const q = c ? g.posOf(c) : part.pos;
          part.s = 'dropped'; part.c = null; part.pos = [q[0], Math.max(0, q[1]), q[2]];
          if (c) c.carry = null;
          this._send('drop', c ? c.id : null); this._fxDrop(part);
          continue;
        }
        const q = g.posOf(c); part.pos = [q[0], q[1], q[2]];
        if (inZone(q)) {
          part.s = 'in'; part.c = null; c.carry = null; gen.d++;
          this._send('deliver', c.id); this._fxDeliver(c);
        }
        continue;
      }
      for (const p of g.players.values()) {
        if (p.team !== 'A' || !p.alive || p.afk || p.carry) continue;
        const q = g.posOf(p);
        if (Math.hypot(q[0] - part.pos[0], q[2] - part.pos[2]) < INF.pick && Math.abs(q[1] - part.pos[1]) < 2) {
          part.s = 'carried'; part.c = p.id; p.carry = part.id;
          this._send('pick', p.id); this._fxPick(p, part);
          break;
        }
      }
    }
    if (gen.d >= INF.parts) {
      let surv = 0, inf = 0;
      for (const p of g.players.values()) { if (!p.alive || p.afk) continue; if (inZone(g.posOf(p))) { if (p.team === 'A') surv++; else inf++; } }
      gen.ct = inf > 0;
      if (surv > 0 && inf === 0) gen.pr = Math.min(1, gen.pr + dt / INF.hold[st.r]);
      if (gen.pr >= 1) { gen.pw = true; this._send('power'); this._fxPower(); }
    }
  }

  // ---------------------------------------------------------------- sync
  _send(ev = null, by = null, to = null) {
    const g = this.g, st = this.st;
    this.lastSend = g.time;
    if (!g.net) return;
    const gen = st.gen ? { p: st.gen.parts.map(q => [q.s, r2(q.pos[0]), r2(q.pos[1]), r2(q.pos[2]), q.c || 0, q.id]), d: st.gen.d, pr: r2(st.gen.pr), pw: st.gen.pw ? 1 : 0, ct: st.gen.ct ? 1 : 0 } : null;
    g.net.send('ist', { r: st.r, ph: st.ph, t: r2(st.t), lz: st.lz, res: st.res, last: st.last, gen, ev, by }, to || undefined);
  }
  onState(d) {   // clients
    const g = this.g, st = this.st, prevPh = st.ph, prevR = st.r;
    const first = !this._got; this._got = true;
    st.r = d.r; st.ph = d.ph; st.t = d.t; st.lz = d.lz; st.res = d.res || []; st.last = d.last;
    g.match.t = Math.max(0, d.t);
    if (d.gen) {
      const cfgParts = this.cfg ? this.cfg.parts : [];
      st.gen = { parts: d.gen.p.map(([s, x, y, z, c, id]) => ({ id, name: (cfgParts.find(q => q.id === id) || {}).name || id, s, pos: [x, y, z], c: c || null })), d: d.gen.d, pr: d.gen.pr, pw: !!d.gen.pw, ct: !!d.gen.ct };
      for (const p of g.players.values()) p.carry = null;
      for (const q of st.gen.parts) if (q.s === 'carried' && q.c && g.players.get(q.c)) g.players.get(q.c).carry = q.id;
    } else st.gen = null;
    if (d.ev === 'round' || (!first && d.r !== prevR && d.ph === 'pre')) this._onRound();
    else if (first && d.ph === 'pre') this._onRound(true);
    if (d.ev === 'live' || (prevPh === 'pre' && d.ph === 'live')) this._onLive();
    const by = d.by && g.players.get(d.by);
    if (d.ev === 'pick' && by) this._fxPick(by);
    if (d.ev === 'drop') this._fxDrop(null, by);
    if (d.ev === 'deliver' && by) this._fxDeliver(by);
    if (d.ev === 'power') this._fxPower();
    if (d.ev === 'last' && by) this._lastSurvivor(by);
    if (d.ev === 'end' || (prevPh === 'live' && d.ph === 'post')) this._onRoundEnd();
  }
  onNet() {}
  // the host's roster carries round points and the side each player started on
  rosterExtra(p) { return [p.mpts || 0, p.side0 || 0]; }
  onRoster(p, x) { if (!x) return; p.mpts = x[0] || 0; p.side0 = x[1] || null; }

  // ---------------------------------------------------------------- events (every client)
  _onRound(late = false) {
    const g = this.g, L = g.local, R = this.round;
    for (const pr of g.projectiles) pr.dead = true;
    g.effects.clearHoles();
    this.announced = false; this.landed = false; this.tookOff = false;
    for (const p of g.players.values()) { p.turned = false; if (g.simulatedHere(p) && !p.afk && p.team) g.spawn(p); }
    this._buildVis();
    if (late) return;
    const zomb = L.team === 'B';
    const goal = { survive: zomb ? 'Infect every survivor before time runs out' : 'Stay human until the buzzer',
      generator: zomb ? 'Stop them powering the generator' : 'Bring 3 parts to the generator, then hold the room',
      extract: zomb ? 'Nobody gets on that helicopter' : 'Survive — then get to the landing zone' }[R.type];
    g.hud.announce(`ROUND ${this.st.r + 1} · ${R.name}`, `${zomb ? 'YOU START INFECTED' : 'YOU ARE A SURVIVOR'} · ${goal}`);
    sfx.tick();
  }
  _onLive() {
    const g = this.g, L = g.local;
    sfx.go();
    g.hud.announce(L.team === 'B' ? 'HUNT THEM DOWN' : 'GO!', L.team === 'B' ? 'Claw survivors to turn them' : this.round.type === 'generator' ? 'Find the generator parts' : 'Hold together, cover the doors');
  }
  _onRoundEnd() {
    const g = this.g, L = g.local, st = this.st, last = st.last;
    if (!last) return;
    const R = this.round;
    const why = { survived: 'Survivors held out', turned: 'Everyone was infected', power: 'The generator is running', dark: 'The generator never came on', extracted: 'The helicopter got away with survivors', stranded: 'Nobody made the helicopter' }[last.why] || '';
    const mine = last.win.includes(L.id);
    let sub = why;
    if (mine) sub += ` · +${last.pts} PT${last.pts > 1 ? 'S' : ''}`;
    else if (L.side0 === 'A' && L.team === 'B' && last.w === 'B') sub += ' · no points: you started as a survivor';
    else if (L.side0 === 'A' && last.w === 'A' && L.team === 'B') sub += ' · no points: you were turned';
    else if (R.type === 'extract' && last.w === 'A' && !mine && L.team === 'A') sub += ' · you missed the helicopter';
    g.hud.announce(last.w === 'A' ? 'SURVIVORS WIN THE ROUND' : 'INFECTED WIN THE ROUND', sub);
    if (mine) { g._profileEvents(g.matchProfileEvent(R.type === 'extract' ? 'extract' : 'roundWin')); sfx.streak(); }
    if (L.team === 'A' && last.w === 'A') g.matchProfileEvent('survived');
    if (last.why === 'extracted') { this.tookOff = true; }
  }
  // feedback for objective events
  _fxPick(p, part) {
    const g = this.g;
    if (p.isLocal) { g.hud.notice('Part picked up. Take it to the generator'); sfx.pickup ? sfx.pickup() : sfx.tick(); }
    else g.hud.feedText(`${p.name} has a generator part`, TEAMS.A.color);
  }
  _fxDrop(part, p) { const g = this.g; g.hud.feedText(p ? `${p.name} dropped a part` : 'A generator part was dropped', '#ffd60a'); }
  _fxDeliver(p) {
    const g = this.g, gen = this.st.gen;
    if (p.isLocal) g._profileEvents(g.matchProfileEvent('part'));
    g.hud.feedText(`${p.name} installed a part (${gen ? gen.d : '?'}/${INF.parts})`, TEAMS.A.color);
    if (gen && gen.d >= INF.parts) g.hud.announce('ALL PARTS IN', g.local.team === 'A' ? 'Hold the generator room while it powers up' : 'Get into the generator room to stop it');
    sfx.tick();
  }
  _fxPower() {
    const g = this.g;
    if (g.local.team === 'A' && g.local.alive) g._profileEvents(g.matchProfileEvent('power'));
    g.hud.announce('GENERATOR ONLINE', 'The lights are back on');
    sfx.go();
    if (this.vis && this.vis.genLight) this.vis.genLight.material.color.set('#9dff7a');
  }

  // ---------------------------------------------------------------- HUD
  hudMatch(L) {
    const c = this.counts();
    return { scoreA: c.A, scoreB: c.B, killLimit: 0, teamsLabel: 'Alive', myKills: L.mpts || 0, killsLabel: 'PTS', leaderValue: (p) => p.mpts || 0, round: this.g.match.phase === 'play' ? this.st.r + 1 : 1 };
  }
  clockLabel(L) {
    const st = this.st, R = this.round, zomb = L.team === 'B';
    if (this.g.match.phase !== 'play') return null;
    if (st.ph === 'pre') return zomb ? 'Released when the round starts' : 'Get into position';
    if (st.ph === 'post') return 'Round over';
    const c = this.counts();
    if (R.type === 'survive') return zomb ? `Infect everyone, ${c.A} left` : `Survive, ${c.A} human${c.A === 1 ? '' : 's'} left`;
    if (R.type === 'generator') return zomb ? 'Stop the generator' : 'Power the generator';
    const z = this.cfg && this.cfg.lz[st.lz];
    if (st.t > INF.announce) return zomb ? 'Hunt, helicopter inbound' : 'Survive, helicopter inbound';
    return zomb ? `Stop them at the ${z ? z.name.toLowerCase() : 'landing zone'}` : `Get to the ${z ? z.name.toLowerCase() : 'landing zone'}`;
  }
  objective(L) {
    const st = this.st, g = this.g;
    if (g.match.phase === 'warmup' || st.ph === 'wait') return { round: 1, rounds: ROUNDS.length, kind: 'INFECTION', pips: ROUNDS.map((_, i) => i === 0 ? 'now' : ''), icon: '☣', title: 'Match starting', sub: '5 rounds, 30% start infected each round', foot: null };
    const R = this.round, zomb = L.team === 'B';
    const pips = ROUNDS.map((_, i) => st.res[i] || (i === st.r && st.ph !== 'post' ? 'now' : ''));
    const o = { round: st.r + 1, rounds: ROUNDS.length, kind: R.name, pips, infected: zomb, foot: `Your points <em>${L.mpts || 0}</em>${L.side0 === 'A' && zomb ? ', half XP while infected' : ''}` };
    if (R.type === 'survive') return { ...o, icon: zomb ? '☣' : '♥', title: zomb ? 'Infect every survivor' : 'Survive', sub: zomb ? 'Survivors you kill join the horde' : 'Stay human until the clock hits zero', prog: null };
    if (R.type === 'generator') {
      const gen = st.gen || { d: 0, pr: 0, parts: [] };
      if (gen.d < INF.parts) {
        const mine = L.carry ? 'You carry a part, take it to the generator room' : null;
        return { ...o, icon: '⚙', title: zomb ? 'Stop the parts' : 'Collect generator parts', sub: zomb ? 'Kill the carriers before they reach the generator' : mine || `Find them at the ${gen.parts.filter(q => q.s !== 'in').map(q => q.name).join(', ').toLowerCase()}`, prog: gen.d / INF.parts, foot: `Parts <em>${gen.d}/${INF.parts}</em><br>` + o.foot };
      }
      return { ...o, icon: '⚡', title: zomb ? 'Get into the generator room' : 'Hold the generator room', sub: gen.ct ? 'Contested, infected in the room' : zomb ? 'Your presence pauses the power-up' : 'Keep at least one survivor inside', prog: gen.pr, warn: gen.ct, foot: `Power <em>${Math.round(gen.pr * 100)}%</em><br>` + o.foot };
    }
    const z = this.cfg && this.cfg.lz[st.lz];
    if (st.t > INF.announce) return { ...o, icon: '✈', title: zomb ? 'Thin them out' : 'Survive until the helicopter', sub: `Landing zone announced at ${Math.floor(INF.announce / 60)}:${String(INF.announce % 60).padStart(2, '0')}`, prog: 1 - (st.t - INF.announce) / (R.time - INF.announce) };
    const landed = st.t <= INF.land;
    return { ...o, icon: '✈', title: zomb ? `Guard the ${z ? z.name.toLowerCase() : 'LZ'}` : `Get to the ${z ? z.name.toLowerCase() : 'LZ'}`, sub: landed ? (zomb ? 'It leaves at 0:00, clear the zone' : 'Be inside the zone when it takes off') : `Helicopter lands in ${Math.ceil(st.t - INF.land)}s`, prog: landed ? 1 - st.t / INF.land : 1 - (st.t - INF.land) / (INF.announce - INF.land), foot: 'Takes off at 0:00<br>' + o.foot };
  }
  waypoints(L) {
    const st = this.st, cfg = this.cfg, out = [];
    if (!cfg || this.g.match.phase !== 'play' || st.ph === 'post') return out;
    const R = this.round;
    if (R.type === 'generator' && st.gen) {
      const gen = st.gen;
      if (gen.d < INF.parts) {
        for (const q of gen.parts) {
          if (q.s === 'in' || (q.s === 'carried' && q.c === L.id)) continue;
          out.push({ pos: [q.pos[0], q.pos[1] + (q.s === 'carried' ? 2.4 : 1.2), q.pos[2]], label: q.s === 'carried' ? 'PART CARRIER' : q.s === 'dropped' ? 'DROPPED PART' : 'PART', color: '#ffd60a', icon: '⚙' });
        }
      }
      if (gen.d >= INF.parts || L.carry) out.push({ pos: [cfg.generator.pos[0], 2.6, cfg.generator.pos[2]], label: 'GENERATOR', color: gen.ct ? '#ff5a5f' : '#4fd3ff', icon: '⚡' });
    }
    if (R.type === 'extract' && st.t <= INF.announce) {
      const z = cfg.lz[st.lz];
      out.push({ pos: [z.pos[0], z.pos[1] + 1.5, z.pos[2]], label: z.name, color: '#86ff3c', icon: '✈' });
    }
    return out;
  }
  endAnnounce() {
    const g = this.g, w = g.players.get(g.match.winner);
    return [w ? (w.isLocal ? 'YOU WIN THE MATCH!' : `${w.name.toUpperCase()} WINS`) : 'MATCH OVER', w ? `${w.mpts || 0} points over ${ROUNDS.length} rounds` : ''];
  }

  // ---------------------------------------------------------------- bots
  botObjective(bot) {
    const g = this.g, p = bot.p, st = this.st, cfg = this.cfg;
    if (g.match.phase !== 'play') return null;
    const R = this.round;
    const nearestSurvivor = () => {
      let best = null, bd = Infinity;
      for (const o of g.players.values()) {
        if (o.team !== 'A' || !o.alive || o.afk) continue;
        const op = g.posOf(o), d = Math.hypot(op[0] - p.ms.pos[0], op[2] - p.ms.pos[2]);
        if (d < bd) { bd = d; best = op; }
      }
      return best;
    };
    if (this.isZombie(p)) {
      if (st.ph !== 'live') return null;
      if (R.type === 'generator' && st.gen && cfg) {
        const carrier = st.gen.parts.find(q => q.s === 'carried');
        if (carrier && (bot.zRole || (bot.zRole = Math.random() < 0.5 ? 'carrier' : 'hunt')) === 'carrier') return { pos: [...carrier.pos], urgent: true };
        if (st.gen.d >= INF.parts && (bot.zGen ?? (bot.zGen = Math.random() < 0.6))) return { pos: cfg.generator.pos, urgent: true };
      }
      if (R.type === 'extract' && cfg && st.t <= INF.announce + 5) { const z = cfg.lz[st.lz]; if (bot.zLz ?? (bot.zLz = Math.random() < 0.55)) return { pos: z.pos, urgent: true }; }
      const s = nearestSurvivor();
      return s ? { pos: [...s], urgent: true } : null;
    }
    if (!cfg) return null;
    // survivors: carry parts home, fetch the nearest free part, hold the generator, make the helicopter
    if (R.type === 'generator' && st.gen && st.ph === 'live') {
      const gen = st.gen;
      if (p.carry) return { pos: cfg.generator.pos, urgent: true };
      if (gen.d < INF.parts) {
        const free = gen.parts.filter(q => q.s === 'home' || q.s === 'dropped');
        // the closest survivor to each free part goes for it
        for (const q of free) {
          let mine = true; const dq = Math.hypot(q.pos[0] - p.ms.pos[0], q.pos[2] - p.ms.pos[2]);
          for (const o of g.players.values()) {
            if (o === p || o.team !== 'A' || !o.alive || o.afk || o.carry) continue;
            const op = g.posOf(o); if (Math.hypot(q.pos[0] - op[0], q.pos[2] - op[2]) < dq - 0.5) { mine = false; break; }
          }
          if (mine) return { pos: q.pos, urgent: true };
        }
      } else if (!gen.pw) return { pos: this._holdSpot(bot, cfg.generator.pos, 6), urgent: false, idle: true };
    }
    if (R.type === 'extract' && st.ph === 'live' && st.t <= INF.announce) {
      const z = cfg.lz[st.lz];
      return { pos: this._holdSpot(bot, z.pos, Math.max(1.5, z.r - 1.5)), urgent: st.t < INF.land + 8, idle: st.t > INF.land + 8 };
    }
    // otherwise dig in: outer → fence → core → radio room as the horde grows
    const c = this.counts(), frac = c.A / Math.max(1, c.A + c.B);
    const ring = st.ph !== 'live' ? 'core' : frac > 0.6 ? 'fence' : frac > 0.35 ? 'core' : 'last';
    const holds = cfg.holds.filter(h => h.ring === ring);
    if (!holds.length) return null;
    if (bot.holdRing !== ring || !bot.hold) { bot.holdRing = ring; bot.hold = holds[Math.floor(Math.random() * holds.length)]; }
    return { pos: this._holdSpot(bot, bot.hold.p, 5), urgent: false, idle: true };
  }
  _holdSpot(bot, c, r) {
    const nav = this.g.map.nav;
    if (bot.spotFor !== c || !bot.spot || Math.random() < 0.02) {
      const near = nav.nodes.filter(n => Math.hypot(n.p[0] - c[0], n.p[2] - c[2]) < r && Math.abs(n.p[1] - c[1]) < 1.2);
      bot.spot = near.length ? near[Math.floor(Math.random() * near.length)].p : c; bot.spotFor = c;
    }
    return bot.spot;
  }

  // ---------------------------------------------------------------- visuals (parts, generator lamp, landing zone, helicopter)
  _buildVis() {
    const g = this.g, cfg = this.cfg;
    if (!cfg) return;
    if (!this.vis) {
      const grp = new THREE.Group(); g.scene.add(grp);
      const partMat = new THREE.MeshStandardMaterial({ color: '#ffd60a', emissive: '#a07a00', emissiveIntensity: 0.6, roughness: 0.5, metalness: 0.3 });
      const parts = [0, 1, 2].map(() => {
        const m = new THREE.Group();
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 0.42), partMat); m.add(b);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.2, 8), new THREE.MeshStandardMaterial({ color: '#2b2f36' })); cap.position.y = 0.3; m.add(cap);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.04, 6, 20), new THREE.MeshBasicMaterial({ color: '#ffd60a', transparent: true, opacity: 0.6 })); ring.rotation.x = Math.PI / 2; ring.position.y = -0.4; m.add(ring);
        m.visible = false; grp.add(m); return m;
      });
      const genLight = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial({ color: '#ff3b30' }));
      genLight.position.set(cfg.generator.pos[0], 2.55, cfg.generator.pos[2]); grp.add(genLight);
      const lzRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 6, 40), new THREE.MeshBasicMaterial({ color: '#86ff3c', transparent: true, opacity: 0.85 }));
      lzRing.rotation.x = Math.PI / 2; lzRing.visible = false; grp.add(lzRing);
      const heli = this._heliModel(); heli.visible = false; grp.add(heli);
      this.vis = { grp, parts, genLight, lzRing, heli, smokeT: 0 };
    }
    const v = this.vis;
    v.genLight.material.color.set('#ff3b30');
    v.lzRing.visible = false; v.heli.visible = false;
    for (const m of v.parts) m.visible = false;
  }
  _heliModel() {
    const h = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color: '#6f8452', emissive: '#1f2a14', roughness: 0.6 }), dark = new THREE.MeshStandardMaterial({ color: '#1e2226', roughness: 0.6 });
    const glass = new THREE.MeshStandardMaterial({ color: '#9fd6ff', emissive: '#1d3d55', roughness: 0.2, transparent: true, opacity: 0.8 });
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; h.add(m); return m; };
    add(new THREE.BoxGeometry(2.6, 2.2, 6.2), body, 0, 1.6, 0);
    add(new THREE.BoxGeometry(2.3, 1.2, 1.6), glass, 0, 2.1, -3.4);
    add(new THREE.BoxGeometry(0.7, 0.8, 6), body, 0, 2.2, 5.6);
    add(new THREE.BoxGeometry(0.15, 2.0, 1.2), body, 0, 3.1, 8.4);
    add(new THREE.BoxGeometry(0.25, 0.25, 7), dark, 0.9, 0.15, 0); add(new THREE.BoxGeometry(0.25, 0.25, 7), dark, -0.9, 0.15, 0);
    for (const z of [-2, 2]) for (const x of [-0.9, 0.9]) add(new THREE.BoxGeometry(0.12, 0.5, 0.12), dark, x, 0.45, z);
    add(new THREE.BoxGeometry(0.4, 0.5, 0.4), dark, 0, 2.95, 0);
    const rotor = new THREE.Group(); rotor.position.set(0, 3.25, 0); h.add(rotor);
    for (let i = 0; i < 2; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(12, 0.06, 0.45), dark); b.rotation.y = i * Math.PI / 2; rotor.add(b); }
    const tail = new THREE.Group(); tail.position.set(0.15, 3.3, 8.6); h.add(tail);
    for (let i = 0; i < 2; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.2, 0.25), dark); b.rotation.x = i * Math.PI / 2; tail.add(b); }
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.3), new THREE.MeshBasicMaterial({ color: '#ff3b30' })); lamp.position.set(0, 0.6, 7); h.add(lamp);
    h.userData = { rotor, tail, lamp };
    return h;
  }
  _clearVis() { if (this.vis) { for (const m of this.vis.parts) m.visible = false; this.vis.lzRing.visible = false; this.vis.heli.visible = false; } }

  // per frame (every client): animate parts, landing zone smoke, the helicopter
  update(dt) {
    const g = this.g, st = this.st, cfg = this.cfg, v = this.vis;
    if (!cfg || !v || g.match.phase !== 'play') { if (v && g.match.phase !== 'play') this._clearVis(); return; }
    const t = g.time;
    const gen = st.gen;
    v.parts.forEach((m, i) => {
      const q = gen && gen.parts[i];
      if (!q || q.s === 'in' || this.round.type !== 'generator') { m.visible = false; return; }
      m.visible = !(q.s === 'carried' && q.c === g.local.id);
      if (q.s === 'carried') { const c = g.players.get(q.c); const pp = c ? g.posOf(c) : q.pos; m.position.set(pp[0], pp[1] + 2.35, pp[2]); m.children[2].visible = false; }
      else { m.position.set(q.pos[0], q.pos[1] + 0.55 + Math.sin(t * 2.4 + i) * 0.12, q.pos[2]); m.children[2].visible = true; }
      m.rotation.y = t * 1.6 + i;
    });
    if (gen && !gen.pw) v.genLight.material.color.set(gen.d >= INF.parts ? (Math.sin(t * 8) > 0 ? '#ffd60a' : '#ff8a3d') : '#ff3b30');
    // extraction
    const ex = this.round.type === 'extract' && (st.ph === 'live' || st.ph === 'post');
    const z = cfg.lz[st.lz];
    if (!ex || !z) { v.lzRing.visible = false; v.heli.visible = false; return; }
    const ann = st.ph === 'post' || st.t <= INF.announce;
    v.lzRing.visible = ann && st.ph === 'live';
    if (ann) {
      v.lzRing.position.set(z.pos[0], z.pos[1] + 0.08, z.pos[2]);
      const s = z.r * (1 + Math.sin(t * 3) * 0.02); v.lzRing.scale.set(s, s, 1);
      if (!this.announced) { this.announced = true; g.hud.announce('LANDING ZONE: ' + z.name, g.local.team === 'A' ? (st.t > INF.land ? `Helicopter lands in ${Math.ceil(st.t - INF.land)} seconds · be in the zone at 0:00` : 'The helicopter is down · be in the zone at 0:00') : 'Survivors will run for it · cut them off'); sfx.streak(); }
      v.smokeT -= dt;
      if (v.smokeT <= 0 && st.ph === 'live') { v.smokeT = 0.12; g.effects.smoke([z.pos[0] + z.r * 0.7, z.pos[1] + 0.3, z.pos[2]], [0.3, 1.6, 0.1], '#ff5a3d', 2.2, 1.1, 4.5, 0.6); }
    }
    // helicopter: flies in from the north over 30 s, hovers low from INF.land, climbs out after 0:00
    const hv = v.heli, u = hv.userData;
    u.rotor.rotation.y += dt * 28; u.tail.rotation.x += dt * 34; u.lamp.visible = Math.sin(t * 6) > 0;
    let pos = null;
    const hover = [z.pos[0], z.pos[1] + 2.2, z.pos[2]];
    if (st.ph === 'live' && st.t <= INF.announce) {
      if (st.t > INF.land) { const k = (st.t - INF.land) / (INF.announce - INF.land); pos = [hover[0] + k * 10, hover[1] + k * 38, hover[2] - k * 120]; }
      else pos = [hover[0], hover[1] + Math.sin(t * 1.3) * 0.15, hover[2]];
      if (!this.landed && st.t <= INF.land) { this.landed = true; if (st.t > INF.land - 1) { g.hud.notice('The helicopter has landed. Get in the zone'); sfx.go(); } }
    } else if (st.ph === 'post' && st.last && (st.last.why === 'extracted' || st.last.why === 'stranded')) {
      const k = Math.min(1, (INF.post - st.t) / INF.post);
      pos = [hover[0] - k * 8, hover[1] + k * k * 60, hover[2] + k * 90];
    }
    hv.visible = !!pos;
    if (pos) { hv.position.set(...pos); hv.rotation.y = Math.PI; }
    if (pos && st.ph === 'live' && st.t <= INF.land && Math.random() < 0.5) g.effects.dust([z.pos[0] + (Math.random() - 0.5) * z.r * 2, z.pos[1], z.pos[2] + (Math.random() - 0.5) * z.r * 2], '#b9ad92', 2, 2.5, 0.4);
  }

  dispose() { if (this.vis) { this.g.scene.remove(this.vis.grp); this.vis = null; } }
}
