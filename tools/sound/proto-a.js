// Direction A: punchy and realistic. Hard edge, weight you can hear on small speakers, metal parts, a wide echo off the street.
import { Snd, modal, lowcut, wide } from './kit.js';
const ACTION = [[1180, 0.5, 0.012], [2240, 0.7, 0.01], [3410, 0.6, 0.008], [4870, 0.4, 0.006], [6900, 0.25, 0.004]];
function blast(s, { size, crack, body, punch, drive }) {
  s.noise({ atk: 0.0001, dec: 0.0022, g: 2.2 * crack, type: 'hp', f0: 2200 });                       // shock front
  s.noise({ atk: 0.0002, dec: 0.012 * size, g: 1.5 * crack, f0: 4200, f1: 2200, fk: 0.01, q: 0.5 });  // crack
  s.noise({ atk: 0.0004, dec: 0.034 * size, g: 1.7 * body, f0: 1500, f1: 620, fk: 0.03 * size, q: 0.5 });  // blast, in the range every speaker has
  s.noise({ atk: 0.001, dec: 0.06 * size, g: 0.9 * body, type: 'lp', f0: 900, f1: 260, fk: 0.05 * size });
  s.tone({ atk: 0.0006, dec: 0.045 * size, g: 1.0 * punch, f0: 310 / Math.sqrt(size), f1: 92 / Math.sqrt(size), fk: 0.014 * size });
  return s.sat(drive);
}
const STREET = [[0.017, 0.3, -0.8], [0.029, 0.26, 0.9], [0.047, 0.2, 0.5], [0.071, 0.15, -0.6]];
export default {
  gun_rifle: { v: 4, make: (n) => { const s = blast(new Snd(1.0, n * 7), { size: 1, crack: 1, body: 1, punch: 0.9, drive: 2.6 });
    modal(s, 0.028, ACTION, 0.28); modal(s, 0.055, ACTION.map(([f, a, d]) => [f * 1.25, a, d]), 0.2); return wide(lowcut(s, 55), { early: STREET, tail: 0.6, dec: 0.19, f0: 3600, f1: 500 }); } },
  gun_sniper: { v: 3, make: (n) => { const s = blast(new Snd(2.4, n * 7), { size: 2.3, crack: 1.25, body: 1.5, punch: 0.62, drive: 3.4 });
    return wide(lowcut(s, 42), { early: [...STREET, [0.13, 0.3, 0.7], [0.21, 0.24, -0.8], [0.37, 0.16, 0.6], [0.56, 0.1, -0.5]], tail: 1.3, dec: 0.5, f0: 3400, f1: 420, lc: 160 }); } },
  sup: { v: 4, make: (n) => { const s = new Snd(0.45, n + 40);
    s.noise({ atk: 0.0008, dec: 0.02, g: 1, f0: 1500, f1: 700, fk: 0.02, q: 0.5 }).noise({ atk: 0.003, dec: 0.045, g: 0.4, type: 'hp', f0: 3200 }).tone({ dec: 0.028, g: 0.5, f0: 230, f1: 95, fk: 0.012 }).sat(1.4);
    modal(s, 0.016, ACTION, 0.55); modal(s, 0.044, ACTION.map(([f, a, d]) => [f * 1.2, a, d]), 0.4); return wide(lowcut(s, 70), { tail: 0.05, dec: 0.05, f0: 3000, f1: 900, peak: 0.6 }); } },
  rack: { v: 1, make: () => { const s = new Snd(0.32, 8); modal(s, 0, ACTION, 0.7); s.noise({ t: 0.01, atk: 0.012, dec: 0.03, g: 0.3, f0: 2600, f1: 3400, rough: 0.7 }); modal(s, 0.1, [[720, 0.6, 0.02], ...ACTION], 1); return s.out(0.65); } },
  pumpFwd: { v: 1, make: () => { const s = new Snd(0.3, 9); s.noise({ atk: 0.012, dec: 0.025, g: 0.3, f0: 3000, f1: 1900, rough: 0.7 }); modal(s, 0.05, [[430, 0.9, 0.025], [860, 0.7, 0.02], ...ACTION], 1); return s.out(0.75); } },
  hit: { v: 3, make: (n) => { const s = new Snd(0.1, n); s.noise({ atk: 0.0002, dec: 0.006, g: 1, f0: 2900, q: 1 }).noise({ dec: 0.012, g: 0.8, f0: 850, q: 0.8 }).tone({ dec: 0.012, g: 0.4, f0: 420, f1: 200 }); return s.out(0.7); } },
  head: { v: 1, make: () => { const s = new Snd(0.35, 4); modal(s, 0, [[2480, 1, 0.05], [3890, 0.8, 0.045], [5630, 0.6, 0.03], [7900, 0.3, 0.02]], 1); s.noise({ dec: 0.008, g: 0.7, f0: 1500, q: 0.7 }); return s.out(0.66); } },
  kill: { v: 1, make: () => { const s = new Snd(0.5, 5); s.noise({ dec: 0.02, g: 1, f0: 1000, f1: 450, q: 0.6 }).tone({ dec: 0.06, g: 1, f0: 240, f1: 88, fk: 0.02 }).sat(1.8); modal(s, 0.07, [[1568, 0.7, 0.08], [2350, 0.4, 0.06], [3920, 0.25, 0.04]], 0.8); return wide(s, { tail: 0.2, dec: 0.1, peak: 0.75 }); } },
  step_stone: { v: 6, make: (n) => { const s = new Snd(0.26, n * 13), j = 0.88 + s.r() * 0.24;
    s.noise({ dec: 0.009, g: 1, f0: 1250 * j, f1: 700, q: 0.6 }).tone({ dec: 0.018, g: 0.5, f0: 190 * j, f1: 95 }).noise({ atk: 0.0002, dec: 0.003, g: 0.6, type: 'hp', f0: 3000 });
    s.debris({ t: 0.008, dur: 0.07, n: 9, g: 0.3, lo: 2200, hi: 6000, dec: 0.004 }).noise({ t: 0.062 * j, dec: 0.01, g: 0.45, f0: 1700 * j, q: 0.6, rough: 0.6 }); return s.out(0.8); } },
  step_wood: { v: 6, make: (n) => { const s = new Snd(0.3, n * 13 + 4), j = 0.9 + s.r() * 0.2;
    modal(s, 0, [[178, 1, 0.03], [312, 0.9, 0.026], [540, 0.7, 0.018], [905, 0.45, 0.012], [1480, 0.3, 0.007]].map(([f, a, d]) => [f * j, a, d]), 1.1, 0.003); s.noise({ dec: 0.007, g: 0.35, f0: 2100, q: 0.6 });
    modal(s, 0.066 * j, [[240, 0.5, 0.02], [610, 0.5, 0.012], [1300, 0.3, 0.006]], 0.6, 0.002); return s.out(0.8); } },
  bounce: { v: 3, make: (n) => { const s = new Snd(0.3, n * 3); modal(s, 0, [[930, 1, 0.03], [1710, 0.8, 0.035], [2960, 0.7, 0.028], [4630, 0.4, 0.016]], 1); s.noise({ dec: 0.008, g: 0.5, f0: 900 }); return s.out(0.6); } },
  boom: { v: 2, make: (n) => { const s = new Snd(3.0, n * 11);
    s.noise({ atk: 0.0002, dec: 0.006, g: 2, type: 'hp', f0: 1800 }).noise({ atk: 0.0008, dec: 0.12, g: 2.2, f0: 1500, f1: 330, fk: 0.09, q: 0.4 }).noise({ atk: 0.003, dec: 0.26, g: 1.3, type: 'lp', f0: 1400, f1: 190, fk: 0.14 }).tone({ dec: 0.2, g: 0.95, f0: 190, f1: 50, fk: 0.06 }).sat(3.6);
    s.debris({ t: 0.22, dur: 1.7, n: 70, g: 0.16, lo: 900, hi: 6000, dec: 0.008 }); return wide(lowcut(s, 34), { early: [...STREET, [0.16, 0.28, 0.8], [0.29, 0.2, -0.8], [0.5, 0.12, 0.5]], tail: 1.2, dec: 0.6, f0: 2600, f1: 380, lc: 130, peak: 0.98 }); } },
  win: { v: 1, make: () => { const s = new Snd(3.0, 6);   // low drum hit, then a brass-like swell to a major chord
    for (const [t, g] of [[0, 1], [0.18, 0.7], [0.36, 1.2]]) s.tone({ t, dec: 0.11, g: g * 0.6, f0: 170, f1: 74, fk: 0.03 }).noise({ t, dec: 0.03, g: g * 0.5, f0: 700, f1: 300 });
    const brass = (t, f, g, hold) => { for (let h = 1; h <= 7; h++) s.tone({ t, atk: 0.02 + h * 0.012, hold, dec: 0.3 / Math.sqrt(h), g: g / h ** 1.15, f0: f * h * (1 + (h % 2 ? 0.0012 : -0.0012)), vib: 0.003, vf: 5 }); };
    brass(0, 196, 0.2, 0.08); brass(0.18, 261.6, 0.22, 0.08); for (const f of [130.8, 261.6, 329.6, 392, 523.3]) brass(0.36, f, 0.2, 0.7); s.sat(1.3); return wide(s, { early: STREET, tail: 0.2, dec: 0.5, pre: 0.36, peak: 0.78 }); } },
};
