// Infection v2: 5-round match on Hollow Pines with frozen bots, objectives driven by teleporting players.
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
const errs = []; p.on('pageerror', e => errs.push(e.message + ' ' + (e.stack || '').split('\n')[1]));
await p.goto('http://localhost:8123/index.html?test&nopreview', { waitUntil: 'load' });
const shot = (n) => p.screenshot({ path: `test/shots/inf-${n}.png` });
await p.evaluate(async () => {
  document.getElementById('bots').value = 6;
  document.querySelector('#mode-seg [data-m="infect"]').click();
  await window.__start('offline');
  const g = window.__hoptown.game; g.forceInput = true; g.helpShown = false; g.helpUntil = Infinity;
  for (const bt of g.bots) bt.think = () => { bt.target = null; bt.path = []; };
  window.__speed = 6;
  window.T = {
    g, I: g.modeCtl, L: g.local,
    wait: async (s) => { const t0 = g.time; while (g.time - t0 < s) await new Promise(r => setTimeout(r, 10)); },
    until: async (fn, s = 30) => { const t0 = g.time; while (!fn() && g.time - t0 < s) await new Promise(r => setTimeout(r, 10)); return fn(); },
    all: () => [...g.players.values()],
    go: (pl, pos) => { pl.ms.pos = [pos[0], pos[1] + 0.05, pos[2]]; pl.ms.vel = [0, 0, 0]; },
  };
});
const R = {};
// ---- round 1
R.r1 = await p.evaluate(async () => {
  const { g, I, wait, until, all } = T; const c = {};
  c.map = g.mapId;
  await until(() => g.match.phase === 'play', 40);
  c.pre = I.st.ph === 'pre' && I.st.r === 0;
  const inf = all().filter(p => p.team === 'B'), sur = all().filter(p => p.team === 'A');
  c.split = `${sur.length}/${inf.length}`;                         // 7 players -> 2 infected (round(2.1))
  c.splitOk = inf.length === 2 && sur.length === 5;
  c.infectedInCorners = inf.every(p => Math.abs(p.ms.pos[0]) > 35 && Math.abs(p.ms.pos[2]) > 26);
  c.frozen = inf.every(p => g.frozenFor(p));
  const z0 = inf[0].ms.pos.slice(); await wait(1); c.heldStill = Math.hypot(inf[0].ms.pos[0] - z0[0], inf[0].ms.pos[2] - z0[2]) < 0.05;
  c.noDamagePre = (() => { const s = sur.find(x => x.isBot); const hp = s.hp; g.damage(s, 50, inf[0].id, 'knife', false, null); return s.hp === hp; })();
  await until(() => I.st.ph === 'live', 15);
  c.live = I.st.ph === 'live' && Math.abs(I.st.t - 120) < 2;
  c.zombieHp = inf.every(p => p.maxHp === 120);
  // a survivor gets turned, then the clock runs out
  const victim = sur.find(x => x.isBot); g.kill(victim, inf[0].id, 'knife'); await wait(0.2);
  c.turned = victim.team === 'B' && victim.side0 === 'A';
  I.st.t = 0.3; await until(() => I.st.ph === 'post', 5);
  c.survivorsWin = I.st.last && I.st.last.w === 'A' && I.st.last.why === 'survived';
  c.turnedNoPoint = (victim.mpts || 0) === 0 && sur.filter(x => x !== victim).every(x => x.mpts === 1) && inf.every(x => (x.mpts || 0) === 0);
  c.card = document.getElementById('objcard').innerText.replace(/\s+/g, ' ').slice(0, 90);
  return c;
});
await shot('r1');
// ---- round 2: reshuffle (the two who started infected should be survivors now)
R.r2 = await p.evaluate(async () => {
  const { g, I, until, wait, all } = T; const c = {};
  const before = all().filter(p => p.side0 === 'B').map(p => p.id);
  await until(() => I.st.r === 1 && I.st.ph === 'pre', 20);
  const now = all().filter(p => p.team === 'B').map(p => p.id);
  c.reshuffled = now.length === 2 && now.every(id => !before.includes(id));
  c.everyoneAlive = all().filter(p => !p.afk).every(p => p.alive);
  await until(() => I.st.ph === 'live', 15);
  c.hp2 = all().filter(p => p.team === 'B').every(p => p.maxHp === 130);
  // the infected turn everyone
  const z = all().find(p => p.team === 'B');
  for (const s of all().filter(p => p.team === 'A')) { if (I.st.ph !== 'live') break; await until(() => s.alive, 5); g.kill(s, z.id, 'knife'); await wait(0.15); }
  await until(() => I.st.ph === 'post', 5);
  c.infectedWin = I.st.last && I.st.last.w === 'B' && I.st.last.why === 'turned';
  c.startersScored = all().filter(p => p.side0 === 'B').every(p => I.st.last.win.includes(p.id)) && all().filter(p => p.side0 === 'A').every(p => !I.st.last.win.includes(p.id));
  return c;
});
// ---- round 3: generator — carry 3 parts in, hold the room, power up
R.r3 = await p.evaluate(async () => {
  const { g, I, until, wait, all, go } = T; const c = {};
  await until(() => I.st.r === 2 && I.st.ph === 'pre', 20);
  c.type = I.round.type;
  c.parts = I.st.gen && I.st.gen.parts.map(q => q.id).join(',');
  await until(() => I.st.ph === 'live', 15);
  const zone = I.cfg.generator.zone, gpos = I.cfg.generator.pos;
  const carriers = all().filter(p => p.team === 'A').slice(0, 3);
  for (let i = 0; i < 3; i++) {
    const q = I.st.gen.parts[i], s = carriers[i];
    go(s, q.pos); await until(() => q.s === 'carried', 3);
    if (i === 0) { c.picked = q.s === 'carried' && q.c === s.id && s.carry === q.id; c.wp = document.querySelectorAll('#waypoints .wp').length; }
    if (i === 1) {   // the carrier dies -> the part drops where they fell; someone else picks it up
      const z = all().find(p => p.team === 'B'); g.kill(s, z.id, 'knife'); await wait(0.3);
      c.dropOnTurn = q.s === 'dropped';
      const s2 = all().find(p => p.team === 'A' && !p.carry && p.alive && !carriers.includes(p)) || all().find(p => p.team === 'A' && !p.carry && p.alive);
      go(s2, q.pos); await until(() => q.s === 'carried', 3); go(s2, [gpos[0] + 4, 0, gpos[2] + 2]);
    } else go(s, [gpos[0] + 4, 0, gpos[2] + 2]);
    await until(() => q.s === 'in', 3);
  }
  c.delivered = I.st.gen.d;
  // hold: survivors inside, an infected walks in -> paused; leaves -> resumes; full -> powered
  await wait(3);
  const pr1 = I.st.gen.pr;
  const z = all().find(p => p.team === 'B'); go(z, [gpos[0] - 4, 0, gpos[2] + 2]); z.protectUntil = 1e9;
  await wait(2); const pr2 = I.st.gen.pr; c.contested = I.st.gen.ct;
  c.pausedWhenContested = Math.abs(pr2 - I.st.gen.pr) < 0.01 && pr1 > 0.05;
  go(z, [0, 0, 30]);
  await until(() => I.st.ph === 'post', 40);
  c.powered = I.st.gen.pw && I.st.last.w === 'A' && I.st.last.why === 'power';
  c.card = document.getElementById('objcard').innerText.replace(/\s+/g, ' ').slice(0, 90);
  return c;
});
await shot('r3');
// ---- round 4: generator, nobody does anything -> lights stay off -> infected win
R.r4 = await p.evaluate(async () => {
  const { g, I, until } = T; const c = {};
  await until(() => I.st.r === 3 && I.st.ph === 'pre', 20);
  await until(() => I.st.ph === 'live', 15);
  I.st.t = 0.3; await until(() => I.st.ph === 'post', 5);
  c.darkInfectedWin = I.st.last.w === 'B' && I.st.last.why === 'dark';
  return c;
});
// ---- round 5: extraction — LZ announced at 60 s, helicopter lands at 30, survivors in the zone at 0:00 score 2
R.r5 = await p.evaluate(async () => {
  const { g, I, until, wait, all, go } = T; const c = {};
  await until(() => I.st.r === 4 && I.st.ph === 'pre', 20);
  await until(() => I.st.ph === 'live', 15);
  c.noLzYet = !(I.vis.lzRing && I.vis.lzRing.visible);
  I.st.t = 59; await wait(0.3);
  c.lzShown = (I.vis.lzRing && I.vis.lzRing.visible) && document.getElementById('tc-label').textContent.includes('Get to') || document.getElementById('tc-label').textContent.includes('Stop');
  I.st.t = 29; await wait(0.5);
  c.heli = I.vis.heli.visible;
  const z = I.cfg.lz[I.st.lz];
  const surv = all().filter(p => p.team === 'A'), inZone = surv.slice(0, 2), left = surv.slice(2);
  for (const s of inZone) go(s, z.pos);
  for (const s of left) go(s, [-40, 0, -20]);
  const before = Object.fromEntries(all().map(p => [p.id, p.mpts || 0]));
  I.st.t = 0.3; await until(() => I.st.ph === 'post', 5);
  c.extracted = I.st.last.w === 'A' && I.st.last.why === 'extracted' && I.st.last.pts === 2;
  c.onlyBoardedScore = inZone.every(s => s.mpts === before[s.id] + 2) && left.every(s => s.mpts === before[s.id]);
  c.lz = z.id;
  return c;
});
await p.screenshot({ path: 'test/shots/inf-r5.png' });
R.end = await p.evaluate(async () => {
  const { g, I, until, all } = T; const c = {};
  await until(() => g.match.phase === 'end', 20);
  const top = g.ranking()[0];
  c.matchEnd = g.match.phase === 'end' && g.match.winner === top.id;
  c.pts = all().map(p => `${p.name}:${p.mpts || 0}`).join(' ');
  c.announce = document.getElementById('announce').innerText.replace(/\s+/g, ' ');
  return c;
});
for (const [k, v] of Object.entries(R)) console.log(k, JSON.stringify(v));
console.log('ERR', [...new Set(errs)].slice(0, 8));
await b.close();
