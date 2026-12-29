// Plant & Defuse is fair and easy to read:
//  - nobody ever starts a round inside somebody else, also with more players than spots
//  - everybody has the same standard guns and knife, whatever they fitted elsewhere, and gets their own back in other modes
//  - silencers: on by default on the SMG, T changes them, firing or switching breaks it off, others see it, it stays for the next round
//  - every player model is all red or all blue, names over enemies are hidden
//  - online: each player gets their own place from the host, and a silencer change arrives
import { launch, page, sleep } from './step-lib.mjs';
const b = await launch(); let bad = 0; const ok = (n, c, x = '') => { console.log((c ? 'ok   ' : 'FAIL ') + n + (x !== '' ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : '')); if (!c) bad++; };
const GUNS = ['rifle', 'smg', 'shotgun', 'sniper', 'burst', 'brute', 'lmg', 'autosg', 'dmr', 'pistol', 'hcannon', 'mpistol'];
// somebody who owns everything and has it all fitted
const veteran = async (p, name = 'Vet') => { await p.evaluate((GUNS, name) => { const d = JSON.parse(localStorage.getItem('hoptown.profile')); Object.assign(d, { v: 2, xp: 2e6, gunKills: Object.fromEntries(GUNS.map(g => [g, 999])) }); d.equip.att = Object.fromEntries(GUNS.map(g => [g, { mag: 'fast', stock: 'heavy', muzzle: 'supp' }])); localStorage.setItem('hoptown.profile', JSON.stringify(d)); localStorage.setItem('hoptown.loadout', JSON.stringify({ primary: 'smg', secondary: 'mpistol', melee: 'katana' })); localStorage.setItem('hoptown.name', JSON.stringify(name)); }, GUNS, name); await p.reload({ waitUntil: 'load' }); };

// ---------------------------------------------------------------- places
for (const map of ['saltworks', 'sunstone']) {
  const p = await page(b); await p.start({ mode: 'plant', map, bots: 9 }); await p.step(0.1);
  const r = await p.evaluate(() => {
    const P = g.plant, near = () => { const all = [...g.players.values()].filter(q => q.alive); let m = 99; for (const x of all) for (const y of all) if (x !== y && Math.abs(x.ms.pos[1] - y.ms.pos[1]) < 2) m = Math.min(m, Math.hypot(x.ms.pos[0] - y.ms.pos[0], x.ms.pos[2] - y.ms.pos[2])); return +m.toFixed(2); };
    let min = 99; for (let k = 0; k < 60; k++) { P._startRound(); min = Math.min(min, near()); }
    // everybody on one team: more players than there are spots
    for (const q of g.players.values()) g.setTeam(q, 'A'); let full = 99; const pool = g.spawnPool(g.local).slice(0, 4); g.spawnPool = () => pool; for (let k = 0; k < 30; k++) { P._startRound(); full = Math.min(full, near()); }
    const alive = [...g.players.values()].filter(q => q.alive).length, spots = pool.length; let stuck = 0; __step(0.5); for (const q of g.players.values()) if (q.ms.pos[1] < -5) stuck++; return { min, full, alive, spots, stuck };
  });
  ok(`${map}: nobody shares a place`, r.min > 1, r); ok(`${map}: ten players on four spots still stand apart`, r.full > 0.9 && r.alive === 10 && !r.stuck, r.full); ok(`${map}: no page errors`, !p.errs.length, p.errs); await p.close();
}

// ---------------------------------------------------------------- standard guns, silencer, team looks
{
  const p = await page(b); await veteran(p); await p.start({ mode: 'plant', map: 'saltworks', bots: 7 });
  await p.evaluate(() => {
    for (const q of g.bots) { q.think = q.step = () => { }; }
    window.quiet = () => { g.plant.t = 60; g.setPanel(null); }; window.wait = (s) => { for (let t = 0; t < s; t += 0.1) { quiet(); __step(0.1); } };
    window.press = (k) => { quiet(); g.input.pressed.add(k); __step(1 / 60); }; window.hold = (w) => { const L = g.local; L.inv.primary = w; g.plant._applyInv(L, true); wait(0.5); };
    while (g.plant.ph !== 'live') __step(0.25);
  });
  const std = await p.evaluate((GUNS) => { const T = window.__t, L = g.local, off = []; for (const w of GUNS) { const W = T.effectiveWeapon(w, g.partsOn(L, w)), B = T.WEAPONS[w], sil = w === 'smg'; if (W.mag !== B.mag || W.reload !== B.reload || W.recoilPitch !== B.recoilPitch || !!W.suppressed !== sil) off.push(w); } g.melee(L, 0, 0); return { off, fitted: Object.keys(L.att.smg).length, melee: g.vm.blade, kit: g.kitOf(L).m, bots: g.bots.filter(q => g.kitOf(q.p).m !== 'knife').length }; }, GUNS);
  ok('every gun is the standard one, only the SMG has a silencer', std.off.length === 0 && std.fitted === 3, std); ok('everybody fights with the same knife', std.melee === 'knife' && std.kit === 'knife' && std.bots === 0);

  const s = await p.evaluate(() => {
    const L = g.local, P = g.plant, on = (w) => P.silenced(L, w), out = {}; wait(1);
    hold('mpistol'); out.before = on('mpistol'); press('KeyT'); wait(0.4); out.busy = !!L.twist && !on('mpistol') && !g.view.ads; wait(1.4); out.after = on('mpistol') && g.W(L).suppressed && !L.twist; out.model = g.vm.models.mpistol.key;
    press('KeyT'); wait(0.4); const m = L.mag.mpistol; g.input.mouseL = true; wait(0.2); g.input.mouseL = false; wait(1.5); out.fire = m > L.mag.mpistol && on('mpistol') && !L.twist;
    press('KeyT'); wait(0.4); press('Digit2'); wait(1.8); out.switched = L.weapon === 'pistol' && on('mpistol') && !on('pistol') && !L.twist;
    press('KeyR'); hold('smg'); out.smg = on('smg'); press('KeyT'); wait(1.8); out.smgOff = !on('smg') && !g.W(L).suppressed;
    hold('shotgun'); press('KeyT'); wait(0.2); out.none = !L.twist && document.getElementById('wpn-sil').style.display === 'none'; hold('rifle'); press('KeyT'); wait(0.2); out.vx = !L.twist && !P.silencerInfo(L);
    P._startRound(); while (P.ph !== 'live') __step(0.25); out.kept = on('mpistol') && !on('smg'); out.dmg = window.__t.WEAPONS.rifle.damage; return out;
  });
  ok('T fits a silencer and takes it off again', !s.before && s.busy && s.after && s.smg && s.smgOff, s); ok('firing or switching breaks it off', s.fire && s.switched); ok('guns without one ignore the key, the VX-9 too', s.none && s.vx); ok('your choice stays for the next round', s.kept);

  const look = await p.evaluate(() => {
    const out = { wrong: [], tags: [], seen: { A: new Set(), B: new Set() } }, skins = ['default', 'arctic', 'jungle', 'crimson', 'royal', 'nightops', 'desert', 'gold'], T = window.__t; g.local.alive = true;
    g.bots.forEach((q, i) => { q.p.skin = skins[i % 8]; g._newAvatar(q.p); }); __step(0.1);
    for (const q of g.players.values()) { const id = g.skinOf(q); out.seen[q.team].add(id); if (!id.endsWith('@' + q.team)) out.wrong.push(id); if (!q.isLocal && q.avatar && q.alive && q.avatar.tag.visible === g.isEnemy(g.local, q)) out.tags.push(q.name); }
    out.seen = [out.seen.A.size, out.seen.B.size]; return out;
  });
  ok('every model wears its team colour, in several versions', !look.wrong.length && look.seen[0] > 1 && look.seen[1] > 1, look); ok('names show over teammates only', !look.tags.length, look.tags);

  // away from the keyboard: back in with the next round, not with a second life in this one
  const afk = await p.evaluate(() => { const L = g.local, P = g.plant; g.requestAfk(L.id, true); wait(0.3); g.requestAfk(L.id, false); wait(0.3); const mid = L.alive; P._startRound(); __step(0.2); return { mid, next: L.alive, sc: P.score }; });
  ok('coming back from the AFK box waits for the next round', !afk.mid && afk.next, afk); ok('no page errors', !p.errs.length, p.errs);
  await p.close();

  // your own build is back in another mode
  const q = await page(b); await veteran(q); await q.start({ mode: 'tdm', bots: 2 }); await q.step(0.3); const own = await q.evaluate(() => ({ mag: g.W(g.local).mag, base: window.__t.WEAPONS[g.local.weapon].mag, melee: g.vm.blade, key: g.vm.models[g.local.weapon].key, t: (g.input.pressed.add('KeyT'), __step(0.1), !!g.local.twist) }));
  ok('other modes keep your own attachments and melee weapon', own.mag < own.base && own.melee === 'katana' && !own.key.endsWith('*') && !own.t, own); ok('no page errors in Team Deathmatch', !q.errs.length, q.errs); await q.close();
}

// ---------------------------------------------------------------- online
{
  const open = async (name) => {
    const p = await page(b, { w: 640, h: 360, q: '&local=1' }); await veteran(p, name);
    await p.evaluate(() => { document.getElementById('room').value = 'FAIR'; document.getElementById('bots').value = 4; document.querySelector('#mode-seg [data-m="plant"]').click(); }); await p.evaluate(() => window.__start('online'));
    await p.evaluate(() => { window.g = window.__hoptown.game; g.forceInput = true; g.helpShown = false; g.helpUntil = Infinity; }); return p;
  };
  const A = await open('Alice'); await sleep(1500); const B = await open('Bob'), both = [A, B];
  const until = async (p, f, a, n = 120) => { for (let i = 0; i < n; i++) { if (await p.evaluate(f, a)) return true; await sleep(250); } return false; };
  await until(B, () => g.players.size >= 4 && g.plant && g.plant._got); const H = (await A.evaluate(() => g.isHost)) ? A : B, C = H === A ? B : A;
  let near = 99, same = true; for (let k = 0; k < 3; k++) { const old = await C.evaluate(() => g.ref && g.ref.epoch); await H.evaluate(() => g.applyMatchSettings(g.mapId, 'plant')); await until(C, (old) => g.ref && g.ref.epoch !== old && g.plant && g.plant.ph === 'buy' && g.local.alive && g.plant.places[g.selfId], old, 40); await sleep(700); const at = await C.evaluate(() => [...g.players.values()].filter(q => !q.isBot || q.owner === g.selfId).length && { me: [...g.local.ms.pos], place: g.plant.places[g.selfId] }), all = await H.evaluate(() => Object.values(g.plant.places)); for (const x of all) for (const y of all) if (x !== y) near = Math.min(near, Math.hypot(x[0] - y[0], x[2] - y[2])); if (!at.place || Math.hypot(at.me[0] - at.place[0], at.me[2] - at.place[2]) > 1.2) same = false; }
  ok('online: everybody gets a place of their own from the host', near > 1 && same, { near: +near.toFixed(2) });
  await C.evaluate(() => { g.setPanel(null); g.switchWeapon(g.local, 'pistol'); }); await sleep(600); const id = await C.evaluate(() => g.selfId), sees = (id) => { const q = g.players.get(id); return q && g.plant.silenced(q, 'pistol') && !!q.avatar.kit.a.pistol && q.avatar.kit.m === 'knife'; };
  const before = await H.evaluate(sees, id); await C.evaluate(() => g.plant.toggleSilencer(g.local)); ok('online: others see your silencer', !before && await until(H, sees, id, 40), { before });
  for (const p of both) ok('online: no page errors', !p.errs.length, p.errs.slice(0, 2));
}
await b.close(); console.log(bad ? `${bad} FAILED` : 'all good'); process.exit(bad ? 1 : 0);
