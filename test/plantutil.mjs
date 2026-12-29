// Plant & Defuse extras: smoke, flash, one blink a round, guns on the floor, asking the team for a gun, bots that spread out, 1 v n, the round card.
// And in every other mode: two grenades per life that never come back until you respawn.
import { launch, page } from './step-lib.mjs';
const b = await launch(); let bad = 0; const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, typeof x === 'string' ? x : JSON.stringify(x)); };
const plant = async () => {
  const p = await page(b, { w: 640, h: 360 }); await p.start({ mode: 'plant', map: 'saltworks', bots: 7 });
  await p.evaluate(() => {
    for (const q of g.bots) q.think = q.step = () => { };
    const L = g.local, n = [-6, 0, 42], d = [-0.9239, 0, -0.3827]; window.L = L; window.P = g.plant; window.n = n; window.d = d;
    window.foes = g.bots.filter(b => b.p.team !== L.team).map(b => b.p); window.mates = g.bots.filter(b => b.p.team === L.team).map(b => b.p);
    window.at = (k, y = 0.05) => [n[0] + d[0] * k, n[1] + y, n[2] + d[2] * k]; window.put = (q, k) => { q.ms.pos = at(k); q.ms.vel = [0, 0, 0]; q.prevPos = [...q.ms.pos]; };
    window.until = (f, s = 40) => { for (let i = 0; i < s * 30 && !f(); i++) __step(1 / 30, 1 / 30); return f(); };
    window.live = () => { until(() => P.ph === 'live', 60); P.t = 90; foes.forEach((f, i) => { put(f, 9 + i * 1.5); f.yaw = 1.178 + Math.PI; }); mates.forEach((m, i) => put(m, -2 - i)); put(L, 0); g.view.yaw = 1.178; g.view.pitch = 0; L.yaw = 1.178; L.pitch = 0; };
  }); return p;
};
const buying = async () => {
  const p = await plant(); const r = await p.evaluate(() => {
    const i = (id) => P.buyItems(L).findIndex(x => x.id === id), m = mates[0], o = {}; L.money = 9000; m.money = 100; for (const q of [L, m]) P._resetInv(q);
    for (const id of ['smoke', 'smoke', 'flash', 'flash', 'flash', 'nade', 'nade', 'nade']) P.buy(L, i(id)); o.caps = [L.smokes, L.flashes, L.nades]; o.paid = 9000 - L.money;
    // m asks for a rifle: nothing happens until somebody says yes, and then that somebody pays
    P.askAt = 1e9; const before = L.money; P.accept(L, m.id); o.unasked = [m.inv.primary, before - L.money]; P.hostAsk(m, i('rifle')); g.setPanel('buy'); __step(0.2); const give = document.querySelector('.gp-give'); o.button = give.textContent; o.rows = document.querySelectorAll('.gp-mate').length; give.click(); __step(0.2);
    o.gift = [m.inv.primary, m.weapon, L.inv.primary, before - L.money, m.money, P.asks.size, !!document.querySelector('.gp-give')];
    P.hostAsk(m, i('sniper')); L.money = 4000; __step(0.2); const poor = document.querySelector('.gp-give'); o.poor = [poor.disabled, poor.textContent]; P.accept(L, m.id); o.poor.push(m.inv.primary, L.money); P.hostAsk(m, i('sniper')); o.back = P.asks.size; L.money = 9000;
    P.hostAsk(foes[0], i('smg')); const f0 = foes[0].inv.primary; P.accept(L, foes[0].id); o.foe = [foes[0].inv.primary === f0, L.money]; P.hostAsk(m, i('armour')); o.gear = P.asks.has(m.id);
    // I ask with the button on the card; a bot with money to spare answers, and only a bot of my team
    P.asks.clear(); mates.forEach(q => { q.money = 0; q.inv.primary = 'smg'; }); mates[1].money = 3000; L.money = 100; L.inv.primary = null; __step(0.2); document.querySelector('.gp-item[data-i="6"] .gp-req').click(); __step(0.2); o.mine = [P.asks.get(L.id) === 6, document.querySelector('.gp-item[data-i="6"] .gp-req').textContent]; P.t = 9; P.askAt = 0; __step(2.5); o.got = [L.inv.primary, L.money, mates[1].money];
    g.setPanel(null); live(); P.t = 90; const b3 = L.money; o.late = P.hostAsk(m, i('rifle')); return o;
  });
  ok('one smoke, two flashes, two frags at most', JSON.stringify(r.caps) === '[1,2,2]' && r.paid === 1300, r); ok('nothing is bought for somebody who did not ask', !r.unasked[0] && r.unasked[1] === 0, r.unasked);
  ok('a request shows a button', /^Buy for .+\$2700$/.test(r.button) && r.rows === 3, r.button); ok('yes: they get the gun, I pay', r.gift[0] === 'rifle' && r.gift[1] === 'rifle' && r.gift[2] === null && r.gift[3] === 2700 && r.gift[4] === 100 && r.gift[5] === 0 && !r.gift[6], r.gift);
  ok('not without the money', r.poor[0] && /4200/.test(r.poor[1]) && r.poor[2] === 'rifle' && r.poor[3] === 4000, r.poor); ok('asking again takes it back', r.back === 0); ok('nothing for the enemy, guns only', r.foe[0] && r.foe[1] === 9000 && !r.gear, r.foe);
  ok('my own request', r.mine[0] && r.mine[1] === 'Requested', r.mine); ok('a bot with money says yes', r.got[0] === 'rifle' && r.got[1] === 100 && r.got[2] === 300, r.got); ok('no requests after the buy time', r.late === false); ok('no errors (buying)', !p.errs.length, p.errs); await p.close();
};
// Bots don't walk in one bunch: their own ways to the site, both sites covered, and one grenade doesn't get three of them
const spread = async (map) => {
  const p = await page(b, { w: 320, h: 180 }); await p.start({ mode: 'plant', map, bots: 8 }); const r = await p.evaluate(() => {
    g.requestAfk(g.local.id, true); const n = (t) => g.bots.filter(b => b.p.team === t); while (Math.abs(n('A').length - n('B').length) > 1) { const m = n('A').length > n('B').length ? 'A' : 'B'; n(m)[0].p.team = m === 'A' ? 'B' : 'A'; }
    const P = g.plant, T = P.tac, D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), o = { n: 0, bunch: 0, ways: [], homes: 0, rounds: 0 };
    while (o.rounds < 8) {
      P._startRound(); while (P.ph !== 'live') __step(0.2, 1 / 30); o.rounds++; let age = 0; __step(1, 1 / 30); o.ways.push(new Set([...T.lanes.values()].map(l => l.list.slice(0, -3).join())).size); if (new Set(T.home.values()).size === 2) o.homes++;
      while (P.ph === 'live' && age < 30) { __step(0.25, 1 / 30); age += 0.25; if (age < 4) continue; for (const t of 'AB') { const m = g.bots.filter(b => b.p.team === t && b.p.alive).map(b => b.p.ms.pos); if (m.length < 3) continue; o.n++; if (m.some(q => m.filter(r => D(q, r) < 6.8).length > 2)) o.bunch++; } }
    } return o;
  });
  ok(map + ': three or more ways to go in', r.ways.every(w => w >= 3), r.ways); ok(map + ': both sites have somebody', r.homes === r.rounds); ok(map + ': one grenade rarely reaches three', r.bunch / r.n < 0.2, `${Math.round(r.bunch / r.n * 100)}% of ${r.n}`); ok(map + ': no errors', !p.errs.length, p.errs); await p.close();
};
const throwing = async () => {
  const p = await plant(); const r = await p.evaluate(() => {
    const o = {}, eye = () => g.eyeOf(L), chest = (q) => [q.ms.pos[0], q.ms.pos[1] + 1.3, q.ms.pos[2]]; live(); const f = foes[2]; o.clear = g.sees(eye(), chest(f));
    L.inv.smokes = L.smokes = 1; g.input.pressed.add('Digit4'); __step(1 / 60); o.thrown = [L.smokes, g.projectiles.filter(x => x.kind === 'smoke').length]; g.projectiles.forEach(x => x.dead = true); __step(0.1);
    g.util.pop('smoke', at(6, 0.3), L.id); __step(1); o.smoke = [g.sees(eye(), chest(f)), g.world.lineOfSight(eye(), chest(f))]; f.isBot && (o.near = g.sees(eye(), at(1.5, 1.3))); const B = g.bots.find(x => x.p === f), th = Object.getPrototypeOf(B).think; put(L, 0); th.call(B, 1e6); o.botSees = B.target && B.target.id; g.minimap && (o.map = 1);
    put(L, 6); __step(0.1); o.inside = +g.util.inside([...at(6, 1.6)]).toFixed(2); __step(13.5); o.gone = [g.util.clouds.length, g.util.mesh.visible]; put(L, 0); __step(0.1); o.again = g.sees(eye(), chest(f));
    // flash: me and the enemies who can see it, not my team, not through a wall, less when looking away
    const all = () => [...g.players.values()].forEach(q => q.blindTo = 0); all(); foes[0].yaw = 1.178 + Math.PI; foes[1].yaw = 1.178; mates[0].yaw = 1.178; g.util.pop('flash', at(5, 0.5), L.id); o.flash = { me: +(L.blindTo - g.time).toFixed(1), facing: +(foes[0].blindTo - g.time).toFixed(1), away: +(foes[1].blindTo - g.time).toFixed(1), mate: mates.some(m => m.blindTo > 0) };
    __step(0.1); o.white = +document.getElementById('flash').style.opacity; B.nextThink = 0; const B0 = g.bots.find(x => x.p === foes[0]); th.call(B0, 1e6); o.dazed = B0.target; __step(3.5); o.after = +document.getElementById('flash').style.opacity;
    all(); g.util.pop('flash', [at(5)[0], 30, at(5)[2]], foes[0].id); o.roof = L.blindTo || 0; g.view.yaw = L.yaw = 1.178 + Math.PI; __step(0.05); all(); g.util.pop('flash', at(5, 0.5), foes[0].id); o.turned = +(L.blindTo - g.time).toFixed(1); return o;
  });
  ok('4 throws the smoke', r.thrown[0] === 0 && r.thrown[1] === 1, r.thrown); ok('smoke hides, walls did not', r.clear && !r.smoke[0] && r.smoke[1]); ok('in front of the smoke you still see', r.near); ok('bots do not see through smoke either', r.botSees !== 'local', r.botSees); ok('standing in it', r.inside === 1, r.inside); ok('smoke clears', !r.gone[0] && !r.gone[1] && r.again);
  ok('flash blinds me and those who face it', r.flash.me > 2.5 && r.flash.facing > 2.3 && r.flash.away < 1.4 && !r.flash.mate, r.flash); ok('white screen that clears', r.white > 0.95 && r.after < 0.05, [r.white, r.after]); ok('a blinded bot has no target', !r.dazed); ok('not through a roof, little when turned away', !r.roof && r.turned < 1.4, [r.roof, r.turned]); ok('no errors (throwing)', !p.errs.length, p.errs); await p.close();
};
const guns = async () => {
  const p = await plant(); const r = await p.evaluate(() => {
    const o = {}, D = P.drops; live(); L.inv.primary = null; L.inv.armour = L.armour = 37; L.weapon = 'pistol'; foes[0].inv.primary = 'sniper'; foes[1].inv.primary = 'shotgun'; foes[2].inv.primary = null; foes[2].inv.secondary = 'hcannon'; const pos = foes.map(f => [...f.ms.pos]);
    g.kill(foes[0], L.id, 'pistol', false); g.kill(foes[1], L.id, 'pistol', false); g.kill(foes[2], L.id, 'pistol', false); __step(0.2); o.list = D.list.map(x => x.w);
    L.ms.pos = [pos[0][0], pos[0][1], pos[0][2]]; L.prevPos = [...L.ms.pos]; __step(0.3); o.walk = [L.inv.primary, L.weapon, L.armour]; L.mag.sniper = 2;
    L.ms.pos = [pos[1][0], pos[1][1], pos[1][2]]; L.prevPos = [...L.ms.pos]; __step(0.3); o.keep = L.inv.primary; o.prompt = document.getElementById('prompt').textContent; const near = D.near(L); g.input.pressed.add('KeyF'); __step(0.1); o.swap = [near && near.w, L.inv.primary]; o.left = D.list.find(x => x.w === 'sniper' && x.m === 2) ? 1 : 0; o.count = D.list.length; o.drawn = D.vis.size;
    g.kill(foes[3], L.id, 'pistol', false); until(() => P.ph === 'buy', 20); o.next = [D.list.length, D.vis.size, L.inv.primary]; return o;
  });
  ok('the dead leave their guns', r.list.join() === 'sniper,shotgun,hcannon', r.list); ok('empty hands: walk over it, armour untouched', r.walk[0] === 'sniper' && r.walk[1] === 'sniper' && r.walk[2] === 37, r.walk); ok('F swaps, the old gun stays there with its rounds', r.keep === 'sniper' && r.swap[1] === r.swap[0] && r.swap[1] !== 'sniper' && r.left === 1, r); ok('prompt names it', /to take the/.test(r.prompt), r.prompt); ok('drawn', r.drawn === r.count); ok('gone next round, mine is kept', r.next[0] === 0 && r.next[1] === 0 && r.next[2] === r.swap[1], r.next); ok('no errors (guns)', !p.errs.length, p.errs); await p.close();
};
const moments = async () => {
  const p = await plant(); const r = await p.evaluate(() => {
    const o = {}, card = () => document.getElementById('roundcard'); live(); __step(4); mates.forEach(m => g.kill(m, foes[0].id, 'rifle', false)); __step(0.1); o.last = document.getElementById('announce').textContent; o.solo = P.lone[L.team];
    foes.forEach(f => { __step(0.3); g.kill(f, L.id, 'pistol', true); }); __step(0.2); o.end = P.last; o.card = card().textContent; o.shown = card().style.display; __step(1.4); o.replay = g.killcam.active && g.killcam.active.final; const yaw = g.view.yaw; g.input.keys.add('KeyW'); const at0 = [...L.ms.pos]; __step(0.5); g.input.keys.delete('KeyW'); o.still = Math.hypot(L.ms.pos[0] - at0[0], L.ms.pos[2] - at0[2]); o.clutch = L.mClutch;
    until(() => P.ph === 'buy', 20); o.off = [card().style.display, !!g.killcam.active]; live(); L.blinks = 1; const q = () => { g.input.pressed.add('KeyQ'); __step(0.2); }; o.b0 = L.blinks; q(); __step(0.8); q(); __step(0.3); o.b1 = [L.blinks, !!L.blink]; __step(6); q(); o.b2 = [L.blinks, !!L.blink, document.getElementById('ab-blink-sub').textContent];
    // the last ten seconds of the charge
    P.ch = { s: 'planted', c: null, p: at(3), site: 'A' }; P.ph = 'planted'; P.planted = true; P.t = 9.5; put(L, 1); __step(0.1); o.urgent = document.getElementById('plantbar').className; P.t = 3; __step(0.1); o.warn = document.getElementById('prompt').textContent; return o;
  });
  ok('1 v 4 is announced', /1 V 4/.test(r.last) && r.solo && r.solo.n === 4, r.last); ok('winning it is the round card', r.end.m === 'local' && r.end.n === 4 && r.shown === 'block' && /Clutch/.test(r.card), r.card); ok('the last kill is shown again and nobody moves', r.replay === 'round' && r.still < 0.05, [r.replay, r.still]); ok('counted for the awards', r.clutch === 4); ok('card and replay gone next round', r.off[0] === 'none' && !r.off[1]);
  ok('one blink a round', r.b0 === 1 && r.b1[0] === 0 && r.b2[0] === 0 && !r.b2[1] && /one per round/.test(r.b2[2]), r); ok('last ten seconds stand out', /last/.test(r.urgent)); ok('told to get away', /clear/i.test(r.warn), r.warn); ok('no errors (moments)', !p.errs.length, p.errs); await p.close();
};
const other = async (mode) => {
  const p = await page(b, { w: 640, h: 360 }); await p.start({ mode, bots: 3 }); const r = await p.evaluate(() => {
    for (const q of g.bots) q.think = q.step = () => { }; const L = g.local, o = {}; L.protectUntil = 1e9; o.start = L.nades; const t = () => { g.input.pressed.add('KeyG'); __step(0.4); }; t(); t(); t(); o.used = [L.nades, g.projectiles.length]; o.tiles = ['nade', 'smoke', 'flash'].map(id => document.getElementById('ab-' + id).classList.contains('off') || getComputedStyle(document.getElementById('ab-' + id)).display === 'none'); __step(25); o.wait = L.nades; o.sub = document.getElementById('ab-nade-sub').textContent; g.input.pressed.add('Digit4'); __step(0.1); o.noSmoke = g.projectiles.length;
    L.protectUntil = 0; g.kill(L, g.bots[0].p.id, 'rifle', false); for (let i = 0; i < 300 && !L.alive; i++) __step(0.1); o.back = [L.alive, L.nades]; o.bot = g.bots.map(q => q.p.nades); return o;
  });
  ok(`${mode}: two grenades, no more until you respawn`, r.start === 2 && r.used[0] === 0 && r.wait === 0 && r.back[0] && r.back[1] === 2, r); ok(`${mode}: no smoke or flash here`, !r.tiles[0] && r.tiles[1] && r.tiles[2] && r.noSmoke === 0, r.tiles); ok(`no errors (${mode})`, !p.errs.length, p.errs); await p.close();
};
const only = process.argv[2], T = { buying, spread: () => Promise.all(['saltworks', 'sunstone'].map(spread)), throwing, guns, moments, other: () => Promise.all(['ffa', 'ctf'].map(other)) };
await Promise.all(Object.entries(T).filter(([k]) => !only || k === only).map(async ([k, f]) => { try { await f(); } catch (e) { bad++; console.log('FAIL', k, e.message.slice(0, 300)); } }));
await b.close(); console.log(bad ? bad + ' failed' : 'all fine'); process.exit(bad ? 1 : 0);
