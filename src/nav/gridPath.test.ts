import { describe, it, expect } from 'vitest';
import {
  buildOccupancy, planGridPath, planStaticPath, simplifyPath, defaultInflatePad, GRID_CELL,
} from './gridPath';

const bounds = { x0: -140, x1: -25, z0: -75, z1: 75 };

describe('gridPath', () => {
  it('defaultInflatePad 含船身半徑', () => {
    expect(defaultInflatePad(1.1)).toBeCloseTo(2.7, 5);
  });

  it('空地路徑近乎直、長度合理', () => {
    const from = { x: -50, z: 0 };
    const to = { x: -120, z: 0 };
    const path = planStaticPath(from, to, bounds, [], defaultInflatePad(1.1));
    expect(path.length).toBeGreaterThanOrEqual(2);
    expect(Math.hypot(path[0].x - from.x, path[0].z - from.z)).toBeLessThan(1);
    const end = path[path.length - 1];
    expect(Math.hypot(end.x - to.x, end.z - to.z)).toBeLessThan(1);
    // 簡化後折點少
    expect(path.length).toBeLessThan(8);
  });

  it('中間一排棚：路徑繞開不穿心', () => {
    const racks = [
      { x: -80, z: -4, r: 5.8 },
      { x: -80, z: 0, r: 5.8 },
      { x: -80, z: 4, r: 5.8 },
    ];
    const from = { x: -50, z: 0 };
    const to = { x: -120, z: 0 };
    const inflate = defaultInflatePad(1.1);
    const path = planStaticPath(from, to, bounds, racks, inflate);
    expect(path.length).toBeGreaterThanOrEqual(2);
    // 任一航段中點不應深入棚心
    for (let i = 0; i < path.length - 1; i++) {
      const mx = (path[i].x + path[i + 1].x) * 0.5;
      const mz = (path[i].z + path[i + 1].z) * 0.5;
      for (const r of racks) {
        expect(Math.hypot(mx - r.x, mz - r.z)).toBeGreaterThan(r.r * 0.55);
      }
    }
    // 路徑會偏離 z=0 走廊（繞行）
    const mid = path[Math.floor(path.length / 2)];
    expect(Math.abs(mid.z) + Math.abs(mid.x + 80)).toBeGreaterThan(6);
  });

  it('起點在障礙旁仍能出解', () => {
    const obs = [{ x: -90, z: 0, r: 6 }];
    const from = { x: -90, z: 9 }; // 貼邊
    const to = { x: -50, z: 40 };
    const path = planStaticPath(from, to, bounds, obs, defaultInflatePad(1.1));
    expect(path.length).toBeGreaterThanOrEqual(2);
  });

  it('buildOccupancy 會依 r+inflate 標記', () => {
    const occ = buildOccupancy(bounds, [{ x: -80, z: 0, r: 5 }], 2.7, GRID_CELL);
    const c = Math.floor((-80 - bounds.x0) / GRID_CELL);
    const r = Math.floor((0 - bounds.z0) / GRID_CELL);
    expect(occ.blocked[r * occ.cols + c]).toBe(1);
    const far = planGridPath({ x: -40, z: 50 }, { x: -40, z: -50 }, occ);
    expect(far.length).toBeGreaterThan(1);
  });

  it('simplifyPath 直路只留兩端', () => {
    const pts = [
      { x: 0, z: 0 }, { x: 5, z: 0 }, { x: 10, z: 0 }, { x: 15, z: 0 },
    ];
    const s = simplifyPath(pts, [], 1);
    expect(s.length).toBe(2);
  });
});
