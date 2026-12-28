// Hold / tap to aim, with a mouse and with fingers.
import { launch, phone, pc, sleep } from './phone-lib.mjs';
const b = await launch(); let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + n, x === undefined ? '' : JSON.stringify(x)); };
const errs = [];

// ---- mouse
let p = await pc(b);
const start = () => p.evaluate(async () => { document.getElementById('bots').value = 0; await window.__start('offline'); const g = window.__hoptown.game; g.forceInput = true; Object.defineProperty(document, 'pointerLockElement', { get: () => document.getElementById('game'), configurable: true }); while (g.match.phase !== 'play') g.update(1 / 30); });
const btn = (type) => p.evaluate((t) => { document.dispatchEvent(new MouseEvent(t, { button: 2, bubbles: true })); }, type);
const ads = (q = p) => q.evaluate(() => { const g = window.__hoptown.game; for (let i = 0; i < 40; i++) g.update(1 / 60); return g.view.ads; });
const click = async () => { await btn('mousedown'); await btn('mouseup'); };
const key = (c) => p.evaluate((c) => { for (const t of ['keydown', 'keyup']) document.dispatchEvent(new KeyboardEvent(t, { code: c, bubbles: true })); }, c);
ok('mouse: hold is the default', await p.evaluate(() => document.querySelector('#aim-seg .on').dataset.v) === 'hold');
await start(); await btn('mousedown'); let on = await ads(); await btn('mouseup'); let off = await ads(); ok('  aims while held, stops on release', on === 1 && off === 0, [on, off]);
await p.evaluate(() => document.querySelector('#aim-seg [data-v="tap"]').click());
await click(); on = await ads(); await click(); off = await ads(); ok('mouse tap: one click aims, the next one stops', on === 1 && off === 0, [on, off]);
await click(); await ads(); await p.evaluate(() => { const g = window.__hoptown.game; g.local.mag.rifle = 5; }); await key('KeyR');
await p.evaluate(() => { const g = window.__hoptown.game; for (let i = 0; i < 240; i++) g.update(1 / 60); }); ok('  still aiming after a reload', await ads() === 1);
await key('Digit3'); await ads(); await key('Digit1'); ok('  taking out the knife lowers it for good', await ads() === 0);
await click(); await ads(); await p.evaluate(() => { const g = window.__hoptown.game; g.kill(g.local, null, 'fall', false); for (let i = 0; i < 300; i++) g.update(1 / 60); }); ok('  so does dying', await p.evaluate(() => window.__hoptown.game.local.alive) && await ads() === 0);
await p.reload({ waitUntil: 'load' }); ok('  the choice is remembered', await p.evaluate(() => document.querySelector('#aim-seg .on').dataset.v) === 'tap');
errs.push(...p.errs); await p.close();

// ---- fingers
p = await phone(b, 'android', { dpr: 1 }); await p.play({ bots: 0 }); await p.go();
const wait = async (want) => { let v; for (let i = 0; i < 40; i++) { v = await p.G(g => g.view.ads); if (Math.abs(v - want) < 0.05) break; await sleep(50); } return v; };
ok('phone: tap is the default', await p.evaluate(() => document.querySelector('#t-aim .on').dataset.v) === 'tap');
await p.tapB('.tb-aim'); on = await wait(1); await p.tapB('.tb-aim'); off = await wait(0); ok('  tap on, tap off', on > 0.95 && off < 0.05, [on, off]);
await p.evaluate(() => document.querySelector('#t-aim [data-v="hold"]').click());
const [x, y] = await p.at('.tb-aim'); await p.down(3, x, y); on = await wait(1); const y0 = await p.G(g => g.view.yaw); for (let i = 1; i < 9; i++) { await p.move(3, x - i * 8, y); await sleep(20); } await sleep(150);
const turned = Math.abs(await p.G(g => g.view.yaw) - y0), still = await wait(1); await p.up(3); off = await wait(0);
ok('phone hold: aims while the finger is down', on > 0.95 && off < 0.05, [on, off]); ok('  and you can drag to look meanwhile', turned > 0.02 && still > 0.95, turned);
await p.tapB('.tb-aim'); off = await wait(0); ok('  a quick tap does not leave you stuck aiming', off < 0.05, off);
errs.push(...p.errs); await p.close();

ok('no errors', !errs.length, errs); console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
