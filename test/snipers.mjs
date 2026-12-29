// Snipers FFA / TDM, and the mode picker on the home page and in the pause menu.   node test/snipers.mjs
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let bad = 0; const ok = (c, t, x = '') => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', t, c ? '' : JSON.stringify(x)); };
const errs = [], sleep = (ms) => new Promise(r => setTimeout(r, ms));
const open = async (level) => { const p = await b.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.setViewport({ width: 1280, height: 720 }); await p.goto('http://localhost:8123/index.html?test&nopreview', { waitUntil: 'load' });
  if (level) { await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('hoptown.profile')) || {}; Object.assign(d, { v: 2, xp: 2e6 }); localStorage.setItem('hoptown.profile', JSON.stringify(d)); localStorage.removeItem('hoptown.loadout'); }); await p.reload({ waitUntil: 'load' }); }
  return p; };

const menu = async () => {
  const p = await open();
  const at = () => p.evaluate(() => { const g = document.querySelector('#mode-seg .mglide').getBoundingClientRect(), o = document.querySelector('#mode-seg .on'), r = o.getBoundingClientRect(); return { m: o.dataset.m, n: document.querySelectorAll('#mode-seg .on').length, off: Math.max(Math.abs(g.x - r.x), Math.abs(g.y - r.y), Math.abs(g.width - r.width), Math.abs(g.height - r.height)) }; });
  const ids = await p.evaluate(() => [...document.querySelectorAll('#mode-seg button')].map(x => x.dataset.m)); ok(ids.length === 8, 'eight modes on offer', ids);
  for (const id of ids) { await p.click(`#mode-seg [data-m="${id}"]`); await sleep(520); const s = await at(); ok(s.m === id && s.n === 1 && s.off < 1.5, `${id}: chosen, highlight sits on it`, s); }
  await p.click('#mode-seg [data-m="ffa"]'); await sleep(30); await p.click('#mode-seg [data-m="infect"]'); await sleep(60); const mid = await at(); await p.click('#mode-seg [data-m="snipe"]'); await sleep(560); let s = await at(); ok(mid.off > 5 && s.m === 'snipe' && s.off < 1.5, 'changing your mind mid-glide still lands on the last pick', { mid, s });
  ok(await p.evaluate(() => /Longbolt/.test(document.getElementById('lo-sum').textContent) && document.querySelectorAll('#lo-sum .lo-gun').length === 2), 'the loadout box shows what the mode gives you');
  await p.keyboard.press('ArrowRight'); ok((await at()).m === 'snipetdm', 'arrow right', await at()); await p.keyboard.press('ArrowUp'); ok((await at()).m === 'tdm', 'arrow up goes to the tile above', await at());
  await sleep(450); await p.setViewport({ width: 900, height: 720 }); await sleep(200); s = await at(); ok(s.off < 1.5, 'follows a window resize', s);
  const maps = await p.evaluate(() => { document.querySelector('#mode-seg [data-m="snipe"]').click(); return Object.fromEntries([...document.querySelectorAll('#map-sel .mapbtn')].map(x => [x.dataset.map, !x.classList.contains('na')])); });
  ok(['maple', 'sunstone', 'drill', 'frostline', 'saltworks'].every(m => maps[m]) && !maps.hollowpines, 'snipers can be played on every map but Hollow Pines', maps);
  const fr = await p.evaluate(() => { document.querySelector('#map-sel [data-map="frostline"]').click(); const na = []; for (const x of document.querySelectorAll('#mode-seg button')) { document.querySelector('#map-sel [data-map="frostline"]').click(); x.click(); if (!document.querySelector('#map-sel .on').matches('[data-map="frostline"]')) na.push(x.dataset.m); } return na; });
  ok(fr.join() === 'plant,infect', 'Frostline takes every mode but Plant & Defuse and Infection', fr);
  await p.close();
};

const play = async (mode, map) => {
  const p = await open();
  const r = await p.evaluate(async (mode, map) => {
    document.getElementById('bots').value = 3; document.querySelector(`#map-sel [data-map="${map}"]`).click(); document.querySelector(`#mode-seg [data-m="${mode}"]`).click();
    await window.__start('offline'); const g = window.__hoptown.game, L = g.local, wait = (ms) => new Promise(r => setTimeout(r, ms)); g.forceInput = true; g.match.t = 0.3; while (g.match.phase !== 'play') await wait(30);
    for (const x of g.bots) { x.think = () => { }; x.step = () => { }; } L.protectUntil = 1e9; const o = { map: g.mapId, mode: g.mode, limit: g.match.killLimit, teams: g.teams };
    o.own = [L, ...g.bots.map(x => x.p)].map(q => [g.ownedWeapons(q).join('+'), q.weapon, q.nades].join(' '));
    const saved = L.loadout.primary; g.switchWeapon(L, 'rifle'); g.switchWeapon(L, 'pistol'); g.switchWeapon(L, null); o.held = L.weapon; g.switchWeapon(L, 'knife'); o.knife = L.weapon; g.switchWeapon(L, 'sniper');
    const n0 = L.nades; g.throwGrenade(L, 0, 0); o.nades = [n0, L.nades];
    g.setPanel('loadout'); await wait(200); const pn = [...document.querySelectorAll('.gp-item b')].map(x => x.textContent); o.panel = pn; g._panelPick(0); g._panelPick(3); g.setPanel(null); o.kept = [saved, L.loadout.primary, L.weapon, L.pendingLoadout];
    const foe = g.bots.map(x => x.p).find(q => g.isEnemy(L, q)); foe.protectUntil = 0; foe.hp = 100; g.applyHit(L, foe, 200, true, 'sniper'); await wait(80); o.kill = [L.kills, foe.alive, g.teamScore[L.team] || 0];
    // one short of the limit, then the kill that ends it
    if (g.teams) g.teamScore[L.team] = g.match.killLimit - 1; else L.kills = g.match.killLimit - 1;
    const foe2 = g.bots.map(x => x.p).find(q => q.alive && g.isEnemy(L, q)); foe2.protectUntil = 0; g.applyHit(L, foe2, 200, true, 'sniper'); await wait(120); o.end = [g.match.phase, g.match.winner === L.id, g.match.winnerTeam === L.team && !!L.team];
    // a rule change from the pause menu back to an ordinary mode gives the guns back
    g.applyMatchSettings(map, g.teams ? 'tdm' : 'ffa', true); await wait(300); o.after = [g.ownedWeapons(g.local).length, g.local.nades > 0, g.local.weapon]; return o;
  }, mode, map);
  const T = `${mode} on ${map}: `;
  ok(r.mode === mode && r.map === map && r.teams === (mode === 'snipetdm'), T + 'starts', r); ok(r.own[0] === 'sniper+knife sniper 0' && r.own.every(x => x === 'sniper+knife sniper 0' || x === 'dmr+knife dmr 0'), T + 'everyone, bots too, has a scoped rifle and a blade', r.own);
  ok(r.held === 'sniper' && r.knife === 'knife', T + 'no other gun can be drawn', r); ok(r.nades.join() === '0,0', T + 'no grenades', r.nades);
  ok(r.panel.length === 5 && /Longbolt/.test(r.panel[0]) && /DMR/.test(r.panel[1]), T + 'loadout panel offers the two rifles and melee weapons', r.panel); ok(r.kept[0] === r.kept[1] && r.kept[2] === 'sniper' && !r.kept[3], T + 'your own loadout is left alone', r.kept);
  ok(r.kill[0] === 1 && !r.kill[1] && (mode === 'snipe' || r.kill[2] === 1), T + 'a kill counts', r.kill); ok(r.end[0] === 'end' && (mode === 'snipe' ? r.end[1] : r.end[2]), T + 'reaching the limit wins', r.end);
  ok(r.after[0] === 3 && r.after[1] && r.after[2] !== 'knife', T + 'switching mode gives your guns back', r.after);
  await p.close();
};

const pause = async () => {
  const p = await open(); await p.evaluate(async () => { document.querySelector('#map-sel [data-map="frostline"]').click(); document.querySelector('#mode-seg [data-m="ffa"]').click(); await window.__start('offline'); window.__pause(); }); await sleep(500);
  await p.click('#pause-mode-seg [data-m="snipetdm"]'); await sleep(550);
  const s = await p.evaluate(() => { const g = document.querySelector('#pause-mode-seg .mglide').getBoundingClientRect(), r = document.querySelector('#pause-mode-seg .on').getBoundingClientRect(); return { off: Math.max(Math.abs(g.x - r.x), Math.abs(g.y - r.y)), w: r.width, over: [...document.querySelectorAll('#pause-mode-seg button')].filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.dataset.m) }; });
  ok(s.off < 1.5 && s.w > 40 && !s.over.length, 'pause menu: same picker, names fit', s); await p.screenshot({ path: 'test/shots/pause.png' });
  await p.click('#apply-match'); await sleep(600); const st = await p.evaluate(() => { const g = window.__hoptown.game; return [g.mode, g.mapId, g.local.weapon, g.isHost]; }); ok(st[0] === 'snipetdm' && st[1] === 'frostline' && st[2] === 'sniper', 'pause menu: apply starts Snipers TDM', st); await p.close();
};
// two people online: the guest picked something else, and gets the host's mode and map
const online = async () => {
  const join = async (name, map, mode) => { const p = await b.newPage(); p.on('pageerror', e => errs.push(name + ': ' + e.message)); await p.setViewport({ width: 640, height: 360 }); await p.goto('http://localhost:8123/index.html?test&local=1&nopreview', { waitUntil: 'load' });
    await p.evaluate(async (n, map, mode) => { document.getElementById('name').value = n; document.getElementById('room').value = 'SNIPE'; document.getElementById('bots').value = 0; document.querySelector(`#map-sel [data-map="${map}"]`).click(); document.querySelector(`#mode-seg [data-m="${mode}"]`).click(); await window.__start('online'); }, name, map, mode); return p; };
  const A = await join('Alice', 'frostline', 'snipe'); await sleep(2500); const B = await join('Bob', 'maple', 'ffa'); await sleep(6000);
  const st = (p) => p.evaluate(() => { const g = window.__hoptown.game; return [g.mode, g.mapId, [...g.players.values()].map(q => q.weapon).join(), g.local.nades, g.players.size].join(' '); }), both = await Promise.all([st(A), st(B)]);
  ok(both.every(x => x === 'snipe frostline sniper,sniper 0 2'), 'online: the guest plays Snipers FFA on Frostline too', both);
  for (const p of [A, B]) await p.waitForFunction(() => window.__hoptown.game.match.phase === 'play', { timeout: 20000 });
  await B.evaluate(() => { const g = window.__hoptown.game, foe = [...g.players.values()].find(q => q !== g.local); foe.protectUntil = 0; g.time; g.applyHit(g.local, foe, 200, true, 'sniper'); }); await sleep(200);
  await A.evaluate(() => { window.__hoptown.game.local.protectUntil = 0; }); await B.evaluate(() => { const g = window.__hoptown.game, foe = [...g.players.values()].find(q => q !== g.local); if (!g.local.kills) { foe.protectUntil = 0; g.applyHit(g.local, foe, 200, true, 'sniper'); } }); await sleep(1500);
  const k = await Promise.all([A, B].map(p => p.evaluate(() => [...window.__hoptown.game.players.values()].map(q => q.name + ':' + q.kills + '/' + q.deaths).sort().join(' ')))); ok(k[0] === k[1] && k[0] === 'Alice:0/0 Bob:0/0', 'online: a kill made up in the browser counts for nobody', k); await A.close(); await B.close();
};
// picking the semi-automatic: locked for beginners, at once after a spawn, next life later on, remembered, own loadout untouched
const dmr = async () => {
  const run = (p) => p.evaluate(async () => {
    document.getElementById('bots').value = 1; document.querySelector('#map-sel [data-map="frostline"]').click(); document.querySelector('#mode-seg [data-m="snipe"]').click(); await window.__start('offline');
    const g = window.__hoptown.game, L = g.local, wait = (ms) => new Promise(r => setTimeout(r, ms)), st = () => [L.weapon, g.ownedWeapons(L).join('+'), L.loadout.primary].join(' '), o = {}; for (const x of g.bots) { x.think = () => { }; x.step = () => { }; } g.forceInput = true;
    const item = async (re) => { g.setPanel('loadout'); await wait(150); const el = [...document.querySelectorAll('.gp-item')].find(x => re.test(x.textContent)), i = el.dataset.i; if (i !== undefined) g._panelPick(+i); await wait(150); const r = [i !== undefined, [...document.querySelectorAll('.gp-on b')].map(x => x.textContent).join(), /next spawn/.test(document.querySelector('.gp-head').textContent)].join('|'); g.setPanel(null); return r; };
    o.first = st(); o.pick = await item(/DMR/); o.now = st(); L.spawnT = g.time - 30; o.later = await item(/Longbolt/); o.held = st(); g.spawn(L); o.next = st(); await item(/DMR/); o.saved = JSON.parse(localStorage.getItem('hoptown.loadout')); g.applyMatchSettings('frostline', 'ffa', true); await wait(200); o.ffa = st(); return o;
  });
  const p = await open(true), r = await run(p);
  ok(r.first === 'sniper sniper+knife rifle' && r.now === 'dmr dmr+knife rifle' && /true\|.*DMR/.test(r.pick), 'Warden DMR: picked in the panel, in your hands at once', r); ok(r.later.endsWith('true') && r.held.startsWith('dmr') && r.next.startsWith('sniper'), 'Warden DMR: changing later waits for the next life', r);
  ok(r.saved.scoped === 'dmr' && r.saved.primary === 'rifle' && r.ffa.startsWith('rifle rifle+'), 'Warden DMR: remembered, and your ordinary loadout is untouched', r);
  await p.reload({ waitUntil: 'load' }); ok(await p.evaluate(() => /DMR/.test(document.getElementById('lo-sum').textContent)), 'Warden DMR: still chosen on the home page after a reload'); await p.close();
  const c = await b.createBrowserContext(), q = await c.newPage(); await q.goto('http://localhost:8123/index.html?test&nopreview', { waitUntil: 'load' }); const l = await run(q); ok(l.pick.startsWith('false') && l.now.startsWith('sniper'), 'Warden DMR: locked below level 7, like everywhere else', l); await c.close();
};
await Promise.all([menu(), play('snipe', 'frostline').then(() => play('snipetdm', 'maple')), pause()]); await online(); await dmr();
ok(!errs.length, 'no page errors', errs.slice(0, 3)); console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await b.close();
