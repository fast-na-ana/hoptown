// Gun attachments. Every gun has its own set: the jobs are familiar (a suppressor, a light stock, a laser...), but
// each gun gets its own version with its own name and shape (the shapes live in attparts.js), plus one signature
// part that only that gun has. Unlocked by kills with that gun, seven slots, five fitted at a time.
// An attachment is a small set of stat changes; `effectiveWeapon` folds the fitted ones into a copy of the base
// stats, so combat code just reads one weapon object per player.
import { WEAPONS } from './config.js';

export const SLOTS = [
  { id: 'muzzle', name: 'Muzzle' }, { id: 'barrel', name: 'Barrel' }, { id: 'sight', name: 'Sight' }, { id: 'grip', name: 'Underbarrel' },
  { id: 'mag', name: 'Magazine' }, { id: 'stock', name: 'Stock' }, { id: 'core', name: 'Signature' },
];
export const MAX_FITTED = 5;

const recoil = (W, k) => { W.recoilPitch *= k; W.recoilYaw *= k; if (W.patternScale !== undefined || W.pattern) W.patternScale = (W.patternScale || 1) * k; };
const speed = (W, k) => { W.speedMul = (W.speedMul || 1) * k; };
const range = (W, k) => { W.falloffStart *= k; W.falloffEnd *= k; };
const ads = (W, k) => { W.adsK = (W.adsK || 1) * k; };

// What each kind of part does. kills = kills with the gun needed to unlock it.
const ROLES = {
  short:  { slot: 'barrel', kind: 'Short barrel', kills: 15, pros: ['-18% hip spread', '+3% move speed'], cons: ['-15% range'], mod: (W) => { W.spreadHip *= 0.82; W.moveSpread *= 0.85; speed(W, 1.03); range(W, 0.85); } },
  comp:   { slot: 'muzzle', kind: 'Muzzle brake', kills: 30, pros: ['-20% recoil'], cons: ['Bigger muzzle flash'], mod: (W) => { recoil(W, 0.8); W.flashMul = 1.5; } },
  choke:  { slot: 'muzzle', kind: 'Choke', kills: 30, pros: ['-25% pellet spread'], cons: ['-4% move speed'], mod: (W) => { W.pelletCone *= 0.75; speed(W, 0.96); } },
  wide:   { slot: 'sight', kind: 'Open sight', kills: 45, pros: ['See more while aiming', 'Aims 25% faster'], cons: ['Less zoom'], mod: (W) => { W.adsFov += (1 - W.adsFov) * (W.scope ? 0.18 : 0.38); ads(W, 1.25); } },
  ext:    { slot: 'mag', kind: 'Bigger magazine', kills: 65, pros: ['+40% ammo'], cons: ['+12% reload time'], mod: (W) => { W.mag = W.shells ? W.mag + 2 : Math.round(W.mag * 1.4); W.reload *= W.shells ? 1.05 : 1.12; } },
  vgrip:  { slot: 'grip', kind: 'Grip', kills: 85, pros: ['-15% recoil', '-15% bloom'], cons: ['-3% move speed'], mod: (W) => { recoil(W, 0.85); W.bloomPerShot *= 0.85; W.bloomMax *= 0.85; speed(W, 0.97); } },
  angled: { slot: 'grip', kind: 'Angled grip', kills: 110, pros: ['Aims 50% faster', '-10% spread on the move'], cons: ['+6% recoil'], mod: (W) => { ads(W, 1.5); W.moveSpread *= 0.9; recoil(W, 1.06); } },
  long:   { slot: 'barrel', kind: 'Long barrel', kills: 140, pros: ['+30% range', '-15% aim spread'], cons: ['-4% move speed'], mod: (W) => { range(W, 1.3); W.spreadAds *= 0.85; speed(W, 0.96); } },
  light:  { slot: 'stock', kind: 'Light stock', kills: 170, pros: ['+5% move speed', '-15% air spread'], cons: ['+10% recoil'], mod: (W) => { speed(W, 1.05); W.airSpread *= 0.85; recoil(W, 1.1); } },
  fast:   { slot: 'mag', kind: 'Quick magazine', kills: 210, pros: ['-25% reload time'], cons: ['-15% ammo'], mod: (W) => { W.reload *= 0.75; if (W.reloadStart) W.reloadStart *= 0.8; W.mag = Math.max(1, Math.round(W.mag * (W.shells ? 1 : 0.85)) - (W.shells ? 1 : 0)); } },
  heavy:  { slot: 'stock', kind: 'Heavy stock', kills: 250, pros: ['-15% recoil', '-20% aim spread'], cons: ['-4% move speed'], mod: (W) => { recoil(W, 0.85); W.spreadAds *= 0.8; speed(W, 0.96); } },
  laser:  { slot: 'grip', kind: 'Laser', kills: 300, pros: ['-30% hip spread', 'Steadier on the move'], cons: ['Others see your laser'], mod: (W) => { W.spreadHip *= 0.7; W.moveSpread *= 0.8; W.airSpread *= 0.85; W.laser = true; } },
  zoom:   { slot: 'sight', kind: 'Scope', kills: 350, pros: ['Closer view', '-15% aim spread'], cons: ['Aims 20% slower'], mod: (W) => { W.adsFov *= W.scope ? 0.68 : 0.72; W.spreadAds *= 0.85; ads(W, 0.8); } },
  spike:  { slot: 'muzzle', kind: 'Bayonet', kills: 400, pros: ['Quick melee reaches 0.7 m further'], cons: ['-3% move speed'], mod: (W) => { W.reach = 0.7; speed(W, 0.97); } },
  supp:   { slot: 'muzzle', kind: 'Silencer', kills: 450, pros: ['Quiet shots', 'No tracer or flash'], cons: ['-15% range'], mod: (W) => { W.suppressed = true; range(W, 0.85); W.flashMul = 0; } },
  drum:   { slot: 'mag', kind: 'Drum magazine', kills: 550, pros: ['+90% ammo'], cons: ['+30% reload time', '-4% move speed'], mod: (W) => { W.mag = Math.round(W.mag * 1.9); W.reload *= 1.3; speed(W, 0.96); } },
};
const CORE_KILLS = 700;

// role: [name, shape, ...shape options]. `core` also carries its own effect.
const core = (name, look, pros, cons, mod) => ({ name, look, pros, cons, mod });
const KIT = {
  rifle: {   // outer space
    comp: ['Retro Burner', 'gills', 'cyan'], supp: ['Dark Matter', 'can', 'dark', 'violet'], spike: ['Comet Tail', 'bayonet', 'ice'], long: ['Orbital Barrel', 'steps', 'accent'], short: ['Launch Stub', 'flange', 'accent'],
    wide: ['Cockpit Glass', 'arch', 'cyan'], zoom: ['Pocket Telescope 2x', 'spy'], vgrip: ['Joystick Grip', 'stick'], angled: ['Thruster Grip', 'thruster', 'cyan'], laser: ['Guide Star', 'star', '#5fe3ff'],
    ext: ['Fuel Cell', 'window', 'cyan'], fast: ['Quick Dock', 'ringpull', 'grey'], drum: ['Moon Drum', 'moon'], light: ['Zero-G Frame', 'skel', 'grey'], heavy: ['Mission Control', 'block', 'white'],
    core: core('Overclocked Bolt', 'cell', ['+10% fire rate'], ['+15% recoil'], (W) => { W.interval *= 0.91; recoil(W, 1.15); }),
  },
  smg: {   // bees
    comp: ['Stinger Vents', 'claw', 'honey'], supp: ['Bumble Hush', 'stripes'], long: ['Long Flight', 'cool', 'honey'], short: ['Stub Wing', 'stub', 'honey'],
    wide: ['Compound Eye', 'hex', 'honey'], zoom: ['Dragonfly 2x', 'twinlens', 'jade'], vgrip: ['Grub Grip', 'grub'], angled: ['Mantis Hook', 'mantis'], laser: ['Firefly', 'firefly', '#86ff4a'],
    ext: ['Honey Stick', 'window', 'honeyglow'], fast: ['Pollen Pull', 'loop', 'honey'], drum: ['Beehive Drum', 'hive'], light: ['Wing Stock', 'wing'], heavy: ["Queen's Cushion", 'cushion'],
    core: core('Royal Jelly', 'jar', ['+12% fire rate'], ['-20% range'], (W) => { W.interval *= 0.893; range(W, 0.8); }),
  },
  shotgun: {   // doors and tools
    choke: ['Keyhole Choke', 'keyhole'], comp: ['Doorstop', 'doorstop'], supp: ['Soundproofing', 'foam'], spike: ['Crowbar', 'crowbar'], long: ['Battering Ram', 'ram'], short: ['Sawn Stub', 'sawn'],
    wide: ['Safety Goggles', 'goggles'], angled: ['Door Handle', 'doorhandle'], laser: ['Stud Finder', 'stud', '#ffd23e'],
    ext: ['Toolbox Tube', 'tubeext'], fast: ['Shell Caddy', 'caddy'], light: ['Coat Hanger', 'hanger'], heavy: ['Sandbag Stock', 'sandbag'],
    core: core('Slug Loader', 'slugs', ['One heavy slug instead of pellets', '+90% range'], ['No spread: you have to hit'], (W) => { W.pellets = 0; W.heavy = true; W.damage = 82; W.minDamage = 45; W.headMul = 1.5; W.falloffStart = 14; W.falloffEnd = 42; W.spreadHip = 0.022; W.spreadAds = 0.002; }),
  },
  sniper: {   // birds
    comp: ['Falcon Vents', 'fins', 'accent'], supp: ['Owl Feathers', 'feather'], long: ['Heron Barrel', 'flute', 'grey'], short: ['Kestrel Barrel', 'knurl', 'accent'],
    wide: ['Sparrow Scope', 'sscope'], zoom: ['Eagle Scope', 'lscope'], vgrip: ['Landing Gear', 'bipod'], angled: ['Swoop Grip', 'wedge', 'accent'], laser: ['Hawk Eye', 'eye', '#ff4a3a'],
    ext: ['Nest Mag', 'nest'], fast: ['Talon Mag', 'talon'], light: ['Hollow Bone Stock', 'bone'], heavy: ['Perch Stock', 'log'],
    core: core('Hummingbird Bolt', 'bird', ['Bolt cycles 22% faster'], ['+15% reload time'], (W) => { W.interval *= 0.78; W.reload *= 1.15; }),
  },
  burst: {   // a band
    comp: ['Foghorn', 'horn'], supp: ['Trumpet Mute', 'mute'], spike: ['Tuning Fork', 'fork'], long: ['Long Note', 'keys'], short: ['Staccato Barrel', 'stub', 'brass'],
    wide: ['Front Row', 'window', 'accent'], zoom: ['Opera Glasses 2x', 'twinlens', 'gold'], vgrip: ['Mic Stand', 'mic'], angled: ['Whammy Bar', 'whammy'], laser: ['Spotlight', 'torch', '#fff0a8'],
    ext: ['Encore Mag', 'taped'], fast: ['Quick Change', 'holes', 'brass'], light: ['Air Guitar', 'guitar'], heavy: ['Bass Drop', 'amp'],
    core: core('Fourth Note', 'note', ['Four-round bursts'], ['-14% damage', 'Longer pause'], (W) => { W.burst = 4; W.damage = 23.3; W.minDamage *= 0.86; W.burstDelay *= 1.2; }),
  },
  dmr: {   // jail
    comp: ['Iron Bars', 'bars'], supp: ['Silent Treatment', 'wrap', 'tape'], spike: ['Shiv', 'shiv'], long: ['Life Sentence', 'oct', 'grey'], short: ['Early Release', 'stub', 'grey'],
    wide: ['Visiting Hours', 'window', 'grey'], zoom: ['Watchtower 3x', 'prism', 'metal'], vgrip: ['Cell Key', 'key'], angled: ['Loose Cuff', 'cuff'], laser: ['Searchlight', 'torch', '#cfe8ff'],
    ext: ['Extra Rations', 'tin'], fast: ['Quick Bail', 'loop', 'orange'], light: ['Slim Jim', 'tube', 'orange'], heavy: ['Solid Alibi', 'brick'],
    core: core('Hair Trigger', 'gear', ['+20% fire rate'], ['+40% bloom'], (W) => { W.interval *= 0.83; W.bloomPerShot *= 1.4; W.bloomMax *= 1.2; }),
  },
  lmg: {   // a bear on a building site
    comp: ['Bear Trap', 'trap'], supp: ['Hibernation', 'fur'], spike: ['Chainsaw Tooth', 'saw'], long: ['Crane Arm', 'truss'], short: ['Chopped Stack', 'exhaust'],
    wide: ['Windshield', 'window', 'yellow'], zoom: ['Site Scope 2x', 'prism', 'yellow'], vgrip: ['Jackhammer Grip', 'jack'], angled: ['Paw Grip', 'paw'], laser: ['Headlamp', 'headlamp', '#ffe27a'],
    ext: ['Lunch Box', 'lunch'], fast: ['Zip Belt', 'zip'], light: ['Tow Strap', 'strap'], heavy: ['Grizzly Stock', 'furstock'],
    core: core('Radiator', 'rad', ['-40% bloom', '-10% recoil'], ['-4% move speed'], (W) => { W.bloomPerShot *= 0.6; W.bloomMax *= 0.6; recoil(W, 0.9); speed(W, 0.96); }),
  },
  autosg: {   // weather
    choke: ['Funnel Cloud', 'funnel'], comp: ['Windbreaker', 'fins', 'ice'], supp: ['Fog Bank', 'cloud'], long: ['Cold Front', 'icicle'], short: ['Cloudburst', 'flange', 'ice'],
    wide: ['Clear Skies', 'ringsight', 'cyan'], angled: ['Weather Vane', 'vane'], laser: ['Lightning Rod', 'rod', '#b98bff'],
    ext: ['Storm Drain', 'drain'], fast: ['Flash Flood', 'flood'], light: ['Breeze Stock', 'skel', 'ice'], heavy: ['Permafrost Stock', 'iceblock'],
    core: core('Cyclone Feed', 'spiral', ['+18% fire rate'], ['+15% pellet spread'], (W) => { W.interval *= 0.847; W.pelletCone *= 1.15; }),
  },
  brute: {   // boxing
    comp: ['Uppercut', 'slant'], supp: ['Mouthguard', 'teeth'], spike: ['Southpaw Spike', 'bayonet', 'brass'], long: ['Reach Advantage', 'shroud', 'wood'], short: ['Quick Jab', 'knurl', 'brass'],
    wide: ['Ringside', 'ringsight', 'red'], zoom: ['Replay Cam 2x', 'camera'], vgrip: ['Knuckle Duster', 'knuckle'], angled: ['Right Hook', 'hook'], laser: ['Stare Down', 'twinlaser', '#ff4a3a'],
    ext: ['Heavy Bag', 'bag'], fast: ['Corner Man', 'towel'], drum: ['Big Belly', 'keg'], light: ['Featherweight', 'plume'], heavy: ['Heavyweight', 'plates'],
    core: core('Haymaker', 'glove', ['+10% damage: three-shot kills up close'], ['-26% fire rate'], (W) => { W.damage = 34; W.minDamage = 23; W.interval *= 1.35; }),
  },
  pistol: {   // school
    comp: ['Stapler', 'stapler'], supp: ['Library Rules', 'scroll'], long: ['Twelve Inch Ruler', 'ruler'], short: ['Pencil Stub', 'pencil'],
    wide: ['Magnifying Glass', 'lens'], laser: ['Laser Pointer', 'pen', '#ff4a3a'],
    ext: ['Extra Credit', 'homework'], fast: ['Recess Bell', 'bell'], light: ['Paper Clip', 'clip'], heavy: ['Textbook Stock', 'book'],
    core: core('Pop Quiz', 'quiz', ['Fully automatic'], ['-20% damage', '+50% recoil'], (W) => { W.auto = true; W.interval = 0.105; W.damage *= 0.8; W.minDamage *= 0.8; recoil(W, 1.5); }),
  },
  hcannon: {   // the forge
    comp: ['Anvil Brake', 'anvil'], supp: ['Velvet Glove', 'velvet'], long: ["Giant's Arm", 'oct', 'brass'], short: ['Snub Nose', 'knurl', 'ember'],
    wide: ['Rune Glass', 'runes'], zoom: ['Raven Scope 2x', 'prism', 'dark'], laser: ['Ember Eye', 'eye', '#ff8a2a'],
    ext: ['Forge Mag', 'window', 'ember'], fast: ['Quench Mag', 'holes', 'ice'], light: ['Bone Handle', 'bonegrip'], heavy: ['Blacksmith Grip', 'leather'],
    core: core('Thunderstrike', 'boltrune', ['No damage lost through thin walls'], ['+20% recoil'], (W) => { W.pierce = true; recoil(W, 1.2); }),
  },
  mpistol: {   // the arcade
    comp: ['Button Masher', 'buttons'], supp: ['Mute Mode', 'square', 'navy'], long: ['Boss Level', 'steps', 'pink'], short: ['Speedrun', 'flange', 'pink'],
    wide: ['Big Screen', 'crt'], vgrip: ['Thumbstick', 'thumb'], laser: ['Cursor', 'cursor', '#86ff4a'],
    ext: ['Extra Life', 'heart'], fast: ['Quick Save', 'floppy'], drum: ['Coin Drum', 'coin'], light: ['Joypad Frame', 'joypad'], heavy: ['Couch Co-op', 'couch'],
    core: core('Turbo Button', 'turbo', ['+15% fire rate'], ['+20% recoil'], (W) => { W.interval *= 0.87; recoil(W, 1.2); }),
  },
};

const LIST = {}, BY = Object.create(null);   // no prototype: ids also arrive over the network
for (const gun in KIT) {
  BY[gun] = Object.create(null);
  LIST[gun] = Object.entries(KIT[gun]).map(([id, k]) => {
    const a = id === 'core' ? { id, slot: 'core', kind: 'Signature', kills: CORE_KILLS, name: k.name, look: [k.look], pros: k.pros, cons: k.cons, mod: k.mod } : { id, ...ROLES[id], name: k[0], look: k.slice(1) };
    return (BY[gun][id] = a);
  }).sort((a, b) => a.kills - b.kills);
}
// every attachment a gun can take, in the order you unlock them
export const attachmentsFor = (gun) => LIST[gun] || [];
export const attOf = (gun, id) => (BY[gun] && BY[gun][id]) || null;
export const allRoles = () => [...Object.keys(ROLES), 'core'];
// a clean { slot: id } from anything stored or sent: parts this gun really has, in the right slots, five at most
export function cleanAtt(gun, att) {
  const out = {}; let n = 0;
  if (att && BY[gun]) for (const s of SLOTS) { const a = attOf(gun, att[s.id]); if (a && a.slot === s.id && n < MAX_FITTED) { out[s.id] = a.id; n++; } }
  return out;
}

const cache = new Map(), last = new WeakMap();
// att: { muzzle, barrel, ... } -> merged weapon stats (cached, treat as read-only). Asked for many times a frame, so the
// answer is also remembered per att object: replace that object to change a build, never edit it in place.
export function effectiveWeapon(id, att) {
  const base = WEAPONS[id];
  if (!att || !base || base.melee) return base;
  const known = last.get(att); if (known && known.id === id) return known.W;
  const W = work(id, base, att); last.set(att, { id, W }); return W;
}
function work(id, base, att) {
  const fit = Object.values(cleanAtt(id, att));
  if (!fit.length) return base;
  const key = id + ':' + fit.join(',');
  let W = cache.get(key);
  if (!W) {
    W = { ...base, att: fit };
    // the signature part goes first: it can swap the ammo or the firing mode the others then tune
    for (const a of [...fit].sort((a, b) => (b === 'core') - (a === 'core'))) attOf(id, a).mod(W);
    // stacking has limits, so no build turns into a laser beam or a rocket
    const b = base.speedMul || 1, r = W.recoilPitch / base.recoilPitch; W.speedMul = Math.max(b * 0.88, Math.min(b * 1.1, W.speedMul || b)); if (r < 0.55) recoil(W, 0.55 / r);
    W.adsK = Math.max(0.6, Math.min(1.9, W.adsK || 1));
    cache.set(key, W);
  }
  return W;
}

// gun level: how many of its attachments you have unlocked (for the armory badge)
export function gunMastery(gun, has) {
  const list = attachmentsFor(gun), got = list.filter(a => has(a.id)).length;
  return { got, total: list.length, next: list.find(a => !has(a.id)) || null };
}
