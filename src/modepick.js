// The mode picker: one tray of tiles with a single highlight that glides to whatever you choose. The home page and the
// pause menu (compact) share it. Works with mouse, finger and arrow keys.
import { MODES } from './modes.js';
import { niceName } from './hud.js';

// two solo / team pairs first, so they sit side by side however many columns fit
const UI = {
  ffa: ['<path d="M12 2v5M12 17v5M2 12h5M17 12h5"/><circle cx="12" cy="12" r="5"/>', 'Everyone for themselves'],
  tdm: ['<circle cx="8" cy="8" r="3"/><path d="M2.5 20c0-3.6 2.4-6 5.5-6s5.5 2.4 5.5 6"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.2c3.3-.6 6 1.6 6 5.3"/>', 'Two teams, most kills'],
  snipe: ['<circle cx="12" cy="12" r="8.5"/><path d="M12 1.5v8M12 14.5v8M1.5 12h8M14.5 12h8"/>', 'Scoped rifles, solo'],
  snipetdm: ['<circle cx="8.5" cy="12" r="6"/><path d="M8.5 3v6M8.5 15v6M1 12h4.5M11.5 12h4"/><path d="M15.5 6.1a6 6 0 0 1 0 11.8M20 12h3"/>', 'Scoped rifles, teams'],
  ctf: ['<path d="M5 22V3M5 4h12l-3 4 3 4H5"/>', 'Bring their flag home'],
  plant: ['<circle cx="11" cy="14" r="7"/><path d="M15.5 9l3-3M18 3.5l.8 1.6 1.7.4-1.4 1.1.3 1.7"/>', 'Attack or defend a site'],
  gun: ['<path d="M3 9h16v4h-7l-1 3H8l1-3H6l-1 5H3z"/><path d="M15 9V7M19 17v4M17 19h4"/>', 'A new gun every kill'],
  infect: ['<circle cx="12" cy="13" r="2.2"/><path d="M12 10.8c-2.8-1.4-3.6-5 0-8 3.6 3 2.8 6.6 0 8zM10.1 14.1c.2 3.1-2.6 5.5-7 3.8.8-4.6 4-5.9 7-3.8zM13.9 14.1c-.2 3.1 2.6 5.5 7 3.8-.8-4.6-4-5.9-7-3.8z"/>', 'Survive the horde'],
};
export const MODE_IDS = Object.keys(UI);

export class ModePicker {
  constructor(el, onPick) {
    this.el = el; this.cur = null;
    el.setAttribute('role', 'radiogroup'); el.setAttribute('aria-label', 'Game mode');
    el.innerHTML = '<i class="mglide" aria-hidden="true"></i>' + MODE_IDS.map(m => `<button type="button" role="radio" class="modebtn" data-m="${m}"><svg viewBox="0 0 24 24" aria-hidden="true">${UI[m][0]}</svg><b>${niceName(MODES[m].name)}</b><small>${UI[m][1]}</small></button>`).join('');
    this.glide = el.firstChild; this.btns = [...el.querySelectorAll('button')];
    el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) onPick(b.dataset.m); });
    el.addEventListener('keydown', (e) => {
      const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key]; if (!d) return;
      const seen = this.btns.map(b => ({ b, x: b.offsetLeft, y: b.offsetTop })).sort((p, q) => p.y - q.y || p.x - q.x);   // as laid out, not as written
      const cols = seen.filter(s => s.y === seen[0].y).length, i = seen.findIndex(s => s.b.dataset.m === this.cur), n = seen.length;
      e.preventDefault(); const next = seen[(i + d[0] + d[1] * cols + n) % n].b; next.click(); next.focus();
    });
    new ResizeObserver(() => this._place(false)).observe(el);   // also fires when a hidden menu opens
  }

  set(mode) {
    if (mode === this.cur) return;
    const first = this.cur === null; this.cur = mode;
    for (const b of this.btns) { const on = b.dataset.m === mode; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; }
    this._place(!first);
  }

  _place(move) {
    const b = this.btns.find(x => x.dataset.m === this.cur), g = this.glide; if (!b || !b.offsetWidth) return;
    const x = b.offsetLeft, y = b.offsetTop, dx = Math.abs(x - (this.x ?? x)), dy = Math.abs(y - (this.y ?? y)); this.x = x; this.y = y;
    if (!move) g.style.transition = 'none';
    g.style.width = b.offsetWidth + 'px'; g.style.height = b.offsetHeight + 'px'; g.style.translate = `${x}px ${y}px`;
    if (!move) { void g.offsetWidth; g.style.transition = ''; return; }
    if ((!dx && !dy) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // stretch a touch along the way and settle; a new pick mid-glide carries on from where the highlight is
    const k = 0.05; g.animate([{ scale: '1 1' }, { scale: dx >= dy ? `${1 + k} ${1 - k}` : `${1 - k} ${1 + k}`, offset: 0.35 }, { scale: '1 1' }], { duration: 380, easing: 'ease-out' });
    b.querySelector('svg').animate([{ scale: '1' }, { scale: '.82', offset: 0.25 }, { scale: '1.16', offset: 0.6 }, { scale: '1' }], { duration: 420, easing: 'ease-out' });
  }
}
