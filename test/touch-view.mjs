// The interface must fill exactly the visible part of the screen, whatever size the browser thinks the page is.
// Recreates the iPhone home-screen bug: page laid out 1.28x too big, only a corner of it visible, pushed down 110 px.
import { launch, phone, sleep } from './phone-lib.mjs';
let bad = 0; const ok = (c, n, x = '') => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + n, x); };
const port = +(process.argv[2] || 8123), b = await launch();
const APP = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';   // home-screen app: no "Safari" in the name
const boxes = (p) => p.evaluate(() => { const v = visualViewport, R = (s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return [r.left - v.offsetLeft, r.top - v.offsetTop, r.width, r.height].map(Math.round); }; return { v: [Math.round(v.width), Math.round(v.height), Math.round(v.offsetTop)], game: R('#game'), hud: R('#hud'), btns: [...document.querySelectorAll('#touch .tb, #touch .sq, #touch .stick, #minimap, #topbar, #weapon, #vitals')].map(e => { const r = e.getBoundingClientRect(); return [e.id || e.className, r.left - v.offsetLeft, r.top - v.offsetTop, r.right - v.offsetLeft, r.bottom - v.offsetTop]; }), buf: [document.getElementById('game').width / v.width, document.getElementById('game').height / v.height] }; });
const fits = async (p, name) => {
  const o = await boxes(p), [W, H] = o.v, same = (r) => Math.abs(r[0]) < 2 && Math.abs(r[1]) < 2 && Math.abs(r[2] - W) < 2 && Math.abs(r[3] - H) < 2;
  const out = o.btns.filter(r => r[1] < -1 || r[2] < -1 || r[3] > W + 1 || r[4] > H + 1).map(r => r[0]);
  ok(same(o.game) && same(o.hud) && !out.length && Math.abs(o.buf[0] - o.buf[1]) < 0.02, name, `screen ${W}x${H} hud ${o.hud} view ${o.game}${o.v[2] ? ' page offset ' + o.v[2] : ''}${out.length ? ' OUTSIDE ' + out : ''}`);
};
const make = async (force, size) => {
  const p = await phone(b, 'iphone', { port, dpr: 1, size }); await p.setUserAgent(APP);
  await p.evaluateOnNewDocument((force) => {
    for (const k of ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen']) delete Element.prototype[k];     // iPhones have none
    for (const k of ['Width', 'Height']) { const real = Object.getOwnPropertyDescriptor(window, 'inner' + k).get; Object.defineProperty(window, 'inner' + k, { configurable: true, get: () => { const v = window.visualViewport; return v && v.width ? Math.round(v[k.toLowerCase()]) : real.call(window); } }); }
    if (force) document.addEventListener('DOMContentLoaded', () => {
      document.querySelector('meta[name=viewport]').content = 'width=device-width, initial-scale=1, viewport-fit=cover';           // without the first line of defence
      const s = document.createElement('style'); s.textContent = 'html{overflow:auto!important}#__wide{position:absolute;left:0;top:0;width:128vw;height:128vh;pointer-events:none}'; document.head.append(s);
      const d = document.createElement('div'); d.id = '__wide'; document.documentElement.append(d);
    });
  }, force); await p.reload({ waitUntil: 'load' }); await sleep(700); return p;
};
const turn = async (p, w, h) => { await p.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); await p.cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await sleep(900); };

for (const force of [false, true]) {
  const T = force ? 'oversized page: ' : 'normal page: ', p = await make(force);
  ok(await p.evaluate(() => document.documentElement.classList.contains('touch')), T + 'home-screen app is recognised as a phone');
  await p.play({}); await p.go(3); await sleep(300); await fits(p, T + 'match fills the screen');
  if (force) {   // iOS leaves the page shifted: do the same from outside the game, which can't be scrolled itself
    await p.evaluate(() => { const st = document.createElement('style'); st.id = 'pe'; st.textContent = 'body,body *{pointer-events:none!important}#__wide{pointer-events:auto!important}'; document.head.append(st); });
    await p.cdp.send('Input.synthesizeScrollGesture', { x: 420, y: 380, yDistance: -300, xDistance: 0, gestureSourceType: 'mouse', speed: 800 }); await sleep(900); await p.evaluate(() => document.getElementById('pe').remove());
    ok((await boxes(p)).v[2] > 90, T + 'page really is shifted'); await fits(p, T + 'interface follows the shift');
  }
  for (const [w, h, n] of [[393, 852, 'upright'], [852, 393, 'sideways'], [393, 852, 'upright again'], [852, 393, 'sideways again']]) { await turn(p, w, h); if (w > h) await fits(p, T + n); else ok(await p.evaluate(() => getComputedStyle(document.getElementById('rotate')).display !== 'none' && Math.abs(document.getElementById('rotate').getBoundingClientRect().width - visualViewport.width) < 2), T + n + ' shows the turn-your-phone screen, full size'); }
  // fingers land on what they see
  await p.G(g => { g.local.alive = true; g.local.hp = 100; g.local.spawnProt = 1e9; });
  const off = await p.evaluate(() => visualViewport.offsetTop), [jx, jy] = await p.at('#touch .tb-fire'); await p.down(1, jx, jy - off); await sleep(120); ok(await p.evaluate(() => document.querySelector('#touch .tb-fire').classList.contains('down')), T + 'Fire button takes the finger'); await p.up(1); await sleep(60);
  await p.down(2, 150, 280); await p.move(2, 150, 240); await sleep(150);
  const k = await p.evaluate(() => { const s = document.querySelector('#touch .stick').getBoundingClientRect(), v = visualViewport; return [s.left + s.width / 2, s.top + s.height / 2, v.offsetTop, !!window.__hoptown.game.input.stick]; });
  ok(Math.abs(k[0] - 150) < 3 && Math.abs(k[1] - k[2] - 280) < 3 && k[3], T + 'stick appears under the thumb', k.map(n => typeof n === 'number' ? Math.round(n) : n).join(' ')); await p.up(2);
  ok(!p.errs.length, T + 'no errors', p.errs.join(' | ')); await p.close();
}
{ // Safari in a tab: its bars leave 283 px of height
  const p = await make(false, [852, 283]); await p.play({}); await p.go(3); await sleep(300); await fits(p, 'under Safari\'s bars: match fits');
  const card = async (sel, n) => { const r = await p.evaluate((s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return [r.top, r.bottom, innerHeight, r.width]; }, sel); ok(r[3] > 0 && r[0] >= -1 && r[1] <= r[2] + 1, 'under Safari\'s bars: ' + n + ' fits', r.map(Math.round).join(' ')); };
  await p.tapB('[data-b=pause]'); await sleep(300); await card('.pause-card', 'pause menu');
  await turn(p, 852, 393); await card('.pause-card', 'pause menu after hiding the bars'); await p.close();
}
{ // typing a name with the keyboard up must not move the page
  const p = await make(false); const before = await p.evaluate(() => document.documentElement.style.getPropertyValue('--bh'));
  await p.evaluate(() => { const i = document.getElementById('name') || document.querySelector('input[type=text], input:not([type])'); i.focus(); window.__h = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height'); Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => 180 }); visualViewport.dispatchEvent(new Event('resize')); });
  await sleep(700); ok(await p.evaluate(() => document.documentElement.style.getPropertyValue('--bh')) === before, 'keyboard open: page stays put', before);
  await p.evaluate(() => { delete visualViewport.height; document.activeElement.blur(); }); await sleep(700); ok(await p.evaluate(() => document.documentElement.style.getPropertyValue('--bh')) === before, 'keyboard closed: page still right'); await p.close();
}
await b.close(); console.log(bad ? bad + ' FAILED' : 'ALL PASS'); process.exit(bad ? 1 : 0);
