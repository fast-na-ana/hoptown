// Procedural texture library (no image files). Every texture tiles seamlessly, is generated the first
// time a map needs it and then cached. Light and shadow (bevels, seams, dirt) are painted into the
// colour, so surfaces look detailed without extra per-pixel work in the shader.
import * as THREE from 'three';
import { BUILD } from './gfx.js';

// ---------------------------------------------------------------- noise toolbox
const NS = 256;
const fields = {};
// tileable fractal value noise, 0..1
function field(freq, oct, seed) {
  const key = freq + '|' + oct + '|' + seed;
  if (fields[key]) return fields[key];
  const out = new Float32Array(NS * NS);
  let amp = 1, tot = 0, f = freq;
  let s = seed * 7919 + 1;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let o = 0; o < oct; o++) {
    const g = new Float32Array(f * f); for (let i = 0; i < g.length; i++) g[i] = rnd();
    for (let y = 0; y < NS; y++) {
      const fy = y / NS * f, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty), a = (y0 % f) * f, b = ((y0 + 1) % f) * f;
      for (let x = 0; x < NS; x++) {
        const fx = x / NS * f, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx), c = x0 % f, d = (x0 + 1) % f;
        const p = g[a + c] + (g[a + d] - g[a + c]) * sx, q = g[b + c] + (g[b + d] - g[b + c]) * sx;
        out[y * NS + x] += (p + (q - p) * sy) * amp;
      }
    }
    tot += amp; amp *= 0.5; f = Math.min(NS, f * 2);
  }
  let mn = 1e9, mx = -1e9; for (const v of out) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - mn) / (mx - mn);
  return (fields[key] = out);
}
// bilinear lookup with wrap-around; u,v in repeats
function smp(F, u, v) {
  u = (u - Math.floor(u)) * NS; v = (v - Math.floor(v)) * NS;
  const x0 = Math.floor(u) & 255, y0 = Math.floor(v) & 255, x1 = (x0 + 1) & 255, y1 = (y0 + 1) & 255, tx = u - Math.floor(u), ty = v - Math.floor(v);
  const a = F[y0 * NS + x0], b = F[y0 * NS + x1], c = F[y1 * NS + x0], d = F[y1 * NS + x1];
  return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
}
// tileable cellular noise: returns [edge distance, cell id 0..1, distance to centre]
function cells(g, seed, jitter = 0.8) {
  const pts = new Float32Array(g * g * 3); let s = seed * 3571 + 11; const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < g * g; i++) { pts[i * 3] = 0.5 + (rnd() - 0.5) * jitter; pts[i * 3 + 1] = 0.5 + (rnd() - 0.5) * jitter; pts[i * 3 + 2] = rnd(); }
  return (u, v) => {
    u = (u - Math.floor(u)) * g; v = (v - Math.floor(v)) * g;
    const cx = Math.floor(u), cy = Math.floor(v); let d1 = 9, d2 = 9, id = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const k = (((cy + j) % g + g) % g) * g + ((cx + i) % g + g) % g;
      const dx = cx + i + pts[k * 3] - u, dy = cy + j + pts[k * 3 + 1] - v, d = Math.sqrt(dx * dx + dy * dy);
      if (d < d1) { d2 = d1; d1 = d; id = pts[k * 3 + 2]; } else if (d < d2) d2 = d;
    }
    return [d2 - d1, id, d1];
  };
}

const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const sat = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
const ss = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t, o) => { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; return o; };
const fr = (x) => x - Math.floor(x);
const h1 = (n) => fr(Math.sin(n * 127.1 + 311.7) * 43758.5453);

// f(u, v, out) writes sRGB 0..1 into out (0..1 coordinates, v up)
function bake(size, f) {
  const d = new Uint8Array(size * size * 4), o = [0, 0, 0];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    f((x + 0.5) / size, (y + 0.5) / size, o);
    const i = (y * size + x) * 4;
    d[i] = sat(o[0]) * 255; d[i + 1] = sat(o[1]) * 255; d[i + 2] = sat(o[2]) * 255; d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = BUILD.aniso;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- generators
const G = {};
const S = 512;

G.grass = () => {
  const lo = field(4, 3, 1), mid = field(16, 3, 2), hi = field(64, 2, 3), A = hex('#4b8a35'), B = hex('#76b24d'), D = hex('#375f28'), Y = hex('#a9c96a'), c = [0, 0, 0];
  return bake(S, (u, v, o) => {
    const n = smp(lo, u, v) * 0.6 + smp(mid, u, v) * 0.4;
    mix3(A, B, ss(0.25, 0.8, n), o);
    const blade = smp(hi, u * 3, v * 1) , clump = smp(mid, u * 2 + 0.3, v * 2);
    mix3(o, D, ss(0.45, 0.2, clump) * 0.55, c);
    const b = 0.86 + blade * 0.3;
    o[0] = c[0] * b; o[1] = c[1] * b; o[2] = c[2] * b;
    const y = ss(0.83, 0.92, blade) * ss(0.5, 0.75, smp(mid, u * 3, v * 3)); mix3(o, Y, y * 0.55, o);
  });
};
G.dirt = () => {
  const lo = field(4, 4, 11), mid = field(24, 3, 12), pc = cells(26, 13), A = hex('#7a5c3e'), B = hex('#9c7a55'), P = hex('#a99b86');
  return bake(S, (u, v, o) => {
    mix3(A, B, smp(lo, u, v), o);
    const g = 0.86 + smp(mid, u * 2, v * 2) * 0.28; o[0] *= g; o[1] *= g; o[2] *= g;
    const [e, id, d] = pc(u, v);
    if (id > 0.86) { const k = ss(0.32, 0.2, d); const sh = 0.8 + ss(-0.1, 0.25, e) * 0.35; mix3(o, [P[0] * sh, P[1] * sh, P[2] * sh], k, o); }
  });
};
G.gravel = () => {
  const c1 = cells(30, 21, 0.95), lo = field(4, 3, 22), pal = [hex('#8d8a84'), hex('#a19c92'), hex('#77736c'), hex('#b2a999'), hex('#6c6862')];
  return bake(S, (u, v, o) => {
    const [e, id, d] = c1(u, v), p = pal[Math.floor(id * 5) % 5];
    const k = ss(0.02, 0.16, e), light = 0.78 + ss(0.5, 0.0, d) * 0.35;
    mix3([0.24, 0.225, 0.2], [p[0] * light, p[1] * light, p[2] * light], k, o);
    const m = 0.9 + smp(lo, u, v) * 0.2; o[0] *= m; o[1] *= m; o[2] *= m;
  });
};
G.asphalt = () => {
  const lo = field(3, 4, 31), sp = field(128, 1, 32), rid = field(6, 5, 33), msk = field(3, 2, 34), A = hex('#43474d'), B = hex('#55595f');
  return bake(S, (u, v, o) => {
    mix3(A, B, smp(lo, u, v), o);
    const s = smp(sp, u * 2, v * 2);
    const grit = s > 0.86 ? (s - 0.86) * 1.6 : s < 0.18 ? -(0.18 - s) * 0.7 : 0;
    const cr = Math.abs(smp(rid, u, v) - 0.5), crack = ss(0.014, 0.0, cr) * ss(0.55, 0.75, smp(msk, u + 0.2, v)) * 0.55;
    for (let i = 0; i < 3; i++) o[i] = (o[i] + grit) * (1 - crack);
  });
};
// neutral light concrete, tinted by the material colour
G.concrete = () => {
  const lo = field(3, 4, 41), grain = field(96, 2, 42), rid = field(5, 5, 43), msk = field(2, 2, 44), pit = cells(34, 45);
  return bake(S, (u, v, o) => {
    let c = 0.8 + (smp(lo, u, v) - 0.5) * 0.14 + (smp(grain, u, v) - 0.5) * 0.08;
    const gx = Math.min(fr(u * 2), 1 - fr(u * 2)) / 2, gy = Math.min(fr(v * 2), 1 - fr(v * 2)) / 2, e = Math.min(gx, gy) * S;
    c -= ss(2.4, 0.6, e) * 0.22; c += ss(5, 3.2, e) * ss(1.5, 3.2, e) * 0.06;
    const cr = ss(0.01, 0, Math.abs(smp(rid, u + 0.31, v) - 0.5)) * ss(0.6, 0.8, smp(msk, u, v)); c -= cr * 0.2;
    const [, id, d] = pit(u, v); if (id > 0.9) c -= ss(0.12, 0.05, d) * 0.12;
    const st = ss(0.62, 0.95, smp(lo, u * 1 + 0.5, v * 1 + 0.27)) * 0.08; c -= st;
    o[0] = c * 1.0; o[1] = c * 0.985; o[2] = c * 0.955;
  });
};
G.plaster = (base, dark) => {
  const lo = field(3, 4, 51), grain = field(80, 2, 52), rid = field(4, 5, 53), msk = field(2, 2, 54), A = hex(base), B = hex(dark);
  return bake(S, (u, v, o) => {
    mix3(A, B, ss(0.35, 0.95, smp(lo, u, v)) * 0.55, o);
    let k = 0.93 + smp(grain, u, v) * 0.12;
    const patch = ss(0.6, 0.95, smp(lo, u + 0.4, v + 0.15));
    k *= 1 - patch * 0.05;
    k *= 1 - ss(0.006, 0, Math.abs(smp(rid, u, v) - 0.5)) * ss(0.74, 0.9, smp(msk, u + 0.5, v + 0.5)) * 0.22;
    o[0] *= k; o[1] *= k; o[2] *= k;
  });
};
// overlapping horizontal boards
G.siding = (base, seed) => {
  const N = 12, gr = field(8, 4, 60 + seed), wear = field(4, 4, 61 + seed), A = hex(base);
  return bake(S, (u, v, o) => {
    const y = v * N, r = Math.floor(y), t = y - r;                       // t = 0 bottom of the board, 1 top
    const joint = h1(r * 3.3 + seed), dj = Math.abs(fr(u - joint + 0.5) - 0.5) * S;
    let k = 0.96 + (h1(r * 7.7 + seed) - 0.5) * 0.08;
    k *= lerp(0.93, 1.04, t);                                              // light catches the upper part of each board
    k *= 1 - ss(0.14, 0.02, t) * 0.34;                                     // shadow under the board above
    k += ss(0.9, 1, t) * 0.05;
    k *= 1 - ss(1.4, 0.2, dj) * 0.25;
    k *= 0.96 + smp(gr, u * 2, v * 8) * 0.08;
    const w = ss(0.72, 0.95, smp(wear, u, v)) * 0.1;
    o[0] = lerp(A[0] * k, 0.93, w); o[1] = lerp(A[1] * k, 0.92, w); o[2] = lerp(A[2] * k, 0.88, w);
  });
};
G.brick = (tone = 0) => {
  const R = 16, Cc = 8, lo = field(4, 3, 71), g = field(64, 2, 72), chip = field(24, 2, 73);
  const pal = tone ? [hex('#7e5a4a'), hex('#8c6552'), hex('#6d4d40'), hex('#98735c')] : [hex('#a04e3a'), hex('#b15e47'), hex('#8c4233'), hex('#bd6d52'), hex('#97503f')], M = tone ? hex('#8f877c') : hex('#c6bcae');
  return bake(S, (u, v, o) => {
    const y = v * R, row = Math.floor(y), x = u * Cc + (row % 2) * 0.5, col = Math.floor(x), fx = x - col, fy = y - row;
    const ex = Math.min(fx, 1 - fx) * (S / Cc), ey = Math.min(fy, 1 - fy) * (S / R), id = h1(row * 17.3 + ((col % Cc) + Cc) % Cc * 5.1);
    const edge = Math.min(ex, ey) - 1.6 - (smp(chip, u, v) - 0.4) * 2.2, k = ss(0, 1.6, edge);
    const p = pal[Math.floor(id * pal.length)];
    let sh = 0.92 + (h1(id * 99) - 0.5) * 0.2 + (smp(g, u, v) - 0.5) * 0.18;
    const top = (1 - fy) * (S / R), left = fx * (S / Cc), bot = fy * (S / R), right = (1 - fx) * (S / Cc);
    sh += ss(5, 1.8, Math.min(top, left)) * 0.12; sh -= ss(5, 1.8, Math.min(bot, right)) * 0.16;
    const mt = 0.84 + smp(g, u * 2, v * 2) * 0.22 - ss(2.5, 0, edge + 1.4) * 0.12;
    mix3([M[0] * mt, M[1] * mt, M[2] * mt], [p[0] * sh, p[1] * sh, p[2] * sh], k, o);
    const m = 0.93 + smp(lo, u, v) * 0.14; o[0] *= m; o[1] *= m; o[2] *= m;
  });
};
// planks along u; n boards. Neutral when `neutral` (tinted by the material colour)
G.planks = (base, dark, n, seed) => {
  const gr = field(4, 5, 80 + seed), fine = field(64, 2, 81 + seed), A = hex(base), D = hex(dark);
  return bake(S, (u, v, o) => {
    const y = v * n, r = Math.floor(y), t = y - r, sd = h1(r * 5.31 + seed);
    const g = smp(gr, u + sd, v * 6 + sd * 3) * 0.6 + smp(fine, u * 0.5 + sd, v * 5) * 0.4;
    const kx = fr(sd * 7.7 + 0.13), ky = 0.5, du = (fr(u - kx + 0.5) - 0.5) * 7, dv = (t - ky) * 0.9, kn = Math.sqrt(du * du + dv * dv);
    const knot = sd > 0.8 ? ss(0.09, 0.02, kn) * 0.6 : 0, ring = sd > 0.8 ? ss(0.22, 0.09, kn) * -0.05 : 0;
    let k = 0.9 + (h1(r * 11.7 + seed) - 0.5) * 0.18 + (g - 0.5) * 0.3 + ring;
    mix3(A, D, Math.min(1, ss(0.55, 0.95, g) * 0.45 + knot * 0.8), o);
    const seam = Math.min(t, 1 - t) * (S / n);
    k *= 1 - ss(2.6, 0.4, seam) * 0.5; k += ss(5, 2.8, (1 - t) * (S / n)) * ss(0.8, 2.8, (1 - t) * (S / n)) * 0.09;
    const jx = Math.abs(fr(u - h1(r * 2.9 + seed) + 0.5) - 0.5) * S; k *= 1 - ss(1.8, 0.4, jx) * 0.45;
    o[0] *= k; o[1] *= k; o[2] *= k;
  });
};
G.fence = () => {
  const n = 9, gr = field(4, 5, 91), A = hex('#e9e4d8'), D = hex('#b7ab95');
  return bake(S, (u, v, o) => {
    const x = u * n, r = Math.floor(x), t = x - r, sd = h1(r * 9.1);
    mix3(A, D, ss(0.45, 0.95, smp(gr, u * 6 + sd, v + sd)) * 0.5, o);
    let k = 0.95 + (sd - 0.5) * 0.1 + (smp(gr, u * 8, v * 1 + sd) - 0.5) * 0.1;
    const e = Math.min(t, 1 - t) * (S / n); k *= 1 - ss(3, 0.6, e) * 0.45; k += ss(6, 3.5, e) * ss(1.5, 3.5, e) * 0.05;
    o[0] *= k; o[1] *= k; o[2] *= k;
  });
};
G.shingles = () => {
  const R = 8, Cc = 12, lo = field(4, 3, 101), g = field(64, 2, 102), pal = [hex('#565b66'), hex('#626773'), hex('#4b505a'), hex('#6c717c')];
  return bake(S, (u, v, o) => {
    const y = v * R, r = Math.floor(y), t = y - r, x = u * Cc + (r % 2) * 0.5, c = Math.floor(x), fx = x - c, id = h1(r * 13.1 + ((c % Cc) + Cc) % Cc * 7.3);
    const p = pal[Math.floor(id * 4)];
    let k = 0.94 + (smp(g, u, v) - 0.5) * 0.2 + (h1(id * 51) - 0.5) * 0.1;
    k *= 1 - ss(0.22, 0.03, t) * 0.38; k += ss(0.85, 1, t) * 0.05;
    const ex = Math.min(fx, 1 - fx) * (S / Cc); k *= 1 - ss(2.2, 0.4, ex) * 0.4;
    k *= 0.93 + smp(lo, u, v) * 0.14;
    o[0] = p[0] * k; o[1] = p[1] * k; o[2] = p[2] * k;
  });
};
G.hedge = () => {
  const c1 = cells(18, 111, 1), c2 = cells(9, 112, 1), lo = field(4, 3, 113), D = hex('#1f4a26'), M = hex('#3d7f3a'), H = hex('#73a84e');
  return bake(256, (u, v, o) => {
    const [e, id, d] = c1(u, v), [e2] = c2(u, v);
    const k = 0.35 + 0.65 * ss(0.0, 0.3, e) * ss(0.62, 0.12, d); mix3(D, M, k, o); mix3(o, H, ss(0.55, 1, id) * k * 0.45, o);
    const m = (0.8 + ss(0, 0.3, e2) * 0.25) * (0.88 + smp(lo, u, v) * 0.24); o[0] *= m; o[1] *= m; o[2] *= m;
  });
};
// neutral metal panels with seams and rivets
G.panel = () => {
  const st = field(3, 5, 121), g = field(96, 1, 122), sm = field(4, 4, 123);
  return bake(S, (u, v, o) => {
    let c = 0.86 + (smp(st, u * 2, v * 0 + 0.3) - 0.5) * 0.08 + (smp(g, u * 0.5, v * 4) - 0.5) * 0.05 - ss(0.6, 0.95, smp(sm, u, v)) * 0.08;
    const x = u * 2, y = v * 1, fx = fr(x), fy = fr(y), e = Math.min(Math.min(fx, 1 - fx) / 2, Math.min(fy, 1 - fy)) * S;
    c -= ss(2.6, 0.7, e) * 0.35; c += ss(6, 3.4, e) * ss(1.6, 3.4, e) * 0.09;
    const rx = (fr(x * 1) - 0.06) * S / 2, ry = (fr(y * 8) - 0.5) * S / 8, dr = Math.hypot(rx, ry), rx2 = (0.94 - fr(x)) * S / 2, dr2 = Math.hypot(rx2, ry);
    const rv = Math.min(dr, dr2); c += ss(5, 3, rv) * 0.1 - ss(6.5, 4.5, rv) * ss(3, 5, rv) * 0.18;
    o[0] = c * 0.985; o[1] = c * 0.995; o[2] = c;
  });
};
// neutral corrugated sheet / container side
G.ridge = () => {
  const lo = field(4, 4, 131), g = field(64, 2, 132), N = 14;
  return bake(S, (u, v, o) => {
    const t = fr(u * N), prof = t < 0.5 ? ss(0, 0.16, t) * ss(0.5, 0.34, t) : 0;          // flat-topped ridges
    const slope = t < 0.16 ? 1 : t > 0.34 && t < 0.5 ? -1 : 0;
    let c = 0.72 + prof * 0.2 + slope * 0.1 + (smp(g, u, v) - 0.5) * 0.06;
    c -= ss(0.55, 0.95, smp(lo, u, v)) * 0.12;
    const sm = Math.min(fr(v * 1), 1 - fr(v * 1)) * S; c -= ss(3, 0.5, sm) * 0.12;
    o[0] = c; o[1] = c * 0.99; o[2] = c * 0.975;
  });
};
G.rust = () => {
  const lo = field(4, 5, 141), mid = field(16, 3, 142), g = field(80, 2, 143), A = hex('#b9ada0'), R1 = hex('#9a5a33'), R2 = hex('#6d3a22');
  return bake(S, (u, v, o) => {
    const n = smp(lo, u, v) * 0.65 + smp(mid, u, v) * 0.35;
    mix3(A, R1, ss(0.42, 0.66, n), o); mix3(o, R2, ss(0.66, 0.9, n) * 0.8, o);
    const e = Math.min(fr(u * 2), 1 - fr(u * 2)) * S / 2; let k = 0.9 + smp(g, u, v) * 0.2; k *= 1 - ss(2.5, 0.6, e) * 0.3;
    o[0] *= k; o[1] *= k; o[2] *= k;
  });
};
G.sand = () => {
  const w = field(3, 3, 151), g = field(128, 1, 152), lo = field(4, 4, 153), pc = cells(30, 154), A = hex('#d8bb84'), B = hex('#e8d2a4');
  return bake(S, (u, v, o) => {
    mix3(A, B, smp(lo, u, v), o);
    const rip = Math.sin((v * 26 + smp(w, u, v) * 5 + Math.sin(u * 6.283) * 0.6) * 6.283 / 2);
    let k = 1 + rip * 0.035 + (smp(g, u * 2, v * 2) - 0.5) * 0.12;
    const [, id, d] = pc(u, v); if (id > 0.93) k *= 1 - ss(0.16, 0.08, d) * 0.25;
    o[0] *= k; o[1] *= k; o[2] *= k;
  });
};
G.ashlar = (base, dark, seed, rows) => {
  const lo = field(4, 4, 160 + seed), g = field(64, 2, 161 + seed), chip = field(20, 3, 162 + seed), A = hex(base), D = hex(dark);
  const cuts = []; for (let r = 0; r < rows; r++) { const n = 2 + (h1(r * 3.7 + seed) > 0.5 ? 1 : 0), off = h1(r * 9.1 + seed) * 0.5; const c = []; for (let i = 0; i < n; i++) c.push(fr(off + (i + (h1(r * 5 + i) - 0.5) * 0.35) / n)); c.sort((a, b) => a - b); cuts.push(c); }
  return bake(S, (u, v, o) => {
    const y = v * rows, r = Math.min(rows - 1, Math.floor(y)), t = y - r, c = cuts[r];
    let L = c[c.length - 1] - 1, Rr = c[0];
    for (let i = 0; i < c.length; i++) { if (u >= c[i]) { L = c[i]; Rr = i + 1 < c.length ? c[i + 1] : c[0] + 1; } }
    const w = Rr - L, fx = (u - L) / w, id = h1(r * 31.7 + Math.round(L * 97) + seed);
    const l = fx * w * S, rr = (1 - fx) * w * S, bt = t * S / rows, tp = (1 - t) * S / rows;
    const ch = (smp(chip, u, v) - 0.35) * 6, e = Math.min(l, rr, bt, tp) - 1.5 - Math.max(0, ch);
    const k = ss(0, 2.2, e);
    mix3(A, D, id * 0.45 + ss(0.55, 0.95, smp(lo, u, v)) * 0.3, o);
    let s = 0.95 + (smp(g, u, v) - 0.5) * 0.16 + (smp(lo, u * 2, v * 6) - 0.5) * 0.08;
    s += ss(7, 2.5, Math.min(tp, l)) * 0.12; s -= ss(8, 2.5, Math.min(bt, rr)) * 0.17;
    s *= lerp(0.55, 1, k);
    o[0] *= s; o[1] *= s; o[2] *= s;
  });
};
G.tiles = (base, grout, n, seed) => {
  const lo = field(4, 3, 170 + seed), g = field(64, 2, 171 + seed), A = hex(base), M = hex(grout);
  return bake(S, (u, v, o) => {
    const x = u * n, y = v * n, c = Math.floor(x), r = Math.floor(y), fx = x - c, fy = y - r, id = h1(c * 7.1 + r * 3.3 + seed);
    const e = Math.min(fx, 1 - fx, fy, 1 - fy) * (S / n);
    let s = 0.95 + (id - 0.5) * 0.14 + (smp(g, u, v) - 0.5) * 0.08 - ss(0.6, 0.95, smp(lo, u, v)) * 0.08;
    s += ss(6, 3.2, Math.min(fx, 1 - fy) * (S / n)) * 0.07; s -= ss(6, 3.2, Math.min(1 - fx, fy) * (S / n)) * 0.09;
    mix3([M[0] * 0.9, M[1] * 0.9, M[2] * 0.9], [A[0] * s, A[1] * s, A[2] * s], ss(1.4, 2.8, e), o);
  });
};
G.stripes = (a, b) => {
  const fold = field(4, 3, 181), weave = field(128, 1, 182), A = hex(a), B = hex(b), n = 8;
  return bake(256, (u, v, o) => {
    const i = Math.floor(u * n) % 2; mix3(i ? A : B, i ? A : B, 0, o);
    const t = fr(u * n); let k = 0.93 + (smp(weave, u * 2, v * 2) - 0.5) * 0.12 + Math.sin(u * n * 6.283) * 0.02 + (smp(fold, u * 2, v) - 0.5) * 0.12;
    k *= 1 - ss(0.04, 0, Math.min(t, 1 - t)) * 0.12;
    o[0] *= k; o[1] *= k; o[2] *= k;
  });
};
// irregular fieldstone wall
G.stone = (tint = '#a29c91', seed = 1) => {
  const c = cells(7, 190 + seed, 0.9), g = field(48, 3, 191), lo = field(4, 3, 192), T = hex(tint);
  return bake(S, (u, v, o) => {
    const wu = u + (smp(g, u, v) - 0.5) * 0.02, wv = v * 1.4 + (smp(g, u + 0.5, v) - 0.5) * 0.02;
    const [e, id, d] = c(wu, wv / 1.4 * 1.0);
    const k = ss(0.015, 0.075, e); let s = 0.86 + id * 0.24 + (smp(g, u, v) - 0.5) * 0.2 + ss(0.5, 0, d) * 0.1;
    s *= lerp(0.66, 1, k); s *= 0.92 + smp(lo, u, v) * 0.16;
    o[0] = T[0] * s; o[1] = T[1] * s; o[2] = T[2] * s;
  });
};
// polygon-cracked ground: salt crust (raised pale ridges) or dried mud (dark cracks)
G.cracked = (base, edge, ridge, seed) => {
  const c = cells(6, 200 + seed, 0.85), g = field(64, 2, 201 + seed), lo = field(4, 4, 202 + seed), A = hex(base), E = hex(edge);
  return bake(S, (u, v, o) => {
    const w = smp(lo, u, v), [e, id] = c(u + (w - 0.5) * 0.03, v + (smp(lo, u + 0.4, v) - 0.5) * 0.03);
    mix3(A, E, ss(0.09, 0.02, e), o);
    let s = 0.95 + (id - 0.5) * 0.08 + (smp(g, u, v) - 0.5) * 0.1 + (w - 0.5) * 0.08;
    if (ridge) s += ss(0.12, 0.06, e) * ss(0.0, 0.05, e) * 0.08; else s -= ss(0.16, 0.05, e) * 0.08;
    o[0] *= s; o[1] *= s; o[2] *= s;
  });
};
G.crate = () => {
  const gr = field(4, 5, 211), f2 = field(64, 2, 212), A = hex('#b98a55'), D = hex('#8a5f36');
  const wood = (u, v, o, sd) => { const g = smp(gr, u * 1 + sd, v * 6 + sd) * 0.6 + smp(f2, u * 0.5, v * 5) * 0.4; mix3(A, D, ss(0.45, 0.95, g) * 0.6, o); const k = 0.88 + g * 0.22; o[0] *= k; o[1] *= k; o[2] *= k; };
  return bake(S, (u, v, o) => {
    const b = 0.13, inX = u > b && u < 1 - b, inY = v > b && v < 1 - b;
    const eu = Math.min(u, 1 - u), ev = Math.min(v, 1 - v);
    let s = 1;
    const dg = Math.abs((u - b) / (1 - 2 * b) - (v - b) / (1 - 2 * b)) * 0.72;
    if (inX && inY && dg > 0.075) {                       // recessed plank panel
      const n = 5, t = (u - b) / (1 - 2 * b) * n, r = Math.floor(t); wood(v, u, o, r * 0.31); s = 0.78 - ss(0.06, 0, Math.min(fr(t), 1 - fr(t))) * 0.35;
      s *= 1 - ss(0.03, 0, Math.min(u - b, 1 - b - u, v - b, 1 - b - v)) * 0.35; if (dg < 0.1) s *= 0.8;
    } else if (inX && inY) { wood(u + v, u - v, o, 0.77); s = 1.0 - ss(0.012, 0, Math.abs(dg - 0.075)) * 0.3; }
    else { const h = eu > ev; if (h) wood(u, v, o, 0.2); else wood(v, u, o, 0.6); s = 1.05; const e = Math.min(eu, ev) * S; s -= ss(4, 0, e) * 0.22; if (Math.abs(eu - ev) < 0.004) s -= 0.2; }
    const nx = Math.min(Math.abs(u - b / 2), Math.abs(1 - b / 2 - u)), ny = Math.min(Math.abs(v - b / 2), Math.abs(1 - b / 2 - v));
    if (Math.hypot(nx, ny) < 0.012) s *= 0.55;
    o[0] *= s; o[1] *= s; o[2] *= s;
  });
};
G.weave = (base) => {
  const g = field(64, 2, 221), lo = field(4, 3, 222), A = hex(base);
  return bake(256, (u, v, o) => { const x = fr(u * 64), y = fr(v * 64), w = ((Math.floor(u * 64) + Math.floor(v * 64)) % 2) ? 0.04 : -0.04; const k = 0.92 + w + (smp(g, u, v) - 0.5) * 0.14 + (smp(lo, u, v) - 0.5) * 0.16 - (Math.min(x, y) < 0.15 ? 0.08 : 0); o[0] = A[0] * k; o[1] = A[1] * k; o[2] = A[2] * k; });
};
G.plywood = () => {
  const gr = field(3, 5, 231), f2 = field(48, 2, 232), A = hex('#d8bd8d'), D = hex('#b8935f');
  return bake(S, (u, v, o) => { const g = smp(gr, u * 5, v * 1) * 0.6 + smp(f2, u * 4, v * 0.5) * 0.4; mix3(A, D, ss(0.45, 1, g) * 0.6, o); let k = 0.95 + (g - 0.5) * 0.12; const e = Math.min(fr(u * 1), 1 - fr(u * 1), fr(v * 0.5 + 0.25), 1 - fr(v * 0.5 + 0.25)) * S; k *= 1 - ss(2.2, 0.5, e) * 0.35; o[0] *= k; o[1] *= k; o[2] *= k; });
};

const DEFS = {
  grass: () => G.grass(), dirt: () => G.dirt(), gravel: () => G.gravel(), asphalt: () => G.asphalt(), concrete: () => G.concrete(),
  sidingA: () => G.siding('#84bdb6', 1), sidingB: () => G.siding('#e3b089', 2), brick: () => G.brick(0), brickDark: () => G.brick(1),
  wood: () => G.planks('#b5824f', '#7d5231', 10, 1), woodN: () => G.planks('#e6ddd0', '#a99a88', 10, 2), fence: () => G.fence(), roof: () => G.shingles(),
  interior: () => G.plaster('#e7dfcf', '#d3c7b2'), plasterW: () => G.plaster('#f1ece2', '#dcd4c6'), hedge: () => G.hedge(), panel: () => G.panel(), ridge: () => G.ridge(), rust: () => G.rust(),
  sand: () => G.sand(), sandstone: () => G.ashlar('#d8b882', '#b18f5c', 1, 6), sandstoneDark: () => G.ashlar('#bb9562', '#8d6c42', 2, 5),
  plaster: () => G.plaster('#ecdcbe', '#cfb88f'), ochre: () => G.plaster('#dfad68', '#b8843f'), terracotta: () => G.plaster('#c57a52', '#96502f'),
  tile: () => G.tiles('#c9aa80', '#7f6549', 4, 1), stone: () => G.stone('#a49e93', 1), tomb: () => G.stone('#b3aea4', 2),
  salt: () => G.cracked('#efeae0', '#fbf9f4', true, 1), mud: () => G.cracked('#a59c87', '#6b6150', false, 2),
  canvasRed: () => G.stripes('#bf4334', '#efe4cd'), canvasBlue: () => G.stripes('#356ea8', '#efe4cd'), crate: () => G.crate(), burlap: () => G.weave('#c0ab7e'), plywood: () => G.plywood(),
};
const cache = {};
export function getTexture(name) {
  if (!cache[name]) cache[name] = (DEFS[name] || DEFS.concrete)();
  cache[name].anisotropy = BUILD.aniso;
  return cache[name];
}
export const TEXTURE_NAMES = Object.keys(DEFS);

// Shared low-frequency noise: r/g = colour variation, used for macro variation on large surfaces and clouds.
let macro = null;
export function macroNoise() {
  if (macro) return macro;
  const a = field(4, 4, 301), b = field(6, 5, 302), c = field(3, 6, 303);
  const d = new Uint8Array(NS * NS * 4);
  for (let i = 0; i < NS * NS; i++) { d[i * 4] = a[i] * 255; d[i * 4 + 1] = b[i] * 255; d[i * 4 + 2] = c[i] * 255; d[i * 4 + 3] = 255; }
  macro = new THREE.DataTexture(d, NS, NS, THREE.RGBAFormat);
  macro.wrapS = macro.wrapT = THREE.RepeatWrapping; macro.magFilter = THREE.LinearFilter; macro.minFilter = THREE.LinearMipmapLinearFilter; macro.generateMipmaps = true;
  macro.needsUpdate = true;
  return macro;
}

// kept for older call sites
export function makeTextures() { return new Proxy({}, { get: (_, k) => getTexture(k) }); }
export const makeDesertTextures = makeTextures;
