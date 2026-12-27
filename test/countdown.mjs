// During the countdown nobody (players, bots) may move, shoot, knife, throw or blink; at GO everybody can. Also checks
// that everyone starts on their own spot.
import puppeteer from 'puppeteer-core';
const port = +(process.argv[2] || 8123);
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let bad = 0; const ok = (c, n, x = '') => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + n, x); };
const p = await b.newPage(); await p.setViewport({ width: 640, height: 360 }); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(`http://localhost:${port}/index.html?test&nopreview`, { waitUntil: 'load' });
for (const mode of ['ffa', 'tdm', 'ctf', 'gun', 'infect', 'plant']) {
  const r = await p.evaluate(async (mode) => {
    document.getElementById('bots').value = 9; document.querySelector(`#mode-seg [data-m="${mode}"]`).click();
    await window.__start('offline'); const g = window.__hoptown.game; g.forceInput = true; g.paused = false;
    const L = g.local, out = { mode };
    const all = () => [...g.players.values()], xz = () => all().map(p => [p.ms.pos[0], p.ms.pos[2]]);
    const act = (guns = false) => { const i = g.input; for (const k of ['KeyW', 'KeyD', 'Space', 'ShiftLeft']) i.keys.add(k); i.mouseL = true; i.clickL = true; if (!guns) { i.pressed.add('KeyG'); i.pressed.add('KeyQ'); i.pressed.add('KeyV'); } };
    const ammo = () => all().map(p => JSON.stringify(p.mag) + p.nades).join('|');
    const run = (cond, max = 4000) => { let n = 0; while (cond() && n++ < max) { act(); g.update(1 / 60); } return n; };
    // the 3 second countdown
    if (g.match.phase !== 'warmup') return { mode, skip: g.match.phase };
    const a = xz(), m0 = ammo(), s0 = all().map(p => p.spawnT); let shots = 0; const f = g.fire.bind(g); g.fire = (...q) => { shots++; return f(...q); };
    let melee = 0; const me = g.melee.bind(g); g.melee = (...q) => { const r = me(...q); if (r) melee++; return r; };
    out.near = 1e9; for (let i = 0; i < a.length; i++) for (let j = 0; j < i; j++) out.near = Math.min(out.near, Math.hypot(a[i][0] - a[j][0], a[i][1] - a[j][1]));
    out.steps = run(() => g.match.phase === 'warmup' && g.match.t > 0.05);
    const c = xz(); out.moved = Math.max(...c.map((q, i) => Math.hypot(q[0] - a[i][0], q[1] - a[i][1]))); out.shots = shots; out.melee = melee; out.ammo = ammo() === m0; out.proj = g.projectiles.length; out.n = a.length; out.phase = g.match.phase; out.yawFree = true;
    // can still look around
    const y = g.view.yaw; g.input.dx = 200; g.update(1 / 60); out.look = Math.abs(g.view.yaw - y) > 0.1;
    run(() => g.match.phase === 'warmup');
    // Infection: the head start. Survivors may run, nobody may shoot, the infected stay put
    if (mode === 'infect') {
      g.modeCtl.st.t = 3; g.modeCtl.st.t = 3; for (const p of all()) if (p.afk) p.afk = false;
      const st = g.modeCtl.st; shots = melee = 0; const z = all().filter(p => p.team === 'B' && !p.isLocal), s = all().filter(p => p.team === 'A'); const zp = z.map(p => [...p.ms.pos]), sp = s.map(p => [...p.ms.pos]);
      run(() => st.ph === 'pre'); out.pre = { shots, melee, zMoved: Math.max(0, ...z.map((p, i) => Math.hypot(p.ms.pos[0] - zp[i][0], p.ms.pos[2] - zp[i][2]))), sMoved: Math.max(...s.map((p, i) => Math.hypot(p.ms.pos[0] - sp[i][0], p.ms.pos[2] - sp[i][2]))) };
    }
    if (mode === 'plant') { const st = g.plant; st.t = 2; shots = melee = 0; const q = xz(); run(() => st.ph === 'buy'); const e = xz(); out.buy = { shots, melee, moved: Math.max(...e.map((v, i) => Math.hypot(v[0] - q[i][0], v[1] - q[i][1]))) }; }
    // GO
    const d = xz(); shots = 0; for (let i = 0; i < 240; i++) { act(true); g.update(1 / 60); }
    const e = xz(); out.after = { phase: g.match.phase, movers: e.filter((v, i) => Math.hypot(v[0] - d[i][0], v[1] - d[i][1]) > 1.5).length, shots, me: Math.hypot(e[0][0] - d[0][0], e[0][1] - d[0][1]) };
    g.input.keys.clear(); g.input.mouseL = false; return out;
  }, mode);
  if (r.skip) { ok(false, mode + ' starts with a countdown', r.skip); continue; }
  ok(r.moved < 0.02, `${mode}: all ${r.n} stand still for the countdown`, `max ${r.moved.toFixed(3)} m over ${r.steps} frames`);
  ok(!r.shots && !r.melee && r.ammo && !r.proj, `${mode}: no shots, knives or throws`, `${r.shots} ${r.melee} ${r.proj}`);
  ok(r.look, `${mode}: you can still look around`); ok(r.near > 1.2, `${mode}: nobody shares a spot`, `closest ${r.near.toFixed(1)} m`);
  if (r.pre) ok(!r.pre.shots && !r.pre.melee && r.pre.zMoved < 0.02 && r.pre.sMoved > 2, 'infect: head start is for running only', JSON.stringify(r.pre));
  if (r.buy) ok(!r.buy.shots && !r.buy.melee && r.buy.moved < 0.02, 'plant: buy time is frozen too', JSON.stringify(r.buy));
  ok(r.after.movers >= 3 && r.after.shots > 0, `${mode}: everyone is released at GO`, JSON.stringify(r.after));
}
ok(!errs.length, 'no errors', errs.join(' | ')); console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
