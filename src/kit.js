// What somebody's weapons look like to everyone else: weapon finish, melee weapon and the parts fitted to each gun.
// Looks only. What a shot does is worked out by the player who fires it.
import { GUNS, MELEE } from './config.js';
import { FINISHES } from './cosmetics.js';
import { attOf, attachmentsFor, cleanAtt } from './attachments.js';

const own = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
export const PLAIN_KIT = { f: 'factory', m: 'knife', a: {} };

// small enough to send along with your name: { f: finish, m: melee, a: { rifle: 'comp,long,ext' } }
export function packKit(finish, melee, att) {
  const a = {}; for (const g of GUNS) { const s = Object.values(cleanAtt(g, att && att[g])).join(); if (s) a[g] = s; }
  return { f: finish || 'factory', m: melee || 'knife', a };
}
// ...and back. Anything that doesn't exist is ignored, so a broken or made-up message can't do harm.
export function readKit(k) {
  if (!k || typeof k !== 'object') return PLAIN_KIT;
  const out = { f: FINISHES.some(x => x.id === k.f) ? k.f : 'factory', m: own(MELEE, k.m) ? k.m : 'knife', a: {} }, src = k.a && typeof k.a === 'object' ? k.a : {};
  for (const g of GUNS) {
    if (typeof src[g] !== 'string') continue; const s = {};
    for (const id of src[g].slice(0, 60).split(',')) { const a = attOf(g, id); if (a) s[a.slot] = a.id; }
    const c = cleanAtt(g, s); if (Object.keys(c).length) out.a[g] = c;
  }
  return out;
}

// Bots dress up too. Everything follows from the bot's id, so it looks the same on every screen. Each gun has a few
// ready-made builds to pick from (no silencers or lasers: a bot's shots are always loud).
const seeded = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const pick = (r, list) => list[Math.floor(r() * list.length)];
const BUILDS = {};
for (const g of GUNS) BUILDS[g] = [0, 1, 2].map(n => { const r = seeded(g + n), list = attachmentsFor(g).filter(a => a.id !== 'supp' && a.id !== 'laser'), s = {}; for (let i = 0; i < 2 + n; i++) { const a = pick(r, list); s[a.slot] = a.id; } return cleanAtt(g, s); });
const bots = new Map();
export function botKit(id) {
  let k = bots.get(id); if (k) return k;
  const r = seeded(id); k = { f: r() < 0.35 ? 'factory' : pick(r, FINISHES).id, m: pick(r, ['knife', 'knife', ...Object.keys(MELEE)]), a: {} };
  for (const g of GUNS) if (r() < 0.75) k.a[g] = pick(r, BUILDS[g]);
  if (bots.size > 200) bots.clear(); bots.set(id, k); return k;
}
