// Online matches in simulated time: several players in one Chrome, with a made-up internet between them (every message takes
// its own time, connections can hang, computers can freeze). Needs `npm run serve`. Used by match.mjs and gang.mjs.
import puppeteer from 'puppeteer-core';
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));
export async function browser() { return puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] }); }

// a player who runs around, fights, throws and blinks
const pilot = () => {
  const g = window.g, L = g.local, K = g.input.keys, st = { t: 0, off: 0, thr: 0 }, r = Math.random, tog = (k, on) => on ? K.add(k) : K.delete(k), press = (k) => g.input.pressed.add(k);
  g.forceInput = true; g.settings.aimMode = 'hold'; g.settings.killcam = false;
  // Plant & Defuse: spends money on this and that, asks for a gun now and then, says yes to a teammate who asks
  const shop = () => { const P = g.plant; if (!P || P.ph !== 'buy' || !L.inv || r() > 0.02) return; const q = [...P.asks].find(([id]) => id !== L.id && g.players.get(id) && g.players.get(id).team === L.team); if (q && r() < 0.6) return P.accept(L, q[0]); const l = P.buyItems(L).map((x, i) => [x, i]), ask = r() < 0.2, c = l.filter(([x]) => (ask ? x.ask : !x.off)); if (c.length) P[ask ? 'ask' : 'buy'](L, c[Math.floor(r() * c.length)][1]); };
  window.__pilot = () => {
    if (!L.alive || window.__rest) { K.clear(); g.input.mouseL = g.input.mouseR = g.input.clickL = false; return; } shop();
    if (--st.t <= 0) { st.t = 15 + r() * 45; tog('KeyW', r() < 0.8); tog('KeyS', r() < 0.08); tog('KeyA', r() < 0.4); tog('KeyD', r() < 0.4); tog('ShiftLeft', r() < 0.15); st.off = (r() - 0.5) * 2.4; g.input.mouseR = r() < 0.35; if (r() < 0.12) press('KeyR'); if (r() < 0.1) press(['Digit1', 'Digit2', 'Digit3'][Math.floor(r() * 3)]); if (r() < 0.1) press('KeyE'); if (r() < 0.05) press('KeyF'); if (r() < 0.12) press('KeyG'); if (g.plant && r() < 0.1) press(r() < 0.5 ? 'Digit4' : 'Digit5'); if (g.plant && g.plant.drops.near(L)) press('KeyF'); if (r() < 0.08) press('KeyT'); }
    tog('Space', r() < 0.03); const e = g.eyeOf(L); let best = null, bd = 60, any = null, ad = 99;
    for (const o of g.players.values()) if (o !== L && o.alive && !o.afk && !(g.teams && o.team === L.team)) { const q = g.posOf(o), d = Math.hypot(q[0] - e[0], q[2] - e[2]); if (d < ad) { ad = d; any = q; } if (d < bd && g.world.lineOfSight(e, [q[0], q[1] + 1.2, q[2]])) { bd = d; best = q; } }
    if (best && bd < 2.2 && r() < 0.2) press('KeyV'); if (best && bd > 6 && bd < 25 && r() < 0.01) press('KeyG'); if (r() < 0.004) press('KeyE');
    const t = best || any; if (!t) return; let dy = Math.atan2(-(t[0] - e[0]), -(t[2] - e[2])) + (best ? 0 : st.off) - g.view.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); g.view.yaw += dy * (best ? 0.3 : 0.08) + (r() - 0.5) * 0.015;
    if (best) g.view.pitch += (Math.atan2(best[1] + 1.2 - e[1], bd) - g.view.pitch - g.view.recoil * 0.8) * 0.3; const on = !!best && Math.abs(dy) < 0.12; g.input.mouseL = on; if (on && r() < 0.3) g.input.clickL = true;
  };
};

// a player who goes for the objective by the shortest way: flags, the charge, generator parts, the helicopter
const runner = () => {
  const g = window.g, L = g.local, K = g.input.keys, N = g.map.nav.nodes, tog = (k, on) => on ? K.add(k) : K.delete(k), D = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * 2, a[2] - b[2]), lvl = window.__goals, fight = lvl > 1 ? () => K.clear() : window.__pilot; let path = [], t = 0, last = null, still = 0;
  const near = (q) => N.map((n, i) => [D(n.p, q), i]).sort((a, b) => a[0] - b[0]).slice(0, 5).find(([, i]) => g.world.lineOfSight([q[0], q[1] + 0.8, q[2]], [N[i].p[0], N[i].p[1] + 0.8, N[i].p[2]])) || [0, N.map((n, i) => [D(n.p, q), i]).sort((a, b) => a[0] - b[0])[0][1]];
  const way = (from, to) => { const a = near(from)[1], b = near(to)[1], G = new Map([[a, 0]]), came = new Map(), open = new Set([a]); while (open.size) { let c = null, bd = Infinity; for (const i of open) if (G.get(i) < bd) { bd = G.get(i); c = i; } if (c === b) break; open.delete(c); for (const n of N[c].links) { if (N[c].blk && g.brk.edgeBlocked(c, n)) continue; const d = G.get(c) + D(N[c].p, N[n].p); if (d < (G.get(n) ?? Infinity)) { G.set(n, d); came.set(n, c); open.add(n); } } } const r = [to]; for (let c = b; c !== undefined; c = came.get(c)) r.unshift(N[c].p); return r; };
  const goal = () => {
    if (window.__goto) return window.__goto; const P = L.ms.pos, by = (l) => l.sort((a, b) => D(a, P) - D(b, P))[0]; if (g.flags) { const e = L.team === 'A' ? 'B' : 'A', f = g.flags[e], m = g.flags[L.team]; return f.carrier === L.id ? g.map.flags[L.team] : m.state === 'dropped' ? m.pos : f.state === 'carried' ? null : f.state === 'dropped' ? f.pos : g.map.flags[e]; }
    const X = g.plant; if (X) { const s = X.cfg.sites.find(s => s.id === (X.targetSite || 'A')), c = [(s.min[0] + s.max[0]) / 2, s.min[1], (s.min[2] + s.max[2]) / 2]; if (X.ch.s === 'planted') return L.team === X.def && lvl < 3 ? X.ch.p : null; if (L.team !== X.atk) return null; return X.ch.c === L.id ? c : X.ch.s === 'dropped' ? X.ch.p : null; }
    const I = g.modeCtl; if (I && I.st && L.team === 'A') { const G = I.st.gen; if (G && !G.pw) { const z = I.cfg.generator.zone, c = [(z.min[0] + z.max[0]) / 2, z.min[1] + 0.5, (z.min[2] + z.max[2]) / 2]; if (L.carry || G.d >= 3) return c; const l = G.parts.filter(q => q.s === 'home' || q.s === 'dropped').map(q => q.pos); return l.length ? by(l) : null; } if (I.round.type === 'extract' && I.st.t < 25) return I.cfg.lz[I.st.lz].pos; } return null;
  };
  window.__pilot = () => {
    if (!L.alive || window.__rest) { K.clear(); return; } const P = L.ms.pos, to = goal(); if (!to) { tog('KeyF', false); return fight(); } g.input.mouseL = g.input.mouseR = false;
    const X = g.plant; if ((Math.hypot(P[0] - to[0], P[2] - to[2]) < 0.9 && Math.abs(P[1] - to[1]) < 1.5) || (X && X.ch.c === L.id && X.siteAt(P, -0.5))) { K.clear(); K.add('KeyF'); path = []; return; } tog('KeyF', false);
    if (--t <= 0 || !path.length) { t = 150; path = way(P, to); } while (path.length > 1 && Math.hypot(P[0] - path[0][0], P[2] - path[0][2]) < 0.7) path.shift(); const q = path[0] || to; for (const k of ['KeyA', 'KeyS', 'KeyD', 'ShiftLeft']) K.delete(k);
    let dy = Math.atan2(-(q[0] - P[0]), -(q[2] - P[2])) - g.view.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); g.view.yaw += dy * 0.35; g.view.pitch *= 0.8; tog('KeyW', Math.abs(dy) < 1); still = last && Math.hypot(P[0] - last[0], P[2] - last[2]) < 0.02 ? still + 1 : 0; last = [...P]; tog('Space', still > 6 || q[1] > P[1] + 0.5); if (still > 90) { t = 0; still = 0; g.view.yaw += 1.5; }
  };
};

// notes who died how, and takes back what didn't count
const watcher = () => { window.__deaths = []; window.__ends = []; window.__whistles = []; const op = g._onPhase.bind(g); g._onPhase = (ph, ...a) => { if (ph === 'end') { const at = g.time + 1.5, fr = g._refFrame; g._refFrame = function (...a) { fr.apply(g, a); if (g.time < at) return; g._refFrame = fr; window.__whistles.push([g.ref.epoch.slice(-5), g.match.winnerTeam || (g.players.get(g.match.winner) || {}).name || '-', [...g.players.values()].map(p => `${p.name}:${p.kills}/${p.deaths}/${p.gg || 0}/${p.mpts || 0}`).sort().join(' ')].join(' ')); }; } return op(ph, ...a); }; /* (a second and a half after it: the last news may still be on its way) */ const X = g.plant || (g.modeCtl && g.modeCtl.st ? g.modeCtl : null), kr = X && (g.plant ? '_onEnd' : '_onRoundEnd'); if (X) { const o = X[kr].bind(X); X[kr] = () => { const l = g.plant ? X.last : X.st.last; window.__ends.push(l && l.w + ' ' + l.why); o(); }; } window.__lives = []; const os = g.refLater.bind(g); g.refLater = (t, L, q) => { window.__lives.push([t.tick, (g.players.get(t.id) || { name: t.id }).name, q.team, q.zombie ? 'Z' : '-', q.lvl, 'before', L ? [L.team, L.zombie ? 'Z' : '-', L.lvl, L.from, 'quit', L.quit, 'cut', L.cut, 'death', L.death && L.death.tick, L.death && L.death.w].join(' ') : 'none', 'round', g.ref.round].join(' ')); return os(t, L, q); }; const od = g._on_death.bind(g); g._on_death = (l, d) => { window.__last = [(g.players.get(l.t.id) || {}).name, d.w, d.tick]; if (d.w === 'lag' && l.t.id === g.selfId) window.__lags = (window.__lags || 0) + 1; od(l, d); }; const o = g.onDeath.bind(g); g.onDeath = (m) => { window.__deaths.push([(g.players.get(m.v) || {}).name, (g.players.get(m.k) || {}).name || '-', m.w].join('<')); o(m); }; const u = g._on_undo.bind(g); g._on_undo = (l, d) => { u(l, d); const s = [(g.players.get(l.t.id) || {}).name, d.w === 'quit' ? '-' : (g.players.get(d.by) || {}).name || '-', d.w].join('<'), i = window.__deaths.lastIndexOf(s); if (i >= 0) window.__deaths.splice(i, 1); }; };

export class Match {
  // o: { names, map, mode, bots, lag: ms per player, late: names that come later, rules }
  static async start(o) { const m = new Match(); Object.assign(m, { lag: o.names.map(() => 40), P: [], ids: [], net: [], W: 1000, log: [], jitter: 25, frozen: new Set(), stuckUp: new Set(), stuckDown: new Set() }, o, { names: [] }); m.b = await browser(); m.room = 'M' + process.pid + (Date.now() % 1e5); for (const n of o.names) { await m.join(n); if (m.P.length === 1) await m.step(20); } return m; }   // the first one is the host
  async join(n) {
    const p = await this.b.newPage(), i = this.P.length; await p.setViewport({ width: 320, height: 180 });
    p.on('pageerror', e => this.log.push(`${n}: ${e.message.slice(0, 300)}`)); p.on('console', m => { const t = m.text(); if ((m.type() === 'error' || /\[ref\]|\[online\]|\[net\]/.test(t)) && !/Failed to load|WebGL|GL Driver/.test(t)) this.log.push(`${n}: ${t.slice(0, /crash/.test(t) ? 700 : 300)}`); });
    await p.goto(`http://localhost:${process.env.PORT || 8123}/index.html?test&nopreview&local=1&room=${this.room}`, { waitUntil: 'load' });
    const id = await p.evaluate(async (o, wall) => {
      const $ = (q) => document.querySelector(q); $('#bots').value = o.bots; $('#room').value = o.room; $('#name').value = o.n; const old = window.__clockwork.wall; window.__wall = wall; window.__clockwork.wall = () => window.__wall;
      await window.__start('online'); const g = window.g = window.__hoptown.game, U = g.update.bind(g); g.update = () => { }; g.render = () => { };
      if (o.relay) g.net.anyRelayed = () => true; if (o.first) g.applyMatchSettings(o.map, o.mode, false, o.rules || null); let OUT = [], f = 0; window.__bytes = {};
      g.net._ship = (t, d, to) => { const s = JSON.stringify(d); for (const z of to ? [to] : g.net.peerIds()) { const extra = window.__route ? window.__route(t, z, d) : 0; if (extra === null) continue; window.__bytes[t] = (window.__bytes[t] || 0) + s.length; OUT.push([t, s, z, extra]); } };
      const idle = async () => { for (let q = 0; q < 4; q++) { while (g.ref && g.ref.busy.size) await Promise.all([...g.ref.busy]); await g.net._out; await Promise.all([...g.net._in.values()]); } };
      window.__frames = async (k, w, inbox = []) => { for (const m of inbox) { window.__wall = Math.max(window.__wall, m[3]); g.net._got(m[0], JSON.parse(m[1]), m[2]); } await idle(); for (let i = 0; i < k; i++) { f++; window.__wall += Math.max(0, w - window.__wall) / (k - i); if (window.__pilot) window.__pilot(); try { U(1 / 60); } catch (e) { console.error('[crash] ' + e.stack.replace(/\(?http:\S*\//g, '(')); } } await idle(); const o = OUT; OUT = []; return o; };
      return g.selfId;
    }, { n, room: this.room, bots: this.bots || 0, first: i === 0, map: this.map || 'drill', mode: this.mode || 'ffa', rules: this.rules, relay: !!this.relay }, this.W);
    this.P.push(p); this.ids.push(id); this.names.push(n); this.net.push([]); return i;
  }
  all(fn, ...a) { return Promise.all(this.P.map((p, i) => (this.gone && this.gone.has(i) ? null : p.evaluate(fn, ...a, i)))); }
  // 50 ms for everybody. A connection that hangs holds everything back and then delivers it all at once
  async step(n = 1) {
    for (; n > 0; n--) {
      this.W += 0.05; const now = this.W;
      const out = await Promise.all(this.P.map((p, j) => { if (this.frozen.has(j) || (this.gone && this.gone.has(j))) return []; const here = (m) => m[3] <= now && !this.stuckDown.has(j) && !this.stuckUp.has(this.ids.indexOf(m[2])), due = this.net[j].filter(here).sort((a, b) => a[3] - b[3]).map(m => [m[0], m[1], m[2], Math.max(m[3], now - 0.05)]); this.net[j] = this.net[j].filter(m => !here(m)); return p.evaluate((w, m) => window.__frames(3, w, m), now, due); }));
      out.forEach((o, i) => { for (const [t, d, z, extra] of o) { const j = this.ids.indexOf(z); if (j < 0) continue; const ms = (this.lag[i] ?? 40) + Math.random() * this.jitter + extra; const k = i + '>' + j, at = Math.max((this.last || (this.last = {}))[k] || 0, now + ms / 1000); if (!extra && !this.mixed) this.last[k] = at + 1e-6; this.net[j].push([t, d, this.ids[i], at]); } });   // a direct link keeps the order, a relay may not (`mixed`)
    }
  }
  async ready(n = this.P.length, phase = 'play', bots = this.bots || 0) {
    for (let i = 0; i < 400; i++) { await this.step(2); await sleep(3); const r = await this.all(() => [[...g.players.values()].filter(p => !p.isBot).length, g.match.phase, !!g.ref && !g.ref.halted, g.ref && g.ref.epoch, [...g.players.values()].filter(p => p.isBot).length]); if (r.every(x => !x || (x[0] === n && (!phase || x[1] === phase) && x[2] && x[4] >= Math.min(bots, 1) && x[3] === r.find(Boolean)[3]))) return true; } console.log('NOT READY', JSON.stringify(await this.all(() => [g.match.phase, [...g.players.values()].map(p => p.name), g.ref && g.ref.epoch, g.isHost]))); return false;
  }
  endless() { return this.all(() => { g.match.t = 1e9; g.match.killLimit = 0; g.rules.limit = 0; g.rules.time = 0; g.match.roundTime = 0; }); }
  pilots() { return this.all('(' + pilot + ')()' + (this.goals ? `;window.__goals = ${this.goals};(${runner})()` : '')); }
  // what everybody thinks happened
  report() {
    return this.all(() => { const R = g.ref, nm = (id) => (g.players.get(id) || { name: id }).name, w = {}, deaths = []; for (const t of R.T.values()) { const k = Object.entries(t.refused); if (k.length) w[nm(t.id)] = Object.fromEntries(k); }
      return { me: g.local.name, last: window.__last && [...window.__last.slice(0, 2), ((R.tick - window.__last[2]) / 120).toFixed(2) + ' s ago'].join(' '), host: nm(g.hostId), epoch: R.epoch, desync: R.desync, fouls: R.fouls, undone: R.undone, lies: R.lies, pushed: R.pushed, refused: w, whys: R.whys, book: R.book.map(b => [b[0], nm(b[1]), b[2], JSON.stringify(b[3] || '')].join(' ')), cuts: R.cuts, lags: window.__lags || 0, sheet: Object.fromEntries([...g.players.values()].map(p => [p.name, [p.kills, p.deaths, p.score, p.team || 0, p.gg || 0].join('/')])), ts: g.teamScore, deaths: (window.__deaths || []).slice(), ends: window.__ends || [], whistles: window.__whistles || [], lives: window.__lives || [], bytes: window.__bytes, clock: Math.round((window.__wall - 1000) * 120), pos: Object.fromEntries([...R.T.values()].map(t => [nm(t.id), t.ms.pos.map(v => +v.toFixed(2)).join(',')])), alive: Object.fromEntries([...g.players.values()].map(p => [p.name, p.alive])) }; });
  }
  watch() { return this.all(watcher); }
  watchOne(i) { return this.P[i].evaluate('(' + watcher + ')(); (' + pilot + ')()' + (this.goals ? `;window.__goals = ${this.goals};(${runner})()` : '')); }
  // player i walks there by the shortest way (needs `goals`). true once they stand there
  async walk(i, to, secs = 40) { await this.P[i].evaluate(q => { window.__goto = q; }, to); let ok = false; for (let t = 0; t < secs * 5 && !ok; t++) { await this.step(4); ok = await this.P[i].evaluate(q => { const P = g.local.ms.pos; return g.local.alive && Math.hypot(P[0] - q[0], P[2] - q[2]) < 0.9; }, to); } return ok; }
  // somebody closes the page; the others notice it one after the other (`quiet` seconds at most)
  async leave(i, quiet = 2) {
    (this.gone || (this.gone = new Set())).add(i); await this.P[i].close(); const at = this.P.map(() => Math.random() * quiet), id = this.ids[i];
    for (let t = 0; t <= quiet + 0.05; t += 0.05) { await Promise.all(this.P.map((p, j) => { if (this.gone.has(j) || at[j] > t || at[j] <= t - 0.05) return; return p.evaluate(id => { if (g.net.peers.delete(id)) g.net._leave(id); }, id); })); await this.step(); }
  }
  close() { return this.b.close(); }
}
