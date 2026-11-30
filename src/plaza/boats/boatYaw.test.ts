import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { BOAT_YAW, boatYawDrag, newBoatYaw, stepBoatYaw, wrapYaw } from './boatLook';

describe('開船／坐船／游泳：追船鏡頭左右轉（t2169u）', () => {
  it('左右滑轉鏡頭：往右滑＝往左轉（同岸上 tYaw）、左右反轉設定會反過來、靈敏度照設定', () => {
    expect(boatYawDrag(0, 100, 1, false)).toBeCloseTo(-0.6, 5);
    expect(boatYawDrag(0, -100, 1, false)).toBeCloseTo(0.6, 5);
    expect(boatYawDrag(0, 100, 1, true)).toBeCloseTo(0.6, 5);
    expect(boatYawDrag(0.2, 100, 2, false)).toBeCloseTo(0.2 - 1.2, 5);
    expect(boatYawDrag(0, 100, 1, false, BOAT_YAW.mouseK)).toBeCloseTo(-0.22, 5);
  });
  it('可以轉一整圈看船後面：角度包在 −π～π，不會卡在邊上', () => {
    const a = boatYawDrag(3, -100, 1, false);
    expect(a).toBeGreaterThan(-Math.PI); expect(a).toBeLessThanOrEqual(Math.PI);
    expect(Math.cos(a)).toBeCloseTo(Math.cos(3.6), 5);
    expect(wrapYaw(NaN)).toBe(0);
  });
  it('按著的時候不動；放開以後船停著＝留在原地', () => {
    const s = newBoatYaw(); s.off = 1.2;
    for (let i = 0; i < 300; i++) stepBoatYaw(s, 1 / 60, true, 8);
    expect(s.off).toBe(1.2);
    for (let i = 0; i < 600; i++) stepBoatYaw(s, 1 / 60, false, 0.3);
    expect(s.off).toBe(1.2);
  });
  it('船在跑：放開先停一下，再慢慢轉回船後面（不會一放開就彈回去）', () => {
    const s = newBoatYaw(); s.off = 1.2;
    for (let i = 0; i < 60; i++) stepBoatYaw(s, 1 / 60, false, 6);
    expect(s.off).toBe(1.2);
    for (let i = 0; i < 30; i++) stepBoatYaw(s, 1 / 60, false, 6);
    expect(s.off).toBeLessThan(1.2); expect(s.off).toBeGreaterThan(0.6);
    for (let i = 0; i < 300; i++) stepBoatYaw(s, 1 / 60, false, 6);
    expect(s.off).toBe(0);
    // 倒車也一樣
    s.off = -0.8; s.idle = 0;
    for (let i = 0; i < 400; i++) stepBoatYaw(s, 1 / 60, false, -3);
    expect(s.off).toBe(0);
  });
  it('接線：追船鏡頭用 off 轉、換模式歸零；站起來釣魚不用；main 的拖曳和滑鼠鎖定都接上、放開才轉回', () => {
    const pb = readFileSync(new URL('./plazaBoats.ts', import.meta.url), 'utf8');
    expect(pb).toMatch(/\+ stepBoatYaw\(lookYaw, dt, lookYawHeld, spd\)/);
    expect(pb).toMatch(/lookPitch = 0; lookYaw\.off = 0;/);
    expect(pb).toMatch(/plazaBoatsChaseCam\(\) \{ return !!D && mode !== 'walk' && !\(mode === 'boat' && stand\.on\); \}/);
    const m = readFileSync(new URL('../../main.ts', import.meta.url), 'utf8');
    expect(m).toMatch(/plazaBoatsChaseCam\(\)\) plazaBoatsLookYaw\(boatYawDrag\(down\.boatY \?\? 0, lxd/);
    expect(m).toMatch(/plazaBoatsLookYaw\(boatYawDrag\(plazaBoatsLookYaw\(\), mx, mix\.sens, !!mix\.invX, BOAT_YAW\.mouseK\), true\)/);
    expect(m).toMatch(/walking\) \{ down = null; plazaBoatsLookYaw\(undefined, false\); return; \}/);
  });
});
