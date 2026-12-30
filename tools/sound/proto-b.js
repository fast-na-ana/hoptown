// Direction B: arcade and playful. Short, tight, slightly musical, like plastic blocks and toy hardware. Little echo.
import { Snd, modal, lowcut, wide } from './kit.js';
const pop = (s, t, f0, f1, dec, g) => s.tone({ t, atk: 0.0006, dec, g, f0, f1, fk: dec * 0.35, wave: 'tri' });
const ROOM = [[0.011, 0.22, -0.9], [0.019, 0.2, 0.9]];
// plucked toy-synth note
const pluck = (s, t, f, g, dec) => { for (const [m, a] of [[1, 1], [2, 0.5], [3, 0.3], [4, 0.16], [6, 0.08]]) s.tone({ t, atk: 0.0015, dec: dec / Math.sqrt(m), g: g * a, f0: f * m }); s.noise({ t, dec: 0.004, g: g * 0.3, f0: 3500 }); };
export default {
  gun_rifle: { v: 4, make: (n) => { const s = new Snd(0.4, n * 7), j = 0.97 + s.r() * 0.06;
    s.noise({ atk: 0.0002, dec: 0.004, g: 1.1, type: 'hp', f0: 2600 }).noise({ dec: 0.022, g: 1, f0: 2100, f1: 800, fk: 0.016, q: 0.8 }); pop(s, 0, 980 * j, 175, 0.034, 1.3); pop(s, 0.004, 420 * j, 110, 0.045, 0.8); s.sat(2.2);
    modal(s, 0.045, [[1650, 0.7, 0.01], [2750, 0.5, 0.008]], 0.35); return wide(lowcut(s, 70), { early: ROOM, tail: 0.06, dec: 0.05, f0: 4000, f1: 1000 }); } },
  gun_sniper: { v: 3, make: (n) => { const s = new Snd(1.3, n * 7);
    s.noise({ atk: 0.0002, dec: 0.008, g: 1.4, type: 'hp', f0: 2200 }).noise({ dec: 0.07, g: 1.3, f0: 1900, f1: 420, fk: 0.05, q: 0.7 }); pop(s, 0, 1500, 120, 0.13, 1.5); pop(s, 0, 380, 58, 0.17, 1.1); s.sat(2.8);
    s.tone({ t: 0.05, atk: 0.03, dec: 0.2, g: 0.09, f0: 1400, f1: 500, fk: 0.2 }); return wide(lowcut(s, 45), { early: [...ROOM, [0.11, 0.3, 0.9], [0.22, 0.2, -0.9], [0.33, 0.12, 0.9]], tail: 0.12, dec: 0.2, f0: 3500, f1: 700 }); } },
  sup: { v: 4, make: (n) => { const s = new Snd(0.25, n + 40), j = 0.97 + s.r() * 0.06; pop(s, 0, 620 * j, 210, 0.02, 1); s.noise({ atk: 0.001, dec: 0.018, g: 0.7, f0: 2400, f1: 1300, q: 0.7 }); modal(s, 0.03, [[1900, 0.6, 0.008], [3100, 0.4, 0.006]], 0.5); return lowcut(s, 80).out(0.6); } },
  rack: { v: 1, make: () => { const s = new Snd(0.26, 8); modal(s, 0, [[1500, 1, 0.014], [2450, 0.6, 0.01]], 0.8); modal(s, 0.09, [[1050, 1, 0.02], [2100, 0.6, 0.012]], 1); return s.out(0.65); } },
  pumpFwd: { v: 1, make: () => { const s = new Snd(0.2, 9); modal(s, 0.04, [[640, 1, 0.024], [1280, 0.7, 0.016], [2300, 0.4, 0.01]], 1); return s.out(0.75); } },
  hit: { v: 2, make: (n) => { const s = new Snd(0.1, n); pop(s, 0, 1900, 1250, 0.014, 1); s.noise({ dec: 0.003, g: 0.5, f0: 4000 }); return s.out(0.6); } },
  head: { v: 1, make: () => { const s = new Snd(0.4, 4); pluck(s, 0, 1568, 0.6, 0.07); pluck(s, 0.03, 2349, 0.6, 0.1); return s.out(0.62); } },
  kill: { v: 1, make: () => { const s = new Snd(0.6, 5); pop(s, 0, 260, 900, 0.03, 1); s.noise({ dec: 0.008, g: 0.6, f0: 2500 }); [[0.045, 784], [0.095, 1046.5], [0.145, 1568]].forEach(([t, f]) => pluck(s, t, f, 0.45, 0.09)); return wide(s, { early: ROOM, peak: 0.72 }); } },
  step_stone: { v: 6, make: (n) => { const s = new Snd(0.16, n * 13), j = 0.86 + s.r() * 0.28; pop(s, 0, 430 * j, 210, 0.016, 1); s.noise({ dec: 0.007, g: 0.8, f0: 1700 * j, q: 0.8 }); return s.out(0.8); } },
  step_wood: { v: 6, make: (n) => { const s = new Snd(0.2, n * 13 + 4), j = 0.88 + s.r() * 0.24; modal(s, 0, [[420 * j, 1, 0.026], [1130 * j, 0.6, 0.014], [2100 * j, 0.3, 0.007]], 1, 0.002); return s.out(0.8); } },
  bounce: { v: 3, make: (n) => { const s = new Snd(0.2, n * 3); pop(s, 0, 520, 880, 0.03, 1); modal(s, 0, [[1760, 0.6, 0.03], [2900, 0.4, 0.02]], 0.6); return s.out(0.6); } },
  boom: { v: 2, make: (n) => { const s = new Snd(1.7, n * 11); s.noise({ atk: 0.0004, dec: 0.01, g: 1.4, type: 'hp', f0: 1800 }).noise({ atk: 0.001, dec: 0.13, g: 1.7, f0: 1300, f1: 300, fk: 0.1, q: 0.5 }); pop(s, 0, 620, 52, 0.24, 1.8); s.sat(2.8);
    for (let i = 0; i < 16; i++) { const t = 0.2 + s.r() ** 1.4 * 0.9; modal(s, t, [[500 + s.r() * 900, 1, 0.018], [1500 + s.r() * 1400, 0.5, 0.01]], 0.28 * (1.25 - t)); } return wide(lowcut(s, 40), { early: ROOM, tail: 0.14, dec: 0.2, f0: 2600, f1: 500, peak: 0.98 }); } },
  win: { v: 1, make: () => { const s = new Snd(2.6, 6); [[0, 523.3], [0.11, 659.3], [0.22, 784], [0.33, 1046.5], [0.55, 784], [0.66, 1318.5]].forEach(([t, f]) => { pluck(s, t, f, 0.5, 0.16); pluck(s, t, f / 2, 0.25, 0.12); }); for (const f of [523.3, 659.3, 1046.5]) pluck(s, 0.66, f, 0.4, 0.5);
    [0, 0.22, 0.44, 0.66].forEach(t => pop(s, t, 220, 70, 0.07, 0.8)); [0.11, 0.33, 0.55].forEach(t => s.noise({ t, dec: 0.02, g: 0.25, type: 'hp', f0: 4500 })); return wide(s, { early: [[0.013, 0.25, -0.9], [0.021, 0.25, 0.9], [0.22, 0.2, 0.7], [0.44, 0.1, -0.7]], peak: 0.78 }); } },
};
