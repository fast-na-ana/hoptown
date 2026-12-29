// Networking transports. Trystero (serverless WebRTC via public relays) for real
// multiplayer, and a BroadcastChannel transport for same-browser testing (?local=1).

import { NET } from './config.js';
import { Keys } from './keys.js';

function rid() { return Math.random().toString(36).slice(2, 10); }

class Emitter {
  constructor() { this.handlers = {}; this.joinFns = []; this.leaveFns = []; }
  on(type, fn) { (this.handlers[type] || (this.handlers[type] = [])).push(fn); }
  onJoin(fn) { this.joinFns.push(fn); }
  onLeave(fn) { this.leaveFns.push(fn); }
  _emit(type, data, from) { const hs = this.handlers[type]; if (hs) for (const h of hs) { try { h(data, from); } catch (e) { console.error(e); } } }
  _join(id) { for (const f of this.joinFns) f(id); }
  _leave(id) { for (const f of this.leaveFns) f(id); }

  // ---- signed messages. Everything that steers a match (who hosts, the rules, the score sheet, kicks, ...) is signed by
  // whoever sent it and numbered, so it can't be made up, changed on the way or played back later. PLAIN ones either carry
  // their own signature (the match itself, see ref.js) or prove nothing anyway.
  async _keys(room, opts) { this.keys = new Keys(); this.room = room; this._n = new Map(); this._last = new Map(); this._out = Promise.resolve(); this._in = new Map(); this.selfId = await this.keys.init(opts.idPrefix || 'P'); }
  sign(text) { return this.keys.sign(text); }
  verify(id, text, sig) { return this.keys.verify(id, text, sig); }
  send(t, d, to) {
    if (PLAIN.has(t)) return this._ship(t, d, to);
    const n = (this._n.get(to || '') || 0) + 1; this._n.set(to || '', n); const b = JSON.stringify([t, d === undefined ? null : d, n, to || '', this.room]);
    this._out = this._out.then(() => this.keys.sign(b)).then(s => this._ship('_s', { b, s }, to)).catch(e => console.warn('[net] send', e));
  }
  _got(t, d, from) {
    if (t !== '_s') { if (PLAIN.has(t)) this._emit(t, d, from); return; }
    if (!d || typeof d.b !== 'string' || d.b.length > 400000) return;
    const go = (this._in.get(from) || Promise.resolve()).then(() => this.keys.verify(from, d.b, d.s)).then(ok => {   // one after the other, so they arrive in the order they were sent
      if (!ok) return; const [type, data, n, to, room] = JSON.parse(d.b); if (PLAIN.has(type) || room !== this.room || (to && to !== this.selfId)) return;
      // each one once, and in the order they were sent: if one is missing (relays can mix them up) the ones after it wait a moment
      const key = from + (to ? ' me' : ''), L = this._last.get(key) || { top: n - 1, hold: new Map(), t: 0 }; this._last.set(key, L); if (n <= L.top || L.hold.has(n)) return; L.hold.set(n, [type, data]);
      const out = () => { while (L.hold.has(L.top + 1)) { const m = L.hold.get(++L.top); L.hold.delete(L.top); this._emit(m[0], m[1], from); } if (L.hold.size && !L.t) L.t = setTimeout(() => { L.t = 0; if (L.hold.size) L.top = Math.max(L.top, Math.min(...L.hold.keys()) - 1); out(); }, 300); }; out();
    }).catch(e => console.warn('[net] message', e));
    this._in.set(from, go);
  }
}
const PLAIN = new Set(['in', 'fw', 'ping', 'pong']);

export class LocalNet extends Emitter {
  async connect(room, opts = {}) {
    room = String(room).toUpperCase();
    await this._keys(room, { idPrefix: opts.idPrefix || 'L' });
    this.deaf = performance.now() + (opts.deafMs || 0);   // test hook: ignore everyone for a while
    this.ch = new BroadcastChannel('hoptown-' + room);
    this.peers = new Map(); // id -> lastSeen
    this.ch.onmessage = (e) => {
      const m = e.data;
      if (!m || m.from === this.selfId || performance.now() < this.deaf) return;
      if (m.to && m.to !== this.selfId) return;
      if (!this.peers.has(m.from)) { if (m.t === '_hb' && m.d) this.keys.learn(m.from, m.d).then(ok => { if (ok && !this.peers.has(m.from)) { this.peers.set(m.from, performance.now()); this._join(m.from); } }); return; }
      this.peers.set(m.from, performance.now());
      if (m.t === '_hb') return;
      this._got(m.t, m.d, m.from);
    };
    this.hb = setInterval(() => {
      this.ch.postMessage({ t: '_hb', d: this.keys.pub, from: this.selfId });
      const now = performance.now();
      for (const [id, seen] of this.peers) if (now - seen > 3500) { this.peers.delete(id); this._leave(id); }
    }, 500);
    this.ch.postMessage({ t: '_hb', d: this.keys.pub, from: this.selfId });
    this.status = 'connected';
  }
  _ship(t, d, to) { try { this.ch.postMessage({ t, d, from: this.selfId, to }); } catch { } }
  peerIds() { return [...this.peers.keys()]; }
  info() { return { networks: ['local'], sig: { local: '1/1' }, brokers: '0/0', direct: this.peers.size, relayed: 0, error: '' }; }
  isRelayed() { return false; }
  anyRelayed() { return false; }
  leave() { clearInterval(this.hb); try { this.ch.close(); } catch { } }
}

// Real multiplayer, in two layers:
//  1. Direct WebRTC links. Peers find each other through several independent public signalling
//     networks at once (Nostr relays, MQTT brokers, BitTorrent trackers); whichever introduces two
//     players first wins, and links fail over between networks.
//  2. A relay fallback. Many school / office / campus networks block the direct peer-to-peer
//     connection itself (UDP blocked, client isolation, no NAT hairpin), so two players can see each
//     other but never connect. Every player also joins a room topic on public MQTT brokers over
//     secure WebSockets (two of them on port 443), and any peer without a working direct link gets
//     its game traffic relayed through there instead. Slightly higher latency, but it connects.
// Every player has an app-level id (not any one network's; it is a fingerprint of their key, see keys.js), learnt in a tiny
// handshake per link: "here is my key, sign this for me". So the game sees one peer no matter how many links it has to it,
// and a link really ends at the player it says it does.
const STRATEGIES = [
  ['nostr', () => import('@trystero-p2p/nostr')],
  ['mqtt', () => import('@trystero-p2p/mqtt')],
  ['torrent', () => import('@trystero-p2p/torrent')],
];
const RELAY_BROKERS = [
  'wss://public:public@public.cloud.shiftr.io',      // 443
  'wss://mqtt.eclipseprojects.io:443/mqtt',          // 443
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];
const isOpen = (s) => !!s && (s.readyState === 1 || s.connected === true);
const RELAY_LINK = 'relay:';

class Relay {
  constructor(net, room, urls) { this.net = net; this.urls = urls; this.topic = `hoptown/v3/${room}`; this.brokers = []; this.seq = 0; this.seenA = new Set(); this.seenB = new Set(); }
  async start() {
    const mqtt = (await import('mqtt')).default;
    for (const url of this.urls) {
      let c;
      try { c = mqtt.connect(url, { clean: true, connectTimeout: 8000, reconnectPeriod: 4000, keepalive: 20, queueQoSZero: false, clientId: 'ht' + rid() + rid() }); }
      catch (e) { console.warn('[relay] connect failed', url, e); continue; }
      const b = { url, c, up: false };
      c.on('connect', () => { b.up = true; c.subscribe(this.topic, { qos: 0 }); this.net._relayPresence(); });
      c.on('close', () => { b.up = false; }); c.on('offline', () => { b.up = false; });
      c.on('error', () => { });
      c.on('message', (topic, buf) => { if (topic === this.topic) this._recv(buf); });
      this.brokers.push(b);
    }
  }
  get upCount() { return this.brokers.filter(b => b.up).length; }
  publish(obj) {
    obj.f = this.net.selfId; obj.q = ++this.seq;
    const s = JSON.stringify(obj);
    for (const b of this.brokers) if (b.up) { try { b.c.publish(this.topic, s, { qos: 0 }); } catch { } }
  }
  _recv(buf) {
    let m, s; try { s = typeof buf === 'string' ? buf : new TextDecoder().decode(buf); m = JSON.parse(s); } catch { return; }
    if (!m || !m.f || m.f === this.net.selfId) return;
    // the same message arrives once per broker. (Compared as a whole: by its number alone, a stranger could use up somebody's next one)
    if (this.seenA.has(s) || this.seenB.has(s)) return;
    this.seenA.add(s); if (this.seenA.size > 1500) { this.seenB = this.seenA; this.seenA = new Set(); }
    this.net._onRelay(m);
  }
  stop() { for (const b of this.brokers) { try { b.c.end(true); } catch { } } }
}

export class RtcNet extends Emitter {
  // opts.relays / opts.noP2P are test hooks (a local broker, and a network where WebRTC never connects)
  async connect(room, opts = {}) {
    room = String(room).toUpperCase();
    await this._keys(room, opts);
    this.peers = new Map();      // app id -> { links: Map(linkKey -> true), seen, relaySeen }
    this.linkPeer = new Map();   // linkKey -> app id
    this.links = new Map();      // linkKey -> { s, pid, act } (direct) | { relay: true }
    this.rooms = []; this.mods = {};
    this.up = [];                // signalling networks that joined
    this.errors = {};
    const cfg = { appId: 'hoptown.fast-na-ana.github.io', identity: 'none' };
    if (NET.turn && NET.turn.length) cfg.turnConfig = NET.turn;
    this.relay = new Relay(this, room, opts.relays || RELAY_BROKERS);
    const relayP = this.relay.start().catch(e => console.warn('[relay] unavailable', e));
    const results = await Promise.allSettled((opts.noP2P ? [] : STRATEGIES).map(async ([name, load]) => {
      const mod = await load();
      const r = mod.joinRoom(cfg, `hoptown3-${room}-${name}`);
      const act = r.makeAction('m');
      act.onMessage((m, ctx) => this._onMsg(name, ctx.peerId, act, m));
      r.onPeerJoin(({ peerId }) => this._linkUp(name, peerId, act));
      r.onPeerLeave(({ peerId }) => this._linkDown(name, peerId));
      r.onError?.((e) => { const msg = e && (e.message || e.code || String(e)); this.errors[name] = msg; console.warn(`[net:${name}]`, msg); });
      this.rooms.push(r); this.mods[name] = mod; this.up.push(name);
    }));
    results.forEach((r, i) => { if (r.status === 'rejected') console.warn(`[net:${STRATEGIES[i][0]}] unavailable`, r.reason); });
    await relayP;
    if (!this.up.length && !this.relay.brokers.length) throw new Error('no network reachable');
    this.hb = setInterval(() => this._tick(), 1000);
    this.status = 'connected';
  }
  _tick() {
    const t = performance.now();
    // links where the '_id' handshake hasn't landed yet: say hello again
    for (const [k, l] of this.links) if (!l.relay && !this.linkPeer.has(k)) this._greet(k);
    if (t - (this.lastPresence || 0) > 2000) this._relayPresence();
    for (const [id, p] of this.peers) {
      const rk = RELAY_LINK + id;
      if (p.links.has(rk) && t - (p.relaySeen || 0) > 9000) { p.links.delete(rk); this.links.delete(rk); this.linkPeer.delete(rk); }
      const k = this._bestLink(id);
      if (k && !k.startsWith(RELAY_LINK)) this._sendLink(k, { t: '_hb' });
      if (!p.links.size || t - p.seen > 12000) this._dropPeer(id);
    }
  }
  _relayPresence() { if (this.relay && this.relay.upCount) { this.lastPresence = performance.now(); this.relay.publish({ t: '_rp', d: this.keys.pub }); } }
  _onRelay(m) {
    const id = String(m.f), k = RELAY_LINK + id, t = performance.now();
    if (!this.keys.known.has(id)) { if (m.t === '_rp' && m.d) this.keys.learn(id, m.d).then(ok => { if (ok) this._onRelay(m); }); return; }
    let p = this.peers.get(id); const fresh = !p;
    if (fresh) { p = { links: new Map(), seen: t }; this.peers.set(id, p); }
    if (!p.links.has(k)) { p.links.set(k, true); this.links.set(k, { relay: true }); this.linkPeer.set(k, id); }
    p.relaySeen = t; p.seen = t;
    if (fresh) { this._join(id); this._relayPresence(); }
    if (m.t === '_rp' || m.t === '_hb') return;
    if (m.o && !m.o.includes(this.selfId)) return;          // relayed to someone else
    this._got(m.t, m.d, id);
  }
  _key(s, pid) { return s + ':' + pid; }
  _linkUp(s, pid, act) {
    const k = this._key(s, pid);
    if (!this.links.has(k)) this.links.set(k, { s, pid, act, born: performance.now(), seen: 0 });
    this._greet(k);
  }
  _greet(k) { const l = this.links.get(k); if (!l) return; l.ask = l.ask || rid() + rid(); this._sendLink(k, { t: '_id', d: { i: this.selfId, k: this.keys.pub, r: l.ask } }); }
  _linkDown(s, pid) {
    const k = this._key(s, pid), id = this.linkPeer.get(k);
    this.links.delete(k); this.linkPeer.delete(k);
    const p = id && this.peers.get(id);
    if (p) { p.links.delete(k); if (!p.links.size) this._dropPeer(id); }
  }
  _dropPeer(id) {
    const p = this.peers.get(id); if (!p) return;
    for (const k of p.links.keys()) { this.linkPeer.delete(k); if (k.startsWith(RELAY_LINK)) this.links.delete(k); }
    this.peers.delete(id); this._leave(id);
  }
  _onMsg(s, pid, act, m) {
    if (!m || typeof m !== 'object') return;
    const k = this._key(s, pid);
    if (!this.links.has(k)) this.links.set(k, { s, pid, act, born: performance.now(), seen: 0 });
    this.links.get(k).seen = performance.now();
    const l = this.links.get(k);
    if (m.t === '_id') {   // they show their key and hand me something to sign
      const d = m.d; if (!d || typeof d.r !== 'string' || d.i === this.selfId) return;
      this.keys.learn(String(d.i), d.k).then(async ok => { if (!ok) return; l.says = String(d.i); if (!this.linkPeer.has(k)) this._greet(k); this._sendLink(k, { t: '_pf', d: await this.keys.sign(`link ${d.r} ${d.i} ${this.selfId}`) }); });
      return;
    }
    if (m.t === '_pf') {   // ...and this proves they really own it
      const id = l.says; if (!id || this.linkPeer.get(k) === id) return;
      this.keys.verify(id, `link ${l.ask} ${this.selfId} ${id}`, m.d).then(ok => {
        if (!ok || !this.links.has(k)) return; this.linkPeer.set(k, id); let p = this.peers.get(id); const fresh = !p;
        if (fresh) { p = { links: new Map(), seen: performance.now() }; this.peers.set(id, p); }
        p.links.set(k, true); p.seen = performance.now(); if (fresh) this._join(id);
      });
      return;
    }
    const id = this.linkPeer.get(k);
    if (!id) { if (performance.now() - (l.nag || 0) > 300) { l.nag = performance.now(); this._greet(k); } return; }
    const p = this.peers.get(id); if (p) p.seen = performance.now();
    if (m.t === '_hb') return;
    this._got(m.t, m.d, id);
  }
  // direct links first; the relay only when there is nothing better
  _bestLink(id) {
    const p = this.peers.get(id); if (!p) return null;
    let relay = null;
    const t = performance.now(); let stale = null;
    for (const k of p.links.keys()) {
      const l = this.links.get(k); if (!l) continue;
      if (l.relay) { relay = k; continue; }
      if (t - Math.max(l.seen, l.born) < 5000) return k;     // direct link that is actually delivering
      stale = stale || k;
    }
    return relay || stale;
  }
  _sendLink(k, msg) {
    const l = k && this.links.get(k); if (!l || l.relay) return;
    try { const r = l.act.send(msg, { target: l.pid }); if (r && r.catch) r.catch(() => { }); } catch { }
  }
  _ship(t, d, to) {
    const msg = { t, d };
    if (to) {
      const k = this._bestLink(to);
      if (k && k.startsWith(RELAY_LINK)) this.relay.publish({ t, d, o: [to] }); else this._sendLink(k, msg);
      return;
    }
    const viaRelay = [];
    for (const id of this.peers.keys()) {
      const k = this._bestLink(id); if (!k) continue;
      if (k.startsWith(RELAY_LINK)) viaRelay.push(id); else this._sendLink(k, msg);
    }
    if (viaRelay.length) this.relay.publish({ t, d, o: viaRelay });
  }
  peerIds() { return [...this.peers.keys()]; }
  anyRelayed() { for (const id of this.peers.keys()) if (this.isRelayed(id)) return true; return false; }
  isRelayed(id) { const k = this._bestLink(id); return !!k && k.startsWith(RELAY_LINK); }
  info() {
    const sig = {};
    for (const [name, mod] of Object.entries(this.mods)) {
      const socks = Object.values((mod.getRelaySockets && mod.getRelaySockets()) || {});
      sig[name] = `${socks.filter(isOpen).length}/${socks.length}`;
    }
    let direct = 0, relayed = 0;
    for (const id of this.peers.keys()) { if (this.isRelayed(id)) relayed++; else direct++; }
    return { networks: this.up.slice(), sig, brokers: `${this.relay.upCount}/${this.relay.brokers.length}`, direct, relayed, error: Object.values(this.errors).pop() || '' };
  }
  leave() { clearInterval(this.hb); this.relay && this.relay.stop(); for (const r of this.rooms) { try { r.leave(); } catch { } } }
}
