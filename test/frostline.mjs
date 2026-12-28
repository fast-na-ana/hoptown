// FROSTLINE: long sightline, cover heights, spawn safety, routes, and bots playing it.   node test/frostline.mjs [game seconds]
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let bad = 0; const ok = (c, t, x = '') => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', t, c ? '' : JSON.stringify(x)); };
const errs = [], SECS = +(process.argv[2] || 240);
const start = async (mode, bots, speed) => {
  const p = await b.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.setViewport({ width: 480, height: 270 }); await p.goto('http://localhost:8123/index.html?test&nopreview', { waitUntil: 'load' });
  await p.evaluate(async (mode, bots, speed) => { document.getElementById('bots').value = bots; if (speed) window.__speed = speed; document.querySelector('#map-sel [data-map="frostline"]').click(); document.querySelector(`#mode-seg [data-m="${mode}"]`).click(); await window.__start('offline'); const g = window.__hoptown.game; g.forceInput = true; g.helpShown = false; g.helpUntil = Infinity; }, mode, bots, speed); return p;
};
const shape = async () => {
  const p = await start('ffa', 1), r = await p.evaluate(async () => {
    const g = window.__hoptown.game, W = g.world, M = g.map, N = M.nav, sees = (a, b) => W.lineOfSight(a, b), o = {}, xs = []; for (let x = -8.5; x <= 8.5; x += 0.5) xs.push(x);
    let open = 0, crouched = 0, n = 0; for (const a of xs) for (const c of xs) { n++; if (sees([a, 4.02, -20.2], [c, 3.95, 20.2])) open++; if (sees([a, 4.02, -20.2], [c, 3.5, 20.2])) crouched++; } o.open = +(open / n).toFixed(2); o.crouched = crouched;
    const floor = (x, z) => { let y = 0; for (const q of W.boxes) if (q.tag !== 'invisible' && x > q.min[0] && x < q.max[0] && z > q.min[2] && z < q.max[2] && q.max[1] <= 2.5) y = Math.max(y, q.max[1]); return y; };
    o.spawnSeen = 0; for (const s of M.teamSpawns.B) for (let x = -13; x <= 13; x++) for (let z = -27; z <= 18; z++) if (sees([x, floor(x, z) + 1.62, z], [s[0], 1.4, s[2]])) o.spawnSeen++;
    // every nav node stands clear and can reach every other one
    const R = 0.38; o.buried = N.nodes.filter(q => W.overlaps([q.p[0] - R, q.p[1] + 0.06, q.p[2] - R], [q.p[0] + R, q.p[1] + 1.75, q.p[2] + R])).map(q => q.id);
    const reach = (i) => { const s = new Set([i]), t = [i]; while (t.length) for (const j of N.nodes[t.pop()].links) if (!s.has(j)) { s.add(j); t.push(j); } return s.size; }; o.cut = N.nodes.filter((q, i) => reach(i) < N.nodes.length).map(q => q.id); o.nodes = N.nodes.length;
    o.badSpawns = [...M.spawns, ...M.teamSpawns.A, ...M.teamSpawns.B].filter(s => W.overlaps([s[0] - R, s[1] + 0.05, s[2] - R], [s[0] + R, s[1] + 1.8, s[2] + R])).map(String);
    o.size = [M.mmBounds.maxX - M.mmBounds.minX, M.mmBounds.maxZ - M.mmBounds.minZ].map(Math.round);
    // walk up the platform stairs, in real time
    const L = g.local; for (const x of g.bots) { x.think = () => { }; x.step = () => { }; } g.match.t = 0.2; while (g.match.phase !== 'play') await new Promise(r => setTimeout(r, 30)); L.protectUntil = 1e9; const t = async (s) => { const t0 = g.time; while (g.time - t0 < s) await new Promise(r => setTimeout(r, 16)); };
    L.ms.pos = [9.9, 0, -25.2]; L.ms.vel = [0, 0, 0]; g.view.yaw = Math.PI / 2; g.view.pitch = 0; g.input.keys.add('KeyW'); await t(0.75); g.view.yaw = Math.PI; await t(0.5); g.input.keys.delete('KeyW'); await t(0.2); o.climb = L.ms.pos.map(v => +v.toFixed(2));
    // shots: platform to platform, chest above the rail; then crouched behind it
    const foe = g.bots[0].p, shoot = async (crouch) => { foe.hp = 100; foe.alive = true; foe.protectUntil = 0; foe.ms.pos = [0, 2.4, 20.2]; foe.ms.vel = [0, 0, 0]; foe.ms.crouching = crouch; foe.ms.height = crouch ? 1.15 : 1.8; L.ms.pos = [0, 2.4, -20.2]; L.ms.vel = [0, 0, 0]; await t(0.2); L.weapon = 'sniper'; L.mag.sniper = 5; L.nextShot = 0; const e = g.eyeOf(L), y = foe.ms.pos[1] + (crouch ? 0.9 : 1.45), pitch = Math.atan2(y - e[1], 40.4); g.fire(L, Math.PI, pitch, 1, e); await t(0.1); return foe.hp; };
    o.stand = await shoot(false); return o;
  });
  ok(r.size.join() === '29,57', 'same footprint as Drill Hall', r.size); ok(r.open > 0.55, `platform to platform is open (${Math.round(r.open * 100)}% of spots, shields hide the rest)`, r.open); ok(r.crouched === 0, 'crouching behind the rail hides you from the other platform', r.crouched);
  ok(r.spawnSeen === 0, 'spawns cannot be seen from the middle or the other side', r.spawnSeen); ok(!r.badSpawns.length, 'spawns stand clear', r.badSpawns); ok(!r.buried.length && !r.cut.length, `bot routes: ${r.nodes} points, all clear and connected`, { buried: r.buried, cut: r.cut });
  ok(Math.abs(r.climb[1] - 2.4) < 0.05 && r.climb[2] > -24.6, 'the stairs lead onto the platform', r.climb); ok(r.stand < 100, 'a Longbolt shot carries from platform to platform', r.stand); await p.close();
};
const bots = async (mode, n) => {
  const p = await start(mode, n, 6), r = await p.evaluate(async (S) => {
    const g = window.__hoptown.game; g.requestAfk(g.local.id, true); const o = { stuck: [], zones: { platform: 0, west: 0, middle: 0, east: 0, base: 0 }, dist: [], n: 0 }; let last = null;
    for (const x of g.bots) { const f = x._rescue.bind(x); x._rescue = () => { o.stuck.push(x.p.ms.pos.map(v => +v.toFixed(1)).join(' ')); f(); }; }
    const f = g.applyHit.bind(g); g.applyHit = (a, v, ...q) => { const was = v.alive, d = Math.hypot(...g.posOf(a).map((c, i) => c - g.posOf(v)[i])); f(a, v, ...q); if (was && !v.alive && a !== v) o.dist.push(Math.round(d)); };
    const t0 = g.time; while (g.time - t0 < S) { for (const x of g.bots) if (x.p.alive) { const [a, y, c] = x.p.ms.pos; o.n++; o.zones[Math.abs(c) > 19.4 ? (y > 2.2 ? 'platform' : 'base') : a < -9.6 ? 'west' : a > 9.6 ? 'east' : 'middle']++; } await new Promise(r => setTimeout(r, 60)); }
    for (const k in o.zones) o.zones[k] = Math.round(o.zones[k] / o.n * 100); o.dist.sort((a, b) => a - b); o.kills = o.dist.length; o.median = o.dist[o.dist.length >> 1]; o.far = o.dist.filter(d => d > 25).length; delete o.dist; return o;
  }, SECS);
  console.log('    ', mode, n, 'bots,', SECS, 's:', JSON.stringify(r)); ok(r.kills > 5, mode + ': bots find each other', r.kills); ok(r.stuck.length <= 4, mode + ': bots rarely get stuck (Drill Hall: 5 to 8 times)', r.stuck); ok(Object.values(r.zones).every(v => v > 0), mode + ': every part of the map gets used', r.zones); await p.close();
};
await Promise.all([shape(), bots(process.argv[3] || 'ffa', 4), bots(process.argv[4] || 'snipetdm', 5)]);
ok(!errs.length, 'no page errors', errs.slice(0, 3)); console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await b.close();
