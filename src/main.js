import * as THREE from 'three';
import { Game } from './game.js';
import { initAudio, setVolume, setUiVolume, setAmbVolume, setMusicVolume, uiSound, warmAudio } from './audio.js';
import { LocalNet, RtcNet } from './net.js';
import { COLORS, WEAPONS, MELEE, GUNS, PRIMARIES, SECONDARIES, DEFAULT_LOADOUT } from './config.js';
import { SLOTS, attachmentsFor, effectiveWeapon } from './attachments.js';
import { xpForLevel, BOT_XP } from './cosmetics.js';
import { finishNow } from './guns.js';
import { ICONS, niceName, pfTag } from './hud.js';
import { ACTIONS, RISKY, loadBinds, buildMap, keyName } from './keybinds.js';
import { setPanelKey } from './panels.js';
import { DIFFICULTIES } from './bots.js';
import { MenuPreview } from './preview.js';
import { MAP_LIST, MAPS, mapAllowed, defaultMapFor } from './maps/index.js';
import { SNIPER, SCOPED } from './snipers.js';
import { ModePicker } from './modepick.js';
import { MODES, RULE_OPTIONS, defaultRules, resolveRules, fmtTime, fmtLimit, timeOptions } from './modes.js';
import { stepMovement, makeMoveState, emptyInput } from './movement.js';
import { profile } from './profile.js';
import { gfxProfile, pixelRatio, gpuInfo, probeGpu } from './gfx.js';
import { detectDevice } from './device.js';
import { TouchControls } from './touch.js';
import { watchView } from './view.js';
import { Chat } from './chat.js';
import * as accounts from './account.js';
import { initSignin } from './signin.js';
import { initScreens, paintChip, close as closeScreen, warmThumbs } from './screens.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('hoptown.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('hoptown.' + k, JSON.stringify(v)); } catch { } },
};

const params = new URLSearchParams(location.search);
const settings = {
  sens: store.get('sens', 1), fov: store.get('fov', 80), volume: store.get('volume', 0.6),
  quality: store.get('quality', 'medium'), invert: store.get('invert', false), showFps: store.get('showFps', false), killcam: store.get('killcam', true), dmgNums: store.get('dmgNums', true),
  aimMode: store.get('aimMode', 'hold') === 'tap' ? 'tap' : 'hold',   // right mouse button: hold to aim, or click on / click off
  resScale: store.get('resScale', 1), shadows: store.get('shadows', 'auto'), aa: store.get('aa', null), dynRes: store.get('dynRes', true), _dyn: 1,
};

// anti-aliasing is fixed when the canvas is created, so changing it applies on the next page load
// On integrated graphics it costs more than it gives, so it defaults to off there
settings._igpu = probeGpu().integrated;
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: gfxProfile(settings).aa && !params.has('noaa'), powerPreference: 'high-performance', preserveDrawingBuffer: params.has('test'), stencil: false });
const GPU = gpuInfo(renderer);
function applyQuality() {
  const prof = gfxProfile(settings);
  renderer.setPixelRatio(pixelRatio(settings));
  renderer.shadowMap.enabled = prof.shadowSize > 0;
  renderer.shadowMap.type = THREE.BasicShadowMap;   // one hard sample per texel, see gfx.js
  if (game) {
    game.applyGraphics();
    game.onResize();
  }
}
applyQuality();
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;   // colours are authored in display space, see gfx.js

// phones and tablets get on-screen controls; a PC never even builds them
const DEVICE = detectDevice(GPU.raw + ' ' + GPU.name), TOUCH = DEVICE.touch;
document.documentElement.classList.toggle('touch', TOUCH);
let touch = null;

let game = null;
let last = performance.now();
window.__hoptown = { get game() { return game; } };

// ---------------------------------------------------------------- menu
function randName() { return ['Hopper', 'Strafe', 'Glide', 'Swift', 'Flick', 'Dash', 'Zip', 'Vault'][Math.floor(Math.random() * 8)] + Math.floor(Math.random() * 90 + 10); }
$('name').value = store.get('name', randName());
initSignin($('name'));   // signed in: the username is the callsign and can't be typed over
let color = store.get('color', COLORS[1]);
const sw = $('swatches');
COLORS.forEach(c => {
  const b = document.createElement('button');
  b.className = 'sw' + (c === color ? ' on' : ''); b.style.background = c; b.type = 'button';
  b.onclick = () => { color = c; store.set('color', c); sw.querySelectorAll('.sw').forEach(x => x.classList.remove('on')); b.classList.add('on'); };
  sw.appendChild(b);
});
$('bots').value = store.get('bots', 5); $('bots-val').textContent = $('bots').value;
$('bots').oninput = () => { $('bots-val').textContent = $('bots').value; };
let diffIdx = DIFFICULTIES.indexOf(store.get('difficulty', 'medium'));
if (diffIdx < 0) diffIdx = 1;
function paintSeg() {
  for (const seg of [$('diff-seg'), $('pause-seg')]) seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.d === diffIdx));
  const xp = BOT_XP[DIFFICULTIES[diffIdx]]; $('diff-xp').textContent = xp < 1 ? `Bot kills give ${Math.round(xp * 100)}% XP` : 'Bot kills give full XP';
}
for (const seg of [$('diff-seg'), $('pause-seg')]) seg.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  diffIdx = +b.dataset.d; store.set('difficulty', DIFFICULTIES[diffIdx]); paintSeg();
  if (game && game.isHost) game.setDifficulty(DIFFICULTIES[diffIdx]);
});
paintSeg();
function showTab(name) {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x.dataset.tab === name));
  document.querySelectorAll('.tab-body').forEach(x => x.classList.toggle('on', x.id === 'tab-' + name));
}
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => showTab(t.dataset.tab)));
// the pause menu borrows the home page's settings & controls panel (same inputs, same handlers)
function openPauseSettings() {
  $('pause-settings-slot').appendChild($('settings-wrap'));
  showTab('settings'); $('pause-settings-slot').scrollTop = 0; $('pause-title').textContent = 'Settings';
  document.querySelector('.pause-card .pause-cols').hidden = true; $('pause-sub').hidden = false;
  document.querySelector('.pause-card').classList.add('sub');
}
function closePauseSettings() {
  if ($('settings-wrap').parentElement !== $('settings-home')) $('settings-home').appendChild($('settings-wrap'));
  rebinding = null; paintBinds(); $('pause-title').textContent = 'Paused';
  document.querySelector('.pause-card .pause-cols').hidden = false; $('pause-sub').hidden = true;
  document.querySelector('.pause-card').classList.remove('sub');
}
$('pause-settings').onclick = openPauseSettings;
$('pause-back').onclick = closePauseSettings;
document.addEventListener('keydown', (e) => { if (e.code === 'Escape' && !e.defaultPrevented && !rebinding && !$('pause-sub').hidden && $('pause').style.display === 'flex') { e.preventDefault(); closePauseSettings(); } });
// ---- navigation: PLAY / SETTINGS pages; armory, locker and profile open on top (screens.js)
let page = 'play', preview = null;
function setNav(name) {
  $('menu').classList.toggle('in-screen', name !== page);
  if (preview) preview.paused = name !== page;                 // the map behind the armory, locker and profile stands still
  document.querySelectorAll('#mainnav .navb').forEach(b => b.classList.toggle('on', (b.dataset.page || b.dataset.screen) === name));
}
function showPage(name) {
  page = name; closeScreen();
  $('page-play').hidden = name !== 'play'; $('page-settings').hidden = name !== 'settings';
  if (name === 'settings') showTab('settings');
  setNav(name);
}
document.querySelectorAll('[data-page]').forEach(b => b.addEventListener('click', () => showPage(b.dataset.page)));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !game && !e.defaultPrevented && !rebinding && page === 'settings' && $('screen').hidden) showPage('play'); });
// menu sounds
// what a button does decides how it sounds; hovering along a row or list plays a small scale
const SOUND_OF = [['start', '#play-online, #play-bots'], ['back', '.pop-x, .gp-close, .quit, .att-clear, #pause-back, #sb-leave, [data-no]'], ['deny', '.att.locked, .lk-card.locked'], ['pick', '.att, .lk-card, .vcard, [data-arm-equip], [data-buy], .gp-give'],
  ['tab', '.navb, .tab, .at-slot, .brand, .prof-chip, .lo-btn, #pause-settings'], ['confirm', '.cta, .btn.accent, .btn.go'], ['on', '.seg button']];
const soundOf = (b) => (SOUND_OF.find(([, sel]) => b.matches(sel)) || ['click'])[0], placeOf = (b) => (b.parentElement ? Array.prototype.indexOf.call(b.parentElement.children, b) : 0);
document.addEventListener('pointerover', (e) => { if (e.pointerType === 'touch') return; const b = e.target.closest && e.target.closest('button:not([disabled]), .navb'); if (b && b !== document._hov) uiSound('hover', placeOf(b)); document._hov = b; });
document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button'); if (b) uiSound(soundOf(b)); }, true);
document.addEventListener('change', (e) => { if (e.target.type === 'checkbox') uiSound(e.target.checked ? 'on' : 'off'); });
document.addEventListener('input', (e) => { const r = e.target; if (r.type !== 'range') return; const s = Math.round((r.value - r.min) / (r.max - r.min) * 7); if (r._snd !== undefined && r._snd !== s) uiSound('hover', s); r._snd = s; });

// ---- map + mode selection
let selMap = store.get('map', 'maple'); if (!MAP_LIST.find(m => m.id === selMap)) selMap = 'maple';
let selMode = store.get('mode', 'ffa'); if (!MODES[selMode]) selMode = 'ffa';
const mapOk = (map, mode) => mapAllowed(map, mode);
// a map built for specific modes pulls the mode along when picked; otherwise fall back to FFA
const modeForMap = (map) => (MAPS[map].info.modes || ['ffa'])[0];
const naReason = (map, mode) => MAPS[map].info.modes ? `${MAPS[map].info.name} is built for ${MAPS[map].info.modes.map(m => MODES[m].name).join(' / ')}` : mode === 'infect' ? 'Infection plays on Hollow Pines' : 'Plant & defuse runs on Saltworks and Sunstone';
if (!mapOk(selMap, selMode)) selMap = defaultMapFor(selMode, selMap);
$('map-sel').innerHTML = MAP_LIST.map((m) => `<button type="button" class="mapbtn" data-map="${m.id}"><span class="thumb" style="background-image:url(assets/maps/${m.id}.webp)"></span><b>${niceName(m.name)}</b><small>${m.size.toLowerCase()}</small></button>`).join('');
$('pause-map-seg').innerHTML = MAP_LIST.map(m => `<button type="button" data-map="${m.id}">${niceName(m.name)}</button>`).join('');
let pMap = selMap, pMode = selMode;
const modePick = new ModePicker($('mode-seg'), (m) => { selMode = m; store.set('mode', m); if (!mapOk(selMap, m)) { selMap = defaultMapFor(m, selMap); store.set('map', selMap); preview.setMap(selMap); } paintSel(); });
const pausePick = new ModePicker($('pause-mode-seg'), (m) => { if (pMode !== m) { pMode = m; pRules = rulesFor(m); } if (!mapOk(pMap, m)) pMap = defaultMapFor(m, pMap); paintSel(); });
// ---- match rules (time / score / respawn), remembered per mode
const savedRules = store.get('rules', {});
const rulesFor = (mode) => resolveRules(mode, savedRules[mode]);
let pRules = rulesFor(selMode);
const RULE_ROWS = [
  { k: 'time', label: (m) => m === 'plant' || m === 'infect' ? 'ROUND TIME' : 'TIME LIMIT', list: (mode) => timeOptions(mode), fmt: (v) => fmtTime(v) },
  { k: 'limit', label: (m) => m === 'plant' ? 'ROUNDS TO WIN' : m === 'gun' ? 'LADDER PACE' : m === 'infect' ? 'FIRST INFECTED' : 'SCORE LIMIT', list: (mode) => RULE_OPTIONS.limit[mode], fmt: (v, mode) => fmtLimit(mode, v) },
  { k: 'respawn', label: () => 'RESPAWN', list: () => RULE_OPTIONS.respawn, fmt: (v) => `${v} SEC`, skip: (m) => m === 'plant' },
];
function paintRules(el, mode, rules) {
  const def = defaultRules(mode);
  if (mode === 'infect') { el.innerHTML = '<p class="hint">Infection always runs 5 rounds: two survival rounds, two generator rounds, then the helicopter. 30% of the lobby starts each round infected.</p>'; return; }
  el.innerHTML = RULE_ROWS.filter(r => !(r.skip && r.skip(mode))).map(r => {
    const list = r.list(mode), i = list.indexOf(rules[r.k]);
    return `<div class="step${rules[r.k] !== def[r.k] ? ' custom' : ''}"><small>${r.label(mode)}</small><button type="button" data-k="${r.k}" data-d="-1"${i <= 0 ? ' disabled' : ''}>−</button><b>${r.fmt(rules[r.k], mode)}</b><button type="button" data-k="${r.k}" data-d="1"${i >= list.length - 1 ? ' disabled' : ''}>+</button></div>`;
  }).join('');
}
function stepRule(rules, mode, k, d) {
  const list = RULE_ROWS.find(r => r.k === k).list(mode);
  const i = Math.max(0, Math.min(list.length - 1, list.indexOf(rules[k]) + d));
  rules[k] = list[i];
}
$('rules').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const r = rulesFor(selMode); stepRule(r, selMode, b.dataset.k, +b.dataset.d);
  savedRules[selMode] = r; store.set('rules', savedRules); paintSel();
});
$('pause-rules').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  stepRule(pRules, pMode, b.dataset.k, +b.dataset.d); paintSel();
});
let blurbNow = '', loReady = false;
function paintSel() {
  document.querySelectorAll('#map-sel .mapbtn').forEach(b => { b.classList.toggle('on', b.dataset.map === selMap); b.classList.toggle('na', !mapOk(b.dataset.map, selMode)); b.title = mapOk(b.dataset.map, selMode) ? '' : naReason(b.dataset.map, selMode); });
  document.querySelectorAll('#pause-map-seg button').forEach(b => { b.classList.toggle('na', !mapOk(b.dataset.map, pMode)); });
  modePick.set(selMode); pausePick.set(pMode);
  if (loReady) paintLoadout();   // a snipers mode picks the gun for you
  const mi = MAP_LIST.findIndex(m => m.id === selMap);
  $('win-title').textContent = niceName(MAP_LIST[mi].name);
  const say = `<b>${escHtml(niceName(MODES[selMode].name))}.</b> ${escHtml(MODES[selMode].blurb)}<br><b>${escHtml(niceName(MAP_LIST[mi].name))}.</b> ${escHtml(MAP_LIST[mi].blurb)}`;
  if (say !== blurbNow) { const el = $('mode-blurb'), first = !blurbNow; blurbNow = say; el.innerHTML = say; if (!first && !matchMedia('(prefers-reduced-motion: reduce)').matches) el.animate([{ opacity: 0, translate: '0 .35rem' }, { opacity: 1, translate: '0 0' }], { duration: 240, easing: 'ease-out' }); }
  $('rules-sum').textContent = rulesSummary(selMode, rulesFor(selMode));
  document.querySelectorAll('#pause-map-seg button').forEach(b => b.classList.toggle('on', b.dataset.map === pMap));
  paintRules($('rules'), selMode, rulesFor(selMode));
  paintRules($('pause-rules'), pMode, pRules);
  $('pause-rules-sum').textContent = rulesSummary(pMode, pRules);
}
function rulesSummary(mode, r) {
  const nice = (t) => String(t).toLowerCase().replace(/^\w/, c => c.toUpperCase());
  return mode === 'plant'
    ? `First to ${r.limit} rounds, ${nice(fmtTime(r.time))} each`
    : mode === 'infect' ? '5 rounds: survival, generator, extraction. 30% start infected'
    : `${nice(fmtTime(r.time))}, ${nice(fmtLimit(mode, r.limit))}, ${r.respawn}s respawn`;
}
// small gear buttons open the rules popovers
function wirePop(btnId, popId) {
  const btn = $(btnId), pop = $(popId);
  const set = (open) => { pop.hidden = !open; btn.setAttribute('aria-expanded', String(open)); };
  btn.addEventListener('click', (e) => { e.stopPropagation(); set(pop.hidden); });
  pop.addEventListener('click', (e) => { e.stopPropagation(); if (e.target.closest('[data-close]')) set(false); });
  document.addEventListener('click', () => set(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) set(false); });
}
wirePop('rules-btn', 'rules-pop');
wirePop('pause-rules-btn', 'pause-rules-pop');
$('map-sel').addEventListener('click', (e) => { const b = e.target.closest('.mapbtn'); if (!b) return; if (!mapOk(b.dataset.map, selMode)) { selMode = modeForMap(b.dataset.map); store.set('mode', selMode); } selMap = b.dataset.map; store.set('map', selMap); paintSel(); preview.setMap(selMap); });
$('pause-map-seg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; pMap = b.dataset.map; if (!mapOk(pMap, pMode)) { pMode = modeForMap(pMap); pRules = rulesFor(pMode); } paintSel(); });
$('apply-match').onclick = () => {
  if (!game || !game.isHost) return;
  game.applyMatchSettings(pMap, pMode, true, { ...pRules });
  selMap = pMap; selMode = pMode; store.set('map', selMap); store.set('mode', selMode);
  savedRules[pMode] = { ...pRules }; store.set('rules', savedRules); paintSel();
  $('pause').style.display = 'none'; lock();
};

preview = new MenuPreview($('preview'));
preview.mapId = selMap;
paintSel();
if (!params.has('nopreview')) preview.start();
// ---- vs bots / online
let startTab = params.get('room') ? 'online' : store.get('startTab', 'solo');
let roomTab = params.get('room') ? 'join' : 'create';   // creating a room: pick your own code and the bots. Joining: the host already did
function paintStart() {
  document.querySelectorAll('#start-seg button').forEach(b => b.classList.toggle('on', b.dataset.s === startTab));
  document.querySelectorAll('.start-body[data-s]').forEach(b => { b.hidden = b.dataset.s !== startTab; });
  const join = roomTab === 'join', code = normRoom($('room').value);
  document.querySelectorAll('#room-seg button').forEach(b => b.classList.toggle('on', b.dataset.r === roomTab));
  $('bot-fields').hidden = startTab === 'online' && join;
  $('room-lbl').textContent = join ? 'Room code' : 'Your room code (optional)'; $('room').placeholder = join ? 'Code from your friend' : 'Empty for a random code';
  $('room-hint').textContent = !join ? "Up to 12 letters and numbers. Friends join with this code or your invite link, and play your mode, map and bots. If the code is already in use, you join that room."
    : code && code === normRoom(params.get('room')) ? `You were invited to room ${code}. Press Join room.` : "Everyone plays the host's mode, map and bots.";
  $('online-label').textContent = join ? 'Join room' : 'Create room';
}
// the panel grows and shrinks smoothly to its new height, with a small bounce at the end, instead of jumping there
let gliding = [];
function glide(change) {
  const mid = $('start-mid'), box = mid.parentElement, bots = $('bot-fields'), top = () => bots.getBoundingClientRect().top - mid.getBoundingClientRect().top;
  const h0 = box.offsetHeight, was = !bots.hidden, y0 = top();
  for (const a of gliding) a.cancel(); gliding = []; mid.classList.remove('glide'); bots.classList.remove('leave');
  change();
  const h1 = box.offsetHeight, H = mid.offsetHeight, now = !bots.hidden;
  if (!h0 || h0 === h1 || !mid.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  mid.classList.add('glide'); if (was && !now) bots.classList.add('leave');   // the bot settings fade out while the panel closes over them
  const from = `translateY(${was ? y0 - top() : 0}px)`, size = mid.animate([{ height: `${H + h0 - h1}px` }, { height: `${H}px` }], { duration: 420, easing: 'cubic-bezier(.3, 1.4, .55, 1)' });
  gliding = [size, bots.animate([{ opacity: was ? 1 : 0, transform: from }, { opacity: now ? 1 : 0, transform: now ? 'none' : from }], { duration: now ? 280 : 160, easing: 'ease-out', fill: 'forwards' })];
  size.onfinish = () => { for (const a of gliding) a.cancel(); gliding = []; mid.classList.remove('glide'); bots.classList.remove('leave'); };
}
$('start-seg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; startTab = b.dataset.s; store.set('startTab', startTab); glide(() => { $('status').textContent = ''; paintStart(); }); });
$('room-seg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; roomTab = b.dataset.r; glide(() => { $('status').textContent = ''; paintStart(); }); });
// room codes are case-insensitive: everything is upper-cased and stripped to A–Z / 0–9
const normRoom = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
$('room').value = normRoom(params.get('room'));
$('room').addEventListener('input', () => paintStart());
paintStart();
$('room').addEventListener('input', () => { const el = $('room'), at = el.selectionStart, v = normRoom(el.value); if (v !== el.value) { el.value = v; try { el.setSelectionRange(at, at); } catch { } } });

// the filled part of a slider follows its value
function fillRange(el) { el.style.setProperty('--v', ((el.value - el.min) / (el.max - el.min) * 100).toFixed(1) + '%'); }
document.addEventListener('input', (e) => { if (e.target.type === 'range') fillRange(e.target); });
for (const id of ['bots', 'pause-bots']) fillRange($(id));
function bindRange(id, key, fmt = (v) => v) {
  const el = $(id), out = $(id + '-val');
  el.value = settings[key]; out.textContent = fmt(settings[key]); fillRange(el);
  el.oninput = () => { settings[key] = parseFloat(el.value); out.textContent = fmt(settings[key]); store.set(key, settings[key]); if (key === 'volume') setVolume(settings.volume); };
}
bindRange('sens', 'sens', v => (+v).toFixed(2));
bindRange('fov', 'fov', v => Math.round(v));
bindRange('volume', 'volume', v => Math.round(v * 100) + '%');
settings.uiVol = store.get('uiVol', 0.6);
bindRange('uiVol', 'uiVol', v => v > 0 ? Math.round(v * 100) + '%' : 'Off');
$('uiVol').addEventListener('change', () => { setUiVolume(settings.uiVol); uiSound('click'); });
setUiVolume(settings.uiVol);
settings.ambVol = store.get('ambVol', 0.5);
bindRange('ambVol', 'ambVol', v => v > 0 ? Math.round(v * 100) + '%' : 'Off');
$('ambVol').addEventListener('input', () => setAmbVolume(settings.ambVol)); setAmbVolume(settings.ambVol);
settings.musVol = store.get('musVol', 0.5);
bindRange('musVol', 'musVol', v => v > 0 ? Math.round(v * 100) + '%' : 'Off');
$('musVol').addEventListener('input', () => setMusicVolume(settings.musVol)); setMusicVolume(settings.musVol);
setTimeout(warmAudio, 1200);
bindRange('resScale', 'resScale', v => Math.round(v * 100) + '%');
$('resScale').addEventListener('change', () => { settings._dyn = 1; applyQuality(); });
const shSeg = $('shadow-seg'), paintSh = () => shSeg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === (settings.shadows || 'auto')));
shSeg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; settings.shadows = b.dataset.v; store.set('shadows', settings.shadows); paintSh(); applyQuality(); });
paintSh();
$('dynRes').checked = settings.dynRes; $('dynRes').onchange = () => { settings.dynRes = $('dynRes').checked; store.set('dynRes', settings.dynRes); if (!settings.dynRes) setDyn(1); };
$('aa').checked = gfxProfile(settings).aa;
$('aa').onchange = () => { settings.aa = $('aa').checked; store.set('aa', settings.aa); $('aa-note').innerHTML = 'Reload the page to apply. <button type="button" class="btn sm" onclick="location.reload()">Reload now</button>'; };
// which GPU is Chrome really using? On two-GPU laptops it is often the slow one
$('gpu-row').innerHTML = `<b>Graphics card in use</b><span>${escHtml(GPU.name)}</span>${GPU.integrated ? '<small>This looks like the integrated GPU. If your laptop also has an NVIDIA or AMD card, Windows is running Chrome on the slower one. Fix: Windows Settings → System → Display → Graphics → add or pick Chrome → Options → High performance → restart Chrome.</small>' : GPU.software ? '<small>Hardware acceleration is off, so the game runs on the CPU. Turn on "Use graphics acceleration when available" in Chrome settings → System.</small>' : ''}`;
$('gpu-row').classList.toggle('warn', GPU.integrated || GPU.software);
const qSeg = $('quality-seg');
const paintQ = () => qSeg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.q === settings.quality));
qSeg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; settings.quality = b.dataset.q; store.set('quality', settings.quality); paintQ(); applyQuality(); });
paintQ();
$('kblock').checked = !!store.get('kblock', false);
$('kblock').onchange = () => {
  store.set('kblock', $('kblock').checked);
  if (!game) return;   // in a match, apply it right away
  if ($('kblock').checked) enterLockedFullscreen();
  else { try { if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock(); if (document.fullscreenElement) document.exitFullscreen(); } catch { } }
};
async function enterLockedFullscreen() {
  if (!$('kblock').checked) return;
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    if (navigator.keyboard && navigator.keyboard.lock) await navigator.keyboard.lock();
  } catch { }
}
$('showfps').checked = settings.showFps; $('showfps').onchange = () => { settings.showFps = $('showfps').checked; store.set('showFps', settings.showFps); $('fps').style.display = settings.showFps ? '' : 'none'; };
$('fps').style.display = settings.showFps ? '' : 'none';
$('killcam-on').checked = settings.killcam; $('killcam-on').onchange = () => { settings.killcam = $('killcam-on').checked; store.set('killcam', settings.killcam); };
$('dmgnums').checked = settings.dmgNums; $('dmgnums').onchange = () => { settings.dmgNums = $('dmgnums').checked; store.set('dmgNums', settings.dmgNums); };
const paintAim = () => $('aim-seg').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === settings.aimMode));
$('aim-seg').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; settings.aimMode = b.dataset.v; store.set('aimMode', settings.aimMode); if (game) game.input.mouseR = false; paintAim(); }; paintAim();
$('invert').checked = settings.invert; $('invert').onchange = () => { settings.invert = $('invert').checked; store.set('invert', settings.invert); };

// ---- loadout (non-economy modes)
let loadout = { ...DEFAULT_LOADOUT, ...store.get('loadout', {}) };
if (!PRIMARIES.includes(loadout.primary)) loadout.primary = DEFAULT_LOADOUT.primary;
if (!SECONDARIES.includes(loadout.secondary)) loadout.secondary = DEFAULT_LOADOUT.secondary;
// locked guns (e.g. after a progress reset) fall back to the defaults
function validLoadout(lo) {
  const out = { ...lo };
  if (!PRIMARIES.includes(out.primary) || !profile.gunUnlocked(out.primary)) out.primary = DEFAULT_LOADOUT.primary;
  if (!SECONDARIES.includes(out.secondary) || !profile.gunUnlocked(out.secondary)) out.secondary = DEFAULT_LOADOUT.secondary;
  out.scoped ??= out.primary; if (!SCOPED.includes(out.scoped) || !profile.gunUnlocked(out.scoped)) out.scoped = SNIPER;   // the rifle for the Snipers modes
  if (!Object.keys(MELEE).includes(out.melee) || !profile.gunUnlocked(out.melee)) out.melee = DEFAULT_LOADOUT.melee;
  return out;
}
loadout = validLoadout(loadout); loReady = true;
function paintLoadout() { $('lo-sum').innerHTML = (MODES[selMode].snipers ? [loadout.scoped, loadout.melee] : [loadout.primary, loadout.secondary, loadout.melee]).map(w => `<span class="lo-gun">${ICONS[w]}<b>${escHtml((MELEE[w] || WEAPONS[w]).name)}</b></span>`).join(''); }
function setMenuLoadout(lo) { if (SCOPED.includes(lo.primary) && lo.primary !== loadout.primary) lo = { scoped: lo.primary, ...lo }; loadout = validLoadout({ ...loadout, ...lo }); store.set('loadout', loadout); paintLoadout(); }
paintLoadout();
initScreens({ onNav: (n) => setNav(n || page), getColor: () => color, getName: () => ($('name').value || 'Player').trim().slice(0, 16) || 'Player', getLoadout: () => loadout, setLoadout: (lo) => setMenuLoadout(lo) });
// draw the locker portraits in a quiet moment, so opening it is instant
if (!params.has('test')) (window.requestIdleCallback || ((f) => setTimeout(f, 2500)))(() => { if (!game) warmThumbs(); }, { timeout: 6000 });
$('name').addEventListener('input', () => paintChip());
profile.onChange(() => { loadout = validLoadout(loadout); paintLoadout(); if (game && game.local) { game.local.att = profile.d.equip.att; game.refreshAttachments(); } });

function commonOpts() {
  const name = ($('name').value || 'Player').trim().slice(0, 16) || 'Player';
  if (!$('name').readOnly) store.set('name', name);
  store.set('bots', +$('bots').value);
  store.set('difficulty', DIFFICULTIES[diffIdx]);
  return { name, color, settings, skin: profile.skin, finish: profile.finish, att: profile.d.equip.att, bots: +$('bots').value, difficulty: DIFFICULTIES[diffIdx], map: selMap, mode: selMode, platform: DEVICE.kind === 'pc' ? 'p' : 'm', mapVote: store.get('mapVote', true), rules: rulesFor(selMode), loadout: { ...loadout }, onLoadout: (lo) => setMenuLoadout(lo),
    panelCursor: (open) => { if (!game || game.forceInput) return; game.cursorFree = open; if (open) { if (document.pointerLockElement) document.exitPointerLock(); } else if ($('pause').style.display !== 'flex') relock(); if (TOUCH && open) touch.reset(); } };
}

function randRoom() { return Math.random().toString(36).slice(2, 7).toUpperCase(); }

async function start(mode) {
  if (TOUCH) goLandscape(); else enterLockedFullscreen();
  initAudio(); setVolume(settings.volume);
  const opts = commonOpts();
  if (mode === 'online') {
    let room = normRoom($('room').value);
    if (!room) room = randRoom();
    $('room').value = room;
    $('status').textContent = 'Connecting to room ' + room + '…';
    const net = (params.has('local') ? new LocalNet() : new RtcNet());
    const testNet = params.has('test') ? { relays: params.get('relay') ? [params.get('relay')] : undefined, noP2P: params.has('nop2p') } : {};
    try { await net.connect(room, { deafMs: +(params.get('deaf') || 0), idPrefix: params.get('idp') || undefined, ...testNet }); }
    catch (e) { console.error(e); $('status').textContent = 'Could not connect: ' + (e.message || e); return; }
    opts.net = net; opts.roomCode = room; opts.version = new URL(import.meta.url).searchParams.get('v') || 'dev';
    const url = new URL(location.href); url.searchParams.set('room', room);
    history.replaceState(null, '', url);
    $('status').textContent = '';
  }
  if (game) game.dispose();
  preview.stop(); closeScreen(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  game = new Game(renderer, opts);
  $('menu').style.display = 'none';
  game.hud.touch = TOUCH; if (TOUCH) { document.body.classList.add('playing'); touch.begin(); }
  game.hud.show(true);
  if (opts.roomCode) game.hud.feedText(TOUCH ? `Room ${opts.roomCode}. Invite friends from the pause menu` : `Online room ${opts.roomCode}. Press Esc to copy the invite link`, '#ffd60a');
  applyKeyLabels(); chat.begin(game, TOUCH || !binds.chat[0] ? '' : keyName(binds.chat[0]));
  game.onKicked = () => { leaveToMenu('You were removed from the room by the host.'); };
  game.input.lastInput = performance.now();
  lock();
}

function leaveToMenu(msg = '') {
  chat.close();
  if (game) { game.dispose(); game = null; }
  document.body.classList.remove('playing');
  if (TOUCH) { try { if (document.fullscreenElement) document.exitFullscreen(); } catch { } }
  try { if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock(); } catch { }
  clearInterval(pauseTimer);
  if (document.pointerLockElement) document.exitPointerLock();
  closePauseSettings();
  $('pause').style.display = 'none'; $('hud').style.display = 'none'; $('menu').style.display = 'block';
  preview.start();
  const url = new URL(location.href); url.searchParams.delete('room'); history.replaceState(null, '', url);
  $('status').textContent = msg;
}

$('play-bots').onclick = () => start('offline');
$('play-online').onclick = () => { if (roomTab === 'join' && !normRoom($('room').value)) { glide(() => { $('status').textContent = 'Enter the room code first'; }); $('room').focus(); return; } start('online'); };
$('resume').onclick = () => { if (TOUCH) goLandscape(); closePauseSettings(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); $('pause').style.display = 'none'; if (game && game.endUp && !TOUCH) { clearInterval(pauseTimer); return; } lock(); };
$('copy-code').onclick = async () => {
  const code = game && game.roomCode; if (!code) return;
  const b = $('copy-code'); try { await navigator.clipboard.writeText(code); b.innerHTML = 'Copied'; } catch { b.innerHTML = `Code <b>${code}</b>`; }
  setTimeout(() => { b.innerHTML = `Copy code <b id="code-val">${code}</b>`; }, 1500);
};
$('copy-link').onclick = async () => {
  try { await navigator.clipboard.writeText(location.href); $('copy-link').textContent = 'Copied'; } catch { $('copy-link').textContent = location.href; }
  setTimeout(() => $('copy-link').textContent = 'Copy invite link', 1500);
};
$('quit').onclick = () => leaveToMenu();
$('pause-bots').oninput = () => { $('pause-bots-val').textContent = $('pause-bots').value; if (game && game.isHost) game.setBotCount(+$('pause-bots').value); store.set('bots', +$('pause-bots').value); $('bots').value = $('pause-bots').value; $('bots-val').textContent = $('bots').value; fillRange($('bots')); renderPause(); };

// ---------------------------------------------------------------- input
const canvas = $('game'), chat = new Chat(() => game);
// the whole screen, sideways. Android can do both; iPhones ignore it (see the rotate card and the home screen tip)
function goLandscape() {
  const el = document.documentElement;
  try {
    const f = el.requestFullscreen && !document.fullscreenElement ? el.requestFullscreen({ navigationUI: 'hide' }) : null;
    const turn = () => { try { const o = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (o && o.catch) o.catch(() => { }); } catch { } };
    if (f && f.then) f.then(turn, () => { }); else turn();
  } catch { }
}
function lock() {
  if (TOUCH) { if (game) { closePauseSettings(); $('pause').style.display = 'none'; clearInterval(pauseTimer); game.paused = false; game.touchOn = true; game.input.lastInput = performance.now(); } return; }
  const fallback = () => { try { const r2 = canvas.requestPointerLock(); if (r2 && r2.catch) r2.catch(() => { }); } catch { } };
  try { const r = canvas.requestPointerLock({ unadjustedMovement: true }); if (r && r.catch) r.catch(fallback); } catch { fallback(); }
}
// taking the mouse back by ourselves (a panel closed, a new round began). Browsers may refuse without a click, so say what to do
function relock() { lock(); if (!TOUCH) setTimeout(() => { if (game && !game.forceInput && !game.cursorFree && !document.pointerLockElement && $('pause').style.display !== 'flex') game.hud.feedText('Click the game to take control again', '#ffd60a'); }, 500); }
canvas.addEventListener('click', () => {
  if (!game || game.endUp || document.pointerLockElement === canvas || $('pause').style.display === 'flex') return;
  if (game.panelOpen) { game.setPanel(null); return; }   // click outside the buy/loadout panel closes it
  lock();
});
// mouse-driven buy / loadout panel
$('panel').addEventListener('click', (e) => {
  if (!game) return;
  if (e.target.closest('.gp-close')) { game.setPanel(null); return; }
  const give = e.target.closest('[data-give]'), ask = e.target.closest('[data-ask]');
  if (give || ask) { if (game.plant && give) game.plant.accept(game.local, give.dataset.give); else if (game.plant) game.plant.ask(game.local, +ask.dataset.ask); return; }
  const it = e.target.closest('.gp-item[data-i]');
  if (it && !it.classList.contains('gp-off')) game._panelPick(+it.dataset.i);
});
// right-click on a gun in the buy menu: ask the team for it
$('panel').addEventListener('contextmenu', (e) => { const it = e.target.closest('.gp-item[data-i]'), ask = it && it.querySelector('[data-ask]'); if (ask && game && game.plant && !TOUCH) game.plant.ask(game.local, +ask.dataset.ask); });
// round-end screen: vote, leave, start the next round
$('scoreboard').addEventListener('click', (e) => {
  if (!game || !game.endUp) return;
  const v = e.target.closest('[data-vote]'), sw = e.target.closest('[data-votesw]');
  if (v) game.vote.cast(v.dataset.vote);
  else if (sw) setMapVote(sw.dataset.votesw === '1');
  else if (e.target.closest('#sb-chat')) chat.open();
  else if (e.target.closest('#sb-leave')) leaveToMenu();
  else if (e.target.closest('#sb-now') && game.isHost) game.match.t = Math.min(game.match.t, 1.7);
});
function setMapVote(on) { store.set('mapVote', on); $('mapvote').checked = $('pause-mapvote').checked = on; if (game && game.isHost) game.vote.setOn(on); }
for (const id of ['mapvote', 'pause-mapvote']) { $(id).checked = store.get('mapVote', true); $(id).onchange = () => setMapVote($(id).checked); }
document.addEventListener('pointerlockchange', () => {
  if (!game) return;
  if (document.pointerLockElement === canvas) { closePauseSettings(); $('pause').style.display = 'none'; game.paused = false; }
  else if (!game.forceInput && !game.cursorFree) {
    if (document.hasFocus() && (chat.isOpen || performance.now() - chat.closedAt < 300)) { chat.close(); relock(); }   // Esc while typing only closes the chat
    else openPause();
  }
  if (document.pointerLockElement === canvas) clearInterval(pauseTimer);
});
function openPause() {
    if (!game || $('pause').style.display === 'flex') return;
    if (TOUCH && game.panelOpen) game.setPanel(null);
    game.touchOn = false;
    game.input.keys.clear(); game.input.mouseL = false; game.input.mouseR = false;
    $('pause').style.display = 'flex';
    $('pause-bots').value = game.botCount; $('pause-bots-val').textContent = game.botCount; fillRange($('pause-bots'));
    diffIdx = Math.max(0, DIFFICULTIES.indexOf(game.difficulty)); paintSeg();
    $('pause')._painted = false;
    renderPause();
    clearInterval(pauseTimer); pauseTimer = setInterval(renderPause, 1000);
}

// ---------------------------------------------------------------- pause menu (mode-aware)
let pauseTimer = 0;
const DIFF_NAMES = ['easy', 'medium', 'hard', 'legendary'];
function escHtml(t) { return String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function renderPause() {
  if (!game || $('pause').style.display !== 'flex') return;
  const online = !!game.net, host = game.isHost;
  $('pause-mode').textContent = online ? `Online · ${game.roomCode}` : 'Offline';
  $('pause-mode').classList.toggle('on', online);
  $('pause-room').textContent = online
    ? (host ? 'You are the host. You manage bots and players.' : 'The host manages bots and players.')
    : `The match keeps running while paused.`;
  $('pause-online').style.display = online ? '' : 'none';
  $('pause-bots-row').style.display = host ? '' : 'none';
  $('pause-match').style.display = host ? '' : 'none';
  if (host) $('pause-mapvote').checked = game.vote.on;
  $('pause-host-col').style.display = host ? '' : 'none';
  document.querySelector('.pause-card').classList.toggle('single', !host);
  if (online) {
    if ($('code-val')) $('code-val').textContent = game.roomCode;
    const ns = game.netStatus();
    const sig = Object.entries(ns.sig || {}).map(([k, v]) => `${k} ${v}`).join(' · ');
    $('net-status').textContent = ns.peers
      ? `Connected: ${ns.peers + 1} players, host ${ns.hostName}${ns.relayed ? `. ${ns.relayed} via relay (your network blocks direct links)` : ''}`
      : `Looking for players. Friends join with the same code. Networks: ${sig || '…'}, relay ${ns.brokers}${ns.error ? ', ' + String(ns.error).slice(0, 80) : ''}`;
  }
  if (!$('pause')._painted) { pMap = game.mapId; pMode = game.mode; pRules = { ...game.rules }; paintSel(); $('pause')._painted = true; }
  $('bots-readonly').style.display = host ? 'none' : '';
  $('bots-readonly').textContent = host ? '' : `${niceName(MODES[game.mode].name)} on ${niceName(game.map.info.name)}, set by the host. ${rulesSummary(game.mode, game.rules)}. ${game.botCount} ${DIFF_NAMES[Math.max(0, DIFFICULTIES.indexOf(game.difficulty))]} bot${game.botCount === 1 ? '' : 's'}.`;
  $('quit').textContent = online ? 'Leave room' : 'Leave match';
  if (online) {
    const rows = game.playerList();
    $('plist').innerHTML = rows.map(r => `<div class="prow">
      <span class="dot" style="background:${r.color}"></span><b>${escHtml(r.name)}</b>
      ${r.me ? '<i class="tag">You</i>' : ''}${r.host ? '<i class="tag host">Host</i>' : ''}${pfTag(r.pf)}${r.afk ? '<i class="tag afk">AFK</i>' : ''}
      <span class="ping">${r.me ? '' : (r.ping ? r.ping + 'ms' : '…')}${r.relay ? ' · relay' : ''}</span>
      ${host && !r.me ? `<button class="mini" data-act="${r.afk ? 'return' : 'afk'}" data-id="${r.id}">${r.afk ? 'Return' : 'AFK box'}</button><button class="mini red" data-act="kick" data-id="${r.id}">Kick</button>` : ''}
    </div>`).join('');
    $('plist-hint').textContent = host
      ? `The AFK box is a sealed glass room above the map. Players ${TOUCH ? 'can come back whenever they like' : 'press Enter to come back'}.`
      : (rows.length < 2 ? 'Nobody else here yet. Copy the invite link above.' : '');
  }
}
$('plist').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || !game || !game.isHost) return;
  const id = b.dataset.id;
  if (b.dataset.act === 'kick') game.kickPlayer(id);
  else game.requestAfk(id, b.dataset.act === 'afk');
  renderPause();
});
document.addEventListener('mousemove', (e) => {
  if (!game || document.pointerLockElement !== canvas) return;
  game.input.lastInput = performance.now();
  // ignore occasional giant spikes some browsers produce
  if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
  game.input.dx += e.movementX; game.input.dy += e.movementY;
});
document.addEventListener('mousedown', (e) => {
  if (!game || document.pointerLockElement !== canvas) return;
  chat.close();   // a click goes straight back to the fight
  game.input.lastInput = performance.now();
  if (e.button === 0) { game.input.mouseL = true; game.input.clickL = true; }
  if (e.button === 2) game.input.mouseR = settings.aimMode === 'tap' ? !game.input.mouseR : true;
});
document.addEventListener('mouseup', (e) => {
  if (!game) return;
  if (e.button === 0) game.input.mouseL = false;
  if (e.button === 2 && settings.aimMode !== 'tap') game.input.mouseR = false;
});
document.addEventListener('contextmenu', (e) => { if (game) e.preventDefault(); });
document.addEventListener('wheel', (e) => { if (game && document.pointerLockElement === canvas) { game.input.wheelDir = Math.sign(e.deltaY); game.input.pressed.add('wheel'); } }, { passive: true });
// ---- rebindable keys: physical key -> the logical code the game reads
let binds = loadBinds(store.get('binds', null));
let keyMap = buildMap(binds);
let rebinding = null;   // { id, slot } while waiting for a key
const DIGITS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8'];
function paintBinds() {
  $('binds').innerHTML = ACTIONS.map(a => `<div class="bind"><span>${a.label}</span>${[0, 1].map(i => {
    const c = binds[a.id][i], wait = rebinding && rebinding.id === a.id && rebinding.slot === i;
    return `<button type="button" class="kb${wait ? ' wait' : ''}${c && RISKY.has(c) ? ' risky' : ''}${c ? '' : ' empty'}" data-id="${a.id}" data-slot="${i}">${wait ? 'Press a key' : c ? keyName(c) : '+'}</button>`;
  }).join('')}</div>`).join('') + '<div class="bind fixed"><span>Fire / aim</span><button type="button" class="kb" disabled>LMB</button><button type="button" class="kb" disabled>RMB</button></div>';
  const risky = ACTIONS.some(a => binds[a.id].some(c => RISKY.has(c)));
  $('binds-warn').textContent = risky ? 'Ctrl, Alt and Meta clash with browser shortcuts (Ctrl+W closes the tab). Turn on fullscreen shortcut lock under General to use them safely.' : '';
}
function setBind(id, slot, code) {
  if (code) for (const a of ACTIONS) binds[a.id] = binds[a.id].map(c => (c === code ? null : c));   // a key does one thing
  const cur = [...binds[id]]; cur[slot] = code; binds[id] = cur;
  for (const a of ACTIONS) { binds[a.id] = binds[a.id].filter(Boolean); }
  store.set('binds', binds); keyMap = buildMap(binds); paintBinds(); applyKeyLabels();
}
$('binds').addEventListener('click', (e) => {
  const b = e.target.closest('.kb'); if (!b || b.disabled) return;
  rebinding = { id: b.dataset.id, slot: Math.min(+b.dataset.slot, binds[b.dataset.id].length) }; paintBinds();
});
$('binds-reset').onclick = () => { binds = loadBinds(null); store.set('binds', binds); keyMap = buildMap(binds); rebinding = null; paintBinds(); applyKeyLabels(); };
document.addEventListener('keydown', (e) => {
  if (!rebinding) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.code === 'Escape') { rebinding = null; paintBinds(); return; }
  if (e.code === 'Backspace' || e.code === 'Delete') { const r = rebinding; rebinding = null; setBind(r.id, r.slot, null); return; }
  const r = rebinding; rebinding = null; setBind(r.id, r.slot, e.code);
}, true);
paintBinds(); applyKeyLabels();
function applyKeyLabels() {
  const labels = {};
  for (const a of ACTIONS) labels[a.id] = binds[a.id] && binds[a.id][0] ? keyName(binds[a.id][0]) : '—';
  if (TOUCH) Object.assign(labels, { use: 'Use', buy: 'Bag', blink: 'Blink', reload: 'Reload', drop: 'Bomb', jump: 'Jump' });
  setPanelKey(TOUCH ? null : labels.buy);
  const kb = (...ids) => ids.map(id => `<kbd>${escHtml(labels[id])}</kbd>`).join('');
  $('pause-keys').innerHTML = [['Jump, double jump, wall jump', kb('jump')], ['Slide / crouch', kb('crouch')], ['Reload', kb('reload')], ['Frag, smoke, flash grenade', kb('grenade', 'smoke', 'flash')], ['Blink disc, again to warp', kb('blink')], ['Quick melee', kb('quickknife')], ['Loadout / buy menu', kb('buy')], ['Scoreboard, map', kb('scores', 'map')], ['Text chat (Tab: all / team)', kb('chat')]].map(([t, k]) => `<div><span>${t}</span>${k}</div>`).join('');
  if (game) game.hud.setKeys(labels);
}

const gameKeys = new Set(['Space', 'Tab', ...DIGITS, 'Enter']);
document.addEventListener('keydown', (e) => {
  if (!game || rebinding) return;
  if (e.code === 'Escape' && game.panelOpen) { e.preventDefault(); game.setPanel(null); return; }
  if (e.code === 'Escape' && game.endUp && $('pause').style.display !== 'flex') { e.preventDefault(); openPause(); return; }
  if (e.code === 'Escape' && document.pointerLockElement) document.exitPointerLock();
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
  const code = keyMap.get(e.code) || ((game.panelOpen || game.endUp) && DIGITS.includes(e.code) ? e.code : null);
  if (code || gameKeys.has(e.code) || e.ctrlKey || e.metaKey) e.preventDefault();
  if (!code) return;
  if (code === 'KeyY') { if (!e.repeat && $('pause').style.display !== 'flex') chat.open(); return; }
  game.input.lastInput = performance.now();
  if (!e.repeat) game.input.pressed.add(code);
  game.input.keys.add(code);
});
document.addEventListener('keyup', (e) => { if (!game) return; const code = keyMap.get(e.code); if (code) game.input.keys.delete(code); });
// safety net: Ctrl+W etc. during a match asks before leaving
window.addEventListener('beforeunload', (e) => { if (game && !game.forceInput) { e.preventDefault(); e.returnValue = ''; } });
window.addEventListener('blur', () => { if (game) { game.input.keys.clear(); game.input.mouseL = false; } });

// ---------------------------------------------------------------- phones and tablets
if (TOUCH) {
  touch = new TouchControls(DEVICE, store, {
    getGame: () => game,
    pause: () => openPause(),
    chat: () => chat.open(),
    // a mouse or keyboard joined in: no more assists this match, and the others see a PC player
    onForeignInput: () => { if (!game) return; game.local.pf = 'p'; game.lastHello = 0; game.hud.feedText('Mouse or keyboard detected: aim assist is off for this match', '#ffd60a'); },
  });
  const o = touch.opt, range = (id, key, fmt) => { const el = $(id), p = () => { $(id + '-val').textContent = fmt(o[key]); fillRange(el); }; el.value = o[key]; el.oninput = () => { touch.set(key, +el.value); p(); }; p(); };
  range('t-sens', 'sens', v => v.toFixed(2)); range('t-ads', 'adsSens', v => v.toFixed(2)); range('t-op', 'opacity', v => Math.round(v * 100) + '%');
  const paintFire = () => $('t-fire').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === o.fireMode));
  const paintAimT = () => $('t-aim').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === o.aimMode));
  $('t-aim').onclick = (e) => { const b = e.target.closest('button'); if (b) { touch.set('aimMode', b.dataset.v); paintAimT(); } }; paintAimT();
  $('t-fire').onclick = (e) => { const b = e.target.closest('button'); if (b) { touch.set('fireMode', b.dataset.v); paintFire(); } }; paintFire();
  for (const [id, key] of [['t-assist', 'assist'], ['t-auto', 'autoFire']]) {
    const el = $(id); el.checked = DEVICE.phone && o[key]; el.onchange = () => { if (DEVICE.phone) touch.set(key, el.checked); };
    if (!DEVICE.phone) { el.disabled = true; $(id + '-row').classList.add('na'); $(id + '-s').textContent = 'Phones only'; }
  }
  $('t-edit').onclick = () => touch.edit(true);
  $('invert-t').textContent = 'Invert vertical look'; $('invert-s').textContent = 'Dragging up looks down';
  // leaving the browser freezes the page, so a hosting phone hands the match over first
  let hid = 0;
  const away = () => { if (hid) return; hid = performance.now(); if (game) { touch.reset(); if (game.net) game.handOver(); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) away(); else { if (game && performance.now() - hid > 1500) { game.wokeUp(); game.input.lastInput = performance.now(); openPause(); } hid = 0; last = performance.now(); } });
  window.addEventListener('pagehide', away);
  // swiping out of full screen on Android opens the pause menu, Resume goes back in
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && game && game.touchOn) openPause(); });
  for (const t of ['gesturestart', 'dblclick']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });   // no zooming
  // Play stays in reach while you scroll through modes and maps
  const quick = $('m-play'), solo = () => !document.querySelector('.start-body[data-s="solo"]').hidden;
  quick.onclick = () => $(solo() ? 'play-bots' : 'play-online').click();
  const seen = new Set(), paintQuick = () => { quick.classList.toggle('off', seen.size > 0 || page !== 'play'); quick.firstElementChild.textContent = solo() ? 'Play' : $('online-label').textContent; };
  const io = new IntersectionObserver((es) => { for (const e of es) seen[e.isIntersecting ? 'add' : 'delete'](e.target); paintQuick(); });
  io.observe($('play-bots')); io.observe($('play-online'));
  document.addEventListener('click', () => setTimeout(paintQuick, 0));
  const app = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone;
  if (DEVICE.iphone && !app) $('ios-tip').hidden = false;
}

watchView(TOUCH, () => { if (touch) touch.resize(); if (game) game.onResize(); });

// ---------------------------------------------------------------- dynamic resolution
// Keeps the frame rate at the display's refresh rate by lowering the internal resolution (never
// below 65%) when the GPU can't keep up. If lowering it doesn't help, the CPU is the limit and it backs off.
const dyn = { ms: [], refresh: 1000 / 60, n: 0, sum: 0, t0: 0, prevAvg: null, hold: 0, raiseHold: 0, dir: 0 };
function measureRefresh(d) {
  if (!(d > 2 && d < 60)) return;
  dyn.ms.push(d);
  if (dyn.ms.length >= 90) { const m = dyn.ms.sort((a, b) => a - b)[Math.floor(dyn.ms.length * 0.3)]; dyn.refresh = Math.max(3.5, Math.min(dyn.refresh, m)); dyn.ms = []; }
}
function setDyn(k) { settings._dyn = Math.round(k * 100) / 100; renderer.setPixelRatio(pixelRatio(settings)); if (game) game.onResize(); }
function dynTick(d, now) {
  if (!settings.dynRes || params.has('test') || !game || game.paused || document.hidden) { dyn.n = dyn.sum = 0; dyn.t0 = now; return; }
  if (d > 80) return;                                        // a hitch, not the steady state
  dyn.n++; dyn.sum += d;
  if (now - dyn.t0 < 1600) return;
  const avg = dyn.sum / dyn.n, slow = avg > dyn.refresh * 1.13; dyn.n = dyn.sum = 0; dyn.t0 = now;
  if (dyn.dir < 0 && dyn.prevAvg && avg > dyn.prevAvg * 0.965) { dyn.hold = now + 30000; dyn.dir = 0; setDyn(Math.min(1, settings._dyn + 0.1)); return; }   // no gain: CPU-bound
  if (dyn.dir > 0 && slow) { dyn.raiseHold = now + 60000; dyn.dir = 0; setDyn(Math.max(0.65, settings._dyn - 0.05)); return; }
  dyn.dir = 0; dyn.prevAvg = avg;
  if (slow && settings._dyn > 0.651 && now > dyn.hold) { dyn.dir = -1; setDyn(Math.max(0.65, settings._dyn - 0.1)); }
  else if (!slow && avg < dyn.refresh * 1.04 && settings._dyn < 1 && now > dyn.raiseHold) { dyn.dir = 1; setDyn(Math.min(1, settings._dyn + 0.05)); }
}

// ---------------------------------------------------------------- loop
let lastRaf = performance.now();
let fpsFrames = 0, fpsT = performance.now(), worst = 0, lastT = 0;
function frame(t = performance.now()) {
  requestAnimationFrame(frame);
  lastRaf = performance.now();
  measureRefresh(t - lastT); dynTick(t - lastT, t); lastT = t;
  fpsFrames++; worst = Math.max(worst, t - last);
  if (t - fpsT > 500) { if (settings.showFps && game) $('fps').textContent = `${Math.round(fpsFrames * 1000 / (t - fpsT))} FPS · ${worst.toFixed(0)}ms${settings._dyn < 1 ? ' · ' + Math.round(settings._dyn * 100) + '%' : ''}`; fpsFrames = 0; fpsT = t; worst = 0; }
  // rAF timestamps can trail performance.now() used by the fallback timer, so clamp at 0
  // step by the display's own frame times: they are evenly spaced, so motion is too
  const dt = Math.max(0, Math.min(0.1, (t - last) / 1000)); last = Math.max(last, t);
  if (!game) return;
  const reps = window.__speed || 1;   // tests only: run the sim faster than it renders
  for (let i = 0; i < reps; i++) { if (touch) touch.tick(dt); game.update(dt); }
  game.render();
}
requestAnimationFrame(frame);
// Browsers pause requestAnimationFrame in background tabs. Keep the simulation and
// networking alive (important when the host alt-tabs) with a slower timer loop.
setInterval(() => {
  const n = performance.now();
  if (!game || n - lastRaf < 150) return;
  const dt = Math.max(0, Math.min(0.1, (n - last) / 1000)); last = n;
  game.update(dt);
}, 50);

// auto-start hooks for automated testing
if (params.has('test')) {
  window.__THREE = THREE;
  window.__start = (mode) => start(mode); window.__pause = openPause; window.__chat = chat;
  window.__preview = preview;
  window.__acct = accounts;
  window.__mods = { stepMovement, makeMoveState, emptyInput };
  window.__t = { GUNS, WEAPONS, MELEE, SLOTS, attachmentsFor, effectiveWeapon, ICONS, profile, xpForLevel, finishNow: () => finishNow };
}
