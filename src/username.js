// Usernames: letters, digits and single underscores in the middle. Two names that differ only in upper and lower case
// or in characters that look the same (O and 0, I, l and 1, rn and m, vv and w) share one key, and a key has one owner.
export const NAME_MIN = 3, NAME_MAX = 16;
export const nameOk = (n) => typeof n === 'string' && n.length >= NAME_MIN && n.length <= NAME_MAX && /^[A-Za-z0-9]+(_[A-Za-z0-9]+)*$/.test(n);
// the same steps in the same order as nameKey() in firestore.rules
export const nameKey = (n) => n.toLowerCase().replace(/0/g, 'o').replace(/[1i]/g, 'l').replace(/rn/g, 'm').replace(/vv/g, 'w');
export function nameProblem(n) {
  if (n.length < NAME_MIN) return `At least ${NAME_MIN} characters.`;
  if (n.length > NAME_MAX) return `At most ${NAME_MAX} characters.`;
  if (/[^A-Za-z0-9_]/.test(n)) return 'Only letters A to Z, digits and underscores.';
  return nameOk(n) ? '' : 'Underscores only go between other characters, one at a time.';
}
