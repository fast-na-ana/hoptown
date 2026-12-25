// Pixel portraits for the locker: every skin and weapon finish, rendered small from the real models.
import * as THREE from 'three';
import { Avatar } from './avatar.js';
import { gunModel, applyFinish, VML } from './guns.js';
import { SKINS, FINISHES } from './cosmetics.js';
import { studioLight } from './gfx.js';

const urls = new Map();
let forColor = null;
export const thumb = (kind, id) => urls.get(kind + ':' + id) || '';
export const thumbsReady = (color) => forColor === color && urls.size > 0;

// Renders everything in one go with a throwaway renderer; restores the finish that is equipped.
export function buildThumbs(color, equipped) {
  if (thumbsReady(color)) return;
  const canvas = document.createElement('canvas');
  let r; try { r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, preserveDrawingBuffer: true }); } catch { return; }
  r.outputColorSpace = THREE.SRGBColorSpace; studioLight(true);
  const shot = (key, scene, cam) => { r.render(scene, cam); urls.set(key, canvas.toDataURL('image/png')); };
  const scene = new THREE.Scene(), face = new THREE.PerspectiveCamera(24, 1, 0.1, 20);
  face.position.set(-1.15, 1.72, -2.35); face.lookAt(0, 1.5, 0); r.setSize(72, 72, false);
  const st = { pos: [0, 0, 0], yaw: 0, pitch: 0, vel: [0, 0, 0], crouched: false, airborne: false, sliding: false, alive: true, weapon: 'knife' };
  for (const s of SKINS) {
    const a = new Avatar(color, '', s.id); a.tag.visible = false; a.t = 1; a.blink = 9; scene.add(a.root);
    for (let i = 0; i < 30; i++) a.update(0.03, st);
    a.gun.visible = false; shot('skin:' + s.id, scene, face); a.dispose(scene);
  }
  if (!thumb('finish', 'factory') || forColor === null || forColor !== color) {
    const side = new THREE.OrthographicCamera(-0.62, 0.62, 0.3, -0.3, 0.1, 20), g = gunModel('rifle', color), gs = new THREE.Scene(); r.setSize(124, 60, false);
    g.setAtt({}); g.g.rotation.set(0.1, Math.PI / 2 - 0.12, 0, 'YXZ'); g.g.position.set(0.19, 0.03, 0); gs.add(g.g); side.position.set(0, 0, 5);
    VML.uProbe.value.set(1, 1, 0, 1); VML.uNRot.value.identity(); VML.uFlash.value.set(0, 0, 0);
    for (const f of FINISHES) { applyFinish(f); shot('finish:' + f.id, gs, side); }
    applyFinish(equipped);
    g.g.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
  }
  forColor = color; studioLight(false); r.dispose(); r.forceContextLoss && r.forceContextLoss();
}
