// Regression checks: Maple Court back doors, cleared key bindings, memory between matches, grenade push, hit markers.
import puppeteer from 'puppeteer-core';
const port = process.argv[2] || '8123', U = `http://localhost:${port}/index.html?test&nopreview`;
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 90000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + n, x === undefined ? '' : JSON.stringify(x)); }, errs = [];
const open = async (url = U, ctx = b) => { const p = await ctx.newPage(); await p.setViewport({ width: 640, height: 360 }); p.on('pageerror', e => errs.push(e.message)); await p.goto(url, { waitUntil: 'load' }); return p; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let p = await open();
let r = await p.evaluate(async () => {
  document.getElementById('bots').value = 0; await window.__start('offline'); const g = window.__hoptown.game; g.forceInput = true; g.applyMatchSettings('maple', 'ffa');
  while (g.match.phase !== 'play') g.update(1 / 30);
  const L = g.local, o = [];
  for (const [x, z, yaw] of [[-3.5, 22.5, 0], [3.5, -22.5, Math.PI]]) { L.ms.pos = [x, 0, z]; L.ms.vel = [0, 0, 0]; g.view.yaw = yaw; g.input.keys.add('KeyW'); for (let i = 0; i < 40; i++) g.update(1 / 60); g.input.keys.clear(); o.push(+Math.abs(L.ms.pos[2]).toFixed(1)); }
  return o;
});
ok('you can walk in through both back doors', r.every(z => z < 18), r);

const bind = (id, code) => p.evaluate((id, code) => { document.querySelector(`.kb[data-id="${id}"][data-slot="0"]`).click(); document.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true })); }, id, code);
const pressed = (code) => p.evaluate(async (code) => { const g = window.__hoptown.game; g.input.keys.clear(); document.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true })); return [...g.input.keys]; }, code);
await p.close(); p = await open();
await bind('grenade', 'KeyR'); await p.reload({ waitUntil: 'load' });
await p.evaluate(async () => { document.getElementById('bots').value = 0; await window.__start('offline'); window.__hoptown.game.forceInput = true; });
r = await pressed('KeyR'); ok('R still throws a grenade after a reload', r.join() === 'KeyG', r);
r = await pressed('KeyW'); ok('  other keys keep working', r.join() === 'KeyW', r);
await p.close();

p = await open();
r = await p.evaluate(async () => { const o = []; document.getElementById('bots').value = 4; for (let i = 0; i < 6; i++) { await window.__start('offline'); const g = window.__hoptown.game; g.forceInput = true; for (let k = 0; k < 10; k++) g.update(1 / 30); g.render(); const m = g.renderer.info.memory; o.push([m.geometries, m.textures]); } return o; });
// a few more each time is fine: bots bring new skins and guns, and those are cached for reuse
ok('starting match after match does not pile up memory', r[5][0] - r[1][0] < 60 && r[5][1] - r[1][1] < 10, r);

r = await p.evaluate(async () => {
  document.getElementById('bots').value = 5; document.querySelector('#mode-seg [data-m="tdm"]').click(); await window.__start('offline'); const g = window.__hoptown.game, L = g.local, o = {}; g.forceInput = true;
  while (g.match.phase !== 'play') g.update(1 / 30);
  const all = [...g.players.values()], en = all.find(x => g.isEnemy(L, x)), mate = all.find(x => x !== L && !g.isEnemy(L, x));
  const blast = (t, prot) => { if (!t.alive) g.spawn(t); t.hp = 1000; t.protectUntil = prot ? g.time + 5 : 0; t.ms.vel = [0, 0, 0]; const q = t.ms.pos; g.explode([q[0] + 1, q[1] + 0.3, q[2]], L.id); return +Math.hypot(...t.ms.vel).toFixed(1); };
  o.mate = blast(mate, false); o.prot = blast(en, true); o.enemy = blast(en, false); o.self = blast(L, true); L.hp = 100;
  let marks = []; g.hud.hitmarker = (h, k) => marks.push(k);
  const hit = (prot, hp, dmg) => { if (!en.alive) g.spawn(en); en.hp = hp; en.protectUntil = prot ? g.time + 5 : 0; marks = []; g.applyHit(L, en, dmg, false, 'rifle'); return marks; };
  o.markProt = hit(true, 100, 200); o.markHit = hit(false, 100, 20); o.markKill = hit(false, 100, 200);
  g.applyMatchSettings('saltworks', 'plant'); while (!g.plant || g.plant.ph !== 'live') g.update(1 / 30);
  const e2 = [...g.players.values()].find(x => g.isEnemy(L, x) && x.alive); e2.protectUntil = 0; e2.hp = 30; e2.armour = 100; marks = []; g.applyHit(L, e2, 40, false, 'rifle'); o.armour = { marks, alive: e2.alive };
  return o;
});
ok('a grenade does not push teammates', r.mate === 0, r.mate); ok('  or protected enemies', r.prot === 0, r.prot);
ok('  it still pushes enemies and yourself', r.enemy > 3 && r.self > 3, [r.enemy, r.self]);
ok('no marker on a protected enemy', r.markProt.length === 0, r.markProt);
ok('  a hit and a kill still show', r.markHit.join() === 'false' && r.markKill.join() === 'true', [r.markHit, r.markKill]);
ok('  no kill marker when armour saves them', r.armour.alive && r.armour.marks.join() === 'false', r.armour);
await p.close();

// online: a fresh spawn is known to be protected on the other side too, until they shoot
const room = 'FIX' + Math.floor(Math.random() * 1e6), pages = [];
for (let i = 0; i < 2; i++) { const q = await open(`${U}&local=1&room=${room}`); pages.push(q); await q.evaluate(async (room) => { document.getElementById('bots').value = 0; document.getElementById('room').value = room; await window.__start('online'); window.__hoptown.game.forceInput = true; }, room); }
const [A, B] = pages; const G = (q, f, a) => q.evaluate(`(${f})(window.__hoptown.game, ${JSON.stringify(a)})`);
for (let i = 0; i < 60 && !(await G(A, g => g.players.size === 2 && g.match.phase === 'play')); i++) await sleep(250);
await A.bringToFront(); await G(B, g => { g.spawn(g.local); }); await sleep(150);
const probe = (g) => { const o = [...g.players.values()].find(x => !x.isLocal); const m = []; const h = g.hud.hitmarker; g.hud.hitmarker = (a, k) => m.push(k); const send = g.net.send; g.net.send = () => {}; g.applyHit(g.local, o, 10, false, 'rifle'); g.net.send = send; g.hud.hitmarker = h; return m.length; };
r = await G(A, probe); ok('online: no marker on a freshly spawned player', r === 0, r);
await G(B, g => { g.fire(g.local, 0, 0, 0, g.eyeOf(g.local)); }); await sleep(200);
r = await G(A, probe); ok('online: marker is back once they shoot', r === 1, r);
ok('no errors', !errs.length, errs);
console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
