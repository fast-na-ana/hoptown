// Blocky foliage and terrain. Everything is made of boxes on the 1/16 m texel grid, handed to
// `add(min, max, material)` or `addO(centre, half, yaw, material)`, so it is baked, culled and
// lit exactly like the rest of the map. Only grass and flower sprites are separate meshes.
import * as THREE from 'three';

export function mulberry(a) { return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const q = (v, s = 8) => Math.round(v * s) / s;   // snap to the texel grid
const cube = (add, x, y, z, w, h, d, mat) => add([q(x - w / 2), q(y), q(z - d / 2)], [q(x + w / 2), q(y + h), q(z + d / 2)], mat);

// broadleaf tree: one wide block, a smaller crown and a few lobes. (x, y, z) = middle of the canopy
export function treeBlocks(add, x, y, z, rnd, mat = 'leaf', s = 1) {
  const w = (2.7 + rnd() * 0.5) * s;
  cube(add, x, y - 1.0 * s, z, w, 1.5 * s, w * (0.9 + rnd() * 0.2), mat);
  cube(add, x + (rnd() - 0.5) * 0.4, y + 0.5 * s, z + (rnd() - 0.5) * 0.4, w * 0.64, (0.9 + rnd() * 0.35) * s, w * 0.64, mat);
  const a0 = rnd() * 6.28, n = 3 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) { const a = a0 + i / n * 6.28, r = w * 0.5, b = (1.1 + rnd() * 0.5) * s; cube(add, x + Math.cos(a) * r, y - (0.75 - rnd() * 0.7) * s, z + Math.sin(a) * r, b, b * 0.85, b, mat); }
}

// conifer: square tiers that shrink upwards, each with a wide skirt and a narrower collar
export function pineBlocks(add, x, z, h, rnd, { mat = 'pine', far = false, trunk = true } = {}) {
  const w = h * 0.46, tiers = far ? 3 : h > 8.5 ? 5 : 4, y0 = h * 0.17, th = (h - y0) / tiers;
  if (trunk) cube(add, x, 0, z, 0.5, y0 + 0.4, 0.5, 'trunk');
  for (let i = 0; i < tiers; i++) {
    const k = 1 - i / tiers, r = Math.max(0.5, w * (0.2 + 0.8 * k) * (0.94 + rnd() * 0.12)), y = y0 + i * th, j = 0.25;
    cube(add, x + (rnd() - 0.5) * j, y, z + (rnd() - 0.5) * j, r, th * 0.5, r, mat);
    if (!far) cube(add, x, y + th * 0.5, z, r * 0.62, th * 0.5, r * 0.62, mat); else cube(add, x, y + th * 0.5, z, r * 0.6, th * 0.5, r * 0.6, mat);
  }
  cube(add, x, h, z, 0.25, 0.6, 0.25, mat);
}

// palm crown: drooping fronds made of three stepped planks each, plus coconuts
export function palmBlocks(add, addO, x, y, z, rnd, seed = 0) {
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = seed + i / n * 6.283 + (rnd() - 0.5) * 0.2, L = 0.95 + rnd() * 0.2, drop = 0.16 + rnd() * 0.12;
    let r = 0.1, yy = y + 0.12 + (i % 2) * 0.12;
    for (let k = 0; k < 3; k++) { const l = L * (1 - k * 0.12), w = 0.3 - k * 0.07; addO([x + Math.cos(a) * (r + l / 2), yy, z + Math.sin(a) * (r + l / 2)], [l / 2 + 0.05, 0.1 + k * 0.03, w], a, 'palm'); r += l * 0.9; yy -= drop * (0.7 + k * 1.1); }
  }
  for (let i = 0; i < 3; i++) { const a = seed + i * 2.1; cube(add, x + Math.cos(a) * 0.24, y - 0.3, z + Math.sin(a) * 0.24, 0.25, 0.25, 0.25, 'nut'); }
}

// boulder: two or three overlapping blocks
export function rockBlocks(add, x, z, s, rnd, mat = 'stone') {
  cube(add, x, -0.1, z, s * 1.6, s * 0.66, s * 1.3, mat);
  cube(add, x + (rnd() - 0.5) * s * 0.5, s * 0.3, z + (rnd() - 0.5) * s * 0.4, s * 1.0, s * (0.35 + rnd() * 0.25), s * 0.85, mat);
  if (s > 0.6) cube(add, x + s * (rnd() < 0.5 ? 0.7 : -0.7), -0.1, z + (rnd() - 0.5) * s, s * 0.6, s * 0.4, s * 0.6, mat);
}
export function bushBlocks(add, x, z, s, rnd, mat = 'hedge') {
  cube(add, x, 0, z, s * 1.5, s * 0.8, s * 1.3, mat);
  cube(add, x + (rnd() - 0.5) * s * 0.6, s * 0.4, z + (rnd() - 0.5) * s * 0.6, s * 0.95, s * 0.7, s * 0.95, mat);
}

// distant hill: stacked terraces on a coarse grid
export function hillBlocks(add, x, z, r, h, rnd, mat = 'hill') {
  const n = 4 + Math.floor(h / 4), s = (v) => Math.round(v * 2) / 2;
  let cx = x, cz = z;
  for (let i = 0; i < n; i++) {
    const k = Math.sqrt(1 - i / n), a = r * k * (0.9 + rnd() * 0.2), b = r * 0.8 * k * (0.9 + rnd() * 0.2);
    add([s(cx - a), s(h * i / n) - (i ? 0 : 2), s(cz - b)], [s(cx + a), s(h * (i + 1) / n), s(cz + b)], mat);
    cx += (rnd() - 0.5) * r * 0.16; cz += (rnd() - 0.5) * r * 0.16;
  }
}
// dome of square rings
export function domeBlocks(add, x, y, z, r, mat = 'dome') {
  const n = 5;
  for (let i = 0; i < n; i++) { const a = r * Math.sqrt(1 - (i / n) * (i / n)), b = a * 0.72, y0 = y + r * i / n, y1 = y + r * (i + 1) / n; add([q(x - a), q(y0), q(z - b)], [q(x + a), q(y1), q(z + b)], mat); add([q(x - b), q(y0), q(z - a)], [q(x + b), q(y1), q(z + a)], mat); }
}

// crossed sprite quads standing on the ground: points are [x, y, z, sprite 0..3], s = height in metres
export function spriteField(points, rnd, s = 0.5) {
  const n = points.length, pos = new Float32Array(n * 24), uv = new Float32Array(n * 16), nor = new Float32Array(n * 24), idx = new Uint32Array(n * 12);
  points.forEach(([x, y, z, k], i) => {
    const h = s * (0.8 + rnd() * 0.45), w = h / 2, a = rnd() * Math.PI, flip = rnd() < 0.5;
    for (let j = 0; j < 2; j++) {
      const dx = Math.cos(a + j * 1.5708) * w, dz = Math.sin(a + j * 1.5708) * w, v = i * 8 + j * 4, o = i * 12 + j * 6;
      pos.set([x - dx, y, z - dz, x + dx, y, z + dz, x + dx, y + h, z + dz, x - dx, y + h, z - dz], v * 3);
      const u0 = k * 16 + (flip ? 16 : 0), u1 = k * 16 + (flip ? 0 : 16); uv.set([u0, 0, u1, 0, u1, 16, u0, 16], v * 2);
      for (let q2 = 0; q2 < 4; q2++) nor[(v + q2) * 3 + 1] = 1;
      idx.set([v, v + 1, v + 2, v, v + 2, v + 3], o);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}
