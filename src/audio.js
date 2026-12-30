// Sound playback. Samples are synthesised once (synth.js) and played through three buses:
// effects (with a little shared room reverb), interface and ambience, all into one limiter.
import { SOUNDS, SURFACES, SR, windBed } from './synth.js';

let ctx = null, master = null, sfxBus = null, uiBus = null, ambBus = null, wetGun = null, wetSoft = null, wetMul = null;
let volume = 0.6, uiVol = 0.6, ambVol = 0.5, voices = 0;
const MAX_VOICES = 56;

// ---------------------------------------------------------------- sample bank (built lazily, warmed up while idle)
const bank = new Map(), queue = [];
function samples(name) {
  let b = bank.get(name);
  if (!b) {
    const S = SOUNDS[name]; if (!S) return null;
    b = Array.from({ length: S.v }, (_, i) => { const d = S.make(i + 1), ch = d.ch || [d], a = new AudioBuffer({ length: ch[0].length, numberOfChannels: ch.length, sampleRate: SR }); ch.forEach((x, c) => a.copyToChannel(x, c)); return a; });   // { ch: [left, right] } = stereo
    bank.set(name, b);
  }
  return b;
}
// render a couple of sounds per idle slice, so the first shot of a match never hitches
export function warmAudio() {
  if (queue.length || bank.size > 40) return;
  queue.push(...Object.keys(SOUNDS).filter(k => !bank.has(k)));
  const idle = window.requestIdleCallback || ((fn) => setTimeout(() => fn({ timeRemaining: () => 8 }), 30));
  const step = (dl) => { do { const k = queue.shift(); if (!k) return; try { samples(k); } catch { } } while (dl.timeRemaining() > 6); idle(step); };
  idle(step);
}

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.14;
    lim.connect(ctx.destination);
    const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    master = gain(volume, lim); sfxBus = gain(0.72, master); uiBus = gain(uiVol, master); ambBus = gain(ambVol, master);
    // one small room shared by everything: short, dark, quiet
    const len = Math.floor(0.9 * ctx.sampleRate), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let y = 0; for (let i = 0; i < len; i++) { const t = i / ctx.sampleRate; y += ((Math.random() * 2 - 1) - y) * (0.55 * Math.exp(-t * 3) + 0.08); d[i] = y * Math.exp(-t * 6.5) * Math.min(1, t * 160); } }
    const conv = ctx.createConvolver(); conv.buffer = ir;
    wetMul = gain(1, master); conv.connect(wetMul);
    wetGun = gain(0.26, conv); wetSoft = gain(0.09, conv);
    setSpace(space); if (ambWant) startAmbience(ambWant);
  } catch (e) { console.warn('no audio', e); ctx = null; }
}
export function setVolume(v) { volume = v; if (master) master.gain.value = v; }
export function setUiVolume(v) { uiVol = v; if (uiBus) uiBus.gain.value = v; }
export function setAmbVolume(v) { ambVol = v; if (ambBus) ambBus.gain.value = v; }
// how much the room answers back: 1 = streets, higher indoors
let space = 1;
export function setSpace(k) { space = k; if (wetMul) wetMul.gain.value = k; }

const L = { x: 0, y: 0, z: 0, rx: 1, rz: 0, fx: 0, fz: -1 };
export function setListener(x, y, z, yaw) { L.x = x; L.y = y; L.z = z; L.rx = Math.cos(yaw); L.rz = -Math.sin(yaw); L.fx = -Math.sin(yaw); L.fz = -Math.cos(yaw); }

// ---------------------------------------------------------------- voices
// pos null = your own sound (dry, centred). Others lose level, then treble, with distance and when behind you.
function play(name, pos = null, { max = 60, gain = 1, rate = 1, vary = 0.03, wet = null, at = 0, bus = null } = {}) {
  if (!ctx || ctx.state !== 'running' || voices >= MAX_VOICES) return;
  let g = gain, pan = 0, cut = 0;
  if (pos) {
    const dx = pos[0] - L.x, dy = pos[1] - L.y, dz = pos[2] - L.z, d = Math.hypot(dx, dy, dz);
    if (d >= max) return;
    g *= Math.pow(1 - d / max, 1.6); if (g < 0.004) return;
    if (d > 0.1) {
      pan = Math.max(-1, Math.min(1, (dx * L.rx + dz * L.rz) / d)) * 0.8;
      const behind = Math.max(0, -(dx * L.fx + dz * L.fz) / d);
      cut = (900 + 17000 * Math.pow(1 - d / max, 2.4)) * (1 - behind * 0.45);
    }
  }
  const set = samples(name); if (!set) return;
  const src = ctx.createBufferSource(), amp = ctx.createGain();
  src.buffer = set[set.length > 1 ? Math.floor(Math.random() * set.length) : 0];
  src.playbackRate.value = rate * (1 + (Math.random() - 0.5) * 2 * vary);
  amp.gain.value = g;
  let out = src;
  if (cut && cut < 15000) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; f.Q.value = 0.4; out.connect(f); out = f; }
  out.connect(amp); out = amp;
  if (pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; out.connect(p); out = p; }
  out.connect(bus || sfxBus); if (wet) out.connect(wet);
  voices++; src.onended = () => { voices--; out.disconnect(); };
  src.start(ctx.currentTime + at);
}
const near = new Map();   // the same feedback sound twice in one frame (pellets) plays once
function once(name, ms, opts) { const n = performance.now(); if (n - (near.get(name) || 0) < ms) return; near.set(name, n); play(name, null, opts); }
const surf = (s) => (SURFACES.includes(s) ? s : 'stone');

// ---------------------------------------------------------------- interface
export function uiSound(kind) {
  if (uiVol <= 0) return;
  if (!ctx) { if (kind === 'hover') return; initAudio(); }   // browsers only allow sound after a click
  if (!ctx) return;
  const go = () => play('ui_' + kind, null, { bus: uiBus, vary: kind === 'hover' ? 0.02 : 0 });
  if (ctx.state === 'running') go(); else if (kind !== 'hover') ctx.resume().then(go, () => { });
}

// ---------------------------------------------------------------- ambience: a looping bed plus occasional one-shots
const BEDS = {
  town: { bed: { lo: 160, hi: 620, g: 0.5, hiss: 0.012 }, shots: ['amb_bird'], every: [2.5, 8], gain: 0.16 },
  desert: { bed: { lo: 130, hi: 800, g: 0.8, hiss: 0.02 }, shots: ['amb_creak'], every: [12, 26], gain: 0.08 },
  hall: { bed: { lo: 90, hi: 220, g: 0.5, hum: 0.05 }, shots: ['amb_clank'], every: [10, 24], gain: 0.1 },
  snow: { bed: { lo: 150, hi: 900, g: 0.85, hiss: 0.014 }, shots: ['amb_creak'], every: [14, 30], gain: 0.08 },
  coast: { bed: { lo: 180, hi: 560, g: 0.32, hiss: 0.008, sea: 0.5 }, shots: ['amb_gull'], every: [7, 18], gain: 0.11 },
  pines: { bed: { lo: 120, hi: 460, g: 0.6, hiss: 0.01 }, shots: ['amb_cricket', 'amb_cricket', 'amb_cricket', 'amb_owl'], every: [1.4, 5], gain: 0.13 },
};
let ambWant = null, amb = null;
export function setAmbience(kind) { ambWant = kind; if (ctx) startAmbience(kind); }
function startAmbience(kind) {
  if (amb && amb.kind === kind) return;
  if (amb) { const a = amb; clearTimeout(a.timer); a.g.gain.setTargetAtTime(0, ctx.currentTime, 0.4); setTimeout(() => { try { a.src.stop(); a.g.disconnect(); } catch { } }, 1800); amb = null; }
  const B = BEDS[kind]; if (!B) return;
  const w = windBed(10, B.bed), b = new AudioBuffer({ length: w.ch[0].length, numberOfChannels: 2, sampleRate: w.sr }); w.ch.forEach((d, i) => b.copyToChannel(d, i));
  const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = b; src.loop = true; g.gain.value = 0; g.connect(ambBus); src.connect(g); src.start(); g.gain.setTargetAtTime(0.5, ctx.currentTime, 0.8);
  amb = { kind, src, g, timer: 0 };
  const next = () => { amb.timer = setTimeout(() => {
    if (!amb || amb.kind !== kind) return;
    if (ctx.state === 'running' && !document.hidden) { const a = Math.random() * 6.283, d = 14 + Math.random() * 16; play(B.shots[Math.floor(Math.random() * B.shots.length)], [L.x + Math.cos(a) * d, L.y + 5, L.z + Math.sin(a) * d], { max: 60, gain: B.gain * 5, vary: 0.08, wet: wetGun, bus: ambBus }); }
    next();
  }, (B.every[0] + Math.random() * (B.every[1] - B.every[0])) * 1000); };
  next();
}

// ---------------------------------------------------------------- the game's sounds
const LOUD = { rifle: 0.62, burst: 0.62, brute: 0.72, lmg: 0.62, smg: 0.5, mpistol: 0.46, pistol: 0.56, hcannon: 0.82, dmr: 0.78, sniper: 0.95, shotgun: 0.9, autosg: 0.76 };
const HEAVY = new Set(['sniper', 'dmr', 'hcannon', 'brute', 'shotgun', 'autosg']);
export const sfx = {
  // low = how empty the magazine is (0..1): the last rounds click higher and higher
  shot(weapon, pos, suppressed = false, low = 0) {
    if (suppressed) play(HEAVY.has(weapon) ? 'supHeavy' : 'sup', pos, { max: 35, gain: 0.55, wet: wetSoft });
    else play(GUN(weapon), pos, { max: 90, gain: LOUD[weapon] || 0.6, vary: 0.022, wet: wetGun });
    if (low > 0) play('dry', null, { gain: 0.25 + low * 0.35, rate: 1 + low * 0.5, vary: 0 });
  },
  dry() { play('dry', null, { gain: 0.7 }); },
  reload(pos, weapon = 'rifle', dur = 1.5) {
    if (weapon === 'shotgun') { play('rack', pos, { max: 20, gain: 0.5, rate: 0.85 }); return; }
    const r = weapon === 'lmg' || weapon === 'sniper' ? 0.82 : SMALL.has(weapon) ? 1.18 : 1, o = { max: 20, wet: wetSoft };
    play('magOut', pos, { ...o, gain: 0.6, rate: r, at: dur * 0.16 });
    play('magIn', pos, { ...o, gain: 0.75, rate: r, at: dur * 0.58 });
    if (weapon !== 'sniper') play('rack', pos, { ...o, gain: 0.65, rate: r, at: dur * 0.78 });
  },
  pump() { play('pumpBack', null, { gain: 0.7, at: 0.05 }); play('pumpFwd', null, { gain: 0.75, at: 0.27 }); },
  // screwing a silencer on or off
  twist(on, dur) { play('rustle', null, { gain: 0.45, at: 0.05 }); for (let i = 0; i < 4; i++) play('key', null, { gain: 0.4, rate: (on ? 0.8 : 1.1) + i * (on ? 0.09 : -0.09), at: dur * (0.24 + i * 0.1) }); play('magIn', null, { gain: 0.35, rate: on ? 1.5 : 1.2, at: dur * 0.64 }); },
  shell() { play('shell', null, { gain: 0.7 }); },
  bolt() { play('rack', null, { gain: 0.6, rate: 0.9, at: 0.08 }); play('pumpFwd', null, { gain: 0.5, rate: 1.25, at: 0.24 }); },
  inspect(melee) {
    if (melee === 'sticks') { play('rustle', null, { gain: 0.4, at: 0.05 }); play('tok', null, { gain: 0.5, at: 0.44, vary: 0.03 }); play('tok', null, { gain: 0.55, at: 0.79, vary: 0.03 }); play('swing_sticks', null, { gain: 0.3, at: 1.25 }); return; }
    if (melee === 'katana') { play('draw_katana', null, { gain: 0.3, at: 0.55, rate: 1.2 }); play('swing_katana', null, { gain: 0.4, at: 1.68 }); return; }
    play('rustle', null, { gain: 0.6, at: 0.08 }); if (melee) play('swing', null, { gain: 0.25, at: 0.6 }); else play('rack', null, { gain: 0.3, rate: 1.1, at: 1.35 });
  },
  draw(weapon, melee) { if (weapon === 'knife' && SOUNDS['draw_' + melee]) { play('draw_' + melee, null, { gain: 0.55 }); return; } play('draw', null, { gain: 0.6, rate: weapon === 'knife' ? 1.35 : HEAVY.has(weapon) || weapon === 'lmg' ? 0.85 : 1 }); },
  aim() { play('aim', null, { gain: 0.6 }); },
  hit(head) { if (head) once('head', 30, { gain: 0.55, vary: 0.01 }); else once('hit', 24, { gain: 0.75, vary: 0.02 }); },
  kill() { play('kill', null, { gain: 0.75, vary: 0 }); },
  hurt() { once('hurt', 40, { gain: 0.6 }); },
  heart(rate = 1) { play('heart', null, { gain: 0.55, rate, vary: 0 }); },
  whiz(pos) { play('whiz', pos, { max: 14, gain: 0.7, vary: 0.12 }); },
  jump(pos) { play('jump', pos, { max: 25, gain: 0.4 }); },
  djump(pos) { play('djump', pos, { max: 30, gain: 0.5 }); },
  land(pos, k = 1, s) { if (k < 0.3) { sfx.step(pos, s); return; } play('land_' + surf(s), pos, { max: 25, gain: Math.min(0.75, 0.5 * k), wet: wetSoft }); },
  step(pos, s) { play('step_' + surf(s), pos, { max: 20, gain: pos ? 0.42 : 0.2, vary: 0.07, wet: wetSoft }); },
  wallrun(pos) { play('wallrun', pos, { max: 25, gain: 0.5 }); },
  walljump(pos) { play('walljump', pos, { max: 30, gain: 0.5 }); },
  wallstep(pos) { play('wallstep', pos, { max: 18, gain: pos ? 0.5 : 0.25, vary: 0.08, wet: wetSoft }); },
  slide(pos) { play('slide', pos, { max: 25, gain: 0.5 }); },
  pad(pos) { play('pad', pos, { max: 40, gain: 0.5 }); },
  throw(pos) { play('throw', pos, { max: 20, gain: 0.55 }); },
  bounce(pos) { play('bounce', pos, { max: 25, gain: 0.6, vary: 0.08, wet: wetSoft }); },
  boom(pos) { play('boom', pos, { max: 120, gain: 1.15, wet: wetGun }); },
  smoke(pos) { play('smoke', pos, { max: 45, gain: 0.8, wet: wetSoft }); },
  flash(pos) { play('flash', pos, { max: 90, gain: 1, wet: wetGun }); },
  // a flash went off in your face: everything goes quiet behind a ringing in the ears, then comes back
  deafen(k) {
    if (!ctx) return; play('ringing', null, { gain: 0.16 + 0.3 * k, vary: 0, bus: uiBus });
    const g = sfxBus.gain, t = ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(0.72 * (1 - 0.75 * k), t); g.setValueAtTime(0.72 * (1 - 0.75 * k), t + 0.9 * k); g.linearRampToValueAtTime(0.72, t + 0.9 * k + 1.4);
  },
  bigBoom(pos) { play('bigBoom', pos, { max: 160, gain: 1.4, wet: wetGun, vary: 0 }); },
  door(pos, closing) { play('door', pos, { max: 45, gain: 0.8, rate: closing ? 0.95 : 1.08, wet: wetGun }); },
  shatter(pos) { play('shatter', pos, { max: 50, gain: 0.75, wet: wetSoft }); },
  crumble(pos) { play('crumble', pos, { max: 70, gain: 0.85, wet: wetSoft }); },
  blink(pos) { play('blink', pos, { max: 40, gain: 0.6, wet: wetSoft }); },
  // kind: knife, katana, sticks or claws
  swing(pos, kind) { play(SOUNDS['swing_' + kind] ? 'swing_' + kind : 'swing', pos, { max: 20, gain: kind === 'katana' ? 0.72 : 0.6, vary: 0.06 }); },
  stab(pos, kind) { play(SOUNDS['hit_' + kind] ? 'hit_' + kind : 'stab', pos, { max: 25, gain: 0.8, wet: wetSoft }); },
  clang(pos, kind, s) { if (kind === 'sticks') play('tok', pos, { max: 25, gain: 0.55, vary: 0.05, wet: wetSoft }); else if (s === 'stone' || s === 'metal') play('clang', pos, { max: 25, gain: kind === 'katana' ? 0.45 : 0.35, rate: kind === 'katana' ? 0.88 : 1.12, wet: wetSoft }); else play('thunk', pos, { max: 20, gain: 0.5, vary: 0.06, wet: wetSoft }); },
  tap(k = 1) { play('tok', null, { gain: 0.35 * k, vary: 0.05, wet: wetSoft }); },
  beep(pos, k = 1) { play('beep', pos, { max: 45, gain: 0.7, rate: 1 + (1 - k) * 0.32, vary: 0 }); },
  plantStart(pos) { play('arm', pos || null, { max: 30, gain: 0.7 }); },
  plantTick() { play('key', null, { gain: 0.7, vary: 0.04 }); },
  planted() { play('planted', null, { gain: 0.7, vary: 0 }); },
  defused() { play('defused', null, { gain: 0.8, vary: 0 }); },
  tick() { play('tick', null, { gain: 0.6, vary: 0 }); },
  go() { play('go', null, { gain: 0.7, vary: 0 }); },
  streak() { play('streak', null, { gain: 0.65, vary: 0 }); },
  levelUp() { play('level', null, { gain: 0.7, vary: 0 }); },
  medal() { play('medal', null, { gain: 0.65, vary: 0 }); },
  pickup() { play('pickup', null, { gain: 0.65, vary: 0 }); },
  alert() { play('alert', null, { gain: 0.7, vary: 0 }); },
  win() { play('win', null, { gain: 0.8, vary: 0 }); },
  lose() { play('lose', null, { gain: 0.75, vary: 0 }); },
};
const SMALL = new Set(['pistol', 'mpistol', 'smg', 'hcannon']);
function GUN(w) { return SOUNDS['gun_' + w] ? 'gun_' + w : 'gun_rifle'; }
