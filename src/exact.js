// The same numbers in every browser. Math.sin and its relatives may differ in the last digit from one browser to the next.
// Online, everybody's computer works out everybody's match (see ref.js), and one different digit can grow into a different
// match. So the simulation uses these: the well-known fdlibm formulas, made only of plus, minus, times, divided by and
// square root, which every browser has to get exactly right.
const S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03, S3 = -1.98412698298579493134e-04, S4 = 2.75573137070700676789e-06, S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;
const C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03, C3 = 2.48015872894767294178e-05, C4 = -2.75573143513906633035e-07, C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;
const INV = 6.36619772367581382433e-01, P1 = 1.57079632673412561417e+00, P1T = 6.07710050650619224932e-11;
const ks = (x, y) => { const z = x * x, v = z * x, r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6))); return x - ((z * (0.5 * y - v * r) - y) - v * S1); };
const kc = (x, y) => { const z = x * x, r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6))))), h = 0.5 * z, w = 1 - h; return w + (((1 - w) - h) + (z * r - x * y)); };
// how many quarter turns to take off, and what is left (in two parts, so no digits get lost)
let A = 0, B = 0;
const reduce = (x) => { const n = Math.round(x * INV), r = x - n * P1, w = n * P1T; A = r - w; B = (r - A) - w; return n & 3; };

export function sin(x) { const q = reduce(x), v = q & 1 ? kc(A, B) : ks(A, B); return q & 2 ? -v : v; }
export function cos(x) { const q = reduce(x), v = q & 1 ? ks(A, B) : kc(A, B); return q === 1 || q === 2 ? -v : v; }
export const hypot = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);

const pS0 = 1.66666666666666657415e-01, pS1 = -3.25565818622400915405e-01, pS2 = 2.01212532134862925881e-01, pS3 = -4.00555345006794114027e-02, pS4 = 7.91534994289814532176e-04, pS5 = 3.47933107596021167570e-05;
const qS1 = -2.40339491173441421878e+00, qS2 = 2.02094576023350569471e+00, qS3 = -6.88283971605453293030e-01, qS4 = 7.70381505559019352791e-02, PH = 1.57079632679489655800e+00, PL = 6.12323399573676603587e-17;
const R = (z) => z * (pS0 + z * (pS1 + z * (pS2 + z * (pS3 + z * (pS4 + z * pS5))))) / (1 + z * (qS1 + z * (qS2 + z * (qS3 + z * qS4))));
export function acos(x) {
  if (x >= 1) return 0; if (x <= -1) return Math.PI;
  if (Math.abs(x) < 0.5) return PH - (x - (PL - x * R(x * x)));
  const z = (1 - Math.abs(x)) * 0.5, s = Math.sqrt(z);
  return x < 0 ? Math.PI - 2 * (s + (R(z) * s - PL)) : 2 * (s + R(z) * s);
}
