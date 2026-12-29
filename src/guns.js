// Every gun in the game as pixel boxes: first-person models (with hands and moving parts), the same
// guns for other players' hands and the menus, the melee weapons and the throwables.
// A gun is built for one exact set of attachments: a fitted part replaces the piece it stands in for (attparts.js
// draws it), so a gun with five parts on it costs no more to draw than a plain one.
import * as THREE from 'three';
import { mergeByMaterial } from './merge.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pixMat, rgb } from './gfx.js';
import { boxGeo, tubeGeo, paintGeo, propMat, CLOTH, PLATE, GLOW, VISOR, METAL, WOOD, PLAIN, TINTED, POLYMER, STEEL, lift, gloveOf } from './pixbox.js';
import { PARTS, PART_COLOURS } from './attparts.js';
import { cleanAtt, attOf } from './attachments.js';

// ------------------------------------------------------------------ materials
// first-person light, shared by all gun materials: where you stand (occlusion, sky, lamps, sun) and
// which way you face, so the gun is lit like the world around you
export const VML = { uProbe: { value: new THREE.Vector4(1, 1, 0, 1) }, uNRot: { value: new THREE.Matrix3() }, uFlash: { value: new THREE.Vector3() }, uBlast: { value: new THREE.Vector4() } };
const vm = (o = {}) => { const m = pixMat({ detail: true, vcol: true, noShadow: true, noFog: true, ...o }); Object.assign(m.uniforms, VML); return m; };
const FACTORY = { poly: '#3d4553', metal: '#737e93' }, ARMS = { sleeve: '#56657f', glove: '#c98d52' };
const VM = { rest: vm(), poly: vm({ finish: true, color: FACTORY.poly }), metal: vm({ finish: true, color: FACTORY.metal }), sleeve: vm({ color: ARMS.sleeve }), glove: vm({ color: ARMS.glove }), accent: vm(), lens: vm({ opacity: 0.13, noDepth: true }) };
const beams = {};
export const beamMat = (c = '#ff4a3a') => beams[c] || (beams[c] = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));

// weapon finishes: 16 x 16 pixel patterns
const texCache = {};
export function finishTex(kind, tint) {
  const key = kind + (tint || '');
  if (texCache[key]) return texCache[key];
  const c = document.createElement('canvas'); c.width = c.height = 16;
  const g = c.getContext('2d'), h = (x, y) => { const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return v - Math.floor(v); };
  const put = (f) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { g.fillStyle = f(x, y); g.fillRect(x, y, 1, 1); } };
  if (kind === 'carbon') put((x, y) => (((x >> 1) + (y >> 1)) % 2 ? (y % 2 ? '#3c424e' : '#4a515f') : (y % 2 ? '#262a33' : '#2e333d')));
  else if (kind === 'tiger') put((x, y) => { const w = (x + Math.round(Math.sin(y * 0.8) * 1.6) + (y >> 2)) % 8; return w < 2 || (w === 2 && h(x, y) < 0.4) ? '#1d1712' : y % 5 === 0 ? '#ffb14f' : '#f08a2a'; });
  else if (kind === 'digital') { const cols = tint ? ['#1f3315', '#35591c', tint, '#15230d'] : ['#2f6fc0', '#1f4f90', '#7cc6ff', '#17325c']; put((x, y) => cols[Math.floor(h(x >> 1, y >> 1) * 4)]); }
  else if (kind === 'magma') put((x, y) => { const v = Math.abs(Math.sin(x * 0.9 + Math.sin(y * 0.7) * 2) + Math.cos(y * 0.9 + x * 0.35)); return v < 0.22 ? '#ffd24a' : v < 0.42 ? '#ff7a1c' : v < 0.6 ? '#a52f10' : h(x, y) < 0.3 ? '#2a1712' : '#1c0f0c'; });
  else if (kind === 'hazard') put((x, y) => ((x + y) % 8 < 4 ? ((x + y) % 8 === 0 ? '#ffe36b' : '#ffcf1f') : '#22242c'));
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.NoColorSpace;
  return (texCache[key] = t);
}
// the same finish for a gun in somebody else's hands: read by the shader for the polymer and steel parts
const looks = new Map();
export function finishLook(f) {
  const id = f ? f.id : 'factory'; if (looks.has(id)) return looks.get(id);
  const plain = id === 'factory', tex = !plain && f.tex, glow = plain ? 0 : f.tex === 'magma' ? 0.45 : f.shiny ? 0.3 : 0;
  const L = { poly: rgb(plain ? FACTORY.poly : f.poly), metal: rgb(plain ? FACTORY.metal : f.metal), tex: tex ? finishTex(f.tex, f.tint) : null, glow: new THREE.Vector2(glow || (f && f.glow && !plain ? 0.25 : 0), glow) };
  looks.set(id, L); return L;
}
// recolour the first-person guns for a weapon finish
export let finishNow = 'factory';
export function applyFinish(f) {
  const plain = !f || f.id === 'factory'; finishNow = plain ? 'factory' : f.id;
  for (const k of ['poly', 'metal']) {
    const u = VM[k].uniforms, tex = !plain && k === 'poly' && f.tex;
    u.uColor.value.copy(rgb(plain ? FACTORY[k] : tex ? '#ffffff' : f[k]));
    u.uFinK.value = tex ? 1 : 0; if (tex) u.uFin.value = finishTex(f.tex, f.tint);
    u.uEmis.value = plain ? 0 : f.tex === 'magma' ? 0.45 : f.shiny ? 0.3 : f.glow && k === 'poly' ? 0.25 : 0;
  }
}
// the coloured stripes on your own guns and sleeves
export function applyAccent(c) { VM.accent.uniforms.uColor.value.copy(rgb(c)); }
// sleeves and gloves follow your character skin
export function applySkinArms(sk) {
  VM.sleeve.uniforms.uColor.value.copy(rgb(sk ? lift(sk.suit, 0.32) : ARMS.sleeve)); VM.glove.uniforms.uColor.value.copy(rgb(sk ? gloveOf(sk) : ARMS.glove));
}

// ------------------------------------------------------------------ building blocks
let TPX = 88;        // texels per model unit; coarser for guns seen in other players' hands
let PROP = false;    // true while building a world prop: one vertex-coloured material, finishes done in the shader
let BEAM = 4;        // how far a laser reaches: past the end of your view in first person, a stub in the menus
const tint = (p) => (p.m && !PROP ? '#ffffff' : p.c);
const matOf = (p) => (PROP ? propMat() : p.m || VM.rest);
function piece(parent, geo, p) { const m = new THREE.Mesh(geo, matOf(p)); parent.add(m); return m; }
function box(parent, w, h, d, p, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (PROP && Math.max(Math.min(w, h), Math.min(h, d), Math.min(w, d)) < 0.0062) return new THREE.Object3D();   // hair-thin details are not worth drawing across the map
  const m = piece(parent, boxGeo(w, h, d, tint(p), p.k, TPX), p); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); if (p.k === VISOR) m.userData.lens = true; return m;
}
function cylZ(parent, r, len, p, x, y, z, seg = 8) { const m = piece(parent, tubeGeo(r, len, tint(p), p.k, TPX, seg <= 6 ? 6 : 8), p); m.position.set(x, y, z); return m; }
function cylX(parent, r, len, p, x, y, z, seg = 8) { const m = cylZ(parent, r, len, p, x, y, z, seg); m.rotation.y = Math.PI / 2; return m; }
function cylY(parent, r, len, p, x, y, z, seg = 8) { const m = cylZ(parent, r, len, p, x, y, z, seg); m.rotation.x = Math.PI / 2; return m; }
const handGroup = (parent) => { const g = new THREE.Group(); g.userData.hand = true; parent.add(g); return g; };
const bead = (parent, r, p, x, y, z) => box(parent, r * 1.8, r * 1.8, r * 1.8, p, x, y, z);
function ringZ(parent, R, r, p, x, y, z) { const b = new THREE.TorusGeometry(R, r, 4, 8), g = b.toNonIndexed(); b.dispose(); g.computeVertexNormals(); paintGeo(g, tint(p), p.k, TPX, [R, r * 3, r]); const m = piece(parent, g, p); m.position.set(x, y, z); return m; }

export function palette(accent) {
  return {
    poly: { m: VM.poly, c: FACTORY.poly, k: METAL }, metal: { m: VM.metal, c: FACTORY.metal, k: METAL }, dark: { c: '#2b303b', k: METAL }, grey: { c: '#9aa5b8', k: METAL },
    accent: { c: accent, k: PLATE }, glove: { m: VM.glove, c: ARMS.glove, k: CLOTH }, sleeve: { m: VM.sleeve, c: ARMS.sleeve, k: CLOTH }, cuff: { c: accent, k: PLATE },
    lens: { m: VM.lens, c: '#a8e4ff', k: VISOR }, dot: { c: '#ff3b4b', k: GLOW }, blade: { c: '#e3ebf5', k: METAL }, brass: { c: '#eab54b', k: METAL }, shell: { c: '#e0442f', k: PLATE }, wood: { c: '#b06f3d', k: WOOD },
    olive: { c: '#5b7340', k: PLATE }, claw: { c: '#f3ecd2', k: PLAIN }, ember: { c: '#ff6a2c', k: GLOW }, lens2: { m: VM.lens, c: '#eaf7ff', k: VISOR },
    ...Object.fromEntries(Object.entries(PART_COLOURS({ CLOTH, PLATE, GLOW, METAL, WOOD, PLAIN })).map(([n, [c, k]]) => [n, { c, k }])),
  };
}
// the palette for guns in the world: accents take the owner's colour, polymer and steel their finish, all in the shader
function worldPalette() {
  const P = palette('#ffffff'); P.accent = { c: '#ffffff', k: PLATE + TINTED }; P.poly = { c: '#ffffff', k: METAL + POLYMER }; P.metal = { c: '#ffffff', k: METAL + STEEL }; P.lens2 = { c: '#cfe6f2', k: PLATE }; return P;
}
function grenadeParts(g, P) {
  box(g, 0.07, 0.084, 0.07, P.olive); box(g, 0.082, 0.05, 0.054, P.olive); box(g, 0.054, 0.05, 0.082, P.olive); box(g, 0.086, 0.012, 0.086, P.ember, 0, 0.004, 0);
  box(g, 0.034, 0.026, 0.034, P.metal, 0, 0.054, 0); box(g, 0.014, 0.075, 0.012, P.grey, 0.036, 0.026, 0, 0, 0, 0.22); box(g, 0.006, 0.026, 0.026, P.brass, -0.026, 0.06, 0);
}
// smoke: a grey can with a green band. flash: a slim steel tube with holes and a yellow band
function smokeParts(g, P) {
  cylY(g, 0.034, 0.1, { c: '#aeb7c4', k: METAL }, 0, 0, 0); cylY(g, 0.0365, 0.024, { c: '#43c46b', k: PLATE }, 0, 0.012, 0); cylY(g, 0.0365, 0.01, { c: '#5a6477', k: METAL }, 0, -0.046, 0);
  box(g, 0.032, 0.022, 0.032, P.dark, 0, 0.06, 0); box(g, 0.014, 0.072, 0.012, P.grey, 0.036, 0.032, 0, 0, 0, 0.2); box(g, 0.006, 0.026, 0.026, P.brass, -0.026, 0.066, 0);
}
function flashParts(g, P) {
  cylY(g, 0.026, 0.108, { c: '#dfe6f0', k: METAL }, 0, 0, 0); cylY(g, 0.031, 0.018, P.dark, 0, 0.05, 0); cylY(g, 0.031, 0.018, P.dark, 0, -0.05, 0); cylY(g, 0.0285, 0.016, { c: '#ffd23e', k: GLOW }, 0, 0.022, 0);
  for (const s of [-1, 1]) for (const y of [-0.026, -0.004]) { box(g, 0.014, 0.012, 0.055, P.dark, s * 0.001, y, 0); box(g, 0.055, 0.012, 0.014, P.dark, 0, y, s * 0.001); }
  box(g, 0.028, 0.022, 0.028, P.dark, 0, 0.066, 0); box(g, 0.012, 0.07, 0.012, P.grey, 0.032, 0.034, 0, 0, 0, 0.2);
}
function discParts(g, P, r) { cylY(g, r, 0.016, P.accent, 0, 0, 0); cylY(g, r * 0.55, 0.022, P.dark, 0, 0, 0); box(g, r * 0.36, 0.028, r * 0.36, { c: '#ffffff', k: GLOW }); }

// forearm + cuff between the hand and an elbow that sits off screen
function arm(parent, P, hand, elbow) {
  const g = new THREE.Group(), a = new THREE.Vector3(...hand), b = new THREE.Vector3(...elbow), len = a.distanceTo(b);
  const fore = piece(g, boxGeo(0.07, 0.07, len, tint(P.sleeve), P.sleeve.k, TPX), P.sleeve); fore.position.copy(a).add(b).multiplyScalar(0.5); fore.lookAt(b);
  const cuff = piece(g, boxGeo(0.08, 0.08, 0.034, tint(P.cuff), P.cuff.k, TPX), P.cuff); cuff.position.copy(a).lerp(b, 0.16); cuff.lookAt(b);
  parent.add(g);
  return g;
}

// ------------------------------------------------------------------ fitting attachments
// the drawing kit attparts.js works with: boxes and tubes around a point, turned any way
function drawKit(parent, P, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.Group(), C = (c) => P[c] || P.dark; g.position.set(x, y, z); g.rotation.set(rx, ry, rz); parent.add(g);
  return { g, b: (w, h, d, c, ...a) => box(g, w, h, d, C(c), ...a), z: (R, l, c, x = 0, y = 0, z = 0, n) => cylZ(g, R, l, C(c), x, y, z, n), x: (R, l, c, x = 0, y = 0, z = 0, n) => cylX(g, R, l, C(c), x, y, z, n),
    y: (R, l, c, x = 0, y = 0, z = 0, n) => cylY(g, R, l, C(c), x, y, z, n), r: (R, t, c, x = 0, y = 0, z = 0) => ringZ(g, R, t, C(c), x, y, z), at: (...a) => drawKit(g, P, ...a) };
}
const mark = (g, slot) => g.traverse(o => { if (o.isMesh) o.userData.part = slot; });
const _bm = new THREE.Matrix4();
function bake(g, into) {   // hand the finished pieces to the gun itself, so they merge with its own
  into.updateMatrixWorld(true); _bm.copy(into.matrixWorld).invert(); const list = []; g.traverse(o => { if (o.isMesh) list.push(o); });
  for (const o of list) { o.matrix.multiplyMatrices(_bm, o.matrixWorld).decompose(o.position, o.quaternion, o.scale); into.add(o); }
  into.remove(g);
}
// { slot: { id, look } } for what is fitted
// att.plain: the ordinary black silencer instead of the gun's own fancy one (Plant & Defuse, where everybody's guns are the same)
const PLAIN_SUPP = ['can', 'dark', 'grey'];
function fitOf(gun, att) { const F = {}, a = cleanAtt(gun, att); for (const s in a) { const k = attOf(gun, a[s]); F[s] = { id: k.id, look: att.plain && k.id === 'supp' ? PLAIN_SUPP : k.look }; } return F; }
const ownBrake = (F) => !F.muzzle || F.muzzle.id === 'spike';     // does the gun keep its own muzzle brake?
const under = (F) => !!F.grip && F.grip.id !== 'laser';           // something hanging under the handguard?
// A = where things go on this gun: by/bz barrel start, L its length, bare = barrel end without a brake, side / under / sight / mag / stock / core
function fitParts(m, P, F, A) {
  const put = (slot, kind, parent, o, ...at) => { const [name, ...args] = F[slot].look, q = drawKit(parent, P, ...at), out = PARTS[kind][name](q, o, ...args), k = o.k || 1; q.g.scale.setScalar(k); mark(q.g, slot); if (q.beam) for (let i = 1; i < 4; i++) q.beam[i] *= k; m.beamAt = q.beam ? [q.beam[0], at[0] + q.beam[1], at[1] + q.beam[2], at[2] + q.beam[3]] : m.beamAt; bake(q.g, parent); return out; };
  if (F.barrel) m.muzzle.position.z = A.bz - put('barrel', 'barrel', m.g, { L: A.L }, 0, A.by, A.bz);
  else if (!ownBrake(F)) m.muzzle.position.z = A.bare;
  if (F.muzzle) { const z = m.muzzle.position.z, len = put('muzzle', 'muzzle', m.g, {}, 0, A.by, z); m.muzzle.position.z = z - len; }
  if (F.sight) { const S = A.sight; put('sight', 'sight', S.slide ? m.slide : m.g, { r: S.r }, 0, S.y, S.z); m.ads.y = -S.y * m.scale; }
  if (under(F)) put('grip', 'grip', A.pump ? m.pump : m.g, { k: A.grip ? 1.05 : 1.22 }, 0, A.under[0], A.under[1]);   // hung a little larger than life, so they read at a glance
  else if (F.grip) put('grip', 'laser', m.g, { k: A.grip ? 1 : 1.25 }, ...A.side);
  if (F.mag && m.mag) { const M = A.mag; put('mag', 'mag', m.mag, M, M.x || 0, M.y, M.z, M.t || 0); }
  if (F.stock) put('stock', 'stock', m.g, { L: A.stock[2], small: !!A.grip, g: A.grip && { ...A.grip, y: A.grip.y - A.stock[0], z: A.grip.z - A.stock[1] } }, 0, A.stock[0], A.stock[1]);
  if (F.core) put('core', 'core', m.g, { k: A.grip ? 1 : 1.25 }, ...A.core);
  if (m.beamAt && !PROP) { const [c, x, y, z] = m.beamAt, b = new THREE.Mesh(new THREE.BoxGeometry(0.0032, 0.0032, BEAM), beamMat(c)); b.position.set(x, y, z - BEAM / 2); b.userData.keep = true; b.userData.beam = true; m.g.add(b); }
  m.fit = F; return m;
}

// ------------------------------------------------------------------ rifle
function buildRifle(P, F = {}) {
  const g = new THREE.Group();
  box(g, 0.074, 0.068, 0.34, P.metal, 0, 0.034, -0.06);              // upper receiver
  box(g, 0.068, 0.05, 0.25, P.poly, 0, -0.022, -0.03);               // lower receiver
  box(g, 0.002, 0.022, 0.05, P.dark, 0.038, 0.04, -0.04);            // ejection port
  box(g, 0.082, 0.074, 0.29, P.poly, 0, 0.03, -0.375);               // handguard
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) box(g, 0.004, 0.018, 0.035, P.dark, s * 0.041, 0.03, -0.29 - i * 0.055);
  box(g, 0.084, 0.012, 0.2, P.accent, 0, -0.002, -0.38);             // accent band
  if (!F.barrel) cylZ(g, 0.013, 0.16, P.metal, 0, 0.032, -0.6);      // barrel
  if (!F.barrel && ownBrake(F)) { cylZ(g, 0.021, 0.065, P.dark, 0, 0.032, -0.69, 8); for (const s of [-1, 1]) box(g, 0.006, 0.01, 0.03, P.grey, s * 0.02, 0.032, -0.69); }   // muzzle brake
  box(g, 0.03, 0.012, 0.52, P.dark, 0, 0.076, -0.2);                 // top rail
  for (let i = 0; i < 18; i++) box(g, 0.034, 0.006, 0.01, P.metal, 0, 0.083, -0.43 + i * 0.027);
  if (!F.sight) {                                                     // red-dot sight
    box(g, 0.042, 0.016, 0.075, P.poly, 0, 0.09, -0.05);
    box(g, 0.008, 0.044, 0.05, P.poly, -0.024, 0.12, -0.05); box(g, 0.008, 0.044, 0.05, P.poly, 0.024, 0.12, -0.05);
    box(g, 0.056, 0.008, 0.05, P.poly, 0, 0.145, -0.05); box(g, 0.04, 0.036, 0.002, P.lens, 0, 0.121, -0.04);
    bead(g, 0.0022, P.dot, 0, 0.121, -0.041); box(g, 0.056, 0.004, 0.05, P.accent, 0, 0.15, -0.05);
  }
  const mag = new THREE.Group(); g.add(mag);
  if (!F.mag) {                                                       // magazine (curved)
    box(mag, 0.044, 0.1, 0.072, P.metal, 0, -0.09, -0.1, 0.12); box(mag, 0.044, 0.08, 0.068, P.metal, 0, -0.17, -0.086, 0.32);
    box(mag, 0.046, 0.012, 0.072, P.accent, 0, -0.21, -0.072, 0.32);
  }
  box(g, 0.058, 0.03, 0.085, P.poly, 0, -0.045, -0.1);                // mag well
  box(g, 0.044, 0.11, 0.05, P.poly, 0, -0.09, 0.06, -0.3);           // pistol grip
  box(g, 0.008, 0.006, 0.07, P.metal, 0, -0.062, -0.01);             // trigger guard
  box(g, 0.006, 0.024, 0.008, P.metal, 0, -0.05, 0.0, -0.2);         // trigger
  if (!F.stock) {
    cylZ(g, 0.016, 0.11, P.metal, 0, 0.03, 0.18);                    // buffer tube
    box(g, 0.054, 0.085, 0.13, P.poly, 0, 0.012, 0.28);              // stock
    box(g, 0.05, 0.02, 0.1, P.poly, 0, 0.064, 0.27);                 // cheek rest
    box(g, 0.058, 0.096, 0.022, P.accent, 0, 0.01, 0.35);            // butt pad
  }
  if (!under(F)) box(g, 0.03, 0.07, 0.035, P.poly, 0, -0.035, -0.4); // foregrip
  const charge = box(g, 0.034, 0.012, 0.022, P.grey, 0, 0.07, 0.1);  // charging handle
  charge.userData.keep = true;
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.032, -0.73); g.add(muzzle);
  const eject = new THREE.Object3D(); eject.position.set(0.04, 0.04, -0.04); g.add(eject);
  const right = handGroup(g);
  box(right, 0.062, 0.075, 0.075, P.glove, 0.002, -0.095, 0.065, -0.3);
  box(right, 0.066, 0.022, 0.06, P.glove, 0.004, -0.06, 0.025, 0.2);
  arm(right, P, [0.01, -0.12, 0.1], [0.07, -0.22, 0.42]);
  const left = handGroup(g);
  box(left, 0.06, 0.06, 0.075, P.glove, -0.008, -0.06, -0.4);
  box(left, 0.07, 0.02, 0.06, P.glove, -0.01, -0.005, -0.38, 0, 0, -0.5);
  arm(left, P, [-0.02, -0.08, -0.38], [-0.16, -0.22, -0.12]);
  return fitParts({ g, muzzle, eject, mag, charge, left, slide: null,
    hip: new THREE.Vector3(0.14, -0.13, -0.32), ads: new THREE.Vector3(0, -0.0775, -0.22), scale: 0.64 }, P, F,
  { by: 0.032, bz: -0.52, L: 0.2, bare: -0.68, side: [-0.041, 0.03, -0.44], under: [-0.007, -0.4], sight: { y: 0.1211, z: -0.05, r: 0.038 }, mag: { y: -0.05, z: -0.104, t: 0.14, w: 0.044, h: 0.165, d: 0.072 }, stock: [0.026, 0.12, 0.24], core: [-0.037, 0.034, -0.05] });
}

// ------------------------------------------------------------------ sniper
function buildSniper(P, F = {}) {
  const g = new THREE.Group();
  box(g, 0.07, 0.072, 0.46, P.metal, 0, 0.03, -0.04);                 // receiver
  box(g, 0.072, 0.02, 0.4, P.accent, 0, -0.012, -0.06);                // accent chassis line
  box(g, 0.078, 0.07, 0.3, P.poly, 0, 0.025, -0.36);                   // handguard
  for (let i = 0; i < 5; i++) for (const sd of [-1, 1]) box(g, 0.004, 0.02, 0.03, P.dark, sd * 0.039, 0.03, -0.25 - i * 0.05);
  if (!F.barrel) {
    cylZ(g, 0.012, 0.5, P.metal, 0, 0.03, -0.72);                      // barrel
    for (let i = 0; i < 4; i++) box(g, 0.004, 0.004, 0.42, P.dark, Math.cos(i * 1.57) * 0.0115, 0.03 + Math.sin(i * 1.57) * 0.0115, -0.74);
    if (ownBrake(F)) { cylZ(g, 0.022, 0.09, P.dark, 0, 0.03, -1.0, 8); for (const sd of [-1, 1]) box(g, 0.008, 0.012, 0.05, P.grey, sd * 0.021, 0.03, -1.0); }   // muzzle brake
  }
  if (!F.sight) {                                                      // scope
    cylZ(g, 0.022, 0.34, P.poly, 0, 0.115, -0.08, 16); cylZ(g, 0.034, 0.09, P.poly, 0, 0.115, -0.29, 16); cylZ(g, 0.03, 0.07, P.poly, 0, 0.115, 0.12, 16);
    cylZ(g, 0.03, 0.004, P.lens, 0, 0.115, -0.337, 16); cylZ(g, 0.026, 0.004, P.lens, 0, 0.115, 0.157, 16);
    box(g, 0.026, 0.03, 0.026, P.accent, 0, 0.148, -0.08); box(g, 0.03, 0.026, 0.026, P.poly, 0.033, 0.115, -0.08);
    for (const z of [-0.17, 0.02]) box(g, 0.05, 0.05, 0.03, P.dark, 0, 0.085, z);   // rings
  }
  // magazine + grip + trigger
  const mag = new THREE.Group(); g.add(mag);
  if (!F.mag) { box(mag, 0.05, 0.09, 0.09, P.metal, 0, -0.065, -0.07); box(mag, 0.052, 0.012, 0.092, P.accent, 0, -0.11, -0.07); }
  box(g, 0.044, 0.11, 0.05, P.poly, 0, -0.08, 0.1, -0.3);
  box(g, 0.008, 0.006, 0.07, P.metal, 0, -0.04, 0.04);
  box(g, 0.006, 0.022, 0.008, P.metal, 0, -0.028, 0.05, -0.2);
  if (!F.stock) {                                                      // skeleton stock
    box(g, 0.05, 0.03, 0.3, P.poly, 0, 0.04, 0.33); box(g, 0.05, 0.03, 0.26, P.poly, 0, -0.04, 0.35, 0.18);
    box(g, 0.054, 0.12, 0.03, P.accent, 0, 0.0, 0.49); box(g, 0.046, 0.025, 0.12, P.grey, 0, 0.066, 0.36);   // cheek riser
  }
  if (!under(F) && !F.barrel) for (const sd of [-1, 1]) box(g, 0.01, 0.01, 0.2, P.metal, sd * 0.022, -0.02, -0.55);   // folded bipod
  // bolt (pivots around the bore axis, slides back)
  const bolt = new THREE.Group(); bolt.position.set(0, 0.04, 0.1); g.add(bolt);
  box(bolt, 0.055, 0.012, 0.012, P.grey, 0.04, 0, 0);
  bead(bolt, 0.014, P.accent, 0.07, -0.004, 0.0);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.03, -1.05); g.add(muzzle);
  const eject = new THREE.Object3D(); eject.position.set(0.04, 0.05, 0.02); g.add(eject);
  const right = handGroup(g);
  box(right, 0.062, 0.075, 0.075, P.glove, 0.002, -0.085, 0.105, -0.3);
  arm(right, P, [0.01, -0.11, 0.14], [0.07, -0.22, 0.46]);
  const left = handGroup(g);
  box(left, 0.07, 0.05, 0.08, P.glove, 0, -0.025, -0.4);
  arm(left, P, [-0.02, -0.05, -0.4], [-0.16, -0.21, -0.14]);
  return fitParts({ g, muzzle, eject, mag, charge: null, slide: null, left, bolt,
    hip: new THREE.Vector3(0.15, -0.13, -0.36), ads: new THREE.Vector3(0, -0.0736, -0.24), scale: 0.64 }, P, F,
  { by: 0.03, bz: -0.51, L: 0.5, bare: -0.97, side: [-0.039, 0.03, -0.43], under: [-0.01, -0.44], sight: { y: 0.115, z: -0.06, r: 0.049 }, mag: { y: -0.02, z: -0.07, w: 0.05, h: 0.09, d: 0.09 }, stock: [0.03, 0.19, 0.31], core: [-0.035, 0.036, -0.02] });
}

// ------------------------------------------------------------------ pistol
function buildPistol(P, F = {}) {
  const g = new THREE.Group();
  const slide = new THREE.Group(); g.add(slide);
  box(slide, 0.042, 0.045, 0.215, P.metal, 0, 0.035, -0.06);
  box(slide, 0.044, 0.004, 0.15, P.accent, 0, 0.059, -0.07);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) box(slide, 0.003, 0.03, 0.006, P.dark, s * 0.022, 0.035, 0.02 + i * 0.011 - 0.03);
  box(slide, 0.002, 0.018, 0.04, P.dark, 0.022, 0.04, -0.05);         // ejection port
  if (!F.sight) {
    box(slide, 0.006, 0.012, 0.008, P.dark, 0, 0.063, -0.155); bead(slide, 0.0022, P.dot, 0, 0.066, -0.151);   // front sight
    box(slide, 0.008, 0.012, 0.008, P.dark, -0.011, 0.063, 0.035); box(slide, 0.008, 0.012, 0.008, P.dark, 0.011, 0.063, 0.035);   // rear sight
  }
  if (!F.barrel) cylZ(g, 0.009, 0.02, P.dark, 0, 0.035, -0.17, 10);    // barrel crown
  box(g, 0.04, 0.03, 0.19, P.poly, 0, 0.0, -0.055);                    // frame
  box(g, 0.036, 0.008, 0.06, P.dark, 0, -0.018, -0.12);                // rail
  box(g, 0.04, 0.125, 0.055, P.poly, 0, -0.072, 0.03, -0.24);         // grip
  for (let i = 0; i < 4; i++) box(g, 0.042, 0.006, 0.04, P.dark, 0, -0.04 - i * 0.022, 0.03 + i * 0.005, -0.24);
  const mag = new THREE.Group(); g.add(mag);
  box(mag, 0.03, 0.11, 0.04, P.metal, 0, -0.07, 0.03, -0.24);
  if (!F.mag) box(mag, 0.044, 0.014, 0.058, P.accent, 0, -0.135, 0.046, -0.24);
  box(g, 0.008, 0.006, 0.055, P.poly, 0, -0.03, -0.02);                // trigger guard
  box(g, 0.006, 0.022, 0.008, P.metal, 0, -0.02, -0.01, -0.2);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.035, -0.19); g.add(muzzle);
  const eject = new THREE.Object3D(); eject.position.set(0.025, 0.045, -0.05); g.add(eject);
  const right = handGroup(g);
  box(right, 0.06, 0.08, 0.07, P.glove, 0.006, -0.075, 0.04, -0.24);
  arm(right, P, [0.01, -0.12, 0.07], [0.06, -0.22, 0.38]);
  const left = handGroup(g);
  box(left, 0.05, 0.075, 0.065, P.glove, -0.03, -0.08, 0.035, -0.24, 0, 0.15);
  arm(left, P, [-0.035, -0.12, 0.06], [-0.15, -0.23, 0.3]);
  return fitParts({ g, muzzle, eject, mag, charge: null, slide, left,
    hip: new THREE.Vector3(0.13, -0.12, -0.3), ads: new THREE.Vector3(0, -0.0422, -0.33), scale: 0.64 }, P, F,
  { by: 0.035, bz: -0.166, L: 0.022, bare: -0.18, side: [-0.021, -0.004, -0.11], under: [-0.022, -0.12], sight: { y: 0.093, z: -0.01, r: 0.034, slide: true }, mag: { y: -0.124, z: 0.043, t: -0.24, w: 0.036, h: 0.034, d: 0.048 }, stock: [0.006, 0.04, 0.17], core: [-0.0215, 0.0, -0.03], grip: { y: -0.072, z: 0.03, t: -0.24, w: 0.04, h: 0.125, d: 0.055 } });
}

// ------------------------------------------------------------------ SMG (Hornet)
function buildSmg(P, F = {}) {
  const g = new THREE.Group();
  box(g, 0.07, 0.078, 0.3, P.metal, 0, 0.032, -0.1);                  // receiver
  box(g, 0.072, 0.03, 0.26, P.poly, 0, -0.022, -0.08);                // lower
  box(g, 0.074, 0.012, 0.17, P.accent, 0, 0.075, -0.11);             // top accent
  box(g, 0.002, 0.02, 0.045, P.dark, 0.036, 0.04, -0.07);            // ejection port
  box(g, 0.078, 0.062, 0.16, P.poly, 0, 0.03, -0.31);                // barrel shroud
  for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) box(g, 0.004, 0.026, 0.022, P.dark, sd * 0.04, 0.03, -0.26 - i * 0.042);
  if (!F.barrel) {
    cylZ(g, 0.012, 0.08, P.metal, 0, 0.034, -0.43);
    if (ownBrake(F)) { cylZ(g, 0.019, 0.05, P.dark, 0, 0.034, -0.48, 8); for (const sd of [-1, 1]) box(g, 0.006, 0.008, 0.026, P.grey, sd * 0.019, 0.034, -0.48); }   // compensator
  }
  if (!F.sight) { box(g, 0.036, 0.012, 0.05, P.poly, 0, 0.082, -0.06); ringZ(g, 0.019, 0.0045, P.poly, 0, 0.108, -0.06); box(g, 0.034, 0.03, 0.0015, P.lens, 0, 0.108, -0.058); bead(g, 0.0022, P.dot, 0, 0.108, -0.059); }
  const mag = new THREE.Group(); g.add(mag);
  if (!F.mag) { box(mag, 0.034, 0.15, 0.048, P.metal, 0, -0.1, -0.13, 0.06); box(mag, 0.037, 0.012, 0.052, P.accent, 0, -0.176, -0.125, 0.06); }
  box(g, 0.05, 0.03, 0.062, P.poly, 0, -0.04, -0.13);               // mag well
  box(g, 0.042, 0.1, 0.048, P.poly, 0, -0.08, 0.025, -0.25);         // grip
  box(g, 0.008, 0.006, 0.06, P.metal, 0, -0.05, -0.04);             // guard
  box(g, 0.006, 0.022, 0.008, P.metal, 0, -0.04, -0.035, -0.2);
  if (!under(F)) box(g, 0.032, 0.075, 0.034, P.poly, 0, -0.035, -0.31);   // vertical foregrip
  if (!F.stock) { for (const sd of [-1, 1]) box(g, 0.008, 0.008, 0.2, P.metal, sd * 0.021, 0.022, 0.14); box(g, 0.052, 0.072, 0.016, P.poly, 0, 0.012, 0.245); box(g, 0.054, 0.014, 0.018, P.accent, 0, 0.05, 0.245); }   // wire stock
  const charge = box(g, 0.022, 0.014, 0.024, P.grey, -0.044, 0.058, -0.22);   // side charging handle
  charge.userData.keep = true;
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.034, -0.51); g.add(muzzle);
  const eject = new THREE.Object3D(); eject.position.set(0.04, 0.045, -0.07); g.add(eject);
  const right = handGroup(g);
  box(right, 0.062, 0.075, 0.072, P.glove, 0.003, -0.085, 0.03, -0.25);
  box(right, 0.064, 0.02, 0.056, P.glove, 0.004, -0.052, -0.01, 0.2);
  arm(right, P, [0.01, -0.115, 0.07], [0.07, -0.22, 0.4]);
  const left = handGroup(g);
  box(left, 0.062, 0.07, 0.07, P.glove, -0.004, -0.05, -0.31);
  arm(left, P, [-0.02, -0.08, -0.3], [-0.16, -0.22, -0.06]);
  return fitParts({ g, muzzle, eject, mag, charge, left, slide: null,
    hip: new THREE.Vector3(0.13, -0.125, -0.3), ads: new THREE.Vector3(0, -0.0691, -0.22), scale: 0.64 }, P, F,
  { by: 0.034, bz: -0.39, L: 0.115, bare: -0.47, side: [-0.039, 0.03, -0.33], under: [-0.001, -0.31], sight: { y: 0.112, z: -0.06, r: 0.031 }, mag: { y: -0.045, z: -0.132, t: 0.06, w: 0.034, h: 0.13, d: 0.048 }, stock: [0.02, 0.045, 0.21], core: [-0.036, 0.036, -0.06] });
}

// ------------------------------------------------------------------ pump shotgun (Breacher-8)
function buildShotgun(P, F = {}) {
  const cut = F.barrel && F.barrel.id === 'short', far = F.mag && F.mag.id === 'ext';   // a sawn barrel shortens the tube under it, the toolbox tube lengthens it
  const g = new THREE.Group();
  box(g, 0.068, 0.086, 0.3, P.metal, 0, 0.032, -0.02);                // receiver
  box(g, 0.07, 0.016, 0.24, P.accent, 0, -0.006, -0.02);              // accent band
  box(g, 0.002, 0.03, 0.08, P.dark, 0.035, 0.045, -0.04);             // ejection port
  box(g, 0.04, 0.006, 0.07, P.dark, 0, -0.012, -0.06);                // loading port
  const end = cut ? -0.5 : -0.76;
  if (!F.barrel) cylZ(g, 0.016, 0.6, P.metal, 0, 0.052, -0.46);       // barrel
  box(g, 0.016, 0.008, -0.17 - end, P.dark, 0, 0.072, (end - 0.17) / 2);   // vent rib
  for (let i = 0; i < (cut ? 5 : 10); i++) box(g, 0.018, 0.004, 0.006, P.grey, 0, 0.077, -0.2 - i * 0.055);
  if (!F.sight) { bead(g, 0.0045, P.dot, 0, 0.08, end + 0.01); box(g, 0.03, 0.022, 0.012, P.dark, 0, 0.088, 0.1); }   // bead and rear notch
  const tz = cut ? -0.46 : far ? -0.76 : -0.655;                      // tube magazine and its cap
  cylZ(g, 0.017, -0.18 - tz, P.poly, 0, 0.012, (tz - 0.18) / 2); cylZ(g, 0.021, 0.03, P.metal, 0, 0.012, tz - 0.015, 10);
  const t = new THREE.Group(); g.add(t);
  if (far) {                                                          // "Toolbox Tube": clamp, latch and a carry handle
    const g = t, z = tz + 0.07; box(g, 0.056, 0.05, 0.07, P.red, 0, 0.012, z); box(g, 0.058, 0.01, 0.072, P.chrome, 0, 0.018, z); for (const e of [-1, 1]) box(g, 0.012, 0.03, 0.01, P.dark, 0, -0.024, z + e * 0.026); box(g, 0.014, 0.012, 0.062, P.dark, 0, -0.038, z); box(g, 0.004, 0.018, 0.014, P.yellow, -0.029, 0.01, z);
  }
  if (F.mag && F.mag.id === 'fast') { const g = t; box(g, 0.012, 0.03, 0.13, P.dark, -0.038, 0.04, -0.1); for (let i = 0; i < 4; i++) { cylY(g, 0.0125, 0.046, P.shell, -0.052, 0.046, -0.145 + i * 0.03); cylY(g, 0.013, 0.012, P.brass, -0.052, 0.02, -0.145 + i * 0.03); } }   // "Shell Caddy"
  mark(t, 'mag'); bake(t, g);
  box(g, 0.046, 0.11, 0.054, P.wood, 0, -0.07, 0.11, -0.3);           // grip
  if (!F.stock) { box(g, 0.048, 0.064, 0.2, P.wood, 0, 0.0, 0.22, 0.08); box(g, 0.05, 0.076, 0.02, P.dark, 0, -0.01, 0.325, 0.08); }   // stock and pad
  box(g, 0.008, 0.006, 0.07, P.metal, 0, -0.03, 0.03);
  box(g, 0.006, 0.022, 0.008, P.metal, 0, -0.02, 0.04, -0.2);
  const pump = new THREE.Group(); g.add(pump);
  box(pump, 0.068, 0.056, 0.18, P.wood, 0, 0.008, -0.4);
  for (let i = 0; i < 5; i++) box(pump, 0.07, 0.006, 0.012, P.dark, 0, 0.008 + (i % 2 ? 0.02 : -0.02), -0.34 - i * 0.03);
  const left = handGroup(pump);
  box(left, 0.064, 0.06, 0.08, P.glove, -0.006, -0.03, -0.4);
  box(left, 0.07, 0.02, 0.06, P.glove, -0.01, 0.02, -0.39, 0, 0, -0.5);
  arm(left, P, [-0.02, -0.06, -0.38], [-0.16, -0.22, -0.1]);
  const hshell = new THREE.Group(); left.add(hshell); hshell.position.set(0.0, -0.01, -0.4);
  cylZ(hshell, 0.011, 0.05, P.shell, 0, 0, 0.0, 8); cylZ(hshell, 0.0115, 0.014, P.brass, 0, 0, 0.03, 8);
  hshell.visible = false; hshell.userData.keep = true;
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.052, -0.78); g.add(muzzle);
  const eject = new THREE.Object3D(); eject.position.set(0.04, 0.05, -0.04); g.add(eject);
  const right = handGroup(g);
  box(right, 0.062, 0.075, 0.075, P.glove, 0.002, -0.08, 0.115, -0.3);
  arm(right, P, [0.01, -0.11, 0.15], [0.07, -0.22, 0.46]);
  return fitParts({ g, muzzle, eject, mag: null, charge: null, slide: null, left, pump, hshell, shellMat: 'shell',
    hip: new THREE.Vector3(0.15, -0.13, -0.37), ads: new THREE.Vector3(0, -0.0512, -0.27), scale: 0.64 }, P, F,
  { by: 0.052, bz: -0.17, L: 0.59, bare: -0.76, pump: true, side: [-0.017, 0.056, -0.24], under: [-0.02, -0.4], sight: { y: 0.118, z: -0.02, r: 0.042 }, stock: [0.012, 0.125, 0.23], core: [-0.035, 0.04, 0.05] });
}

// ------------------------------------------------------------------ hand cannon (Hammer .50)
function buildHcannon(P, F = {}) {
  const g = new THREE.Group();
  const slide = new THREE.Group(); g.add(slide);
  box(slide, 0.05, 0.058, 0.27, P.metal, 0, 0.04, -0.08);
  box(slide, 0.034, 0.006, 0.2, P.accent, 0, 0.071, -0.1);
  for (let i = 0; i < 3; i++) box(slide, 0.02, 0.004, 0.014, P.dark, 0, 0.072, -0.19 + i * 0.02);   // top ports
  for (let i = 0; i < 7; i++) for (const sd of [-1, 1]) box(slide, 0.003, 0.036, 0.006, P.dark, sd * 0.026, 0.04, 0.02 + i * 0.011 - 0.03);
  box(slide, 0.002, 0.022, 0.05, P.dark, 0.026, 0.046, -0.06);        // ejection port
  if (!F.sight) {
    box(slide, 0.008, 0.016, 0.01, P.dark, 0, 0.076, -0.2); bead(slide, 0.0025, P.dot, 0, 0.08, -0.196);   // front sight
    box(slide, 0.009, 0.016, 0.01, P.dark, -0.013, 0.076, 0.045); box(slide, 0.009, 0.016, 0.01, P.dark, 0.013, 0.076, 0.045);
  }
  if (!F.barrel) cylZ(g, 0.012, 0.02, P.dark, 0, 0.04, -0.222, 10);
  box(g, 0.048, 0.036, 0.25, P.poly, 0, -0.002, -0.08);               // frame
  box(g, 0.044, 0.01, 0.08, P.dark, 0, -0.024, -0.16);                // rail
  box(g, 0.052, 0.14, 0.064, P.poly, 0, -0.082, 0.03, -0.22);         // grip
  for (let i = 0; i < 5; i++) box(g, 0.054, 0.006, 0.048, P.dark, 0, -0.04 - i * 0.022, 0.03 + i * 0.005, -0.22);
  box(g, 0.014, 0.024, 0.014, P.grey, 0, 0.05, 0.068, 0.4);          // hammer
  const mag = new THREE.Group(); g.add(mag);
  box(mag, 0.038, 0.12, 0.046, P.metal, 0, -0.078, 0.03, -0.22);
  if (!F.mag) box(mag, 0.056, 0.016, 0.068, P.accent, 0, -0.15, 0.048, -0.22);
  box(g, 0.01, 0.006, 0.06, P.poly, 0, -0.034, -0.02);
  box(g, 0.006, 0.022, 0.008, P.metal, 0, -0.024, -0.012, -0.2);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.04, -0.24); g.add(muzzle);
  const eject = new THREE.Object3D(); eject.position.set(0.028, 0.052, -0.06); g.add(eject);
  const right = handGroup(g);
  box(right, 0.064, 0.085, 0.074, P.glove, 0.006, -0.08, 0.04, -0.22);
  arm(right, P, [0.01, -0.125, 0.07], [0.06, -0.22, 0.38]);
  const left = handGroup(g);
  box(left, 0.054, 0.08, 0.068, P.glove, -0.034, -0.085, 0.035, -0.22, 0, 0.15);
  arm(left, P, [-0.04, -0.125, 0.06], [-0.15, -0.23, 0.3]);
  return fitParts({ g, muzzle, eject, mag, charge: null, slide, left,
    hip: new THREE.Vector3(0.13, -0.12, -0.31), ads: new THREE.Vector3(0, -0.0512, -0.34), scale: 0.64 }, P, F,
  { by: 0.04, bz: -0.214, L: 0.026, bare: -0.228, side: [-0.026, -0.004, -0.14], under: [-0.03, -0.16], sight: { y: 0.108, z: -0.02, r: 0.036, slide: true }, mag: { y: -0.138, z: 0.044, t: -0.22, w: 0.046, h: 0.044, d: 0.058 }, stock: [0.006, 0.05, 0.18], core: [-0.0265, 0.002, -0.05], grip: { y: -0.082, z: 0.03, t: -0.22, w: 0.052, h: 0.14, d: 0.064 } });
}


// ------------------------------------------------------------------ shared hands for long guns
function longHands(g, P, gripZ, foreZ, foreY = -0.035) {
  const right = handGroup(g);
  box(right, 0.062, 0.075, 0.075, P.glove, 0.002, -0.095, gripZ + 0.005, -0.3);
  box(right, 0.066, 0.022, 0.06, P.glove, 0.004, -0.06, gripZ - 0.035, 0.2);
  arm(right, P, [0.01, -0.12, gripZ + 0.04], [0.07, -0.22, gripZ + 0.36]);
  const left = handGroup(g);
  box(left, 0.06, 0.06, 0.075, P.glove, -0.008, foreY - 0.025, foreZ);
  box(left, 0.07, 0.02, 0.06, P.glove, -0.01, foreY + 0.03, foreZ + 0.02, 0, 0, -0.5);
  arm(left, P, [-0.02, foreY - 0.045, foreZ + 0.02], [-0.16, -0.22, foreZ + 0.28]);
  return left;
}
function grip(g, P, z, mat = P.poly) {
  box(g, 0.044, 0.11, 0.05, mat, 0, -0.09, z, -0.3);
  box(g, 0.008, 0.006, 0.07, P.metal, 0, -0.062, z - 0.07);
  box(g, 0.006, 0.024, 0.008, P.metal, 0, -0.05, z - 0.06, -0.2);
}
function redDot(g, P, y, z) {
  box(g, 0.042, 0.016, 0.075, P.poly, 0, y - 0.031, z);
  box(g, 0.008, 0.044, 0.05, P.poly, -0.024, y, z); box(g, 0.008, 0.044, 0.05, P.poly, 0.024, y, z);
  box(g, 0.056, 0.008, 0.05, P.poly, 0, y + 0.024, z);
  box(g, 0.04, 0.036, 0.002, P.lens, 0, y, z + 0.01);
  bead(g, 0.0022, P.dot, 0, y, z + 0.009);
}

// ------------------------------------------------------------------ Triad BR (burst rifle)
function buildBurst(P, F = {}) {
  const g = new THREE.Group();
  box(g, 0.076, 0.07, 0.4, P.metal, 0, 0.034, -0.08);                  // receiver
  box(g, 0.07, 0.05, 0.26, P.poly, 0, -0.022, -0.03);
  box(g, 0.086, 0.08, 0.3, P.poly, 0, 0.028, -0.42, 0, 0, 0);          // angular shroud
  box(g, 0.07, 0.03, 0.3, P.poly, 0, -0.022, -0.42);
  for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) box(g, 0.004, 0.05, 0.05, P.accent, sd * 0.044, 0.028, -0.32 - i * 0.075);
  if (!F.barrel) cylZ(g, 0.013, 0.14, P.metal, 0, 0.03, -0.64);
  if (!F.barrel && ownBrake(F)) box(g, 0.036, 0.036, 0.07, P.dark, 0, 0.03, -0.72);   // square flash hider
  box(g, 0.05, 0.03, 0.24, P.poly, 0, 0.085, -0.1);
  if (!F.sight) {                                                      // integrated carry-handle optic (hollow so you can see through it)
    for (const sd of [-1, 1]) box(g, 0.008, 0.056, 0.1, P.poly, sd * 0.025, 0.135, -0.11);
    box(g, 0.058, 0.008, 0.1, P.poly, 0, 0.166, -0.11); box(g, 0.06, 0.005, 0.1, P.accent, 0, 0.172, -0.11);
    box(g, 0.042, 0.01, 0.1, P.poly, 0, 0.105, -0.11); box(g, 0.042, 0.05, 0.002, P.lens, 0, 0.135, -0.07); bead(g, 0.0022, P.dot, 0, 0.135, -0.071);
  }
  const mag = new THREE.Group(); g.add(mag);
  if (!F.mag) { box(mag, 0.042, 0.12, 0.066, P.metal, 0, -0.1, -0.1, 0.06); box(mag, 0.044, 0.012, 0.07, P.accent, 0, -0.165, -0.095, 0.06); }
  box(g, 0.058, 0.03, 0.085, P.poly, 0, -0.045, -0.1);
  grip(g, P, 0.06);
  if (!F.stock) { box(g, 0.05, 0.075, 0.22, P.poly, 0, 0.012, 0.25); box(g, 0.054, 0.09, 0.02, P.accent, 0, 0.01, 0.36); }   // fixed stock
  const charge = box(g, 0.028, 0.014, 0.03, P.grey, -0.042, 0.05, -0.02); charge.userData.keep = true;
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.03, -0.76); g.add(muzzle);
  const eject = new THREE.Object3D(); eject.position.set(0.04, 0.04, -0.04); g.add(eject);
  const left = longHands(g, P, 0.06, -0.42);
  return fitParts({ g, muzzle, eject, mag, charge, left, slide: null, anim: 'rifle',
    hip: new THREE.Vector3(0.14, -0.13, -0.32), ads: new THREE.Vector3(0, -0.0864, -0.22), scale: 0.64 }, P, F,
  { by: 0.03, bz: -0.57, L: 0.18, bare: -0.71, side: [-0.044, 0.028, -0.5], under: [-0.037, -0.42], sight: { y: 0.135, z: -0.1, r: 0.036 }, mag: { y: -0.05, z: -0.102, t: 0.06, w: 0.042, h: 0.115, d: 0.066 }, stock: [0.02, 0.12, 0.25], core: [-0.039, 0.036, -0.05] });
}

// ------------------------------------------------------------------ Warden DMR
function buildDmr(P, F = {}) {
  const g = new THREE.Group();
  box(g, 0.072, 0.07, 0.4, P.metal, 0, 0.032, -0.04);
  box(g, 0.074, 0.016, 0.34, P.accent, 0, -0.004, -0.05);
  box(g, 0.068, 0.05, 0.22, P.poly, 0, -0.022, -0.02);
  box(g, 0.08, 0.07, 0.34, P.poly, 0, 0.028, -0.42);                   // handguard
  for (let i = 0; i < 6; i++) for (const sd of [-1, 1]) box(g, 0.004, 0.014, 0.03, P.dark, sd * 0.041, 0.03, -0.3 - i * 0.04);
  if (!F.barrel) cylZ(g, 0.013, 0.32, P.metal, 0, 0.03, -0.74);
  if (!F.barrel && ownBrake(F)) cylZ(g, 0.02, 0.08, P.dark, 0, 0.03, -0.92, 8);
  box(g, 0.03, 0.012, 0.5, P.dark, 0, 0.073, -0.2);                    // rail
  if (!F.sight) {                                                      // low-power prism optic (hollow body, ring objective)
    for (const sd of [-1, 1]) box(g, 0.008, 0.05, 0.13, P.poly, sd * 0.025, 0.122, -0.07);
    box(g, 0.058, 0.008, 0.13, P.poly, 0, 0.15, -0.07); box(g, 0.042, 0.012, 0.13, P.poly, 0, 0.094, -0.07);
    box(g, 0.056, 0.012, 0.03, P.dark, 0, 0.082, -0.03); box(g, 0.056, 0.012, 0.03, P.dark, 0, 0.082, -0.11);
    ringZ(g, 0.026, 0.006, P.poly, 0, 0.122, -0.14); box(g, 0.042, 0.046, 0.002, P.lens, 0, 0.122, -0.01);
    bead(g, 0.0026, P.dot, 0, 0.122, -0.011); box(g, 0.012, 0.03, 0.03, P.accent, 0.03, 0.12, -0.07);   // turret
  }
  const mag = new THREE.Group(); g.add(mag);
  if (!F.mag) { box(mag, 0.046, 0.1, 0.08, P.metal, 0, -0.08, -0.08, 0.05); box(mag, 0.048, 0.012, 0.082, P.accent, 0, -0.13, -0.077, 0.05); }
  box(g, 0.058, 0.03, 0.09, P.poly, 0, -0.045, -0.08);
  grip(g, P, 0.08);
  if (!F.stock) { box(g, 0.05, 0.06, 0.26, P.poly, 0, 0.02, 0.28); box(g, 0.046, 0.025, 0.14, P.grey, 0, 0.064, 0.27); box(g, 0.054, 0.1, 0.022, P.accent, 0, 0.005, 0.41); }   // stock with a cheek riser
  const charge = box(g, 0.034, 0.012, 0.022, P.grey, 0, 0.068, 0.12); charge.userData.keep = true;
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.03, -0.97); g.add(muzzle);
  const eject = new THREE.Object3D(); eject.position.set(0.04, 0.04, -0.02); g.add(eject);
  const left = longHands(g, P, 0.08, -0.44);
  return fitParts({ g, muzzle, eject, mag, charge, left, slide: null, anim: 'rifle',
    hip: new THREE.Vector3(0.15, -0.13, -0.35), ads: new THREE.Vector3(0, -0.0781, -0.25), scale: 0.64 }, P, F,
  { by: 0.03, bz: -0.59, L: 0.36, bare: -0.9, side: [-0.041, 0.03, -0.5], under: [-0.007, -0.44], sight: { y: 0.122, z: -0.07, r: 0.043 }, mag: { y: -0.04, z: -0.082, t: 0.05, w: 0.046, h: 0.095, d: 0.08 }, stock: [0.024, 0.155, 0.26], core: [-0.037, 0.036, -0.04] });
}

// ------------------------------------------------------------------ Mauler LMG
function buildLmg(P, F = {}) {
  const g = new THREE.Group();
  box(g, 0.09, 0.09, 0.42, P.metal, 0, 0.03, -0.06);                   // receiver
  box(g, 0.094, 0.03, 0.3, P.poly, 0, 0.088, -0.02);                   // feed cover
  box(g, 0.096, 0.008, 0.2, P.accent, 0, 0.105, -0.02);
  box(g, 0.08, 0.05, 0.3, P.poly, 0, -0.03, -0.04);
  cylZ(g, 0.042, 0.36, P.dark, 0, 0.032, -0.46, 10);                   // perforated shroud
  for (let i = 0; i < 5; i++) for (const sd of [-1, 1]) box(g, 0.006, 0.02, 0.03, P.grey, sd * 0.042, 0.032, -0.33 - i * 0.06);
  if (!F.barrel) cylZ(g, 0.016, 0.2, P.metal, 0, 0.032, -0.72);
  if (!F.barrel && ownBrake(F)) cylZ(g, 0.026, 0.07, P.dark, 0, 0.032, -0.83, 8);
  box(g, 0.014, 0.05, 0.12, P.grey, 0, 0.09, -0.42);                   // carry handle
  box(g, 0.05, 0.012, 0.16, P.grey, 0, 0.12, -0.42);
  box(g, 0.04, 0.03, 0.08, P.poly, 0, 0.115, -0.02);                 // riser
  if (!F.sight) redDot(g, P, 0.163, -0.02);
  const mag = new THREE.Group(); g.add(mag);                           // box mag
  if (!F.mag) { box(mag, 0.1, 0.12, 0.13, P.metal, -0.02, -0.11, -0.1); box(mag, 0.102, 0.016, 0.132, P.accent, -0.02, -0.17, -0.1); box(mag, 0.03, 0.03, 0.04, P.brass, 0.035, -0.03, -0.1); }   // belt peeking out
  grip(g, P, 0.08);
  if (!F.stock) { box(g, 0.06, 0.09, 0.24, P.poly, 0, 0.005, 0.28); box(g, 0.064, 0.1, 0.022, P.accent, 0, 0.0, 0.41); }
  if (!F.barrel) for (const sd of [-1, 1]) box(g, 0.012, 0.012, 0.24, P.metal, sd * 0.03, -0.02, -0.62);   // folded bipod
  const charge = box(g, 0.022, 0.016, 0.03, P.grey, 0.05, 0.04, -0.2); charge.userData.keep = true;
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.032, -0.88); g.add(muzzle);
  const eject = new THREE.Object3D(); eject.position.set(0.05, 0.03, -0.05); g.add(eject);
  const left = longHands(g, P, 0.08, -0.36, -0.015);
  return fitParts({ g, muzzle, eject, mag, charge, left, slide: null, anim: 'rifle', magDrop: 0.32,
    hip: new THREE.Vector3(0.15, -0.14, -0.33), ads: new THREE.Vector3(0, -0.1043, -0.2), scale: 0.64 }, P, F,
  { by: 0.032, bz: -0.64, L: 0.225, bare: -0.82, side: [-0.043, 0.032, -0.52], under: [-0.01, -0.38], sight: { y: 0.163, z: -0.02, r: 0.033 }, mag: { x: -0.02, y: -0.05, z: -0.1, w: 0.1, h: 0.12, d: 0.12 }, stock: [0.014, 0.155, 0.26], core: [-0.047, 0.03, -0.05] });
}

// ------------------------------------------------------------------ Hailstorm auto shotgun
function buildAutosg(P, F = {}) {
  const g = new THREE.Group();
  box(g, 0.084, 0.1, 0.36, P.metal, 0, 0.03, -0.06);
  box(g, 0.088, 0.02, 0.3, P.accent, 0, 0.087, -0.06);
  box(g, 0.002, 0.034, 0.08, P.dark, 0.043, 0.04, -0.02);
  box(g, 0.09, 0.08, 0.22, P.poly, 0, 0.022, -0.34);
  if (!F.barrel) cylZ(g, 0.022, 0.26, P.metal, 0, 0.04, -0.52);
  if (!F.barrel && ownBrake(F)) { box(g, 0.05, 0.05, 0.08, P.dark, 0, 0.04, -0.66); for (const sd of [-1, 1]) box(g, 0.01, 0.06, 0.012, P.grey, sd * 0.026, 0.04, -0.69); }   // breacher muzzle
  box(g, 0.04, 0.03, 0.08, P.poly, 0, 0.1, -0.08);                   // riser
  if (!F.sight) redDot(g, P, 0.15, -0.08);
  const mag = new THREE.Group(); g.add(mag);                           // drum
  if (!F.mag) { cylX(mag, 0.075, 0.06, P.poly, 0, -0.12, -0.12, 8); cylX(mag, 0.077, 0.016, P.accent, 0.03, -0.12, -0.12, 8); box(mag, 0.04, 0.06, 0.05, P.metal, 0, -0.05, -0.12); }
  grip(g, P, 0.07);
  if (!F.stock) { box(g, 0.05, 0.08, 0.2, P.poly, 0, 0.01, 0.24); box(g, 0.054, 0.094, 0.022, P.accent, 0, 0.005, 0.345); }
  if (!under(F)) box(g, 0.034, 0.08, 0.036, P.poly, 0, -0.04, -0.36);  // foregrip
  const charge = box(g, 0.022, 0.016, 0.03, P.grey, -0.05, 0.05, -0.2); charge.userData.keep = true;
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.04, -0.71); g.add(muzzle);
  const eject = new THREE.Object3D(); eject.position.set(0.045, 0.04, -0.02); g.add(eject);
  const left = longHands(g, P, 0.07, -0.36);
  return fitParts({ g, muzzle, eject, mag, charge, left, slide: null, anim: 'rifle', magDrop: 0.36, sideCharge: true,
    hip: new THREE.Vector3(0.14, -0.13, -0.33), ads: new THREE.Vector3(0, -0.096, -0.22), scale: 0.64 }, P, F,
  { by: 0.04, bz: -0.45, L: 0.25, bare: -0.65, side: [-0.045, 0.026, -0.38], under: [-0.018, -0.36], sight: { y: 0.15, z: -0.08, r: 0.035 }, mag: { y: -0.04, z: -0.12, w: 0.06, h: 0.15, d: 0.15 }, stock: [0.014, 0.13, 0.22], core: [-0.0425, 0.034, -0.05] });
}

// ------------------------------------------------------------------ Brute AR (wood furniture, irons)
function buildBrute(P, F = {}) {
  const g = new THREE.Group();
  box(g, 0.072, 0.074, 0.36, P.metal, 0, 0.03, -0.04);
  box(g, 0.068, 0.05, 0.26, P.metal, 0, -0.02, -0.02);
  box(g, 0.002, 0.024, 0.07, P.dark, 0.037, 0.04, -0.06);
  box(g, 0.08, 0.06, 0.26, P.wood, 0, 0.0, -0.36);                    // lower handguard
  box(g, 0.064, 0.03, 0.2, P.wood, 0, 0.062, -0.33);                  // gas tube cover
  if (!F.barrel) cylZ(g, 0.014, 0.26, P.metal, 0, 0.03, -0.6);
  if (!F.sight) {
    const z = F.barrel && F.barrel.id === 'short' ? -0.5 : -0.66;      // front sight post, further back on a short barrel
    box(g, 0.012, 0.04, 0.012, P.dark, 0, 0.068, z); box(g, 0.004, 0.012, 0.004, P.accent, 0, 0.092, z); box(g, 0.04, 0.03, 0.04, P.dark, 0, 0.052, z);
    box(g, 0.05, 0.014, 0.05, P.dark, 0, 0.074, 0.08); box(g, 0.014, 0.012, 0.03, P.dark, -0.017, 0.088, 0.08); box(g, 0.014, 0.012, 0.03, P.dark, 0.017, 0.088, 0.08);   // rear sight
  }
  if (!F.barrel && ownBrake(F)) cylZ(g, 0.022, 0.06, P.dark, 0, 0.03, -0.74, 6);   // slant brake
  const mag = new THREE.Group(); g.add(mag);                          // steel banana mag
  if (!F.mag) { box(mag, 0.046, 0.1, 0.075, P.metal, 0, -0.09, -0.12, 0.18); box(mag, 0.046, 0.09, 0.07, P.metal, 0, -0.175, -0.095, 0.45); box(mag, 0.048, 0.012, 0.072, P.accent, 0, -0.218, -0.07, 0.45); }
  grip(g, P, 0.06, P.wood);
  if (!F.stock) { box(g, 0.05, 0.08, 0.26, P.wood, 0, -0.01, 0.27, 0.12); box(g, 0.054, 0.1, 0.022, P.dark, 0, -0.03, 0.4, 0.12); }   // wooden stock
  const charge = box(g, 0.03, 0.016, 0.026, P.grey, 0.045, 0.042, -0.08); charge.userData.keep = true;
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.03, -0.78); g.add(muzzle);
  const eject = new THREE.Object3D(); eject.position.set(0.04, 0.04, -0.06); g.add(eject);
  const left = longHands(g, P, 0.06, -0.38, -0.045);
  return fitParts({ g, muzzle, eject, mag, charge, left, slide: null, anim: 'rifle', sideCharge: true,
    hip: new THREE.Vector3(0.14, -0.125, -0.32), ads: new THREE.Vector3(0, -0.0563, -0.24), scale: 0.64 }, P, F,
  { by: 0.03, bz: -0.49, L: 0.28, bare: -0.73, side: [-0.04, 0.006, -0.42], under: [-0.03, -0.38], sight: { y: 0.109, z: -0.02, r: 0.042 }, mag: { y: -0.05, z: -0.128, t: 0.22, w: 0.046, h: 0.17, d: 0.075 }, stock: [0.018, 0.135, 0.27], core: [-0.036, 0.036, -0.04] });
}

// ------------------------------------------------------------------ Stinger MP (machine pistol)
function buildMpistol(P, F = {}) {
  const g = new THREE.Group();
  const slide = new THREE.Group(); g.add(slide);
  box(slide, 0.044, 0.046, 0.22, P.metal, 0, 0.035, -0.06);
  box(slide, 0.046, 0.004, 0.16, P.accent, 0, 0.06, -0.07);
  for (let i = 0; i < 5; i++) for (const s2 of [-1, 1]) box(slide, 0.003, 0.03, 0.006, P.dark, s2 * 0.023, 0.035, 0.0 + i * 0.011 - 0.02);
  if (!F.sight) { box(slide, 0.006, 0.012, 0.008, P.dark, 0, 0.064, -0.16); bead(slide, 0.0022, P.dot, 0, 0.067, -0.156); box(slide, 0.008, 0.012, 0.008, P.dark, -0.011, 0.064, 0.035); box(slide, 0.008, 0.012, 0.008, P.dark, 0.011, 0.064, 0.035); }
  if (!F.barrel && ownBrake(F)) { box(g, 0.05, 0.04, 0.06, P.dark, 0, 0.035, -0.2); for (let i = 0; i < 2; i++) box(g, 0.02, 0.006, 0.012, P.grey, 0, 0.056, -0.19 - i * 0.022); }   // compensator
  box(g, 0.042, 0.03, 0.2, P.poly, 0, 0.0, -0.06);
  if (!under(F)) box(g, 0.03, 0.07, 0.035, P.poly, 0, -0.045, -0.13); // folding front grip
  box(g, 0.042, 0.125, 0.055, P.poly, 0, -0.072, 0.03, -0.24);
  const mag = new THREE.Group(); g.add(mag);                          // extended stick mag
  if (F.mag) box(mag, 0.03, 0.11, 0.04, P.metal, 0, -0.07, 0.03, -0.24); else { box(mag, 0.03, 0.2, 0.04, P.metal, 0, -0.11, 0.04, -0.24); box(mag, 0.044, 0.016, 0.058, P.accent, 0, -0.215, 0.066, -0.24); }
  box(g, 0.008, 0.006, 0.055, P.poly, 0, -0.03, -0.02);
  box(g, 0.006, 0.022, 0.008, P.metal, 0, -0.02, -0.01, -0.2);
  box(g, 0.014, 0.01, 0.02, P.accent, -0.024, 0.0, 0.0);              // fire selector
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.035, -0.235); g.add(muzzle);
  const eject = new THREE.Object3D(); eject.position.set(0.026, 0.045, -0.05); g.add(eject);
  const right = handGroup(g);
  box(right, 0.06, 0.08, 0.07, P.glove, 0.006, -0.075, 0.04, -0.24);
  arm(right, P, [0.01, -0.12, 0.07], [0.06, -0.22, 0.38]);
  const left = handGroup(g);
  box(left, 0.052, 0.07, 0.06, P.glove, -0.01, -0.06, -0.13);
  arm(left, P, [-0.02, -0.09, -0.12], [-0.15, -0.23, 0.14]);
  return fitParts({ g, muzzle, eject, mag, charge: null, slide, left, anim: 'pistol', magDrop: 0.36,
    hip: new THREE.Vector3(0.13, -0.12, -0.3), ads: new THREE.Vector3(0, -0.0429, -0.33), scale: 0.64 }, P, F,
  { by: 0.035, bz: -0.17, L: 0.05, bare: -0.172, side: [-0.022, -0.002, -0.1], under: [-0.015, -0.13], sight: { y: 0.096, z: -0.01, r: 0.036, slide: true }, mag: { y: -0.122, z: 0.043, t: -0.24, w: 0.032, h: 0.075, d: 0.042 }, stock: [0.006, 0.045, 0.18], core: [-0.0225, 0.0, -0.03], grip: { y: -0.072, z: 0.03, t: -0.24, w: 0.042, h: 0.125, d: 0.055 } });
}

// ------------------------------------------------------------------ knife
function buildKnife(P) {
  const g = new THREE.Group();
  const knife = new THREE.Group(); g.add(knife);
  box(knife, 0.012, 0.034, 0.13, P.blade, 0, 0.002, -0.115); box(knife, 0.012, 0.026, 0.028, P.blade, 0, 0.006, -0.194); box(knife, 0.012, 0.015, 0.024, P.blade, 0, 0.0115, -0.22);
  box(knife, 0.014, 0.008, 0.13, P.grey, 0, 0.017, -0.115);            // spine
  box(knife, 0.05, 0.014, 0.018, P.metal, 0, 0, -0.045);               // guard
  box(knife, 0.028, 0.034, 0.11, P.poly, 0, 0, 0.012);                 // handle
  for (let i = 0; i < 4; i++) box(knife, 0.03, 0.036, 0.006, P.accent, 0, 0, -0.025 + i * 0.024);
  box(knife, 0.032, 0.036, 0.018, P.metal, 0, 0, 0.074);               // pommel
  knife.rotation.set(0.25, 0, 0);
  const right = handGroup(g);
  box(right, 0.062, 0.07, 0.08, P.glove, 0.004, -0.006, 0.015);
  arm(right, P, [0.01, -0.03, 0.05], [0.08, -0.15, 0.36]);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.02, -0.2); g.add(muzzle);
  return { g, muzzle, eject: null, mag: null, charge: null, slide: null, left: null, knife,
    hip: new THREE.Vector3(0.17, -0.15, -0.3), ads: new THREE.Vector3(0.17, -0.15, -0.3), scale: 0.64 };
}

// ------------------------------------------------------------------ katana and Kali sticks (melee.js moves them)
// all three melee weapons point along -z, with the guard at the origin and the back of the blade up
function katanaParts(g, P) {
  box(g, 0.028, 0.036, 0.225, P.poly, 0, 0, 0.122);                                         // handle, with the wrap's diamonds
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) box(g, 0.004, 0.017, 0.017, P.accent, s * 0.0145, 0, 0.042 + i * 0.041, 0.785);
  box(g, 0.032, 0.04, 0.018, P.metal, 0, 0, 0.24);                                          // pommel
  box(g, 0.05, 0.086, 0.014, P.gold); box(g, 0.082, 0.05, 0.014, P.gold); box(g, 0.066, 0.07, 0.013, P.gold); box(g, 0.03, 0.03, 0.017, P.dark, 0.012, 0.012, 0);   // guard: a full moon with a bite out of it
  box(g, 0.018, 0.04, 0.034, P.gold2, 0, 0, -0.022);                                        // collar
  let y = 0, z = -0.036; const n = 7, l = 0.088;
  for (let i = 0; i < n; i++) {                                                             // the blade curves up a little more with every piece
    const a = i * 0.026, c = Math.cos(a), s = Math.sin(a), my = y + s * l / 2, mz = z - c * l / 2, h = 0.037 - i * 0.0011;
    box(g, 0.0105, h, l + 0.003, P.blade, 0, my, mz, a); box(g, 0.0125, 0.007, l + 0.003, P.grey, 0, my + c * (h / 2 - 0.003), mz + s * (h / 2 - 0.003), a);
    box(g, 0.0118, 0.0085, l + 0.003, P.ice2, 0, my - c * (h / 2 - 0.003), mz - s * (h / 2 - 0.003), a);   // the edge catches the moon
    y += s * l; z -= c * l;
  }
  box(g, 0.0105, 0.023, 0.03, P.blade, 0, y + 0.0075, z - 0.012, n * 0.026); box(g, 0.0105, 0.012, 0.024, P.ice2, 0, y + 0.0155, z - 0.034, n * 0.026);
}
function stickParts(g, P) {
  cylZ(g, 0.0155, 0.46, P.bamboo, 0, 0, -0.14);
  for (const z of [-0.1, -0.165, -0.23, -0.295]) cylZ(g, 0.0168, 0.011, P.leather2, 0, 0, z);
  cylZ(g, 0.0185, 0.13, P.poly, 0, 0, 0.03); for (const z of [-0.032, 0.03, 0.092]) cylZ(g, 0.0195, 0.012, P.accent, 0, 0, z);   // taped grip
  cylZ(g, 0.0195, 0.022, P.metal, 0, 0, 0.106); cylZ(g, 0.0195, 0.026, P.metal, 0, 0, -0.372);   // caps
}
const KATANA_TIP = -0.68, STICK_TIP = -0.38;
// a closed hand around something that runs along z
function fist(g, P, z, s) {
  box(g, 0.066, 0.066, 0.078, P.glove, 0, -0.004, z); for (let i = 0; i < 4; i++) box(g, 0.02, 0.05, 0.0165, P.glove, -s * 0.03, 0.004, z - 0.0285 + i * 0.019);
  box(g, 0.052, 0.022, 0.03, P.glove, -s * 0.004, 0.034, z - 0.022, 0, s * 0.35);
}
// a forearm along +z from the wrist, aimed at an elbow off screen every frame
function forearm(P) {
  const g = new THREE.Group(); piece(g, boxGeo(0.072, 0.072, 0.62, tint(P.sleeve), P.sleeve.k, TPX), P.sleeve).position.z = 0.36; piece(g, boxGeo(0.083, 0.083, 0.036, tint(P.cuff), P.cuff.k, TPX), P.cuff).position.z = 0.075;
  g.scale.setScalar(0.64); return g;
}
// first person: weapons and forearms are placed one by one in front of the camera
const held = (g, o) => ({ g, muzzle: new THREE.Object3D(), eject: null, mag: null, charge: null, slide: null, left: null, hip: new THREE.Vector3(), ads: new THREE.Vector3(), scale: 1, ...o });
function buildKatana(P) {
  const g = new THREE.Group(), w = new THREE.Group(); w.scale.setScalar(0.64); g.add(w); katanaParts(w, P); fist(w, P, 0.052, 1); fist(w, P, 0.17, -1);
  const glint = box(w, 0.016, 0.05, 0.03, P.ice2); glint.userData.keep = true; glint.visible = false;
  const arms = [[0.052, 0.36, -0.6, 0.06], [0.17, -0.24, -0.66, 0.02]].map(([z, ...e]) => { const a = forearm(P); g.add(a); return { a, part: w, at: new THREE.Vector3(0, -0.012, z), elbow: new THREE.Vector3(...e) }; });
  return held(g, { pose: 'katana', parts: [w], arms, glint, blade: [-0.2, KATANA_TIP] });
}
function buildSticks(P) {
  const g = new THREE.Group(), parts = [1, -1].map(s => { const w = new THREE.Group(); w.scale.setScalar(0.64); g.add(w); stickParts(w, P); fist(w, P, 0.03, s); return w; });
  const arms = parts.map((part, i) => { const a = forearm(P), s = i ? -1 : 1; g.add(a); return { a, part, at: new THREE.Vector3(0, -0.012, 0.03), elbow: new THREE.Vector3(s * 0.4, -0.62, 0.04) }; });
  return held(g, { pose: 'sticks', parts, arms, blade: [-0.12, STICK_TIP] });
}
// the same weapons in somebody else's hands
const MELEE_PROP = { katana: { make: katanaParts, right: 0.052, left: 0.17, tip: KATANA_TIP, fat: [1.9, 1.45, 1.12] }, sticks: { make: stickParts, right: 0.03, left: 0.03, tip: STICK_TIP, fat: [1.7, 1.7, 1.18] } };

// ------------------------------------------------------------------ claws (what the infected fight with)
function buildClaws(P) {
  const g = new THREE.Group();
  const hand = (s) => {
    const h = handGroup(g); h.position.set(s < 0 ? -0.53 : 0, 0, 0);
    box(h, 0.082, 0.04, 0.085, P.glove, 0, 0, 0, 0.1); box(h, 0.026, 0.028, 0.055, P.glove, -s * 0.05, -0.006, -0.03, 0, s * 0.7);
    for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.021; box(h, 0.017, 0.022, 0.05, P.glove, x, 0.004, -0.062, 0.12); box(h, 0.0115, 0.016, 0.045, P.claw, x, -0.004, -0.106, -0.28); box(h, 0.008, 0.01, 0.03, P.claw, x, -0.019, -0.137, -0.6); }
    arm(h, P, [0, -0.01, 0.045], [s * 0.1, -0.16, 0.36]);
    return h;
  };
  const right = hand(1), left = hand(-1), muzzle = new THREE.Object3D(); g.add(muzzle);
  return { g, muzzle, eject: null, mag: null, charge: null, slide: null, left: null, claws: [left, right], hip: new THREE.Vector3(0.17, -0.12, -0.31), ads: new THREE.Vector3(0.17, -0.12, -0.31), scale: 0.64 };
}

// ------------------------------------------------------------------ throw rig (off-hand + grenade / blink disc)
function buildThrowRig(P) {
  const g = new THREE.Group();
  box(g, 0.068, 0.074, 0.085, P.glove, 0, 0, 0);                          // fist
  box(g, 0.024, 0.03, 0.06, P.glove, 0.036, 0.03, -0.006, 0, 0, -0.3);    // thumb
  box(g, 0.072, 0.012, 0.07, P.glove, 0, 0.04, -0.012);                   // fingers wrapped over
  arm(g, P, [0, -0.03, 0.045], [-0.07, -0.21, 0.4]);
  const nade = new THREE.Group(); nade.position.set(0.004, 0.072, -0.018); g.add(nade); grenadeParts(nade, P);
  const can = (fill) => { const c = new THREE.Group(); c.position.set(0.004, 0.08, -0.018); g.add(c); fill(c, P); return c; }, smoke = can(smokeParts), flash = can(flashParts);
  const disc = new THREE.Group(); disc.position.set(0.004, 0.05, -0.03); disc.rotation.x = 0.35; g.add(disc); discParts(disc, P, 0.058);
  g.visible = false;
  return { g, nade, smoke, flash, disc };
}

// ------------------------------------------------------------------ what the rest of the game builds from this file
const BUILDERS = { rifle: buildRifle, sniper: buildSniper, pistol: buildPistol, smg: buildSmg, shotgun: buildShotgun, hcannon: buildHcannon,
  burst: buildBurst, dmr: buildDmr, lmg: buildLmg, autosg: buildAutosg, brute: buildBrute, mpistol: buildMpistol };
export const GUN_IDS = Object.keys(BUILDERS);

const fits = (id, att) => { const a = BUILDERS[id] ? cleanAtt(id, att) : {}; return Object.values(a).join() + (att && att.plain ? '*' : ''); };   // which parts are on, as a short key
export const fitKey = fits;

// where the off hand has to travel in a reload: from its grip to the magazine and to the charging handle
const _bx = new THREE.Box3();
function reach(m, supp) {
  const h = m.left && m.left.children[0]; if (!h) return m; m.g.updateMatrixWorld(true); const bx = _bx;
  m.toMuzzle = m.muzzle.position.clone().sub(h.position); m.toMuzzle.y -= 0.028; m.toMuzzle.z += supp ? 0.12 : -0.05;   // around the silencer: the one that's on, or the one about to go on
  if (m.mag) { bx.setFromObject(m.mag); m.toMag = new THREE.Vector3((bx.min.x + bx.max.x) / 2 - 0.012, bx.min.y + (bx.max.y - bx.min.y) * 0.3, (bx.min.z + bx.max.z) / 2 + 0.005).sub(h.position); }
  const c = m.charge || (m.slide && m.slide.children.length ? m.slide : null); if (!c) return m;
  bx.setFromObject(c); m.toHandle = new THREE.Vector3((bx.min.x + bx.max.x) / 2 - (m.charge ? 0.012 : 0), Math.min(bx.max.y, 0.1) + 0.012, bx.max.z - 0.01);
  if (m.charge && bx.max.z > 0.04) { m.toHandle.set(-0.062, 0.03, -0.07); m.slap = true; }   // rear handle: hit the bolt release on the left side instead
  m.toHandle.sub(h.position); return m;
}
// one gun as you hold it, with these attachments, merged down to a few meshes
export function firstPersonGun(id, att, P) { TPX = 88; PROP = false; BEAM = 4; const F = fitOf(id, att), m = reach(BUILDERS[id](P, F), !!F.muzzle && F.muzzle.id === 'supp'); mergeByMaterial(m.g); m.key = fits(id, att); return m; }
// lasers on other players: a thicker beam that fades out over a few metres
const farMats = {}; let farGeo = null;
export function farBeam(c) {
  if (!farGeo) { farGeo = new THREE.BoxGeometry(0.02, 0.02, 7).translate(0, 0, -3.5); const p = farGeo.attributes.position, k = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) k.fill(p.getZ(i) > -1 ? 0.6 : 0, i * 3, i * 3 + 3); farGeo.setAttribute('color', new THREE.BufferAttribute(k, 3)); farGeo.userData.shared = true; }
  return { geo: farGeo, mat: farMats[c] || (farMats[c] = new THREE.MeshBasicMaterial({ color: c, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })) };
}
// everything the view model needs: guns with their attachments, what you fight with up close, the throwing hand
export function firstPersonSet(accent, att = null) {
  const P = palette(accent), models = {}; P.accent = P.cuff = { m: VM.accent, c: accent, k: PLATE }; applyAccent(accent);
  for (const k of GUN_IDS) models[k] = firstPersonGun(k, att && att[k], P);
  models.knife = buildKnife(P); models.katana = buildKatana(P); models.sticks = buildSticks(P); models.claws = buildClaws(P); for (const k of ['knife', 'katana', 'sticks', 'claws']) mergeByMaterial(models[k].g);
  const rig = buildThrowRig(P); mergeByMaterial(rig.g);
  return { models, rig, P };
}
export function shellGeo(red) { return boxGeo(0.018, 0.008, 0.008, red ? '#e0442f' : '#eab54b', PLATE, 160); }
export const shellMat = () => VM.rest;

function dropHands(m) {
  const drop = [];
  m.g.traverse(o => { if (o.userData.hand) drop.push(o); });
  for (const o of drop) if (o.parent) o.parent.remove(o);
  if (m.hshell && m.hshell.parent) m.hshell.parent.remove(m.hshell);
}
// A gun on its own (no hands) for the menus, with any attachments.
export function gunModel(id, att = null, accent = '#3ec1ff') {
  TPX = 88; PROP = false; BEAM = 0.35; const P = palette(accent);
  if (MELEE_PROP[id]) { const g = new THREE.Group(); if (id === 'sticks') for (const s of [-1, 1]) { const w = new THREE.Group(); w.rotation.set(s * 0.32, 0, 0); w.position.x = s * 0.022; g.add(w); stickParts(w, P); } else MELEE_PROP[id].make(g, P); BEAM = 4; mergeByMaterial(g); return { g }; }
  const m = id === 'knife' ? buildKnife(P) : BUILDERS[id](P, fitOf(id, att)); BEAM = 4;
  dropHands(m); mergeByMaterial(m.g); return m;
}
// one part on its own, for its picture in the armory
export function partModel(gun, id, accent = '#3ec1ff') {
  TPX = 88; PROP = false; BEAM = 0.12; const a = attOf(gun, id), m = BUILDERS[gun](palette(accent), fitOf(gun, { [a.slot]: id })), g = new THREE.Group(), list = []; BEAM = 4;
  m.g.updateMatrixWorld(true); m.g.traverse(o => { if (o.isMesh && (o.userData.part === a.slot || o.userData.beam)) list.push(o); });
  for (const o of list) { o.matrixWorld.decompose(o.position, o.quaternion, o.scale); g.add(o); }
  mergeByMaterial(g); return g;
}
// The same gun as one geometry for a player's hands, plus where the hands and the muzzle go. The owner's colour and
// weapon finish come from the shader, so everybody with the same gun and the same parts shares one geometry.
const props = new Map(), noVec = new THREE.Vector3();
export function gunProp(id, att = null) {
  const key = id + ':' + fits(id, att); let out = props.get(key); if (out) return out;
  TPX = 40; PROP = true;
  const P = worldPalette(), K = MELEE_PROP[id], hand = (z) => { const h = new THREE.Group(), o = new THREE.Object3D(); o.position.z = z; h.userData.hand = true; h.add(o); return h; };
  let m; if (K) { const g = new THREE.Group(), muzzle = new THREE.Object3D(), left = hand(K.left); muzzle.position.z = K.tip; K.make(g, P); g.add(left, hand(K.right), muzzle); m = { g, muzzle, left }; }
  else m = id === 'knife' ? buildKnife(P) : (BUILDERS[id] || BUILDERS.rifle)(P, fitOf(id, att));
  m.g.updateMatrixWorld(true);
  const hands = [], grip = (h) => h && h.children[0] ? h.children[0].getWorldPosition(new THREE.Vector3()) : null;
  m.g.traverse(o => { if (o.userData.hand) hands.push(o); });
  const left = grip(m.left), right = grip(hands.find(h => h !== m.left)) || noVec.clone();
  dropHands(m);
  const fat = K ? K.fat : id === 'knife' ? [1.8, 1.6, 1.4] : [1.4, 1.22, 1], fatM = new THREE.Matrix4().makeScale(...fat);   // chunkier than in first person, so it reads from across the map
  const geos = [], inv = new THREE.Matrix4();
  m.g.traverse(o => { if (!o.isMesh || !o.visible || !o.geometry.attributes.px || o.userData.lens) return; const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(inv.copy(o.matrixWorld).premultiply(fatM)); g.deleteAttribute('uv'); geos.push(g); });
  const geo = mergeGeometries(geos, false); for (const g of geos) g.dispose();
  TPX = 88; PROP = false; geo.userData.shared = true;
  out = { geo, muzzle: m.muzzle.position.clone().applyMatrix4(fatM), left: (left || right.clone()).applyMatrix4(fatM), right: right.applyMatrix4(fatM), beam: m.beamAt ? { c: m.beamAt[0], at: new THREE.Vector3(...m.beamAt.slice(1)).applyMatrix4(fatM) } : null };
  props.set(key, out);
  if (props.size > 90) { const [k, old] = props.entries().next().value; props.delete(k); old.geo.dispose(); }   // the oldest build goes; if somebody still holds it, it is simply uploaded again
  return out;
}
// grenades / blink disc in flight, one geometry each
const thrown = {};
export function throwGeo(kind) {
  if (thrown[kind]) return thrown[kind];
  TPX = 48; PROP = true; const g = new THREE.Group(), P = palette('#ffffff'); P.accent = { c: '#ffffff', k: PLATE + TINTED };
  if (kind === 'nade') grenadeParts(g, P); else if (kind === 'smoke') smokeParts(g, P); else if (kind === 'flash') flashParts(g, P); else discParts(g, P, 0.09);
  mergeByMaterial(g); TPX = 88; PROP = false;
  const geo = g.children[0].geometry; geo.scale(...(kind === 'blink' ? [2.2, 2.2, 2.2] : [2.6, 2.6, 2.6])); geo.userData.shared = true;
  return (thrown[kind] = geo);
}
