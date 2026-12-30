// Renders a list of timed sfx calls to a WAV with the game's own audio code, faster than real time.
// Used to measure and compare sounds, and to make a soundtrack for a recorded match.
//   import { openRenderer } from './render.mjs'
//   const r = await openRenderer(); await r.render([[0.1, 'shot', 'rifle', null]], { sec: 2, file: 'x.wav' })
// Each event is [seconds, sfx name, ...arguments]. ['@listener', x, y, z, yaw] moves the ears instead,
// ['@ui', kind, step] is a menu sound and ['@stopMusic'] fades the music.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const RATE = 48000;

export async function openRenderer() {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const srv = http.createServer((q, s) => {
    const p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
    if (q.url === '/') { s.setHeader('content-type', 'text/html'); s.end('<!doctype html>'); return; }
    if (!p.startsWith(ROOT + path.sep) || !fs.existsSync(p)) { s.statusCode = 404; s.end(); return; }
    s.setHeader('content-type', 'text/javascript'); s.end(fs.readFileSync(p));
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/`, browser = await chromium.launch();
  return {
    // song: which of the tracks plays when a round ends
    async render(events, { sec, file, song = 0, volume = 0.6, room = 1, ambience = null }) {
      const page = await browser.newPage(); page.on('pageerror', e => console.error(e)); page.on('console', m => m.type() === 'warning' && console.error(m.text()));
      await page.goto(url);
      const b64 = await page.evaluate(async ({ events, sec, song, volume, room, ambience, RATE }) => {
        let now = 0, ctx = null;
        // the game asks for a live context; give it an offline one with a clock we move by hand
        window.AudioContext = function () {
          ctx = new OfflineAudioContext(2, Math.ceil(sec * RATE), RATE);
          Object.defineProperty(ctx, 'state', { get: () => 'running' }); Object.defineProperty(ctx, 'currentTime', { get: () => now }); return ctx;
        };
        performance.now = () => now * 1000;
        const A = await import('/src/audio.js');
        Object.defineProperty(document, 'hidden', { get: () => true });
        A.setVolume(volume); A.setSpace(room); A.initAudio(); if (events.some(e => /win|lose|drawn/i.test(e[1]))) A.musicNow(song); if (ambience) A.setAmbience(ambience);
        for (const [t, name, ...args] of events.sort((a, b) => a[0] - b[0])) { now = t; if (name === '@listener') A.setListener(...args); else if (name === '@ui') A.uiSound(...args); else if (name === '@stopMusic') A.stopMusic(...args); else A.sfx[name](...args); }
        const buf = await ctx.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1), o = new Float32Array(L.length * 2);
        for (let i = 0; i < L.length; i++) { o[i * 2] = L[i]; o[i * 2 + 1] = R[i]; }
        const u = new Uint8Array(o.buffer); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s);
      }, { events, sec, song, volume, room, ambience, RATE });
      await page.close();
      const raw = Buffer.from(b64, 'base64'), d = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
      const L = new Float32Array(d.length / 2), R = new Float32Array(d.length / 2); for (let i = 0; i < L.length; i++) { L[i] = d[i * 2]; R[i] = d[i * 2 + 1]; }
      if (file) writeWav(file, [L, R]);
      return [L, R];
    },
    async close() { await browser.close(); srv.close(); },
  };
}

export function writeWav(file, [L, R], rate = RATE) {
  const b = Buffer.alloc(44 + L.length * 4), q = (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767);
  b.write('RIFF', 0); b.writeUInt32LE(36 + L.length * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(L.length * 4, 40);
  for (let i = 0; i < L.length; i++) { b.writeInt16LE(q(L[i]), 44 + i * 4); b.writeInt16LE(q(R[i]), 46 + i * 4); }
  fs.writeFileSync(file, b);
}

// peak, loudness (K-weighted, loudest 400 ms), audible length (until 40 dB under the peak), stereo width, and energy per band
export function measure([L, R], rate = RATE) {
  const n = L.length, biquad = (x, b0, b1, b2, a1, a2) => { const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; } return y; };
  const kw = (x) => biquad(biquad(x, 1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585), 1, -2, 1, -1.99004745483398, 0.99007225036621);
  const a = kw(L), b = kw(R), W = Math.floor(rate * 0.4); let run = 0, best = 0, peak = 0, side = 0, mid = 0;
  for (let i = 0; i < n; i++) { run += a[i] ** 2 + b[i] ** 2; if (i >= W) run -= a[i - W] ** 2 + b[i - W] ** 2; best = Math.max(best, run); peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); side += (L[i] - R[i]) ** 2; mid += (L[i] + R[i]) ** 2; }
  let first = -1, last = 0; const H = 240;
  for (let i = 0; i + H < n; i += H) { let e = 0; for (let j = 0; j < H; j++) e = Math.max(e, Math.abs(L[i + j]), Math.abs(R[i + j])); if (e > peak * 0.01) { if (first < 0) first = i; last = i + H; } }
  const lp = (x, f) => { const w = 2 * Math.PI * f / rate, c = Math.cos(w), al = Math.sin(w) / 1.4142, a0 = 1 + al; return biquad(x, (1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0, -2 * c / a0, (1 - al) / a0); };
  const M = L.map((x, i) => (x + R[i]) / 2), en = (x) => x.reduce((s, v) => s + v * v, 0), cum = [120, 500, 2000, 6000].map(f => en(lp(M, f))), tot = en(M), bands = [cum[0], cum[1] - cum[0], cum[2] - cum[1], cum[3] - cum[2], tot - cum[3]].map(v => Math.round(Math.max(0, v) / tot * 100));
  // the same loudness through a small speaker (nothing much below 300 Hz)
  const hp = (x) => { const w = 2 * Math.PI * 300 / rate, c = Math.cos(w), al = Math.sin(w) / 1.4142, a0 = 1 + al, f = (v) => biquad(v, (1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, -2 * c / a0, (1 - al) / a0); return f(f(x)); };
  const sa = hp(a), sb = hp(b); let sr = 0, sm = 0; for (let i = 0; i < n; i++) { sr += sa[i] ** 2 + sb[i] ** 2; if (i >= W) sr -= sa[i - W] ** 2 + sb[i - W] ** 2; sm = Math.max(sm, sr); }
  return { small: +(-0.691 + 10 * Math.log10(sm / W)).toFixed(1), peak: +(20 * Math.log10(peak)).toFixed(1), lufs: +(-0.691 + 10 * Math.log10(best / W)).toFixed(1), ms: Math.round((last - Math.max(0, first)) / rate * 1000), width: +(side / (mid + side)).toFixed(3), bands };
}
