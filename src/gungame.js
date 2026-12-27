// GUN GAME: free-for-all up a ladder of guns. Every kill (or every N kills, a host rule) moves you
// to the next gun; the last rung is your melee weapon and a kill with it wins the match. Being knifed
// drops you a rung. Grenades are off; blink stays. Every client applies the same death events, and
// the host's roster re-syncs levels every couple of seconds.
import { WEAPONS } from './config.js';
import { sfx } from './audio.js';

const ORDER = ['smg', 'rifle', 'burst', 'lmg', 'brute', 'autosg', 'shotgun', 'dmr', 'sniper', 'mpistol', 'hcannon', 'pistol', 'knife'];

export class GunGame {
  constructor(game) { this.g = game; }

  get ladder() { return ORDER.filter(w => WEAPONS[w]); }
  get per() { return Math.max(1, this.g.rules.limit || 1); }
  level(p) { return Math.min(p.gg || 0, this.ladder.length - 1); }
  weaponOf(p) { return this.ladder[this.level(p)]; }

  loadout(p) {
    const w = this.weaponOf(p), k = WEAPONS[w].kind;
    return { primary: k === 'primary' ? w : null, secondary: k === 'secondary' ? w : null };
  }
  noNades() { return true; }
  rankKey(p) { return (p.gg || 0) * 1000 + (p.ggK || 0) * 100 + p.kills; }

  onPhase(ph) {
    if (ph === 'warmup') for (const p of this.g.players.values()) { p.gg = 0; p.ggK = 0; }
  }

  // swap a simulated player to their current rung
  _equip(p) {
    const g = this.g, w = this.weaponOf(p);
    if (!p.alive || !g.simulatedHere(p)) return;
    if (w !== 'knife') p.mag[w] = this.g.W(p, w).mag;
    p.reloadUntil = 0;
    if (p.weapon !== w) {
      p.weapon = w; p.nextShot = Math.max(p.nextShot, g.time + 0.25); p.bloom = 0;
      if (p.isLocal) { g.vm.cancelReload(); g.vm.setWeapon(w); }
    }
    if (p.isLocal) g.hud.setSlots(g.ownedWeapons(p));
  }

  onDeath(v, k, msg) {
    const g = this.g;
    if (g.match.phase !== 'play') return;
    const last = this.ladder.length - 1;
    // knifed: drop a rung
    if (k && msg.w === 'knife' && (v.gg || 0) > 0) {
      v.gg--; v.ggK = 0;
      if (v.isLocal) { g.hud.announce('HUMILIATED', `${k.name} got you up close, back to ${WEAPONS[this.weaponOf(v)].name}`); }
      else if (k.isLocal) g.hud.feedText(`You knocked ${v.name} down a rung`, '#ffd60a');
    }
    // suicide (own grenade, fall, ...) also drops a rung
    if ((!k || k === v) && (!msg.k || msg.k === msg.v) && (v.gg || 0) > 0) {
      v.gg--; v.ggK = 0;
      if (v.isLocal) g.hud.announce('SUICIDE', `Back to ${WEAPONS[this.weaponOf(v)].name}`);
    }
    if (!k || k === v) return;
    const wasLast = this.level(k) >= last;
    if (wasLast) {
      // knife kill on the final rung wins it
      if (g.isHost) g._endRound({ winner: k.id });
      return;
    }
    k.ggK = (k.ggK || 0) + 1;
    if (k.ggK >= this.per) {
      k.ggK = 0; k.gg = (k.gg || 0) + 1;
      const w = this.weaponOf(k);
      if (k.isLocal) {
        sfx.levelUp && sfx.levelUp();
        g.hud.notice(this.level(k) >= last ? `Final rung: win with a ${this.g.meleeOf(k).name} kill` : `${WEAPONS[w].name}, gun ${this.level(k) + 1} of ${this.ladder.length}`);
      }
      if (this.level(k) >= last && !k.isLocal) g.hud.feedText(`${k.name} is on the last rung. Stop them!`, k.color);
      this._equip(k);
    }
  }

  onSpawn(p) { this._equip(p); }

  // HUD: rung progress instead of kills
  hudMatch(L) {
    return { myKills: this.level(L) + 1, killLimit: this.ladder.length, killsLabel: 'GUN', leaderValue: (p) => this.level(p) + 1 };
  }
  hudInfo(L) {
    const lad = this.ladder, i = this.level(L);
    return { level: i, total: lad.length, weapon: lad[i], next: lad[i + 1] || null, per: this.per, prog: L.ggK || 0 };
  }

  winner() {
    const ranked = this.g.ranking();
    return ranked[0] ? { winner: ranked[0].id } : null;
  }
}
