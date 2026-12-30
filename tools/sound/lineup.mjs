// The sounds used to compare versions, as timed sfx calls: name -> [length, events]
const rep = (n, gap, f) => Array.from({ length: n }, (_, i) => f(0.1 + i * gap, i));
export const LINEUP = {
  rifle: [2.2, rep(7, 0.1, t => [t, 'shot', 'rifle', null])],
  sniper: [2.8, [[0.1, 'shot', 'sniper', null], [0.1, 'bolt']]],
  silenced: [1.6, rep(5, 0.1, t => [t, 'shot', 'rifle', null, true])],
  kill: [1.5, [[0.1, 'hit', false], [0.2, 'hit', false], [0.3, 'hit', true], [0.3, 'kill']]],
  footsteps: [3.6, [...rep(5, 0.33, t => [t, 'step', null, 'stone']), ...rep(5, 0.33, t => [t + 1.75, 'step', null, 'wood'])]],
  grenade: [3.6, [[0.1, 'bounce', [2, 0, -5]], [0.45, 'bounce', [2, 0, -6]], [0.9, 'boom', [2, 0, -8]]]],
  win: [3.2, [[0.1, 'win']]],
};
