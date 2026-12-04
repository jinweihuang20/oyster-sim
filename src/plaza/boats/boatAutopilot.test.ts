import { describe, it, expect } from 'vitest';
import { ISLET } from '../islet';
import { TOILET_MARK } from '../toiletMark';
import { hitCircle } from '../../nav/autoNav';
import {
  boatStaticNavObs, boatRackNavObs, boatPeerNavObs, stepBoatAutopilot,
  newBoatApRuntime, defaultBoatAp,
} from './boatAutopilot';
import { PB } from './boatLogic';

describe('boatAutopilot 避障範圍', () => {
  it('靜態障礙蓋到沙洲、馬桶、碼頭附近', () => {
    const obs = boatStaticNavObs();
    expect(obs.some(c => hitCircle(ISLET.cx, ISLET.cz, c))).toBe(true);
    expect(obs.some(c => hitCircle(ISLET.jetX0 + 1, 0, c, 0.5))).toBe(true);
    expect(obs.some(c => hitCircle(TOILET_MARK.x, TOILET_MARK.z, c))).toBe(true);
    expect(obs.some(c => hitCircle((PB.pierX0 + PB.pierX1) / 2, 0, c))).toBe(true);
  });

  it('蚵棚與其他船會進障礙清單', () => {
    expect(boatRackNavObs([{ x: -80, z: 10 }, { x: -90, z: -20 }])).toHaveLength(2);
    expect(boatRackNavObs([{ x: -80, z: 10 }])[0].r).toBeGreaterThan(3);
    const peers = boatPeerNavObs(0, [{ id: 0, x: 0, z: 0 }, { id: 1, x: -50, z: 5 }, { id: 2, x: -60, z: -5 }]);
    expect(peers).toHaveLength(2);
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
    );
    expect(Math.abs(on.thr) + Math.abs(on.steer)).toBeGreaterThan(0.05);
  });
});
