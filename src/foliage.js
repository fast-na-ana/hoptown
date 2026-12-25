// Low-poly foliage and terrain shapes with vertex colours (dark at the base, sunlit on top).
import * as THREE from 'three';

const C = (hex) => new THREE.Color(hex);
export function mulberry(a) { return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// deterministic noise from a position, so shared corners of a mesh move together
function hash3(x, y, z) { let h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); }
export function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), f = (t) => t * t * (3 - 2 * t);
  const xf = f(x - xi), yf = f(y - yi), zf = f(z - zi), l = (a, b, t) => a + (b - a) * t, H = hash3;
  return l(l(l(H(xi, yi, zi), H(xi + 1, yi, zi), xf), l(H(xi, yi + 1, zi), H(xi + 1, yi + 1, zi), xf), yf),
    l(l(H(xi, yi, zi + 1), H(xi + 1, yi, zi + 1), xf), l(H(xi, yi + 1, zi + 1), H(xi + 1, yi + 1, zi + 1), xf), yf), zf);
}

// paint vertex colours with f(position) -> THREE.Color
export function paint(geo, f) {
  const p = geo.attributes.position, col = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const c = f(v, i); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// one leafy clump
export function clump(r, rnd, { squash = 0.85, rough = 0.28, detail = 1 } = {}) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, o = rnd() * 50;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + (vnoise(x * 2.2 + o, y * 2.2, z * 2.2) - 0.5) * 2 * rough;
    p.setXYZ(i, x * r * k, y * r * k * squash, z * r * k);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

// a broadleaf canopy: several clumps, darker underneath, brighter on the sunny top
export function canopy(rnd, base = '#4c9a3f', size = 1) {
  const list = [], n = 4 + Math.floor(rnd() * 3), mid = C(base), dark = C(base).multiplyScalar(0.5), hi = C(base).lerp(C('#e9f0a0'), 0.28);
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + rnd() * 0.6, d = (i === 0 ? 0 : 0.9) * size, r = (1.05 + rnd() * 0.55) * size * (i === 0 ? 1.2 : 0.85);
    const g = clump(r, rnd); const oy = (i === 0 ? 0.55 : rnd() * 0.5 - 0.1) * size;
    const tint = 0.9 + rnd() * 0.2, cx = Math.cos(a) * d, cz = Math.sin(a) * d;
    paint(g, (v) => { const t = Math.max(0, Math.min(1, v.y / r * 0.5 + 0.5)); const c = t < 0.5 ? dark.clone().lerp(mid, t * 2) : mid.clone().lerp(hi, (t - 0.5) * 2 * 0.8); return c.multiplyScalar(tint); });
    g.translate(cx, oy, cz); list.push(g);
  }
  return list;
}

// a conifer: stacked, drooping skirts
export function pine(h, w, rnd, base = '#3a6440') {
  const list = [], tiers = 4 + (h > 7 ? 1 : 0), mid = C(base), dark = C(base).multiplyScalar(0.42), hi = C(base).lerp(C('#a7bf7a'), 0.22);
  for (let i = 0; i < tiers; i++) {
    const k = i / tiers, r = w * (1 - k * 0.82) * (0.92 + rnd() * 0.16), th = h * 0.34, y = h * 0.2 + k * h * 0.72;
    const g = new THREE.ConeGeometry(r, th, 8, 1, true), p = g.attributes.position, a0 = rnd() * 6;
    for (let j = 0; j < p.count; j++) { const y0 = p.getY(j), e = y0 < 0 ? 1 : 0; const a = Math.atan2(p.getZ(j), p.getX(j)); const wob = 1 + Math.sin(a * 4 + a0) * 0.12 * e; p.setXYZ(j, p.getX(j) * wob, y0 - e * (0.1 + 0.08 * Math.sin(a * 4 + a0)) * th, p.getZ(j) * wob); }
    g.deleteAttribute('uv'); g.computeVertexNormals();
    const tint = 0.88 + rnd() * 0.24;
    paint(g, (v) => { const t = Math.max(0, Math.min(1, v.y / th + 0.5)); return (t < 0.4 ? dark.clone().lerp(mid, t / 0.4) : mid.clone().lerp(hi, (t - 0.4) / 0.6)).multiplyScalar(tint); });
    g.translate(0, y + th * 0.25, 0); list.push(g);
  }
  return list;
}

// a curved palm frond along +x, drooping, with a folded middle rib
export function frond(L, W, droop, base = '#5a9a3a') {
  const seg = 7, pos = [], col = [], idx = [], mid = C(base), tip = C(base).lerp(C('#d6c86a'), 0.45), rib = C(base).multiplyScalar(0.6);
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, x = L * t, y = 0.55 * L * t * 0.35 - droop * t * t * L * 0.55, w = W * Math.pow(1 - t, 0.55) * (0.35 + 0.65 * Math.min(1, t * 4 + 0.15));
    const notch = i % 2 ? 0.82 : 1;
    pos.push(x, y, 0, x, y - w * 0.32, w * notch, x, y - w * 0.32, -w * notch);
    const c = mid.clone().lerp(tip, t * 0.8); col.push(rib.r, rib.g, rib.b, c.r, c.g, c.b, c.r, c.g, c.b);
    if (i < seg) { const o = i * 3; idx.push(o, o + 1, o + 4, o, o + 4, o + 3, o, o + 5, o + 2, o, o + 3, o + 5); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  const ni = g.toNonIndexed(); ni.computeVertexNormals(); g.dispose();
  return ni;
}

// distant rolling hill
export function hill(r, h, base = '#7fa36a', seed = 1) {
  const g = new THREE.SphereGeometry(1, 22, 8, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position;
  const mid = C(base), dark = C(base).multiplyScalar(0.8), hi = C(base).lerp(C('#ffffff'), 0.18);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + (vnoise(x * 1.6 + seed * 7, y * 1.6, z * 1.6 + seed * 3) - 0.5) * 0.45;
    p.setXYZ(i, x * r * k, y * h * k, z * r * 0.8 * k);
  }
  g.deleteAttribute('uv'); g.computeVertexNormals();
  paint(g, (v) => { const t = Math.max(0, Math.min(1, v.y / h)); const n = vnoise(v.x * 0.12, seed, v.z * 0.12) * 0.25; return (t < 0.5 ? dark.clone().lerp(mid, t * 2) : mid.clone().lerp(hi, (t - 0.5) * 2)).multiplyScalar(0.88 + n); });
  return g;
}

// short grass tufts: a few opaque blades per tuft (no alpha, so no overdraw)
export function tufts(points, rnd, base = '#5f9f3f', H = 0.24) {
  const pos = [], col = [], nor = [], root = C(base).multiplyScalar(0.72), tip = C(base).lerp(C('#dfe89a'), 0.22);
  for (const [x, y, z] of points) {
    const n = 4 + Math.floor(rnd() * 3), tint = 0.8 + rnd() * 0.4;
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, d = rnd() * 0.11, h = H * (0.6 + rnd() * 0.7), w = 0.018 + rnd() * 0.014, lean = 0.05 + rnd() * 0.1;
      const cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d, px = -Math.sin(a) * w, pz = Math.cos(a) * w, tx = cx + Math.cos(a) * lean, tz = cz + Math.sin(a) * lean;
      pos.push(cx - px, y, cz - pz, cx + px, y, cz + pz, tx, y + h, tz);
      for (let k = 0; k < 3; k++) nor.push(Math.cos(a) * 0.35, 0.93, Math.sin(a) * 0.35);
      const r0 = root.clone().multiplyScalar(tint), t0 = tip.clone().multiplyScalar(tint);
      col.push(r0.r, r0.g, r0.b, r0.r, r0.g, r0.b, t0.r, t0.g, t0.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// merge geometries that only have position / normal / color
export function mergeSimple(list) {
  const src = list.map(g => g.index ? g.toNonIndexed() : g);
  let n = 0; for (const g of src) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3).fill(1);
  let o = 0;
  for (const g of src) {
    pos.set(g.attributes.position.array, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.color) col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); m.setAttribute('color', new THREE.BufferAttribute(col, 3));
  m.computeBoundingSphere();
  return m;
}
