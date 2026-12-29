// FROSTLINE — a snowed-in shoot house, made for long shots between two players (and good for small teams).
// 28 m (x, west-east) × 56 m (z, north-south), mirrored across z = 0: the same footprint as Drill Hall.
// Two raised platforms face each other over 39 m with nothing between them that reaches the line of sight (about 4 m up).
// Ways across: west x∈[-14,-9.5] open-roof training rooms (close range), centre yard with a small cabin (dash from
// cover to cover), east x∈[9.6,14] containers (mid range). Heights: 1.3 m = crouch to hide, stand to shoot;
// 2.2 m = hides you standing; 2.6 m walls. The platform rail is 1.2 m above the deck, for the same reason.
import { sin, cos, hypot } from '../exact.js';
import { createKit, buildNav, mirrorList } from '../mapkit.js';
import { mulberry, pineBlocks, rockBlocks } from '../foliage.js';

export const info = { id: 'frostline', name: 'FROSTLINE', blurb: 'Snowed-in shoot house for long-range duels: two open platforms 39 m apart, with rooms and containers to sneak up the sides.', size: 'SMALL', tags: ['1V1 · 2V2', 'LONG RANGE', 'PLATFORMS'] };

const W = 14, L = 28;                                  // half width, half length
const DECK = 2.4, RAIL = 3.6, LOW = 1.3, TALL = 2.2, WALL = 2.6, SNOW = 0.09;

export function build(world, scene) {
  const K = createKit(world);
  const { B, stairs } = K;

  // Everything below is written for the half with z > 0 in plain (x0, x1, z0, z1) numbers and flipped into place.
  // what you see tops out exactly where the collider does, snow included, so no shot is stopped by thin air
  const solid = (x0, x1, z0, z1, y0, y1, mat, snow = true) => {
    B.collider([x0, y0, z0], [x1, y1, z1], undefined, mat);
    B.visual([x0, y0, z0], [x1, snow ? y1 - SNOW : y1, z1], mat);
    if (snow) B.visual([x0 - 0.05, y1 - SNOW, z0 - 0.05], [x1 + 0.05, y1, z1 + 0.05], 'snowcap');
  };
  const paint = (x0, x1, z0, z1, mat, y = 0) => B.visual([x0, y, z0], [x1, y + 0.012, z1], mat);

  // timber wall with a plank rail along the foot and posts at both ends
  function timber(x0, x1, z0, z1, h = WALL, mat = 'tarwood') {
    solid(x0, x1, z0, z1, 0, h, mat);
    const alongX = x1 - x0 > z1 - z0;
    for (const e of [0, 1]) {
      if (alongX) { const x = e ? x1 - 0.16 : x0; B.visual([x, 0, z0 - 0.04], [x + 0.16, h - SNOW, z1 + 0.04], 'darkwood'); }
      else { const z = e ? z1 - 0.16 : z0; B.visual([x0 - 0.04, 0, z], [x1 + 0.04, h - SNOW, z + 0.16], 'darkwood'); }
    }
    if (alongX) B.visual([x0, 0, z0 - 0.025], [x1, 0.22, z1 + 0.025], 'darkwood'); else B.visual([x0 - 0.025, 0, z0], [x1 + 0.025, 0.22, z1], 'darkwood');
  }
  // low cover: a stack of logs, sandbags or a crate
  function logs(x0, x1, z0, z1, h = LOW) {
    solid(x0, x1, z0, z1, 0, h, 'trunk');
    for (const y of [0.4, 0.8]) B.visual([x0 - 0.01, y, z0 - 0.02], [x1 + 0.01, y + 0.04, z1 + 0.02], 'dark');
    for (const x of [x0 + 0.12, x1 - 0.22]) B.visual([x, 0, z0 - 0.05], [x + 0.1, h - SNOW, z1 + 0.05], 'darkwood');
  }
  function bags(x0, x1, z0, z1) {
    solid(x0, x1, z0, z1, 0, LOW, 'sandbag');
    for (let y = 0.2; y < LOW - 0.15; y += 0.21) B.visual([x0 - 0.03, y, z0 - 0.03], [x1 + 0.03, y + 0.025, z1 + 0.03], 'pallet');
  }
  // tall cover: stacked crates strapped together
  function stack(x0, x1, z0, z1) {
    solid(x0, x1, z0, z1, 0, TALL, 'crate');
    B.visual([x0 - 0.02, 1.05, z0 - 0.02], [x1 + 0.02, 1.13, z1 + 0.02], 'dark');
    B.visual([(x0 + x1) / 2 - 0.05, 0, z0 - 0.03], [(x0 + x1) / 2 + 0.05, TALL - SNOW, z1 + 0.03], 'hazard');
  }
  function container(x0, x1, z0, z1, mat) {
    solid(x0, x1, z0, z1, 0, WALL, mat);
    for (let z = z0 + 0.5; z < z1 - 0.2; z += 0.5) for (const [a, b] of [[x0 - 0.03, x0], [x1, x1 + 0.03]]) B.visual([a, 0.1, z - 0.04], [b, WALL - 0.15, z + 0.04], 'dark');
    for (const z of [z0 - 0.03, z1]) { B.visual([(x0 + x1) / 2 - 0.02, 0.1, z], [(x0 + x1) / 2 + 0.02, WALL - 0.15, z + 0.03], 'dark'); for (const o of [-0.35, 0.29]) B.visual([(x0 + x1) / 2 + o, 0.2, z - 0.01], [(x0 + x1) / 2 + o + 0.06, WALL - 0.25, z + 0.04], 'chrome'); }
  }
  // paper target on the side of a wall that faces +x / -x (axis z) or ±z (axis x)
  function target(axis, t, s, out) {
    const y = 1.55, a = out > 0 ? t : t - 0.03, b = out > 0 ? t + 0.03 : t, box = (h, e, m) => axis === 'x' ? B.visual([s - h, y - h * 1.25, a - e], [s + h, y + h * 1.25, b + e], m) : B.visual([a - e, y - h * 1.25, s - h], [b + e, y + h * 1.25, s + h], m);
    box(0.34, 0, 'white'); box(0.13, 0.006, 'targetRed');
  }

  // ---------- ground, boundary palisade and the world outside (built once)
  B.rot = 0;
  B.box([-W - 0.4, -0.4, -L - 0.4], [W + 0.4, 0, L + 0.4], 'snow');
  K.perimeter(W, L, 16, 'tarwood', 3.2);
  for (const sx of [-1, 1]) for (let z = -L; z <= L; z += 2) B.visual([sx * W - 0.09, 0, z - 0.09], [sx * W + 0.09, 3.32, z + 0.09], 'darkwood');
  for (const sz of [-1, 1]) for (let x = -W; x <= W; x += 2) B.visual([x - 0.09, 0, sz * L - 0.09], [x + 0.09, 3.32, sz * L + 0.09], 'darkwood');
  for (const s of [-1, 1]) {
    B.visual([Math.min(s * W, s * (W + 0.36)), 3.2, -L - 0.36], [Math.max(s * W, s * (W + 0.36)), 3.34, L + 0.36], 'snowcap');
    B.visual([-W, 3.2, Math.min(s * L, s * (L + 0.36))], [W, 3.34, Math.max(s * L, s * (L + 0.36))], 'snowcap');
  }
  // floodlight masts outside the four corners
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (W + 1.6), z = sz * (L - 7);
    B.visual([x - 0.14, 0, z - 0.14], [x + 0.14, 8.6, z + 0.14], 'steel'); B.visual([x - 0.35, 8.6, z - 0.9], [x + 0.35, 9.3, z + 0.9], 'dark');
    B.visual([sx > 0 ? x - 0.4 : x + 0.35, 8.7, z - 0.75], [sx > 0 ? x - 0.35 : x + 0.4, 9.2, z + 0.75], 'skylight'); B.visual([x - 0.38, 9.3, z - 0.93], [x + 0.38, 9.4, z + 0.93], 'snowcap');
  }

  // ---------- one half (z > 0); the other is its mirror image
  function half(rot, team, cont) {
    B.rot = rot;
    // trodden paths and floors
    paint(-13.6, 13.6, 24.5, 27.9, 'slab'); paint(-12.9, -11.1, 0, 24.5, 'snowpath'); paint(11.9, 13.4, 0, 24.5, 'snowpath'); paint(-1.0, 1.0, 2.7, 19.3, 'snowpath'); paint(-11.1, 11.9, 16.2, 17.8, 'snowpath');
    paint(-14, -9.8, 0, 10.7, 'plywood', 0.013); paint(-2.9, 2.9, 0, 2.4, 'plywood', 0.013);
    paint(-6.6, 6.6, 26.1, 26.2, team, 0.013);

    // the platform: stone base, plank floor, a rail to crouch behind and two tall shields to reload behind
    B.collider([-9, 0, 19.5], [9, DECK, 24.5], undefined, 'wood');
    B.visual([-9, 0, 19.5], [9, DECK - 0.12, 24.5], 'stone'); B.visual([-9, DECK - 0.12, 19.5], [9, DECK, 24.55], 'wood');
    for (let x = -9; x < 9; x += 1.5) paint(x, x + 0.03, 19.5, 24.5, 'darkwood', DECK);
    solid(-9, 9, 19.3, 19.5, 0, RAIL, 'darkwood');
    B.visual([-9, 2.2, 19.27], [9, 2.45, 19.3], team);                                                     // side colour along the front
    for (let x = -9; x <= 9; x += 3) B.visual([x - 0.12, 0, 19.2], [x + 0.12, RAIL - SNOW, 19.3], 'tarwood');
    for (const x of [-6, 4.2]) {
      solid(x, x + 1.8, 19.5, 19.8, DECK, 4.6, 'steel');
      B.visual([x + 0.15, 4.0, 19.46], [x + 1.65, 4.3, 19.5], team); B.visual([x + 0.15, 4.0, 19.8], [x + 1.65, 4.3, 19.84], team);
      for (const o of [0.05, 1.67]) B.visual([x + o, DECK, 19.8], [x + o + 0.08, 3.4, 20.1], 'dark');      // braces
    }
    // stairs at the back, one from each side, with a landing at the top
    stairs(9, 24.5, 1.5, '-x', 8, 0.3, 0.5, 0, 'wood'); stairs(-9, 24.5, 1.5, '+x', 8, 0.3, 0.5, 0, 'wood');
    for (const s of [-1, 1]) { const a = s > 0 ? 3.7 : -5, b = s > 0 ? 5 : -3.7; B.box([a, 0, 24.5], [b, DECK, 26], 'wood'); }
    // gate line beside the platform: one way out on each side
    for (const [a, b] of [[-14, -13], [-11, -9], [9, 11], [13, 14]]) timber(a, b, 19.2, 19.5, 3.0);
    for (const x of [-11, 13]) B.visual([x - (x < 0 ? 0 : 0.18), 0, 19.12], [x + (x < 0 ? 0.18 : 0), 3.0, 19.2], team);

    // west: open-roof training rooms with staggered doors
    timber(-9.8, -9.5, 0, 3); timber(-9.8, -9.5, 4.4, 8); timber(-9.8, -9.5, 9.4, 11);
    timber(-14, -13, 10.7, 11); timber(-11.6, -9.8, 10.7, 11);
    timber(-14, -11.6, 5.7, 6); timber(-10.2, -9.8, 5.7, 6);
    target('x', 5.7, -12.8, -1); target('x', 10.7, -10.7, -1); target('z', -9.5, 6.2, 1); target('z', -9.8, 1.4, -1);

    // east: containers and logs
    container(9.6, 11.8, 4.4, 10.2, cont);
    logs(12.4, 14, 12, 12.8); logs(12.9, 14, 6.6, 7.4);

    // the yard: something to duck behind every few metres
    bags(1.8, 4.4, 15, 15.8); logs(-7.4, -4.8, 13.4, 14.2); bags(-7, -4.8, 7.2, 8); logs(1.2, 3.6, 6, 6.8); bags(-8, -5.8, 1.8, 2.6); logs(5.4, 7.6, 2.4, 3.2);
    stack(-2.4, 0, 10.4, 11.6); stack(5.4, 8, 9.4, 10.6);

    // the cabin in the middle: open roof, a door on every side
    timber(-3.2, -0.8, 2.4, 2.7, WALL, 'darkwood'); timber(0.8, 3.2, 2.4, 2.7, WALL, 'darkwood');
    for (const x of [-3.2, 2.9]) timber(x, x + 0.3, 0.8, 2.4, WALL, 'darkwood');
    target('x', 2.7, -2, 1); target('x', 2.7, 2, 1);
  }
  half(0, 'paintB', 'contB');
  half('mz', 'paintA', 'contA');
  B.rot = 0;

  // ---------- on the centre line (built once)
  solid(-0.8, 0.8, -0.45, 0.45, 0, LOW, 'crate');
  solid(-13.2, -11.4, -0.6, 0.6, 0, LOW, 'crate');
  stack(10.4, 13, -0.9, 0.9);

  const afkSpawns = K.afkBox(60);

  // ---------- backdrop: a few snowed-in huts, hills, and a pine wood
  B.visual([-160, -1.5, -160], [160, -0.06, 160], 'farSnow');
  for (const [x, z, w, d, h] of [[-27, -14, 5, 7, 3.4], [28, 10, 5, 8, 3.8], [-26, 20, 5, 6, 3.2], [7, 43, 9, 5, 3.6], [-8, -43, 8, 5, 3.4]]) {
    B.visual([x - w / 2, -0.06, z - d / 2], [x + w / 2, h, z + d / 2], 'darkwood');
    B.visual([x - w / 2 - 0.5, h, z - d / 2 - 0.5], [x + w / 2 + 0.5, h + 0.5, z + d / 2 + 0.5], 'snowcap'); B.visual([x - w * 0.3, h + 0.5, z - d * 0.3], [x + w * 0.3, h + 1.3, z + d * 0.3], 'snowcap');
    const wx = x > 0 ? x - w / 2 - 0.04 : x + w / 2, wz = z > 0 ? z - d / 2 - 0.04 : z + d / 2;
    if (Math.abs(x) > 20) for (const o of [-1.6, 0.6]) B.visual([wx, 1.3, z + o], [wx + 0.04, 2.3, z + o + 1], 'lampWarm'); else for (const o of [-1.8, 0.8]) B.visual([x + o, 1.3, wz], [x + o + 1, 2.3, wz + 0.04], 'lampWarm');
  }
  const { group, padRings } = K.finalize(scene, { sunOff: [30, 34, 20], hill: 'hillSnow' });
  const vr = mulberry(2612);
  K.late(group, (add) => {
    // pines wear snow: each tier of branches gets a thin white slab on top
    const snowy = (a, b, m) => { add(a, b, m); if (m === 'pine') add([a[0] - 0.06, b[1] - 0.02, a[2] - 0.06], [b[0] + 0.06, b[1] + 0.16, b[2] + 0.06], 'snowcap'); };
    for (let i = 0, n = 0; i < 900 && n < 120; i++) {
      const a = vr() * Math.PI * 2, d = 5 + vr() * 46, x = cos(a) * (W + d), z = sin(a) * (L + d);
      if (Math.abs(x) < W + 4 && Math.abs(z) < L + 4) continue;
      if ([[-27, -14], [28, 10], [-26, 20], [7, 43], [-8, -43]].some(([hx, hz]) => hypot(hx - x, hz - z) < 8)) continue;
      pineBlocks(snowy, x, z, 6 + vr() * 6, vr, { far: d > 16 }); n++;
    }
    for (let i = 0; i < 16; i++) { const a = vr() * Math.PI * 2, x = cos(a) * (W + 8 + vr() * 14), z = sin(a) * (L + 8 + vr() * 14); rockBlocks((p, q, m) => { add(p, q, m); add([p[0] + 0.1, q[1] - 0.02, p[2] + 0.1], [q[0] - 0.1, q[1] + 0.12, q[2] - 0.1], 'snowcap'); }, x, z, 0.8 + vr() * 1.2, vr); }
    for (let i = 0; i < 11; i++) {   // white hills, higher and further the more they fade
      const a = i / 11 * Math.PI * 2 + vr() * 0.3, x = cos(a) * (92 + vr() * 24), z = sin(a) * (92 + vr() * 24), r = 24 + vr() * 14, h = 12 + vr() * 12;
      for (let k = 0; k < 6; k++) { const s = r * Math.sqrt(1 - k / 6); add([x - s, h * k / 6 - (k ? 0 : 2), z - s * 0.8], [x + s, h * (k + 1) / 6, z + s * 0.8], 'hillSnow'); }
    }
  });

  const MZ = 'z';
  const teamA = [[-6, 0, -27], [-3.6, 0, -27], [-1.2, 0, -27], [1.2, 0, -27], [3.6, 0, -27], [6, 0, -27]];
  const teamSpawns = { A: teamA, B: teamA.map(p => [p[0], p[1], -p[2]]) };
  const spawns = mirrorList([...teamA, [-11.8, 0, -22.6], [11.8, 0, -22.6], [-12.6, 0, -8.4], [12.9, 0, -9.4]], MZ);
  const flags = { A: [0, 0, -25.6], B: [0, 0, 25.6] };

  const D = DECK;
  // where a bot with a scoped rifle likes to stand: at the rail, between the shields
  const perchA = [-7.6, -2.6, 0, 2.6, 7.6].map(x => [x, D, -20.15]), perches = { A: perchA, B: perchA.map(p => [p[0], p[1], -p[2]]) };
  const nav = buildNav(world, {
    mirror: MZ,
    half: {
      a_sp1: [-5.4, 0, -27], a_sp2: [5.4, 0, -27], a_spc: [0, 0, -26.8], a_spw: [-10.4, 0, -27], a_spe: [10.4, 0, -27], a_bw: [-10, 0, -25.2], a_be: [10, 0, -25.2],
      a_gcw: [-12, 0, -23], a_gce: [12, 0, -23], a_gwi: [-12, 0, -20.5], a_gei: [12, 0, -20.5], a_gw: [-12, 0, -18.4], a_ge: [12, 0, -18.4],
      a_ltw: [-4.4, D, -25.2], a_lte: [4.4, D, -25.2], a_dw: [-4.4, D, -23], a_de: [4.4, D, -23], a_dc: [0, D, -20.6], a_dfw: [-7.6, D, -20.8], a_dfe: [7.6, D, -20.8],
      a_y1: [0, 0, -17.4], a_y2: [-8.2, 0, -17.2], a_y3: [7.4, 0, -17.2], a_y4: [-12.2, 0, -16.6], a_y5: [12.4, 0, -16.2],
      a_y6: [-3.6, 0, -12.6], a_y7: [1.6, 0, -13], a_y8: [-8.4, 0, -11.6], a_y9: [3.6, 0, -9.4], a_y10: [9.2, 0, -12.4], a_y11: [-3.4, 0, -6.4], a_y12: [-0.4, 0, -8.6], a_y13: [4.9, 0, -5], a_y14: [8.7, 0, -7], a_y15: [-5, 0, -4], a_y16: [-8.4, 0, -5], a_y17: [8.7, 0, -2.4],
      a_cd: [0, 0, -3.8], a_ci: [0, 0, -1.4], a_cwi: [-2, 0, -1.2], a_cei: [2, 0, -1.2],
      a_r0: [-12.3, 0, -12.4], a_r1: [-12.3, 0, -9.2], a_rs1: [-9.65, 0, -8.7], a_r2: [-10.9, 0, -7.4], a_r3: [-10.9, 0, -4.4], a_rs2: [-9.65, 0, -3.7], a_r4: [-12.6, 0, -2.6], a_r5: [-10.6, 0, -1.6],
      a_e1: [12.3, 0, -11.3], a_e0: [10.4, 0, -11.6], a_e2: [12.4, 0, -9.6], a_e3: [12.35, 0, -5.4], a_e4: [12.6, 0, -2.6], a_e5: [9.2, 0, -3.2], a_e6: [13.5, 0, -1.6],
    },
    centre: { c_w: [-4.6, 0, 0], c_e: [4.6, 0, 0], c_iw: [-2, 0, 0], c_ie: [2, 0, 0], c_wr: [-10.6, 0, 0], c_yw: [-8.6, 0, 0], c_ye: [8.8, 0, 0], c_er: [13.5, 0, 0] },
    links: [['a_bw', 'a_ltw'], ['a_be', 'a_lte'], ['a_ltw', 'a_dw'], ['a_lte', 'a_de'],
      ['a_cd', 'a_ci'], ['a_ci', 'a_cwi'], ['a_ci', 'a_cei'], ['a_cwi', 'c_iw'], ['a_cei', 'c_ie'], ['c_iw', 'c_w'], ['c_ie', 'c_e']],
    oneWay: [['a_dfw', 'a_gcw'], ['a_dfe', 'a_gce']],
    noAuto: ['_lt', '_ci', '_cwi', '_cei', 'c_iw', 'c_ie'],   // stairs and cabin doors: only the straight way through
  });

  return {
    group, padRings, spawns, teamSpawns, flags, afkSpawns, nav, perches, bounds: { minY: -15 }, mmBounds: { minX: -W - 0.4, maxX: W + 0.4, minZ: -L - 0.4, maxZ: L + 0.4 },
    env: { ambient: 'snow', dust: '#e8eff7', top: '#4a86cf', mid: '#a5c9ea', horizon: '#e2edf6', sunOff: [30, 34, 20], sun: '#ffe0b0', sunK: 0.36, shade: '#a9bde6', shadeK: 0.86, indoor: '#a4b0cc', indoorK: 0.86, fogNear: 62, fogFar: 185, cloud: '#ffffff' },
    preview: { radius: [23, 38], height: 17, sway: 2.4 },
  };
}
