// End-of-match shout-outs: the MVP plus a few fun awards picked from whoever actually earned
// something this match. The pick is seeded by the round and the players, so every client in an
// online room shows the same awards from the same death events.
import { TEAMS } from './modes.js';

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export function computeAwards(g) {
  const ps = [...g.players.values()].filter(p => !p.afk);
  if (!ps.length) return [];
  const ranked = g.ranking().filter(p => !p.afk);
  const top = (f, min = 1) => { let best = null, bv = -Infinity; for (const p of ps) { const v = f(p); if (v > bv) { bv = v; best = p; } } return bv >= min ? { p: best, v: bv } : null; };
  const low = (f, filter) => { let best = null, bv = Infinity; for (const p of ps.filter(filter)) { const v = f(p); if (v < bv) { bv = v; best = p; } } return best ? { p: best, v: bv } : null; };
  const pool = [];
  const add = (id, title, r, fmt) => { if (r) pool.push({ id, title, p: r.p, text: fmt(r.v, r.p) }); };
  add('streak', 'BEST STREAK', top(p => p.best || 0, 3), v => `${v} in a row`);
  add('hs', 'HEADHUNTER', top(p => p.mHs || 0, 2), v => `${v} headshot kills`);
  add('knife', 'BLADE RUNNER', top(p => p.mKnife || 0, 1), v => `${v} melee kill${v === 1 ? '' : 's'}`);
  add('nade', 'DEMOLITION', top(p => p.mNade || 0, 1), v => `${v} grenade kill${v === 1 ? '' : 's'}`);
  add('obj', 'OBJECTIVE ACE', top(p => p.mObj || 0, 1), v => `${v} objective${v === 1 ? '' : 's'}`);
  add('clutch', 'CLUTCH', top(p => p.mClutch || 0, 2), v => `won a 1 v ${v}`);
  add('inf', 'PATIENT ZERO', top(p => p.mInf || 0, 2), v => `${v} infected`);
  add('safe', 'UNTOUCHABLE', low(p => p.deaths, p => p.kills >= 3), (v, p) => `${p.kills} kills, ${v} death${v === 1 ? '' : 's'}`);
  add('kd', 'SHARPSHOOTER', top(p => p.kills >= 5 ? p.kills / Math.max(1, p.deaths) : 0, 1.5), v => `${v.toFixed(1)} K/D`);
  add('fodder', 'RESPAWN ENTHUSIAST', top(p => p.deaths, 6), v => `${v} deaths, still smiling`);
  const out = [];
  const mvp = ranked[0];
  if (mvp && (mvp.kills > 0 || mvp.score > 0)) out.push({ id: 'mvp', title: 'MVP', p: mvp, text: g.mode === 'gun' ? `topped the ladder · ${mvp.kills} kills` : `${mvp.score} pts · ${mvp.kills} kills` });
  // deterministic shuffle
  let seed = g.match.round * 7919;
  for (const p of ps.map(p => p.id).sort()) for (const c of p) seed = (seed * 31 + c.charCodeAt(0)) | 0;
  const r = rng(seed);
  const rest = pool.filter(a => !(mvp && a.p === mvp && a.id === 'kd'));
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  // first pass: one award per player so the shout-outs spread around; second pass fills any gaps
  for (const pass of [0, 1]) for (const a of rest) {
    if (out.length >= 4) break;
    if (out.some(o => o.id === a.id)) continue;
    if (pass === 0 && out.some(o => o.p === a.p)) continue;
    out.push(a);
  }
  return out.map(a => ({ title: a.title, name: a.p.name, color: g.displayColor(a.p), me: a.p.isLocal, text: a.text, team: a.p.team && g.teams ? TEAMS[a.p.team].name : '' }));
}
