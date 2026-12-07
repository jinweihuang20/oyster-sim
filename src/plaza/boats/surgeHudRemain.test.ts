import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { chromium } from 'playwright-core';
import { nextStripSeg, nextStripText, surgeHudManySegs, surgeHudSeg, surgeHudText, type SurgeState } from './fishSurge';

const dir = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(dir, rel), 'utf8');
const css = read('../../style.css');
const view = read('./surgeView.ts');
const note = read('./surgeNote.ts');

const s = (o: Partial<SurgeState> = {}): SurgeState => ({
  id: 1, kind: 1, phase: 'on', x: 0, z: 0, r: 12, left: 18, max: 40, mul: 3,
  startAt: -60_000, endAt: 372_000, place: '碼頭棧橋外', near: true, manual: false, ...o,
});

describe('湧現細條：倒數與說明拆開，倒數不縮小', () => {
  it('進行中／預告：time 是倒數，desc 是種類與地點；兩場並存各自有倒數', () => {
    const on = s();
    expect(surgeHudSeg(on, 0)).toEqual({ desc: '小魚群（咬餌超快）・碼頭棧橋外　魚群 18／40', time: '剩 6:12' });
    expect(surgeHudText(on, 0)).toBe(`${surgeHudSeg(on, 0)!.desc}　${surgeHudSeg(on, 0)!.time}`);
    const w = s({ phase: 'warn', startAt: 45_000, endAt: 525_000, left: 40 });
    expect(surgeHudSeg(w, 0)).toEqual({ desc: '小魚群（咬餌超快）・碼頭棧橋外', time: '0:45 後開始' });
    const dual = surgeHudManySegs([
      s({ id: 1, kind: 2, place: '外海中段偏南', left: 18, max: 25 }),
      s({ id: 2, kind: 3, place: '碼頭棧橋外', left: 8, max: 15, endAt: 267_000, manual: true }),
    ], 0);
    expect(dual).toEqual([
      { desc: '大魚覓食・外海中段偏南　魚群 18／25', time: '剩 6:12' },
      { desc: '巨物出沒・碼頭棧橋外　魚群 8／15', time: '剩 4:27' },
    ]);
  });
  it('下一波細條把 HH:mm 放到 time，其餘當可省略的說明', () => {
    const now = new Date(2026, 11, 6, 21, 50).getTime();
    const at = new Date(2026, 11, 6, 22, 0).getTime();
    expect(nextStripText({ at, kind: 3 }, now)).toBe('下一波 22:00 巨物出沒');
    expect(nextStripSeg({ at, kind: 3 }, now)).toEqual({ desc: '下一波 巨物出沒', time: '22:00' });
    expect(nextStripSeg({ at, kind: 0 }, now)).toEqual({ desc: '下一波魚群', time: '22:00' });
    expect(nextStripSeg({ at: now, kind: 2 }, now)?.time).toBe('');
    expect(nextStripSeg({ at: now, kind: 2 }, now)?.desc).toBe('魚群快到了');
    expect(nextStripSeg(null, now)).toBeNull();
  });
  it('畫面用 .surgeHudTime／.fsRemain 且 flex-shrink:0、nowrap；說明才省略；沒有毛玻璃或持續動畫', () => {
    expect(view).toContain('fillSurgeHudSegs');
    expect(view).toContain("tm.className = 'surgeHudTime'");
    expect(view).toContain('surgeHudManySegs');
    expect(note).toContain("head.className = 'fsHead'");
    expect(note).toContain("rem.className = 'fsRemain'");
    expect(note).not.toContain('rem.hidden = true');
    expect(css).toContain('#surgeHud.on{display:flex}');
    expect(css).toContain('#surgeHud .surgeHudDesc{min-width:0;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}');
    expect(css).toContain('#surgeHud .surgeHudTime,#surgeHud .surgeHudSep{flex:0 0 auto;flex-shrink:0;white-space:nowrap}');
    expect(css).toContain('html body #overlay.gate.panel.show .gFish .fsRemain{');
    expect(css).toContain('.gFish .fsRemain{\n  flex:0 0 auto;flex-shrink:0;white-space:nowrap;\n}');
    expect(css).toContain("html body #overlay.gate.panel.show .gFish .gmTx small#oFishSub{display:flex!important}");
    const hud = css.match(/\n#surgeHud\{[^}]+\}/)?.[0] ?? '';
    expect(hud).not.toMatch(/backdrop-filter|animation:/);
    expect(css).toMatch(/@media \(max-width:540px\)\{#surgeHud \.surgeHudFx\{display:none\}\}/);
  });
});

const VIEWPORTS = [
  { name: '320x568', width: 320, height: 568, mobile: true },
  { name: '360x640', width: 360, height: 640, mobile: true },
  { name: '375x667', width: 375, height: 667, mobile: true },
  { name: '390x664', width: 390, height: 664, mobile: true },
  { name: '844x390', width: 844, height: 390, mobile: true },
];
const CASES: [string, string][] = [
  ['warn', 'walk'],
  ['active', 'walk'],
  ['next', 'walk'],
  ['dual', 'walk'],
  ['active', 'boat'],
  ['active', 'fishing'],
  ['active', 'stkEnd'],
  ['dual', 'stkEnd'],
  ['warn', 'fishing'],
  ['next', 'boat'],
];

describe('湧現倒數在窄螢幕量得到、不被裁切', () => {
  it('真瀏覽器：各尺寸、各狀態的倒數在畫面內，且不被父層裁切（scrollWidth ≤ clientWidth）', async () => {
    const html = pathToFileURL(join(dir, 'fixtures/surge-hud-remain.html')).href;
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const fail: string[] = [];
    try {
      for (const vp of VIEWPORTS) {
        const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile });
        const page = await ctx.newPage();
        await page.goto(html);
        for (const [state, stack] of CASES) {
          const r = await page.evaluate(([state, stack]) => {
            (window as any).setCase(state, stack);
            return (window as any).measure();
          }, [state, stack]) as { vw: number; vh: number; items: any[] };
          const label = `${vp.name}/${state}+${stack}`;
          if (!r.items.length) fail.push(`${label} 沒有倒數元素`);
          for (const it of r.items) {
            if (it.hidden) { fail.push(`${label} ${it.name}（${it.text}）被隱藏`); continue; }
            if (!it.inView) fail.push(`${label} ${it.name}（${it.text}）超出畫面 ${JSON.stringify(it.r)} / ${r.vw}x${r.vh}`);
            if (!it.inParent) fail.push(`${label} ${it.name}（${it.text}）被父層裁切 ${JSON.stringify(it.r)}`);
            if (!it.noSelfClip) fail.push(`${label} ${it.name}（${it.text}）自身裁切 scroll=${it.scrollWidth} client=${it.clientWidth}`);
          }
        }
        await ctx.close();
      }
    } finally { await browser.close(); }
    expect(fail, fail.join('\n')).toEqual([]);
  }, 120_000);
});
