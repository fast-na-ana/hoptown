// Computes sounds on a background thread, so preparing them never costs the game a frame (see samples() and music in audio.js)
import { SOUNDS } from './synth.js';
import { render } from './music.js';
onmessage = ({ data: { name, music, variant } }) => {
  let out;
  if (music) { const g = render(music, variant); let r; do r = g.next(); while (!r.done); out = [r.value]; }
  else out = Array.from({ length: SOUNDS[name].v }, (_, i) => { const d = SOUNDS[name].make(i + 1); return { ch: d.ch || [d] }; });
  postMessage({ name, music, variant, out }, out.flatMap(o => o.ch.map(c => c.buffer)));
};
