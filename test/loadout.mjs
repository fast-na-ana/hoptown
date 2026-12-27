// Weapon looks, attachments, melee weapons and progression:
//  - every attachment on every gun builds, moves the muzzle sensibly and really changes the stats it promises
//  - two players see each other's finish, attachments, melee weapon and laser, also when they change mid-match
//  - reach, speed and quick melee of the three melee weapons, the bayonet, icons, kill feed, killcam
//  - levels are slower, bots give less XP, and saves from before keep everything they had
import { launch, page, sleep } from './step-lib.mjs';
const b = await launch(); let bad = 0; const ok = (n, c, x = '') => { console.log((c ? 'ok   ' : 'FAIL ') + n + (x !== '' ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : '')); if (!c) bad++; };
const save = (p, o) => p.evaluate((o) => { const d = JSON.parse(localStorage.getItem('hoptown.profile')); Object.assign(d, { v: 2, xp: 2e6 }, o.d || {}); localStorage.setItem('hoptown.profile', JSON.stringify(d)); if (o.lo) localStorage.setItem('hoptown.loadout', JSON.stringify(o.lo)); localStorage.setItem('hoptown.name', JSON.stringify(o.name || 'Me')); }, o).then(() => p.reload({ waitUntil: 'load' }));

// ---------------------------------------------------------------- one player
{
  const p = await page(b); await save(p, { d: { gunKills: Object.fromEntries(['rifle', 'smg', 'shotgun', 'sniper', 'burst', 'brute', 'lmg', 'autosg', 'dmr', 'pistol', 'hcannon', 'mpistol'].map(g => [g, 999])) }, lo: { primary: 'rifle', secondary: 'pistol', melee: 'katana' } });
  await p.start({ bots: 2 }); await p.step(0.3);
  const r = await p.evaluate(() => {
    const out = { n: 0, nan: [], same: [], names: new Set(), dup: [], over: [] }, T = window.__t, L = g.local, base = {};
    for (const gun of T.GUNS) {
      base[gun] = JSON.stringify(T.WEAPONS[gun]); g.vm.setAttachments(gun, null); const z0 = g.vm.models[gun].muzzle.position.z;
      for (const a of T.attachmentsFor(gun)) {
        out.n++; if (out.names.has(a.name)) out.dup.push(a.name); out.names.add(a.name);
        g.vm.setAttachments(gun, { [a.slot]: a.id }); const m = g.vm.models[gun]; let nan = 0, tri = 0;
        m.g.traverse(o => { if (o.isMesh) { const q = o.geometry.attributes.position.array; tri += q.length / 9; for (let i = 0; i < q.length; i += 7) if (!isFinite(q[i])) nan++; } }); if (nan || !m.fit[a.slot] || !tri) out.nan.push(gun + a.id);
        const z = m.muzzle.position.z; if ((a.id === 'long' && z >= z0) || (a.id === 'short' && z <= z0 && gun !== 'pistol' && gun !== 'hcannon' && gun !== 'mpistol') || (a.id === 'supp' && z >= z0)) out.over.push(gun + ' ' + a.id + ' ' + z.toFixed(3) + ' vs ' + z0.toFixed(3));
        const W = T.effectiveWeapon(gun, { [a.slot]: a.id }), k = Object.keys(W).filter(k => k !== 'att' && JSON.stringify(W[k]) !== JSON.stringify(T.WEAPONS[gun][k])); if (k.length < 1) out.same.push(gun + a.id);
      }
      g.vm.setAttachments(gun, null); if (JSON.stringify(T.WEAPONS[gun]) !== base[gun]) out.same.push('BASE CHANGED ' + gun);
    }
    out.names = out.names.size; return out;
  });
  ok('every attachment builds a model', r.nan.length === 0 && r.n > 160, `${r.n} parts, ${r.names} names ${r.nan}`);
  ok('every gun has its own names', r.dup.length === 0, r.dup); ok('every attachment changes the stats, the base gun stays as it was', r.same.length === 0, r.same); ok('barrels and silencers move the muzzle the right way', r.over.length === 0, r.over);
  const lim = await p.evaluate(() => {
    const T = window.__t, all = {}, worst = { sp: [9, 0], rec: 9, ads: [9, 0] };
    for (const gun of T.GUNS) { const by = T.SLOTS.map(S => [null, ...T.attachmentsFor(gun).filter(a => a.slot === S.id).map(a => a.id)]); const b = T.WEAPONS[gun]; const walk = (i, att, n) => { if (i === by.length) { const W = T.effectiveWeapon(gun, att), s = (W.speedMul || 1) / (b.speedMul || 1), r = W.recoilPitch / b.recoilPitch; worst.sp[0] = Math.min(worst.sp[0], s); worst.sp[1] = Math.max(worst.sp[1], s); worst.rec = Math.min(worst.rec, r); worst.ads[0] = Math.min(worst.ads[0], W.adsK || 1); worst.ads[1] = Math.max(worst.ads[1], W.adsK || 1); all[gun] = (all[gun] || 0) + 1; return; } for (const id of by[i]) { if (id && n >= 5) continue; walk(i + 1, id ? { ...att, [T.SLOTS[i].id]: id } : att, n + (id ? 1 : 0)); } }; walk(0, {}, 0); }
    return { worst, builds: Object.values(all).reduce((a, b) => a + b) };
  });
  ok('no build of five breaks the limits', lim.worst.sp[0] >= 0.8799 && lim.worst.sp[1] <= 1.1001 && lim.worst.rec >= 0.5499 && lim.worst.ads[1] <= 1.9001, { builds: lim.builds, speed: lim.worst.sp.map(v => +v.toFixed(3)), recoil: +lim.worst.rec.toFixed(3), aim: lim.worst.ads });
  // stats are used by the game: aim zoom, aim speed, fire mode, slug, piercing
  const st = await p.evaluate(() => {
    const L = g.local, T = window.__t, out = {}, set = (gun, att) => { L.att = { [gun]: att }; g.refreshAttachments(); L.weapon = gun; g.vm.setWeapon(gun, true); L.mag[gun] = g.W(L).mag; L.reloadUntil = 0; L.nextShot = 0; g.view.ads = 0; };
    const aim = (t) => { g.input.mouseR = true; __step(t); const v = g.view.ads; const f = g.camera.fov; g.input.mouseR = false; return [v, f]; };
    set('rifle', {}); const a0 = aim(0.05), f0 = aim(1)[1]; __step(0.6); set('rifle', { grip: 'angled' }); const a1 = aim(0.05); out.aimFaster = a1[0] > a0[0] + 0.05; __step(0.6); set('rifle', { sight: 'zoom' }); out.zoom = aim(1)[1] < f0 - 5; __step(0.6); set('rifle', { sight: 'wide' }); out.wide = aim(1)[1] > f0 + 3; __step(0.6);
    set('pistol', { core: 'core' }); L.nextShot = 0; const m0 = L.mag.pistol; g.input.mouseL = true; __step(0.55); g.input.mouseL = false; out.pistolAuto = m0 - L.mag.pistol; __step(0.5);
    set('shotgun', { core: 'core' }); out.slug = g.W(L).pellets === 0 && g.W(L).damage; set('hcannon', { core: 'core' }); out.pierce = g.W(L).pierce; set('burst', { core: 'core' }); L.nextShot = 0; const b0 = L.mag.burst; g.input.clickL = true; __step(0.3); out.burst4 = b0 - L.mag.burst;
    set('sniper', {}); return out;
  });
  ok('aiming parts, full-auto pistol, slug, piercing and four-round burst work', st.aimFaster && st.zoom && st.wide && st.pistolAuto >= 5 && st.slug === 82 && st.pierce && st.burst4 === 4, st);
  // melee: reach, cooldown, one hit, bayonet
  const me = await p.evaluate(() => {
    const L = g.local, T = window.__t, bot = g.bots[0].p, keep = g.bots; g.bots = []; const out = {}; g.match.killLimit = 0; g.match.roundTime = 0; L.att = {}; g.refreshAttachments();
    const P = [...L.ms.pos], dir = [0, 1, 2, 3, 4, 5, 6, 7].map(i => i * Math.PI / 4).find(a => !g.world.raycast(P[0], P[1] + 1.2, P[2], -Math.sin(a), 0, -Math.cos(a), 5)) || 0;
    const tryAt = (kind, d, gun, att) => { g.setMelee(kind, true); L.att = gun ? { [gun]: att || {} } : {}; g.refreshAttachments(); L.weapon = gun || 'knife'; g.view.yaw = dir; g.view.pitch = 0; bot.alive = true; bot.hp = 100; bot.protectUntil = 0; bot.ms.pos = [P[0] - Math.sin(dir) * d, P[1], P[2] - Math.cos(dir) * d]; bot.prevPos = [...bot.ms.pos]; bot.ms.vel = [0, 0, 0]; L.ms.pos = [...P]; L.nextMelee = 0; const h = bot.hp; g.melee(L, dir, 0); return !bot.alive || bot.hp < h; };
    for (const k of Object.keys(T.MELEE)) { let far = 0; for (let d = 1.5; d < 4.2; d += 0.05) if (tryAt(k, d)) far = d; out[k] = +(far - 0.38).toFixed(2); }
    let plain = 0, bay = 0; for (let d = 1.5; d < 4.5; d += 0.05) { if (tryAt('knife', d, 'rifle')) plain = d; if (tryAt('knife', d, 'rifle', { muzzle: 'spike' })) bay = d; } out.bayonet = +(bay - plain).toFixed(2);
    out.rate = {}; for (const k of Object.keys(T.MELEE)) { g.setMelee(k, true); L.weapon = 'knife'; g.vm.setWeapon('knife', true); L.nextMelee = 0; let n = 0; const o = g.melee.bind(g); g.melee = (...a) => { const r = o(...a); if (r && a[0] === L) n++; return r; }; g.input.mouseL = true; bot.ms.pos = [0, -500, 0]; __step(5); g.input.mouseL = false; delete g.melee; out.rate[k] = n; __step(0.8); }
    out.speed = Object.fromEntries(Object.keys(T.MELEE).map(k => { g.setMelee(k, true); L.weapon = 'knife'; return [k, g.speedMulOf(L)]; }));
    g.setMelee('sticks'); const art = (s) => s.match(/ d="([^"]+)/)[1]; out.icon = document.querySelector('#slot-knife path').getAttribute('d') === art(T.ICONS.sticks) && document.querySelector('#ab-melee .ab-icon path').getAttribute('d') === art(T.ICONS.sticks); g.setMelee('katana'); __step(0.1); out.name = document.getElementById('wname') ? document.getElementById('wname').textContent : document.getElementById('weapon').textContent; g.bots = keep; return out;
  });
  ok('reach: sticks 2.05, katana 2.18, knife 2.3', Math.abs(me.sticks - 2.05) < 0.08 && Math.abs(me.knife - 2.3) < 0.08 && Math.abs(me.katana - 2.175) < 0.08, me); ok('a bayonet adds 0.7 m', Math.abs(me.bayonet - 0.7) < 0.08, me.bayonet);
  ok('swings in 5 s: katana 7, knife 10, sticks 15', Math.abs(me.rate.katana - 7) <= 1 && Math.abs(me.rate.knife - 10) <= 1 && Math.abs(me.rate.sticks - 15) <= 1, me.rate); ok('icons and name follow', me.icon && /Katana/.test(me.name), me.name); ok('no page errors', p.errs.length === 0, p.errs); await p.close();
}

// ---------------------------------------------------------------- two players
{
  const q = '&local=1', A = await page(b, { q }), B = await page(b, { q });
  await save(A, { name: 'Ann', d: { gunKills: { rifle: 999 }, equip: { skin: 'default', finish: 'tiger', att: { rifle: { muzzle: 'comp', barrel: 'long', grip: 'laser', mag: 'ext', stock: 'light' } } } }, lo: { primary: 'rifle', secondary: 'pistol', melee: 'katana' } });
  await save(B, { name: 'Bob', d: { equip: { skin: 'default', finish: 'factory', att: {} } }, lo: { primary: 'smg', secondary: 'pistol', melee: 'sticks' } });
  for (const p of [A, B]) await p.evaluate(() => { document.getElementById('room').value = 'KITS1'; });
  await A.start({ net: 'online', bots: 1, go: false }); await B.start({ net: 'online', bots: 1, go: false });
  const both = async (s) => { for (let t = 0; t < s; t += 0.1) { await A.step(0.1); await B.step(0.1); await sleep(12); } }; await both(5);
  const see = (p, name) => p.evaluate((n) => { const o = [...g.players.values()].find(x => x.name === n && !x.isBot); if (!o || !o.avatar) return null; const a = o.avatar; return { kit: JSON.parse(JSON.stringify(a.kit)), gun: a.showing, fin: a.gl.fin.tex ? 'textured' : 'plain', beam: !!(a.beam && a.beam.visible), two: !!(a.gun2 && a.gun2.visible) }; }, name);
  const a1 = await see(B, 'Ann'), b1 = await see(A, 'Bob');
  ok('Bob sees Ann\'s tiger rifle with five parts and a laser', a1 && a1.kit.f === 'tiger' && a1.fin === 'textured' && a1.beam && Object.keys(a1.kit.a.rifle || {}).length === 5 && a1.kit.m === 'katana', a1); ok('Ann sees Bob\'s plain SMG and sticks', b1 && b1.kit.f === 'factory' && b1.kit.m === 'sticks' && !b1.beam, b1);
  await A.evaluate(() => { g.local.weapon = 'knife'; g.vm.setWeapon('knife', true); }); await B.evaluate(() => { g.local.weapon = 'knife'; g.vm.setWeapon('knife', true); }); await both(1.5);
  const a2 = await see(B, 'Ann'), b2 = await see(A, 'Bob'); ok('...and what each has in hand', a2.gun === 'knife' && b2.gun === 'knife' && b2.two && !a2.two && !a2.beam, { a2: a2.gun, b2 });
  await A.evaluate(() => { g.setMelee('knife'); g.local.att = { rifle: { sight: 'zoom' } }; g.refreshAttachments(); g.local.weapon = 'rifle'; }); await both(5); const a3 = await see(B, 'Ann');
  ok('changes arrive during the match', a3.kit.m === 'knife' && JSON.stringify(a3.kit.a) === '{"rifle":{"sight":"zoom"}}' && !a3.beam, a3);
  const bots = async (p) => p.evaluate(() => [...g.players.values()].filter(x => x.isBot).map(x => [x.id, JSON.stringify(x.avatar.kit)]).sort()); ok('bots wear the same on both screens', JSON.stringify(await bots(A)) === JSON.stringify(await bots(B)), (await bots(A))[0]);
  // a forged message can't break anything
  await A.evaluate(() => { for (const k of [{ f: '__proto__', m: 'constructor', a: { rifle: 'toString,__proto__' } }, 7, 'x', { a: 5 }, { f: [], m: {}, a: { rifle: { x: 1 }, smg: null } }]) g.net.send('hello', { ...g._hello(true), k }); }); await both(0.5); const a4 = await see(B, 'Ann'); ok('nonsense is ignored', a4 && a4.kit.f === 'factory' && a4.kit.m === 'knife', a4 && a4.kit);
  // names, colours and map votes from others can't bring markup into the page
  await A.evaluate(() => { const bad = '#fff"><img src=x onerror="window.__pwned=1">'; g.lastHello = Infinity;   /* no real hello in between */ g.net.send('hello', { ...g._hello(true), n: '<img src=x onerror="window.__pwned=1">', c: bad }); g.net.send('match', { ...{ ph: g.match.phase, t: g.match.t, r: g.match.round, kl: bad, rt: 240, bc: g.botCount, df: g.difficulty, mp: g.mapId, mo: g.mode, ts: { A: bad, B: bad } }, ...g.vote.pack(), nx: 'nowhere' }); }); await both(0.6);
  const xs = await B.evaluate(() => { const p = [...g.players.values()].find(q => q.id === g.hostId); g.input.down && g.input.down.add('Tab'); return { color: p.color, name: p.name.length, imgs: document.querySelectorAll('#hud img').length, run: window.__pwned || 0, next: g.vote.next, kl: String(g.match.killLimit) }; });
  ok('markup from another player stays harmless', xs.color === '#cccccc' && xs.name <= 16 && !xs.imgs && !xs.run && xs.next === null && !/[<>"]/.test(xs.kl), xs); await A.evaluate(() => { g.lastHello = 0; g.net.send('hello', g._hello(true)); g._sendMatch(); }); await both(0.6);
  const back = await B.evaluate(() => [...g.players.values()].find(q => q.id === g.hostId).name); ok('...and the real name comes back', back === 'Ann', back);
  // melee kill: feed icon and replay
  await A.evaluate(() => { g.setBotCount(0); }); await both(4); const kill = await B.evaluate(() => { while (g.match.phase !== 'play') return g.match.phase; return 'play'; }); if (kill !== 'play') await both(3);
  await A.evaluate(() => { g.setMelee('katana'); g.local.weapon = 'knife'; g.match.phase = 'play'; }); await B.evaluate(() => { g.match.phase = 'play'; g.local.protectUntil = 0; }); await both(3.4);
  await A.evaluate(() => { const L = g.local, o = [...g.players.values()].find(x => x.name === 'Bob'); const q = g.posOf(o), a = Math.random() * 6; L.ms.pos = [q[0] + Math.sin(a) * 1.2, q[1], q[2] + Math.cos(a) * 1.2]; L.nextMelee = 0; g.melee(L, a, 0); }); await both(0.4);
  const f = await B.evaluate(() => ({ dead: !g.local.alive, feed: document.getElementById('killfeed').innerHTML.includes(window.__t.ICONS.katana.match(/ d="([^"]+)/)[1]), html: document.getElementById('killfeed').innerHTML.slice(0, 600), taped: g.killcam.shots.some(s => s.swing) })); ok('a katana kill shows a katana in the feed and is on the replay tape', f.dead && f.feed && f.taped, f);
  ok('no page errors', A.errs.length + B.errs.length === 0, [...A.errs, ...B.errs]); await A.close(); await B.close();
}

// ---------------------------------------------------------------- progression
{
  const p = await page(b);
  const m = await p.evaluate(() => {
    const T = window.__t, out = {}, X = (lv) => T.xpForLevel(lv); out.xp = [2, 5, 10, 25, 50].map(l => X(l)); out.oldXp25 = 74400;
    const old = { v: 1, id: 'guest-old', xp: 60000, stats: { kills: 900, headshots: 160, knifeKills: 30, bestStreak: 11, wins: 6 }, gunKills: { rifle: 60, pistol: 26, smg: 12, shotgun: 80 }, ach: { gilded: 1, knife_party: 2, rampage: 3 }, equip: { skin: 'crimson', finish: 'gold', att: { rifle: { muzzle: 'supp', grip: 'light', mag: 'fast' }, pistol: { grip: 'vgrip' }, shotgun: { muzzle: 'choke', grip: 'laser' } } }, seen: {} };
    localStorage.setItem('hoptown.profile', JSON.stringify(old)); T.profile.load(); const P = T.profile; out.level = P.level; out.v = P.d.v;
    out.kept = { skin: P.skinUnlocked('crimson') && P.skin === 'crimson', magma: P.finishUnlocked('magma') === (P.level >= 20), gold: P.finishUnlocked('gold') && P.finish === 'gold', ronin: P.skinUnlocked('ronin'), brute: P.gunUnlocked('brute'), lmg: P.gunUnlocked('lmg') };
    out.att = { rifle: P.attachments('rifle'), pistol: P.attachments('pistol'), shotgun: P.attachments('shotgun') }; out.has = ['short', 'comp', 'ext', 'long', 'vgrip', 'supp', 'fast', 'laser'].every(a => P.attUnlocked('rifle', a)); out.hasNot = ['light', 'drum', 'core', 'zoom'].filter(a => P.attUnlocked('rifle', a)); out.sg = P.attUnlocked('shotgun', 'light');
    const code = btoa(unescape(encodeURIComponent(JSON.stringify(old)))); P.reset(); out.fresh = [P.level, P.gunUnlocked('mpistol'), P.gunUnlocked('katana'), P.attUnlocked('rifle', 'short')]; P.importCode(code); out.code = P.level === out.level && P.gunUnlocked('brute'); const again = JSON.stringify(P.d); P.load(); out.stable = JSON.stringify(P.d) === again;
    // XP for a kill
    P.reset(); P.startMatch('ffa'); const k = (bot) => { const x = P.d.xp; P.onKill({ weapon: 'rifle', dist: 5, streak: 1, bot }); return P.d.xp - x; }; out.killXp = { person: k(null), legendary: k('legendary'), hard: k('hard'), medium: k('medium'), easy: k('easy') }; P.reset(); return out;
  });
  ok('levels: 5 / 10 / 25 / 50 need about 14k / 64k / 420k / 1.7M XP (25 used to be 74k)', m.xp[1] > 12e3 && m.xp[1] < 17e3 && m.xp[3] > 38e4 && m.xp[4] > 15e5, m.xp); ok('people are worth more than bots', m.killXp.person === 100 && m.killXp.medium === 60 && m.killXp.easy === 40, m.killXp);
  ok('old save: same level, everything still unlocked', m.level === 22 && Object.values(m.kept).every(Boolean) && m.v === 2, { level: m.level, ...m.kept }); ok('old attachments stay unlocked and fitted', m.has && m.hasNot.length === 0 && m.sg && m.att.rifle.stock === 'light' && m.att.rifle.muzzle === 'supp' && m.att.pistol.stock === 'heavy' && m.att.shotgun.muzzle === 'choke', { ...m.att, hasNot: m.hasNot });
  ok('old save codes work too, upgrading twice changes nothing', m.code && m.stable); ok('a new player starts with the basics', m.fresh[0] === 1 && !m.fresh[1] && !m.fresh[2] && !m.fresh[3], m.fresh); ok('no page errors', p.errs.length === 0, p.errs);
}
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); await b.close(); process.exit(bad ? 1 : 0);
