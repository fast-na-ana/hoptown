// Extra building blocks for the prototypes, on top of Snd in src/synth.js
import { Snd, SR } from '/src/synth.js';
export { Snd, SR };
const TAU = Math.PI * 2;

// struck object with its own decay per partial: [[freq, gain, decay], ...], excited by a short noise burst so it never sounds like a pure beep
export function modal(s, t, list, g = 1, burst = 0.0015) {
  const s0 = Math.floor(t * SR), B = Math.max(1, Math.floor(burst * SR)), ex = Array.from({ length: B }, (_, i) => (s.r() * 2 - 1) * (1 - i / B));
  for (const [f0, a, dec] of list) {
    const f = f0 * (0.985 + s.r() * 0.03), rr = Math.exp(-1 / (dec * SR)), c = 2 * rr * Math.cos(TAU * f / SR), k = a * g * Math.sin(TAU * f / SR) * 0.9 / Math.sqrt(B / 3);
    let y1 = 0, y2 = 0; const end = Math.min(s.n, s0 + Math.ceil(dec * 8 * SR));
    for (let i = s0; i < end; i++) { const j = i - s0, y = (j < B ? ex[j] * k * 8 : 0) + c * y1 - rr * rr * y2; y2 = y1; y1 = y; s.d[i] += y; }
  }
  return s;
}
// one-pole high-pass over the whole sound: takes out rumble no small speaker can play
export function lowcut(s, f) { const a = Math.exp(-TAU * f / SR); let x1 = 0, y = 0; for (let i = 0; i < s.n; i++) { const x = s.d[i]; y = a * (y + x - x1); x1 = x; s.d[i] = y; } return s; }

// mono in the middle + a wide tail: early reflections off walls, then a dense noise tail that darkens as it dies
export function wide(s, { early = [], tail = 0, dec = 0.3, pre = 0.02, f0 = 3000, f1 = 400, lc = 120, peak = 0.95 }) {
  const out = [0, 1].map((c) => {
    const o = new Snd(s.n / SR, 0); o.n = s.n; o.d = s.d.slice(); const add = new Float32Array(s.n);
    for (const [sec, g, p] of early) { const off = Math.floor(sec * SR * (c ? 1.013 : 1)), k = g * (c ? 0.5 + p / 2 : 0.5 - p / 2) * 1.6; let y = 0; for (let i = off; i < s.n; i++) { y += (s.d[i - off] - y) * 0.4; add[i] += y * k; } }
    for (let i = 0; i < s.n; i++) o.d[i] += add[i];
    if (tail) { const t = new Snd(s.n / SR, 977 + c * 131); t.noise({ t: pre, atk: 0.012, dec, g: tail, type: 'lp', f0, f1, fk: dec * 0.8, rough: 0.35 }); lowcut(t, lc); for (let i = 0; i < s.n; i++) o.d[i] += t.d[i]; }
    return o;
  });
  let m = 0; for (const o of out) for (const x of o.d) m = Math.max(m, Math.abs(x));
  const k = peak / m, F = Math.floor(0.05 * SR); return { ch: out.map(o => o.d.map((x, i) => x * k * (i > s.n - F ? (s.n - i) / F : 1))) };
}
