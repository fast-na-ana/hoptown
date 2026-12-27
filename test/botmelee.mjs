// Teleport right next to a bot: it must not stab at once. Measures how long you get, from in front and from behind.
import { launch, page } from './step-lib.mjs';
let bad = 0; const ok = (n, c, x = '') => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + n, JSON.stringify(x)); };
const b = await launch(), p = await page(b, { w: 480, h: 270 }); await p.start({ map: 'maple', bots: 1 });
const r = await p.evaluate(() => {
  const g = window.g, L = g.local, B = g.bots[0], q = B.p, step = window.__step, out = {}; g.match.t = 9999;
  const S = g.map.spawns[0], at = (P, pos) => { P.ms.pos = [...pos]; P.prevPos = [...pos]; P.ms.vel = [0, 0, 0]; }; let stab = 0; const M = g.melee.bind(g); g.melee = (P, ...a) => { const y = M(P, ...a); if (y && P === q) stab = g.time; return y; }; g.fire = () => { };
  for (const lvl of ['easy', 'medium', 'hard', 'legendary']) for (const side of ['front', 'back']) {
    const T = []; B.setDifficulty(lvl);
    for (let i = 0; i < 24; i++) {
      if (!L.alive) { g.killcam.stop(); g.spawn(L); } if (!q.alive) g.spawn(q); L.protectUntil = q.protectUntil = 0; L.hp = 1e6; q.weapon = g.loadoutOf(q).primary;
      at(q, S); at(L, [S[0], S[1], S[2] - 9]); q.yaw = 0; step(1.6);                                    // it has seen you
      if (side === 'back') { at(L, [S[0], S[1], S[2] - 9]); } stab = 0; const f = [-Math.sin(q.yaw), -Math.cos(q.yaw)], k = side === 'front' ? 1.3 : -1.3, t0 = g.time;
      for (let n = 0; n < 240 && !stab; n++) { at(L, [q.ms.pos[0] + f[0] * k, q.ms.pos[1], q.ms.pos[2] + f[1] * k]); L.hp = 1e6; step(1 / 60); }
      T.push(stab ? stab - t0 : 4); g.killcam.stop();
    }
    T.sort((x, y) => x - y); out[lvl + ' ' + side] = [T[0], T[12], T[23]].map(x => +x.toFixed(2));
  }
  return out;
});
console.log('seconds until the stab [fastest, middle, slowest]', JSON.stringify(r));
const floor = { easy: 0.7, medium: 0.5, hard: 0.35, legendary: 0.22 };
for (const k in r) ok(k, r[k][0] >= floor[k.split(' ')[0]] && r[k][1] < 3, r[k]);
ok('no errors', !p.errs.length, p.errs.slice(0, 3)); console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
