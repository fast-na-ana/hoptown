// Small pixel-art sprites drawn in code: muzzle flashes, explosion frames, bullet holes, scorch marks.
import * as THREE from 'three';
import { mulberry } from './foliage.js';

function tex(w, h, f) {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = f(x, y), o = ((h - 1 - y) * w + x) * 4; if (c) { d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = c[3] === undefined ? 255 : c[3]; } }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}
const hex = (h, a = 255) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255, a]; };
const FIRE = ['#fffdf0', '#fff0a0', '#ffd23e', '#ff9d2a', '#f2601c'].map(h => hex(h));

// star-shaped bursts, 24 px across
let _flash = null;
export function flashSprites() {
  if (_flash) return _flash;
  _flash = [[4, 0.0, 6.2, 5.2, 11], [5, 0.5, 5.4, 6.0, 12], [4, 0.78, 5.0, 6.6, 13], [6, 0.2, 5.8, 5.0, 14], [3, 0.3, 6.0, 5.6, 15]].map(([n, a0, r0, amp, seed]) => {
    const rnd = mulberry(seed), k = Array.from({ length: n }, () => 0.55 + rnd() * 0.45);
    return tex(24, 24, (x, y) => {
      const dx = x - 11.5, dy = y - 11.5, r = Math.hypot(dx, dy), a = (Math.atan2(dy, dx) / 6.2832 + 1 + a0 / 6.2832) % 1 * n, i = Math.floor(a), f = Math.abs(a - i - 0.5) * 2;
      const R = r0 * 0.62 + amp * k[i] * Math.pow(1 - f, 2.2), t = r / R;
      return t < 0.42 ? FIRE[0] : t < 0.62 ? FIRE[1] : t < 0.82 ? FIRE[2] : t < 1 ? FIRE[3] : null;
    });
  });
  return _flash;
}

// explosion: 8 frames side by side, 32 px each. Fireball swells, breaks up into smoke, crumbles away.
let _boom = null;
export const BOOM_FRAMES = 8;
export function boomSheet() {
  if (_boom) return _boom;
  const rnd = mulberry(5), N = 11, S = 32, blobs = Array.from({ length: N }, (_, i) => ({ a: i / N * 6.283 + rnd() * 0.5, d: 0.35 + rnd() * 0.65, r: 0.55 + rnd() * 0.45, s: rnd() })), noise = Array.from({ length: S * S }, () => rnd());
  const SM = ['#8d8791', '#6d6874', '#524e5b', '#3f3c49'].map(h => hex(h));
  return (_boom = tex(S * BOOM_FRAMES, S, (px, y) => {
    const f = Math.floor(px / S), x = px % S, u = f / (BOOM_FRAMES - 1), dx = x - 15.5, dy = y - 15.5;
    const spread = 2 + 9.5 * Math.sqrt(u), grow = [4.6, 6.4, 6.8, 6.4, 5.8, 5, 4, 2.8][f];
    let best = 0, sh = 0;
    for (const b of blobs) { const cx = Math.cos(b.a) * b.d * spread, cy = Math.sin(b.a) * b.d * spread - u * 2.5, r = grow * b.r, q = 1 - Math.hypot(dx - cx, dy - cy) / r; if (q > best) { best = q; sh = b.s + (dy - cy) / r * 0.5; } }
    if (f < 5) { const q = 1 - Math.hypot(dx, dy + u) / (7.5 - f * 0.6); if (q > best) { best = q; sh = 0.5; } }
    if (best <= 0) return null;
    if (f >= 4 && noise[(y >> 1) * S + (x >> 1)] < (f - 3.4) * 0.2) return null;          // crumbling
    const heat = best * 1.5 + 0.55 - u * 1.75 + (noise[y * S + x] - 0.5) * 0.12;
    if (heat > 0.15) return FIRE[Math.max(0, Math.min(4, Math.floor((1.25 - heat) * 4.2)))];
    return SM[Math.max(0, Math.min(3, Math.floor(sh * 2.4 + 0.6)))];
  }));
}

// decals: 8 x 8 px, one px = one world texel. 0 = bullet hole, 1 = heavy hole; a 32 px scorch mark is separate
let _hole = null, _scorch = null;
export function holeSheet() {
  if (_hole) return _hole;
  const A = ['........', '........', '...ll...', '..lddm..', '..mddm..', '...mm...', '........', '........'], B = ['........', '..l..m..', '..lllm..', '.lddddm.', '.mdddd..', '..mddm..', '.m.mm...', '........'];
  const C = { l: [235, 228, 214, 120], m: [44, 40, 52, 120], d: [26, 23, 32, 235] };
  return (_hole = tex(16, 8, (x, y) => C[(x < 8 ? A : B)[y][x % 8]] || null));
}
export function scorchTex() {
  if (_scorch) return _scorch;
  const rnd = mulberry(9), n = Array.from({ length: 1024 }, () => rnd());
  return (_scorch = tex(32, 32, (x, y) => { const r = Math.hypot(x - 15.5, y - 15.5) / 15.5, a = Math.atan2(y - 15.5, x - 15.5), k = 1 - r - 0.16 * Math.sin(a * 7) * r; return k <= 0 || n[y * 32 + x] > k * 2.1 ? null : [30, 26, 36, k > 0.62 ? 190 : k > 0.35 ? 140 : 90]; }));
}
// square shock ring, 32 px
let _ring = null;
export function ringTex() { return _ring || (_ring = tex(32, 32, (x, y) => { const r = Math.hypot(x - 15.5, y - 15.5); return r > 13 && r < 15.9 ? [255, 255, 255, 255] : r > 11.4 && r < 13 && (x + y) % 2 ? [255, 255, 255, 150] : null; })); }
