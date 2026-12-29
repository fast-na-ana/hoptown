// SNIPERS ONLY: a scoped rifle (bolt-action or semi-automatic, your pick) and a melee weapon, nothing else. Scoring, teams
// and respawns are those of the mode it is built on (`base` in modes.js: free for all or team deathmatch). Everyone keeps
// their own loadout for later: the rifle for this mode is remembered separately, in `scoped`. Any map that takes FFA or
// TDM takes this.
import { MELEE } from './config.js';

export const SNIPER = 'sniper';
export const SCOPED = [SNIPER, 'dmr'];
const valid = (w) => (SCOPED.includes(w) ? w : SNIPER);

export class SnipersOnly {
  constructor(game) { this.g = game; }
  loadout(p) { return { primary: valid(p.scoped), secondary: null }; }
  allowed() { return [...SCOPED, ...Object.keys(MELEE)]; }   // what the in-game loadout panel offers
  pending(p) { return p.scopedNext || null; }
  noNades() { return true; }

  // like any loadout: in your hands right away if you only just spawned, otherwise from the next life
  pick(p, w) {
    const g = this.g; w = valid(w); p.scopedNext = null; if (w === valid(p.scoped)) return;
    if (!p.alive || g.time - (p.spawnT || 0) >= 6 || p.firedSinceSpawn) { p.scopedNext = w; return; }
    p.scoped = w; if (g.ref) { g._refRearm(p, w); if (p.isLocal) { g.vm.cancelReload(); g.vm.setWeapon(w); } return; }
    p.mag[w] = g.W(p, w).mag; p.reloadUntil = 0; p.weapon = w; p.bloom = 0;
    if (p.isLocal) { g.vm.cancelReload(); g.vm.setWeapon(w); }
  }
  beforeSpawn(p) {
    if (p.isBot) p.scoped = Math.random() < 0.3 ? 'dmr' : SNIPER;
    else if (p.scopedNext) p.scoped = p.scopedNext;
    p.scopedNext = null;
  }
}
