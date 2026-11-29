import { describe, it, expect } from 'vitest';
import { BOAT_LOOK, clampBoatLook, boatLookDrag, tiltLook } from './boatLook';

describe('船上鏡頭上下看', () => {
  it('往上滑＝往上看，跟岸上同方向；反轉設定會反過來', () => {
    expect(boatLookDrag(0, -100, 1, false)).toBeGreaterThan(0);
    expect(boatLookDrag(0, 100, 1, false)).toBeLessThan(0);
    expect(boatLookDrag(0, -100, 1, true)).toBeLessThan(0);
  });

  it('仰角夾在範圍內，壞值歸零', () => {
    expect(boatLookDrag(0, -99999, 1, false)).toBe(BOAT_LOOK.max);
    expect(boatLookDrag(0, 99999, 1, false)).toBe(BOAT_LOOK.min);
    expect(clampBoatLook(NaN)).toBe(0);
  });

  it('抬頭只改仰角，水平方向和距離不變', () => {
    const cam = { x: 0, y: 4, z: 0 }, look = { x: 0, y: 1, z: -8 }, out = { x: 0, y: 0, z: 0 };
    const el0 = Math.atan2(look.y - cam.y, 8);
    tiltLook(cam, look, 0.6, out);
    const h = Math.hypot(out.x - cam.x, out.z - cam.z);
    expect(Math.atan2(out.y - cam.y, h)).toBeCloseTo(el0 + 0.6, 5);
    expect(out.x).toBeCloseTo(0, 6);
    expect(out.z).toBeLessThan(0);
    expect(Math.hypot(out.x - cam.x, out.y - cam.y, out.z - cam.z)).toBeCloseTo(Math.hypot(8, 3), 5);
  });

  it('0＝原樣（不抬頭時鏡頭和以前一模一樣）', () => {
    const out = { x: 0, y: 0, z: 0 };
    expect(tiltLook({ x: 1, y: 2, z: 3 }, { x: 4, y: 5, z: 6 }, 0, out)).toEqual({ x: 4, y: 5, z: 6 });
  });

  it('抬到最高也不會翻過頭頂', () => {
    const cam = { x: 0, y: 4, z: 0 }, out = { x: 0, y: 0, z: 0 };
    tiltLook(cam, { x: 0, y: 30, z: -1 }, BOAT_LOOK.max, out);
    expect(Math.atan2(out.y - cam.y, Math.hypot(out.x, out.z))).toBeLessThanOrEqual(BOAT_LOOK.elMax + 1e-9);
    expect(out.z).toBeLessThan(0);
  });
});
