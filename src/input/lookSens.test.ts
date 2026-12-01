import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { LOOK_SENS, clampLookSens, formatLookSens, lookDelta, filterMouseDelta, lookLockIgnores } from './lookSens';

const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const boat = readFileSync(new URL('../plaza/boats/boatLook.ts', import.meta.url), 'utf8');

describe('桌機視角靈敏度（t2216u）', () => {
  it('同一位移，調低靈敏度會真的轉比較少，下限 0.05 比舊下限 0.3 再低一截', () => {
    const dx = 200;
    const at1 = lookDelta(dx, 1, false, LOOK_SENS.mouseK);
    const at03 = lookDelta(dx, 0.3, false, LOOK_SENS.mouseK);
    const atMin = lookDelta(dx, LOOK_SENS.min, false, LOOK_SENS.mouseK);
    expect(at1).toBeCloseTo(-200 * 0.0022, 8);
    expect(at03).toBeCloseTo(at1 * 0.3, 8);
    expect(atMin).toBeCloseTo(at1 * 0.05, 8);
    expect(Math.abs(atMin)).toBeLessThan(Math.abs(at03));
    expect(Math.abs(at03)).toBeLessThan(Math.abs(at1));
    // 舊滑桿最低只能到 0.3：高 DPI 滑鼠仍會轉太多
    expect(LOOK_SENS.min).toBeLessThanOrEqual(0.05);
    expect(LOOK_SENS.max).toBe(3);
    expect(LOOK_SENS.def).toBe(1);
  });

  it('clamp：非法值回到預設，超出範圍夾住', () => {
    expect(clampLookSens(Number.NaN)).toBe(1);
    expect(clampLookSens(Infinity)).toBe(1);
    expect(clampLookSens(0)).toBe(LOOK_SENS.min);
    expect(clampLookSens(-2)).toBe(LOOK_SENS.min);
    expect(clampLookSens(9)).toBe(LOOK_SENS.max);
    expect(formatLookSens(1)).toBe('1.00×');
    expect(formatLookSens(0.05)).toBe('0.05×');
  });

  it('反轉左右／上下會換方向；觸控係數維持 0.006，比滑鼠鎖定粗', () => {
    expect(lookDelta(100, 1, true, LOOK_SENS.mouseK)).toBeCloseTo(100 * 0.0022, 8);
    expect(lookDelta(100, 1, false, LOOK_SENS.touchK)).toBeCloseTo(-0.6, 8);
    expect(LOOK_SENS.touchK).toBe(0.006);
    expect(LOOK_SENS.mouseK).toBe(0.0022);
    expect(LOOK_SENS.touchK).toBeGreaterThan(LOOK_SENS.mouseK);
    // 空位移或非法係數不轉
    expect(lookDelta(0, 1, false, LOOK_SENS.mouseK)).toBe(0);
    expect(lookDelta(Number.NaN, 1, false, LOOK_SENS.mouseK)).toBe(0);
    expect(lookDelta(10, 1, false, 0)).toBe(0);
  });

  it('單次異常大的 movement 丟掉，正常位移和快速甩鼠（未超門檻）保留', () => {
    expect(filterMouseDelta(40, -12)).toEqual({ x: 40, y: -12 });
    expect(filterMouseDelta(LOOK_SENS.spikePx, 0)).toEqual({ x: LOOK_SENS.spikePx, y: 0 });
    expect(filterMouseDelta(LOOK_SENS.spikePx + 1, 3)).toEqual({ x: 0, y: 0 });
    expect(filterMouseDelta(10, -(LOOK_SENS.spikePx + 50))).toEqual({ x: 0, y: 0 });
    expect(filterMouseDelta(Number.NaN, 4)).toEqual({ x: 0, y: 0 });
    expect(LOOK_SENS.spikePx).toBeGreaterThanOrEqual(1200);
  });

  it('剛進入 pointer lock 的一小段時間忽略位移，之後恢復', () => {
    expect(lookLockIgnores(100, 0)).toBe(false);
    expect(lookLockIgnores(100, 80)).toBe(true);
    expect(lookLockIgnores(100, 100)).toBe(true);
    expect(lookLockIgnores(180, 100)).toBe(false);
    expect(lookLockIgnores(179.9, 100)).toBe(true);
    expect(LOOK_SENS.lockGraceMs).toBe(80);
  });

  it('main／設定／開船都接上同一套靈敏度；觸控路徑仍用 touchK、不加滑鼠跳動過濾', () => {
    expect(main).toMatch(/import \{ LOOK_SENS, clampLookSens, formatLookSens, lookDelta, filterMouseDelta, lookLockIgnores \} from '\.\/input\/lookSens'/);
    expect(main).toMatch(/m\.sens = clampLookSens\(m\.sens\)/);
    // 桌機 pointer lock：每幀套用時乘設定靈敏度（mouseK）
    expect(main).toMatch(/lookDelta\(mx, mix\.sens, !!mix\.invX, LOOK_SENS\.mouseK\)/);
    expect(main).toMatch(/lookDelta\(my, mix\.sens, !!mix\.invY, LOOK_SENS\.mouseK\)/);
    expect(main).toMatch(/filterMouseDelta\(e\.movementX, e\.movementY\)/);
    expect(main).toMatch(/lookLockIgnores\(/);
    // 觸控／環視拖曳：係數仍是 touchK，不用 filterMouseDelta
    expect(main).toMatch(/lookDelta\(lxd, mix\.sens, !!mix\.invX, LOOK_SENS\.touchK\)/);
    expect(main).toMatch(/lookDelta\(lyd, mix\.sens, !!mix\.invY, LOOK_SENS\.touchK\)/);
    expect(main).toMatch(/lookDelta\(dx, mix\.sens, !!mix\.invX, LOOK_SENS\.touchK\)/);
    const touchBlock = main.slice(main.indexOf('if (down.drag) {'), main.indexOf('function release()'));
    expect(touchBlock).toContain('LOOK_SENS.touchK');
    expect(touchBlock).not.toContain('filterMouseDelta');
    expect(touchBlock).not.toContain('LOOK_SENS.mouseK');
    // 設定滑桿下限夠低，並顯示數值
    expect(html).toMatch(/id="v_sens"[^>]*min="0\.05"/);
    expect(html).toMatch(/id="v_sensVal"/);
    expect(main).toMatch(/formatLookSens\(mix\.sens\)/);
    // 開船係數跟岸上同一套
    expect(boat).toMatch(/touchK: LOOK_SENS\.touchK/);
    expect(boat).toMatch(/mouseK: LOOK_SENS\.mouseK/);
    expect(boat).toMatch(/start \+ lookDelta\(/);
  });
});
