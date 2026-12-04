import { describe, it, expect } from 'vitest';
import { ISLET } from '../islet';
import { TOILET_MARK } from '../toiletMark';
import { hitCircle } from '../../nav/autoNav';
import {
  boatStaticNavObs, boatRackNavObs, boatPeerNavObs, stepBoatAutopilot,
  newBoatApRuntime, defaultBoatAp, predictBoatApPath,
} from './boatAutopilot';
import { PB, stepPlazaBoat, dockSlot } from './boatLogic';

describe('boatAutopilot 避障範圍', () => {
  it('靜態障礙蓋到沙洲、馬桶、碼頭附近', () => {
    const obs = boatStaticNavObs();
    expect(obs.some(c => hitCircle(ISLET.cx, ISLET.cz, c))).toBe(true);
    expect(obs.some(c => hitCircle(ISLET.jetX0 + 1, 0, c, 0.5))).toBe(true);
    expect(obs.some(c => hitCircle(TOILET_MARK.x, TOILET_MARK.z, c))).toBe(true);
    expect(obs.some(c => hitCircle((PB.pierX0 + PB.pierX1) / 2, 0, c))).toBe(true);
  });

  it('蚵棚與其他船會進障礙清單；行駛中的船帶速度', () => {
    expect(boatRackNavObs([{ x: -80, z: 10 }, { x: -90, z: -20 }])).toHaveLength(2);
    expect(boatRackNavObs([{ x: -80, z: 10 }])[0].r).toBeGreaterThan(3);
    const peers = boatPeerNavObs(0, [{ id: 0, x: 0, z: 0 }, { id: 1, x: -50, z: 5 }, { id: 2, x: -60, z: -5 }]);
    expect(peers).toHaveLength(2);
    const moving = boatPeerNavObs(0, [{ id: 1, x: -50, z: 0, h: 0, v: 3 }]);
    expect(moving[0].vz).toBeDefined();
    expect(Math.abs(moving[0].vz!)).toBeGreaterThan(1);
  });

  it('開啟時會輸出油門／轉向；關閉為 0', () => {
    const rt = newBoatApRuntime();
    const off = stepBoatAutopilot({ x: -80, z: 0, h: 0, v: 0 }, defaultBoatAp(), rt, []);
    expect(off).toEqual({ thr: 0, steer: 0 });
    const on = stepBoatAutopilot(
      { x: -80, z: 0, h: 0, v: 0 },
      { on: true, route: 'loop', speed: 'mid' },
      rt,
      boatStaticNavObs(),
      1 / 30,
    );
    expect(Math.abs(on.thr) + Math.abs(on.steer)).toBeGreaterThan(0.05);
  });

  it('卡太久會倒車脫困', () => {
    const rt = newBoatApRuntime(-80, 0);
    const wall = boatRackNavObs([
      { x: -80, z: -6 }, { x: -84, z: -6 }, { x: -76, z: -6 },
      { x: -80, z: -3 }, { x: -82, z: -4 }, { x: -78, z: -4 },
    ]);
    const settings = { on: true, route: 'wander' as const, speed: 'mid' as const };
    // 幾乎不動地踩幾幀 → 觸發 escape
    let thr = 0;
    for (let i = 0; i < 40; i++) {
      const o = stepBoatAutopilot({ x: -80, z: 0, h: 0, v: 0.1 }, settings, rt, wall, 0.05);
      thr = o.thr;
    }
    expect(thr).toBeLessThan(0);
  });

  it('開闊水域幾秒內會明顯前進，不是原地空轉', () => {
    const rt = newBoatApRuntime(-100, 28);
    const me = { x: -100, z: 28, h: 0, v: 0 };
    const settings = { on: true, route: 'loop' as const, speed: 'mid' as const };
    const obs = boatStaticNavObs();
    let thrSum = 0;
    for (let i = 0; i < 120; i++) {
      const o = stepBoatAutopilot(me, settings, rt, obs, 1 / 30);
      thrSum += o.thr;
      stepPlazaBoat(me, o.thr, o.steer, 1 / 30);
    }
    expect(thrSum / 120).toBeGreaterThan(0.25);
    expect(Math.hypot(me.x + 100, me.z - 28)).toBeGreaterThan(10);
    expect(Math.abs(me.v)).toBeGreaterThan(1.5);
  });

  it('碼頭多空船時幾秒內能離開泊位區', () => {
    const dock = dockSlot(0);
    const fleet = Array.from({ length: PB.count }, (_, i) => {
      const d = dockSlot(i);
      return { id: i, x: d.x, z: d.z, h: d.h, v: 0 };
    });
    const rt = newBoatApRuntime(dock.x, dock.z);
    const me = { x: dock.x, z: dock.z, h: dock.h, v: 0 };
    const settings = { on: true, route: 'loop' as const, speed: 'mid' as const };
    const obs = [...boatStaticNavObs(), ...boatPeerNavObs(0, fleet)];
    for (let i = 0; i < 150; i++) {
      const o = stepBoatAutopilot(me, settings, rt, obs, 1 / 30);
      stepPlazaBoat(me, o.thr, o.steer, 1 / 30);
    }
    // 離開碼頭附近（往外海／繞圈方向）
    expect(Math.hypot(me.x - dock.x, me.z - dock.z)).toBeGreaterThan(6);
  });

  it('predictBoatApPath：開啟時有多點航跡，關閉為空；不改動 runtime', () => {
    const rt = newBoatApRuntime(-90, 0);
    rt.smHInit = true; rt.smH = 0; rt.smThr = 0.4;
    const snap = JSON.stringify(rt);
    const off = predictBoatApPath({ x: -90, z: 0, h: 0, v: 2 }, defaultBoatAp(), rt, []);
    expect(off).toEqual([]);
    const path = predictBoatApPath(
      { x: -90, z: 0, h: 0, v: 3 },
      { on: true, route: 'loop', speed: 'mid' },
      rt,
      boatStaticNavObs(),
      { horizon: 3, dt: 0.15, sampleEvery: 0.3 },
    );
    expect(path.length).toBeGreaterThan(3);
    expect(Math.hypot(path[path.length - 1].x - path[0].x, path[path.length - 1].z - path[0].z)).toBeGreaterThan(2);
    expect(JSON.stringify(rt)).toBe(snap);
  });
});
