// Everything that needs Firebase. account.js loads this file only for people who sign in, so guests never download it
// or contact Google. "firestore/lite" is the small version without live updates, which the game doesn't need.
import { initializeApp } from 'firebase/app';
import { initializeAuth, connectAuthEmulator, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver, GoogleAuthProvider, signInWithPopup, reauthenticateWithPopup, signOut, deleteUser } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, getDoc, updateDoc, writeBatch, runTransaction, serverTimestamp } from 'firebase/firestore/lite';

let auth, db;
export function init(config, emulator) {
  const app = initializeApp(config);
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence], popupRedirectResolver: browserPopupRedirectResolver });
  db = getFirestore(app);
  if (emulator) { connectAuthEmulator(auth, `http://${emulator.host}:${emulator.auth}`, { disableWarnings: true }); connectFirestoreEmulator(db, emulator.host, emulator.firestore); }
}
const google = () => { const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return p; };
const D = (col, id) => doc(db, col, id);

// who is signed in here, once Firebase has looked it up
export async function user() { await auth.authStateReady(); return auth.currentUser; }
// A pop-up, not a redirect: on a site outside Firebase's own domain, Safari and Firefox (and Chrome) block the storage a
// redirect needs. The call has to come straight from a click, or the browser blocks the window.
export const signIn = async () => (await signInWithPopup(auth, google())).user.uid;
export const leave = () => signOut(auth);
// Google wants a recent sign-in before a login can be deleted
export const isFresh = () => !!auth.currentUser && Date.now() - Date.parse(auth.currentUser.metadata.lastSignInTime) < 240000;
export const confirmUser = () => reauthenticateWithPopup(auth.currentUser, google());
export const reload = () => auth.currentUser.reload();
export const deleteLogin = () => deleteUser(auth.currentUser);

export async function profileOf(uid) { const s = await getDoc(D('profiles', uid)); return s.exists() ? s.data() : null; }
export async function nameTaken(key) { return (await getDoc(D('usernames', key))).exists(); }
export function claim(uid, name, key, keys) { const b = writeBatch(db); b.set(D('usernames', key), { uid }); b.set(D('profiles', uid), { name, keys }); return b.commit(); }
export const setKeys = (uid, keys) => updateDoc(D('profiles', uid), { keys });
export async function readSave(uid) { const s = await getDoc(D('saves', uid)); return s.exists() ? JSON.parse(s.data().data) : null; }
// Read, combine and write as one step, so two devices can't overwrite each other. combine(cloud) returns the new
// progress, or null when there is nothing new to write.
export function writeSave(uid, combine) {
  return runTransaction(db, async (t) => {
    const s = await t.get(D('saves', uid)), d = combine(s.exists() ? JSON.parse(s.data().data) : null);
    if (d) t.set(D('saves', uid), { data: JSON.stringify(d), at: serverTimestamp() });
  });
}
export function wipe(uid, key) {
  const b = writeBatch(db); b.delete(D('saves', uid)); if (key) { b.delete(D('usernames', key)); b.delete(D('profiles', uid)); }
  return b.commit();
}
