// Graphics core. One small shader draws everything in the game, in a pixel-art style:
//   - textures are tiny tiles at 16 texels per metre, with crisp but anti-aliased texel edges
//   - light is worked out once per texel, so shadows and shading follow the same pixel grid
//   - colours are authored directly in display space (what you pick is what you see, no tone mapping)
// Light = ambient (blue outdoors, warm indoors, darkened by baked occlusion) + sun x shadow + lamps.
// The sun never moves, so the whole map's shadows are rendered once into one map; only players and
// other moving things are redrawn into a second, small shadow map.
import * as THREE from 'three';

export const TPM = 16;   // texels per metre on every world surface
const WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); WHITE.needsUpdate = true;
export const rgb = (hex, k = 1) => { const c = new THREE.Color(hex).convertLinearToSRGB(); return new THREE.Vector3(c.r * k, c.g * k, c.b * k); };

export const U = {
  uTime: { value: 0 }, uWind: { value: 1 },
  uSunDir: { value: new THREE.Vector3(0.48, 0.76, 0.38).normalize() },
  uSunC: { value: rgb('#ffe9c0', 0.42) },          // added where the sun reaches
  uSkyC: { value: rgb('#b4c6ec', 0.92) },          // ambient under open sky
  uInC: { value: rgb('#b8a99c', 0.86) },           // ambient deep indoors
  uLampC: { value: new THREE.Vector3() },          // lamp light (dusk map)
  uFogC: { value: rgb('#cfe6ff') }, uFogR: { value: new THREE.Vector2(45, 140) },
  uSunMap: { value: WHITE }, uSunMat: { value: new THREE.Matrix4() },
  uBlast: { value: new THREE.Vector4(0, 0, 0, 0) }, uBlastC: { value: new THREE.Vector3() },   // one moving light (explosions): position, radius
  uDynMap: { value: WHITE }, uDynMat: { value: new THREE.Matrix4() }, uDyn: { value: new THREE.Vector3() },   // centre x, z, radius (0 = off)
};
const ID3 = new THREE.Matrix3();

// build-time quality knobs (set from the graphics profile before a map is built)
export const BUILD = { foliage: 0.75, aniso: 4 };

const VERT = `
varying vec2 vP; varying vec3 vW; varying vec3 vN; varying vec2 vF;
#ifdef BAKE
attribute vec4 bake; varying vec4 vB;
#endif
#ifdef DETAIL
attribute vec4 px; attribute vec2 mk; varying vec2 vS; varying vec2 vMk;
#endif
#ifdef USE_COLOR
varying vec3 vC;
#endif
#ifdef BONES
attribute float bone; uniform mat4 uBones[BONES];   // rigid parts: one matrix per body part, relative to the character
#endif
uniform vec3 uSunDir; uniform mat3 uNRot;
#ifdef WIND
uniform float uTime; uniform float uWind; uniform vec2 uWindA;
#endif
void main() {
  #ifdef BONES
  mat4 B = uBones[int(bone + 0.5)]; vec4 w = modelMatrix * (B * vec4(position, 1.0)); vec3 n = mat3(modelMatrix) * (mat3(B) * normal);
  #elif defined(USE_INSTANCING)
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vec3 n = mat3(modelMatrix) * mat3(instanceMatrix) * normal;
  #else
  vec4 w = modelMatrix * vec4(position, 1.0); vec3 n = mat3(modelMatrix) * normal;
  #endif
  n = normalize(uNRot * n);
  #ifdef WIND
  { float k = uWindA.y > 0.0 ? clamp(uv.y / uWindA.y, 0.0, 1.0) : 1.0, a = w.x * 0.55 + w.z * 0.4;
    w.x += (sin(uTime * 1.5 + a) + 0.5 * sin(uTime * 2.7 + a * 2.1 + w.y * 0.7)) * uWindA.x * uWind * k;
    w.z += cos(uTime * 1.25 + a * 1.3) * uWindA.x * uWind * k * 0.7; }
  #endif
  vW = w.xyz; vN = n; vP = uv;
  // each side of a box gets its own flat shade; the sun side is lifted well above the rest
  float nl = dot(n, uSunDir);
  vF = vec2(n.y > 0.0 ? 0.86 + 0.14 * n.y + 0.05 * abs(n.x) : 0.86 + 0.14 * n.y + 0.05 * abs(n.x), smoothstep(0.0, 0.12, nl) * (0.42 + 0.58 * nl));
  #ifdef FLATLIT
  vF = vec2(1.0, 0.92);
  #endif
  #ifdef BAKE
  vB = bake;
  #endif
  #ifdef DETAIL
  vP = px.xy; vS = px.zw; vMk = mk;
  #endif
  #ifdef USE_COLOR
  vC = color;
  #endif
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = `
#include <packing>
varying vec2 vP; varying vec3 vW; varying vec3 vN; varying vec2 vF;
#ifdef BAKE
varying vec4 vB;
#else
uniform vec4 uProbe;   // ambient occlusion, sky visibility, lamp light, sun visibility
#endif
#ifdef DETAIL
varying vec2 vS; varying vec2 vMk;
#endif
#ifdef USE_COLOR
varying vec3 vC;
#endif
#ifdef MAP
uniform sampler2D map; uniform vec2 uTex;
#endif
uniform vec3 uColor; uniform float uEmis; uniform float uOpac; uniform vec3 uFlash;
#ifdef LIVE
uniform float uGone;   // 0 solid .. 1 dissolved, pixel by pixel
uniform vec3 uTint;    // the player / team colour, used by every part marked for it (kind + 8)
#endif
#if defined(FINISH) || defined(GUNFIN)
uniform sampler2D uFin; uniform float uFinK;
#endif
#ifdef GUNFIN
uniform vec3 uPolyC; uniform vec3 uMetalC; uniform vec2 uFinE;   // somebody's weapon finish: polymer (kind + 16), steel (kind + 32), how much each glows
#endif
uniform vec3 uSunC; uniform vec3 uSkyC; uniform vec3 uInC; uniform vec3 uLampC; uniform vec3 uFogC; uniform vec2 uFogR; uniform float uTime; uniform vec4 uBlast; uniform vec3 uBlastC;
#ifndef NOSHADOW
uniform sampler2D uSunMap; uniform mat4 uSunMat; uniform sampler2D uDynMap; uniform mat4 uDynMat; uniform vec3 uDyn;
#endif
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  // ---- the texel grid: vP is measured in texels
  vec2 p = vP, gx = dFdx(p), gy = dFdy(p), fw = abs(gx) + abs(gy) + 1e-6;
  float zoom = max(fw.x, fw.y);                        // texels per screen pixel
  vec3 c = uColor; float a = uOpac, em = uEmis;
  #ifdef WATER
  { // slow pixel ripples: bright lines where two drifting patterns meet
    float t = floor(uTime * 5.0) / 5.0; vec2 cell = floor(p);
    float w1 = sin(cell.x * 0.31 + t * 1.1 + sin(cell.y * 0.23 + t * 0.7) * 2.0), w2 = sin(cell.y * 0.37 - t * 0.9 + sin(cell.x * 0.19 - t * 0.6) * 2.0);
    float r = abs(w1 + w2); c *= 1.0 + (r < 0.16 ? 0.34 : r > 1.55 ? -0.07 : 0.0) * clamp(1.6 - zoom, 0.0, 1.0); }
  #endif
  #ifdef MAP
  { vec2 s = floor(p + 0.5), q = mix(s + clamp((p - s) / fw, -0.5, 0.5), p, clamp(zoom * 2.0 - 1.0, 0.0, 1.0));   // sharp up close, plain mip-mapping far away
    vec4 t = texture2D(map, q / uTex);
    #ifdef CUT
    if (t.a < 0.5) discard;
    #endif
    c *= t.rgb; a *= t.a; }
  #endif
  #ifdef USE_COLOR
  c *= vC;
  #endif
  #ifdef DETAIL
  { // painted-on pixels for characters, guns and props: bevelled edges, grain, trims
    vec2 cell = floor(p), sz = floor(vS + 0.5); float kind = floor(vMk.x + 0.5), id = floor(vMk.y + 0.5);   // rounded: interpolation must not make the noise flicker
    #ifdef GUNFIN
    if (kind > 31.5) { kind -= 32.0; c *= uMetalC; em = uFinE.y; }
    else if (kind > 15.5) { kind -= 16.0; em = uFinE.x; if (uFinK > 0.5) c = textureLod(uFin, (cell + 0.5) / 16.0, 0.0).rgb; else c *= uPolyC; }
    #endif
    #ifdef LIVE
    if (kind > 7.5) { kind -= 8.0; c *= uTint; }
    #endif
    float k = clamp(1.7 - zoom * 1.1, 0.0, 1.0), n = hash(cell + id * 17.0) - 0.5;
    #ifdef LIVE
    if (uGone > 0.0 && hash(cell * 1.31 + id * 3.7 + 0.5) < uGone) discard;
    #endif
    #ifdef FINISH
    if (uFinK > 0.5) c = textureLod(uFin, (cell + 0.5) / 16.0, 0.0).rgb;
    #endif
    float top = step(sz.y - 1.5, cell.y), bot = 1.0 - step(0.5, cell.y), lef = 1.0 - step(0.5, cell.x), rig = step(sz.x - 1.5, cell.x);
    float big = step(4.5, min(sz.x, sz.y)), v = 0.0;
    if (kind < 0.5) v = n * 0.13 + top * 0.07 - bot * 0.12;                                                       // cloth
    else if (kind < 1.5) { v = n * 0.05 + top * 0.2 + lef * 0.08 - bot * 0.2 - rig * 0.08;                       // armour plate, with rivets on big ones
      vec2 e = min(cell, sz - 1.0 - cell); if (big > 0.5 && abs(e.x - 1.0) < 0.5 && abs(e.y - 1.0) < 0.5) v -= 0.22; }
    else if (kind < 2.5) em = 1.0;                                                                               // glowing trim
    else if (kind < 3.5) { float d = mod(cell.x + cell.y * 1.0, 11.0); v = (d < 2.5 ? 0.34 : d < 3.5 ? 0.14 : 0.0) + top * 0.18 - bot * 0.15; em = max(em, 0.55); }   // visor / lens
    else if (kind < 4.5) v = n * 0.06 + top * 0.24 - bot * 0.18 + (cell.y / max(sz.y, 1.0) - 0.5) * 0.12;            // gunmetal
    else if (kind < 5.5) v = (hash(vec2(floor(cell.x / 5.0 + hash(vec2(cell.y, id)) * 4.0), cell.y)) - 0.5) * 0.24 + top * 0.1 - bot * 0.12;   // wood
    else if (kind < 6.5) v = n * 0.03 + top * 0.12 - bot * 0.12;                                                   // plain
    else { float q = hash(floor((cell + 0.5) / 3.0) + id); c *= q < 0.34 ? vec3(0.62, 0.68, 0.58) : q < 0.56 ? vec3(1.34, 1.36, 1.12) : vec3(1.0); v = n * 0.08 - bot * 0.1; }   // camouflage
    c *= 1.0 + v * k; }
  #endif
  if (uFlash.x + uFlash.y + uFlash.z > 0.0) c += uFlash;
  // ---- light, evaluated at the centre of the texel
  vec2 ab = vec2(0.0);
  if (zoom < 1.0) { vec2 d = floor(p) + 0.5 - p; float det = gx.x * gy.y - gx.y * gy.x; if (abs(det) > 1e-10) ab = clamp(vec2(d.x * gy.y - d.y * gy.x, gx.x * d.y - gx.y * d.x) / det, -60.0, 60.0); }
  vec3 W = vW + dFdx(vW) * ab.x + dFdy(vW) * ab.y;
  #ifdef GRID
  if (zoom < 1.0) W = mix((floor(W * ${TPM}.0) + 0.5) / ${TPM}.0, W, step(vec3(0.5), abs(vN)));
  #endif
  #ifdef BAKE
  vec4 b = clamp(vB + dFdx(vB) * ab.x + dFdy(vB) * ab.y, 0.0, 1.0);
  #else
  vec4 b = uProbe;
  #endif
  vec3 L = mix(uInC, uSkyC, b.y) * (b.x * vF.x) + uLampC * b.z;
  float s = vF.y;
  #ifdef BAKE
  #define SUNVIS 1.0
  #else
  #define SUNVIS b.w
  #endif
  if (s > 0.0) {
    float lit = SUNVIS;
    #ifndef NOSHADOW
    vec3 q = W + vN * 0.03, k = (uSunMat * vec4(q, 1.0)).xyz;
    if (k.x > 0.0 && k.x < 1.0 && k.y > 0.0 && k.y < 1.0) lit *= step(k.z, unpackRGBAToDepth(textureLod(uSunMap, k.xy, 0.0)));
    #ifndef LIVE   // characters and props don't shadow themselves with the coarse moving-shadow map
    if (lit > 0.0 && distance(W.xz, uDyn.xy) < uDyn.z) { k = (uDynMat * vec4(q, 1.0)).xyz; lit *= step(k.z, unpackRGBAToDepth(textureLod(uDynMap, k.xy, 0.0))); }
    #endif
    #endif
    L += uSunC * (s * lit * (0.75 + 0.25 * b.x));
  }
  if (uBlast.w > 0.0) { float r = max(0.0, 1.0 - distance(W, uBlast.xyz) / uBlast.w); L += uBlastC * r * r; }
  c *= mix(L, vec3(1.0), min(em, 1.0)) + max(em - 1.0, 0.0);
  #ifndef NOFOG
  c = mix(c, uFogC, smoothstep(uFogR.x, uFogR.y, distance(vW, cameraPosition)) * 0.96);
  #endif
  gl_FragColor = vec4(c, a);
}`;

const PROBE = () => new THREE.Vector4(1, 1, 0, 1);
// o: tex (pixel tile), color, emis (0 lit .. 1 full bright, >1 glows), opacity, cut (alpha-tested), vcol, detail,
//    bake (baked occlusion attribute), grid (texels aligned to the world grid), wind [metres, texel height of a full sway],
//    water, double, noFog, noShadow, flatLit (sprites that ignore their normal)
export function pixMat(o = {}) {
  const d = {};
  if (o.tex) d.MAP = ''; if (o.cut) d.CUT = ''; if (o.detail) d.DETAIL = ''; if (o.bake) d.BAKE = ''; if (o.grid) d.GRID = '';
  if (o.wind) d.WIND = ''; if (o.water) d.WATER = ''; if (o.noFog) d.NOFOG = ''; if (o.noShadow) d.NOSHADOW = ''; if (o.flatLit) d.FLATLIT = ''; if (o.live) d.LIVE = ''; if (o.bones) d.BONES = o.bones; if (o.finish) d.FINISH = ''; if (o.gunFin) d.GUNFIN = '';
  const m = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, defines: d, vertexColors: !!o.vcol, fog: false, lights: false, toneMapped: false,
    side: o.double ? THREE.DoubleSide : THREE.FrontSide,
    uniforms: { ...U, uNRot: { value: ID3 }, uColor: { value: rgb(o.color || '#ffffff') }, uEmis: { value: o.emis || 0 }, uOpac: { value: o.opacity ?? 1 }, uFlash: { value: new THREE.Vector3() },
      uProbe: { value: PROBE() }, uWindA: { value: new THREE.Vector2(...(o.wind || [0, 0])) }, uGone: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uBones: { value: null }, uFin: { value: WHITE }, uFinK: { value: 0 }, map: { value: o.tex || null }, uTex: { value: o.tex ? o.tex.userData.size : new THREE.Vector2(1, 1) } },
  });
  if (o.gunFin) Object.assign(m.uniforms, { uPolyC: { value: new THREE.Vector3(1, 1, 1) }, uMetalC: { value: new THREE.Vector3(1, 1, 1) }, uFinE: { value: new THREE.Vector2() } });
  if (o.fog) m.uniforms.uFogR = { value: new THREE.Vector2(...o.fog) };   // its own fog range (far scenery)
  if (o.opacity != null && o.opacity < 1) { m.transparent = true; m.depthWrite = !o.noDepth; }
  m.userData.pix = true;
  return m;
}
// the same bones for the shadow pass
export function boneDepthMat(n) {
  return new THREE.ShaderMaterial({ defines: { BONES: n }, uniforms: { uBones: { value: null } },
    vertexShader: 'attribute float bone; uniform mat4 uBones[BONES]; void main() { gl_Position = projectionMatrix * viewMatrix * (modelMatrix * (uBones[int(bone + 0.5)] * vec4(position, 1.0))); }',
    fragmentShader: '#include <packing>\nvoid main() { gl_FragColor = packDepthToRGBA(gl_FragCoord.z); }' });
}

// ---------------------------------------------------------------- sun shadows
// The map's shadow map: every static box, seen from the sun, drawn once when the map loads.
const _z = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _v = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
export function renderSunMap(renderer, caster, sunOff, bounds, size = 2048) {
  _z.set(...sunOff).normalize(); _x.crossVectors(UP, _z).normalize(); _y.crossVectors(_z, _x);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const x of [bounds.x0, bounds.x1]) for (const y of [0, bounds.y1]) for (const z of [bounds.z0, bounds.z1]) {
    _v.set(x, y, z); const a = _v.dot(_x), b = _v.dot(_y), c = _v.dot(_z);
    x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); z0 = Math.min(z0, c); z1 = Math.max(z1, c);
  }
  const cam = new THREE.OrthographicCamera((x0 - x1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (y0 - y1) / 2, 0.1, z1 - z0 + 60);
  cam.position.copy(_x).multiplyScalar((x0 + x1) / 2).addScaledVector(_y, (y0 + y1) / 2).addScaledVector(_z, z1 + 40);
  cam.up.copy(_y); cam.lookAt(_v.copy(cam.position).sub(_z)); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  // Stored depth = half way between where the sun enters a solid and where it leaves it again. Lit surfaces
  // and surfaces tucked under a roof both end up well clear of it, so there is neither acne nor light leaking in.
  const target = () => new THREE.WebGLRenderTarget(size, size, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthBuffer: true });
  const rt = target(), a = target(), b = target(), scene = new THREE.Scene(), flat = new THREE.Scene();
  const mesh = new THREE.Mesh(caster, null); mesh.frustumCulled = false; scene.add(mesh);
  const mid = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { a: { value: a.texture }, b: { value: b.texture } }, vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: '#include <packing>\nvarying vec2 v; uniform sampler2D a; uniform sampler2D b; void main() { float p = unpackRGBAToDepth(texture2D(a, v)), q = unpackRGBAToDepth(texture2D(b, v)); gl_FragColor = packDepthToRGBA(p > 0.9999 ? 1.0 : mix(p, max(p, min(q, p + 0.05)), 0.5)); }' });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mid); quad.frustumCulled = false; flat.add(quad);
  const oldT = renderer.getRenderTarget(), oldC = renderer.getClearColor(new THREE.Color()), oldA = renderer.getClearAlpha(), oldS = renderer.shadowMap.enabled, oldAC = renderer.autoClear;
  renderer.shadowMap.enabled = false; renderer.autoClear = true; renderer.setClearColor(0xffffff, 1);
  for (const [t, side] of [[a, THREE.FrontSide], [b, THREE.BackSide]]) { mesh.material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side }); renderer.setRenderTarget(t); renderer.clear(); renderer.render(scene, cam); mesh.material.dispose(); }
  renderer.setRenderTarget(rt); renderer.render(flat, cam);
  renderer.setRenderTarget(oldT); renderer.setClearColor(oldC, oldA); renderer.shadowMap.enabled = oldS; renderer.autoClear = oldAC;
  a.dispose(); b.dispose(); mid.dispose(); quad.geometry.dispose();
  const mat = new THREE.Matrix4().multiplyMatrices(BIAS, cam.projectionMatrix).multiply(cam.matrixWorldInverse);
  mat.elements[14] -= 0.02 / (cam.far - cam.near);   // 2 cm of slack against rounding
  return { rt, mat, use() { U.uSunMap.value = rt.texture; U.uSunMat.value.copy(mat); U.uSunDir.value.set(...sunOff).normalize(); }, dispose() { if (U.uSunMap.value === rt.texture) U.uSunMap.value = WHITE; rt.dispose(); } };
}
export function clearSunMap() { U.uSunMap.value = WHITE; U.uDyn.value.z = 0; U.uDynMap.value = WHITE; }

// Moving things: a normal three.js directional shadow camera that follows the player, snapped to its own texels.
export function setupDynShadow(sun, prof) {
  sun.castShadow = prof.shadowSize > 0;
  const R = prof.shadowR || 24;
  sun.shadow.mapSize.set(prof.shadowSize || 512, prof.shadowSize || 512);
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 150 }); sun.shadow.camera.updateProjectionMatrix();
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  sun.userData.R = R; U.uDyn.value.z = 0; U.uDynMap.value = WHITE;
}
export function followDyn(sun, sunOff, x, y, z) {
  const R = sun.userData.R || 24, texel = 2 * R / sun.shadow.mapSize.x;
  _z.set(sunOff[0], sunOff[1], sunOff[2]).normalize(); _x.crossVectors(UP, _z).normalize(); _y.crossVectors(_z, _x);
  _v.set(x, y, z); const a = _v.dot(_x), b = _v.dot(_y);
  _v.addScaledVector(_x, Math.round(a / texel) * texel - a).addScaledVector(_y, Math.round(b / texel) * texel - b);
  sun.target.position.copy(_v); sun.target.updateMatrixWorld();
  sun.position.copy(_v).addScaledVector(_z, 70); sun.updateMatrixWorld();
  sun.userData.at = [_v.x, _v.z];
}
// after a frame that redrew the shadow map: hand it to the shader
export function useDyn(sun) {
  if (!sun.castShadow || !sun.shadow.map) { U.uDyn.value.z = 0; return; }
  U.uDynMap.value = sun.shadow.map.texture; U.uDynMat.value.copy(sun.shadow.matrix); U.uDynMat.value.elements[14] -= 0.03 / 149;
  U.uDyn.value.set(sun.userData.at[0], sun.userData.at[1], sun.userData.R * 0.92);
}

// the current map's light probe, for everything that moves (null = studio light)
export const WORLD = { light: null };
// neutral studio light for the locker, armory and thumbnails (they draw with their own renderer)
let saved = null;
export function studioLight(on) {
  if (on && !saved) {
    saved = { _w: WORLD.light }; WORLD.light = null; for (const k in U) saved[k] = U[k].value && U[k].value.clone && !U[k].value.isTexture ? U[k].value.clone() : U[k].value;
    clearSunMap(); U.uSunDir.value.set(0.35, 0.75, 0.55).normalize(); U.uSunC.value.copy(rgb('#fff0d8', 0.4)); U.uSkyC.value.copy(rgb('#c4cee6', 0.95)); U.uFogR.value.set(900, 1000); U.uLampC.value.set(0, 0, 0);
  } else if (!on && saved) {
    WORLD.light = saved._w;
    for (const k in U) { if (U[k].value && U[k].value.copy && !U[k].value.isTexture) U[k].value.copy(saved[k]); else U[k].value = saved[k]; }
    saved = null;
  }
}

// ---------------------------------------------------------------- quality
export const PRESETS = {
  low:    { scale: 0.75, dprCap: 1, aa: false, shadows: 'off', shadowSize: 0,    shadowR: 0,  aniso: 2, density: 0.55, foliage: 0.4 },
  medium: { scale: 1,    dprCap: 1, aa: true,  shadows: 'on',  shadowSize: 1024, shadowR: 24, aniso: 4, density: 0.85, foliage: 0.75 },
  high:   { scale: 1,    dprCap: 1.5, aa: true, shadows: 'high', shadowSize: 2048, shadowR: 34, aniso: 8, density: 1,   foliage: 1 },
};
// merge the preset with the player's overrides
export function gfxProfile(s) {
  const P = PRESETS[s.quality] || PRESETS.medium;
  const sh = s.shadows && s.shadows !== 'auto' ? s.shadows : P.shadows;
  return {
    ...P,
    renderScale: Math.max(0.4, Math.min(1.5, (s.resScale || 1) * P.scale)),
    shadows: sh,
    shadowSize: sh === 'off' ? 0 : sh === 'high' ? 2048 : 1024,
    shadowR: sh === 'high' ? 34 : 24,
    aa: s.aa === undefined || s.aa === null ? P.aa && !s._igpu : !!s.aa,
  };
}
export function pixelRatio(s) {
  const P = gfxProfile(s), dpr = window.devicePixelRatio || 1;
  return Math.max(0.35, Math.min(dpr, P.dprCap) * P.renderScale * (s._dyn || 1));
}

// ---------------------------------------------------------------- which GPU is the browser actually using?
export function gpuInfo(renderer) { return describeGpu(renderer.getContext()); }
// a look at the GPU before the real canvas exists (anti-aliasing has to be decided when it is created)
export function probeGpu() {
  const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' }); if (!gl) return { integrated: false };
  const r = describeGpu(gl), x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return r;
}
function describeGpu(gl) {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    let raw = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    raw = String(raw || '');
    let name = raw;
    const m = raw.match(/^ANGLE \(([^,]+),\s*(.+?)\s*(?:\(0x[0-9A-Fa-f]+\))?\s*(?:Direct3D|OpenGL|Metal|vs_|,|\))/);
    if (m) name = m[2].trim();
    name = name.replace(/\(TM\)|\(R\)/gi, '').replace(/\s+/g, ' ').replace(/,.*$/, '').trim();
    const soft = /swiftshader|llvmpipe|software|basic render/i.test(raw);
    const arc = /arc/i.test(name);
    const integrated = !soft && ((/intel/i.test(name) && !arc) || /radeon graphics|vega \d+$|radeon (6[0-9]{2}|7[0-9]{2}|8[0-9]{2})m/i.test(name) || /^adreno|^mali|^apple gpu/i.test(name));
    return { name: name || 'Unknown GPU', raw, integrated, software: soft };
  } catch { return { name: 'Unknown GPU', raw: '', integrated: false, software: false }; }
}
