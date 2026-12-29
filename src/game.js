// Core game: players, combat, projectiles, match flow, networking glue and rendering.
import * as THREE from 'three';
import { U, WORLD, BUILD, gfxProfile, renderSunMap, clearSunMap, setupDynShadow, followDyn, useDyn } from './gfx.js';
import { addSky, applyEnv, updateSky } from './sky.js';
import { SIM_DT, PLAYER, WEAPONS, GRENADE, SMOKE, FLASH, BLINK, MATCH, STREAKS, COLORS, KNIFE, MELEE, PRIMARIES, SECONDARIES, GUNS, DEFAULT_LOADOUT, PLANT } from './config.js';
import { World, rayBox } from './physics.js';
import { buildMap, defaultMapFor, MAPS } from './maps/index.js';
import { Breakables } from './breakables.js';
import { MODES, TEAMS, FLAG, other, resolveRules, applyTeamTheme } from './modes.js';
import { GunGame } from './gungame.js';
import { SnipersOnly, SCOPED } from './snipers.js';
import { Infection } from './infection.js';
import { Killcam } from './killcam.js';
import { profile } from './profile.js';
import { SKINS, finishById, lookById, GUN_UNLOCKS } from './cosmetics.js';
import { applyFinish, applySkinArms, applyAccent, gunProp, VML } from './guns.js';
import { packKit, readKit, botKit, PLAIN_KIT } from './kit.js';
import { flagProp, ringProp, throwProp } from './props.js';
import { probeAt } from './pixbox.js';
import { computeAwards } from './awards.js';
import { Minimap } from './minimap.js';
import { makeMoveState, emptyInput, stepMovement, findFreeSpot } from './movement.js';
import { Avatar, Blobs, INFECTED } from './avatar.js';
import { ViewModel } from './viewmodel.js';
import { Effects } from './effects.js';
import { Hud, niceName } from './hud.js';
import { sfx, setListener, setAmbience, setSpace } from './audio.js';
import { surfaceOf, shadowCaster } from './mapkit.js';
import { Bot, BOT_NAMES } from './bots.js';
import { PlantMode } from './plant.js';
import { Utility, THROW, kindOf } from './utility.js';
import { loadoutHtml, LOADOUT_KEYS } from './panels.js';
import { effectiveWeapon } from './attachments.js';
import { view } from './view.js';
import { MapVote } from './mapvote.js';

// What other players' computers send ends up on screen, so it must not be able to bring markup into the page: colours
// have to be colours and the text in state messages loses its brackets and quotes (names are escaped where they are shown).
const okColor = (c) => (typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c) ? c : '#cccccc'), okName = (n) => String(n || 'Player').slice(0, 16);
const plain = (v) => typeof v === 'string' ? v.replace(/[<>"'&]/g, '') : Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;

// sheet materials bullets go through (with reduced damage)
const PENETRABLE = new Set(['plywood', 'drywall', 'bglass']);

const FUSE = { nade: GRENADE.fuse, smoke: SMOKE.fuse, flash: FLASH.fuse };
const now = () => performance.now() / 1000;
const r2 = (v) => Math.round(v * 100) / 100;
// nobody in `taken` stands within r metres of this spot
const spotClear = (s, taken, r = 1) => taken.every(q => Math.hypot(q[0] - s[0], q[2] - s[2]) >= r || Math.abs(q[1] - s[1]) > 2);

// background sound bed and how reverberant each map is
const AMBIENCE = { maple: ['town', 1], sunstone: ['desert', 1.15], drill: ['hall', 2.3], frostline: ['snow', 1.1], saltworks: ['coast', 1.2], hollowpines: ['pines', 1.1] };

export class Game {
  constructor(renderer, opts) {
    this.renderer = renderer;
    this.opts = opts;
    this.settings = opts.settings;
    this.net = opts.net || null;
    this.selfId = this.net ? this.net.selfId : 'local';
    this.hostId = this.selfId;
    this.time = 0;
    this.players = new Map();
    this.projectiles = [];
    this.bots = [];
    this.botCount = opts.bots ?? 5;
    this.difficulty = opts.difficulty || 'medium';
    this.helpShown = true; this.helpUntil = 14;
    this.nextProjId = 1;
    this.acc = 0;
    this.input = { keys: new Set(), pressed: new Set(), mouseL: false, mouseR: false, clickL: false, dx: 0, dy: 0 };
    this.view = { yaw: 0, pitch: 0, recoil: 0, recoilYaw: 0, shake: 0, land: 0, roll: 0, fovKick: 0, ads: 0, step: 0 };
    this.mapId = opts.map || 'maple';
    this.mode = MODES[opts.mode] ? opts.mode : 'ffa';
    this.mapId = defaultMapFor(this.mode, this.mapId);
    this._builtMap = this.mapId;
    this.teamScore = { A: 0, B: 0 };
    this.rules = resolveRules(this.mode, opts.rules);
    this.match = { phase: 'warmup', t: MATCH.warmup, round: 1, winner: null, winnerTeam: null, killLimit: this.rules.limit, roundTime: this.rules.time };
    applyTeamTheme(this.mode);
    if (this.modeCtl && this.modeCtl.dispose) this.modeCtl.dispose();
    this.modeCtl = this._makeModeCtl();
    this.lastMatchSend = 0; this.lastStateSend = 0; this.lastRosterSend = 0;
    this.kicked = new Set();
    this.vote = new MapVote(this, opts.mapVote);
    this.paused = false;
    this.touchOn = false;                 // on-screen controls are driving (phones and tablets)

    this._setupScene();
    this.world = new World();
    this.map = buildMap(this.mapId, this.world, this.scene); this._planSpots();
    this._applyEnv();
    this.effects = new Effects(this.scene); this.blobs = new Blobs(this.scene); this.util = new Utility(this);
    this._applyEnv();
    this._initFlags();
    this.vm = new ViewModel(opts.color, MODES[this.mode].plant ? null : opts.att);
    applyFinish(finishById(opts.finish));
    this.hud = new Hud();
    this.minimap = new Minimap(this);
    this.brk = new Breakables(this, this.map.breakables);
    this.killcam = new Killcam(this);

    this.plant = MODES[this.mode].plant && this.map.plant ? new PlantMode(this) : null;
    this.panelOpen = null;
    this.local = this.addPlayer(this.selfId, { name: opts.name, color: opts.color, isLocal: true, owner: this.selfId, skin: opts.skin || 'default' });
    this.local.pf = opts.platform === 'm' ? 'm' : 'p';   // shown as a Mobile / PC tag
    this.local.att = opts.att || null;   // live reference to the profile's equipped attachments
    this.refreshAttachments();
    if (opts.loadout) this.local.loadout = { primary: PRIMARIES.includes(opts.loadout.primary) ? opts.loadout.primary : 'rifle', secondary: SECONDARIES.includes(opts.loadout.secondary) ? opts.loadout.secondary : 'pistol' };
    this.local.scoped = opts.loadout && opts.loadout.scoped;
    this.setMelee(opts.loadout && opts.loadout.melee, true);
    if (this.teams && !this.net) this.local.team = 'A';
    this.spawn(this.local);
    if (this.net) this._setupNet(); else this._ensureBots();
    this._lineUp();
    this.onResize();
    this._prewarm();
  }

  // Compile every shader and upload every texture now, so the first shot, explosion,
  // blink or scope-in doesn't hitch mid-fight.
  _prewarm() {
    try {
      this.effects.setWarm(true); this.util.setWarm(true); for (const w of GUNS) gunProp(w); for (const m in MELEE) gunProp(m);
      for (const p of this.players.values()) if (p.avatar) { p.avatar.prewarm(MODES[this.mode].snipers ? SCOPED : [p.loadout.primary, p.loadout.secondary]); if (this.mode === 'gun') this._buildLater(this.kitOf(p)); }
      if (this.plant) this.plant.prewarm();
      const extra = new Avatar('#ffffff', '', 'default', { f: 'tiger', m: 'sticks', a: { rifle: { grip: 'laser' } } }); extra.root.position.set(0, -40, 0); this.scene.add(extra.root);   // so the character, gun and laser shaders exist before anybody joins
      const far = [0, -40, 0];
      const a = this.spawnProjectile({ id: 'warm1', kind: 'nade', owner: 'x', pos: far, vel: [0, 0, 0], fuse: 0, auth: false });
      const b = this.spawnProjectile({ id: 'warm2', kind: 'blink', owner: 'x', pos: far, vel: [0, 0, 0], fuse: 0, auth: false, color: this.local.color });
      const vis = {};
      for (const k in this.vm.models) { vis[k] = this.vm.models[k].g.visible; this.vm.models[k].g.visible = true; }
      this.vm.flashSprite.visible = this.vm.trail.visible = true;
      this.renderer.compile(this.scene, this.camera);
      this.renderer.compile(this.vm.scene, this.vm.camera);
      this.render();
      for (const k in this.vm.models) this.vm.models[k].g.visible = vis[k];
      this.vm.flashSprite.visible = this.vm.trail.visible = false; extra.dispose(this.scene);
      this.effects.setWarm(false); this.util.setWarm(false);
      a.dead = true; b.dead = true;
      for (const pr of [a, b]) { this.scene.remove(pr.mesh); pr.mesh.free(); this.projectiles.splice(this.projectiles.indexOf(pr), 1); }
    } catch (e) { console.warn('prewarm', e); }
  }

  _makeModeCtl() { const M = MODES[this.mode]; return M.gun ? new GunGame(this) : M.infect ? new Infection(this) : M.snipers ? new SnipersOnly(this) : null; }
  ctl(name, ...a) { const c = this.modeCtl; return c && c[name] ? c[name](...a) : undefined; }
  refreshAttachments() {
    for (const w of GUNS) this.vm.setAttachments(w, this.partsOn(this.local, w));
    const s = JSON.stringify(packKit(this.finish, this.melee_, this.local.att)); if (s !== this._kitSent) { this._kitSent = s; this.myKit = readKit(JSON.parse(s)); this._kitNews = true; }   // tell the others right away
  }
  // ---- what everybody's weapons look like (finish, melee weapon, fitted parts)
  get finish() { return this._finish || this.opts.finish || 'factory'; }
  kitOf(p) { const own = p.isLocal ? this.myKit || PLAIN_KIT : p.isBot ? botKit(p.id) : p.kit || PLAIN_KIT; return this.plant ? this.plant.kitOf(p, own) : own; }
  // the parts on somebody's gun right now: their own, or in Plant & Defuse the same for everybody
  partsOn(p, w) { return this.plant ? this.plant.partsOn(p, w) : p.att && p.att[w]; }
  // the infected fight with claws, everyone else with the melee weapon they picked
  meleeOf(p) { return this.ctl('meleeDamage', p) ? KNIFE : MELEE[this.kitOf(p).m] || KNIFE; }
  meleeIcon(p) { return this.ctl('meleeDamage', p) ? 'claws' : this.meleeOf(p).id; }
  setMelee(id, quiet = false) {
    id = Object.prototype.hasOwnProperty.call(MELEE, id) ? id : 'knife'; if (this.melee_ === id) return;
    this.melee_ = id; this._holdMelee(quiet); this.refreshAttachments();
  }
  // the blade in your own hands: the one you picked, or the plain knife where everybody gets the same
  _holdMelee(quiet = true) { const id = this.plant ? 'knife' : this.melee_ || 'knife'; this.vm.setMelee(id, quiet || !this.local.alive || this.local.weapon !== 'knife'); this.hud.setMelee(this._claws ? 'claws' : id); }
  // build somebody's guns in quiet moments, so nobody's first weapon switch costs a frame
  _buildLater(kit) {
    const ids = Object.keys(kit.a), idle = window.requestIdleCallback || ((f) => setTimeout(f, 60)), next = () => { const id = ids.pop(); if (!id || this.over) return; gunProp(id, kit.a[id]); idle(next, { timeout: 3000 }); };
    gunProp(kit.m); idle(next, { timeout: 3000 });
  }
  _newAvatar(p) {
    const old = p.avatar, vis = old ? old.root.visible : false; if (old) old.dispose(this.scene);
    const a = p.avatar = new Avatar(this.displayColor(p), p.name, this.skinOf(p), this.kitOf(p)); a.root.visible = vis; this.scene.add(a.root); return a;
  }
  // Nobody moves, shoots or throws before the countdown is over. Looking around and picking guns is fine.
  frozenFor(p) { return !p.afk && (this.match.phase === 'warmup' || !!(this.plant && this.plant.frozen) || !!this.ctl('frozen', p)); }
  // Infection lets survivors run to their positions first, but the guns stay cold until the round is live
  heldFire(p) { return this.frozenFor(p) || !!this.ctl('holdFire', p); }
  // weapon stats with the player's attachments folded in
  W(p, id = p.weapon) { const a = this.partsOn(p, id); return a ? effectiveWeapon(id, a) : WEAPONS[id]; }
  speedMulOf(p) { return (p.weapon === 'knife' ? this.meleeOf(p).speedMul : (this.W(p).speedMul || 1)) * (this.ctl('speedMul', p) || 1); }
  get isHost() { return this.hostId === this.selfId; }
  get teams() { return MODES[this.mode].teams; }
  get baseMode() { return MODES[this.mode].base || this.mode; }   // Snipers FFA / TDM score exactly like the modes they are built on
  // the infected all look the part, whatever skin they own; in Plant & Defuse a skin is repainted in the team's colour
  skinOf(p) { if (this.ctl('isZombie', p)) return 'infected'; const id = String(p.skin).split('@')[0]; return this.plant && p.team ? `${id}@${p.team}` : id; }
  displayColor(p) { return this.teams && p.team ? TEAMS[p.team].color : p.color; }
  fxColor(p) { return this.plant ? this.displayColor(p) : p.color; }   // pixels that fly off somebody, blink rings, their name in messages
  isEnemy(a, b) { return a !== b && !(this.teams && a.team && a.team === b.team); }

  // ---------------------------------------------------------------- loadouts
  loadoutOf(p) {
    const ml = this.ctl('loadout', p); if (ml) return ml;
    if (this.plant) return { primary: (p.inv && p.inv.primary) || null, secondary: (p.inv && p.inv.secondary) || 'pistol' };
    return p.loadout;
  }
  ownedWeapons(p) { const l = this.loadoutOf(p); return [l.primary, l.secondary, 'knife'].filter(Boolean); }
  // Non-economy modes: choice takes effect now if you only just spawned, otherwise on the next spawn.
  setLoadout(p, lo) {
    const next = { primary: PRIMARIES.includes(lo.primary) ? lo.primary : 'rifle', secondary: SECONDARIES.includes(lo.secondary) ? lo.secondary : 'pistol' };
    if (this.plant) return;
    if (p.alive && this.time - (p.spawnT || 0) < 6 && !p.firedSinceSpawn) {
      p.loadout = next; p.pendingLoadout = null;
      for (const w of GUNS) p.mag[w] = this.W(p, w).mag;
      p.reloadUntil = 0;
      const w = next.primary;
      p.weapon = w; if (p.isLocal) { this.vm.cancelReload(); this.vm.setWeapon(w); }
    } else p.pendingLoadout = next;
  }
  // Panels take the mouse: release pointer lock while open, take it back when closed.
  setPanel(kind) {
    if (kind === this.panelOpen) return;
    this.panelOpen = kind; this._syncCursor();
  }
  // the round-end screen has buttons too, so it also gets the mouse
  _setEndUp(on) { if (on === !!this.endUp) return; this.endUp = on; if (on) this.setPanel(null); this._syncCursor(); }
  _syncCursor() { const on = !!(this.panelOpen || this.endUp); if (on === !!this._cursorOut) return; this._cursorOut = on; if (this.opts.panelCursor) this.opts.panelCursor(on); }
  _panelPick(i) {
    const L = this.local;
    if (this.panelOpen === 'buy' && this.plant) { this.plant.buy(L, i); return; }
    if (this.panelOpen !== 'loadout') return;
    const w = LOADOUT_KEYS[i], only = this.ctl('allowed'); if (!w || !profile.gunUnlocked(w) || (only && !only.includes(w))) return;
    if (MELEE[w]) { this.setMelee(w); if (this.opts.onLoadout) this.opts.onLoadout({ melee: w }); return; }
    if (SCOPED.includes(w) && !only) L.scoped = w;   // the rifle you like is also the one you start a Snipers match with
    if (only) {   // this mode hands out its own guns: your ordinary loadout stays as it is
      this.modeCtl.pick(L, w); if (this.opts.onLoadout) this.opts.onLoadout({ scoped: w });
      this.hud.setSlots(this.ownedWeapons(L)); return;
    }
    const cur = L.pendingLoadout || L.loadout;
    const next = { ...cur, [PRIMARIES.includes(w) ? 'primary' : 'secondary']: w };
    this.setLoadout(L, next);
    if (this.opts.onLoadout) this.opts.onLoadout(next);
    this.hud.setSlots(this.ownedWeapons(L));
  }
  _botLoadout(bot) {
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    return { primary: bot.role === 'sniper' ? pick(['sniper', 'sniper', 'dmr']) : pick(['rifle', 'rifle', 'smg', 'smg', 'shotgun', 'burst', 'brute', 'lmg', 'autosg']), secondary: pick(['pistol', 'pistol', 'hcannon', 'mpistol']) };
  }

  _applyEnv() {
    const e = this.map.env;
    applyEnv(e, this.sky);
    this.sunOff = this.map.light.sun.sunOff;
    if (this._sunFor !== this.map) {   // the whole map's sun shadows, drawn once
      this._sunFor = this.map; if (this.sunMap) this.sunMap.dispose();
      const g = shadowCaster(this.map.light.sun); this.sunMap = renderSunMap(this.renderer, g, this.sunOff, this.map.light.sun.bounds); g.dispose();
    }
    this.sunMap.use(); WORLD.light = this.map.light;
    const [bed, room] = AMBIENCE[this.map.id || this.mapId] || AMBIENCE.maple; setAmbience(bed); setSpace(room);
    if (this.effects) this.effects.setAmbient(e.ambient || null, e.cloud || '#ffffff');
  }

  // ---------------------------------------------------------------- teams
  setTeam(p, team) {
    if (!team || p.team === team) return;
    const had = p.team;
    p.team = team;
    if (p.avatar) this._newAvatar(p);
    if (p.isLocal && had && this.teams) this.hud.announce(`YOU ARE ${TEAMS[team].name}`, 'Team changed');
    if (this.simulatedHere(p) && had && this.teams && p.alive && !p.afk) this.spawn(p);
  }

  _pickTeam(exclude) {
    const c = { A: 0, B: 0 };
    for (const o of this.players.values()) if (o !== exclude && o.team) c[o.team]++;
    return c.A < c.B ? 'A' : c.B < c.A ? 'B' : (Math.random() < 0.5 ? 'A' : 'B');
  }

  // Host only: everyone gets a team; bots are shuffled to keep sides even.
  _balanceTeams() {
    if (!this.teams || !this.isHost) return;
    if (this.modeCtl && this.modeCtl.balance) { this.modeCtl.balance(); return; }
    for (const p of this.players.values()) if (!p.team) this.setTeam(p, this._pickTeam(p));
    for (let guard = 0; guard < 10; guard++) {
      const c = { A: 0, B: 0 };
      for (const o of this.players.values()) c[o.team]++;
      const big = c.A - c.B > 1 ? 'A' : c.B - c.A > 1 ? 'B' : null;
      if (!big) break;
      const bot = this.bots.find(b => b.p.team === big);
      if (!bot) break;
      this.setTeam(bot.p, other(big));
    }
    if (this.net) this._sendRoster();
  }

  // ---------------------------------------------------------------- flags (CTF)
  _initFlags() {
    if (this.flagGroup) { this.scene.remove(this.flagGroup); for (const c of this.flagGroup.children) c.free(); }
    this.flags = null; this.flagGroup = null;
    if (this.mode !== 'ctf') return;
    this.flagGroup = new THREE.Group();
    this.flags = {};
    for (const t of ['A', 'B']) {
      const base = this.map.flags[t];
      const g = flagProp(TEAMS[t].color), ring = ringProp(1.3, TEAMS[t].color);
      ring.position.set(base[0], base[1] + 0.02, base[2]);
      this.flagGroup.add(ring, g);
      this.flags[t] = { state: 'home', pos: [...base], carrier: null, dropT: 0, mesh: g };
    }
    this.scene.add(this.flagGroup);
  }

  carrying(p) {
    if (!this.flags) return null;
    for (const t of ['A', 'B']) if (this.flags[t].state === 'carried' && this.flags[t].carrier === p.id) return t;
    return null;
  }

  _flagEvent(t, ev, by) {
    const f = this.flags[t];
    const pl = by && this.players.get(by);
    const mine = this.local.team === t;
    const name = pl ? pl.name : '';
    if (ev === 'take') {
      if (pl && pl.isLocal) this.hud.announce('YOU HAVE THE FLAG', 'Bring it back to your base');
      else this.hud.feedText(`${name} took ${TEAMS[t].name}'s flag`, TEAMS[t].color);
      if (mine && !(pl && pl.isLocal)) this.hud.notice('Your flag was taken');
      if (mine) sfx.alert(); else sfx.pickup();
    } else if (ev === 'drop') this.hud.feedText(`${TEAMS[t].name} flag dropped`, TEAMS[t].color);
    else if (ev === 'return') { this.hud.feedText(`${TEAMS[t].name} flag returned${name ? ' by ' + name : ''}`, TEAMS[t].color); }
    else if (ev === 'capture') {
      const capTeam = other(t);
      if (pl) pl.mObj = (pl.mObj || 0) + 1;
      if (pl && pl.isLocal) this.onLocalObjective('capture');
      this.hud.announce(`${TEAMS[capTeam].name} SCORES!`, `${name} captured the flag`);
      if (this.local.team === capTeam) sfx.streak(); else sfx.alert();
    }
    f.lastEv = ev;
  }

  _setFlag(t, state, pos, carrier, ev, by) {
    const f = this.flags[t];
    f.state = state; f.carrier = carrier || null; f.dropT = 0;
    if (pos) f.pos = [...pos];
    if (ev) this._flagEvent(t, ev, by);
    if (this.net && this.isHost) this.net.send('flag', { t, s: state, p: f.pos.map(r2), c: f.carrier, ev, by });
  }

  _hostFlags(dt) {
    if (!this.flags || this.match.phase !== 'play') return;
    for (const t of ['A', 'B']) {
      const f = this.flags[t], base = this.map.flags[t];
      if (f.state === 'carried') {
        const c = this.players.get(f.carrier);
        if (!c || !c.alive || c.afk) { const pp = c ? this.posOf(c) : f.pos; this._setFlag(t, 'dropped', [pp[0], Math.max(0, pp[1]), pp[2]], null, 'drop'); continue; }
        // capture: carrier reaches own base while own flag is home
        const own = this.flags[c.team], ob = this.map.flags[c.team], cp = this.posOf(c);
        if (own.state === 'home' && Math.hypot(cp[0] - ob[0], cp[2] - ob[2]) < FLAG.capture && Math.abs(cp[1] - ob[1]) < 2) {
          this.teamScore[c.team]++; c.score += FLAG.scoreCapture; c.caps = (c.caps || 0) + 1;
          this._setFlag(t, 'home', base, null, 'capture', c.id);
          this._sendMatch();
          if (this.match.killLimit && this.teamScore[c.team] >= this.match.killLimit) this._endRound();
        }
        continue;
      }
      if (f.state === 'dropped') { f.dropT += dt; if (f.dropT > FLAG.returnTime) { this._setFlag(t, 'home', base, null, 'return'); continue; } }
      for (const p of this.players.values()) {
        if (!p.alive || p.afk || !p.team) continue;
        const pp = this.posOf(p);
        if (Math.hypot(pp[0] - f.pos[0], pp[2] - f.pos[2]) > FLAG.touch || Math.abs(pp[1] - f.pos[1]) > 2) continue;
        if (p.team !== t) { if (!this.carrying(p)) { p.score += FLAG.scorePickup; this._setFlag(t, 'carried', f.pos, p.id, 'take', p.id); break; } }
        else if (f.state === 'dropped') { p.score += FLAG.scoreReturn; this._setFlag(t, 'home', base, null, 'return', p.id); break; }
      }
    }
    if (this.net && this.time - (this._lastFlagSync || 0) > 1) {
      this._lastFlagSync = this.time;
      for (const t of ['A', 'B']) { const f = this.flags[t]; this.net.send('flag', { t, s: f.state, p: f.pos.map(r2), c: f.carrier }); }
    }
  }

  _updateFlagMeshes(dt) {
    if (!this.flags) return;
    for (const t of ['A', 'B']) {
      const f = this.flags[t];
      let p = f.pos;
      if (f.state === 'carried') { const c = this.players.get(f.carrier); if (c) { const cp = c.isLocal ? c.ms.pos : this.posOf(c); p = [cp[0], cp[1] + 0.9, cp[2]]; f.pos = [cp[0], cp[1], cp[2]]; } }
      f.mesh.position.set(p[0], p[1], p[2]);
      f.mesh.rotation.y += dt * (f.state === 'home' ? 0.8 : 2.5);
      f.mesh.visible = !(f.state === 'carried' && f.carrier === this.local.id && this.local.alive);
      if (f.mesh.visible) { f.mesh.wave(this.time + (t === 'A' ? 0 : 2), f.state === 'carried' ? 1.5 : 1); f.mesh.relight(0.15, p[0], p[1] + 1.6, p[2]); }
    }
  }

  // ---------------------------------------------------------------- map / mode switching
  // carry: the round number to go on with after a map vote (wins stay); 0 starts afresh
  applyMatchSettings(mapId, mode, broadcast = false, rules = null, carry = 0) {
    const mapChanged = mapId !== this.mapId;
    const modeChanged = mode !== this.mode;
    this.mode = MODES[mode] ? mode : 'ffa';
    mapId = defaultMapFor(this.mode, mapId);
    this.mapId = mapId;
    const mapChanged2 = mapChanged || mapId !== this._builtMap;
    if (rules || modeChanged) this.rules = resolveRules(this.mode, rules);
    if (mapChanged2) {
      this._builtMap = mapId;
      this.scene.remove(this.map.group);
      this.map.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); });   // tiles are shared between maps
      this.world = new World();
      this.brk.dispose();
      this.map = buildMap(this.mapId, this.world, this.scene); this._planSpots();
      this._applyEnv();
      this.effects.clearHoles(); this.util.clear();
      this.minimap.rebuild();
      this.brk = new Breakables(this, this.map.breakables);
    }
    for (const b of this.bots) { b.path = []; b.pi = 0; b.target = null; }
    if (this.plant) { this.plant.dispose(); this.plant = null; }
    if (MODES[this.mode].plant && this.map.plant) this.plant = new PlantMode(this);
    applyTeamTheme(this.mode);
    if (this.modeCtl && this.modeCtl.dispose) this.modeCtl.dispose();
    this.modeCtl = this._makeModeCtl();
    if (modeChanged) { this._rebuildAvatars(); for (const p of this.players.values()) p.twist = null; this._holdMelee(); this.refreshAttachments(); if (this.plant) this.plant.prewarm(true); }
    if (this.isHost) this.brk.resetAll();
    this.setPanel(null);
    this._initFlags();
    this.teamScore = { A: 0, B: 0 };
    this.match.killLimit = this.rules.limit; this.match.roundTime = this.rules.time;
    this.match.phase = 'warmup'; this.match.t = MATCH.warmup; this.match.round = carry || 1; this.match.winner = null; this.match.winnerTeam = null;
    for (const p of this.players.values()) { if (!carry) p.wins = 0; if (!this.teams) this.setTeamNull(p); }
    if (this.teams) { if (!this.net) { if (!this.local.team) this.setTeam(this.local, 'A'); for (const b of this.bots) if (!b.p.team) this.setTeam(b.p, this._pickTeam(b.p)); } this._balanceTeams(); }
    this._onPhase('warmup');
    this.hud.announce(MODES[this.mode].name, niceName(this.map.info.name));
    if (broadcast && this.net && this.isHost) { this.net.send('restart', { mp: this.mapId, mo: this.mode, ru: this.rules, k: carry }); this._sendMatch(); }
  }

  _rebuildAvatars() {
    for (const p of this.players.values()) if (p.avatar) this._newAvatar(p);
  }

  setTeamNull(p) {
    if (!p.team) return;
    p.team = null;
    if (p.avatar) this._newAvatar(p);
  }

  // ---------------------------------------------------------------- scene
  _setupScene() {
    const scene = this.scene = new THREE.Scene();
    this.sky = addSky(scene);
    this.sun = new THREE.DirectionalLight('#ffffff', 1); scene.add(this.sun, this.sun.target);   // only used as the camera for moving shadows
    this.applyGraphics();
    this.camera = new THREE.PerspectiveCamera(this.settings.fov || 75, 1, 0.1, 400);
    this.camera.rotation.order = 'YXZ';
  }
  // (re)apply shadow settings from the graphics profile
  applyGraphics() {
    const prof = this.prof = gfxProfile(this.settings);
    BUILD.aniso = prof.aniso; BUILD.foliage = prof.foliage;
    setupDynShadow(this.sun, prof); this._shT = -1;
    if (this.effects) this.effects.density = prof.density;
  }

  onResize() {
    const { w, h } = view;
    this.renderer.setSize(w, h, !view.touch);      // on phones the canvas fills its box through CSS, so it can never stretch the page
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.vm.setAspect(w / h);
    this.effects.setViewport(h * Math.min(window.devicePixelRatio || 1, this.renderer.getPixelRatio ? this.renderer.getPixelRatio() : 1), this.camera.fov);
  }

  // ---------------------------------------------------------------- players
  addPlayer(id, { name, color, isBot = false, isLocal = false, owner, team = null, skin = 'default' }) {
    const p = {
      id, name, color, isBot, isLocal, owner, team, skin,
      ms: (isLocal || (isBot && owner === this.selfId)) ? makeMoveState([0, 0, 0]) : null,
      prevPos: [0, 0, 0], rpos: [0, -50, 0], rvel: [0, 0, 0], rc: false, rg: true, snaps: [],
      yaw: 0, pitch: 0, hp: PLAYER.maxHealth, alive: false, respawnAt: 0, protectUntil: 0,
      weapon: 'rifle', mag: Object.fromEntries(GUNS.map(w => [w, WEAPONS[w].mag])), reloadUntil: 0, nextShot: 0, bloom: 0,
      loadout: { ...DEFAULT_LOADOUT }, pendingLoadout: null,
      nades: GRENADE.max, smokes: 0, flashes: 0, blinks: Infinity, blindTo: 0, blinkCd: 0, blink: null, nextMelee: 0, afk: false,
      kills: 0, deaths: 0, score: 0, streak: 0, best: 0, wins: 0, lastHurt: -99, lastSeen: now(), killedBy: null,
      avatar: null,
    };
    if (!isLocal) this._newAvatar(p);
    this.players.set(id, p);
    if (this.plant) this.plant.initPlayer(p);
    return p;
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    if (p.avatar) p.avatar.dispose(this.scene);
    this.players.delete(id);
    this.bots = this.bots.filter(b => b.p.id !== id);
  }

  // floor height under a point, for bodies that fall and for contact shadows
  get _groundY() { return this.__gy || (this.__gy = (x, y, z) => { const h = this.world.raycast(x, y + 0.4, z, 0, -1, 0, 60); return h ? y + 0.4 - h.t : y; }); }
  simulatedHere(p) { return !!p.ms; }
  // display position: bots run on the 120 Hz physics tick, so blend between the last two ticks
  // (visual only) or they judder on 144 Hz screens
  _visPos(p) {
    if (!p.ms || !p.prevPos) return this.posOf(p);
    const a = Math.min(1, this.acc / SIM_DT), P = p.prevPos, Q = p.ms.pos, o = p._vis || (p._vis = [0, 0, 0]);
    if (Math.abs(Q[0] - P[0]) + Math.abs(Q[1] - P[1]) + Math.abs(Q[2] - P[2]) > 3) return Q;
    for (let i = 0; i < 3; i++) o[i] = P[i] + (Q[i] - P[i]) * a;
    return o;
  }
  // can somebody at a see b? Walls and smoke both hide things; use world.lineOfSight for what only a wall stops
  sees(a, b) { return this.world.lineOfSight(a, b) && !this.util.blocks(a, b); }
  posOf(p) { return p.ms ? p.ms.pos : p.rpos; }
  crouchOf(p) { return p.ms ? p.ms.crouching : p.rc; }
  eyeOf(p, out = [0, 0, 0]) {
    const pos = this.posOf(p);
    out[0] = pos[0]; out[1] = pos[1] + (this.crouchOf(p) ? PLAYER.crouchEye : PLAYER.eye); out[2] = pos[2];
    return out;
  }

  spawnPool(p) { return p.afk ? this.map.afkSpawns : this.modeCtl && this.modeCtl.spawnPool ? this.modeCtl.spawnPool(p) : this.plant && p.team ? this.map.plant[this.plant.roleOf(p) === 'attack' ? 'attack' : 'defend'] : (this.teams && p.team ? this.map.teamSpawns[p.team] : this.map.spawns); }

  // ---- the line-up: everyone stands still during the countdown, so nobody may start on top of somebody else or
  // staring down their barrel. For every starting spot: the other spots in the order that keeps people furthest
  // apart (seeing each other counts as half the distance). Worked out once per map, before anything can break.
  _spotOrder(pool) {
    const C = this.map._order || (this.map._order = new Map()); let o = C.get(pool); if (o) return o;
    const D = pool.map(a => pool.map(b => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * (a !== b && this.world.lineOfSight([a[0], a[1] + 1.6, a[2]], [b[0], b[1] + 1.4, b[2]]) ? 0.5 : 1)));
    o = pool.map((_, s) => {
      const out = [s], near = D[s].slice();
      while (out.length < pool.length) { let b = -1; for (let i = 0; i < near.length; i++) if (!out.includes(i) && (b < 0 || near[i] > near[b])) b = i; out.push(b); for (let i = 0; i < near.length; i++) near[i] = Math.min(near[i], D[b][i]); }
      return out;
    });
    C.set(pool, o); return o;
  }
  _planSpots() { this._spotOrder(this.map.spawns); if (this.map.teamSpawns) for (const t of ['A', 'B']) this._spotOrder(this.map.teamSpawns[t]); }
  // Everybody's own place to start, by player id. Every client works out the same list, so online players never share one.
  startPlaces() {
    const groups = new Map(), out = new Map(), turn = this.match.round * 7 + (this.plant ? Math.max(1, this.plant.round) * 3 : 0);
    for (const p of [...this.players.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) if (!p.afk) { const pool = this.spawnPool(p); if (!groups.has(pool)) groups.set(pool, []); groups.get(pool).push(p); }
    for (const [pool, list] of groups) {
      const spots = this._spotOrder(pool)[turn % pool.length].map(i => pool[i]);
      for (let i = 0; spots.length < list.length; i++) spots.push(this._beside(spots[i], spots));   // more players than spots
      list.forEach((p, i) => out.set(p.id, spots[i]));
    }
    return out;
  }
  _lineUp() { const at = this.startPlaces(); for (const p of this.players.values()) if (this.simulatedHere(p)) this.spawn(p, at.get(p.id)); }
  // room to stand next to a spot, clear of everybody in `taken`, on the same floor and not through a wall
  _beside(s, taken) {
    for (const r of [1.4, 2.1, 2.8]) for (let k = 0; k < 12; k++) {
      const a = k * Math.PI / 6, q = [s[0] + Math.cos(a) * r, s[1], s[2] + Math.sin(a) * r]; if (!spotClear(q, taken, 1.3) || !this.world.lineOfSight([s[0], s[1] + 1, s[2]], [q[0], q[1] + 1, q[2]])) continue;
      const f = findFreeSpot(this.world, q), h = f && this.world.raycast(f[0], f[1] + 0.3, f[2], 0, -1, 0, 1.2); if (h && spotClear(f, taken, 1.1)) return f;
    }
    return s;
  }

  spawn(p, at = null) {
    const enemies = [...this.players.values()].filter(o => o !== p && o.alive && !o.afk && this.isEnemy(o, p));
    // never on top of somebody who is already standing there
    const taken = at ? [] : [...this.players.values()].filter(o => o !== p && o.alive).map(o => this.posOf(o)), pool = at ? [] : this.spawnPool(p), open = pool.filter(s => spotClear(s, taken));
    const scored = at ? null : (open.length || !pool.length ? open : [this._beside(pool[Math.floor(Math.random() * pool.length)], taken)]).map(s => {
      let d = 60;
      for (const e of enemies) {
        const ep = this.posOf(e);
        let dd = Math.hypot(ep[0] - s[0], ep[1] - s[1], ep[2] - s[2]);
        if (this.world.lineOfSight([s[0], s[1] + 1.6, s[2]], [ep[0], ep[1] + 1.4, ep[2]])) dd *= 0.5;
        d = Math.min(d, dd);
      }
      return { s, d: d + Math.random() * 6 };
    }).sort((a, b) => b.d - a.d);
    const s = at || scored[Math.floor(Math.random() * Math.min(3, scored.length))].s;
    const spot = findFreeSpot(this.world, s) || s;
    p.ms.pos[0] = spot[0]; p.ms.pos[1] = spot[1]; p.ms.pos[2] = spot[2];
    p.ms.vel = [0, 0, 0]; p.ms.onGround = false; p.ms.sliding = false; p.ms.crouching = false; p.ms.height = PLAYER.height;
    p.prevPos = [...p.ms.pos];
    p.maxHp = this.ctl('maxHp', p) || PLAYER.maxHealth;
    p.hp = p.maxHp; p.alive = true; p.protectUntil = p.afk ? Infinity : this.plant ? 0 : this.time + PLAYER.spawnProtect;
    if (p.pendingLoadout && !this.plant) { p.loadout = p.pendingLoadout; p.pendingLoadout = null; }
    this.ctl('beforeSpawn', p);
    for (const w of GUNS) p.mag[w] = this.W(p, w).mag;
    p.spray = 0; p.burstN = 0; p.reloadUntil = 0; p.twist = null; p.bloom = 0; p.spawnT = this.time; p.firedSinceSpawn = false;
    p.nades = GRENADE.max; p.smokes = p.flashes = 0; p.blinks = this.plant ? PLANT.blinks : Infinity; p.blinkCd = 0; p.blink = null; p.blindTo = 0; p.weapon = this.ownedWeapons(p)[0]; p.armour = 0;
    if (this.plant && p.inv) { for (const k in THROW) p[THROW[k].has] = p.inv[THROW[k].has]; p.armour = p.inv.armour; }
    if (this.ctl('noNades', p)) p.nades = 0;
    this.ctl('onSpawn', p);
    p.yaw = Math.atan2(spot[0], spot[2]); // face roughly toward the centre
    p.pitch = 0;
    if (p.isLocal) {
      this.killcam.stop();
      this.view.yaw = p.yaw; this.view.pitch = 0; this.view.recoil = 0;
      this.vm.setWeapon(p.weapon, true); this.vm.cancelReload(); this.vm._start('equip', 0.4);
      this.hud.setSlots(this.ownedWeapons(p));
      this.hud.death(null);
    }
    if (this.net) this.net.send('spawn', { id: p.id, p: spot.map(r2) });
  }

  // ---------------------------------------------------------------- bots
  _ensureBots() {
    if (!this.isHost) return;
    const mine = this.bots.filter(b => b.p.owner === this.selfId);
    const want = this.botCount;
    while (mine.length < want) {
      const n = mine.length;
      const used = new Set([...this.players.values()].map(p => p.name));
      let name = BOT_NAMES.find(x => !used.has(x)) || 'Bot' + n;
      const id = this.selfId + ':b' + Math.random().toString(36).slice(2, 6);
      const color = COLORS[(n + 1) % COLORS.length];
      const p = this.addPlayer(id, { name, color, isBot: true, owner: this.selfId, team: this.teams ? this._pickTeam() : null, skin: SKINS[Math.floor(Math.random() * SKINS.length)].id });
      const bot = new Bot(this, p, this.difficulty);
      if (this.map.perches ? n % 2 === 0 : n % 4 === 3) bot.role = 'sniper';
      p.loadout = this._botLoadout(bot);
      this.bots.push(bot); mine.push(bot);
      this.spawn(p);
    }
    while (mine.length > want) { const b = mine.pop(); this.removePlayer(b.p.id); }
    if (this.teams) this._balanceTeams();
  }

  setBotCount(n) { this.botCount = n; this._ensureBots(); }
  setDifficulty(d) { this.difficulty = d; for (const b of this.bots) b.setDifficulty(d); if (this.net && this.isHost) this._sendMatch(); }

  // ---------------------------------------------------------------- combat
  forward(yaw, pitch) {
    const cp = Math.cos(pitch);
    return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
  }

  spreadFor(p, adsAmt) {
    const W = this.W(p);
    let s = W.spreadHip + (W.spreadAds - W.spreadHip) * adsAmt + p.bloom;
    const vel = p.ms ? p.ms.vel : p.rvel;
    const onGround = p.ms ? p.ms.onGround : p.rg;
    const sp = Math.hypot(vel[0], vel[2]);
    if (!onGround) s += W.airSpread * (1 - adsAmt * 0.5);
    else if (sp > 1) s += W.moveSpread * Math.min(1, sp / 7) * (1 - adsAmt * 0.6);
    return s * (p.spreadMul || 1) + (p.spreadAdd || 0);
  }

  canShoot(p) {
    if (WEAPONS[p.weapon].melee) return false;
    if (!p.alive || this.time < p.nextShot || p.mag[p.weapon] <= 0) return false;
    if (this.heldFire(p)) return false;
    if (this.time >= p.reloadUntil) return true;
    return !!WEAPONS[p.weapon].shells && p.reloadWeapon === p.weapon;   // pump guns can fire mid-reload
  }

  // random direction within a cone of radius r around d
  _jitter(d, r) {
    const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * r;
    const up = Math.abs(d[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0];
    let rx = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]];
    const rl = Math.hypot(...rx); rx = rx.map(v => v / rl);
    const uy = [rx[1] * d[2] - rx[2] * d[1], rx[2] * d[0] - rx[0] * d[2], rx[0] * d[1] - rx[1] * d[0]];
    const o = [0, 1, 2].map(i => d[i] + (rx[i] * Math.cos(a) + uy[i] * Math.sin(a)) * rr);
    const ol = Math.hypot(...o); return o.map(v => v / ol);
  }

  // Ray through the world. Thin plywood / drywall is shot through (up to two sheets), each sheet
  // keeping only part of the damage; anything else stops the bullet.
  _trace(p, eye, d) {
    const W = this.W(p) || {};
    const keep = W.pierce ? 1 : W.pellets ? 0.35 : (W.scope || W.heavy) ? 0.75 : p.weapon === 'pistol' ? 0.45 : 0.55;
    const layers = [];
    let wh = null, from = eye, gone = 0;
    for (let k = 0; k < 3; k++) {
      const h = this.world.raycast(from[0], from[1], from[2], d[0], d[1], d[2], 250 - gone);
      if (!h) break;
      const tIn = gone + h.t;
      if (k < 2 && PENETRABLE.has(h.box.mat)) {
        const b = h.box, q = [eye[0] + d[0] * tIn, eye[1] + d[1] * tIn, eye[2] + d[2] * tIn];
        let ex = Infinity;
        for (let i = 0; i < 3; i++) if (Math.abs(d[i]) > 1e-6) ex = Math.min(ex, ((d[i] > 0 ? b.max[i] : b.min[i]) - q[i]) / d[i]);
        const tOut = tIn + Math.max(0, Math.min(ex, 1.5));
        layers.push({ tIn, tOut, normal: h.normal, box: b, keep: b.mat === 'bglass' ? 0.95 : keep });
        gone = tOut + 0.02; from = [eye[0] + d[0] * gone, eye[1] + d[1] * gone, eye[2] + d[2] * gone];
        continue;
      }
      wh = { ...h, t: tIn }; break;
    }
    let bestT = wh ? wh.t : 250, target = null, head = false;
    for (const o of this.players.values()) {
      if (o === p || !o.alive || o.afk || !this.isEnemy(p, o)) continue;
      const hb = this.hitboxes(o);
      const rh = rayBox(eye[0], eye[1], eye[2], d[0], d[1], d[2], hb.head[0], hb.head[1]);
      if (rh && rh.t < bestT) { bestT = rh.t; target = o; head = true; }
      const rb = rayBox(eye[0], eye[1], eye[2], d[0], d[1], d[2], hb.body[0], hb.body[1]);
      if (rb && rb.t < bestT) { bestT = rb.t; target = o; head = false; }
    }
    const body = this.plant ? this.plant.bodies.ray(eye, d, bestT) : null; if (body) { bestT = body.t; target = null; head = false; }   // somebody lying in the way
    let mult = 1;
    for (const l of layers) if (l.tIn < bestT) mult *= l.keep;
    return { wh, t: bestT, target, head, body, mult, layers: layers.filter(l => l.tIn < bestT), eye, d, point: [eye[0] + d[0] * bestT, eye[1] + d[1] * bestT, eye[2] + d[2] * bestT] };
  }

  // Hitscan shot (or a spread of pellets). Returns {target, head, point} of the first ray.
  fire(p, yaw, pitch, adsAmt, muzzle) {
    const W = this.W(p);
    if (W.shells && this.time < p.reloadUntil) { p.reloadUntil = 0; if (p.isLocal) this.vm.cancelReload(); }
    this._stopTwist(p);
    const eye = this.eyeOf(p);
    const spread = this.spreadFor(p, adsAmt);
    const d0 = this.forward(yaw, pitch);
    const n = W.pellets || 1;
    const from = muzzle || (p.avatar && p.avatar.root.visible ? p.avatar.muzzleWorld().toArray() : eye);   // only where the tracer is drawn from
    const ends = [], hits = new Map();
    let first = null;
    for (let i = 0; i < n; i++) {
      const d = this._jitter(d0, n > 1 ? spread + W.pelletCone : spread);
      const r = this._trace(p, eye, d);
      if (!first) first = r;
      ends.push(r.point);
      if (n > 1 && i % 2 === 0) this.effects.tracer(from, r.point, 0.6);
      for (const l of r.layers) {   // splinters + a hole on both faces of each sheet shot through
        const pin = [r.eye[0] + r.d[0] * l.tIn, r.eye[1] + r.d[1] * l.tIn, r.eye[2] + r.d[2] * l.tIn];
        const pout = [r.eye[0] + r.d[0] * l.tOut, r.eye[1] + r.d[1] * l.tOut, r.eye[2] + r.d[2] * l.tOut];
        this.effects.impact(pin, l.normal, l.box.mat, n > 1 ? 0.4 : 0.8);
        if (l.box.brk) { this.brk.hit(l.box, W.damage, p.id); continue; }
        this.effects.hole(pin, l.normal, n > 1 ? 0.6 : 0.9);
        this.effects.hole(pout, l.normal.map(v => -v), n > 1 ? 0.6 : 0.9);
        if (n === 1) this.effects.burst(pout, 4, '#d8c49a', 2.2, 0.4, r.d, 8, 0.05);
      }
      if (r.target) {
        let dmg = W.damage * r.mult;
        if (r.t > W.falloffStart) dmg = Math.max(W.minDamage, W.damage - (W.damage - W.minDamage) * Math.min(1, (r.t - W.falloffStart) / (W.falloffEnd - W.falloffStart)));
        if (r.head) dmg *= W.headMul;
        if (r.layers.length) { r.target.wbBy = p.id; r.target.wbT = this.time; }
        const h = hits.get(r.target) || { dmg: 0, head: false, point: r.point };
        h.dmg += dmg; h.head = h.head || r.head; hits.set(r.target, h);
      } else if (r.body) { this.effects.burst(r.point, 6, '#e2323f', 2.4, 0.4, null, 8, 0.06); this.plant.bodies.shot(r.body, d, n > 1 ? 0.4 : 1); }
      else if (r.wh && r.wh.box.tag !== 'invisible') {
        this.effects.impact(r.point, r.wh.normal, r.wh.box.mat, n > 1 ? 0.5 : W.heavy || p.weapon === 'sniper' ? 1.6 : 1);
        if (r.wh.box.brk) this.brk.hit(r.wh.box, W.damage, p.id);
        else if (r.wh.box.tag !== 'angled') this.effects.hole(r.point, r.wh.normal, p.weapon === 'sniper' || W.heavy ? 1.5 : p.weapon === 'pistol' ? 0.85 : n > 1 ? 0.6 : 1);
      }
    }
    p.mag[p.weapon]--;
    p.nextShot = Math.max(p.nextShot + W.interval, this.time + W.interval * 0.5);
    if (p.nextShot < this.time) p.nextShot = this.time + W.interval;
    if (W.burst) {   // three-round burst: queue the rest of the burst, then a pause
      p.burstN = (p.burstN || 0) + 1;
      if (p.burstN >= W.burst || p.mag[p.weapon] <= 0) { p.burstN = 0; p.nextShot = this.time + W.interval + W.burstDelay; }
    }
    p.bloom = Math.min(W.bloomMax, p.bloom + W.bloomPerShot);
    p.protectUntil = 0; p.firedSinceSpawn = true;

    if (n === 1 && !W.suppressed) this.effects.tracer(from, first.point);
    const left = p.mag[p.weapon], few = Math.ceil(W.mag * 0.25);
    sfx.shot(p.weapon, p.isLocal ? null : this.posOf(p), W.suppressed, p.isLocal && W.mag > 6 && left < few ? 1 - left / few : 0);
    if (!p.isLocal) this._whiz(from, first.point);
    if (!p.isLocal && p.avatar) { if (!W.suppressed) this.effects.muzzleFlash(from, (W.heavy || n > 1 ? 0.8 : 0.5) * (W.flashMul ?? 1)); p.avatar.shoot(); }
    for (const [t, h] of hits) {
      if (!t.isLocal) { this.effects.blood(h.point, this.fxColor(t)); if (t.avatar) t.avatar.hurt(this.posOf(p)); }
      this.applyHit(p, t, Math.round(h.dmg), h.head, p.weapon);
    }
    this.killcam.shot(p.id, from, ends, p.weapon, !!W.suppressed);
    if (this.net && (p.isLocal || p.isBot)) this.net.send('shot', { id: p.id, o: from.map(r2), e: ends[0].map(r2), es: n > 1 ? ends.slice(1).map(e => e.map(r2)) : undefined, w: p.weapon, s: W.suppressed ? 1 : undefined });
    if (p.mag[p.weapon] <= 0) this.reload(p);
    return { target: first.target, head: first.head, point: first.point };
  }

  // a bullet cracking past your head
  _whiz(a, b) {
    if (!this.local.alive) return;
    const c = this.camera.position, d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1;
    const t = ((c.x - a[0]) * d[0] + (c.y - a[1]) * d[1] + (c.z - a[2]) * d[2]) / l2;
    if (t < 0.03 || t > 0.98) return;
    const p = [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
    if (Math.hypot(p[0] - c.x, p[1] - c.y, p[2] - c.z) < 2.4) sfx.whiz(p);
  }

  hitboxes(o) {
    const pos = this.posOf(o), c = this.crouchOf(o);
    const h = c ? PLAYER.crouchHeight : PLAYER.height;
    const r = PLAYER.radius;
    const headH = 0.46;
    return {
      body: [[pos[0] - r, pos[1], pos[2] - r], [pos[0] + r, pos[1] + h - headH, pos[2] + r]],
      head: [[pos[0] - 0.24, pos[1] + h - headH, pos[2] - 0.24], [pos[0] + 0.24, pos[1] + h + 0.02, pos[2] + 0.24]],
    };
  }

  // Spray pattern: the first shots climb straight up; longer bursts add a left/right sway.
  recoilKick(W, i) {
    if (W.pattern) {
      const r = () => (Math.random() - 0.5), k = W.patternScale || 1;
      if (i < 3) return [(0.0042 + r() * 0.0008) * k, r() * 0.0004 * k];
      if (i < 9) return [(0.0082 + r() * 0.001) * k, r() * 0.0012 * k];
      const sway = Math.sin((i - 9) * 0.52 + 0.5);
      return [(0.0016 + r() * 0.0008) * k, (0.0068 * sway + r() * 0.0012) * k];
    }
    return [W.recoilPitch * (0.85 + Math.random() * 0.3), (Math.random() - 0.5) * 2 * W.recoilYaw];
  }

  // Scoped weapons only become accurate once fully scoped in.
  adsAccuracy(p, ads) {
    const W = WEAPONS[p.weapon];
    if (W.scope) return ads > 0.92 ? 1 : ads * 0.25;
    return ads;
  }

  // stop working on the silencer; it stays the way it is at that moment
  _stopTwist(p) { if (!p.twist) return; p.twist = null; if (p.isLocal) this.vm.cancelTwist(); }

  reload(p) {
    const W = this.W(p);
    if (W.melee || p.twist) return;
    p.burstN = 0;
    if (p.mag[p.weapon] >= W.mag || this.time < p.reloadUntil || !p.alive) return;
    let dur = W.reload, shells = 0;
    if (W.shells) { shells = W.mag - p.mag[p.weapon]; dur = W.reloadStart + shells * W.reload + W.reloadEnd; p.reloadStart = this.time; p.reloadBase = p.mag[p.weapon]; }
    p.reloadUntil = this.time + dur; p.reloadDur = dur;
    p.reloadWeapon = p.weapon;
    if (p.isLocal) { this.vm.startReload(dur, shells, W); sfx.reload(null, p.weapon, dur); }
  }

  switchWeapon(p, id) {
    if (p.weapon === id || !p.alive || !this.ownedWeapons(p).includes(id)) return;
    this._stopTwist(p);
    if (this.time < p.reloadUntil) { p.reloadUntil = 0; if (p.isLocal) this.vm.cancelReload(); }
    p.weapon = id;
    p.nextShot = Math.max(p.nextShot, this.time + 0.22);
    p.bloom = 0; p.burstN = 0;
    if (p.isLocal) { this.vm.setWeapon(id); sfx.draw(id, this.meleeIcon(p)); }
  }

  melee(p, yaw, pitch) {
    if (!p.alive || this.time < p.nextMelee || this.match.phase === 'end' || this.heldFire(p)) return false;
    const M = this.meleeOf(p), range = M.range + (p.weapon === 'knife' ? 0 : this.W(p).reach || 0);   // a blade under the barrel adds reach to a quick melee
    this._stopTwist(p);
    p.nextMelee = this.time + M.cooldown;
    p.nextShot = Math.max(p.nextShot, this.time + (p.weapon === 'knife' ? 0 : 0.32));
    if (this.time < p.reloadUntil) { p.reloadUntil = 0; if (p.isLocal) this.vm.cancelReload(); }
    p.protectUntil = 0;
    const eye = this.eyeOf(p), d = this.forward(yaw, pitch);
    let best = null, bestD = Infinity;
    for (const o of this.players.values()) {
      if (o === p || !o.alive || o.afk || !this.isEnemy(p, o)) continue;
      const op = this.posOf(o), h = this.crouchOf(o) ? PLAYER.crouchHeight : PLAYER.height;
      // closest point on the target's vertical segment to our eye
      const cy = Math.max(op[1] + 0.2, Math.min(op[1] + h - 0.1, eye[1]));
      const v = [op[0] - eye[0], cy - eye[1], op[2] - eye[2]];
      const dist = Math.hypot(...v);
      if (dist > range + PLAYER.radius) continue;
      const cos = dist > 0.01 ? (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / dist : 1;
      if (Math.acos(Math.max(-1, Math.min(1, cos))) > M.cone && dist > 0.9) continue;
      if (!this.world.lineOfSight(eye, [op[0], cy, op[2]])) continue;
      if (dist < bestD) { bestD = dist; best = o; }
    }
    const kind = this.meleeIcon(p); sfx.swing(p.isLocal ? null : this.posOf(p), kind);
    if (!p.isLocal && p.avatar) p.avatar.melee();
    this.killcam.swing(p.id);
    if (this.net && (p.isLocal || p.isBot)) this.net.send('melee', { id: p.id });
    if (best) {
      const bp = this.posOf(best);
      this.effects.blood([bp[0], bp[1] + 1.1, bp[2]], this.fxColor(best)); if (best.avatar) best.avatar.hurt(this.posOf(p));
      sfx.stab(p.isLocal ? null : bp, kind); if (p.isLocal) this.vm.meleeHit(true);
      this.applyHit(p, best, this.ctl('meleeDamage', p) || M.damage, false, 'knife');
    } else {
      // nobody in reach: a swing at a boarded window / glass / barrel hits that instead
      const h = this.world.raycast(eye[0], eye[1], eye[2], d[0], d[1], d[2], range + 0.5);
      if (h && h.box.brk) { this.brk.hit(h.box, 60, p.id); sfx.stab(p.isLocal ? null : this.posOf(p), kind); if (p.isLocal) this.vm.meleeHit(true); }
      else if (h && h.box.tag !== 'invisible' && h.t < range) this._meleeWall(p, h, eye, d, kind);
    }
    return true;
  }

  // a swing that ends on a wall: a scratch, sparks off metal and stone, and a clack
  _meleeWall(p, h, eye, d, kind) {
    const q = [eye[0] + d[0] * h.t, eye[1] + d[1] * h.t, eye[2] + d[2] * h.t]; this.effects.impact(q, h.normal, h.box.mat, 0.6);
    sfx.clang(p.isLocal ? null : q, kind, surfaceOf(h.box.mat)); if (p.isLocal) this.vm.meleeHit(false);
  }

  ownsDamage(target) { return target.isLocal || (target.isBot && target.owner === this.selfId); }

  applyHit(shooter, target, dmg, head, weapon) {
    if (shooter.isLocal && this.time >= target.protectUntil) {   // a protected target takes nothing, so no marker either
      const arm = this.plant ? (target.ms ? target.armour : target.rArmour) || 0 : 0;
      const kill = target.hp - (dmg - Math.min(arm, dmg * PLANT.armourAbsorb)) <= 0 && this.match.phase === 'play';
      this.hud.hitmarker(head, kill); sfx.hit(head);
      if (this.settings.dmgNums !== false) this.hud.damage(target.id, Math.min(dmg, Math.max(1, target.hp)), head, kill);
    }
    if (this.ownsDamage(target)) this.damage(target, dmg, shooter.id, weapon, head, this.posOf(shooter));
    else if (this.net) this.net.send('hit', { t: target.id, a: shooter.id, d: dmg, h: head ? 1 : 0, w: weapon, p: this.posOf(shooter).map(r2) }, target.owner);
  }

  damage(target, amount, attackerId, weapon, head, fromPos) {
    if (!target.alive || target.afk || this.match.phase !== 'play') return;
    const atk = this.players.get(attackerId); if (atk && atk.afk) return;
    if (atk && atk !== target && !this.isEnemy(atk, target)) return;   // no friendly fire
    if (this.time < target.protectUntil && attackerId !== target.id) return;
    if (this.plant && this.plant.frozen) return;
    if (this.ctl('noDamage')) return;
    if (this.plant && target.armour > 0 && weapon !== 'charge' && weapon !== 'fall') {
      const ab = Math.min(target.armour, amount * PLANT.armourAbsorb);
      target.armour -= ab; amount -= ab;
    }
    target.hp -= amount; target.lastHurt = this.time;
    if (target.isLocal) {
      sfx.hurt();
      if (fromPos && attackerId !== target.id) {
        const dx = fromPos[0] - target.ms.pos[0], dz = fromPos[2] - target.ms.pos[2];
        const ang = Math.atan2(dx, dz) - (this.view.yaw + Math.PI);
        this.hud.damageFrom(-ang);
      }
      this.hud.hurt(amount);
      this.view.shake = Math.min(0.5, this.view.shake + amount / 200);
    }
    if (target.isBot) { const b = this.bots.find(x => x.p === target); if (b) b.onHurt(attackerId); }
    if (target.hp <= 0) this.kill(target, attackerId, weapon, head);
  }

  kill(victim, killerId, weapon, head) {
    victim.alive = false;
    victim.hp = 0;
    victim.respawnAt = this.plant ? Infinity : this.time + (this.ctl('respawnTime', victim) || this.rules.respawn);
    if (victim.blink) { victim.blink.dead = true; victim.blink = null; }
    const msg = { v: victim.id, k: killerId, w: weapon, h: head ? 1 : 0, p: this.posOf(victim).map(r2) };
    if (this.net) this.net.send('death', msg);
    this.onDeath(msg);
  }

  onDeath(msg) {
    const v = this.players.get(msg.v);
    if (!v) return;
    v.alive = false;
    const k = msg.k && msg.k !== msg.v ? this.players.get(msg.k) : null;
    v.deaths++; v.streak = 0; v.killedBy = k ? k.id : null;
    if (msg.p) this.effects.burst([msg.p[0], msg.p[1] + 1, msg.p[2]], 40, this.fxColor(v), 5, 0.8);
    if (k) {
      k.kills++; k.streak++; k.best = Math.max(k.best, k.streak);
      k.score += MATCH.scoreKill + (msg.h ? MATCH.scoreHeadshotBonus : 0) + (k.streak >= 3 ? MATCH.scoreStreakBonus * k.streak : 0);
      if (STREAKS[k.streak] && !k.isLocal) this.hud.feedText(`${k.name}: ${STREAKS[k.streak]} (${k.streak})`, this.fxColor(k));
    } else if (msg.k === msg.v) {
      v.score = Math.max(0, v.score - 50);
    }
    this.hud.addFeed(k ? k.name : null, k ? this.displayColor(k) : '#fff', v.name, this.displayColor(v), k && msg.w === 'knife' ? this.meleeIcon(k) : msg.w, !!msg.h, v.isLocal || !!(k && k.isLocal));
    if (k && k.isLocal) {
      sfx.kill();
      const cash = this.plant && v.team && k.team !== v.team && (this.plant.ph === 'live' || this.plant.ph === 'planted');
      this.hud.killPop(cash ? `+$${msg.w === 'knife' ? PLANT.knifeKill : PLANT.kill}` : `+${MATCH.scoreKill + (msg.h ? MATCH.scoreHeadshotBonus : 0)}`, !!msg.h);
      if (STREAKS[k.streak]) { this.hud.announce(STREAKS[k.streak], `${k.streak} kill streak`); sfx.streak(); }
    }
    if (v.isLocal) { this.deathCam = { from: [...v.ms.pos], killer: k ? k.id : null, t: 0 }; }
    this.killcam.noteKill(k ? k.id : null, v.id, msg.w, !!msg.h);
    if (v.isLocal && k && !this.plant && this.settings.killcam !== false && this.match.phase === 'play') this.killcam.start(this.killcam.lastKill);
    this.minimap.onDeath(v, msg.p);
    if (this.plant) this.plant.onDeath(v, k, msg.w, msg.p, !!msg.h);
    if (k && k !== v) { if (msg.h) k.mHs = (k.mHs || 0) + 1; if (msg.w === 'knife') k.mKnife = (k.mKnife || 0) + 1; if (msg.w === 'grenade') k.mNade = (k.mNade || 0) + 1; if (this.mode === 'infect' && v.team === 'A' && k.team === 'B') k.mInf = (k.mInf || 0) + 1; }
    if (this.match.phase === 'play') {
      if (k && k.isLocal && k !== v) {
        const kp = this.posOf(k), vp = msg.p || this.posOf(v);
        this._profileEvents(profile.onKill({ weapon: msg.w, head: !!msg.h, air: !k.ms.onGround, slide: !!k.ms.sliding, wallbang: v.wbBy === k.id && this.time - (v.wbT || -9) < 0.8, dist: Math.hypot(kp[0] - vp[0], kp[1] - vp[1], kp[2] - vp[2]), streak: k.streak, infect: this.mode === 'infect' && v.team === 'A' && k.team === 'B', turned: this.mode === 'infect' && k.side0 === 'A' && k.team === 'B', bot: v.isBot ? this.difficulty : null }));
      }
      if (v.isLocal) profile.onDeath();
    }
    this.ctl('onDeath', v, k, msg);
    if (this.baseMode === 'tdm' && k && this.isEnemy(k, v) && this.match.phase === 'play') this.teamScore[k.team]++;
    if (this.isHost && this.match.phase === 'play') {
      if (this.baseMode === 'ffa' && k && this.match.killLimit && k.kills >= this.match.killLimit) this._endRound();
      if (this.baseMode === 'tdm' && k && this.match.killLimit && this.teamScore[k.team] >= this.match.killLimit) this._endRound();
    }
  }

  // One player left against the rest (Infection's last survivor, a 1 v 3 in Plant & Defuse): loud for them, a line for the others
  lastOne(p, title, sub, feed, color) {
    if (p.isLocal) { this.hud.announce(title, sub); sfx.streak(); } else if (feed) this.hud.feedText(feed, color);
  }

  // world points -> screen markers, pinned to the screen edge when off-screen or behind
  _projectWaypoints(list) {
    const W = view.w, H = view.h, cam = this.camera, v = this._wpV || (this._wpV = new THREE.Vector3());
    return list.map(w => {
      v.set(w.pos[0], w.pos[1], w.pos[2]).project(cam);
      let x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H, off = false;
      if (v.z > 1) { x = W - x; y = H - y; off = true; }
      const mx = 44, top = H * 0.17, bot = H * 0.84, em = Math.max(12, Math.min(21, H * 0.015));   // em: the HUD's font size
      if (off || x < mx || x > W - mx || y < top || y > bot) {
        off = true;
        const cx = W / 2, cy = H / 2, dx = x - cx, dy = y - cy;
        const k = Math.min(Math.abs((W / 2 - mx) / (dx || 1e-6)), Math.abs(((dy < 0 ? cy - top : bot - cy)) / (dy || 1e-6)));
        x = cx + dx * k; y = cy + dy * k;
        const cw = em * 16.5, ch = em * 29;
        if (x < cw && y < ch) { if (x <= mx + 1) y = ch; else x = cw; }   // stay clear of the minimap and objective card
      }
      const dist = Math.hypot(w.pos[0] - cam.position.x, w.pos[1] - cam.position.y, w.pos[2] - cam.position.z);
      return { x, y, off, dist, label: w.label, color: w.color, icon: w.icon };
    });
  }

  // ---------------------------------------------------------------- progression
  _profileEvents(achs) {
    for (const a of achs || []) { this.hud.achievement(a); sfx.medal(); }
    const lv = profile.level;
    if (this._lastLevel && lv > this._lastLevel) { this.hud.levelUp(lv); sfx.levelUp(); }
    this._lastLevel = lv;
  }
  matchProfileEvent(kind) { return this.match.phase === 'play' ? profile.onObjective(kind) : []; }
  onLocalObjective(kind) { if (this.match.phase === 'play') this._profileEvents(profile.onObjective(kind)); }
  _finishProfileMatch() {
    const L = this.local, m = this.match;
    const ranked = this.ranking();
    const won = m.winner ? m.winner === L.id : !!(m.winnerTeam && L.team === m.winnerTeam);
    this.endSummary = profile.finishMatch({ won, podium: !this.teams && ranked.indexOf(L) < 3 && ranked.length > 3, ggWin: this.mode === 'gun' && won, survived: false });
    if (this.endSummary) this._profileEvents(this.endSummary.newAtEnd);
  }

  // ---------------------------------------------------------------- utility
  // kind: nade (frag), smoke or flash. Returns whether it was thrown
  throwGrenade(p, yaw, pitch, kind = 'nade') {
    const K = THROW[kind], has = K.has;
    if (!p.alive || p[has] <= 0 || this.match.phase === 'end' || this.heldFire(p)) return false;
    p[has]--; this._stopTwist(p);
    if (this.plant && p.inv) p.inv[has] = p[has];
    const d = this.forward(yaw, pitch);
    const eye = this.eyeOf(p);
    const vel = p.ms ? p.ms.vel : p.rvel;
    const pos = [eye[0] + d[0] * 0.5, eye[1] + d[1] * 0.5 - 0.1, eye[2] + d[2] * 0.5];
    const v = [d[0] * GRENADE.throwSpeed + vel[0] * 0.4, d[1] * GRENADE.throwSpeed + GRENADE.upBoost + Math.max(0, vel[1]) * 0.3, d[2] * GRENADE.throwSpeed + vel[2] * 0.4];
    const id = this.selfId + ':' + (this.nextProjId++);
    const pr = this.spawnProjectile({ id, kind, owner: p.id, pos, vel: v, fuse: FUSE[kind], auth: true });
    // local thrower: the grenade leaves the viewmodel hand ~0.1 s in; hide the world copy until then (spawn is not delayed)
    if (p.isLocal) { pr.hideT = 0.1; pr.mesh.visible = false; this.vm.throwItem(kind); }
    if (this.net) this.net.send('nade', { id, o: p.id, p: pos.map(r2), v: v.map(r2), k: K.wire });
    sfx.throw(p.isLocal ? null : p.ms ? p.ms.pos : p.rpos);
    return true;
  }

  blinkAction(p, yaw, pitch) {
    if (!p.alive || this.frozenFor(p)) return;
    if (this.carrying(p)) { if (p.isLocal) this.hud.notice("You can't blink with the flag"); return; }
    if (p.blink && !p.blink.dead) { this.teleport(p); return; }
    if (p.blinks <= 0) { if (p.isLocal) this.hud.notice('One blink a round, yours is used'); return; }
    if (p.blinkCd > 0) return;
    this._stopTwist(p); p.blinks--;
    const d = this.forward(yaw, pitch);
    const eye = this.eyeOf(p);
    const pos = [eye[0] + d[0] * 0.4, eye[1] + d[1] * 0.4 - 0.1, eye[2] + d[2] * 0.4];
    const v = d.map(x => x * BLINK.throwSpeed);
    const id = this.selfId + ':' + (this.nextProjId++);
    p.blink = this.spawnProjectile({ id, kind: 'blink', owner: p.id, pos, vel: v, fuse: BLINK.life, auth: true, color: this.fxColor(p) });
    if (p.isLocal) { p.blink.hideT = 0.08; p.blink.mesh.visible = false; this.vm.throwItem('blink'); }
    sfx.throw(null);
  }

  teleport(p) {
    const b = p.blink;
    if (!b) return;
    const target = [b.pos[0], b.pos[1] - 0.9, b.pos[2]];
    if (b.normal) { target[0] += b.normal[0] * 0.45; target[2] += b.normal[2] * 0.45; }
    const spot = findFreeSpot(this.world, target, p.ms.height);
    b.dead = true; p.blink = null; p.blinkCd = BLINK.cooldown;
    if (!spot) { p.blinks++; if (p.isLocal) this.hud.notice('No room to blink there'); return; }   // that one doesn't count
    const from = [...p.ms.pos];
    p.ms.pos[0] = spot[0]; p.ms.pos[1] = spot[1]; p.ms.pos[2] = spot[2];
    p.prevPos = [...p.ms.pos];
    p.ms.vel[1] = Math.max(p.ms.vel[1], 1.5);
    p.ms.onGround = false;
    this.effects.ring([from[0], from[1] + 1, from[2]], this.fxColor(p));
    this.effects.ring([spot[0], spot[1] + 1, spot[2]], this.fxColor(p), !p.isLocal);
    sfx.blink(p.isLocal ? null : spot);
    if (this.net) this.net.send('blink', { id: p.id, a: from.map(r2), b: spot.map(r2) });
  }

  spawnProjectile(pr) {
    pr.mesh = throwProp(pr.kind, pr.color);
    pr.mesh.position.set(...pr.pos); probeAt(pr.mesh.L, ...pr.pos);
    this.scene.add(pr.mesh);
    pr.age = 0; pr.dead = false; pr.stuck = false; pr.normal = null; pr.bounces = 0;
    this.projectiles.push(pr);
    return pr;
  }

  _stepProjectile(pr, dt) {
    pr.age += dt;
    if (pr.kind !== 'blink') {
      pr.fuse -= dt; if (pr.kind === 'smoke' && pr.auth && pr.age > 0.5 && Math.hypot(...pr.vel) < 1.3) pr.fuse = 0;   // a smoke opens where it comes to rest
      if (pr.fuse <= 0) {
        if (pr.auth && pr.kind !== 'nade') { this.util.pop(pr.kind, pr.pos, pr.owner); if (this.net) this.net.send('boom', { id: pr.id, o: pr.owner, p: pr.pos.map(r2), k: THROW[pr.kind].wire }); }
        else if (pr.auth) { this.explode(pr.pos, pr.owner, 'grenade', pr.id); if (this.net) this.net.send('boom', { id: pr.id, o: pr.owner, p: pr.pos.map(r2) }); }
        pr.dead = true;
        return;
      }
    } else {
      pr.fuse -= dt;
      if (pr.fuse <= 0) {
        pr.dead = true;
        const owner = this.players.get(pr.owner);
        if (owner && owner.blink === pr) { owner.blink = null; owner.blinkCd = BLINK.cooldown * 0.5; }
        return;
      }
    }
    if (pr.stuck) return;
    pr.vel[1] -= (pr.kind === 'blink' ? BLINK.gravity : GRENADE.gravity) * dt;
    const h = 0.1;
    const mn = [pr.pos[0] - h, pr.pos[1] - h, pr.pos[2] - h], mx = [pr.pos[0] + h, pr.pos[1] + h, pr.pos[2] + h];
    for (const axis of [0, 1, 2]) {
      const r = this.world.sweepAxis(mn, mx, axis, pr.vel[axis] * dt);
      if (r.hit) {
        if (pr.kind === 'blink') {
          pr.stuck = true; pr.normal = [0, 0, 0]; pr.normal[axis] = pr.vel[axis] > 0 ? -1 : 1;
          pr.vel = [0, 0, 0];
          break;
        }
        const sp = Math.abs(pr.vel[axis]);
        pr.vel[axis] *= -GRENADE.restitution;
        if (axis === 1) { pr.vel[0] *= 0.75; pr.vel[2] *= 0.75; }
        if (sp > 2.5) sfx.bounce(pr.pos);
      }
    }
    pr.pos = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
    if (pr.pos[1] < -20) pr.dead = true;
  }

  explode(pos, ownerId, weapon = 'grenade', id = null) {
    this.killcam.boom(pos, ownerId, id);
    if (!this.kcDriving) this.effects.explosion(pos);      // a replay shows its own
    sfx.boom(pos);
    this.brk.blast(pos, GRENADE.radius, 260, ownerId); if (this.plant) this.plant.bodies.blast(pos, GRENADE.radius, 9);
    if (this.local.alive) {
      const lp = this.local.ms.pos;
      const d = Math.hypot(lp[0] - pos[0], lp[1] + 1 - pos[1], lp[2] - pos[2]);
      this.view.shake = Math.min(1, this.view.shake + Math.max(0, 1 - d / 25) * 0.8);
    }
    for (const p of this.players.values()) {
      if (!p.alive || !this.ownsDamage(p)) continue;
      const pp = p.ms.pos;
      const c = [pp[0], pp[1] + 0.9, pp[2]];
      const d = Math.hypot(c[0] - pos[0], c[1] - pos[1], c[2] - pos[2]);
      if (d > GRENADE.radius) continue;
      const src = [pos[0], pos[1] + 0.2, pos[2]];
      const visible = [pp[1] + 0.3, pp[1] + 0.9, pp[1] + 1.6].some(y => this.world.lineOfSight(src, [pp[0], y, pp[2]]));
      if (!visible && d > 3) continue;
      const k = 1 - d / GRENADE.radius;
      let dmg = GRENADE.maxDamage * (GRENADE.minFrac + (1 - GRENADE.minFrac) * k) * (visible ? 1 : 0.55);
      if (p.id === ownerId) dmg *= GRENADE.selfDamageMul;
      // no push for anybody the blast can't hurt: teammates, fresh spawns, the AFK box
      const by = this.players.get(ownerId);
      if (p.afk || (p.id !== ownerId && (this.time < p.protectUntil || (by && !this.isEnemy(by, p))))) continue;
      // knockback (nade jumps!)
      const dir = [c[0] - pos[0], c[1] - pos[1] + 0.6, c[2] - pos[2]];
      const dl = Math.hypot(...dir) || 1;
      const push = 14 * k;
      p.ms.vel[0] += dir[0] / dl * push; p.ms.vel[1] += dir[1] / dl * push; p.ms.vel[2] += dir[2] / dl * push;
      p.ms.onGround = false;
      this.damage(p, Math.round(dmg), ownerId, weapon === 'barrel' ? 'grenade' : weapon, false, pos);
    }
  }

  // ---------------------------------------------------------------- match flow (host)
  _endRound(force = null) {
    if (this.match.phase === 'end') return;
    this.match.winner = null; this.match.winnerTeam = null;
    const fw = force || this.ctl('winner');
    if (fw) {
      this.match.winner = fw.winner || null; this.match.winnerTeam = fw.winnerTeam || null;
      if (fw.winner) { const w = this.players.get(fw.winner); if (w) w.wins++; }
      if (fw.winnerTeam) for (const p of this.players.values()) if (p.team === fw.winnerTeam) p.wins++;
    } else if (this.teams) {
      const t = this.teamScore.A > this.teamScore.B ? 'A' : this.teamScore.B > this.teamScore.A ? 'B' : null;
      this.match.winnerTeam = t;
      if (t) for (const p of this.players.values()) if (p.team === t) p.wins++;
    } else {
      const ranked = [...this.players.values()].sort((a, b) => b.kills - a.kills || b.score - a.score);
      const w = ranked[0];
      if (w) { w.wins++; this.match.winner = w.id; }
    }
    this.match.phase = 'end'; this.match.t = this.vote.breakTime;
    this._onPhase('end');
    this._sendMatch();
  }

  _startWarmup() {
    const nx = this.vote.active && this.vote.next;
    if (nx && nx !== this.mapId) { this.applyMatchSettings(nx, this.mode, true, this.rules, this.match.round + 1); return; }
    this.match.phase = 'warmup'; this.match.t = MATCH.warmup; this.match.round++;
    this.match.winner = null;
    this._onPhase('warmup');
    this._sendMatch();
  }

  _onPhase(ph) {
    this.ctl('onPhase', ph);
    if (ph === 'warmup') {
      this.endSummary = null; this.endAwards = null;
      for (const p of this.players.values()) { p.kills = 0; p.deaths = 0; p.score = 0; p.streak = 0; p.best = 0; p.caps = 0; p.mHs = 0; p.mKnife = 0; p.mNade = 0; p.mInf = 0; p.mObj = 0; p.mClutch = 0; }
      this.teamScore = { A: 0, B: 0 };
      if (this.plant) this.plant.resetMatch();
      if (this.flags) for (const t of ['A', 'B']) { const f = this.flags[t]; f.state = 'home'; f.carrier = null; f.pos = [...this.map.flags[t]]; f.dropT = 0; }
      this._lineUp();
      for (const pr of this.projectiles) pr.dead = true;
      this.effects.clearHoles(); this.util.clear();
      this.hud.scoreboard(false, []);
    }
    if (ph === 'play' && (this.plant || (this.modeCtl && this.modeCtl.ownsRounds))) { /* rounds announce themselves */ }
    else if (ph === 'play') {
      sfx.go();
      const M = MODES[this.mode], L = this.match.killLimit;
      const goal = L ? `first to ${L} ${this.teams ? M.limitLabel : 'kills'}` : (this.match.roundTime ? 'most points at the buzzer' : 'no limits, endless');
      this.hud.announce('FIGHT!', this.teams ? `${TEAMS[this.local.team || 'A'].name} · ${goal}` : goal.charAt(0).toUpperCase() + goal.slice(1));
    }
    if (ph === 'play' || (ph === 'warmup' && !profile.session)) { profile.startMatch(this.mode); this._lastLevel = profile.level; }
    if (ph !== 'end') this._setEndUp(false);
    if (ph === 'end') {
      this.vote.clear(); this.setPanel(null); this.endT = this.time;
      this._finishProfileMatch();
      this.endAwards = computeAwards(this);
      const lk = this.killcam.lastKill;
      if (lk && this.settings.killcam !== false && this.time - lk.t < 15) this.killcam.start(lk, true);
      const ea = this.modeCtl && this.modeCtl.endAnnounce && this.modeCtl.endAnnounce();
      const wt = this.match.winnerTeam, won = this.teams ? wt === this.local.team : this.match.winner === this.selfId;
      if (won) sfx.win(); else if (this.teams && !wt) sfx.go(); else sfx.lose();
      if (ea) this.hud.announce(ea[0], ea[1]);
      else if (this.teams) {
        const t = this.match.winnerTeam;
        this.hud.announce(t ? (t === this.local.team ? 'YOUR TEAM WINS!' : `${TEAMS[t].name} WINS`) : 'DRAW', `Round ${this.match.round}`);
      } else {
        const w = this.players.get(this.match.winner);
        this.hud.announce(w ? (w.isLocal ? 'YOU WIN THE ROUND!' : `${w.name} WINS`) : 'ROUND OVER', `Round ${this.match.round}`);
      }
    }
  }

  _hostMatch(dt) {
    if (this.match.phase === 'end') this.vote.hostTick();
    if (this.plant) { this.plant.hostUpdate(dt); if (this.net && this.time - this.lastMatchSend > 1) this._sendMatch(); return; }
    if (this.modeCtl && this.modeCtl.hostMatch) { this.modeCtl.hostMatch(dt); if (this.net && this.time - this.lastMatchSend > 1) this._sendMatch(); return; }
    const m = this.match;
    const endless = m.phase === 'play' && !m.roundTime;
    if (!endless) m.t -= dt;
    if (m.phase === 'warmup' && m.t <= 0) { m.phase = 'play'; m.t = m.roundTime; this._onPhase('play'); this._sendMatch(); }
    else if (m.phase === 'play' && !endless && m.t <= 0) this._endRound();
    else if (m.phase === 'end' && m.t <= 0) this._startWarmup();
    if (this.mode === 'ctf') this._hostFlags(dt);
    this.ctl('hostUpdate', dt);
    if (this.net && this.time - this.lastMatchSend > 1) this._sendMatch();
  }

  _sendMatch() {
    if (!this.net) return;
    this.lastMatchSend = this.time;
    this.net.send('match', { ph: this.match.phase, t: r2(this.match.t), r: this.match.round, w: this.match.winner, wt: this.match.winnerTeam, kl: this.match.killLimit, rt: this.match.roundTime, rs: this.rules.respawn, bc: this.botCount, df: this.difficulty, mp: this.mapId, mo: this.mode, ts: this.teamScore, ...this.vote.pack() });
  }

  // ---------------------------------------------------------------- AFK box + kick
  setAfk(id, on) {
    const p = this.players.get(id);
    if (!p || p.afk === on) return;
    p.afk = on;
    if (p.ms) {                           // owner teleports into / out of the box
      if (!on && this.plant && this.plant.underWay) { p.alive = false; p.respawnAt = Infinity; if (p.isLocal) { this.plant.joinedLate = true; this.deathCam = null; } }   // one life a round: back in with the next one
      else this.spawn(p);
    }
    if (on && p.blink) { p.blink.dead = true; p.blink = null; }
    if (p.isLocal) {
      if (on) this.hud.announce('AFK BOX', this.hud.touch ? 'Tap Rejoin to come back' : `Press ${this.hud.key('back2')} to rejoin the match`);
      else this.hud.announce('BACK IN!', 'Welcome back');
    } else this.hud.feedText(`${p.name} ${on ? 'moved to the AFK box' : 'is back in the match'}`, on ? '#aaa' : p.color);
  }

  requestAfk(id, on) {
    if (this.net) this.net.send('afk', { id, on: on ? 1 : 0 });
    this.setAfk(id, on);
  }

  kickPlayer(id) {
    if (!this.net || !this.isHost || id === this.selfId) return;
    const p = this.players.get(id);
    this.kicked.add(id);
    this.net.send('kick', { id });
    if (p) this.hud.feedText(`${p.name} was removed by the host`, '#ff6b6b');
    for (const q of [...this.players.values()]) if (q.id === id || (q.isBot && q.owner === id)) this.removePlayer(q.id);
  }

  playerList() {
    return [...this.players.values()].filter(p => !p.isBot).map(p => ({
      id: p.id, name: p.name, color: this.displayColor(p), me: p.isLocal, host: p.id === this.hostId, pf: p.pf, afk: p.afk, ping: p.ping, team: p.team, relay: !p.isLocal && !!this.net && this.net.isRelayed(p.id),
    }));
  }

  // ---------------------------------------------------------------- networking
  // who I am; with full, also what my weapons look like (on joining, when it changes and every 15 s)
  _hello(full) { const L = this.local, d = { n: L.name, c: L.color, sk: L.skin, pf: L.pf }; if (full) d.k = packKit(this.finish, this.melee_, L.att); return d; }
  _setupNet() {
    const net = this.net;
    this.roomCode = this.opts.roomCode;
    const hello = (to) => net.send('hello', this._hello(true), to);
    hello();
    net.onJoin((id) => { hello(id); if (this.isHost) { this._announceHost(id); this._sendSync(id); } });
    net.onLeave((id) => {
      const p = this.players.get(id);
      if (p) this.hud.feedText(`${p.name} left`, '#aaa');
      for (const q of [...this.players.values()]) if (q.id === id || (q.isBot && q.owner === id)) this.removePlayer(q.id);
      this.hostClaims.delete(id);
      if (id === this.hostId) this._hostLost();
      if (this.isHost && this.teams) this._balanceTeams();
    });
    net.on('hello', (d, from) => {
      if (this.kicked.has(from)) return; d.n = okName(d.n); d.c = okColor(d.c);
      let p = this.players.get(from);
      if (!p) { p = this.addPlayer(from, { name: d.n, color: d.c, owner: from, skin: d.sk || 'default' }); this.hud.feedText(`${d.n} joined`, d.c); if (this.isHost && this.teams) this._balanceTeams(); if (this.isHost && this.brk.list.length) net.send('brkall', this.brk.snapshot(), from); }
      else if (p.name !== d.n || p.color !== d.c) { p.name = d.n; p.color = d.c; p.avatar.setName(d.n, this.displayColor(p)); }
      if (d.sk && p.skin !== d.sk) { p.skin = d.sk; if (p.avatar) this._newAvatar(p); }
      if (d.k) { const s = JSON.stringify(d.k); if (s !== p.kitS) { p.kitS = s; p.kit = readKit(d.k); if (p.avatar) p.avatar.setKit(this.kitOf(p)); if (!this.plant) this._buildLater(p.kit); } }
      p.pf = d.pf === 'm' ? 'm' : d.pf === 'p' ? 'p' : null;
      p.lastSeen = now();
    });
    net.on('st', (d, from) => {
      if (this.kicked.has(from)) return;
      let p = this.players.get(from);
      if (!p) p = this.addPlayer(from, { name: '...', color: '#ccc', owner: from });
      this._pushSnap(p, d);
    });
    net.on('bs', (d, from) => {
      for (const b of d) {
        const p = this.players.get(b.id);
        if (p && p.owner === from && !p.ms) this._pushSnap(p, b);
      }
    });
    net.on('roster', (d, from) => {
      if (from !== this.hostId) return; d = plain(d);
      const ids = new Set();
      for (const [id, name, color, team, skin] of d.bots) {
        ids.add(id);
        if (!this.players.has(id)) this.addPlayer(id, { name: okName(name), color: okColor(color), isBot: true, owner: from, team: team || null, skin: skin || 'default' });
      }
      for (const p of [...this.players.values()]) if (p.isBot && p.owner === from && !ids.has(p.id)) this.removePlayer(p.id);
      for (const [id, s] of Object.entries(d.s || {})) {
        const p = this.players.get(id);
        if (!p) continue;
        [p.kills, p.deaths, p.score, p.streak, p.best, p.wins] = s;
        if (!p.isLocal) p.afk = !!s[6];
        if (s[7] && this.teams) this.setTeam(p, s[7]);
        if (this.modeCtl && this.modeCtl.onRoster && s[10]) this.modeCtl.onRoster(p, s[10]);
        if (this.modeCtl instanceof GunGame && s[8] !== undefined && (s[8] !== (p.gg || 0))) { p.gg = s[8]; p.ggK = s[9] || 0; this.modeCtl.onSpawn(p); }
      }
    });
    net.on('match', (d, from) => {
      if (from !== this.hostId) return; d = plain(d);
      if ((d.mp && d.mp !== this.mapId) || (d.mo && d.mo !== this.mode)) this.applyMatchSettings(d.mp || this.mapId, d.mo || this.mode);
      const prev = this.match.phase;
      this.match.t = d.t; this.match.round = d.r; this.match.winner = d.w; this.match.winnerTeam = d.wt || null; this.match.killLimit = d.kl;
      if (d.rt !== undefined) { this.match.roundTime = d.rt; this.rules.time = d.rt; this.rules.limit = d.kl; }
      if (d.rs) this.rules.respawn = d.rs;
      if (d.ts) this.teamScore = d.ts;
      this.botCount = d.bc; this.difficulty = d.df;
      if (d.ph !== prev) {
        if (d.ph === 'end' && d.w) { const w = this.players.get(d.w); if (w) w.wins++; }
        if (d.ph === 'end' && d.wt) for (const p of this.players.values()) if (p.team === d.wt) p.wins++;
        this.match.phase = d.ph; this._onPhase(d.ph);
      }
      this.vote.unpack(d);
    });
    net.on('hit', (d) => {
      const t = this.players.get(d.t);
      if (t && this.ownsDamage(t)) this.damage(t, d.d, d.a, d.w, !!d.h, d.p);
    });
    net.on('death', (d) => this.onDeath(d));
    net.on('spawn', (d) => {
      const p = this.players.get(d.id);
      if (!p || p.ms) return;
      p.alive = true; p.snaps.length = 0; p.rpos = [...d.p];
      // their spawn protection, as seen from here: a hit sent now still has to travel back, so it ends one ping sooner
      const o = this.players.get(p.owner);
      p.protectUntil = this.plant ? 0 : this.time + PLAYER.spawnProtect - ((o && o.ping) || 0) / 1000;
    });
    net.on('shot', (d) => {
      const p = this.players.get(d.id);
      if (!p || p.ms) return;
      p.protectUntil = 0;   // shooting ends spawn protection
      const W = WEAPONS[d.w] || WEAPONS.rifle;
      if (p.avatar && p.avatar.root.visible) d.o = p.avatar.muzzleWorld().toArray();
      if (!d.s) this.effects.muzzleFlash(d.o, W.heavy || d.es ? 0.8 : 0.5);
      if (p.avatar) p.avatar.shoot();
      const ends = [d.e, ...(d.es || [])];
      this.killcam.shot(d.id, d.o, ends, d.w, !!d.s);
      ends.forEach((e, i) => {
        if ((!d.es || i % 2 === 0) && !d.s) this.effects.tracer(d.o, e, d.es ? 0.6 : 1);
        const dx = e[0] - d.o[0], dy = e[1] - d.o[1], dz = e[2] - d.o[2], dl = Math.hypot(dx, dy, dz) || 1;
        const dir = [dx / dl, dy / dl, dz / dl], bd = this.plant ? this.plant.bodies.ray(d.o, dir, dl + 0.3) : null; if (bd && Math.abs(bd.t - dl) < 0.6) { this.effects.burst(e, 6, '#e2323f', 2.4, 0.4, null, 8, 0.06); this.plant.bodies.shot(bd, dir, d.es ? 0.4 : 1); }
        const h = this.world.raycast(d.o[0], d.o[1], d.o[2], dir[0], dir[1], dir[2], dl + 0.2);
        if (h && PENETRABLE.has(h.box.mat) && h.t < dl - 0.25) {
          const q = [d.o[0] + dx / dl * h.t, d.o[1] + dy / dl * h.t, d.o[2] + dz / dl * h.t];
          this.effects.impact(q, h.normal, h.box.mat, 0.6); if (!h.box.brk) this.effects.hole(q, h.normal, 0.8);
        }
        if (h && h.box.tag !== 'invisible' && Math.abs(h.t - dl) < 0.25) {
          this.effects.impact(e, h.normal, h.box.mat, d.es ? 0.5 : 1);
          if (h.box.tag !== 'angled' && !h.box.brk) this.effects.hole(e, h.normal, d.w === 'sniper' || W.heavy ? 1.5 : d.es ? 0.6 : 1);
        }
      });
      sfx.shot(d.w, d.o, !!d.s); this._whiz(d.o, d.e);
    });
    net.on('nade', (d) => {
      if (this.plant && this.isHost) { const o = this.players.get(d.o); if (o && o.inv) { const h = THROW[kindOf(d.k)].has; o.inv[h] = Math.max(0, o.inv[h] - 1); } }
      this.spawnProjectile({ id: d.id, kind: kindOf(d.k), owner: d.o, pos: d.p, vel: d.v, fuse: FUSE[kindOf(d.k)] + 0.6, auth: false });
    });
    net.on('boom', (d) => {
      for (const pr of this.projectiles) if (pr.id === d.id) pr.dead = true;
      if (d.k) this.util.pop(kindOf(d.k), d.p, d.o); else this.explode(d.p, d.o, 'grenade', d.id);
    });
    net.on('blink', (d) => {
      const p = this.players.get(d.id);
      const col = p ? this.fxColor(p) : '#7ff8ff';
      this.effects.ring([d.a[0], d.a[1] + 1, d.a[2]], col);
      this.effects.ring([d.b[0], d.b[1] + 1, d.b[2]], col);
      sfx.blink(d.b);
      if (p && !p.ms) { p.snaps.length = 0; p.rpos = [...d.b]; }
    });
    net.on('afk', (d, from) => {
      if (from !== this.hostId && from !== d.id) return;   // only the host or the player themself
      this.setAfk(d.id, !!d.on);
    });
    net.on('kick', (d, from) => {
      if (from !== this.hostId) return;
      if (d.id === this.selfId) { if (this.onKicked) this.onKicked(); return; }
      this.kicked.add(d.id);
      const p = this.players.get(d.id);
      if (p) this.hud.feedText(`${p.name} was removed by the host`, '#ff6b6b');
      for (const q of [...this.players.values()]) if (q.id === d.id || (q.isBot && q.owner === d.id)) this.removePlayer(q.id);
    });
    net.on('melee', (d) => {
      const p = this.players.get(d.id);
      if (!p || p.ms) return;
      p.protectUntil = 0;
      if (p.avatar) p.avatar.melee();
      this.killcam.swing(p.id); sfx.swing(this.posOf(p), this.meleeIcon(p));
    });
    net.on('flag', (d, from) => {
      if (from !== this.hostId || !this.flags) return;
      const f = this.flags[d.t]; if (!f) return;
      f.state = d.s; f.carrier = d.c || null; if (d.p && d.s !== 'carried') f.pos = d.p;
      if (d.ev) this._flagEvent(d.t, d.ev, d.by);
    });
    net.on('ist', (d, from) => { if (from === this.hostId && !this.isHost && this.modeCtl && this.modeCtl.onState) this.modeCtl.onState(d); });
    net.on('brk', (d, from) => { if (from === this.hostId && !this.isHost) this.brk.onNet(d); });
    net.on('brkall', (d, from) => { if (from === this.hostId && !this.isHost) this.brk.onAll(d); });
    net.on('brksw', (d) => { if (this.isHost) this.brk.hostToggle(d.id); });
    net.on('brkhit', (d, from) => { if (this.isHost) this.brk.hostDamage(d.id, Math.min(600, +d.d || 0), d.by && this.players.get(d.by) && this.players.get(d.by).owner === from ? d.by : null); });
    net.on('pl', (d, from) => { if (from === this.hostId && this.plant && !this.isHost) this.plant.onNet(plain(d)); });
    net.on('pinv', (d, from) => { if (from === this.hostId && this.plant && !this.isHost) this.plant.onEcon(plain(d)); });
    net.on('buy', (d, from) => { if (this.isHost && this.plant) { const p = this.players.get(from); if (typeof d.f === 'string') this.plant.hostAccept(p, d.f); else if (d.q) this.plant.hostAsk(p, d.i); else this.plant.hostBuy(p, d.i); } });
    net.on('pgun', (d, from) => { if (from === this.hostId && this.plant && !this.isHost) this.plant.drops.onNet(plain(d)); });
    net.on('ptake', (d, from) => { if (this.isHost && this.plant) this.plant.drops.hostTake(this.players.get(from), d.k, d.m); });
    net.on('pdrop', (d, from) => { if (this.isHost && this.plant) this.plant.hostDrop(from); });
    net.on('pla', (d, from) => { if (this.isHost && this.plant) this.plant.hostAction(from, d.k, d.p); });
    net.on('plp', (d) => { const p = this.players.get(d.id); if (p) sfx.plantStart(this.posOf(p)); });
    net.on('inf', (d, from) => { if (from === this.hostId && this.modeCtl instanceof Infection) this.modeCtl.onNet(d); });
    net.on('restart', (d, from) => { if (from === this.hostId) this.applyMatchSettings(d.mp, d.mo, false, plain(d.ru) || null, +d.k || 0); });
    net.on('vote', (d, from) => { if (this.isHost) this.vote.receive(from, d.m); });
    net.on('host', (d, from) => this._onHostClaim(from, +d.age || 0));
    net.on('handover', (d, from) => { if (from === this.hostId && !this.isHost && typeof d.to === 'string' && d.to !== from) this._handTo(d.to); });
    net.on('sync', (d, from) => { if (this.isHost) { this._announceHost(from); this._sendSync(from); } else if (this.hostId === this.selfId) this._becomeHost(); });
    net.on('ping', (d, from) => net.send('pong', d, from));
    net.on('pong', (d, from) => { const p = this.players.get(from); if (p) p.ping = Math.round((now() - d) * 1000); });
    // everyone starts as the host of their own game; when two hosts meet, the one that has been
    // hosting longest keeps the room and the other joins it (see _onHostClaim)
    this.hostClaims = new Map(); this.hostFailed = new Set();
    this._becomeHost(true);
  }

  // ---------------------------------------------------------------- host election
  // Rule: the host that has been hosting longest wins (ties: lower id). Hosts announce their age
  // every second; ages are relative, so clocks on different machines never need to agree. A newly
  // joined player therefore never takes over an existing room, and two rooms that formed while the
  // signalling networks were slow merge into one as soon as their players can see each other.
  _beats(a, startA, b, startB) { return startA < startB - 0.25 || (Math.abs(startA - startB) <= 0.25 && a < b); }
  _announceHost(to) { if (this.net && this.isHost) this.net.send('host', { age: r2(now() - this.hostSince) }, to); this.lastHostSend = now(); }
  _onHostClaim(from, age) {
    const start = now() - age;
    this.hostClaims.set(from, start); this.hostFailed.delete(from);
    if (from === this.hostId) { this.hostHeard = now(); return; }
    if (this.isHost) {
      if (this._beats(from, start, this.selfId, this.hostSince)) this._follow(from);
      else this._announceHost(from);                              // tell them to join us instead
    } else {
      const cur = this.hostClaims.get(this.hostId);
      if (cur === undefined || this._beats(from, start, this.hostId, cur)) this._follow(from);
    }
  }
  _follow(id) {
    if (id === this.hostId) return;
    const wasHost = this.isHost;
    this.hostId = id; this.hostHeard = now();
    for (const p of [...this.players.values()]) if (p.isBot && p.owner !== id) this.removePlayer(p.id);
    const h = this.players.get(id);
    if (wasHost) this.hud.feedText(`Joined ${h ? h.name : 'the host'}'s game in room ${this.roomCode}`, '#ffd60a');
    this.net.send('sync', {}, id);                                 // host replies with match, roster and state
  }
  _becomeHost(initial = false) {
    const was = this.isHost && !initial;
    this.hostId = this.selfId; this.hostSince = now();
    this.botCount = this.botCount ?? this.opts.bots;
    for (const p of [...this.players.values()]) if (p.isBot && p.owner !== this.selfId) this.removePlayer(p.id);
    this._ensureBots();
    if (!initial && !was) { this.hud.feedText('You are now the host', '#ffd60a'); this._sendMatch(); this._sendRoster(true); }
    this._announceHost();
  }
  // Someone else should run the match: a phone freezes its browser the moment you switch apps, and a PC makes
  // the steadier host. Everything is sent once more, then the others are told who takes over.
  handOver(to = null) {
    if (!this.net || !this.isHost) return false;
    if (!to) to = this._hostOrder(this.net.peerIds().filter(id => this.players.has(id) && !this.kicked.has(id)))[0];
    if (!to) return false;
    this._sendSync();
    this.net.send('handover', { to });
    this._handTo(to);
    return true;
  }
  _handTo(to) {
    if (to === this.selfId) { this._becomeHost(); return; }
    this.hostId = to; this.hostHeard = now();
    for (const p of [...this.players.values()]) if (p.isBot && p.owner !== to) this.removePlayer(p.id);
  }
  // PCs first, then phones; lowest id breaks ties so everyone picks the same one
  _hostOrder(ids) { const m = (id) => { const p = this.players.get(id); return p && p.pf === 'm' ? 1 : 0; }; return [...ids].sort((a, b) => m(a) - m(b) || (a < b ? -1 : 1)); }
  // this device was asleep: whoever took over meanwhile keeps the match
  wokeUp() { if (!this.net) return; this.hostHeard = now(); if (this.isHost && this.net.peerIds().length) this.hostSince = now(); }
  // the host left or went silent: the lowest id among those still here takes over
  _hostLost() {
    if (!this.net) return;
    const lost = this.hostId;
    if (lost !== this.selfId) this.hostFailed.add(lost);
    const ids = this._hostOrder([this.selfId, ...this.net.peerIds()].filter(id => id !== lost && !this.hostFailed.has(id)));
    const pick = ids[0] || this.selfId;
    if (pick === this.selfId) this._becomeHost();
    else {
      this.hostId = pick; this.hostHeard = now();
      for (const p of [...this.players.values()]) if (p.isBot && p.owner !== pick) this.removePlayer(p.id);
      this.net.send('sync', {}, pick);
    }
  }
  _sendSync(to) {
    this._sendMatch(); this._sendRoster(true);
    if (this.plant) { this.plant._send(); this.plant._sendEcon(); this.plant.drops.send(); }
    if (this.brk.list.length) this.net.send('brkall', this.brk.snapshot(), to);
    if (this.modeCtl && this.modeCtl._send) this.modeCtl._send(null, null, to);
  }
  // shown in the pause menu
  netStatus() {
    if (!this.net) return null;
    const peers = this.net.peerIds().length, h = this.players.get(this.hostId);
    const info = this.net.info();
    return { peers, host: this.isHost, hostName: this.isHost ? 'you' : (h ? h.name : '…'), ...info };
  }

  _sendRoster(force) {
    if (!this.net) return;
    this.lastRosterSend = this.time;
    const s = {};
    const mx = this.modeCtl && this.modeCtl.rosterExtra;
    for (const p of this.players.values()) s[p.id] = [p.kills, p.deaths, p.score, p.streak, p.best, p.wins, p.afk ? 1 : 0, p.team || 0, p.gg || 0, p.ggK || 0, mx ? this.modeCtl.rosterExtra(p) : 0];
    this.net.send('roster', { bots: this.bots.map(b => [b.p.id, b.p.name, b.p.color, b.p.team || 0, b.p.skin]), s });
  }

  _stateOf(p) {
    const m = p.ms;
    return { id: p.id, p: m.pos.map(r2), v: m.vel.map(r2), y: r2(p.yaw), pi: r2(p.pitch), c: m.crouching ? 1 : 0, g: m.onGround ? 1 : 0, s: m.sliding ? 1 : 0, a: p.alive ? 1 : 0, w: p.weapon, hp: Math.round(p.hp), ar: Math.round(p.armour || 0), q: this.plant && this.plant.silenced(p, p.weapon) ? 1 : undefined };
  }

  _pushSnap(p, d) {
    p.lastSeen = now();
    p.snaps.push({ t: now(), p: d.p, y: d.y, pi: d.pi, c: d.c, g: d.g, v: d.v, s: d.s });
    if (p.snaps.length > 30) p.snaps.shift();
    if (d.a && !p.alive) p.alive = true;
    if (!d.a && p.alive) p.alive = false;
    p.weapon = d.w; p.hp = d.hp; p.rArmour = d.ar || 0; if (this.plant) this.plant.setSilencer(p, d.w, !!d.q);
  }

  _interpRemote(p) {
    const rt = now() - 0.1;
    const s = p.snaps;
    if (!s.length) return;
    let a = s[0], b = s[s.length - 1];
    for (let i = s.length - 1; i >= 0; i--) if (s[i].t <= rt) { a = s[i]; b = s[i + 1] || s[i]; break; }
    let k = b.t > a.t ? (rt - a.t) / (b.t - a.t) : 1;
    let lerpPos;
    if (rt > b.t) { // extrapolate briefly
      const ex = Math.min(0.1, rt - b.t);
      lerpPos = [b.p[0] + b.v[0] * ex, b.p[1] + b.v[1] * ex, b.p[2] + b.v[2] * ex];
    } else {
      k = Math.max(0, Math.min(1, k));
      lerpPos = [0, 1, 2].map(i => a.p[i] + (b.p[i] - a.p[i]) * k);
    }
    // teleport if far (respawn / blink)
    p.rpos = lerpPos;
    let dy = b.y - a.y; if (dy > Math.PI) dy -= Math.PI * 2; if (dy < -Math.PI) dy += Math.PI * 2;
    p.yaw = a.y + dy * Math.max(0, Math.min(1, k));
    p.pitch = a.pi + (b.pi - a.pi) * Math.max(0, Math.min(1, k));
    p.rc = !!b.c; p.rg = !!b.g; p.rs = !!b.s; p.rvel = b.v;
  }

  // ---------------------------------------------------------------- main update
  update(dtRaw) {
    const dt = Math.min(dtRaw, 0.1);
    this.time += dt;
    const inp = this.input;
    const L = this.local;
    const sens = (this.settings.sens || 1) * 0.0022 * (this.view.ads > 0.5 ? this.W(L).adsFov * 0.85 : 1);
    const inputActive = !this.paused && (document.pointerLockElement != null || this.cursorFree || this.touchOn) || this.forceInput;
    const replay = !!(this.killcam.active && this.killcam.active.final);   // everybody watches this one, also those still alive
    if (inputActive && L.alive && !replay) {
      this.view.yaw -= inp.dx * sens;
      this.view.pitch -= inp.dy * sens * (this.settings.invert ? -1 : 1);
      this.view.pitch = Math.max(-1.55, Math.min(1.55, this.view.pitch));
    }
    const mdx = inp.dx, mdy = inp.dy;
    inp.dx = 0; inp.dy = 0;
    const keys = inputActive ? inp.keys : new Set();
    const pressed = inputActive ? inp.pressed : new Set();

    // aim includes recoil
    const aimPitch = this.view.pitch + this.view.recoil;
    const aimYaw = this.view.yaw + this.view.recoilYaw;
    L.yaw = this.view.yaw; L.pitch = aimPitch;

    // --- panels (B): loadout picker, or the buy menu in plant mode
    if (pressed.has('KeyB') && !this.endUp) {
      const want = this.plant ? (this.plant.ph === 'buy' && L.team ? 'buy' : null) : 'loadout';
      this.setPanel(this.panelOpen ? null : want);
      if (this.plant && !want) this.hud.notice('You can only buy during buy time');
    }
    if (this.panelOpen === 'buy' && (!this.plant || this.plant.ph !== 'buy')) this.setPanel(null);
    if (this.panelOpen) {
      for (let i = 1; i <= 8; i++) if (pressed.has('Digit' + i)) { this._panelPick(i - 1); pressed.delete('Digit' + i); }

    }
    if (pressed.has('KeyX') && this.plant && L.alive) this.plant.drop(L);
    // --- plant / defuse hold (locks movement and shooting while held)
    const holding = this.plant && L.alive ? this.plant.updateLocal(dt, keys) : false;
    const frozen = this.frozenFor(this.local);

    // --- local actions
    const canAct = L.alive && !L.afk && this.match.phase !== 'end' && !holding && !replay;
    // tap to aim: dying, taking out a blade or opening a panel lowers the gun, so it never comes back up by itself
    if (this.settings.aimMode === 'tap' && inp.mouseR && (!inputActive || !L.alive || WEAPONS[L.weapon].melee)) inp.mouseR = false;
    const adsHeld = inputActive && inp.mouseR && L.alive && this.time >= L.reloadUntil && !L.twist && !WEAPONS[L.weapon].melee;
    if (adsHeld && !this._adsWas) sfx.aim();
    this._adsWas = adsHeld;
    const adsRate = (WEAPONS[L.weapon].scope ? 11 : 14) * (this.W(L).adsK || 1);
    this.view.ads += ((adsHeld ? 1 : 0) - this.view.ads) * Math.min(1, dt * adsRate);
    if (Math.abs(this.view.ads - (adsHeld ? 1 : 0)) < 0.01) this.view.ads = adsHeld ? 1 : 0;
    if (canAct) {
      const own = this.ownedWeapons(L), lo = this.loadoutOf(L);
      if (pressed.has('Digit1') && lo.primary) this.switchWeapon(L, lo.primary);
      if (pressed.has('Digit2')) this.switchWeapon(L, lo.secondary);
      if (pressed.has('Digit3')) this.switchWeapon(L, 'knife');
      if (pressed.has('wheel')) { const i = Math.max(0, own.indexOf(L.weapon)); this.switchWeapon(L, own[(i + (this.input.wheelDir < 0 ? own.length - 1 : 1)) % own.length]); }
      if (pressed.has('KeyV') && L.weapon !== 'knife') { if (this.melee(L, aimYaw, aimPitch)) this.vm.quickKnife(); }
      if (pressed.has('KeyR')) this.reload(L);
      if (pressed.has('KeyT') && this.plant) this.plant.toggleSilencer(L);
      if (pressed.has('KeyF') && !(this.plant && this.plant.actionAvailable(L)) && !this.brk.useSwitch(L) && !(this.plant && this.plant.drops.take(L)) && this.time >= L.reloadUntil) { if (this.vm.inspect()) sfx.inspect(L.weapon === 'knife' ? this.meleeIcon(L) : null); }
      if (pressed.has('KeyG')) this.throwGrenade(L, aimYaw, aimPitch);
      if (pressed.has('Digit4')) this.throwGrenade(L, aimYaw, aimPitch, 'smoke');
      if (pressed.has('Digit5')) this.throwGrenade(L, aimYaw, aimPitch, 'flash');
      if (pressed.has('KeyQ') || pressed.has('KeyE')) this.blinkAction(L, aimYaw, aimPitch);
      const W = this.W(L);
      if (this.heldFire(L)) inp.clickL = false;   // a click during the countdown must not go off at GO
      const wantFire = (inputActive && (W.auto ? inp.mouseL : inp.clickL)) || (W.burst && L.burstN > 0);
      if (W.melee) {
        if (inputActive && inp.mouseL && this.match.phase !== 'end' && this.melee(L, aimYaw, aimPitch)) this.vm.slash();
        inp.clickL = false;
      } else if (this.vm.busy) {
        inp.clickL = false;
      } else if (wantFire && this.match.phase !== 'end') {
        if (this.canShoot(L)) {
          const muzzle = this._vmMuzzleWorld();
          if (this.time - (L.lastShotT ?? -9) > (W.sprayReset || 0.3)) L.spray = 0;
          this.fire(L, aimYaw, aimPitch, this.adsAccuracy(L, this.view.ads), muzzle);
          if ((!W.auto || Math.random() < 0.35) && !W.suppressed) this.effects.muzzleSmoke(muzzle, this.forward(aimYaw, aimPitch), !!(W.heavy || W.pellets || W.scope));
          L.lastShotT = this.time;
          this.vm.fire(L.weapon, W);
          const [kp, ky] = this.recoilKick(W, L.spray || 0);
          const rk = 1 - this.view.ads * 0.25;
          this.view.recoil += kp * rk;
          this.view.recoilYaw += ky * rk;
          L.spray = (L.spray || 0) + 1;
          if (W.bolt && L.mag[L.weapon] > 0) { this.vm.bolt(W.interval); sfx.bolt(); }
          if (W.pump && L.mag[L.weapon] > 0) { this.vm.pump(W.interval * 0.9); sfx.pump(); }
          inp.clickL = false;
        } else if (L.mag[L.weapon] <= 0 && inp.clickL) { sfx.dry(); this.reload(L); inp.clickL = false; }
        else if (!W.auto && this.time + 0.12 < L.nextShot) inp.clickL = false; // too early: drop buffered click
      } else if (!W.auto) inp.clickL = false;
    } else if (L.alive && !(this.killcam.active && this.killcam.active.final)) inp.clickL = false;   // while dead a click skips the killcam or changes who you watch
    const spraying = inp.mouseL && inputActive && this.W(L).auto && this.time - (L.lastShotT ?? -9) < 0.2;
    if (!spraying) {
      L.bloom = Math.max(0, L.bloom - dt * 0.12);
      const rec = WEAPONS[L.weapon].bolt ? 6 : 7.5;
      this.view.recoil *= Math.exp(-dt * rec);
      this.view.recoilYaw *= Math.exp(-dt * rec);
    } else {
      // while spraying the pattern mostly sticks, so the climb and sway are felt (and can be pulled against)
      this.view.recoil *= Math.exp(-dt * 0.6);
      this.view.recoilYaw *= Math.exp(-dt * 0.6);
    }
    if (this.killcam.active && (this.killcam.active.final ? this.time - this.endT > 1.2 : !L.alive) && (pressed.has('Space') || inp.clickL)) { this.killcam.skip(); inp.clickL = false; }
    if (this.endUp) this.vote.maps.forEach((id, i) => { if (pressed.has('Digit' + (i + 1))) this.vote.cast(id); });
    if (pressed.has('KeyH')) { this.helpShown = !this.helpShown; this.helpUntil = Infinity; }
    if (pressed.has('KeyM')) this.minimap.toggle();
    if (L.afk && (pressed.has('Enter') || pressed.has('NumpadEnter'))) this.requestAfk(L.id, false);
    if (this.net && !L.afk && this.match.phase === 'play' && performance.now() - (this.input.lastInput || performance.now()) > 60000) {
      this.input.lastInput = performance.now();
      this.requestAfk(L.id, true);
      this.hud.feedText('You were idle for 60s and moved to the AFK box', '#ffd60a');
    }
    inp.pressed.clear();

    // --- reload completion & utility timers for simulated players
    for (const p of this.players.values()) {
      if (!this.simulatedHere(p)) continue;
      if (p.reloadUntil && WEAPONS[p.reloadWeapon].shells && p.reloadWeapon === p.weapon) {
        const W = this.W(p), ins = Math.floor((this.time - p.reloadStart - W.reloadStart) / W.reload) + 1;
        const m = Math.min(W.mag, p.reloadBase + Math.max(0, ins));
        if (m > p.mag[p.weapon]) { p.mag[p.weapon] = m; if (p.isLocal) sfx.shell(); }
      }
      if (p.reloadUntil && this.time >= p.reloadUntil) {
        if (p.reloadWeapon === p.weapon) p.mag[p.weapon] = this.W(p).mag;
        p.reloadUntil = 0;
      }
      if (p.blinkCd > 0 && !p.blink) p.blinkCd = Math.max(0, p.blinkCd - dt);
      if (!p.isLocal) p.bloom = Math.max(0, p.bloom - dt * 0.1);
      const mhp = p.maxHp || PLAYER.maxHealth;
      if (p.alive && !this.plant && this.time - p.lastHurt > PLAYER.regenDelay * (this.ctl('regenDelayMul', p) || 1) && p.hp < mhp) p.hp = Math.min(mhp, p.hp + PLAYER.regenRate * (this.ctl('regenMul', p) || 1) * dt);
      if (!p.alive && this.match.phase !== 'end' && (this.time >= p.respawnAt || this.match.phase === 'warmup') && !(p.isLocal && this.killcam.active && this.match.phase === 'play')) this.spawn(p);
    }

    // --- fixed-step simulation
    const mvIn = emptyInput();
    if (L.alive && !frozen && !holding && !replay) {
      mvIn.fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      mvIn.right = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      if (inp.stick && this.touchOn && inputActive) { mvIn.fwd = inp.stick.f; mvIn.right = inp.stick.r; }   // direction only, the speed is the same
      mvIn.jump = keys.has('Space');
      mvIn.crouch = keys.has('ShiftLeft');
      mvIn.yaw = this.view.yaw;
      mvIn.ads = this.view.ads > 0.5;
      mvIn.speedMul = this.speedMulOf(L);
    } else if (L.alive) { mvIn.yaw = this.view.yaw; mvIn.crouch = holding; }
    this.acc += dt;
    let steps = 0;
    while (this.acc >= SIM_DT && steps < 24) {
      this.acc -= SIM_DT; steps++;
      if (L.alive) {
        L.prevPos = [...L.ms.pos];
        stepMovement(L.ms, mvIn, SIM_DT, this.world);
        if (L.ms.events.includes('step') || (L.ms.onGround && L.ms.pos[1] - L.prevPos[1] > 0.08 && L.ms.pos[1] - L.prevPos[1] < 0.6)) {
          const dy = L.ms.pos[1] - L.prevPos[1];
          if (dy > 0.05) this.view.step = Math.max(-0.6, this.view.step - dy);
        }
        this._moveEvents(L);
        if (L.ms.pos[1] < this.map.bounds.minY) this.kill(L, L.id, 'fall', false);
      }
      for (const b of this.bots) if (b.p.alive) {
        b.p.prevPos = [...b.p.ms.pos];
        b.step(SIM_DT);
        this._moveEvents(b.p);
        if (b.p.ms.pos[1] < this.map.bounds.minY) this.kill(b.p, b.p.id, 'fall', false);
      }
      for (const pr of this.projectiles) if (!pr.dead) this._stepProjectile(pr, SIM_DT);
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      if (pr.dead) { this.scene.remove(pr.mesh); pr.mesh.free(); this.projectiles.splice(i, 1); continue; }
      pr.mesh.position.set(...pr.pos);
      if (pr.hideT && pr.age >= pr.hideT) pr.hideT = 0;
      pr.mesh.visible = !pr.hideT && !this.kcDriving;        // live grenades don't belong in a replay
      probeAt(pr.mesh.L, pr.pos[0], pr.pos[1], pr.pos[2], 0.2);
      if (pr.kind !== 'blink') { const sp = Math.hypot(...pr.vel); pr.mesh.rotation.x -= dt * sp * 1.4; pr.mesh.rotation.z += dt * sp * 0.8; const b = pr.fuse < 1.2 && (pr.fuse * 6 % 1) < 0.4 ? 0.45 : 0; pr.mesh.L.flash.set(b, b * 0.3, b * 0.2); }   // tumbles, blinks before it goes off
      if (pr.kind === 'blink') { pr.mesh.rotation.y += dt * 12; pr.mesh.rotation.x = pr.normal && pr.normal[1] === 0 ? Math.PI / 2 : 0; }
      if (pr.kind !== 'blink' && Math.random() < 0.35) this.effects.glow.add(pr.pos, [0, 0.4, 0], THROW[pr.kind].trail, 0.3, pr.age < 0.25 ? 0.03 : 0.07, { grav: 0, drag: 1 });
      if (pr.kind === 'blink' && Math.random() < 0.6) this.effects.trail(pr.pos, pr.color || '#7ff8ff');
    }
    for (const b of this.bots) b.think(this.time);
    if (this.plant) this.plant.update(dt);

    // --- host match logic + network sends
    if (this.isHost) this._hostMatch(dt);
    else this.match.t -= dt;
    if (this.net) {
      // ~20 Hz direct; ~12 Hz when anyone is on the relay (public brokers, be gentle)
      if (this.time - this.lastStateSend > (this.net.anyRelayed() ? 0.08 : 0.05)) {
        this.lastStateSend = this.time;
        this.net.send('st', this._stateOf(L));
        if (this.isHost && this.bots.length) this.net.send('bs', this.bots.map(b => this._stateOf(b.p)));
      }
      if (this.isHost && this.time - this.lastRosterSend > 2) this._sendRoster();
      if (this.isHost && now() - (this.lastHostSend || 0) > 1) {
        this._announceHost();
        // a phone hosting for a PC passes the match on between rounds
        if (this.local.pf === 'm' && this.match.phase === 'warmup') { const pc = this._hostOrder(this.net.peerIds().filter(id => { const p = this.players.get(id); return p && p.pf === 'p' && p.snaps.length > 5 && !this.kicked.has(id); }))[0]; if (pc) this.handOver(pc); }
      }
      if (now() - (this.lastHello || 0) > (this._kitNews ? 0.4 : 3)) { this.lastHello = now(); this.net.send('hello', this._hello(this._kitNews || (this._helloN = (this._helloN || 0) + 1) % 5 === 0)); this._kitNews = false; }
      if (!this.isHost && now() - this.hostHeard > 6) this._hostLost();      // host silent: take over / pick next
      if (!this._lastPing || this.time - this._lastPing > 2) { this._lastPing = this.time; this.net.send('ping', now()); }
    }

    // --- remote interpolation + avatars (the killcam poses them itself while it plays)
    const kcDrive = !!(this.killcam.active && this.killcam.active.wait <= 0);
    for (const p of this.players.values()) {
      if (p.isLocal) continue;
      if (!p.ms) this._interpRemote(p);
      if (kcDrive) continue;
      const pos = this._visPos(p);
      const vel = p.ms ? p.ms.vel : p.rvel;
      const air = p.ms ? !p.ms.onGround : !p.rg, foe = !!this.plant && this.isEnemy(p, L);
      p.avatar.noTag = foe; p.avatar.tagThrough(!!this.plant && !foe);   // Plant & Defuse: a name over the head means a teammate
      p.avatar.update(dt, { pos, yaw: p.yaw, pitch: p.pitch, vel, crouched: this.crouchOf(p), airborne: air, sliding: p.ms ? p.ms.sliding : p.rs, alive: p.alive, weapon: p.weapon, hp: p.hp,
        reload: p.ms && p.alive && this.time < p.reloadUntil ? 1 - (p.reloadUntil - this.time) / (p.reloadDur || 2) : 0, protect: !p.afk && this.time < p.protectUntil, zombie: this.ctl('isZombie', p), ground: this._groundY });
      if (!p.alive && this.plant && this.plant.bodies.covers(p.id)) p.avatar.root.visible = false;   // their body lies there instead
    }

    this.killcam.record();
    this._updateCamera(dt, mdx, mdy);
    if (!L.alive) inp.clickL = false;
    this.effects.update(dt, this.camera.position); this.util.update(this.camera);
    this.brk.update(dt);
    if (this.modeCtl && this.modeCtl.update) this.modeCtl.update(dt);
    for (const r of this.map.padRings) { r.position.y = (r.userData.baseY || 0.3) + (this.time * 0.8 % 1) * 1.2; r.material.opacity = 0.6 * (1 - (this.time * 0.8 % 1)); }
    this._updateFlagMeshes(dt);
    this._updateBlobs();
    this._updateHud(dt, keys);
  }

  _vmMuzzleWorld() {
    const m = this.vm.models[this.vm.current].muzzle;
    this.vm.holder.updateMatrixWorld(true);
    const v = new THREE.Vector3(); m.getWorldPosition(v);
    // vm space -> world: vm camera sits at origin looking -z; map through main camera
    v.applyQuaternion(this.camera.quaternion).add(this.camera.position);
    return [v.x, v.y, v.z];
  }

  // what the player is standing on, for footstep sounds and dust
  _surface(p) {
    const q = p.ms.pos, h = this.world.raycast(q[0], q[1] + 0.3, q[2], 0, -1, 0, 1.2);
    return h ? surfaceOf(h.box.mat) : 'stone';
  }

  _moveEvents(p) {
    const pos = p.isLocal ? null : p.ms.pos;
    for (const e of p.ms.events) {
      if (e === 'jump') sfx.jump(pos);
      else if (e === 'djump') { sfx.djump(pos); this.effects.burst([p.ms.pos[0], p.ms.pos[1] + 0.1, p.ms.pos[2]], 12, '#ffffff', 2, 0.35, null, 2); }
      else if (e === 'land') {
        sfx.land(pos, Math.min(1.5, (p.ms.landSpeed || 5) / 8), this._surface(p)); if (p.isLocal) this.view.land = Math.min(0.25, (p.ms.landSpeed || 0) * 0.018);
        if ((p.ms.landSpeed || 0) > 7) this.effects.dust(p.ms.pos, this.map.env.dust || '#cbbf9f', Math.min(10, Math.round((p.ms.landSpeed || 0) / 2)), 1.8);
      }
      else if (e === 'slide') { sfx.slide(pos); this.effects.dust(p.ms.pos, this.map.env.dust || '#cbbf9f', 5, 2.2, 0.3); }
      else if (e === 'wallrun') { sfx.wallrun(pos); p.stepAcc = 0; }
      else if (e === 'walljump') { sfx.walljump(pos); const n = p.ms.lastWall || [0, 0]; this.effects.dust([p.ms.pos[0] - n[0] * 0.4, p.ms.pos[1] + 0.9, p.ms.pos[2] - n[1] * 0.4], this.map.env.dust || '#cbbf9f', 6, 1.6, 0.3); }
      else if (e === 'pad') { sfx.pad(pos || p.ms.pos); this.effects.ring([p.ms.pos[0], p.ms.pos[1] + 0.3, p.ms.pos[2]], '#7ff8ff', !p.isLocal); }
    }
    // footsteps (+ a trail of dust while sliding fast)
    const sp = Math.hypot(p.ms.vel[0], p.ms.vel[2]);
    if (p.ms.sliding && sp > 6 && Math.random() < 0.18) this.effects.dust(p.ms.pos, this.map.env.dust || '#cbbf9f', 1, 0.8, 0.22);
    if (p.ms.onGround && !p.ms.sliding && sp > 2) {
      p.stepAcc = (p.stepAcc || 0) + sp * SIM_DT;
      if (p.stepAcc > 2.4) { p.stepAcc = 0; sfx.step(pos, this._surface(p)); }
    } else if (p.ms.wallRun) {
      p.stepAcc = (p.stepAcc || 0) + sp * SIM_DT;
      if (p.stepAcc > 2.0) { p.stepAcc = 0; sfx.wallstep(pos); }
    }
  }

  _updateCamera(dt, mdx, mdy) {
    const L = this.local, v = this.view, cam = this.camera;
    const baseFov = this.settings.fov || 75;
    this.kcDriving = false;
    if (this.killcam.active && this.killcam.update(dt, cam) === true) { this.kcDriving = true; this.scoped = false; if (this.deathCam) this.deathCam.t = 9; }   // the killcam already showed the death
    else if (L.alive) {
      const a = this.acc / SIM_DT;
      const p = [0, 1, 2].map(i => L.prevPos[i] + (L.ms.pos[i] - L.prevPos[i]) * a);
      v.eyeH = v.eyeH ?? PLAYER.eye;
      v.eyeH += ((L.ms.crouching ? PLAYER.crouchEye : PLAYER.eye) - v.eyeH) * (1 - Math.exp(-dt * 14));
      v.land *= Math.exp(-dt * 9);
      v.step *= Math.exp(-dt * 14);
      cam.position.set(p[0], p[1] + v.eyeH - v.land + v.step, p[2]);
      const sp = Math.hypot(L.ms.vel[0], L.ms.vel[2]);
      const rollTo = L.ms.wallRun ? 0.15 * L.ms.wallSide : L.ms.sliding ? 0.06 : 0;
      v.roll += (rollTo - v.roll) * (1 - Math.exp(-dt * (L.ms.wallRun ? 7 : 8)));
      v.fovKick += (Math.max(0, sp - 8) * 0.9 - v.fovKick) * (1 - Math.exp(-dt * 4));
      cam.rotation.set(v.pitch + v.recoil, v.yaw + v.recoilYaw, v.roll);
      const Wc = this.W(L);
      this.scoped = !!Wc.scope && v.ads > 0.85;
      const adsMul = Wc.scope ? (this.scoped ? Wc.adsFov : 1 + (0.8 - 1) * v.ads) : 1 + (Wc.adsFov - 1) * v.ads;
      cam.fov = (baseFov + v.fovKick * (1 - v.ads)) * adsMul;
      const z = !!this.ctl('isZombie', L), look = this.skinOf(L); if (z !== this._claws) { this._claws = z; this.vm.setClaws(z); this._holdMelee(); }
      if (look !== this._armsOf) { this._armsOf = look; applySkinArms(z ? INFECTED : look !== 'default' ? lookById(look) : null); }   // your own sleeves and gloves
      const stripes = this.fxColor(L); if (stripes !== this._stripes) { this._stripes = stripes; applyAccent(stripes); }
      this.vm.update(dt, { ads: v.ads > 0.5, speed: sp, onGround: L.ms.onGround, mouseDX: mdx, mouseDY: mdy, sliding: L.ms.sliding, vy: L.ms.vel[1] });
      this.deathCam = null;
    } else if ((this.plant || L.out) && this._spectate(dt)) {
      this.scoped = false;
    } else if (this.deathCam) {
      this.scoped = false;
      const dc = this.deathCam; dc.t += dt;
      const k = Math.min(1, dc.t * 1.5);
      cam.position.set(dc.from[0], dc.from[1] + 1.6 + k * 2.5, dc.from[2]);
      const killer = dc.killer && this.players.get(dc.killer);
      if (killer) {
        const kp = this.posOf(killer);
        const look = new THREE.Vector3(kp[0], kp[1] + 1.2, kp[2]);
        const m = new THREE.Matrix4().lookAt(cam.position, look, new THREE.Vector3(0, 1, 0));
        const q = new THREE.Quaternion().setFromRotationMatrix(m);
        cam.quaternion.slerp(q, 1 - Math.exp(-dt * 5));
      } else cam.rotation.x += (-0.6 - cam.rotation.x) * Math.min(1, dt * 3);
      cam.fov = baseFov;
    }
    if (v.shake > 0) {
      v.shake = Math.max(0, v.shake - dt * 1.6);
      cam.rotation.x += (Math.random() - 0.5) * v.shake * 0.05;
      cam.rotation.y += (Math.random() - 0.5) * v.shake * 0.05;
    }
    cam.updateProjectionMatrix();
    this.vm.camera.fov = 60 * (1 + (this.W(L).adsFov - 1) * v.ads * 0.5);
    this.vm.camera.updateProjectionMatrix();
    setListener(cam.position.x, cam.position.y, cam.position.z, v.yaw);
    updateSky(this.sky, cam.position, this.time);
    U.uTime.value = this.time % 3600;
    this._lightGun(dt);
  }

  // the gun in your hands takes the light of the spot you stand in
  _lightGun(dt) {
    const c = this.camera.position, L = this.map.light, w = this._gunL || (this._gunL = { t: 0, v: [1, 0, 1] }), q = VML.uProbe.value, k = 1 - Math.exp(-dt * 9);
    w.t -= dt; if (w.t <= 0) { w.t = 0.06; const v = L.probe(c.x, c.y, c.z); w.v = [v[0], v[1], L.sunAt(c.x, c.y, c.z) ? 1 : 0]; }
    q.x = 1.05; q.y += (w.v[0] - q.y) * k; q.z += (w.v[1] - q.z) * k; q.w += (w.v[2] - q.w) * k;
    this.camera.updateMatrixWorld(); VML.uNRot.value.setFromMatrix4(this.camera.matrixWorld);
  }

  // soft contact shadows under everyone's feet
  _updateBlobs() {
    const B = this.blobs; B.begin(this.prof.shadows === 'off' ? 0.5 : 0.3);
    for (const p of this.players.values()) {
      const a = p.avatar; if (!a || !a.root.visible || a.L.gone > 0.5) continue;
      const q = a.root.position, c = a.floorC || (a.floorC = { x: 1e9, y: 0, z: 0, g: 0 });
      if (Math.abs(q.x - c.x) + Math.abs(q.z - c.z) > 0.12 || Math.abs(q.y - c.y) > 0.3) { c.x = q.x; c.y = q.y; c.z = q.z; c.g = this._groundY(q.x, q.y, q.z); }
      B.add(q.x, c.g, q.z, q.y - c.g);
    }
    if (this.killcam.localAv && this.killcam.localAv.root.visible) { const q = this.killcam.localAv.root.position, y = this._groundY(q.x, q.y, q.z); B.add(q.x, y, q.z, q.y - y); }
    if (this.plant) this.plant.bodies.shadows(B, this._groundY);
    B.end();
  }

  // plant mode / knocked out of an infection round: ride along with a living player (click cycles).
  // Plant follows teammates; an eliminated infected player can watch anyone still alive.
  _spectate(dt) {
    const P = this.plant || (this._specState = this._specState || { spec: null, specAv: null, joinedLate: false }), L = this.local, cam = this.camera;
    if (this.killcam.active) return false;
    if (this.deathCam && this.deathCam.t < 2.2 && !P.joinedLate) { if (P.specAv) { P.specAv.root.visible = true; P.specAv = null; } return false; }
    const mates = [...this.players.values()].filter(p => p !== L && p.alive && !p.afk && (!this.plant || p.team === L.team));
    if (!mates.length) { if (P.specAv) { P.specAv.root.visible = true; P.specAv = null; } P.spec = null; return false; }
    let t = this.players.get(P.spec);
    if (!t || !t.alive || this.input.clickL) {
      const i = t ? mates.indexOf(t) : -1;
      t = mates[(i + 1) % mates.length]; P.spec = t.id; this.input.clickL = false;
    }
    if (P.specAv && P.specAv !== t.avatar) P.specAv.root.visible = true;
    if (t.avatar) { t.avatar.root.visible = false; P.specAv = t.avatar; }
    const e = this.eyeOf(t);
    cam.position.set(e[0], e[1], e[2]);
    cam.rotation.set(t.pitch, t.yaw, 0);
    cam.fov = this.settings.fov || 75;
    return true;
  }

  _updateHud(dt, keys) {
    const L = this.local, h = this.hud;
    const W = this.W(L);
    const reloading = this.time < L.reloadUntil;
    // every frame: the things you aim and react with
    h.setVitals(L.hp, L.maxHp || PLAYER.maxHealth, this.plant ? (L.alive ? (L.armour || 0) : (L.inv ? L.inv.armour : 0)) : null);
    h.setWeapon(L.weapon, this._claws ? 'Claws' : L.weapon === 'knife' ? this.meleeOf(L).name : W.name, L.mag[L.weapon] ?? 0, W.mag, reloading, reloading ? 1 - (L.reloadUntil - this.time) / W.reload : 0);
    h.setCrosshair(this.spreadFor(L, this.adsAccuracy(L, this.view.ads)), L.alive && this.view.ads < 0.6, L.weapon === 'knife');
    h.setSilencer(this.plant && L.alive ? this.plant.silencerInfo(L) : null);
    h.flash(this.kcDriving ? 0 : this.util.blind(L));
    h.setScope(!!this.scoped, this.time < L.nextShot);
    const wps = this.ctl('waypoints', L);
    h.waypoints(wps && wps.length && !this.kcDriving ? this._projectWaypoints(wps) : []);
    this.minimap.update(dt);
    // 20 times a second is plenty for the rest (scores, clocks, abilities, prompts, scoreboard)
    this._hudAcc = (this._hudAcc ?? 1) + dt;
    if (this._hudAcc < 0.05) return;
    this._hudAcc = 0;
    h.setSpeed(L.alive ? Math.hypot(L.ms.vel[0], L.ms.vel[2]) : 0);
    const blinkActive = !!(L.blink && !L.blink.dead);
    h.setAbilities({
      nades: L.nades, smokes: L.smokes, flashes: L.flashes, bought: !!this.plant, blinks: L.blinks,
      blink: blinkActive ? 'active' : L.blinks <= 0 ? 'used' : L.blinkCd > 0 ? 'cooldown' : 'ready', blinkPct: L.blinkCd / BLINK.cooldown, blinkCd: L.blinkCd,
      knifeReady: this.time >= L.nextMelee, knifeSub: this.ctl('meleeDamage', L) ? 'Claws · 2 hits turn' : 'One-hit melee', noNades: !!this.ctl('noNades', L),
    });
    const over = this.match.phase === 'end' || (this.plant && this.plant.ph === 'post') || !!this.ctl('noDamage'), low = L.alive && L.hp < 20 && !over;   // nothing can hurt you any more
    h.setLowHealth(low);
    if (low && this.time - (this._heartT || 0) > 1.1) { this._heartT = this.time; sfx.heart(); }
    h.setStreak(L.streak);
    // contextual prompt
    let prompt = '', swb = null;
    const pAct = this.plant && L.alive ? this.plant.actionAvailable(L) : null;
    const warn = this.plant && this.plant.warning(L), gun = this.plant && L.alive && !pAct && this.plant.drops.near(L);
    if (warn) prompt = `<b class="warn">${warn}</b>`;
    else if (L.alive && pAct && !this.plant.hold) prompt = pAct === 'plant' ? `Hold ${h.kb('use')} to plant the charge` : `Hold ${h.kb('use')} to defuse${L.inv && L.inv.kit ? ' (kit)' : ''}`;
    else if (L.alive && (swb = this.brk.switchNear(L))) prompt = `Press ${h.kb('use')} to ${swb.state === 'open' ? 'close' : 'open'} the blast door`;
    else if (gun) prompt = `Press ${h.kb('use')} to take the <b>${WEAPONS[gun.w].name}</b>`;
    else if (L.alive && this.plant && this.plant.ph === 'buy' && this.panelOpen !== 'buy') prompt = `Press ${h.kb('buy')} to buy`;
    else if (L.alive) {
      if (blinkActive) prompt = `Press ${h.kb('blink')} to warp to your disc`;
      else if (!h.touch && W.mag && L.mag[L.weapon] === 0 && !reloading) prompt = `Press ${h.kb('reload')} to reload`;
      else if (!h.touch && this.match.phase === 'warmup' && this.match.round === 1) prompt = `Press ${h.kb('help')} for controls and abilities`;
    }
    h.prompt(prompt);
    if (this.helpUntil !== Infinity && this.time > this.helpUntil) { this.helpShown = false; this.helpUntil = Infinity; }
    h.help(this.helpShown && !h.touch && this.match.phase !== 'end');
    const ranked = this.ranking();
    const rank = ranked.indexOf(L) + 1;
    const leading = ranked[0] === L, top = leading ? ranked[1] : ranked[0];   // who you are racing
    const mh = this.ctl('hudMatch', L) || {};
    h.setMatch({
      myKills: L.kills, rank, total: ranked.length, leading, leaderName: top ? top.name : '', leaderColor: top ? top.color : '#fff',
      roomCode: this.roomCode, players: this.roomCode ? [...this.players.values()].filter(p => !p.isBot).length : 0, isHost: this.net && this.isHost,
      teams: this.teams, scoreA: this.plant ? this.plant.score.A : this.teamScore.A, scoreB: this.plant ? this.plant.score.B : this.teamScore.B, myTeam: L.team,
      ...mh, leaderKills: top ? (mh.leaderValue ? mh.leaderValue(top) : top.kills) : 0,
    });
    h.setGunGame(this.modeCtl instanceof GunGame ? this.modeCtl.hudInfo(L) : null);
    // big top-centre clock: warmup countdown, round clock, red + ticking in the last 30 / 10 seconds
    if (!this.plant) {
      const m = this.match, ph = m.phase, endless = ph === 'play' && !m.roundTime;
      const t = Math.max(0, Math.ceil(m.t));
      const text = ph === 'end' ? '0:00' : endless ? '∞' : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
      const M = MODES[this.mode];
      const label = ph === 'warmup' ? 'Get ready' : ph === 'end' ? 'Round over' : this.ctl('clockLabel', L)
        || (this.mode === 'gun' ? 'First to clear the ladder' : m.killLimit ? `First to ${m.killLimit} ${this.teams ? M.limitLabel : 'kills'}` : 'Most points wins');
      const urgent = ph === 'play' && !endless && m.t <= 30;
      h.setClock({ text, label, urgent, warm: ph === 'warmup', tone: this.mode === 'infect' && L.team ? TEAMS[L.team].color : null });
      if (urgent && m.t <= 10 && t > 0 && this._lastUrgentTick !== t) { this._lastUrgentTick = t; sfx.tick(); }
    } else h.setClock(null);
    h.objective(this.ctl('objective', L) || null);   // side card (Infection rounds)
    if (L.alive) h.setSlots(this.ownedWeapons(L), !!(this.plant && this.plant.ch.s === 'carried' && this.plant.ch.c === L.id));
    if (this.plant) {
      const P = this.plant, alive = { A: [], B: [] };
      for (const p of this.players.values()) if (p.team && !p.afk) alive[p.team].push(p.alive);
      for (const t of ['A', 'B']) alive[t].sort((a, b) => b - a);
      h.setPlant({ ph: P.ph, t: P.t, round: P.round, score: P.score, alive, site: P.ch.site, role: L.team === P.atk ? 'ATTACK' : 'DEFEND', carrying: P.ch.s === 'carried' && P.ch.c === L.id });
      h.setMoney(L.money ?? 0);
      const hold = P.hold;
      h.setAction(hold ? (hold.kind === 'plant' ? 'Planting the charge' : (L.inv && L.inv.kit ? 'Defusing with kit' : 'Defusing')) : null, hold ? hold.t / hold.need : 0, hold && hold.kind);
    } else { h.setPlant(null); h.setMoney(null); h.setAction(null); }
    if (this.panelOpen === 'loadout') h.panel(loadoutHtml({ ...(this.ctl('allowed') ? this.loadoutOf(L) : L.loadout), melee: this.melee_ }, this.ctl('allowed') ? this.ctl('pending', L) && { primary: this.ctl('pending', L), melee: this.melee_ } : L.pendingLoadout && { ...L.pendingLoadout, melee: this.melee_ }, false, (w) => profile.gunUnlocked(w) ? 0 : GUN_UNLOCKS[w], this.ctl('allowed')));
    else if (this.panelOpen === 'buy' && this.plant) { h.panel(this.plant.buyHtml(L)); h.buyLeft(this.plant.ph === 'buy' ? this.plant.t : 0); }
    else h.panel(null);
    h.setFlags(this.flags ? { A: this.flags.A, B: this.flags.B, names: (id) => { const c = this.players.get(id); return c ? c.name : ''; }, mine: L.team } : null);
    h.setAfk(!!L.afk);
    if (!L.alive && this.match.phase !== 'end') {
      const k = L.killedBy && this.players.get(L.killedBy);
      if (this.plant) {
        const sp = this.plant.spec && this.players.get(this.plant.spec);
        h.death(this.plant.joinedLate ? null : (k ? k.name : ''), k ? this.fxColor(k) : '#fff', sp ? `Spectating ${sp.name}, ${this.hud.touch ? 'tap' : 'click'} to switch` : 'Out until next round');
      } else if (L.out) {
        const st = this._specState, sp = st && st.spec && this.players.get(st.spec);
        h.death(k ? k.name : '', k ? k.color : '#fff', sp && sp.alive ? `Out this round. Spectating ${sp.name}, ${this.hud.touch ? 'tap' : 'click'} to switch` : 'Out until the next round');
      } else h.death(k ? k.name : '', k ? k.color : '#fff', L.respawnAt - this.time);
    } else h.death(null);
    h.center(this.match.phase === 'warmup' && Math.ceil(this.match.t) > 0 ? String(Math.ceil(this.match.t)) : this.plant && this.plant.joinedLate && !L.alive ? 'NEXT ROUND' : '');
    if (this.match.phase === 'warmup' && this._lastTick !== Math.ceil(this.match.t)) { this._lastTick = Math.ceil(this.match.t); if (this._lastTick > 0) sfx.tick(); }
    const showSb = keys.has('Tab') || (this.match.phase === 'end' && !this.kcDriving && !(this.killcam.active && this.killcam.active.final));
    if (showSb) {
      const w = this.match.winner && this.players.get(this.match.winner);
      const gg = this.modeCtl instanceof GunGame ? this.modeCtl : null;
      const row = (p) => ({ name: p.name, color: this.displayColor(p), bot: p.isBot, pf: p.isBot ? null : p.pf, afk: p.afk, host: !!this.net && p.id === this.hostId, score: gg ? `GUN ${gg.level(p) + 1}/${gg.ladder.length}` : p.score, kills: p.kills, deaths: p.deaths, best: p.best, wins: p.wins, caps: p.caps || 0, me: p.isLocal, ping: p.isLocal ? '' : p.isBot ? 'BOT' : (p.ping ? p.ping + 'ms' : ''), money: this.plant && p.team === L.team ? p.money : undefined });
      let rows;
      if (this.teams) {
        rows = [];
        for (const t of ['A', 'B']) {
          rows.push({ header: true, label: TEAMS[t].name, color: TEAMS[t].color, score: this.plant ? this.plant.score[t] : this.teamScore[t], mine: L.team === t });
          rows.push(...ranked.filter(p => p.team === t).map(row));
        }
      } else rows = ranked.map(row);
      const wt = this.match.winnerTeam;
      const endTitle = this.teams ? (wt ? `${TEAMS[wt].name} wins round ${this.match.round}` : 'Draw') : (w ? `${w.isLocal ? 'You win' : w.name + ' wins'} round ${this.match.round}` : 'Round over');
      const end = this.match.phase === 'end', left = Math.max(0, Math.ceil(this.match.t)), nx = this.vote.next;
      h.endCard(end ? { awards: this.endAwards, xp: this.endSummary } : null);
      h.endVote(end ? this.vote.view() : null, this.net ? 'Leave game' : 'Back to menu');
      h.scoreboard(true, rows,
        end ? endTitle : `${niceName(MODES[this.mode].name)} on ${niceName(this.map.info.name)}`,
        end ? (nx && nx !== this.mapId && this.match.t < 1 ? `Loading ${niceName(MAPS[nx].info.name)}` : `Next round in ${left}s`) : this.net ? `Room ${this.roomCode}` : `Round ${this.plant ? this.plant.round : this.match.round}`, end);
    } else h.scoreboard(false, []);
    this._setEndUp(this.match.phase === 'end' && showSb && !this.kcDriving);
  }

  ranking() {
    const rk = this.modeCtl && this.modeCtl.rankKey;
    return [...this.players.values()].sort((a, b) => (rk ? this.modeCtl.rankKey(b) - this.modeCtl.rankKey(a) : 0) || b.score - a.score || b.kills - a.kills || a.deaths - b.deaths);
  }

  render() {
    const r = this.renderer, sun = this.sun, now = performance.now();
    // players and other moving things: their shadow map is redrawn about 75 times a second at most
    r.shadowMap.autoUpdate = false;
    if (sun.castShadow && (this._shT < 0 || now - this._shT > (this.prof.shadows === 'high' ? 6 : 12))) {
      this._shT = now; const c = this.camera.position, y = this.camera.rotation.y, R = sun.userData.R * 0.35;
      followDyn(sun, this.sunOff, c.x - Math.sin(y) * R, c.y - 1, c.z - Math.cos(y) * R); sun.shadow.updateMatrices(sun); useDyn(sun); r.shadowMap.needsUpdate = true;
    }
    r.autoClear = false;
    r.clear();
    r.render(this.scene, this.camera);
    if (this.local.alive && !this.scoped && !this.kcDriving) { r.clearDepth(); r.render(this.vm.scene, this.vm.camera); }
  }

  dispose() {
    this.over = true; this.killcam.dispose(); this.hud.killcam(null);
    if (this.modeCtl && this.modeCtl.dispose) this.modeCtl.dispose();
    this.hud.objective(null); this.hud.waypoints([]);
    if (this.minimap) this.minimap.toggle(false);
    setAmbience(null);
    if (this.net) this.net.leave();
    if (this.sunMap) this.sunMap.dispose(); clearSunMap();
    this.scene.traverse(o => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
    this.vm.dispose(); for (const p of this.players.values()) if (p.avatar) p.avatar.dispose(this.scene);
  }
}
