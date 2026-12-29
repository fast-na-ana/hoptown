// The extras of Plant & Defuse with real players online: what a guest buys (also for a teammate) is in everybody's books,
// smokes and flashes open on every screen, one blink a round, the dead leave their guns, 1 v n and the card at the end.
//   node test/mpplantutil.mjs
import { Match } from './match-lib.mjs';
let bad = 0; const ok = (what, x, more = '') => { if (!x) bad++; console.log(x ? 'ok  ' : 'FAIL', what, typeof more === 'string' ? more : JSON.stringify(more)); };
const names = ['Ann', 'Bob', 'Cem', 'Dee'], m = await Match.start({ names, map: 'drill', mode: 'plant', bots: 0, lag: [40, 60, 80, 50], goals: 2, rules: { time: 90, limit: 5 } }); ok('the match starts', await m.ready());
const same = (l) => new Set(l.map(x => JSON.stringify(x))).size === 1, until = async (f, secs, ...a) => { for (let t = 0; t < secs * 10; t++) { if ((await m.all(f, ...a)).every(Boolean)) return true; await m.step(2); } return false; };
const books = () => m.all(() => [...g.players.values()].map(p => [p.name, p.money, ...Object.values(p.inv).map(v => (typeof v === 'string' ? v : +v))].join(' ')).sort());
await m.all(() => { g.forceInput = true; }); const team = await m.P[0].evaluate((ids) => ids.map(id => g.players.get(id).team), m.ids), of = (t) => [0, 1, 2, 3].filter(i => team[i] === t), mine = of(team[1]), foes = of(team[1] === 'A' ? 'B' : 'A'), mate = mine.find(i => i !== 1);
ok('two against two', mine.length === 2 && foes.length === 2, team); const item = (i, id) => m.P[i].evaluate(id => g.plant.buyItems(g.local).findIndex(x => x.id === id), id), buy = async (i, id) => m.P[i].evaluate(k => g.plant.buy(g.local, k), await item(i, id));

// round 1: a guest buys, also for a teammate
await buy(1, 'smoke'); await buy(1, 'flash'); await buy(1, 'smoke'); await m.step(30); let s = await books(), me = (r) => r.find(x => x.startsWith('Bob')); const left = await m.P[1].evaluate(() => [g.local.smokes, g.local.flashes, g.local.money]);
ok('one smoke (not two) and a flash, the same in all books', same(s) && left[0] === 1 && left[1] === 1 && left[2] < 800, [left, me(s[0])]);
const pistol = await item(foes[1], 'mpistol'); await m.P[foes[1]].evaluate(i => g.plant.ask(g.local, i), pistol); await m.step(20);
ok('a teammate asks for a gun, everybody sees it', (await m.all(([id, i]) => g.plant.asks.get(id) === i, [m.ids[foes[1]], pistol])).every(Boolean)); await m.P[mine[0]].evaluate(id => g.plant.accept(g.local, id), m.ids[foes[1]]); await m.step(20); const s2 = await books(); ok('the other team can not say yes', same(s2) && JSON.stringify(s2[0]) === JSON.stringify(s[0]));
await m.P[foes[0]].evaluate(id => g.plant.accept(g.local, id), m.ids[foes[1]]); await m.step(30); s = await books(); const [a, b] = foes.map(i => s[0].find(x => x.startsWith(names[i])).split(' ')); ok('the teammate says yes: one pays, the other one has it', same(s) && +a[1] === 200 && +b[1] === 800 && b[3] === 'mpistol' && await m.P[foes[1]].evaluate(() => g.local.weapon === 'mpistol' && !g.plant.asks.size), [a, b]);

// thrown things
ok('live', await until(() => g.plant.ph === 'live', 30)); const thrown = await m.P[1].evaluate(() => { g.view.pitch = 0.9; return [g.throwGrenade(g.local, g.view.yaw, 0.9, 'smoke'), g.throwGrenade(g.local, g.view.yaw, 0.9, 'smoke'), g.local.smokes]; });
ok('the smoke is thrown once', thrown[0] === true && !thrown[1] && thrown[2] === 0, thrown); ok('and opens on every screen', await until(() => g.util.clouds.length === 1, 8)); const at = await m.all(() => g.util.clouds[0].c.map(v => +v.toFixed(1))); ok('in the same place', same(at), at[0]);
await m.all(() => { window.__pops = 0; const o = g.util.pop.bind(g.util); g.util.pop = (k, ...a) => { if (k === 'flash') window.__pops++; return o(k, ...a); }; }); await m.P[1].evaluate(() => { g.throwGrenade(g.local, g.view.yaw, 1.4, 'flash'); }); await until(() => window.__pops > 0, 5);
const blind = await m.all(() => [window.__pops, +g.util.blind(g.local).toFixed(2)]); ok('the flash goes off once on every screen, and blinds whoever threw it at their own feet', blind.every(x => x[0] === 1) && blind[1][1] > 0.2, blind);
const blinks = await m.P[1].evaluate(() => { const n0 = g.local.blinks; g.input.pressed.add('KeyE'); return n0; }); await m.step(60); const b1 = await m.P[1].evaluate(() => { g.input.pressed.add('KeyE'); return g.local.blinks; }); await m.step(200); const b2 = await m.P[1].evaluate(() => [g.local.blinks, !!g.local.blink]); ok('one blink a round', blinks === 1 && b1 === 0 && b2[0] === 0 && !b2[1], [blinks, b1, b2]);
ok('nobody accused of anything', (await m.report()).every(x => !Object.keys(x.refused).length && !x.fouls && !x.desync), (await m.report()).map(x => x.refused));

// somebody better armed dies, the guest takes the gun and swaps back later
const rich = foes[0]; await m.pilots(); await m.all(() => { window.__rest = true; }); for (const i of foes) await m.P[i].evaluate(() => { g.ref.act(g.ref.body(g.selfId), ['D']); });   // (losing a round pays enough for a gun)
ok('a round lost, the next one begins', await until(() => g.plant.ph === 'post', 8) && await until(() => g.plant.ph === 'buy' && g.plant.round === 2 && g.local.alive, 20)); s = await books(); ok('the same books', same(s), s[0]);
const cash = await m.P[rich].evaluate(() => g.local.money); await buy(rich, 'smg'); await m.step(30); s = await m.all(id => g.players.get(id).inv.primary, m.ids[rich]); ok('an enemy buys a gun', same(s) && s[0] === 'smg', [cash, s]);
ok('live again', await until(() => g.plant.ph === 'live', 30)); const place = await m.P[rich].evaluate(() => [...g.local.ms.pos]); await m.P[rich].evaluate(() => { g.ref.act(g.ref.body(g.selfId), ['D']); }); await m.step(6);
ok('their gun lies there on every screen', await until(() => g.plant.drops.list.length === 1 && g.plant.drops.list[0].w === 'smg', 5), place); await m.P[1].evaluate(() => { window.__rest = false; });
ok('the guest walks there', await m.walk(1, place, 60)); ok('and has it: in the hands, in all books, and it is gone from the floor', await until((id) => g.players.get(id).inv.primary === 'smg' && !g.plant.drops.list.length, 6, m.ids[1]) && await m.P[1].evaluate(() => g.local.weapon === 'smg' && g.local.mag.smg > 0), await m.P[1].evaluate(() => [g.local.weapon, g.local.inv.primary, g.plant.drops.list]));
const solo = await m.all(() => g.plant.solo); ok('the one who is left hears it: 1 v 2', solo.every(x => x && x.id === m.ids[foes[1]] && x.n === 2), solo);
await m.P[foes[1]].evaluate(() => { g.ref.act(g.ref.body(g.selfId), ['D']); }); ok('the round ends', await until(() => g.plant.ph === 'post', 8)); await m.step(10); const end = await m.all(() => [g.plant.last, JSON.stringify(g.plant.score)]); ok('the same end for everybody', same(end), end[0]);
ok('next round: the gun is kept, the floor is clean', await until((id) => g.plant.ph === 'buy' && g.players.get(id).inv.primary === 'smg' && !g.plant.drops.list.length, 20, m.ids[1])); s = await books(); ok('the same books everywhere', same(s), s);
const rep = await m.report(); ok('nobody accused of anything, nothing out of step', rep.every(x => !Object.keys(x.refused).length && !x.fouls && !x.desync), rep.map(x => [x.refused, x.fouls, x.desync])); ok('no errors', !m.log.length, m.log); console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await m.close(); process.exit(bad ? 1 : 0);
