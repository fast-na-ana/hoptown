// Text chat with four real clients: typing doesn't move you, All reaches everybody, Team only teammates, and what a
// stranger's browser sends is cleaned up and slowed down.   node test/chat.mjs
import { launch, phone, pc, sleep } from './phone-lib.mjs';
const b = await launch(); let bad = 0; const ok = (n, c, x = '') => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + n, x === '' ? '' : JSON.stringify(x)); };
const ctx = await b.createBrowserContext(), names = ['Ann', 'Bob', 'Cem', 'Dee'], P = [];
for (const [i, n] of names.entries()) P.push(i === 3 ? await phone(b, 'android', { dpr: 1, ctx, q: '&local' }) : await pc(b, '&local', ctx));
for (const [i, p] of P.entries()) await p.evaluate(async (n) => { document.getElementById('name').value = n; document.getElementById('bots').value = 0; document.querySelector('#mode-seg [data-m="tdm"]').click(); document.getElementById('room').value = 'CHAT'; await window.__start('online'); window.g = window.__hoptown.game; if (n !== 'Dee') g.forceInput = true; }, names[i]);
const all = (f, ...a) => Promise.all(P.map(p => p.evaluate(f, ...a))), until = async (f, s = 20) => { for (let i = 0; i < s * 5; i++) { if ((await all(f)).every(Boolean)) return true; await sleep(200); } return false; };
ok('four players, two teams', await until(() => [...g.players.values()].filter(p => p.team && p.name !== '...').length === 4));
const rows = () => all(() => [...document.querySelectorAll('.chat-row')].map(r => [...r.children].map(c => c.textContent).join('|')).filter(t => !t.startsWith('Press'))), has = async (t) => (await rows()).map(r => r.includes(t));
const teams = await P[0].evaluate(() => Object.fromEntries([...g.players.values()].map(p => [p.name, p.team]))), mates = names.map(n => teams[n] === teams.Ann);
const type = async (p, t) => { await p.bringToFront(); await p.keyboard.press('KeyY'); await p.keyboard.type(t); };

await type(P[0], 'hello wasd'); let s = await P[0].evaluate(() => ({ text: document.getElementById('chat-in').value, keys: g.input.keys.size })); ok('Y opens it, the letters go into the box and not into the game', s.text === 'hello wasd' && !s.keys, s);
await P[0].keyboard.press('Enter'); await sleep(700); ok('All: everybody reads it', (await has('Ann|hello wasd')).every(Boolean), await rows());
ok('sending closes it', await P[0].evaluate(() => !window.__chat.isOpen && document.activeElement === document.body));
await type(P[0], 'team only'); await P[0].keyboard.press('Tab'); ok('Tab switches to Team', await P[0].evaluate(() => document.getElementById('chat-ch').textContent) === 'Team');
await P[0].keyboard.press('Enter'); await sleep(700); s = await has('Team|Ann|team only'); ok('Team: teammates read it, the others never get it', mates.filter(Boolean).length === 2 && s.every((x, i) => x === mates[i]), [mates, s]);
await type(P[0], 'never mind'); await P[0].keyboard.press('Escape'); await sleep(300); ok('Esc cancels', !(await rows()).flat().some(t => t.includes('never mind')) && await P[0].evaluate(() => !window.__chat.isOpen && !document.getElementById('chat-in').value));

await P[1].evaluate(() => { for (const p of g.players.values()) if (p !== g.local) { g.net.send('chat', { m: '<img src=x onerror="window.pwned=1">\n\u202Eabc' + 'x'.repeat(5000) }, p.id); g.net.send('chat', { m: 5 }, p.id); g.net.send('chat', null, p.id); for (let i = 0; i < 40; i++) g.net.send('chat', { m: 'spam ' + i }, p.id); } }); await sleep(1500);
s = await P[0].evaluate(() => ({ pwned: !!window.pwned, img: document.querySelectorAll('#chat img').length, long: Math.max(...[...document.querySelectorAll('.chat-row span')].map(e => e.textContent.length)), spam: [...document.querySelectorAll('.chat-row')].filter(r => r.textContent.includes('spam')).length })); ok('no code, no walls of text, no flood', !s.pwned && !s.img && s.long <= 120 && s.spam <= 8, s);

await sleep(5200); await P[3].bringToFront(); await sleep(400); await P[3].evaluate(() => document.getElementById('resume').click()); await sleep(200);   // (a phone that comes back from another tab is paused)
await P[3].tapB('.sq.chat'); await sleep(200); ok('phone: the speech bubble opens it', await P[3].evaluate(() => window.__chat.isOpen && document.activeElement.id === 'chat-in'));
await P[3].keyboard.type('from my phone'); await P[3].keyboard.press('Enter'); await sleep(700); ok('phone: everybody reads it', (await has('Dee|from my phone')).every(Boolean));
ok('phone: typing does not count as a keyboard (aim assist stays)', await P[3].evaluate(() => g.local.pf === 'm'));
await P[3].tapB('.sq.chat'); await sleep(200); const [x, y] = [600, 300]; await P[3].down(1, x, y); await P[3].up(1); ok('phone: touching the game closes it', await P[3].evaluate(() => !window.__chat.isOpen));
ok('no errors', P.every(p => !p.errs.length), P.map(p => p.errs)); console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
