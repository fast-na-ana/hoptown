// Pixel-art texture library, painted in code. Every tile is drawn at 16 texels per metre with a small
// hand-picked palette (shadows lean blue, highlights lean yellow), so all surfaces share one pixel size.
// Tiles whose name ends in N are neutral greys, tinted per material.
import * as THREE from 'three';
import { BUILD } from './gfx.js';

const hex = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const COOL = [52, 40, 96], WARM = [255, 240, 180];
// k < 0 darker and cooler, k > 0 lighter and warmer
const sh = (c, k) => { c = typeof c === 'string' ? hex(c) : c; return k < 0 ? mix(c, mix([0, 0, 0], COOL, 0.45), -k) : mix(c, mix([255, 255, 255], WARM, 0.4), k); };
function rng(seed) { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

class Tile {
  constructor(w, h, seed) { this.w = w; this.h = h; this.d = new Uint8ClampedArray(w * h * 4); this.r = rng(seed); }
  i(x, y) { x = ((Math.floor(x) % this.w) + this.w) % this.w; y = ((Math.floor(y) % this.h) + this.h) % this.h; return (y * this.w + x) * 4; }
  set(x, y, c, a = 255) { const i = this.i(x, y); this.d[i] = c[0]; this.d[i + 1] = c[1]; this.d[i + 2] = c[2]; this.d[i + 3] = a; return this; }
  mul(x, y, k) { const i = this.i(x, y); this.d[i] *= k; this.d[i + 1] *= k; this.d[i + 2] *= k; return this; }
  each(f) { for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { const c = f(x, y); if (c) this.set(x, y, c, c[3] === undefined ? 255 : c[3]); } return this; }
  rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); return this; }
  // smooth tileable noise with g cells across, 0..1
  field(g) { const v = Array.from({ length: g * g }, () => this.r()), W = this.w, H = this.h; return (x, y) => { const u = x / W * g, w = y / H * g, x0 = Math.floor(u), y0 = Math.floor(w), a = u - x0, b = w - y0, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b), q = (i, j) => v[((j % g + g) % g) * g + (i % g + g) % g]; return (q(x0, y0) * (1 - s) + q(x0 + 1, y0) * s) * (1 - t) + (q(x0, y0 + 1) * (1 - s) + q(x0 + 1, y0 + 1) * s) * t; }; }
  // tileable cells: [distance to the nearest edge in pixels, cell id 0..1, dx, dy from the centre]
  cells(gx, gy, jit = 0.7) {
    const pts = Array.from({ length: gx * gy }, (_, i) => [((i % gx) + 0.5 + (this.r() - 0.5) * jit) * this.w / gx, (Math.floor(i / gx) + 0.5 + (this.r() - 0.5) * jit) * this.h / gy, this.r()]);
    return (x, y) => { let d1 = 1e9, d2 = 1e9, b = null, bx = 0, by = 0; for (const p of pts) { let dx = x + 0.5 - p[0], dy = y + 0.5 - p[1]; dx -= Math.round(dx / this.w) * this.w; dy -= Math.round(dy / this.h) * this.h; const d = Math.hypot(dx, dy); if (d < d1) { d2 = d1; d1 = d; b = p; bx = dx; by = dy; } else if (d < d2) d2 = d; } return [d2 - d1, b[2], bx, by]; };
  }
  // random-walk crack
  crack(x, y, n, c, dir = 0.5) { for (let k = 0; k < n; k++) { this.set(x, y, c); if (this.r() < dir) x += this.r() < 0.5 ? 1 : -1; else y += 1; if (this.r() < 0.25) x += this.r() < 0.5 ? 1 : -1; } return this; }
}
const pick = (list, t) => list[Math.max(0, Math.min(list.length - 1, Math.floor(t * list.length)))];
const pal = (base, ks) => ks.map(k => sh(base, k));

// ---------------------------------------------------------------- shared patterns
// horizontal boards, 4 px each: lit top row, shaded bottom row, staggered joints, a little grain
function boards(t, base, { row = 4, seam = -0.34, lit = 0.13, vary = 0.07, joint = true, grain = 0.35 } = {}) {
  const n = t.h / row, tone = Array.from({ length: n }, () => (t.r() - 0.5) * 2 * vary), jx = Array.from({ length: n }, () => Math.floor(t.r() * t.w));
  const run = Array.from({ length: n * 3 }, () => [Math.floor(t.r() * t.w), 3 + Math.floor(t.r() * 7), t.r() < 0.5 ? -0.07 : 0.06, 1 + Math.floor(t.r() * (row - 2))]);
  t.each((x, y) => { const b = Math.floor(y / row), q = y % row; let k = tone[b] + (q === 0 ? lit : q === row - 1 ? seam : 0); if (joint && x === jx[b] && q !== row - 1) k += seam * 0.7; if (joint && x === (jx[b] + 1) % t.w && q !== row - 1) k += lit * 0.5; return sh(base, k); });
  for (let i = 0; i < run.length; i++) if (t.r() < grain * 2) { const [x, l, k, q] = run[i], b = i % n; for (let j = 0; j < l; j++) if ((x + j) % t.w !== jx[b]) t.set(x + j, b * row + q, sh(base, tone[b] + k)); }
  return t;
}
function bricks(t, base, mortar, { bw = 8, bh = 4, vary = 0.16, tones = null } = {}) {
  const cache = {};
  return t.each((x, y) => {
    const row = Math.floor(y / bh), off = row % 2 ? bw / 2 : 0, col = Math.floor(((x + off) % t.w) / bw), qx = (x + off) % bw, qy = y % bh;
    if (qy === bh - 1 || qx === bw - 1) return sh(mortar, (t.r() - 0.5) * 0.08);
    const key = row + ',' + col, c = cache[key] || (cache[key] = [tones ? hex(pick(tones, t.r())) : hex(base), (t.r() - 0.5) * 2 * vary]);
    return sh(c[0], c[1] + (qy === 0 ? 0.12 : 0) + (qy === bh - 2 ? -0.1 : 0) + (qx === bw - 2 ? -0.05 : 0));
  });
}
const speck = (t, base, amt = 0.05) => t.each(() => sh(base, (Math.round(t.r() * 4) / 4 - 0.5) * 2 * amt));
// soft blotches quantised to a few flat tones, plus single-pixel noise: the base for ground
function blotch(t, tones, g = 6, noise = 0.3) { const a = t.field(g), b = t.field(g * 2 + 1); return t.each((x, y) => pick(tones, Math.max(0, Math.min(0.999, 0.5 + ((a(x, y) * 0.65 + b(x, y) * 0.35) - 0.5) * 1.5 + (t.r() - 0.5) * noise)))); }
function leaves(t, tones, n = 90) {
  t.each(() => tones[0]);
  for (let i = 0; i < n; i++) { const x = Math.floor(t.r() * t.w), y = Math.floor(t.r() * t.h), k = 1 + Math.floor(t.r() * (tones.length - 1.2)), w = t.r() < 0.45 ? 3 : 2; for (let j = 0; j < 2; j++) for (let q = 0; q < w; q++) t.set(x + q + j * (t.r() < 0.5 ? 1 : 0), y + j, tones[Math.min(tones.length - 1, j === 0 ? k + 1 : k)]); }
  return t;
}
function slabs(t, base, { n = 0.04, joint = -0.3 } = {}) { speck(t, base, n); for (let x = 0; x < t.w; x++) { t.set(x, 0, sh(base, joint)); t.set(x, 1, sh(base, 0.14)); } for (let y = 0; y < t.h; y++) { t.set(0, y, sh(base, joint)); if (y > 0) t.set(1, y, sh(base, 0.1)); } return t; }

// ---------------------------------------------------------------- the tiles: [width, height, seed, paint]
const T = {
  // ground
  grass: [64, 64, 3, (t) => { blotch(t, ['#4c9a3c', '#55a540', '#5fb046', '#69ba4c', '#75c455'].map(hex), 7, 0.34); for (let i = 0; i < 150; i++) { const x = Math.floor(t.r() * 64), y = Math.floor(t.r() * 64), l = t.r() < 0.5; t.set(x, y, hex(l ? '#8bd463' : '#7fcb5a')); t.set(x, y + 1, hex('#6cbc4d')); t.set(x + 1, y + 1, hex('#458f38')); } }],
  duskGrass: [64, 64, 5, (t) => { blotch(t, ['#4b6340', '#546d45', '#5e774a', '#69824f', '#748c55'].map(hex), 7, 0.34); for (let i = 0; i < 120; i++) { const x = Math.floor(t.r() * 64), y = Math.floor(t.r() * 64); t.set(x, y, hex('#869c5f')); t.set(x + 1, y + 1, hex('#43593a')); } for (let i = 0; i < 40; i++) t.set(t.r() * 64, t.r() * 64, hex(t.r() < 0.5 ? '#9a7b4c' : '#7d6140')); }],
  dirt: [64, 64, 7, (t) => { blotch(t, ['#775539', '#815d3f', '#8b6645', '#966f4c'].map(hex), 7, 0.4); for (let i = 0; i < 60; i++) { const x = Math.floor(t.r() * 64), y = Math.floor(t.r() * 64); t.set(x, y, hex('#ab8660')); t.set(x + 1, y, hex('#a17c57')); t.set(x, y + 1, hex('#694a31')); t.set(x + 1, y + 1, hex('#694a31')); } }],
  asphalt: [64, 64, 9, (t) => { blotch(t, ['#4d525d', '#525762', '#575c68', '#5c616d'].map(hex), 5, 0.5); for (let i = 0; i < 90; i++) t.set(t.r() * 64, t.r() * 64, hex(t.r() < 0.55 ? '#6d7380' : '#43474f')); t.crack(10, 6, 26, hex('#41454d')).crack(47, 34, 22, hex('#41454d')); }],
  concrete: [32, 32, 11, (t) => { slabs(t, '#c9c6bd', { n: 0.035 }); for (let i = 0; i < 14; i++) t.set(t.r() * 32, t.r() * 32, hex('#b3afa6')); }],
  slab: [64, 64, 13, (t) => { const a = t.field(5); t.each((x, y) => sh('#bfc1c4', (a(x, y) - 0.5) * 0.16 + (t.r() - 0.5) * 0.05)); for (let x = 0; x < 64; x++) { t.set(x, 0, hex('#8e9197')); t.set(x, 1, hex('#d3d5d8')); } for (let y = 0; y < 64; y++) { t.set(0, y, hex('#8e9197')); if (y) t.set(1, y, hex('#d0d2d6')); } t.crack(40, 12, 18, hex('#9ea1a7')); }],
  gravel: [32, 32, 15, (t) => { const c = t.cells(9, 9, 0.9), k = pal('#9c948a', [-0.2, -0.08, 0, 0.1, 0.2]); t.each((x, y) => { const [e, id, , dy] = c(x, y); return e < 0.75 ? hex('#6b655f') : dy < -0.6 ? sh(pick(k, id), 0.14) : pick(k, id); }); }],
  sand: [64, 64, 17, (t) => { blotch(t, ['#dfc083', '#e5c88c', '#ebd096', '#f0d8a1'].map(hex), 5, 0.3); for (let i = 0; i < 26; i++) { const x = Math.floor(t.r() * 64), y = Math.floor(t.r() * 64), l = 4 + Math.floor(t.r() * 8); for (let j = 0; j < l; j++) { const yy = y + Math.round(Math.sin(j / l * 3.1) * -1.4); t.set(x + j, yy, hex('#f7e3b2')); t.set(x + j, yy + 1, hex('#d3b275')); } } for (let i = 0; i < 24; i++) t.set(t.r() * 64, t.r() * 64, hex('#c9a469')); }],
  salt: [64, 64, 19, (t) => { const c = t.cells(5, 5, 0.9), f = t.field(8); t.each((x, y) => { const [e] = c(x, y); return e < 0.8 ? hex('#f7f9fa') : e < 1.8 ? hex('#c6d0d9') : sh('#dde2e6', (f(x, y) - 0.5) * 0.16 + (t.r() - 0.5) * 0.05); }); }],
  snow: [64, 64, 97, (t) => { blotch(t, ['#dde7f3', '#e5edf7', '#ecf2fa', '#f3f7fc'].map(hex), 5, 0.24); for (let i = 0; i < 34; i++) t.set(t.r() * 64, t.r() * 64, hex(t.r() < 0.6 ? '#ffffff' : '#d3dfee')); }],
  mud: [64, 64, 21, (t) => { const c = t.cells(6, 6, 0.9), f = t.field(6); t.each((x, y) => { const [e, id] = c(x, y); return e < 0.85 ? hex('#6f6455') : sh('#958a77', (id - 0.5) * 0.14 + (f(x, y) - 0.5) * 0.14 + (e < 1.9 ? 0.08 : 0)); }); }],
  tile: [32, 32, 23, (t) => { const tone = Array.from({ length: 16 }, () => (t.r() - 0.5) * 0.2); t.each((x, y) => { const qx = x % 8, qy = y % 8, id = Math.floor(y / 8) * 4 + Math.floor(x / 8); if (qx === 7 || qy === 7) return hex('#a98a62'); return sh('#d6b988', tone[id] + (qy === 0 || qx === 0 ? 0.1 : 0) + (qy === 6 || qx === 6 ? -0.07 : 0) + (t.r() - 0.5) * 0.04); }); }],
  // walls
  sidingA: [32, 32, 25, (t) => boards(t, '#5cbdb2', { grain: 0.1, vary: 0.035, seam: -0.3, lit: 0.17 })],
  sidingB: [32, 32, 27, (t) => boards(t, '#f3b95c', { grain: 0.1, vary: 0.035, seam: -0.26, lit: 0.17 })],
  brick: [32, 32, 29, (t) => bricks(t, '#c25f45', '#e3cbb0', { tones: ['#c25f45', '#b85640', '#cb6a4c', '#ad5040'], vary: 0.05 })],
  interior: [32, 32, 31, (t) => t.each((x, y) => sh('#eee2cb', (x % 8 < 4 ? 0.02 : -0.045) + (y === 0 ? -0.08 : 0) + (t.r() < 0.06 ? -0.05 : 0)))],
  plasterN: [32, 32, 33, (t) => { const a = t.field(5); t.each((x, y) => sh('#f3f0e9', (a(x, y) < 0.32 ? -0.055 : a(x, y) > 0.72 ? 0.05 : 0) + (t.r() < 0.1 ? -0.05 : 0))); t.crack(7, 4, 9, hex('#cfc9bd')).crack(22, 18, 8, hex('#cfc9bd')); }],
  concN: [32, 32, 35, (t) => { const a = t.field(5); t.each((x, y) => sh('#dedcd8', (a(x, y) - 0.5) * 0.14 + (t.r() - 0.5) * 0.05)); for (let x = 0; x < 32; x++) { t.set(x, 0, hex('#aeaca9')); t.set(x, 1, hex('#efede9')); } for (const [x, y] of [[7, 8], [24, 8], [7, 24], [24, 24]]) { t.set(x, y, hex('#9b9997')); t.set(x + 1, y, hex('#aeaca9')); t.set(x, y + 1, hex('#f0eeea')); } }],
  sandstone: [32, 32, 37, (t) => bricks(t, '#e2bf83', '#b48f5b', { bw: 16, bh: 8, vary: 0.07 })],
  sandstoneDark: [32, 32, 39, (t) => bricks(t, '#bd9560', '#8f6c42', { bw: 16, bh: 8, vary: 0.08 })],
  stone: [32, 32, 41, (t) => { const c = t.cells(4, 5, 0.75), k = pal('#a7a5a8', [-0.16, -0.06, 0.02, 0.12]); t.each((x, y) => { const [e, id, , dy] = c(x, y); return e < 0.9 ? hex('#6d6a72') : sh(pick(k, id), (dy < -2 ? 0.1 : dy > 2 ? -0.08 : 0) + (t.r() < 0.08 ? -0.06 : 0)); }); }],
  // wood
  wood: [32, 32, 43, (t) => boards(t, '#c68f55', { vary: 0.07, seam: -0.2, lit: 0.1, grain: 0.5 })],
  woodN: [32, 32, 45, (t) => boards(t, '#e2dbd2', { vary: 0.09, seam: -0.34, lit: 0.08, grain: 0.5 })],
  fence: [32, 32, 47, (t) => { boards(t, '#d6a468', { vary: 0.07, seam: -0.24, lit: 0.12, grain: 0.4, joint: false }); const s = t.d.slice(); for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) for (let k = 0; k < 4; k++) t.d[(y * 32 + x) * 4 + k] = s[(x * 32 + y) * 4 + k]; for (let x = 1; x < 32; x += 4) { t.set(x, 5, hex('#7d5a38')); t.set(x, 26, hex('#7d5a38')); } }],
  barkN: [16, 32, 49, (t) => { t.each((x, y) => sh('#dcd2c8', [0.05, -0.12, 0.02, -0.28, 0.08, -0.04, -0.2, 0.03][(x + (y > 15 ? 1 : 0)) % 8] + (t.r() - 0.5) * 0.12)); for (let i = 0; i < 6; i++) { const x = t.r() * 16, y = t.r() * 32; for (let j = 0; j < 3; j++) t.set(x, y + j, sh('#dcd2c8', -0.4)); } }],
  plywood: [32, 32, 51, (t) => { const a = t.field(4); t.each((x, y) => sh('#e0bb84', (Math.sin(y * 1.1 + a(x, y) * 7) > 0.55 ? -0.08 : 0) + (t.r() - 0.5) * 0.05 + (x === 0 || y === 0 ? -0.22 : x === 1 || y === 1 ? 0.1 : 0))); for (const [x, y] of [[9, 12], [22, 23]]) { t.rect(x, y, 3, 2, hex('#b9905c')); t.set(x + 1, y, hex('#94703f')); } }],
  crate: [20, 20, 53, (t) => { t.each((x, y) => { const e = Math.min(x, y, 19 - x, 19 - y); if (e < 3) return sh('#b07b43', (e === 0 ? -0.18 : e === 1 ? 0.1 : -0.02) + (t.r() - 0.5) * 0.06); const dg = Math.abs(x - y); if (dg < 2) return sh('#b07b43', dg === 0 ? 0.1 : 0.0); if (dg === 2) return hex('#6e4a27'); return sh('#d09a5a', (y % 4 === 3 ? -0.24 : 0) + (t.r() - 0.5) * 0.07); }); for (const [x, y] of [[1, 1], [18, 1], [1, 18], [18, 18]]) t.set(x, y, hex('#59401f')); }],
  // roofs and metal
  roof: [32, 32, 55, (t) => { const tone = {}; t.each((x, y) => { const r = Math.floor(y / 4), o = r % 2 ? 4 : 0, c = Math.floor(((x + o) % 32) / 8), q = y % 4, k = tone[r + ',' + c] ?? (tone[r + ',' + c] = (t.r() - 0.5) * 0.24); return sh('#6b7694', k + (q === 0 ? 0.12 : q === 3 ? -0.3 : 0) + ((x + o) % 8 === 7 ? -0.2 : 0)); }); }],
  panelN: [32, 32, 57, (t) => { t.each((x, y) => { const e = Math.min(x, y, 31 - x, 31 - y); return sh('#dfe4ea', (x === 0 || y === 31 ? -0.3 : x === 1 || y === 0 ? 0.3 : 0) + (e > 1 && t.r() < 0.1 ? -0.05 : 0)); }); for (const [x, y] of [[3, 3], [28, 3], [3, 28], [28, 28], [16, 3], [16, 28]]) { t.set(x, y, hex('#9aa3b0')); t.set(x, y - 1, hex('#f7fafd')); } }],
  ridgeN: [16, 16, 59, (t) => t.each((x, y) => sh('#dde2e8', [0.24, 0.02, -0.16, -0.3, -0.12, 0.04, 0.1, 0.18][x % 8] + (y === 0 ? -0.1 : 0)))],
  rust: [64, 32, 61, (t) => { const a = t.field(5), b = t.field(11), st = Array.from({ length: 64 }, () => t.r()); t.each((x, y) => { const v = a(x, y) * 0.6 + b(x, y) * 0.4 + (t.r() - 0.5) * 0.06; const c = v > 0.7 ? '#97a0a8' : v > 0.655 ? '#7d4631' : v > 0.52 ? '#b06a42' : v > 0.4 ? '#a35b38' : '#8f4c32'; return sh(c, (st[x] - 0.5) * 0.14 + (t.r() - 0.5) * 0.05); }); for (let x = 0; x < 64; x++) { t.mul(x, 0, 0.7); t.mul(x, 1, 1.14); if (x % 32 === 4) for (const y of [4, 27]) t.set(x, y, sh('#8f4c32', -0.35)); } for (let y = 0; y < 32; y++) { t.mul(0, y, 0.74); t.mul(1, y, 1.1); t.mul(32, y, 0.74); t.mul(33, y, 1.1); } }],
  // soft things
  hedge: [32, 32, 63, (t) => leaves(t, ['#2c6e2f', '#38823a', '#469643', '#57aa4b', '#6cbd57', '#84cf66'].map(hex), 150)],
  leaf: [32, 32, 65, (t) => leaves(t, ['#357f33', '#42933b', '#51a745', '#63b94f', '#79cb5b', '#92db69'].map(hex), 150)],
  pine: [32, 32, 67, (t) => leaves(t, ['#1f4a3a', '#285a42', '#326a4a', '#3e7a52', '#4d8b5a', '#619b62'].map(hex), 150)],
  palm: [32, 32, 69, (t) => { boards(t, '#57a843', { row: 2, seam: -0.16, lit: 0.14, vary: 0.14, joint: false, grain: 0 }); for (let x = 0; x < 32; x++) t.mul(x, 0, 1.06); }],
  flowers: [32, 32, 71, (t) => { leaves(t, ['#357f33', '#42933b', '#51a745', '#63b94f', '#79cb5b'].map(hex), 120); for (let i = 0; i < 26; i++) { const x = Math.floor(t.r() * 32), y = Math.floor(t.r() * 32), c = hex(pick(['#ff7fa8', '#ffd24a', '#ffffff', '#ff6a5c', '#c98bff'], t.r())); t.set(x, y - 1, c); t.set(x - 1, y, c); t.set(x + 1, y, c); t.set(x, y + 1, sh(c, -0.18)); t.set(x, y, hex('#ffe98a')); } }],
  burlapN: [16, 16, 73, (t) => t.each((x, y) => sh('#e9dcc2', ((x >> 1) + (y >> 1)) % 2 ? -0.09 : 0.05 + (t.r() - 0.5) * 0.05))],
  clothN: [16, 16, 75, (t) => t.each((x, y) => sh('#f4f2ee', (y % 4 === 0 ? -0.05 : 0) + (x === 0 ? -0.08 : 0) + (t.r() < 0.08 ? -0.04 : 0)))],
  canvasRed: [16, 16, 77, (t) => t.each((x, y) => sh(x % 8 < 4 ? '#df5145' : '#f8efe0', (x % 4 === 3 ? -0.12 : 0) + (y === 0 ? -0.1 : 0)))],
  canvasBlue: [16, 16, 79, (t) => t.each((x, y) => sh(x % 8 < 4 ? '#3f86d9' : '#f8efe0', (x % 4 === 3 ? -0.12 : 0) + (y === 0 ? -0.1 : 0)))],
  hazard: [16, 16, 81, (t) => t.each((x, y) => ((x + y) % 8 < 4 ? sh('#ffd02e', (x + y) % 8 === 0 ? 0.2 : 0) : hex('#2b2d35')))],
  // flat paint: just enough grain to belong with the rest
  flatN: [32, 32, 83, (t) => { t.each(() => hex('#f4f3f2')); for (let i = 0; i < 26; i++) { const x = Math.floor(t.r() * 32), y = Math.floor(t.r() * 32), c = sh('#f4f3f2', t.r() < 0.5 ? -0.035 : 0.4); t.set(x, y, c); t.set(x + 1, y, c); if (t.r() < 0.4) t.set(x + 2, y, c); } }],
  // glass: pale with diagonal pixel glints
  glassN: [32, 32, 85, (t) => t.each((x, y) => { const d = (x + y) % 32; return d < 3 || (d > 5 && d < 7) ? [255, 255, 255, 205] : [226, 242, 255, 120]; })],
  // see-through mesh (alpha-tested)
  picketN: [16, 16, 84, (t) => { t.each((x, y) => { const q = x % 8; return q === 7 ? sh('#f4f3f2', -0.42) : sh('#f4f3f2', (q === 0 ? 0.35 : q === 6 ? -0.13 : 0) + (t.r() - 0.5) * 0.04); }); for (const x of [3, 11]) for (const y of [3, 12]) t.set(x, y, sh('#f4f3f2', -0.3)); }],
  chain: [8, 8, 87, (t) => t.each((x, y) => ((x + y) % 8 === 0 || (x - y + 8) % 8 === 0 ? sh('#c3ccd6', (x - y + 8) % 8 === 0 ? 0.2 : -0.12) : [0, 0, 0, 0]))],
  net: [8, 8, 89, (t) => t.each((x, y) => (x % 4 === 0 || y % 4 === 0 ? hex('#4f7a68') : [0, 0, 0, 0]))],
  // grass and flower sprites, 4 of them side by side (16 px each, alpha-tested)
  tufts: [64, 16, 91, (t) => {
    t.each(() => [0, 0, 0, 0]);
    const blade = (x, h, lean, c0, c1) => { for (let j = 0; j < h; j++) t.set(x + Math.round(lean * j / h), 15 - j, j > h - 3 ? c1 : c0); };
    const cs = ['#e4e4e4', '#cfcfcf', '#f7f7f7'].map(hex);   // neutral, tinted with the lawn's colour
    for (let s = 0; s < 4; s++) for (let i = 0; i < 7; i++) blade(s * 16 + 3 + Math.floor(t.r() * 10), 4 + Math.floor(t.r() * (s === 1 ? 9 : 6)), (t.r() - 0.5) * 5, sh(cs[Math.floor(t.r() * 2)], -0.12), cs[2]);
  }],
  blooms: [64, 16, 93, (t) => {
    t.each(() => [0, 0, 0, 0]);
    const F = [['#ffd84a', '#ff9d2e'], ['#ff6f7d', '#ffe07a'], ['#ffffff', '#ffd84a'], ['#b98cff', '#ffe98a']];
    F.forEach(([c, m], s) => { for (const [ox, h] of [[5, 7], [10, 5]]) { const x = s * 16 + ox; for (let j = 0; j < h; j++) t.set(x, 15 - j, hex(j < 2 ? '#3f8a35' : '#55a344')); t.set(x + 1, 13, hex('#63b34e')); const y = 14 - h; t.set(x, y - 1, hex(c)); t.set(x - 1, y, hex(c)); t.set(x + 1, y, hex(c)); t.set(x, y + 1, sh(c, -0.15)); t.set(x, y, hex(m)); } });
  }],
  tomb: [16, 16, 95, (t) => { speck(t, '#a8a7ad', 0.07); for (let x = 5; x < 11; x++) t.set(x, 5, hex('#77757f')); for (let y = 3; y < 11; y++) t.set(8, y, hex('#77757f')); }],
};

// ---------------------------------------------------------------- upload
const cache = {};
export function getTexture(name) {
  if (cache[name]) return cache[name];
  const def = T[name]; if (!def) { console.warn('no texture', name); return getTexture('flatN'); }
  const t = new Tile(def[0], def[1], def[2]); def[3](t);
  // rows run bottom to top, so v grows upwards on walls
  const flip = new Uint8Array(t.d.length), W = t.w * 4; for (let y = 0; y < t.h; y++) flip.set(t.d.subarray(y * W, (y + 1) * W), (t.h - 1 - y) * W);
  const tex = new THREE.DataTexture(flip, t.w, t.h, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.NoColorSpace;
  // linear + "sharp" sampling in the shader = crisp texels with smooth edges; mipmaps keep the distance calm
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = BUILD.aniso;
  tex.userData.size = new THREE.Vector2(t.w, t.h); tex.needsUpdate = true;
  return (cache[name] = tex);
}
