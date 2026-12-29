// Accounts: sign-in with Google, the username, the player key and progress that follows the account.
// Matches use two functions from here: proof() and check().
// Firebase itself is in cloud.js and only loaded for people who sign in or are signed in.
import { FIREBASE } from './firebase-config.js';
import { profile, mergeSaves, saveText } from './profile.js';
import { nameKey, nameOk } from './username.js';

const params = new URLSearchParams(location.search), here = ['localhost', '127.0.0.1'].includes(location.hostname);
const EMU = here && params.has('emu') ? { host: '127.0.0.1', auth: 9099, firestore: 8080 } : null;   // tests only, never on the real site
const CONFIG = EMU ? { apiKey: 'demo', projectId: 'demo-hoptown', authDomain: 'demo-hoptown.firebaseapp.com' } : FIREBASE;
const REC = 'hoptown.account', MAX_KEYS = 5, MIN = 60000;

const load = () => { try { const r = JSON.parse(localStorage.getItem(REC) || 'null'); return CONFIG && r && typeof r.uid === 'string' && nameOk(r.name) ? { uid: r.uid, name: r.name } : null; } catch { return null; } };
let rec = load();   // { uid, name } while signed in, kept in the browser so the next start needs no waiting
if (rec) profile.use(rec.uid);

const listeners = new Set();
export const account = {
  available: !!CONFIG,
  get uid() { return rec && rec.uid; }, get name() { return rec && rec.name; },
  saved: 'yes',      // 'yes' | 'no' (will be tried again)
  note: '',          // something the player should know, shown on the Profile page
  nameless: false,   // the owner of the game removed the username: pick a new one
  onChange(f) { listeners.add(f); }, touch() { changed(); },
};
const changed = () => { for (const f of listeners) f(account); };
function setRec(r) { rec = r; try { if (r) localStorage.setItem(REC, JSON.stringify(r)); else localStorage.removeItem(REC); } catch { } }

const withTimeout = (p, ms = 20000) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(Object.assign(new Error('timeout'), { code: 'timeout' })), ms); })]).finally(() => clearTimeout(t)); };
let cloudP = null, cloud = null;
export function ready() {   // loads Firebase and looks up who is signed in
  cloudP ||= import('./cloud.js').then(c => { c.init(CONFIG, EMU); cloud = c; return c; }).catch(e => { cloudP = null; throw e; });
  return withTimeout(cloudP.then(async c => { await c.user(); return c; }));
}

// ---------------------------------------------------------------- player key
// ECDSA P-256, made in the browser. The private key can't be exported, not even by this code, and stays in IndexedDB. Each device
// has its own, and the profile lists the public keys of the last five, so a new device never needs an old one.
const ALG = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const mem = new Map();   // uid -> { pair, pub, listed }; also what is left when the browser refuses IndexedDB
function idb(mode, f) {
  return new Promise((ok, no) => {
    const o = indexedDB.open('hoptown', 1); o.onupgradeneeded = () => o.result.createObjectStore('keys'); o.onerror = () => no(o.error);
    o.onsuccess = () => { const d = o.result, t = d.transaction('keys', mode), q = f(t.objectStore('keys')); t.oncomplete = () => { d.close(); ok(q.result); }; t.onerror = t.onabort = () => { d.close(); no(t.error); }; };
  });
}
async function storedKey(uid) {
  if (!mem.has(uid)) { const k = await idb('readonly', s => s.get(uid)).catch(() => null); if (k && !mem.has(uid)) mem.set(uid, k); }
  return mem.get(uid) || null;
}
async function putKey(uid, k) { mem.set(uid, k); await idb('readwrite', s => s.put(k, uid)).catch(() => { }); return k; }
async function dropKey(uid) { mem.delete(uid); await idb('readwrite', s => s.delete(uid)).catch(() => { }); }
async function myKey(uid) {
  const k = await storedKey(uid); if (k) return k;
  const pair = await crypto.subtle.generateKey(ALG, false, ['sign', 'verify']);
  return putKey(uid, { pair, pub: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), listed: false });
}
// put this device's public key in the profile if it isn't there
async function listKey(uid, keys) {
  const k = await myKey(uid);
  if (!keys.includes(k.pub)) await withTimeout(cloud.setKeys(uid, [k.pub, ...keys].slice(0, MAX_KEYS)));
  if (!k.listed) await putKey(uid, { ...k, listed: true });
}

const bytes = (uid, text) => new TextEncoder().encode(`hoptown:1:${uid}:${text}`);

/** Proves who you are: a small object to send along with `text`, or null for guests.
 *  `text` should be something only this match and this player use, or somebody could send your proof as their own. */
export async function proof(text) {
  const r = rec; if (!r) return null;
  try {
    let k = await storedKey(r.uid);
    if (!k || !k.listed) { await withTimeout(boot(), 8000); k = await storedKey(r.uid); }   // first start on this device: the key is still on its way to the profile
    if (!k || !k.listed || rec !== r) return null;
    return { uid: r.uid, key: k.pub, sig: b64(await crypto.subtle.sign(SIG, k.pair.privateKey, bytes(r.uid, String(text)))) };
  } catch { return null; }
}

const known = new Map();   // uid -> { t, p: promise of { name, keys } or null }
async function fetchProfile(uid) {   // plain request, so guests can check others without loading Firebase
  const base = EMU ? `http://${EMU.host}:${EMU.firestore}` : 'https://firestore.googleapis.com';
  const res = await withTimeout(fetch(`${base}/v1/projects/${CONFIG.projectId}/databases/(default)/documents/profiles/${uid}?key=${encodeURIComponent(CONFIG.apiKey)}`, { credentials: 'omit', referrerPolicy: 'strict-origin-when-cross-origin' }), 8000);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('profile ' + res.status);
  const f = (await res.json()).fields, name = f.name.stringValue, keys = (f.keys.arrayValue.values || []).map(v => v.stringValue);
  return nameOk(name) ? { name, keys } : null;
}
function lookup(uid, key) {   // every lookup counts against the free 50,000 a day for everybody together, so each account is asked for once
  const c = known.get(uid);
  if (c && (Date.now() - c.t < MIN || (c.v && c.v.keys.includes(key)))) return c.p;
  const e = { t: Date.now(), v: null };
  e.p = fetchProfile(uid).then(v => (e.v = v), () => { e.t = Date.now() - MIN + 10000; return null; });   // no connection: try again after 10 seconds
  known.delete(uid); known.set(uid, e); if (known.size > 500) known.delete(known.keys().next().value);
  return e.p;
}

/** Checks somebody's proof for `text`. { uid, name } if it was signed by a device of that account, otherwise null.
 *  Also null when the database can't be reached, so treat null as "a guest", not as "a cheater". */
export async function check(proof, text) {
  try {
    if (!CONFIG || !proof || !/^[A-Za-z0-9]{1,128}$/.test(proof.uid) || !/^B[\w-]{86}$/.test(proof.key) || !/^[\w-]{86}$/.test(proof.sig)) return null;
    const { uid, key, sig } = proof;
    const pub = await crypto.subtle.importKey('raw', unb64(key), ALG, false, ['verify']);
    if (!await crypto.subtle.verify(SIG, pub, unb64(sig), bytes(uid, String(text)))) return null;   // first the signature: nonsense never costs a lookup
    const p = await lookup(uid, key);
    return p && p.keys.includes(key) ? { uid, name: p.name } : null;
  } catch { return null; }
}

// ---------------------------------------------------------------- signing in
const copy = (d) => JSON.parse(JSON.stringify(d));
/** Straight from a click, after ready(). Resolves to 'name' (pick a username first), 'guest' (ask about guest progress) or 'done'. */
export async function signIn() {
  const uid = await cloud.signIn(), p = await withTimeout(cloud.profileOf(uid));
  if (!p) return 'name';
  return enter(uid, p.name, p.keys);
}
/** 'taken' or what signIn() returns */
export async function pickName(name) {
  const u = await cloud.user(), key = nameKey(name); if (!u) throw Object.assign(new Error('signed out'), { code: 'signed-out' });
  if (await withTimeout(cloud.nameTaken(key))) return 'taken';
  const k = await myKey(u.uid);
  try { await withTimeout(cloud.claim(u.uid, name, key, [k.pub])); }
  catch (e) {   // somebody was faster, or our own request did arrive but the answer got lost
    const p = await withTimeout(cloud.profileOf(u.uid));
    if (p) return enter(u.uid, p.name, p.keys);
    if (await withTimeout(cloud.nameTaken(key))) return 'taken';
    throw e;
  }
  return enter(u.uid, name, [k.pub]);
}
// no username, no account: take the login away again as well
export async function cancelName() { if (rec) return; if (await cloud.user()) await cloud.deleteLogin().catch(() => cloud.leave()); }

async function enter(uid, name, keys) {
  await listKey(uid, keys);
  const guest = profile.uid ? profile.peek(null) : copy(profile.d), mine = profile.peek(uid), there = await withTimeout(cloud.readSave(uid));
  let d = there, first = false;
  if (mine) d = d ? mergeSaves(d, mine) : mine;
  if (!d) { d = guest; first = true; }   // a new account takes the guest progress along
  setRec({ uid, name }); account.nameless = false; account.note = '';
  profile.use(uid, d); if (first) profile.forget(null);
  live = true; synced = there ? saveText(there) : ''; lastWrite = 0;
  changed(); await sync();
  return !first && guest && guest.xp > profile.d.xp ? 'guest' : 'done';
}
/** The guest progress in this browser is ahead of the account: add it, if the player says it is theirs. */
export const guestSave = () => profile.peek(null);
export function takeGuest() { const g = profile.peek(null); if (!g || !rec) return; const d = mergeSaves(profile.d, { ...g, era: profile.d.era }); profile.forget(null); profile.adopt(d); later(0); }

// ---------------------------------------------------------------- progress
let live = false, synced = '', lastWrite = 0, busy = null, timer = 0, due = 0, fails = 0, played = 0;
const dirty = () => saveText(profile.d) !== synced;
function later(ms) { const t = Date.now() + ms; if (timer && due <= t) return; clearTimeout(timer); due = t; timer = setTimeout(() => { timer = 0; sync(); }, ms); }
// Free writes are limited to 20,000 a day for everybody: save after a match, a minute after changes in the menus and
// every ten minutes in a long match.
profile.onChange(() => {
  const over = profile.d.stats.matches > played; played = profile.d.stats.matches;
  if (rec && live && dirty()) later(over ? 3000 : profile.session ? 10 * MIN : MIN);
});
function sync() { return busy ||= doSync().finally(() => { busy = null; }); }
async function doSync() {
  const r = rec; if (!r || !live || !dirty()) return;
  const wait = lastWrite + 12000 - Date.now(); if (wait > 0) return later(wait);   // the rules allow one save every 10 seconds
  try {
    let out = null;
    await withTimeout(cloud.writeSave(r.uid, (there) => { out = there ? mergeSaves(there, profile.d) : copy(profile.d); return there && saveText(there) === saveText(out) ? null : out; }));
    if (rec !== r) return;
    lastWrite = Date.now(); synced = saveText(out); fails = 0; account.saved = 'yes';
    const now = mergeSaves(out, profile.d); if (saveText(now) !== saveText(profile.d)) profile.adopt(now);
    changed();
  } catch (e) {
    if (rec !== r) return;
    if (GONE.has(e.code)) return expired();
    const turn = e.code === 'permission-denied' && fails++ < 4;   // most likely another device saved within the last 10 seconds
    later(turn ? 11000 + Math.random() * 3000 : Math.min(10 * MIN, 15000 * 2 ** fails++)); if (!turn && account.saved !== 'no') { account.saved = 'no'; changed(); }
  }
}
const GONE = new Set(['auth/user-token-expired', 'auth/invalid-user-token', 'auth/user-disabled', 'auth/user-not-found']);
function expired() {   // the slot stays in the browser, so signing in again brings everything back
  stop(); setRec(null); profile.use(null); account.note = 'You were signed out. Sign in again to get your progress back.'; changed();
}
function deleted(uid) { stop(); setRec(null); profile.use(null); profile.forget(uid); dropKey(uid); account.note = 'This account was deleted.'; changed(); }   // on another device
function stop() { live = false; clearTimeout(timer); timer = 0; account.saved = 'yes'; account.nameless = false; }

// every start while signed in: is the account still there, does the profile know this device, any progress from elsewhere?
let bootP = null, bootFails = 0;
export function boot() { return bootP ||= doBoot().catch(() => { bootP = null; account.saved = 'no'; changed(); if (rec) setTimeout(boot, Math.min(10 * MIN, 30000 * 2 ** bootFails++)); }); }
async function doBoot() {
  const r = rec; if (!r || live) return;
  await ready(); const u = await cloud.user(); if (rec !== r || live) return;
  const p = await withTimeout(cloud.profileOf(r.uid)); if (rec !== r) return;
  if (!u || u.uid !== r.uid) return p ? expired() : deleted(r.uid);
  if (!p) {
    try { await withTimeout(cloud.reload()); } catch (e) { if (GONE.has(e.code)) return deleted(r.uid); throw e; }
    account.nameless = true; return changed();
  }
  if (p.name !== r.name) setRec({ uid: r.uid, name: p.name });
  await listKey(r.uid, p.keys);
  const there = await withTimeout(cloud.readSave(r.uid)); if (!rec || rec.uid !== r.uid || live) return;
  if (there) { const d = mergeSaves(there, profile.d); if (saveText(d) !== saveText(profile.d)) profile.adopt(d); }
  synced = there ? saveText(there) : ''; live = true; account.saved = 'yes'; bootFails = 0; changed(); if (dirty()) later(3000);
}

export async function leaveAccount() {
  const r = rec; if (!r) return;
  await ready(); await boot(); await sync();
  if (live && dirty() && account.saved === 'yes') { await new Promise(ok => setTimeout(ok, Math.max(0, lastWrite + 12100 - Date.now()))); await sync(); }   // just saved: wait for the next turn
  const safe = live && !dirty(), k = await storedKey(r.uid);
  if (k) await withTimeout(cloud.profileOf(r.uid).then(p => p && p.keys.includes(k.pub) && cloud.setKeys(r.uid, p.keys.filter(x => x !== k.pub))), 8000).catch(() => { });
  await cloud.leave(); await dropKey(r.uid);
  stop(); bootP = null; setRec(null); profile.use(null); if (safe) profile.forget(r.uid);   // not saved yet? then it stays here until the next sign-in
  account.note = safe ? '' : 'Your latest progress could not be saved online. It waits in this browser until you sign in again.'; changed();
}
/** Straight from a click, after ready(): Google may have to ask who you are again. */
export async function deleteAccount() {
  const r = rec; if (!r) return;
  if (!cloud.isFresh()) await cloud.confirmUser();
  live = false; clearTimeout(timer); timer = 0;
  try {
    if (busy) await busy.catch(() => { });
    const p = await withTimeout(cloud.profileOf(r.uid));
    await withTimeout(cloud.wipe(r.uid, p && nameKey(p.name))); await withTimeout(cloud.deleteLogin());
  } catch (e) { bootP = null; boot(); throw e; }
  await dropKey(r.uid); stop(); bootP = null; setRec(null); profile.use(null); profile.forget(r.uid); known.delete(r.uid); account.note = 'Your account and everything stored with it are deleted.'; changed();
}

// another tab signed in or out
addEventListener('storage', (e) => {
  if (e.key !== REC) return;
  const r = load(); if ((r && r.uid) === (rec && rec.uid)) { rec = r; return changed(); }
  stop(); bootP = null; rec = r; profile.use(r && r.uid); changed(); if (r) setTimeout(boot, 1000);
});
document.addEventListener('visibilitychange', () => { if (document.hidden && rec && live && dirty() && Date.now() - lastWrite > (profile.session ? 3 : 1) * MIN) sync(); });
addEventListener('online', () => { if (rec) { if (live) later(2000); else boot(); } });
if (rec) (window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(() => boot(), { timeout: 3000 });
