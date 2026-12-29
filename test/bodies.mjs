// Plant & Defuse: guns on the floor lie flat and still, and whoever dies stays lying there until the next round.
import { launch, page } from './step-lib.mjs';
const b = await launch(); let bad = 0; const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, typeof x === 'string' ? x : JSON.stringify(x)); };
const p = await page(b, { w: 640, h: 360 }); await p.start({ mode: 'plant', map: 'saltworks', bots: 7 });
const r = await p.evaluate(() => {
  for (const q of g.bots) q.think = q.step = () => { };
  const L = g.local, P = g.plant, B = P.bodies, o = {}, r2 = (v) => +v.toFixed(2); for (let i = 0; i < 3000 && P.ph !== 'live'; i++) __step(1 / 30, 1 / 30); P.t = 90;
  const foes = g.bots.filter(b => b.p.team !== L.team).map(b => b.p), mates = g.bots.filter(b => b.p.team === L.team).map(b => b.p), O = [-2, -0.7, 1];
  const put = (q, x, z, yaw = 0) => { const h = g.world.raycast(O[0] + x, 1.2, O[2] + z, 0, -1, 0, 9); q.ms.pos = [O[0] + x, 1.25 - h.t, O[2] + z]; q.ms.vel = [0, 0, 0]; q.prevPos = [...q.ms.pos]; q.yaw = yaw; };
  put(L, 0, 6); put(mates[0], 3, 5); put(mates[1], 4, 5); mates[2] && put(mates[2], 5, 5); foes.forEach((f, i) => put(f, -4 + i * 2, -6)); const [v, w] = foes; put(v, 0, 0, Math.PI); v.inv.primary = v.weapon = 'rifle'; __step(0.5);
  const skin = v.avatar.skin, old = v.avatar; g.kill(v, L.id, 'rifle', false); __step(2.5);
  // the gun
  const G = [...P.drops.vis.values()][0], a = [...G.gun.position.toArray(), G.gun.rotation.y]; __step(1); const c = [...G.gun.position.toArray(), G.gun.rotation.y]; g.scene.updateMatrixWorld(true);
  G.gun.geometry.computeBoundingBox(); const box = G.gun.geometry.boundingBox.clone().applyMatrix4(G.gun.matrixWorld); o.gun = { still: a.every((x, i) => x === c[i]), low: r2(box.min.y - O[1] + 0.05), high: r2(box.max.y - O[1] + 0.05), side: r2(G.gun.rotation.z) };
  // the body
  const D = B.list[0], ys = (D) => [...D.p].filter((x, i) => i % 3 === 1).map(y => r2(y - O[1])); o.body = { n: B.list.length, sameSkin: D.av.skin === skin && D.av === old, seen: D.av.root.visible, gone: D.av.L.gone, twice: v.avatar.root.visible, asleep: !D.on, flat: Math.max(...ys(D)) };
  // it stops a bullet meant for the one behind it, and nobody is hurt by that
  put(w, D.c[0] - O[0], D.c[2] - O[2] - 1.1); w.ms.pos[1] -= 0; __step(0.1); const eye = [D.c[0], D.c[1] + 0.15, D.c[2] + 4], dir = [0, -0.0375, -1], len = Math.hypot(...dir), d = dir.map(x => x / len);
  const t = g._trace(L, eye, d); D.p.fill(1e4); D.c.fill(1e4); const u = g._trace(L, eye, d); o.stop = { with: [!!t.body, t.target && t.target.name], without: [!!u.body, u.target === w] }; B.remove(v.id);
  // a hit makes it twitch, an explosion throws it, a wall in between keeps it still
  put(w, 6, -6); const D2 = B.add(v, L, [O[0], O[1], O[2]]); __step(3); const was = [...D2.c]; B.shot({ b: D2, i: 0 }, [0, 0, -1]); o.woke = D2.on; __step(2); const hit = Math.hypot(D2.c[0] - was[0], D2.c[2] - was[2]), then = [...D2.c];
  g.explode([D2.c[0] + 1, D2.c[1] + 0.1, D2.c[2] + 0.4], L.id, 'grenade', 'x1'); __step(3); o.push = { shot: r2(hit), blast: r2(Math.hypot(D2.c[0] - then[0], D2.c[2] - then[2])), asleep: !D2.on };
  // deaths all over the map: nobody ends up in a wall, in the air or shaking
  const spots = []; for (let i = 0; i < 4000 && spots.length < 60; i++) { const x = Math.random() * 90 - 45, z = Math.random() * 90 - 45, y0 = 1 + Math.random() * 6, h = g.world.raycast(x, y0, z, 0, -1, 0, 12); if (!h) continue; const y = y0 - h.t + 0.01; if (g.world.overlaps([x - 0.35, y + 0.01, z - 0.35], [x + 0.35, y + 1.8, z + 0.35])) continue; spots.push([x, y, z]); }
  o.map = { n: 0, wall: 0, air: 0, awake: 0, bent: 0, ms: 0 }; const R = [0.13, 0.13, 0.14, 0.14, 0.19, 0.09, 0.09, 0.085, 0.085, 0.075, 0.075, 0.075, 0.075];
  for (const s of spots) {
    v.yaw = Math.random() * 6; v.ms.pos = [...s]; v.ms.vel = [Math.random() * 10 - 5, 0, Math.random() * 10 - 5]; B.remove(v.id); const D = B.add(v, null, s), t0 = performance.now(); for (let i = 0; i < 400 && D.on; i++) B.update(1 / 60); o.map.ms += performance.now() - t0; o.map.n++;
    let wall = false; for (let i = 0; i < 13; i++) { const q = [0, 1, 2].map(j => D.p[i * 3 + j]), e = R[i] - 0.01; if (q.some(x => !Number.isFinite(x)) || g.world.overlaps(q.map(x => x - e), q.map(x => x + e))) wall = true; } if (wall) o.map.wall++;
    if (D.awake > 5.9) o.map.awake++; const f = g.world.raycast(D.c[0], D.c[1], D.c[2], 0, -1, 0, 3); if (!f || f.t > 0.6) o.map.air++; const l = Math.hypot(D.p[6] - D.p[0], D.p[7] - D.p[1], D.p[8] - D.p[2]); if (Math.abs(l - 0.524) > 0.12) o.map.bent++;
  } o.map.ms = r2(o.map.ms / o.map.n);
  // my own death: my body lies there too, and after a moment I am watching a teammate, exactly as before
  B.clear(); __step(0.1); const mine = g.skinOf(L); g.kill(L, w.id, 'rifle', false); __step(1); const M = B.list.find(x => x.id === L.id); o.me = { body: !!M && M.av.root.visible, skin: M && M.av.skin.id === mine }; __step(2.5);
  const t2 = g.players.get(P.spec), e2 = t2 && g.eyeOf(t2), q2 = g.camera.position; o.spec = { mate: !!t2 && t2.team === L.team && t2.alive, there: !!t2 && Math.hypot(q2.x - e2[0], q2.y - e2[1], q2.z - e2[2]) < 0.05, bodyStays: B.list.some(x => x.id === L.id && x.av.root.visible) };
  // the red edge and the dead players at the top
  o.pips = [...document.querySelectorAll('.pb-team')].map(t => [t.querySelectorAll('.pip.dead').length, new Set([...t.querySelectorAll('.pip.dead')].map(x => getComputedStyle(x).backgroundColor)).size]); o.grey = new Set([...document.querySelectorAll('.pip.dead')].map(x => getComputedStyle(x).backgroundColor)).size;
  for (const f of foes) if (f.alive) g.kill(f, mates[0].id, 'rifle', false); __step(0.3); o.kept = B.list.length; for (let i = 0; i < 600 && P.ph !== 'buy'; i++) __step(1 / 30, 1 / 30); __step(0.1); o.next = { bodies: B.list.length, guns: P.drops.list.length, alive: [...g.players.values()].every(q => q.alive), shown: g.bots.every(q => q.p.avatar.root.visible) };
  return o;
});
ok('a gun on the floor does not move', r.gun.still, r.gun); ok('and lies on its side, on the ground', Math.abs(r.gun.low) < 0.03 && r.gun.high < 0.3 && r.gun.side === 1.57);
ok('the body is the player as they were, once', r.body.n === 1 && r.body.sameSkin && r.body.seen && !r.body.gone && !r.body.twice && r.body.asleep && r.body.flat < 0.45, r.body);
ok('it stops bullets', r.stop.with[0] && !r.stop.with[1] && !r.stop.without[0] && r.stop.without[1], r.stop); ok('a hit makes it twitch, a grenade throws it', r.woke && r.push.blast > 0.6 && r.push.blast > r.push.shot * 2 && r.push.asleep, r.push);
ok('fine anywhere on the map', r.map.n === 60 && r.map.wall <= 1 && r.map.air <= 3 && r.map.awake <= 3 && r.map.bent <= 2, r.map);
ok('my own body lies there as well', r.me.body && r.me.skin, r.me); ok('and I watch a teammate as before', r.spec.mate && r.spec.there && r.spec.bodyStays, r.spec);
ok('dead players are grey at the top, both teams', r.pips.every(x => x[0] >= 1) && r.grey === 1, r.pips); ok('everything is cleared for the next round', r.kept >= 4 && !r.next.bodies && !r.next.guns && r.next.alive && r.next.shown, [r.kept, r.next]);
ok('no page errors', !p.errs.length, p.errs); await b.close(); console.log(bad ? `${bad} FAILED` : 'all good'); process.exit(bad ? 1 : 0);
