// Draw-call reduction: merge sibling meshes that share a material into one mesh.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function prep(mesh) {
  mesh.updateMatrix();
  let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  g.applyMatrix4(mesh.matrix);
  // keep only the attributes every primitive has
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color', 'px', 'mk'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}

// Merge direct mesh children of every node in `root`, grouped by material.
export function mergeByMaterial(root) {
  const parents = [];
  root.traverse(o => parents.push(o));
  for (const parent of parents) {
    const byMat = new Map();
    for (const c of parent.children) {
      if (!c.isMesh || c.userData.keep || c.isInstancedMesh) continue;
      if (!byMat.has(c.material)) byMat.set(c.material, []);
      byMat.get(c.material).push(c);
    }
    for (const [mat, list] of byMat) {
      if (list.length < 2) continue;
      const geos = list.map(prep);
      for (const k of ['color', 'px', 'mk']) if (!geos.every(g => g.attributes[k])) for (const g of geos) g.deleteAttribute(k);
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = list.some(m => m.castShadow);
      mesh.receiveShadow = list.some(m => m.receiveShadow);
      if (Object.prototype.hasOwnProperty.call(list[0], 'onBeforeRender')) mesh.onBeforeRender = list[0].onBeforeRender;
      for (const m of list) { parent.remove(m); m.geometry.dispose(); }
      parent.add(mesh);
    }
  }
}
