// Boxes with painted-on pixels, for characters, guns and props. The pixels are not a texture: each
// vertex carries its position on the face measured in texels, and the shader in gfx.js draws bevels,
// grain, rivets and glints from that. Everything made here can share one material and merge freely.
import * as THREE from 'three';
import { pixMat, rgb, WORLD } from './gfx.js';

export const CLOTH = 0, PLATE = 1, GLOW = 2, VISOR = 3, METAL = 4, WOOD = 5, PLAIN = 6, CAMO = 7;
export const TINTED = 8;   // add to a kind: the part takes the owner's colour (uTint) instead of its own
export const POLYMER = 16, STEEL = 32;   // on guns: the part takes the owner's weapon finish
let seed = 1;
// very dark colours are lifted so they read as dark cloth, not as holes
export function lift(hex, min) { const c = new THREE.Color(hex), s = c.convertLinearToSRGB(), m = Math.max(s.r, s.g, s.b); if (m >= min) return hex; const k = min / Math.max(0.02, m), a = 0.12 * min; return '#' + [s.r, s.g, s.b].map(v => Math.round(Math.min(1, v * k * 0.88 + a) * 255).toString(16).padStart(2, '0')).join(''); }

export const gloveOf = (sk) => sk.glove || lift(sk.joint, 0.46);   // gloves stand out from the gun they hold

// add colour + texel coordinates to any box-like geometry. sizes: [w, h, d] in metres, tpm = texels per metre
export function paintGeo(g, hex, kind = PLAIN, tpm = 32, sizes = null) {
  const n = g.attributes.position.count, uv = g.attributes.uv, c = rgb(hex), sd = (seed = (seed * 16807) % 2147483647) % 97;
  const col = new Float32Array(n * 3), px = new Float32Array(n * 4), mk = new Float32Array(n * 2), P = g.parameters || {};
  const W = sizes ? sizes[0] : P.width || 0.1, H = sizes ? sizes[1] : P.height || 0.1, D = sizes ? sizes[2] : P.depth || 0.1;
  const F = [[D, H], [D, H], [W, D], [W, D], [W, H], [W, H]];
  for (let i = 0; i < n; i++) {
    const [a, b] = n === 24 ? F[Math.floor(i / 4)] : [W, H], u = Math.max(1, Math.round(a * tpm)), v = Math.max(1, Math.round(b * tpm));
    col[i * 3] = c.x; col[i * 3 + 1] = c.y; col[i * 3 + 2] = c.z;
    px[i * 4] = uv.getX(i) * u; px[i * 4 + 1] = uv.getY(i) * v; px[i * 4 + 2] = u; px[i * 4 + 3] = v;
    mk[i * 2] = kind; mk[i * 2 + 1] = sd + (n === 24 ? Math.floor(i / 4) : 0);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('px', new THREE.BufferAttribute(px, 4)); g.setAttribute('mk', new THREE.BufferAttribute(mk, 2));
  return g;
}
export const boxGeo = (w, h, d, hex, kind, tpm) => paintGeo(new THREE.BoxGeometry(w, h, d), hex, kind, tpm);

// flat-sided prism (barrels, drums, wheels) along +z
export function tubeGeo(r, len, hex, kind = METAL, tpm = 32, seg = 8, r2 = r) {
  const base = new THREE.CylinderGeometry(r2, r, len, seg, 1), side = base.toNonIndexed(); base.dispose();
  const p = side.attributes.position, uv = side.attributes.uv, n = p.count, N = seg * 6;   // the first seg*6 vertices are the wall
  side.computeVertexNormals();
  const sideW = 2 * r * Math.sin(Math.PI / seg);
  for (let i = 0; i < n; i++) uv.setXY(i, i < N ? (Math.round(uv.getX(i) * seg) - Math.floor(i / 6)) : uv.getX(i), uv.getY(i));
  paintGeo(side, hex, kind, tpm, [sideW, len, 0.1]);
  const px = side.attributes.px, cap = Math.max(1, Math.round(r * 2 * tpm));
  for (let i = N; i < n; i++) { px.setXYZW(i, uv.getX(i) * cap, uv.getY(i) * cap, cap, cap); }
  side.rotateX(Math.PI / 2);
  return side;
}

// ---------------------------------------------------------------- the shared materials
let _prop = null, _gun = null;
// for things standing in the world (players, pickups, doors): lit by the map, casts and receives shadows
export function propMat() { return _prop || (_prop = pixMat({ detail: true, vcol: true, live: true })); }
// guns in players' hands: the same, plus the owner's weapon finish
export function gunMat() { return _gun || (_gun = pixMat({ detail: true, vcol: true, live: true, gunFin: true })); }
// Per-object state on a shared material: set before each draw. L = { probe, flash, gone, tint, bones, fin }
export function litBy(mesh, L) {
  mesh.onBeforeRender = (r, sc, c, g, mat) => {
    const u = mat.uniforms; if (!u || !u.uProbe) return;
    u.uProbe.value = L.probe; u.uFlash.value = L.flash; u.uGone.value = L.gone; u.uTint.value = L.tint; if (L.bones) u.uBones.value = L.bones;
    if (L.fin) { const f = L.fin; u.uPolyC.value = f.poly; u.uMetalC.value = f.metal; u.uFinE.value = f.glow; u.uFinK.value = f.tex ? 1 : 0; if (f.tex) u.uFin.value = f.tex; }
    mat.uniformsNeedUpdate = true;
  };
  return mesh;
}
export const newLight = () => ({ probe: new THREE.Vector4(1, 1, 0, 1), flash: new THREE.Vector3(), gone: 0, tint: new THREE.Vector3(1, 1, 1), bones: null });
// The light where something stands, from the current map's probe (plain studio light in the menus).
export function probeAt(L, x, y, z, k = 1) {
  const W = WORLD.light, p = L.probe; if (!W) { p.set(1, 1, 0, 1); return L; }
  const v = W.probe(x, y, z); p.y += (v[0] - p.y) * k; p.z += (v[1] - p.z) * k; p.x = 1.06; p.w = 1; return L;
}
