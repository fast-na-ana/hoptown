// The quiet beats after a round. Written as notes, rendered once in plain JS like the effects in synth.js, no files.
// render() is a generator: it hands back control after every few notes, so it can be spread over idle moments.
export const MSR = 32000;
const TAU = Math.PI * 2, hz = (m) => 440 * 2 ** ((m - 69) / 12);

// chords: [bass note, ...voicing] as MIDI numbers, one per bar. lead: [step, note, loudness], step = sixteenth note from the start.
// kick / snap: sixteenths in a bar. The last bar only rings out.
const SONGS = {
  // the whole match
  win: [
    { bpm: 88, chords: [[41, 60, 64, 67, 69], [43, 59, 62, 67, 71], [40, 59, 62, 67, 71], [45, 60, 64, 67, 72], [41, 60, 64, 67, 72]], kick: [0, 7, 10], snap: [4, 12], lead: [[2, 76, 0.7], [6, 79, 0.9], [9, 81, 0.7], [14, 79, 0.5], [18, 74, 0.7], [22, 79, 0.8], [25, 83, 0.7], [34, 79, 0.7], [38, 76, 0.8], [41, 74, 0.6], [46, 71, 0.6], [50, 72, 0.7], [54, 76, 0.8], [57, 79, 0.9], [60, 84, 0.8], [64, 81, 0.8]] },
    { bpm: 94, chords: [[38, 57, 61, 66, 69], [43, 59, 62, 66, 71], [35, 57, 62, 66, 69], [45, 57, 59, 64, 69], [38, 57, 61, 66, 73]], kick: [0, 6, 10], snap: [4, 12, 15], lead: [[0, 78, 0.8], [3, 81, 0.7], [6, 85, 0.9], [12, 83, 0.6], [16, 81, 0.7], [19, 78, 0.6], [22, 83, 0.8], [32, 85, 0.8], [35, 81, 0.7], [38, 78, 0.7], [44, 76, 0.6], [48, 78, 0.7], [51, 81, 0.8], [54, 83, 0.8], [58, 88, 0.7], [64, 85, 0.8]] },
  ],
  lose: [
    { bpm: 76, chords: [[45, 60, 64, 67, 71], [41, 60, 64, 67, 69], [38, 60, 65, 69, 72], [40, 59, 62, 64, 68], [45, 60, 64, 71, 72]], kick: [0, 10], snap: [4, 12], lead: [[4, 76, 0.6], [7, 74, 0.5], [10, 71, 0.6], [22, 72, 0.6], [26, 69, 0.5], [36, 77, 0.6], [39, 76, 0.5], [42, 72, 0.6], [54, 71, 0.6], [58, 68, 0.5], [64, 69, 0.6]] },
    { bpm: 80, chords: [[36, 58, 63, 67, 70], [44, 60, 63, 67, 72], [41, 60, 63, 68, 72], [43, 59, 62, 65, 68], [36, 58, 63, 67, 74]], kick: [0, 7], snap: [4, 12], lead: [[2, 75, 0.6], [8, 74, 0.5], [12, 70, 0.6], [20, 72, 0.6], [34, 80, 0.5], [38, 79, 0.6], [44, 75, 0.5], [52, 74, 0.6], [56, 71, 0.5], [64, 72, 0.6]] },
  ],
  draw: [{ bpm: 84, chords: [[38, 57, 60, 64, 65], [43, 57, 59, 65, 71], [38, 57, 60, 64, 65], [43, 57, 60, 64, 65]], kick: [0, 7, 10], snap: [4, 12], lead: [[3, 72, 0.6], [6, 76, 0.7], [20, 74, 0.6], [26, 71, 0.6], [35, 72, 0.6], [38, 69, 0.7]] }],
  // one round of a longer match: a short phrase
  roundWin: [
    { bpm: 92, chords: [[41, 60, 64, 67, 69], [43, 59, 62, 67, 74], [48, 60, 64, 67, 71]], kick: [0, 7, 10], snap: [4, 12], lead: [[0, 72, 0.7], [3, 76, 0.7], [6, 79, 0.9], [11, 81, 0.7], [16, 83, 0.8], [22, 79, 0.7], [26, 86, 0.7], [32, 84, 0.8]] },
    { bpm: 98, chords: [[39, 58, 62, 67, 70], [44, 60, 63, 67, 72], [39, 58, 62, 65, 74]], kick: [0, 6, 10], snap: [4, 12], lead: [[2, 79, 0.7], [5, 82, 0.8], [8, 86, 0.8], [14, 84, 0.6], [18, 82, 0.7], [21, 79, 0.7], [24, 84, 0.8], [32, 82, 0.8]] },
  ],
  roundLose: [
    { bpm: 80, chords: [[38, 57, 60, 65, 69], [34, 57, 62, 65, 69], [38, 57, 60, 64, 65]], kick: [0, 10], snap: [4, 12], lead: [[4, 77, 0.6], [8, 76, 0.5], [12, 72, 0.6], [20, 74, 0.6], [26, 69, 0.6], [32, 65, 0.5]] },
    { bpm: 76, chords: [[40, 59, 62, 67, 71], [36, 59, 64, 67, 71], [40, 59, 62, 66, 67]], kick: [0, 7], snap: [4, 12], lead: [[3, 78, 0.5], [6, 76, 0.6], [12, 71, 0.6], [22, 74, 0.6], [28, 71, 0.5], [32, 67, 0.6]] },
  ],
};
export const TRACKS = Object.fromEntries(Object.keys(SONGS).map(k => [k, SONGS[k].length]));

export function* render(kind, variant = 0) {
  const S = SONGS[kind][variant % SONGS[kind].length], st = 60 / S.bpm / 4, bars = S.chords.length, swing = st * 0.24;
  const len = Math.ceil((bars * 16 * st + 1.6) * MSR), L = new Float32Array(len), R = new Float32Array(len), sL = new Float32Array(len), sR = new Float32Array(len);
  let sd = 7 + variant * 13; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  const at = (step) => step * st + (step % 2 ? swing : 0);
  // one note into the dry mix and, by `send`, the room
  const note = (t, dur, pan, g, send, fn) => {
    const a = Math.floor(t * MSR), n = Math.min(len - a, Math.floor(dur * MSR)), gl = g * Math.sqrt(0.5 - pan / 2) * 1.41, gr = g * Math.sqrt(0.5 + pan / 2) * 1.41;
    for (let i = 0; i < n; i++) { const y = fn(i / MSR, i) * Math.min(1, (n - i) / 400), j = a + i; L[j] += y * gl; R[j] += y * gr; sL[j] += y * gl * send; sR[j] += y * gr * send; }
  };
  for (let b = 0; b < bars; b++) {
    const [bass, ...ch] = S.chords[b], last = b === bars - 1, t0 = b * 16 * st, bar = 16 * st;
    // electric piano: softly struck, the chord rolled a little, breathing left and right
    for (const [k, off, vel] of last ? [[0, 0, 1]] : [[0, 0, 1], [1, 10, 0.55]]) for (let i = 0; i < ch.length; i++) {
      const f = hz(ch[i]), dur = last ? bar + 1.5 : k ? 6 * st : 10 * st, p = (i / (ch.length - 1) - 0.5) * 0.9;
      note(t0 + at(off) + i * 0.014, dur, p, 0.075 * vel, 0.5, (t) => (Math.sin(TAU * f * t + 0.9 * Math.exp(-t * 5) * Math.sin(TAU * f * t)) + 0.16 * Math.exp(-t * 14) * Math.sin(TAU * f * 7 * t)) * Math.min(1, t * 160) * Math.exp(-t * 1.5) * (1 + 0.14 * Math.sin(TAU * 4.2 * t + i)));
      yield;
    }
    // round bass
    for (const [off, d, m] of last ? [[0, 14, 0]] : [[0, 5, 0], [7, 2.5, 0], [10, 4, 7]]) { const f = hz(bass + (m && bass > 40 ? m - 12 : m)); note(t0 + at(off), d * st, 0, last ? 0.17 : 0.2, 0, (t) => { const x = Math.sin(TAU * f * t); return Math.tanh(1.5 * x + 0.3 * Math.sin(TAU * f * 2 * t)) * 0.8 * Math.min(1, t * 120) * Math.exp(-t * (last ? 1.8 : 2.4)); }); }
    yield;
    if (!last) {
      for (const k of S.kick) note(t0 + at(k), 0.3, 0, k ? 0.26 : 0.34, 0.02, (t) => Math.sin(TAU * (50 * t + 2.6 * (1 - Math.exp(-t * 34)))) * Math.min(1, t * 700) * Math.exp(-t * 13));
      for (const k of S.snap) { let y1 = 0, y2 = 0; note(t0 + at(k) + 0.006, 0.16, 0.1, k > 12 ? 0.05 : 0.13, 0.45, (t) => { const x = rnd() * 2 - 1; y1 += (x - y1) * 0.42; y2 += (y1 - y2) * 0.12; const burst = t < 0.024 ? Math.exp(-(t % 0.011) * 260) : Math.exp(-(t - 0.024) * 38); return (y1 - y2) * burst; }); }
      for (let k = 0; k < 16; k++) { if (k % 4 === 1 && rnd() < 0.6) continue; let y = 0; note(t0 + at(k), 0.07, k % 2 ? 0.35 : -0.25, (k % 4 === 2 ? 0.05 : 0.026) * (0.7 + rnd() * 0.5), 0.1, (t) => { const x = rnd() * 2 - 1; y += (x - y) * 0.6; return (x - y) * Math.min(1, t * 900) * Math.exp(-t * (k % 4 === 2 ? 42 : 80)); }); }
      yield;
    }
  }
  // thumb-piano melody with a dotted echo
  for (const [step, m, v] of S.lead) {
    const f = hz(m), p = Math.sin(step * 1.7) * 0.35;
    for (const [e, g] of [[0, 1], [3, 0.34], [6, 0.13]]) note(at(step) + e * st, 0.9, e ? -p * 1.6 : p, 0.085 * v * g, 0.6, (t) => (Math.sin(TAU * f * t) + 0.3 * Math.exp(-t * 18) * Math.sin(TAU * f * 2.98 * t) + 0.12 * Math.exp(-t * 50) * Math.sin(TAU * f * 6.2 * t)) * Math.min(1, t * 500) * Math.exp(-t * 5.5));
    yield;
  }
  // a small warm room, then the fade
  for (const [src, dst, off] of [[sL, L, 0], [sR, R, 23]]) {
    const wet = new Float32Array(len);
    for (const d of [1187, 1433, 1721, 2089]) { const D = d + off, buf = new Float32Array(D); let lp = 0, k = 0; for (let i = 0; i < len; i++) { const y = buf[k]; lp += (y - lp) * 0.35; buf[k] = src[i] + lp * 0.8; if (++k === D) k = 0; wet[i] += y; } yield; }
    for (let i = 0; i < len; i++) dst[i] += wet[i] * 0.16;
  }
  const F = Math.floor(2.4 * MSR); let pk = 0;
  for (const d of [L, R]) for (let i = 0; i < len; i++) { d[i] = Math.tanh(d[i] * 1.3) * Math.min(1, ((len - i) / F) ** 1.5); pk = Math.max(pk, Math.abs(d[i])); }
  for (const d of [L, R]) for (let i = 0; i < len; i++) d[i] *= 0.8 / pk;
  return { sr: MSR, ch: [L, R] };
}
