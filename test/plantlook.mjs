// Pictures of both teams in Plant & Defuse, close by and far away, on each map: node test/plantlook.mjs [out dir] [tag]
import { launch, page } from './step-lib.mjs';
const out = process.argv[2] || 'test/shots', tag = process.argv[3] || 'plant'; const b = await launch();
for (const map of ['saltworks', 'sunstone']) {
  const p = await page(b, { w: 1280, h: 720 }); await p.start({ mode: 'plant', map, bots: 9 }); await p.step(0.2);
  for (const [name, dist, gap] of [['near', 5.5, 1.25], ['far', 32, 2.4]]) {
    await p.evaluate(({ dist, gap, map }) => {
      const L = g.local, skins = ['default', 'arctic', 'jungle', 'crimson', 'royal', 'nightops', 'desert', 'gold'], salt = map === 'saltworks';
      while (g.plant.ph !== 'live') __step(0.5); g.setPanel(null); g.hud.show(false); g.vm.holder.visible = false;
      const o = salt ? [0, 0, 38] : [-30, 0, 18], d = salt ? [0, -1] : [1, 0], n = [-d[1], d[0]];
      const A = g.bots.filter(b => b.p.team === 'A').slice(0, 4), B = g.bots.filter(b => b.p.team === 'B').slice(0, 4), row = [...A, ...B];
      for (const b of g.bots) { b.think = b.step = () => {}; if (!row.includes(b)) b.p.ms.pos = [0, -60, 0]; }
      row.forEach((b, i) => { b.p.skin = skins[(i % 4) * 2 + (i > 3 ? 1 : 0)]; g._newAvatar(b.p); b.p.alive = true; const s = (i - 3.5) * gap, q = [o[0] + d[0] * dist + n[0] * s, 0.05, o[2] + d[1] * dist + n[1] * s], h = g.world.raycast(q[0], 4, q[2], 0, -1, 0, 9); if (h) q[1] = 4 - h.t; b.p.ms.pos = q; b.p.prevPos = [...q]; b.p.ms.vel = [0, 0, 0]; b.p.ms.onGround = true; b.p.yaw = Math.atan2(d[0], d[1]) + (i % 2 ? 0.5 : -0.5); b.p.pitch = 0; });
      const hold = () => { L.ms.pos = [o[0], 0.02, o[2]]; L.prevPos = [...L.ms.pos]; L.ms.vel = [0, 0, 0]; L.hp = 100; g.view.yaw = Math.atan2(-d[0], -d[1]); g.view.pitch = -0.04; };
      for (let i = 0; i < 45; i++) { hold(); __step(1 / 60); } hold();
    }, { dist, gap, map });
    await p.shot(`${out}/${tag}-${map}-${name}.png`);
  }
  if (p.errs.length) console.log('ERR', p.errs.slice(0, 3)); await p.close();
}
await b.close();
