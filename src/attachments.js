// Gun attachments: four slots per gun, each unlocked by kills with that gun. An attachment is a
// small set of stat changes; `effectiveWeapon` folds the equipped ones into a copy of the base
// stats, so combat code just reads one weapon object per player.
import { WEAPONS } from './config.js';

export const SLOTS = [
  { id: 'muzzle', name: 'Muzzle' },
  { id: 'barrel', name: 'Barrel' },
  { id: 'mag', name: 'Magazine' },
  { id: 'grip', name: 'Grip' },
];

// kills: kills with this gun needed to unlock. `ok(W)` limits which guns can take it.
// `pros`/`cons` are shown in the armory; `mod(W)` edits a copy of the weapon stats.
const notShotgun = (W) => !W.pellets;
const recoil = (W, k) => { W.recoilPitch *= k; W.recoilYaw *= k; if (W.patternScale !== undefined || W.pattern) W.patternScale = (W.patternScale || 1) * k; };
export const ATTACHMENTS = [
  // muzzle
  { id: 'comp', slot: 'muzzle', name: 'Compensator', kills: 10, pros: ['-20% recoil'], cons: ['Bigger muzzle flash'],
    mod: (W) => { recoil(W, 0.8); W.flashMul = 1.5; } },
  { id: 'supp', slot: 'muzzle', name: 'Suppressor', kills: 35, pros: ['Quiet shots', 'No tracer', 'No muzzle flash'], cons: ['-15% range'],
    mod: (W) => { W.suppressed = true; W.falloffStart *= 0.85; W.falloffEnd *= 0.85; W.flashMul = 0; } },
  { id: 'choke', slot: 'muzzle', name: 'Choke', kills: 10, ok: (W) => !!W.pellets, pros: ['-25% pellet spread'], cons: ['-5% move speed'],
    mod: (W) => { W.pelletCone *= 0.75; W.speedMul = (W.speedMul || 1) * 0.95; } },
  // barrel
  { id: 'long', slot: 'barrel', name: 'Long Barrel', kills: 20, pros: ['+30% range', '-15% aim spread'], cons: ['-4% move speed'],
    mod: (W) => { W.falloffStart *= 1.3; W.falloffEnd *= 1.3; W.spreadAds *= 0.85; W.speedMul = (W.speedMul || 1) * 0.96; } },
  { id: 'short', slot: 'barrel', name: 'Stub Barrel', kills: 5, pros: ['-18% hip spread', '+3% move speed'], cons: ['-15% range'],
    mod: (W) => { W.spreadHip *= 0.82; W.moveSpread *= 0.85; W.speedMul = (W.speedMul || 1) * 1.03; W.falloffStart *= 0.85; W.falloffEnd *= 0.85; } },
  // magazine
  { id: 'ext', slot: 'mag', name: 'Extended Mag', kills: 15, pros: ['+40% ammo'], cons: ['+12% reload time'],
    mod: (W) => { W.mag = W.shells ? W.mag + 2 : Math.round(W.mag * 1.4); if (W.shells) W.reload *= 1.05; else W.reload *= 1.12; W.extMag = true; } },
  { id: 'fast', slot: 'mag', name: 'Quick Mag', kills: 40, pros: ['-25% reload time'], cons: ['-15% ammo'],
    mod: (W) => { W.reload *= 0.75; if (W.reloadStart) W.reloadStart *= 0.8; W.mag = Math.max(1, Math.round(W.mag * (W.shells ? 1 : 0.85)) - (W.shells ? 1 : 0)); } },
  // grip / stock
  { id: 'vgrip', slot: 'grip', name: 'Vertical Grip', kills: 25, ok: notShotgun, pros: ['-15% recoil', '-15% bloom'], cons: ['-3% move speed'],
    mod: (W) => { recoil(W, 0.85); W.bloomPerShot *= 0.85; W.bloomMax *= 0.85; W.speedMul = (W.speedMul || 1) * 0.97; } },
  { id: 'laser', slot: 'grip', name: 'Laser Sight', kills: 50, pros: ['-30% hip spread', 'Steadier on the move'], cons: ['Others see your laser'],
    mod: (W) => { W.spreadHip *= 0.7; W.moveSpread *= 0.8; W.airSpread *= 0.85; W.laser = true; } },
  { id: 'light', slot: 'grip', name: 'Featherweight Stock', kills: 75, pros: ['+5% move speed', '-15% air spread'], cons: ['+10% recoil'],
    mod: (W) => { W.speedMul = (W.speedMul || 1) * 1.05; W.airSpread *= 0.85; recoil(W, 1.1); } },
];
export const ATT_BY_ID = Object.fromEntries(ATTACHMENTS.map(a => [a.id, a]));

export function attachmentsFor(gun) {
  const W = WEAPONS[gun];
  if (!W || W.melee) return [];
  return ATTACHMENTS.filter(a => !a.ok || a.ok(W));
}

const cache = new Map();
// att: { muzzle, barrel, mag, grip } -> merged weapon stats (cached, treat as read-only)
export function effectiveWeapon(id, att) {
  const base = WEAPONS[id];
  if (!att || !base || base.melee) return base;
  const ids = SLOTS.map(s => att[s.id]).filter(a => a && ATT_BY_ID[a] && ATT_BY_ID[a].slot && (!ATT_BY_ID[a].ok || ATT_BY_ID[a].ok(base)));
  if (!ids.length) return base;
  const key = id + ':' + ids.join(',');
  let W = cache.get(key);
  if (!W) {
    W = { ...base, att: ids };
    for (const a of ids) ATT_BY_ID[a].mod(W);
    cache.set(key, W);
  }
  return W;
}

// gun level: how many of its attachments you have unlocked (for the armory badge)
export function gunMastery(gun, kills) {
  const list = attachmentsFor(gun);
  const got = list.filter(a => kills >= a.kills).length;
  const next = list.filter(a => kills < a.kills).sort((a, b) => a.kills - b.kills)[0] || null;
  return { got, total: list.length, next };
}
