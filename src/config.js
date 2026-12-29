// Central tuning values. Units: metres, seconds, radians.

export const SIM_HZ = 120;
export const SIM_DT = 1 / SIM_HZ;

export const PLAYER = {
  radius: 0.38,          // half-width of player box
  height: 1.8,
  crouchHeight: 1.15,
  eye: 1.62,
  crouchEye: 1.0,
  stepHeight: 0.5,
  mantleHeight: 0.9,
  maxHealth: 100,
  regenDelay: 4.0,       // seconds after last damage before regen
  regenRate: 25,         // hp per second
  spawnProtect: 1.5,
  respawnTime: 3.0,
};

export const MOVE = {
  gravity: 19,
  groundSpeed: 7.6,
  crouchSpeed: 3.6,
  adsSpeedMul: 0.72,
  groundAccel: 12,
  friction: 5.6,
  stopSpeed: 2.5,
  airWishCap: 1.15,      // quake-style air control cap -> enables air strafing
  airAccel: 70,
  airControlFwd: 6,      // gentle forward air control so W-only still steers
  maxHorizSpeed: 17,
  jumpVel: 6.6,
  doubleJumpVel: 6.2,
  doubleJumpBoost: 2.2,  // horizontal push in wish dir on double jump
  slideBoost: 4.2,
  slideMinSpeed: 5.0,
  slideFriction: 0.9,
  slideEndSpeed: 3.2,
  slideCooldown: 0.9,
  slideMaxTime: 1.1,
  jumpPadVel: 15.5,
  // wall-running: jump next to a tall wall while moving fast and holding forward
  wallRunMinSpeed: 6.2,
  wallRunSpeed: 10.5,     // speed the run settles toward along the wall
  wallRunTime: 1.35,      // seconds before you peel off
  wallRunGravity: 0.22,   // fraction of gravity while running
  wallRunMaxFall: 2.2,
  wallJumpOut: 7.0,       // push away from the wall on a wall jump
  wallJumpUp: 6.8,
  wallJumpFwd: 1.6,
  coyoteTime: 0.11,       // grace period to jump after running off a ledge
};

export const WEAPONS = {
  rifle: {
    id: 'rifle', name: 'VX-9 Rifle', kind: 'primary', auto: true,
    interval: 0.092, damage: 22, headMul: 1.65, falloffStart: 28, falloffEnd: 55, minDamage: 15,
    mag: 30, reload: 1.85, spreadHip: 0.016, spreadAds: 0.003, bloomPerShot: 0.0016, bloomMax: 0.014,
    recoilPitch: 0.0042, recoilYaw: 0.0016, adsFov: 0.72, moveSpread: 0.025, airSpread: 0.05,
    pattern: true, sprayReset: 0.32,
  },
  sniper: {
    id: 'sniper', name: 'LR-7 Longbolt', kind: 'primary', auto: false, bolt: true, scope: true,
    interval: 0.55, damage: 80, headMul: 2.5, falloffStart: 999, falloffEnd: 1000, minDamage: 80,
    mag: 5, reload: 2.2, spreadHip: 0.085, spreadAds: 0.0004, bloomPerShot: 0, bloomMax: 0,
    recoilPitch: 0.03, recoilYaw: 0.004, adsFov: 0.27, moveSpread: 0.022, airSpread: 0.09, speedMul: 0.93,
  },
  pistol: {
    id: 'pistol', name: 'K-12 Sidearm', kind: 'secondary', auto: false,
    interval: 0.15, damage: 31, headMul: 1.8, falloffStart: 18, falloffEnd: 40, minDamage: 20,
    mag: 12, reload: 1.15, spreadHip: 0.011, spreadAds: 0.003, bloomPerShot: 0.006, bloomMax: 0.025,
    recoilPitch: 0.009, recoilYaw: 0.0022, adsFov: 0.85, moveSpread: 0.012, airSpread: 0.03,
  },
  smg: {
    id: 'smg', name: 'Hornet SMG', kind: 'primary', auto: true,
    interval: 0.066, damage: 18, headMul: 1.5, falloffStart: 14, falloffEnd: 34, minDamage: 11,
    mag: 32, reload: 1.6, spreadHip: 0.02, spreadAds: 0.0065, bloomPerShot: 0.0011, bloomMax: 0.015,
    recoilPitch: 0.003, recoilYaw: 0.0016, adsFov: 0.8, moveSpread: 0.007, airSpread: 0.028, speedMul: 1.05,
    pattern: true, patternScale: 0.62, sprayReset: 0.26,
  },
  shotgun: {
    id: 'shotgun', name: 'Breacher-8', kind: 'primary', auto: false, pump: true, shells: true,
    interval: 0.8, damage: 13, pellets: 9, pelletCone: 0.062, headMul: 1.35, falloffStart: 7, falloffEnd: 22, minDamage: 3,
    mag: 6, reload: 0.42, reloadStart: 0.28, reloadEnd: 0.42, spreadHip: 0.012, spreadAds: 0.004, bloomPerShot: 0, bloomMax: 0,
    recoilPitch: 0.042, recoilYaw: 0.006, adsFov: 0.88, moveSpread: 0.004, airSpread: 0.012, speedMul: 0.98,
  },
  hcannon: {
    id: 'hcannon', name: 'Hammer .50', kind: 'secondary', auto: false, heavy: true,
    interval: 0.36, damage: 54, headMul: 2.3, falloffStart: 20, falloffEnd: 45, minDamage: 36,
    mag: 7, reload: 1.55, spreadHip: 0.014, spreadAds: 0.0015, bloomPerShot: 0.024, bloomMax: 0.05,
    recoilPitch: 0.032, recoilYaw: 0.006, adsFov: 0.82, moveSpread: 0.03, airSpread: 0.06, speedMul: 0.97,
  },
  // ---- unlockable guns (levels in cosmetics.js GUN_UNLOCKS). `anim` picks the reload/inspect style.
  burst: {
    id: 'burst', name: 'Triad BR', kind: 'primary', auto: false, burst: 3, burstDelay: 0.27, anim: 'rifle',
    interval: 0.062, damage: 27, headMul: 1.75, falloffStart: 32, falloffEnd: 62, minDamage: 19,
    mag: 24, reload: 1.95, spreadHip: 0.017, spreadAds: 0.0022, bloomPerShot: 0.0012, bloomMax: 0.01,
    recoilPitch: 0.0052, recoilYaw: 0.0012, adsFov: 0.66, moveSpread: 0.024, airSpread: 0.05, speedMul: 0.99,
  },
  dmr: {
    id: 'dmr', name: 'Warden DMR', kind: 'primary', auto: false, anim: 'rifle', marksman: true,
    interval: 0.27, damage: 46, headMul: 2.2, falloffStart: 45, falloffEnd: 90, minDamage: 38,
    mag: 12, reload: 2.1, spreadHip: 0.032, spreadAds: 0.0009, bloomPerShot: 0.009, bloomMax: 0.022,
    recoilPitch: 0.017, recoilYaw: 0.003, adsFov: 0.48, moveSpread: 0.03, airSpread: 0.07, speedMul: 0.96,
  },
  lmg: {
    id: 'lmg', name: 'Mauler LMG', kind: 'primary', auto: true, anim: 'rifle',
    interval: 0.082, damage: 21, headMul: 1.5, falloffStart: 30, falloffEnd: 62, minDamage: 15,
    mag: 75, reload: 3.3, spreadHip: 0.027, spreadAds: 0.0045, bloomPerShot: 0.0009, bloomMax: 0.02,
    recoilPitch: 0.0036, recoilYaw: 0.0022, adsFov: 0.74, moveSpread: 0.032, airSpread: 0.065, speedMul: 0.9,
    pattern: true, patternScale: 0.82, sprayReset: 0.36,
  },
  autosg: {
    id: 'autosg', name: 'Hailstorm', kind: 'primary', auto: true, anim: 'rifle', redShells: true,
    interval: 0.24, damage: 10, pellets: 7, pelletCone: 0.068, headMul: 1.3, falloffStart: 6, falloffEnd: 19, minDamage: 2,
    mag: 8, reload: 2.3, spreadHip: 0.012, spreadAds: 0.005, bloomPerShot: 0, bloomMax: 0,
    recoilPitch: 0.026, recoilYaw: 0.006, adsFov: 0.88, moveSpread: 0.004, airSpread: 0.012, speedMul: 0.98,
  },
  brute: {
    id: 'brute', name: 'Brute AR', kind: 'primary', auto: true, anim: 'rifle',
    interval: 0.122, damage: 31, headMul: 1.6, falloffStart: 26, falloffEnd: 52, minDamage: 21,
    mag: 20, reload: 2.15, spreadHip: 0.018, spreadAds: 0.0032, bloomPerShot: 0.0024, bloomMax: 0.016,
    recoilPitch: 0.0062, recoilYaw: 0.0026, adsFov: 0.72, moveSpread: 0.026, airSpread: 0.055, speedMul: 0.97,
    pattern: true, patternScale: 1.35, sprayReset: 0.4,
  },
  mpistol: {
    id: 'mpistol', name: 'Stinger MP', kind: 'secondary', auto: true, anim: 'pistol',
    interval: 0.058, damage: 15, headMul: 1.5, falloffStart: 10, falloffEnd: 26, minDamage: 8,
    mag: 20, reload: 1.35, spreadHip: 0.02, spreadAds: 0.008, bloomPerShot: 0.0016, bloomMax: 0.022,
    recoilPitch: 0.0034, recoilYaw: 0.0024, adsFov: 0.86, moveSpread: 0.01, airSpread: 0.03, speedMul: 1.02,
    pattern: true, patternScale: 0.55, sprayReset: 0.25,
  },
  knife: {
    id: 'knife', name: 'Arc Knife', kind: 'melee', melee: true, auto: false, interval: 0.5, mag: 0, reload: 0,
    spreadHip: 0, spreadAds: 0, bloomPerShot: 0, bloomMax: 0, recoilPitch: 0, recoilYaw: 0, adsFov: 1, moveSpread: 0, airSpread: 0,
  },
};

export const PRIMARIES = ['rifle', 'smg', 'shotgun', 'sniper', 'burst', 'brute', 'lmg', 'autosg', 'dmr'];
export const SECONDARIES = ['pistol', 'hcannon', 'mpistol'];
export const GUNS = [...PRIMARIES, ...SECONDARIES];
// classes for the armory and buy menu
export const GUN_CLASS = { rifle: 'RIFLE', burst: 'RIFLE', brute: 'RIFLE', smg: 'SMG', lmg: 'LMG', shotgun: 'SHOTGUN', autosg: 'SHOTGUN', sniper: 'SNIPER', dmr: 'MARKSMAN', pistol: 'PISTOL', hcannon: 'PISTOL', mpistol: 'MACHINE PISTOL' };
export const DEFAULT_LOADOUT = { primary: 'rifle', secondary: 'pistol', melee: 'knife' };

export const KNIFE = {
  id: 'knife', name: 'Arc Knife', slot: 4,
  range: 2.3, damage: 200, cooldown: 0.5, hitDelay: 0.07, cone: 0.55, speedMul: 1.08,
};
// What you can carry in the melee slot. They all kill in one hit; the difference is reach, speed and how fast you run.
// In the rest of the code the slot is always called 'knife', whatever is in it.
export const MELEE = {
  knife: KNIFE,
  sticks: { ...KNIFE, id: 'sticks', name: 'Kali Sticks', range: 2.05, cooldown: 0.34, speedMul: 1.1 },
  katana: { ...KNIFE, id: 'katana', name: 'Moonedge Katana', range: 2.5, cooldown: 0.72, speedMul: 1.05 },
};

export const GRENADE = {
  max: 2,            // per life: nothing recharges, you get new ones when you respawn
  fuse: 1.5, throwSpeed: 19, upBoost: 4, radius: 6.8,
  maxDamage: 175, minFrac: 0.45, selfDamageMul: 0.5, restitution: 0.38, gravity: 19,
};

export const BLINK = {
  throwSpeed: 26, gravity: 7, life: 2.6, cooldown: 6,
};

// The other two grenades of Plant & Defuse (utility.js). Smoke hides whatever is behind it, from bots too; a flash blinds
// the enemies who see it go off, and whoever threw it.
export const SMOKE = { fuse: 2.4, time: 14, radius: 3.7, height: 3.1, grow: 0.45, fade: 1.8, thin: 1.2 };   // thin: metres of smoke you can still see through
export const FLASH = { fuse: 1.35, range: 36, full: 6, time: 2.7 };

export const MATCH = {
  killLimit: 20,
  roundTime: 240,   // seconds
  intermission: 12,
  warmup: 3,
  scoreKill: 100,
  scoreHeadshotBonus: 25,
  scoreStreakBonus: 10, // per kill while on streak >= 3
};

// Plant & defuse mode: timings, blast and economy.
export const PLANT = {
  warmup: 3, buyTime: 12, post: 5, plantTime: 3.2, defuseTime: 7, kitDefuseTime: 3.5, fuse: 40,
  blastRadius: 17, blastKill: 7, pickup: 1.5, defuseRange: 2.0,
  reach: 2.1,        // how close you have to be to swap guns with one on the floor
  replay: 2.3,       // seconds longer between rounds when the last kill is shown again
  startMoney: 800, maxMoney: 9000, win: 3000, lossBase: 1900, lossStep: 500, lossMax: 2900,
  kill: 250, knifeKill: 600, plantBonus: 300, defuseBonus: 300, plantTeamBonus: 600,
  armourAbsorb: 0.5,
  prices: { rifle: 2700, smg: 1300, shotgun: 1500, sniper: 4200, hcannon: 700, burst: 2500, brute: 2900, lmg: 3600, autosg: 2200, dmr: 3200, mpistol: 600, armour: 650, nade: 300, smoke: 300, flash: 200, kit: 400 },
  maxNades: 2, maxSmokes: 1, maxFlashes: 2,
  blinks: 1,         // blink discs per round
  // Everybody fights with the same standard guns: no unlocked parts, and the plain knife. These guns have a silencer that
  // anyone can screw on or off at any time; true = the gun comes with it on. Quiet, no flash or tracer, 15% less range.
  silencers: { smg: true, mpistol: false, pistol: false }, silencerTime: 1.4,
};

export const STREAKS = {
  3: 'KILLING SPREE',
  5: 'RAMPAGE',
  7: 'UNSTOPPABLE',
  10: 'GODLIKE',
  15: 'LEGENDARY',
};

export const COLORS = ['#ff5a5f', '#3ec1ff', '#ffd23f', '#7bdb6a', '#c77dff', '#ff9f43', '#4ef0d0', '#ff6fb5', '#a0a8ff', '#e8e8e8'];

// Online play. TURN relays let players behind strict NATs connect; add your own here, e.g.
// { urls: 'turn:global.relay.metered.ca:80', username: '…', credential: '…' } (free tiers exist).
export const NET = { turn: [] };
