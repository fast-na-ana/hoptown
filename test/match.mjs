// Honest players online: does every computer see the same match?
// (ROUND=2: Infection starts with that round)
//   node test/match.mjs [mode] [map] [players] [bots] [seconds] [round time] [limit] [events, like join@20,leave0@30,hand@40]
// BAD=1: everybody is far away, and every few seconds somebody's upload or download hangs for 0.4 s, or their computer freezes.
// Nobody may lose anything by that. BAD=2: the same, but for 1.2 s. That may cost a life, but nobody may be accused of anything
// RELAY=1: nobody has a direct connection. Everything takes longer and comes in any order
// GOALS=1: everybody runs for the objective by the shortest way instead of fighting (2: nobody fights at all, 3: nobody defuses either)
import { Match } from './match-lib.mjs';
const [, , mode = 'ffa', map = 'drill', n = '3', bots = '0', secs = '30', rt = '', lim = '', events = ''] = process.argv, rounds = /plant|infect|gun/.test(mode), BAD = +process.env.BAD || 0; let bad = false; const RELAY = !!process.env.RELAY;
const m = await Match.start({ names: ['Ann', 'Bob', 'Cem', 'Dee', 'Eve', 'Fay'].slice(0, +n), map, mode, goals: +process.env.GOALS || 0, bots: +bots, relay: RELAY, mixed: RELAY, lag: RELAY ? [220, 300, 260, 340, 240, 280] : BAD ? [100, 150, 190, 120, 170, 140] : [35, 60, 90, 45, 120, 70], jitter: RELAY ? 90 : BAD ? 60 : 25, rules: rt ? { time: +rt, limit: +lim } : null });
if (process.env.ROUND) for (let i = 0; i < 100 && !(await m.all(() => !!(g.modeCtl && g.modeCtl.st))).every(Boolean); i++) await m.step(2); if (process.env.ROUND) await m.all((n) => { const I = g.modeCtl, o = I._startRound.bind(I), f = I._fits.bind(I); I._startRound = (i) => o(i || n); I._fits = (d) => (d.ph === 'pre' && d.r === n && I.st.r < n) || f(d); }, +process.env.ROUND); let ok = await m.ready(); if (ok) {
  if (!rounds && !rt) await m.endless(); await m.watch(); await m.pilots(); const t0 = Date.now(), ghost = {}, todo = events.split(',').filter(Boolean).map(e => e.split('@')).map(([what, at]) => [what, +at * 20]);
  for (let i = 0; i < +secs * 20; i += 4) {
    if (BAD) { const c = Math.floor(i / 120), here = m.P.map((_, j) => j).filter(j => !(m.gone && m.gone.has(j))), who = here[c % here.length], kind = i % 120 < (BAD > 1 ? 24 : 8) && i > 100 ? ['frozen', 'stuckUp', 'stuckDown'][Math.floor(c / here.length) % 3] : ''; for (const k of ['frozen', 'stuckUp', 'stuckDown']) m[k] = new Set(k === kind ? [who] : []); }
    if (BAD) {   // who thinks they are alive while somebody else has them dead, or the other way round?
      const v = (await m.all(() => [g.local.name, Object.fromEntries([...g.players.values()].filter(p => !p.isBot).map(p => { const t = g.ref.T.get(p.id), L = t && g.ref.life(t); return [p.name, L ? (L.death ? 0 : L.from) : 0]; }))])).filter(Boolean);
      for (const [n, mine] of v) for (const [o, x] of v) if (n !== o) { const k = `${n} for ${o}`, G = ghost[k] || (ghost[k] = { out: 0, back: 0 }); if (mine[n] && mine[n] !== x[n]) G.out += 0.2; if (!mine[n] && x[n]) G.back += 0.2; }
    }
    await m.step(4); for (const e of todo) if (e[1] <= i && !e.done) { e.done = true; const w = e[0];
      if (w === 'join') { await m.join(['Gil', 'Hal', 'Ivy'][m.P.length % 3]); await m.ready(m.P.length - (m.gone ? m.gone.size : 0), null, 0); await m.watchOne(m.P.length - 1); }
      if (w.startsWith('leave')) await m.leave(+w.slice(5)); if (w === 'hand') console.log('  handed over', JSON.stringify(await m.all(() => g.isHost && g.handOver()))); }
  } for (const k of ['frozen', 'stuckUp', 'stuckDown']) m[k] = new Set(); await m.all(() => { window.__rest = true; }); await m.step(BAD ? 80 : 40);
  // (bots go on shooting, and news takes up to half a second to get around: what stays different after that is an error)
  for (let i = 0; i < 6 && new Set((await m.report()).filter(Boolean).map(x => JSON.stringify(Object.entries(x.sheet).sort()))).size > 1; i++) await m.step(5);
  const r = (await m.report()).filter(Boolean); console.log(`${mode} on ${map}: ${n} players, ${bots} bots, ${secs}s (${((Date.now() - t0) / 1000).toFixed(0)}s real)`);
  for (const x of r) console.log(`  ${x.me.padEnd(4)} desync ${x.desync} fouls ${x.fouls} undone ${x.undone} refused ${JSON.stringify(x.whys)} deaths ${x.deaths.length} KB/s ${(Object.values(x.bytes).reduce((a, c) => a + c, 0) / x.clock * 120 / 1024 / Math.max(1, n - 1)).toFixed(1)} per peer${x.cuts ? ` cut off ${x.cuts}` : ''}`);
  if (BAD) { console.log('  seconds alive on their own screen but not there / the other way round:', Object.entries(ghost).map(([k, G]) => `${k} ${G.out.toFixed(1)}/${G.back.toFixed(1)}`).join('  ')); console.log('  lives lost to the connection:', r.map(x => `${x.me} ${x.lags}`).join(', '), ' accusations:', r.flatMap(x => x.book.filter(b => !/too late|picture too old/.test(b)).map(b => `${x.me}: ${b}`)).join(' | ')); }
  if (process.env.LIVES) for (const x of r) console.log(`  lives of ${process.env.LIVES} on ${x.me}'s computer:\n    ` + x.lives.filter(l => l.includes(` ${process.env.LIVES} `)).join('\n    '));
  if (process.env.BOOK) for (const x of r) if (x.book.length) console.log('  ', x.me, 'refused:', x.book.slice(0, 12).join('\n        '));
  if (r.some(x => x.whistles.length)) { const w = r.map(x => x.whistles.join('\n      ')), one = new Set(w).size === 1; console.log(`  final whistles${one ? ', the same for everybody' : ' DIFFER'}:`, one ? w[0] : '\n    ' + w.join('\n    ')); if (!one && !BAD) bad = true; }
  if (r.some(x => x.ends.length)) console.log('  rounds ended:', r.map(x => `${x.me} ${x.ends.join(', ')}`).join(' | '));
  if (mode === 'plant') for (const x of (await m.all(() => { const P = g.plant; return [g.local.name, P.ph, 'round', P.round, JSON.stringify(P.score), P.ch.s, 'deeds', g.ref.deeds.map(d => d.kind).join(''), Object.fromEntries([...g.players.values()].map(p => [p.name, p.money + ' ' + Object.values(p.inv).join('/')]).sort())]; })).filter(Boolean)) console.log('  ', JSON.stringify(x));
  if (mode === 'infect') for (const x of (await m.all(() => { const I = g.modeCtl, s = I.st; return [g.local.name, s.ph, 'round', s.r, s.res.join(''), s.gen && [s.gen.d, s.gen.pr], Object.fromEntries([...g.players.values()].map(p => [p.name, p.team + (p.mpts || 0)]).sort())]; })).filter(Boolean)) console.log('  ', JSON.stringify(x));
  if (mode === 'ctf') console.log('   captures', JSON.stringify(await m.all(() => [g.teamScore.A, g.teamScore.B, g.flags.A.state, g.flags.B.state])));
  if (bad) m.log.push('final whistles differ'); const same = (f) => new Set(r.map(x => JSON.stringify(f(x)))).size === 1, sheet = (x) => Object.entries(x.sheet).sort(); const all = !events, team = (x) => JSON.stringify(x.ts); ok = same(sheet) && (!all || same(x => [...x.deaths].sort()) || BAD > 1) && (/plant|infect|gun|ffa/.test(mode) || same(team)) && new Set(r.map(x => x.host)).size === 1 && r.every(x => (!x.desync || BAD > 1) && !x.fouls);
  if (new Set(r.map(x => x.host)).size > 1 || events) console.log('  hosts', r.map(x => x.host).join(), 'team scores', r.map(x => JSON.stringify(x.ts)).join(' '));
  if (!same(sheet)) { console.log('  SHEETS DIFFER   the last death each of them knows of:', r.map(x => `${x.me} ${x.last}`).join(', ')); for (const k in r[0].sheet) if (!same(x => x.sheet[k])) console.log('    ', k, r.map(x => `${x.me}: ${x.sheet[k]}`).join('   ')); } if (all && !same(x => [...x.deaths].sort()) || BAD > 1) for (const x of r) console.log('  only for', x.me, x.deaths.filter(d => !r.every(y => y.deaths.includes(d))));
}
if (m.log.length) { ok = false; console.log('LOG', [...new Set(m.log)].slice(0, 12)); }
console.log(ok ? 'PASS' : 'FAIL'); await m.close(); process.exit(ok ? 0 : 1);
