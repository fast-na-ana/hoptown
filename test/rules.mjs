// Mode rules, checked with forced events (bots frozen so nothing random happens):
// FFA, TDM, CTF, Gun Game and Infection win conditions, scoring and respawn rules.
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const only = process.argv[2] ? process.argv[2].split(',') : null;
let fails = 0;

async function run(mode, bots, body) {
  if (only && !only.includes(mode)) return;
  const p = await b.newPage(); await p.setViewport({ width: 900, height: 540 });
  p.on('pageerror', e => errs.push(mode + ': ' + e.message + ' ' + (e.stack || '').split('\n')[1]));
  await p.goto('http://localhost:8123/index.html?test&nopreview', { waitUntil: 'load' });
  await p.evaluate(async (mode, bots) => {
    document.getElementById('bots').value = bots;
    document.querySelector(`#mode-seg [data-m="${mode}"]`).click();
    await window.__start('offline');
    const g = window.__hoptown.game; g.forceInput = true; g.helpShown = false; g.helpUntil = Infinity;
    for (const bt of g.bots) { bt.think = () => { bt.target = null; bt.path = []; }; }
    window.__speed = 6;
    window.T = {
      g, L: g.local,
      wait: async (s) => { const t0 = g.time; while (g.time - t0 < s) await new Promise(r => setTimeout(r, 10)); },
      until: async (fn, s = 30) => { const t0 = g.time; while (!fn() && g.time - t0 < s) await new Promise(r => setTimeout(r, 10)); return fn(); },
      bots: () => g.bots.map(x => x.p),
      alive: (p) => p.alive,
    };
    await T.until(() => g.match.phase === 'play', 60);
  }, mode, bots);
  const res = await p.evaluate(body);
  const bad = Object.entries(res.checks).filter(([, v]) => v !== true);
  fails += bad.length;
  console.log(`${bad.length ? 'FAIL' : 'PASS'} ${mode}`, bad.length ? JSON.stringify(Object.fromEntries(bad)) : '', res.info ? JSON.stringify(res.info) : '');
  await p.close({ runBeforeUnload: false });
}

// ---------------------------------------------------------------- FFA
await run('ffa', 3, async () => {
  const { g, L, wait, until, bots } = T; const c = {};
  g.match.killLimit = 3;
  L.protectUntil = 1e9;
  const v = bots()[0];
  // suicide: no kill, score penalty
  L.score = 100; g.kill(L, L.id, 'grenade'); c.suicideNoKill = L.kills === 0 && L.score === 50 && L.deaths === 1;
  await until(() => L.alive, 10); c.respawned = L.alive;
  for (let i = 0; i < 3; i++) { await until(() => v.alive, 10); g.kill(v, L.id, 'rifle'); await wait(0.1); }
  c.ended = g.match.phase === 'end'; c.winnerIsMe = g.match.winner === L.id; c.kills3 = L.kills === 3;
  // next match resets the scores
  await until(() => g.match.phase === 'warmup', 30);
  c.resetOnWarmup = L.kills === 0 && v.deaths === 0;
  // time limit: most kills wins
  await until(() => g.match.phase === 'play', 30);
  g.match.killLimit = 0;
  const o = bots()[1]; await until(() => L.alive && o.alive, 10);
  g.kill(L, o.id, 'rifle');
  g.match.t = 0.2; await until(() => g.match.phase === 'end', 5);
  c.timeWinner = g.match.winner === o.id;
  return { checks: c };
});

// ---------------------------------------------------------------- TDM
await run('tdm', 3, async () => {
  const { g, L, wait, until, bots } = T; const c = {};
  g.match.killLimit = 3;
  const mate = bots().find(p => p.team === L.team), foe = bots().find(p => p.team !== L.team);
  c.teams = !!mate && !!foe;
  // friendly fire is off; a forced team kill must not score
  const before = { ...g.teamScore };
  g.applyDamage ? null : null;
  g.kill(mate, L.id, 'rifle'); await wait(0.1);
  c.teamKillNoScore = g.teamScore[L.team] === before[L.team];
  for (let i = 0; i < 3; i++) { await until(() => foe.alive, 10); g.kill(foe, L.id, 'rifle'); await wait(0.1); }
  c.ended = g.match.phase === 'end'; c.myTeamWon = g.match.winnerTeam === L.team; c.score3 = g.teamScore[L.team] === 3;
  return { checks: c, info: { score: g.teamScore } };
});

// ---------------------------------------------------------------- CTF
await run('ctf', 3, async () => {
  const { g, L, wait, until, bots } = T; const c = {};
  g.match.killLimit = 2;
  L.protectUntil = 1e9;
  const mine = L.team, theirs = mine === 'A' ? 'B' : 'A';
  const go = (p, pos) => { p.ms.pos = [pos[0], pos[1] + 0.05, pos[2]]; p.ms.vel = [0, 0, 0]; };
  // keep everyone else away from the flags (bench all but one enemy; park that one far away)
  const foe0 = bots().find(p => p.team === theirs);
  for (const o of bots()) if (o !== foe0) o.afk = true;
  const park = g.map.spawns.reduce((a, s) => Math.min(Math.hypot(s[0] - g.map.flags.A[0], s[2] - g.map.flags.A[2]), Math.hypot(s[0] - g.map.flags.B[0], s[2] - g.map.flags.B[2])) > Math.min(Math.hypot(a[0] - g.map.flags.A[0], a[2] - g.map.flags.A[2]), Math.hypot(a[0] - g.map.flags.B[0], a[2] - g.map.flags.B[2])) ? s : a);
  go(foe0, park);
  const ef = () => g.flags[theirs], base = g.map.flags[mine], ebase = g.map.flags[theirs];
  go(L, ebase); await until(() => ef().state === 'carried', 3);
  c.pickup = ef().state === 'carried' && ef().carrier === L.id;
  go(L, base); await until(() => g.teamScore[mine] === 1, 3);
  c.capture = g.teamScore[mine] === 1 && ef().state === 'home';
  // carrier dies -> flag dropped where they fell, then returns home on its own
  go(L, ebase); await until(() => ef().state === 'carried', 3);
  g.kill(L, foe0.id, 'rifle'); await wait(0.2);
  c.dropOnDeath = ef().state === 'dropped';
  await until(() => ef().state === 'home', 25);
  c.autoReturn = ef().state === 'home';
  // flag's own team touching a dropped flag returns it
  await until(() => L.alive, 10); L.protectUntil = 1e9;
  go(L, ebase); await until(() => ef().state === 'carried', 3);
  const mid = [(base[0] + ebase[0]) / 2, Math.max(base[1], ebase[1]), (base[2] + ebase[2]) / 2];
  go(L, ebase); L.ms.pos[0] += 6;
  const foe = foe0;
  g.kill(L, foe.id, 'rifle'); await wait(0.2);
  const dropAt = [...ef().pos];
  await until(() => foe.alive, 10); go(foe, dropAt); await until(() => ef().state === 'home', 3);
  c.touchReturn = ef().state === 'home';
  go(foe, park);
  // can't capture while your own flag is taken
  await until(() => L.alive, 10); L.protectUntil = 1e9;
  const mate = bots().find(p => p.team === mine);
  go(foe, base); await until(() => g.flags[mine].state === 'carried', 3);
  go(foe, park);
  go(L, ebase); await until(() => ef().state === 'carried', 3);
  go(L, base); await wait(0.5);
  c.noCapWhileOwnTaken = g.teamScore[mine] === 1;
  // get our flag back (kill its carrier, touch it), then capture to win
  g.kill(foe, L.id, 'rifle'); await wait(0.2);
  c.ownFlagDropped = g.flags[mine].state === 'dropped';
  go(L, g.flags[mine].pos); await until(() => g.flags[mine].state === 'home', 3);
  go(L, base); await until(() => g.match.phase === 'end', 3);
  c.winByCaps = g.match.phase === 'end' && g.match.winnerTeam === mine && g.teamScore[mine] === 2;
  return { checks: c, info: { score: g.teamScore } };
});

// ---------------------------------------------------------------- Gun Game
await run('gun', 3, async () => {
  const { g, L, wait, until, bots } = T; const c = {};
  const lad = g.modeCtl.ladder, last = lad.length - 1;
  L.protectUntil = 1e9;
  const v = bots()[0], o = bots()[1];
  c.startsOnFirst = L.weapon === lad[0];
  g.kill(v, L.id, lad[0]); await wait(0.2);
  c.promoted = (L.gg || 0) === 1 && L.weapon === lad[1];
  // knifed: drop a rung
  g.kill(L, o.id, 'knife'); await wait(0.1);
  c.knifeDemotes = (L.gg || 0) === 0;
  c.knifeCountsForKiller = (o.gg || 0) === 1;
  await until(() => L.alive, 10); L.protectUntil = 1e9;
  c.respawnOnRung = L.weapon === lad[0];
  // suicide: drop a rung
  L.gg = 3; g.kill(L, L.id, 'fall'); await wait(0.1);
  c.suicideDemotes = L.gg === 2;
  await until(() => L.alive, 10); L.protectUntil = 1e9;
  // final rung: knife only, a kill wins
  L.gg = last - 1; g.modeCtl._equip(L);
  await until(() => v.alive, 10); g.kill(v, L.id, lad[last - 1]); await wait(0.1);
  c.onKnife = L.weapon === 'knife' && g.modeCtl.level(L) === last;
  c.knifeOnlyLoadout = !g.ownedWeapons(L).some(w => w !== 'knife');
  await until(() => v.alive, 10); g.kill(v, L.id, 'knife'); await wait(0.1);
  c.winOnKnife = g.match.phase === 'end' && g.match.winner === L.id;
  return { checks: c, info: { ladder: lad.length } };
});

// ---------------------------------------------------------------- Infection (5 rounds on Hollow Pines; full objective run in test/infect.mjs)
await run('infect', 4, async () => {
  const { g, L, wait, until } = T; const c = {};
  const I = g.modeCtl, all = () => [...g.players.values()], Z = () => all().filter(p => p.team === 'B');
  c.map = g.mapId === 'hollowpines';
  await until(() => I.st.ph === 'live', 30); await wait(0.3);
  c.split30 = Z().length === 2 && all().length === 5;            // round(5 * .3) = 2 (halves up)
  c.zombieHp = Z().every(p => p.maxHp === 120 && p.weapon === 'knife');
  c.clockShown = getComputedStyle(document.getElementById('topclock')).display !== 'none' && /surviv|infect/i.test(document.getElementById('tc-label').textContent);
  // a survivor killed by the infected turns and comes back infected
  const s1 = all().find(p => p.team === 'A' && p !== L && p.isBot), z0 = Z()[0];
  g.kill(s1, z0.id, 'knife'); await wait(0.1);
  c.turned = s1.team === 'B';
  await until(() => s1.alive, 10);
  c.turnedRespawns = s1.alive && s1.weapon === 'knife';
  // infected respawn (Call of Duty style)
  g.kill(s1, L.id, 'rifle'); await wait(0.1); c.zombieDown = !s1.alive;
  await until(() => s1.alive, 10); c.zombieRespawns = s1.alive && s1.team === 'B';
  // survivors alive at the buzzer win the round, the match carries on
  I.st.t = 0.2; await until(() => I.st.ph === 'post', 5);
  c.timeoutSurvivorsWin = I.st.last.w === 'A' && g.match.phase === 'play';
  await until(() => I.st.r === 1 && I.st.ph === 'live', 30);
  c.round2Hp = Z().every(p => p.maxHp === 130);
  // infected turn everyone -> infected win the round
  const z = Z()[0];
  for (const s of all().filter(p => p.team === 'A')) { await until(() => s.alive, 10); if (I.st.ph !== 'live') break; g.kill(s, z.id, 'knife'); await wait(0.1); }
  await until(() => I.st.ph === 'post', 5);
  c.allTurnedInfectedWin = I.st.last.w === 'B';
  return { checks: c };
});

// ---------------------------------------------------------------- Plant & Defuse
await run('plant', 3, async () => {
  const { g, L, wait, until, bots } = T; const c = {};
  const P = g.plant; g.rules.limit = 3;           // first to 3, swap after round 2
  const all = () => [...g.players.values()];
  const live = () => until(() => P.ph === 'live', 30);
  const nextRound = async (r) => until(() => P.round === r && P.ph === 'buy', 40);
  await until(() => P.round === 1, 30); await live();
  const atk0 = P.atk;
  // one life: a dead player stays dead for the round
  const d1 = all().find(p => p.team === P.def);
  g.kill(d1, all().find(p => p.team === P.atk).id, 'rifle');
  await wait(4); c.oneLife = !d1.alive && P.ph === 'live';
  // round 1: defenders wiped -> attackers win
  for (const p of all()) if (p.team === P.def && p.alive) g.kill(p, all().find(q => q.team === P.atk).id, 'rifle');
  await until(() => P.ph === 'post', 5);
  c.elimAtkWins = P.last && P.last.w === atk0 && P.last.why === 'elim' && P.score[atk0] === 1;
  // round 2: clock runs out with no plant -> defenders win
  await nextRound(2); c.everyoneBack = all().filter(p => !p.afk).every(p => p.alive);
  await live(); P.t = 0.1; await until(() => P.ph === 'post', 5);
  c.timeDefWins = P.last && P.last.w === P.def && P.last.why === 'time';
  // round 3: half time -> sides swap
  await nextRound(3);
  c.halfTimeSwap = P.atk !== atk0;
  await live();
  // plant, then defuse -> defenders win
  const site = P.cfg.sites[0], spot = [(site.min[0] + site.max[0]) / 2, site.min[1] + 0.05, (site.min[2] + site.max[2]) / 2];
  let car = P.carrier(); c.hasCarrier = !!car;
  P.hostAction(car.id, 'plant', spot); c.planted = P.ph === 'planted';
  const defuser = all().find(p => p.team === P.def && p.alive);
  defuser.ms.pos = [...spot]; P.hostAction(defuser.id, 'defuse', spot); await until(() => P.ph === 'post', 3);
  c.defuseDefWins = P.last && P.last.w === P.def && P.last.why === 'defused';
  // round 4: plant and let it blow -> attackers win
  await nextRound(4); await live();
  car = P.carrier(); P.hostAction(car.id, 'plant', spot); P.t = 0.1; await until(() => P.ph === 'post', 3);
  c.blastAtkWins = P.last && P.last.w === P.atk && P.last.why === 'blown';
  c.scoreSane = P.score.A + P.score.B === 4;
  // keep giving rounds to one side until someone reaches 3 -> match ends with that team
  for (let r = 5; r < 9 && g.match.phase !== 'end'; r++) {
    await until(() => (P.round === r && P.ph === 'buy') || g.match.phase === 'end', 40);
    if (g.match.phase === 'end') break;
    await live();
    for (const p of all()) if (p.team === P.def && p.alive) g.kill(p, all().find(q => q.team === P.atk).id, 'rifle');
    await until(() => P.ph === 'post' || g.match.phase === 'end', 5);
  }
  await until(() => g.match.phase === 'end', 20);
  const w = g.match.winnerTeam;
  c.matchEnds = g.match.phase === 'end' && !!w && P.score[w] === 3;
  return { checks: c, info: { score: P.score, rounds: P.round } };
});

console.log('ERR', [...new Set(errs)].slice(0, 8));
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
await b.close();
