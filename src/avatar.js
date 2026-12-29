// Players, bots and infected: blocky "hop-bots", posed in code.
// The whole body is one mesh whose vertices carry a body-part number; each frame the pose below is solved
// here and sent to the shader as 15 matrices, so a character costs one draw call plus one for the gun.
// Feet are placed with inverse kinematics: a planted foot stays where it is on the ground while the body
// travels over it. Both hands are solved onto the gun, so any gun in any pose is actually being held.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lookById, finishById } from './cosmetics.js';
import { pixMat, boneDepthMat, rgb } from './gfx.js';
import { boxGeo, gunMat, litBy, newLight, probeAt, CLOTH, PLATE, GLOW, VISOR, METAL, PLAIN, CAMO, TINTED, lift, gloveOf } from './pixbox.js';
import { gunProp, finishLook, farBeam } from './guns.js';
import { PLAIN_KIT } from './kit.js';
import { BODY, SG_L, curve, poseQuat } from './melee.js';

// ------------------------------------------------------------------ the body
export const HIPS = 0, THIGH = [1, 4], SHIN = [2, 5], FOOT = [3, 6], TORSO = 7, HEAD = 8, UPARM = [9, 11], FOREARM = [10, 12], TOP = 13, EYES = 14, BONES = 15;   // pairs are [left, right]
const L_THIGH = 0.38, L_SHIN = 0.34, ANKLE = 0.08, L_UP = 0.28, L_FORE = 0.29;
const T = 'tint';
export const INFECTED = { id: 'infected', suit: '#7d9a52', dark: '#3f4f35', joint: '#5f4a52', visor: '#ff4a3a', topper: 'none', infected: true, pattern: 'camo' };
const bodies = new Map();

function bodyGeo(sk) {
  if (bodies.has(sk.id)) return bodies.get(sk.id);
  const S = lift(sk.suit, 0.3), D = lift(sk.dark, 0.2), J = lift(sk.joint, 0.34), V = sk.visor || T, G = sk.glow || null, cloth = sk.metal ? METAL : sk.pattern === 'camo' ? CAMO : CLOTH, parts = [];
  const add = (b, w, h, d, c, k, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const g = boxGeo(w, h, d, c === T ? '#ffffff' : c, c === T ? k + TINTED : k, 32);
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    g.translate(x, y, z); g.deleteAttribute('uv');
    g.setAttribute('bone', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(b), 1)); parts.push(g);
  };
  // hips: pelvis, belt with buckle and pouches
  add(HIPS, 0.4, 0.17, 0.25, S, cloth, 0, 0, 0);
  add(HIPS, 0.44, 0.07, 0.29, D, CLOTH, 0, 0.075, 0); add(HIPS, 0.09, 0.075, 0.02, J, METAL, 0, 0.075, -0.15);
  for (const x of [-0.15, 0.15]) add(HIPS, 0.1, 0.12, 0.06, D, CLOTH, x, 0.03, -0.155);
  add(HIPS, 0.22, 0.11, 0.07, D, CLOTH, 0, 0.03, 0.155); add(HIPS, 0.05, 0.13, 0.13, J, CLOTH, -0.225, 0, 0.01);
  // legs: thigh, knee, shin, boot
  for (const i of [0, 1]) {
    const s = i ? 1 : -1;
    add(THIGH[i], 0.175, 0.4, 0.2, S, cloth, 0, -0.19, 0); add(THIGH[i], 0.03, 0.17, 0.15, T, PLATE, s * 0.095, -0.12, 0); add(THIGH[i], 0.185, 0.035, 0.21, D, CLOTH, 0, -0.27, 0);
    add(SHIN[i], 0.14, 0.1, 0.15, J, CLOTH, 0, 0, 0); add(SHIN[i], 0.15, 0.13, 0.05, T, PLATE, 0, -0.01, -0.095);
    add(SHIN[i], 0.155, 0.32, 0.17, S, cloth, 0, -0.17, 0); add(SHIN[i], 0.17, 0.13, 0.19, D, CLOTH, 0, -0.28, 0);
    add(FOOT[i], 0.17, 0.1, 0.3, D, PLATE, 0, -0.015, -0.055); add(FOOT[i], 0.18, 0.035, 0.32, J, PLAIN, 0, -0.0625, -0.055);
  }
  if (!sk.infected) { add(THIGH[1], 0.05, 0.16, 0.1, D, CLOTH, 0.125, -0.19, 0); add(THIGH[1], 0.04, 0.07, 0.05, J, METAL, 0.125, -0.085, 0.015); }   // holster
  // torso: chest, plate, straps, backpack
  add(TORSO, 0.44, 0.16, 0.27, S, cloth, 0, 0.06, 0); add(TORSO, 0.5, 0.33, 0.31, S, cloth, 0, 0.295, 0);
  add(TORSO, 0.42, 0.22, 0.06, T, PLATE, 0, 0.33, -0.17); add(TORSO, 0.28, 0.1, 0.04, D, PLATE, 0, 0.155, -0.145);
  if (!sk.infected) {
    add(TORSO, 0.08, 0.03, 0.012, '#ffffff', PLAIN, 0.11, 0.375, -0.203); add(TORSO, 0.03, 0.08, 0.012, '#ffffff', PLAIN, 0.135, 0.345, -0.203);   // chest mark
    for (const x of [-0.15, 0.15]) add(TORSO, 0.06, 0.335, 0.322, D, CLOTH, x, 0.297, 0);
    add(TORSO, 0.34, 0.36, 0.14, D, CLOTH, 0, 0.27, 0.22); add(TORSO, 0.26, 0.15, 0.05, J, CLOTH, 0, 0.18, 0.305); add(TORSO, 0.36, 0.09, 0.11, J, CLOTH, 0, 0.475, 0.21);
    add(TORSO, 0.07, 0.12, 0.03, G || T, G ? GLOW : PLATE, 0.09, 0.345, 0.3); add(TORSO, 0.018, 0.24, 0.018, J, PLAIN, -0.14, 0.62, 0.22);
  }
  add(TORSO, 0.26, 0.06, 0.26, D, CLOTH, 0, 0.465, 0);
  // arms: shoulder pad, elbow, bracer, glove
  for (const i of [0, 1]) {
    const s = i ? 1 : -1;
    add(UPARM[i], 0.145, 0.3, 0.155, S, cloth, 0, -0.13, 0); add(UPARM[i], 0.19, 0.13, 0.21, T, PLATE, s * 0.015, 0.005, 0); add(UPARM[i], 0.17, 0.04, 0.19, D, CLOTH, s * 0.01, -0.075, 0);
    add(FOREARM[i], 0.13, 0.1, 0.13, J, CLOTH, 0, 0, 0); add(FOREARM[i], 0.135, 0.22, 0.14, S, cloth, 0, -0.11, 0); add(FOREARM[i], 0.15, 0.08, 0.155, T, PLATE, 0, -0.14, 0);
    add(FOREARM[i], 0.13, 0.12, 0.14, sk.infected ? S : gloveOf(sk), CLOTH, 0, -0.27, 0);
    if (sk.infected) for (const x of [-0.045, 0, 0.045]) add(FOREARM[i], 0.022, 0.15, 0.026, '#f3ecd2', PLAIN, x, -0.38, -0.04, -0.25);   // claws
  }
  // head: helmet, face plate with two pixel eyes, ear pieces
  add(HEAD, 0.14, 0.08, 0.14, J, CLOTH, 0, 0, 0); add(HEAD, 0.42, 0.38, 0.42, S, cloth, 0, 0.21, 0);
  add(HEAD, 0.38, 0.19, 0.03, D, PLATE, 0, 0.215, -0.215); add(HEAD, 0.33, 0.14, 0.02, '#1c2230', VISOR, 0, 0.215, -0.228); add(HEAD, 0.25, 0.08, 0.05, D, PLATE, 0, 0.07, -0.215);
  add(HEAD, 0.44, 0.06, 0.44, T, PLATE, 0, 0.405, 0); add(HEAD, 0.3, 0.15, 0.03, D, PLATE, 0, 0.14, 0.215);
  for (const x of [-0.23, 0.23]) { add(HEAD, 0.05, 0.16, 0.16, D, PLATE, x, 0.2, 0.01); add(HEAD, 0.02, 0.08, 0.08, T, PLATE, x * 1.13, 0.2, 0.01); }
  for (const x of [-0.075, 0.075]) add(EYES, sk.infected ? 0.085 : 0.065, sk.infected ? 0.06 : 0.09, 0.014, V, GLOW, x, 0, -0.236);
  if (sk.infected) add(HEAD, 0.2, 0.04, 0.02, '#f3ecd2', PLAIN, 0, 0.105, -0.245);   // teeth
  // helmet decorations
  const k = sk.topper || 'antenna0', gold = sk.trim || '#ffc83d', GL = G || T, gk = G ? GLOW : PLATE;
  if (k === 'antenna0') { add(TOP, 0.04, 0.17, 0.04, D, METAL, 0.13, 0.08, 0.08); add(TOP, 0.06, 0.05, 0.06, T, PLATE, 0.13, 0.18, 0.08); }
  else if (k === 'antenna') { add(TOP, 0.03, 0.27, 0.03, D, METAL, 0.12, 0.13, 0.06); add(TOP, 0.08, 0.08, 0.08, GL, gk, 0.12, 0.3, 0.06); }
  else if (k === 'cap') { add(HEAD, 0.46, 0.09, 0.46, D, CLOTH, 0, 0.45, 0); add(HEAD, 0.4, 0.03, 0.18, D, CLOTH, 0, 0.42, -0.31); add(HEAD, 0.14, 0.06, 0.02, T, PLATE, 0, 0.455, -0.235); }
  else if (k === 'ears') for (const s of [-1, 1]) { const h = sk.earsTall ? 0.34 : 0.17; add(TOP, 0.11, h, 0.08, S, cloth, s * 0.12, h / 2, 0.02, 0, 0, -s * (sk.earsTall ? 0.1 : 0.22)); add(TOP, 0.055, h * 0.68, 0.02, T, PLATE, s * 0.124, h / 2 - 0.01, -0.03, 0, 0, -s * (sk.earsTall ? 0.1 : 0.22)); }
  else if (k === 'fin') { add(HEAD, 0.06, 0.13, 0.36, T, PLATE, 0, 0.49, 0.03); add(HEAD, 0.06, 0.07, 0.2, T, PLATE, 0, 0.58, 0.09); }
  else if (k === 'mohawk') for (let i = 0; i < 5; i++) add(TOP, 0.07, 0.12 + (i % 2) * 0.05, 0.065, GL, gk, 0, 0.055 + (i % 2) * 0.025, -0.16 + i * 0.08);
  else if (k === 'horns') for (const s of [-1, 1]) { add(HEAD, 0.14, 0.09, 0.09, '#efe6cf', PLATE, s * 0.27, 0.36, 0); add(HEAD, 0.08, 0.16, 0.08, '#efe6cf', PLATE, s * 0.33, 0.45, 0); add(HEAD, 0.05, 0.1, 0.05, '#fff8e6', PLATE, s * 0.33, 0.57, 0); }
  else if (k === 'halo') for (const [w, d, x, z] of [[0.36, 0.05, 0, -0.16], [0.36, 0.05, 0, 0.16], [0.05, 0.27, -0.155, 0], [0.05, 0.27, 0.155, 0]]) add(TOP, w, 0.045, d, G || sk.trim || '#ffe680', GLOW, x, 0.15, z);
  else if (k === 'crown') { add(HEAD, 0.4, 0.07, 0.4, gold, METAL, 0, 0.465, 0); for (const x of [-0.17, 0, 0.17]) for (const z of [-0.17, 0, 0.17]) if (x || z) add(HEAD, 0.06, 0.09, 0.06, gold, METAL, x, 0.54, z); add(HEAD, 0.06, 0.05, 0.02, sk.trim ? '#ffffff' : '#ff4a5e', GLOW, 0, 0.465, -0.205); }
  // skin patterns
  if (sk.pattern === 'stripe') {
    for (const s of [-1, 1]) { add(TORSO, 0.012, 0.34, 0.05, GL, GLOW, s * 0.254, 0.27, -0.05); add(HEAD, 0.012, 0.05, 0.3, GL, GLOW, s * 0.214, 0.345, 0); }
    for (const i of [0, 1]) { const s = i ? 1 : -1; add(SHIN[i], 0.012, 0.2, 0.035, GL, GLOW, s * 0.08, -0.12, 0); add(UPARM[i], 0.012, 0.14, 0.035, GL, GLOW, s * 0.076, -0.18, 0); }
  } else if (sk.pattern === 'hazard') for (let i = 0; i < 5; i++) add(TORSO, 0.056, 0.05, 0.012, i % 2 ? '#22242c' : sk.trim || '#ffd60a', PLAIN, -0.112 + i * 0.056, 0.245, -0.203);
  const g = mergeGeometries(parts, false); for (const q of parts) q.dispose();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.9); g.userData.shared = true;
  bodies.set(sk.id, g); return g;
}
let bodyMat = null, depthMat = null;

// ------------------------------------------------------------------ name tags
export function makeNameTag(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 48;
  const g = c.getContext('2d');
  g.font = '800 27px Rubik, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = Math.min(204, g.measureText(text).width), x = 128 - w / 2;
  g.lineJoin = 'round'; g.lineWidth = 7; g.strokeStyle = 'rgba(12,15,24,0.9)'; g.strokeText(text, 134, 25, 204);
  g.fillStyle = 'rgba(12,15,24,0.9)'; g.fillRect(x - 17, 15, 18, 18);
  g.fillStyle = color; g.fillRect(x - 14, 18, 12, 12);
  g.fillStyle = '#ffffff'; g.fillText(text, 134, 25, 204);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, depthWrite: false, transparent: true, toneMapped: false }));
  s.scale.set(1.5, 0.281, 1);
  return s;
}

// ------------------------------------------------------------------ contact shadows
// one instanced draw for everybody: a small pixelated disc on the ground, fading as you leave it
export class Blobs {
  constructor(scene, max = 32) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, -1], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage); this.k = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('at', this.at); g.setAttribute('k', this.k); g.instanceCount = 0; this.g = g; this.max = max;
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
      vertexShader: 'attribute vec4 at; attribute float k; varying vec2 vQ; varying float vK; void main() { vQ = position.xz; vK = k; gl_Position = projectionMatrix * viewMatrix * vec4(at.xyz + position * at.w, 1.0); }',
      fragmentShader: 'varying vec2 vQ; varying float vK; void main() { vec2 q = (floor(vQ * 7.0) + 0.5) / 7.0; float r = length(q); if (r > 1.0) discard; gl_FragColor = vec4(0.07, 0.08, 0.16, vK * (r < 0.62 ? 1.0 : 0.55)); }' });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; scene.add(this.mesh);
  }
  begin(k) { this.n = 0; this.s = k; }
  add(x, y, z, h) { if (this.n >= this.max || h > 4) return; const i = this.n++; this.at.array.set([x, y + 0.012, z, 0.46 - Math.max(0, h) * 0.05], i * 4); this.k.array[i] = this.s * Math.max(0, 1 - h / 4); }
  end() { this.g.instanceCount = this.n; this.at.needsUpdate = this.k.needsUpdate = true; }
}

// ------------------------------------------------------------------ small maths
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const mix = (a, b, k) => a + (b - a) * k;
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const frac = (x) => x - Math.floor(x);
const wrap = (a) => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI; };
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3(), _w = new THREE.Vector3();
const compose = (M, x, y, z, rx, ry, rz) => M.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _one);

// one limb segment from (ax,ay,az) to (bx,by,bz): the part's -Y runs along it, X is the hinge axis
function segment(a, i, ax, ay, az, bx, by, bz, len, X) {
  const yx = (ax - bx) / len, yy = (ay - by) / len, yz = (az - bz) / len, o = i * 16;
  a[o] = X[0]; a[o + 1] = X[1]; a[o + 2] = X[2]; a[o + 3] = 0; a[o + 4] = yx; a[o + 5] = yy; a[o + 6] = yz; a[o + 7] = 0;
  a[o + 8] = X[1] * yz - X[2] * yy; a[o + 9] = X[2] * yx - X[0] * yz; a[o + 10] = X[0] * yy - X[1] * yx; a[o + 11] = 0;
  a[o + 12] = ax; a[o + 13] = ay; a[o + 14] = az; a[o + 15] = 1;
}
const _X = [0, 0, 0], END = [0, 0, 0];
// two-bone limb from H to the target, bending towards (px,py,pz); END gets where it really ends
function limb(a, i1, i2, hx, hy, hz, tx, ty, tz, px, py, pz, l1, l2) {
  let dx = tx - hx, dy = ty - hy, dz = tz - hz; const d = Math.hypot(dx, dy, dz) || 1e-5, D = Math.max(Math.abs(l1 - l2) + 0.05, Math.min((l1 + l2) * 0.998, d));
  dx /= d; dy /= d; dz /= d;
  const q = px * dx + py * dy + pz * dz; let ex = px - dx * q, ey = py - dy * q, ez = pz - dz * q; const el = Math.hypot(ex, ey, ez) || 1e-5; ex /= el; ey /= el; ez /= el;
  const c = (l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), s = Math.sqrt(Math.max(0, 1 - c * c));
  const kx = hx + (dx * c + ex * s) * l1, ky = hy + (dy * c + ey * s) * l1, kz = hz + (dz * c + ez * s) * l1;
  END[0] = hx + dx * D; END[1] = hy + dy * D; END[2] = hz + dz * D;
  _X[0] = dy * ez - dz * ey; _X[1] = dz * ex - dx * ez; _X[2] = dx * ey - dy * ex;
  segment(a, i1, hx, hy, hz, kx, ky, kz, l1, _X); segment(a, i2, kx, ky, kz, END[0], END[1], END[2], l2, _X);
}

// how each gun is held: offset from the middle of the shoulders in the aim frame, how far the chest turns side-on
const LONG = { at: [0.135, 0.03, -0.29], blade: -0.5 }, HAND = { at: [0.035, 0.05, -0.47], blade: -0.1 };
const HOLD = { pistol: HAND, hcannon: HAND, mpistol: HAND, smg: { at: [0.12, 0.02, -0.33], blade: -0.42 } };
const GUN_SCALE = 0.92;
const _np = [], KNIFE_TIME = 0.34;

export class Avatar {
  // kit = what the weapons look like: { f: finish, m: melee weapon, a: { gun: attachments } } (kit.js)
  constructor(color, name, skinId = 'default', kit = null) {
    this.color = color; this.kit = kit || PLAIN_KIT; this.noTag = false;   // noTag: an enemy whose name you don't get to see
    const sk = this.skin = skinId === 'infected' ? INFECTED : lookById(skinId);
    if (!bodyMat) { bodyMat = pixMat({ detail: true, vcol: true, live: true, bones: BONES }); depthMat = boneDepthMat(BONES); }
    const L = this.L = newLight(); L.tint.copy(rgb(color)); L.bones = this.bones = new Float32Array(BONES * 16);
    for (let i = 0; i < BONES; i++) for (const k of [0, 5, 10, 15]) this.bones[i * 16 + k] = 1;
    this.root = new THREE.Group();
    const m = this.mesh = litBy(new THREE.Mesh(bodyGeo(sk), bodyMat), L);
    m.castShadow = true; m.customDepthMaterial = depthMat; m.onBeforeShadow = (r, o, c, sc, g, dm) => { dm.uniforms.uBones.value = L.bones; dm.uniformsNeedUpdate = true; };
    this.root.add(m);
    this.gl = { ...L, bones: null, fin: finishLook(finishById(this.kit.f)) };   // the gun shares the body's light, tint and flash, and has its own finish
    this.gunId = 'rifle'; this.prop = this._propOf('rifle');
    this.gun = litBy(new THREE.Mesh(this.prop.geo, gunMat()), this.gl);
    this.gun.castShadow = true; this.gun.matrixAutoUpdate = false; this.root.add(this.gun); this.gun2 = null; this.beam = null; this.showing = 'rifle'; this._setProp('rifle');
    this.tag = makeNameTag(name, color); this.tag.position.y = 2.12; this.root.add(this.tag);

    this.H = new THREE.Matrix4(); this.TM = new THREE.Matrix4(); this.HM = new THREE.Matrix4(); this.G = new THREE.Matrix4(); this.A = new THREE.Matrix4(); this.M = new THREE.Matrix4();
    this.t = Math.random() * 20; this.phase = Math.random();
    this.move = 0; this.air = 0; this.rise = 0; this.slide = 0; this.crouch = 0; this.legYaw = 0; this.turnT = 0; this.worldLeg = null;
    this.vf = 0; this.vs = 0; this.squash = 0; this.squashV = 0; this.wasAir = false; this.vy = 0;
    this.kick = 0; this.kickV = 0; this.hurtT = 0; this.flinch = 0; this.meleeT = 0; this.swap = 0; this.side = 1; this.wob = 0; this.wobV = 0; this.blink = 2 + Math.random() * 3; this.lastSp = 0;
    this.gp = null; this.dead = false; this.deadT = 0; this.age = 9; this.push = [0, 1]; this.lit = 0; this.pitch = 0; this.hp = null; this.reload = 0;
  }

  setName(name, color) {
    this.root.remove(this.tag); this.tag.material.map.dispose(); this.tag.material.dispose();
    this.tag = makeNameTag(name, color); this.tag.position.y = 2.12; this.root.add(this.tag); this.color = color; this.L.tint.copy(rgb(color));
  }

  // a teammate's name shows through walls, so you always know where they are
  tagThrough(on) { const m = this.tag.material; if (m.depthTest === !on) return; m.depthTest = !on; m.needsUpdate = true; this.tag.renderOrder = on ? 6 : 0; }

  shoot() { this.kickV += 5.5; }
  get blade() { return this.skin.infected ? 'claws' : this.kit.m; }
  melee() {
    const a = this.kit.a[this.gunId]; this.stab = this.gunId !== 'knife' && !!a && a.muzzle === 'spike';   // a bayonet: stab with the gun
    this.meleeD = !this.stab && BODY[this.blade] ? BODY[this.blade].time : KNIFE_TIME; this.meleeT = this.meleeD; this.side = -this.side;
  }
  // somebody changed their finish, melee weapon or attachments
  setKit(kit) { this.kit = kit || PLAIN_KIT; this.gl.fin = finishLook(finishById(this.kit.f)); this._setProp(this.showing); }
  // build these ahead of time, so nobody's first weapon switch costs a frame
  prewarm(ids) { for (const id of ids) if (id) this._propOf(id); this._propOf('knife'); }
  _propOf(id) { return id === 'knife' ? gunProp(this.kit.m) : gunProp(id, this.kit.a[id]); }
  // hit reaction; from = where the shot came from (world), used for the direction the body falls
  hurt(from = null) {
    this.hurtT = 0.11; this.flinch = 1;
    if (from) { const dx = this.root.position.x - from[0], dz = this.root.position.z - from[2], l = Math.hypot(dx, dz); if (l > 0.1) this.push = [dx / l, dz / l]; }
  }

  _weapon(id) {
    if (id === this.gunId) return;
    this.gunId = id; this._setProp(id);
  }
  // the mesh in the hand (a melee weapon for a moment during a quick melee), a second stick, a laser beam
  _setProp(id) {
    this.showing = id; const p = this.prop = this._propOf(id), two = id === 'knife' && this.kit.m === 'sticks'; this.gun.geometry = p.geo;
    if (two && !this.gun2) { this.gun2 = litBy(new THREE.Mesh(p.geo, gunMat()), this.gl); this.gun2.castShadow = true; this.gun2.matrixAutoUpdate = false; this.root.add(this.gun2); }
    if (this.gun2) { this.gun2.visible = two; this.gun2.geometry = p.geo; }
    if (p.beam) { const b = farBeam(p.beam.c); if (!this.beam) { this.beam = new THREE.Mesh(b.geo, b.mat); this.gun.add(this.beam); } this.beam.material = b.mat; this.beam.position.copy(p.beam.at); this.beam.visible = true; } else if (this.beam) this.beam.visible = false;
  }

  // st: { pos, yaw, pitch, vel, crouched, airborne, sliding, alive, weapon } + optional { reload 0..1, protect, zombie, hp, ground(x, y, z) }
  update(dt, st) {
    dt = Math.max(0, Math.min(dt || 0, 0.1)); this.t += dt; this.age += dt;
    const a = this.bones, L = this.L, dead = !st.alive;
    // ---- alive <-> dead
    if (dead && !this.dead) { this.dead = true; this.deadT = 0; this.tag.visible = false; this.fall = st.pos[1]; this.fallV = 0; this.floor = st.ground ? st.ground(st.pos[0], st.pos[1], st.pos[2]) : st.pos[1]; this.gunV = [(Math.random() - 0.5) * 1.6, 2.2, (Math.random() - 0.5) * 1.6]; this.gunSpin = (Math.random() - 0.5) * 9; this.G0 = this.G.clone(); }
    if (!dead && this.dead) { this.dead = false; this.tag.visible = true; this.age = 0; this.hp = null; this.squash = 0; this.move = this.slide = this.air = 0; this.kick = this.kickV = 0; }
    if (dead) this.deadT += dt;
    this.root.visible = !dead || this.deadT < 1.7;
    if (!this.root.visible) return;
    this.tag.visible = !dead && !this.noTag;
    if (st.hp !== undefined) { if (this.hp !== null && st.hp < this.hp - 0.5 && this.hurtT <= 0 && this.t - (this.hitAt || -9) > 0.25) this.hurt(); this.hp = st.hp; }
    if (this.hurtT > 0) this.hitAt = this.t;

    // ---- velocity in the character's frame
    const sy = Math.sin(st.yaw), cy = Math.cos(st.yaw), V = dead ? [0, 0, 0] : st.vel;
    const f = -V[0] * sy - V[2] * cy, s = V[0] * cy - V[2] * sy, sp = Math.hypot(f, s), zom = !!st.zombie;
    const air = !!st.airborne && !dead, sl = !!st.sliding && !dead, cr = !!st.crouched && !sl && !dead;
    const k14 = damp(14, dt), k10 = damp(10, dt);
    this.move += (sm(0.25, 2.4, sp) - this.move) * k14; this.air += ((air ? 1 : 0) - this.air) * damp(air ? 13 : 20, dt);
    this.slide += ((sl ? 1 : 0) - this.slide) * damp(15, dt); this.crouch += ((cr ? 1 : 0) - this.crouch) * damp(15, dt);
    const vy = V[1] || 0; this.rise += ((vy > 0.6 ? 1 : vy < -1.5 ? 0 : 0.5) - this.rise) * damp(7, dt);
    // leaning into acceleration, a springy landing, recoil and flinch
    this.vf += (f - this.vf) * damp(5, dt); this.vs += (s - this.vs) * damp(5, dt);
    if (this.wasAir && !air) this.squashV -= Math.min(2.6, 0.5 + Math.abs(this.vy) * 0.17);
    this.wasAir = air; if (air) this.vy = vy;
    for (let h = dt, n = Math.ceil(dt / 0.008), i = 0; i < n; i++) {
      const q = h / n; this.squashV += (-240 * this.squash - 22 * this.squashV) * q; this.squash += this.squashV * q;
      this.kickV += (-420 * this.kick - 30 * this.kickV) * q; this.kick += this.kickV * q;
      this.wobV += (-150 * this.wob - 7 * this.wobV + (this.lastSp - sp) * 9 - vy * 1.6 * (air ? 1 : 0)) * q; this.wob += this.wobV * q;
    }
    this.lastSp += (sp - this.lastSp) * damp(9, dt);
    this.hurtT = Math.max(0, this.hurtT - dt); this.flinch *= Math.exp(-dt * 9); this.pitch += (st.pitch - this.pitch) * damp(30, dt);
    if (st.weapon !== this.wantGun) { if (this.wantGun !== undefined && !dead) this.swap = 1; this.wantGun = st.weapon; if (this.swap === 0) this._weapon(st.weapon); }
    if (this.swap > 0) { const was = this.swap; this.swap = Math.max(0, this.swap - dt / 0.3); if (was > 0.55 && this.swap <= 0.55) this._weapon(this.wantGun); }
    if (this.meleeT > 0) this.meleeT = Math.max(0, this.meleeT - dt);
    const hand = this.meleeT > 0 && !st.zombie && !this.stab ? 'knife' : this.gunId; if (hand !== this.showing) this._setProp(hand);
    this.reload += (((st.reload || 0) > 0 && !dead ? 1 : 0) - this.reload) * k10;

    // ---- hips turn towards where the feet are going; standing still, the feet stay put until the body has turned a lot
    const mv = this.move * (1 - this.air), am = this.move;
    let want = 0; if (sp > 0.5) { let th = Math.atan2(s, f); if (Math.abs(th) > 1.75) th -= Math.sign(th) * Math.PI; want = -Math.max(-0.85, Math.min(0.85, th * 0.72)); }
    if (this.worldLeg === null || air || sl || sp > 0.5 || dead) { this.legYaw += (want * (1 - this.slide) - this.legYaw) * k10; this.worldLeg = st.yaw + this.legYaw; this.turnT = 0; }
    else {
      let off = wrap(this.worldLeg - st.yaw); if (Math.abs(off) > 0.75 && this.turnT <= 0) this.turnT = 0.3;
      if (this.turnT > 0) { this.turnT -= dt; this.worldLeg -= off * damp(13, dt); off = wrap(this.worldLeg - st.yaw); }
      if (Math.abs(off) > 1.4) { off = Math.sign(off) * 1.4; this.worldLeg = st.yaw + off; } this.legYaw = off;
    }
    const lc = Math.cos(this.legYaw), ls = Math.sin(this.legYaw);

    // ---- stride
    const cyc = cr ? 0.95 + 0.2 * sp : 1.25 + 0.24 * sp, front = 0.1 + 0.024 * sp, back = 0.12 + 0.04 * sp, S = front + back, duty = Math.min(0.6, S / cyc);
    if (!air && !sl && sp > 0.15) this.phase = frac(this.phase + dt * sp / cyc); else if (air) this.phase = frac(this.phase + dt * 0.25);
    const w1 = this.phase * Math.PI * 2, mid = (this.phase - duty / 2) * Math.PI * 4, bob = -Math.cos(mid) * am, swing = Math.sin((this.phase - duty / 2) * Math.PI * 2) * am;
    const C = this.crouch, Sl = this.slide, Ar = this.air, idle = 1 - am, breathe = Math.sin(this.t * 1.9);
    const dk = dead ? sm(0, 0.25, this.deadT) : 0, lurch = zom ? Math.sin(this.t * 2.3 + 1) : 0;

    // ---- hips
    let hy = mix(0.805 - 0.02 * am + bob * 0.03, 0.4 + bob * 0.012, C); hy = mix(hy, 0.34, Sl); hy = mix(hy, 0.84 - 0.03 * (1 - this.rise), Ar) + this.squash * 0.16 + breathe * 0.003 * idle; hy = Math.max(0.26, hy);
    const hx = Math.sin(w1 - 0.6) * 0.018 * mv + Math.sin(this.t * 0.8) * 0.008 * idle * (1 - Ar), hz = 0.14 * C + 0.1 * Sl;
    const hroll = -swing * 0.05 * (1 - Ar) - this.vs * 0.006, hyaw = this.legYaw + swing * 0.13 * (1 - Ar), hpitch = -0.05 * am - 0.25 * C + 0.45 * Sl;
    compose(this.H, hx, hy, hz, hpitch, hyaw, hroll);

    // ---- torso: leans with speed and acceleration, turns side-on behind a long gun, follows the aim a little
    const h = zom ? null : HOLD[this.gunId] || LONG, knife = this.gunId === 'knife' || (this.meleeT > 0 && !this.stab) || zom, MB = knife && !zom ? BODY[this.kit.m] : null;
    const pt = this.pitch, m1 = this.meleeT > 0 ? 1 - this.meleeT / this.meleeD : 0, arc = this.meleeT > 0 ? Math.sin(Math.min(1, m1 * 1.15) * Math.PI) : 0;
    let lean = -0.05 - f * 0.016 - (f - this.vf) * 0.035 + pt * 0.22; lean = mix(lean, -0.62 + pt * 0.3, C); lean = mix(lean, 0.42 + pt * 0.2, Sl); lean = mix(lean, -0.13 * this.rise + 0.03 + pt * 0.2, Ar) - this.squash * -0.9;
    lean += this.kick * 0.35 + this.flinch * 0.16 - (zom ? 0.22 + 0.05 * lurch : 0) - arc * (zom ? 0.35 : 0.12);
    const blade = knife ? (zom ? 0 : 0.2) : h.blade; this.bl = this.bl === undefined ? blade : this.bl + (blade - this.bl) * k10;
    const tyaw = this.bl - swing * 0.07 * (1 - Ar) + (knife && arc ? -this.side * (m1 - 0.45) * 1.3 : 0), troll = -s * 0.013 - (s - this.vs) * 0.02 + swing * 0.02 + 0.1 * Sl + (zom ? lurch * 0.08 : 0) + this.flinch * 0.06;
    _v.set(0, 0.06, 0).applyMatrix4(this.H); compose(this.TM, _v.x, _v.y + breathe * 0.004, _v.z, lean, tyaw * (1 - dk), troll);
    // ---- head looks where the player aims
    _v.set(0, 0.46, 0).applyMatrix4(this.TM); compose(this.HM, _v.x, _v.y, _v.z, Math.max(-1.1, Math.min(1.1, pt * 0.85)) * (1 - dk) + this.kick * 0.1 + this.flinch * 0.22 + (dead ? -0.35 * dk : 0), (zom ? lurch * 0.12 : 0), troll * 0.4 + (zom ? 0.16 + lurch * 0.1 : 0));
    this.H.toArray(a, 0); this.TM.toArray(a, TORSO * 16); this.HM.toArray(a, HEAD * 16);
    this.blink -= dt; if (this.blink < -0.13) this.blink = 1.8 + Math.random() * 4;
    this.M.makeScale(1, dead ? 0.25 : this.blink < 0 ? 0.12 : 1, 1).setPosition(0, 0.215, 0).premultiply(this.HM).toArray(a, EYES * 16);
    compose(this.M, 0, 0.42, 0, Math.max(-0.5, Math.min(0.5, this.wob * 0.12)), 0, Math.max(-0.3, Math.min(0.3, -this.vs * 0.01 + Math.sin(this.t * 3.1) * 0.02))).premultiply(this.HM).toArray(a, TOP * 16);

    // ---- legs
    const dx = sp > 0.1 ? s / sp : 0, dz = sp > 0.1 ? -f / sp : -1, liftH = (0.07 + 0.036 * sp) * (f < -0.5 ? 0.6 : 1) * (1 - 0.5 * C), stand = mix(0.15, 0.1, am) + 0.045 * C;
    for (let i = 0; i < 2; i++) {
      const sd = i ? 1 : -1, ph = frac(this.phase + i * 0.5); let r, y, tilt;
      if (ph < duty) { const u = ph / duty, e = Math.max(0, u - 0.55) / 0.45; r = front - S * u; y = 0.11 * e * e; tilt = -0.72 * e * e + 0.24 * Math.max(0, 1 - u * 7); }   // planted: moves back exactly as fast as the body moves forward
      else { const u = (ph - duty) / (1 - duty), u2 = u * u, u3 = u2 * u, m0 = -0.75 * S; r = -(2 * u3 - 3 * u2 + 1) * back + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * front + (u3 - u2) * m0; y = 0.11 * (1 - u) * (1 - u) + liftH * Math.sin(Math.PI * Math.pow(u, 0.72)); tilt = -0.72 * Math.pow(1 - u, 1.4) - 0.5 * Math.sin(Math.PI * Math.min(1, u * 1.5)) * am + 0.24 * sm(0.55, 0.95, u); }
      if (f < -0.5) tilt *= 0.5;
      // standing: one foot slightly ahead; crouched: down on the ball of the back foot
      const ix = sd * stand, iz = (i ? 0.1 : -0.09) + C * (i ? 0.16 : -0.12), iy = C * (i ? 0.08 : 0) + (this.turnT > 0 ? Math.max(0, Math.sin((0.3 - this.turnT) / 0.3 * Math.PI * 2 + (i ? Math.PI : 0))) * 0.09 : 0);
      let tx = (ix * lc + iz * ls) * 1, tz = -ix * ls + iz * lc, ty = iy, tp = i ? -0.55 * C : 0;
      tx = mix(tx, (sd * stand) * lc + dx * r, am); tz = mix(tz, -(sd * stand) * ls + dz * r + 0.02 + 0.06 * C, am); ty = mix(ty, y, am); tp = mix(tp, tilt, am);
      // in the air: knee drive on the way up, legs reaching for the ground on the way down
      if (Ar > 0.01) {
        const R = this.rise, drift = Math.sin(this.t * 5 + i * 3) * 0.03, lead = i ? 0 : 1, vx = dx * 0.1 * am, vz = dz * 0.12 * am;
        tx = mix(tx, sd * 0.13 + vx, Ar); ty = mix(ty, hy - 0.12 - mix(lead ? 0.6 : 0.63, lead ? 0.36 : 0.56, R) + drift, Ar); tz = mix(tz, mix(lead ? -0.13 : 0.08, lead ? -0.2 : 0.24, R) + vz + drift, Ar); tp = mix(tp, mix(-0.12, lead ? -0.15 : -0.8, R), Ar);
      }
      if (Sl > 0.01) { tx = mix(tx, i ? 0.2 : -0.09, Sl); ty = mix(ty, i ? 0.03 : 0.05, Sl); tz = mix(tz, i ? -0.18 : -0.62, Sl); tp = mix(tp, i ? 0.1 : 0.45, Sl); }
      if (dead) { tx = mix(tx, sd * 0.22, dk); ty = mix(ty, i ? 0.12 : 0.02, dk); tz = mix(tz, i ? -0.12 : 0.06, dk); tp = mix(tp, -0.5, dk); }
      _v.set(sd * 0.115, -0.045, 0).applyMatrix4(this.H);
      const out = 0.12 * sd + 0.9 * Sl * (i ? 0.8 : 0) + 0.35 * C * sd, px = -ls + out * lc, pz = -lc - out * ls;   // knees point where the hips point, a little outwards
      limb(a, THIGH[i], SHIN[i], _v.x, _v.y, _v.z, tx, ty + ANKLE, tz, px, 0.12 + 0.5 * Sl * i, pz, L_THIGH, L_SHIN);
      compose(this.M, END[0], END[1], END[2], tp, this.legYaw - sd * 0.12, 0).toArray(a, FOOT[i] * 16);
    }

    // ---- the gun, in a frame that swings around the shoulders with the aim
    _w.set(0, 0.36, 0).applyMatrix4(this.TM); const armed = !zom;
    const sw = this.swap > 0 ? Math.sin(this.swap * Math.PI) : 0, rl = this.reload, bx = Math.sin(w1) * 0.012 * mv, by = Math.abs(Math.cos(w1)) * -0.014 * mv + breathe * 0.004;
    compose(this.A, _w.x, _w.y, _w.z, pt * (1 - dk), 0, 0);
    if (!knife) {
      const o = h.at; compose(this.G, o[0] + bx, o[1] + by - sw * 0.2 - rl * 0.05, o[2] + this.kick * 0.55 + sw * 0.08 - (this.stab ? arc * 0.4 : 0), this.kick * 0.9 - sw * 0.9 + rl * 0.22, rl * 0.25, rl * 0.45 + sw * 0.3 + swing * 0.02);
    } else if (MB) {   // katana in both hands, or a stick in each: poses from melee.js, the cut comes from alternating sides
      const cut = m1 > 0, sticks = this.kit.m === 'sticks', R = !sticks || this.side > 0 || !cut, p = cut && R ? curve(this.side > 0 ? MB.cut : MB.cutL, m1, _np) : MB.guard, sway = breathe * 0.006 - swing * 0.018;
      this.G.compose(_v.set(p[0] + bx, p[1] + by - sw * 0.25 + sway, p[2] + sw * 0.1), poseQuat(p, _q), _one);
      if (sticks) { const l = cut && !R ? curve(MB.cutL, m1, _np) : SG_L; this.G2 = this.G2 || new THREE.Matrix4(); this.G2.compose(_v.set(l[0] + bx, l[1] + by - sw * 0.25 - sway, l[2] + sw * 0.1), poseQuat(l, _q), _one).premultiply(this.A).scale(_v.setScalar(GUN_SCALE)); }
    } else if (armed) {   // knife: low guard, or a wide cut across the body
      const sgn = this.side, ang = arc ? (m1 - 0.42) * 2.3 * sgn : 0;
      compose(this.G, 0.24 - arc * 0.3 * (sgn > 0 ? m1 * 1.5 : 1 - m1) + bx, -0.12 + arc * 0.16 + by - sw * 0.2, -0.36 - arc * 0.2, 0.35 * (1 - arc), 0.25 + ang, arc * 1.1 * sgn);
    }
    this.G.premultiply(this.A).scale(_v.setScalar(GUN_SCALE));
    // ---- arms: hands go to the gun's grips; the front hand slides along the gun if it is out of reach
    for (let i = 0; i < 2; i++) {
      const sd = i ? 1 : -1; let tx, ty, tz; _v.set(sd * 0.3, 0.385, 0).applyMatrix4(this.TM); const ax = _v.x, ay = _v.y, az = _v.z;
      if (zom) {   // reaching out in front, swaying; a swipe pulls both claws down through the target
        const w = Math.sin(this.t * 2.1 + i * 2) * 0.05, sel = i === (this.side > 0 ? 1 : 0) ? 1 : 0.45; _v.set(sd * (0.2 - arc * 0.14 * sel), 0.02 + w - 0.09 * i + arc * (0.3 - m1 * 0.95) * sel, -0.5 + w * 0.4 - arc * 0.08).applyMatrix4(this.A); tx = _v.x; ty = _v.y; tz = _v.z;
      } else if (knife && !i && !MB) {   // free hand: guard up, pumping while running
        _v.set(-0.24 + 0.05 * arc, -0.17 + 0.05 * swing, -0.26 - swing * 0.2).applyMatrix4(this.TM.clone().setPosition(_w)); tx = _v.x; ty = _v.y; tz = _v.z;
      } else {
        const g = i ? this.prop.right : this.prop.left, GM = MB && !i && this.kit.m === 'sticks' ? this.G2 : this.G; _v.copy(g).applyMatrix4(GM); tx = _v.x; ty = _v.y; tz = _v.z;
        const e = GM.elements, zx = e[8] / GUN_SCALE, zy = e[9] / GUN_SCALE, zz = e[10] / GUN_SCALE, R = (L_UP + L_FORE) * 0.985;
        let ox = tx - ax, oy = ty - ay, oz = tz - az; const b = ox * zx + oy * zy + oz * zz, c = ox * ox + oy * oy + oz * oz - R * R;
        if (c > 0) { const t = Math.max(0, Math.min(0.5, -b - Math.sqrt(Math.max(0, b * b - c)))); tx += zx * t; ty += zy * t; tz += zz * t; }
        if (!i && rl > 0.02) { const u = Math.sin(Math.min(1, st.reload || 0) * Math.PI); tx = mix(tx, -0.16, u * rl * 0.9); ty = mix(ty, hy + 0.1, u * rl * 0.9); tz = mix(tz, -0.22, u * rl * 0.9); }   // off-hand to the belt for a magazine
      }
      if (dead) { const fl = Math.sin(this.deadT * 9 + i * 2) * 0.1 * (1 - sm(0.3, 0.8, this.deadT)); tx = mix(tx, ax + sd * 0.42, dk); ty = mix(ty, ay + 0.12 + fl, dk); tz = mix(tz, az - 0.16 + fl, dk); }
      limb(a, UPARM[i], FOREARM[i], ax, ay, az, tx, ty, tz, sd * (i ? 0.55 : 0.4), -0.85, i ? 0.35 : 0.05, L_UP, L_FORE);
    }

    // ---- place it all in the world
    const R = this.root, P = st.pos;
    if (dead) this._fallOver(dt, a, P, st); else { R.position.set(P[0], P[1], P[2]); R.rotation.y = st.yaw; L.gone = this.age < 0.35 ? 1 - this.age / 0.35 : 0; this.gun.matrix.copy(this.G); }
    this.gun.visible = armed && !(dead && this.deadT > 1.5); this.gun.matrixWorldNeedsUpdate = true;
    const cast = L.gone < 0.45; this.mesh.castShadow = cast; this.gun.castShadow = cast;
    if (this.gun2) { this.gun2.visible = armed && !dead && this.showing === 'knife' && this.kit.m === 'sticks'; this.gun2.castShadow = cast; if (this.gun2.visible && this.G2) { this.gun2.matrix.copy(this.G2); this.gun2.matrixWorldNeedsUpdate = true; } }
    if (this.beam) this.beam.visible = !!this.prop.beam && !this.noBeam && !dead && L.gone < 0.1 && rl < 0.5 && !sw;
    this.tag.position.y = 2.14 - (0.805 - hy) - 0.2 * C;
    // ---- light at the chest (a few times a second), white hit flash, spawn-protection shimmer
    this.lit -= dt; if (this.lit <= 0) { this.lit = 0.1; probeAt(this.want || (this.want = newLight()), P[0], P[1] + 1, P[2]); if (!this.litOnce) { this.litOnce = true; L.probe.copy(this.want.probe); } }
    L.probe.lerp(this.want.probe, damp(9, dt));
    const fl = 0.42 * Math.min(1, this.hurtT / 0.08), pr = st.protect ? 0.1 + 0.1 * Math.sin(this.t * 11) : 0, em = this.age < 0.35 ? 0.35 * (1 - this.age / 0.35) : 0;
    L.flash.set(fl + pr * 0.6 + em, fl * 0.82 + pr * 0.85 + em, fl * 0.8 + pr * 1.3 + em);
    this.gl.gone = L.gone;
  }

  // death: the whole pose tips over in the direction of the shot, bounces once, then crumbles into pixels
  _fallOver(dt, a, P, st) {
    const t = this.deadT, R = this.root, u = Math.min(1, t / 0.46), after = t - 0.46;
    const ang = 1.48 * Math.pow(u, 2.3) - (after > 0 && after < 0.26 ? Math.sin(after / 0.26 * Math.PI) * 0.13 : 0);
    if (this.fall > this.floor + 0.01) { this.fallV -= 19 * dt; this.fall = Math.max(this.floor, this.fall + this.fallV * dt); }
    const sl = 0.45 * (1 - Math.exp(-t * 5)); R.position.set(P[0] + this.push[0] * sl, this.fall, P[2] + this.push[1] * sl); R.rotation.y = st.yaw;
    // the push direction in the character's own frame -> the axis to fall around
    const sy = Math.sin(st.yaw), cy = Math.cos(st.yaw), lx = this.push[0] * cy - this.push[1] * sy, lz = this.push[0] * sy + this.push[1] * cy;
    const M = this.M.makeRotationAxis(_v.set(lz, 0, -lx).normalize(), ang); M.elements[13] = 0.17 * Math.sin(Math.min(1, u) * Math.PI / 2);
    for (let i = 0; i < BONES; i++) { this.A.fromArray(a, i * 16).premultiply(M).toArray(a, i * 16); }
    // the gun flies off on its own and ends up lying on its side
    if (!this.gp || t <= dt * 1.5) { const e = this.G0.elements; this.gp = [e[12], e[13], e[14]]; this.gq = new THREE.Quaternion(); this.G0.decompose(_p, this.gq, _w); this.gq1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, this.gunSpin * 0.35, Math.PI / 2 * (this.gunSpin > 0 ? 1 : -1), 'YXZ')); }
    const g = this.gunV, p = this.gp, fl = this.floor - this.fall + 0.05; g[1] -= 14 * dt;
    p[0] += g[0] * dt; p[1] += g[1] * dt; p[2] += g[2] * dt;
    if (p[1] < fl) { p[1] = fl; g[1] = g[1] < -1.5 ? g[1] * -0.28 : 0; g[0] *= 0.55; g[2] *= 0.55; }
    this.gun.matrix.compose(_p.set(p[0], p[1], p[2]), _q.copy(this.gq).slerp(this.gq1, sm(0, 0.6, t)), _w.setScalar(GUN_SCALE));
    this.L.gone = sm(0.95, 1.6, t);
  }

  muzzleWorld(out = new THREE.Vector3()) {
    this.root.updateWorldMatrix(true, false);
    return out.copy(this.prop.muzzle).applyMatrix4(this.G).applyMatrix4(this.root.matrixWorld);
  }

  dispose(scene) {
    scene.remove(this.root);
    this.tag.material.map.dispose(); this.tag.material.dispose();
  }
}
