// Load-time lighting bake for box maps. Faces are split into ~1 m cells and every vertex gets
//   r = ambient (occlusion by nearby geometry x how much sky it can see)
//   g = sun visibility (soft, 0..1)
//   b = lamp light pools
// Results are cached per map so the menu preview and the match share one bake.

// Boxes in a uniform XZ grid, for fast any-hit / nearest-hit rays. Box list: Float32Array [x0,y0,z0,x1,y1,z1]*n
export class OccGrid {
  constructor(list, cell = 2) {
    const n = this.n = list.length / 6;
    this.b = list instanceof Float32Array ? list : new Float32Array(list);
    this.C = cell;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, my = -Infinity;
    for (let i = 0; i < n; i++) { const o = i * 6; x0 = Math.min(x0, this.b[o]); z0 = Math.min(z0, this.b[o + 2]); x1 = Math.max(x1, this.b[o + 3]); z1 = Math.max(z1, this.b[o + 5]); my = Math.max(my, this.b[o + 4]); }
    if (!n) { x0 = z0 = 0; x1 = z1 = 1; my = 0; }
    this.x0 = x0; this.z0 = z0; this.maxY = my;
    this.nx = Math.max(1, Math.min(1024, Math.ceil((x1 - x0) / cell) + 1)); this.nz = Math.max(1, Math.min(1024, Math.ceil((z1 - z0) / cell) + 1));
    const cnt = new Int32Array(this.nx * this.nz + 1);
    const each = (i, f) => {
      const o = i * 6;
      const a = Math.floor((this.b[o] - x0) / cell), c = Math.floor((this.b[o + 3] - x0) / cell), d = Math.floor((this.b[o + 2] - z0) / cell), e = Math.floor((this.b[o + 5] - z0) / cell);
      for (let cx = Math.max(0, a); cx <= Math.min(this.nx - 1, c); cx++) for (let cz = Math.max(0, d); cz <= Math.min(this.nz - 1, e); cz++) f(cx * this.nz + cz);
    };
    for (let i = 0; i < n; i++) each(i, k => cnt[k + 1]++);
    for (let k = 0; k < cnt.length - 1; k++) cnt[k + 1] += cnt[k];
    this.start = cnt; const fill = cnt.slice(); this.items = new Int32Array(cnt[cnt.length - 1]);
    for (let i = 0; i < n; i++) each(i, k => { this.items[fill[k]++] = i; });
    this.stamp = new Uint32Array(n); this.cur = 0;
  }

  // nearest hit distance along a ray (<= maxT), or maxT when nothing is hit; anyHit stops at the first hit
  ray(ox, oy, oz, dx, dy, dz, maxT, anyHit) {
    const C = this.C, b = this.b, items = this.items, start = this.start, stamp = this.stamp;
    const cur = ++this.cur;
    const ix = 1 / (Math.abs(dx) > 1e-9 ? dx : 1e-9), iy = 1 / (Math.abs(dy) > 1e-9 ? dy : 1e-9), iz = 1 / (Math.abs(dz) > 1e-9 ? dz : 1e-9);
    let cx = Math.floor((ox - this.x0) / C), cz = Math.floor((oz - this.z0) / C);
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    let tx = Math.abs(dx) > 1e-9 ? ((dx > 0 ? this.x0 + (cx + 1) * C - ox : ox - (this.x0 + cx * C)) / Math.abs(dx)) : Infinity;
    let tz = Math.abs(dz) > 1e-9 ? ((dz > 0 ? this.z0 + (cz + 1) * C - oz : oz - (this.z0 + cz * C)) / Math.abs(dz)) : Infinity;
    const dtx = Math.abs(dx) > 1e-9 ? C / Math.abs(dx) : Infinity, dtz = Math.abs(dz) > 1e-9 ? C / Math.abs(dz) : Infinity;
    let best = maxT, t = 0;
    for (let guard = 0; guard < 600; guard++) {
      if (cx < 0 || cz < 0 || cx >= this.nx || cz >= this.nz) {
        // outside the grid: only stop if we are leaving for good
        if ((cx < 0 && sx < 0) || (cx >= this.nx && sx > 0) || (cz < 0 && sz < 0) || (cz >= this.nz && sz > 0)) break;
      } else {
        const k = cx * this.nz + cz;
        for (let q = start[k]; q < start[k + 1]; q++) {
          const i = items[q];
          if (stamp[i] === cur) continue; stamp[i] = cur;
          const o = i * 6;
          let t0 = (b[o] - ox) * ix, t1 = (b[o + 3] - ox) * ix; if (t0 > t1) { const s = t0; t0 = t1; t1 = s; }
          let u0 = (b[o + 1] - oy) * iy, u1 = (b[o + 4] - oy) * iy; if (u0 > u1) { const s = u0; u0 = u1; u1 = s; }
          if (u0 > t0) t0 = u0; if (u1 < t1) t1 = u1;
          if (t0 > t1) continue;
          let v0 = (b[o + 2] - oz) * iz, v1 = (b[o + 5] - oz) * iz; if (v0 > v1) { const s = v0; v0 = v1; v1 = s; }
          if (v0 > t0) t0 = v0; if (v1 < t1) t1 = v1;
          if (t0 > t1 || t1 < 1e-4) continue;
          const h = t0 > 0 ? t0 : 0;
          if (h < best) { best = h; if (anyHit) return best; }
        }
      }
      if (tx < tz) { t = tx; tx += dtx; cx += sx; } else { t = tz; tz += dtz; cz += sz; }
      if (t >= best) break;
      if (dy > 0 && oy + dy * t > this.maxY) break;
    }
    return best;
  }
  blocked(ox, oy, oz, dx, dy, dz, maxT) { return this.ray(ox, oy, oz, dx, dy, dz, maxT, true) < maxT; }
  // is this point inside any box?
  inside(x, y, z) {
    const cx = Math.floor((x - this.x0) / this.C), cz = Math.floor((z - this.z0) / this.C);
    if (cx < 0 || cz < 0 || cx >= this.nx || cz >= this.nz) return false;
    const k = cx * this.nz + cz, b = this.b;
    for (let q = this.start[k]; q < this.start[k + 1]; q++) {
      const o = this.items[q] * 6;
      if (x > b[o] && x < b[o + 3] && y > b[o + 1] && y < b[o + 4] && z > b[o + 2] && z < b[o + 5]) return true;
    }
    return false;
  }
}

// 14 cosine-ish hemisphere directions in tangent space (z = normal)
const HEMI = (() => {
  const out = [[0, 0, 1]];
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; out.push([Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0.835]); }
  for (let i = 0; i < 7; i++) { const a = (i + 0.5) / 7 * Math.PI * 2; out.push([Math.cos(a) * 0.88, Math.sin(a) * 0.88, 0.475]); }
  return out;
})();
const SKY = [[0, 1, 0], [0.62, 0.785, 0], [-0.62, 0.785, 0], [0, 0.785, 0.62], [0, 0.785, -0.62], [0.55, 0.62, 0.56], [-0.55, 0.62, -0.56]];

// Light one point: returns [ambient, sun, lamp]
export function lightPoint(occAO, occSky, P, N, sun, lamps, R = 2.0, AMB_MIN = 0.46) {
  const ox = P[0] + N[0] * 0.03, oy = P[1] + N[1] * 0.03, oz = P[2] + N[2] * 0.03;
  // tangent frame
  let tx, ty, tz;
  if (Math.abs(N[1]) > 0.9) { tx = 1; ty = 0; tz = 0; } else { tx = 0; ty = 1; tz = 0; }
  let bx = N[1] * tz - N[2] * ty, by = N[2] * tx - N[0] * tz, bz = N[0] * ty - N[1] * tx;
  const bl = Math.hypot(bx, by, bz) || 1; bx /= bl; by /= bl; bz /= bl;
  tx = by * N[2] - bz * N[1]; ty = bz * N[0] - bx * N[2]; tz = bx * N[1] - by * N[0];
  let occ = 0;
  for (const h of HEMI) {
    const dx = tx * h[0] + bx * h[1] + N[0] * h[2], dy = ty * h[0] + by * h[1] + N[1] * h[2], dz = tz * h[0] + bz * h[1] + N[2] * h[2];
    const t = occAO.ray(ox, oy, oz, dx, dy, dz, R, false);
    if (t < R) { const k = 1 - t / R; occ += k * k * 0.55 + k * 0.45; }
  }
  const ao = Math.max(0.28, 1 - (occ / HEMI.length) * 0.92);
  // sky visibility (weighted by the face orientation; ceilings see none)
  let w = 0, v = 0;
  for (const d of SKY) {
    const nd = d[0] * N[0] + d[1] * N[1] + d[2] * N[2];
    if (nd <= 0.05) continue;
    w += nd; if (!occSky.blocked(ox, oy, oz, d[0], d[1], d[2], 60)) v += nd;
  }
  const sky = w > 0 ? v / w : 0;
  // walls and ceilings see part of the sky anyway through the hemisphere light
  const amb = ao * (AMB_MIN + (1 - AMB_MIN) * sky);
  // sun: three slightly spread rays for a soft edge
  let s = 0;
  const nl = N[0] * sun[0] + N[1] * sun[1] + N[2] * sun[2];
  if (nl > 0) {
    const sx = ox + N[0] * 0.02, sy = oy + N[1] * 0.02, sz = oz + N[2] * 0.02;
    if (!occSky.blocked(sx, sy, sz, sun[0], sun[1], sun[2], 90)) s += 0.5;
    if (!occSky.blocked(sx, sy, sz, sun[0] + 0.035, sun[1], sun[2] - 0.035, 90)) s += 0.25;
    if (!occSky.blocked(sx, sy, sz, sun[0] - 0.035, sun[1], sun[2] + 0.035, 90)) s += 0.25;
  }
  // lamps
  let L = 0;
  if (lamps) for (const l of lamps) {
    const lx = l[0] - P[0], ly = l[1] - P[1], lz = l[2] - P[2], d = Math.hypot(lx, ly, lz);
    if (d > l[3] || d < 0.05) continue;
    const nd = (lx * N[0] + ly * N[1] + lz * N[2]) / d;
    if (nd <= 0) continue;
    if (d > 0.6 && occSky.blocked(ox, oy, oz, lx / d, ly / d, lz / d, d - 0.45)) continue;
    const f = 1 - (d / l[3]) * (d / l[3]);
    L += nd * f * f * (l[4] || 1);
  }
  return [Math.min(1, amb), s, Math.min(1, L)];
}
