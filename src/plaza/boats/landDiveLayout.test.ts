import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { layDiveStack } from './boatLogic';
import { WX_HUD_OBS_IDS, weatherHudCorner } from '../plazaWeather';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('沙洲／水泥塊上的跳水排進右下那一疊（t2181u）', () => {
  it('直式 390x844：動作 780–828、藥品 724–772 → 跳水在藥品上方 8 px，蚵棚欄再上去', () => {
    const r = layDiveStack(844, [{ top: 780, bottom: 828 }, { top: 724, bottom: 772 }], 50);
    expect(r.dive).toBe(844 - 724 + 8);
    expect(r.rack).toBe(r.dive + 50 + 10);
    // 跳水的頂、底都不碰到藥品
    expect(844 - r.dive).toBeLessThanOrEqual(724 - 8);
  });
  it('半空中的按鈕（離這疊太遠）不算進去', () => {
    const r = layDiveStack(844, [{ top: 780, bottom: 828 }, { top: 300, bottom: 340 }], 50);
    expect(r.dive).toBe(844 - 780 + 8);
  });
  it('右下沒有按鈕：貼底', () => {
    expect(layDiveStack(800, [], 48).dive).toBe(16);
  });
  it('站在沙洲／水泥塊上不再另外冒「下水」提示（只留右下的「跳水」）', () => {
    const s = src('./plazaBoats.ts');
    expect(s).not.toMatch(/kind: 'dive', label: '下水'/);
    expect(s).toMatch(/plazaLandDive/);
    const css = src('../../style.css');
    expect(css).toMatch(/body\.plazaLandDive:not\(\.plazaBoating\) #boatUi #boatDive\{bottom:var\(--ld-dive/);
    expect(css).toMatch(/body\.poseOpen:not\(\.plazaBoating\) #boatUi #boatDive/);
  });
  it('電腦版：在船上／釣魚時動作、藥品也收起來（不疊在跳水／拋竿上）', () => {
    const css = src('../../style.css');
    for (const sel of ['body.plazaRoam.plazaBoating #poseBtn.on', 'body.plazaRoam.plazaBoating #medBtn.on', 'body.plazaRoam.plazaFishing #poseBtn.on', 'body.plazaRoam.plazaFishing #medBtn.on']) expect(css).toContain(sel);
  });
  it('天氣小字會避開蚵棚／釣魚那一欄', () => {
    expect(WX_HUD_OBS_IDS).toContain('boatRackBar');
    // 釣魚鈕在 580–630，跟這一疊沒接上 → 天氣小字擺在疊上方，若會壓到釣魚鈕就藏起來
    const view = { width: 390, height: 844, saRight: 0, saBottom: 0 };
    const obs = [{ left: 282, right: 378, top: 780, bottom: 828 }, { left: 282, right: 378, top: 724, bottom: 772 }, { left: 270, right: 372, top: 666, bottom: 716 }, { left: 270, right: 372, top: 596, bottom: 646 }];
    const w = weatherHudCorner(view, obs, { width: 165, height: 22 });
    const top = 844 - w.bottom - 22;
    expect(w.hide || top >= 646 + 8 || 844 - w.bottom <= 596 - 8).toBe(true);
    expect(w.hide).toBe(false);
    expect(844 - w.bottom).toBeLessThanOrEqual(596 - 8);
  });
});
