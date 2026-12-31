// Rebindable keys. The game reads fixed "logical" codes (the defaults below); the input layer
// translates whatever physical key the player bound into that logical code.
export const ACTIONS = [
  { id: 'forward', label: 'Move forward', code: 'KeyW', def: ['KeyW'] },
  { id: 'back', label: 'Move back', code: 'KeyS', def: ['KeyS'] },
  { id: 'left', label: 'Strafe left', code: 'KeyA', def: ['KeyA'] },
  { id: 'right', label: 'Strafe right', code: 'KeyD', def: ['KeyD'] },
  { id: 'jump', label: 'Jump / double jump', code: 'Space', def: ['Space'] },
  { id: 'crouch', label: 'Crouch / slide', code: 'ShiftLeft', def: ['ShiftLeft', 'KeyC'] },
  { id: 'primary', label: 'Primary weapon', code: 'Digit1', def: ['Digit1'] },
  { id: 'sidearm', label: 'Sidearm', code: 'Digit2', def: ['Digit2'] },
  { id: 'knife', label: 'Melee weapon', code: 'Digit3', def: ['Digit3'] },
  { id: 'smoke', label: 'Smoke grenade', code: 'Digit4', def: ['Digit4'] },
  { id: 'flash', label: 'Flash grenade', code: 'Digit5', def: ['Digit5'] },
  { id: 'reload', label: 'Reload', code: 'KeyR', def: ['KeyR'] },
  { id: 'grenade', label: 'Frag grenade', code: 'KeyG', def: ['KeyG'] },
  { id: 'blink', label: 'Blink disc / warp', code: 'KeyQ', def: ['KeyQ', 'KeyE'] },
  { id: 'quickknife', label: 'Quick melee', code: 'KeyV', def: ['KeyV'] },
  { id: 'use', label: 'Inspect · plant · defuse · pick up', code: 'KeyF', def: ['KeyF'] },
  { id: 'buy', label: 'Buy menu / loadout', code: 'KeyB', def: ['KeyB'] },
  { id: 'drop', label: 'Drop the charge', code: 'KeyX', def: ['KeyX'] },
  { id: 'silencer', label: 'Silencer on or off', code: 'KeyT', def: ['KeyT'] },
  { id: 'scores', label: 'Scoreboard', code: 'Tab', def: ['Tab'] },
  { id: 'map', label: 'Big map', code: 'KeyM', def: ['KeyM'] },
  { id: 'chat', label: 'Text chat', code: 'KeyY', def: ['KeyY'] },
  { id: 'help', label: 'Help overlay', code: 'KeyH', def: ['KeyH'] },
  { id: 'back2', label: 'Leave AFK', code: 'Enter', def: ['Enter'] },
];

// keys the browser keeps for itself in a normal window (Ctrl/Meta combos close tabs etc.)
export const RISKY = new Set(['ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight', 'AltLeft', 'AltRight']);

export function loadBinds(stored) {
  const b = {}, saved = (a) => (stored && Array.isArray(stored[a.id]) ? stored[a.id].filter(x => typeof x === 'string').slice(0, 2) : null);
  const taken = new Set(ACTIONS.flatMap(a => saved(a) || []));
  // an action saved with no keys stays that way: its default may belong to something else now. Only an action
  // the save has never heard of gets its defaults, minus any key already in use
  for (const a of ACTIONS) b[a.id] = saved(a) || a.def.filter(c => !taken.has(c));
  return b;
}

// physical code -> logical code
export function buildMap(binds) {
  const m = new Map();
  for (const a of ACTIONS) for (const c of binds[a.id] || []) if (c && !m.has(c)) m.set(c, a.code);
  return m;
}

export function keyName(code) {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'NUM ' + code.slice(6);
  const n = { Space: 'SPACE', ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT', ControlLeft: 'L-CTRL', ControlRight: 'R-CTRL', AltLeft: 'L-ALT', AltRight: 'R-ALT', Tab: 'TAB', Enter: 'ENTER', CapsLock: 'CAPS', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', MetaLeft: 'META', MetaRight: 'META' }[code];
  return n || code.toUpperCase();
}
