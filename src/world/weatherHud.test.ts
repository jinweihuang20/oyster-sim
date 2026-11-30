import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { weatherHudCorner, settleWxHudPos, WX_HUD_SLOT, WX_HUD_PAD, WX_HUD_OBS_IDS } from '../plaza/plazaWeather';

const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
const session = readFileSync(new URL('../plaza/session.ts', import.meta.url), 'utf8');
const wx = readFileSync(new URL('../plaza/plazaWeather.ts', import.meta.url), 'utf8');

function rule(src: string, start: string): string {
  const i = src.indexOf(start);
  if (i < 0) return '';
  const j = src.indexOf('}', i);
  return j < 0 ? src.slice(i) : src.slice(i, j + 1);
}

const view = { width: 800, height: 400, saRight: 12, saBottom: 8, saTop: 16 };
const hud = { width: 200, height: 24 };
const corner = (o: { left: number; top: number; w: number; h: number }) => ({
  left: o.left, right: o.left + o.w, top: o.top, bottom: o.top + o.h,
});

describe('天氣小字改掛畫面右下角', () => {
  it('掛載位置是廣場根節點右下角，不是 #top', () => {
    expect(WX_HUD_SLOT).toBe('corner');
    expect(wx).toMatch(/placeWeatherHud\([^)]*getElementById\('plazaRoot'\)/);
    expect(wx).toMatch(/weatherHudCorner\(/);
    expect(session).toMatch(/id="pzWx"/);
    expect(css).not.toMatch(/#top #pzWx/);
  });

  it('右下沒有別的東西時，貼齊安全區', () => {
    const p = weatherHudCorner(view, [], hud);
    expect(p.hide).toBe(false);
    expect(p.right).toBe(view.saRight + WX_HUD_PAD);
    expect(p.bottom).toBe(view.saBottom + WX_HUD_PAD);
  });

  it('右下有動作鈕時，疊在按鈕上方', () => {
    // 動作鈕約在右下：bottom = sa+10，高 48
    const pose = corner({ left: 680, top: 334, w: 100, h: 48 });
    const p = weatherHudCorner(view, [pose], hud);
    expect(p.hide).toBe(false);
    expect(p.bottom).toBe(view.height - pose.top + 8);
    expect(p.bottom).toBeGreaterThan(view.saBottom + WX_HUD_PAD);
    // 小字底緣在按鈕頂緣之上
    expect(view.height - p.bottom).toBeLessThanOrEqual(pose.top - 8);
  });

  it('動作＋藥品疊在一起時，跟著整疊往上', () => {
    const pose = corner({ left: 680, top: 334, w: 100, h: 48 });
    const med = corner({ left: 680, top: 278, w: 100, h: 48 });
    const p = weatherHudCorner(view, [pose, med], hud);
    expect(p.hide).toBe(false);
    expect(p.bottom).toBe(view.height - med.top + 8);
  });

  it('半空中的右旋鈕不把小字抬上去', () => {
    const pose = corner({ left: 680, top: 334, w: 100, h: 48 });
    const rot = corner({ left: 740, top: 220, w: 48, h: 48 });
    const p = weatherHudCorner(view, [pose, rot], hud);
    expect(p.hide).toBe(false);
    expect(p.bottom).toBe(view.height - pose.top + 8);
  });

  it('左側搖桿、中間提示不影響右下角', () => {
    const joy = corner({ left: 16, top: 250, w: 130, h: 130 });
    const seat = corner({ left: 300, top: 180, w: 160, h: 80 });
    const p = weatherHudCorner(view, [joy, seat], hud);
    expect(p.hide).toBe(false);
    expect(p.bottom).toBe(view.saBottom + WX_HUD_PAD);
  });

  it('拋竿列在右下時疊在上面；換餌面板佔滿右側就暫時藏起來', () => {
    const bar = corner({ left: 620, top: 250, w: 160, h: 120 });
    const overBar = weatherHudCorner(view, [bar], hud);
    expect(overBar.hide).toBe(false);
    expect(overBar.bottom).toBe(view.height - bar.top + 8);

    const panel = corner({ left: 480, top: 40, w: 300, h: 340 });
    const overPanel = weatherHudCorner(view, [panel], hud);
    expect(overPanel.hide).toBe(true);
  });

  it('量測清單包含釣魚、開船、坐下、藥品窗、聊天等右下元件', () => {
    for (const id of ['poseBtn', 'medBtn', 'medList', 'fishBar', 'fishPanel', 'boatDive', 'boatShell', 'puffBtn', 'seatCard', 'pzChat', 'throwBtn', 'top']) {
      expect(WX_HUD_OBS_IDS).toContain(id);
    }
  });

  it('樣式在右下角完整顯示，不截字、不擋點擊、不用 backdrop-filter', () => {
    const r = rule(css, '#pzWx{');
    expect(r).toMatch(/position:\s*absolute/);
    expect(r).toMatch(/pointer-events:\s*none/);
    expect(r).toMatch(/--sa-right/);
    expect(r).toMatch(/--sa-bottom/);
    expect(r).toMatch(/white-space:\s*nowrap/);
    expect(r).not.toMatch(/text-overflow:\s*ellipsis/);
    expect(r).not.toMatch(/max-width:/);
    expect(r).not.toMatch(/backdrop-filter/);
    expect(r).not.toMatch(/overflow:\s*hidden/);
    expect(css).toMatch(/#pzWx\[data-on="1"\]:not\(\[data-hide="1"\]\)\{display:inline-flex\}/);
    expect(css).toMatch(/#pzWx,#pzNet|#pzWx,#pzCamCluster/);
  });
});

describe('天氣小字定位不要每幀重寫（t2198u）', () => {
  it('差 1 px 的量測抖動不寫 DOM；移動超過 2 px 才更新', () => {
    const a = { right: 22, bottom: 80, hide: false };
    const first = settleWxHudPos(null, a, 0);
    expect(first.write).toBe(true);
    expect(settleWxHudPos(first.pos, { ...a, bottom: 81 }, 0).write).toBe(false);
    expect(settleWxHudPos(first.pos, { ...a, bottom: 83 }, 0).write).toBe(true);
  });

  it('顯示／隱藏要連續同意才換，單幀閃一下不會藏起來', () => {
    let prev = { right: 22, bottom: 80, hide: false };
    let votes = 0;
    for (let i = 0; i < 4; i++) {
      const hide = i % 2 === 0;
      const r = settleWxHudPos(prev, { ...prev, hide }, votes);
      votes = r.votes;
      if (r.write) prev = r.pos;
    }
    expect(prev.hide).toBe(false);

    votes = 0;
    for (let i = 0; i < 3; i++) {
      const r = settleWxHudPos(prev, { ...prev, hide: true }, votes);
      votes = r.votes;
      if (r.write) prev = r.pos;
    }
    expect(prev.hide).toBe(true);
  });

  it('每幀最多只在內容變或每 0.12 秒排一次位置，而且位置沒變不寫 style', () => {
    expect(wx).toContain('settleWxHudPos(');
    expect(wx).toMatch(/layoutAcc >= 0\.12/);
    expect(wx).toMatch(/if \(!settled\.write\) return;/);
  });

  it('還沒排好位置先藏著，排好後用 CSS 變數記住，避免跳回右下角落', () => {
    expect(css).toContain('#pzWx[data-on="1"]:not([data-pos="1"]){visibility:hidden}');
    expect(wx).toContain('writeWxPos(');
    expect(wx).toContain('--pz-wx-bottom');
    expect(wx).toContain('clearWxPos(');
  });
});
