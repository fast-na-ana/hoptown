// Who says so? Every player makes a fresh key pair on joining a room, and their player id is a fingerprint of the public
// half. So a signature proves who wrote something, whoever passes it on, and nobody can speak for somebody else: not
// through a public relay, not by claiming their id on a direct link.
const SIG = { name: 'ECDSA', hash: 'SHA-256' }, KIND = { name: 'ECDSA', namedCurve: 'P-256' }, enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))), bytes = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const print = async (raw) => b64(await crypto.subtle.digest('SHA-256', raw)).replace(/[+/=]/g, '').slice(0, 16);

export class Keys {
  // prefix: a test hook, it decides who wins a tie for hosting
  async init(prefix = 'P') {
    if (!globalThis.crypto || !crypto.subtle) throw new Error('online play needs a secure (https) page');
    this.known = new Map(); this.pair = await crypto.subtle.generateKey(KIND, true, ['sign', 'verify']);
    const raw = await crypto.subtle.exportKey('raw', this.pair.publicKey); this.pub = b64(raw); this.id = prefix + await print(raw);
    this.known.set(this.id, this.pair.publicKey); return this.id;
  }
  async sign(text) { return b64(await crypto.subtle.sign(SIG, this.pair.privateKey, enc.encode(text))); }
  async verify(id, text, sig) { const k = this.known.get(id); if (!k) return false; try { return await crypto.subtle.verify(SIG, k, bytes(sig), enc.encode(text)); } catch { return false; } }
  // is this really the key behind that id?
  async learn(id, pub) {
    if (this.known.has(id)) return true;
    try { const raw = bytes(pub), p = await print(raw); if (id.length < 17 || !id.endsWith(p) || id.length > 24) return false; this.known.set(id, await crypto.subtle.importKey('raw', raw, KIND, true, ['verify'])); return true; } catch { return false; }
  }
}
