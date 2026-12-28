// SNIPERS ONLY: the bolt-action rifle and a melee weapon, nothing else. Scoring, teams and respawns are those of the
// mode it is built on (`base` in modes.js: free for all or team deathmatch). Everyone keeps their own loadout for later:
// this only decides what is in their hands while the mode runs. Any map that takes FFA or TDM takes this.
import { MELEE } from './config.js';

export const SNIPER = 'sniper';

export class SnipersOnly {
  constructor(game) { this.g = game; }
  loadout() { return { primary: SNIPER, secondary: null }; }
  allowed() { return [SNIPER, ...Object.keys(MELEE)]; }   // what the in-game loadout panel offers
  noNades() { return true; }
}
