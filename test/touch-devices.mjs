// Which devices count as a phone.
// who counts as a phone? every row is a different device or a different way of faking one
import { launch, phone, pc, sleep } from './phone-lib.mjs';
const b = await launch();
const info = (p) => p.evaluate(async () => { const m = document.getElementById('t-assist'); return { touchUi: document.documentElement.classList.contains('touch'), assistUnlocked: !!document.getElementById('touch') && !m.disabled, layer: !!document.getElementById('touch') }; });
const run = async (n, p) => { await p.play?.({}); const pf = p.play ? await p.G(g => g.local.pf) : (await p.evaluate(() => window.__start('offline')), await sleep(500), await p.G(g => g.local.pf)); console.log(n.padEnd(58), JSON.stringify(await info(p)), 'tag', pf === 'm' ? 'Mobile' : 'PC', p.errs.length ? p.errs : ''); await p.close(); };
await run('Android phone', await phone(b)); await run('iPhone', await phone(b, 'iphone')); await run('iPad', await phone(b, 'ipad'));
await run('PC, normal browser', await pc(b));
await run('PC faking a phone in dev tools (UA + touch)', await phone(b, 'android', { realGpu: true, realPlatform: true }));
await run('PC faking UA, touch AND platform, real graphics card', await phone(b, 'android', { realGpu: true }));
await run('PC faking UA, touch and graphics, real platform', await phone(b, 'android', { realPlatform: true }));
await run('PC with only the user agent changed, no touch', await phone(b, 'android', { touch: false, realPlatform: true, realGpu: true }));
await b.close();
