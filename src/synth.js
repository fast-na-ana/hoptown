// Sound synthesis in plain JS: every effect in the game is rendered once into a small sample buffer,
// then audio.js just plays the samples (one source per sound at runtime, no node graphs per shot).
// Nothing here touches the browser, so the same code can be rendered and measured in Node.
export const SR = 44100;
const TAU = Math.PI * 2;

function rng(seed) { let a = (seed * 2654435761) >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export class Snd {
  constructor(sec, seed = 1, sr = SR) { this.sr = sr; this.n = Math.ceil(sec * sr); this.d = new Float32Array(this.n); this.r = rng(seed); }

  // filtered noise with an attack / exponential decay and an optional filter sweep f0 -> f1
  noise({ t = 0, atk = 0.0006, hold = 0, dec = 0.05, g = 1, type = 'bp', f0 = 1000, f1 = f0, fk = 0.05, q = 0.7, rough = 0 }) {
    const { sr, d, r } = this, s0 = Math.floor(t * sr), end = Math.min(this.n, s0 + Math.ceil((atk + hold + dec * 7) * sr));
    let i1 = 0, i2 = 0, a1 = 0, a2 = 0, a3 = 0, k = 1 / q, am = 1, amT = 1;
    for (let i = s0; i < end; i++) {
      const j = i - s0, tt = j / sr;
      if ((j & 15) === 0) {
        const f = f1 + (f0 - f1) * Math.exp(-tt / fk), w = Math.tan(Math.PI * Math.min(0.45, f / sr));
        a1 = 1 / (1 + w * (w + k)); a2 = w * a1; a3 = w * a2;
      }
      if (rough && j % 90 === 0) amT = 1 - rough * r();
      am += (amT - am) * 0.04;
      const x = r() * 2 - 1, v3 = x - i2, v1 = a1 * i1 + a2 * v3, v2 = i2 + a2 * i1 + a3 * v3;
      i1 = 2 * v1 - i1; i2 = 2 * v2 - i2;
      const y = type === 'lp' ? v2 : type === 'hp' ? x - k * v1 - v2 : v1 * k;
      const e = tt < atk ? tt / atk : tt < atk + hold ? 1 : Math.exp(-(tt - atk - hold) / dec);
      d[i] += y * e * g * am;
    }
    return this;
  }

  // pitched layer: f0 glides to f1 with time constant fk
  tone({ t = 0, atk = 0.0008, hold = 0, dec = 0.08, g = 1, f0 = 200, f1 = f0, fk = 0.03, wave = 'sin', vib = 0, vf = 6 }) {
    const { sr, d } = this, s0 = Math.floor(t * sr), end = Math.min(this.n, s0 + Math.ceil((atk + hold + dec * 7) * sr));
    let ph = 0;
    for (let i = s0; i < end; i++) {
      const tt = (i - s0) / sr, f = (f1 + (f0 - f1) * Math.exp(-tt / fk)) * (vib ? 1 + vib * Math.sin(TAU * vf * tt) : 1);
      ph += f / sr; const p = ph - Math.floor(ph);
      const y = wave === 'sin' ? Math.sin(TAU * p) : wave === 'tri' ? 1 - 4 * Math.abs(p - 0.5) : wave === 'sq' ? Math.tanh(Math.sin(TAU * p) * 5) : 2 * p - 1;
      d[i] += y * g * (tt < atk ? tt / atk : tt < atk + hold ? 1 : Math.exp(-(tt - atk - hold) / dec));
    }
    return this;
  }

  // struck object: a few decaying partials (metal, wood, glass) with a tiny click on top
  ring({ t = 0, f = [1000], dec = 0.04, g = 0.3, click = 0.4, spread = 0.02 }) {
    f.forEach((x, i) => this.tone({ t, atk: 0.0004, dec: dec / (1 + i * 0.45), g: g / (1 + i * 0.35), f0: x * (1 + (this.r() - 0.5) * spread) }));
    if (click) this.noise({ t, atk: 0.0002, dec: 0.0025, g: g * click, type: 'hp', f0: 2600 });
    return this;
  }

  // random crackle: n small clicks between t and t + dur, thinning out
  debris({ t = 0, dur = 0.6, n = 20, g = 0.2, lo = 500, hi = 4000, dec = 0.012 }) {
    for (let i = 0; i < n; i++) { const u = this.r() ** 1.6; this.noise({ t: t + u * dur, atk: 0.0003, dec: dec * (0.5 + this.r()), g: g * (1 - u * 0.7) * (0.4 + this.r() * 0.6), f0: lo + (hi - lo) * this.r(), q: 2.2 }); }
    return this;
  }

  // slap-back echoes off nearby buildings: [seconds, gain] pairs, each one duller
  echo(taps, damp = 0.35) {
    const src = this.d.slice();
    for (const [sec, g] of taps) { const o = Math.floor(sec * this.sr); let y = 0; for (let i = o; i < this.n; i++) { y += (src[i - o] - y) * damp; this.d[i] += y * g; } }
    return this;
  }
  sat(k = 1.5) { const n = Math.tanh(k); for (let i = 0; i < this.n; i++) this.d[i] = Math.tanh(this.d[i] * k) / n; return this; }
  // normalise to a peak and fade the last few milliseconds so nothing clicks
  out(peak = 0.9, fade = 0.012) {
    let m = 0, dc = 0; const d = this.d, n = this.n, f = Math.floor(fade * this.sr);
    for (let i = 0; i < n; i++) dc += d[i]; dc /= n;
    for (let i = 0; i < n; i++) { d[i] -= dc; const a = Math.abs(d[i]); if (a > m) m = a; }
    const k = m ? peak / m : 0;
    for (let i = 0; i < n; i++) d[i] *= k * (i > n - f ? (n - i) / f : 1);
    return d;
  }
}

// ---------------------------------------------------------------- guns
// crack = the sharp front edge, body = the blast, thump = low punch, mech = the action cycling,
// tail = the report rolling away. Heavier guns get lower, longer layers.
function gun(seed, o) {
  const s = new Snd(o.len, seed), v = 0.96 + s.r() * 0.08, c = o.crack, b = o.body, h = o.thump, tl = o.tail;
  s.noise({ atk: 0.0002, dec: c[1], g: c[0], type: 'hp', f0: c[2] * v });
  s.noise({ atk: 0.0004, dec: b[1], g: b[0], f0: b[2] * v, f1: b[3] * v, fk: b[1] * 0.8, q: 0.55 });
  s.noise({ atk: 0.0008, dec: b[1] * 1.5, g: b[0] * 0.8, type: 'lp', f0: 1500 * v, f1: 260, fk: b[1] * 0.7 });
  s.tone({ atk: 0.0008, dec: h[1], g: h[0], f0: h[2] * v, f1: h[3], fk: h[1] * 0.42 });
  s.sat(o.drive || 1.7);
  for (const [t, g, f] of o.mech || []) s.ring({ t: t * (0.95 + s.r() * 0.1), f: [f * v, f * 1.53, f * 2.2], dec: 0.012, g, click: 0.8 });
  s.noise({ t: 0.012, atk: 0.014, dec: tl[1], g: tl[0], type: 'lp', f0: tl[2], f1: tl[2] * 0.3, fk: tl[1] });
  if (o.echo) s.echo(o.echo);
  return s.out(0.95, 0.03);
}
const GUNS = {
  rifle: { len: 0.55, crack: [0.8, 0.008, 3400], body: [1.1, 0.036, 2500, 800], thump: [1.15, 0.055, 200, 58], mech: [[0.03, 0.13, 2300], [0.052, 0.08, 3100]], tail: [0.2, 0.12, 1500] },
  burst: { len: 0.5, crack: [0.95, 0.007, 3900], body: [1.0, 0.03, 2900, 1000], thump: [1.0, 0.045, 225, 66], mech: [[0.026, 0.12, 2700]], tail: [0.18, 0.11, 1700] },
  brute: { len: 0.7, crack: [0.7, 0.01, 2900], body: [1.2, 0.05, 1900, 560], thump: [1.4, 0.085, 165, 44], mech: [[0.04, 0.13, 1800], [0.07, 0.09, 2400]], tail: [0.24, 0.16, 1200] },
  lmg: { len: 0.6, crack: [0.75, 0.009, 3100], body: [1.15, 0.042, 2100, 640], thump: [1.3, 0.068, 178, 48], mech: [[0.024, 0.16, 1900], [0.044, 0.12, 2700], [0.062, 0.07, 3400]], tail: [0.22, 0.14, 1300] },
  smg: { len: 0.4, crack: [0.8, 0.006, 4300], body: [1.0, 0.024, 3100, 1200], thump: [0.85, 0.034, 250, 84], mech: [[0.02, 0.15, 3000], [0.036, 0.09, 3900]], tail: [0.14, 0.08, 1900] },
  mpistol: { len: 0.34, crack: [0.85, 0.005, 4700], body: [0.95, 0.02, 3500, 1500], thump: [0.7, 0.028, 285, 100], mech: [[0.018, 0.14, 3500]], tail: [0.12, 0.065, 2200] },
  pistol: { len: 0.45, crack: [0.9, 0.007, 3700], body: [1.0, 0.03, 2700, 950], thump: [0.95, 0.042, 245, 74], mech: [[0.034, 0.16, 2600], [0.058, 0.08, 3600]], tail: [0.17, 0.1, 1700] },
  hcannon: { len: 0.85, crack: [0.9, 0.011, 2700], body: [1.25, 0.055, 1900, 500], thump: [1.5, 0.1, 160, 40], mech: [[0.075, 0.12, 2000]], tail: [0.28, 0.2, 1200], echo: [[0.09, 0.12]] },
  dmr: { len: 0.95, crack: [1.0, 0.012, 3000], body: [1.1, 0.05, 2300, 600], thump: [1.3, 0.085, 172, 45], mech: [[0.05, 0.12, 2200]], tail: [0.26, 0.24, 1400], echo: [[0.1, 0.16], [0.19, 0.08]] },
  sniper: { len: 1.5, crack: [1.1, 0.016, 2500], body: [1.25, 0.08, 1900, 420], thump: [1.6, 0.15, 128, 33], tail: [0.34, 0.38, 1100], echo: [[0.12, 0.22], [0.25, 0.13], [0.41, 0.07]], drive: 2.1 },
  shotgun: { len: 1.0, crack: [0.8, 0.014, 2300], body: [1.5, 0.085, 1700, 420], thump: [1.6, 0.12, 125, 36], tail: [0.3, 0.24, 1100], echo: [[0.1, 0.14]], drive: 2.1 },
  autosg: { len: 0.7, crack: [0.75, 0.011, 2600], body: [1.35, 0.06, 1900, 520], thump: [1.35, 0.085, 140, 42], mech: [[0.06, 0.13, 1700]], tail: [0.24, 0.16, 1200], drive: 1.9 },
};
function suppressed(seed, heavy) {
  const s = new Snd(0.32, seed), v = 0.96 + s.r() * 0.08;
  s.noise({ atk: 0.0012, dec: heavy ? 0.05 : 0.034, g: 0.9, type: 'lp', f0: 1900 * v, f1: 420, fk: 0.03 });
  s.noise({ atk: 0.003, dec: 0.045, g: 0.35, f0: 2300, f1: 1100, fk: 0.05, q: 0.5 });
  s.tone({ dec: heavy ? 0.05 : 0.032, g: 0.75, f0: (heavy ? 150 : 205) * v, f1: heavy ? 52 : 75, fk: 0.018 });
  s.ring({ t: 0.02, f: [2300 * v, 3500], dec: 0.012, g: 0.2, click: 0.8 }); s.ring({ t: 0.042, f: [2900 * v, 4300], dec: 0.01, g: 0.12, click: 0.8 });
  return s.sat(1.3).out(0.8);
}

// ---------------------------------------------------------------- footsteps and body movement, per surface
const STEP = {
  stone: (s, k) => s.noise({ dec: 0.016, g: 0.8, type: 'lp', f0: 1300, f1: 500 }).noise({ atk: 0.0003, dec: 0.004, g: 0.35, type: 'hp', f0: 2600 }).tone({ dec: 0.02, g: 0.5 * k, f0: 135, f1: 70 }).noise({ t: 0.045, dec: 0.014, g: 0.3, type: 'lp', f0: 1700 }),
  wood: (s, k) => s.ring({ f: [172, 296, 455], dec: 0.034, g: 0.75 * k, click: 0.25, spread: 0.12 }).noise({ dec: 0.013, g: 0.45, type: 'lp', f0: 1100 }).noise({ t: 0.05, dec: 0.012, g: 0.2, f0: 900 }),
  metal: (s, k) => s.ring({ f: [390, 1040, 1730, 2700], dec: 0.075, g: 0.3 * k, click: 0.6, spread: 0.08 }).noise({ dec: 0.014, g: 0.5, type: 'lp', f0: 1200 }).tone({ dec: 0.03, g: 0.35, f0: 120, f1: 70 }),
  grass: (s, k) => s.noise({ atk: 0.004, dec: 0.03, g: 0.5, f0: 2500, f1: 1300, q: 0.5, rough: 0.9 }).noise({ t: 0.03, atk: 0.006, dec: 0.026, g: 0.35, f0: 3600, q: 0.6, rough: 0.9 }).tone({ dec: 0.026, g: 0.55 * k, f0: 105, f1: 58 }),
  sand: (s, k) => s.noise({ atk: 0.007, dec: 0.036, g: 0.6, f0: 1700, f1: 900, q: 0.45, rough: 0.7 }).noise({ t: 0.045, atk: 0.006, dec: 0.022, g: 0.25, f0: 2600, rough: 0.8 }).tone({ dec: 0.022, g: 0.45 * k, f0: 95, f1: 55 }),
};
export const SURFACES = Object.keys(STEP);

// soft mallet used for every notification, so they all sound like one family (C major pentatonic)
function mallet(s, t, f, g = 0.5, dec = 0.16) {
  s.tone({ t, atk: 0.002, dec, g, f0: f }); s.tone({ t, atk: 0.001, dec: dec * 0.4, g: g * 0.35, f0: f * 2.01 }); s.tone({ t, atk: 0.0006, dec: 0.02, g: g * 0.28, f0: f * 5.4 });
  s.tone({ t, atk: 0.004, dec: dec * 0.8, g: g * 0.12, f0: f * 0.5, wave: 'tri' });
}
const N = { C4: 261.6, D4: 293.7, E4: 329.6, G4: 392, A4: 440, C5: 523.3, D5: 587.3, E5: 659.3, G5: 784, A5: 880, C6: 1046.5, D6: 1174.7, E6: 1318.5, G6: 1568 };
const notes = (len, list, peak = 0.7) => (seed) => { const s = new Snd(len, seed); for (const [t, n, g, d] of list) mallet(s, t, typeof n === 'string' ? N[n] : n, g, d); return s.out(peak, 0.04); };

// ---------------------------------------------------------------- the catalogue: name -> { v: variants, make(seed) }
export const SOUNDS = {};
for (const g in GUNS) SOUNDS['gun_' + g] = { v: 3, make: (n) => gun(n * 7 + g.length, GUNS[g]) };
SOUNDS.sup = { v: 3, make: (n) => suppressed(n + 40, false) };
SOUNDS.supHeavy = { v: 3, make: (n) => suppressed(n + 50, true) };
for (const k of SURFACES) {
  SOUNDS['step_' + k] = { v: 4, make: (n) => STEP[k](new Snd(0.2, n * 13 + k.length), 1).out(0.8) };
  SOUNDS['land_' + k] = { v: 2, make: (n) => { const s = new Snd(0.34, n * 17 + k.length); STEP[k](s, 1.3); return s.tone({ dec: 0.06, g: 1.1, f0: 125, f1: 46, fk: 0.03 }).noise({ dec: 0.04, g: 0.8, type: 'lp', f0: 700, f1: 260 }).sat(1.4).out(0.9); } };
}
const one = (len, fn, peak = 0.85, v = 1) => ({ v, make: (n) => fn(new Snd(len, n * 31 + 5)).out(peak) });
Object.assign(SOUNDS, {
  // ---- handling
  dry: one(0.12, (s) => s.ring({ f: [2700, 4100], dec: 0.012, g: 0.5 }).noise({ dec: 0.008, g: 0.4, type: 'lp', f0: 900 }), 0.5),
  magOut: one(0.24, (s) => s.ring({ f: [1500, 2450, 3600], dec: 0.016, g: 0.5 }).noise({ t: 0.02, atk: 0.02, dec: 0.045, g: 0.4, f0: 1900, f1: 900, q: 0.8, rough: 0.6 }), 0.55),
  magIn: one(0.26, (s) => s.noise({ atk: 0.012, dec: 0.02, g: 0.3, f0: 1400, rough: 0.5 }).ring({ t: 0.045, f: [620, 1270, 2300], dec: 0.026, g: 0.8, click: 0.7 }).tone({ t: 0.045, dec: 0.03, g: 0.6, f0: 190, f1: 90 }), 0.7),
  rack: one(0.24, (s) => s.ring({ f: [1850, 2900, 4300], dec: 0.018, g: 0.5, click: 0.9 }).noise({ t: 0.012, atk: 0.01, dec: 0.022, g: 0.35, f0: 2600, rough: 0.5 }).ring({ t: 0.085, f: [1350, 2350, 3700], dec: 0.02, g: 0.75, click: 0.9 }), 0.65),
  pumpBack: one(0.2, (s) => s.noise({ atk: 0.012, dec: 0.03, g: 0.5, f0: 1300, f1: 2000, rough: 0.4 }).ring({ t: 0.05, f: [980, 1720, 2600], dec: 0.022, g: 0.7, click: 0.9 }), 0.65),
  pumpFwd: one(0.22, (s) => s.noise({ atk: 0.01, dec: 0.025, g: 0.5, f0: 2000, f1: 1300, rough: 0.4 }).ring({ t: 0.04, f: [760, 1430, 2350], dec: 0.028, g: 0.9, click: 0.9 }).tone({ t: 0.04, dec: 0.025, g: 0.5, f0: 170, f1: 90 }), 0.75),
  shell: one(0.16, (s) => s.ring({ f: [1250, 2150, 3300], dec: 0.018, g: 0.6 }).noise({ t: 0.018, atk: 0.006, dec: 0.016, g: 0.4, f0: 2100 }), 0.55, 2),
  draw: one(0.22, (s) => s.noise({ atk: 0.02, dec: 0.035, g: 0.5, f0: 900, f1: 1900, q: 0.6, rough: 0.5 }).ring({ t: 0.07, f: [2100, 3400], dec: 0.014, g: 0.3 }), 0.4),
  aim: one(0.12, (s) => s.noise({ atk: 0.012, dec: 0.02, g: 0.5, f0: 1100, f1: 1700, q: 0.7, rough: 0.4 }).ring({ t: 0.03, f: [3100, 4600], dec: 0.007, g: 0.1 }), 0.28),
  rustle: one(0.2, (s) => s.noise({ atk: 0.03, dec: 0.045, g: 0.5, f0: 1300, f1: 800, q: 0.6, rough: 0.7 }), 0.3),
  // ---- hits: short and dry so they cut through gunfire
  hit: one(0.08, (s) => s.tone({ dec: 0.011, g: 0.9, f0: 1500, f1: 1050, fk: 0.01, wave: 'tri' }).noise({ atk: 0.0002, dec: 0.005, g: 0.7, f0: 3600, q: 1.2 }), 0.6, 2),
  head: one(0.3, (s) => s.ring({ f: [2093, 3136, 4186], dec: 0.075, g: 0.6, click: 0.7, spread: 0.004 }).tone({ dec: 0.014, g: 0.6, f0: 1300, f1: 900, wave: 'tri' }), 0.62),
  kill: one(0.42, (s) => { s.tone({ dec: 0.045, g: 1, f0: 330, f1: 120, fk: 0.02 }).noise({ dec: 0.014, g: 0.6, type: 'lp', f0: 2200, f1: 700 }); mallet(s, 0.035, N.G5, 0.4, 0.07); mallet(s, 0.1, N.C6, 0.5, 0.11); return s; }, 0.7),
  hurt: one(0.24, (s) => s.tone({ dec: 0.05, g: 1, f0: 175, f1: 62, fk: 0.03 }).noise({ dec: 0.03, g: 0.9, type: 'lp', f0: 1100, f1: 350 }).sat(1.8), 0.62, 2),
  heart: one(0.42, (s) => s.tone({ atk: 0.006, dec: 0.045, g: 1, f0: 78, f1: 44, fk: 0.05 }).tone({ t: 0.17, atk: 0.006, dec: 0.05, g: 0.75, f0: 70, f1: 40, fk: 0.05 }), 0.7),
  whiz: one(0.2, (s) => s.noise({ atk: 0.016, dec: 0.026, g: 1, f0: 5200, f1: 1500, fk: 0.03, q: 3 }).noise({ atk: 0.01, dec: 0.02, g: 0.4, type: 'hp', f0: 4500 }), 0.5, 3),
  // ---- movement
  jump: one(0.16, (s) => s.noise({ atk: 0.012, dec: 0.026, g: 0.7, f0: 520, f1: 1150, q: 0.7, rough: 0.3 }).tone({ dec: 0.02, g: 0.35, f0: 120, f1: 170 }), 0.45, 2),
  djump: one(0.34, (s) => s.noise({ atk: 0.008, dec: 0.055, g: 0.8, f0: 700, f1: 2600, fk: 0.06, q: 0.9 }).tone({ atk: 0.004, dec: 0.06, g: 0.4, f0: 330, f1: 760, fk: 0.05 }).tone({ atk: 0.004, dec: 0.05, g: 0.15, f0: 660, f1: 1520, fk: 0.05 }), 0.55),
  slide: one(0.7, (s) => s.noise({ atk: 0.02, hold: 0.09, dec: 0.13, g: 0.8, f0: 1150, f1: 520, fk: 0.16, q: 0.6, rough: 0.75 }).noise({ atk: 0.01, dec: 0.06, g: 0.5, type: 'lp', f0: 420 }), 0.6),
  wallrun: one(0.3, (s) => s.noise({ atk: 0.012, dec: 0.055, g: 0.7, f0: 1500, f1: 2300, q: 0.8, rough: 0.5 }).tone({ dec: 0.05, g: 0.25, f0: 300, f1: 460, fk: 0.06 }), 0.45),
  walljump: one(0.34, (s) => s.noise({ dec: 0.03, g: 0.8, type: 'lp', f0: 1200, f1: 400 }).tone({ dec: 0.08, g: 0.4, f0: 260, f1: 820, fk: 0.06 }).noise({ t: 0.02, atk: 0.02, dec: 0.05, g: 0.4, f0: 900, f1: 2300, q: 0.9 }), 0.6),
  wallstep: one(0.12, (s) => s.noise({ dec: 0.014, g: 0.8, f0: 1100, q: 0.8 }).ring({ f: [260, 430], dec: 0.018, g: 0.3, click: 0 }), 0.5, 3),
  pad: one(0.62, (s) => s.tone({ atk: 0.003, dec: 0.14, g: 0.7, f0: 130, f1: 880, fk: 0.12 }).tone({ atk: 0.003, dec: 0.1, g: 0.25, f0: 262, f1: 1760, fk: 0.12, wave: 'tri' }).noise({ atk: 0.02, dec: 0.11, g: 0.5, f0: 600, f1: 3200, fk: 0.12, q: 0.8 }), 0.7),
  // ---- gadgets
  throw: one(0.26, (s) => s.ring({ f: [3300, 5100], dec: 0.02, g: 0.2 }).noise({ t: 0.02, atk: 0.04, dec: 0.045, g: 0.8, f0: 700, f1: 1900, fk: 0.07, q: 1 }), 0.5),
  bounce: one(0.16, (s) => s.ring({ f: [1650, 2880, 4350], dec: 0.026, g: 0.6 }).tone({ dec: 0.018, g: 0.5, f0: 240, f1: 130 }), 0.55, 3),
  blink: one(0.62, (s) => s.tone({ atk: 0.003, dec: 0.12, g: 0.5, f0: 2100, f1: 210, fk: 0.09 }).tone({ atk: 0.05, dec: 0.1, g: 0.35, f0: 420, f1: 1680, fk: 0.1, wave: 'tri' }).noise({ atk: 0.05, dec: 0.08, g: 0.6, f0: 600, f1: 5200, fk: 0.1, q: 1.4 }).ring({ t: 0.13, f: [2350, 3520, 5270], dec: 0.1, g: 0.18, click: 0 }), 0.7),
  boom: { v: 2, make: (n) => new Snd(2.0, n * 11).noise({ atk: 0.0006, dec: 0.02, g: 1, type: 'hp', f0: 1800 }).noise({ atk: 0.002, dec: 0.2, g: 1.6, type: 'lp', f0: 3600, f1: 190, fk: 0.09 }).tone({ dec: 0.26, g: 1.5, f0: 98, f1: 27, fk: 0.09 }).sat(2.6).noise({ t: 0.05, atk: 0.05, dec: 0.42, g: 0.22, type: 'lp', f0: 700, f1: 160, fk: 0.3 }).debris({ t: 0.16, dur: 1.3, n: 34, g: 0.12, lo: 500, hi: 3800 }).echo([[0.16, 0.14], [0.31, 0.07]]).out(0.98, 0.2) },
  bigBoom: { v: 1, make: (n) => new Snd(3.6, n * 11 + 3).noise({ atk: 0.0008, dec: 0.03, g: 1, type: 'hp', f0: 1500 }).noise({ atk: 0.003, dec: 0.42, g: 1.8, type: 'lp', f0: 3000, f1: 130, fk: 0.16 }).tone({ dec: 0.55, g: 1.7, f0: 80, f1: 22, fk: 0.16 }).sat(3).noise({ t: 0.1, atk: 0.1, dec: 0.8, g: 0.26, type: 'lp', f0: 520, f1: 110, fk: 0.6 }).debris({ t: 0.3, dur: 2.4, n: 70, g: 0.13, lo: 350, hi: 3200, dec: 0.02 }).echo([[0.22, 0.18], [0.45, 0.1]]).out(0.98, 0.4) },
  smoke: { v: 2, make: (n) => new Snd(2.2, n * 13).noise({ atk: 0.001, dec: 0.03, g: 0.9, type: 'lp', f0: 900, f1: 200, fk: 0.03 }).noise({ t: 0.02, atk: 0.05, hold: 0.35, dec: 0.32, g: 0.55, type: 'bp', f0: 5200, f1: 2400, fk: 0.6, q: 0.6, rough: 0.3 }).noise({ t: 0.02, atk: 0.08, hold: 0.2, dec: 0.4, g: 0.35, type: 'lp', f0: 700, f1: 260, fk: 0.5 }).out(0.7) },
  flash: { v: 2, make: (n) => new Snd(1.2, n * 17).noise({ atk: 0.0004, dec: 0.012, g: 1.3, type: 'hp', f0: 2600 }).noise({ atk: 0.0008, dec: 0.07, g: 1.3, type: 'lp', f0: 5200, f1: 500, fk: 0.05 }).tone({ atk: 0.0008, dec: 0.08, g: 0.8, f0: 260, f1: 70, fk: 0.03 }).noise({ t: 0.02, atk: 0.01, dec: 0.22, g: 0.22, type: 'bp', f0: 1800, f1: 700, fk: 0.2 }).out(0.95) },
  ringing: { v: 1, make: (n) => new Snd(2.8, n).tone({ atk: 0.01, hold: 0.7, dec: 0.5, g: 0.4, f0: 3150 }).tone({ atk: 0.01, hold: 0.5, dec: 0.45, g: 0.22, f0: 3178 }).out(0.5) },
  door: { v: 1, make: (n) => new Snd(1.0, n + 3).noise({ atk: 0.03, dec: 0.12, g: 0.4, type: 'hp', f0: 2400 }).tone({ t: 0.05, atk: 0.06, hold: 0.42, dec: 0.05, g: 0.4, f0: 62, f1: 88, fk: 0.3, wave: 'saw' }).noise({ t: 0.05, atk: 0.05, hold: 0.4, dec: 0.05, g: 0.5, type: 'lp', f0: 420, rough: 0.4 }).ring({ t: 0.6, f: [92, 187, 331, 720], dec: 0.1, g: 1, click: 0.3 }).out(0.8) },
  shatter: one(0.8, (s) => { s.noise({ atk: 0.0003, dec: 0.03, g: 0.8, type: 'hp', f0: 3200 }); for (let i = 0; i < 16; i++) { const t = s.r() ** 1.8 * 0.42, f = 2400 + s.r() * 5200; s.ring({ t, f: [f, f * 1.47], dec: 0.02 + s.r() * 0.05, g: 0.3 * (1 - t), click: 0.6 }); } return s; }, 0.75, 2),
  crumble: one(0.9, (s) => s.ring({ f: [150, 262, 410], dec: 0.05, g: 0.8, click: 0.5, spread: 0.2 }).noise({ atk: 0.001, dec: 0.12, g: 1, type: 'lp', f0: 1700, f1: 300, fk: 0.1 }).debris({ t: 0.03, dur: 0.6, n: 22, g: 0.4, lo: 300, hi: 1900, dec: 0.016 }).sat(1.4), 0.85, 2),
  swing: one(0.26, (s) => s.noise({ atk: 0.035, dec: 0.035, g: 1, f0: 900, f1: 3000, fk: 0.05, q: 1.3 }), 0.5, 2),
  stab: one(0.24, (s) => s.noise({ atk: 0.0008, dec: 0.026, g: 0.9, type: 'lp', f0: 1900, f1: 500 }).tone({ dec: 0.04, g: 0.8, f0: 190, f1: 68 }).noise({ t: 0.018, atk: 0.006, dec: 0.03, g: 0.4, f0: 2500, f1: 900, rough: 0.8 }), 0.8, 2),
  // katana: a longer, brighter swish, a wet slice, the ring of drawing it. Sticks: a light flick and the crack of rattan
  swing_katana: one(0.36, (s) => s.noise({ atk: 0.045, dec: 0.045, g: 1, f0: 1300, f1: 5200, fk: 0.06, q: 1.6 }).noise({ atk: 0.05, dec: 0.05, g: 0.35, type: 'hp', f0: 5200 }).tone({ t: 0.03, atk: 0.03, dec: 0.05, g: 0.05, f0: 3900, f1: 4500, fk: 0.05 }), 0.55, 3),
  swing_sticks: one(0.2, (s) => s.noise({ atk: 0.02, dec: 0.024, g: 1, f0: 700, f1: 2300, fk: 0.03, q: 1.7 }), 0.5, 3),
  hit_katana: one(0.4, (s) => s.noise({ atk: 0.0006, dec: 0.012, g: 0.9, type: 'hp', f0: 3200 }).noise({ t: 0.004, atk: 0.004, dec: 0.05, g: 0.9, f0: 3400, f1: 700, fk: 0.04, q: 0.8, rough: 0.7 }).tone({ dec: 0.045, g: 0.8, f0: 165, f1: 60 }).ring({ t: 0.004, f: [4300, 6100], dec: 0.05, g: 0.1, click: 0 }), 0.82, 2),
  hit_sticks: one(0.28, (s) => s.ring({ f: [410, 905, 1480, 2350], dec: 0.02, g: 0.9, click: 0.9, spread: 0.08 }).tone({ dec: 0.04, g: 0.9, f0: 175, f1: 66 }).noise({ dec: 0.016, g: 0.5, type: 'lp', f0: 2300, f1: 700 }), 0.85, 3),
  tok: one(0.18, (s) => s.ring({ f: [640, 1330, 2140, 3280], dec: 0.016, g: 0.9, click: 0.8, spread: 0.07 }).noise({ dec: 0.006, g: 0.4, f0: 2500, q: 1 }), 0.6, 3),
  clang: one(0.5, (s) => s.ring({ f: [2150, 3370, 5080, 6900], dec: 0.07, g: 0.6, click: 0.9, spread: 0.03 }).noise({ dec: 0.012, g: 0.5, type: 'hp', f0: 3000 }).tone({ dec: 0.02, g: 0.4, f0: 260, f1: 140 }), 0.55, 3),
  thunk: one(0.2, (s) => s.ring({ f: [230, 415, 690], dec: 0.024, g: 0.8, click: 0.6, spread: 0.12 }).noise({ dec: 0.018, g: 0.6, type: 'lp', f0: 1500, f1: 500 }), 0.65, 2),
  draw_katana: one(0.75, (s) => s.noise({ atk: 0.07, dec: 0.05, g: 0.55, f0: 1800, f1: 6400, fk: 0.09, q: 1.3, rough: 0.3 }).ring({ t: 0.13, f: [3150, 4730, 6350], dec: 0.16, g: 0.32, click: 0.3, spread: 0.004 }), 0.5),
  draw_sticks: one(0.45, (s) => s.noise({ atk: 0.02, dec: 0.03, g: 0.4, f0: 800, f1: 1800, rough: 0.4 }).ring({ t: 0.09, f: [640, 1330, 2140], dec: 0.015, g: 0.5 }).noise({ t: 0.16, atk: 0.03, dec: 0.03, g: 0.35, f0: 900, f1: 2100, q: 1.5 }).ring({ t: 0.3, f: [690, 1410, 2270], dec: 0.016, g: 0.6 }), 0.5),
  beep: one(0.12, (s) => s.tone({ atk: 0.002, hold: 0.035, dec: 0.012, g: 0.6, f0: 1900, wave: 'sq' }), 0.5),
  arm: one(0.2, (s) => s.ring({ f: [1700, 2600], dec: 0.02, g: 0.5 }).tone({ t: 0.04, atk: 0.002, hold: 0.03, dec: 0.01, g: 0.35, f0: 1320, wave: 'sq' }), 0.5),
  key: one(0.06, (s) => s.tone({ atk: 0.001, hold: 0.012, dec: 0.006, g: 0.5, f0: 1568, wave: 'sq' }), 0.3),
  // ---- notifications
  tick: { v: 1, make: notes(0.16, [[0, 'E5', 0.6, 0.035]], 0.5) },
  go: { v: 1, make: notes(0.55, [[0, 'G5', 0.5, 0.05], [0.07, 'C6', 0.65, 0.14]], 0.7) },
  streak: { v: 1, make: notes(0.7, [[0, 'C5', 0.5, 0.06], [0.065, 'E5', 0.5, 0.06], [0.13, 'G5', 0.55, 0.08], [0.195, 'C6', 0.7, 0.16]], 0.7) },
  level: { v: 1, make: notes(1.3, [[0, 'C5', 0.5, 0.1], [0.09, 'G5', 0.5, 0.1], [0.18, 'E6', 0.6, 0.2], [0.18, 'C6', 0.5, 0.26], [0.34, 'G6', 0.45, 0.3]], 0.72) },
  medal: { v: 1, make: notes(0.9, [[0, 'E5', 0.5, 0.08], [0.08, 'A5', 0.6, 0.16], [0.16, 'E6', 0.35, 0.22]], 0.62) },
  pickup: { v: 1, make: notes(0.4, [[0, 'D5', 0.5, 0.04], [0.055, 'A5', 0.6, 0.1]], 0.6) },
  alert: { v: 1, make: notes(0.6, [[0, 'A4', 0.6, 0.09], [0.12, 'D4', 0.65, 0.16]], 0.7) },
  win: { v: 1, make: notes(2.0, [[0, 'C5', 0.5, 0.14], [0.12, 'E5', 0.5, 0.14], [0.24, 'G5', 0.55, 0.16], [0.4, 'C6', 0.7, 0.45], [0.4, 'E5', 0.4, 0.45], [0.4, 'G5', 0.4, 0.45], [0.4, 'C4', 0.5, 0.5]], 0.78) },
  lose: { v: 1, make: notes(1.6, [[0, 'G4', 0.55, 0.18], [0.17, 311.1, 0.55, 0.2], [0.36, 'C4', 0.65, 0.4], [0.36, 130.8, 0.5, 0.4]], 0.72) },
  planted: { v: 1, make: (n) => { const s = new Snd(0.8, n); [0, 0.13, 0.26].forEach((t, i) => s.tone({ t, atk: 0.002, hold: 0.05, dec: 0.02, g: 0.5, f0: i === 1 ? 740 : 988, wave: 'sq' })); return s.out(0.6); } },
  defused: { v: 1, make: notes(0.9, [[0, 'E5', 0.55, 0.08], [0.1, 'A5', 0.55, 0.08], [0.2, 'E6', 0.65, 0.24]], 0.7) },
  // ---- interface
  ui_hover: { v: 1, make: notes(0.07, [[0, 'C6', 0.4, 0.012]], 0.14) },
  ui_click: one(0.09, (s) => s.tone({ dec: 0.012, g: 0.7, f0: 620, f1: 380, wave: 'tri' }).noise({ dec: 0.004, g: 0.35, f0: 2600 }), 0.42),
  ui_confirm: { v: 1, make: notes(0.5, [[0, 'G4', 0.5, 0.05], [0.055, 'C5', 0.55, 0.06], [0.11, 'G5', 0.65, 0.13]], 0.6) },
});

// ---------------------------------------------------------------- ambience: seamless stereo beds + one-shots
const ASR = 22050;
// slow, periodic loudness and filter drift so the loop never pulses or clicks
export function windBed(sec, { lo = 180, hi = 700, g = 1, hiss = 0, hum = 0, sea = 0 }) {
  const n = Math.floor(sec * ASR), xf = Math.floor(1.2 * ASR), out = [];
  for (let ch = 0; ch < 2; ch++) {
    const r = rng(91 + ch * 7), a = new Float32Array(n + xf); let y1 = 0, y2 = 0, h = 0;
    for (let i = 0; i < n + xf; i++) {
      const u = i / n * TAU, sw = 0.5 + 0.22 * Math.sin(u + ch) + 0.16 * Math.sin(u * 3 + 1.7 + ch * 0.6) + 0.12 * Math.sin(u * 5 + 0.4);
      const wave = sea ? Math.pow(0.5 + 0.5 * Math.sin(u * 2 + ch * 0.4), 2.2) : 0;
      const k = 1 - Math.exp(-TAU * (lo + (hi - lo) * sw) / ASR), x = r() * 2 - 1;
      y1 += (x - y1) * k; y2 += (y1 - y2) * k; h += (x - h) * 0.5;
      a[i] = y2 * g * (0.35 + 0.65 * sw) * 2.2 + (x - h) * hiss * (0.5 + 0.5 * sw) + (sea ? (y1 * 0.9 + (x - h) * 0.22) * wave * sea : 0) + (hum ? (Math.sin(TAU * 60 * Math.round(sec) / sec * i / ASR) * 0.5 + Math.sin(TAU * 120 * Math.round(sec) / sec * i / ASR) * 0.35 + Math.sin(TAU * 180 * Math.round(sec) / sec * i / ASR) * 0.12) * hum : 0);
    }
    const o = a.slice(0, n);
    for (let i = 0; i < xf; i++) { const t = i / xf; o[i] = o[i] * Math.sqrt(t) + a[n + i] * Math.sqrt(1 - t); }
    out.push(o);
  }
  return { sr: ASR, ch: out };
}
const chirp = (s, t, f0, f1, dur, g) => s.tone({ t, atk: 0.008, dec: dur * 0.35, hold: dur * 0.4, g, f0, f1, fk: dur * 0.5, vib: 0.03, vf: 32 });
Object.assign(SOUNDS, {
  amb_bird: { v: 4, make: (n) => { const s = new Snd(1.1, n * 5 + 2), f = 2700 + s.r() * 1500, k = 2 + Math.floor(s.r() * 4); for (let i = 0; i < k; i++) chirp(s, i * (0.1 + s.r() * 0.07), f * (0.9 + s.r() * 0.35), f * (1.05 + s.r() * 0.4), 0.05 + s.r() * 0.05, 0.4); return s.out(0.5); } },
  amb_gull: { v: 3, make: (n) => { const s = new Snd(1.5, n * 5 + 3); for (let i = 0; i < 2 + (n % 2); i++) { const t = i * 0.32; s.tone({ t, atk: 0.03, hold: 0.09, dec: 0.05, g: 0.4, f0: 1150, f1: 760, fk: 0.16, wave: 'tri' }).tone({ t, atk: 0.03, hold: 0.09, dec: 0.05, g: 0.2, f0: 2300, f1: 1520, fk: 0.16 }); } return s.out(0.5); } },
  amb_owl: { v: 2, make: (n) => { const s = new Snd(1.8, n * 5 + 4); [[0, 0.16], [0.42, 0.07], [0.6, 0.07], [0.82, 0.3]].forEach(([t, h]) => s.tone({ t, atk: 0.04, hold: h, dec: 0.05, g: 0.5, f0: 372, f1: 345, fk: 0.2 })); return s.out(0.5); } },
  amb_cricket: { v: 3, make: (n) => { const s = new Snd(1.0, n * 5 + 6), f = 4100 + n * 160; for (let i = 0; i < 9; i++) s.tone({ t: i * 0.055, atk: 0.004, hold: 0.012, dec: 0.006, g: 0.3 * (i < 2 ? 0.5 : 1), f0: f, wave: 'sin' }); return s.out(0.35); } },
  amb_drip: { v: 3, make: (n) => new Snd(0.5, n * 5 + 8).tone({ atk: 0.001, dec: 0.03, g: 0.5, f0: 900 + n * 180, f1: 1700 + n * 200, fk: 0.03 }).echo([[0.09, 0.4], [0.17, 0.2]]).out(0.4) },
  amb_clank: { v: 3, make: (n) => new Snd(1.2, n * 5 + 9).ring({ f: [310 + n * 40, 742, 1180, 1960], dec: 0.16, g: 0.5, click: 0.3 }).echo([[0.11, 0.35], [0.23, 0.2]]).out(0.4) },
  amb_creak: { v: 2, make: (n) => new Snd(1.0, n * 5 + 10).tone({ atk: 0.1, hold: 0.25, dec: 0.1, g: 0.4, f0: 210, f1: 330, fk: 0.4, wave: 'saw', vib: 0.05, vf: 17 }).out(0.25) },
});
