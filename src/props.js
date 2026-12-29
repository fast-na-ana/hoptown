// Things that stand in or move through the world, in the same painted-box style as the characters:
// flags, the charge, throwables, barrels, boards, doors, generator parts, the helicopter.
// Each prop is one merged mesh. Its light comes from the map's probe where it stands, and parts marked
// 'tint' follow prop.tint(), which is how lamps change colour and doors redden with damage.
import * as THREE from 'three';
import { mergeByMaterial } from './merge.js';
import { pixMat, rgb } from './gfx.js';
import { boxGeo, tubeGeo, paintGeo, propMat, litBy, newLight, probeAt, CLOTH, PLATE, GLOW, VISOR, METAL, WOOD, PLAIN, TINTED } from './pixbox.js';
import { throwGeo } from './guns.js';

const T = 'tint';
let _glass = null;
const glassMat = () => _glass || (_glass = pixMat({ detail: true, vcol: true, live: true, opacity: 0.34, noDepth: true }));

// make(fill, opts): fill gets B(w, h, d, colour, kind, x, y, z, rx, ry, rz) and C(radius, height, ...) for upright drums
export function make(fill, { tpm = 24, tint = '#ffffff', cast = true, glass = false } = {}) {
  const root = new THREE.Group(), L = newLight(), mat = glass ? glassMat() : propMat(); L.tint.copy(rgb(tint));
  const put = (g, x, y, z, rx, ry, rz) => { const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = cast; root.add(m); };
  const col = (c) => (c === T ? '#ffffff' : c), kind = (c, k) => (c === T ? k + TINTED : k);
  fill((w, h, d, c, k = PLATE, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => put(boxGeo(w, h, d, col(c), kind(c, k), tpm), x, y, z, rx, ry, rz),
    (r, h, c, k = PLATE, x = 0, y = 0, z = 0, r2 = r, seg = 8) => put(tubeGeo(r, h, col(c), kind(c, k), tpm, seg, r2), x, y, z, -Math.PI / 2, 0, 0));
  mergeByMaterial(root);
  root.traverse(o => { if (o.isMesh) litBy(o, L); });
  root.L = L;
  root.tint = (hex) => { if (root._t !== hex) { root._t = hex; L.tint.copy(rgb(hex)); } };
  root.relight = (k = 1, x = root.position.x, y = root.position.y + 0.5, z = root.position.z) => probeAt(L, x, y, z, k);
  root.free = () => root.traverse(o => { if (o.isMesh && !o.geometry.userData.shared) o.geometry.dispose(); });
  return root;
}

// ------------------------------------------------------------------ capture the flag
// pole with a cloth that really waves: one segmented box, bent every frame
export function flagProp(color) {
  const g = make((B) => {
    B(0.07, 2.5, 0.07, '#d9dfeb', METAL, 0, 1.25, 0); B(0.13, 0.12, 0.13, '#ffc83d', METAL, 0, 2.52, 0); B(0.16, 0.1, 0.16, '#5a6377', METAL, 0, 0.05, 0); B(0.1, 0.05, 0.1, '#8b95a8', METAL, 0, 1.72, 0);
  });
  const W = 1.15, H = 0.74, N = 8, geo = paintGeo(new THREE.BoxGeometry(0.045, H, W, 1, 1, N), '#ffffff', CLOTH + TINTED, 16, [W, H]);
  const cloth = litBy(new THREE.Mesh(geo, propMat()), g.L); cloth.position.set(0, 2.08, W / 2 + 0.04); cloth.castShadow = true; cloth.frustumCulled = false; g.add(cloth);
  g.tint(color);
  const P = geo.attributes.position, C = geo.attributes.color, base = P.array.slice();
  g.wave = (t, k = 1) => {
    for (let i = 0; i < P.count; i++) {
      const z = base[i * 3 + 2], u = (z + W / 2) / W, a = t * 6.5 - u * 5.2, amp = 0.15 * u * k;
      P.array[i * 3] = base[i * 3] + Math.sin(a) * amp; P.array[i * 3 + 1] = base[i * 3 + 1] - u * u * 0.07 + Math.sin(a * 0.7 + 1) * 0.02 * u; P.array[i * 3 + 2] = z - Math.abs(Math.sin(a)) * 0.05 * u;
      const s = 1 + Math.cos(a) * 0.17 * Math.min(1, u * 2) * (base[i * 3] > 0 ? 1 : -1); C.array[i * 3] = C.array[i * 3 + 1] = C.array[i * 3 + 2] = s;
    }
    P.needsUpdate = true; C.needsUpdate = true;
  };
  g.cloth = cloth;
  return g;
}

// ground marker: a dashed pixel ring (flag stands, landing zone)
export function ringProp(r, color, w = 0.14, h = 0.03) {
  const n = Math.max(8, Math.round(r * 2 * Math.PI / 0.62)), len = r * 2 * Math.PI / n * 0.62;
  const g = make((B) => { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; B(len, h, w, T, GLOW, Math.sin(a) * r, h / 2, Math.cos(a) * r, 0, a, 0); } }, { tpm: 16, cast: false });
  g.tint(color); return g;
}

// ------------------------------------------------------------------ plant & defuse
export function chargeProp() {
  return make((B) => {
    B(0.48, 0.2, 0.34, '#3f4757', PLATE, 0, 0.11, 0); B(0.5, 0.055, 0.36, '#ffd23e', PLATE, 0, 0.11, 0); B(0.5, 0.03, 0.36, '#2b303c', PLAIN, 0, 0.015, 0);
    B(0.22, 0.03, 0.16, '#1d2330', PLATE, -0.08, 0.222, 0.02); B(0.17, 0.012, 0.1, T, GLOW, -0.08, 0.24, 0.02);
    for (let i = 0; i < 3; i++) B(0.035, 0.03, 0.035, '#8b95a8', PLATE, 0.1 + i * 0.05, 0.222, 0.08);
    B(0.05, 0.05, 0.05, T, GLOW, 0.17, 0.235, -0.07);
    for (const z of [-0.09, 0.0]) B(0.02, 0.02, 0.05, '#e0442f', PLAIN, 0.07, 0.222, z);
    B(0.2, 0.035, 0.035, '#8b95a8', METAL, 0, 0.27, -0.15); for (const x of [-0.1, 0.1]) B(0.035, 0.07, 0.035, '#8b95a8', METAL, x, 0.24, -0.15);
  }, { tpm: 40, tint: '#ff3b30' });
}
// painted ground markings of a site: outline, corner brackets, a big pixel letter
const FONT = { A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'], B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'], C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'] };
export function siteProp(s, color = '#ffd23e') {
  const y = (s.floor ?? 0.04) + 0.012, w = s.max[0] - s.min[0], d = s.max[2] - s.min[2], cx = (s.min[0] + s.max[0]) / 2, cz = (s.min[2] + s.max[2]) / 2, F = FONT[s.id] || FONT.A, P = 0.27;
  const g = make((B) => {
    for (const e of [-1, 1]) {   // dashed outline
      for (let i = 0, n = Math.round(w / 0.8); i < n; i++) B(0.4, 0.02, 0.08, T, GLOW, s.min[0] + (i + 0.5) * w / n, y, cz + e * d / 2);
      for (let i = 0, n = Math.round(d / 0.8); i < n; i++) B(0.08, 0.02, 0.4, T, GLOW, cx + e * w / 2, y, s.min[2] + (i + 0.5) * d / n);
      for (const f of [-1, 1]) { B(1.3, 0.03, 0.16, T, GLOW, cx + e * (w / 2 - 0.65), y, cz + f * (d / 2 - 0.08)); B(0.16, 0.03, 1.3, T, GLOW, cx + e * (w / 2 - 0.08), y, cz + f * (d / 2 - 0.65)); }
    }
    const my = s.mark[1] + 0.02;
    for (const e of [-1, 1]) { B(9 * P, 0.02, 0.1, T, GLOW, s.mark[0], my, s.mark[2] + e * 5.2 * P); B(0.1, 0.02, 10.4 * P, T, GLOW, s.mark[0] + e * 4.5 * P, my, s.mark[2]); }
    F.forEach((row, j) => { for (let i = 0; i < 5; i++) if (row[i] === '#') B(P * 1.001, 0.02, P * 1.001, T, GLOW, s.mark[0] + (i - 2) * P, my, s.mark[2] + (j - 3) * P); });
  }, { tpm: 8, cast: false });
  g.tint(color); return g;
}

// ------------------------------------------------------------------ throwables in flight
const spare = { nade: [], smoke: [], flash: [], blink: [] };
export function throwProp(kind, color) {
  const k = kind in spare ? kind : 'nade', m = spare[k].pop() || (() => { const L = newLight(), x = litBy(new THREE.Mesh(throwGeo(k), propMat()), L); x.L = L; x.castShadow = true; return x; })();
  m.L.tint.copy(rgb(color || '#7ff8ff')); m.L.flash.set(0, 0, 0); m.rotation.set(0, 0, 0); m.visible = true;
  m.free = () => { if (spare[k].length < 8) spare[k].push(m); };
  return m;
}

// ------------------------------------------------------------------ breakables and doors
export function barrelProp(r, h) {
  return make((B, C) => {
    C(r, h, '#e5432f', PLATE); for (const y of [-0.32, 0.0, 0.32]) C(r + 0.02, 0.045, '#b52d20', METAL, 0, y * h, 0);
    C(r + 0.012, 0.17, '#ffd23e', PLATE, 0, h * 0.16, 0); C(r + 0.015, 0.05, '#22252e', PLAIN, 0, h * 0.16, 0); C(r - 0.03, 0.03, '#8d2a22', METAL, 0, h / 2 + 0.008, 0); B(0.09, 0.05, 0.09, '#d9dfeb', METAL, r * 0.45, h / 2 + 0.03, 0);
  }, { tpm: 20 });
}
export function boardProp(size) {
  const thinX = size[0] < size[2], span = thinX ? size[2] : size[0], H = size[1], B2 = (B, along, h, t, c, a, y, n, rot) => (thinX ? B(t, h, along, c, WOOD, n, y, a, rot, 0, 0) : B(along, h, t, c, WOOD, a, y, n, 0, 0, rot));
  return make((B) => {
    const n = Math.max(2, Math.round(span / 0.32)), w = span / n, t = Math.min(size[0], size[2]);
    for (let i = 0; i < n; i++) B2(B, w * 0.96, H, t, ['#7a5233', '#86592f', '#6f4a2e'][i % 3], -span / 2 + (i + 0.5) * w, 0, 0, 0);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
      const y = (i - 1) * H * 0.3, a = ((i - 1) * 0.12 + 0.05) * (thinX ? 1 : 1); B2(B, span * 1.06, 0.2, 0.05, ['#c08a50', '#b27e48', '#cc965a'][i], 0, y, s * (t / 2 + 0.025), a);
      for (const e of [-1, 1]) (thinX ? B(0.02, 0.05, 0.05, '#e3e8f0', METAL, s * (t / 2 + 0.06), y, e * span * 0.42) : B(0.05, 0.05, 0.02, '#e3e8f0', METAL, e * span * 0.42, y, s * (t / 2 + 0.06)));
    }
  }, { tpm: 16 });
}
export function panelProp(size) {   // thin wall sheet with a taped seam and a crack: clearly breakable
  const thinX = size[0] < size[2], span = thinX ? size[2] : size[0], H = size[1], t = Math.min(size[0], size[2]);
  return make((B) => {
    const Q = (a, h, d, c, k, x, y, n, r = 0) => (thinX ? B(d, h, a, c, k, n, y, x, -r, 0, 0) : B(a, h, d, c, k, x, y, n, 0, 0, r));
    Q(span, H, t, '#c9cedb', PLATE, 0, 0, 0);
    for (const s of [-1, 1]) {
      const n = s * (t / 2 + 0.006); Q(0.1, H, 0.012, '#b3bacb', PLAIN, 0, 0, n); Q(span, 0.12, 0.014, '#8f98ad', PLATE, 0, -H / 2 + 0.06, n); Q(span, 0.12, 0.014, '#8f98ad', PLATE, 0, H / 2 - 0.06, n);
const W = Math.min(span, 1.8), K = Math.min(H, 2.2), P = [[-0.34, 0.36], [-0.1, 0.2], [-0.2, 0.04], [0.1, -0.06], [0.02, -0.24], [0.26, -0.4]].map(([x, y]) => [x * W, y * K]);
      for (let i = 0; i + 1 < P.length; i++) { const [x0, y0] = P[i], [x1, y1] = P[i + 1]; Q(Math.hypot(x1 - x0, y1 - y0) + 0.05, 0.055, 0.016, '#69728b', PLAIN, (x0 + x1) / 2, (y0 + y1) / 2, n, Math.atan2(y1 - y0, x1 - x0)); }
      Q(0.24, 0.045, 0.016, '#69728b', PLAIN, P[2][0] - 0.12, P[2][1] - 0.05, n, 0.5); Q(0.24, 0.045, 0.016, '#69728b', PLAIN, P[3][0] + 0.13, P[3][1] + 0.05, n, 0.6);
    }
  }, { tpm: 16 });
}
export function glassProp(size) {
  const g = new THREE.Group(), pane = make((B) => B(size[0], size[1], size[2], '#cfeeff', VISOR), { tpm: 16, glass: true, cast: false }), t = 0.05, thinX = size[0] < size[2];
  const frame = make((B) => { const span = thinX ? size[2] : size[0], d = Math.min(size[0], size[2]) + 0.03; for (const s of [-1, 1]) { (thinX ? B(d, t, span, '#5a6478', METAL, 0, s * (size[1] - t) / 2, 0) : B(span, t, d, '#5a6478', METAL, 0, s * (size[1] - t) / 2, 0)); (thinX ? B(d, size[1], t, '#5a6478', METAL, 0, 0, s * (span - t) / 2) : B(t, size[1], d, '#5a6478', METAL, s * (span - t) / 2, 0, 0)); } }, { tpm: 16 });
  g.add(pane, frame); g.L = frame.L; g.relight = (k, x, y, z) => { pane.relight(k, x, y, z); frame.relight(k, x, y, z); }; g.free = () => { pane.free(); frame.free(); }; return g;
}
export function doorProp(size) {
  const thinX = size[0] < size[2], span = thinX ? size[2] : size[0], H = size[1], t = Math.min(size[0], size[2]);
  return make((B) => {
    const Q = (a, h, d, c, k, x, y, n) => (thinX ? B(d, h, a, c, k, n, y, x) : B(a, h, d, c, k, x, y, n));
    Q(span, H, t, T, PLATE, 0, 0, 0);
    for (const s of [-1, 1]) {
      const n = s * (t / 2 + 0.012);
      for (let i = 0; i < 3; i++) Q(span * 0.96, 0.09, 0.03, '#8d99b0', METAL, 0, H * (0.4 - i * 0.24), n);
      const m = Math.max(4, Math.round(span / 0.3)), w = span / m; for (let i = 0; i < m; i++) Q(w, 0.24, 0.026, i % 2 ? '#2a2d37' : '#ffd23e', PLAIN, -span / 2 + (i + 0.5) * w, -H / 2 + 0.4, n);
    }
  }, { tpm: 16, tint: '#748098' });
}
export function switchProp() {
  return make((B) => { B(0.28, 0.42, 0.28, '#4a5367', PLATE); B(0.3, 0.05, 0.3, '#2c3240', PLAIN, 0, -0.19, 0); B(0.31, 0.1, 0.31, T, GLOW, 0, 0.13, 0); for (const s of [-1, 1]) { B(0.12, 0.12, 0.31, '#e0442f', PLATE, 0, -0.05, 0); B(0.31, 0.12, 0.12, '#e0442f', PLATE, 0, -0.05, 0); if (s > 0) break; } }, { tpm: 24, tint: '#3ee07a' });
}

// ------------------------------------------------------------------ infection: generator parts, lamp, helicopter
export function partProp() {
  return make((B, C) => {
    B(0.56, 0.36, 0.4, '#ffc93a', PLATE); B(0.58, 0.07, 0.42, '#2d3340', PLAIN, 0, -0.1, 0); C(0.11, 0.14, '#8d99b0', METAL, -0.14, 0.24, 0); C(0.13, 0.04, '#5a6478', METAL, -0.14, 0.31, 0);
    B(0.16, 0.1, 0.24, '#5a6478', METAL, 0.14, 0.22, 0); B(0.12, 0.08, 0.02, '#ff5a3c', GLOW, 0.14, 0.05, 0.205); B(0.12, 0.08, 0.02, '#ff5a3c', GLOW, 0.14, 0.05, -0.205); B(0.3, 0.04, 0.04, '#d9dfeb', METAL, 0, 0.36, 0.1);
  }, { tpm: 28 });
}
export function lampProp(size = 0.46) {
  return make((B) => { B(size, size * 0.7, size, T, GLOW); B(size * 1.15, size * 0.16, size * 1.15, '#3a4253', PLATE, 0, size * 0.42, 0); B(size * 1.15, size * 0.16, size * 1.15, '#3a4253', PLATE, 0, -size * 0.42, 0); for (const x of [-1, 1]) for (const z of [-1, 1]) B(0.04, size * 0.8, 0.04, '#3a4253', PLAIN, x * size * 0.52, 0, z * size * 0.52); }, { tpm: 16, tint: '#ff3b30', cast: false });
}
export function heliProp() {
  const G = '#7f9660', G2 = '#6a8050', G3 = '#91a86f', K = '#363d4b', M = '#8d99b0';
  const h = make((B) => {
    B(2.6, 1.5, 4.6, G, PLATE, 0, 1.35, -0.2); B(2.3, 0.6, 4.2, G3, PLATE, 0, 2.35, 0); B(2.64, 0.3, 4.64, G2, PLATE, 0, 0.85, -0.2);     // cabin
    B(2.3, 1.0, 1.0, G, PLATE, 0, 1.15, -2.9); B(1.9, 0.5, 0.6, G2, PLATE, 0, 0.95, -3.5);                                                  // nose
    B(2.0, 0.9, 0.9, '#9fdcff', VISOR, 0, 2.05, -2.6, 0.35); B(0.1, 0.95, 1.0, K, PLATE, 0, 2.06, -2.62, 0.35); for (const s of [-1, 1]) B(0.1, 0.95, 1.0, K, PLATE, s * 1.02, 2.06, -2.62, 0.35);
    for (const s of [-1, 1]) {
      B(0.06, 1.35, 1.7, '#1c2130', PLAIN, s * 1.3, 1.45, 0.2); B(0.1, 0.1, 1.9, K, METAL, s * 1.32, 2.15, 0.2); B(0.1, 0.1, 1.9, K, METAL, s * 1.32, 0.76, 0.2); B(0.06, 0.6, 0.6, '#9fdcff', VISOR, s * 1.31, 1.75, -1.5);   // doors, windows
      B(0.04, 0.5, 0.5, '#f3f6fb', PLAIN, s * 1.31, 1.45, 1.55); B(0.05, 0.36, 0.14, '#e5432f', PLAIN, s * 1.312, 1.45, 1.55); B(0.05, 0.14, 0.36, '#e5432f', PLAIN, s * 1.312, 1.45, 1.55);                    // rescue cross
      B(0.18, 0.18, 6.2, K, METAL, s * 1.0, 0.12, -0.2); B(0.18, 0.18, 0.5, K, METAL, s * 1.0, 0.24, -3.4, 0.5); for (const z of [-1.9, 1.5]) B(0.12, 0.6, 0.12, K, METAL, s * 0.98, 0.45, z, 0, 0, -s * 0.15);     // skids
      B(0.5, 0.5, 1.8, G2, PLATE, s * 0.75, 2.75, 0.5); B(0.4, 0.4, 0.2, K, METAL, s * 0.75, 2.75, 1.45); B(0.1, 0.12, 0.12, s > 0 ? '#3ee07a' : '#ff4a3a', GLOW, s * 1.35, 1.0, -2.2);                         // engines, side lights
    }
    B(0.9, 0.5, 1.6, G, PLATE, 0, 2.85, 0.1); B(0.35, 0.55, 0.35, K, METAL, 0, 3.15, 0);
    B(0.9, 0.9, 2.2, G, PLATE, 0, 2.05, 3.1); B(0.65, 0.65, 2.4, G2, PLATE, 0, 2.2, 5.2); B(0.5, 0.5, 1.9, G, PLATE, 0, 2.3, 7.2);                                                                                  // tail boom
    B(0.2, 1.6, 0.9, G, PLATE, 0, 3.1, 8.0, -0.25); B(0.22, 0.35, 0.92, '#ffd23e', PLATE, 0, 3.75, 8.18, -0.25); B(2.2, 0.12, 0.6, G2, PLATE, 0, 2.35, 7.2);
  }, { tpm: 8 });
  const rotor = make((B) => { for (let i = 0; i < 2; i++) { const a = i * Math.PI / 2; B(11.6, 0.06, 0.42, K, METAL, 0, 0, 0, 0, a, 0); for (const s of [-1, 1]) B(0.7, 0.065, 0.43, '#ffd23e', PLAIN, Math.cos(a) * s * 5.5, 0, -Math.sin(a) * s * 5.5, 0, a, 0); } B(0.6, 0.18, 0.6, M, METAL); }, { tpm: 6 }); rotor.position.set(0, 3.45, 0);
  const tail = make((B) => { for (let i = 0; i < 2; i++) B(0.06, 2.0, 0.22, K, METAL, 0, 0, 0, i * Math.PI / 2); B(0.14, 0.24, 0.24, M, METAL); }, { tpm: 10 }); tail.position.set(0.22, 3.2, 8.15);
  const lamp = make((B) => B(0.28, 0.2, 0.28, '#ff4a3a', GLOW), { cast: false }); lamp.position.set(0, 0.55, 0.4);
  h.add(rotor, tail, lamp); h.userData = { rotor, tail, lamp };
  const own = h.relight; h.relight = (k = 0.2) => { own(k, h.position.x, h.position.y + 2, h.position.z); for (const c of [rotor, tail, lamp]) c.L.probe.copy(h.L.probe); };
  return h;
}
