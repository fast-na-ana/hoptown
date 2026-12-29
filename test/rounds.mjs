// Plant & Defuse: does every round end and the next one begin? By the blast, by a defuse and by wiping out a team, with me dead.
// The other tests keep the game in a global called g, which hides a forgotten `const g = this.g` in the game itself (that once
// kept every round from ending). So this one has no such global, and any error in the page counts.   node test/rounds.mjs [port]
import { launch, sleep } from './step-lib.mjs';
const port = process.argv[2] || 8123, b = await launch(); let bad = 0;
await Promise.all(['offline', 'online'].map(async (net) => {
  const p = await b.newPage(), errs = new Map(), say = (ok, what, x = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${net}: ${what}`, x); }; await p.setViewport({ width: 320, height: 180 }); p.on('pageerror', e => { const k = (e.stack || e.message).split('\n').slice(0, 2).join(' '); errs.set(k, (errs.get(k) || 0) + 1); });
  await p.goto(`http://localhost:${port}/index.html?test&nopreview&local=1`, { waitUntil: 'load' });
  await p.evaluate(async (net) => { document.getElementById('room').value = 'R' + Math.floor(Math.random() * 1e6); document.getElementById('bots').value = 7; document.querySelector('#mode-seg [data-m="plant"]').click(); await window.__start(net); const G = window.__hoptown.game; G.forceInput = true; if (net === 'offline') window.__speed = 3; }, net);
  const until = async (f, secs, ...a) => { for (const t = Date.now(); Date.now() - t < secs * 1000; await sleep(80)) if (await p.evaluate(f, ...a)) return true; return false; };
  for (const [i, why] of ['blown', 'defused', 'elim'].entries()) {
    if (!await until((r) => { const G = window.__hoptown.game, P = G.plant; if (P && P.ph === 'buy') P.t = Math.min(P.t, 1); return P && P.round === r && P.ph === 'live' && G.local.alive; }, 15, i + 1)) { say(false, `round ${i + 1} never starts`); break; }
    // I fire a few shots, then I die
    await p.evaluate(() => { const G = window.__hoptown.game; for (const q of G.bots) q.think = q.step = () => { }; window.__shots = setInterval(() => { G.input.clickL = true; }, 60); }); await sleep(900);
    await p.evaluate((why) => {
      clearInterval(window.__shots); const G = window.__hoptown.game, P = G.plant, L = G.local, R = G.ref, all = [...G.players.values()], die = (q) => { q.ms.pos = [q.ms.pos[0], G.map.bounds.minY - 3, q.ms.pos[2]]; if (R) R.body(q.id).ms.pos = [...q.ms.pos]; else G.kill(q, q.id, 'fall', false); }, who = (t) => all.find(q => q !== L && q.team === t && q.alive);
      const act = (q, kind, pos) => { q.ms.pos = [...pos]; const x = R && { id: q.id, kind, pos: [...pos], tick: R.tick, team: q.team, site: P.cfg.sites[0].id, L: R.life(R.body(q.id)) }; if (x) { R.deeds.push(x); P.onDeed(q.id, x); } else P.hostAction(q.id, kind === 1 ? 'plant' : 'defuse', pos); };
      die(L); if (why === 'elim') { for (const q of all) if (q !== L && q.team === L.team) die(q); return; }
      const a = who(P.atk), m = P.cfg.sites[0].mark; P.ch = { s: 'carried', c: a.id, p: null, site: null }; act(a, 1, [m[0], m[1] + 0.05, m[2]]); P.t = 2; if (why === 'defused') act(who(P.def), 2, P.ch.p);
    }, why);
    const over = await until((r) => { const P = window.__hoptown.game.plant; return P.round === r && P.ph === 'post'; }, 9, i + 1), st = await p.evaluate(() => { const G = window.__hoptown.game, P = G.plant; return { how: P.last && P.last.why, points: P.score.A + P.score.B, dead: !G.local.alive }; });
    say(over && st.how === why && st.points === i + 1 && st.dead, `round ${i + 1} ends (${why})`, JSON.stringify(st)); if (!over) break;
    say(await until((r) => { const G = window.__hoptown.game; return G.plant.round === r && G.plant.ph === 'buy' && G.local.alive; }, 14, i + 2), `round ${i + 2} begins and I am back`);
  }
  const shots = await p.evaluate(() => { const G = window.__hoptown.game, W = G.local; return W.mShots ?? W.shots ?? (G.ref ? G.ref.body(W.id).shots : -1); }); say(!errs.size, 'no errors in the page', [...errs].slice(0, 3)); if (net === 'online') say(shots > 0, 'I really fired', shots);
}));
await b.close(); console.log(bad ? `${bad} PROBLEMS` : 'ALL GOOD'); process.exit(bad ? 1 : 0);
