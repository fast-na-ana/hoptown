// THE REFEREE. Online, nobody gets to say where they are, what they hit or how much health they have. Players only send what
// their hands do: stick, buttons, where they look, "trigger", "throw". Every computer in the match plays all of that
// through its own copy of these rules and gets the same match. So whatever somebody changes in their own browser, their
// speed, damage, ammo and health are still worked out by everybody else.
//
// ON TIME: nobody may act late and pretend it was earlier. A message counts if it arrives directly within D1 ticks, and HOP
// more for every other player who signs "I had this in time". Whoever accepts one passes it on with their own signature, so
// what counts for one honest computer counts for all of them, however many of the others lie (this is the signed-messages
// solution to the Byzantine Generals Problem). Nobody votes on anything, so a gang that outnumbers you has no vote to win.
//
// Everything a message says is played exactly as it says, so honest computers can't drift apart. Whether it was allowed is
// checked next to that, with a little room for slow connections. Breaking a rule ends that life.
import { sin, cos, hypot, acos } from './exact.js';
import { stepMovement, makeMoveState, findFreeSpot } from './movement.js';
import { rayBox } from './physics.js';
import { WEAPONS, GUNS, PLAYER, GRENADE, SMOKE, FLASH, BLINK, PLANT, MELEE, KNIFE, SIM_DT as DT } from './config.js';
import { effectiveWeapon } from './attachments.js';
import { readKit, botKit } from './kit.js';

export const clockwork = { wall: () => performance.now() / 1000 };   // the tests turn this by hand
const YQ = 65536 / (2 * Math.PI), PQ = 32767 / 1.6, HIST = 1200, COL = 12, INF = Infinity;
const GRACE = 36, FREEZE = 360, AHEAD = 60, SLACK = 1.5 * DT, THIN = { plywood: 1, drywall: 1, bglass: 1 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), num = (v) => (Number.isFinite(v) ? v : 0), int = (v) => Math.round(num(v));
const mk = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h; };
const wrap = (x) => JSON.stringify(x).replace(/"/g, '~'), unwrap = (s) => JSON.parse(s.replace(/~/g, '"')), short = (id) => id.slice(-8);
// what can be thrown, in the order the messages count them: [where the number is kept, what it is, how long it takes, how many at most]
export const BAG = [['nades', 'nade', GRENADE.fuse, GRENADE.max], ['smokes', 'smoke', SMOKE.fuse, PLANT.maxSmokes], ['flashes', 'flash', FLASH.fuse, PLANT.maxFlashes]];
export const packBag = (b) => BAG.reduce((n, [has], i) => n | (b[has] || 0) << i * 2, 0);
const readBag = (n, plant) => BAG.map(([, , , max], i) => (i && !plant ? 0 : Math.min(max, int(n) >> i * 2 & 3)));
const INP = { fwd: 0, right: 0, jump: false, crouch: false, ads: false, yaw: 0, speedMul: 1, noWall: false };
const KEEP = ['ms', 'tick', 'weapon', 'own', 'mag', 'nextShot', 'nextMelee', 'reloadUntil', 'reloadW', 'reloadStart', 'reloadBase', 'bloom', 'ads', 'burstN', 'lastShot', 'sil', 'nades', 'smokes', 'flashes', 'armSaid', 'blinks', 'blinkCd', 'pace', 'still', 'pv', 'yaw', 'pitch', 'melee', 'att', 'inTick', 'lastNo'];
export const yawQ = (a) => Math.round(a * YQ) & 65535, pitchQ = (a) => clamp(Math.round(a * PQ), -32767, 32767);
const crc = (p) => (hash(p.join()) >>> 0) % 46656;   // a body's place in three characters: only to notice if two computers ever disagree

export class Ref {
  constructor(g, epoch, start, d1 = 90, past = null) {
    Object.assign(this, { g, net: g.net, epoch, start, aim: start, D1: d1, HOP: Math.round(d1 * 0.46), S: new Map(), T: new Map(), E: [], wait: [], done: [], booms: new Map(), deeds: [], probe: [], noWin: new Set(), whys: {}, book: [], news: [], checks: [], win: [], pieces: [], late: [], slow: [], lazy: [], init: null, _pv: null, open: 0, busy: new Set(), voids: new Map(), heard: new Map(), left: new Map(), mine: [], claims: new Map(), lies: 0, missed: -9999, pushed: 0, undone: 0, cuts: 0, desync: 0, fouls: 0, hung: null, spareT: 360, ear: 0, over: INF, now: null, cur: null });
    this.lastIn = this.lastUp = this.clock; this.look = Math.round(d1 * 0.8); this.sent = past ? past.sent : 0; this.heardTo = this.sent - 1; this.me = this.stream(g.selfId); this.me.on = true; this.me.nx = this.sent;
    this.tick = this.from = Math.max(past ? past.tick : 0, Math.floor(this.clock)); this.me.kEnd = this.tick;
  }
  job(p) { this.busy.add(p); p.catch(e => console.error('[ref]', e)).then(() => this.busy.delete(p)); return p; }
  get clock() { return (clockwork.wall() - this.start) * 120; }
  get peers() { return this.net.peerIds().filter(id => !this.g.kicked.has(id)); }
  get final() { return this.D1 + Math.max(0, this.peers.length - 1) * this.HOP; }   // after this nobody can bring a message any more
  // Nothing from anybody for a moment? Then it's my own connection (or my computer) that hung. Whatever comes in right after
  // that was sent in time, and nobody else is to blame for it. (If everybody else belongs to one gang they can fake this, so
  // it only goes so far: 1.7 s at once, and an eighth of the time altogether)
  hear() {
    const c = this.clock, gap = c - this.lastIn - 12; if (gap > 18) { const n = Math.min(gap, 200, this.spareT); this.spareT -= n; this.hung = { n, till: c + gap + 60 }; } this.lastIn = Math.max(this.lastIn, c);
  }
  get slack() { const h = this.hung; return h && this.clock < h.till ? h.n : 0; }
  // the host's clock, as well as I know it: creep towards it, so nobody's game stutters
  setClock(start, dt) { if (start !== undefined) this.aim = start; const d = this.aim - this.start; this.start += Math.abs(d) > 0.6 ? d : clamp(d, -0.03 * dt, 0.03 * dt); }

  stream(id) { let s = this.S.get(id); if (!s) this.S.set(id, s = { id, P: new Map(), fps: new Map(), nx: 0, kEnd: 0, on: false, bad: INF, dead: INF, proof: null, acks: {}, asked: {}, lag: 18, vt: 0, first: this.clock, tries: 0, askedAt: -999, bodies: new Map(), held: [], said: [] }); return s; }
  body(id) {
    let t = this.T.get(id); if (t) return t; const st = this.stream(id.split(':')[0]), bot = id.includes(':');
    t = { id, st, bot, ms: makeMoveState([0, -50, 0]), tick: st === this.me ? this.tick : st.kEnd, H: new Float64Array(HIST * COL).fill(-1), q: [], lives: [], runs: [], ops: [], air: [], fx: [], disc: null, weapon: 'knife', own: [null, null], threw: [], mag: {}, ws: {}, att: {}, melee: bot ? botKit(id).m : 'knife', nextShot: 0, nextMelee: 0, reloadUntil: 0, reloadW: null, reloadStart: 0, reloadBase: 0, bloom: 0, ads: 0, burstN: 0, lastShot: -99, nades: 0, smokes: 0, flashes: 0, armSaid: 0, blinks: 1e6, blinkCd: 0, pace: 1, still: 0, pv: this.init, inTick: 0, lastNo: -1, shots: 0, refused: {}, sure: true, yaw: 0, pitch: 0, rungs: [[0, 0]] };
    for (const w of GUNS) t.mag[w] = WEAPONS[w].mag; this.T.set(id, t); st.bodies.set(id, t); if (st === this.me) for (let n = t.tick - this.from; n > 0; n -= 255) t.runs.push([Math.min(n, 255), 128, 0, 0, 0, 0, 0]);   // (it wasn't there yet when this message began)
    if (st === this.me && this._pv !== this.init) this.act(t, ['V', this._pv]); return t;
  }
  // only the host may bring bots along (and whoever just was the host, until everybody has noticed)
  hosts(id) { const w = this.wasHost; return this.g.hostId === id || !!(w && w.id === id && this.clock - w.at < 600); }
  drop(id) { const t = this.T.get(id); if (t) { this.T.delete(id); t.st.bodies.delete(id); } if (!id.includes(':') && id !== this.g.selfId) { const s = this.S.get(id); if (s) for (const b of [...s.bodies.keys()]) this.drop(b); if (s && s.bad === INF) this.S.delete(id); this.left.set(id, this.clock); } }
  no(t, why, more) { this.book.push([Math.round(this.clock), t.id, why, more]); if (this.book.length > 80) this.book.shift(); t.refused[why] = (t.refused[why] || 0) + 1; this.whys[why] = (this.whys[why] || 0) + 1; return null; }
  foul(t, why) { const L = this.life(t); this.no(t, why); this.fouls++; if (t.st === this.me) console.warn('[ref] my own game broke a rule:', why); if (L && t.tick < L.cut) { L.cut = t.tick; L.foul = why; this.dirty = true; } }
  life(t) { return t.lives[t.lives.length - 1]; }
  lifeAt(t, k) { let L = null; for (const l of t.lives) if (l.from < k) L = l; return L; }
  // what somebody had left when a round ended, if they lived. By now they may be in the next one already (its number is `lvl`)
  lastLife(t, lvl) { let i = t ? t.lives.length - 1 : -1; if (i >= 0 && t.lives[i].lvl === lvl) i--; return (t && t.lives[i]) || null; }
  carried(t, lvl) { const L = this.lastLife(t, lvl); return !L || L.afk || (L.death && !(L.next && L.death.tick >= L.quit)) ? null : { armour: Math.round(L.arm), bag: L.left || BAG.map(([has]) => t[has]) }; }
  // Is that death certain? Not before everybody has told what they did until a little after it: another shot may have been faster
  settled(t) { const L = t && this.life(t), D = L && L.death; if (!D) return true; if (this.clock > D.tick + this.final) return true; for (const st of this.S.values()) if (st !== this.me && st.on && st.bad === INF && st.kEnd < D.tick + this.look) return false; return true; }
  // the guns in their hands at that moment
  handsAt(L, k) { let r = L.guns[0]; for (const g of L.guns) if (g[0] <= k) r = g; return [r[1], r[2]]; }
  alive(t) { const L = t && this.life(t); return !!L && !L.death && t.st.bad === INF; }
  at(t, k) { const i = (((k % HIST) + HIST) % HIST) * COL; return k >= 0 && t.H[i] === k ? i : -1; }
  // in Plant & Defuse everybody has the same guns and the same knife, whatever they say they have
  W(t, w = t.weapon) { if (t.ws[w]) return t.ws[w]; const a = this.g.plant ? this.g.plant.partsOn(t, w) : t.att[w]; return t.ws[w] = a ? effectiveWeapon(w, a) : WEAPONS[w]; }
  blade(t) { const L = this.life(t); return this.g.plant || (L && L.zombie) ? KNIFE : MELEE[t.melee] || KNIFE; }
  mates(a, b) { return !!(this.g.teams && a && a === b); }

  // ---------------------------------------------------------------- doors, glass, panels
  // They are open or shut for everybody at slightly different moments, so everybody says when it changed for them, and each
  // body is moved through the world as its own player had it. (1 = solid, one digit per piece.)
  see(t) { this.world(t.pv); }
  world(s) { if (s === this.cur || !s) return; const L = this.g.brk.list; for (let i = 0; i < L.length; i++) if (s[i] !== (this.cur || '')[i]) for (const b of L[i].boxes) b.off = s[i] !== '1'; this.cur = s; }
  home() { this.world(this.pv); }   // back to the world as it is on this screen
  bare(f) { this.world(this.init.replace(/1/g, '0')); const r = f(); this.home(); return r; }   // the walls alone, without anything that opens or breaks
  get pv() { return this._pv; }
  setPieces(s) { this._pv = s; for (const t of this.me.bodies.values()) this.act(t, ['V', s]); }

  // ---------------------------------------------------------------- the bodies this computer runs: play it here, write it down
  act(t, o) { t.ops.push([t.tick - this.from, o]); if (o[0] === 'F' || o[0] === 'H') this.hot = true; const r = this.op(t, o); if (this.dirty) this.count(); return r; }
  move(t, f, r, bits, mv, yaw = mv, pitch = 0) {
    f = clamp(Math.round(f * 100), -100, 100); r = clamp(Math.round(r * 100), -100, 100); const q = t.runs, l = q[q.length - 1];
    if (l && l[0] < 255 && l[1] === bits && l[2] === f && l[3] === r && l[4] === mv && l[5] === pitch && l[6] === yaw) l[0]++; else q.push([1, bits, f, r, mv, pitch, yaw]);
    this.step(t, f, r, bits, mv, yaw, pitch);
  }
  endTick() { this.tick++; for (const t of this.me.bodies.values()) while (t.tick < this.tick) this.move(t, 0, 0, this.alive(t) ? 0 : 128, yawQ(t.yaw), yawQ(t.yaw), pitchQ(t.pitch)); if (this.dirty) this.count(); }
  // How many ticks are due. After a hiccup the missing part is filled with standing still, which harms nobody but me
  due() {
    const want = Math.floor(this.clock) - this.tick; if (want <= 0) return 0;
    if (want > FREEZE) { this.flush(true); for (const t of this.me.bodies.values()) { const L = this.life(t); if (L && t.tick < L.cut) L.cut = t.tick; this.idle(t, want); } this.tick += want; this.from = this.me.kEnd = this.tick; this.count(); return 0; }
    if (want > 24) { for (let i = want - 8; i > 0; i--) this.endTick(); return 8; }
    return want;
  }
  idle(t, n) { for (; n > 0; n--) this.step(t, 0, 0, 128, 0, 0, 0); }

  // sign what my hands did since the last message and tell the others, with what I have had from each of them so far
  flush(force) {
    const len = this.tick - this.from, me = this.me; let any = len > 0; if (!any) for (const t of me.bodies.values()) if (t.ops.length) any = true;
    if (!any || (!force && len < (this.net.anyRelayed() ? 10 : this.hot ? 3 : 6))) return;
    const acks = {}, n = this.sent++, list = []; if (n % 2 === 0) for (const s of this.S.values()) if (s !== me && s.on) acks[short(s.id)] = [s.nx - 1, s.fps.get(s.nx - 1) || 0];
    for (const t of me.bodies.values()) { const b = []; for (const r of t.runs) { b.push(r[0], r[1] | (r[6] !== r[4] ? 16 : 0), r[2] + 128, r[3] + 128, r[4] >> 8, r[4] & 255, (r[5] + 32768) >> 8, (r[5] + 32768) & 255); if (r[6] !== r[4]) b.push(r[6] >> 8, r[6] & 255); } if (t.runs.some(r => r[1] < 128) || t.ops.length) list.push([t.id.slice(me.id.length + 1), btoa(String.fromCharCode(...b)), t.ops.map(([off, o]) => [off, ...o]), crc(t.ms.pos)]); t.runs = []; t.ops = []; }
    const d = [this.epoch, n, this.from, this.tick, acks, list], b = wrap(d); this.from = this.tick; this.hot = false; me.nx = n + 1; me.kEnd = this.tick; this.mine.push([n, d[2], d[3], this.clock]); if (this.mine.length > 400) this.mine.shift();
    this.job(this.net.sign(b).then(s => this.net.send('in', { b, s })));
  }

  // ---------------------------------------------------------------- somebody's message, directly or passed on
  async recv(x, b, s, v, via) {
    const at = this.clock, me = this.g.selfId; this.hear(); const slack = this.slack; if (x === me || typeof b !== 'string' || b.length > 60000 || this.g.kicked.has(x)) return; if (this.left.has(x)) { if (via !== x && at - this.left.get(x) < 1800) return; this.left.delete(x); }   // (the last words of somebody who has left)
    let d; try { d = unwrap(b); } catch { return; } const [, n, k0, k, acks, list] = d; if (!Array.isArray(d) || !Array.isArray(list) || !Number.isInteger(n) || !Number.isInteger(k0) || !Number.isInteger(k) || k < k0 || k - k0 > FREEZE + 240 || k0 < 0 || n < 0) return;
    const st = this.stream(x), had = st.P.get(n); if (n >= st.bad || (had && had.b === b) || (st.on && n < st.nx && !had)) return;
    if (!(await this.net.verify(x, b, s))) return this.no(this.body(via), 'forged message');
    const who = []; for (const y of Array.isArray(v) ? v.slice(0, 16) : []) if (y[0] !== x && y[0] !== me && !who.some(z => z[0] === y[0]) && await this.net.verify(y[0], 'got ' + s, y[1])) who.push(y);
    const p = { n, b, s, k0, k, acks: acks || {}, list, v: who, at }, have = st.P.get(n); if (have) { if (have.b !== b) this.twoFaced(st, p); return; }
    // late? Standing still at the start of a message is free: it is what a frozen computer says, and it gains nothing
    // (and so is the last twentieth of a second before that)
    let first = k; for (const [, mv, ops] of list) { let c = k0, f = k; const u = atob(String(mv)); for (let i = 0; i < u.length;) { const n = u.charCodeAt(i), bits = u.charCodeAt(i + 1); if (bits < 128 && (bits & 5 || u.charCodeAt(i + 2) !== 128 || u.charCodeAt(i + 3) !== 128)) f = Math.min(f, c); else if (n > 60 && c - k0 <= 8) f = k; c += n; i += bits & 16 ? 10 : 8; } first = Math.min(first, f); if (Array.isArray(ops)) for (const o of ops) if (o[1] !== 'S' && o[1] !== 'D' && o[1] !== 'V') first = Math.min(first, k0 + int(o[0])); }
    const lateBy = at - first - 6, old = this.stale(st, p) - 12, room = this.D1 + who.length * this.HOP, late = Math.max(lateBy, old);
    if (late > room + slack) { this.missed = at; return this.no(this.body(x), lateBy >= old ? 'message too late' : 'picture too old', [n, k0, k, Math.round(lateBy), Math.round(old), room, via === x ? 'direct' : via]); }
    st.P.set(n, p); if (late > room) { } else if (late > this.D1 - 30 || who.length) this.job(this.push(st, p)); else this.lazy.push([st, p, at + this.D1 - 36]);
    this.now = Math.max(this.clock, at); this.feed(st); this.now = null; if (this.dirty) this.count(); this.resolve(); this.home();
  }
  // Shooting at an old picture: how long ago did everybody else see the target move on from it? (Unless it was my own connection that was stuck.)
  stale(st, p) {
    let w = 0; for (const [, , ops] of p.list) if (Array.isArray(ops)) for (const o of ops) if ((o[1] === 'F' || o[1] === 'H') && Array.isArray(o[4])) for (const [id, , a] of o[4]) {
      const V = this.T.get(id); if (!V || V.st === st || V.st.bad < INF) continue; const i = this.at(V, a + 1); if (i < 0) continue;
      if (V.st === this.me) { const m = this.mine.find(m => m[1] <= a && m[2] > a); if (!m || !this.fine(m[0])) continue; } w = Math.max(w, p.k0 - V.H[i + 7]);
    } return w;
  }
  // did anybody have my message n in time?
  fine(n) { const m = this.mine.find(m => m[0] === n), h = this.heard.get(n); return h !== undefined && (!m || h - m[3] <= this.D1 + 12); }
  async push(st, p, to) { p.own = p.own || this.net.sign('got ' + p.s); const v = [...p.v, [this.g.selfId, await p.own]]; for (const z of to || this.peers) if (z !== st.id && !p.v.some(y => y[0] === z) && (p.n >= st.bad || to || this.ack(z, st.id)[0] < p.n)) { this.pushed++; this.net.send('fw', { x: st.id, b: p.b, s: p.s, v }, z); } }
  ack(z, x) { const s = this.S.get(z); return (s && s.acks[short(x)]) || [-1, 0]; }
  // has everybody got what I got? If not, pass it on; if somebody was told a different story, show them mine
  chase() {
    const c = this.clock, all = this.peers;
    this.lazy = this.lazy.filter(([st, p, due]) => { if (c < due) return true; const to = all.filter(z => { const a = this.ack(z, st.id)[0]; return z !== st.id && a >= 0 && a < p.n && a > p.n - 60; }); if (to.length) this.job(this.push(st, p, to)); return false; });
    for (const st of this.S.values()) if (st !== this.me && st.on && st.bad === INF) for (const z of all) if (z !== st.id) { const a = this.ack(z, st.id); if (a[0] >= 0 && a[0] < st.nx && st.fps.has(a[0]) && st.fps.get(a[0]) !== a[1] && c > (st.asked[z] || 0)) { st.asked[z] = c + 90; for (let i = Math.max(0, a[0] - 12); i <= a[0]; i++) { const p = st.P.get(i); if (p) this.job(this.push(st, p, [z])); } } }
  }
  // two different messages with the same number and the same signature: that is proof, whoever shows it. Out for this match
  twoFaced(st, p) {
    const n = p.n; if (n >= st.bad) return; st.bad = n; st.proof = [st.P.get(n), p]; const b = st.P.get(n - 1); st.dead = b ? b.k : 0; this.job(this.push(st, st.P.get(n))); this.job(this.push(st, p));
    for (const t of st.bodies.values()) for (const l of t.lives) if (l.from > st.dead) l.gone = true; else if (l.cut > st.dead) l.cut = st.dead;
    for (const s of this.done) if (this.without(s)) { this.E = this.E.filter(e => e.s !== s); this.settle(s); } this.count(); this.news.push(['caught', st.id]);
  }
  // hand the messages over in order. A missing one that nobody can bring any more ends that life at the last moment everybody knows
  feed(st) {
    for (;;) {
      if (st.nx >= st.bad) return; let p = st.P.get(st.nx);
      if (!st.on) { if (!p || st.nx) return; st.on = true; st.kEnd = p.k0; for (const t of st.bodies.values()) t.tick = p.k0; }
      if (!p) {
        let i = INF; for (const n of st.P.keys()) if (n > st.nx && n < i) i = n;
        if (i === INF) { if (this.clock - st.kEnd > FREEZE + this.final + 12) this.cut(st, st.nx); return; }
        p = st.P.get(i); if (this.clock - p.k0 <= this.final + 12 + this.slack) return; this.cut(st, st.nx, i); for (let j = st.nx; j < i; j++) st.fps.set(j, st.fps.get(j - 1) || 0); st.nx = i;
      }
      if (p.k0 < st.kEnd) { this.cut(st); st.fps.set(st.nx, 1); st.nx++; continue; }
      if (p.k0 > st.kEnd) { this.cut(st); for (const t of st.bodies.values()) { t.q.push([p.k0 - st.kEnd, 128, 0, 0, 0, 0, 0]); this.pump(t); } st.kEnd = p.k0; }
      const bots = this.hosts(st.id); if (bots) this.release(st); this.unpack(st, p, (e) => !e[0] || bots); if (!bots && (st.held.length || p.list.some(e => e[0]))) st.held.push(p);
      st.kEnd = p.k; st.acks = Object.keys(p.acks).length ? p.acks : st.acks; st.lag = Math.max(st.lag - 0.15, Math.min(90, p.at - p.k)); st.fps.set(st.nx, hash((st.fps.get(st.nx - 1) || 0) + p.b)); st.P.delete(st.nx - 400); st.fps.delete(st.nx - 400); st.nx++;
      const mine = p.acks[short(this.g.selfId)]; if (mine) for (; this.heardTo < mine[0] && this.heardTo < this.sent - 1;) { this.heard.set(++this.heardTo, p.at); this.heard.delete(this.heardTo - 500); }
      for (const t of st.bodies.values()) this.pump(t);
    }
  }
  unpack(st, p, mine) {
    const own = new Set(); for (const e of p.list) if (mine(e)) { const id = e[0] ? `${st.id}:${String(e[0]).slice(0, 12)}` : st.id, had = this.T.has(id), t = this.body(id); if (!had) t.tick = p.k0; if (!own.has(t)) { own.add(t); this.load(t, p, e); } }
    for (const t of st.bodies.values()) if (!own.has(t) && mine([t.bot ? 1 : ''])) t.q.push([p.k - p.k0, 128, 0, 0, 0, 0, 0]);
  }
  // The old host is gone and somebody else runs the match, but not everybody has noticed yet. What the new one's bots did
  // and what the new one announced is kept for a few seconds until I agree who it is (or thrown away)
  release(st) {
    if (!st.held.length && !st.said.length) return; const me = this.body(st.id), said = st.said, held = st.held; st.said = []; st.held = []; for (const [k, o, at] of said) this.hostSays(me, k, o, at);
    let k = held.length ? held[0].k0 : 0; for (const p of held) { if (p.k0 > k) for (const t of st.bodies.values()) if (t.bot) t.q.push([p.k0 - k, 128, 0, 0, 0, 0, 0]); k = p.k; this.unpack(st, p, (e) => !!e[0]); } for (const t of st.bodies.values()) if (t.bot) this.pump(t); this.dirty = true;
  }
  tidy(st) { const old = this.clock - 720; while (st.held.length && st.held[0].k < old) st.held.shift(); while (st.said.length && st.said[0][2] < old) { st.said.shift(); this.no(this.body(st.id), 'not the host'); } }
  // unpack: what each tick looked like, and what was done in between
  load(t, p, [, mv, ops, sum]) {
    const u = atob(String(mv)), len = p.k - p.k0, runs = []; let left = len; for (let i = 0; i + 7 < u.length && left > 0;) { const c = (j) => u.charCodeAt(i + j), n = Math.min(left, c(0)), bits = c(1), m = c(4) * 256 + c(5), x = !!(bits & 16) && i + 9 < u.length; runs.push([n, bits & ~16, c(2) - 128, c(3) - 128, m, c(6) * 256 + c(7) - 32768, x ? c(8) * 256 + c(9) : m]); left -= n; i += bits & 16 ? 10 : 8; } if (left > 0) runs.push([left, 128, 0, 0, 0, 0, 0]);
    let k = 0; const list = (Array.isArray(ops) ? ops.slice(0, 80) : []).filter(o => Array.isArray(o) && typeof o[1] === 'string');
    for (const r of runs) { let n = r[0]; while (n > 0) { while (list.length && list[0][0] <= k) t.q.push(list.shift().slice(1)); const m = list.length ? Math.min(n, Math.max(1, int(list[0][0]) - k)) : n; t.q.push([m, ...r.slice(1)]); n -= m; k += m; } } for (const o of list) t.q.push(o.slice(1)); t.q.push(['=', sum]);
  }
  pump(t) {
    const max = (this.now ?? this.clock) + AHEAD; let i = 0;
    for (; i < t.q.length; i++) { const o = t.q[i]; if (typeof o[0] !== 'number') { if (t.st.dead <= t.tick && t.st.bad < INF) continue; try { this.op(t, o); } catch (e) { this.foul(t, 'nonsense'); } continue; }
      while (o[0] > 0 && t.tick < max) { o[0]--; this.step(t, o[2], o[3], o[1], o[4], o[6], o[5]); } if (o[0] > 0) { this.no(t, 'clock too fast'); break; } }
    t.q.splice(0, i);
  }
  cut(st, n, to) { this.missed = this.clock; st.gap = st.kEnd; let hit = false; for (const t of st.bodies.values()) { this.pump(t); const L = this.life(t); if (L && L.cut > st.kEnd) { L.cut = st.kEnd; hit = true; } } if (hit) { this.dirty = true; this.cuts++; } if (hit || to) { st.told = { w: st.id, k: st.kEnd, n, to, e: this.epoch }; this.net.send('cut', st.told, st.id); } }

  // Somebody says that for them my life is over. That can be true: my connection hung and they never had one of my messages
  // in time (they say which one, `n`), or I missed something myself. It can also be a lie, or a computer that thinks its
  // hacked bullets killed me. So: if one of the others signed that they had that message in time, everybody had it. If the
  // others don't say the same, it isn't true. And where nobody else is there to ask, it may cost me a life now and then,
  // when nothing is going on, but never one after the other
  told(from, d) {
    const me = this.body(this.g.selfId), c = this.clock, all = this.peers; if (!d || d.w !== this.g.selfId || d.e !== this.epoch || !all.includes(from)) return;
    const mine = (Number.isInteger(d.n) ? [...this.me.bodies.values()] : [me]).map(t => this.life(t)).filter(l => l && d.k >= l.from && !(l.death && l.death.tick <= d.k)), L = this.life(me); if (!mine.length) return;   // (a missing message ends the lives of my bots too)
    const n = Number.isInteger(d.n) ? d.n : null, m = n === null ? null : this.mine.find(m => m[0] === n); let q = this.claims.get(from); if (!q || c - q.last > 300 || q.k !== d.k) { if (c - d.k > this.final + 600 || (n !== null && (!m || Math.abs(m[1] - d.k) > 24))) { this.lies++; return; } this.claims.set(from, q = { first: c, k: d.k }); } q.last = c;
    const others = all.filter(z => { const y = this.claims.get(z); return !y || c - y.last > 300; }).length, alone = all.length < 2, own = c - this.missed < 1800; let ok = false;
    if (!alone && !others) ok = true; else if (n !== null && !this.fine(n)) ok = !alone || this.spare(me, L, false); else if (alone && c - q.first > 400 && this.spare(me, L, !own)) { if (own) ok = true; else { for (const l of mine) this.act(l.t, ['D']); return; } }
    if (!ok) { this.lies++; return; }
    const k = alone || others ? d.k : Math.max(...all.map(z => this.claims.get(z).k)); for (const l of mine) { l.cut = Math.min(l.cut, Math.max(l.from, int(k))); if (alone) l.given = true; } if (n !== null) this.voids.set(n, Math.min(d.to ?? INF, this.sent)); this.count();
  }
  // how often I give in without being sure: twice at once, then every 40 s, or whenever I haven't been fighting for a while
  spare(t, L, calmOnly) {
    const c = this.clock, calm = !L || !!L.death || c - Math.max(L.hurt, t.lastShot) > 480, b = this.budget || (this.budget = { n: 2, at: c, last: -9999 }); b.n = Math.min(2, b.n + (c - b.at) / 4800); b.at = c;
    if (calmOnly ? !calm || b.n < 1 : b.n < 1 && !(calm && c - b.last > 1200)) return false; b.n = Math.max(0, b.n - 1); b.last = c; return true;
  }
  isVoid(n) { if (n < 0) return false; for (const [a, b] of this.voids) if (n >= a && n < b) return true; return false; }

  // ---------------------------------------------------------------- one tick of somebody's life
  step(t, f, r, bits, mv, yaw, pitch) {
    const L = this.life(t), time = ++t.tick * DT, s = t.ms;
    if (L && bits < 128) {
      const W = this.W(t), held = !!(bits & 4) && time >= t.reloadUntil && !W.melee, to = held ? 1 : 0;
      t.ads += (to - t.ads) * Math.min(1, DT * (W.scope ? 11 : 14) * (W.adsK || 1)); if (Math.abs(t.ads - to) < 0.01) t.ads = to;
      if ((f || r || bits & 1) && !L.afk && this.win.length && this.held(t.tick, L.team, 'm')) this.early(t, L);
      INP.fwd = f / 100; INP.right = r / 100; INP.jump = !!(bits & 1); INP.crouch = !!(bits & 2); INP.ads = t.ads > 0.5; INP.noWall = !!(bits & 8) && t.bot; INP.yaw = mv / YQ;
      INP.speedMul = (t.weapon === 'knife' ? this.blade(t).speedMul || 1 : W.speedMul || 1) * t.pace; this.see(t); stepMovement(s, INP, DT, this.g.world); t.yaw = yaw / YQ; t.pitch = pitch / PQ; if (hypot(s.vel[0], s.vel[1], s.vel[2]) > 0.25) t.still = t.tick;
      if (s.pos[1] < this.g.map.bounds.minY && L.fall === INF) { L.fall = t.tick; this.dirty = true; }
    }
    // reloading, cooling down
    if (t.bot) t.bloom = Math.max(0, t.bloom - DT * 0.1); else if (t.bloom && (!this.W(t).auto || t.tick - t.lastShot > 24)) t.bloom = Math.max(0, t.bloom - DT * 0.12);
    if (t.reloadUntil) { const w = t.weapon, W = this.W(t); if (t.reloadW === w) { if (W.shells) t.mag[w] = Math.max(t.mag[w], Math.min(W.mag, t.reloadBase + Math.max(0, Math.floor((time - t.reloadStart - W.reloadStart) / W.reload) + 1))); if (time >= t.reloadUntil) t.mag[w] = W.mag; } if (time >= t.reloadUntil) t.reloadUntil = 0; }
    if (t.blinkCd > 0 && !t.disc) t.blinkCd = Math.max(0, t.blinkCd - DT);
    if (t.air.length) { this.see(t); for (const p of t.air) this.fly(t, p); t.air = t.air.filter(p => !p.done); }
    const h = (t.tick % HIST) * COL, H = t.H; H[h] = t.tick; H[h + 1] = s.pos[0]; H[h + 2] = s.pos[1]; H[h + 3] = s.pos[2]; H[h + 4] = t.yaw; H[h + 5] = t.pitch; H[h + 6] = (s.crouching ? 1 : 0) | (s.onGround ? 2 : 0) | (s.sliding ? 4 : 0); H[h + 7] = this.now ?? this.clock; H[h + 8] = s.vel[0]; H[h + 9] = s.vel[1]; H[h + 10] = s.vel[2]; H[h + 11] = t.ads;
    if (t.st === this.me) this.home();
  }
  // grenades and blink discs keep going, whatever happens to whoever threw them
  fly(t, p) {
    if (t.tick >= p.end || (p.kind === 'smoke' && t.tick - p.born > 60 && hypot(p.vel[0], p.vel[1], p.vel[2]) < 1.3)) { p.done = true; if (p.kind) this.news.push(['pop', t.id, { no: p.no, kind: p.kind, pos: [...p.pos], born: p.born }]); else if (p.nade) this.blast({ by: t.id, no: p.no, w: 'grenade', pos: p.pos, T: t.tick, born: p.born, SL: p.SL, pv: t.pv, pn: p.pn }); else { if (t.disc === p) t.disc = null; t.blinkCd = BLINK.cooldown * 0.5; } return; }
    if (p.stuck) return; const h = 0.1, v = p.vel, mn = [p.pos[0] - h, p.pos[1] - h, p.pos[2] - h], mx = [p.pos[0] + h, p.pos[1] + h, p.pos[2] + h]; v[1] -= (p.nade ? GRENADE.gravity : BLINK.gravity) * DT;
    for (const a of [0, 1, 2]) if (this.g.world.sweepAxis(mn, mx, a, v[a] * DT).hit) { if (!p.nade) { p.stuck = true; p.normal = [0, 0, 0]; p.normal[a] = v[a] > 0 ? -1 : 1; break; } v[a] *= -GRENADE.restitution; if (a === 1) { v[0] *= 0.75; v[2] *= 0.75; } }
    p.pos = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2]; if (p.pos[1] < -20) { p.done = true; if (t.disc === p) t.disc = null; }
  }

  // ---------------------------------------------------------------- what somebody does. Not allowed: it simply doesn't happen
  op(t, o) {
    const k = o[0], L = this.life(t), time = t.tick * DT, g = this.g, host = !t.bot && this.hosts(t.id);
    if (k === '=') { if (L && o[1] !== crc(t.ms.pos)) { this.desync++; t.off = (t.off || 0) + 1; } return; }
    if (k === 'V') { t.pv = String(o[1]).slice(0, 80); if (t.st !== this.me) { const s = t.pv, at = t.tick; this.check(t, () => this.pieces.some(p => p.s === s && at < (p.end ?? INF) + 360) || null, 'walls that are not there'); } return; }
    if (k === 'S') return this.spawn(t, o, L);
    if (k === 'Q' || k === 'P' || k === 'C') { if (host) this.hostSays(t, k, o); else if (!t.bot) t.st.said.push([k, o, t.tick]); return; }
    if (!L) return; if (k === 'D') { if (t.tick < L.quit) { L.quit = t.tick; this.dirty = true; } return; }
    if (k === 'U') { t.pace = L.pace * clamp(num(o[1]), 0.5, 1); return; }   // carrying something heavy: slower than usual, never faster
    if (k === 'L') { const [, a, b, w, n, arm, full] = o, bag = readBag(n, g.plant), up = BAG.some(([has], i) => bag[i] > t[has]) || arm > t.armSaid; if (![a, b].every(q => !q || WEAPONS[q]) || !(w === 'knife' || w === a || w === b)) return this.no(t, 'locked weapon'); const x = [a || null, b || null, bag, num(arm)], now = g.refGuns(t, L, x, false, up); if (now === false) return this.no(t, 'locked weapon'); const A = { at: t.tick, end: INF, shots: 0 }; if (t.armed) t.armed.end = t.tick; t.armed = A; if (now === null) this.check(t, () => g.refGuns(t, L, x, false, up) || (g.plant && this.life(t) !== L) || (!A.shots && Math.min(A.end, L.quit) < A.at + 240) || null, 'locked weapon');   // (a kill that turned out not to count: they put it away again at once)
      for (const q of [a, b]) if (q && (!t.own.includes(q) || !L.fixed)) t.mag[q] = Math.min(this.W(t, q).mag, Number.isFinite(full) ? Math.max(0, int(full)) : INF); t.own = [a || null, b || null]; L.guns.push([t.tick, ...t.own]); if (L.guns.length > 40) L.guns.splice(1, 1); t.reloadUntil = 0; if (t.weapon !== w) { t.weapon = w; t.nextShot = Math.max(t.nextShot, time + 0.22); t.bloom = 0; t.burstN = 0; } if (L.fixed) { BAG.forEach(([has], i) => { t[has] = bag[i]; }); if (arm > t.armSaid) { t.armSaid = clamp(num(arm), 0, 100); L.b.arm = L.arm = Math.max(L.b.arm, t.armSaid); } } return; }
    if (k === 'W') { const w = o[1]; if (w !== 'knife' && !t.own.includes(w)) return this.no(t, 'locked weapon'); if (time < t.reloadUntil) t.reloadUntil = 0; t.weapon = w; t.nextShot = Math.max(t.nextShot, time + 0.22); t.bloom = 0; t.burstN = 0; return; }
    if (k === 'Z') { const w = o[1]; if (!g.plant || !Object.keys(PLANT.silencers).includes(w) || w !== t.weapon || time < t.reloadUntil - SLACK || t.tick - t.lastShot < PLANT.silencerTime * 72 - 12) return this.no(t, 'silencer without the time it takes'); t.sil = { ...t.sil, [w]: !!o[2] }; t.ws = {}; this.seen(t, 'sil', { w, on: !!o[2] }); return true; }
    if (k === 'R') { const W = this.W(t); if (W.melee || t.mag[t.weapon] >= W.mag || time < t.reloadUntil) return; t.burstN = 0; t.reloadStart = time; t.reloadBase = t.mag[t.weapon]; t.reloadUntil = time + (W.shells ? W.reloadStart + (W.mag - t.mag[t.weapon]) * W.reload + W.reloadEnd : W.reload); t.reloadW = t.weapon; return; }
    if (k === 'K') { const v = [num(o[1]), num(o[2]), num(o[3])], key = `${o[4]} ${o[5]}`; if (hypot(...v) > 16) return this.no(t, 'pushed by nobody'); for (const i of [0, 1, 2]) t.ms.vel[i] += v[i]; t.ms.onGround = false; if (t.st !== this.me) this.check(t, () => { const b = this.booms.get(key), T = this.T.get(o[4]); if (!T || T.st.bad < INF) return true; if (!b) return Math.abs(t.tick - T.st.gap) < 900 || null; const w = b.push.get(t.id); return b.seen.has(t.id) ? !!w && [0, 1, 2].every(i => w[i] === v[i]) && !(b.used || (b.used = new Set())).has(t.id) && !!b.used.add(t.id) : null; }, 'pushed by nobody'); return; }
    if (L.afk) return this.no(t, 'in the AFK box'); if (L.quit < INF) return;
    if (k === 'F') return this.fire(t, o, L, time);
    if (k === 'H') return this.swing(t, o, L, time);
    const yaw = num(o[1]) / YQ, pitch = clamp(num(o[2]) / PQ, -1.7, 1.7), cp = cos(pitch), d = [-sin(yaw) * cp, sin(pitch), -cos(yaw) * cp], s = t.ms, eye = this.eye(t);
    if (k === 'G') {   // throw a grenade
      const [has, kind, fuse] = BAG[int(o[3])] || BAG[0]; if (t[has] <= 0) return this.no(t, 'no grenades left'); t[has]--; t.threw.push([t.tick, int(o[3])]); if (t.threw.length > 6) t.threw.shift(); const v = s.vel, no = this.number(t);
      const p = { nade: true, kind: kind === 'nade' ? null : kind, no, pn: t.st === this.me ? this.sent : -1, born: t.tick, SL: L, end: t.tick + Math.round(fuse * 120), pos: [eye[0] + d[0] * 0.5, eye[1] + d[1] * 0.5 - 0.1, eye[2] + d[2] * 0.5], vel: [d[0] * GRENADE.throwSpeed + v[0] * 0.4, d[1] * GRENADE.throwSpeed + GRENADE.upBoost + Math.max(0, v[1]) * 0.3, d[2] * GRENADE.throwSpeed + v[2] * 0.4] }; t.air.push(p); this.seen(t, 'nade', { no, kind, pos: [...p.pos], vel: [...p.vel], T: t.tick }); return p; }
    if (k === 'B') { if (t.disc || t.blinkCd > 0) return this.no(t, 'blink not ready'); if (t.blinks <= 0) return this.no(t, 'no blink left'); t.blinks--; if (this.held(t.tick, L.team, 'm')) this.early(t, L);
      const p = { no: this.number(t), end: t.tick + Math.round(BLINK.life * 120), pos: [eye[0] + d[0] * 0.4, eye[1] + d[1] * 0.4 - 0.1, eye[2] + d[2] * 0.4], vel: d.map(x => x * BLINK.throwSpeed) }; t.air.push(p); t.disc = p; this.seen(t, 'disc', { no: p.no, pos: [...p.pos], vel: [...p.vel], T: t.tick }); return p; }
    if (k === 'T') { const p = t.disc; if (!p) return this.no(t, 'blink not ready'); const q = [p.pos[0], p.pos[1] - 0.9, p.pos[2]]; if (p.normal) { q[0] += p.normal[0] * 0.45; q[2] += p.normal[2] * 0.45; } p.done = true; t.disc = null; t.blinkCd = BLINK.cooldown; this.see(t); const to = findFreeSpot(g.world, q, s.height); if (t.st === this.me) this.home(); if (!to) { t.blinks++; return { from: null }; } const from = [...s.pos]; s.pos[0] = to[0]; s.pos[1] = to[1]; s.pos[2] = to[2]; s.vel[1] = Math.max(s.vel[1], 1.5); s.onGround = false; this.seen(t, 'blink', { from, to: [...to] }); return { from, to }; }
    if (k === 'X') {   // the charge: planted (1) or defused (2; 3 with a kit), after standing still for as long as that takes
      const kind = int(o[1]), site = g.plant && g.plant.refDeed(kind, s.pos, t.tick - t.still - (t.tick - t.lastShot < 60 ? 1e9 : 0), s.onGround); if (!site) return this.no(t, 'did not plant or defuse');
      const x = { id: t.id, kind, site, pos: [...s.pos], tick: t.tick, team: L.team, L }; this.deeds.push(x); if (this.deeds.length > 60) this.deeds.shift(); if (kind === 3) this.check(t, () => g.plant && g.plant.refKit(t.id), 'defuse kit without buying one'); this.news.push(['deed', t.id, x]); return x; }
    if (k === 'J' && t.bot) { const q = [num(o[1]), num(o[2]), num(o[3])], N = g.map.nav; if (!N || !N.nodes.some(n => hypot(n.p[0] - q[0], n.p[1] - q[1], n.p[2] - q[2]) < 0.3) || hypot(q[0] - s.pos[0], q[2] - s.pos[2]) > 30 || this.bare(() => g.world.overlaps([q[0] - 0.3, q[1] + 0.3, q[2] - 0.3], [q[0] + 0.3, q[1] + 1.4, q[2] + 0.3]))) return this.no(t, 'jumped'); s.pos[0] = q[0]; s.pos[1] = q[1]; s.pos[2] = q[2]; s.vel[0] = s.vel[1] = s.vel[2] = 0; }   // a bot that got stuck is put back on its path
  }
  // the news that the countdown is over may still be on its way, so this waits before it says anything
  early(t, L) { if (L.early) return; const k = L.early = t.tick, team = L.team; this.check(t, () => { if (this.held(k, team, 'm')) return null; L.early = 0; return true; }, 'moving before the start'); }
  number(t) { const n = t.lastNo === t.tick ? ++t.inTick : (t.inTick = 0); t.lastNo = t.tick; return t.tick * 16 + Math.min(15, n); }
  eye(t) { const p = t.ms.pos; return [p[0], p[1] + (t.ms.crouching ? PLAYER.crouchEye : PLAYER.eye), p[2]]; }
  seen(t, kind, x) { if (t.st === this.me) this.news.push([kind, t.id, x]); else t.fx.push([t.tick, kind, x]); }   // for the screen: other people's things show up when their picture gets there
  check(t, ask, why, more = 90) { this.checks.push({ t, L: this.life(t), tick: t.tick, end: this.ear + this.final + more, ask, why }); }

  known(t, L) { return t.st !== this.me || t.bot || !!L; }
  spawn(t, o, L) {
    const [, x, y, z, fl, team, lvl, a, b, n, arm, kit, sil] = o, g = this.g, q = { pos: [num(x), num(y), num(z)], afk: !!(fl & 1), zombie: !!(fl & 2), team: team || null, lvl: clamp(int(lvl), 0, 9), guns: [a || null, b || null], bag: readBag(n, g.plant), arm: clamp(num(arm), 0, 100) };
    if (t.sure) { const bad = g.refMaySpawn(t, L, q); if (bad) { if (t.st !== this.me) return this.no(t, bad); console.warn('[ref] my own game broke a rule:', bad, t.id); } } t.sure = true;
    if (kit && !t.bot) { const k = readKit(kit); t.att = k.a; t.melee = k.m; t.ws = {}; }
    if (g.plant) { t.sil = Object.fromEntries(Object.keys(PLANT.silencers).map((w, i) => [w, !!(int(sil) >> i & 1)])); t.ws = {}; }
    if (L) L.left = BAG.map(([has]) => t[has]); if (L && !L.death) { L.next = L.quit === INF; L.quit = Math.min(L.quit, t.tick); L.quiet = true; } if (t.armed) t.armed.end = t.tick; t.armed = null;
    const fixed = g.refFixed(q); for (const w of GUNS) t.mag[w] = this.W(t, w).mag; const ms = t.ms, A = g.refStats(q); for (const w in ms) delete ms[w]; Object.assign(ms, makeMoveState(q.pos));
    Object.assign(t, { own: q.guns, weapon: q.guns[0] || q.guns[1] || 'knife', nextShot: 0, nextMelee: 0, lastShot: t.tick - 99, burstN: 0, reloadUntil: 0, bloom: 0, ads: 0, nades: q.bag[0], smokes: q.bag[1], flashes: q.bag[2], armSaid: q.arm, blinks: g.plant ? PLANT.blinks : 1e6, blinkCd: 0, disc: null, pace: A.speed, still: t.tick }); for (const p of t.air) if (!p.nade) p.done = true;
    const N = { t, from: t.tick, prot: q.afk ? INF : g.plant ? 0 : t.tick + Math.round(PLAYER.spawnProtect * 120), team: q.team, afk: q.afk, zombie: q.zombie, lvl: q.lvl, max: A.max, hp: A.max, fixed, pace: A.speed, rd: PLAYER.regenDelay * A.delay, rr: g.plant ? 0 : PLAYER.regenRate * A.rate, b: { hp: A.max, last: t.tick, hurt: -1e9, arm: q.arm, death: null }, last: t.tick, hurt: -1e9, arm: q.arm, fall: INF, cut: INF, quit: INF, death: null, n: t.st === this.me ? this.sent : -1, shot: false, guns: [[t.tick, ...q.guns]], left: null };
    t.lives.push(N); if (t.lives.length > 5) t.lives.shift(); this.dirty = true; if (this.known(t, L)) for (const c of g.refLater(t, L, q)) this.check(t, ...c); this.news.push(['spawn', t.id, N]); return N;
  }

  // ---------------------------------------------------------------- shots
  fire(t, o, L, time) {
    const w = t.weapon, W = this.W(t), me = t.st === this.me; t.shots++; if (t.armed) t.armed.shots++; if (W.melee) return; if (!(t.mag[w] > 0)) return this.no(t, 'no ammo'); if (time < t.nextShot - SLACK) return this.no(t, 'shooting too fast');
    if (time < t.reloadUntil) { if (!W.shells || t.reloadW !== w) { if (time < t.reloadUntil - SLACK) return this.no(t, 'shooting while reloading'); } t.reloadUntil = 0; }
    const no = this.number(t), rnd = mk(hash(this.epoch + t.id + no)), yaw = num(o[1]) / YQ, pitch = num(o[2]) / PQ, v = t.ms.vel, sp = hypot(v[0], v[2]), eye = this.eye(t), a = t.bot ? clamp(num(o[4]), 0, 1) : WEAPONS[w].scope ? (t.ads > 0.92 ? 1 : t.ads * 0.25) : t.ads;
    let s = W.spreadHip + (W.spreadAds - W.spreadHip) * a + t.bloom; if (!t.ms.onGround) s += W.airSpread * (1 - a * 0.5); else if (sp > 1) s += W.moveSpread * Math.min(1, sp / 7) * (1 - a * 0.6);
    const cp = cos(pitch), d0 = [-sin(yaw) * cp, sin(pitch), -cos(yaw) * cp], n = W.pellets || 1, rays = []; this.see(t);
    // Bodies on the ground stop bullets. Where exactly one lies differs a little from screen to screen, so the shooter says how
    // far each bullet got (o[5], in cm). That can only make a shot shorter: lying about it gives nobody a hit they didn't have
    const said = !me && this.g.plant && Array.isArray(o[5]) ? o[5] : null, stops = [];
    for (let i = 0; i < n; i++) {
      const d = this.jitter(d0, n > 1 ? s + W.pelletCone : s, rnd); let r = this.trace(eye, d, W, w), cm = said ? int(said[i]) : 0;
      if (me && this.g.plant) { const b = this.g.plant.bodies.ray(eye, d, r.best); cm = b ? Math.max(1, Math.round(b.t * 100)) : 0; } if (cm > 0 && cm < r.best * 100) { r = this.trace(eye, d, W, w, cm / 100); r.stop = cm / 100; } stops.push(r.stop ? cm : 0); rays.push(r);
    } if (me) { if (stops.some(Boolean)) o[5] = stops; this.home(); }
    t.mag[w]--; t.nextShot = Math.max(t.nextShot + W.interval, time + W.interval * 0.5); if (t.nextShot < time) t.nextShot = time + W.interval; if (W.burst) { t.burstN++; if (t.burstN >= W.burst || t.mag[w] <= 0) { t.burstN = 0; t.nextShot = time + W.interval + W.burstDelay; } }
    t.bloom = Math.min(W.bloomMax, t.bloom + W.bloomPerShot); t.lastShot = t.tick; L.prot = Math.min(L.prot, t.tick); L.shot = true;
    const shot = { by: t.id, no, w, W, eye, rays, view: this.views(t, o[3]), T: t.tick, born: t.tick, SL: L, pn: me ? this.sent : -1, at: this.ear, touch: new Set() };
    for (const r of rays) for (const p of r.pieces) this.g.brk.refHit(p, W.damage, t.id);
    this.wait.push(shot); this.resolve(); if (me) { o[3] = o[3].filter(x => shot.touch.has(x[0])); shot.view = shot.view.filter(x => shot.touch.has(x[0])); }   // only what the shot went near has to be told
    this.seen(t, 'shot', shot); return shot;
  }
  // who the shooter saw, at which moment of theirs (k), knowing them up to when (a)
  views(t, list) { return (Array.isArray(list) ? list.slice(0, 40) : []).filter(v => Array.isArray(v) && typeof v[0] === 'string' && v[0] !== t.id && Number.isInteger(v[1]) && Number.isInteger(v[2]) && (!(v[1] > v[2] || v[1] < v[2] - this.look || t.tick - v[2] > this.final + AHEAD || v[2] - t.tick > AHEAD) || this.no(t, 'picture too old'))); }
  // a bullet through the world: thin sheets let it through with less punch, anything else stops it
  trace(eye, d, W, w, max = 250) {
    const keep = W.pierce ? 1 : W.pellets ? 0.35 : (W.scope || W.heavy) ? 0.75 : w === 'pistol' ? 0.45 : 0.55, lay = [], pieces = []; let from = eye, gone = 0, best = max;
    for (let q = 0; q < 3; q++) {
      const h = this.g.world.raycast(from[0], from[1], from[2], d[0], d[1], d[2], max - gone); if (!h) break; const tin = gone + h.t, b = h.box; if (b.brk) pieces.push(b.brk);
      if (q < 2 && THIN[b.mat]) { const e = [eye[0] + d[0] * tin, eye[1] + d[1] * tin, eye[2] + d[2] * tin]; let ex = INF; for (let i = 0; i < 3; i++) if (Math.abs(d[i]) > 1e-6) ex = Math.min(ex, ((d[i] > 0 ? b.max[i] : b.min[i]) - e[i]) / d[i]); lay.push([tin, b.mat === 'bglass' ? 0.95 : keep]); gone = tin + Math.max(0, Math.min(ex, 1.5)) + 0.02; from = [eye[0] + d[0] * gone, eye[1] + d[1] * gone, eye[2] + d[2] * gone]; continue; }
      best = tin; break;
    } return { d, best, lay, pieces };
  }
  jitter(d, r, rnd) {
    const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * r, up = Math.abs(d[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0]; let x = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]]; const l = hypot(x[0], x[1], x[2]); x = [x[0] / l, x[1] / l, x[2] / l];
    const y = [x[1] * d[2] - x[2] * d[1], x[2] * d[0] - x[0] * d[2], x[0] * d[1] - x[1] * d[0]], c = cos(a) * rr, s = sin(a) * rr, o = [d[0] + x[0] * c + y[0] * s, d[1] + x[1] * c + y[1] * s, d[2] + x[2] * c + y[2] * s], q = hypot(o[0], o[1], o[2]); return [o[0] / q, o[1] / q, o[2] / q];
  }
  swing(t, o, L, time) {
    if (time < t.nextMelee - SLACK) return this.no(t, 'swinging too fast');
    const M = this.blade(t), quick = t.weapon !== 'knife', me = t.st === this.me, yaw = num(o[1]) / YQ, pitch = num(o[2]) / PQ, cp = cos(pitch), d = [-sin(yaw) * cp, sin(pitch), -cos(yaw) * cp], eye = this.eye(t), range = M.range + (quick ? this.W(t).reach || 0 : 0);
    t.nextMelee = Math.max(t.nextMelee, time) + M.cooldown; t.nextShot = Math.max(t.nextShot, time + (quick ? 0.32 : 0)); t.reloadUntil = 0; L.prot = Math.min(L.prot, t.tick); L.shot = true;
    const s = { swing: true, by: t.id, no: this.number(t), w: 'knife', M, eye, d, range, n: L.zombie ? 60 : M.damage, view: this.views(t, o[3]), T: t.tick, born: t.tick, SL: L, pn: me ? this.sent : -1, at: this.ear, pv: t.pv, touch: new Set() };
    this.wait.push(s); this.resolve(); if (me) { const hit = [...s.touch][0]; o[3] = o[3].filter(x => x[0] === hit); s.view = s.view.filter(x => x[0] === hit); }
    if (!s.view.length) { this.see(t); const h = this.g.world.raycast(eye[0], eye[1], eye[2], d[0], d[1], d[2], range + 0.5); if (h && h.box.brk) this.g.brk.refHit(h.box.brk, 60, t.id); s.wall = h; if (me) this.home(); }
    this.seen(t, 'swing', s); return s;
  }
  blast(b) { Object.assign(b, { boom: true, seen: new Set(), push: new Map(), at: this.ear, pn: b.pn ?? -1 }); this.booms.set(`${b.by} ${b.no}`, b); this.wait.push(b); this.world(b.pv); if (b.w === 'charge') this.g.brk.refBlast(b.pos, null, PLANT.blastRadius, 1500); else this.g.brk.refBlast(b.pos, b.by); this.home(); this.news.push(['boom', b.by, b]); }

  // A shot is settled once this computer has everybody's movement up to the moment the shooter was looking at. An
  // explosion is settled for each player where they really were when it went off
  resolve() {
    if (this.settling) return; this.settling = true; const c = this.ear, later = [];
    for (const s of this.wait) {
      if (s.boom) { for (const x of this.T.values()) if (!s.seen.has(x.id) && x.tick >= s.T) { s.seen.add(x.id); this.scorch(s, x); } if (c - s.at < this.final + 420) later.push(s); continue; }
      this.without(s); if (s.view.some(([id, k, a]) => { const x = this.T.get(id); return x && x.tick < Math.max(k, a); }) && c - s.at < this.final + 60) { later.push(s); continue; } this.settle(s); this.done.push(s);
    }
    this.wait = later; while (this.done.length > 200) this.done.shift(); this.settling = false; if (this.dirty) this.count();
  }
  without(s) { if (!s.view) return false; const n = s.view.length; s.view = s.view.filter(([id, k]) => { const x = this.T.get(id); return x && k <= x.st.dead; }); return s.view.length < n; }
  settle(s) {
    const who = [], hits = new Map(), S = s.SL; for (const [id, k] of s.view) { const x = this.T.get(id), i = this.at(x, k); if (i < 0) continue; const L = this.lifeAt(x, k); if (!L || k <= L.prot || L.afk || this.mates(S.team, L.team)) continue; who.push([x, i, L, k]); }
    if (s.swing) {   // the nearest one in reach, in front, with nothing in between
      let best = null, bd = INF; this.world(s.pv); for (const x of who) { const H = x[0].H, i = x[1], h = H[i + 6] & 1 ? PLAYER.crouchHeight : PLAYER.height, e = s.eye, cy = Math.max(H[i + 2] + 0.2, Math.min(H[i + 2] + h - 0.1, e[1])), v = [H[i + 1] - e[0], cy - e[1], H[i + 3] - e[2]], dist = hypot(v[0], v[1], v[2]); if (dist > s.range + PLAYER.radius) continue; const cs = dist > 0.01 ? (v[0] * s.d[0] + v[1] * s.d[1] + v[2] * s.d[2]) / dist : 1; if (acos(clamp(cs, -1, 1)) > s.M.cone && dist > 0.9) continue; if (!this.g.world.lineOfSight(e, [H[i + 1], cy, H[i + 3]])) continue; if (dist < bd) { bd = dist; best = x; } }
      this.home(); if (best) { s.touch.add(best[0].id); this.add(s, best, s.n, false); } return;
    }
    const W = s.W, e = s.eye, r = PLAYER.radius;
    for (const y of s.rays) {
      const d = y.d; let best = y.best, tg = null, head = false;
      for (const x of who) { const H = x[0].H, i = x[1], h = H[i + 6] & 1 ? PLAYER.crouchHeight : PLAYER.height, X = H[i + 1], Y = H[i + 2], Z = H[i + 3], a = rayBox(e[0], e[1], e[2], d[0], d[1], d[2], [X - 0.24, Y + h - 0.46, Z - 0.24], [X + 0.24, Y + h + 0.02, Z + 0.24]), b = rayBox(e[0], e[1], e[2], d[0], d[1], d[2], [X - r, Y, Z - r], [X + r, Y + h - 0.46, Z + r]); if ((a && a.t < y.best) || (b && b.t < y.best)) s.touch.add(x[0].id); if (a && a.t < best) { best = a.t; tg = x; head = true; } if (b && b.t < best) { best = b.t; tg = x; head = false; } }
      if (!tg) continue; let n = W.damage; for (const l of y.lay) if (l[0] < best) n *= l[1]; if (best > W.falloffStart) n = Math.max(W.minDamage, W.damage - (W.damage - W.minDamage) * Math.min(1, (best - W.falloffStart) / (W.falloffEnd - W.falloffStart))); if (head) n *= W.headMul;
      const o = hits.get(tg) || { n: 0, head: false, wall: false, point: [e[0] + d[0] * best, e[1] + d[1] * best, e[2] + d[2] * best] }; o.n += n; o.head = o.head || head; if (y.lay.some(l => l[0] < best)) o.wall = true; hits.set(tg, o);
    }
    for (const [x, o] of hits) this.add(s, x, Math.round(o.n), o.head, o);
  }
  scorch(b, x) {
    const i = this.at(x, b.T), L = i >= 0 && this.lifeAt(x, b.T); if (!L || L.afk) return; const self = x.id === b.by, H = x.H, P = b.pos; if (!self && (b.T <= L.prot || (b.SL && this.mates(b.SL.team, L.team)))) return;
    const X = H[i + 1], Y = H[i + 2], Z = H[i + 3], dx = X - P[0], dy = Y + 0.9 - P[1], dz = Z - P[2], d = hypot(dx, dy, dz);
    if (b.w === 'charge') { const d = hypot(X - P[0], Y + 1 - P[1], Z - P[2]); if (d < PLANT.blastRadius) this.add(b, [x, i, L, b.T], d < PLANT.blastKill ? 999 : Math.round(150 * (1 - (d - PLANT.blastKill) / (PLANT.blastRadius - PLANT.blastKill)) + 10), false); return; }
    if (d > GRENADE.radius) return; this.world(b.pv); const src = [P[0], P[1] + 0.2, P[2]], vis = [0.3, 0.9, 1.6].some(h => this.g.world.lineOfSight(src, [X, Y + h, Z])); this.home(); if (!vis && d > 3) return;
    const k = 1 - d / GRENADE.radius, l = hypot(dx, dy + 0.6, dz) || 1, push = 14 * k, v = [dx / l * push, (dy + 0.6) / l * push, dz / l * push].map(q => Math.round(q * 1000) / 1000); b.push.set(x.id, v); if (x.st === this.me) this.news.push(['knock', x.id, v, b.by, b.no]);
    this.add(b, [x, i, L, b.T], Math.round(GRENADE.maxDamage * (GRENADE.minFrac + (1 - GRENADE.minFrac) * k) * (vis ? 1 : 0.55) * (self ? GRENADE.selfDamageMul : 1)), false);
  }

  // ---------------------------------------------------------------- health, deaths
  // Health is a sum everybody can do: what you spawned with, minus the hits, plus healing. Hits are taken in the order they
  // were fired, never in the order they arrived, so two people who shoot each other get the same answer everywhere
  add(s, [x, , L, k], n, head, o) {
    const e = { s, L, x, k, T: s.T, born: s.born, by: s.by, no: s.no, n, w: s.w, head, SL: s.SL, pn: s.pn, wall: !!(o && o.wall), point: o && o.point }, E = this.E; let i = E.length;
    while (i > 0 && (E[i - 1].T - e.T || (E[i - 1].by < e.by ? -1 : E[i - 1].by > e.by ? 1 : E[i - 1].no - e.no || (E[i - 1].x.id < x.id ? -1 : 1))) > 0) i--; E.splice(i, 0, e); this.dirty = true;
  }
  count() {
    this.dirty = false; const all = [], old = this.clock - this.final - 240; let n = 0;
    for (const t of this.T.values()) for (const l of t.lives) { const b = l.b; l.was = l.death; l.hp = b.hp; l.last = b.last; l.hurt = b.hurt; l.arm = b.arm; l.death = b.death; l.hitBy = b.hitBy; l.stop = Math.min(l.quit, l.fall, l.cut); if (l.n >= 0 && this.isVoid(l.n)) l.gone = true; all.push(l); }
    for (const e of this.E) {
      const L = e.L, S = e.SL; e.ok = !(L.gone || L.death || e.k > L.stop || e.T > this.over || e.T < this.open || this.isVoid(e.pn) || (S && (S.gone || e.born > S.stop || (S.death && e.born > S.death.tick + GRACE) || this.held(e.born, S.team, 'f'))));
      if (e.ok) {
        const s = Math.max(L.last, L.hurt + L.rd * 120); if (L.rr && e.k > s) L.hp = Math.min(L.max, L.hp + (e.k - s) * L.rr * DT); let d = e.n; if (L.arm > 0 && e.w !== 'charge') { const a = Math.min(L.arm, d * PLANT.armourAbsorb); L.arm -= a; d -= a; }
        e.had = L.hp; L.hp -= d; e.took = d; L.last = L.hurt = Math.max(L.last, e.k); if (e.by && e.by !== L.t.id) L.hitBy = { by: e.by, w: e.w, k: e.k }; if (L.hp <= 0) { L.hp = 0; L.death = { tick: L.last, by: e.by, w: e.w, head: e.head, e }; } if (!e.told) { e.told = true; e.kill = !!L.death; this.news.push(['hit', e]); }
      }
      if (e.T < old) { n++; L.b = { hp: L.hp, last: L.last, hurt: L.hurt, arm: L.arm, death: L.death, hitBy: L.hitBy }; }
    }
    if (n) this.E.splice(0, n);
    for (const l of all) {
      if (l.gone) l.death = { tick: l.from, by: l.t.id, w: 'lag' }; else if (!l.death && l.stop < INF) { const w = l.stop === l.fall ? 'fall' : l.stop === l.quit ? 'quit' : 'lag', h = w !== 'fall' && !l.given && l.hitBy && l.stop - l.hitBy.k < 600 ? l.hitBy : null; l.death = { tick: l.stop, by: h ? h.by : l.t.id, w, how: h ? h.w : null }; }   // gone in the middle of a fight (or pulled the plug): it's a kill for whoever hurt them last
      const a = l.was, b = l.death; if (!a && !b) continue; if (a && b && a.tick === b.tick && a.by === b.by && a.w === b.w && a.how === b.how && a.head === b.head) { l.death = a; continue; }
      if (a && a.told) { this.undone++; this.news.push(['undo', l, a]); } if (b && b.w === 'quit') { b.due = l.quit + this.final + 24; this.slow.push([l, b]); } else if (b) { b.told = true; this.news.push(['death', l, b]); }
    }
  }
  hp(t) { const L = this.life(t); if (!L || L.death) return 0; const s = Math.max(L.last, L.hurt + L.rd * 120); return Math.min(L.max, L.hp + Math.max(0, t.tick - s) * L.rr * DT); }

  // ---------------------------------------------------------------- what the host may say: countdowns, doors and glass, the charge
  // Windows in which a team may not move ('m') or shoot ('f'). They can never start in the past, or a host could undo being shot
  get round() { for (let i = this.win.length - 1; i >= 0; i--) if (this.win[i].m && this.win[i].a) return this.win[i].a; return 0; }   // when the last round began (0: this mode has none, or it's the first)
  held(k, team, what) { for (const w of this.win) if (w[what] && (w[what] === 'AB' || !team || w[what].includes(team)) && k >= w.a + (what === 'm' ? w.a ? 180 : 60 : 0) && k < Math.min(w.b, w.a + 2400) - 30) return true; return false; }
  hostSays(t, k, o, at = t.tick) {
    if (k === 'Q') { const list = (Array.isArray(o[1]) ? o[1] : []).slice(0, 6), out = []; for (const [a, b, m, f] of list) { const had = this.win.find(w => w.a === a); if (!Number.isFinite(a) || (a !== 0 && !this.g.refRounds) || (!had && a !== 0 && a < at - 24) || this.noWin.has(a)) continue; let e = Number.isFinite(b) ? b : INF; if (had) e = e > had.b ? had.b : e < had.b ? Math.max(e, at - 24) : e; const w = { a, b: e, m: had ? had.m : String(m || ''), f: had ? had.f : String(f || '') }; out.push(w); if (!had && t.st !== this.me) this.probe.push([a, w.m, w.f, this.ear + 720]); } if (JSON.stringify(out) !== JSON.stringify(this.win)) { this.win = out; this.dirty = true; } }
    if (k === 'P') { const s = String(o[1]).slice(0, 80), l = this.pieces[this.pieces.length - 1]; if (l && l.s === s) return; if (l) l.end = at; this.pieces.push({ s }); if (this.pieces.length > 60) this.pieces.shift(); if (t.st !== this.me) this.news.push(['pieces', s, o[2], o[3]]);
      if (l && o[2] && this.g.brk.isBarrel(o[2])) { const by = this.T.get(o[3]), B = { by: String(o[3] || ''), no: `b${o[2]}@${at}`, w: 'grenade', pos: this.g.brk.barrelAt(o[2]), T: at + 14, born: at, SL: by ? this.lifeAt(by, by.tick) : null, pv: s }; this.late.push([this.clock + 14, B, o[2], this.ear + 14 + this.final]); } }
    if (k === 'C') { const d = this.deeds.find(x => x.id === o[1] && x.tick === o[2] && x.kind === 1); if (!d || at - d.tick < PLANT.fuse * 120 - 90 || d.blown || this.deeds.some(x => x.kind > 1 && x.tick > d.tick && x.tick < at - this.final - 12)) return this.no(t, 'charge that was not there'); d.blown = at; this.blast({ by: '', no: `c${at}`, w: 'charge', pos: d.pos, T: at, born: at, SL: null, pv: t.pv }); }
  }

  // ---------------------------------------------------------------- once a frame
  update(dt) {
    this.setClock(undefined, dt); const c = this.clock; if (c - this.lastIn < 30 || !this.peers.length) this.ear += Math.max(0, c - this.lastUp); this.lastUp = c; this.spareT = Math.min(360, this.spareT + dt * 15);   // (`ear`: time passes only while I can hear the others)
    for (const st of this.S.values()) if (st !== this.me) { this.feed(st); if (st.held.length || st.said.length) { if (this.hosts(st.id)) this.release(st); else this.tidy(st); } for (const t of st.bodies.values()) if (t.q.length) this.pump(t); }
    this.late = this.late.filter(([at, B, id, end]) => { if (c < at) return true; if (this.g.isHost || this.g.brk.wasHit(id)) this.blast(B); else if (this.ear < end) return true; return false; });
    const moved = this.g._hostT != null && this.g.time - this.g._hostT < 8;   // somebody else runs the match now: the news that explains it may take a little longer
    this.checks = this.checks.filter(q => { const r = q.ask(); if (r === true) return false; if (r !== false && (this.ear < q.end || moved)) return true; this.no(q.t, q.why); this.fouls++; if (q.L && q.tick < q.L.cut) { q.L.cut = q.tick; q.L.foul = q.why; this.dirty = true; } return false; });
    this.slow = this.slow.filter(([l, b]) => { if (l.death !== b) return false; if (c < b.due) return true; if (!l.quiet) { b.told = true; this.news.push(['death', l, b]); } return false; });
    // a quiet phase that belongs to nothing: it never was one
    this.probe = this.probe.filter(([a, m, f, end]) => { const ok = this.g.refWindow(a, m, f); if (ok === true) return false; if (ok !== false && this.ear < end) return true; this.noWin.add(a); this.win = this.win.filter(w => w.a !== a); this.dirty = true; this.g._strike('a quiet phase in the middle of a round'); return false; });
    if (this.dirty) this.count(); this.resolve(); this.flush(); this.chase(); this.ghosts(c); if (this.booms.size > 80) for (const [k, b] of this.booms) if (this.ear - b.at > 1800) this.booms.delete(k);
    this.home(); for (const st of this.S.values()) if (st !== this.me && st.on) this.playhead(st, dt, c);
  }
  // who keeps playing although they are out here? Say so again: their computer may have missed it
  ghosts(c) { if (c < (this.gh || 0)) return; this.gh = c + 90; for (const st of this.S.values()) if (st !== this.me && st.on && st.bad === INF) { const t = st.bodies.get(st.id), L = t && this.life(t); if (L && L.death && L.quit === INF && t.tick > L.death.tick + this.final + 150) this.net.send('cut', { ...(st.told && st.told.k >= L.from ? st.told : { w: st.id }), k: L.death.tick, e: this.epoch }, st.id); } }
  // which moment of the others is on this screen: as recent as their connection allows without ever running dry
  playhead(st, dt, c) { const want = c - st.lag - 8, v = st.vt; st.vt = Math.abs(want - v) > 90 ? want : v + dt * 120 * (1 + clamp((want - v) * 0.05, -0.3, 0.3)); }
  shown(t) { return t.st === this.me ? t.tick : Math.max(0, t.tick - this.look + 12, Math.min(t.tick, Math.round(t.st.vt))); }
  // (a picture that is too old can't be hit any more: their connection hangs, or mine)
  targets(t) { const r = [], L = this.life(t); for (const x of this.T.values()) { const l = this.life(x); if (x === t || !l || l.death || l.afk || this.mates(L.team, l.team) || t.tick - x.tick > this.D1 + 6) continue; const k = Math.max(l.from, this.shown(x)); r.push([x.id, k, x.tick]); } return r; }

  // ---------------------------------------------------------------- joining a match that is already running
  // Somebody who has been here all along describes where everybody is; from there on the newcomer works it out alone. The
  // description only has to hold until a player's next life, which starts from nothing anyway
  snap(ids) {
    this.flush(true); const dead = (d) => (d ? { tick: d.tick, by: d.by, w: d.w, head: d.head, told: !!d.told } : null), out = []; for (const id of ids) { const st = this.S.get(id); if (!st || !st.on || st.bad < INF) continue; out.push({ id, nx: st.nx, k: st.kEnd, fp: st.fps.get(st.nx - 1) || 0, T: [...st.bodies.values()].filter(t => !t.q.length && this.life(t)).map(t => { const L = this.life(t); return { id: t.id, s: Object.fromEntries(KEEP.map(f => [f, t[f]])), air: t.air.map(p => ({ ...p, SL: undefined, d: t.disc === p })), L: { from: L.from, prot: L.prot === INF ? -1 : L.prot, team: L.team, afk: L.afk, zombie: L.zombie, lvl: L.lvl, pace: L.pace, max: L.max, fixed: L.fixed, rd: L.rd, rr: L.rr, shot: L.shot, guns: L.guns, quit: L.quit, cut: L.cut, fall: L.fall, D: dead(L.death), b: { hp: L.hp, last: L.last, hurt: L.hurt, arm: L.arm, hitBy: L.hitBy, death: L.death && L.death.e ? dead(L.death) : null } } }; }) }); } return { e: this.epoch, d: out, win: this.win.map(w => [w.a, w.b === INF ? null : w.b, w.m, w.f]), deeds: this.deeds.slice(-8).map(x => ({ ...x, L: undefined })) }; }
  // whom do I know nothing about yet?
  need() { const r = [], c = this.clock; for (const st of this.S.values()) if (!st.on && st !== this.me && st.P.size && !st.P.has(0) && c - st.askedAt > 60) { st.askedAt = c; if (++st.tries > 6) { let n = INF; for (const i of st.P.keys()) n = Math.min(n, i); const p = st.P.get(n); st.on = true; st.nx = n; st.kEnd = p.k0; for (const t of st.bodies.values()) { t.tick = p.k0; t.sure = false; } this.feed(st); } else r.push(st.id); } return r; }
  adopt(m) {
    if (!m || m.e !== this.epoch || !Array.isArray(m.d)) return; if (!this.win.length && Array.isArray(m.win)) this.win = m.win.slice(0, 6).map(([a, b, x, y]) => ({ a: num(a), b: Number.isFinite(b) ? b : INF, m: String(x || ''), f: String(y || '') }));
    if (!this.deeds.length && Array.isArray(m.deeds)) this.deeds = m.deeds.slice(-8).filter(x => x && Array.isArray(x.pos) && Number.isFinite(x.tick));
    for (const q of m.d) {
      const st = this.S.get(q.id); if (!st || st.on || st === this.me) continue; let low = INF; for (const n of st.P.keys()) low = Math.min(low, n); if (low > q.nx) { st.askedAt = -999; continue; }
      st.on = true; st.nx = int(q.nx); st.kEnd = int(q.k); st.fps.set(st.nx - 1, q.fp); for (const n of [...st.P.keys()]) if (n < st.nx) st.P.delete(n);
      for (const y of q.T || []) { if (typeof y.id !== 'string' || y.id.split(':')[0] !== st.id) continue; const t = this.body(y.id); for (const f of KEEP) if (y.s && y.s[f] !== undefined) t[f] = y.s[f]; t.ws = {}; t.sure = false; t.tick = st.kEnd; const L = { t, ...y.L, prot: y.L.prot < 0 ? INF : y.L.prot, hp: y.L.b.hp, last: y.L.b.last, hurt: y.L.b.hurt, arm: y.L.b.arm, death: y.L.D && y.L.D.told ? y.L.D : null, fall: y.L.fall ?? INF, cut: y.L.cut ?? INF, quit: y.L.quit ?? INF, guns: Array.isArray(y.L.guns) && y.L.guns.length ? y.L.guns : [[0, ...t.own]], left: null, n: -1 }; t.lives = [L]; t.air = (y.air || []).map(p => { const a = { ...p, SL: L }; if (p.d) t.disc = a; return a; }); }
      this.feed(st);
    }
  }
}
