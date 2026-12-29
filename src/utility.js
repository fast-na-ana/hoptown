// Smoke and flash grenades (Plant & Defuse).
//
// Smoke is one ball of pixel puffs per grenade, all clouds in a single draw call. The puffs are solid, not see-through,
// so nobody sees more than anybody else on lower graphics settings, and the same ball decides what bots, the minimap and
// the aim assist can see (blocks). Puffs that would come out on the far side of a wall are pulled back in.
// A flash blinds the thrower and the thrower's enemies, never the rest of the team. Everybody works out their own
// blindness from where the grenade went off, like they do with damage.
import * as THREE from 'three';
import { SMOKE, FLASH, PLANT } from './config.js';
import { sfx } from './audio.js';

// what can be thrown: where the count is kept on a player (and in the inventory), how many you can carry
export const THROW = {
  nade: { id: 'nade', has: 'nades', max: PLANT.maxNades, name: 'Frag grenade', wire: undefined, trail: '#ff7b4a' },
  smoke: { id: 'smoke', has: 'smokes', max: PLANT.maxSmokes, name: 'Smoke grenade', wire: 's', trail: '#43c46b' },
  flash: { id: 'flash', has: 'flashes', max: PLANT.maxFlashes, name: 'Flash grenade', wire: 'f', trail: '#e0a91c' },
};
export const kindOf = (w) => (w === 's' ? 'smoke' : w === 'f' ? 'flash' : 'nade');

const PUFFS = 60, CLOUDS = 10;                      // more than 10 at once: the oldest makes room
// how far you see while you stand in smoke, from the eyes: [metres, how solid]. Your own body is the first 0.4 of it
const SHELLS = [[1.3, 1], [1.1, 0.5], [0.9, 0.3]];
const SQ = SMOKE.radius / SMOKE.height;             // the ball is a little flatter than it is wide

export class Utility {
  constructor(game) {
    this.g = game; this.clouds = []; this.next = 0;
    const n = PUFFS * CLOUDS, geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
    const at = (k) => new THREE.InstancedBufferAttribute(new Float32Array(n * k), k).setUsage(THREE.DynamicDrawUsage);
    this.C = at(3); this.O = at(4); this.T = at(3); this.T.array.fill(-99);
    geo.setAttribute('c', this.C); geo.setAttribute('o', this.O); geo.setAttribute('t', this.T); geo.instanceCount = n;
    const lit = game.effects.smokeSys.mat.uniforms.uLit;      // the map's own light, like every other bit of smoke
    const HASH = 'float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }';
    // The light in the shade is blue like the sky, and blue smoke reads as a hole in the wall: take most of the colour out
    const GREY = 'vec3 grey(vec3 c) { return mix(c, vec3(dot(c, vec3(0.4, 0.4, 0.2))), 0.8); }';
    // t: born, gone, seed. Puffs shoot out from the middle, drift a little and break up at the end
    this.mat = new THREE.ShaderMaterial({
      uniforms: { now: { value: 0 }, uLit: lit, inK: { value: 0 } }, toneMapped: false,
      vertexShader: `attribute vec3 c; attribute vec4 o; attribute vec3 t; uniform float now; uniform float inK; varying vec2 vP; varying float vK; varying float vS; varying float vH;
        void main() {
          float age = now - t.x, left = t.y - now; if (age < 0.0 || left < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float g = 1.0 - exp(-age * ${(3.2 / SMOKE.grow).toFixed(2)}), w = now * 0.55 + t.z * 40.0;
          vec3 p = c + o.xyz * g + vec3(sin(w), sin(w * 0.8 + 2.0) * 0.6, cos(w * 0.9)) * 0.13 * g;
          float s = o.w * (0.3 + 0.7 * g);
          vP = position.xy; vK = min(1.0, left / ${SMOKE.fade.toFixed(2)}); vS = t.z; vH = clamp((o.y * g + 1.2) / ${SMOKE.height.toFixed(2)}, 0.0, 1.0);
          vec4 v = viewMatrix * vec4(p, 1.0); vK *= mix(1.0, smoothstep(1.0, 1.7, -v.z), inK); v.xy += position.xy * s; gl_Position = projectionMatrix * v; }`,
      fragmentShader: `varying vec2 vP; varying float vK; varying float vS; varying float vH; uniform vec3 uLit; ${HASH} ${GREY}
        void main() {
          vec2 q = (floor(vP * 8.0) + 0.5) / 8.0; float d = length(q), n = hash(q * 8.0 + vS * 91.0);
          if (d > 0.93 + n * 0.14 || n > vK * 1.2) discard;
          float z = sqrt(max(0.0, 1.0 - d * d)), l = 0.42 + q.y * 0.26 + z * 0.16 + vH * 0.3 + (n - 0.5) * 0.12;
          l = (floor(clamp(l, 0.0, 0.99) * 5.0) + 0.5) / 5.0;
          gl_FragColor = vec4(mix(vec3(0.5, 0.51, 0.53), vec3(0.97, 0.965, 0.95), l) * grey(uLit), 1.0); }`,
    });
    this.mesh = new THREE.Mesh(geo, this.mat); this.mesh.frustumCulled = false; this.mesh.visible = false; game.scene.add(this.mesh);
    // Standing in it: a few round shells of smoke around your head, the outermost one solid. Whatever is closer than a shell is drawn
    // in front of it, so you make out somebody right in front of you and nothing else.
    const ball = new THREE.IcosahedronGeometry(1, 3), shell = new THREE.InstancedBufferGeometry(); shell.index = ball.index; shell.setAttribute('position', ball.attributes.position);
    shell.setAttribute('sh', new THREE.InstancedBufferAttribute(new Float32Array(SHELLS.flat()), 2)); shell.instanceCount = SHELLS.length;
    this.veil = new THREE.Mesh(shell, new THREE.ShaderMaterial({
      uniforms: { now: this.mat.uniforms.now, uLit: lit, k: { value: 0 }, asp: { value: 1.6 } }, transparent: true, depthWrite: false, toneMapped: false, side: THREE.BackSide,
      vertexShader: 'attribute vec2 sh; varying vec3 vP; varying float vA; void main() { vA = sh.y; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * sh.x, 1.0); vP = gl_Position.xyw; }',
      fragmentShader: `varying vec3 vP; varying float vA; uniform float now; uniform float k; uniform float asp; uniform vec3 uLit; ${HASH} ${GREY}
        float ns(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        void main() { vec2 q = floor(vP.xy / vP.z * vec2(asp, 1.0) * 34.0) / 34.0; float n = ns(q * 2.1 + vec2(now * 0.16, now * 0.1)) * 0.65 + ns(q * 4.7 - vec2(now * 0.12, 0.0)) * 0.35;
          float a = clamp(k * vA * (1.12 - 0.2 * n), 0.0, vA); gl_FragColor = vec4(mix(vec3(0.6, 0.61, 0.62), vec3(0.93, 0.925, 0.91), floor(n * 6.0) / 6.0) * grey(uLit), a); }`,
    }));
    this.veil.frustumCulled = false; this.veil.renderOrder = 50; this.veil.visible = false; game.scene.add(this.veil);
  }

  // make both shaders exist before anybody throws one
  setWarm(on) { this.mesh.visible = this.veil.visible = on; }

  // ---------------------------------------------------------------- smoke
  smoke(pos) {
    const g = this.g, W = g.world, t = g.time, down = W.raycast(pos[0], pos[1] + 0.1, pos[2], 0, -1, 0, 8), y = down ? pos[1] + 0.1 - down.t : pos[1];
    const c = [pos[0], y + 1.2, pos[2]], cl = { c, born: t, end: t + SMOKE.time, i: this.next }; this.next = (this.next + 1) % CLOUDS;
    this.clouds = this.clouds.filter(x => x.i !== cl.i); this.clouds.push(cl);
    for (let j = 0; j < PUFFS; j++) {
      // spread evenly over the ball, most of them near the outside
      const u = 1 - 2 * (j + 0.5) / PUFFS, a = j * 2.39996, r = j % 5 === 0 ? 0.3 : 0.66 + (j * 7 % 11) / 11 * 0.16, k = Math.sqrt(1 - u * u), R = SMOKE.radius * r;
      const o = [Math.cos(a) * k * R, Math.max(-0.75, u * R / SQ), Math.sin(a) * k * R], len = Math.hypot(...o) || 1, s = 0.95 + (j * 5 % 7) / 7 * 0.45;
      const h = W.raycast(c[0], c[1], c[2], o[0] / len, o[1] / len, o[2] / len, len + 0.5), f = h ? Math.max(0.1, h.t - 0.45) / len : 1; if (f < 1) for (let i = 0; i < 3; i++) o[i] *= f;
      const n = cl.i * PUFFS + j; this.C.array.set(c, n * 3); this.O.array.set([o[0], o[1], o[2], f < 0.5 ? s * 0.75 : s], n * 4); this.T.array.set([t, cl.end, (j * 0.618 + cl.i * 0.37) % 1], n * 3);
    }
    this.C.needsUpdate = this.O.needsUpdate = this.T.needsUpdate = true;
    sfx.smoke(c);
    for (let i = 0; i < 8; i++) { const a = i * 0.785; g.effects.smoke([pos[0], y + 0.2, pos[2]], [Math.cos(a) * 5, 0.6, Math.sin(a) * 5], '#dfe5ee', 0.7, 0.7, 1.6, 0.6); }
  }

  // Is there enough smoke between two points that you can't see from one to the other?
  blocks(a, b) {
    if (!this.clouds.length) return false;
    const t = this.g.time, d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(...d);
    for (const s of this.clouds) {
      if (t - s.born < SMOKE.grow || s.end - t < SMOKE.fade * 0.6) continue;
      // the same ray through a round ball: squash everything up and down first
      const c = s.c, R = SMOKE.radius * 0.94, ox = a[0] - c[0], oy = (a[1] - c[1]) * SQ, oz = a[2] - c[2], dy = d[1] * SQ;
      const A = d[0] * d[0] + dy * dy + d[2] * d[2], B = ox * d[0] + oy * dy + oz * d[2], q = B * B - A * (ox * ox + oy * oy + oz * oz - R * R); if (q <= 0 || A < 1e-9) continue;
      const r = Math.sqrt(q), t0 = Math.max(0, (-B - r) / A), t1 = Math.min(1, (-B + r) / A); if ((t1 - t0) * len < SMOKE.thin) continue;
      // smoke doesn't go through walls: the part of the ball this ray crosses has to be on the grenade's side
      for (const k of [0.5, 0.2, 0.8]) { const m = t0 + (t1 - t0) * k; if (this.g.world.lineOfSight(c, [a[0] + d[0] * m, a[1] + d[1] * m, a[2] + d[2] * m])) return true; }
    }
    return false;
  }
  // how deep a point is in smoke: 0 = outside, 1 = can't see a thing
  inside(p) {
    let k = 0; const t = this.g.time;
    for (const s of this.clouds) {
      const c = s.c, d = SMOKE.radius * 0.96 - Math.hypot(p[0] - c[0], (p[1] - c[1]) * SQ, p[2] - c[2]); if (d <= 0) continue;
      const v = Math.min(1, d / 0.9) * Math.min(1, (t - s.born) / SMOKE.grow) * Math.min(1, (s.end - t) / SMOKE.fade); if (v > k && this.g.world.lineOfSight(c, p)) k = v;
    }
    return k;
  }

  // ---------------------------------------------------------------- flash
  // how hard a flash at `pos` hits somebody: nothing behind a wall or smoke, little when they look away
  flashOn(p, pos, by) {
    const g = this.g; if (!p.alive || p.afk || (p !== by && by && !g.isEnemy(by, p))) return 0;
    const e = g.eyeOf(p), v = [pos[0] - e[0], pos[1] + 0.15 - e[1], pos[2] - e[2]], d = Math.hypot(...v); if (d > FLASH.range) return 0;
    const at = [pos[0], pos[1] + 0.15, pos[2]]; if (!g.world.lineOfSight(e, at) || this.blocks(e, at)) return 0;
    if (p === by && p.isBot) return 0;   // bots know to look away from their own
    const f = g.forward(p.yaw, p.pitch), c = d > 0.01 ? (v[0] * f[0] + v[1] * f[1] + v[2] * f[2]) / d : 1;
    return (c > 0.6 ? 1 : c > 0 ? 0.5 + 0.5 * c / 0.6 : c > -0.4 ? 0.3 : 0.14) * (1 - 0.6 * Math.max(0, d - FLASH.full) / (FLASH.range - FLASH.full));
  }
  flash(pos, ownerId) {
    const g = this.g, by = g.players.get(ownerId), fx = g.effects, p = [pos[0], pos[1] + 0.15, pos[2]]; let hit = 0;
    fx.light(p, 30, [2.4, 2.4, 2.6], 0.22); fx.muzzleFlash(p, 5, 0.09); fx.sparks(p, 26, null, '#fff6c8', 9); fx._ring(p, '#ffffff', 0.25, 0.5, 4); sfx.flash(p);
    for (let i = 0; i < 4; i++) fx.smoke(p, [(Math.random() - 0.5) * 2, 0.8, (Math.random() - 0.5) * 2], '#e8ebf0', 0.9, 0.5, 1.6, 0.5);
    for (const q of g.players.values()) {
      const k = this.flashOn(q, pos, by); if (k <= 0) continue; if (q !== by && k > 0.35) hit++;
      if (!g.simulatedHere(q)) continue;
      const T = 0.35 + FLASH.time * k, end = g.time + T; if (end > (q.blindTo || 0)) { q.blindTo = end; q.blindT = T; q.blindK = Math.min(1, 0.45 + k); }
      if (q.isLocal) sfx.deafen(k);
    }
    if (by && by.isLocal && hit) g.hud.notice(hit === 1 ? 'Blinded an enemy' : `Blinded ${hit} enemies`);
  }
  // 0..1: how white somebody's screen is. Fully white for the first part, then it clears
  blind(p) { const left = (p.blindTo || 0) - this.g.time; if (left <= 0 || !p.alive) return 0; const k = left / p.blindT; return p.blindK * (k > 0.6 ? 1 : (k / 0.6) ** 1.4); }

  // ---------------------------------------------------------------- shared
  pop(kind, pos, ownerId) { if (kind === 'smoke') this.smoke(pos); else this.flash(pos, ownerId); }
  clear() { this.clouds = []; this.T.array.fill(-99); this.T.needsUpdate = true; for (const p of this.g.players.values()) p.blindTo = 0; }
  update(cam) {
    const t = this.g.time; if (this.clouds.length) this.clouds = this.clouds.filter(s => s.end > t);
    this.mesh.visible = this.clouds.length > 0; this.mat.uniforms.now.value = t;
    const k = this.clouds.length ? this.inside([cam.position.x, cam.position.y, cam.position.z]) : 0, u = this.veil.material.uniforms;
    this.veil.visible = k > 0.01; u.k.value = k; this.mat.uniforms.inK.value = k; u.asp.value = cam.aspect;
  }
}
