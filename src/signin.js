// The account box on the Profile page and the small windows around it: sign in, pick a username, take guest progress
// along, delete the account.
import { account, ready, signIn, pickName, cancelName, takeGuest, guestSave, leaveAccount, deleteAccount } from './account.js';
import { nameProblem, NAME_MAX } from './username.js';
import { levelFromXp } from './cosmetics.js';
import { profile } from './profile.js';

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const G = '<svg class="g" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.3 5.5-4.8 7.2l7.7 6C44.4 38 47 31.8 47 24.6z"/><path fill="#FBBC05" d="M10.5 28.6a14.5 14.5 0 0 1 0-9.2l-8-6.2a24 24 0 0 0 0 21.6z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-8 6.2C6.5 42.6 14.6 48 24 48z"/></svg>';
// an iPhone's home screen app can't get the answer back from Google's window
const IOS_APP = navigator.standalone === true;

let field, guestName = '', box = null, leaving = false;
export function initSignin(el) {
  field = el; guestName = el.value; paintField(); account.onChange(paintField);
}
function paintField() {
  const on = !!account.name;
  if (on) { if (!field.readOnly) guestName = field.value; field.value = account.name; } else if (field.readOnly) field.value = guestName;
  field.readOnly = on; field.title = on ? 'Your username. It belongs to your account' : '';
}

export function accountHtml() {
  const note = account.note ? `<p class="hint note" role="status">${esc(account.note)}</p>` : '';
  if (account.uid) {
    const state = leaving ? 'Signing out…' : account.saved === 'no' ? 'Not saved online yet. The game keeps trying, and your progress is safe in this browser.' : 'Your progress is saved in your account after every match.';
    return `${note}<p class="hint">Signed in as <b>${esc(account.name)}</b>. ${state}</p>
        ${account.nameless ? '<p class="hint note">Your username was removed by the owner of the game. Pick a new one.</p><button type="button" class="btn sm accent" data-acct="name">Pick a username</button>' : ''}
        <button type="button" class="btn sm" data-acct="out"${leaving ? ' disabled' : ''}>Sign out</button>`;
  }
  const guest = `<p class="hint">Playing as a <b>guest</b>. Your progress is saved in this browser only.`;
  if (!account.available) return `${guest} Accounts are coming soon. Until then, back up with a save code.</p>`;
  if (IOS_APP) return `${note}${guest} Signing in doesn't work in the home screen app. Open Hoptown in Safari to use your account.</p>`;
  return `${note}${guest} Sign in to keep it on every device and get your own username.</p>
        <button type="button" class="btn gbtn" data-acct="in">${G}Sign in with Google</button>`;
}

export function onAccountClick(e) {
  const b = e.target.closest('[data-acct]'); if (!b) return false;
  const a = b.dataset.acct;
  if (a === 'in') askSignIn(); else if (a === 'name') askName(); else if (a === 'delete') askDelete();
  else if (a === 'out') { leaving = true; b.disabled = true; b.textContent = 'Signing out…'; leaveAccount().catch(err => { account.note = why(err); }).finally(() => { leaving = false; account.touch(); }); }
  return true;
}

function why(e) {
  const c = (e && e.code) || '';
  if (/popup-closed|cancelled-popup|user-cancelled/.test(c)) return 'The Google window was closed before you finished.';
  if (/popup-blocked/.test(c)) return 'Your browser blocked the Google window. Allow pop-ups for this page, then press the button again.';
  if (/user-mismatch/.test(c)) return 'That is a different Google account. Choose the one you play with.';
  if (/unauthorized-domain|operation-not-allowed|configuration-not-found|api-key/.test(c)) return 'Sign-in is not set up correctly for this website yet.';
  if (/operation-not-supported|web-storage/.test(c)) return 'This browser does not allow signing in here. Open Hoptown in Chrome, Safari, Edge or Firefox.';
  if (/user-disabled/.test(c)) return 'This account was blocked by the owner of the game.';
  if (/resource-exhausted|too-many|quota/.test(c)) return 'Too many people are using accounts right now. Try again later. Your progress stays in this browser.';
  return 'Google could not be reached. Check your connection and try again. You can keep playing as a guest.';
}

// ---------------------------------------------------------------- windows
function show(html, onCancel) {
  if (box) { const old = box; box = null; old.remove(); }
  const d = box = document.createElement('dialog'); d.className = 'panel acct-dlg'; d.innerHTML = html; document.body.append(d);
  d.addEventListener('keydown', (e) => e.stopPropagation());   // Esc closes this window, not the page behind it
  const shut = () => { if (box !== d || d.dataset.busy) return; box = null; d.remove(); if (onCancel) onCancel(); };
  d.addEventListener('cancel', (e) => { e.preventDefault(); shut(); });
  d.querySelectorAll('[data-no]').forEach(b => b.addEventListener('click', shut));
  d.showModal(); return d;
}
const hide = (d) => { if (box === d) box = null; d.remove(); };
const say = (d, text) => { d.querySelector('.msg').textContent = text; };
function busy(d, on, label) {
  if (on) d.dataset.busy = 1; else delete d.dataset.busy;
  d.querySelectorAll('button').forEach(b => { b.disabled = on; }); if (label) say(d, label);
}
const MSG = '<p class="hint msg" role="status"></p>', privacy = '<a href="privacy.html" target="_blank" rel="noopener">Privacy</a>';

// Firebase has to be loaded before the click that opens Google's window, or Safari blocks it
function warm(d, b) { b.disabled = true; say(d, 'Connecting to Google…'); ready().then(() => { b.disabled = false; say(d, ''); }, (e) => { b.disabled = false; b.dataset.cold = 1; say(d, why(e)); }); }
function cold(d, b) { if (!b.dataset.cold) return false; delete b.dataset.cold; warm(d, b); return true; }

function askSignIn() {
  const d = show(`<h2>Sign in</h2>
    <p>Keep your progress on every device, and get a username nobody else can have.</p>
    <p class="hint">Other players only see your username and a random account number. Google also passes on your email address, name and photo. Only the owner of the game could look those up. ${privacy}</p>
    <button type="button" class="btn wide gbtn" data-go>${G}Continue with Google</button><button type="button" class="btn wide" data-no>Not now</button>${MSG}`);
  const b = d.querySelector('[data-go]'); warm(d, b);
  b.addEventListener('click', async () => {
    if (cold(d, b)) return;
    const p = signIn(); busy(d, true, 'Finish signing in in the Google window.');   // first the window, straight from the click
    try { next(await p, d); } catch (e) { busy(d, false); say(d, why(e)); }
  });
}
function next(step, d) { if (step === 'name') askName(); else if (step === 'guest') askGuest(); else hide(d); }

function askName() {
  const start = (field.readOnly ? guestName : field.value).replace(/[^A-Za-z0-9_]/g, '').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, NAME_MAX);
  const d = show(`<form method="dialog"><h2>Pick your username</h2>
    <p>This is the name everybody sees in matches. Nobody else can take it, and <b>you can't change it later</b>.</p>
    <label for="acct-name">Username</label><input id="acct-name" type="text" maxlength="${NAME_MAX}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">
    <p class="hint msg" role="status"></p>
    <button class="btn wide accent" data-go>Take this name</button><button type="button" class="btn wide" data-no>Cancel</button></form>`, () => { cancelName(); });
  const f = d.querySelector('form'), i = d.querySelector('input'), rule = 'Letters, digits and _, 3 to 16 characters.';
  i.value = start; say(d, rule); i.select();
  i.addEventListener('input', () => say(d, i.value ? nameProblem(i.value) || rule : rule));
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); if (d.dataset.busy) return;
    const name = i.value.trim(), bad = nameProblem(name); if (bad) { say(d, bad); i.focus(); return; }
    busy(d, true, 'Checking…');
    try { const s = await pickName(name); if (s === 'taken') { busy(d, false); say(d, `${name} is taken, or looks the same as a name that is. Try another one.`); i.focus(); } else next(s, d); }
    catch (err) { busy(d, false); say(d, why(err)); }
  });
}

function askGuest() {
  const g = guestSave(); if (!g) { if (box) hide(box); return; }
  const d = show(`<h2>Add your guest progress?</h2>
    <p>This browser has guest progress at <b>level ${levelFromXp(g.xp).level}</b>. Your account is at <b>level ${profile.level}</b>.</p>
    <p class="hint">Add it if you played it yourself. Your account keeps the best of both and never loses anything.</p>
    <button type="button" class="btn wide accent" data-go>Add it to my account</button><button type="button" class="btn wide" data-no>Leave it here</button>`);
  d.querySelector('[data-go]').addEventListener('click', () => { takeGuest(); hide(d); });
}

function askDelete() {
  const d = show(`<h2>Delete your account?</h2>
    <p>This deletes your username, your progress and your login, on every device. <b>It can't be undone</b>, and somebody else can then take the name <b>${esc(account.name)}</b>.</p>
    <p class="hint">Google may ask you to sign in once more, to make sure it's you.</p>
    <button type="button" class="btn wide danger" data-go>Delete everything</button><button type="button" class="btn wide" data-no>Keep my account</button>${MSG}`);
  const b = d.querySelector('[data-go]'); warm(d, b);
  b.addEventListener('click', async () => {
    if (cold(d, b)) return;
    const p = deleteAccount(); busy(d, true, 'Deleting…');
    try { await p; hide(d); } catch (e) { busy(d, false); say(d, 'Not deleted yet. ' + why(e)); }
  });
}
