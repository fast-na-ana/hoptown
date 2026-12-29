// Game modes and teams.
export const MODES = {
  ffa: { id: 'ffa', name: 'FREE FOR ALL', short: 'FFA', teams: false, limit: 20, limitLabel: 'kills', time: 240, blurb: 'Everyone for themselves. Most kills wins.' },
  tdm: { id: 'tdm', name: 'TEAM DEATHMATCH', short: 'TDM', teams: true, limit: 40, limitLabel: 'team kills', time: 300, blurb: 'Two teams. Team kills win the round.' },
  snipe: { id: 'snipe', name: 'SNIPERS FFA', short: 'SNIPERS', teams: false, base: 'ffa', snipers: true, limit: 15, limitLabel: 'kills', time: 300, blurb: 'Everyone for themselves with the Longbolt or the Warden DMR, and a blade. No other guns, no grenades.' },
  snipetdm: { id: 'snipetdm', name: 'SNIPERS TDM', short: 'SNIPERS TDM', teams: true, base: 'tdm', snipers: true, limit: 30, limitLabel: 'team kills', time: 420, blurb: 'Two teams with the Longbolt or the Warden DMR, and a blade. No other guns, no grenades. Team kills win the round.' },
  ctf: { id: 'ctf', name: 'CAPTURE THE FLAG', short: 'CTF', teams: true, limit: 3, limitLabel: 'captures', time: 420, blurb: 'Grab their flag, bring it home.' },
  plant: { id: 'plant', name: 'PLANT & DEFUSE', short: 'PLANT', teams: true, plant: true, limit: 4, limitLabel: 'rounds', time: 100, blurb: 'Attackers plant the charge at a site, defenders stop them. One life a round; earn money and buy guns, smokes and flashes between rounds. Everyone fights with the same standard guns.',
    teamColors: { A: '#ff4a3f', B: '#3f9dff' } },   // the whole character is in the team's colour (teamSkin in cosmetics.js)
  gun: { id: 'gun', name: 'GUN GAME', short: 'GUN', teams: false, gun: true, limit: 1, limitLabel: 'kills per gun', time: 420, blurb: 'Every kill swaps you to the next gun on the ladder. Land a melee kill on the final rung to win. Lose a melee fight and you drop a rung.' },
  infect: { id: 'infect', name: 'INFECTION', short: 'INFECT', teams: true, infect: true, limit: 1, limitLabel: 'points', time: 180, blurb: 'Five rounds on Hollow Pines. Each round 30% start infected; everyone they kill joins the horde and the infected respawn. Survive two rounds, power the generator in two more, then make the helicopter. Round wins score points; most points wins.',
    teamNames: { A: 'SURVIVORS', B: 'INFECTED' }, teamColors: { A: '#4fd3ff', B: '#86ff3c' } },
};
export const MODE_LIST = ['ffa', 'tdm', 'ctf', 'plant', 'snipe', 'snipetdm', 'gun', 'infect'];

// Match rules the host can tune. 0 means "no limit".
export const RULE_OPTIONS = {
  time: [120, 180, 240, 300, 420, 600, 900, 1200, 0],
  limit: { ffa: [5, 10, 15, 20, 25, 30, 40, 50, 0], tdm: [10, 20, 30, 40, 50, 75, 100, 0], snipe: [5, 10, 15, 20, 25, 30, 40, 50, 0], snipetdm: [10, 20, 30, 40, 50, 75, 100, 0], ctf: [1, 2, 3, 5, 7, 10, 0], plant: [2, 3, 4, 5, 7, 9, 13], gun: [1, 2, 3], infect: [1, 2, 3] },
  timePlant: [60, 80, 100, 120, 150, 180],
  timeInfect: [90, 120, 150, 180, 240, 300, 420],
  respawn: [1, 2, 3, 4, 5, 8],
};
export const RESPAWN_DEFAULT = 3;
export function defaultRules(mode) { const M = MODES[mode] || MODES.ffa; return { time: M.time, limit: M.limit, respawn: RESPAWN_DEFAULT }; }
export function resolveRules(mode, r) {
  const d = defaultRules(mode);
  if (!r) return d;
  const pick = (v, list, def) => (Number.isFinite(+v) && list.includes(+v) ? +v : def);
  return {
    time: pick(r.time, timeOptions(mode), d.time),
    limit: pick(r.limit, RULE_OPTIONS.limit[mode] || RULE_OPTIONS.limit.ffa, d.limit),
    respawn: pick(r.respawn, RULE_OPTIONS.respawn, d.respawn),
  };
}
export function timeOptions(mode) { return mode === 'plant' ? RULE_OPTIONS.timePlant : mode === 'infect' ? RULE_OPTIONS.timeInfect : RULE_OPTIONS.time; }
export function fmtTime(s) { return s ? (s % 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s / 60} MIN`) : 'NO LIMIT'; }
export function fmtLimit(mode, v) {
  if (mode === 'gun') return `${v} KILL${v === 1 ? '' : 'S'} PER GUN`;
  if (mode === 'infect') return `${v} PATIENT ZERO${v === 1 ? '' : 'S'}`;
  return v ? `${v} ${mode === 'ctf' ? (v === 1 ? 'CAP' : 'CAPS') : mode === 'plant' ? 'ROUNDS' : 'KILLS'}` : 'NO LIMIT';
}

export const TEAMS = {
  A: { id: 'A', name: 'EMBER', color: '#ff7a3d' },
  B: { id: 'B', name: 'TIDE', color: '#3ec1ff' },
};
const TEAM_DEFAULTS = { A: { ...TEAMS.A }, B: { ...TEAMS.B } };
// some modes rename / recolour the two sides (Infection: survivors vs infected)
export function applyTeamTheme(mode) {
  const M = MODES[mode] || {};
  for (const t of ['A', 'B']) {
    TEAMS[t].name = (M.teamNames && M.teamNames[t]) || TEAM_DEFAULTS[t].name;
    TEAMS[t].color = (M.teamColors && M.teamColors[t]) || TEAM_DEFAULTS[t].color;
  }
  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--team-a', TEAMS.A.color);
    document.documentElement.style.setProperty('--team-b', TEAMS.B.color);
  }
}
export const other = (t) => (t === 'A' ? 'B' : 'A');

export const FLAG = { touch: 1.5, capture: 2.2, returnTime: 15, scoreCapture: 300, scoreReturn: 50, scorePickup: 25 };
