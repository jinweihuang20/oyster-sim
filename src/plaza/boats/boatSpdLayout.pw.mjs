/** t2220u：用 Playwright 在手機直向、橫向和桌機檢查船速 HUD 不跟右欄／天氣／聊天／頂列重疊。不截圖。 */
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const html = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/boat-spd-hud.html')).href;

const VIEWPORTS = [
  { name: '手機直向', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  { name: '手機橫向', viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true },
  { name: '桌機', viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false },
];

const fail = [];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({
      viewport: vp.viewport,
      isMobile: vp.isMobile,
      hasTouch: vp.hasTouch,
    });
    const page = await ctx.newPage();
    await page.goto(html);
    for (const mode of ['fishing', 'drive']) {
      const r = await page.evaluate((mode) => {
        document.body.classList.toggle('plazaFishing', mode === 'fishing');
        document.body.classList.toggle('drive', mode === 'drive');
        return Object.assign(window.measureBoatSpd(), { mode });
      }, mode);
      const label = `${vp.name}/${mode} ${r.vw}x${r.vh}`;
      if (!r.spd) fail.push(`${label}: 找不到船速 HUD`);
      else if (r.hits.length) fail.push(`${label} 重疊：${r.hits.join('、')}（船速 ${JSON.stringify(r.spd)}）`);
      else console.log('ok', label, '船速', r.spd);
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}
if (fail.length) {
  console.error(fail.join('\n'));
  process.exit(1);
}
console.log('boat spd hud: 三個視窗都不重疊');
