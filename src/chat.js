// Text chat for online rooms. Messages use the same signed player-to-player channel as the rest of the game (net.js), and the
// name shown is always the sender's own. A team message is only ever sent to teammates.
import { uiSound } from './audio.js';
const $ = (id) => document.getElementById(id);
const MAX = 120, KEEP = 50, STAY = 9000;
// one line, no control or text-direction characters, no towers of accents
const clean = (s) => [...String(s).replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/(\p{M}{3})\p{M}+/gu, '$1').replace(/\s+/g, ' ').trim()].slice(0, MAX).join('');

export class Chat {
  constructor(getGame) {
    this.getGame = getGame; this.isOpen = false; this.team = false; this.times = new Map();
    this.el = $('chat'); this.log = $('chat-log'); this.input = $('chat-in'); this.ch = $('chat-ch');
    $('chat-form').addEventListener('submit', (e) => { e.preventDefault(); this.send(); });
    this.ch.addEventListener('mousedown', (e) => e.preventDefault());   // keeps the cursor in the text box
    this.ch.addEventListener('click', () => this.toggle());
    this.input.addEventListener('blur', () => this.close());
    this.input.addEventListener('input', () => { const g = this.getGame(); if (g) g.input.lastInput = performance.now(); });   // typing isn't AFK
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();                                              // the game must not see what is typed
      if (!e.repeat) this.held = false; else if (this.held) e.preventDefault();   // the key that opened the chat, still held down
      if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) this.toggle(); }
      if (e.code === 'Escape') { e.preventDefault(); this.input.value = ''; this.close(); }
    });
  }
  begin(game, key) {
    this.close(); this.log.textContent = this.input.value = ''; this.times.clear(); $('sb-chat').hidden = !game.net; if (!game.net) return;
    game.net.on('chat', (d, from) => this.receive(d, from));
    if (key) this.line(null, `Press ${key} to chat`);
  }
  open() {
    const g = this.getGame(); if (!g || this.isOpen) return;
    if (!g.net) { g.hud.notice('Chat is for online rooms'); return; }
    this.isOpen = this.held = true; this.el.classList.add('open'); this.paint(); this.input.focus({ preventScroll: true }); this.log.scrollTop = this.log.scrollHeight;
  }
  // a half-typed message stays for next time (Esc throws it away)
  close() { if (!this.isOpen) return; this.isOpen = false; this.closedAt = performance.now(); this.el.classList.remove('open'); this.input.blur(); }
  toggle() { this.team = !this.team; this.paint(); }
  paint() { const g = this.getGame(), teams = !!(g && g.teams); this.ch.hidden = !teams; this.ch.textContent = this.team ? 'Team' : 'All'; this.ch.classList.toggle('team', this.team); }

  send() {
    const g = this.getGame(), m = clean(this.input.value); if (!g || !g.net) return;
    if (m && !this.pace(g.selfId, 5)) { g.hud.notice('Slow down a little'); return; }
    this.input.value = ''; this.close(); if (!m) return;
    const L = g.local, team = !!(this.team && g.teams);
    for (const p of g.players.values()) if (!p.isBot && p !== L && (!team || p.team === L.team)) g.net.send('chat', { m, t: team ? 1 : 0 }, p.id);
    this.line(L, m, team);
  }
  receive(d, from) {
    const g = this.getGame(), p = g && g.players.get(from); if (!p || !d || typeof d.m !== 'string' || g.kicked.has(from)) return;
    const m = clean(d.m.slice(0, 1000)); if (!m || !this.pace(from, 8)) return;
    this.line(p, m, !!d.t); uiSound('tab');
  }
  // at most n messages in 5 seconds
  pace(id, n) { const t = performance.now(), l = (this.times.get(id) || []).filter(x => t - x < 5000); this.times.set(id, l); if (l.length >= n) return false; l.push(t); return true; }

  line(p, text, team) {
    const row = document.createElement('div'), add = (tag, s, cls) => { const e = document.createElement(tag); e.textContent = s; if (cls) e.className = cls; row.appendChild(e); return e; };
    row.className = 'chat-row';
    if (team) add('i', 'Team');
    if (p) add('b', p.name).style.color = this.getGame().displayColor(p);
    add('span', text, p ? '' : 'sys');
    this.log.appendChild(row); while (this.log.children.length > KEEP) this.log.firstChild.remove();
    this.log.scrollTop = this.log.scrollHeight; setTimeout(() => row.classList.add('old'), STAY);
  }
}
