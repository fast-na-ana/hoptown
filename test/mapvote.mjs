// Map vote: offline and online (three players), only real players count, the host can switch it off, a new host carries on,
// round numbers and wins survive the map change, and the round-end screen lets you leave.
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let bad = 0; const ok = (c, n, x = '') => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + n, x); }; const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const errs = [], room = 'VOTE' + Math.floor(Math.random() * 1e4);
async function open(name, o = {}) {
  const p = await b.newPage(); await p.setViewport({ width: 700, height: 420 }); p.on('pageerror', e => errs.push(name + ': ' + e.message));
  await p.goto(`http://localhost:8123/index.html?test&local=1&nopreview`, { waitUntil: 'load' });
  await p.evaluate((n, r, o) => { localStorage.setItem('hoptown.mapVote', 'true'); document.getElementById('name').value = n; document.getElementById('room').value = r; document.getElementById('bots').value = o.bots ?? 2; document.querySelector('#mode-seg [data-m="' + (o.mode || 'ffa') + '"]').click(); }, name, room, o);
  await p.evaluate((m) => window.__start(m), o.solo ? 'offline' : 'online'); await p.evaluate(() => { window.__hoptown.game.forceInput = true; }); return p;
}
const st = (p) => p.evaluate(() => { const g = window.__hoptown.game; return g && { host: g.isHost, map: g.mapId, ph: g.match.phase, t: +g.match.t.toFixed(1), round: g.match.round, on: g.vote.on, votes: Object.fromEntries([...g.vote.votes].map(([k, v]) => [(g.players.get(k) || {}).name || k, v])), next: g.vote.next, wins: g.local.wins, real: [...g.players.values()].filter(p => !p.isBot).length, end: g.endUp, sb: document.getElementById('sb-vote').textContent.slice(0, 60) }; });
const until = async (p, f, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { const s = await st(p); if (s && f(s)) return s; await sleep(150); } return st(p); };
const end = (p) => p.evaluate(() => { const g = window.__hoptown.game; g.local.kills = 9; g._endRound(); g.killcam.stop(); }), click = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); if (e && !e.disabled) e.click(); return !!e && !e.disabled; }, s);

// ---- offline: one vote is enough
{
  const p = await open('Solo', { solo: true, bots: 5 }); await until(p, s => s.ph === 'play'); await end(p); let s = await until(p, s => s.end);
  ok(s.t > 14, 'solo: longer break when there is a vote', s.t); await click(p, '[data-vote="saltworks"]'); await sleep(300); s = await st(p);
  ok(s.t <= 4, 'solo: one real player voted, so it hurries up', s.t); ok(Object.keys(s.votes).length === 1, 'solo: bots never vote', JSON.stringify(s.votes));
  s = await until(p, s => s.ph === 'warmup'); ok(s.map === 'saltworks' && s.round === 2 && s.wins === 1, 'solo: next round is on the chosen map, wins and round kept', JSON.stringify(s));
  await until(p, s => s.ph === 'play'); await end(p); await until(p, s => s.end); await click(p, '[data-votesw="0"]'); await sleep(200); s = await st(p); ok(!s.on && /Next: Saltworks/.test(s.sb), 'solo: voting switched off from the screen', s.sb);
  s = await until(p, s => s.ph === 'warmup'); ok(s.map === 'saltworks' && s.round === 3, 'solo: with voting off the map stays');
  await until(p, s => s.ph === 'play'); await end(p); s = await until(p, s => s.end); ok(s.t <= 12, 'solo: normal break without a vote', s.t);
  await click(p, '#sb-leave'); await sleep(500); ok(await p.evaluate(() => !window.__hoptown.game && document.getElementById('menu').style.display === 'block'), 'solo: Back to menu works'); await p.evaluate(() => localStorage.setItem('hoptown.mapVote', 'true')); await p.close();
}
// ---- Infection has one map, so there is nothing to vote on
{ const p = await open('Inf', { solo: true, bots: 4, mode: 'infect' }); await until(p, s => s.ph === 'play'); await end(p); const s = await until(p, s => s.end); ok(/Next: Hollow Pines/.test(s.sb) && s.t <= 12, 'infection: no vote, one map', s.sb); await p.close(); }
// ---- online
const A = await open('Alice'); await sleep(1500); const B = await open('Bob'); await sleep(800); const C = await open('Cleo');
await until(A, s => s.real === 3, 20000); await until(C, s => s.real === 3, 20000); await sleep(1500);
let all = await Promise.all([A, B, C].map(st)); const H = [A, B, C][all.findIndex(s => s.host)], G = [A, B, C].filter(p => p !== H); ok(all.filter(s => s.host).length === 1, 'online: one host');
await until(H, s => s.ph === 'play'); await end(H); await until(H, s => s.end); await until(G[0], s => s.end); await until(G[1], s => s.end);
ok(!(await click(G[0], '[data-votesw]')), 'online: only the host sees the voting switch');
await click(G[0], '[data-vote="drill"]'); await click(G[1], '[data-vote="drill"]'); await sleep(900); all = await Promise.all([H, ...G].map(st));
ok(all.every(s => Object.keys(s.votes).length === 2), 'online: everyone sees both votes', JSON.stringify(all.map(s => s.votes))); ok(all[0].t > 5, 'online: still waiting for the third player', all[0].t);
ok(await H.evaluate(() => { const g = window.__hoptown.game, n = g.vote.votes.size; g.vote.receive(g.bots[0].p.id, 'maple'); g.vote.receive('nobody', 'maple'); g.vote.receive([...g.players.keys()].find(k => k !== g.selfId && !g.players.get(k).isBot), 'hollowpines'); return g.vote.votes.size === n && ![...g.vote.votes.values()].includes('maple') && ![...g.vote.votes.values()].includes('hollowpines'); }), 'online: votes from bots, strangers and for wrong maps are ignored');
await click(H, '[data-vote="sunstone"]'); await sleep(500); ok((await st(H)).t <= 4, 'online: all voted, so it hurries up');
await until(H, s => s.ph === 'warmup'); await sleep(2500); all = await Promise.all([H, ...G].map(st)); ok(all.every(s => s.map === 'drill' && s.round === 2), 'online: everyone moves to the winner, 2 votes to 1', JSON.stringify(all.map(s => [s.map, s.round]))); ok(all[0].wins === 1, 'online: wins survive the map change');
// host leaves in the middle of the vote
await until(H, s => s.ph === 'play'); await end(H); for (const p of [H, ...G]) await until(p, s => s.end); await click(G[0], '[data-vote="maple"]'); await click(G[1], '[data-vote="maple"]'); await sleep(600);
await click(H, '#sb-leave'); await sleep(300); ok(await H.evaluate(() => !window.__hoptown.game), 'online: the host can leave from the round-end screen');
const s2 = await until(G[0], s => s.real === 2 && s.ph !== 'end', 30000); await sleep(2500); all = await Promise.all(G.map(st)); ok(all.filter(s => s.host).length === 1 && all.every(s => s.map === 'maple'), 'online: the new host finishes the vote', JSON.stringify(all.map(s => [s.host, s.map, s.ph])));
// host turns it off
const H2 = G[all.findIndex(s => s.host)], G2 = G.find(p => p !== H2); await H2.evaluate(() => { const e = document.getElementById('pause-mapvote'); e.checked = false; e.onchange(); }); await sleep(1500); ok(!(await st(G2)).on, 'online: guests are told voting is off');
await until(H2, s => s.ph === 'play'); await end(H2); await until(G2, s => s.end); ok(!(await click(G2, '[data-vote="drill"]')), 'online: nothing to tap when it is off'); await until(H2, s => s.ph === 'warmup'); await sleep(1500); ok((await st(G2)).map === 'maple', 'online: the host keeps the map');
ok(!errs.length, 'no errors', errs.slice(0, 3).join(' | ')); console.log(bad ? bad + ' FAILED' : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
