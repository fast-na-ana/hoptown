// Helpers for the phone tests: a browser page that looks like a real phone, with multi-touch.
import pp from 'puppeteer-core';
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));
export const launch = () => pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-features=CalculateNativeWinOcclusion'] });
const PH = {
  android: { ua: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36', platform: 'Linux armv81', gpu: 'ANGLE (ARM, Mali-G57 MC2, OpenGL ES 3.2)', w: 873, h: 393, meta: { brands: [], platform: 'Android', platformVersion: '12', architecture: '', model: 'Infinix X663', mobile: true } },
  iphone: { ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1', platform: 'iPhone', gpu: 'Apple GPU', w: 852, h: 393 },
  ipad: { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', platform: 'MacIntel', gpu: 'Apple GPU', w: 1180, h: 820 },
};
export async function phone(b, kind = 'android', { q = '', size, realGpu = false, realPlatform = false, port = 8123, dpr = 2, touch = true, ctx } = {}) {
  const P = PH[kind], [w, h] = size || [P.w, P.h], p = await (ctx || await b.createBrowserContext()).newPage(); p.errs = [];
  p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|ERR_|WebSocket/.test(m.text())) p.errs.push(m.text()); });
  const c = p.cdp = await p.createCDPSession();
  if (!realPlatform) await c.send('Emulation.setUserAgentOverride', { userAgent: P.ua, platform: P.platform, userAgentMetadata: P.meta || undefined }); else await p.setUserAgent(P.ua);
  if (!realGpu) await p.evaluateOnNewDocument((g) => { for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) { const o = C.prototype.getParameter; C.prototype.getParameter = function (k) { return k === 0x9246 ? g : o.call(this, k); }; } }, P.gpu);
  if (kind !== 'android') await p.evaluateOnNewDocument(() => { delete Navigator.prototype.userAgentData; });   // WebKit has none
  await p.setViewport({ width: w, height: h, deviceScaleFactor: dpr, isMobile: true, hasTouch: touch }); if (touch) await c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await p.goto(`http://localhost:${port}/index.html?test&nopreview${q}`, { waitUntil: 'load' }); await sleep(700);
  p.f = new Map();
  const pts = () => [...p.f.entries()].map(([id, [x, y]]) => ({ x, y, id, radiusX: 8, radiusY: 8, force: 1 }));
  p.down = async (id, x, y) => { p.f.set(id, [x, y]); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts() }); };
  p.move = async (id, x, y) => { p.f.set(id, [x, y]); await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts() }); };
  p.up = async (id) => { const [x, y] = p.f.get(id); p.f.delete(id); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x, y, id, radiusX: 8, radiusY: 8, force: 1 }] }); };
  p.tapB = async (s, ms = 60) => { const [x, y] = await p.at(s); await p.down(9, x, y); await sleep(ms); await p.up(9); await sleep(60); };
  p.at = (s) => p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, s);
  p.play = async ({ mode = 'ffa', map, bots = 5, online = false, room } = {}) => { await p.evaluate(async (o) => { document.getElementById('bots').value = o.bots; document.querySelector(`#mode-seg [data-m="${o.mode}"]`).click(); if (o.map) document.querySelector(`[data-map="${o.map}"]`)?.click(); if (o.room) document.getElementById('room').value = o.room; await window.__start(o.online ? 'online' : 'offline'); }, { mode, map, bots, online, room }); await sleep(400); };
  p.go = (n = 0) => p.evaluate((n) => { const g = window.__hoptown.game; for (let i = 0; i < 900 && g.match.phase !== 'play'; i++) g.update(0.05); for (let i = 0; i < n; i++) g.update(0.05); return g.match.phase; }, n);
  p.G = (fn, ...a) => p.evaluate(`(${fn})(window.__hoptown.game, ...${JSON.stringify(a)})`);
  return p;
}
export async function pc(b, q = '', ctx) { const p = await (ctx || await b.createBrowserContext()).newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); await p.setViewport({ width: 1280, height: 720 }); await p.goto('http://localhost:8123/index.html?test&nopreview' + q, { waitUntil: 'load' }); await sleep(600); p.G = (fn, ...a) => p.evaluate(`(${fn})(window.__hoptown.game, ...${JSON.stringify(a)})`); return p; }
