// Honest players online: does every computer see the same match?   node test/match.mjs [mode] [map] [players] [bots] [seconds]
import { Match } from './match-lib.mjs';
const [, , mode = 'ffa', map = 'drill', n = '3', bots = '0', secs = '30', rt = '', lim = ''] = process.argv, rounds = /plant|infect|gun/.test(mode);
const m = await Match.start({ names: ['Ann', 'Bob', 'Cem', 'Dee', 'Eve', 'Fay'].slice(0, +n), map, mode, bots: +bots, lag: [35, 60, 90, 45, 120, 70], rules: rt ? { time: +rt, limit: +lim } : null });
let ok = await m.ready(); if (ok) {
  if (!rounds && !rt) await m.endless(); await m.watch(); await m.pilots(); const t0 = Date.now(); await m.step(+secs * 20); await m.all(() => { window.__rest = true; }); await m.step(40);
  const r = await m.report(); console.log(`${mode} on ${map}: ${n} players, ${bots} bots, ${secs}s (${((Date.now() - t0) / 1000).toFixed(0)}s real)`);
  for (const x of r) console.log(`  ${x.me.padEnd(4)} desync ${x.desync} fouls ${x.fouls} undone ${x.undone} refused ${JSON.stringify(x.whys)} deaths ${x.deaths.length} KB/s ${(Object.values(x.bytes).reduce((a, c) => a + c, 0) / x.clock * 120 / 1024 / Math.max(1, n - 1)).toFixed(1)} per peer`);
  if (mode === 'plant') for (const x of await m.all(() => { const P = g.plant; return [g.local.name, P.ph, 'round', P.round, JSON.stringify(P.score), P.ch.s, 'deeds', g.ref.deeds.map(d => d.kind).join(''), Object.fromEntries([...g.players.values()].map(p => [p.name, p.money + ' ' + Object.values(p.inv).join('/')]).sort())]; })) console.log('  ', JSON.stringify(x));
  if (mode === 'infect') for (const x of await m.all(() => { const I = g.modeCtl, s = I.st; return [g.local.name, s.ph, 'round', s.r, s.res.join(''), s.gen && [s.gen.d, s.gen.pr], Object.fromEntries([...g.players.values()].map(p => [p.name, p.team + p.mpts]).sort())]; })) console.log('  ', JSON.stringify(x));
  if (mode === 'ctf') console.log('   captures', JSON.stringify(await m.all(() => [g.teamScore.A, g.teamScore.B, g.flags.A.state, g.flags.B.state])));
  const same = (f) => new Set(r.map(x => JSON.stringify(f(x)))).size === 1, sheet = (x) => Object.entries(x.sheet).sort(); ok = same(sheet) && same(x => [...x.deaths].sort()) && r.every(x => !x.desync && !x.fouls);
  if (!same(sheet)) { console.log('  SHEETS DIFFER'); for (const k in r[0].sheet) if (!same(x => x.sheet[k])) console.log('    ', k, r.map(x => `${x.me}: ${x.sheet[k]}`).join('   ')); } if (!same(x => [...x.deaths].sort())) for (const x of r) console.log('  only for', x.me, x.deaths.filter(d => !r.every(y => y.deaths.includes(d))));
}
if (m.log.length) { ok = false; console.log('LOG', [...new Set(m.log)].slice(0, 12)); }
console.log(ok ? 'PASS' : 'FAIL'); await m.close(); process.exit(ok ? 0 : 1);
