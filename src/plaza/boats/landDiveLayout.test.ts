import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { stackActs, ACT_STACK_IDS, actStackSkipLeft } from './boatLogic';
import { WX_HUD_OBS_IDS } from '../plazaWeather';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('右下操作鈕排成同一欄（t2181u／t2182u）', () => {
  it('由下往上一顆接一顆，看不到的不佔位，不會疊', () => {
    const hs = [48, 48, 0, 0, 50, 50, 0, 0, 0, 0, 0, 50];
    const bs = stackActs(hs, 16, 8);
    expect(bs).toEqual([16, 72, -1, -1, 128, 186, -1, -1, -1, -1, -1, 244]);
    const vis = bs.map((b, i) => [b, b + hs[i]]).filter(([b]) => b >= 0);
    for (let i = 1; i < vis.length; i++) expect(vis[i][0]).toBeGreaterThanOrEqual(vis[i - 1][1] + 8);
  });
  it('順序：動作、藥品在最下面，跳水在它們上面，釣魚／蚵棚欄最上面', () => {
    const ix = (id: string) => (ACT_STACK_IDS as readonly string[]).indexOf(id);
    expect(ix('poseBtn')).toBe(0);
    expect(ix('medBtn')).toBeLessThan(ix('boatDive'));
    expect(ix('boatDive')).toBeLessThan(ix('boatChute'));
    expect(ix('boatChute')).toBeLessThan(ix('fishBar'));
    expect(ix('puffBtn')).toBeLessThan(ix('mgFireBtn'));
    expect(ix('mgFireBtn')).toBeLessThan(ix('mgReloadBtn'));
    expect(ix('mgReloadBtn')).toBeLessThan(ix('fishBar'));
    expect(ix('fishBar')).toBeLessThan(ix('boatRackBar'));
  });
  it('站在沙洲／水泥塊上不另外冒「下水」提示；動作選單展開時照原本 CSS', () => {
    const s = src('./plazaBoats.ts');
    expect(s).not.toMatch(/kind: 'dive', label: '下水'/);
    expect(s).toMatch(/poseOpen/);
    expect(src('../../style.css')).toMatch(/body\.poseOpen:not\(\.plazaBoating\) #boatUi #boatDive/);
  });
  it('電腦版：在船上／釣魚時動作、藥品也收起來', () => {
    const css = src('../../style.css');
    for (const sel of ['body.plazaRoam.plazaBoating #medBtn.on', 'body.plazaRoam.plazaFishing #poseBtn.on']) expect(css).toContain(sel);
  });
  it('天氣小字會避開釣魚／蚵棚欄', () => {
    expect(WX_HUD_OBS_IDS).toContain('boatRackBar');
  });
  it('高度取整、bottom 沒變不重寫，避免右下鈕閃爍', () => {
    const boats = src('./plazaBoats.ts');
    expect(boats).toContain('Math.round(r.height)');
    expect(boats).toMatch(/getPropertyValue\('bottom'\) !== v/);
  });
  it('坐下左下格線的藥品不排進右欄；閒逛的藥品要排', () => {
    expect(actStackSkipLeft('medBtn', 'btnsCorner', false)).toBe(true);
    expect(actStackSkipLeft('medBtn', 'btnsL', false)).toBe(true);
    expect(actStackSkipLeft('medBtn', 'btnsL', true)).toBe(false);
    expect(actStackSkipLeft('standBtn', 'btnsCorner', true)).toBe(true);
    expect(actStackSkipLeft('poseBtn', 'btns', true)).toBe(false);
  });
});
