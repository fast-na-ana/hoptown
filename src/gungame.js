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
  // online: is this the gun they should have, or one they had a moment ago? (`rungs`: from when on which one, by the record)
  refGuns(id, w) { const p = this.g.players.get(id), l = (p && p.rungs) || []; if (!p) return null; if (this.weaponOf(p) === w) return true; for (let i = l.length - 1; i >= 0; i--) { if (this.ladder[l[i][1]] === w) return true; if (l[i][0] < this.g.ref.clock - 600) break; } return null; }
  refOver() { return !!this.won; }
  rankKey(p) { return (p.gg || 0) * 1000 + (p.ggK || 0) * 100 + p.kills; }

  onPhase(ph) {
    if (ph === 'warmup') { this.won = null; for (const p of this.g.players.values()) { p.gg = 0; p.ggK = 0; p.rungs = []; p.wonAt = 0; } }
  }

  // swap a simulated player to their current rung
  _equip(p) {
    const g = this.g, w = this.weaponOf(p);
    if (!p.alive || !g.simulatedHere(p)) return;
    if (g.ref) {
      const t = g.ref.T.get(p.id); if (!t || (t.weapon === w && !t.reloadUntil && (w === 'knife' || t.mag[w] === g.W(p, w).mag))) return;
      g._refRearm(p, w); if (p.isLocal) { g.vm.cancelReload(); g.vm.setWeapon(w); g.hud.setSlots(g.ownedWeapons(p)); } return;
    }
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
    const last = this.ladder.length - 1, enemy = k && k !== v, self = !enemy && (!msg.k || msg.k === msg.v), was = g.ref ? v.ggWas || 0 : v.gg || 0, had = k ? (g.ref ? k.ggWas || 0 : k.gg || 0) : 0;
    if (!g.ref) { this.climb(v, { self, w: msg.w }); if (enemy) this.climb(k, { kill: true, w: msg.w }); }
    // knifed: drop a rung
    if (enemy && msg.w === 'knife' && v.gg < was) {
      if (v.isLocal) { g.hud.announce('HUMILIATED', `${k.name} got you up close, back to ${WEAPONS[this.weaponOf(v)].name}`); }
      else if (k.isLocal) g.hud.feedText(`You knocked ${v.name} down a rung`, '#ffd60a');
    }
    // suicide (own grenade, fall, ...) also drops a rung
    if (self && v.gg < was) {
      if (v.isLocal) g.hud.announce('SUICIDE', `Back to ${WEAPONS[this.weaponOf(v)].name}`);
    }
    if (!enemy) return;
    if (k.wonAt) { if (g.isHost) g._endRound({ winner: this.won }); return; }   // knife kill on the final rung wins it
    if (k.gg > had) {
      const w = this.weaponOf(k);
      if (k.isLocal) {
        sfx.levelUp && sfx.levelUp();
        g.hud.notice(this.level(k) >= last ? `Final rung: win with a ${this.g.meleeOf(k).name} kill` : `${WEAPONS[w].name}, gun ${this.level(k) + 1} of ${this.ladder.length}`);
      }
      if (this.level(k) >= last && !k.isLocal) g.hud.feedText(`${k.name} is on the last rung. Stop them!`, k.color);
      this._equip(k);
    }
  }

  // one more line on somebody's record: up after enough kills, down when knifed or by their own hand
  climb(s, e) {
    const last = this.ladder.length - 1; s.gg = s.gg || 0; s.ggK = s.ggK || 0;
    if (!e.kill) { if (s.gg > 0 && (e.self || e.quit || e.w === 'knife')) { s.gg--; s.ggK = 0; } }
    else if (s.gg >= last) { if (e.w === 'knife' && !s.won) { s.won = e.t || 1; if (!this.g.ref) { s.wonAt = 1; this.won = this.won || s.id; } } }
    else if (++s.ggK >= this.per) { s.ggK = 0; s.gg++; }
  }
  // online: somebody's record was counted again
  moved(p, was) {
    p.ggWas = was; if (p.gg !== was) this._equip(p);
    const w = [...this.g.players.values()].filter(q => q.wonAt).sort((a, b) => a.wonAt - b.wonAt || (a.id < b.id ? -1 : 1))[0]; this.won = w ? w.id : null;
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
    if (this.won && this.g.players.has(this.won)) return { winner: this.won };
    const ranked = this.g.ranking();
    return ranked[0] ? { winner: ranked[0].id } : null;
  }
}
