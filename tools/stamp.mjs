// Adds a content hash to the stylesheet and game script links in index.html, so browsers never mix an old
// cached file with a new page after an update. Runs at the end of `npm run build`.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url), hash = (f) => createHash('sha1').update(readFileSync(new URL(f, root))).digest('hex').slice(0, 8);
const page = new URL('index.html', root); let html = readFileSync(page, 'utf8');
for (const f of ['style.css', 'dist/game.js']) html = html.replace(new RegExp(`"${f.replace(/[.]/g, '\\.')}(\\?v=[0-9a-f]+)?"`), `"${f}?v=${hash(f)}"`);
writeFileSync(page, html);
