// Map vote: when a match ends, everyone who is really playing (never the bots) can tap the map for the next one.
// The host switches it on or off, counts the votes and shares them with the match state, so everybody sees who
// picked what and a new host can carry on if the old one leaves. No votes means the map stays.
import { MAP_LIST, mapAllowed } from './maps/index.js';
import { MATCH } from './config.js';

const TIME = 18, LOCK = 1.6, DONE = 4;   // seconds: length of the break with a vote, when it closes, what is left once everybody has voted

export class MapVote {
  constructor(game, on) { this.g = game; this.on = on !== false; this.clear(); }
  clear() { this.votes = new Map(); this.next = null; }
  get maps() { return MAP_LIST.map(m => m.id).filter(id => mapAllowed(id, this.g.mode)); }
  get active() { return this.on && this.maps.length > 1; }
  get open() { return this.active && this.g.match.phase === 'end' && !this.next; }
  get breakTime() { return this.active ? TIME : MATCH.intermission; }
  voters() { return [...this.g.players.values()].filter(p => !p.isBot && !p.afk); }

  // the local player taps a map; tapping another one moves the vote
  cast(id) {
    const g = this.g; if (!this.open || !this.maps.includes(id)) return false;
    this.votes.set(g.selfId, id);
    if (g.isHost) { if (g.net) g._sendMatch(); } else g.net.send('vote', { m: id }, g.hostId);
    return true;
  }
  // host: a vote from another player
  receive(from, id) {
    const p = this.g.players.get(from);
    if (!this.open || !p || p.isBot || !this.maps.includes(id)) return;
    this.votes.set(from, id); this.g._sendMatch();
  }
  tally() { const n = {}; for (const p of this.voters()) { const v = this.votes.get(p.id); if (v) n[v] = (n[v] || 0) + 1; } return n; }
  _result() {
    const n = this.tally(), top = Math.max(0, ...Object.values(n));
    if (!top) return this.g.mapId;
    const best = Object.keys(n).filter(k => n[k] === top); return best[Math.floor(Math.random() * best.length)];   // a tie is a coin toss
  }
  // host, every frame of the break: hurry up once everybody has voted, then close
  hostTick() {
    const m = this.g.match; if (!this.open) return;
    const v = this.voters(); if (v.length && v.every(p => this.votes.has(p.id))) m.t = Math.min(m.t, DONE);
    if (m.t <= LOCK) { this.next = this._result(); this.g._sendMatch(); }
  }
  setOn(on) { this.on = !!on; if (!on) this.clear(); if (this.g.net && this.g.isHost) this.g._sendMatch(); }

  // travels with the host's match message
  pack() { return { mv: this.on ? 1 : 0, vt: this.g.match.phase === 'end' ? [...this.votes] : undefined, nx: this.next || undefined }; }
  unpack(d) {
    if (d.mv !== undefined) this.on = !!d.mv;
    if (d.ph !== 'end') return;
    if (d.vt) this.votes = new Map(d.vt.filter(x => Array.isArray(x)));
    this.next = this.maps.includes(d.nx) ? d.nx : null;
  }

  // what the round-end screen shows
  view() {
    const g = this.g, all = this.maps, vs = this.voters();
    return {
      on: this.on, many: all.length > 1, host: g.isHost, next: this.next, cur: g.mapId, open: this.open, mine: this.votes.get(g.selfId) || null,
      voted: vs.filter(p => this.votes.has(p.id)).length, of: vs.length,
      maps: all.map(id => ({ id, name: MAP_LIST.find(m => m.id === id).name, dots: vs.filter(p => this.votes.get(p.id) === id).map(p => p.color) })),
    };
  }
}
