/** 船速 HUD／拋竿收線位置：Playwright 查手機直向、橫向和桌機。截圖只寫到本機暫存，不提交。 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const html = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/boat-spd-hud.html')).href;
const shotDir = '/tmp/oyster-cast-hud-shots';
mkdirSync(shotDir, { recursive: true });

const VIEWPORTS = [
  { name: '手機直向', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, maxRadar: 96 },
  { name: '手機橫向', viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, maxRadar: 96 },
  { name: '桌機', viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, maxRadar: 120 },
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
      else if (r.hits.length) fail.push(`${label} 船速重疊：${r.hits.join('、')}（船速 ${JSON.stringify(r.spd)}）`);
      if (mode === 'drive') {
        if (r.radarHits?.length) fail.push(`${label} 雷達重疊：${r.radarHits.join('、')}`);
        if (r.radarSize && (r.radarSize.w > vp.maxRadar + 1 || r.radarSize.h > vp.maxRadar + 1)) {
          fail.push(`${label} 雷達過大：${r.radarSize.w}x${r.radarSize.h}（上限 ${vp.maxRadar}）`);
        }
        if (r.typo && r.typo !== '7.3 公尺／秒 · 不咬餌') fail.push(`${label} 文案是「${r.typo}」，應為「7.3 公尺／秒 · 不咬餌」`);
      }
      if (r.overflow?.length) fail.push(`${label} 超出畫面：${r.overflow.join('、')}`);
      else console.log('ok', label, '船速', r.spd, '雷達', r.radarSize, '文案', r.typo);
      await page.screenshot({ path: join(shotDir, `${vp.name}-${mode}.png`) });
    }
    const fb = await page.evaluate(() => {
      document.body.classList.add('plazaFishing');
      document.body.classList.remove('drive');
      return window.measureFishBtns();
    });
    const fl = `${vp.name}/釣魚鈕 ${fb.vw}x${fb.vh}`;
    if (!fb.cast || !fb.reel || !fb.fight) fail.push(`${fl}: 找不到拋竿、收線或中魚主按鈕`);
    else if (!fb.same) fail.push(`${fl} 拋竿／收線／中魚主按鈕座標不同：拋竿 ${JSON.stringify(fb.cast)} 收線 ${JSON.stringify(fb.reel)} 中魚 ${JSON.stringify(fb.fight)}`);
    else if (!fb.jerkBelow) fail.push(`${fl} 抽竿沒有排在收線下面：${JSON.stringify({ reel: fb.reel, jerk: fb.jerk })}`);
    else if (!fb.jerkHiddenInFight) fail.push(`${fl} 中魚時抽竿仍看得到，應只隱藏不收掉佔位`);
    else console.log('ok', fl, '拋竿＝收線＝中魚', fb.cast);
    await page.screenshot({ path: join(shotDir, `${vp.name}-cast.png`) });
    await page.evaluate(() => window.showFish?.('reel') || (document.getElementById('fishCast')?.classList.remove('on'), document.getElementById('fishReel')?.classList.add('on'), document.getElementById('fishJerk')?.classList.add('on')));
    await page.screenshot({ path: join(shotDir, `${vp.name}-reel.png`) });
    await page.evaluate(() => {
      document.getElementById('fishCast')?.classList.remove('on');
      document.getElementById('fishReel')?.classList.add('on');
      document.getElementById('fishJerk')?.classList.remove('on');
    });
    await page.screenshot({ path: join(shotDir, `${vp.name}-fight.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
}
if (fail.length) {
  console.error(fail.join('\n'));
  process.exit(1);
}
console.log('boat spd hud: 三個視窗都不重疊，拋竿／收線／中魚主按鈕同位置');
