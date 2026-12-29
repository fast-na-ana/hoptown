// firestore.rules against the Firestore emulator (needs Java). Run:
//   npx firebase-tools@15 emulators:exec --only firestore --project demo-hoptown "node test/rules-db.mjs"
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, setLogLevel, Timestamp } from 'firebase/firestore';
import { nameKey, nameOk } from '../src/username.js';
setLogLevel('silent');
const env = await initializeTestEnvironment({ projectId: 'demo-hoptown', firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') } });
const as = (uid, provider = 'google.com') => env.authenticatedContext(uid, { firebase: { sign_in_provider: provider } }).firestore();
const guest = env.unauthenticatedContext().firestore();
const K = (c) => 'B' + c.repeat(86);
const claim = (db, uid, name, o = {}) => { const b = writeBatch(db); if (!o.noName) b.set(doc(db, 'usernames', o.key || nameKey(name)), { uid: o.owner || uid, ...o.nameExtra }); if (!o.noProfile) b.set(doc(db, 'profiles', uid), { name, keys: [K('a')], ...o.extra }); return b.commit(); };
const save = (db, uid, data = '{}', extra = {}) => setDoc(doc(db, 'saves', uid), { data, at: serverTimestamp(), ...extra });
let bad = 0, n = 0;
const t = async (what, f) => { n++; try { await f(); console.log('ok   ' + what); } catch (e) { bad++; console.log('FAIL ' + what + ': ' + e.message.slice(0, 200)); } };
const no = (what, f) => t(what, () => assertFails(f())), yes = (what, f) => t(what, () => assertSucceeds(f()));
const A = as('alice'), B = as('bob'), C = as('carol');

await yes('take a free name', () => claim(A, 'alice', 'Swift_Fox'));
await no('taken name', () => claim(B, 'bob', 'Swift_Fox'));
await no('taken name in other case', () => claim(B, 'bob', 'sWIFT_fOX'));
await no('taken name with lookalikes', () => claim(B, 'bob', 'Sw1ft_F0x'));
await no('taken name filed under another key', () => claim(B, 'bob', 'Swift_Fox', { key: 'other' }));
await no('profile without the name', () => claim(B, 'bob', 'Swift_Fox', { noName: true }));
await no('free name without filing it', () => claim(B, 'bob', 'Freename', { noName: true }));
await no('name without a profile', () => claim(B, 'bob', 'Squatter', { noProfile: true }));
await no('second name for the same account', () => claim(A, 'alice', 'Another'));
await no('second name next to the profile', () => setDoc(doc(A, 'usernames', 'another'), { uid: 'alice' }));
await no('name for someone else', () => claim(B, 'carol', 'Forcarol'));
await no('name filed for someone else', () => claim(B, 'bob', 'Bobby', { owner: 'carol' }));
await no('guest takes a name', () => claim(guest, 'x', 'Guesty'));
await no('login that is not Google', () => claim(as('dave', 'password'), 'dave', 'Davey'));
for (const bn of ['ab', 'a'.repeat(17), 'has space', '_lead', 'trail_', 'two__two', 'Zoë', 'Аdmin', 'a.b', 'a-b', '<b>x</b>', 'new\nline', 'abc\n']) { if (nameOk(bn)) { bad++; console.log('FAIL nameOk ' + bn); } await no('name ' + JSON.stringify(bn), () => claim(B, 'bob', bn, { key: nameKey(bn).replace(/[\/]/g, '') })); }
await no('extra field in the name', () => claim(B, 'bob', 'Bobby', { nameExtra: { email: 'x' } }));
await no('extra field in the profile', () => claim(B, 'bob', 'Bobby', { extra: { email: 'x' } }));
await no('six keys', () => claim(B, 'bob', 'Bobby', { extra: { keys: 'abcdef'.split('').map(K) } }));
await no('key too short', () => claim(B, 'bob', 'Bobby', { extra: { keys: ['Babc'] } }));
await no('key that is not text', () => claim(B, 'bob', 'Bobby', { extra: { keys: [{ a: 1 }] } }));
await no('oversized key', () => claim(B, 'bob', 'Bobby', { extra: { keys: ['B' + 'a'.repeat(5000)] } }));
await no('two keys glued into one', () => claim(B, 'bob', 'Bobby', { extra: { keys: [K('a') + ',' + K('b'), K('c'), K('d'), K('e'), K('f')] } }));
await yes('five keys', () => claim(B, 'bob', 'Barn_l0rd', { extra: { keys: 'abcde'.split('').map(K) } }));
await no('rn and m count as the same', () => claim(C, 'carol', 'Bam_lord'));

await yes('guest reads one profile', () => getDoc(doc(guest, 'profiles', 'alice')));
await no('nobody lists profiles', () => getDocs(collection(A, 'profiles')));
await no('nobody lists names', () => getDocs(collection(A, 'usernames')));
await no('guest reads a name', () => getDoc(doc(guest, 'usernames', nameKey('Swift_Fox'))));
await yes('own keys', () => updateDoc(doc(A, 'profiles', 'alice'), { keys: [K('b'), K('a')] }));
await yes('no keys left after signing out', () => updateDoc(doc(A, 'profiles', 'alice'), { keys: [] }));
await no("someone else's keys", () => updateDoc(doc(B, 'profiles', 'alice'), { keys: [K('z')] }));
await no('rename without the name', () => updateDoc(doc(A, 'profiles', 'alice'), { name: 'Barn_l0rd' }));
await no('extra field later', () => updateDoc(doc(A, 'profiles', 'alice'), { admin: true }));
await no("take over someone's name", () => setDoc(doc(B, 'usernames', nameKey('Swift_Fox')), { uid: 'bob' }));
await no("delete someone's name", () => deleteDoc(doc(B, 'usernames', nameKey('Swift_Fox'))));
await no("delete someone's profile", () => deleteDoc(doc(B, 'profiles', 'alice')));
await no('free the name but keep the profile', () => deleteDoc(doc(A, 'usernames', nameKey('Swift_Fox'))));
await no('delete the profile but keep the name', () => deleteDoc(doc(A, 'profiles', 'alice')));

await yes('own save', () => save(A, 'alice', 'x'.repeat(20000)));
await no('second save right away', () => save(A, 'alice'));
await yes('read own save', () => getDoc(doc(A, 'saves', 'alice')));
await no("read someone's save", () => getDoc(doc(B, 'saves', 'alice')));
await no('guest reads a save', () => getDoc(doc(guest, 'saves', 'alice')));
await no("write someone's save", () => save(B, 'alice'));
await no("delete someone's save", () => deleteDoc(doc(B, 'saves', 'alice')));
await no('oversized save', () => save(B, 'bob', 'x'.repeat(20001)));
await no('extra field in a save', () => save(B, 'bob', '{}', { more: 1 }));
await no('save that is not text', () => save(B, 'bob', { a: 1 }));
await no('own clock in a save', () => save(B, 'bob', '{}', { at: Timestamp.fromMillis(0) }));
await no('save without a profile', () => save(C, 'carol'));
await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'saves', 'alice'), { data: '{}', at: Timestamp.fromMillis(Date.now() - 11000) }));
await yes('next save after 10 seconds', () => save(A, 'alice'));
await no('any other collection', () => setDoc(doc(A, 'other', 'x'), { a: 1 }));
await no('anything below a profile', () => setDoc(doc(A, 'profiles/alice/more/x'), { a: 1 }));

await t('two people take the same name at once: exactly one gets it, 10 times', async () => {
  for (let i = 0; i < 10; i++) {
    const r = await Promise.allSettled([claim(as('p' + i), 'p' + i, 'Racer' + i), claim(as('q' + i), 'q' + i, 'rACER' + i)]);
    if (r.filter(x => x.status === 'fulfilled').length !== 1) throw new Error('round ' + i + ' ' + r.map(x => x.status));
  }
});
await yes('delete everything in one go', () => { const b = writeBatch(A); b.delete(doc(A, 'saves', 'alice')); b.delete(doc(A, 'usernames', nameKey('Swift_Fox'))); b.delete(doc(A, 'profiles', 'alice')); return b.commit(); });
await yes('the name is free again', () => claim(C, 'carol', 'swift_fox'));
console.log(`${n - bad} of ${n} passed`);
await env.cleanup(); process.exit(bad ? 1 : 0);
