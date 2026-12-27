import puppeteer from 'puppeteer-core'; import fs from 'fs';
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));
export const launch = () => puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
// Shared by the newer tests: a page whose game only moves when told to: p.start(opts), p.step(seconds), p.shot(file)
export async function page(b, { w = 960, h = 540, port = 8123, q = '' } = {}) {
  const p = await b.newPage(); await p.setViewport({ width: w, height: h }); p.errs = []; p.on('pageerror', e => p.errs.push(e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | '))); p.on('console', m => { if (m.type() === 'error') p.errs.push(m.text()); });
  await p.goto(`http://localhost:${port}/index.html?test&nopreview${q}`, { waitUntil: 'load' });
  p.start = (o = {}) => p.evaluate(async (o) => {
    document.getElementById('bots').value = o.bots ?? 3; if (o.map) document.querySelector(`#map-sel [data-map="${o.map}"]`).click(); document.querySelector(`#mode-seg [data-m="${o.mode || 'ffa'}"]`).click(); if (o.map) document.querySelector(`#map-sel [data-map="${o.map}"]`).click();
    await window.__start(o.net || 'offline'); const g = window.__hoptown.game; g.forceInput = true; g.helpShown = false; g.helpUntil = Infinity;
    const U = g.update.bind(g), R = g.render.bind(g); g.update = () => { }; g.render = () => { };
    window.__step = (s, dt = 1 / 60) => { for (let t = 0; t < s - 1e-6; t += dt) U(dt); }; window.__draw = () => R(); window.g = g;
    if (o.go !== false) { let n = 0; while (g.match.phase === 'warmup' && n++ < 400) U(1 / 30); }
    g.hud.promptText = ''; return g.match.phase;
  }, o);
  p.step = (s) => p.evaluate((s) => window.__step(s), s);
  p.shot = async (f, clip) => { await p.evaluate(() => window.__draw()); await p.screenshot({ path: f, ...(clip ? { clip } : {}) }); };
  return p;
}
