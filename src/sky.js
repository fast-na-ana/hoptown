// Sky dome, sun/ambient light rig and the environment map used by shiny materials.
// Shared by the match and the menu background so both look identical.
import * as THREE from 'three';
import { U } from './gfx.js';
import { macroNoise } from './textures.js';

const SKY_VS = 'varying vec3 vP; void main(){ vP = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }';
const SKY_FS = `
uniform vec3 top; uniform vec3 mid; uniform vec3 hor; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 cloudCol;
uniform float cloudAmt; uniform float time; uniform float glow; uniform sampler2D noiseTex; varying vec3 vP;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 d = normalize(vP);
  float h = max(d.y, 0.0);
  vec3 c = mix(hor, mid, smoothstep(0.0, 0.18, h));
  c = mix(c, top, smoothstep(0.08, 0.75, h));
  float s = max(0.0, dot(d, sunDir));
  c += sunCol * (pow(s, 6.0) * 0.12 * glow + pow(s, 64.0) * 0.28 * glow);
  float cov = 0.0;
  if (cloudAmt > 0.0 && d.y > 0.015) {
    vec2 uv = d.xz / (d.y + 0.16) * 0.22 + vec2(time * 0.0035, time * 0.0016);
    float big = texture2D(noiseTex, uv).b;
    float n = big * 0.62 + texture2D(noiseTex, uv * 2.7 + 0.31).g * 0.26 + 0.06;
    float n2 = n + (texture2D(noiseTex, uv + sunDir.xz * 0.045).b - big) * 0.62;   // one extra read, towards the sun, for lit edges
    float t = 1.0 - cloudAmt * 0.62;
    cov = smoothstep(t, t + 0.22, n) * smoothstep(0.02, 0.16, d.y);
    float lit = clamp(0.72 + (n - n2) * 3.4, 0.45, 1.15);
    c = mix(c, mix(hor, cloudCol, 0.72) * lit + sunCol * pow(s, 8.0) * 0.25 * cov, cov * 0.94);
  }
  c += sunCol * smoothstep(0.99955, 0.99975, s) * 6.0 * (1.0 - cov);
  c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);   // colours are authored in display space, exactly like the fog colour
}`;
const raw = (u, hex) => u.value.set(hex).convertLinearToSRGB();

export function makeSky() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
    uniforms: {
      top: { value: new THREE.Color('#3d8bff') }, mid: { value: new THREE.Color('#9fd0ff') }, hor: { value: new THREE.Color('#cfe6ff') },
      sunDir: { value: new THREE.Vector3(0.45, 0.7, 0.35).normalize() }, sunCol: { value: new THREE.Color('#fff1d6') }, cloudCol: { value: new THREE.Color('#ffffff') },
      cloudAmt: { value: 0.6 }, glow: { value: 1 }, time: U.uTime, noiseTex: { value: macroNoise() },
    },
    vertexShader: SKY_VS, fragmentShader: SKY_FS,
  }));
  m.frustumCulled = false; m.renderOrder = 100; m.name = 'sky';   // last of the opaque objects, so covered pixels are skipped
  return m;
}

// Copy a map's `env` block onto the sky, fog and lights
export function applyEnv(e, { sky, fog, hemi, sun }) {
  const so = e.sunOff || [28, 44, 22], u = sky.material.uniforms;
  raw(u.top, e.top); raw(u.mid, e.mid); raw(u.hor, e.horizon || e.fog);
  u.sunDir.value.set(so[0], so[1], so[2]).normalize(); raw(u.sunCol, e.sun); raw(u.cloudCol, e.cloud || '#ffffff');
  u.cloudAmt.value = e.clouds ?? 0.55; u.glow.value = e.glow ?? 1;
  if (fog) { fog.color.set(e.horizon || e.fog); fog.near = e.fogNear || 45; fog.far = e.fogFar || 140; }
  hemi.color.set(e.hemiSky); hemi.groundColor.set(e.hemiGround); hemi.intensity = (e.hemiI || 1.25) * 1.18;
  sun.color.set(e.sun); sun.intensity = e.sunI;
  U.uLampK.value = e.lampK || 0; U.uLampC.value.set(e.lampC || '#ffc98a');
  U.uWind.value = e.wind ?? 1;
  // bounce = a little of the ground and sky colours mixed, strength per map
  U.uBounce.value.set(e.hemiGround).lerp(new THREE.Color(e.hemiSky), 0.55).multiplyScalar(e.bounce ?? 0.85);
}

// A tiny blurred environment for reflections: sky above, ground colour below
export function envMap(renderer, e) {
  const s = new THREE.Scene();
  const c = (h) => new THREE.Color(h);
  const top = c(e.top), mid = c(e.mid), hor = c(e.horizon || e.fog), gnd = c(e.hemiGround), sun = c(e.sun), so = new THREE.Vector3(...(e.sunOff || [28, 44, 22])).normalize();
  const m = new THREE.Mesh(new THREE.SphereGeometry(5, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { top: { value: top }, mid: { value: mid }, hor: { value: hor }, gnd: { value: gnd }, sun: { value: sun }, sd: { value: so } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top, mid, hor, gnd, sun; uniform vec3 sd; varying vec3 vP; void main(){ vec3 d = normalize(vP); vec3 c = d.y > 0.0 ? mix(mix(hor, mid, smoothstep(0.0, 0.2, d.y)), top, smoothstep(0.1, 0.8, d.y)) : mix(hor * 0.7, gnd, smoothstep(0.0, -0.25, d.y));
      c += sun * pow(max(0.0, dot(d, sd)), 40.0) * 3.0; gl_FragColor = vec4(c * 1.4, 1.0); }` }));
  s.add(m);
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(s, 0.03);
  pm.dispose(); m.geometry.dispose(); m.material.dispose();
  return rt.texture;
}

// Directional shadow camera that follows a point, snapped to whole shadow-map texels so edges don't crawl
const _z = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _c = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
export function setupSunShadow(sun, prof) {
  sun.castShadow = prof.shadowSize > 0;
  const R = prof.shadowR || 28;
  sun.shadow.mapSize.set(prof.shadowSize || 512, prof.shadowSize || 512);
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 190 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.022; sun.shadow.radius = prof.shadows === 'high' ? 1.6 : 1.2;
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  sun.userData.R = R;
  // without live shadows everything uses the baked sun visibility
  U.uShF.value.set(prof.shadowSize ? R * 0.68 : 0.001, prof.shadowSize ? R * 0.92 : 0.002);
}
export function followSun(sun, sunOff, x, y, z, fx = 0, fz = 0) {
  const R = sun.userData.R || 28, texel = 2 * R / sun.shadow.mapSize.x;
  _z.set(sunOff[0], sunOff[1], sunOff[2]).normalize();
  _x.crossVectors(UP, _z).normalize(); _y.crossVectors(_z, _x);
  _c.set(x + fx * R * 0.3, 0, z + fz * R * 0.3);
  const a = _c.dot(_x), b = _c.dot(_y);
  _c.addScaledVector(_x, Math.round(a / texel) * texel - a).addScaledVector(_y, Math.round(b / texel) * texel - b);
  sun.target.position.copy(_c); sun.target.updateMatrixWorld();
  sun.position.copy(_c).addScaledVector(_z, 95); sun.updateMatrixWorld();
  U.uShC.value.set(_c.x, _c.z);
}
