// Sound synthesis in plain JS: every effect in the game is rendered once into a small sample buffer,
// then audio.js just plays the samples (one source per sound at runtime, no node graphs per shot).
// Nothing here touches the browser, so the same code can be rendered and measured in Node.
export const SR = 44100;
const TAU = Math.PI * 2;

// wall echoes: [seconds, gain, left -1 .. right 1]
const ROOM = [[0.011, 0.24, -0.9], [0.019, 0.22, 0.9]], STREET = [[0.017, 0.3, -0.8], [0.029, 0.26, 0.9], [0.047, 0.2, 0.5], [0.071, 0.15, -0.6]], FAR = [...STREET, [0.13, 0.3, 0.7], [0.21, 0.24, -0.8], [0.37, 0.16, 0.6], [0.56, 0.1, -0.5]];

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

  // struck object: partials that each die at their own speed, set off by a tiny burst of noise, so it never sounds like a beep
  modal(t, list, g = 1, burst = 0.0015) {
    const { sr, d } = this, s0 = Math.floor(t * sr), B = Math.max(1, Math.floor(burst * sr)), ex = Array.from({ length: B }, (_, i) => (this.r() * 2 - 1) * (1 - i / B));
    for (const [f0, a, dec] of list) {
      const f = f0 * (0.985 + this.r() * 0.03), rr = Math.exp(-1 / (dec * sr)), c = 2 * rr * Math.cos(TAU * f / sr), k = a * g * Math.sin(TAU * f / sr) * 7.2 / Math.sqrt(B / 3), end = Math.min(this.n, s0 + Math.ceil(dec * 8 * sr));
      let y1 = 0, y2 = 0;
      for (let i = s0; i < end; i++) { const j = i - s0, y = (j < B ? ex[j] * k : 0) + c * y1 - rr * rr * y2; y2 = y1; y1 = y; d[i] += y; }
    }
    return this;
  }
  // the same from a plain list of frequencies: metal, wood, glass
  ring({ t = 0, f = [1000], dec = 0.04, g = 0.3, click = 0.4, spread = 0.02 }) {
    this.modal(t, f.map((x, i) => [x * (1 + (this.r() - 0.5) * spread), 1 / (1 + i * 0.3), dec / (1 + i * 0.45)]), g);
    if (click) this.noise({ t, atk: 0.0002, dec: 0.0025, g: g * click, type: 'hp', f0: 2600 });
    return this;
  }
  // takes out rumble no small speaker can play
  lowcut(f) { const a = Math.exp(-TAU * f / this.sr), d = this.d; let x1 = 0, y = 0; for (let i = 0; i < this.n; i++) { const x = d[i]; y = a * (y + x - x1); x1 = x; d[i] = y; } return this; }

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
  // stereo: the sound itself in the middle, echoes off the walls left and right, then a wide tail that darkens as it dies
  wide(peak = 0.9, { early = ROOM, tail = 0, dec = 0.2, pre = 0.015, f0 = 3000, f1 = 500, lc = 150, dry = 1 } = {}) {
    const { sr, n } = this, F = Math.floor(0.03 * sr), ch = [0, 1].map((c) => {
      const o = this.d.map(x => x * dry);
      for (const [sec, g, p] of early) { const off = Math.floor(sec * sr * (c ? 1.013 : 1)), k = g * (c ? 0.5 + p / 2 : 0.5 - p / 2) * 1.6; let y = 0; for (let i = off; i < n; i++) { y += (this.d[i - off] - y) * 0.4; o[i] += y * k; } }
      if (tail) { const t = new Snd(n / sr, 977 + c * 131, sr); t.noise({ t: pre, atk: 0.012, dec, g: tail, type: 'lp', f0, f1, fk: dec * 0.8, rough: 0.35 }).lowcut(lc); for (let i = 0; i < n; i++) o[i] += t.d[i]; }
      return o;
    });
    let m = 0; for (const o of ch) for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(o[i]));
    for (const o of ch) for (let i = 0; i < n; i++) o[i] *= peak / (m || 1) * Math.min(1, (n - i) / F);
    return { ch };
  }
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
// Every shot is a shock front, a blast in the range small speakers can play, a punch below it and the gun's own
// moving parts, plus something only that gun has. The echo rolling away is a separate stereo sound (TAILS).
// size stretches everything, c/b/p = crack, blast and punch frequency, mech = [when, pitch, loudness] of the parts moving
const PARTS = [[1180, 0.5, 0.012], [2240, 0.7, 0.01], [3410, 0.6, 0.008], [4870, 0.4, 0.006], [6900, 0.25, 0.004]];
const parts = (s, t, k = 1, g = 0.3) => s.modal(t, PARTS.map(([f, a, d]) => [f * k, a, d / Math.sqrt(k)]), g);
const GUNS = {
  // crisp, with a small electric zip behind it
  rifle: { len: 0.42, size: 1, c: 4200, b: 1500, p: 310, crack: 1, body: 1, punch: 0.9, drive: 2.6, mech: [[0.028, 1, 0.28], [0.055, 1.25, 0.2]], own: (s) => s.tone({ t: 0.004, dec: 0.022, g: 0.16, f0: 3300, f1: 700, fk: 0.012, wave: 'tri' }) },
  // tight and tuned like a snare drum
  burst: { len: 0.38, size: 0.8, c: 4800, b: 1900, p: 360, crack: 1.15, body: 0.9, punch: 0.8, drive: 2.4, mech: [[0.024, 1.3, 0.22]], own: (s) => s.modal(0.001, [[392, 0.9, 0.03], [784, 0.6, 0.02], [1175, 0.4, 0.014]], 0.55) },
  // a big glove on a heavy bag
  brute: { len: 0.5, size: 1.45, c: 3000, b: 1050, p: 250, crack: 0.8, body: 1.35, punch: 1.25, drive: 3.2, mech: [[0.042, 0.7, 0.32], [0.078, 0.85, 0.2]], own: (s) => s.noise({ t: 0.004, dec: 0.03, g: 0.7, f0: 520, f1: 300, q: 1.1 }) },
  // machinery: more metal than any other gun
  lmg: { len: 0.46, size: 1.2, c: 3300, b: 1150, p: 270, crack: 0.85, body: 1.15, punch: 1.05, drive: 3, mech: [[0.02, 0.62, 0.5], [0.041, 0.8, 0.42], [0.063, 1.05, 0.26]], own: (s) => s.modal(0.01, [[540, 0.6, 0.03], [1290, 0.5, 0.022]], 0.4) },
  // dry and buzzing
  smg: { len: 0.3, size: 0.62, c: 5200, b: 2100, p: 400, crack: 0.95, body: 0.95, punch: 0.6, drive: 2.2, mech: [[0.018, 1.5, 0.3], [0.036, 1.8, 0.18]], own: (s) => { for (let i = 0; i < 4; i++) s.noise({ t: 0.008 + i * 0.0075, dec: 0.003, g: 0.4 * (1 - i * 0.2), f0: 2600, q: 1.4 }); } },
  // a quick pop with an arcade button in it
  mpistol: { len: 0.26, size: 0.52, c: 5600, b: 2400, p: 470, crack: 0.9, body: 0.85, punch: 0.55, drive: 2, mech: [[0.02, 1.9, 0.26]], own: (s) => s.tone({ t: 0.002, dec: 0.013, g: 0.3, f0: 1500, f1: 520, fk: 0.007, wave: 'tri' }) },
  // a clean smack
  pistol: { len: 0.36, size: 0.78, c: 4400, b: 1700, p: 350, crack: 1.1, body: 0.95, punch: 0.8, drive: 2.5, mech: [[0.034, 1.2, 0.34], [0.06, 1.55, 0.2]] },
  // hammer on an anvil
  hcannon: { len: 0.8, size: 1.7, c: 3200, b: 1000, p: 250, crack: 1.1, body: 1.3, punch: 1.2, drive: 3.4, mech: [[0.085, 0.8, 0.24]], own: (s) => s.modal(0.003, [[1410, 0.5, 0.16], [2270, 0.42, 0.12], [3890, 0.28, 0.07]], 0.13) },
  // a hard crack that rings through iron bars
  dmr: { len: 0.7, size: 1.35, c: 4600, b: 1350, p: 290, crack: 1.4, body: 1, punch: 0.85, drive: 3, mech: [[0.05, 0.95, 0.24]], own: (s) => s.modal(0.004, [[830, 0.5, 0.1], [1375, 0.42, 0.08], [2150, 0.3, 0.06]], 0.13) },
  sniper: { len: 1.1, size: 2.3, c: 4200, b: 1500, p: 310, crack: 1.3, body: 1.5, punch: 0.66, drive: 3.6, mech: [], own: (s) => s.noise({ t: 0.02, atk: 0.02, dec: 0.16, g: 0.35, f0: 1900, f1: 500, fk: 0.1, q: 0.5 }) },
  // a door coming off its hinges
  shotgun: { len: 0.8, size: 1.9, c: 2700, b: 900, p: 235, crack: 0.95, body: 1.7, punch: 1.05, drive: 3.8, mech: [], own: (s) => s.modal(0.006, [[210, 0.8, 0.04], [365, 0.7, 0.03], [610, 0.5, 0.02]], 0.7) },
  // blunt, with a rattle of hail
  autosg: { len: 0.55, size: 1.4, c: 3000, b: 1050, p: 260, crack: 0.8, body: 1.45, punch: 0.9, drive: 3.3, mech: [[0.06, 0.7, 0.34]], own: (s) => s.debris({ t: 0.03, dur: 0.16, n: 12, g: 0.34, lo: 2400, hi: 6500, dec: 0.004 }) },
};
function gun(seed, o) {
  const s = new Snd(o.len, seed), v = 0.97 + s.r() * 0.06, z = o.size, q = Math.sqrt(z);
  s.noise({ atk: 0.0001, dec: 0.0022, g: 2.2 * o.crack, type: 'hp', f0: 2200 });
  s.noise({ atk: 0.0002, dec: 0.012 * z, g: 1.5 * o.crack, f0: o.c * v, f1: o.c * 0.52, fk: 0.01, q: 0.5 });
  s.noise({ atk: 0.0004, dec: 0.034 * z, g: 1.7 * o.body, f0: o.b * v, f1: o.b * 0.42, fk: 0.03 * z, q: 0.5 });
  s.noise({ atk: 0.001, dec: 0.055 * z, g: 0.8 * o.body, type: 'lp', f0: 900, f1: 260, fk: 0.05 * z });
  s.tone({ atk: 0.0006, dec: 0.048 * z, g: o.punch * 1.4, f0: o.p / q * v, f1: Math.max(44, o.p * 0.27 / q), fk: 0.014 * z });
  if (o.own) o.own(s);
  s.sat(o.drive);
  for (const [t, k, g] of o.mech) parts(s, t * (0.95 + s.r() * 0.1), k * v, g);
  return s.lowcut(34).out(0.95, 0.03);
}
// the report rolling away between the houses, in stereo: from a dry slap to a sniper shot that hangs in the air
const tail = (len, o) => ({ v: 2, make: (n) => { const s = new Snd(len, n * 3); s.noise({ dec: 0.02, g: 1, f0: o.f0 * 0.5, q: 0.5 }).sat(1.5); return s.wide(0.9, { dry: 0, ...o }); } });
const TAILS = {
  tail_s: tail(0.6, { early: STREET, tail: 0.5, dec: 0.1, f0: 4200, f1: 1000, lc: 260 }), tail_m: tail(0.95, { early: STREET, tail: 0.6, dec: 0.17, f0: 3600, f1: 650, lc: 200 }),
  tail_l: tail(1.5, { early: FAR.slice(0, 6), tail: 0.7, dec: 0.28, f0: 3000, f1: 480, lc: 150 }), tail_xl: tail(2.6, { early: FAR, tail: 0.8, dec: 0.52, f0: 3200, f1: 420, lc: 150 }),
};
export const TAIL = { smg: 'tail_s', mpistol: 'tail_s', pistol: 'tail_s', burst: 'tail_m', rifle: 'tail_m', lmg: 'tail_m', brute: 'tail_m', autosg: 'tail_l', shotgun: 'tail_l', hcannon: 'tail_l', dmr: 'tail_l', sniper: 'tail_xl' };

// Silencers. Each gun has its own (attachments.js names them), so each one hushes the shot in its own way.
// They all share a short muffled thump and the gun's parts moving, so any of them is still heard as a shot.
const hush = (s, z, g = 1) => s.noise({ atk: 0.0008, dec: 0.016 * z, g: 0.9 * g, f0: 1150 / Math.sqrt(z), f1: 480 / Math.sqrt(z), fk: 0.018 * z, q: 0.6 }).tone({ dec: 0.024 * z, g: 0.5 * g, f0: 250 / Math.sqrt(z), f1: 95 / Math.sqrt(z), fk: 0.012 });
const SILENCERS = {
  // Dark Matter: the shot falls into a hole
  rifle: [0.5, (s) => { hush(s, 1); s.tone({ t: 0.006, atk: 0.004, dec: 0.05, g: 0.5, f0: 1250, f1: 105, fk: 0.035 }).tone({ t: 0.05, atk: 0.09, dec: 0.022, g: 0.13, f0: 180, f1: 420, fk: 0.1, wave: 'tri' }); parts(s, 0.03, 1.1, 0.2); }],
  // Bumble Hush: a bee leaving in a hurry
  smg: [0.3, (s) => { hush(s, 0.7, 0.9); for (let i = 0; i < 6; i++) s.tone({ t: 0.008 + i * 0.0105, atk: 0.002, dec: 0.005, g: 0.34 * (1 - i * 0.12), f0: 480 - i * 26, wave: 'saw' }); parts(s, 0.02, 1.7, 0.16); }],
  // Soundproofing: a pillow fight with weight behind it
  shotgun: [0.5, (s) => { hush(s, 2.1, 1.1); s.noise({ t: 0.012, atk: 0.02, dec: 0.06, g: 0.5, f0: 800, f1: 420, q: 0.5, rough: 0.8 }).noise({ t: 0.12, atk: 0.02, dec: 0.04, g: 0.2, f0: 1500, q: 0.6, rough: 0.9 }); }],
  // Owl Feathers: a wing going past, and something hollow answering
  sniper: [0.9, (s) => { hush(s, 1.7); s.noise({ t: 0.01, atk: 0.06, dec: 0.12, g: 0.55, f0: 2600, f1: 600, fk: 0.12, q: 1.1 }).tone({ t: 0.1, atk: 0.04, hold: 0.05, dec: 0.09, g: 0.16, f0: 392, f1: 345, fk: 0.12 }); }],
  // Trumpet Mute: a plugged brass note. A burst climbs a chord (audio.js)
  burst: [0.4, (s) => { hush(s, 0.8, 0.8); for (let h = 1; h <= 6; h++) s.tone({ t: 0.004, atk: 0.006 + h * 0.003, hold: 0.012, dec: 0.045 / Math.sqrt(h), g: [0, 0.16, 0.2, 0.34, 0.26, 0.12, 0.06][h], f0: 349 * h * 0.97, f1: 349 * h, fk: 0.01 }); parts(s, 0.024, 1.4, 0.12); }],
  // Silent Treatment: tape over its mouth, and a corner of it tearing
  dmr: [0.4, (s) => { hush(s, 1.2); for (let i = 0; i < 9; i++) s.noise({ t: 0.04 + i * 0.008, dec: 0.0025, g: 0.3 + i * 0.03, f0: 2300 + i * 260, q: 1.6 }); parts(s, 0.035, 0.9, 0.2); }],
  // Hibernation: a grumpy huff out of a cave
  lmg: [0.36, (s) => { hush(s, 1.2); for (let i = 0; i < 5; i++) s.tone({ t: 0.004 + i * 0.013, atk: 0.003, dec: 0.008, g: 0.42 * (1 - i * 0.14), f0: 170 - i * 9, wave: 'saw' }); s.noise({ t: 0.01, atk: 0.012, dec: 0.03, g: 0.4, f0: 620, q: 1.2 }); parts(s, 0.03, 0.7, 0.2); }],
  // Fog Bank: a puff of steam, a ship far away
  autosg: [0.6, (s) => { hush(s, 1.6); s.noise({ t: 0.008, atk: 0.02, dec: 0.08, g: 0.5, f0: 3000, f1: 1200, fk: 0.08, q: 0.5 }); for (const [f, g] of [[147, 0.1], [294, 0.07], [441, 0.035]]) s.tone({ t: 0.05, atk: 0.05, hold: 0.08, dec: 0.07, g, f0: f }); }],
  // Mouthguard: a body shot and the breath that goes with it
  brute: [0.36, (s) => { hush(s, 1.5, 1.1); s.noise({ dec: 0.02, g: 0.6, f0: 420, q: 1.2 }).noise({ t: 0.018, atk: 0.008, hold: 0.018, dec: 0.018, g: 0.4, f0: 5200, q: 1 }); }],
  // Library Rules: shh, and a page turns
  pistol: [0.42, (s) => { hush(s, 0.75, 0.8); s.noise({ t: 0.012, atk: 0.02, hold: 0.05, dec: 0.03, g: 0.5, f0: 3100, f1: 3700, q: 1.5 }).noise({ t: 0.15, atk: 0.02, dec: 0.025, g: 0.24, f0: 2400, f1: 4200, q: 0.8, rough: 0.9 }); }],
  // Velvet Glove: a hammer wrapped in cloth, the anvil only just touched
  hcannon: [0.6, (s) => { hush(s, 1.9, 1.1); s.modal(0.03, [[1410, 0.5, 0.11], [2270, 0.35, 0.08]], 0.05); s.noise({ t: 0.02, atk: 0.015, dec: 0.03, g: 0.3, f0: 1000, q: 0.6, rough: 0.8 }); }],
  // Mute Mode: an old handheld with the volume nearly off
  mpistol: [0.24, (s) => { hush(s, 0.6, 0.7); [988, 740, 494, 330].forEach((f, i) => s.tone({ t: 0.003 + i * 0.011, atk: 0.0006, hold: 0.008, dec: 0.002, g: 0.24 - i * 0.03, f0: f, wave: 'sq' })); }],
};

// What the other parts add on top of a shot, and the signature part of each gun
const layer = (len, fn, peak = 0.8, v = 2) => ({ v, make: (n) => { const s = new Snd(len, n * 19 + 3); fn(s); return s.out(peak); } });
const ADDONS = {
  add_comp: layer(0.3, (s) => s.noise({ atk: 0.0002, dec: 0.012, g: 1, f0: 5200, f1: 2600, q: 0.6 }).noise({ t: 0.006, atk: 0.006, dec: 0.045, g: 0.6, f0: 3400, f1: 1300, fk: 0.05, q: 0.6 })),         // gas slammed out sideways
  add_choke: layer(0.2, (s) => s.modal(0, [[610, 1, 0.03], [1240, 0.6, 0.02], [2050, 0.3, 0.012]], 1)),       // hollow tonk
  add_spike: layer(0.4, (s) => s.modal(0.004, [[3720, 1, 0.09], [5630, 0.6, 0.07], [7900, 0.3, 0.04]], 0.8)),   // the blade sings along
  add_short: layer(0.16, (s) => s.noise({ dec: 0.018, g: 1, f0: 1900, f1: 900, q: 0.7 }).noise({ dec: 0.004, g: 0.8, type: 'hp', f0: 3500 }).sat(2)),    // a rude bark
  add_long: layer(0.4, (s) => s.tone({ atk: 0.004, dec: 0.07, g: 0.8, f0: 210, f1: 105, fk: 0.05 }).noise({ atk: 0.006, dec: 0.07, g: 0.5, f0: 620, f1: 380, q: 1 })),   // the pipe speaks
  add_drum: layer(0.2, (s) => { for (let i = 0; i < 5; i++) s.modal(0.02 + i * 0.017 + s.r() * 0.006, [[1900 + s.r() * 900, 1, 0.006], [3300 + s.r() * 900, 0.6, 0.004]], 0.5 + s.r() * 0.5); }, 0.6, 3),   // rounds rattling in the drum
  add_light: layer(0.14, (s) => s.modal(0.02, [[2600, 0.8, 0.014], [3950, 0.5, 0.01]], 0.8), 0.5), add_heavy: layer(0.2, (s) => s.modal(0.004, [[140, 1, 0.03], [262, 0.7, 0.02]], 1, 0.004), 0.7),
  core_rifle: layer(0.2, (s) => s.tone({ t: 0.03, atk: 0.004, dec: 0.025, g: 0.7, f0: 700, f1: 2900, fk: 0.03, wave: 'tri' }).noise({ t: 0.03, dec: 0.02, g: 0.4, f0: 6000, q: 1 })),              // charging up again
  core_smg: layer(0.2, (s) => { for (let i = 0; i < 9; i++) s.tone({ t: 0.006 + i * 0.0085, atk: 0.001, dec: 0.004, g: 0.6 * (1 - i * 0.08), f0: 330 + i * 14, wave: 'saw' }); }),                      // the hive
  core_shotgun: layer(0.5, (s) => s.tone({ dec: 0.1, g: 1, f0: 230, f1: 62, fk: 0.04 }).noise({ t: 0.01, dec: 0.08, g: 0.5, f0: 700, f1: 260, q: 0.8 }).sat(2)),                                       // one big lump
  core_sniper: layer(0.4, (s) => { for (let i = 0; i < 12; i++) s.noise({ t: 0.06 + i * 0.016, atk: 0.003, dec: 0.004, g: 0.7 * Math.sin((i + 1) / 13 * Math.PI), f0: 1500 + i * 60, q: 1.8 }); }),   // humming wings
  core_burst: layer(0.4, (s) => s.modal(0, [[392, 1, 0.09], [784, 0.6, 0.07], [1175, 0.4, 0.05], [1568, 0.25, 0.03]], 1)),    // a struck string
  core_dmr: layer(0.12, (s) => s.modal(0.012, [[3100, 1, 0.006], [4700, 0.7, 0.004]], 1).modal(0.05, [[2500, 0.8, 0.008]], 0.7)),   // tick, tick
  core_lmg: layer(0.4, (s) => s.noise({ t: 0.02, atk: 0.03, dec: 0.08, g: 1, f0: 5200, f1: 3400, q: 0.8 })),                  // steam
  core_autosg: layer(0.5, (s) => s.noise({ t: 0.01, atk: 0.07, dec: 0.07, g: 1, f0: 500, f1: 1900, fk: 0.12, q: 2.2 })),      // wind spinning up
  core_brute: layer(0.9, (s) => s.modal(0.004, [[1046, 1, 0.2], [2093, 0.6, 0.16], [2794, 0.4, 0.1]], 0.9)),                 // the ring bell
  core_pistol: layer(0.16, (s) => s.modal(0.01, [[2150, 1, 0.008], [900, 0.8, 0.01]], 1).modal(0.055, [[3520, 0.7, 0.03]], 0.6)),     // typewriter
  core_hcannon: layer(1.4, (s) => s.noise({ t: 0.05, atk: 0.05, dec: 0.3, g: 1, type: 'lp', f0: 900, f1: 220, fk: 0.3, rough: 0.9 }).noise({ dec: 0.02, g: 0.5, f0: 6500, q: 1 }).lowcut(90)),    // thunder
  core_mpistol: layer(0.12, (s) => s.tone({ t: 0.012, atk: 0.0006, hold: 0.012, dec: 0.003, g: 0.5, f0: 880, wave: 'sq' }).tone({ t: 0.028, atk: 0.0006, hold: 0.012, dec: 0.003, g: 0.5, f0: 1320, wave: 'sq' })),   // coin
};

// ---------------------------------------------------------------- footsteps and body movement, per surface
const STEP = {
  stone: (s, k) => { const j = 0.88 + s.r() * 0.24; s.noise({ dec: 0.009, g: 1, f0: 1250 * j, f1: 700, q: 0.6 }).tone({ dec: 0.018, g: 0.5 * k, f0: 190 * j, f1: 95 }).noise({ atk: 0.0002, dec: 0.003, g: 0.6, type: 'hp', f0: 3000 }).debris({ t: 0.008, dur: 0.07, n: 9, g: 0.3, lo: 2200, hi: 6000, dec: 0.004 }).noise({ t: 0.062 * j, dec: 0.01, g: 0.45, f0: 1700 * j, q: 0.6, rough: 0.6 }); },
  wood: (s, k) => { const j = 0.9 + s.r() * 0.2; s.modal(0, [[178, 1, 0.03], [312, 0.9, 0.026], [540, 0.7, 0.018], [905, 0.45, 0.012], [1480, 0.3, 0.007]].map(([f, a, d]) => [f * j, a, d]), 1.1 * k, 0.003).noise({ dec: 0.007, g: 0.35, f0: 2100, q: 0.6 }).modal(0.066 * j, [[240, 0.5, 0.02], [610, 0.5, 0.012], [1300, 0.3, 0.006]], 0.6, 0.002); },
  metal: (s, k) => { const j = 0.94 + s.r() * 0.12; s.modal(0, [[285, 0.8, 0.05], [640, 0.7, 0.07], [1130, 0.6, 0.06], [1870, 0.45, 0.045], [2900, 0.3, 0.03]].map(([f, a, d]) => [f * j, a, d]), 0.8 * k).noise({ dec: 0.01, g: 0.6, f0: 1300, q: 0.6 }).modal(0.07 * j, [[1130 * j, 0.5, 0.03], [2400 * j, 0.4, 0.015]], 0.4); },
  grass: (s, k) => { const j = 0.9 + s.r() * 0.2; s.tone({ dec: 0.024, g: 0.5 * k, f0: 150 * j, f1: 75 }).noise({ dec: 0.014, g: 0.6, f0: 620 * j, q: 0.7 }).debris({ t: 0.004, dur: 0.1, n: 16, g: 0.42, lo: 2000 * j, hi: 5200, dec: 0.007 }).noise({ t: 0.05, atk: 0.01, dec: 0.024, g: 0.28, f0: 3400 * j, q: 0.6, rough: 0.9 }); },
  sand: (s, k) => { const j = 0.9 + s.r() * 0.2; s.tone({ dec: 0.02, g: 0.4 * k, f0: 140 * j, f1: 70 }).noise({ atk: 0.005, dec: 0.026, g: 0.7, f0: 1500 * j, f1: 900, q: 0.5, rough: 0.7 }).debris({ t: 0.01, dur: 0.1, n: 14, g: 0.24, lo: 2600, hi: 6500, dec: 0.004 }).noise({ t: 0.055, atk: 0.01, dec: 0.02, g: 0.3, f0: 2300 * j, q: 0.6, rough: 0.8 }); },
};
export const SURFACES = Object.keys(STEP);

// thumb piano used for every notification, so they all sound like one family (C major pentatonic)
function mallet(s, t, f, g = 0.5, dec = 0.16) {
  s.tone({ t, atk: 0.0015, dec, g, f0: f }); s.tone({ t, atk: 0.001, dec: dec * 0.45, g: g * 0.3, f0: f * 2.98 }); s.tone({ t, atk: 0.001, dec: 0.018, g: g * 0.22, f0: f * 6.2 });
  s.modal(t, [[f * 0.5, 0.5, 0.02], [1900, 0.5, 0.005]], g * 0.5);
}
const sparkle = (s, t, n = 8, g = 0.05) => { for (let i = 0; i < n; i++) s.tone({ t: t + i * 0.035 + s.r() * 0.02, atk: 0.001, dec: 0.05, g: g * (1 - i / n * 0.6), f0: [2093, 2349, 2637, 3136, 3520, 4186][Math.floor(s.r() * 6)] }); };
const HALL = { early: [...ROOM, [0.043, 0.16, 0.6], [0.067, 0.12, -0.7]], tail: 0 };
const N = { C4: 261.6, D4: 293.7, E4: 329.6, G4: 392, A4: 440, C5: 523.3, D5: 587.3, E5: 659.3, G5: 784, A5: 880, C6: 1046.5, D6: 1174.7, E6: 1318.5, G6: 1568 };
const notes = (len, list, peak = 0.7) => (seed) => { const s = new Snd(len, seed); for (const [t, n, g, d] of list) mallet(s, t, typeof n === 'string' ? N[n] : n, g, d); return s.wide(peak, HALL); };

// ---------------------------------------------------------------- the catalogue: name -> { v: variants, make(seed) }
export const SOUNDS = {};
for (const g in GUNS) SOUNDS['gun_' + g] = { v: 3, make: (n) => gun(n * 7 + g.length, GUNS[g]) };
for (const g in SILENCERS) SOUNDS['sil_' + g] = { v: 3, make: (n) => { const s = new Snd(SILENCERS[g][0], n * 7 + g.length); SILENCERS[g][1](s); return s.sat(1.2).lowcut(60).out(0.62, 0.03); } };
Object.assign(SOUNDS, TAILS, ADDONS);
for (const k of SURFACES) {
  SOUNDS['step_' + k] = { v: 6, make: (n) => { const s = new Snd(0.28, n * 13 + k.length); STEP[k](s, 1); return s.out(0.8); } };
  SOUNDS['land_' + k] = { v: 2, make: (n) => { const s = new Snd(0.34, n * 17 + k.length); STEP[k](s, 1.3); return s.tone({ dec: 0.06, g: 1, f0: 170, f1: 62, fk: 0.03 }).noise({ dec: 0.04, g: 0.8, type: 'lp', f0: 700, f1: 260 }).sat(1.4).out(0.9); } };
}
const one = (len, fn, peak = 0.85, v = 1) => ({ v, make: (n) => fn(new Snd(len, n * 31 + 5)).out(peak) });
Object.assign(SOUNDS, {
  // ---- handling
  dry: one(0.12, (s) => s.ring({ f: [2700, 4100], dec: 0.012, g: 0.5 }).noise({ dec: 0.008, g: 0.4, type: 'lp', f0: 900 }), 0.5),
  magOut: one(0.24, (s) => s.ring({ f: [1500, 2450, 3600], dec: 0.016, g: 0.5 }).noise({ t: 0.02, atk: 0.02, dec: 0.045, g: 0.4, f0: 1900, f1: 900, q: 0.8, rough: 0.6 }), 0.55),
  magIn: one(0.3, (s) => { s.noise({ atk: 0.014, dec: 0.02, g: 0.3, f0: 1500, rough: 0.6 }).modal(0.045, [[240, 0.8, 0.02], [520, 1, 0.024], [1130, 0.6, 0.016]], 1); parts(s, 0.047, 0.85, 0.55); return s; }, 0.7, 2),
  // bigger magazines go in with weight, a drum keeps ratcheting, a quick one zips
  magDrum: one(0.6, (s) => { s.modal(0.03, [[150, 1, 0.04], [330, 1, 0.035], [760, 0.6, 0.02]], 1.1, 0.003); for (let i = 0; i < 6; i++) parts(s, 0.13 + i * 0.038, 1.15 + i * 0.05, 0.4); return s; }, 0.72, 2),
  magExt: one(0.36, (s) => { s.noise({ atk: 0.03, dec: 0.02, g: 0.3, f0: 1200, rough: 0.7 }).modal(0.06, [[185, 1, 0.03], [410, 1, 0.028], [890, 0.6, 0.018]], 1.1, 0.002); parts(s, 0.064, 0.75, 0.5); return s; }, 0.72, 2),
  magFast: one(0.26, (s) => { s.noise({ atk: 0.03, dec: 0.012, g: 0.6, f0: 1600, f1: 4200, fk: 0.03, q: 1.2 }); parts(s, 0.045, 1.25, 0.9); return s; }, 0.7, 2),
  rack: one(0.32, (s) => { parts(s, 0, 1, 0.7); s.noise({ t: 0.01, atk: 0.012, dec: 0.03, g: 0.3, f0: 2600, f1: 3400, rough: 0.7 }).modal(0.1, [[720, 0.6, 0.02]], 1); parts(s, 0.1, 1, 1); return s; }, 0.65, 2),
  pumpBack: one(0.2, (s) => s.noise({ atk: 0.012, dec: 0.03, g: 0.5, f0: 1300, f1: 2000, rough: 0.4 }).ring({ t: 0.05, f: [980, 1720, 2600], dec: 0.022, g: 0.7, click: 0.9 }), 0.65),
  pumpFwd: one(0.3, (s) => { s.noise({ atk: 0.012, dec: 0.025, g: 0.3, f0: 3000, f1: 1900, rough: 0.7 }).modal(0.05, [[430, 0.9, 0.025], [860, 0.7, 0.02]], 1); parts(s, 0.05, 1, 1); return s; }, 0.75, 2),
  shell: one(0.16, (s) => s.ring({ f: [1250, 2150, 3300], dec: 0.018, g: 0.6 }).noise({ t: 0.018, atk: 0.006, dec: 0.016, g: 0.4, f0: 2100 }), 0.55, 2),
  draw: one(0.22, (s) => s.noise({ atk: 0.02, dec: 0.035, g: 0.5, f0: 900, f1: 1900, q: 0.6, rough: 0.5 }).ring({ t: 0.07, f: [2100, 3400], dec: 0.014, g: 0.3 }), 0.4),
  aim: one(0.12, (s) => s.noise({ atk: 0.012, dec: 0.02, g: 0.5, f0: 1100, f1: 1700, q: 0.7, rough: 0.4 }).ring({ t: 0.03, f: [3100, 4600], dec: 0.007, g: 0.1 }), 0.28),
  rustle: one(0.2, (s) => s.noise({ atk: 0.03, dec: 0.045, g: 0.5, f0: 1300, f1: 800, q: 0.6, rough: 0.7 }), 0.3),
  // ---- hits: short and dry so they cut through gunfire
  hit: one(0.1, (s) => s.noise({ atk: 0.0002, dec: 0.006, g: 1, f0: 2900, q: 1 }).noise({ dec: 0.012, g: 0.7, f0: 850, q: 0.8 }).tone({ dec: 0.012, g: 0.5, f0: 900, f1: 500, wave: 'tri' }), 0.66, 3),
  head: one(0.4, (s) => s.modal(0, [[2093, 1, 0.06], [3136, 0.8, 0.055], [5274, 0.5, 0.03], [7900, 0.25, 0.02]], 1).noise({ dec: 0.008, g: 0.7, f0: 1500, q: 0.7 }), 0.64),
  // a thump, then two bright notes. The second to sixth kill of a streak climb (audio.js)
  kill: { v: 1, make: () => { const s = new Snd(0.7, 5); s.noise({ dec: 0.02, g: 0.9, f0: 1000, f1: 450, q: 0.6 }).tone({ dec: 0.05, g: 0.9, f0: 250, f1: 95, fk: 0.02 }).sat(1.7); mallet(s, 0.05, N.G5, 0.45, 0.08); mallet(s, 0.115, N.C6, 0.6, 0.14); return s.wide(0.74, HALL); } },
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
  bounce: one(0.3, (s) => s.modal(0, [[930, 1, 0.03], [1710, 0.8, 0.035], [2960, 0.7, 0.028], [4630, 0.4, 0.016]], 1).noise({ dec: 0.008, g: 0.5, f0: 900 }), 0.6, 3),
  blink: one(0.62, (s) => s.tone({ atk: 0.003, dec: 0.12, g: 0.5, f0: 2100, f1: 210, fk: 0.09 }).tone({ atk: 0.05, dec: 0.1, g: 0.35, f0: 420, f1: 1680, fk: 0.1, wave: 'tri' }).noise({ atk: 0.05, dec: 0.08, g: 0.6, f0: 600, f1: 5200, fk: 0.1, q: 1.4 }).ring({ t: 0.13, f: [2350, 3520, 5270], dec: 0.1, g: 0.18, click: 0 }), 0.7),
  boom: { v: 2, make: (n) => new Snd(3, n * 11).noise({ atk: 0.0002, dec: 0.006, g: 2, type: 'hp', f0: 1800 }).noise({ atk: 0.0008, dec: 0.12, g: 2.2, f0: 1500, f1: 330, fk: 0.09, q: 0.4 }).noise({ atk: 0.003, dec: 0.26, g: 1.3, type: 'lp', f0: 1400, f1: 190, fk: 0.14 }).tone({ dec: 0.2, g: 0.95, f0: 190, f1: 50, fk: 0.06 }).sat(3.6).debris({ t: 0.22, dur: 1.7, n: 70, g: 0.16, lo: 900, hi: 6000, dec: 0.008 }).lowcut(34).wide(0.98, { early: FAR.slice(0, 7), tail: 1.2, dec: 0.6, f0: 2600, f1: 380, lc: 130 }) },
  bigBoom: { v: 1, make: (n) => new Snd(4.4, n * 11 + 3).noise({ atk: 0.0004, dec: 0.012, g: 2, type: 'hp', f0: 1500 }).noise({ atk: 0.001, dec: 0.26, g: 2.3, f0: 1200, f1: 240, fk: 0.16, q: 0.4 }).noise({ atk: 0.004, dec: 0.5, g: 1.5, type: 'lp', f0: 1300, f1: 150, fk: 0.25 }).tone({ dec: 0.42, g: 1.2, f0: 150, f1: 36, fk: 0.12 }).sat(4).debris({ t: 0.35, dur: 3, n: 130, g: 0.17, lo: 500, hi: 5200, dec: 0.012 }).lowcut(28).wide(0.98, { early: FAR, tail: 1.5, dec: 1, f0: 2200, f1: 260, lc: 90 }) },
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
  tick: { v: 1, make: (n) => { const s = new Snd(0.22, n); s.modal(0, [[1319, 1, 0.03], [2637, 0.5, 0.016], [660, 0.5, 0.012]], 0.8); return s.wide(0.55); } },
  go: { v: 1, make: notes(0.8, [[0, 'G4', 0.4, 0.06], [0, 'G5', 0.5, 0.06], [0.08, 'C5', 0.4, 0.2], [0.08, 'E5', 0.35, 0.2], [0.08, 'C6', 0.6, 0.22]], 0.7) },
  streak: { v: 1, make: (n) => { const s = new Snd(1, n); [['C5', 0], ['E5', 0.06], ['G5', 0.12], ['C6', 0.18], ['E6', 0.25]].forEach(([k, t], i) => mallet(s, t, N[k], 0.4 + i * 0.06, 0.08 + i * 0.03)); sparkle(s, 0.27, 7); return s.wide(0.7, HALL); } },
  level: { v: 1, make: (n) => { const s = new Snd(1.8, n); [['C5', 0], ['G5', 0.1], ['C6', 0.2], ['E6', 0.3], ['G6', 0.42]].forEach(([k, t], i) => mallet(s, t, N[k], 0.5, 0.12 + i * 0.05)); mallet(s, 0.42, N.C5, 0.45, 0.4); mallet(s, 0.42, N.E5, 0.35, 0.4); s.noise({ atk: 0.38, dec: 0.12, g: 0.12, f0: 1200, f1: 6000, fk: 0.3, q: 0.8 }); sparkle(s, 0.46, 14, 0.06); return s.wide(0.72, HALL); } },
  medal: { v: 1, make: (n) => { const s = new Snd(1.1, n); s.modal(0, [[880, 0.5, 0.02], [2350, 0.4, 0.012]], 0.5); mallet(s, 0.02, N.E5, 0.45, 0.09); mallet(s, 0.09, N.A5, 0.55, 0.16); mallet(s, 0.17, N.E6, 0.4, 0.24); sparkle(s, 0.2, 6, 0.04); return s.wide(0.62, HALL); } },
  pickup: { v: 1, make: notes(0.5, [[0, 'D5', 0.5, 0.05], [0.05, 'A5', 0.6, 0.09], [0.1, 'D6', 0.35, 0.12]], 0.6) },
  alert: { v: 1, make: notes(0.8, [[0, 'A4', 0.55, 0.1], [0, 'E4', 0.35, 0.1], [0.12, 'D4', 0.6, 0.2], [0.12, 'A4', 0.3, 0.16]], 0.7) },
  // the end of a match or round: a soft hit under a rush of air, then the music takes over (music.js)
  win: { v: 1, make: (n) => { const s = new Snd(2.2, n); s.noise({ atk: 0.16, dec: 0.05, g: 0.32, f0: 500, f1: 4200, fk: 0.14, q: 0.8 }).tone({ t: 0.17, dec: 0.14, g: 0.8, f0: 170, f1: 70, fk: 0.03 }); [['C5', 0.17], ['E5', 0.2], ['G5', 0.23], ['C6', 0.3], ['E6', 0.38]].forEach(([k, t], i) => mallet(s, t, N[k], 0.4, 0.3 + i * 0.04)); sparkle(s, 0.42, 12, 0.05); return s.wide(0.76, { ...HALL, tail: 0.1, dec: 0.3, pre: 0.17 }); } },
  lose: { v: 1, make: (n) => { const s = new Snd(2, n); s.noise({ atk: 0.02, dec: 0.16, g: 0.3, f0: 2400, f1: 300, fk: 0.14, q: 0.7 }).tone({ t: 0.02, dec: 0.16, g: 0.8, f0: 140, f1: 58, fk: 0.04 }); [['G4', 0.04], [311.1, 0.2], ['C4', 0.4], [311.1, 0.4]].forEach(([k, t], i) => mallet(s, t, typeof k === 'string' ? N[k] : k, 0.45, 0.24 + i * 0.06)); return s.wide(0.7, HALL); } },
  roundWin: { v: 1, make: (n) => { const s = new Snd(1.4, n); s.noise({ atk: 0.09, dec: 0.04, g: 0.28, f0: 700, f1: 3800, fk: 0.08, q: 0.8 }).tone({ t: 0.1, dec: 0.1, g: 0.6, f0: 170, f1: 75, fk: 0.03 }); [['G5', 0.1], ['C6', 0.17], ['E6', 0.25]].forEach(([k, t], i) => mallet(s, t, N[k], 0.45, 0.14 + i * 0.06)); return s.wide(0.68, HALL); } },
  roundLose: { v: 1, make: (n) => { const s = new Snd(1.2, n); s.tone({ dec: 0.12, g: 0.7, f0: 140, f1: 62, fk: 0.04 }).noise({ dec: 0.08, g: 0.3, f0: 1200, f1: 300, fk: 0.06 }); mallet(s, 0.03, N.A4, 0.45, 0.16); mallet(s, 0.17, N.E4, 0.5, 0.26); return s.wide(0.62, HALL); } },
  // a card sliding in: flick, land, shine
  card: { v: 2, make: (n) => { const s = new Snd(0.7, n * 5); s.noise({ atk: 0.05, dec: 0.02, g: 0.6, f0: 900, f1: 3600, fk: 0.05, q: 1 }).modal(0.075, [[310, 0.9, 0.02], [720, 0.7, 0.014], [1650, 0.4, 0.008]], 0.9, 0.002); mallet(s, 0.1, N[n === 1 ? 'E6' : 'D6'], 0.22, 0.14); return s.wide(0.5, HALL); } },
  planted: { v: 1, make: (n) => { const s = new Snd(1, n); parts(s, 0, 0.8, 0.6); [0.06, 0.19, 0.32].forEach((t, i) => { s.tone({ t, atk: 0.002, hold: 0.05, dec: 0.02, g: 0.4, f0: i === 1 ? 740 : 988, wave: 'sq' }); s.tone({ t, dec: 0.08, g: 0.5, f0: i === 1 ? 185 : 247 }); }); return s.wide(0.62, HALL); } },
  defused: { v: 1, make: (n) => { const s = new Snd(1.1, n); s.modal(0, [[2300, 1, 0.008], [3600, 0.6, 0.006]], 0.7).tone({ t: 0.02, atk: 0.004, dec: 0.07, g: 0.25, f0: 900, f1: 180, fk: 0.06 }); mallet(s, 0.13, N.E5, 0.5, 0.1); mallet(s, 0.22, N.A5, 0.5, 0.12); mallet(s, 0.31, N.E6, 0.55, 0.26); return s.wide(0.7, HALL); } },
  // ---- interface: little wooden and plastic things. Hover is played at different pitches (audio.js)
  ui_hover: { v: 1, make: (n) => { const s = new Snd(0.12, n); s.modal(0, [[1046, 1, 0.014], [3120, 0.3, 0.005]], 0.8); return s.wide(0.15, { early: ROOM }); } },
  ui_click: { v: 3, make: (n) => { const s = new Snd(0.2, n * 3); s.modal(0, [[620, 1, 0.012], [1390, 0.6, 0.008], [2900, 0.4, 0.004]], 0.9).modal(0.034, [[930, 0.5, 0.009], [2100, 0.3, 0.005]], 0.6); return s.wide(0.42); } },
  ui_tab: { v: 2, make: (n) => { const s = new Snd(0.3, n * 3); s.noise({ atk: 0.022, dec: 0.018, g: 0.4, f0: 1100, f1: 3200, fk: 0.03, q: 1 }).modal(0.03, [[784, 1, 0.018], [1570, 0.5, 0.012]], 0.9); return s.wide(0.4); } },
  ui_back: { v: 1, make: (n) => { const s = new Snd(0.35, n); s.noise({ atk: 0.012, dec: 0.03, g: 0.35, f0: 2600, f1: 800, fk: 0.03, q: 0.9 }).modal(0.02, [[659, 0.9, 0.02]], 0.8).modal(0.075, [[440, 1, 0.03], [880, 0.4, 0.015]], 0.9); return s.wide(0.42); } },
  ui_on: { v: 1, make: notes(0.35, [[0, 'E5', 0.4, 0.03], [0.05, 'A5', 0.55, 0.06]], 0.42) },
  ui_off: { v: 1, make: notes(0.35, [[0, 'A5', 0.4, 0.03], [0.05, 'E5', 0.5, 0.06]], 0.4) },
  // fitting something: a part snaps into place
  ui_pick: { v: 2, make: (n) => { const s = new Snd(0.5, n * 3); parts(s, 0, 1.1, 0.5); s.modal(0.045, [[520, 1, 0.022], [1130, 0.6, 0.014]], 0.9); parts(s, 0.047, 1.4, 0.5); mallet(s, 0.07, N.G5, 0.26, 0.1); return s.wide(0.5); } },
  ui_deny: { v: 1, make: (n) => { const s = new Snd(0.3, n); for (const t of [0, 0.085]) s.modal(t, [[196, 1, 0.024], [392, 0.7, 0.016], [830, 0.3, 0.008]], 1, 0.003); return s.wide(0.42); } },
  ui_confirm: { v: 1, make: (n) => { const s = new Snd(0.9, n); s.modal(0, [[262, 1, 0.03], [620, 0.6, 0.014]], 0.8, 0.003); mallet(s, 0.01, N.G4, 0.35, 0.06); mallet(s, 0.065, N.C5, 0.45, 0.08); mallet(s, 0.12, N.G5, 0.55, 0.14); mallet(s, 0.175, N.C6, 0.4, 0.2); return s.wide(0.6, HALL); } },
  // starting a match: the same, with a rush behind it
  ui_start: { v: 1, make: (n) => { const s = new Snd(1.5, n); s.noise({ atk: 0.24, dec: 0.1, g: 0.3, f0: 400, f1: 5000, fk: 0.22, q: 0.7 }).tone({ t: 0.25, dec: 0.13, g: 0.8, f0: 180, f1: 68, fk: 0.03 }); [['C5', 0], ['G5', 0.08], ['C6', 0.16], ['E6', 0.25], ['C5', 0.25], ['G5', 0.25]].forEach(([k, t]) => mallet(s, t, N[k], 0.42, t > 0.2 ? 0.28 : 0.08)); return s.wide(0.62, HALL); } },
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
