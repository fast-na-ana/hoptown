// Grenade kills: the replay must follow the grenade. Random throws on every map; for each replay frame of the flight the
// grenade has to be on screen and in plain sight, and the camera must never sit inside a wall.
import { launch, page } from './step-lib.mjs';
let bad = 0; const ok = (c, n, x = '') => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + n, x); };
const b = await launch(), p = await page(b, { w: 480, h: 270 });
const N = +(process.argv[2] || 14); let tot = { n: 0, seen: 0, frames: 0, on: 0, vis: 0, vic: 0, vicOn: 0, wall: 0 };
for (const map of ['maple', 'sunstone', 'drill', 'saltworks']) {
  await p.start({ map, bots: 2 });
  const r = await p.evaluate((N) => {
    const g = window.g, L = g.local, step = window.__step, A = g.bots[0].p, out = { n: 0, frames: 0, on: 0, vis: 0, wall: 0, vicOn: 0, vicVis: 0, vic: 0, boomSeen: 0, jump: 0 }; g.match.t = 9999;
    for (const x of g.bots) { x.step = () => { }; x.think = () => { }; x.p.respawnAt = Infinity; }
    g.bots[1].p.alive = false; g.bots[1].p.ms.pos = [0, -400, 0];
    const S = g.map.nav.nodes.map(n => n.p); let tries = 0;
    while (out.n < N && tries++ < N * 90) {
      const a = S[Math.floor(Math.random() * S.length)], c = S[Math.floor(Math.random() * S.length)], d = Math.hypot(a[0] - c[0], a[2] - c[2]);
      if (d < 6 || d > 24 || !g.world.lineOfSight([a[0], a[1] + 1.6, a[2]], [c[0], c[1] + 1, c[2]])) continue;
      if (!L.alive) { g.killcam.stop(); g.spawn(L); }
      L.ms.pos = [c[0], c[1] + 0.05, c[2]]; L.prevPos = [...L.ms.pos]; L.ms.vel = [0, 0, 0]; L.hp = 5; L.protectUntil = 0; L.lastHurt = g.time + 99;
      A.alive = true; A.hp = 100; A.protectUntil = Infinity; A.ms.pos = [a[0], a[1] + 0.05, a[2]]; A.prevPos = [...A.ms.pos]; A.yaw = Math.atan2(-(c[0] - a[0]), -(c[2] - a[2])); A.pitch = 0.05; A.nades = 2;
      step(1.2); if (!L.alive) continue; g.throwGrenade(A, A.yaw + (Math.random() - 0.5) * 0.12, Math.min(0.6, (d - 14) * 0.03));
      for (let i = 0; i < 110 && L.alive; i++) step(1 / 60); if (L.alive) continue;
      let last = null, guard = 0; const inside = (q) => g.world.overlaps([q.x - 0.03, q.y - 0.03, q.z - 0.03], [q.x + 0.03, q.y + 0.03, q.z + 0.03]);
      while (g.killcam.active && guard++ < 700) {
        step(1 / 60); const K = g.killcam.active; if (!K || K.wait > 0) continue; if (!K.nade) { out.missing = (out.missing || 0) + 1; break; }
        const cam = g.camera, q = cam.position; cam.updateMatrixWorld(); if (inside(q)) out.wall++;
        const T = K.nade, flying = K.pt > T.from + 0.45 && K.pt < T.boom.t, V = new q.constructor();
        const seen = (v) => { const s = v.clone().project(cam); return Math.abs(s.x) < 1 && Math.abs(s.y) < 1 && s.z < 1; };
        if (flying) { g.killcam._nadeAt(T, K.pt, V); out.frames++; if (seen(V)) { out.on++; if (g.world.lineOfSight([q.x, q.y, q.z], [V.x, V.y + 0.05, V.z])) out.vis++; } }
        if (K.pt > T.boom.t - 0.4 && K.pt < T.boom.t + 0.1 && T.vic) { out.vic++; if (seen(T.vic)) { out.vicOn++; if (g.world.lineOfSight([q.x, q.y, q.z], [T.vic.x, T.vic.y + 0.4, T.vic.z])) out.vicVis++; } }
        if (last && K.pt > T.from + 0.7 && q.distanceTo(last) > 1.2) out.jump++; last = q.clone();
      }
      out.n++;
    }
    out.tries = tries; return out;
  }, N);
  const pc = (a, c) => Math.round(a / Math.max(1, c) * 100);
  console.log(map, JSON.stringify(r));
  ok(r.n >= N && !r.missing, `${map}: every grenade kill found its grenade`, `${r.n} kills`);
  ok(pc(r.on, r.frames) >= 95, `${map}: grenade on screen`, pc(r.on, r.frames) + '%'); ok(pc(r.vis, r.frames) >= 88, `${map}: nothing in the way`, pc(r.vis, r.frames) + '%');
  ok(pc(r.vicVis, r.vic) >= 88, `${map}: victim in the shot when it goes off`, pc(r.vicVis, r.vic) + '%'); ok(r.wall === 0, `${map}: camera never inside a wall`, r.wall); ok(r.jump <= r.n, `${map}: no camera teleports`, r.jump);
}
// the end of a match on a grenade kill, a kill by barrel, a kill whose thrower has left, and one 10 s before the buzzer
const F = await p.evaluate(async () => {
  const g = window.g, L = g.local, step = window.__step, A = g.bots[0].p, B = g.bots[1].p, out = {}; const reset = () => { let n = 0; while (g.match.phase !== 'play' && n++ < 2000) step(1 / 30); g.match.t = 9999; };
  const place = (p, q) => { p.alive = true; p.hp = 5; p.protectUntil = 0; p.lastHurt = g.time + 99; p.ms.pos = [...q]; p.prevPos = [...q]; p.ms.vel = [0, 0, 0]; };
  const run = () => { let f = 0, s = new Set(), n = 0; const K0 = g.killcam.active; while (g.killcam.active && n++ < 900) { step(1 / 60); const K = g.killcam.active; if (K && K.wait <= 0) { f++; s.add(K.nade ? (K.nade.tr ? 'grenade' : 'spot') : 'player'); } } return { frames: f, kind: [...s].join(), final: !!(K0 && K0.final) }; };
  reset(); const S = g.map.spawns; place(A, S[0]); place(B, [S[0][0] + 1, S[0][1], S[0][2]]); B.hp = 1; A.hp = 100; step(1); A.protectUntil = Infinity; g.throwGrenade(A, 0, 1.4); for (let i = 0; i < 130 && B.alive; i++) step(1 / 60); out.bDied = !B.alive; g._endRound(); step(0.1); out.final = run();
  reset(); place(A, S[1]); place(L, S[2]); step(1); g.killcam.boom([S[2][0] + 1, S[2][1] + 0.3, S[2][2]], A.id, null); g.kill(L, A.id, 'grenade', false); step(0.1); out.barrel = run();
  reset(); place(A, S[1]); place(B, S[2]); A.hp = 100; step(1.5); g.kill(B, A.id, 'grenade', false); g.killcam.boom([S[2][0] + 1, S[2][1] + 0.3, S[2][2]], A.id, 'x'); step(10); g._endRound(); step(0.1); out.late = run();
  reset(); place(A, S[1]); place(L, S[2]); step(1.2); g.throwGrenade(A, 0, 0.1); step(0.2); g.kill(L, A.id, 'rifle', true); step(0.1); out.bullet = run();
  return out;
});
console.log(JSON.stringify(F));
ok(F.bDied && F.final.final && F.final.kind === 'grenade' && F.final.frames > 150, 'final killcam follows the grenade'); ok(F.barrel.kind === 'spot' && F.barrel.frames > 100, 'barrel kills show the barrel');
ok(F.late.frames > 100, 'the last kill is still on tape 10 s later'); ok(F.bullet.kind === 'player', 'gun kills still ride with the killer');
ok(!p.errs.length, 'no errors', p.errs.slice(0, 3).join(' | ')); console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
