// Пересобрать запасные картинки static/hero-device.png и static/hero-device-exploded.png
// из самой 3D-модели. Нужен Node.js и Playwright (npm i playwright; npx playwright install chromium).
// Запуск из папки проекта:  python3 -m http.server 8765   и в другом окне:  node tools/render-fallback.js
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const base = process.env.BASE || 'http://localhost:8765/';
  const out = path.join(__dirname, '..', 'static');
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2 });
  await p.setContent(`<!DOCTYPE html><html><head><meta charset="utf-8"><base href="${base}">
    <style>html,body{margin:0;background:transparent;font-family:system-ui,sans-serif}#d{width:900px;height:900px}</style></head>
    <body><div id="d"></div><script src="static/three.min.js"></script><script src="static/hero-device3d.js"></script>
    <script>window.hdev = HeroDevice3D.mount('#d', { status: false, explodeButton: false, autoRotate: false, fallback: '', fallbackExploded: '' });</script></body></html>`);
  await p.waitForTimeout(800);
  if (await p.evaluate(() => hdev.mode) !== 'webgl') throw new Error('WebGL недоступен в этом браузере');
  await p.evaluate(() => hdev.setView(.5, .14));
  await p.waitForTimeout(1500);
  await p.locator('#d').screenshot({ path: path.join(out, 'hero-device.png'), omitBackground: true });
  await p.setViewportSize({ width: 1100, height: 760 });
  await p.evaluate(() => { document.getElementById('d').style.cssText = 'width:1100px;height:760px'; hdev.explode(true); });
  await p.waitForTimeout(3500);
  await p.evaluate(() => hdev.setView(.32, .2));
  await p.waitForTimeout(600);
  await p.locator('#d').screenshot({ path: path.join(out, 'hero-device-exploded.png'), omitBackground: true });
  await b.close();
  console.log('готово:', out);
})();
