// Accounts from start to finish against the Firebase emulators: the real sign-in window, usernames, proofs, progress.
//   npx firebase-tools@15 emulators:start --project demo-hoptown        (needs Java 21)
//   npm run serve   and then   node test/account.mjs [signin|devices|trouble]      no name = all of them, side by side
import puppeteer from 'puppeteer-core';
const FS = 'http://127.0.0.1:8080/v1/projects/demo-hoptown/databases/(default)/documents/', OWNER = { headers: { Authorization: 'Bearer owner' } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms)), tag = Math.random().toString(36).slice(2, 6).replace(/[^a-z2-9]/g, 'x');
const db = async (path) => { const r = await fetch(FS + path, OWNER); return r.status === 404 ? null : (await r.json()).fields; };
const cloudSave = async (uid) => { const d = await db('saves/' + uid); return d && JSON.parse(d.data.stringValue); };
let bad = 0, n = 0, part = '';
const ok = (what, v, extra = '') => { n++; if (!v) bad++; console.log(`${v ? 'ok  ' : 'FAIL'} ${part}: ${what}${v ? '' : ' ' + JSON.stringify(extra)}`); };
const until = async (f, ms = 20000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) return v; await sleep(150); } };

const browser = () => puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 120000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
async function device(b, { q = '&emu', xp = 0, before, size = { width: 1366, height: 768 } } = {}) {   // a browser of its own: nothing shared with the others
  const c = await b.createBrowserContext(), p = await c.newPage(); p.ctx = c; p.errs = []; p.reads = 0; p.google = 0;
  p.on('pageerror', e => p.errs.push(e.message)); p.on('request', r => { const u = r.url(); if (/:8080\/v1.*documents\/profiles\//.test(u) && r.method() === 'GET') p.reads++; if (/google|:9099|:8080|cloud-/.test(u)) p.google++; });
  await p.setViewport(size); if (before) await before(p);
  await p.goto(`http://localhost:8123/index.html?test&nopreview${q}`, { waitUntil: 'load' });
  if (xp) await p.evaluate((xp) => { const f = window.__t.profile; f.d.xp = xp; f.d.stats.kills = xp / 100; f.save(); }, xp);
  return p;
}
const box = (p) => p.evaluate(() => { document.querySelector('.navb[data-screen="profile"]').click(); return document.querySelector('.acct').innerText; });
const dlg = (p) => p.evaluate(() => { const d = document.querySelector('.acct-dlg'); return d ? d.innerText : ''; });
const press = (p, s) => p.waitForSelector(s + ':not(:disabled)', { timeout: 30000 }).then(h => h.click());
const xpOf = (p) => p.evaluate(() => window.__t.profile.d.xp), uidOf = (p) => p.evaluate(() => window.__acct.account.uid);
async function google(p, mail) {   // the emulator's stand-in for Google's window
  await box(p); await press(p, '[data-acct="in"]'); await choose(p, mail, '.acct-dlg [data-go]');
}
async function choose(p, mail, button) {
  let late; const pop = new Promise((r, no) => { late = setTimeout(() => no(new Error('the Google window did not open')), 30000); p.once('popup', (w) => { clearTimeout(late); r(w); }); }); pop.catch(() => { }); await press(p, button);
  const w = await pop; await w.waitForFunction(() => document.readyState === 'complete' && document.querySelector('#add-account-button'), { timeout: 30000, polling: 100 });
  await w.evaluate((m) => {
    const old = [...document.querySelectorAll('.js-reuse-account')].find(x => x.innerText.includes(m)); if (old) return setTimeout(() => old.click(), 50);
    document.querySelector('#add-account-button').click();
    for (const [id, v] of [['email-input', m], ['display-name-input', 'Secret Realname']]) { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }
    setTimeout(() => document.querySelector('#sign-in').click(), 50);
  }, mail);
}
async function name(p, v) { await p.waitForSelector('#acct-name', { timeout: 30000 }); await p.$eval('#acct-name', (e, v) => { e.value = v; }, v); await press(p, '.acct-dlg [data-go]'); }
const signedIn = (p) => until(() => p.evaluate(() => !document.querySelector('.acct-dlg') && window.__acct.account.name));
const signup = async (p, who, nm) => { await google(p, who + tag + '@example.com'); await name(p, nm); const got = await signedIn(p); return got && uidOf(p); };
const proof = (p, t) => p.evaluate((t) => window.__acct.proof(t), t), check = (p, a, t) => p.evaluate((a, t) => window.__acct.check(a, t), a, t);

const parts = {
  async signin(b) {
    const nm = 'Fox_' + tag, p = await device(b, { xp: 5000 }), p0 = 'Guesty';
    await p.evaluate((v) => { localStorage.setItem('hoptown.name', JSON.stringify(v)); document.getElementById('name').value = v; }, p0);
    ok('guest sees the button', /Sign in with Google/.test(await box(p)));
    ok('nothing contacts Google before the click', p.google === 0, p.google);
    await google(p, 'fox' + tag + '@example.com');
    await p.waitForSelector('#acct-name', { timeout: 30000 }); ok('asks for a username, callsign filled in', (await p.$eval('#acct-name', e => e.value)) === p0);
    await p.screenshot({ path: 'test/shots/acct-name.png' });
    await name(p, 'a b'); ok('refuses spaces', /Only letters/.test(await dlg(p)), await dlg(p));
    await name(p, nm); ok('signed in', (await signedIn(p)) === nm, await dlg(p));
    const uid = await uidOf(p), prof = await db('profiles/' + uid), cs = await until(() => cloudSave(uid));
    ok('guest progress came along', (await xpOf(p)) === 5000 && cs && cs.xp === 5000, cs);
    ok('profile holds the name and keys only', prof.name.stringValue === nm && Object.keys(prof).sort().join() === 'keys,name', prof);
    ok('no mail or real name in the database', !/example|Realname/i.test(JSON.stringify([prof, await db('usernames/' + nm.toLowerCase().replace(/[1i]/g, 'l')), cs])));
    ok('username is the callsign and locked', await p.$eval('#name', (e, nm) => e.value === nm && e.readOnly, nm));
    await p.screenshot({ path: 'test/shots/acct-in.png' });
    await p.reload({ waitUntil: 'load' }); ok('still signed in after a reload', (await uidOf(p)) === uid && (await xpOf(p)) === 5000 && await p.$eval('#name', (e, nm) => e.value === nm, nm));
    const xp1 = await p.evaluate(async () => { const f = window.__t.profile; f.startMatch('ffa'); f.onKill({ weapon: 'rifle' }); f.finishMatch({ won: true }); return f.d.xp; });
    ok('a finished match is saved online', await until(async () => (await cloudSave(uid)).xp === xp1, 25000), await cloudSave(uid));
    await box(p); await press(p, '[data-acct="out"]'); await until(async () => !(await uidOf(p)), 30000);
    ok('signed out: guest again with the old callsign', !(await uidOf(p)) && (await p.$eval('#name', e => e.value + e.readOnly)) === p0 + 'false' && (await xpOf(p)) === 0, await p.$eval('#name', e => e.value));
    ok('nothing of the account stays in the browser', !(await p.evaluate(() => Object.keys(localStorage).filter(k => /account|profile\./.test(k)).join())));
    ok('its key is off the profile', !((await db('profiles/' + uid)).keys.arrayValue.values || []).length);
    await p.evaluate(() => { const f = window.__t.profile; f.d.xp = 90000; f.save(); });
    await google(p, 'fox' + tag + '@example.com'); ok('offers guest progress that is ahead', await until(async () => /guest progress/.test(await dlg(p))) && (await xpOf(p)) === xp1, await dlg(p));
    await p.screenshot({ path: 'test/shots/acct-guest.png' }); await press(p, '.acct-dlg [data-go]');
    ok('added after a yes', (await xpOf(p)) === 90000 && await until(async () => (await cloudSave(uid)).xp === 90000, 25000));
    const q = await device(b); await google(q, 'copycat' + tag + '@example.com'); await name(q, nm.toUpperCase());
    ok('taken name is refused', await until(async () => /is taken/.test(await dlg(q))), await dlg(q));
    await press(q, '.acct-dlg [data-no]'); await sleep(1500); ok('cancelled: still a guest', !(await uidOf(q)) && !(await dlg(q)));
    ok('no page errors', !p.errs.length && !q.errs.length, [p.errs, q.errs]);
  },
  async devices(b) {
    const nm = 'Two_' + tag, [a, c, g] = await Promise.all([device(b, { xp: 3000 }), device(b, { xp: 700 }), device(b)]), uid = await signup(a, 'two', nm);
    const t = 'match key ' + tag, pr = await proof(a, t);
    ok('proof is small and shows nothing private', pr && pr.uid === uid && Object.keys(pr).sort().join() === 'key,sig,uid' && JSON.stringify(pr).length < 300, pr);
    ok('guests have no proof', (await proof(g, t)) === null);
    const r = await check(g, pr, t); ok('a guest can check it', r && r.uid === uid && r.name === nm && Object.keys(r).length === 2, r);
    for (let i = 0; i < 5; i++) await check(g, await proof(a, t + i), t + i);
    ok('six checks cost one lookup', g.reads === 1, g.reads);
    ok('guests check without loading Firebase', !(await g.evaluate(() => performance.getEntriesByType('resource').some(x => /cloud-/.test(x.name)))));
    ok('wrong text', (await check(g, pr, t + '!')) === null);
    ok('someone else\'s uid', (await check(g, { ...pr, uid: 'someoneelse' }, t)) === null);
    ok('broken signature', (await check(g, { ...pr, sig: 'A' + pr.sig.slice(1, 85) + 'A' }, t)) === null);
    ok('nonsense', (await Promise.all([null, 5, {}, { uid: '../x', key: pr.key, sig: pr.sig }, { uid: {}, key: [], sig: 1 }].map(x => check(g, x, t)))).every(x => x === null));
    ok('nonsense costs no lookup', g.reads === 1, g.reads);
    const forged = await g.evaluate(async (uid, t) => { const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']), b = (x) => btoa(String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); return { uid, key: b(await crypto.subtle.exportKey('raw', k.publicKey)), sig: b(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k.privateKey, new TextEncoder().encode(`hoptown:1:${uid}:${t}`))) }; }, uid, t);
    ok('signed with a stranger\'s key', (await check(g, forged, t)) === null);
    ok('private key can\'t be taken out', await a.evaluate((uid) => new Promise(r => { const o = indexedDB.open('hoptown'); o.onsuccess = () => { const q = o.result.transaction('keys').objectStore('keys').get(uid); q.onsuccess = () => { o.result.close(); const k = q.result.pair.privateKey; crypto.subtle.exportKey('jwk', k).then(() => r(false), () => r(!k.extractable)); }; }; }), uid));
    await google(c, 'two' + tag + '@example.com'); ok('second device signs in without the first', (await signedIn(c)) === nm && (await xpOf(c)) === 3000, await dlg(c));
    ok('its lower guest progress is left alone', await c.evaluate(() => JSON.parse(localStorage.getItem('hoptown.profile')).xp === 700));
    const g2 = await device(b), pc = await proof(c, t), pa = await proof(a, t); ok('both devices are accepted', pc.key !== pa.key && (await check(g2, pc, t)).name === nm && (await check(g2, pa, t)).name === nm);
    await Promise.all([a.evaluate(() => { const f = window.__t.profile; f.d.gunKills.rifle = 40; f.d.xp = 4000; f.startMatch('ffa'); f.finishMatch({}); }), c.evaluate(() => { const f = window.__t.profile; f.d.gunKills.smg = 30; f.startMatch('ffa'); f.finishMatch({}); })]);
    const m = await until(async () => { const s = await cloudSave(uid); return s.gunKills.rifle === 40 && s.gunKills.smg === 30 && s; }, 45000); ok('progress from both devices is combined', m && m.xp >= 4250, await cloudSave(uid));
    await a.evaluate(() => { window.__t.profile.reset(); window.__t.profile.startMatch('ffa'); window.__t.profile.finishMatch({}); }); await until(async () => (await cloudSave(uid)).xp === 250, 45000);
    await c.reload({ waitUntil: 'load' }); ok('a reset reaches the other device', await until(async () => (await xpOf(c)) === 250), await xpOf(c));
    await box(a); await press(a, '[data-acct="delete"]'); await a.waitForSelector('.acct-dlg [data-go]:not(:disabled)'); await a.screenshot({ path: 'test/shots/acct-delete.png' }); await press(a, '.acct-dlg [data-go]');
    await until(async () => !(await uidOf(a)), 30000); const left = await Promise.all(['profiles/' + uid, 'saves/' + uid, 'usernames/' + nm.toLowerCase().replace(/[1i]/g, 'l')].map(db));
    const users = await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-hoptown/accounts:query', { method: 'POST', headers: { ...OWNER.headers, 'Content-Type': 'application/json' }, body: '{}' })).json();
    ok('delete removes profile, save, name and login', left.every(x => x === null) && !(users.userInfo || []).some(u => u.localId === uid), left);
    await c.reload({ waitUntil: 'load' }); ok('the other device notices', await until(async () => !(await uidOf(c))) && /deleted/.test(await box(c)), await box(c));
    ok('no page errors', [a, c, g, g2].every(x => !x.errs.length), [a.errs, c.errs, g.errs]);
  },
  async trouble(b) {
    const off = await device(b, { q: '' }), t0 = await box(off), set = await off.evaluate(() => window.__acct.account.available);
    if (!set) ok('no config: no button, no proof', !/Sign in with|Delete account/.test(t0) && /guest/.test(t0) && (await proof(off, 'x')) === null, t0);
    else ok('config set: the button is there, guests have no proof', /Sign in with Google/.test(t0) && (await proof(off, 'x')) === null, t0);
    ok('a guest never contacts Google', off.google === 0, off.google);
    const block = (p) => p.setRequestInterception(true).then(() => p.on('request', r => (p.cut && /google|:9099|:8080|cloud-/.test(r.url()) ? r.abort() : r.continue())));
    const p = await device(b, { xp: 900, before: async (p) => { p.cut = true; await block(p); } });
    await box(p); await press(p, '[data-acct="in"]'); ok('unreachable: says so', await until(async () => /could not be reached/.test(await dlg(p))), await dlg(p));
    await p.keyboard.press('Escape'); ok('Esc closes only the window', !(await dlg(p)) && await p.$eval('#screen', e => !e.hidden));
    ok('and a guest match still starts', await p.evaluate(async () => { document.getElementById('bots').value = 1; await window.__start('offline'); return !!window.__hoptown.game; }));
    p.cut = false; await until(() => p.evaluate(() => !!document.pointerLockElement), 3000); await p.evaluate(() => { document.getElementById('quit').click(); }); await until(() => p.evaluate(() => !document.pointerLockElement), 3000);
    const nm = 'Cut_' + tag, uid = await signup(p, 'cut', nm); ok('works once it is back', !!uid && (await xpOf(p)) === 900, await dlg(p));
    p.cut = true; await p.reload({ waitUntil: 'load' }); ok('offline start: name, progress and proof are there', (await p.$eval('#name', e => e.value)) === nm && (await xpOf(p)) === 900 && !!(await proof(p, 'x')));
    ok('offline check gives null', (await check(p, await proof(p, 'x'), 'x')) === null);
    ok('says that it is not saved online yet', await until(async () => /Not saved online yet/.test(await box(p))), await box(p));
    await p.evaluate(() => { const f = window.__t.profile; f.startMatch('ffa'); f.finishMatch({}); }); p.cut = false; await p.evaluate(() => dispatchEvent(new Event('online')));
    ok('saved after the connection returns', await until(async () => (await cloudSave(uid)).xp === 1150, 40000), await cloudSave(uid));
    const ph = await device(b, { size: { width: 852, height: 393, deviceScaleFactor: 2, isMobile: true, hasTouch: true } }); await box(ph); await ph.screenshot({ path: 'test/shots/acct-phone.png' }); await press(ph, '[data-acct="in"]'); await ph.waitForSelector('.acct-dlg [data-go]:not(:disabled)'); await ph.screenshot({ path: 'test/shots/acct-phone-in.png' });
    ok('sign-in window fits a phone', await ph.evaluate(() => { const r = document.querySelector('.acct-dlg').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
    ok('no page errors', !p.errs.length && !off.errs.length && !ph.errs.length, [p.errs, off.errs, ph.errs]);
  },
};
if (process.argv[2]) {
  part = process.argv[2]; const b = await browser();
  try { await parts[part](b); } catch (e) { bad++; console.log(`FAIL ${part}: stopped, ${e.stack.split('\n').slice(0, 4).join(' ')}`); for (const c of b.browserContexts()) for (const p of await c.pages()) console.log('   ', p.url().slice(0, 90), JSON.stringify(await dlg(p).catch(() => ''))); }
  await b.close(); console.log(`${part}: ${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
} else {
  const { spawn } = await import('node:child_process');
  const codes = await Promise.all(Object.keys(parts).map(k => new Promise(r => spawn(process.execPath, [process.argv[1], k], { stdio: 'inherit' }).on('exit', r)))); process.exit(codes.some(Boolean) ? 1 : 0);
}
