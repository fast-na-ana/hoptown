// The kill cam shows the bullets: you kill a bot from 16 m, the round ends, and the replay is filmed frame by frame.
// Counts the frames in which a bullet is really on screen, for a normal and a silenced rifle.
import { launch, page } from './step-lib.mjs';
let bad = 0; const ok = (n, c, x = '') => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + n, JSON.stringify(x)); };
const out = process.argv[2], b = await launch();
for (const quiet of [false, true]) {
  const p = await page(b, { w: 800, h: 450 }); await p.start({ map: 'maple', bots: 2 });
  await p.evaluate((quiet) => {
    const L = g.local, q = g.bots[0].p; g.bots.length = 0; L.protectUntil = q.protectUntil = 0; if (quiet) { const W = g.W.bind(g); g.W = (p) => p === L ? { ...W(p), suppressed: true } : W(p); }
    let spot = null; for (const s of g.map.spawns) for (let y = 0; y < 6.28 && !spot; y += 0.3) { const e = [s[0] - Math.sin(y) * 16, s[1], s[2] - Math.cos(y) * 16]; if (g.world.lineOfSight([s[0], s[1] + 1.6, s[2]], [e[0], e[1] + 1, e[2]]) && !g.world.overlaps([e[0] - .4, e[1] + .1, e[2] - .4], [e[0] + .4, e[1] + 1.8, e[2] + .4])) spot = { s, y, e }; }
    const hold = () => { L.ms.pos = [spot.s[0], spot.s[1], spot.s[2]]; L.prevPos = [...L.ms.pos]; L.ms.vel = [0, 0, 0]; if (q.alive) { q.ms.pos = [...spot.e]; q.prevPos = [...spot.e]; q.ms.vel = [0, 0, 0]; } g.view.yaw = L.yaw = spot.y; g.view.pitch = L.pitch = -0.035; };
    for (let i = 0; i < 90; i++) { hold(); __step(1 / 60); }
    for (let i = 0; i < 4; i++) { q.hp = i < 3 ? 1000 : 1; L.nextShot = 0; L.mag[L.weapon] = 30; g.fire(L, spot.y, -0.035, 1); for (let k = 0; k < 8; k++) { hold(); __step(1 / 60); } }
    window.dead = !q.alive; __step(0.3); g._endRound();
  }, quiet);
  let seen = 0, n = 0, shots = 0; const film = [];
  for (let i = 0; i < 420; i++) {
    const r = await p.evaluate(() => { __step(1 / 60); const K = g.killcam, A = K.active; if (!A || A.wait > 0) return A ? 'wait' : null; const T = g.effects.bullets, C = g.camera; C.updateMatrixWorld(); let vis = 0;
      for (let i = 0; i < T.max; i++) { const age = T.now - T.T.array[i * 3], a = T.A.array.slice(i * 3, i * 3 + 3), e = T.B.array.slice(i * 3, i * 3 + 3), l = Math.hypot(e[0] - a[0], e[1] - a[1], e[2] - a[2]), sp = T.T.array[i * 3 + 2] > 5 ? T.T.array[i * 3 + 2] : 340; if (age < 0 || age > l / sp + 0.02) continue; vis++; } return { vis, dt: A.pt - A.kill.t }; });
    if (r === null) { if (n) break; continue; } if (r === 'wait') continue; n++; if (r.vis) { seen++; if (out && film.length < 60) { film.push(i); if (seen % 4 === 1) await p.shot(`${out}-${quiet ? 'q' : 'n'}-${String(seen).padStart(3, '0')}.png`); } }
  }
  const dead = await p.evaluate(() => window.dead);
  ok((quiet ? 'silenced' : 'normal') + ' rifle: bullets in flight during the final kill cam', dead && seen >= 24, { dead, replayFrames: n, framesWithBullet: seen }); ok('no errors', !p.errs.length, p.errs.slice(0, 2)); await p.close();
}
console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
