// HOLLOW PINES — an abandoned research station in a pine forest at dusk, built for Infection.
// Axes: x runs west (−) → east (+), z runs north (−) → south (+). Play area ≈ 104 × 84 m.
//
// Layout (outside in):
//   • four infected spawn clearings in the corners of the woods (NW, NE, SW, SE)
//   • outer ring hold points: ranger watchtower (N, ladder only), chapel + graveyard (W),
//     fuel depot with explosive barrels (E), main gate + road (S), helipad clearing (NE)
//   • a chain-link perimeter fence (x ±30, z ±28) with four gaps — the first chokepoints
//   • the station core (x ±22, z ±20): generator room, greenhouse, lab corridor, garage,
//     workshop with stairs up to the radio room (last stand), lobby, open courtyard
// Boarded windows / doors and greenhouse glass can be smashed (knife or bullets) and come back.
// Metrics: doors 1.8–2.5 m, chokes 3–5 m, cover 0.9 / 1.1 / 1.4 m, walls 4 m, roofs at 4.3 m.
import * as THREE from 'three';
import { createKit, buildNav, rasterRect } from '../mapkit.js';
import { worldMat, BUILD } from '../gfx.js';
import { getTexture } from '../textures.js';
import { pine as pineGeo, clump, paint, tufts as grassTufts, mulberry, mergeSimple } from '../foliage.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const info = { id: 'hollowpines', name: 'HOLLOW PINES', blurb: 'Abandoned research station in the pines at dusk, built for Infection: hold the fence, fall back to the radio room, catch the helicopter.', size: 'LARGE', tags: ['INFECTION', 'ROUNDS', 'EXTRACTION'], modes: ['infect'] };

const MX = 52, MZ = 42;           // half extents of the play area
const FX = 30, FZ = 28;           // fence
const SX = 22, SZ = 20;           // station core
const H1 = 4.0, RT = 4.3;         // single storey wall height / roof top

export function build(world, scene) {
  const K = createKit(world);
  const { B, wall, stairs } = K;
  const brk = [];

  // seeded random so every client builds the same forest
  let seed = 1337 >>> 0;
  const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rr = (a, b) => a + rnd() * (b - a);

  // ------------------------------------------------------------------ helpers
  // wall centred on `line` (0.4 m thick); openings [s0, s1, y0, y1]
  const Wl = (axis, line, s0, s1, openings = [], mat = 'shellconc', y0 = 0, y1 = H1) => wall(axis, line - 0.2, line + 0.2, s0, s1, y0, y1, openings, mat, 'trim');
  // breakable plank boards across an opening (knife / bullets break them; they come back later)
  const board = (id, axis, line, a, b, y0, y1, hp = 150) => {
    const min = axis === 'x' ? [a, y0, line - 0.09] : [line - 0.09, y0, a], max = axis === 'x' ? [b, y1, line + 0.09] : [line + 0.09, y1, b];
    const box = B.collider(min, max, 'solid', 'darkwood');
    brk.push({ id, kind: 'board', min, max, hp, boxes: [box] });
  };
  const glassPane = (id, axis, line, a, b, y0, y1) => {
    const min = axis === 'x' ? [a, y0, line - 0.05] : [line - 0.05, y0, a], max = axis === 'x' ? [b, y1, line + 0.05] : [line + 0.05, y1, b];
    const box = B.collider(min, max, 'solid', 'bglass');
    brk.push({ id, kind: 'glass', min, max, hp: 1, boxes: [box] });
  };
  // explosive barrel: shoot it and it goes up like a grenade (then comes back later)
  let barrelN = 0;
  const xbarrel = (x, z, y = 0) => {
    const min = [x - 0.38, y, z - 0.38], max = [x + 0.38, y + 1.05, z + 0.38];
    const box = B.collider(min, max, 'solid', 'barrel');
    brk.push({ id: 'xb' + (barrelN++), kind: 'barrel', min, max, hp: 30, boxes: [box] });
  };
  const crate = (x, z, w, d, h, mat = 'crate', y = 0) => B.box([x, y, z], [x + w, y + h, z + d], mat);
  const roof = (x0, z0, x1, z1, mat = 'roofsheet', y0 = H1, y1 = RT) => B.box([x0, y0, z0], [x1, y1, z1], mat);
  const lamp = (x, z, h = 4.2) => { B.box([x - 0.1, 0, z - 0.1], [x + 0.1, h, z + 0.1], 'steel'); B.visual([x - 0.1, h - 0.1, z - 0.1], [x + 0.7, h, z + 0.1], 'steel'); B.visual([x + 0.45, h - 0.32, z - 0.2], [x + 0.85, h - 0.1, z + 0.2], 'lampWarm'); };
  const sandbags = (x0, z0, x1, z1, h = 1.1) => { B.box([x0, 0, z0], [x1, h, z1], 'sandbag'); B.visual([x0 + 0.05, h, z0 + 0.05], [x1 - 0.05, h + 0.08, z1 - 0.05], 'sandbag'); };

  // props that aren't boxes (built as merged meshes after the kit finalises)
  const pines = [], rocks = [], tufts = [], bushes = [], tanks = [];
  const pine = (x, z, h = rr(7, 11), collide = true) => {
    if (collide) B.box([x - 0.28, 0, z - 0.28], [x + 0.28, 2.2, z + 0.28], 'trunk'); else B.visual([x - 0.28, -0.05, z - 0.28], [x + 0.28, 2.2, z + 0.28], 'trunk');
    pines.push([x, z, h, rnd()]);
  };
  const rock = (x, z, s, collide = true) => {
    rocks.push([x, z, s, rnd() * Math.PI]);
    if (collide && s > 0.5) B.collider([x - s * 0.7, -0.2, z - s * 0.6], [x + s * 0.7, s * 0.62, z + s * 0.6], undefined, 'stone');
  };
  const log = (x, z, len, yaw) => B.obox([x, 0.36, z], [len / 2, 0.36, 0.36], yaw, 'trunk');

  // keep-out areas for the random scatter: [x0, z0, x1, z1]
  const keep = [];
  const ko = (x0, z0, x1, z1) => keep.push([x0, z0, x1, z1]);
  const free = (x, z, pad = 0) => Math.abs(x) < MX - 1.5 && Math.abs(z) < MZ - 1.5 && !keep.some(k => x > k[0] - pad && x < k[2] + pad && z > k[1] - pad && z < k[3] + pad);

  // ------------------------------------------------------------------ ground + bounds
  B.box([-MX, -1, -MZ], [MX, 0, MZ], 'duskGrass');
  B.visual([-160, -1.5, -160], [160, -0.08, 160], 'farGrass');
  for (const [mn, mx] of [[[-MX - 1, 0, -MZ - 1], [MX + 1, 40, -MZ]], [[-MX - 1, 0, MZ], [MX + 1, 40, MZ + 1]], [[-MX - 1, 0, -MZ], [-MX, 40, MZ]], [[MX, 0, -MZ], [MX + 1, 40, MZ]]]) world.add(mn, mx, 'invisible');
  // inside the fence: gravel yard; paths of packed dirt out to the hold points; the road south + east
  B.visual([-FX, 0, -FZ], [FX, 0.02, FZ], 'gravel');
  B.visual([-2.5, 0, -41], [2.5, 0.025, -FZ], 'dirt');            // N gap → watchtower
  B.visual([-FX - 14, 0, -2.5], [-FX, 0.025, 2.5], 'dirt');       // W gap → chapel
  B.visual([FX, 0, -2.5], [FX + 6, 0.025, 2.5], 'dirt');          // E gap → depot
  B.visual([FX + 6, 0, -12], [MX, 0.02, 12], 'gravel');           // depot yard
  B.visual([2.5, 0, -37.5], [16, 0.025, -33.5], 'dirt');          // tower → helipad
  B.visual([-4, 0, FZ], [4, 0.03, MZ], 'asphalt');                // road south from the gate
  B.visual([4, 0, 33], [MX, 0.03, 39], 'asphalt');                // road east to the highway
  for (let x = 6; x < MX; x += 4) B.visual([x, 0.03, 35.9], [x + 2, 0.035, 36.1], 'hazard');
  for (let z = FZ + 1; z < 32; z += 4) B.visual([-0.1, 0.03, z], [0.1, 0.035, z + 2], 'hazard');

  // ------------------------------------------------------------------ perimeter fence (chain-link)
  // See-through and shoot-through, but nobody climbs it: the collider is tall and ignores bullets.
  function fence(axis, line, s0, s1) {
    const len = s1 - s0;
    const vis = (a, b, y0, y1, mat, th = 0.03) => axis === 'x' ? B.visual([a, y0, line - th], [b, y1, line + th], mat) : B.visual([line - th, y0, a], [line + th, y1, b], mat);
    vis(s0, s1, 0.1, 2.9, 'chain', 0.015);
    vis(s0, s1, 2.85, 2.95, 'steel', 0.04); vis(s0, s1, 0.05, 0.12, 'steel', 0.04);
    vis(s0, s1, 3.05, 3.25, 'dark', 0.12);                                    // barbed coil
    const n = Math.max(1, Math.round(len / 3));
    for (let i = 0; i <= n; i++) { const s = s0 + len * i / n; vis(s - 0.06, s + 0.06, 0, 3.3, 'steel', 0.06); }
    const box = axis === 'x' ? world.add([s0, 0, line - 0.12], [s1, 7, line + 0.12]) : world.add([line - 0.12, 0, s0], [line + 0.12, 7, s1]);
    box.noRay = true; box.mat = 'steel';
  }
  const pillar = (x, z) => B.box([x - 0.35, 0, z - 0.35], [x + 0.35, 3.4, z + 0.35], 'stone');
  fence('x', -FZ, -FX, -2.5); fence('x', -FZ, 2.5, FX);
  fence('x', FZ, -FX, -4); fence('x', FZ, 4, FX);
  fence('z', -FX, -FZ, -2.5); fence('z', -FX, 2.5, FZ);
  fence('z', FX, -FZ, -2.5); fence('z', FX, 2.5, FZ);
  for (const [x, z] of [[-2.85, -FZ], [2.85, -FZ], [-4.4, FZ], [4.4, FZ], [-FX, -2.85], [-FX, 2.85], [FX, -2.85], [FX, 2.85], [-FX, -FZ], [FX, -FZ], [-FX, FZ], [FX, FZ]]) pillar(x, z);
  // main gate: swung-open gates + a sign board on two tall posts
  B.visual([-4.3, 0.1, FZ + 0.1], [-4.2, 2.8, FZ + 3.4], 'chain'); B.visual([4.2, 0.1, FZ + 0.1], [4.3, 2.8, FZ + 3.4], 'chain');
  B.visual([-4.45, 3.4, FZ - 0.2], [4.45, 4.4, FZ + 0.2], 'darkwood'); B.visual([-4.2, 3.55, FZ + 0.21], [4.2, 4.25, FZ + 0.23], 'paintWhite');
  ko(-FX - 3, -FZ - 3, FX + 3, FZ + 3);

  // ------------------------------------------------------------------ STATION CORE
  // floors (slab) under the buildings
  B.visual([-SX, 0, -SZ], [SX, 0.03, SZ], 'slab');
  // --- generator room (x −22..−2, z −20..−11)
  Wl('x', -SZ, -SX - 0.2, -1.8, [[-17, -15.2, 0, 2.5]]);                       // N wall, boarded back door
  board('genBack', 'x', -SZ, -17, -15.2, 0, 2.5, 180);
  Wl('z', -SX, -SZ - 0.2, -10.8);                                              // W wall
  Wl('z', -2, -SZ, -11);                                                       // E wall (alley side)
  Wl('x', -11, -SX - 0.2, -1.8, [[-12.4, -10.6, 0, 2.6], [-7, -5, 0, 2.6]]);    // S wall: corridor door + courtyard door
  roof(-SX - 0.2, -SZ - 0.2, -1.8, -10.8);
  // the generator itself: hold-point cover in the middle of the room
  B.box([-14.5, 0, -17.4], [-9.5, 2.3, -14.2], 'steel');
  B.visual([-14.4, 2.3, -17.2], [-9.6, 2.45, -14.4], 'dark');
  B.visual([-14.52, 0.4, -17.42], [-9.48, 0.65, -14.18], 'hazard');
  B.box([-12.6, 2.3, -16.4], [-11.4, 4.0, -15.2], 'rust');                     // exhaust to the roof
  B.box([-20.8, 0, -19.6], [-17.8, 2.0, -17.6], 'tankWhite');                  // fuel tank
  B.box([-6.2, 0, -19.7], [-3.4, 1.6, -19.1], 'dark'); B.visual([-6, 1.0, -19.12], [-3.6, 1.45, -19.08], 'lamp');   // control panel
  crate(-21.4, -12.4, 1.2, 1.2, 1.1); crate(-5.2, -13, 1.4, 1.4, 1.4, 'contB');
  for (const z of [-19.5, -12]) B.visual([-21.8, 3.4, z], [-2.2, 3.6, z + 0.2], 'rust');          // pipes
  // --- alley (x −2..2) between generator and greenhouse
  B.visual([-1.8, 0.02, -SZ], [1.8, 0.04, -11], 'gravel');
  crate(-1.65, -17.5, 1.0, 1.0, 1.1, 'rustred');                              // dumpster: half cover
  // --- greenhouse (x 2..22, z −20..−11): concrete knee wall + glass panes, glass roof
  Wl('x', -SZ, 1.8, SX + 0.2, [], 'shellconc', 0, 0.9);
  Wl('z', SX, -SZ, -11, [], 'shellconc', 0, 0.9);
  const gpX = [2.2, 7, 12, 17, 21.8], gpZ = [-19.8, -15.5, -11.2];
  for (let i = 0; i < gpX.length - 1; i++) glassPane('ghN' + i, 'x', -SZ, gpX[i], gpX[i + 1], 0.9, 3.6);
  for (let i = 0; i < gpZ.length - 1; i++) glassPane('ghE' + i, 'z', SX, gpZ[i], gpZ[i + 1], 0.9, 3.6);
  for (const x of gpX) B.box([x - 0.1, 0.9, -SZ - 0.1], [x + 0.1, H1, -SZ + 0.1], 'steel');
  for (const z of gpZ) B.box([SX - 0.1, 0.9, z - 0.1], [SX + 0.1, H1, z + 0.1], 'steel');
  B.box([1.8, 3.6, -SZ - 0.2], [SX + 0.2, H1, -SZ + 0.2], 'steel'); B.box([SX - 0.2, 3.6, -SZ], [SX + 0.2, H1, -11], 'steel');
  Wl('z', 2, -SZ, -11, [[-16.4, -14.6, 0, 2.6]], 'brick');                    // W wall: door from the alley
  Wl('x', -11, 1.8, SX + 0.2, [[6, 8, 0, 2.6], [16, 18, 0, 2.6]], 'brick');   // S wall: courtyard + garage doors
  roof(1.8, -SZ - 0.2, SX + 0.2, -10.8, 'skylight', H1, H1 + 0.15);
  for (const x of [7, 12, 17]) B.visual([x - 0.08, H1 + 0.15, -SZ], [x + 0.08, H1 + 0.3, -11], 'steel');
  for (const [x0, x1] of [[4.2, 9.4], [11.2, 16.4], [18.2, 20.8]]) for (const z of [-17.6, -14.6]) {
    B.box([x0, 0, z], [x1, 0.9, z + 0.6], 'darkwood'); B.visual([x0 + 0.1, 0.9, z + 0.05], [x1 - 0.1, 1.25, z + 0.55], 'veg');
  }
  // --- lab wing (x −22..−10, z −11..11): two labs, a hallway to the west door, the long corridor
  Wl('z', -SX, -11, 11, [[-1.5, 1.5, 0, 2.8], [-7.6, -5.4, 1.0, 2.3], [5.4, 7.6, 1.0, 2.3]]);
  board('labWinN', 'z', -SX, -7.6, -5.4, 1.0, 2.3); board('labWinS', 'z', -SX, 5.4, 7.6, 1.0, 2.3);
  Wl('z', -13, -10.8, 10.8, [[-1.5, 1.5, 0, 3.0], [-8, -6.4, 0, 2.4], [6.4, 8, 0, 2.4]], 'drywall');
  Wl('x', -1.7, -SX, -13.2, [], 'drywall'); Wl('x', 1.7, -SX, -13.2, [], 'drywall');
  Wl('z', -10, -11, 11, [[-7, -5, 1.0, 2.3], [5, 7, 1.0, 2.3]]);              // corridor ↔ courtyard: boarded windows only
  board('corWinN', 'z', -10, -7, -5, 1.0, 2.3); board('corWinS', 'z', -10, 5, 7, 1.0, 2.3);
  roof(-SX - 0.2, -10.8, -9.8, 10.8);
  for (const zc of [-6, 6]) {                                                  // lab benches + shelves
    B.box([-20.4, 0, zc - 2.6], [-15.2, 1.0, zc - 1.6], 'steel'); B.box([-20.4, 0, zc + 1.6], [-15.2, 1.0, zc + 2.6], 'steel');
    B.visual([-20.2, 1.0, zc - 2.5], [-15.4, 1.05, zc - 1.7], 'white'); B.visual([-20.2, 1.0, zc + 1.7], [-15.4, 1.05, zc + 2.7], 'white');
  }
  B.box([-21.8, 0, -10.6], [-18.5, 2.2, -10.0], 'darkwood'); B.box([-21.8, 0, 10.0], [-18.5, 2.2, 10.6], 'darkwood');
  B.box([-15.4, 0, -10.6], [-13.4, 1.6, -9.6], 'tankWhite');                  // cold storage unit
  crate(-12.75, -3.2, 0.8, 1.0, 1.1, 'contB');                                 // a cart in the corridor (pass beside it)
  for (const z of [-8, 0, 8]) B.visual([-12.1, 3.75, z - 0.4], [-10.9, 3.85, z + 0.4], 'lampWarm');
  // --- east wing: garage (z −11..0) and workshop (z 0..11) with the radio room upstairs
  Wl('z', SX, -11, 0, [[-9, -3, 0, 3.4]]);                                    // roll-up door to the east yard
  Wl('z', 10, -11, 0.2, [[-6.5, -4, 0, 2.8]]);                                // garage ↔ courtyard
  Wl('x', 0, 10.2, SX - 0.2, [[12, 14, 0, 2.6]], 'drywall');                 // garage ↔ workshop
  roof(9.8, -10.8, SX + 0.2, -0.2);
  B.visual([SX - 0.05, 3.4, -9], [SX + 0.25, 3.9, -3], 'corrugated');         // rolled-up shutter
  K.truck(12, -7.2, 'metal', 'truckRed');
  B.box([20.4, 0, -10.6], [21.8, 2.0, -9.4], 'darkwood');
  xbarrel(21.2, -1.2); xbarrel(20.3, -1.0);
  // workshop (ground)
  Wl('z', 10, 0, 11, [[3, 5, 0, 2.6]]);                                       // courtyard door
  Wl('z', SX, 0, 11, [[7.5, 9.5, 0, 2.6]]);                                   // east door
  B.box([18.6, 0, 0.6], [21.6, 1.0, 1.6], 'darkwood'); B.box([10.6, 0, 0.6], [11.6, 1.0, 2.2], 'darkwood');
  // stairs up to the radio room: along the south wall, rising east
  stairs(12, 9.2, 1.6, '+x', 11, 0.39, 0.5, 0, 'concrete');
  // radio room floor (with the stair hole) + walls + roof (with a breakable skylight)
  B.box([9.8, H1, -0.2], [SX + 0.2, RT, 9.1], 'slab');
  B.box([17.5, H1, 9.1], [SX + 0.2, RT, 11.2], 'slab');
  B.box([9.8, H1, 9.1], [12, RT, 11.2], 'slab');
  B.box([12, RT, 8.95], [17.5, RT + 1.0, 9.1], 'steel');                       // railing along the hole
  B.box([11.88, RT, 9.1], [12, RT + 1.0, 10.8], 'steel');
  const RY = RT, RH = 8.0;
  Wl('z', 10, -0.2, 11.2, [[2, 4, 5.1, 6.3], [6.5, 8.5, 5.1, 6.3]], 'shellconc', RY, RH);   // open windows over the courtyard
  Wl('z', SX, -0.2, 11.2, [[4, 7, 5.1, 6.3]], 'shellconc', RY, RH);                        // open window over the east yard
  Wl('x', 0, 9.8, SX + 0.2, [[15, 17.5, 4.9, 6.2]], 'shellconc', RY, RH);                  // boarded window onto the garage roof
  board('radioN', 'x', 0, 15, 17.5, 4.9, 6.2);
  Wl('x', 11, 9.8, SX + 0.2, [], 'shellconc', RY, RH);
  B.box([9.8, RH, -0.2], [14.5, RH + 0.3, 11.2], 'roofsheet'); B.box([17.5, RH, -0.2], [SX + 0.2, RH + 0.3, 11.2], 'roofsheet');
  B.box([14.5, RH, -0.2], [17.5, RH + 0.3, 4], 'roofsheet'); B.box([14.5, RH, 7], [17.5, RH + 0.3, 11.2], 'roofsheet');
  { const mn = [14.5, RH, 4], mx = [17.5, RH + 0.3, 7]; brk.push({ id: 'skylight', kind: 'glass', min: mn, max: mx, hp: 1, boxes: [B.collider(mn, mx, 'solid', 'bglass')] }); }
  B.box([19.6, RT, 0.2], [21.8, RT + 1.0, 3.6], 'dark'); B.visual([19.7, RT + 1.0, 0.4], [21.6, RT + 1.6, 3.4], 'steel');   // radio desk
  B.visual([20.2, RT + 1.05, 1.0], [21.2, RT + 1.35, 1.6], 'lamp');
  sandbags(12.4, 6.6, 15.4, 7.2, 1.05); sandbags(18.4, 5.4, 19.0, 8.4, 1.05);     // cover facing the stair hole
  crate(10.4, 0.4, 1.2, 1.2, 1.4, 'contA', RT);
  for (const z of [3, 8]) B.visual([15.4, RH - 0.2, z - 0.3], [16.6, RH - 0.1, z + 0.3], 'lampWarm');
  B.visual([20.5, RH + 0.3, 9.5], [20.8, RH + 6.5, 9.8], 'steel');            // antenna mast
  for (const y of [10, 12, 13.8]) B.visual([19.9, RH + y - 8, 9.6], [21.4, RH + y - 7.9, 9.7], 'steel');
  // --- lobby (x −22..22, z 11..20)
  Wl('x', 11, -SX - 0.2, 10, [[-12.6, -10.4, 0, 2.6], [-3, 3, 0, 3.0]]);
  Wl('x', 11, 10, SX + 0.2);
  Wl('x', SZ, -SX - 0.2, SX + 0.2, [[-2.5, 2.5, 0, 3.0], [-16, -13, 1.0, 2.3], [13, 16, 1.0, 2.3]]);
  board('lobWinW', 'x', SZ, -16, -13, 1.0, 2.3); board('lobWinE', 'x', SZ, 13, 16, 1.0, 2.3);
  Wl('z', -SX, 11, SZ + 0.2, [[12.5, 14.2, 0, 2.6]]);                         // west side door (under the fire escape)
  Wl('z', SX, 11, SZ + 0.2, [[14.6, 16.4, 1.0, 2.3]]);
  board('lobWinX', 'z', SX, 14.6, 16.4, 1.0, 2.3);
  roof(-SX - 0.2, 10.8, SX + 0.2, SZ + 0.2);
  // lobby roof: parapet with a gap for the fire escape, the rooftop landing zone markings
  const PY = RT;
  B.box([-SX - 0.2, PY, SZ - 0.05], [SX + 0.2, PY + 0.6, SZ + 0.2], 'shellconc');
  B.box([-SX - 0.2, PY, 10.8], [9.8, PY + 0.6, 11.05], 'shellconc');
  B.box([-SX - 0.2, PY, 14.3], [-SX + 0.05, PY + 0.6, SZ], 'shellconc'); B.box([-SX - 0.2, PY, 11.05], [-SX + 0.05, PY + 0.6, 12.3], 'shellconc');
  B.box([SX - 0.05, PY, 11.05], [SX + 0.2, PY + 0.6, SZ], 'shellconc');
  B.visual([-3.6, RT, 15.4], [3.6, RT + 0.02, 15.6], 'paintWhite'); B.visual([-0.1, RT, 12.4], [0.1, RT + 0.02, 18.6], 'paintWhite');
  // reception, pillars, benches
  B.box([-3, 0, 14.5], [3, 1.1, 15.5], 'darkwood'); B.visual([-3.1, 1.1, 14.4], [3.1, 1.18, 15.6], 'white');
  for (const x of [-16, -8, 8, 16]) B.box([x - 0.3, 0, 15.2], [x + 0.3, H1, 15.8], 'shellconc');
  for (const [x0, x1] of [[-20.6, -17.6], [17.6, 20.6]]) B.box([x0, 0, 18.6], [x1, 0.5, 19.4], 'darkwood');
  B.obox([-11.5, 0.55, 18.3], [1.4, 0.55, 0.35], 0.35, 'darkwood');           // toppled bookcase
  crate(5.5, 12.2, 1.2, 1.2, 1.1);
  for (const x of [-11, 0, 11]) B.visual([x - 0.6, 3.75, 15.1], [x + 0.6, 3.85, 15.9], 'lampWarm');
  // fire escape: outside the lobby's west wall, up to the roof (bots + survivors use it)
  stairs(-24.2, 19.6, 1.6, '-z', 11, 0.39, 0.5, 0, 'steel');
  B.box([-24.2, H1, 12.3], [-SX - 0.2, RT, 14.1], 'steel');
  B.box([-24.32, RT, 12.3], [-24.2, RT + 1.0, 14.1], 'steel'); B.box([-24.2, RT, 12.18], [-SX - 0.2, RT + 1.0, 12.3], 'steel');
  for (const [x, z] of [[-24.1, 12.4], [-24.1, 14.0]]) B.visual([x - 0.08, 0, z - 0.08], [x + 0.08, H1, z + 0.08], 'steel');
  // --- courtyard (x −10..10, z −11..11)
  // dry fountain: square basin (crouch cover) with a statue
  const FB = 2.6, FT = 0.3;
  B.box([-FB, 0, -FB], [FB, 0.85, -FB + FT], 'stone'); B.box([-FB, 0, FB - FT], [FB, 0.85, FB], 'stone');
  B.box([-FB, 0, -FB + FT], [-FB + FT, 0.85, FB - FT], 'stone'); B.box([FB - FT, 0, -FB + FT], [FB, 0.85, FB - FT], 'stone');
  B.visual([-FB + FT, 0, -FB + FT], [FB - FT, 0.25, FB - FT], 'moss');
  B.box([-0.6, 0, -0.6], [0.6, 1.6, 0.6], 'stone'); B.box([-0.35, 1.6, -0.35], [0.35, 3.1, 0.35], 'tomb'); B.visual([-0.5, 3.1, -0.2], [0.5, 3.3, 0.2], 'tomb');
  K.car([4.2, 0, 5.2], [8.6, 0, 7.2], 'x', 'dark');                         // burnt-out car
  sandbags(-7.5, 7.6, -4.2, 8.2); sandbags(-7.5, 5.8, -6.9, 7.6);
  sandbags(4.6, -8.4, 7.8, -7.8); crate(-8.8, -9.6, 1.3, 1.3, 1.4);
  crate(8.4, 9.4, 1.2, 1.2, 1.1, 'pallet'); crate(-8.9, -3.5, 1.0, 1.4, 1.05, 'pallet');
  for (const [x, z] of [[-9.2, -10.2], [9.2, -10.2], [-9.2, 10.2], [9.2, 10.2]]) lamp(x, z, 3.8);
  K.tree([-5.5, 0, -5.5], 3.4);

  // ------------------------------------------------------------------ YARD (between station and fence)
  sandbags(-8, -26, -4, -25.4); sandbags(4, -26, 8, -25.4);                  // north gap nest
  sandbags(-27.6, -6, -27, -3); sandbags(-27.6, 3, -27, 6);                  // west gap nest
  sandbags(27, -6, 27.6, -3); sandbags(27, 3, 27.6, 6);                      // east gap nest
  sandbags(-8, 24.2, -5, 24.8); sandbags(5, 24.2, 8, 24.8);                  // gate nest
  for (const [x, z] of [[-25.5, -24], [25.5, -24], [-25.5, 24.2], [25.5, 24.2]]) lamp(x, z, 4.4);
  crate(-15, -24, 1.4, 1.4, 1.4); crate(-13.6, -23.8, 1.2, 1.2, 1.05); crate(14, -25, 2.8, 1.4, 1.4, 'contA');
  crate(-27, -15, 1.4, 2.8, 1.4, 'contB'); crate(-26.4, 15, 1.2, 1.2, 1.1); crate(25.6, 13, 1.4, 1.4, 1.4);
  crate(-16, 24.8, 2.8, 1.4, 1.4, 'contA'); crate(14, 24, 1.4, 1.4, 1.05);
  K.car([24.4, 0, -18.5], [26.4, 0, -14.1], 'z', 'carBlue');
  K.car([-26.6, 0, 7.6], [-24.6, 0, 12.0], 'z', 'carYellow');
  // pads that throw you onto the roofs (the infected's way around a held door)
  K.pad([-27.2, 0, 16.4], [-25.8, 0.12, 17.8], [5.2, 14.6, 0]);                // → lab wing / lobby roof (west)
  K.pad([25.8, 0, -8.6], [27.2, 0.12, -7.2], [-5.2, 14, 0]);                 // → garage roof (east)
  K.pad([15.6, RT, -7.4], [17.0, RT + 0.12, -6.0], [0, 15.2, 6.2]);         // garage roof → radio roof
  xbarrel(-28.8, -20.6); xbarrel(-28.1, -21.3); xbarrel(28.6, 19.4);
  // a couple of trees and rocks inside the fence (soft visual cover)
  for (const [x, z] of [[-27.5, -10], [27.8, 10.8], [-18, 26], [19, -26.5]]) pine(x, z, rr(6, 8));
  rock(-24.2, 24.8, 1.1); rock(26.8, -12.5, 0.9); rock(-12, -26.4, 0.8);

  // ------------------------------------------------------------------ NORTH: watchtower + ranger camp + helipad
  const TX = 0, TZ = -35.5, TY = 7.0;
  for (const [dx, dz] of [[-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7], [1.7, 1.7]]) B.box([TX + dx - 0.18, 0, TZ + dz - 0.18], [TX + dx + 0.18, TY + 3.0, TZ + dz + 0.18], 'darkwood');
  for (const y of [2.4, 4.8]) { B.visual([TX - 1.7, y, TZ - 1.72], [TX + 1.7, y + 0.15, TZ - 1.62], 'darkwood'); B.visual([TX - 1.72, y, TZ - 1.7], [TX - 1.62, y + 0.15, TZ + 1.7], 'darkwood'); B.visual([TX + 1.62, y, TZ - 1.7], [TX + 1.72, y + 0.15, TZ + 1.7], 'darkwood'); }
  B.box([TX - 2.1, TY - 0.2, TZ - 2.1], [TX + 2.1, TY, TZ + 2.1], 'darkwood');
  B.box([TX - 2.1, TY, TZ - 2.1], [TX + 2.1, TY + 1.1, TZ - 1.95], 'darkwood');
  B.box([TX - 2.1, TY, TZ - 1.95], [TX - 1.95, TY + 1.1, TZ + 2.1], 'darkwood'); B.box([TX + 1.95, TY, TZ - 1.95], [TX + 2.1, TY + 1.1, TZ + 2.1], 'darkwood');
  B.box([TX - 2.1, TY, TZ + 1.95], [TX - 0.55, TY + 1.1, TZ + 2.1], 'darkwood'); B.box([TX + 0.55, TY, TZ + 1.95], [TX + 2.1, TY + 1.1, TZ + 2.1], 'darkwood');
  B.box([TX - 2.5, TY + 2.9, TZ - 2.5], [TX + 2.5, TY + 3.15, TZ + 2.5], 'roofsheet');
  B.ladder([TX - 0.45, 0, TZ + 2.1], [TX + 0.45, TY + 0.4, TZ + 2.55], [0, -1]);
  for (let y = 0.4; y < TY; y += 0.42) B.visual([TX - 0.45, y, TZ + 2.3], [TX + 0.45, y + 0.06, TZ + 2.38], 'darkwood');
  B.visual([TX - 0.5, 0, TZ + 2.28], [TX - 0.42, TY + 0.9, TZ + 2.4], 'darkwood'); B.visual([TX + 0.42, 0, TZ + 2.28], [TX + 0.5, TY + 0.9, TZ + 2.4], 'darkwood');
  B.visual([TX - 0.3, TY + 1.1, TZ - 1.9], [TX + 0.3, TY + 1.5, TZ - 1.6], 'lampWarm');
  // ranger camp: tent, fire pit, logs, supply crates (a generator part can spawn here)
  B.obox([-7.5, 0.9, -37.5], [1.8, 0.9, 1.3], 0.2, 'canvasBlue');
  B.visual([-7.6, 1.8, -38.9], [-7.4, 1.85, -36.1], 'dark');
  B.box([-4.5, 0, -33.8], [-3.5, 0.3, -32.8], 'stone'); B.visual([-4.3, 0.3, -33.6], [-3.7, 0.4, -33.0], 'orange');
  log(-2.2, -32.6, 2.4, 0.4); log(-5.8, -31.6, 2.2, -0.3);
  crate(-9.6, -34, 1.2, 1.2, 1.05); crate(-9.4, -32.6, 1.0, 1.0, 0.8);
  ko(-12, -41, 4, -30);
  // helipad clearing (an extraction landing zone)
  B.visual([17.5, 0, -39.5], [26.5, 0.04, -30.5], 'concrete');
  B.visual([20.6, 0.04, -37.2], [21.3, 0.05, -32.8], 'paintWhite'); B.visual([22.7, 0.04, -37.2], [23.4, 0.05, -32.8], 'paintWhite'); B.visual([21.3, 0.04, -35.35], [22.7, 0.05, -34.65], 'paintWhite');
  for (const [x, z] of [[17.6, -39.4], [26.4, -39.4], [17.6, -30.6], [26.4, -30.6]]) B.visual([x - 0.15, 0, z - 0.15], [x + 0.15, 0.3, z + 0.15], 'lampWarm');
  B.box([27.5, 0, -32], [29.5, 2.2, -30], 'darkwood');                       // fuel shed
  ko(16, -41, 30, -29);

  // ------------------------------------------------------------------ WEST: chapel + graveyard
  const CX0 = -46, CX1 = -36, CZ0 = -5, CZ1 = 5, CH = 5.6;
  wall('z', CX1 - 0.3, CX1 + 0.3, CZ0, CZ1, 0, CH, [[-1.3, 1.3, 0, 3.0]], 'stone', null);          // east front with the door
  wall('z', CX0 - 0.3, CX0 + 0.3, CZ0, CZ1, 0, CH, [[0.2, 1.8, 0, 2.4]], 'stone', null);            // west wall: door to the bell tower
  wall('x', CZ0 - 0.3, CZ0 + 0.3, CX0 - 0.3, CX1 + 0.3, 0, CH, [[-43.5, -41.8, 1.3, 3.1], [-40.2, -38.5, 1.3, 3.1]], 'stone', 'tomb');
  wall('x', CZ1 - 0.3, CZ1 + 0.3, CX0 - 0.3, CX1 + 0.3, 0, CH, [[-43.5, -41.8, 1.3, 3.1], [-40.2, -38.5, 1.3, 3.1]], 'stone', 'tomb');
  board('chN1', 'x', CZ0, -43.5, -41.8, 1.3, 3.1); board('chN2', 'x', CZ0, -40.2, -38.5, 1.3, 3.1);
  board('chS1', 'x', CZ1, -43.5, -41.8, 1.3, 3.1); board('chS2', 'x', CZ1, -40.2, -38.5, 1.3, 3.1);
  B.visual([CX0, 0.01, CZ0], [CX1, 0.04, CZ1], 'darkwood');
  // pitched roof (stepped), visual on top of a solid lid
  B.box([CX0 - 0.4, CH, CZ0 - 0.6], [CX1 + 0.4, CH + 0.3, CZ1 + 0.6], 'farRoof');
  for (let i = 1; i <= 4; i++) B.visual([CX0 - 0.4, CH + 0.3 * i, CZ0 - 0.6 + i * 1.3], [CX1 + 0.4, CH + 0.3 * (i + 1), CZ1 + 0.6 - i * 1.3], 'farRoof');
  for (const z of [-3.6, -1.8, 1.8, 3.6]) B.box([-44, 0, z - 0.35], [-38.4, 0.9, z + 0.35], 'darkwood');        // pews
  B.box([-45.6, 0, -2.0], [-44.6, 1.1, -0.6], 'stone'); B.visual([-45.6, 1.1, -2.1], [-44.6, 1.16, -0.5], 'cloth'); // altar
  B.visual([-45.65, 2.2, -1.45], [-45.55, 3.8, -1.15], 'tomb'); B.visual([-45.65, 3.1, -1.9], [-45.55, 3.3, -0.7], 'tomb');
  for (const z of [-4.2, 4.2]) B.visual([-45.2, 2.8, z - 0.2], [-44.8, 3.1, z + 0.2], 'lampWarm');
  // bell tower (west), ladder inside up to the belfry
  const BT0 = -50.5, BT1 = -46.3;
  wall('z', BT0 - 0.3, BT0, -2.1, 2.1, 0, 11, [[-1.5, 1.5, 7.6, 10]], 'stone', null);
  wall('x', -2.4, -2.1, BT0 - 0.3, BT1, 0, 11, [[BT0 + 0.6, BT1 - 0.6, 7.6, 10]], 'stone', null);
  wall('x', 2.1, 2.4, BT0 - 0.3, BT1, 0, 11, [[BT0 + 0.6, BT1 - 0.6, 7.6, 10]], 'stone', null);
  wall('z', BT1, BT1 + 0.3, -2.4, 2.4, CH, 11, [[-1.5, 1.5, 7.6, 10]], 'stone', null);
  B.box([BT0, 7.0, -2.1], [-47.4, 7.3, 2.1], 'darkwood');                              // belfry floor, with a hole for the ladder
  B.box([-47.4, 7.0, -2.1], [BT1, 7.3, -0.8], 'darkwood'); B.box([-47.4, 7.0, 0.8], [BT1, 7.3, 2.1], 'darkwood');
  B.box([BT0 - 0.3, 11, -2.4], [BT1 + 0.3, 11.3, 2.4], 'farRoof');
  B.visual([BT0 + 0.2, 11.3, -1.9], [BT1 - 0.2, 13.5, 1.9], 'farRoof'); B.visual([BT0 + 1.2, 13.5, -0.4], [BT1 - 1.2, 15.2, 0.4], 'tomb');
  B.visual([-48.9, 8.9, -0.55], [-47.8, 9.9, 0.55], 'rust');                         // the bell
  B.ladder([BT1 - 0.75, 0, -0.6], [BT1 - 0.3, 7.7, 0.6], [1, 0]);
  for (let y = 0.4; y < 7.3; y += 0.42) B.visual([BT1 - 0.55, y, -0.55], [BT1 - 0.45, y + 0.06, 0.55], 'darkwood');
  ko(-52, -7, -33, 7);
  // graveyard: rows of headstones, a mausoleum, a low iron fence, dead trees
  for (const zs of [-1, 1]) {
    for (let row = 0; row < 3; row++) for (const x of [-49.2, -47.4, -42.4, -40.6]) {
      const z = zs * (9 + row * 2.2);
      if (rnd() < 0.12) continue;
      const lean = (rnd() - 0.5) * 0.3;
      if (Math.abs(lean) > 0.08) B.obox([x, 0.5, z], [0.38, 0.5, 0.12], lean, 'tomb'); else B.box([x - 0.38, 0, z - 0.12], [x + 0.38, rr(0.8, 1.15), z + 0.12], 'tomb');
    }
    B.visual([-50, 0, zs * 7.4 - 0.04], [-46.4, 0.9, zs * 7.4 + 0.04], 'dark'); B.visual([-43.6, 0, zs * 7.4 - 0.04], [-39.6, 0.9, zs * 7.4 + 0.04], 'dark');
  }
  B.box([-37.5, 0, -17], [-33.5, 2.9, -13.5], 'stone'); B.visual([-37.8, 2.9, -17.3], [-33.2, 3.2, -13.2], 'tomb');
  for (const [x, z] of [[-48.5, 16.5], [-35, 17.5], [-49, -17]]) { B.box([x - 0.2, 0, z - 0.2], [x + 0.2, 4.2, z + 0.2], 'trunk'); B.visual([x - 1.2, 3.2, z - 0.1], [x + 0.2, 3.35, z + 0.1], 'trunk'); B.visual([x, 3.6, z - 0.9], [x + 0.1, 3.75, z + 0.2], 'trunk'); }
  K.car([-37.5, 0, 18.5], [-33.1, 0, 20.5], 'x', 'truckRed');               // hearse-coloured pickup
  ko(-52, -19, -33, 19);

  // ------------------------------------------------------------------ EAST: fuel depot
  for (const [x0, x1] of [[38, 41.6], [44.2, 47.8]]) {
    B.collider([x0, 0.35, -10], [x1, 3.7, -3.2], undefined, 'tankWhite');
    tanks.push([(x0 + x1) / 2, 2.05, -6.6, (x1 - x0) / 2 + 0.05, 6.9]);
    for (const z of [-9.4, -3.8]) B.visual([x0 - 0.1, 0, z - 0.2], [x1 + 0.1, 1.1, z + 0.2], 'darkwood');
    B.visual([x0 + 0.6, 3.7, -7.2], [x1 - 0.6, 3.75, -6.0], 'hazard');
  }
  B.box([38.5, 0, 1.0], [47.5, 0.25, 2.4], 'concrete');                      // pump island
  for (const x of [40, 43, 46]) { B.box([x - 0.3, 0.25, 1.4], [x + 0.3, 1.9, 2.0], 'rustred'); B.visual([x - 0.25, 1.4, 1.38], [x + 0.25, 1.75, 1.4], 'lamp'); }
  B.visual([38, 4.2, 0], [48, 4.45, 3.4], 'roofsheet');
  for (const x of [38.3, 47.7]) B.box([x - 0.15, 0.3, 1.55], [x + 0.15, 4.2, 1.85], 'steel');
  // office shack: door on the west, boarded window north (a generator part can spawn inside)
  const OX0 = 43, OX1 = 49.4, OZ0 = 5, OZ1 = 10.4, OH = 3.2;
  wall('z', OX0 - 0.15, OX0 + 0.15, OZ0, OZ1, 0, OH, [[6.6, 8.6, 0, 2.4]], 'tarwood', null);
  wall('z', OX1 - 0.15, OX1 + 0.15, OZ0, OZ1, 0, OH, [], 'tarwood', null);
  wall('x', OZ0 - 0.15, OZ0 + 0.15, OX0 - 0.15, OX1 + 0.15, 0, OH, [[45, 47, 1.1, 2.3]], 'tarwood', 'trim');
  wall('x', OZ1 - 0.15, OZ1 + 0.15, OX0 - 0.15, OX1 + 0.15, 0, OH, [], 'tarwood', null);
  board('depotWin', 'x', OZ0, 45, 47, 1.1, 2.3);
  B.box([OX0 - 0.4, OH, OZ0 - 0.4], [OX1 + 0.4, OH + 0.25, OZ1 + 0.4], 'roofsheet');
  B.box([47.6, 0, 8.6], [49.1, 1.0, 10.1], 'darkwood'); B.box([43.3, 0, 5.3], [44.3, 1.8, 6.3], 'steel');
  K.atruck(36.2, 9.5, Math.PI / 2, 'rustred', 'hazard', 'tankWhite');
  for (const [x, z] of [[36.4, 3.6], [37.2, 4.1], [36.5, 4.7], [50.6, 0.6], [51.0, -0.2], [34.8, -8.6], [35.3, -9.3], [49.5, -11.2]]) xbarrel(x, z);
  crate(48.5, -12.6, 2.8, 1.4, 1.4, 'contB'); crate(34.5, -1, 1.2, 1.2, 1.1);
  lamp(35.5, -2.6, 4.6); lamp(50.5, 3.2, 4.6);
  ko(33, -14, 52, 14);

  // ------------------------------------------------------------------ SOUTH: main gate, gatehouse, road, old field
  wall('z', 5.5 - 0.15, 5.5 + 0.15, 29.6, 32.6, 0, 2.8, [[30.5, 31.8, 0, 2.3]], 'whitewash', null);
  wall('z', 8.7 - 0.15, 8.7 + 0.15, 29.6, 32.6, 0, 2.8, [[30.2, 32, 1.1, 2.2]], 'whitewash', 'trim');
  wall('x', 29.6 - 0.15, 29.6 + 0.15, 5.35, 8.85, 0, 2.8, [[6.2, 8.0, 1.1, 2.2]], 'whitewash', 'trim');
  wall('x', 32.6 - 0.15, 32.6 + 0.15, 5.35, 8.85, 0, 2.8, [], 'whitewash', null);
  B.box([5.1, 2.8, 29.2], [9.1, 3.05, 33], 'roofsheet');
  B.box([7.6, 0, 31.6], [8.5, 1.0, 32.4], 'darkwood');
  B.visual([4.4, 1.0, 30.9], [4.6, 1.25, 31.1], 'stripeA'); B.visual([-4, 1.0, 30.95], [4.4, 1.12, 31.05], 'stripeA');   // boom barrier (raised arm lies across... open)
  // a wrecked bus on the road east: big hard cover with a door you can duck through
  B.obox([22, 1.6, 36.2], [5.5, 1.3, 1.25], 0.06, 'carYellow');
  B.obox([22, 2.95, 36.2], [5.5, 0.1, 1.25], 0.06, 'dark', false);
  B.obox([12, 0.6, 35.2], [0.8, 0.6, 1.4], 0.4, 'dark');                     // jersey barriers
  B.obox([31, 0.55, 34.4], [1.2, 0.55, 0.3], -0.2, 'concrete');
  lamp(-5.2, 33, 4.6); lamp(10, 39.6, 4.6); lamp(30, 39.6, 4.6);
  ko(-6, FZ, 10, MZ); ko(4, 32, MX, 40);
  // old field (SW): hay bales, a tractor, a scarecrow, a fence line
  for (const [x, z] of [[-40, 25], [-37.6, 25.3], [-38.8, 26.6], [-33, 32], [-47.5, 30]]) B.box([x - 0.7, 0, z - 0.6], [x + 0.7, 1.15, z + 0.6], 'sandbox');
  B.box([-30.5, 0.3, 34.5], [-27, 1.8, 36.2], 'carBlue'); B.box([-30.8, 0, 34.2], [-29.6, 1.4, 34.6], 'dark'); B.box([-30.8, 0, 36.1], [-29.6, 1.4, 36.5], 'dark');
  B.visual([-28.4, 1.8, 34.7], [-27.2, 2.9, 36.0], 'glass');
  B.box([-35.1, 0, 29.9], [-34.9, 2.4, 30.1], 'darkwood'); B.visual([-35.8, 1.8, 29.95], [-34.2, 1.95, 30.05], 'darkwood'); B.visual([-35.25, 2.2, 29.85], [-34.75, 2.7, 30.15], 'sandbox');
  for (let x = -49; x < -30; x += 2.5) B.visual([x - 0.06, 0, 21.4], [x + 0.06, 1.1, 21.6], 'darkwood');
  B.visual([-49, 0.8, 21.45], [-30, 0.9, 21.55], 'darkwood');
  ko(-46, 23, -26, 37);

  // ------------------------------------------------------------------ infected spawn clearings (corners)
  const corner = (sx, sz) => ko(sx > 0 ? 38 : -51, sz > 0 ? 29 : -41, sx > 0 ? 51 : -38, sz > 0 ? 41 : -29);
  corner(-1, -1); corner(1, -1); corner(-1, 1); corner(1, 1);
  // each clearing: a fallen log and a rock to break line of sight to the spawn
  log(-40, -31, 4, 0.7); rock(-46.5, -29.5, 1.0);
  log(40, -31, 4, -0.7); rock(46.5, -29.5, 1.0);
  log(-40, 31, 4, -0.7); rock(-38, 38, 0.9);
  rock(39.5, 30.5, 1.0); rock(46, 30, 0.8);

  // ------------------------------------------------------------------ nav nodes (bot routes) — defined here so the scatter keeps clear of them
  const G = 0, R4 = RT;
  const NODES = {
      // courtyard
      c_nw: [-6.6, G, -8.2], c_ne: [7, G, -9.4], c_sw: [-8.6, G, 9.2], c_se: [6.8, G, 9.2], c_n: [0, G, -7.5], c_s: [0, G, 6.8],
      c_w: [-7.6, G, -1], c_e: [7.6, G, 1.5], c_wm: [-4.4, G, 4.2], c_em: [4.4, G, -4.2],
      // alley + north yard
      al_s: [0, G, -12.5], al_m: [0.8, G, -15.2], al_n: [0.9, G, -19.4], ny_c: [0, G, -23.8], ny_w1: [-10, G, -23], ny_w2: [-19, G, -24], ny_nw: [-26.5, G, -24.6],
      ny_e1: [10, G, -23], ny_e2: [19, G, -24], ny_ne: [26.5, G, -24.6], ng_in: [0, G, -26.5], ng_out: [0, G, -30],
      // generator room
      g_d1o: [-6, G, -9.7], g_d1i: [-6, G, -12.4], g_ne: [-5.5, G, -16.2], g_n: [-8, G, -19.2], g_nw: [-16.1, G, -18.8], g_w: [-17, G, -13.8], g_s: [-12, G, -12.6],
      g_d2i: [-11.5, G, -12.4], g_bo: [-16.1, G, -21.4],
      // corridor + labs + west door
      cr_n: [-11.5, G, -9.6], cr_1: [-11.5, G, -7.2], cr_m: [-11.5, G, 0], cr_2: [-11.5, G, 7.2], cr_s: [-11.5, G, 9.6],
      lbN_d: [-14.4, G, -7.2], lbN: [-17.8, G, -6], lbN2: [-21.2, G, -6], lbS_d: [-14.4, G, 7.2], lbS: [-17.8, G, 6], lbS2: [-21.2, G, 6],
      hw_e: [-14.4, G, 0], hw_w: [-20.6, G, 0], wd_o: [-23.6, G, 0],
      // west yard
      wy_n: [-24, G, -17], wy_n2: [-24.2, G, -9], wy_g: [-28.6, G, 0], wy_s: [-28.6, G, 8], wy_s2: [-28.6, G, 14.2], wy_sw: [-26.5, G, 24.6], wg_out: [-32, G, 0],
      // lobby
      lb_ci: [0, G, 12.6], lb_w: [-5, G, 13], lb_e: [4.4, G, 13.4], lb_s: [0, G, 17.8], lb_sw: [-6, G, 17.6], lb_se: [6, G, 17.6],
      lb_ww: [-12, G, 13], lb_w2: [-19.5, G, 15.8], lb_wd: [-20.6, G, 13.4], lb_wdo: [-23.4, G, 13.4], lb_ee: [12, G, 13.2], lb_e2: [19.5, G, 15.8], lb_cor: [-11.5, G, 12.6],
      fd_i: [0, G, 18.9], fd_o: [0, G, 21.6],
      // south yard + gate + road
      sy_w: [-10, G, 23.8], sy_w2: [-19, G, 22.6], sy_e: [10, G, 23.6], sy_e2: [19, G, 22.4], sy_se: [26.5, G, 24.6],
      sg_in: [0, G, 26.4], sg_out: [0, G, 30], rd_1: [0, G, 36], rd_e1: [10, G, 37.5], rd_e2: [18, G, 39.2], rd_e3: [29, G, 39.3], rd_e4: [40, G, 36.2],
      gh_o: [4.4, G, 31.1], gh_i: [6.9, G, 31], sw_f1: [-10, G, 31.2], sw_f: [-20, G, 32], sw_m: [-27, G, 31], sw_f2: [-34, G, 23], sw_sp: [-43, G, 35.5], se_sp: [44, G, 36.5],
      fe_b: [-23.4, G, 20.9], fe_t: [-23.2, R4, 13.2], rf_w: [-19.5, R4, 13.2], rf_w2: [-12, R4, 15.6], rf_lz: [0, R4, 15.6], rf_e2: [12, R4, 15.6], rf_e: [19.5, R4, 15.6],
      // greenhouse
      gr_cdi: [7, G, -12.4], gr_1: [3.6, G, -12.6], gr_2: [10.4, G, -12.6], gr_3: [17, G, -12.4], gr_4: [20.6, G, -13], gr_5: [3.6, G, -16.1], gr_6: [10.4, G, -16.1],
      gr_7: [17.2, G, -16.1], gr_8: [10.4, G, -19], gr_9: [3.6, G, -19], gr_10: [17.2, G, -19], gr_adi: [3.3, G, -15.5], gr_gd: [17, G, -9.9],
      // garage + workshop + radio room
      ga_do: [8.4, G, -5.2], ga_di: [11.2, G, -5.2], ga_n: [11.2, G, -9.6], ga_nw: [17, G, -8.3], ga_e: [20.6, G, -6], ga_ro: [23.6, G, -6], ga_s: [16, G, -2.6], ga_sw: [11.2, G, -2],
      ws_do: [8.4, G, 4], ws_di: [11.4, G, 4], ws_c: [15.5, G, 4.5], ws_n: [13, G, 1.4], ws_e: [20.2, G, 6], ws_edi: [20.6, G, 8.5], ws_edo: [23.6, G, 8.5], ws_sb: [11, G, 10],
      st_t: [18.5, R4, 10], rr_1: [19.5, R4, 7.6], rr_2: [14, R4, 4.6], rr_3: [11.4, R4, 2.2], rr_4: [17.5, R4, 1.6], rr_5: [11.4, R4, 8],
      // east yard + depot
      ey_n: [28.2, G, -20], ey_n2: [28.3, G, -11.5], ey_g: [28.6, G, 0], ey_s: [28.6, G, 8.2], ey_s2: [26.2, G, 17], eg_out: [32, G, 0],
      dp_1: [36, G, -3.2], dp_2: [42.9, G, -6.6], dp_3: [50, G, -6.6], dp_4: [42.9, G, -1.2], dp_5: [36.2, G, -13], dp_6: [42.9, G, -13], dp_7: [41.6, G, 3.6], dp_8: [50.3, G, 2.5], dp_ne: [49.6, G, -1.8],
      dp_oo: [41.6, G, 7.6], dp_oi: [45.6, G, 7.6], dp_9: [40, G, 12], ne_sp: [44, G, -36], ne_2: [44, G, -24], ne_3: [36, G, -20],
      // west: chapel + graveyard
      ch_o: [-34.4, G, 0], ch_i: [-37.6, G, 0], ch_m: [-41.4, G, 0], ch_a: [-44.2, G, 0.3], ch_ne: [-34.4, G, -6.4], ch_se: [-34.4, G, 6.4], ch_n: [-38.2, G, -9.8], ch_s: [-38.2, G, 9.8], ch_nw: [-45, G, -6.4], ch_sw: [-45, G, 6.4],
      gv_n: [-45, G, -16.5], gv_s: [-45, G, 16.5], gv_e: [-39.4, G, -18], gv_se: [-39.4, G, 18], nw_sp: [-44, G, -36], nw_2: [-44, G, -24], nw_3: [-36, G, -21], sw_2: [-44, G, 24],
      // north: tower, camp, helipad
      nt_b: [0, G, -32.4], nt_w: [-4.6, G, -36.5], camp: [-7.5, G, -34.6], nt_e: [5, G, -36], hp_c: [22, G, -35], hp_w: [14, G, -34.6], n_w2: [-20, G, -35], n_e2: [32, G, -36],
  };
  const nodeList = Object.values(NODES).filter(p => p[1] < 1);
  const clearOfNav = (x, z, r) => !nodeList.some(p => Math.hypot(p[0] - x, p[2] - z) < r);

  // ------------------------------------------------------------------ the woods: pines, rocks, logs, bushes, grass
  for (let i = 0; i < 70; i++) { const x = rr(-MX + 1, MX - 1), z = rr(-MZ + 1, MZ - 1); if (free(x, z, 0.5) || (Math.abs(x) > FX + 1 || Math.abs(z) > FZ + 1)) if (!(Math.abs(x) < 6 && z > FZ)) bushes.push([x, z, rr(0.5, 1.0), rnd()]); }
  for (let i = 0; i < 1500; i++) {
    const x = rr(-MX + 0.5, MX - 0.5), z = rr(-MZ + 0.5, MZ - 0.5);
    if (Math.abs(x) < SX + 0.5 && Math.abs(z) < SZ + 0.5) continue;               // not inside the station
    if (Math.abs(x) < 4.5 && z > FZ - 0.5) continue;                              // not on the road
    if (x > 3 && z > 32.5 && z < 39.5) continue;
    tufts.push([x, z, rr(0.25, 0.55), rnd()]);
  }
  // a ring of tall pines just outside the play area (visual backdrop)
  for (let i = 0; i < 90; i++) {
    const a = i / 90 * Math.PI * 2 + rr(-0.03, 0.03), rx = MX + rr(3, 16), rz = MZ + rr(3, 16);
    pines.push([Math.cos(a) * rx, Math.sin(a) * rz, rr(10, 15), rnd(), true]);
  }

  const afkSpawns = K.afkBox(60);
  const { group, padRings } = K.finalize(scene, { leaf: '#2f5a3a', hill: '#4a5d47', sunOff: [46, 26, 18], lampK: 1, tuft: '#6f7f45', tuftDensity: 0.7 });

  // ------------------------------------------------------------------ spawns + objectives
  const survivors = [[-6, 0, -6.5], [6, 0, -6.5], [-6, 0, 4], [3, 0, 3.8], [-4.5, 0, -1], [5, 0, -1.5], [0, 0, -8.5], [0, 0, 8.5],
    [-14, 0, 13.5], [12, 0, 17.5], [-5, 0, 13], [6, 0, 18.5]];
  const zones = {
    NW: [[-46, 0, -37], [-42, 0, -38], [-47, 0, -33], [-43, 0, -34], [-40, 0, -37.5], [-48.5, 0, -36]],
    NE: [[46, 0, -37], [42, 0, -38], [47, 0, -33], [43, 0, -34], [40, 0, -37.5], [48.5, 0, -36]],
    SW: [[-46, 0, 37], [-42, 0, 38.5], [-47, 0, 33], [-43, 0, 34], [-40.5, 0, 36], [-48.5, 0, 39]],
    SE: [[46, 0, 37.5], [42, 0, 38.5], [48, 0, 34], [44, 0, 34.5], [40.5, 0, 37.5], [49, 0, 40]],
  };
  const infectedAll = Object.values(zones).flat();
  const teamSpawns = { A: survivors, B: infectedAll };
  const spawns = [...survivors, ...infectedAll];
  const infection = {
    survivors, zones,
    generator: { pos: [-12, 0, -15.8], zone: { min: [-21.8, -0.5, -19.8], max: [-2.2, 3.9, -11.2] }, name: 'GENERATOR ROOM' },
    parts: [
      { id: 'CHAPEL', name: 'CHAPEL ALTAR', pos: [-44.2, 0, 0.3] },
      { id: 'DEPOT', name: 'DEPOT OFFICE', pos: [46.2, 0, 7.6] },
      { id: 'GATE', name: 'GATEHOUSE', pos: [6.9, 0, 30.9] },
      { id: 'CAMP', name: 'RANGER CAMP', pos: [-7.5, 0, -34.6] },
    ],
    lz: [
      { id: 'ROOF', name: 'STATION ROOF', pos: [0, RT, 15.6], r: 4.6 },
      { id: 'ROAD', name: 'GATE ROAD', pos: [0, 0, 36.2], r: 5 },
      { id: 'PAD', name: 'NORTH HELIPAD', pos: [22, 0, -35], r: 5 },
    ],
    // where survivor bots dig in, outer → inner
    holds: [
      { id: 'tower', p: [0, 0, -32.5], ring: 'outer' }, { id: 'chapel', p: [-40, 0, 0], ring: 'outer' }, { id: 'depot', p: [42.8, 0, -1], ring: 'outer' },
      { id: 'ngap', p: [0, 0, -25], ring: 'fence' }, { id: 'wgap', p: [-26, 0, 0], ring: 'fence' }, { id: 'egap', p: [26, 0, 0], ring: 'fence' }, { id: 'sgate', p: [0, 0, 24.5], ring: 'fence' },
      { id: 'gen', p: [-8, 0, -15], ring: 'core' }, { id: 'labs', p: [-11.5, 0, 0], ring: 'core' }, { id: 'lobby', p: [0, 0, 17.5], ring: 'core' },
      { id: 'radio', p: [14, RT, 4], ring: 'last' },
    ],
  };

  // ------------------------------------------------------------------ nav
  const nav = buildNav(world, {
    half: {},
    centre: NODES,
    links: [['fe_b', 'fe_t'], ['ws_sb', 'st_t'], ['fe_t', 'rf_w'], ['g_nw', 'g_bo']],
    noAuto: ['fe_t', 'st_t', 'g_bo'],
    maxLink: 15,
  });
  // the radio-room stair top still needs its neighbours on the upper floor, the fire escape top its roof
  const ix = nav.index, ln = (a, b) => { if (ix[a] == null || ix[b] == null) return; nav.nodes[ix[a]].links.push(ix[b]); nav.nodes[ix[b]].links.push(ix[a]); };
  ln('st_t', 'rr_1'); ln('st_t', 'rr_2');
  // the boarded back door only counts once it's broken: drop the link (bots go round)
  const gb = ix.g_bo, gn = ix.g_nw;
  nav.nodes[gb].links = nav.nodes[gb].links.filter(j => j !== gn); nav.nodes[gn].links = nav.nodes[gn].links.filter(j => j !== gb);
  ln('g_bo', 'ny_w2');

  // ------------------------------------------------------------------ the woods (placed after the nav so no tree blocks a bot route)
  const segs = [];
  nav.nodes.forEach((n, i) => { for (const j of n.links) if (j > i && n.p[1] < 1 && nav.nodes[j].p[1] < 1) segs.push([n.p, nav.nodes[j].p]); });
  const segDist = (x, z, a, c) => {
    const dx = c[0] - a[0], dz = c[2] - a[2], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / L2));
    return Math.hypot(a[0] + dx * t - x, a[2] + dz * t - z);
  };
  const clearOfRoutes = (x, z, r) => clearOfNav(x, z, r + 0.6) && !segs.some(([a, c]) => segDist(x, z, a, c) < r);
  const trunkGeo = [], rockAdds = [];
  let placed = 0;
  for (let tries = 0; tries < 3000 && placed < 130; tries++) {
    const x = rr(-MX + 2, MX - 2), z = rr(-MZ + 2, MZ - 2);
    if (!free(x, z, 2.2) || !clearOfRoutes(x, z, 1.7)) continue;
    if (pines.some(p => Math.hypot(p[0] - x, p[1] - z) < 4.2)) continue;
    world.add([x - 0.28, 0, z - 0.28], [x + 0.28, 2.2, z + 0.28]).mat = 'trunk';
    trunkGeo.push([x, z]);
    pines.push([x, z, rr(7, 11), rnd()]); placed++;
  }
  for (let tries = 0, n = 0; tries < 900 && n < 36; tries++) {
    const x = rr(-MX + 2, MX - 2), z = rr(-MZ + 2, MZ - 2), sz = rr(0.5, 1.3);
    if (!free(x, z, 1.5) || !clearOfRoutes(x, z, sz + 1.1) || pines.some(p => Math.hypot(p[0] - x, p[1] - z) < 2.2)) continue;
    rocks.push([x, z, sz, rnd() * Math.PI]); world.add([x - sz * 0.7, -0.2, z - sz * 0.6], [x + sz * 0.7, sz * 0.62, z + sz * 0.6]).mat = 'stone'; n++;
    if (rnd() < 0.5) rocks.push([x + rr(-1.2, 1.2), z + rr(-1.2, 1.2), rr(0.25, 0.5), rnd() * Math.PI]);
  }
  const logs = [];
  for (let tries = 0, n = 0; tries < 500 && n < 10; tries++) {
    const x = rr(-MX + 4, MX - 4), z = rr(-MZ + 4, MZ - 4), len = rr(3, 5), yaw = rnd() * Math.PI;
    if (!free(x, z, 3) || !clearOfRoutes(x, z, len / 2 + 1.2) || pines.some(p => Math.hypot(p[0] - x, p[1] - z) < 3)) continue;
    for (const [x0, x1, z0, z1] of rasterRect([x, 0, z], len / 2, 0.36, yaw)) world.add([x0, 0, z0], [x1, 0.72, z1], 'angled').mat = 'trunk';
    logs.push([x, z, len, yaw]); n++;
  }
  world.build();

  // ------------------------------------------------------------------ non-box scenery meshes (visual only, own RNG)
  const vr = mulberry(4711);
  const put = (list, mat, cast = true) => { if (!list.length) return; const m = new THREE.Mesh(mergeSimple(list), mat); for (const g of list) g.dispose(); m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m); };
  const tint = (g, hex, k = 1) => { const c = new THREE.Color(hex).multiplyScalar(k); return paint(g, () => c); };
  const near = [], farP = [], bark = [];
  for (const [x, z, h, r, far] of pines) {
    const base = r < 0.33 ? '#35603c' : r < 0.66 ? '#2f5538' : '#44703f';
    for (const g of pineGeo(h, h * 0.27, vr, base)) { g.rotateY(r * 6); g.translate(x, 0, z); (far ? farP : near).push(g); }
    if (far) { const t = new THREE.CylinderGeometry(0.16, 0.26, h * 0.4, 6); t.deleteAttribute('uv'); tint(t, '#5a412c', 0.8 + vr() * 0.3); t.translate(x, h * 0.2, z); bark.push(t); }
  }
  put(near, worldMat({ bake: false, vcol: true, flat: true, wind: 0.05, windH: 0.09 }));
  put(farP, worldMat({ bake: false, vcol: true, flat: true, wind: 0.05, windH: 0.09 }), false);
  for (const [x, z] of trunkGeo) { const t = new THREE.CylinderGeometry(0.25, 0.33, 2.6, 7, 3); t.deleteAttribute('uv'); paint(t, (v) => new THREE.Color('#6a4b33').multiplyScalar(0.7 + vr() * 0.35 + (v.y > 0 ? 0.08 : 0))); t.rotateY(vr() * 6); t.translate(x, 1.2, z); bark.push(t); }
  put(bark, worldMat({ bake: false, vcol: true, flat: true }));
  const rk = rocks.map(([x, z, s2, a]) => {
    const g = clump(s2, vr, { squash: 0.78, rough: 0.5, detail: 1 }); const k = 0.75 + vr() * 0.3;
    paint(g, (v) => { const t = Math.max(0, Math.min(1, v.y / s2 + 0.4)); return new THREE.Color('#5d5a55').lerp(new THREE.Color('#9a968c'), t).multiplyScalar(k); });
    g.rotateY(a); g.translate(x, s2 * 0.18, z); return g;
  });
  put(rk, worldMat({ bake: false, vcol: true, flat: true }));
  const bu = bushes.map(([x, z, s2, a]) => { const g = clump(s2, vr, { squash: 0.75, rough: 0.4 }); paint(g, (v) => { const t = Math.max(0, Math.min(1, v.y / s2 + 0.5)); return new THREE.Color('#2a4526').lerp(new THREE.Color('#62833f'), t); }); g.rotateY(a * 6); g.translate(x, s2 * 0.45, z); return g; });
  put(bu, worldMat({ bake: false, vcol: true, flat: true, wind: 0.04, windH: 0.6 }));
  const tg = [];
  for (const [x, z] of tufts) if (vr() < 0.35 + BUILD.foliage * 0.65) tg.push([x, 0, z], [x + (vr() - 0.5) * 0.7, 0, z + (vr() - 0.5) * 0.7]);
  if (tg.length) { const m = new THREE.Mesh(grassTufts(tg, vr, '#76884a', 0.34), worldMat({ bake: false, vcol: true, wind: 0.06, windH: 2.6, doubleSide: true })); m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m); }
  const tk = tanks.map(([x, y, z, r, len]) => { const g = new THREE.CylinderGeometry(r, r, len, 24); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * r, uv.getY(i) * len / 2); g.rotateX(Math.PI / 2); g.translate(x, y, z); return g; });
  if (tk.length) { const m = new THREE.Mesh(mergeGeometries(tk), worldMat({ bake: false, map: getTexture('panel'), color: '#e4e7e2' })); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m); }
  const lg = logs.map(([x, z, len, yaw]) => { const g = new THREE.CylinderGeometry(0.36, 0.4, len, 9, 4); g.deleteAttribute('uv'); paint(g, (v) => new THREE.Color(Math.abs(v.y) > len / 2 - 0.01 ? '#b08a5e' : '#6d4e35').multiplyScalar(0.75 + vr() * 0.3)); g.rotateZ(Math.PI / 2); g.rotateY(-yaw); g.translate(x, 0.36, z); return g; });
  put(lg, worldMat({ bake: false, vcol: true, flat: true }));

  return {
    group, padRings, spawns, teamSpawns, afkSpawns, nav, breakables: brk, infection,
    flags: { A: [0, 0, 8], B: [0, 0, -8] },
    bounds: { minY: -15 },
    mmBounds: { minX: -MX, maxX: MX, minZ: -MZ, maxZ: MZ },
    env: { ambient: 'fireflies', dust: '#8b7b5e', cloud: '#f2b8a0', clouds: 0.7, glow: 1.6, top: '#26305a', mid: '#8d5b78', horizon: '#d99a86', fog: '#d99a86', fogNear: 26, fogFar: 135,
      hemiSky: '#c9b8e0', hemiGround: '#6b6450', hemiI: 1.7, sun: '#ffb27a', sunI: 2.6, sunOff: [46, 26, 18], lampK: 2.2, lampC: '#ffb765' },
    preview: { radius: 58, height: 34 },
  };
}
