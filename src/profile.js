// Player profile: level, XP, career stats, achievements, unlocks and equipped cosmetics.
// For now this is a local "guest" account saved in the browser (localStorage). Everything goes
// through load()/save() so a cloud account can replace the storage later without touching the
// rest of the game. Export / import codes let players back their progress up meanwhile.
import { SKINS, FINISHES, ACHIEVEMENTS, GUN_UNLOCKS, OLD_RULES, BOT_XP, levelFromXp, xpForLevel, xpToNext } from './cosmetics.js';
import { WEAPONS, MELEE, GUNS } from './config.js';
import { attOf, attachmentsFor, cleanAtt } from './attachments.js';

const KEY = 'hoptown.profile';
export const XP = { kill: 100, head: 25, knife: 50, streak: 25, objective: 150, capture: 250, infect: 100, survive: 300, match: 250, win: 500, podium: 150, roundWin: 200, extract: 400, part: 100, power: 200 };

const STAT_KEYS = ['kills', 'deaths', 'headshots', 'knifeKills', 'nadeKills', 'airKills', 'slideKills', 'wallbangKills', 'longKills', 'marksmanKills',
  'bestStreak', 'matches', 'wins', 'ggWins', 'infections', 'survived', 'plants', 'defuses', 'captures', 'playTime', 'roundWins', 'extractions', 'parts'];

function fresh() {
  return {
    v: 2, id: 'guest-' + Math.random().toString(36).slice(2, 10), created: Date.now(), account: 'guest',
    xp: 0, stats: Object.fromEntries(STAT_KEYS.map(k => [k, 0])), gunKills: {}, ach: {},
    equip: { skin: 'default', finish: 'factory', att: {} }, seen: {},
    kept: { skin: [], finish: [], gun: [], att: {} },   // unlocked under earlier, easier rules: stays unlocked
  };
}

// Version 1 saves: levels came about ten times faster and unlocks were cheaper. The level, everything unlocked and
// every achievement stay; only what comes next follows the new rules.
function upgrade(d) {
  const lv = levelFromXp(+d.xp || 0, OLD_RULES.next), ok = (rules) => Object.keys(rules).filter(k => lv.level >= rules[k]), kills = d.gunKills || {}, eq = (d.equip && d.equip.att) || {};
  d.kept = { skin: ok(OLD_RULES.skins), finish: ok(OLD_RULES.finishes), gun: ok(OLD_RULES.guns), att: {} };
  d.xp = xpForLevel(lv.level) + (lv.max ? 0 : Math.floor(lv.into / lv.need * xpToNext(lv.level)));
  for (const g of GUNS) {
    const n = kills[g] || 0, got = Object.keys(OLD_RULES.att).filter(a => n >= OLD_RULES.att[a]).map(a => (attOf(g, a) ? a : a === 'vgrip' ? 'heavy' : null)).filter(a => a && attOf(g, a));   // two pistols lost their grip and get the steadier frame instead
    if (got.length) d.kept.att[g] = got;
    const a = {}; for (const id of Object.values(eq[g] || {})) { const k = attOf(g, id) || (id === 'vgrip' ? attOf(g, 'heavy') : null); if (k && !a[k.slot]) a[k.slot] = k.id; }   // the light stock moved to the stock slot
    if (Object.keys(a).length) eq[g] = a; else delete eq[g];
  }
  d.v = 2; return d;
}

class Profile {
  constructor() { this.listeners = new Set(); this.load(); this.session = null; }

  load() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { d = null; }
    const old = d && (d.v || 1) < 2; if (old) upgrade(d);
    this.d = Object.assign(fresh(), d || {});
    this.d.kept = Object.assign(fresh().kept, this.d.kept || {});
    this.d.stats = Object.assign(fresh().stats, this.d.stats || {});
    this.d.equip = Object.assign({ skin: 'default', finish: 'factory', att: {} }, this.d.equip || {});
    if (!d || old) this.save();
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.d)); } catch { } for (const f of this.listeners) f(this); }
  onChange(f) { this.listeners.add(f); return () => this.listeners.delete(f); }

  get lv() { return levelFromXp(this.d.xp); }
  get level() { return this.lv.level; }
  stat(k) { return k === 'level' ? this.level : (this.d.stats[k] || 0); }

  // ---------------------------------------------------------------- unlocks
  unlocked(u) { return !u || (u.level ? this.level >= u.level : !!this.d.ach[u.ach]); }
  _kept(kind, id) { return this.d.kept[kind].includes(id); }
  gunUnlocked(id) { const lv = GUN_UNLOCKS[id]; return !lv || this.level >= lv || this._kept('gun', id); }   // guns and melee weapons
  skinUnlocked(id) { const s = SKINS.find(x => x.id === id); return !!s && (this.unlocked(s.unlock) || this._kept('skin', id)); }
  finishUnlocked(id) { const f = FINISHES.find(x => x.id === id); return !!f && (this.unlocked(f.unlock) || this._kept('finish', id)); }
  attUnlocked(gun, id) { const a = attOf(gun, id); return !!a && (this.gunKills(gun) >= a.kills || (this.d.kept.att[gun] || []).includes(id)); }
  get skin() { return this.skinUnlocked(this.d.equip.skin) ? this.d.equip.skin : 'default'; }
  get finish() { return this.finishUnlocked(this.d.equip.finish) ? this.d.equip.finish : 'factory'; }
  equip(kind, id) {
    if (kind === 'skin' && this.skinUnlocked(id)) this.d.equip.skin = id;
    if (kind === 'finish' && this.finishUnlocked(id)) this.d.equip.finish = id;
    this.save();
  }
  attachments(gun) { return cleanAtt(gun, this.d.equip.att[gun]); }
  // false if it can't be fitted (locked, or the gun is full)
  setAttachment(gun, slot, id) {
    const a = { ...(this.d.equip.att[gun] || {}) }; delete a[slot];
    if (id) { const k = attOf(gun, id); if (!k || k.slot !== slot || !this.attUnlocked(gun, id)) return false; a[slot] = id; if (cleanAtt(gun, a)[slot] !== id || Object.keys(cleanAtt(gun, a)).length < Object.keys(a).length) return false; }
    this.d.equip.att[gun] = a; this.save(); return true;
  }
  gunKills(id) { return this.d.gunKills[id] || 0; }
  achProgress(a) { return this.d.ach[a.id] ? 1 : Math.min(1, this.stat(a.stat) / a.goal); }
  isNew(id) { return !this.d.seen[id]; }
  markSeen(ids) { for (const id of ids) this.d.seen[id] = 1; this.save(); }

  // everything that unlocks once a condition is met, for "NEW" badges and the match summary
  unlockList() {
    const out = [];
    for (const s of SKINS) if (this.skinUnlocked(s.id)) out.push({ id: 'skin:' + s.id, kind: 'skin', name: s.name });
    for (const f of FINISHES) if (this.finishUnlocked(f.id)) out.push({ id: 'finish:' + f.id, kind: 'finish', name: f.name });
    for (const g in GUN_UNLOCKS) if (this.gunUnlocked(g)) out.push({ id: 'gun:' + g, kind: 'gun', name: (MELEE[g] || WEAPONS[g]).name });
    return out;
  }

  // ---------------------------------------------------------------- a match in progress
  startMatch(mode) {
    this.session = { mode, xp: 0, lines: {}, startLevel: this.level, startUnlocks: new Set(this.unlockList().map(u => u.id)), startAch: new Set(Object.keys(this.d.ach)), t0: performance.now(), kills: 0 };
  }
  _xp(amount, reason) {
    amount = Math.round(amount);
    if (!this.session || amount <= 0) return;
    this.session.xp += amount; this.d.xp += amount;
    this.session.lines[reason] = (this.session.lines[reason] || 0) + amount;
  }
  _bump(k, n = 1) { this.d.stats[k] = (this.d.stats[k] || 0) + n; }
  _checkAch() {
    const got = [];
    for (const a of ACHIEVEMENTS) if (!this.d.ach[a.id] && this.stat(a.stat) >= a.goal) { this.d.ach[a.id] = Date.now(); got.push(a); }
    return got;
  }

  // e: { weapon, head, air, slide, wallbang, dist, streak, bot: difficulty of the bot you killed (none = a person) }
  onKill(e) {
    if (!this.session) return [];
    this._bump('kills'); this.session.kills++;
    if (e.head) this._bump('headshots');
    if (e.weapon === 'knife') this._bump('knifeKills');
    if (e.weapon === 'grenade') this._bump('nadeKills');
    if (e.air) this._bump('airKills');
    if (e.slide) this._bump('slideKills');
    if (e.wallbang) this._bump('wallbangKills');
    if (e.dist >= 40) this._bump('longKills');
    if (e.weapon === 'sniper' || e.weapon === 'dmr') this._bump('marksmanKills');
    const attGot = [];
    if (e.weapon) {
      const n = this.d.gunKills[e.weapon] = (this.d.gunKills[e.weapon] || 0) + 1;
      for (const a of attachmentsFor(e.weapon)) if (a.kills === n && !(this.d.kept.att[e.weapon] || []).includes(a.id)) attGot.push({ name: a.name, desc: `New part for the ${WEAPONS[e.weapon].name}. Fit it in the Armory`, label: 'Attachment unlocked', icon: '⚙' });
    }
    if (e.streak > this.d.stats.bestStreak) this.d.stats.bestStreak = e.streak;
    // Infection: a survivor who got turned still earns XP for kills / infections, at half rate
    const k = (e.turned ? 0.5 : 1) * (e.bot ? BOT_XP[e.bot] || 0.6 : 1);
    this._xp(XP.kill * k, e.turned ? 'Kills (turned)' : 'Kills');
    if (e.head) this._xp(XP.head * k, 'Headshots');
    if (e.weapon === 'knife') this._xp(XP.knife * k, e.turned ? 'Melee kills (turned)' : 'Melee kills');
    if (e.streak >= 3) this._xp(XP.streak * k, 'Streaks');
    if (e.infect) { this._bump('infections'); this._xp(XP.infect * k, e.turned ? 'Infections (turned)' : 'Infections'); }
    const got = this._checkAch(); this.save(); return [...got, ...attGot];
  }
  onDeath() { if (this.session) { this._bump('deaths'); this.save(); } }
  onObjective(kind) {
    if (!this.session) return [];
    if (kind === 'plant') { this._bump('plants'); this._xp(XP.objective, 'Objectives'); }
    if (kind === 'defuse') { this._bump('defuses'); this._xp(XP.objective, 'Objectives'); }
    if (kind === 'capture') { this._bump('captures'); this._xp(XP.capture, 'Objectives'); }
    if (kind === 'part') { this._bump('parts'); this._xp(XP.part, 'Objectives'); }
    if (kind === 'power') this._xp(XP.power, 'Objectives');
    if (kind === 'roundWin') { this._bump('roundWins'); this._xp(XP.roundWin, 'Rounds won'); }
    if (kind === 'extract') { this._bump('roundWins'); this._bump('extractions'); this._xp(XP.extract, 'Extracted'); }
    if (kind === 'survived') { this._bump('survived'); }
    const got = this._checkAch(); this.save(); return got;
  }

  // r: { won, podium, ggWin, survived }  -> summary for the end-of-match card
  finishMatch(r) {
    const S = this.session;
    if (!S) return null;
    this._bump('matches'); this._xp(XP.match, 'Match played');
    if (r.won) { this._bump('wins'); this._xp(XP.win, 'Victory'); }
    else if (r.podium) this._xp(XP.podium, 'Top three');
    if (r.ggWin) this._bump('ggWins');
    if (r.survived) { this._bump('survived'); this._xp(XP.survive, 'Survived'); }
    this._bump('playTime', Math.round((performance.now() - S.t0) / 1000));
    const ach = this._checkAch();
    const allAch = ACHIEVEMENTS.filter(a => this.d.ach[a.id] && !S.startAch.has(a.id));
    const unlocks = this.unlockList().filter(u => !S.startUnlocks.has(u.id));
    const lv = this.lv;
    const out = { xp: S.xp, lines: Object.entries(S.lines), fromLevel: S.startLevel, level: lv.level, into: lv.into, need: lv.need, achievements: allAch, newAtEnd: ach, unlocks };
    this.session = null;
    this.save();
    return out;
  }

  // ---------------------------------------------------------------- backup codes
  exportCode() { return btoa(unescape(encodeURIComponent(JSON.stringify(this.d)))); }
  importCode(code) {
    const d = JSON.parse(decodeURIComponent(escape(atob(String(code).trim()))));
    if (!d || typeof d.xp !== 'number' || !d.stats) throw new Error('not a Hoptown save');
    localStorage.setItem(KEY, JSON.stringify(d)); this.load(); this.save();   // load() also brings old codes up to date
  }
  reset() { this.d = fresh(); this.save(); }
}

export const profile = new Profile();
export { xpToNext };
