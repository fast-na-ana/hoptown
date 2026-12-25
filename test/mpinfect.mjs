// Infection v2 over the local transport: host + client. Rounds, team flips, parts and points must sync.
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
async function open(name) {
  const p = await b.newPage(); await p.setViewport({ width: 900, height: 560 });
  p.on('pageerror', e => errs.push(name + ': ' + e.message + ' ' + (e.stack || '').split('\n')[1]));
  await p.goto('http://localhost:8123/index.html?test&local=1&nopreview', { waitUntil: 'load' });
  await p.evaluate((n) => { document.getElementById('name').value = n; document.getElementById('room').value = 'INFV2'; document.getElementById('bots').value = 3;
    document.querySelector('#mode-seg [data-m="infect"]').click(); }, name);
  await p.evaluate(() => window.__start('online'));
  return p;
}
const H = await open('Hana');
await new Promise(r => setTimeout(r, 1500));
const C = await open('Cleo');
await new Promise(r => setTimeout(r, 6000));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const st = (p) => p.evaluate(() => { const g = window.__hoptown.game, I = g.modeCtl; return {
  host: g.isHost, map: g.mapId, mode: g.mode, phase: g.match.phase, r: I.st.r, ph: I.st.ph, t: Math.round(I.st.t),
  teams: [...g.players.values()].map(p => `${p.name}:${p.team}/${p.side0 || '-'}:${p.mpts || 0}`).sort().join(' '),
  gen: I.st.gen ? I.st.gen.parts.map(q => q.s).join(',') + ' d' + I.st.gen.d : null, card: (document.getElementById('objcard').innerText || '').replace(/\s+/g, ' ').slice(0, 60) }; });
const host = (await st(H)).host ? H : C, cli = host === H ? C : H;
await host.evaluate(() => { const g = window.__hoptown.game; for (const bt of g.bots) bt.think = () => { bt.target = null; bt.path = []; }; window.__speed = 4; });
await cli.evaluate(() => { window.__speed = 4; });
// wait for round 1 live on the host
await host.evaluate(async () => { const g = window.__hoptown.game, I = g.modeCtl; const t0 = performance.now(); while (!(I.st.ph === 'live') && performance.now() - t0 < 60000) await new Promise(r => setTimeout(r, 50)); });
await sleep(1500);
const h1 = await st(host), c1 = await st(cli);
console.log('R1 host', JSON.stringify(h1)); console.log('R1 cli ', JSON.stringify(c1));
const c = {};
c.sameMap = h1.map === 'hollowpines' && c1.map === 'hollowpines';
c.roundSync = c1.r === 0 && c1.ph === 'live';
c.teamsSync = h1.teams.replace(/:\d+/g, '') === c1.teams.replace(/:\d+/g, '');
// host turns the client's player (if a survivor) via an infected bot, else turns a survivor bot
const turned = await host.evaluate(async () => {
  const g = window.__hoptown.game, all = [...g.players.values()];
  const z = all.find(p => p.team === 'B'), v = all.find(p => p.team === 'A' && !p.isLocal && !p.isBot) || all.find(p => p.team === 'A' && p.isBot);
  g.kill(v, z.id, 'knife'); return v.name;
});
await sleep(1500);
const c2 = await st(cli);
c.turnSync = c2.teams.includes(`${turned}:B/A`);
// jump to round 3 and move a survivor bot onto a part
await host.evaluate(async () => { const g = window.__hoptown.game, I = g.modeCtl; I._startRound(2); const t0 = performance.now(); while (I.st.ph !== 'live' && performance.now() - t0 < 30000) await new Promise(r => setTimeout(r, 50));
  const s = [...g.players.values()].find(p => p.team === 'A' && p.isBot) || [...g.players.values()].find(p => p.team === 'A');
  const q = I.st.gen.parts[0]; s.ms.pos = [q.pos[0], q.pos[1] + 0.05, q.pos[2]]; s.ms.vel = [0, 0, 0];
  const t1 = performance.now(); while (q.s !== 'carried' && performance.now() - t1 < 5000) await new Promise(r => setTimeout(r, 30)); });
await sleep(1800);
const h3 = await st(host), c3 = await st(cli);
console.log('R3 host', JSON.stringify(h3)); console.log('R3 cli ', JSON.stringify(c3));
c.round3 = c3.r === 2 && c3.ph === 'live';
c.partSync = h3.gen && c3.gen && h3.gen.startsWith('carried') && c3.gen.startsWith('carried');
c.cardCli = /generator/i.test(c3.card);
// round 3 ends by timeout -> infected win; the points reach the client
await host.evaluate(async () => { const I = window.__hoptown.game.modeCtl; I.st.t = 0.2; const t0 = performance.now(); while (I.st.ph !== 'post' && performance.now() - t0 < 8000) await new Promise(r => setTimeout(r, 30)); });
await sleep(1500);
const h4 = await st(host), c4 = await st(cli);
console.log('end host', h4.teams); console.log('end cli ', c4.teams);
c.pointsSync = h4.teams === c4.teams && /:1/.test(h4.teams);
c.postSync = c4.ph === 'post';
console.log(JSON.stringify(c), Object.values(c).every(Boolean) ? 'PASS' : 'FAIL');
console.log('ERR', [...new Set(errs)].slice(0, 8));
await b.close();
