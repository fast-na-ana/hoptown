import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errs=[];
for (const [w, h, name] of [[1850, 970, 'wide'], [800, 900, 'narrow']]) {
  const p = await b.newPage(); await p.setViewport({width:w,height:h}); p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8123/index.html?test&nopreview', {waitUntil:'load'});
  await p.evaluate(async () => { document.querySelector('.navb[data-page="settings"]').click(); document.querySelector('.tab[data-tab="controls"]').click(); document.querySelector('.bind button[data-id="jump"][data-slot="1"]').click(); await new Promise(r => setTimeout(r, 200)); });
  const el = await p.$('#settings-home'); await el.screenshot({ path: `test/shots/binds-${name}.png` });
  await p.close();
}
console.log(errs); await b.close();
