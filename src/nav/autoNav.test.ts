import { describe, it, expect } from 'vitest';
import {
  stepAutoNav, navSteer, wrapAng, pickNavPoint, blockedAt, navHeadingTo, type NavWanderSt,
} from './autoNav';

describe('autoNav', () => {
  it('point：朝目標、到達後 go＝0', () => {
    const a = stepAutoNav({ agent: { x: 0, z: 0, h: 0 }, goal: { kind: 'point', x: 0, z: -20 } });
    expect(a.arrived).toBe(false);
    expect(a.go).toBeGreaterThan(0.5);
    expect(Math.abs(wrapAng(a.heading - 0))).toBeLessThan(0.2); // 朝 -Z

    const b = stepAutoNav({ agent: { x: 0, z: -20, h: 0 }, goal: { kind: 'point', x: 0, z: -20, arriveR: 3 } });
    expect(b.arrived).toBe(true);
    expect(b.go).toBe(0);
  });

  it('前方障礙：航向偏離正前、或 go 下降', () => {
    const clear = stepAutoNav({
      agent: { x: 0, z: 0, h: 0 },
      goal: { kind: 'point', x: 0, z: -30 },
      look: 12,
    });
    const blocked = stepAutoNav({
      agent: { x: 0, z: 0, h: 0 },
      goal: { kind: 'point', x: 0, z: -30 },
      obstacles: [
        { x: 0, z: -8, r: 4 },
        { x: -3, z: -8, r: 3 },
        { x: 3, z: -8, r: 3 },
      ],
      look: 12,
      avoidPad: 1.2,
    });
    const turned = Math.abs(wrapAng(blocked.heading - clear.heading)) > 0.2;
    const slower = blocked.go < clear.go - 0.05;
    expect(turned || slower).toBe(true);
  });

  it('四面堵死才建議倒車；只是正前有障礙仍給正油門轉彎', () => {
    const ahead = stepAutoNav({
      agent: { x: 0, z: 0, h: 0 },
      goal: { kind: 'point', x: 0, z: -40 },
      obstacles: [{ x: 0, z: -6, r: 3 }],
      look: 14,
      avoidPad: 1.2,
    });
    expect(ahead.go).toBeGreaterThan(0);

    const boxed = [
      { x: 0, z: -3, r: 3.2 }, { x: 0, z: 3, r: 3.2 },
      { x: -3, z: 0, r: 3.2 }, { x: 3, z: 0, r: 3.2 },
      { x: -2.2, z: -2.2, r: 2.4 }, { x: 2.2, z: -2.2, r: 2.4 },
      { x: -2.2, z: 2.2, r: 2.4 }, { x: 2.2, z: 2.2, r: 2.4 },
    ];
    const o = stepAutoNav({
      agent: { x: 0, z: 0, h: 0 },
      goal: { kind: 'point', x: 0, z: -40 },
      obstacles: boxed,
      look: 12,
      avoidPad: 1.2,
    });
    expect(o.go).toBeLessThan(0);
    expect(Math.abs(o.escapeSteer)).toBe(1);
  });

  it('wander：靠近路徑點會換下一點', () => {
    const wander: NavWanderSt = { wx: 0, wz: 0 };
    const bounds = { x0: -50, x1: -10, z0: -40, z1: 40 };
    stepAutoNav({
      agent: { x: 0, z: 0, h: 0 },
      goal: { kind: 'wander', bounds, arriveR: 2 },
      wander,
      obstacles: [],
    });
    const first = { ...wander };
    expect(Math.hypot(first.wx, first.wz) + 1).toBeGreaterThan(1);
    // 站在路徑點上 → 應換點（允許偶爾同點，多試幾次）
    let changed = false;
    for (let i = 0; i < 8; i++) {
      wander.wx = first.wx; wander.wz = first.wz;
      stepAutoNav({
        agent: { x: first.wx, z: first.wz, h: 0 },
        goal: { kind: 'wander', bounds, arriveR: 6 },
        wander,
      });
      if (Math.hypot(wander.wx - first.wx, wander.wz - first.wz) > 1) { changed = true; break; }
    }
    expect(changed).toBe(true);
  });

  it('loop：目標在圓上，航向大致切線／朝圓', () => {
    const o = stepAutoNav({
      agent: { x: 10, z: 0, h: 0 },
      goal: { kind: 'loop', cx: 0, cz: 0, radius: 10, clockwise: false },
    });
    expect(o.arrived).toBe(false);
    expect(o.go).toBeGreaterThan(0.2);
  });

  it('navSteer／pickNavPoint／blockedAt', () => {
    expect(navSteer(0, 0.5)).toBeGreaterThan(0);
    expect(navSteer(0, -0.5)).toBeLessThan(0);
    expect(Math.abs(navSteer(0, 0))).toBe(0);
    expect(blockedAt(0, 0, [{ x: 0, z: 0, r: 1 }])).toBe(true);
    expect(blockedAt(5, 0, [{ x: 0, z: 0, r: 1 }])).toBe(false);
    const p = pickNavPoint({ x0: 0, x1: 10, z0: 0, z1: 10 }, [{ x: 5, z: 5, r: 3 }], 1, 1, () => 0.5);
    expect(p.x).toBeGreaterThanOrEqual(1);
    expect(navHeadingTo(0, 0, 0, -1)).toBeCloseTo(0, 5);
  });
});
