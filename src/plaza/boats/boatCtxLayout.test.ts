import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** 「動作」選單展開時，碼頭邊的情境鈕（上船開、釣魚、蚵棚那一欄）要讓開，收合就回來 */
const css = readFileSync(fileURLToPath(new URL('../../style.css', import.meta.url)), 'utf8');

describe('情境鈕不疊在動作選單上', () => {
  const rule = css.split('\n').find(l => l.startsWith('body.poseOpen:not(.plazaBoating) #boatUi #boatAct'));
  it('展開動作選單：上船／釣魚（蚵棚欄）藏起來而且不能點', () => {
    expect(rule).toBeTruthy();
    expect(rule).toContain('body.poseOpen:not(.plazaBoating) #boatUi #boatRackBar');
    expect(rule).toMatch(/visibility:hidden!important/);
    expect(rule).toMatch(/pointer-events:none!important/);
  });
  it('只綁在 poseOpen：收合後不受影響；在船上不會藏到開船的按鈕', () => {
    expect(rule!.split('{')[0].split(',').every(sel => sel.includes('body.poseOpen:not(.plazaBoating)'))).toBe(true);
    // 用 visibility（不是 display）：.on 的狀態保留，收合後原位出現
    expect(rule).not.toMatch(/display:none/);
  });
});
