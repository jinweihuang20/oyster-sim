import { describe, it, expect } from 'vitest';
import { PLAZA_LOOK, clampTpPitch, plazaTpOrbit, plazaCamFloorY } from './plazaLook';
import { BOAT_LOOK } from '../plaza/boats/boatLook';

describe('廣場走路鏡頭上下範圍', () => {
  it('比以前寬：往上看（負 tpPitch）和更俯看都可以，有上下限', () => {
    expect(PLAZA_LOOK.tpMin).toBeLessThan(0.05);
    expect(PLAZA_LOOK.tpMax).toBeGreaterThan(1.1);
    expect(clampTpPitch(-9)).toBe(PLAZA_LOOK.tpMin);
    expect(clampTpPitch(9)).toBe(PLAZA_LOOK.tpMax);
    expect(clampTpPitch(NaN)).toBe(0.41);
  });

  it('原本的範圍內鏡頭跟以前一樣（不抬頭）', () => {
    for (const p of [0.05, 0.41, 0.8, 1.1]) {
      const o = plazaTpOrbit(p);
      expect(o.el).toBeCloseTo(p);
      expect(o.lookUp).toBe(0);
    }
  });

  it('往下滑到底：抬頭仰角跟船上上限一樣，鏡頭不會跑到人下面太多', () => {
    const o = plazaTpOrbit(PLAZA_LOOK.tpMin);
    expect(o.lookUp).toBeCloseTo(BOAT_LOOK.max);
    expect(o.el).toBe(PLAZA_LOOK.orbitElMin);
    expect(plazaTpOrbit(-0.2).lookUp).toBeGreaterThan(0);
    expect(plazaTpOrbit(-0.2).lookUp).toBeLessThan(o.lookUp);
  });

  it('鏡頭不鑽進地板', () => {
    expect(plazaCamFloorY(-0.3, 0)).toBe(PLAZA_LOOK.camFloor);
    expect(plazaCamFloorY(2, 0)).toBe(2);
    expect(plazaCamFloorY(1, 1.2)).toBeCloseTo(1.2 + PLAZA_LOOK.camFloor);
  });

  it('第一人稱往上可以看到跟船上一樣高', () => {
    expect(PLAZA_LOOK.fpUp).toBe(BOAT_LOOK.max);
    expect(PLAZA_LOOK.fpDown).toBeLessThan(-1.05);
  });
});
