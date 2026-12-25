// Pixel sky: a dithered gradient with a square sun (and stars at dusk), blocky drifting clouds, and
// the function that turns a map's `env` block into light, fog and sky colours.
import * as THREE from 'three';
import { U, rgb, pixMat } from './gfx.js';
import { mulberry } from './foliage.js';

const SKY_FS = `
uniform vec3 top; uniform vec3 mid; uniform vec3 hor; uniform vec3 sunCol; uniform vec3 uSunDir; uniform float stars; varying vec3 vP;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float bayer(vec2 p) { p = mod(p, 4.0); vec2 h = floor(p / 2.0), l = mod(p, 2.0); float a = l.x + l.y * 2.0 - 2.0 * l.x * l.y * 2.0, b = h.x + h.y * 2.0 - 2.0 * h.x * h.y * 2.0; return (mod(a + 4.0, 4.0) * 4.0 + mod(b + 4.0, 4.0) + 0.5) / 16.0; }
void main() {
  vec3 d = normalize(vP);
  // square sky pixels, about a third of a degree each
  vec2 g = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * 150.0, cell = floor(g);
  float h = max(0.0, sin((cell.y + 0.5) / 150.0)), n = 64.0;
  float k = floor(sqrt(h) * n + bayer(cell)) / n; k *= k;
  vec3 c = mix(hor, mid, smoothstep(0.0, 0.2, k)); c = mix(c, top, smoothstep(0.12, 0.8, k));
  // sun: a bright square with a softer square around it
  vec3 sx = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDir)), sy = cross(uSunDir, sx);
  float f = dot(d, uSunDir);
  if (f > 0.0) { vec2 s = floor(vec2(dot(d, sx), dot(d, sy)) / f * 110.0 + 0.5) / 110.0; float r = max(abs(s.x), abs(s.y));
    c = mix(c, sunCol, r < 0.047 ? 1.0 : r < 0.075 ? 0.5 : r < 0.12 ? 0.22 : r < 0.2 ? 0.09 : 0.0); }
  if (stars > 0.0) { float s = hash(cell); if (s > 0.9965 && d.y > 0.12) c += vec3(0.75, 0.8, 1.0) * stars * smoothstep(0.12, 0.5, d.y) * (s - 0.9965) * 285.0; }
  gl_FragColor = vec4(c, 1.0);
}`;

export function makeSky() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { top: { value: rgb('#3f8dff') }, mid: { value: rgb('#86c5ff') }, hor: { value: rgb('#d6efff') }, sunCol: { value: rgb('#fff6d8') }, uSunDir: U.uSunDir, stars: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main() { vP = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }', fragmentShader: SKY_FS,
  }));
  m.frustumCulled = false; m.renderOrder = 100; m.name = 'sky';   // after everything opaque, so covered pixels are skipped
  // clouds ride along with the sky: two copies of one tile drift past and wrap around
  const g = cloudGeo(), mat = pixMat({ color: '#ffffff', emis: 0.42, noShadow: true, fog: [170, 380] });
  m.userData.clouds = [0, 1].map(() => { const c = new THREE.Mesh(g, mat); c.frustumCulled = false; c.renderOrder = 99; return c; });
  m.userData.cloudMat = mat;
  return m;
}
const CELL = 13, NC = 30;
let _cg = null;
function cloudGeo() {
  if (_cg) return _cg;
  const rnd = mulberry(77), v = Array.from({ length: 100 }, () => rnd()), at = (x, y, f) => { const u = x / NC * f, w = y / NC * f, x0 = Math.floor(u), y0 = Math.floor(w), a = u - x0, b = w - y0, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b), q = (i, j) => v[(((j % f) + f) % f) * 10 + ((i % f) + f) % f]; return (q(x0, y0) * (1 - s) + q(x0 + 1, y0) * s) * (1 - t) + (q(x0, y0 + 1) * (1 - s) + q(x0 + 1, y0 + 1) * s) * t; };
  const on = (x, y, t) => at(((x % NC) + NC) % NC, ((y % NC) + NC) % NC, 9) * 0.7 + at(((x % NC) + NC) % NC, ((y % NC) + NC) % NC, 5) * 0.3 > t;
  const pos = [], nor = [], idx = [];
  const face = (a, b, c, d, n) => { const o = pos.length / 3; for (const p of [a, b, c, d]) { pos.push(...p); nor.push(...n); } idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  for (const [t, y0, y1] of [[0.6, 0, 4], [0.7, 4, 7.5]]) for (let z = 0; z < NC; z++) for (let x = 0; x < NC; x++) {
    if (!on(x, z, t)) continue;
    const X0 = (x - NC / 2) * CELL, X1 = X0 + CELL, Z0 = (z - NC / 2) * CELL, Z1 = Z0 + CELL;
    face([X0, y0, Z0], [X1, y0, Z0], [X1, y0, Z1], [X0, y0, Z1], [0, -1, 0]);
    if (!on(x + 1, z, t)) face([X1, y0, Z1], [X1, y0, Z0], [X1, y1, Z0], [X1, y1, Z1], [1, 0, 0]);
    if (!on(x - 1, z, t)) face([X0, y0, Z0], [X0, y0, Z1], [X0, y1, Z1], [X0, y1, Z0], [-1, 0, 0]);
    if (!on(x, z + 1, t)) face([X0, y0, Z1], [X1, y0, Z1], [X1, y1, Z1], [X0, y1, Z1], [0, 0, 1]);
    if (!on(x, z - 1, t)) face([X1, y0, Z0], [X0, y0, Z0], [X0, y1, Z0], [X1, y1, Z0], [0, 0, -1]);
  }
  _cg = new THREE.BufferGeometry(); _cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); _cg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); _cg.setIndex(idx); _cg.userData.shared = true;
  return _cg;
}
export function addSky(scene) { const s = makeSky(); scene.add(s, ...s.userData.clouds); return s; }
// call once a frame with the camera position
export function updateSky(sky, cam, t) {
  sky.position.copy(cam);
  const W = NC * CELL, x = (t * 1.1) % W; sky.userData.clouds.forEach((c, i) => c.position.set(x - i * W, 74, 0));
}

// Copy a map's `env` block onto the shader. Colours are display colours; *K = strength.
export function applyEnv(e, sky) {
  const u = sky.material.uniforms, hor = e.horizon || e.fog;
  u.top.value.copy(rgb(e.top)); u.mid.value.copy(rgb(e.mid)); u.hor.value.copy(rgb(hor)); u.sunCol.value.copy(rgb(e.disc || '#fff6d8')); u.stars.value = e.stars || 0;
  U.uSunDir.value.set(...(e.sunOff || [28, 44, 22])).normalize();
  U.uSunC.value.copy(rgb(e.sun || '#ffedc4', e.sunK ?? 0.42));
  U.uSkyC.value.copy(rgb(e.shade || '#aebfe8', e.shadeK ?? 0.95));
  U.uInC.value.copy(rgb(e.indoor || '#bfae9f', e.indoorK ?? 0.88));
  U.uLampC.value.copy(rgb(e.lampC || '#ffb75e', e.lampK || 0));
  U.uFogC.value.copy(rgb(e.fog || hor)); U.uFogR.value.set(e.fogNear || 45, e.fogFar || 150);
  U.uWind.value = e.wind ?? 1;
  for (const c of sky.userData.clouds) c.visible = (e.clouds ?? 1) > 0;
  sky.userData.cloudMat.uniforms.uFogC = { value: rgb(hor) };
  sky.userData.cloudMat.uniforms.uEmis.value = e.cloudGlow ?? 0.42;
  sky.userData.cloudMat.uniforms.uColor.value.copy(rgb(e.cloud || '#ffffff'));
}
