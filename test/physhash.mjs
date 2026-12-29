// Physics fingerprint: hashes every collision box, pad, ladder, spawn and nav node of every map.
// Usage: node test/physhash.mjs [portA] [portB]  (compare two builds, e.g. a backup and the current one)
import puppeteer from 'puppeteer-core';
const ports = process.argv.slice(2).length ? process.argv.slice(2) : ['8123'];
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const out = {};
for (const [pi, port] of ports.entries()) {
  const p = await b.newPage();
  await p.goto(`http://localhost:${port}/index.html?test&nopreview`, { waitUntil: 'load' });
  const key = pi && ports[0] === port ? 'x' : port;
  out[key] = await p.evaluate(async () => {
    const R = {};
    const h = (o) => { const seen = new WeakSet(); const s = JSON.stringify(o, (k, v) => { if (v && typeof v === 'object') { if (v.isObject3D || v.isMaterial) return undefined; if (seen.has(v)) return '~'; seen.add(v); } return typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v; }); let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619); return (x >>> 0).toString(16) + ':' + s.length; };
    for (const map of ['maple', 'sunstone', 'drill', 'saltworks', 'hollowpines', 'frostline']) {
      document.getElementById('bots').value = 0;
      const mode = map === 'hollowpines' ? 'infect' : 'ffa'; document.querySelector(`#mode-seg [data-m="${mode}"]`).click();
      const card = document.querySelector(`[data-map="${map}"]`); if (card) card.click();
      await window.__start('offline');
      const g = window.__hoptown.game, w = g.world, m = g.map;
      R[g.mapId] = { boxes: h(w.boxes.map(b => [b.min, b.max, b.tag, b.mat, !!b.noRay])), n: w.boxes.length, pads: h(w.pads), ladders: h(w.ladders || []), spawns: h([m.spawns, m.teamSpawns, m.flags]), nav: h(m.nav.nodes), brk: h((m.breakables || []).map(x => [x.id, x.kind, x.hp, x.maxHp, (x.boxes || []).map(q => [q.min, q.max]), x.min, x.max])), plant: h(m.plant || null), inf: h(m.infection || null) };
    }
    return R;
  });
  await p.close();
}
await b.close();
const [A, B] = ports.length > 1 && ports[0] === ports[1] ? [ports[0], 'x'] : ports;  let same = true;
for (const k of Object.keys(out[A])) { const eq = !B || JSON.stringify(out[A][k]) === JSON.stringify(out[B][k]); same = same && eq; console.log(k.padEnd(12), JSON.stringify(out[A][k]), B ? (eq ? 'SAME' : 'DIFFERENT ' + JSON.stringify(out[B][k])) : ''); }
console.log(B ? (same ? 'IDENTICAL PHYSICS' : 'PHYSICS DIFFERS') : '');
