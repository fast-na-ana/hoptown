// Sound playback. Samples are synthesised once (synth.js) and played through three buses:
// effects (with a little shared room reverb), interface, ambience and music, all into one limiter.
import { SOUNDS, SURFACES, SR, TAIL, windBed } from './synth.js';
import { render as renderMusic, TRACKS } from './music.js';

let ctx = null, master = null, sfxBus = null, uiBus = null, ambBus = null, musBus = null, wetGun = null, wetSoft = null, wetMul = null;
let volume = 0.6, uiVol = 0.6, ambVol = 0.5, musVol = 0.5, voices = [];
const MAX_VOICES = 72, MUSIC = 0.42;

// ---------------------------------------------------------------- sample bank
// A background thread computes everything while you are in the menu. Whatever is needed before it is done, or if the
// browser has no such threads, is computed on the spot or in idle moments.
const bank = new Map(), queue = [];
const toBuffer = ({ ch, sr = SR }) => { const a = new AudioBuffer({ length: ch[0].length, numberOfChannels: ch.length, sampleRate: sr }); ch.forEach((d, c) => a.copyToChannel(d, c)); return a; };
function samples(name) {
  let b = bank.get(name);
  if (!b) {
    const S = SOUNDS[name]; if (!S) return null;
    b = Array.from({ length: S.v }, (_, i) => { const d = S.make(i + 1); return toBuffer(d.ch ? d : { ch: [d] }); });   // { ch: [left, right] } = stereo
    bank.set(name, b);
  }
  return b;
}
let worker, warmed = false;
function startWorker() {
  if (worker !== undefined) return worker;
  worker = null;
  const tag = document.querySelector('script[src*="dist/game.js"]'); if (!tag) return null;
  try {
    worker = new Worker(tag.src.replace('game.js', 'soundworker.js'), { type: 'module' });
    worker.onmessage = ({ data: { name, music, variant, out } }) => { if (music) gotTrack(music, variant, out[0]); else if (!bank.has(name)) bank.set(name, out.map(toBuffer)); };
    worker.onerror = () => { worker = null; idleRest(); for (const k in tracks) if (!tracks[k].buf) idleTrack(k); };
  } catch { worker = null; }
  return worker;
}
export function warmAudio() {
  if (warmed) return; warmed = true;
  const names = Object.keys(SOUNDS), first = (k) => (/^ui_|^go|^tick/.test(k) ? 0 : /^gun_|^tail|^step/.test(k) ? 1 : /^add_|^core_|^sil_/.test(k) ? 3 : 2);
  queue.push(...names.sort((a, b) => first(a) - first(b)));
  if (startWorker()) for (const name of queue) worker.postMessage({ name }); else idleRest();
  for (const k in TRACKS) nextTrack(k);
}
const idle = (fn) => (window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 8 }), 30)))(fn);
function idleRest() { const step = (dl) => { do { const k = queue.shift(); if (!k) return; try { samples(k); } catch { } } while (dl.timeRemaining() > 6); idle(step); }; idle(step); }

// ---------------------------------------------------------------- music: one track of each kind is kept ready
const tracks = {}; let playing = null, wanted = null;
function nextTrack(kind) {
  const n = TRACKS[kind], was = tracks[kind] ? tracks[kind].variant : Math.floor(Math.random() * n) - 1;
  tracks[kind] = { variant: (was + 1) % n, buf: null };
  if (startWorker()) worker.postMessage({ music: kind, variant: tracks[kind].variant }); else idleTrack(kind);
}
function idleTrack(kind) { const T = tracks[kind], g = renderMusic(kind, T.variant), step = () => { const r = g.next(); if (r.done) gotTrack(kind, T.variant, r.value); else idle(step); }; idle(step); }
function gotTrack(kind, variant, out) { const T = tracks[kind]; if (!T || T.variant !== variant || T.buf) return; T.buf = toBuffer(out); if (wanted && wanted.kind === kind) { const w = wanted; wanted = null; if (performance.now() - w.t < 1500) startMusic(kind, 0); } }
function startMusic(kind, delay = 0) {
  if (!ctx || musVol <= 0) return; stopMusic(0.3);
  const T = tracks[kind]; if (!T) { nextTrack(kind); }
  if (!tracks[kind].buf) { wanted = { kind, t: performance.now() }; return; }
  const src = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime + delay; src.buffer = tracks[kind].buf;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.25); src.connect(g); g.connect(musBus); src.start(t);
  const me = playing = { src, g, t }; src.onended = () => { g.disconnect(); if (playing === me) playing = null; };
  nextTrack(kind);
}
// the next round is starting: let the music go
export function stopMusic(fade = 1.1) {
  wanted = null; if (!playing || !ctx) return; const { src, g, t } = playing; playing = null;
  if (ctx.currentTime <= t) { try { src.stop(); } catch { } return; }
  g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setTargetAtTime(0, ctx.currentTime, fade / 4); src.stop(ctx.currentTime + fade * 1.5);
}
// for rendering to a file: compute the first track of every kind right now
export function musicNow(pick = 0) { for (const k in TRACKS) { const variant = pick % TRACKS[k], g = renderMusic(k, variant); let r; do r = g.next(); while (!r.done); tracks[k] = { variant, buf: toBuffer(r.value) }; } }

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.14;
    lim.connect(ctx.destination);
    const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    master = gain(volume, lim); sfxBus = gain(0.72, master); uiBus = gain(uiVol, master); ambBus = gain(ambVol, master); musBus = gain(musVol * MUSIC, master);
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
export function setMusicVolume(v) { musVol = v; if (musBus) musBus.gain.value = v * MUSIC; if (v <= 0) stopMusic(0.1); }
export function setAmbVolume(v) { ambVol = v; if (ambBus) ambBus.gain.value = v; }
// how much the room answers back: 1 = streets, higher indoors
let space = 1;
export function setSpace(k) { space = k; if (wetMul) wetMul.gain.value = k; }

const L = { x: 0, y: 0, z: 0, rx: 1, rz: 0, fx: 0, fz: -1 };
export function setListener(x, y, z, yaw) { L.x = x; L.y = y; L.z = z; L.rx = Math.cos(yaw); L.rz = -Math.sin(yaw); L.fx = -Math.sin(yaw); L.fz = -Math.cos(yaw); }

// ---------------------------------------------------------------- voices
// pos null = your own sound (dry, centred). Others lose level, then treble, with distance and when behind you.
const busy = () => { const t = ctx.currentTime; if (voices.length > 24) voices = voices.filter(e => e > t); return voices.length; };   // when each playing sound ends
function play(name, pos = null, { max = 60, gain = 1, rate = 1, vary = 0.03, wet = null, at = 0, bus = null } = {}) {
  if (!ctx || ctx.state !== 'running' || busy() >= MAX_VOICES) return;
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
  if (pos) { amp.channelCount = 1; amp.channelCountMode = 'explicit'; }   // a sound out in the world comes from one spot: no stereo width that would blur its direction
  let out = src;
  if (cut && cut < 15000) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; f.Q.value = 0.4; out.connect(f); out = f; }
  out.connect(amp); out = amp;
  if (pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; out.connect(p); out = p; }
  out.connect(bus || sfxBus); if (wet) out.connect(wet);
  voices.push(ctx.currentTime + at + src.buffer.duration / src.playbackRate.value); src.onended = () => out.disconnect();
  src.start(ctx.currentTime + at);
}
const near = new Map();   // the same feedback sound twice in one frame (pellets) plays once
function once(name, ms, opts) { const n = performance.now(); if (n - (near.get(name) || 0) < ms) return; near.set(name, n); play(name, null, opts); }
const surf = (s) => (SURFACES.includes(s) ? s : 'stone');

// ---------------------------------------------------------------- interface
// step: where the button sits in its row or list, so moving along a menu plays a little scale
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16];
export function uiSound(kind, step = 0) {
  if (uiVol <= 0) return;
  if (!ctx) { if (kind === 'hover') return; initAudio(); }   // browsers only allow sound after a click
  if (!ctx) return;
  const go = () => play('ui_' + kind, null, { bus: uiBus, vary: kind === 'hover' || kind === 'click' ? 0.015 : 0, rate: kind === 'hover' ? 2 ** (SCALE[step % SCALE.length] / 12) : 1 });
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
export function setAmbience(kind) { ambWant = kind; if (!kind) stopMusic(); if (ctx) startAmbience(kind); }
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
const LOUD = { rifle: 0.74, burst: 0.74, brute: 0.86, lmg: 0.8, smg: 0.62, mpistol: 0.56, pistol: 0.66, hcannon: 0.86, dmr: 0.84, sniper: 0.95, shotgun: 1, autosg: 0.92 };
const STEP_UP = { stone: 1.35, sand: 1.16 };   // evens out how far each floor carries
const HEAVY = new Set(['sniper', 'dmr', 'hcannon', 'brute', 'shotgun', 'autosg']);
// What each fitted part does to a shot: rate = heavier or lighter, tail = how far it rolls, add = an extra layer and its level
const PART = {
  comp: { add: ['add_comp', 0.5] }, choke: { rate: 1.04, add: ['add_choke', 0.32] }, spike: { add: ['add_spike', 0.13] }, short: { rate: 1.07, tail: 0.65, add: ['add_short', 0.4] }, long: { rate: 0.93, tail: 1.5, add: ['add_long', 0.42] },
  drum: { own: ['add_drum', 0.16] }, light: { own: ['add_light', 0.13] }, heavy: { own: ['add_heavy', 0.32] }, core: { core: 0.34 },
};
const burst = { t: -9, n: 0 };
export const sfx = {
  // low = how empty the magazine is (0..1): the last rounds click higher and higher. att = the fitted parts
  // Parts change the character of a shot, never how far away it can be heard.
  shot(weapon, pos, suppressed = false, low = 0, att = null) {
    const known = SOUNDS['gun_' + weapon], w = known ? weapon : 'rifle', loud = LOUD[weapon] || 0.6, layers = []; let rate = 1, roll = 1;
    for (const id of att || []) {
      const P = PART[id]; if (!P) continue; rate *= P.rate || 1; roll *= P.tail || 1;
      if (P.add) layers.push(P.add); if (P.own && !pos) layers.push(P.own); if (P.core) layers.push(['core_' + w, P.core]);
    }
    if (suppressed) {
      if (w === 'burst' && !pos) { const t = ctx ? ctx.currentTime : 0; burst.n = t - burst.t < 0.15 ? burst.n + 1 : 0; burst.t = t; rate *= [1, 1.26, 1.498, 2][burst.n % 4]; }   // the muted trumpet plays a chord
      play('sil_' + w, pos, { max: 35, gain: 0.48 + (HEAVY.has(weapon) ? 0.06 : 0), rate, vary: w === 'burst' ? 0 : 0.03, wet: wetSoft });
      for (const [n, g] of layers) play(n, pos, { max: 30, gain: g * 0.3, rate });
    } else {
      play('gun_' + w, pos, { max: 90, gain: loud, rate, vary: 0.022, wet: wetGun });
      if (!pos || voices.length < 40) play(TAIL[w], pos, { max: 90, gain: loud * roll * (pos ? 0.3 : 0.4), rate: Math.sqrt(rate), vary: 0.05 });
      for (const [n, g] of layers) play(n, pos, { max: 60, gain: g * loud, rate, wet: wetSoft });
    }
    if (low > 0) play('dry', null, { gain: 0.25 + low * 0.35, rate: 1 + low * 0.5, vary: 0 });
  },
  dry() { play('dry', null, { gain: 0.7 }); },
  reload(pos, weapon = 'rifle', dur = 1.5, att = null) {
    if (weapon === 'shotgun') { play('rack', pos, { max: 20, gain: 0.5, rate: 0.85 }); return; }
    const r = weapon === 'lmg' || weapon === 'sniper' ? 0.82 : SMALL.has(weapon) ? 1.18 : 1, o = { max: 20, wet: wetSoft };
    play('magOut', pos, { ...o, gain: 0.6, rate: r, at: dur * 0.16 });
    const mag = att && (att.includes('drum') ? 'magDrum' : att.includes('ext') ? 'magExt' : att.includes('fast') ? 'magFast' : '');
    play(mag || 'magIn', pos, { ...o, gain: 0.75, rate: r, at: dur * 0.58 });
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
  // streak = kills without dying: the first few climb the scale
  kill(streak = 1) { play('kill', null, { gain: 0.75, vary: 0, rate: 2 ** ([0, 2, 4, 5, 7][Math.max(0, Math.min(4, streak - 1))] / 12) }); },
  hurt() { once('hurt', 40, { gain: 0.6 }); },
  heart(rate = 1) { play('heart', null, { gain: 0.55, rate, vary: 0 }); },
  whiz(pos) { play('whiz', pos, { max: 14, gain: 0.7, vary: 0.12 }); },
  jump(pos) { play('jump', pos, { max: 25, gain: 0.4 }); },
  djump(pos) { play('djump', pos, { max: 30, gain: 0.5 }); },
  land(pos, k = 1, s) { if (k < 0.3) { sfx.step(pos, s); return; } play('land_' + surf(s), pos, { max: 25, gain: Math.min(0.75, 0.5 * k), wet: wetSoft }); },
  step(pos, s) { play('step_' + surf(s), pos, { max: 20, gain: (pos ? 0.42 : 0.2) * (STEP_UP[surf(s)] || 1), vary: 0.07, wet: wetSoft }); },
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
  win() { play('win', null, { gain: 0.6, vary: 0 }); startMusic('win', 0.9); },
  lose() { play('lose', null, { gain: 0.55, vary: 0 }); startMusic('lose', 0.9); },
  drawn() { play('go', null, { gain: 0.6, vary: 0 }); startMusic('draw', 0.7); },
  // one round of a longer match
  roundWin() { play('roundWin', null, { gain: 0.6, vary: 0 }); startMusic('roundWin', 0.6); },
  roundLose() { play('roundLose', null, { gain: 0.55, vary: 0 }); startMusic('roundLose', 0.6); },
  // a card on the results screen: the player of the round, or the awards one after another
  card(i = 0, at = 0) { play('card', null, { gain: 0.5, at, vary: 0, rate: 2 ** (SCALE[i % SCALE.length] / 12 / 2) }); },
};
const SMALL = new Set(['pistol', 'mpistol', 'smg', 'hcannon']);
