// node tools/sound/compare.mjs <out folder>: measures and renders the line-up for the game as it is and for each prototype
import fs from 'node:fs';
import { openRenderer, measure, writeWav } from './render.mjs';
import { LINEUP } from './lineup.mjs';
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const r = await openRenderer(), V = { now: null, a: 'tools/sound/proto-a.js', b: 'tools/sound/proto-b.js' };
for (const [name, [sec, ev]] of Object.entries(LINEUP)) {
  const got = {}; for (const v in V) { got[v] = await r.render(ev.map(e => [...e]), { sec, patch: V[v] }); console.log(name.padEnd(10), v.padEnd(4), JSON.stringify(measure(got[v]))); }
  // same loudness for all versions, so the louder one doesn't win by being louder; never above -1 dB peak
  const m = Object.values(got).map(x => measure(x)), target = Math.min(-16, ...m.map(x => x.lufs - x.peak - 1));
  Object.entries(got).forEach(([v, ch], i) => { const k = 10 ** ((target - m[i].lufs) / 20); writeWav(`${out}/${name}-${v}.wav`, ch.map(c => c.map(x => x * k))); });
}
await r.close();
