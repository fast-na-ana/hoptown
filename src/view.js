// The part of the page you can actually see, in CSS pixels: the one size everything else asks for.
//
// On a computer that is simply the window. On phones it isn't: iPhones can lay a page out bigger than the
// glass (most often in the home-screen app, after turning the phone) and then show only a corner of it, and
// they report half-finished sizes while the screen is still turning. So on touch screens the whole page is
// pinned to the measured visible area (style.css: html.touch body), and it is measured again until it settles.
export const view = { w: window.innerWidth, h: window.innerHeight, x: 0, y: 0, touch: false };

const root = document.documentElement;
const near = (a, b) => Math.abs(a - b) < 2;
let probe = null, onChange = () => {}, timers = [];

// the keyboard covers the page rather than resizing it, so nothing should move while someone is typing
const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(range|checkbox|radio|button)$/.test(a.type))); };

export function fitView() {
  if (!probe) {
    view.w = window.innerWidth; view.h = window.innerHeight; onChange(); return;
  }
  const vv = window.visualViewport;
  const w = vv && !near(vv.width, window.innerWidth) ? Math.round(vv.width) : window.innerWidth;
  const h = vv && !near(vv.height, window.innerHeight) ? Math.round(vv.height) : window.innerHeight;
  if (!w || !h || (typing() && near(w, view.w))) return;
  // how far the visible part sits inside an oversized page; 0 whenever the page fits, whatever the browser claims
  const page = probe.getBoundingClientRect(), off = (o, room) => Math.round(Math.max(0, Math.min(o || 0, room)));
  const x = vv ? off(vv.offsetLeft, page.width - w) : 0, y = vv ? off(vv.offsetTop, page.height - h) : 0;
  if (w === view.w && h === view.h && x === view.x && y === view.y && root.style.getPropertyValue('--bw')) return;
  Object.assign(view, { w, h, x, y });
  const px = { '--bx': x, '--by': y, '--bw': w, '--bh': h, '--vw': w / 100, '--vh': h / 100 };
  for (const k in px) root.style.setProperty(k, px[k] + 'px');
  onChange();
}

const settle = () => { fitView(); timers.forEach(clearTimeout); timers = [60, 200, 450, 900, 1600].map(t => setTimeout(fitView, t)); };

export function watchView(touch, cb) {
  onChange = cb; view.touch = touch;
  if (!touch) { window.addEventListener('resize', fitView); return; }
  probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none;z-index:-1';
  root.appendChild(probe);                                   // outside <body>, so it shows the browser's own idea of the page
  for (const t of ['resize', 'orientationchange', 'pageshow', 'focusout']) window.addEventListener(t, settle);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) settle(); });
  document.addEventListener('fullscreenchange', settle);
  if (window.visualViewport) for (const t of ['resize', 'scroll']) visualViewport.addEventListener(t, settle);
  if (window.ResizeObserver) new ResizeObserver(settle).observe(probe);
  settle();
}
