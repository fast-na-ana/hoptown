// Catalog of everything you can earn: character skins, weapon finishes, achievements and the
// level at which each new gun unlocks. Unlock rules are data: { level: n } or { ach: 'id' }.

export const RARITY = { common: '#9aa3ad', rare: '#3ec1ff', epic: '#c77dff', legendary: '#ffb020' };

// Character skins. plate stays the player / team colour (so teams always read clearly) unless a
// skin sets plateFixed. topper = little helmet decoration. glow = emissive trim colour.
export const SKINS = [
  { id: 'default', name: 'Standard Issue', rarity: 'common', suit: '#4d5a76', dark: '#2a3143', joint: '#76839c', glove: '#c98d52', topper: 'antenna0', unlock: { level: 1 } },
  { id: 'nightops', name: 'Night Ops', rarity: 'common', suit: '#15171c', dark: '#08090b', joint: '#2a2d33', visor: '#ff2a3a', topper: 'none', unlock: { level: 1 } },
  { id: 'arctic', name: 'Arctic', rarity: 'common', suit: '#e9eef2', dark: '#b9c3cc', joint: '#8d99a6', visor: '#7fe0ff', topper: 'cap', unlock: { level: 1 } },
  { id: 'desert', name: 'Desert Fox', rarity: 'rare', suit: '#b59a6a', dark: '#6e5a3a', joint: '#8a7650', visor: '#ffb347', topper: 'ears', earsTall: false, unlock: { level: 7 } },
  { id: 'jungle', name: 'Jungle Ranger', rarity: 'rare', suit: '#3f5a33', dark: '#223018', joint: '#5f6e45', pattern: 'camo', camo: ['#2c4024', '#5b7a3a', '#1c2714'], topper: 'fin', unlock: { level: 9 } },
  { id: 'neon', name: 'Neon Runner', rarity: 'epic', suit: '#111318', dark: '#050608', joint: '#1f232b', visor: '#33f6ff', glow: '#33f6ff', pattern: 'stripe', topper: 'mohawk', unlock: { level: 12 } },
  { id: 'crimson', name: 'Crimson Vanguard', rarity: 'epic', suit: '#5a1014', dark: '#240608', joint: '#7a2a2e', visor: '#ffd23f', glow: '#ff3a2a', pattern: 'stripe', topper: 'horns', unlock: { level: 16 } },
  { id: 'chrome', name: 'Chrome', rarity: 'legendary', suit: '#c9d2dc', dark: '#5a636e', joint: '#8f99a5', metal: true, visor: '#3ec1ff', topper: 'halo', unlock: { level: 25 } },
  // achievement skins
  { id: 'bunny', name: 'Bunny Hopper', rarity: 'epic', suit: '#f5b8d2', dark: '#a8577c', joint: '#d98aae', visor: '#ff4fa3', topper: 'ears', earsTall: true, unlock: { ach: 'air_ace' } },
  { id: 'ronin', name: 'Ronin', rarity: 'epic', suit: '#2b1d1d', dark: '#120a0a', joint: '#4a2c2c', visor: '#ff3030', glow: '#ff3030', topper: 'horns', unlock: { ach: 'knife_party' } },
  { id: 'toxic', name: 'Toxic', rarity: 'epic', suit: '#24351b', dark: '#0f1a0a', joint: '#3d5a2a', visor: '#86ff3c', glow: '#86ff3c', pattern: 'stripe', topper: 'antenna', unlock: { ach: 'patient_zero' } },
  { id: 'ghost', name: 'Ghost', rarity: 'epic', suit: '#dfe6ee', dark: '#9aa6b4', joint: '#c0cad6', visor: '#ffffff', glow: '#bfe6ff', topper: 'halo', unlock: { ach: 'untouchable' } },
  { id: 'inferno', name: 'Inferno', rarity: 'legendary', suit: '#1a0f0a', dark: '#090402', joint: '#3a1d10', visor: '#ff7a1a', glow: '#ff5a00', pattern: 'stripe', topper: 'mohawk', unlock: { ach: 'rampage' } },
  { id: 'bombsquad', name: 'Bomb Squad', rarity: 'rare', suit: '#4b5232', dark: '#23271a', joint: '#6b7350', visor: '#ffd60a', pattern: 'hazard', topper: 'cap', unlock: { ach: 'defuser' } },
  { id: 'ghillie', name: 'Ghillie', rarity: 'rare', suit: '#4a5a32', dark: '#2a3320', joint: '#69784a', pattern: 'camo', camo: ['#3a4a26', '#6c7d48', '#2a331c'], topper: 'fin', unlock: { ach: 'marksman' } },
  { id: 'royal', name: 'Royal Guard', rarity: 'legendary', suit: '#1d2a5a', dark: '#0d1430', joint: '#d9a441', visor: '#ffd23f', glow: '#ffd23f', pattern: 'stripe', topper: 'crown', unlock: { ach: 'champion' } },
  { id: 'gold', name: 'Gilded Dealer', rarity: 'legendary', suit: '#d9a441', dark: '#7a5414', joint: '#f0c868', metal: true, visor: '#fff3b0', topper: 'crown', unlock: { ach: 'arms_dealer' } },
];
export const skinById = (id) => SKINS.find(s => s.id === id) || SKINS[0];

// Weapon finishes for your first-person guns. tex: procedural pattern for the polymer parts.
export const FINISHES = [
  { id: 'factory', name: 'Factory', rarity: 'common', poly: '#1b1e24', metal: '#3c434e', unlock: { level: 1 } },
  { id: 'carbon', name: 'Carbon', rarity: 'common', poly: '#2a2d33', metal: '#1a1c20', tex: 'carbon', unlock: { level: 4 } },
  { id: 'arctic', name: 'Whiteout', rarity: 'common', poly: '#e8edf1', metal: '#9aa6b2', unlock: { level: 6 } },
  { id: 'tiger', name: 'Tiger', rarity: 'rare', poly: '#e8822a', metal: '#2a2a2a', tex: 'tiger', unlock: { level: 10 } },
  { id: 'digital', name: 'Digital Tide', rarity: 'rare', poly: '#2f6fb3', metal: '#2a3442', tex: 'digital', unlock: { level: 14 } },
  { id: 'magma', name: 'Magma', rarity: 'epic', poly: '#1a0d08', metal: '#2a1208', tex: 'magma', glow: '#ff5a00', unlock: { level: 20 } },
  { id: 'gold', name: 'Gold', rarity: 'legendary', poly: '#d9a441', metal: '#f0c868', shiny: true, unlock: { ach: 'gilded' } },
  { id: 'toxic', name: 'Biohazard', rarity: 'epic', poly: '#1d2a14', metal: '#2a3a1c', tex: 'digital', tint: '#86ff3c', glow: '#86ff3c', unlock: { ach: 'patient_zero' } },
  { id: 'hazard', name: 'Hazard', rarity: 'rare', poly: '#ffd60a', metal: '#1a1a1a', tex: 'hazard', unlock: { ach: 'demolition' } },
  { id: 'diamond', name: 'Diamond', rarity: 'legendary', poly: '#bfe9ff', metal: '#e6f7ff', shiny: true, glow: '#7fd4ff', unlock: { ach: 'legend' } },
];
export const finishById = (id) => FINISHES.find(f => f.id === id) || FINISHES[0];

// Achievements: stat thresholds over your whole career (stat names match profile.stats).
export const ACHIEVEMENTS = [
  { id: 'first_blood', name: 'First Blood', desc: 'Get your first kill', stat: 'kills', goal: 1 },
  { id: 'headhunter', name: 'Headhunter', desc: '50 headshot kills', stat: 'headshots', goal: 50 },
  { id: 'gilded', name: 'Gilded', desc: '150 headshot kills', stat: 'headshots', goal: 150 },
  { id: 'knife_party', name: 'Knife Party', desc: '25 knife kills', stat: 'knifeKills', goal: 25 },
  { id: 'grenadier', name: 'Grenadier', desc: '15 grenade kills', stat: 'nadeKills', goal: 15 },
  { id: 'air_ace', name: 'Air Ace', desc: '25 kills while airborne', stat: 'airKills', goal: 25 },
  { id: 'slider', name: 'Slide Assassin', desc: '15 kills while sliding', stat: 'slideKills', goal: 15 },
  { id: 'wallbanger', name: 'Wallbanger', desc: '10 kills through walls', stat: 'wallbangKills', goal: 10 },
  { id: 'longshot', name: 'Longshot', desc: '10 kills from 40 m or more', stat: 'longKills', goal: 10 },
  { id: 'marksman', name: 'Marksman', desc: '50 kills with the Longbolt or Warden', stat: 'marksmanKills', goal: 50 },
  { id: 'untouchable', name: 'Untouchable', desc: 'A 7 kill streak', stat: 'bestStreak', goal: 7 },
  { id: 'rampage', name: 'Rampage', desc: 'A 10 kill streak', stat: 'bestStreak', goal: 10 },
  { id: 'champion', name: 'Champion', desc: 'Win 5 matches', stat: 'wins', goal: 5 },
  { id: 'arms_dealer', name: 'Arms Dealer', desc: 'Win a Gun Game', stat: 'ggWins', goal: 1 },
  { id: 'patient_zero', name: 'Patient Zero', desc: 'Infect 10 survivors', stat: 'infections', goal: 10 },
  { id: 'survivor', name: 'Last One Standing', desc: 'Survive an Infection round', stat: 'survived', goal: 1 },
  { id: 'demolition', name: 'Demolition', desc: 'Plant the charge 5 times', stat: 'plants', goal: 5 },
  { id: 'defuser', name: 'Steady Hands', desc: 'Defuse 3 charges', stat: 'defuses', goal: 3 },
  { id: 'flag_runner', name: 'Flag Runner', desc: 'Capture 3 flags', stat: 'captures', goal: 3 },
  { id: 'veteran', name: 'Veteran', desc: 'Finish 25 matches', stat: 'matches', goal: 25 },
  { id: 'legend', name: 'Legend', desc: 'Reach level 25', stat: 'level', goal: 25 },
];

// New guns unlock with level (the starting six are always open).
export const GUN_UNLOCKS = { mpistol: 2, burst: 3, dmr: 5, autosg: 7, lmg: 9, brute: 12 };

export const MAX_LEVEL = 50;
export function xpToNext(level) { return 800 + 200 * (level - 1); }
export function levelFromXp(xp) {
  let lv = 1, need = xpToNext(1), rest = xp;
  while (rest >= need && lv < MAX_LEVEL) { rest -= need; lv++; need = xpToNext(lv); }
  return { level: lv, into: rest, need, max: lv >= MAX_LEVEL };
}
export function unlockText(u) {
  if (!u) return '';
  if (u.level) return `Level ${u.level}`;
  const a = ACHIEVEMENTS.find(x => x.id === u.ach);
  return a ? `“${a.name}” achievement` : '';
}
