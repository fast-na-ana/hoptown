// Online play. The referee (ref.js) works out the match from what everybody's hands do; this file connects it to the game
// on this screen. In: what you and the bots you host do. Out: who was hit, who died, which shots, swings, grenades and
// explosions to show. Offline games never come through here.
import { SIM_DT, PLAYER, WEAPONS, GRENADE, BLINK, PRIMARIES, SECONDARIES, PLANT, MATCH } from './config.js';
import { Ref, BAG, packBag, clockwork, yawQ, pitchQ } from './ref.js';
import { MODES, FLAG } from './modes.js';
import { SCOPED } from './snipers.js';
import { packKit } from './kit.js';
import { sfx } from './audio.js';

const wall = () => clockwork.wall(), r2 = (v) => Math.round(v * 100) / 100;
const SHEET = ['kills', 'deaths', 'score', 'streak', 'best', 'gg', 'ggK'];
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

if (typeof location !== 'undefined' && /[?&]test\b/.test(location.search)) window.__clockwork = clockwork;   // the tests turn the clock by hand

export const online = {
  // ---------------------------------------------------------------- a new match: everybody starts from nothing, at the same moment
  _newRef(epoch, start, d1) {
    const past = this._refPast || (this._refPast = new Map()), old = this.ref; if (old) past.set(old.epoch, { sent: old.sent, tick: old.tick });
    if (this.plant) this.plant._got = this.plant._books = false; if (this.modeCtl) this.modeCtl._got = false;
    this.brk.resetAll(true); this._tapes = new Map(); for (const p of this.players.values()) this._recount(p); this._claims = []; this._phases = []; this._hostT = null; this._dueT = 0; this._ending = false;
    const R = this.ref = new Ref(this, epoch, start, d1, past.get(epoch)); R._pv = R.cur = R.init = this.brk.bits(); R.pieces = [{ s: R.init }];
    for (const p of this.players.values()) { if (p.ms) { p.alive = false; p.respawnAt = 0; } else { p.alive = false; p.rpos = [0, -50, 0]; } p.kitTold = false; }
    const early = this._refEarly || []; this._refEarly = []; for (const [t, d, from, at] of early) if (wall() - at < 6) this._refMail(t, d, from);
  },
  _hostEpoch() { this._newRef(`${this.selfId.slice(-4)}${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`, wall(), this.net.anyRelayed() ? 150 : 90); },
  _epochInfo() { const R = this.ref; return [R.epoch, r2(R.clock), R.D1]; },
  // the host's clock, seen from here: their message took at least as long as the fastest one ever did
  _hostClock(e) {
    const c = wall() - e[1] / 120, h = this.players.get(this.hostId), key = this.hostId + e[0], S = this._clk && this._clk.key === key ? this._clk : (this._clk = { key, list: [] });
    S.list.push(c); if (S.list.length > 30) S.list.shift(); return Math.min(...S.list) - Math.min(0.4, (h && h.rtt !== undefined ? h.rtt : 0.08) / 2);
  },
  _onEpoch(e) {
    if (!Array.isArray(e) || typeof e[0] !== 'string' || !Number.isFinite(e[1])) return false; const start = this._hostClock(e);
    if (this.ref && this.ref.epoch === e[0]) { this.ref.setClock(start, 0); return false; }
    this._newRef(e[0].slice(0, 40), start, Math.max(60, Math.min(180, +e[2] || 90))); return true;
  },
  // messages of the match itself. One for a match I haven't heard about yet waits a moment
  _refMail(t, d, from) {
    const R = this.ref; if (!d || typeof d.b !== 'string') return; const id = d.b.slice(2, d.b.indexOf('~', 2));
    if (!R || id !== R.epoch) { if (!(this._refPast && this._refPast.has(id))) { (this._refEarly || (this._refEarly = [])).push([t, d, from, wall()]); if (this._refEarly.length > 900) this._refEarly.shift(); } return; }
    if (t === 'in') R.job(R.recv(from, d.b, d.s, [], from)); else if (typeof d.x === 'string') R.job(R.recv(d.x, d.b, d.s, d.v, from));
  },
  _refNet(net) {
    net.on('in', (d, from) => this._refMail('in', d, from)); net.on('fw', (d, from) => this._refMail('fw', d, from));
    net.on('cut', (d, from) => { if (this.ref) this.ref.told(from, d); });
    net.on('snap', (d, from) => { const R = this.ref; if (R && d && d.e === R.epoch && Array.isArray(d.s)) net.send('snapd', R.snap(d.s.slice(0, 40)), from); });
    net.on('snapd', (d, from) => { if (this.ref) this.ref.adopt(d); });
    net.on('ping', (d, from) => net.send('pong', d, from));
    net.on('pong', (d, from) => { const p = this.players.get(from), t = (wall() - d); if (p && t >= 0 && t < 20) { p.ping = Math.round(t * 1000); p.rtt = p.rtt === undefined ? t : Math.min(p.rtt + 0.002, t); } });
  },
  // Everybody keeps their own score sheet. Only those who came in late have to ask what happened before: they take over the
  // host's numbers once, and later only if a difference stays (a kill they missed while they were connecting)
  _sheet(p, s) {
    p.wins = s[5]; if (!this._late || !s) return; const to = [s[0], s[1], s[2], s[3], s[4], s[8] || 0, s[9] || 0], diff = to.map((v, i) => v - (p[SHEET[i]] || 0)).join(), first = p._sheetOf !== this.ref.epoch;
    if (first || (diff === p._diff && !/^[0,]+$/.test(diff))) { p._sheetOf = this.ref.epoch; this._tapes.set(p.id, { l: [], extra: 0, base: Object.fromEntries(SHEET.map((f, i) => [f, +to[i] || 0])) }); this._recount(p); } p._diff = diff;
  },
  _ping(to) { this.net.send('ping', wall(), to); },

  // The host says the match is over and who won. I counted too: if my sheet clearly says somebody else, mine counts here
  _checkWinner(d) {
    if (this._late || (this.plant && !this.teams)) return; this._refNews(); if (this.plant) { d.wt = this.plant.score.A > this.plant.score.B ? 'A' : 'B'; return; } if (this.mode === 'infect') { const top = this.ranking()[0]; if (top) d.w = top.id; d.wt = null; return; }
    if (this.teams) { const s = this.teamScore, t = s.A > s.B + 1 ? 'A' : s.B > s.A + 1 ? 'B' : d.wt || null; if (t !== (d.wt || null)) { this.match.winnerTeam = d.wt = t; } return; }
    const w = this.players.get(d.w), mine = this.ctl('winner'), top = mine ? this.players.get(mine.winner) : [...this.players.values()].sort((a, b) => b.kills - a.kills || b.score - a.score)[0];
    if (top && w !== top && (!w || (this.mode === 'gun' ? (top.gg || 0) > (w.gg || 0) + 1 : top.kills > w.kills + 1))) this.match.winner = d.w = top.id;
  },

  // ---------------------------------------------------------------- once a frame
  _refFrame(dt) {
    const R = this.ref; if (this.isHost) this._refHost(); R.update(dt); if (R !== this.ref) return;
    const need = R.need(); if (need.length) { const all = R.peers, to = R.S.size && all.includes(this.hostId) && Math.random() < 0.6 ? this.hostId : all[Math.floor(Math.random() * all.length)]; if (to) this.net.send('snap', { e: R.epoch, s: need }, to); }
    for (const p of this.players.values()) if (p.ms) this._mirror(p); else this._showRemote(p, dt);
    this._refNews(); if (!this.isHost) { this._hear(); this._overdue(); }
    // somebody I only knew through others (no connection of my own) has gone quiet: they have left
    if (R.clock > (this._quietT || 0)) { this._quietT = R.clock + 240; const all = this.net.peerIds(); for (const p of [...this.players.values()]) if (!p.isBot && !p.isLocal && !all.includes(p.id) && !(R.S.has(p.id) && R.S.get(p.id).kEnd > R.clock - 1200)) this.removePlayer(p.id); }
  },
  // The host writes the countdowns and the quiet phases between rounds into the record: which team may not move, which may
  // not shoot, from when to when
  _refHost() {
    const R = this.ref, me = R.body(this.selfId), ph = this.match.phase, quiet = ph === 'warmup' ? ['AB', 'AB', 'w'] : (this.refRounds && (this.plant || this.modeCtl).refQuiet()) || null;
    const W = R.wins || (R.wins = R.win.map(w => [w.a, w.b === Infinity ? null : w.b, w.m, w.f, quiet && quiet[0] === w.m && quiet[1] === w.f ? quiet[2] : ''])), l = W[W.length - 1]; let news = false;
    if (l && l[1] === null && (!quiet || quiet[2] !== l[4])) { l[1] = R.tick; news = true; }
    if (quiet && (!l || l[1] !== null)) { W.push([W.length ? R.tick : 0, null, ...quiet]); if (W.length > 5) W.shift(); news = true; }
    const again = R.clock > (R.sayAt || 0); if (news || again) R.act(me, ['Q', W.map(w => w.slice(0, 4))]);
    if (R.hostBy === undefined) R.hostBy = R.clock; if (again) { R.sayAt = R.clock + (R.clock < R.hostBy + 480 ? 30 : 240); if (R.pv !== R.init) R.act(me, ['P', R.pv]); }   // once in a while again, for those who just came in. (More often at first: not everybody knows yet that I am the host now)
  },
  // the host opened, shut or broke something
  _refPieces(id, by) { const R = this.ref, s = this.brk.bits(); if (R.halted || (s === R.pv && !id)) return; R.act(R.body(this.selfId), ['P', s, id || 0, by || 0]); R.setPieces(s); },
  // what my own bodies carry, straight from the referee
  _mirrorAll() { for (const p of this.players.values()) if (p.ms) this._mirror(p); },
  _mirror(p) {
    const R = this.ref, t = R.T.get(p.id); if (!t || p.ms !== t.ms) return; const T = t.tick * SIM_DT, L = R.life(t), m = p.mag[p.weapon];
    p.mag = t.mag; p.weapon = t.weapon; p.nextShot = this.time + t.nextShot - T - SIM_DT; p.nextMelee = this.time + t.nextMelee - T - SIM_DT; p.reloadUntil = t.reloadUntil ? this.time + t.reloadUntil - T : 0; p.reloadWeapon = t.reloadW; this._bag(p, t); p.blinks = t.blinks > 99 ? Infinity : t.blinks; p.blinkCd = t.blinkCd; p.bloom = t.bloom; p.burstN = t.burstN;
    if (p.isLocal && p._shells !== undefined && t.reloadUntil && t.mag[t.weapon] > p._shells && WEAPONS[t.weapon].shells) sfx.shell(); p._shells = t.mag[t.weapon];
    if (L) { p.hp = R.hp(t); p.maxHp = L.max; p.armour = L.arm; p.protectUntil = L.prot === Infinity ? Infinity : this.time + (L.prot - t.tick) * SIM_DT; }
    if (p.blink && p.blink.dead) p.blink = null;
  },
  _bag(p, t) { for (const [has] of BAG) p[has] = t[has]; },
  // everybody else, a moment ago: as recent as their connection allows without stuttering
  _showRemote(p, dt) {
    const R = this.ref, t = R.T.get(p.id), L = t && R.life(t); if (!t || !L) { p.alive = false; return; } if (!t.st.on) return;
    const k = Math.max(L.from, R.shown(t)), i = R.at(t, k), H = t.H; if (i >= 0) { p.rpos = [H[i + 1], H[i + 2], H[i + 3]]; const y = H[i + 4]; if (p.isBot && p.alive) p.yaw += angDiff(y, p.yaw) * Math.min(1, dt * 18); else p.yaw = y; p.pitch = H[i + 5]; const f = H[i + 6]; p.rc = !!(f & 1); p.rg = !!(f & 2); p.rs = !!(f & 4); p.rvel = [H[i + 8], H[i + 9], H[i + 10]]; }
    p.alive = R.alive(t); p.hp = R.hp(t); p.maxHp = L.max; p.weapon = t.weapon; p.rArmour = L.arm; p.afk = L.afk; p.protectUntil = L.prot === Infinity ? Infinity : this.time + (L.prot - k) * SIM_DT; this._bag(p, t);
    while (t.fx.length && t.fx[0][0] <= k) { const [at, kind, x] = t.fx.shift(); if (k - at < 60) R.news.push([kind, p.id, x]); }
  },
  _moveMine(p, inp, held) { const R = this.ref, t = R.body(p.id), y = yawQ(inp.yaw); R.move(t, inp.fwd, inp.right, (inp.jump ? 1 : 0) | (inp.crouch ? 2 : 0) | (held ? 4 : 0), y, y, pitchQ(p.pitch)); },
  // bots walk one way and look another; both change a little less often than they think, so hosting them stays cheap
  _moveBot(p, inp) { const R = this.ref, t = R.body(p.id); if (R.tick % 6 === 0 || t.look === undefined) t.look = yawQ(p.yaw); R.move(t, inp.fwd, inp.right, (inp.jump ? 1 : 0) | (inp.crouch ? 2 : 0) | 8, yawQ(inp.yaw) & 0xff80, t.look, pitchQ(p.pitch) & ~127); },

  // ---------------------------------------------------------------- what I do, and what my bots do
  _act(p, o) { const r = this.ref.act(this.ref.body(p.id), o); this._mirror(p); return r; },
  _refSpawn(p, spot) {
    const R = this.ref, t = R.body(p.id), l = this.ownedWeapons(p), kit = p.isLocal && !p.kitTold ? packKit(this.finish, this.melee_, this.local.att) : 0; p.kitTold = true; p.ms = t.ms;
    const [a, b] = [l.find(w => PRIMARIES.includes(w)) || 0, l.find(w => SECONDARIES.includes(w)) || 0], none = this.ctl('noNades', p);
    R.act(t, ['S', spot[0], spot[1], spot[2], (p.afk ? 1 : 0) | (this.ctl('isZombie', p) ? 2 : 0), (this.teams && p.team) || 0, this.plant ? this.plant.round % 10 : this.modeCtl && this.modeCtl.st ? this.modeCtl.st.r : 0, a, b, none ? 0 : packBag(this.plant && p.inv ? p.inv : { nades: GRENADE.max }), this.plant && p.inv ? p.inv.armour : 0, kit, this.plant ? Object.keys(PLANT.silencers).reduce((m, w, i) => m | (this.plant.silenced(p, w) ? 1 << i : 0), 0) : 0]); p.ms = t.ms; this._mirror(p);
  },
  _refGuns(p) { const l = this.ownedWeapons(p); return [l.find(w => PRIMARIES.includes(w)) || 0, l.find(w => SECONDARIES.includes(w)) || 0]; },
  // rounds: how many are in a gun from the floor. While a round is on, only the guns in your hands can change, not what else you carry
  _refRearm(p, w, rounds) { const [a, b] = this._refGuns(p), t = this.ref.body(p.id), floor = rounds !== undefined; return this._act(p, ['L', a, b, w || a || b || 'knife', this.plant && p.inv ? packBag(floor ? t : p.inv) : 0, this.plant && p.inv ? (floor ? t.armSaid : p.inv.armour) : 0].concat(floor ? [rounds] : [])); },
  _refPace(p) { const t = this.ref.T.get(p.id), L = t && this.ref.life(t); if (!L || !p.alive) return; const m = Math.min(1, (this.ctl('speedMul', p) || 1) / L.pace); if (Math.abs(m - (L.said || 1)) > 0.001) { L.said = m; this.ref.act(t, ['U', m]); } },
  _refFire(p, yaw, pitch, adsAmt, muzzle) {
    this._stopTwist(p); const R = this.ref, t = R.body(p.id), W = this.W(p); if (W.shells && this.time < p.reloadUntil && p.isLocal) this.vm.cancelReload();
    const s = R.act(t, ['F', 0, 0, []].map((x, i) => i === 1 ? yawQ(yaw + (p.isBot ? this._wobble(p) : 0)) : i === 2 ? pitchQ(pitch + (p.isBot ? this._wobble(p) : 0)) : i === 3 ? R.targets(t) : x).concat(p.isBot ? [r2(adsAmt)] : []));
    this._mirror(p); if (!s) return { target: null }; s.muzzle = muzzle; p.firedSinceSpawn = true; this._refNews(); if (p.mag[p.weapon] <= 0) this.reload(p); return { target: null };
  },
  _wobble(p) { const W = this.W(p), s = (W.spreadHip * 0.8 + p.bloom) * ((p.spreadMul || 1) - 1) + (p.spreadAdd || 0); return (Math.random() + Math.random() - 1) * s; },   // how badly this bot aims
  _refMelee(p, yaw, pitch) { this._stopTwist(p); const R = this.ref, t = R.body(p.id); if (this.time < p.reloadUntil && p.isLocal) this.vm.cancelReload(); const s = R.act(t, ['H', yawQ(yaw), pitchQ(pitch), R.targets(t)]); this._mirror(p); if (!s) return false; this._refNews(); return true; },
  _refThrow(p, yaw, pitch, kind) { const i = BAG.findIndex(b => b[1] === kind); if (!this._act(p, ['G', yawQ(yaw), pitchQ(pitch)].concat(i || []))) return false; if (this.plant && p.inv) this._bag(p.inv, p); if (p.isLocal) this.vm.throwItem(kind); sfx.throw(p.isLocal ? null : p.ms.pos); this._refNews(); return true; },
  _refBlink(p, yaw, pitch) { if (!this._act(p, ['B', yawQ(yaw), pitchQ(pitch)])) return; if (p.isLocal) this.vm.throwItem('blink'); sfx.throw(null); this._refNews(); },
  _refTeleport(p) { const r = this._act(p, ['T']); if (p.blink) { p.blink.dead = true; p.blink = null; } if (!r) return; if (!r.from) { if (p.isLocal) this.hud.notice('No room to blink there'); return; } p.prevPos = [...p.ms.pos]; this._refNews(); },

  // ---------------------------------------------------------------- what is allowed (called by ref.js)
  // Two kinds of rules. What follows from the message and the map alone is decided on the spot, the same way everywhere.
  // Whatever depends on somebody else's news (which team, which round, what was bought) may take a moment: true or null = not yet
  get refRounds() { return !!this.plant || !!(this.modeCtl && this.modeCtl.ownsRounds); },
  refStats(q) { return (this.modeCtl && this.modeCtl.refStats && this.modeCtl.refStats(q)) || { max: PLAYER.maxHealth, speed: 1, delay: 1, rate: 1 }; },
  refFixed(q) { const M = MODES[this.mode]; return !!(this.plant || M.gun || M.snipers || q.zombie); },   // what you carry is decided by the mode, not by your loadout
  refGuns(t, L, [a, b, bag, arm], first, up) {
    const M = MODES[this.mode], young = first || (t.tick - L.from < 840 && !L.shot);
    if (this.plant) return this.plant.refGuns(t, [a, b, bag, arm], first, up); const n = bag[0]; if (arm) return false; if (M.gun) return n ? false : this.modeCtl.refGuns(t.id, a || b || 'knife');
    if (M.snipers) return !b && !n && young && SCOPED.includes(a); if (M.infect && L.zombie) return !a && !b && !n; return young && PRIMARIES.includes(a) && SECONDARIES.includes(b);
  },
  // the host's quiet phases: only between rounds (`_phases`: when a new one began, by my own record)
  _phaseAt(ph) { const l = this._phases || (this._phases = []); l.push([this.ref ? this.ref.clock : 0, ph]); if (l.length > 12) l.shift(); },
  refWindow(a, m, f) { if (this._late && this.time < (this._unsure || 0)) return true; if (!a) return m === 'AB' && f === 'AB'; const want = `${m} ${f}`, ph = this.plant ? { 'AB AB': 'buy' } : { 'B AB': 'pre', ' AB': 'post' }; return ph[want] ? (this._phases || []).some(([t, p]) => p === ph[want] && Math.abs(t - a) < 480) || null : false; },
  _countdown(k) { const w = this.ref.win[0]; return w ? w.a === 0 && k < w.b + 60 : k < 420; },
  // where this life may begin: at a spawn point, or right next to one if it's crowded, and never inside a wall
  refSpots(q) { const S = this.map; return q.afk ? S.afkSpawns || S.spawns : this.plant ? [...S.plant.attack, ...S.plant.defend] : MODES[this.mode].infect ? this.modeCtl.refSpots(q) : !this.teams ? S.spawns : (q.team && S.teamSpawns[q.team]) || []; },
  spotOk(q) {
    const R = this.ref, p = q.pos, level = (s) => p[1] - s[1] > -0.4 && p[1] - s[1] < 1.9, spots = this.refSpots(q); if (!p.every(Number.isFinite)) return false;
    return R.bare(() => !this.world.overlaps([p[0] - 0.35, p[1] + 0.05, p[2] - 0.35], [p[0] + 0.35, p[1] + PLAYER.height - 0.05, p[2] + 0.35]) && spots.some(s => level(s) && ((Math.abs(s[0] - p[0]) < 0.6 && Math.abs(s[2] - p[2]) < 0.6) || (Math.hypot(s[0] - p[0], s[2] - p[2]) < 3.4 && this.world.lineOfSight([s[0], s[1] + 1, s[2]], [p[0], s[1] + 1, p[2]])))));
  },
  _spawnAs(p, pos) { return { pos, afk: !!p.afk, zombie: !!this.ctl('isZombie', p), team: (this.teams && p.team) || null }; },
  // may they come (back) to life here and now? Says what is wrong, or nothing
  refMaySpawn(t, L, q) {
    const M = MODES[this.mode], k = t.tick; if (!this.spotOk(q)) return 'not a spawn point';
    if (q.zombie !== !!(M.infect && q.team === 'B')) return 'not infected'; if (!this.plant && !M.gun && !this.refGuns(t, q, [...q.guns, M.snipers ? q.bag : [0], q.arm], true)) return 'locked weapon';
    if (!L || q.afk || this.refRounds || this._countdown(k) || this._backInTime(t, L, q)) return null; return 'respawned too early';
  },
  _backInTime(t, L, q) { const k = t.tick, wait = (this.modeCtl && this.modeCtl.refWait ? this.modeCtl.refWait(q, this.rules.respawn) : this.rules.respawn) * 120 - 40; if (L.afk) return k >= L.from + wait; const end = Math.min(L.quit, L.cut, L.death ? L.death.tick : Infinity); return end < Infinity ? k >= end + wait : !!this.teams && q.team !== L.team; },
  refLater(t, L, q) {
    const r = [], k = t.tick, R = this.ref; if (q.afk) return r;
    if (this.teams) r.push([() => { const p = this.players.get(t.id); return (p && p.team === q.team) || null; }, 'on the wrong team', 600]); else if (t.bot) r.push([() => this.players.has(t.id) || null, 'hidden bot', 600]);
    if (this.plant || MODES[this.mode].gun) r.push([() => this.refGuns(t, L, [...q.guns, q.bag, q.arm], true) || null, 'locked weapon', 360]);
    if (this.plant) r.push([() => this.plant.refSide(q) || null, 'on the wrong side', 360]);
    if (this.plant && !this._countdown(k)) r.push([() => this.plant.round % 10 === q.lvl || null, 'wrong round', 360]);
    if (this.plant && !this._countdown(k)) r.push([() => (k < R.round + (PLANT.buyTime + 2) * 120 && this._newLife(k, L)) || null, 'one life a round', 240]);
    if (MODES[this.mode].infect) { r.push([() => this.modeCtl.st.r === q.lvl || null, 'wrong round', 360]); if (L && !this._countdown(k) && !(this._backInTime(t, L, q) && (q.zombie || L.afk))) r.push([() => this._newLife(k, L), 'respawned too early', 240]); }
    return r;
  },
  // Every round everybody gets one new life. Starting again after something that happened while nobody could shoot yet (a
  // connection that hung) changes nothing, so that is fine too
  _newLife(k, L) { const R = this.ref, w = R.win.find(w => w.a === R.round); if (k <= R.round - 60) return null; if (!L || L.from < R.round - 60) return true; const end = Math.min(k, L.quit, L.cut, L.death ? L.death.tick : Infinity); return w && (w.b < Infinity ? end < w.b : R.clock > k + R.final) ? true : null; },
  // Was this body near q a moment ago (alive)? `late`: whoever runs the match may not have heard yet that they were dead by then
  _was(p, q, r, dy = 2.5, late = this.ref.final) { const R = this.ref, t = p && R.T.get(p.id); if (t && q) for (let k = t.tick; k > t.tick - 600; k -= 6) { const i = R.at(t, k), L = R.lifeAt(t, k); if (i < 0) break; if (!L || (L.death && k > L.death.tick + late)) continue; if (Math.hypot(t.H[i + 1] - q[0], t.H[i + 3] - q[2]) < r && Math.abs(t.H[i + 2] - q[1]) < dy) return true; } return false; },
  _gone(p) { return !p || !p.alive || p.afk || this.time - (p.diedT ?? -99) < 5; },

  // ---------------------------------------------------------------- the host's word, checked
  // Flags, the charge, money, rounds and the final whistle: one computer has to run those. Everybody else compares what it
  // says with their own record. The proof may still be on its way, so there is some patience. If it never comes, the match
  // goes on as announced, but nobody gets anything for it here: no point, no money. Whoever caught the host at that three
  // times, and hears from somebody else that they did too, picks a new one (the old one can go on playing like everybody
  // else). One player alone can't bring a host down: it could be their own computer that missed something
  _claim(ok, apply, why, n = 1, no = 0) { const Q = this._claims || (this._claims = []), i = no ? Q.findIndex(c => c.no > no) : -1; Q.splice(i < 0 ? Q.length : i, 0, { ok, apply, why, n, no, end: this._ear() + 3 }); this._hear(); },   // (no: a relay may mix up the order, this puts it right)
  _ear() { return this.ref ? this.ref.ear / 120 : this.time; },   // time that only passes while I can hear the others
  _hear() { const Q = this._claims; while (Q && Q.length && Q === this._claims) { const c = Q[0]; let ok = false; try { ok = c.ok(); } catch (e) { } if (!ok && this._ear() < c.end) return; Q.shift(); if (!ok && this.time < (this._unsure || 0)) ok = true; if (!ok) this._strike(c.why, c.n); c.apply(!ok); } },
  _recent(map, id) { const l = (map.get(id) || []).filter(t => this.time - t < 300); map.set(id, l); return l; },
  _strike(why, n = 1) {   // n: how clear a case it is
    const id = this.hostId; if (id === this.selfId) return; if (this.time < (this._unsure || 0) || this.time - (this._hostT ?? -99) < 8) return;   // (a new host: I may have missed their first words, so that's not held against them. It doesn't count for anything either)
    if (/money|dropped$/.test(why)) { const B = this._said || (this._said = {}), k = id + why; if (this.time - (B[k] ?? -99) < 20) return; B[k] = this.time; }   // books that differ, differ every time: that's one lie, not three
    console.warn('[online] the host said something that did not happen:', why);
    const l = this._recent(this._strikes || (this._strikes = new Map()), id); for (let i = 0; i < n; i++) l.push(this.time); this.net.send('doubt', { h: id, n }); this._weigh();
  },
  _doubted(from, d) {
    if (!d || d.h !== this.hostId || from === d.h || this.kicked.has(from)) return; const key = `${d.h} ${from}`, D = this._doubts || (this._doubts = new Map()), l = this._recent(D, key); for (let i = d.n === 2 ? 2 : 1; i > 0; i--) l.push(this.time);
    if (!this.isHost) this._weigh(); else { const all = this.net.peerIds().filter(id => this.players.has(id)); if (all.length > 1 && all.every(id => this._recent(D, `${this.selfId} ${id}`).length > 2)) this.handOver(); }   // everybody else says so? Then it's probably me
  },
  _weigh() {
    const id = this.hostId, p = this.players.get(id), n = p ? p.name : 'The host'; if (id === this.selfId || this._recent(this._strikes || (this._strikes = new Map()), id).length < 3) return;
    const too = this.net.peerIds().filter(x => x !== id && !this.unfit.has(x) && this._recent(this._doubts || (this._doubts = new Map()), `${id} ${x}`).length > 1);
    if (!too.length) { if (this._warned !== id) { this._warned = id; this.hud.feedText(`${n} runs this match and keeps announcing things that didn't happen. They don't count for you`, '#ff6b6b'); } return; }
    this.unfit.add(id); this.hostClaims.delete(id); this._hostLost([this.selfId, ...too]); const h = this.players.get(this.hostId);
    this.hud.feedText(`${n} kept announcing things that didn't happen. ${this.isHost ? 'You run' : (h ? h.name : 'Somebody else') + ' runs'} the match from now on`, '#ff6b6b');
  },
  // how long this match has been going on, by the record
  _played() { const w = this.ref.win.find(w => w.a === 0); return w && w.b < Infinity ? (this.ref.clock - w.b) / 120 : 0; },
  _isOver(early = 0) {
    const m = this.match, n = m.killLimit; if (m.roundTime && !this.refRounds && this._played() > m.roundTime + (early ? -4 : 5)) return true; if (this.plant) return this.plant.refOver(early); if (this.modeCtl && this.modeCtl.refOver) return this.modeCtl.refOver(early); if (!n) return false;
    return this.teams ? Math.max(this.teamScore.A, this.teamScore.B) >= n : [...this.players.values()].some(p => p.kills >= n);
  },
  // a host who doesn't want to lose could simply never say that it's over
  _overdue() { const o = this.match.phase === 'play' && this._isOver(); if (!o) { this._dueT = 0; return; } this._dueT = this._dueT || this._ear(); if (this._ear() - this._dueT > 6) { this._dueT = this._ear(); this._strike('the match goes on although it is over'); } },
  _teamSheet(ts) { if (!ts || this.refRounds || !this.teams || !this._late) return; const d = `${ts.A - this.teamScore.A} ${ts.B - this.teamScore.B}`; if (this._tsOf !== this.ref.epoch || (d === this._tsDiff && d !== '0 0')) { this._tsOf = this.ref.epoch; this.teamScore = { A: +ts.A || 0, B: +ts.B || 0 }; } this._tsDiff = d; },
  _flagClaim(d) {
    const f = this.flags && this.flags[d.t]; if (!f) return; const by = this.players.get(d.by), had = () => this.players.get(f.carrier), set = (bad) => { const ok = !bad && !(d.ev === 'capture' && f.bad); f.bad = d.s !== 'home' && (!!bad || !!f.bad); f.state = d.s; f.carrier = d.c || null; if (d.p && d.s !== 'carried') f.pos = d.p; f.dropAt = this.time; f.offT = 0; if (d.ev && ok) { this._flagScore(d.t, d.ev, d.by); this._flagEvent(d.t, d.ev, d.by); } };
    if (!d.ev) { if ((d.s === f.state && (d.c || null) === f.carrier) || (this._claims && this._claims.length)) { f.offT = 0; f.of = this.ref.epoch; return; } if (this._late && f.of !== this.ref.epoch) { f.of = this.ref.epoch; set(); return; } f.offT = f.offT || this._ear(); if (this._ear() - f.offT > 4) { this._strike('a flag moved by itself'); set(true); } return; }
    f.of = this.ref.epoch; this._claim(() => ({ take: () => f.state !== 'carried' && this._was(by, f.pos, FLAG.touch + 1.3), drop: () => f.state === 'carried' && (!had() || (this._gone(had()) && this._was(had(), d.p, 5, 60))),
      capture: () => f.state === 'carried' && f.carrier === d.by && this._was(by, this.map.flags[by.team], FLAG.capture + 1.3, 2.5, 0) && this.flags[by.team].state === 'home', return: () => f.state === 'dropped' && (d.by ? this._was(by, f.pos, FLAG.touch + 1.3) : this.time - f.dropAt > FLAG.returnTime - 4) }[d.ev] || (() => false))(), set, `flag: ${d.ev}`);
  },
  _flagScore(t, ev, by) { const p = by && this.players.get(by); if (!p) return; if (ev === 'take') this._points(p, FLAG.scorePickup); if (ev === 'return') this._points(p, FLAG.scoreReturn); if (ev === 'capture') { this._points(p, FLAG.scoreCapture); p.caps = (p.caps || 0) + 1; this.teamScore[p.team]++; } },

  // ---------------------------------------------------------------- what happened, for this screen
  _refNews() {
    const R = this.ref; if (!R || this._telling) return; this._telling = true;
    for (let i = 0; this.ref === R && R.news.length && i < 600; i++) { const n = R.news.shift(); try { this['_on_' + n[0]](...n.slice(1)); } catch (e) { console.error('[online]', n[0], e); } } this._telling = false;
  },
  // The score sheet. Every kill and every death is noted with its time, and the numbers are counted from that list in the
  // order things really happened. So it doesn't matter who heard about what first, and a line can be taken back
  // (It is kept by player id: a bot may have been shot before I even know that it exists, or somebody comes back)
  _tape(id) { let t = this._tapes.get(id); if (!t) this._tapes.set(id, t = { l: [], extra: 0, base: null }); return t; },
  _note(id, e) { const l = this._tape(id).l, late = (a, b) => a.t - b.t || (a.o < b.o ? -1 : 1), p = this.players.get(id); let i = l.length; while (i > 0 && late(l[i - 1], e) > 0) i--; l.splice(i, 0, e); if (p) this._recount(p); },
  _points(p, n) { if (!this.ref) { p.score += n; return; } this._tape(p.id).extra += n; this._recount(p); },
  _recount(p) {
    const T = this._tape(p.id), s = { kills: 0, deaths: 0, score: 0, streak: 0, best: 0, gg: 0, ggK: 0, ...T.base, won: 0 }, gun = this.mode === 'gun', n = { h: 0, knife: 0, grenade: 0, inf: 0 }, rungs = [[0, s.gg]];
    for (const e of T.l) {
      if (e.kill) { s.kills++; s.streak++; s.best = Math.max(s.best, s.streak); s.score += MATCH.scoreKill + (e.h ? MATCH.scoreHeadshotBonus : 0) + (s.streak >= 3 ? MATCH.scoreStreakBonus * s.streak : 0) + (e.inf ? 50 : 0); if (e.h) n.h++; if (e.w in n) n[e.w]++; if (e.inf) n.inf++; }
      else { s.deaths++; s.streak = 0; if (e.self) s.score = Math.max(0, s.score - 50); } if (gun) { this.modeCtl.climb(s, e); rungs.push([e.t, s.gg]); }
    }
    const was = p.gg || 0; for (const k of SHEET) p[k] = s[k]; p.score += T.extra; p.wonAt = s.won; p.mHs = n.h; p.mKnife = n.knife; p.mNade = n.grenade; p.mInf = n.inf; if (gun) { p.rungs = rungs.slice(-8); this.modeCtl.moved(p, was); }
  },
  _on_spawn(id, L) {
    let p = this.players.get(id); if (!p && !id.includes(':') && !this.kicked.has(id)) p = this.addPlayer(id, { name: '...', color: '#cccccc', owner: id }); if (!p || p.ms) return;
    p.alive = true; p.rpos = [...L.t.ms.pos]; p.yaw = Math.atan2(p.rpos[0], p.rpos[2]); p.afk = L.afk; if (this.plant && L.t.sil) for (const w in L.t.sil) this.plant.setSilencer(p, w, L.t.sil[w]); if (this.teams && L.team && p.team !== L.team && !p.team) this.setTeam(p, L.team);
  },
  _on_death(l, d) {
    const R = this.ref, id = l.t.id, v = this.players.get(id), now = l === R.life(l.t), left = d.w === 'lag' || d.w === 'quit', quiet = left && !d.how, w = d.how || d.w, k = d.by && d.by !== id ? this.players.get(d.by) : null, kt = d.e && d.e.SL ? d.e.SL.team : k && k.team; if (now && v && v.ms) R.act(l.t, ['D']);
    if (!quiet) {   // (leaving in the middle of a fight is a death, leaving a quiet place isn't)
      this._note(id, { d, t: d.tick, o: '~', kill: false, self: !d.by || d.by === id, quit: d.w === 'quit', w }); if (d.by && d.by !== id) this._note(d.by, { d, t: d.tick, o: id, kill: true, h: !!d.head, w, inf: this.mode === 'infect' && l.team === 'A' && kt === 'B' });
      if (d.by && this.baseMode === 'tdm' && kt && l.team && kt !== l.team) { this.teamScore[kt]++; d.ts = kt; }
    }
    if (!v) return;
    v.diedT = this.time; if (now) { v.alive = false; v.hp = 0; v.respawnAt = this.plant ? (this.plant.ph === 'buy' ? this.time + 0.3 : Infinity) : this.time + (this.ctl('respawnTime', v) || this.rules.respawn); if (v.blink) { v.blink.dead = true; v.blink = null; } }
    const i = R.at(l.t, d.tick), pos = i >= 0 ? [l.t.H[i + 1], l.t.H[i + 2], l.t.H[i + 3]] : [...this.posOf(v)], cash = k && k.money;
    if (d.w === 'lag') this.hud.feedText(v.isLocal ? 'Your connection dropped out for a moment' : `${v.name} lost connection for a moment`, '#aaa');
    if (quiet) { if (this.plant) this.plant.onDeath(v, null, d.w, pos); this.ctl('onLag', v); }
    else {
      this.onDeath({ v: id, k: d.by || null, w, h: d.head ? 1 : 0, p: pos.map(r2), old: !now, t: d.tick }); if (k && k.money !== cash) { d.cash = [k, k.money - cash]; if (this.plant) this.plant.paid.push(d); }
    }
  },
  // it didn't count after all (somebody else was faster, or the shooter turned out to be a cheater)
  _on_undo(l, d) { for (const [id, T] of this._tapes) if (T.l.some(e => e.d === d)) { T.l = T.l.filter(e => e.d !== d); const p = this.players.get(id); if (p) this._recount(p); } if (d.ts) this.teamScore[d.ts]--; if (d.cash) d.cash[0].money -= d.cash[1]; const p = this.players.get(l.t.id); if (p && this.plant && l === this.ref.life(l.t) && !l.death) this.plant.drops.giveBack(p); if (p && !p.ms && l === this.ref.life(l.t) && !l.death) p.alive = true; },
  _on_hit(e) {
    const v = this.players.get(e.x.id), a = this.players.get(e.by); if (!v) return; const pos = this.posOf(v), L = this.local; v.lastHurt = this.time; if (e.wall) { v.wbBy = e.by; v.wbT = this.time; }
    if (a === L && v !== L) { this.hud.hitmarker(e.head, e.kill); sfx.hit(e.head); if (this.settings.dmgNums !== false) this.hud.damage(v.id, Math.min(e.took, Math.max(1, e.had)), e.head, e.kill); }
    if (v !== L) { this.effects.blood(e.point || [pos[0], pos[1] + 1.1, pos[2]], this.fxColor(v)); if (v.avatar) v.avatar.hurt(a ? this.posOf(a) : pos); }
    if (e.w === 'knife' && a) { const kind = this.meleeIcon(a); sfx.stab(a.isLocal ? null : pos, kind); if (a.isLocal) this.vm.meleeHit(true); }
    if (v === L) { sfx.hurt(); const f = e.s && e.s.boom ? e.s.pos : a && this.posOf(a); if (f && a !== v) this.hud.damageFrom(-(Math.atan2(f[0] - pos[0], f[2] - pos[2]) - (this.view.yaw + Math.PI))); this.hud.hurt(e.took); this.view.shake = Math.min(0.5, this.view.shake + e.took / 200); }
    if (v.isBot && v.ms) { const b = this.bots.find(x => x.p === v); if (b) b.onHurt(e.by); }
  },
  _on_sil(id, { w, on }) { const p = this.players.get(id); if (p && this.plant) this.plant.setSilencer(p, w, on); },
  _on_shot(id, s) { const p = this.players.get(id); if (p) this.fire(p, 0, 0, 0, p.ms ? s.muzzle : null, s); },
  _on_swing(id, s) {
    const p = this.players.get(id); if (!p) return; const kind = this.meleeIcon(p), at = p.isLocal ? null : this.posOf(p); sfx.swing(at, kind); if (!p.isLocal && p.avatar) p.avatar.melee(); this.killcam.swing(p.id);
    const h = s.wall; if (h && h.box.brk) { sfx.stab(at, kind); if (p.isLocal) this.vm.meleeHit(true); } else if (h && h.box.tag !== 'invisible' && h.t < s.range) this._meleeWall(p, h, s.eye, s.d, kind);
  },
  // thrown things fly on this screen by the same rules; somebody else's first catch up with the time they needed to get here
  _refProp(p, x, kind) {
    const pr = this.spawnProjectile({ id: `${p.id} ${x.no}`, kind, owner: p.id, pos: [...x.pos], vel: [...x.vel], fuse: kind === 'blink' ? BLINK.life : BAG.find(b => b[1] === kind)[2] + 0.6, auth: false, color: kind === 'blink' ? this.fxColor(p) : undefined });
    if (!p.ms) { for (let i = Math.min(120, Math.floor(this.ref.clock) - x.T); i > 0 && !pr.dead; i--) this._stepProjectile(pr, SIM_DT); sfx.throw(this.posOf(p)); } else if (p.isLocal) { pr.hideT = kind === 'blink' ? 0.08 : 0.1; pr.mesh.visible = false; } return pr;
  },
  _on_nade(id, x) { const p = this.players.get(id); if (!p) return; this._refProp(p, x, x.kind); const L = this.ref.life(this.ref.T.get(id)); if (this.plant && !p.ms && p.inv && L && x.T >= L.from && L.lvl === this.plant.round % 10) { const [has] = BAG.find(b => b[1] === x.kind); p.inv[has] = Math.max(0, p.inv[has] - 1); } },
  // smoke or a flash. (Thrown in the last round: it's gone)
  _on_pop(id, x) { for (const pr of this.projectiles) if (pr.id === `${id} ${x.no}`) pr.dead = true; if (!this.refRounds || x.born > this.ref.round) this.util.pop(x.kind, x.pos, id); },
  _on_disc(id, x) { const p = this.players.get(id); if (p) p.blink = this._refProp(p, x, 'blink'); },
  _on_blink(id, { from, to }) { const p = this.players.get(id); if (!p) return; if (p.blink) { p.blink.dead = true; p.blink = null; } this.effects.ring([from[0], from[1] + 1, from[2]], this.fxColor(p)); this.effects.ring([to[0], to[1] + 1, to[2]], this.fxColor(p), !p.isLocal); sfx.blink(p.isLocal ? null : to); },
  _on_boom(by, b) { const id = `${b.by} ${b.no}`; for (const pr of this.projectiles) if (pr.id === id) pr.dead = true; if (b.w !== 'charge') this.explode(b.pos, b.by, 'grenade', id); else if (this.plant) this.plant._blast(b.pos); },
  _on_knock(id, v, by, no) { const t = this.ref.T.get(id); if (t && this.ref.alive(t)) this.ref.act(t, ['K', v[0], v[1], v[2], by, no]); },
  _on_pieces(s, id, by) { this.brk.refSet(s, id, by); this.ref.setPieces(s); },
  _on_deed(id, x) { if (this.plant) this.plant.onDeed(id, x); },
  _on_caught(id) { const p = this.players.get(id); if (p) { this.hud.feedText(`${p.name} was caught cheating and is out of this match`, '#ff6b6b'); p.alive = false; } },
};
