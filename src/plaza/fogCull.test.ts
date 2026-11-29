import { describe, it, expect } from 'vitest';
import {
  FOG_CULL_HYST, fogCullHidden, beyondFogFar, fogDrawRange, distToPlazaFogFocus, PLAZA_FOG_FOCUS,
  rangeHidden, distToRectXZ, PLAZA_DETAIL_HIDE, PLAZA_DETAIL_SHOW, PLAZA_FARLOD_AT, PLAZA_FARLOD_SHOW,
} from './fogCull';
import { ISLET, isletFogDist } from './islet';

describe('fogCull', () => {
  it('到 fog.far 就藏、退回 fog.far − hyst 才恢復', () => {
    const far = 64;
    expect(fogCullHidden(50, far, false)).toBe(false);
    expect(fogCullHidden(far - 0.1, far, false)).toBe(false);
    expect(fogCullHidden(far, far, false)).toBe(true);
    expect(fogCullHidden(far - FOG_CULL_HYST + 0.1, far, true)).toBe(true); // 還在 hyst 內，維持隱藏
    expect(fogCullHidden(far - FOG_CULL_HYST - 0.1, far, true)).toBe(false);
  });

  it('距離遲滯：細節 50／45、遠景剪影 90／85', () => {
    expect(rangeHidden(49.9, PLAZA_DETAIL_HIDE, PLAZA_DETAIL_SHOW, false)).toBe(false);
    expect(rangeHidden(50, PLAZA_DETAIL_HIDE, PLAZA_DETAIL_SHOW, false)).toBe(true);
    expect(rangeHidden(46, PLAZA_DETAIL_HIDE, PLAZA_DETAIL_SHOW, true)).toBe(true);
    expect(rangeHidden(44.9, PLAZA_DETAIL_HIDE, PLAZA_DETAIL_SHOW, true)).toBe(false);
    expect(rangeHidden(90, PLAZA_FARLOD_AT, PLAZA_FARLOD_SHOW, false)).toBe(true);
    expect(rangeHidden(86, PLAZA_FARLOD_AT, PLAZA_FARLOD_SHOW, true)).toBe(true);
    expect(rangeHidden(84, PLAZA_FARLOD_AT, PLAZA_FARLOD_SHOW, true)).toBe(false);
  });

  it('到矩形最近邊緣的距離', () => {
    const r = { minX: -24, maxX: 24, minZ: -23, maxZ: 15 };
    expect(distToRectXZ(0, 0, r)).toBe(0);
    expect(distToRectXZ(-130, 0, r)).toBe(106);
    expect(distToRectXZ(-27, 19, r)).toBe(5);
  });

  it('沙洲霧裁量到最近邊緣（含棧橋）', () => {
    expect(isletFogDist(ISLET.cx, ISLET.cz)).toBe(0);
    expect(isletFogDist(ISLET.jetX1 + 10, 0)).toBeCloseTo(10);
    expect(isletFogDist(ISLET.cx - ISLET.r - 5, 0)).toBeCloseTo(5);
  });

  it('fogFar 無效時不藏', () => {
    expect(fogCullHidden(999, 0, false)).toBe(false);
    expect(fogCullHidden(999, NaN, true)).toBe(false);
    expect(beyondFogFar(999, 0)).toBe(false);
  });

  it('岸上霧 64：沙洲超出、碼頭船不超出', () => {
    const shoreFog = 64;
    const fromPlaza = distToPlazaFogFocus(PLAZA_FOG_FOCUS.x, PLAZA_FOG_FOCUS.z);
    expect(fromPlaza).toBe(0);
    expect(beyondFogFar(Math.hypot(ISLET.cx, ISLET.cz), shoreFog)).toBe(true);
    expect(beyondFogFar(28, shoreFog)).toBe(false); // 碼頭附近膠筏
  });

  it('海上霧 130：在沙洲上看廣場焦點算被蓋住；開回 -80 看得到', () => {
    const seaFog = 130;
    expect(beyondFogFar(distToPlazaFogFocus(ISLET.cx, ISLET.cz), seaFog)).toBe(true);
    expect(beyondFogFar(distToPlazaFogFocus(-80, 0), seaFog)).toBe(false);
  });

  it('fogDrawRange 不超過霧遠', () => {
    expect(fogDrawRange(200, 64)).toBe(64);
    expect(fogDrawRange(40, 64)).toBe(40);
    expect(fogDrawRange(75, 0)).toBe(75);
  });
});
