// Shared map-building kit: box geometry with world-space UVs, point-symmetric placement,
// walls with openings, props, nav graph builder, AFK box and final mesh assembly.
import * as THREE from 'three';
import { getTexture } from './textures.js';
import { pixMat, TPM, BUILD } from './gfx.js';
import { mulberry, treeBlocks, palmBlocks, hillBlocks, domeBlocks, spriteField } from './foliage.js';
import { OccGrid, lightPoint, skyAt, lampsAt, vnoise } from './bake.js';

// Depth layer per material: coplanar faces of different materials never z-fight.
const RANK = {
  grass: 0, sand: 0, asphalt: 1, tile: 1, concrete: 2, wood: 2, roof: 2, interior: 3, fence: 3, hedge: 3, trunk: 3, metal: 3,
  truckRed: 3, carBlue: 3, carYellow: 3, crate: 3, sidingA: 4, sidingB: 4, brick: 4, sandstone: 4, sandstoneDark: 4,
  plaster: 4, ochre: 4, terracotta: 4, picket: 5, dark: 5, white: 5, blueTrim: 5, canvasRed: 6, canvasBlue: 6,
  trim: 6, orange: 6, lamp: 6, pad: 6, flowers: 6, glass: 7, afkglass: 7, water: 2,
  snow: 0, farSnow: 0, hillSnow: 0, snowpath: 1, snowcap: 6,
  slab: 0, shellconc: 2, corrugated: 3, roofsheet: 2, truss: 4, skylight: 5, plywood: 3, drywall: 3, sandbag: 3, pallet: 3,
  contA: 3, contB: 3, hazard: 6, saltcrust: 1, mudflat: 1, whitewash: 4, tarwood: 4, rust: 4, bdoor: 5, bpanel: 5, bglass: 7, buoy: 6, net: 6, paintA: 6, paintB: 6, targetRed: 6, barrel: 3,
  shutterA: 6, shutterB: 6, sandbox: 2, soil: 2, veg: 4, cream: 4, steel: 5, farGrass: 0, farHouse: 4, farRoof: 5, cloth: 6, rope: 6, stripeA: 6, stripeB: 6,
  stone: 4, darkwood: 3, tomb: 4, gravel: 1, dirt: 1, chain: 7, duskGrass: 0, moss: 5, rustred: 4, tankWhite: 4, lampWarm: 6, paintWhite: 6,
  leaf: 3, pine: 3, palm: 3, nut: 3, hill: 0, hillSand: 0, hillDusk: 0, dome: 4,
};

const GROUND = new Set(['grass', 'duskGrass', 'sand', 'asphalt', 'tile', 'slab', 'farGrass', 'gravel', 'dirt', 'mudflat', 'saltcrust', 'sandbox', 'soil', 'concrete', 'snow', 'snowpath', 'farSnow']);
// name -> pixel tile + tint. k = texel scale (1 = 16 per metre), fit = metres per whole tile (crates),
// macro = large-scale brightness patches on ground, emis = how much it glows, cut = see-through mesh
const M = (tex, color = '#ffffff', o = {}) => ({ tex, color, ...o });
const MAT_DEFS = {
  grass: M('grass', '#ffffff', { macro: 0.16 }), asphalt: M('asphalt', '#ffffff', { macro: 0.1 }), concrete: M('concrete', '#ffffff', { macro: 0.06 }),
  sidingA: M('sidingA'), sidingB: M('sidingB'), brick: M('brick'), wood: M('wood'), fence: M('fence'), roof: M('roof'),
  interior: M('interior'), hedge: M('hedge'), metal: M('panelN', '#b7c3d3'), crate: M('crate', '#ffffff', { fit: 1.2 }), picket: M('picketN', '#fffaf0'),
  trim: M('flatN', '#f8f0df'), white: M('flatN', '#ffffff'), dark: M('flatN', '#424856'),
  sofa: M('clothN', '#4d8fe8'), sofaDark: M('clothN', '#376cb8'), cushion: M('clothN', '#ffcb4a'), blanket: M('clothN', '#ef6a4d'), plank: M('woodN', '#cf9a5f'),
  chrome: M('flatN', '#cdd6e4'), tyre: M('flatN', '#353a47'), window: M('glassN', '#86c4ee'), tail: M('flatN', '#ff4a3c', { emis: 0.75 }),
  truckRed: M('flatN', '#e4493c'), carBlue: M('flatN', '#3f80e6'), carYellow: M('flatN', '#ffcb38'),
  glass: M('glassN', '#9fdcff', { opacity: 0.95 }), afkglass: M('glassN', '#dff4ff', { opacity: 0.35 }),
  pad: M('flatN', '#45f0ff', { emis: 0.9 }), trunk: M('barkN', '#a5744c'),
  lamp: M('flatN', '#fff2bd', { emis: 1 }), orange: M('flatN', '#ff8b38'), flowers: M('flowers'),
  water: M(null, '#3aa0d6', { water: true }), blueTrim: M('flatN', '#3d82cb'),
  shutterA: M('woodN', '#3f82bb'), shutterB: M('woodN', '#c0563f'), soil: M('dirt', '#d9b896'), veg: M('hedge', '#d6ffb8'),
  cream: M('flatN', '#fbedca'), sandbox: M('sand'),
  slab: M('slab', '#ffffff', { macro: 0.08 }), shellconc: M('concN', '#c4c4c6'), corrugated: M('ridgeN', '#b4c1cf'),
  roofsheet: M('ridgeN', '#7d899b'), truss: M('flatN', '#525b6d'), skylight: M('flatN', '#ecf7ff', { emis: 1 }),
  plywood: M('plywood'), drywall: M('interior', '#fffaf0'), sandbag: M('burlapN', '#eed7a4'), pallet: M('woodN', '#dcb47a'),
  contA: M('ridgeN', '#ee6a4a'), contB: M('ridgeN', '#3c98c2'), hazard: M('hazard'), paintA: M('flatN', '#ff7f3c'), paintB: M('flatN', '#3cbcf7'),
  targetRed: M('flatN', '#e53a2e'), barrel: M('ridgeN', '#5fae76'), steel: M('panelN', '#a4b1c3'), farGrass: M('grass', '#f2f8e8', { k: 0.25 }), farHouse: M('flatN', '#eadfcb'),
  farRoof: M('roof', '#e7cfc4'), cloth: M('clothN'), rope: M('flatN', '#d9c29f'), stripeA: M('flatN', '#ff7f3c'), stripeB: M('flatN', '#3cbcf7'),
  // salt works
  saltcrust: M('salt', '#ffffff', { macro: 0.07 }), mudflat: M('mud', '#ffffff', { macro: 0.12 }), whitewash: M('plasterN', '#f0ebe0'),
  tarwood: M('woodN', '#8d8a90'), rust: M('rust'), buoy: M('flatN', '#ff6d2e'), net: M('net', '#ffffff', { cut: true }),
  bdoor: M('panelN', '#7f8d9f'), bpanel: M('panelN', '#d3dae2'), bglass: M('glassN', '#dff4ff', { opacity: 0.8 }),
  // hollow pines
  stone: M('stone', '#ffffff', { macro: 0.05 }), darkwood: M('woodN', '#a3764f'), tomb: M('tomb'),
  gravel: M('gravel', '#ffffff', { macro: 0.12 }), dirt: M('dirt', '#ffffff', { macro: 0.14 }), chain: M('chain', '#ffffff', { cut: true, k: 2 }),
  duskGrass: M('duskGrass', '#ffffff', { macro: 0.2 }), moss: M('grass', '#a9c29a', { macro: 0.1 }), rustred: M('rust', '#ff9d86'), tankWhite: M('panelN', '#eef1ee'),
  lampWarm: M('flatN', '#ffd38e', { emis: 1 }), paintWhite: M('flatN', '#f6f4ec'),
  // frostline
  snow: M('snow', '#ffffff', { macro: 0.07 }), snowpath: M('snow', '#cfd9e6', { macro: 0.1 }), snowcap: M('snow', '#ffffff'), farSnow: M('snow', '#f4f8fd', { k: 0.25 }), hillSnow: M('snow', '#e6eef8', { k: 0.125, far: true }),
  // desert
  sand: M('sand', '#ffffff', { macro: 0.12 }), sandstone: M('sandstone'), sandstoneDark: M('sandstoneDark'),
  plaster: M('plasterN', '#fdebcb'), ochre: M('plasterN', '#f2b25a'), terracotta: M('plasterN', '#dd7a50'),
  tile: M('tile', '#ffffff', { macro: 0.06 }), canvasRed: M('canvasRed'), canvasBlue: M('canvasBlue'),
  // scenery
  leaf: M('leaf', '#ffffff', { wind: 0.045 }), pine: M('pine', '#ffffff', { wind: 0.05 }), palm: M('palm', '#ffffff', { wind: 0.07 }), nut: M('flatN', '#7b5436'),
  farDusk: M('duskGrass', '#f2f0f4', { k: 0.25 }), hill: M('grass', '#dfeccb', { k: 0.125, far: true }), hillSand: M('sand', '#f3d9b0', { k: 0.125, far: true }), hillDusk: M('duskGrass', '#d8cfe0', { k: 0.125, far: true }), dome: M('plasterN', '#fff1d8'),
};

// representative colour of each surface, for impact debris
const TILE_COL = {
  snow: '#eef4fb',
  grass: '#69ba4c', duskGrass: '#69824f', dirt: '#8b6645', asphalt: '#6d7380', concrete: '#c9c6bd', slab: '#bfc1c4', gravel: '#9c948a', sand: '#ebd096', salt: '#ffffff', mud: '#958a77', tile: '#d6b988',
  sidingA: '#5cbdb2', sidingB: '#f3b95c', brick: '#c25f45', interior: '#eee2cb', sandstone: '#e2bf83', sandstoneDark: '#bd9560', stone: '#a7a5a8', wood: '#c08a52', fence: '#cf9d63', plywood: '#e0bb84', crate: '#d09a5a',
  roof: '#6b7694', rust: '#c56f3a', hedge: '#57aa4b', leaf: '#63b94f', pine: '#3e7a52', palm: '#57a843', flowers: '#ff7fa8', canvasRed: '#df5145', canvasBlue: '#3f86d9', hazard: '#ffd02e', chain: '#c3ccd6', net: '#4f7a68', tomb: '#a8a7ad',
};
export function debrisColor(mat) { const d = MAT_DEFS[mat]; return d ? TILE_COL[d.tex] || d.color : '#a9a9a9'; }
const SOFT = new Set(['grass', 'sand', 'hedge', 'soil', 'veg', 'farGrass', 'sandbox', 'flowers', 'cloth', 'canvasRed', 'canvasBlue', 'leaf', 'pine', 'palm', 'duskGrass', 'dirt', 'moss', 'mudflat', 'snow', 'snowpath', 'snowcap']);
export function isSoft(mat) { return SOFT.has(mat); }
// what each surface sounds like underfoot (anything not listed is stone)
const SURF = {};
for (const [k, list] of Object.entries({
  grass: 'grass duskGrass farGrass moss hedge soil veg flowers leaf pine palm', sand: 'sand dirt gravel sandbox mudflat saltcrust sandbag snow snowpath snowcap',
  wood: 'wood crate plywood pallet tarwood darkwood fence trunk picket shutterA shutterB',
  metal: 'metal steel corrugated roofsheet truss contA contB barrel rust rustred tankWhite bdoor bpanel truckRed carBlue carYellow dark blueTrim hazard buoy pad',
})) for (const m of list.split(' ')) SURF[m] = k;
export function surfaceOf(mat) { return SURF[mat] || 'stone'; }

// ---------- geometry accumulation with world-space UVs ----------
// Faces are only collected here; finalize() splits them into ~1 m cells, drops the parts hidden
// inside other geometry and bakes lighting into every vertex (see bake.js).
class GeoBucket {
  constructor(def = {}) { this.faces = []; this.boxes = []; this.oboxes = []; this.fit = def.fit; this.px = def.fit ? getTexture(def.tex).userData.size.x : 0; this.s = TPM * (def.k || 1); this.mt = def; }
  // UVs are world positions measured in texels, so neighbouring surfaces share one pixel grid
  addBox(min, max) {
    const [x0, y0, z0] = min, [x1, y1, z1] = max;
    const s = this.s;
    this.boxes.push([min, max]);
    // 'fit' materials (crates) show the whole pattern on every face instead of world-space tiling
    const fitUV = (p) => { const w = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]), h = Math.hypot(p[3][0] - p[0][0], p[3][1] - p[0][1], p[3][2] - p[0][2]); const a = this.px * Math.max(1, Math.round(w / this.fit)), b = this.px * Math.max(1, Math.round(h / this.fit)); return [[0, 0], [a, 0], [a, b], [0, b]]; };
    const face = (p, n, uvs) => this.faces.push({ p, n, uv: this.fit ? fitUV(p) : uvs.map(u => [u[0] * s, u[1] * s]), o: false });
    face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], [[-z1, y0], [-z0, y0], [-z0, y1], [-z1, y1]]);
    face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], [[z0, y0], [z1, y0], [z1, y1], [z0, y1]]);
    face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [[x0, -z1], [x1, -z1], [x1, -z0], [x0, -z0]]);
    face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
    face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
    face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], [[-x1, y0], [-x0, y0], [-x0, y1], [-x1, y1]]);
  }
  // box rotated about Y by `yaw` (world = c + R·local), UVs in the box's own frame
  addOBox(c, h, yaw) {
    const s = this.s, cs = Math.cos(yaw), sn = Math.sin(yaw);
    this.oboxes.push([c, h, yaw]);
    const W = (lx, ly, lz) => [c[0] + lx * cs - lz * sn, c[1] + ly, c[2] + lx * sn + lz * cs];
    const N = (lx, lz) => [lx * cs - lz * sn, 0, lx * sn + lz * cs];
    const [hx, hy, hz] = h;
    const face = (corners, n) => this.faces.push({ p: corners.map(([lx, ly, lz]) => W(lx, ly, lz)), n, uv: corners.map(([, , , u, v]) => [u * s, v * s]), o: true });
    face([[hx, -hy, hz, -hz, -hy], [hx, -hy, -hz, hz, -hy], [hx, hy, -hz, hz, hy], [hx, hy, hz, -hz, hy]], N(1, 0));
    face([[-hx, -hy, -hz, -hz, -hy], [-hx, -hy, hz, hz, -hy], [-hx, hy, hz, hz, hy], [-hx, hy, -hz, -hz, hy]], N(-1, 0));
    face([[-hx, hy, hz, -hx, -hz], [hx, hy, hz, hx, -hz], [hx, hy, -hz, hx, hz], [-hx, hy, -hz, -hx, hz]], [0, 1, 0]);
    face([[-hx, -hy, -hz, -hx, -hz], [hx, -hy, -hz, hx, -hz], [hx, -hy, hz, hx, hz], [-hx, -hy, hz, -hx, hz]], [0, -1, 0]);
    face([[-hx, -hy, hz, -hx, -hy], [hx, -hy, hz, hx, -hy], [hx, hy, hz, hx, hy], [-hx, hy, hz, -hx, hy]], N(0, 1));
    face([[hx, -hy, -hz, -hx, -hy], [-hx, -hy, -hz, hx, -hy], [-hx, hy, -hz, hx, hy], [hx, hy, -hz, -hx, hy]], N(0, -1));
  }
}

// Split, cull and light one bucket's faces -> typed arrays for a BufferGeometry
function buildFaces(faces, env, cell) {
  const pos = [], nor = [], uv = [], bk = [], idx = [];
  const { hide, occAll, occBox, occSky, lamps, far, macro } = env;
  const L = (a, b, t) => a + (b - a) * t;
  for (const f of faces) {
    const [p0, p1, p2, p3] = f.p;
    const lu = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]), lv = Math.hypot(p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]);
    const isFar = far(f.p);
    const nu = isFar || lu < 0.7 ? 1 : Math.min(48, Math.ceil(lu / cell)), nv = isFar || lv < 0.7 ? 1 : Math.min(48, Math.ceil(lv / cell));
    const at = (s, t) => [0, 1, 2].map(k => L(L(p0[k], p1[k], s), L(p3[k], p2[k], s), t));
    const uvAt = (s, t) => [0, 1].map(k => L(L(f.uv[0][k], f.uv[1][k], s), L(f.uv[3][k], f.uv[2][k], s), t));
    // hidden cells: every sample just outside the face is buried in other solid geometry
    const n = f.n, live = new Uint8Array(nu * nv);
    let any = false;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      let hid = !isFar;
      if (hid) for (const [a, b] of [[0.5, 0.5], [0.04, 0.04], [0.96, 0.04], [0.04, 0.96], [0.96, 0.96]]) {
        const q = at((i + a) / nu, (j + b) / nv);
        if (!hide.inside(q[0] + n[0] * 0.012, q[1] + n[1] * 0.012, q[2] + n[2] * 0.012)) { hid = false; break; }
      }
      if (!hid) { live[j * nu + i] = 1; any = true; }
    }
    if (!any) continue;
    const base = pos.length / 3, vi = new Int32Array((nu + 1) * (nv + 1)).fill(-1), lit = [];
    const vert = (i, j) => {
      const k = j * (nu + 1) + i;
      if (vi[k] >= 0) return vi[k];
      const s = i / nu, t = j / nv, P = at(s, t), T = uvAt(s, t);
      const li = isFar ? [far.shade ? far.shade(P, n) : 1, 1, 0] : lightPoint(f.o ? occBox : occAll, occSky, P, n, lamps);
      if (macro && n[1] > 0.5) li[0] *= 1 - macro + macro * 2 * (vnoise(P[0] * 0.13, 3.7, P[2] * 0.13) * 0.65 + vnoise(P[0] * 0.31, 9.1, P[2] * 0.31) * 0.35);
      vi[k] = base + lit.length; lit.push(li);
      pos.push(P[0], P[1], P[2]); nor.push(n[0], n[1], n[2]); uv.push(T[0], T[1]);
      bk.push(Math.round(Math.min(1, li[0]) * 255), Math.round(li[1] * 255), Math.round(li[2] * 255), 255);
      return vi[k];
    };
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      if (!live[j * nu + i]) continue;
      const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), d = vert(i, j + 1);
      const A = lit[a - base], B2 = lit[b - base], C = lit[c - base], D = lit[d - base];
      // split along the diagonal that varies least, so gradients stay smooth
      if (Math.abs(A[0] - C[0]) + Math.abs(A[1] - C[1]) <= Math.abs(B2[0] - D[0]) + Math.abs(B2[1] - D[1])) idx.push(a, b, c, a, c, d);
      else idx.push(a, b, d, b, c, d);
    }
  }
  const nV = pos.length / 3;
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), bake: new Uint8Array(bk), idx: nV > 65535 ? new Uint32Array(idx) : new Uint16Array(idx) };
}
function geometryFrom(a) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(a.uv, 2));
  g.setAttribute('bake', new THREE.BufferAttribute(a.bake, 4, true));
  g.setIndex(new THREE.BufferAttribute(a.idx, 1));
  g.computeBoundingSphere();
  return g;
}
const bakeCache = new Map();   // face hash -> typed arrays (the menu preview and the match build the same map)
function hashFaces(buckets) {
  let h = 2166136261;
  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  const add = (v) => { f32[0] = v; h = Math.imul(h ^ u32[0], 16777619); };
  for (const [name, bk] of Object.entries(buckets)) { for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619); for (const f of bk.faces) { add(f.p[0][0]); add(f.p[0][1]); add(f.p[2][2]); add(f.p[2][1]); } }
  return h >>> 0;
}

// every shadow-casting box of a map as one position-only mesh (gfx.js draws it once into the sun map)
export function shadowCaster({ boxes, oboxes }) {
  const n = boxes.length + oboxes.length, pos = new Float32Array(n * 24), idx = new Uint32Array(n * 36);
  const I = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
  let k = 0;
  const put = (f) => { for (let v = 0; v < 8; v++) { const [x, y, z] = f(v & 1, (v >> 1) & 1, (v >> 2) & 1); pos[k * 24 + v * 3] = x; pos[k * 24 + v * 3 + 1] = y; pos[k * 24 + v * 3 + 2] = z; } for (let i = 0; i < 36; i++) idx[k * 36 + i] = k * 8 + I[i]; k++; };
  for (const [a, b] of boxes) put((x, y, z) => [x ? b[0] : a[0], y ? b[1] : a[1], z ? b[2] : a[2]]);
  for (const [c, h, yaw] of oboxes) { const cs = Math.cos(yaw), sn = Math.sin(yaw); put((x, y, z) => { const lx = x ? h[0] : -h[0], lz = z ? h[2] : -h[2]; return [c[0] + lx * cs - lz * sn, c[1] + (y ? h[1] : -h[1]), c[2] + lx * sn + lz * cs]; }); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

// 180° rotation about the origin gives perfectly fair, point-symmetric maps.
// rot 0 = as written, 2 = 180° point symmetry, 'mz' = mirror across the z = 0 line
export const STAIR_LOG = [];   // stairs of the map being built (for tests)
export function tf(rot, min, max) {
  if (rot === 0) return [min, max];
  if (rot === 'mz') return [[min[0], min[1], -max[2]], [max[0], max[1], -min[2]]];
  return [[-max[0], min[1], -max[2]], [-min[0], max[1], -min[2]]];
}
export function tp(rot, p) { return rot === 2 ? [-p[0], p[1], -p[2]] : rot === 'mz' ? [p[0], p[1], -p[2]] : [...p]; }

// Cover a rotated rectangle (in XZ) with thin axis-aligned strips so the AABB physics world can collide with it.
export function rasterRect(c, hx, hz, yaw, step = 0.25) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const pts = [[hx, hz], [hx, -hz], [-hx, -hz], [-hx, hz]].map(([x, z]) => [c[0] + x * cs - z * sn, c[2] + x * sn + z * cs]);
  const ex = Math.max(...pts.map(p => p[0])) - Math.min(...pts.map(p => p[0]));
  const ez = Math.max(...pts.map(p => p[1])) - Math.min(...pts.map(p => p[1]));
  const A = ex >= ez ? 0 : 1, Bx = 1 - A;            // strip along the longer world axis
  const lo = Math.min(...pts.map(p => p[A])), hi = Math.max(...pts.map(p => p[A]));
  const n = Math.max(1, Math.ceil((hi - lo) / step - 1e-6)), w = (hi - lo) / n;
  const out = [];
  for (let i = 0; i < n; i++) {
    const s0 = lo + i * w, s1 = s0 + w;
    let bmin = Infinity, bmax = -Infinity;
    for (let k = 0; k < 4; k++) {
      const p = pts[k], q = pts[(k + 1) % 4];
      if (p[A] >= s0 - 1e-6 && p[A] <= s1 + 1e-6) { bmin = Math.min(bmin, p[Bx]); bmax = Math.max(bmax, p[Bx]); }
      for (const sx of [s0, s1]) {
        if ((p[A] - sx) * (q[A] - sx) < 0) { const t = (sx - p[A]) / (q[A] - p[A]); const b = p[Bx] + (q[Bx] - p[Bx]) * t; bmin = Math.min(bmin, b); bmax = Math.max(bmax, b); }
      }
    }
    if (bmin > bmax) continue;
    out.push(A === 0 ? [s0, s1, bmin, bmax] : [bmin, bmax, s0, s1]);
  }
  return out;   // [x0, x1, z0, z1]
}

export function createKit(world) {
  const buckets = {};
  const bucket = (m) => buckets[m] || (buckets[m] = new GeoBucket(MAT_DEFS[m]));
  const canopies = [], palms = [], hills = [], domeList = [];

  const B = {
    rot: 0,
    box(min, max, mat, collide = true) {
      const [a, b] = tf(this.rot, min, max);
      bucket(mat).addBox(a, b);
      if (collide) world.add(a, b).mat = mat;
    },
    collider(min, max, tag, mat) { const [a, b] = tf(this.rot, min, max); const bx = world.add(a, b, tag); if (mat) bx.mat = mat; return bx; },
    // climbable volume; dir = horizontal direction a climber faces (into the ladder)
    ladder(min, max, dir) {
      const [a, b] = tf(this.rot, min, max);
      const d = this.rot === 'mz' ? [dir[0], -dir[1]] : this.rot === 2 ? [-dir[0], -dir[1]] : dir;
      (world.ladders || (world.ladders = [])).push({ min: a, max: b, dir: d });
    },
    visual(min, max, mat) { this.box(min, max, mat, false); },
    // rotated box: centre c, half-extents h, yaw (radians). Point symmetry keeps yaw, mirrors the centre.
    obox(c, h, yaw, mat, collide = true) {
      const cc = tp(this.rot, c);
      if (this.rot === 'mz') yaw = -yaw;
      bucket(mat).addOBox(cc, h, yaw);
      if (collide) for (const [x0, x1, z0, z1] of rasterRect(cc, h[0], h[2], yaw)) world.add([x0, cc[1] - h[1], z0], [x1, cc[1] + h[1], z1], 'angled').mat = mat;
    },
    p(p) { return tp(this.rot, p); },
  };

  // wall along X (thickness along Z) or along Z, with rectangular openings [s0, s1, y0, y1]
  function wall(axis, t0, t1, s0, s1, y0, y1, openings, mat, sill = 'trim') {
    const cuts = new Set([s0, s1]);
    for (const o of openings) { cuts.add(Math.max(s0, Math.min(s1, o[0]))); cuts.add(Math.max(s0, Math.min(s1, o[1]))); }
    const cs = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i < cs.length - 1; i++) {
      const a = cs[i], b = cs[i + 1];
      if (b - a < 1e-4) continue;
      const m = (a + b) / 2;
      let intervals = [[y0, y1]];
      for (const o of openings) {
        if (m > o[0] && m < o[1]) {
          const next = [];
          for (const [p, q] of intervals) {
            if (o[3] <= p || o[2] >= q) { next.push([p, q]); continue; }
            if (o[2] > p) next.push([p, o[2]]);
            if (o[3] < q) next.push([o[3], q]);
          }
          intervals = next;
        }
      }
      for (const [p, q] of intervals) {
        if (q - p < 1e-4) continue;
        const e = 0.004;
        if (axis === 'x') { B.collider([a, p, t0], [b, q, t1], undefined, mat); B.visual([a - e, p, t0], [b + e, q, t1], mat); }
        else { B.collider([t0, p, a], [t1, q, b], undefined, mat); B.visual([t0, p, a - e], [t1, q, b + e], mat); }
      }
    }
    if (sill) for (const o of openings) {
      if (o[2] < 0.5) continue;
      if (axis === 'x') B.visual([o[0] - 0.08, o[2] - 0.08, t0 - 0.08], [o[1] + 0.08, o[2], t1 + 0.08], sill);
      else B.visual([t0 - 0.08, o[2] - 0.08, o[0] - 0.08], [t1 + 0.08, o[2], o[1] + 0.08], sill);
    }
  }

  // straight stairs: from (x,z) start, rising along +x/-x/+z/-z
  function stairs(x0, z0, width, dir, steps, rise, run, baseY, mat) {
    // remember the space in front of the bottom step and past the top one (checked by test/stairs.mjs)
    const L = steps * run, top = baseY + rise * steps, P = 0.9;
    const zone = (a, b, y) => dir === '+x' ? [[x0 + a, y, z0], [x0 + b, y + 1.75, z0 + width]] : dir === '-x' ? [[x0 - b, y, z0], [x0 - a, y + 1.75, z0 + width]]
      : dir === '+z' ? [[x0, y, z0 + a], [x0 + width, y + 1.75, z0 + b]] : [[x0, y, z0 - b], [x0 + width, y + 1.75, z0 - a]];
    STAIR_LOG.push({ bottom: tf(B.rot, ...zone(-P, -0.02, baseY + 0.05)), top: tf(B.rot, ...zone(L + 0.02, L + P, top + 0.05)), width });
    for (let i = 0; i < steps; i++) {
      const h = baseY + rise * (i + 1);
      const a = i * run, b = (i + 1) * run;
      if (dir === '+x') B.box([x0 + a, baseY, z0], [x0 + b, h, z0 + width], mat);
      if (dir === '-x') B.box([x0 - b, baseY, z0], [x0 - a, h, z0 + width], mat);
      if (dir === '+z') B.box([x0, baseY, z0 + a], [x0 + width, h, z0 + b], mat);
      if (dir === '-z') B.box([x0, baseY, z0 - b], [x0 + width, h, z0 - a], mat);
    }
  }

  // ---- vehicles. Their colliders are the same plain boxes as ever; the rest here is only looks.
  // Drawn in their own frame: l runs from the front bumper back, w across, y up.
  function frame(axis, x0, z0, x1, z1, flip) {
    const L = axis === 'z' ? z1 - z0 : x1 - x0;
    return (l0, l1, w0, w1, y0, y1, m) => { const a = flip ? L - l1 : l0, b = flip ? L - l0 : l1; if (axis === 'z') B.visual([x0 + w0, y0, z0 + a], [x0 + w1, y1, z0 + b], m); else B.visual([x0 + a, y0, z0 + w0], [x0 + b, y1, z0 + w1], m); };
  }
  function wheel(V, l, W, r = 0.33, t = 0.25) {   // tyre, hub and arch on both sides
    for (const s of [0, 1]) { const o = (a, b) => (s ? [W - b, W - a] : [a, b]); V(l - r - 0.02, l + r + 0.02, ...o(-0.05, t - 0.05), 0, r * 2, 'tyre'); V(l - r * 0.48, l + r * 0.48, ...o(-0.075, -0.05), r * 0.52, r * 1.48, 'chrome'); V(l - r * 0.18, l + r * 0.18, ...o(-0.09, -0.075), r * 0.82, r * 1.18, 'dark'); }
  }
  function car(min, max, axis, mat) {
    const [x0, , z0] = min, [x1, , z1] = max, L = axis === 'z' ? z1 - z0 : x1 - x0, W = axis === 'z' ? x1 - x0 : z1 - z0, c0 = L * 0.28, c1 = L * 0.72;
    B.collider([x0, 0.3, z0], [x1, 1.05, z1], undefined, mat);
    if (axis === 'z') B.collider([x0 + 0.12, 1.05, z0 + c0], [x1 - 0.12, 1.55, z0 + c1], undefined, 'glass'); else B.collider([x0 + c0, 1.05, z0 + 0.12], [x0 + c1, 1.55, z1 - 0.12], undefined, 'glass');
    B.collider([x0, 0, z0], [x1, 0.3, z1]);
    const V = frame(axis, x0, z0, x1, z1, (Math.round(x0 * 3 + z0 * 5) & 1) === 1), burnt = mat === 'dark', M1 = burnt ? 'rust' : mat, lamp = burnt ? 'dark' : 'lamp', tail = burnt ? 'dark' : 'tail', trim = burnt ? 'dark' : 'chrome', win = burnt ? 'dark' : 'window';
    V(0, L, 0, W, 0.42, 1.05, M1); V(0.06, L - 0.06, 0.04, W - 0.04, 0.2, 0.42, 'dark');                                     // shell, sills
    V(-0.05, 0.1, 0.03, W - 0.03, 0.34, 0.56, trim); V(L - 0.1, L + 0.05, 0.03, W - 0.03, 0.34, 0.56, trim);                 // bumpers
    V(-0.02, 0.02, W * 0.3, W * 0.7, 0.66, 0.9, 'dark'); V(L - 0.02, L + 0.02, W * 0.37, W * 0.63, 0.64, 0.8, 'white');      // grille, plate
    for (const w of [0.08, W - 0.42]) { V(-0.03, 0.03, w, w + 0.34, 0.68, 0.88, lamp); V(L - 0.03, L + 0.03, w, w + 0.34, 0.7, 0.88, tail); }
    for (const [a, b] of [[-0.02, 0], [W, W + 0.02]]) {                                                                      // trim line, door gaps, handles
      V(0.4, L - 0.4, a, b, 0.7, 0.75, trim); for (const l of [c0 + 0.04, L / 2, c1 - 0.04]) V(l - 0.02, l + 0.02, a * 0.5 + (a < 0 ? 0 : W * 0.5), b * 0.5 + (a < 0 ? 0 : W * 0.5), 0.44, 1.05, 'dark');
      V(L / 2 + 0.12, L / 2 + 0.3, a * 1.6 + (a < 0 ? 0 : -W * 0.6), b * 1.6 + (a < 0 ? 0 : -W * 0.6), 0.9, 0.95, trim);
    }
    V(0.3, c0 - 0.2, W * 0.34, W * 0.66, 1.05, 1.075, M1); V(c0 - 0.07, c0 - 0.03, 0.1, W - 0.1, 1.05, 1.056, 'dark');       // bonnet
    V(c0 + 0.03, c1 - 0.03, 0.15, W - 0.15, 1.05, 1.48, win); V(c0, c1, 0.12, W - 0.12, 1.47, 1.55, M1);                     // windows, roof, pillars
    for (const l of [c0, L / 2 - 0.05, c1 - 0.1]) for (const w of [0.12, W - 0.22]) V(l, l + 0.1, w, w + 0.1, 1.05, 1.48, M1);
    V(c0 + 0.04, c0 + 0.16, -0.12, 0.02, 1.0, 1.13, M1); V(c0 + 0.04, c0 + 0.16, W - 0.02, W + 0.12, 1.0, 1.13, M1);         // mirrors
    wheel(V, 0.85, W); wheel(V, L - 0.85, W);
  }

  // box truck along x: cargo [x0,x0+5] then cab
  function truck(x0, z0, cargoMat = 'metal', cabMat = 'truckRed', flip = false) {
    const cx0 = flip ? x0 + 2 : x0, cabX = flip ? x0 : x0 + 5.1;
    B.box([cx0, 0.45, z0], [cx0 + 5.1, 3.2, z0 + 2.5], cargoMat);
    B.box([cabX, 0.45, z0 + 0.1], [cabX + 2, 2.45, z0 + 2.4], cabMat);
    B.collider([x0, 0, z0 + 0.3], [x0 + 7.1, 0.45, z0 + 2.2]);
    const V = frame('x', x0, z0, x0 + 7.1, z0 + 2.5, !flip), W = 2.5;   // front bumper at l = 0
    for (const w of [0.02, W - 0.1]) for (const l of [2.02, 7.02]) V(l, l + 0.1, w - 0.03, w + 0.11, 0.42, 3.24, 'chrome');                 // cargo corners, rails, rear doors
    for (const y of [0.42, 3.14]) { V(2.0, 7.12, -0.02, 0.08, y, y + 0.1, 'chrome'); V(2.0, 7.12, W - 0.08, W + 0.02, y, y + 0.1, 'chrome'); }
    V(7.1, 7.13, W / 2 - 0.02, W / 2 + 0.02, 0.5, 3.14, 'dark'); for (const w of [W / 2 - 0.25, W / 2 + 0.19]) V(7.1, 7.15, w, w + 0.06, 1.2, 2.2, 'chrome'); for (const w of [0.1, W - 0.45]) V(7.1, 7.14, w, w + 0.35, 0.55, 0.75, 'tail');
    V(-0.02, 0.02, 0.28, W - 0.28, 1.5, 2.25, 'window'); V(0.35, 1.45, 0.07, 0.11, 1.5, 2.2, 'window'); V(0.35, 1.45, W - 0.11, W - 0.07, 1.5, 2.2, 'window');                 // windscreen, side windows
    V(-0.06, 0.12, 0.08, W - 0.08, 0.4, 0.7, 'chrome'); V(-0.03, 0.02, W * 0.3, W * 0.7, 0.85, 1.25, 'dark'); for (const w of [0.2, W - 0.55]) V(-0.04, 0.02, w, w + 0.35, 0.9, 1.15, 'lamp');
    for (const [a, b] of [[0.07, 0.1], [W - 0.1, W - 0.07]]) { V(0.28, 0.31, a, b, 0.6, 2.3, 'dark'); V(1.5, 1.53, a, b, 0.6, 2.3, 'dark'); V(1.15, 1.4, a - 0.02, b + 0.02, 1.25, 1.31, 'chrome'); }
    V(0.1, 0.24, -0.12, 0.1, 1.6, 1.95, 'dark'); V(0.1, 0.24, W - 0.1, W + 0.12, 1.6, 1.95, 'dark'); for (const w of [0.4, 0.8, 1.2, 1.6, 2.0]) V(0.3, 0.42, w, w + 0.12, 2.45, 2.52, 'lamp');
    for (const l of [0.9, 3.1, 6.1]) wheel(V, l, W, 0.44, 0.35);
  }

  // Hollow box truck parked at an angle: walk in through the open back or the kerb-side door,
  // peek through the window slot on the far side. Local u = length (cab at +u), w = width.
  function atruck(cx, cz, yaw, cabMat = 'truckRed', stripe = 'orange', bodyMat = 'cream') {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (u0, u1, w0, w1, y0, y1, mat, collide = true) => {
      const uc = (u0 + u1) / 2, wc = (w0 + w1) / 2;
      B.obox([cx + uc * cs - wc * sn, (y0 + y1) / 2, cz + uc * sn + wc * cs], [(u1 - u0) / 2, (y1 - y0) / 2, (w1 - w0) / 2], yaw, mat, collide);
    };
    const U0 = -3.7, U1 = 1.5, WI = 1.13, WO = 1.25, FL = 0.48, TOP = 3.05;
    // chassis + floor (solid to the ground so nobody shoots under it)
    P(U0, U1, -WO, WO, 0.22, FL - 0.08, 'dark');
    P(U0, U1, -WI, WI, FL - 0.08, FL, 'wood');
    P(U0, 3.8, -1.0, 1.0, 0, 0.22, 'dark');
    // +w wall with a window slot
    P(U0, -2.6, WI, WO, FL, TOP, bodyMat); P(-1.2, U1, WI, WO, FL, TOP, bodyMat);
    P(-2.6, -1.2, WI, WO, FL, 1.6, bodyMat); P(-2.6, -1.2, WI, WO, 2.3, TOP, bodyMat);
    // -w wall with a side door
    P(U0, -1.1, -WO, -WI, FL, TOP, bodyMat); P(0.2, U1, -WO, -WI, FL, TOP, bodyMat); P(-1.1, 0.2, -WO, -WI, 2.45, TOP, bodyMat);
    // front bulkhead, roof, rear header
    P(U1 - 0.12, U1, -WI, WI, FL, TOP, bodyMat);
    P(U0 - 0.05, U1 + 0.05, -WO - 0.05, WO + 0.05, TOP, TOP + 0.15, bodyMat);
    P(U0, U0 + 0.14, -WI, WI, 2.8, TOP, 'dark');
    // stripes (outside only), rear doors swung open flat against the sides, steps
    P(U0 + 0.1, -2.6, WO, WO + 0.02, 2.15, 2.4, stripe, false); P(-1.2, U1 - 0.1, WO, WO + 0.02, 2.15, 2.4, stripe, false);
    P(U0 + 0.1, -1.1, -WO - 0.02, -WO, 2.15, 2.4, stripe, false); P(0.2, U1 - 0.1, -WO - 0.02, -WO, 2.15, 2.4, stripe, false);
    P(U0 - 0.02, U0 + 1.15, WO + 0.02, WO + 0.08, 0.55, 2.95, bodyMat, false);
    P(U0 - 0.02, U0 + 1.15, -WO - 0.08, -WO - 0.02, 0.55, 2.95, bodyMat, false);
    P(U0 - 0.3, U0, -1.0, 1.0, 0, 0.24, 'dark');
    P(-1.0, 0.1, -1.5, -WO, 0, 0.22, 'dark');
    P(0.4, 1.3, 0.15, 1.05, FL, FL + 0.9, 'crate');                       // crate inside: crouch cover
    // cab + hood
    P(1.6, 3.05, -1.15, 1.15, 0.22, 2.5, cabMat);
    P(3.05, 3.8, -1.12, 1.12, 0.22, 1.55, cabMat);
    P(2.95, 3.07, -1.0, 1.0, 1.6, 2.35, 'window', false);
    P(1.85, 2.85, 1.15, 1.17, 1.55, 2.3, 'window', false); P(1.85, 2.85, -1.17, -1.15, 1.55, 2.3, 'window', false);
    P(3.8, 3.84, -0.55, 0.55, 0.65, 1.3, 'dark', false); P(3.78, 3.9, -1.1, 1.1, 0.26, 0.52, 'chrome', false);
    for (const ws of [-1, 1]) { P(1.78, 1.81, ws > 0 ? 1.15 : -1.165, ws > 0 ? 1.165 : -1.15, 0.5, 2.35, 'dark', false); P(2.9, 2.93, ws > 0 ? 1.15 : -1.165, ws > 0 ? 1.165 : -1.15, 0.5, 2.35, 'dark', false); P(1.95, 2.2, ws > 0 ? 1.15 : -1.18, ws > 0 ? 1.18 : -1.15, 1.3, 1.36, 'chrome', false); }
    P(3.8, 3.86, 0.62, 0.95, 1.05, 1.35, 'lamp', false); P(3.8, 3.86, -0.95, -0.62, 1.05, 1.35, 'lamp', false);
    P(1.6, 1.75, 1.15, 1.45, 1.6, 1.9, 'dark', false); P(1.6, 1.75, -1.45, -1.15, 1.6, 1.9, 'dark', false); // mirrors
    // wheels
    for (const u of [-3.0, -2.05, 2.9]) for (const ws of [-1, 1]) { P(u - 0.45, u + 0.45, ws > 0 ? 1.12 : -1.38, ws > 0 ? 1.38 : -1.12, 0, 0.9, 'tyre', false); P(u - 0.2, u + 0.2, ws > 0 ? 1.38 : -1.41, ws > 0 ? 1.41 : -1.38, 0.25, 0.65, 'chrome', false); }
    for (const w of [-1.2, 0.95]) P(U0 - 0.03, U0, w, w + 0.25, 0.28, 0.44, 'tail', false);
  }

  // Furniture: the collider stays the one plain box it always was (`mat` included, bullets care about it);
  // what you see is built inside that outline. side = which side the back / doors / headboard is on.
  function furnish(kind, min, max, mat, side = '-z') {
    B.collider(min, max, undefined, mat);
    const alongX = side === '-z' || side === '+z', flip = side === '+z' || side === '+x', [x0, y0, z0] = min, [x1, y1, z1] = max, L = alongX ? x1 - x0 : z1 - z0, D = alongX ? z1 - z0 : x1 - x0, H = y1 - y0;
    // l along the piece, d from its back (0) to its front, h up from the floor
    const V = (l0, l1, d0, d1, h0, h1, m) => { const a = flip ? D - d1 : d0, b = flip ? D - d0 : d1; if (alongX) B.visual([x0 + l0, y0 + h0, z0 + a], [x0 + l1, y0 + h1, z0 + b], m); else B.visual([x0 + a, y0 + h0, z0 + l0], [x0 + b, y0 + h1, z0 + l1], m); };
    if (kind === 'couch') {
      V(0, L, 0, D, 0.08, H * 0.5, 'sofaDark'); V(0, L, 0, D * 0.3, H * 0.5, H, 'sofa'); for (const l of [0, L - 0.2]) V(l, l + 0.2, 0, D, H * 0.5, H * 0.78, 'sofa');
      const n = Math.max(2, Math.round((L - 0.4) / 0.85)), w = (L - 0.4) / n; for (let i = 0; i < n; i++) { V(0.22 + i * w, 0.18 + (i + 1) * w, D * 0.3, D - 0.01, H * 0.5, H * 0.63, 'sofa'); V(0.24 + i * w, 0.16 + (i + 1) * w, D * 0.3, D * 0.42, H * 0.63, H * 0.95, i % 2 ? 'sofa' : 'cushion'); }
      for (const l of [0.05, L - 0.15]) for (const d of [0.05, D - 0.15]) V(l, l + 0.1, d, d + 0.1, 0, 0.08, 'darkwood');
    } else if (kind === 'table') {
      V(-0.03, L + 0.03, -0.03, D + 0.03, H - 0.08, H, 'plank'); V(0.05, L - 0.05, 0.05, D - 0.05, 0.1, H - 0.08, 'darkwood'); V(0.1, L - 0.1, 0.1, D - 0.1, 0, 0.1, 'dark');
      for (const d of [0.035, D - 0.05]) for (const l of [L * 0.27, L * 0.73]) { V(l - 0.24, l + 0.24, d, d + 0.015, 0.22, H - 0.2, 'plank'); V(l - 0.05, l + 0.05, d - 0.012, d + 0.027, H * 0.52, H * 0.56, 'chrome'); }
      V(L * 0.4, L * 0.6, D * 0.4, D * 0.6, H, H + 0.07, 'cream'); V(L * 0.43, L * 0.5, D * 0.44, D * 0.52, H + 0.06, H + 0.13, 'orange'); V(L * 0.51, L * 0.57, D * 0.47, D * 0.55, H + 0.06, H + 0.12, 'truckRed');
      for (const l of [L * 0.15, L * 0.85]) V(l - 0.11, l + 0.11, D * 0.3, D * 0.6, H, H + 0.015, 'white');
    } else if (kind === 'counter') {
      V(-0.02, L + 0.02, -0.02, D + 0.03, H - 0.07, H, 'slab'); V(0, L, 0, D - 0.03, 0.1, H - 0.07, 'cream'); V(0.04, L - 0.04, 0.02, D - 0.08, 0, 0.1, 'dark');
      const n = Math.round(L / 0.62), w = L / n; for (let i = 0; i < n; i++) { V(i * w + 0.03, (i + 1) * w - 0.03, D - 0.03, D - 0.01, 0.14, H - 0.12, i === 1 ? 'dark' : 'white'); V(i * w + w * 0.5 - 0.09, i * w + w * 0.5 + 0.09, D - 0.012, D + 0.012, H - 0.24, H - 0.2, 'chrome'); }
      V(w + 0.05, w * 2 - 0.05, D * 0.12, D * 0.85, H, H + 0.012, 'dark'); for (const a of [0.3, 0.7]) for (const b of [0.3, 0.68]) V(w + w * a - 0.06, w + w * a + 0.06, D * b - 0.06, D * b + 0.06, H + 0.01, H + 0.02, 'tail');
      V(w * (n - 2) + 0.06, w * (n - 1) - 0.06, D * 0.2, D * 0.8, H, H + 0.008, 'steel'); V(w * (n - 1.5) - 0.02, w * (n - 1.5) + 0.02, D * 0.12, D * 0.16, H, H + 0.26, 'chrome'); V(w * (n - 1.5) - 0.02, w * (n - 1.5) + 0.02, D * 0.12, D * 0.42, H + 0.23, H + 0.27, 'chrome');
      V(0.1, 0.34, D * 0.2, D * 0.55, H, H + 0.2, 'truckRed');
    } else if (kind === 'bed') {
      V(0, L, 0, D, 0.06, H * 0.45, 'darkwood'); V(0.04, L - 0.04, 0.05, D - 0.04, H * 0.45, H * 0.82, 'white'); V(0.01, L - 0.01, D * 0.36, D - 0.01, H * 0.42, H, 'blanket'); V(0.01, L - 0.01, D * 0.36, D * 0.44, H * 0.9, H + 0.01, 'white');
      for (const l of [L * 0.08, L * 0.54]) V(l, l + L * 0.38, D * 0.06, D * 0.28, H * 0.82, H, 'cream'); V(-0.02, L + 0.02, -0.04, 0.05, 0, H + 0.42, 'darkwood');
    } else if (kind === 'wardrobe') {
      V(0, L, 0, D - 0.03, 0.08, H - 0.06, 'darkwood'); V(-0.02, L + 0.02, -0.01, D + 0.01, H - 0.06, H, 'plank'); V(0.03, L - 0.03, 0.03, D - 0.06, 0, 0.08, 'dark');
      for (const l of [0.03, L / 2 + 0.015]) V(l, l + L / 2 - 0.045, D - 0.03, D - 0.01, 0.12, H - 0.1, 'plank'); for (const l of [L / 2 - 0.1, L / 2 + 0.06]) V(l, l + 0.04, D - 0.012, D + 0.015, H * 0.45, H * 0.6, 'chrome');
    } else if (kind === 'bench') {
      V(-0.02, L + 0.02, -0.02, D + 0.03, H - 0.1, H, 'plank'); V(0, L, 0, D - 0.06, 0.08, H - 0.1, 'darkwood'); V(0.03, L - 0.03, 0.02, D - 0.1, 0, 0.08, 'dark');
      const n = Math.round(L / 0.8), w = L / n; for (let i = 0; i < n; i++) for (const [a, b] of [[0.12, H * 0.48], [H * 0.52, H - 0.14]]) { V(i * w + 0.04, (i + 1) * w - 0.04, D - 0.06, D - 0.035, a, b, 'plank'); V((i + 0.5) * w - 0.08, (i + 0.5) * w + 0.08, D - 0.037, D - 0.015, (a + b) / 2 - 0.02, (a + b) / 2 + 0.02, 'chrome'); }
      V(0.2, 0.75, D * 0.2, D * 0.62, H, H + 0.22, 'truckRed'); V(0.38, 0.57, D * 0.36, D * 0.46, H + 0.22, H + 0.28, 'dark'); V(L - 0.5, L - 0.25, D * 0.55, D, H, H + 0.16, 'steel'); V(L * 0.45, L * 0.62, D * 0.3, D * 0.36, H, H + 0.03, 'chrome');
    } else if (kind === 'grill') {
      V(0.03, L - 0.03, 0.05, D - 0.05, H * 0.55, H * 0.8, 'dark'); V(0, L, 0.02, D - 0.02, H * 0.8, H, 'truckRed'); V(L * 0.2, L * 0.8, D - 0.03, D + 0.03, H * 0.86, H * 0.9, 'chrome'); V(0, L, 0, D, H * 0.5, H * 0.55, 'steel');
      for (const l of [0.04, L - 0.12]) for (const d of [0.06, D - 0.14]) V(l, l + 0.08, d, d + 0.08, 0, H * 0.5, 'dark'); V(0.08, L - 0.08, 0.1, D - 0.1, 0.08, H * 0.42, 'steel'); V(-0.24, 0, 0.1, D - 0.1, H * 0.7, H * 0.75, 'plank');
    }
  }

  // Visual-only backdrop beyond the play area: far ground, a ring of buildings, trees and hills.
  // Deterministic so every client sees the same skyline.
  function scenery({ ix, iz, ground = 'farGrass', bodies = ['farHouse'], roof = 'farRoof', window = 'dark', trees = true, palmsToo = false, hillsAt = 95, seed = 7, flatRoof = false, tall = false, domes = false }) {
    let a = seed >>> 0;
    const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const r = B.rot; B.rot = 0;
    B.visual([-160, -1.5, -160], [160, -0.06, 160], ground);
    const building = (x, z, faceX) => {
      const w = 7 + rnd() * 4, d = 6 + rnd() * 3, h = tall ? 7 + rnd() * 7 : 4.5 + rnd() * 3.5, body = bodies[Math.floor(rnd() * bodies.length)];
      const [hw, hd] = faceX ? [d / 2, w / 2] : [w / 2, d / 2];
      B.visual([x - hw, -0.06, z - hd], [x + hw, h, z + hd], body);
      if (flatRoof) { B.visual([x - hw - 0.2, h, z - hd - 0.2], [x + hw + 0.2, h + 0.4, z + hd + 0.2], roof); if (domes && rnd() < 0.3) domeList.push([x, h + 0.4, z, Math.min(hw, hd) * 0.8]); }
      else { B.visual([x - hw - 0.4, h, z - hd - 0.4], [x + hw + 0.4, h + 0.5, z + hd + 0.4], roof); B.visual([x - hw * 0.6, h + 0.5, z - hd * 0.6], [x + hw * 0.6, h + 1.6, z + hd * 0.6], roof); }
      // windows on the face that looks at the arena
      const fz = z > 0 ? z - hd - 0.05 : z + hd, fx = x > 0 ? x - hw - 0.05 : x + hw;
      for (let f = 0; f < (h > 6.5 ? 2 : 1); f++) for (const o of [-0.3, 0.3]) {
        const y0 = 1.4 + f * 3;
        if (faceX) B.visual([fx, y0, z + o * w - 0.6], [fx + 0.05, y0 + 1.2, z + o * w + 0.6], window);
        else B.visual([x + o * w - 0.6, y0, fz], [x + o * w + 0.6, y0 + 1.2, fz + 0.05], window);
      }
    };
    for (let x = -ix - 26; x <= ix + 26; x += 13 + rnd() * 3) for (const sz of [-1, 1]) building(x + rnd() * 3, sz * (iz + 8 + rnd() * 6), false);
    for (let z = -iz + 4; z <= iz - 4; z += 13 + rnd() * 3) for (const sx of [-1, 1]) building(sx * (ix + 8 + rnd() * 6), z + rnd() * 3, true);
    if (trees || palmsToo) {
      for (let i = 0; i < 26; i++) {
        const ang = rnd() * Math.PI * 2, rx = ix + 4 + rnd() * 18, rz = iz + 4 + rnd() * 18;
        const p = [Math.cos(ang) * rx, 0, Math.sin(ang) * rz];
        if (Math.abs(p[0]) < ix + 2 && Math.abs(p[2]) < iz + 2) continue;
        if (palmsToo) palms.push({ p: [p[0], 5 + rnd() * 2, p[2]], seed: rnd() * 6, trunk: true });
        else canopies.push([p[0], 4 + rnd() * 1.5, p[2]]);
        if (!palmsToo) B.visual([p[0] - 0.3, -0.06, p[2] - 0.3], [p[0] + 0.3, 3.4, p[2] + 0.3], 'trunk');
      }
    }
    for (let i = 0; i < 9; i++) { const ang = i / 9 * Math.PI * 2 + rnd() * 0.4; hills.push([Math.cos(ang) * hillsAt * (1 + rnd() * 0.25), Math.sin(ang) * hillsAt * (0.85 + rnd() * 0.25), 22 + rnd() * 16, 9 + rnd() * 10]); }
    B.rot = r;
  }

  function tree(p, h = 3.6) {
    B.box([p[0] - 0.3, 0 + p[1], p[2] - 0.3], [p[0] + 0.3, h + p[1], p[2] + 0.3], 'trunk');
    canopies.push(tp(B.rot, [p[0], p[1] + h + 1.0, p[2]]));
  }
  function palm(p, h = 5.2) {
    B.box([p[0] - 0.22, p[1], p[2] - 0.22], [p[0] + 0.22, p[1] + h, p[2] + 0.22], 'trunk');
    palms.push({ p: tp(B.rot, [p[0], p[1] + h, p[2]]), seed: Math.random() * 6 });
  }

  function pad(min, max, vel) {
    B.box(min, max, 'pad');
    const [pm, px] = tf(B.rot, min, max);
    world.pads.push({ min: pm, max: px, vel: tp(B.rot, vel) });
  }

  function afkBox(y = 30) {
    const r = B.rot; B.rot = 0;
    B.box([-4.3, y - 0.3, -4.3], [4.3, y, 4.3], 'concrete');
    for (const [mn, mx] of [[[-4.3, y, -4.3], [4.3, y + 3.4, -4.0]], [[-4.3, y, 4.0], [4.3, y + 3.4, 4.3]],
      [[-4.3, y, -4.0], [-4.0, y + 3.4, 4.0]], [[4.0, y, -4.0], [4.3, y + 3.4, 4.0]]]) B.box(mn, mx, 'afkglass');
    B.box([-4.3, y + 3.4, -4.3], [4.3, y + 3.6, 4.3], 'afkglass');
    for (const x of [-4.3, 4.0]) for (const z of [-4.3, 4.0]) B.box([x, y, z], [x + 0.3, y + 3.6, z + 0.3], 'dark');
    B.box([-3.6, y, 2.6], [3.6, y + 0.5, 3.6], 'wood');
    B.box([-1.2, y, -1.2], [1.2, y + 0.02, 1.2], 'orange');
    B.rot = r;
    return [[-2.5, y, -2.5], [2.5, y, -2.5], [-2.5, y, 1], [2.5, y, 1], [0, y, -1.5], [0, y, 1.2]];
  }

  function perimeter(x, z, h, mat, wallH = 2.4) {
    const r = B.rot; B.rot = 0;
    B.box([-x - 0.3, 0, -z - 0.3], [x + 0.3, wallH, -z], mat);
    B.box([-x - 0.3, 0, z], [x + 0.3, wallH, z + 0.3], mat);
    B.box([-x - 0.3, 0, -z], [-x, wallH, z], mat);
    B.box([x, 0, -z], [x + 0.3, wallH, z], mat);
    world.add([-x - 1, 0, -z - 1], [x + 1, h, -z - 0.3], 'invisible');
    world.add([-x - 1, 0, z + 0.3], [x + 1, h, z + 1], 'invisible');
    world.add([-x - 1, 0, -z - 1], [-x - 0.3, h, z + 1], 'invisible');
    world.add([x + 0.3, 0, -z - 1], [x + 1, h, z + 1], 'invisible');
    B.rot = r;
  }

  const see = (m) => { const d = MAT_DEFS[m]; return !!d && (d.opacity != null || !!d.cut); };
  const flat = (list) => { const o = new Float32Array(list.length * 6); list.forEach(([a, b], i) => { for (let k = 0; k < 3; k++) { o[i * 6 + k] = a[k]; o[i * 6 + 3 + k] = b[k]; } }); return o; };
  function meshFor(name, arr) {
    const def = MAT_DEFS[name] || M('flatN', '#ff00ff');
    const mat = pixMat({ tex: def.tex ? getTexture(def.tex) : null, color: def.color, emis: def.emis, opacity: def.opacity, noDepth: name === 'afkglass', cut: def.cut, double: def.cut, bake: true,
      grid: !def.fit && !def.k && !def.wind, wind: def.wind ? [def.wind, 0] : null, water: def.water, fog: def.far ? [70, 300] : null });
    const rank = RANK[name] ?? 3;
    if (rank > 0) { mat.polygonOffset = true; mat.polygonOffsetFactor = -0.5 * rank; mat.polygonOffsetUnits = -2 * rank; }
    const mesh = new THREE.Mesh(geometryFrom(arr), mat);
    mesh.name = 'map-' + name; mesh.matrixAutoUpdate = false;
    return mesh;
  }

  function finalize(scene, opts = {}) {
    world.build();
    const group = new THREE.Group(), sunOff = opts.sunOff || [28, 44, 22];
    // ---- trees, palms, hills and domes become boxes like everything else (own RNG, visual only)
    const rnd = mulberry(hashFaces(buckets) || 7);
    const add = (a, b, m) => bucket(m).addBox(a, b), addO = (c, h, y, m) => bucket(m).addOBox(c, h, y);
    for (const c of canopies) treeBlocks(add, c[0], c[1] + 0.2, c[2], rnd, 'leaf', 0.95 + rnd() * 0.2);
    for (const { p, seed, trunk } of palms) {
      if (trunk) for (let k = 0; k < 4; k++) { const o = Math.round(Math.sin(k * 0.9 + seed) * 2) / 8; add([p[0] - 0.22 + o, p[1] * k / 4 - 0.1, p[2] - 0.22], [p[0] + 0.22 + o, p[1] * (k + 1) / 4, p[2] + 0.22], 'trunk'); }
      palmBlocks(add, addO, p[0], p[1], p[2], rnd, seed);
    }
    for (const [x, z, r, h] of hills) hillBlocks(add, x, z, r, h, rnd, opts.hill || 'hill');
    for (const [x, y, z, r] of domeList) domeBlocks(add, x, y, z, r);
    // ---- what blocks light: solid boxes for occlusion, everything but the ground (and open roofs) for sky and sun
    const openRoof = new Set(opts.openRoof || []);
    const casts = (m, box) => !see(m) && !openRoof.has(m) && !(MAT_DEFS[m] && MAT_DEFS[m].far) && !(GROUND.has(m) && box[1][1] <= 0.35) && box[0][1] < 25;
    const solid = [], caster = [], casterOb = [], lampPos = [];
    for (const [name, bk] of Object.entries(buckets)) {
      for (const b of bk.boxes) {
        if (!see(name)) solid.push(b);
        if (casts(name, b)) caster.push(b);
        if (name === 'lamp' || name === 'lampWarm') lampPos.push([(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2, (b[0][2] + b[1][2]) / 2]);
      }
      if (!see(name) && !openRoof.has(name)) for (const o of bk.oboxes) casterOb.push(o);
    }
    const angled = world.boxes.filter(b => b.tag === 'angled').map(b => [b.min, b.max]);
    // the playable area: everything clearly outside it is scenery and skips the bake
    let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
    for (const b of world.boxes) if (b.tag !== 'invisible' && b.min[1] < 25) { bx0 = Math.min(bx0, b.min[0]); bx1 = Math.max(bx1, b.max[0]); bz0 = Math.min(bz0, b.min[2]); bz1 = Math.max(bz1, b.max[2]); }
    const mg = 4;
    const far = (p) => p.every(q => q[0] < bx0 - mg) || p.every(q => q[0] > bx1 + mg) || p.every(q => q[2] < bz0 - mg) || p.every(q => q[2] > bz1 + mg) || p.some(q => Math.abs(q[0]) > 150 || Math.abs(q[2]) > 150);
    let lamps = null;
    if (opts.lampK) {
      lamps = [];
      for (const l of lampPos) if (!lamps.some(o => Math.hypot(o[0] - l[0], o[1] - l[1], o[2] - l[2]) < 1.3)) lamps.push([...l, opts.lampR || 9.5, 1]);
    }
    const key = hashFaces(buckets) + '|' + (opts.lampK || 0);
    let cached = bakeCache.get(key);
    if (!cached) {
      const env = { hide: new OccGrid(flat(solid)), occAll: new OccGrid(flat([...solid, ...angled])), occBox: new OccGrid(flat(solid)), occSky: new OccGrid(flat([...caster, ...angled])), lamps, far };
      cached = { env, arr: {} };
      for (const [name, bk] of Object.entries(buckets)) cached.arr[name] = buildFaces(bk.faces, { ...env, macro: bk.mt.macro || 0 }, (globalThis.__bakeCell || opts.bakeCell || 1));
      bakeCache.set(key, cached);
    }
    for (const name of Object.keys(buckets)) if (cached.arr[name].idx.length) group.add(meshFor(name, cached.arr[name]));
    // ---- grass tufts (and a few flowers) on open lawn: visual only, skipped wherever anything covers the lawn
    const lawn = [], blooms = [], G = cached.env.hide;
    if (BUILD.foliage > 0) for (const name of ['grass', 'duskGrass']) {
      const bk = buckets[name]; if (!bk) continue;
      for (const [a, b] of bk.boxes) {
        if (far([[a[0], 0, a[2]], [b[0], 0, a[2]], [a[0], 0, b[2]], [b[0], 0, b[2]]]) || b[1] > 0.6) continue;
        const x0 = Math.max(a[0], bx0), x1 = Math.min(b[0], bx1), z0 = Math.max(a[2], bz0), z1 = Math.min(b[2], bz1);
        const n = Math.min(4200, Math.round(Math.max(0, x1 - x0) * Math.max(0, z1 - z0) * (opts.tuftDensity ?? 0.7) * BUILD.foliage));
        for (let i = 0; i < n; i++) {
          const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0), y = b[1], patch = vnoise(x * 0.22, 1.5, z * 0.22);
          if (patch < 0.36 || G.inside(x, y + 0.015, z) || G.inside(x, y + 0.3, z) || G.inside(x + 0.2, y + 0.1, z) || G.inside(x - 0.2, y + 0.1, z)) continue;
          if (opts.flowers && rnd() < opts.flowers * (patch > 0.6 ? 2 : 0.6)) blooms.push([x, y, z, Math.floor(rnd() * 4)]); else lawn.push([x, y, z, Math.floor(rnd() * 4)]);
        }
      }
    }
    const field = (pts, tex, color, s) => { if (!pts.length) return; const m = new THREE.Mesh(spriteField(pts, rnd, s), pixMat({ tex: getTexture(tex), color, cut: true, double: true, flatLit: true, wind: [0.045, 16] })); m.matrixAutoUpdate = false; group.add(m); };
    field(lawn, 'tufts', opts.tuft || '#74c654', opts.tuftH || 0.42); field(blooms, 'blooms', '#ffffff', 0.42);
    // ---- jump pad rings: square frames that float upwards
    const ringMat = new THREE.MeshBasicMaterial({ color: '#8dfaff', transparent: true, opacity: 0.55, depthWrite: false });
    const padRings = [];
    for (const p of world.pads) {
      const g = new THREE.TorusGeometry(0.86, 0.045, 4, 4); g.rotateZ(Math.PI / 4);
      const ring = new THREE.Mesh(g, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set((p.min[0] + p.max[0]) / 2, p.max[1] + 0.2, (p.min[2] + p.max[2]) / 2);
      ring.userData.baseY = p.max[1] + 0.2;
      group.add(ring); padRings.push(ring);
    }
    // ---- for the renderer: what casts sun shadows, and a light probe for players, guns and props
    let y1 = 6; for (const b of caster) y1 = Math.max(y1, Math.min(25, b[1][1]));
    group.userData.sun = { boxes: caster, oboxes: casterOb, sunOff, bounds: { x0: bx0 - 8, x1: bx1 + 8, z0: bz0 - 8, z1: bz1 + 8, y1 } };
    const cells = new Map(), S = cached.env.occSky;
    group.userData.probe = (x, y, z) => {
      const k = Math.round(x) + ',' + Math.round(y * 0.8) + ',' + Math.round(z); let v = cells.get(k);
      if (!v) cells.set(k, v = [skyAt(S, x, y, z), lampsAt(S, lamps, [x, y, z])]);
      return v;
    };
    const sl = Math.hypot(...sunOff), sd = sunOff.map(v => v / sl);
    group.userData.sunAt = (x, y, z) => !S.blocked(x, y, z, sd[0], sd[1], sd[2], 90);
    scene.add(group);
    return { group, padRings };
  }
  // extra visual boxes added after finalize (Hollow Pines plants its woods once the bot routes are known)
  function late(group, fill) {
    const own = {}, bk = (m) => own[m] || (own[m] = new GeoBucket(MAT_DEFS[m])), sun = group.userData.sun;
    fill((a, b, m) => { bk(m).addBox(a, b); sun.boxes.push([a, b]); }, (c, h, y, m) => { bk(m).addOBox(c, h, y); sun.oboxes.push([c, h, y]); });
    const far = () => true; far.shade = (P, n) => (n[1] < 0 ? 0.8 : 1);
    for (const [name, b] of Object.entries(own)) { const arr = buildFaces(b.faces, { hide: null, far }, 4); if (arr.idx.length) group.add(meshFor(name, arr)); }
  }

  return { B, wall, stairs, car, truck, atruck, furnish, tree, palm, pad, afkBox, perimeter, finalize, late, scenery };
}

// Nav graph: `half` nodes (keys starting with 'a_') are mirrored to 'b_' by 180° rotation,
// `centre` nodes are used as-is. Same-level nodes with a clear walking line are auto-linked.
export function buildNav(world, { half, centre = {}, links = [], oneWay = [], maxLink = 13, noAuto = [], mirror = null }) {
  const twin = (p) => mirror === 'z' ? [p[0], p[1], -p[2]] : tp(2, p);
  const nodes = [], index = {};
  for (const [k, p] of Object.entries(half)) {
    index[k] = nodes.length; nodes.push({ id: k, p: [...p], links: [] });
    const kb = 'b' + k.slice(1);
    index[kb] = nodes.length; nodes.push({ id: kb, p: twin(p), links: [] });
  }
  for (const [k, p] of Object.entries(centre)) { index[k] = nodes.length; nodes.push({ id: k, p: [...p], links: [] }); }
  const link = (a, b) => { if (a == null || b == null) return; if (!nodes[a].links.includes(b)) nodes[a].links.push(b); };
  const both = (a, b) => {
    if (a.startsWith('a_') || b.startsWith('a_')) for (const pre of ['a', 'b']) {
      const ka = a.startsWith('a_') ? pre + a.slice(1) : a, kb = b.startsWith('a_') ? pre + b.slice(1) : b;
      link(index[ka], index[kb]); link(index[kb], index[ka]);
    } else { link(index[a], index[b]); link(index[b], index[a]); }
  };
  for (const [a, b] of links) both(a, b);
  for (const [a, b] of oneWay) for (const pre of ['a', 'b']) link(index[a.startsWith('a_') ? pre + a.slice(1) : a], index[b.startsWith('a_') ? pre + b.slice(1) : b]);
  const skip = (id) => noAuto.some(s => id.includes(s));
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i].p, b = nodes[j].p;
    if (Math.abs(a[1] - b[1]) > 0.45) continue;
    const d = Math.hypot(a[0] - b[0], a[2] - b[2]);
    if (d > maxLink || d < 0.01) continue;
    if (skip(nodes[i].id) || skip(nodes[j].id)) continue;
    let ok = true;
    for (const h of [0.3, 0.9, 1.5]) {
      for (const off of [-0.35, 0.35]) {
        const nx = -(b[2] - a[2]) / d * off, nz = (b[0] - a[0]) / d * off;
        if (!world.lineOfSight([a[0] + nx, a[1] + h, a[2] + nz], [b[0] + nx, b[1] + h, b[2] + nz], true)) { ok = false; break; }
      }
      if (!ok) break;
    }
    if (ok) { link(i, j); link(j, i); }
  }
  return { nodes, index };
}

export function mirrorList(list, mirror = null) { const out = []; for (const s of list) { out.push([...s]); out.push(mirror === 'z' ? [s[0], s[1], -s[2]] : tp(2, s)); } return out; }
