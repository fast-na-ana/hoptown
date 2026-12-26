// What is this running on? 'phone' | 'tablet' | 'pc'.
//
// `touch` only decides whether the on-screen controls appear. `phone` is the strict one: it unlocks aim
// assist and auto-fire, so every clue has to agree (user agent, platform, processor, graphics chip, screen,
// fingers as the main pointer). Anything unsure counts as "not a phone" and simply plays without assists.
// A desktop browser pretending to be a phone still reports its own platform and graphics card, so it fails here.
const DESKTOP_GPU = /nvidia|geforce|quadro|radeon|\bamd\b|intel|iris|\barc\b|direct3d|d3d1|swiftshader|llvmpipe|softpipe|virtualbox|vmware|parallels|basic render|apple m\d/i;

export function detectDevice(gpuName = '') {
  const n = navigator, ua = n.userAgent || '', pl = n.platform || '', mq = (q) => !!(window.matchMedia && matchMedia(q).matches);
  const fingers = n.maxTouchPoints || 0, coarse = mq('(pointer: coarse)');
  const touch = fingers > 0 && coarse;                                   // the main pointer is a finger
  const desktopGpu = DESKTOP_GPU.test(gpuName);
  const desktopOs = /^(win|linux (x86|i\d86|amd64))/i.test(pl) || /windows|cros|x11; linux/i.test(ua) || (/^mac/i.test(pl) && fingers < 2);
  const iphone = /iPhone|iPod/.test(ua) && /^(iPhone|iPod)/.test(pl);
  const ipad = !iphone && (/iPad/.test(ua + pl) || (/^MacIntel/.test(pl) && fingers > 1));
  const android = /Android/.test(ua) && /arm|aarch64/i.test(pl);
  const real = touch && !desktopGpu && !desktopOs;                       // an actual phone or tablet
  const small = Math.min(screen.width, screen.height) <= 540;
  const hinted = n.userAgentData ? n.userAgentData.mobile === true : true;
  const phone = real && fingers >= 2 && small && hinted && (iphone || (android && /Mobile/.test(ua)));
  return { kind: phone ? 'phone' : real && (iphone || ipad || android) ? 'tablet' : 'pc', touch, phone, ios: iphone || ipad, iphone };
}
