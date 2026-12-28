// Live, slowly orbiting view of the map for the main menu.
import * as THREE from 'three';
import { World } from './physics.js';
import { buildMap } from './maps/index.js';
import { Avatar } from './avatar.js';
import { COLORS } from './config.js';
import { SKINS } from './cosmetics.js';
import { botKit } from './kit.js';
import { addSky, applyEnv, updateSky } from './sky.js';
import { U, WORLD, renderSunMap, clearSunMap } from './gfx.js';
import { shadowCaster } from './mapkit.js';

// where the camera is at time t. radius: one number for a circle, or [x, z] for an oval that fits a long narrow map
export function orbit({ radius, height, sway = 3 }, t) {
  const [rx, rz] = Array.isArray(radius) ? radius : [radius, radius];
  return [Math.cos(t) * rx, height + Math.sin(t * 1.7) * sway, Math.sin(t) * rz];
}

export class MenuPreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.running = false;
    this.mapId = 'maple';
  }

  start() {
    if (this.running) return;
    this.running = true;
    if (this.used) { const c = this.canvas.cloneNode(false); this.canvas.replaceWith(c); this.canvas = c; }
    this.used = true;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    r.outputColorSpace = THREE.SRGBColorSpace;
    const scene = this.scene = new THREE.Scene();
    this.map = buildMap(this.mapId, new World(), scene);
    this.sky = addSky(scene); applyEnv(this.map.env, this.sky);
    U.uFogR.value.set(U.uFogR.value.x + 20, U.uFogR.value.y + 60); U.uDyn.value.z = 0;
    const L = this.map.light.sun, g = shadowCaster(L); this.sunMap = renderSunMap(r, g, L.sunOff, L.bounds); this.sunMap.use(); g.dispose(); WORLD.light = this.map.light;
    // a few idle hop-bots for life
    this.bots = [];
    const spots = this.map.spawns.filter((_, i) => i % 3 === 0).slice(0, 5).map(s => [s[0], s[1], s[2], Math.random() * 6]);
    spots.forEach(([x, y, z, yaw], i) => {
      const a = new Avatar(COLORS[(i + 1) % COLORS.length], ['Sprocket', 'Rivet', 'Nova', 'Bolt', 'Pixel'][i], SKINS[Math.floor(Math.random() * SKINS.length)].id, botKit('menu' + Math.floor(Math.random() * 999)));
      a.tag.visible = false;
      scene.add(a.root);
      this.bots.push({ a, pos: [x, y, z], yaw, ph: Math.random() * 6 });
    });
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.5, 300);
    this.t = Math.random() * 10;
    this.last = performance.now();
    this._resize();
    this._onResize = () => this._resize();
    window.addEventListener('resize', this._onResize);
    const loop = (now) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (now - this.last < 14.5) return;   // 60 frames a second is plenty for a slow orbit; no need to heat up the laptop in the menu
      const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
      if (this.paused && this._w) return;
      this._resize();
      this.t += dt * 0.07;
      const cam = this.camera;
      cam.position.set(...orbit(this.map.preview, this.t));
      cam.lookAt(0, 1.5, 0);
      for (const b of this.bots) {
        b.ph += dt;
        b.a.update(dt, { pos: b.pos, yaw: b.yaw + Math.sin(b.ph * 0.6) * 0.5, pitch: Math.sin(b.ph * 0.4) * 0.15, vel: [0, 0, 0], crouched: false, airborne: false, sliding: false, alive: true, weapon: 'rifle' });
      }
      updateSky(this.sky, cam.position, this.t * 14); U.uTime.value = this.t * 14;
      this.renderer.render(this.scene, cam);
    };
    this.raf = requestAnimationFrame(loop);
  }

  _resize() {
    const w = this.canvas.clientWidth | 0, h = this.canvas.clientHeight | 0;
    if (!w || !h) return;
    if (this._w === w && this._h === h) return;
    this._w = w; this._h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  setMap(id) {
    if (id === this.mapId && this.running) return;
    this.mapId = id;
    if (this.running) { this.stop(); this.start(); }
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this._onResize);
    this.sunMap.dispose(); clearSunMap(); WORLD.light = null;
    this.scene.traverse(o => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); if (o.material) { const m = o.material; (Array.isArray(m) ? m : [m]).forEach(x => x.dispose()); } });   // textures are shared with the match, so they stay
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
    this.renderer = null; this.scene = null; this._w = this._h = 0;
  }
}
