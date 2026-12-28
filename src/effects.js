// Visual effects in the pixel style, fully pooled so nothing is allocated or disposed during play.
//   particles  - three systems of square points (solid chips, puffs of smoke, glowing sparks), one draw call each
//   tracers    - one instanced quad strip: a bright dash races down the bullet's path and leaves a thin trail
//   explosions - flip-book sprites + chips + sparks + a light that brightens the world around them
//   decals     - bullet holes that sit on the wall's own pixel grid, scorch marks on the floor
import * as THREE from 'three';
import { debrisColor, isSoft } from './mapkit.js';
import { U, TPM } from './gfx.js';
import { flashSprites, boomSheet, BOOM_FRAMES, holeSheet, scorchTex } from './pixart.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _n = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1), _qz = new THREE.Quaternion(), _c = new THREE.Color();
const cols = new Map();   // hex -> display-space r, g, b
const rgbOf = (hex) => { let c = cols.get(hex); if (!c) { _c.set(hex).convertLinearToSRGB(); cols.set(hex, c = [_c.r, _c.g, _c.b]); } return c; };
const mixHex = (hex, k) => { const c = rgbOf(hex), t = 255 * k; return '#' + c.map(v => Math.round(v * 255 * (1 - k) + t).toString(16).padStart(2, '0')).join(''); };
const pale = new Map(); const paler = (hex) => { let c = pale.get(hex); if (!c) pale.set(hex, c = mixHex(hex, 0.4)); return c; };

// A pool of square point sprites with per-particle size, alpha, growth, drag and gravity.
const FS = {
  solid: 'vec2 q = gl_PointCoord; vec3 c = vC * uLit * (q.y < 0.28 ? 1.16 : q.y > 0.72 ? 0.8 : 1.0); if (vA < 0.35) discard; gl_FragColor = vec4(c, 1.0);',
  smoke: `vec2 g = floor(gl_PointCoord * 8.0), d = g - 3.5; float r = length(d) + (hash(g + vS * 57.0) - 0.5) * 1.3; if (r > 3.9) discard;
    float f = floor(vA * 6.0 + hash(g * 1.7 + vS * 31.0)) / 6.0; if (f <= 0.0) discard; gl_FragColor = vec4(vC * uLit * (g.y < 2.5 ? 1.08 : g.y > 4.5 ? 0.86 : 0.97), min(1.0, f));`,
  glow: 'gl_FragColor = vec4(vC * vA, 1.0);',
};
class PSys {
  constructor(scene, max, kind) {
    this.max = max; this.next = 0; this.alive = 0; this.hi = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max); this.grow = new Float32Array(max);
    this.size0 = new Float32Array(max); this.alpha0 = new Float32Array(max);
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -999;
    const g = new THREE.BufferGeometry();
    const attr = (a, n) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', attr(this.pos, 3)); g.setAttribute('col', attr(this.col, 3)); g.setAttribute('psize', attr(this.size, 1)); g.setAttribute('palpha', attr(this.alpha, 1));
    const mat = this.mat = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 400 }, uLit: { value: new THREE.Vector3(1, 1, 1) } }, toneMapped: false,
      vertexShader: `attribute float psize; attribute float palpha; attribute vec3 col; varying vec3 vC; varying float vA; varying float vS; uniform float scale;
        void main() { vC = col; vA = palpha; vS = fract(float(gl_VertexID) * 0.381); vec4 v = modelViewMatrix * vec4(position, 1.0); gl_PointSize = max(1.0, psize * scale / max(0.1, -v.z)); gl_Position = projectionMatrix * v; if (palpha <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
      fragmentShader: `varying vec3 vC; varying float vA; varying float vS; uniform vec3 uLit;
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        void main() { ${FS[kind]} }`,
      transparent: kind !== 'solid', depthWrite: kind === 'solid', blending: kind === 'glow' ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false; this.points.renderOrder = kind === 'solid' ? 0 : kind === 'smoke' ? 2 : 3;
    scene.add(this.points);
  }

  add(p, v, color, life, size, { grav = 9, drag = 0, grow = 0, alpha = 1 } = {}) {
    const i = this.next; this.next = (this.next + 1) % this.max; if (i >= this.hi) this.hi = i + 1;
    const o = i * 3, c = rgbOf(color);
    this.pos[o] = p[0]; this.pos[o + 1] = p[1]; this.pos[o + 2] = p[2];
    this.vel[o] = v[0]; this.vel[o + 1] = v[1]; this.vel[o + 2] = v[2];
    this.col[o] = c[0]; this.col[o + 1] = c[1]; this.col[o + 2] = c[2];
    this.life[i] = life; this.maxLife[i] = life; this.grav[i] = grav; this.drag[i] = drag; this.grow[i] = grow;
    this.size0[i] = size; this.alpha0[i] = alpha; this.size[i] = size; this.alpha[i] = alpha;
    this.alive = 1;
  }

  update(dt) {
    if (!this.alive) { this.points.visible = false; return; }
    let alive = 0; const N = this.hi;
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const o = i * 3;
      if (this.life[i] <= 0) { this.pos[o + 1] = -999; this.alpha[i] = 0; continue; }
      alive++;
      const k = this.life[i] / this.maxLife[i];           // 1 -> 0
      const d = this.drag[i] ? Math.exp(-this.drag[i] * dt) : 1;
      this.vel[o] *= d; this.vel[o + 2] *= d; this.vel[o + 1] = this.vel[o + 1] * d - this.grav[i] * dt;
      this.pos[o] += this.vel[o] * dt; this.pos[o + 1] += this.vel[o + 1] * dt; this.pos[o + 2] += this.vel[o + 2] * dt;
      this.size[i] = this.size0[i] * (this.grow[i] ? 1 + this.grow[i] * (1 - k) : Math.min(1, 0.35 + k * 2));
      this.alpha[i] = this.alpha0[i] * Math.min(1, k * 2.2) * (this.grow[i] ? Math.min(1, (1 - k) * 8 + 0.2) : 1);
    }
    const a = this.points.geometry.attributes;
    for (const k of ['position', 'col', 'psize', 'palpha']) { const at = a[k]; at.clearUpdateRanges(); at.addUpdateRange(0, N * at.itemSize); at.needsUpdate = true; }
    this.points.geometry.setDrawRange(0, N);
    this.alive = alive > 0 ? 1 : 0; if (!alive) this.hi = this.next = 0;
    this.points.visible = true;
  }
}

const SPEED = 340, TRAIL = 0.09;   // tracer dash speed (m/s) and how long the thin trail lingers
class Tracers {
  constructor(scene, max = 96, solid = false) {   // solid: the kill cam's bullets, drawn as a bright bolt that also shows on bright walls
    this.max = max; this.next = 0; this.now = 0; this.until = 0; this.rate = 1;   // rate: slow motion in the kill cam
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const at = (n) => new THREE.InstancedBufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage);
    this.A = at(3); this.B = at(3); this.T = at(3); this.C = at(3); this.T.array.fill(-99);
    g.setAttribute('a', this.A); g.setAttribute('b', this.B); g.setAttribute('t', this.T); g.setAttribute('col', this.C); g.instanceCount = max;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { now: { value: 0 } }, transparent: true, depthWrite: false, blending: solid ? THREE.NormalBlending : THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: `attribute vec3 a; attribute vec3 b; attribute vec3 t; attribute vec3 col; uniform float now; varying float vD; varying float vK; varying float vY; varying vec3 vC;
        void main() { float age = now - t.x, L = max(0.01, distance(a, b)), life = L / t.z + ${TRAIL};
          if (age < 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float head = min(L, age * t.z + 1.5); vec3 dir = (b - a) / L, p = a + dir * head * position.x;
          vD = head * (1.0 - position.x); vK = (1.0 - age / life) * smoothstep(0.0, 2.5, head * position.x + 0.6); vC = col; vY = position.y;
          vec3 s = normalize(cross(dir, cameraPosition - p)); float q = distance(cameraPosition, p), w = ${solid ? 'clamp(t.y, 0.0075 * q, 0.013 * q)' : 'clamp(t.y, 0.0014 * q, 0.0034 * q)'};   // never fatter than a few pixels up close, never thinner than one far away
          gl_Position = projectionMatrix * viewMatrix * vec4(p + s * position.y * w, 1.0); }`,
      fragmentShader: solid ? `varying float vD; varying float vK; varying float vY; varying vec3 vC;
        void main() { float e = abs(vY); if (vD < 2.4) gl_FragColor = vec4(e > 0.62 ? vec3(0.93, 0.36, 0.05) : vD < 1.3 ? vec3(1.0, 0.97, 0.78) : vec3(1.0, 0.8, 0.2), 1.0); else { if (e > 0.5) discard; gl_FragColor = vec4(1.0, 0.76, 0.3, 0.85 * vK); } }`
        : `varying float vD; varying float vK; varying float vY; varying vec3 vC;
        void main() { float h = exp(-vD * 0.42), e = 1.0 - abs(vY) * 0.55; gl_FragColor = vec4((vC * (h * 1.3 + 0.22 * vK) + vec3(h * h * 0.6)) * e, 1.0); }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.visible = false; scene.add(this.mesh);
  }
  add(a, b, amp, hex = '#ffd98a', speed = SPEED) {
    const i = this.next; this.next = (i + 1) % this.max; const c = rgbOf(hex);
    this.A.array.set(a, i * 3); this.B.array.set(b, i * 3); this.T.array.set([this.now, 0.016 * amp + 0.006, speed], i * 3); this.C.array.set([c[0] * amp, c[1] * amp, c[2] * amp], i * 3);
    this.A.needsUpdate = this.B.needsUpdate = this.T.needsUpdate = this.C.needsUpdate = true; this.until = Math.max(this.until, this.now + 1);
  }
  clear() { this.T.array.fill(-99); this.T.needsUpdate = true; this.until = 0; }
  update(dt) { this.now += dt * this.rate; this.mat.uniforms.now.value = this.now; this.mesh.visible = this.now < this.until; }
}

export class Effects {
  constructor(scene) {
    this.scene = scene; this.density = 1;
    this.solid = new PSys(scene, 1400, 'solid');
    this.smokeSys = new PSys(scene, 420, 'smoke');
    this.glow = new PSys(scene, 700, 'glow');
    this.trace = new Tracers(scene); this.bullets = new Tracers(scene, 24, true);

    // ---- muzzle flashes and explosions: small sprite pools
    const spr = (map, o = {}) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, ...o })); s.visible = false; scene.add(s); return s; };
    this.flashes = Array.from({ length: 12 }, () => ({ obj: spr(flashSprites()[0]), life: 0 }));
    this.flashNext = 0;
    this.booms = Array.from({ length: 5 }, () => { const map = boomSheet().clone(); map.repeat.set(1 / BOOM_FRAMES, 1); map.needsUpdate = true; return { obj: spr(map), life: 0, max: 0.55, size: 1 }; });
    // shock rings: drawn on a grid of 1/8 m blocks, breaking up as they fade
    const ringGeo = new THREE.PlaneGeometry(2, 2); ringGeo.rotateX(-Math.PI / 2);
    const ringMat = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, uniforms: { r: { value: 1 }, w: { value: 0.3 }, k: { value: 1 }, c: { value: new THREE.Color() } },
      vertexShader: 'uniform float r; varying vec2 p; void main() { p = position.xz * r; gl_Position = projectionMatrix * modelViewMatrix * vec4(position * r, 1.0); }',
      fragmentShader: `uniform float r; uniform float w; uniform float k; uniform vec3 c; varying vec2 p;
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        void main() { vec2 g = (floor(p * 8.0) + 0.5) / 8.0; float d = r - length(g); if (d < 0.0 || d > w || hash(g * 8.0) > k * 1.5) discard; gl_FragColor = vec4(c * (d < w * 0.45 ? 1.0 : 0.82), min(1.0, k * 1.3) * (d < w * 0.45 ? 0.95 : 0.5)); }` });
    this.rings = Array.from({ length: 6 }, () => { const r = new THREE.Mesh(ringGeo, ringMat()); r.visible = false; r.frustumCulled = false; r.renderOrder = 2; scene.add(r); return { obj: r, life: 0, max: 0.45, grow: 2.5 }; });
    this.boomNext = 0; this.ringNext = 0;

    // ---- decals: bullet holes (one instanced mesh) and scorch marks
    const holeGeo = new THREE.PlaneGeometry(4 / TPM, 4 / TPM);
    this.maxHoles = 240;
    const hm = new THREE.MeshBasicMaterial({ map: holeSheet(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, toneMapped: false });
    hm.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float big;').replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = vec2(uv.x * 0.5 + big * 0.5, uv.y);\n#endif'); };
    this.holes = new THREE.InstancedMesh(holeGeo, hm, this.maxHoles);
    this.holeBig = new THREE.InstancedBufferAttribute(new Float32Array(this.maxHoles), 1).setUsage(THREE.DynamicDrawUsage); holeGeo.setAttribute('big', this.holeBig);
    this.holes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.holes.count = 0; this.holes.frustumCulled = false; this.holes.renderOrder = 1; this.holeNext = 0;
    scene.add(this.holes);
    const sg = new THREE.PlaneGeometry(1, 1);
    this.scorch = Array.from({ length: 10 }, () => { const m = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: scorchTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, toneMapped: false })); m.visible = false; m.renderOrder = 1; scene.add(m); return m; });
    this.scorchNext = 0;

    this.lightT = 0; this.lightMax = 1; this.lightC = [1, 0.62, 0.25];
    this.ambientKind = null; this.ambientAcc = 0;
  }

  // Make every pooled object visible once so the renderer can compile its shaders up front.
  setWarm(on) {
    for (const f of this.flashes) f.obj.visible = on;
    for (const b of this.booms) b.obj.visible = on;
    for (const r of this.rings) r.obj.visible = on;
    for (const s of this.scorch) s.visible = on;
    for (const s of [this.solid, this.smokeSys, this.glow]) s.points.visible = on;
    this.trace.mesh.visible = this.bullets.mesh.visible = on; if (on) this.holes.count = 1; else if (!this.holeNext) this.holes.count = 0;
  }

  setAmbient(kind) {
    this.ambientKind = kind;
    // chips and smoke are tinted by the map's own light, so dusk dust isn't white
    for (const s of [this.solid, this.smokeSys]) s.mat.uniforms.uLit.value.copy(U.uSkyC.value).multiplyScalar(0.92).addScaledVector(U.uSunC.value, 0.62);
  }

  // ---- low-level spawners
  particle(p, v, color, life, grav = 9) { this.solid.add(p, v, color, life, 0.075, { grav }); }
  burst(p, n, color, speed = 3, life = 0.5, normal = null, grav = 9, size = 0.075) {
    n = Math.max(1, Math.round(n * this.density));
    const v = [0, 0, 0];
    for (let k = 0; k < n; k++) {
      v[0] = (Math.random() - 0.5) * 2; v[1] = Math.random() * 1.5; v[2] = (Math.random() - 0.5) * 2;
      if (normal) { v[0] += normal[0] * 1.5; v[1] += normal[1] * 1.5; v[2] += normal[2] * 1.5; }
      const s = speed * (0.4 + Math.random() * 0.8);
      v[0] *= s; v[1] *= s; v[2] *= s;
      this.solid.add(p, v, color, life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.8), { grav, drag: 0.6 });
    }
  }
  smoke(p, v, color, life = 1, size = 0.5, grow = 2, alpha = 0.5) { this.smokeSys.add(p, v, color, life, size, { grav: -0.25, drag: 1.6, grow, alpha }); }
  sparks(p, n, normal, color = '#ffc46b', speed = 6) {
    n = Math.max(1, Math.round(n * this.density));
    for (let k = 0; k < n; k++) {
      const v = [(Math.random() - 0.5) * 2 + (normal ? normal[0] * 1.6 : 0), Math.random() * 1.4 + (normal ? normal[1] * 1.6 : 0), (Math.random() - 0.5) * 2 + (normal ? normal[2] * 1.6 : 0)];
      const s = speed * (0.4 + Math.random() * 0.8);
      this.glow.add(p, [v[0] * s, v[1] * s, v[2] * s], color, 0.18 + Math.random() * 0.22, 0.045 + Math.random() * 0.03, { grav: 12, drag: 1 });
    }
  }

  tracer(a, b, amp = 1) { this.trace.add(a, b, amp); }
  bullet(a, b, speed, amp = 1) { this.bullets.add(a, b, amp * 2.5, '#ffffff', speed); }   // kill cam only: slow enough to follow

  muzzleFlash(p, size = 0.6, life = 0.05) {
    const f = this.flashes[this.flashNext]; this.flashNext = (this.flashNext + 1) % this.flashes.length;
    const F = flashSprites(), m = f.obj.material; m.map = F[Math.floor(Math.random() * F.length)]; m.rotation = Math.floor(Math.random() * 4) * Math.PI / 2;
    f.obj.position.set(p[0], p[1], p[2]); f.obj.scale.setScalar(size * 1.5); f.obj.visible = true; f.life = life;
    if (Math.random() < 0.5) this.smoke(p, [0, 0.4, 0], '#d9d6d2', 0.5, 0.22 * size, 1.8, 0.3);
  }
  // first-person muzzle smoke, spawned at the world-space muzzle
  muzzleSmoke(p, dir, heavy = false) {
    const n = heavy ? 3 : 1;
    for (let i = 0; i < n; i++) this.smoke([p[0] + dir[0] * 0.15 * i, p[1] + dir[1] * 0.15 * i, p[2] + dir[2] * 0.15 * i], [dir[0] * 0.8 + (Math.random() - 0.5) * 0.3, 0.35 + Math.random() * 0.2, dir[2] * 0.8 + (Math.random() - 0.5) * 0.3], '#e4e1dd', 0.45 + Math.random() * 0.35, heavy ? 0.15 : 0.09, 2.4, heavy ? 0.4 : 0.26);
  }

  // place a flat decal on a surface; on axis-aligned walls it snaps to the wall's texel grid
  _place(p, n, size, lift) {
    const ax = Math.abs(n[0]) > 0.99 ? 0 : Math.abs(n[1]) > 0.99 ? 1 : Math.abs(n[2]) > 0.99 ? 2 : -1;
    _n.set(n[0], n[1], n[2]); _q.setFromUnitVectors(_z, _n);
    _qz.setFromAxisAngle(_z, Math.floor(Math.random() * 4) * Math.PI / 2); _q.multiply(_qz);
    const at = [p[0] + n[0] * lift, p[1] + n[1] * lift, p[2] + n[2] * lift];
    if (ax >= 0) for (let i = 0; i < 3; i++) if (i !== ax) at[i] = Math.round(at[i] * TPM * 2) / (TPM * 2);
    _p.set(at[0], at[1], at[2]); _s.setScalar(size);
    return _m.compose(_p, _q, _s);
  }
  hole(p, normal, size = 1) {
    if (!normal || (normal[0] === 0 && normal[1] === 0 && normal[2] === 0)) return;
    if (size > 6) {   // blast mark
      const s = this.scorch[this.scorchNext]; this.scorchNext = (this.scorchNext + 1) % this.scorch.length;
      this._place(p, normal, Math.round(size * 0.27) || 2, 0.012).decompose(s.position, s.quaternion, s.scale); s.visible = true; return;
    }
    const i = this.holeNext; this.holeNext = (this.holeNext + 1) % this.maxHoles;
    this.holes.setMatrixAt(i, this._place(p, normal, 1, 0.008)); this.holeBig.array[i] = size > 1.2 ? 1 : 0; this.holeBig.needsUpdate = true;
    this.holes.count = Math.max(this.holes.count, i + 1);
    this.holes.instanceMatrix.needsUpdate = true;
  }

  clearHoles() { this.holes.count = 0; this.holeNext = 0; for (const s of this.scorch) s.visible = false; }

  // Bullet hitting the world: chips in the surface colour, a puff of dust, sparks off metal.
  impact(p, normal, mat = null, scale = 1) {
    const col = typeof mat === 'string' && mat.startsWith('#') ? mat : debrisColor(mat);
    const soft = isSoft(mat);
    const metal = METALS.has(mat);
    this.burst(p, (soft ? 4 : 7) * scale, col, 2.8, 0.5, normal, 10, 0.06);
    const n = normal || [0, 1, 0];
    this.smoke([p[0] + n[0] * 0.08, p[1] + n[1] * 0.08, p[2] + n[2] * 0.08], [n[0] * 0.9, n[1] * 0.9 + 0.2, n[2] * 0.9], paler(col), 0.5 * scale, soft ? 0.26 : 0.2, 1.8, soft ? 0.6 : 0.5);
    if (metal || (!soft && Math.random() < 0.25)) this.sparks(p, (metal ? 6 : 2) * scale, normal);
  }
  blood(p, color) {
    this.burst(p, 9, '#e2323f', 3, 0.5, null, 8, 0.07);
    this.burst(p, 4, color, 2.6, 0.4, null, 7, 0.055);
  }
  // footfall / landing / slide dust
  dust(p, color = '#cbbf9f', n = 6, speed = 1.6, size = 0.28) {
    n = Math.max(1, Math.round(n * this.density));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      this.smoke([p[0] + Math.cos(a) * 0.25, p[1] + 0.08, p[2] + Math.sin(a) * 0.25], [Math.cos(a) * speed, 0.3 + Math.random() * 0.4, Math.sin(a) * speed], color, 0.45 + Math.random() * 0.35, size, 1.5, 0.45);
    }
  }
  trail(p, color) { this.glow.add(p, [(Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4], color, 0.35, 0.09, { grav: 0, drag: 2 }); }

  _ring(p, color, max, size, grow) {
    const r = this.rings[this.ringNext]; this.ringNext = (this.ringNext + 1) % this.rings.length;
    r.obj.material.uniforms.c.value.fromArray(rgbOf(color)); r.obj.position.set(p[0], p[1], p[2]); r.obj.visible = true; r.life = r.max = max; r.size = size; r.grow = grow;
  }
  // the one moving light; a small one (a beep) never cuts off a big one (an explosion)
  light(p, r, c, t) { if (this.lightT > 0 && U.uBlast.value.w > r) return; U.uBlast.value.set(p[0], p[1], p[2], r); this.lightC = c; this.lightT = this.lightMax = t; }

  explosion(p, big = false) {
    const K = big ? 2.4 : 1;
    const b = this.booms[this.boomNext]; this.boomNext = (this.boomNext + 1) % this.booms.length;
    b.obj.position.set(p[0], p[1] + 0.9 * K, p[2]); b.obj.visible = true; b.life = b.max = big ? 0.9 : 0.55; b.size = big ? 19 : 8.4; b.at = [p[0], p[1] + 0.9 * K, p[2]]; b.obj.material.rotation = Math.floor(Math.random() * 4) * Math.PI / 2; b.frame = -1;
    // embers, sparks and chunks thrown outwards
    for (let i = 0; i < 18 * K * this.density; i++) {
      const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, s = (4 + Math.random() * 7) * K, r = Math.sqrt(1 - u * u);
      this.glow.add(p, [Math.cos(a) * r * s, Math.abs(u) * s * 0.8 + 1.5, Math.sin(a) * r * s], i % 3 ? '#ff8a2a' : '#ffd36b', 0.3 + Math.random() * 0.4, (0.12 + Math.random() * 0.16) * K, { grav: 4, drag: 2.4 });
    }
    this.sparks(p, 26 * K, [0, 1, 0], '#ffb347', 10 * K);
    this.burst(p, 26 * K, '#4a4550', 7 * K, 1.0, [0, 1, 0], 13, 0.12); this.burst(p, 10 * K, '#8a7a68', 6 * K, 0.9, [0, 1, 0], 13, 0.09);
    // smoke that hangs for a moment after the fireball
    for (let i = 0; i < 9 * K * this.density; i++) {
      const a = Math.random() * Math.PI * 2, rr = Math.random() * 1.3 * K;
      this.smokeSys.add([p[0] + Math.cos(a) * rr, p[1] + 0.4 + Math.random() * 0.9, p[2] + Math.sin(a) * rr], [Math.cos(a) * 1.5, 1.2 + Math.random() * 1.8, Math.sin(a) * 1.5], i % 2 ? '#8b8792' : '#a8a4ab', 0.9 + Math.random() * 0.9 * K, (0.7 + Math.random() * 0.5) * K, { grav: -0.6, drag: 1.4, grow: 1.5, alpha: 0.6 });
    }
    this._ring([p[0], p[1] + 0.1, p[2]], '#fff0cf', big ? 0.5 : 0.34, 0.8, big ? 14 : 5.2);
    this.hole([p[0], p[1] - 0.25, p[2]], [0, 1, 0], big ? 26 : 11);
    this.light([p[0], p[1] + 0.6, p[2]], big ? 26 : 11, [1.15, 0.72, 0.3], big ? 0.6 : 0.32);
  }

  ring(p, color = '#7ff8ff', particles = true) {
    this._ring(p, color, 0.42, 0.7, 2);
    if (particles) for (let i = 0; i < 26 * this.density; i++) {
      const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 3;
      this.glow.add(p, [Math.cos(a) * s, (Math.random() - 0.3) * 3, Math.sin(a) * s], color, 0.4 + Math.random() * 0.25, 0.09, { grav: 0, drag: 2.5 });
    }
  }

  // ---- ambience around the camera: falling leaves, motes in the sun, blowing sand
  _ambient(dt, cam) {
    if (!this.ambientKind || !cam) return;
    this.ambientAcc += dt * this.density;
    const rate = this.ambientKind === 'sand' ? 0.06 : 0.09;
    while (this.ambientAcc > rate) {
      this.ambientAcc -= rate;
      const a = Math.random() * Math.PI * 2, d = 4 + Math.random() * 22;
      const x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d;
      if (this.ambientKind === 'leaves') {
        if (Math.random() < 0.45) this.solid.add([x, cam.y + 4 + Math.random() * 6, z], [0.6 + Math.random() * 0.6, -0.9 - Math.random() * 0.4, (Math.random() - 0.5) * 0.6], ['#79cb5b', '#92db69', '#ffd24a', '#ff9f43'][Math.floor(Math.random() * 4)], 7, 0.1, { grav: 0, drag: 0 });
        else this.glow.add([x, cam.y - 1 + Math.random() * 4, z], [(Math.random() - 0.5) * 0.15, 0.05, (Math.random() - 0.5) * 0.15], '#fff3c4', 4, 0.03, { grav: 0, drag: 0, alpha: 0.4 });
      } else if (this.ambientKind === 'fireflies') {
        if (Math.random() < 0.7) this.glow.add([x, 0.4 + Math.random() * 2.2, z], [(Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.15, (Math.random() - 0.5) * 0.4], Math.random() < 0.7 ? '#e8ff8a' : '#ffd36a', 5, 0.055, { grav: 0, drag: 0, alpha: 0.9 });
        else this.solid.add([x, cam.y + 3 + Math.random() * 5, z], [0.3 + Math.random() * 0.3, -0.8 - Math.random() * 0.3, (Math.random() - 0.5) * 0.4], '#6f8a5a', 7, 0.07, { grav: 0, drag: 0 });
      } else if (this.ambientKind === 'motes') {
        this.glow.add([cam.x + Math.cos(a) * d * 0.6, 0.5 + Math.random() * 7, cam.z + Math.sin(a) * d * 0.6], [(Math.random() - 0.5) * 0.12, 0.04, (Math.random() - 0.5) * 0.12], '#fff1cf', 6, 0.03, { grav: 0, drag: 0, alpha: 0.35 });
      } else if (this.ambientKind === 'snow') {   // slow and sparse, so it never hides somebody across the map
        this.solid.add([cam.x + Math.cos(a) * d * 0.8, cam.y + 2 + Math.random() * 5, cam.z + Math.sin(a) * d * 0.8], [0.5 + Math.random() * 0.4, -1 - Math.random() * 0.5, (Math.random() - 0.5) * 0.5], '#f6faff', 6, 0.05, { grav: 0, drag: 0 });
      } else if (this.ambientKind === 'sand') {
        this.solid.add([x, 0.1 + Math.random() * 1.3, z], [2.4 + Math.random() * 1.4, 0.08, 0.4 + Math.random() * 0.3], Math.random() < 0.5 ? '#f0d8a1' : '#dfc083', 2.6, 0.045, { grav: 0.15, drag: 0 });
        if (Math.random() < 0.35) this.smokeSys.add([x, 0.2 + Math.random() * 0.5, z], [1.7 + Math.random() * 1.2, 0.05, 0.35], '#f0d8a1', 2.2, 0.45 + Math.random() * 0.4, { grav: 0, drag: 0.2, grow: 1.1, alpha: 0.22 });
      }
    }
  }

  update(dt, cam = null) {
    this.trace.update(dt); this.bullets.update(dt);
    for (const f of this.flashes) if (f.life > 0) { f.life -= dt; if (f.life <= 0) f.obj.visible = false; }
    for (const b of this.booms) if (b.life > 0) {
      b.life -= dt; const u = 1 - Math.max(0, b.life / b.max), fr = Math.min(BOOM_FRAMES - 1, Math.floor(u * BOOM_FRAMES));
      if (fr !== b.frame) { b.frame = fr; b.obj.material.map.offset.x = fr / BOOM_FRAMES; }
      b.obj.scale.setScalar(b.size * (0.72 + 0.28 * Math.sqrt(u))); b.at[1] += dt * 0.9; b.obj.position.set(...b.at);
      if (cam) { _n.copy(cam).sub(b.obj.position); const d = _n.length(); b.obj.position.addScaledVector(_n, Math.min(1.6, d * 0.3) / d); }   // a little towards the camera, so walls behind it don't slice it
      if (b.life <= 0) b.obj.visible = false;
    }
    for (const r of this.rings) if (r.life > 0) {
      r.life -= dt; const k = Math.max(0, r.life / r.max), e = 1 - k * k;
      const u = r.obj.material.uniforms; u.r.value = r.size + e * r.grow; u.k.value = k; u.w.value = 0.14 + 0.05 * u.r.value;
      if (r.life <= 0) r.obj.visible = false;
    }
    if (this.lightT > 0) { this.lightT -= dt; const k = Math.max(0, this.lightT / this.lightMax); U.uBlastC.value.set(this.lightC[0] * k, this.lightC[1] * k, this.lightC[2] * k); if (this.lightT <= 0) U.uBlast.value.w = 0; }
    this._ambient(dt, cam);
    this.solid.update(dt); this.smokeSys.update(dt); this.glow.update(dt);
  }

  // keep point sizes right when the window resizes
  setViewport(h, fovDeg) {
    const s = h / (2 * Math.tan((fovDeg * Math.PI / 180) / 2));
    for (const p of [this.solid, this.smokeSys, this.glow]) p.mat.uniforms.scale.value = s;
  }
}
const METALS = new Set(['metal', 'steel', 'dark', 'truckRed', 'blueTrim', 'carBlue', 'carYellow', 'corrugated', 'roofsheet', 'truss', 'contA', 'contB', 'barrel', 'rust', 'rustred', 'tankWhite', 'bdoor', 'bpanel', 'hazard', 'chain']);
