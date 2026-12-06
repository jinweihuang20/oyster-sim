/** 釣魚介面整理版面檢查：Playwright 開 fixtures/fish-ui-tidy.html（用真的 style.css），各尺寸、各狀態量元件框，不可重疊、不可超出畫面。截圖只寫到本機暫存，不提交。 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const html = process.env.FIX_HTML ?? pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/fish-ui-tidy.html')).href;
const shotDir = '/tmp/oyster-fish-ui-shots';
mkdirSync(shotDir, { recursive: true });
const VIEWPORTS = [
  { name: '直式390', viewport: { width: 390, height: 844 }, mobile: true },
  { name: '直式360', viewport: { width: 360, height: 640 }, mobile: true },
  { name: '直式430', viewport: { width: 430, height: 932 }, mobile: true },
  { name: '橫式844', viewport: { width: 844, height: 390 }, mobile: true },
  { name: '橫式667', viewport: { width: 667, height: 375 }, mobile: true },
  { name: '橫式568', viewport: { width: 568, height: 320 }, mobile: true },
  { name: '橫式1024', viewport: { width: 1024, height: 711 }, mobile: true },
  { name: '桌機1280', viewport: { width: 1280, height: 800 }, mobile: false },
];
const STATES = [
  ['shore', { toast: true }], ['boat', { note: false, toast: true }], ['fishIdle', { toast: true }],
  ['troll', { toast: true }], ['trollOpen', { toast: true }], ['fight', {}], ['charge', {}],
  ['fishIdle', { surge: false, tip: false, noAp: false }],
];
const fail = [];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({ viewport: vp.viewport, isMobile: vp.mobile, hasTouch: vp.mobile });
    const page = await ctx.newPage();
    await page.goto(html);
    for (const [st, o] of STATES) {
      const r = await page.evaluate(([st, o]) => { window.setState(st, o); return window.measure(); }, [st, o]);
      const label = `${vp.name}/${st}${o.surge === false ? '(無湧現)' : ''} ${r.vw}x${r.vh}`;
      // 開船沒釣魚時，船貨在頂列中間、雷達在左側：這兩個跟堆疊都不能疊
      // 已知、不在這次整理範圍的疊法：短暫的上方提示（toast）可能蓋到狀態卡／雷達；矮螢幕上雷達跟搖桿本來就靠得很近
      const known = h => /toast/.test(h) || /boatRadar × joy|joy × boatRadar/.test(h);
      r.hits = r.hits.filter(h => !known(h));
      if (r.hits.length) fail.push(`${label} 重疊：${r.hits.join('、')}`);
      if (r.off.length) fail.push(`${label} 超出畫面：${r.off.join('、')}`);
      if (!r.hits.length && !r.off.length) console.log('ok', label);
      await page.screenshot({ path: join(shotDir, `${vp.name}-${st}${o.surge === false ? '-ns' : ''}.png`) });
    }
    await ctx.close();
  }
} finally { await browser.close(); }
if (fail.length) { console.error('版面問題：\n' + fail.join('\n')); process.exit(1); }
console.log('全部 OK');
