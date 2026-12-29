// Two players online, shooting for real: a fresh spawn is protected until they shoot, hit markers, a kill counts the same for
// both, damage made up in the browser's console does nothing, and when the host leaves the other one carries on.   node test/mp.mjs
import { Match } from './match-lib.mjs';
let bad = 0; const ok = (what, x, more = '') => { if (!x) bad++; console.log(x ? 'ok  ' : 'FAIL', what, typeof more === 'string' ? more : JSON.stringify(more)); };
const m = await Match.start({ names: ['Ann', 'Bob'], map: 'drill', mode: 'ffa', lag: [40, 60] }); await m.ready(); await m.endless();
const A = (f, a) => m.P[0].evaluate(f, a), B = (f, a) => m.P[1].evaluate(f, a);
await m.all(() => {
  g.forceInput = true; g.settings.killcam = false; const S = g.map.spawns, see = (a, b) => g.world.lineOfSight([a[0], a[1] + 1.5, a[2]], [b[0], b[1] + 1.2, b[2]]); let pair = null;
  for (const a of S) for (const b of S) { const d = Math.hypot(a[0] - b[0], a[2] - b[2]); if (d > 6 && d < 22 && Math.abs(a[1] - b[1]) < 0.5 && see(a, b) && (!pair || d < pair[2])) pair = [a, b, d]; }
  window.spot = pair[g.local.name === 'Ann' ? 0 : 1]; const o = g.spawn.bind(g); g.spawn = (p, at) => o(p, p === g.local ? window.spot : at); window.marks = []; const h = g.hud.hitmarker.bind(g.hud); g.hud.hitmarker = (x, k) => { window.marks.push(!!k); h(x, k); };
  window.foe = () => [...g.players.values()].find(p => p !== g.local); window.die = () => g.ref.act(g.ref.body(g.selfId), ['D']);
  window.shoot = () => { const L = g.local, e = g.eyeOf(L), q = g.posOf(window.foe()); g.fire(L, Math.atan2(-(q[0] - e[0]), -(q[2] - e[2])), Math.atan2(q[1] + 1 - e[1], Math.hypot(q[0] - e[0], q[2] - e[2])), 1, e); };
});
const look = () => m.all(() => { const o = window.foe(); return { me: Math.round(g.local.hp), foe: Math.round(o.hp), foeUp: o.alive, up: g.local.alive, marks: window.marks.splice(0), sheet: [...g.players.values()].map(p => `${p.name} ${p.kills}/${p.deaths}`).sort().join(' ') }; });
await A(() => window.die()); await m.step(80); await B(() => window.die()); await m.step(20); await B(() => window.foe()); for (let i = 0; i < 80; i++) { if (await B(() => g.local.alive && g.time < g.local.protectUntil)) break; await m.step(1); }
await m.step(6); await A(() => window.shoot()); await m.step(12); let r = await look(); ok('no marker and no damage on a freshly spawned player', r[0].foeUp && !r[0].marks.length && r[1].me === 100, r);
await B(() => window.shoot()); await m.step(12); await A(() => window.shoot()); await m.step(12); r = await look(); ok('once they shoot they can be hit, and both see the same health', r[0].marks.join() === 'false' && r[1].me < 100 && r[0].foe === r[1].me, r);
const before = r[1].me; await A(() => { for (let i = 0; i < 5; i++) try { g.applyHit(g.local, window.foe(), 200, true, 'sniper'); } catch { } }); await m.step(12); await B(() => { g.local.hp = 5000; }); await m.step(6); r = await look(); ok('damage and health made up in the console do nothing', r[1].up && r[1].me >= before && r[1].me <= 100 && r[1].sheet === 'Ann 0/0 Bob 0/0' && r[0].foe <= 100, r);
for (let i = 0; i < 40 && (await B(() => g.local.alive)); i++) { await A(() => window.shoot()); await m.step(3); } await m.step(20); r = await look(); ok('a kill counts for both, and shows as one', r[0].sheet === 'Ann 1/0 Bob 0/1' && r[1].sheet === r[0].sheet && r[0].marks.filter(Boolean).length === 1, r);
// a katana: Ann runs up to Bob and swings
await A(() => { g.setMelee('katana'); g.switchWeapon(g.local, 'knife'); }); for (let i = 0; i < 60 && !(await B(() => g.local.alive && g.time > g.local.protectUntil)); i++) await m.step(4);
for (let i = 0; i < 90 && (await B(() => g.local.alive)); i++) { await A(() => { const L = g.local, q = g.posOf(window.foe()), e = g.eyeOf(L), yaw = Math.atan2(-(q[0] - e[0]), -(q[2] - e[2])); g.view.yaw = yaw; g.view.pitch = 0; const far = Math.hypot(q[0] - e[0], q[2] - e[2]) > 1.4; g.input.keys[far ? 'add' : 'delete']('KeyW'); if (!far) g.melee(L, yaw, 0); }); await m.step(2); }
await A(() => g.input.keys.delete('KeyW')); await m.step(16); r = await m.all(() => ({ feed: document.getElementById('killfeed').innerHTML.includes(window.__t.ICONS.katana.match(/ d="([^"]+)/)[1]), taped: g.killcam.shots.some(s => s.swing), sheet: [...g.players.values()].map(p => `${p.name} ${p.kills}/${p.deaths}`).sort().join(' ') }));
ok('a katana kill counts for both, shows a katana in the feed and is on the replay tape', r.every(x => x.feed && x.taped && x.sheet === 'Ann 2/0 Bob 0/2'), r);
await m.leave(0); await m.step(60); r = await B(() => [g.isHost, g.players.size, g.match.phase, g.local.name, g.local.deaths].join(' ')); ok('the host leaves: the other one runs the match and keeps the score', r === 'true 1 play Bob 2', r);
ok('no errors', !m.log.length, m.log); console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await m.close(); process.exit(bad ? 1 : 0);
