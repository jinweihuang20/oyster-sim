import { describe, it, expect } from 'vitest';
import {
  stepAutoNav, navSteer, wrapAng, pickNavPoint, blockedAt, navHeadingTo, voPenalty,
  newNavAvoidSt, newNavViaSt, resolveChaseTarget, corridorMinClear, navGoalPoint,
  type NavWanderSt,
} from './autoNav';

describe('autoNav', () => {
  it('point：朝目標、到達後 go＝0', () => {
    const a = stepAutoNav({ agent: { x: 0, z: 0, h: 0, v: 3 }, goal: { kind: 'point', x: 0, z: -20 } });
    expect(a.arrived).toBe(false);
    expect(a.go).toBeGreaterThan(0.3);
    expect(Math.abs(wrapAng(a.heading - 0))).toBeLessThan(0.35);

    const b = stepAutoNav({ agent: { x: 0, z: -20, h: 0 }, goal: { kind: 'point', x: 0, z: -20, arriveR: 3 } });
    expect(b.arrived).toBe(true);
    expect(b.go).toBe(0);
  });

  it('前方靜態障礙：偏航且仍給正油門', () => {
    const clear = stepAutoNav({
      agent: { x: 0, z: 0, h: 0, v: 3 },
      goal: { kind: 'point', x: 0, z: -40 },
      look: 14,
    });
    const blocked = stepAutoNav({
      agent: { x: 0, z: 0, h: 0, v: 3 },
      goal: { kind: 'point', x: 0, z: -40 },
      obstacles: [{ x: 0, z: -8, r: 4 }],
      look: 14,
      avoidPad: 1.2,
      horizon: 3,
    });
    expect(blocked.go).toBeGreaterThan(0);
    const turned = Math.abs(wrapAng(blocked.heading - clear.heading)) > 0.15;
    expect(turned).toBe(true);
  });

  it('對向來船：VO 會讓航向偏離正對撞', () => {
    const headOn = stepAutoNav({
      agent: { x: 0, z: 0, h: 0, v: 3 },
      goal: { kind: 'point', x: 0, z: -50 },
      obstacles: [{ x: 0, z: -20, r: 3.5, vx: 0, vz: 3 }], // 朝 +z＝向我們衝（我們朝 -z）
      horizon: 3.2,
      avoidPad: 1.2,
    });
    expect(Math.abs(wrapAng(headOn.heading))).toBeGreaterThan(0.2);
    expect(headOn.go).toBeGreaterThan(0);
  });

  it('voPenalty：對向會扣分、錯開不扣', () => {
    const bad = voPenalty(0, 0, 0, 3, { x: 0, z: -15, r: 3, vx: 0, vz: 3 }, 4);
    const ok = voPenalty(0, 0, 0, 3, { x: 20, z: -15, r: 3, vx: 0, vz: 0.5 }, 4);
    expect(bad).toBeGreaterThan(0.2);
    expect(ok).toBeLessThan(bad);
  });

  it('正前有障礙仍給正油門偏航；身後無路且前方全堵才倒車', () => {
    const ahead = stepAutoNav({
      agent: { x: 0, z: 0, h: 0, v: 3 },
      goal: { kind: 'point', x: 0, z: -40 },
      obstacles: [{ x: 0, z: -6, r: 3 }],
      look: 14,
      avoidPad: 1.2,
    });
    expect(ahead.go).toBeGreaterThan(0);

    // 站在空地，前方／側前方築牆（不包圍當下位置）
    const wall = [
      { x: 0, z: -4, r: 2.8 },
      { x: -3.5, z: -4, r: 2.6 }, { x: 3.5, z: -4, r: 2.6 },
      { x: -5, z: -2, r: 2.4 }, { x: 5, z: -2, r: 2.4 },
      { x: -5, z: 0, r: 2.2 }, { x: 5, z: 0, r: 2.2 },
      { x: -3, z: 2, r: 2.2 }, { x: 3, z: 2, r: 2.2 },
      { x: 0, z: 3.5, r: 2.5 },
    ];
    const o = stepAutoNav({
      agent: { x: 0, z: 0, h: 0, v: 1 },
      goal: { kind: 'point', x: 0, z: -40 },
      obstacles: wall,
      look: 12,
      avoidPad: 1.0,
      horizon: 2.2,
      predDt: 0.2,
    });
    expect(o.go).toBeLessThan(0);
    expect(Math.abs(o.escapeSteer)).toBe(1);
  });

  it('通過側滯後會偏向同一側', () => {
    const avoid = newNavAvoidSt();
    avoid.side = 1; avoid.t = 1.4;
    const o = stepAutoNav({
      agent: { x: 0, z: 0, h: 0, v: 3 },
      goal: { kind: 'point', x: 0, z: -40 },
      obstacles: [{ x: 0, z: -9, r: 4 }],
      avoid,
      dt: 0.05,
      horizon: 3,
    });
    expect(wrapAng(o.heading)).toBeGreaterThan(0.05);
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

  it('wander＋minDist：下一點距船夠遠', () => {
    const bounds = { x0: -140, x1: -25, z0: -75, z1: 75 };
    const agent = { x: -90, z: 0, h: 0 };
    const wander: NavWanderSt = { wx: -90, wz: 0 };
    stepAutoNav({
      agent,
      goal: { kind: 'wander', bounds, margin: 18, arriveR: 8, minDist: 48 },
      wander,
      obstacles: [],
    });
    // 已在點上 → 立刻換點
    expect(Math.hypot(wander.wx - agent.x, wander.wz - agent.z)).toBeGreaterThanOrEqual(45);

    const p = pickNavPoint(bounds, [], 18, 4.5, Math.random, agent, { minDist: 48 });
    expect(Math.hypot(p.x - agent.x, p.z - agent.z)).toBeGreaterThanOrEqual(45);
  });

  it('loop：目標在圓上，航向大致切線／朝圓', () => {
    const o = stepAutoNav({
      agent: { x: 10, z: 0, h: 0, v: 3 },
      goal: { kind: 'loop', cx: 0, cz: 0, radius: 10, clockwise: false },
    });
    expect(o.arrived).toBe(false);
    expect(o.go).toBeGreaterThan(0.2);
  });

  it('loop 橢圓：逆時針超前點在參數角增加側', () => {
    const goal = { kind: 'loop' as const, cx: 0, cz: 0, radius: 40, rx: 50, rz: 70, clockwise: false };
    // 船在 +x 軌道上 → 逆時針下一點應往 +z
    const p = navGoalPoint({ x: 50, z: 0, h: 0 }, goal, undefined, []);
    expect(p.z).toBeGreaterThan(8);
    expect(p.x).toBeGreaterThan(20);
  });

  it('密棚走廊：選側向繞行而非穿心', () => {
    // 正前一排密棚，左側開闊；目標在棚後
    const racks = [
      { x: -2, z: -10, r: 4 }, { x: 0, z: -10, r: 4 }, { x: 2, z: -10, r: 4 },
      { x: -1, z: -14, r: 3.5 }, { x: 1, z: -14, r: 3.5 },
    ];
    const o = stepAutoNav({
      agent: { x: 0, z: 0, h: 0, v: 3 },
      goal: { kind: 'point', x: 0, z: -40 },
      obstacles: racks,
      avoidPad: 1.2,
      horizon: 4,
    });
    expect(o.go).toBeGreaterThan(0);
    expect(Math.abs(wrapAng(o.heading))).toBeGreaterThan(0.25);
  });

  it('中程 via：直路穿棚時 chase 點偏離棚心', () => {
    const racks = [
      { x: 0, z: -12, r: 5 }, { x: -4, z: -12, r: 4.5 }, { x: 4, z: -12, r: 4.5 },
      { x: 0, z: -18, r: 4 },
    ];
    const agent = { x: 0, z: 0, h: 0, v: 3 };
    const goal = { x: 0, z: -40 };
    const via = newNavViaSt();
    const direct = corridorMinClear(agent.x, agent.z, goal.x, goal.z, racks, 1, 16);
    expect(direct).toBeLessThan(3.5);

    const chase = resolveChaseTarget(agent, goal, racks, 1.2, via, undefined, 3.5, 0.05);
    expect(chase.usingVia).toBe(true);
    expect(Math.abs(chase.x)).toBeGreaterThan(3);
    expect(via.until).toBeGreaterThan(1);

    const o = stepAutoNav({
      agent,
      goal: { kind: 'point', x: goal.x, z: goal.z },
      obstacles: racks,
      via,
      avoidPad: 1.2,
      horizon: 4,
      dt: 0.05,
    });
    expect(o.go).toBeGreaterThan(0);
    const toRack = navHeadingTo(0, 0, 0, -12);
    expect(Math.abs(wrapAng(o.heading - toRack))).toBeGreaterThan(0.2);
  });

  it('loop 圈外進場：避開正前方棚群選淨空進場點', () => {
    // 圓心 0；船在 x=40；棚擋在最近進場角附近（+x 側）
    const racks = [
      { x: 12, z: 0, r: 5 }, { x: 14, z: 3, r: 4.5 }, { x: 14, z: -3, r: 4.5 },
    ];
    const o = stepAutoNav({
      agent: { x: 40, z: 0, h: Math.PI / 2, v: 3 }, // 朝 -x（向圓）
      goal: { kind: 'loop', cx: 0, cz: 0, radius: 10, clockwise: false },
      obstacles: racks,
      horizon: 4,
      avoidPad: 1.2,
    });
    expect(o.go).toBeGreaterThan(0);
    // 不應直衝棚心（heading 接近朝 -x ＝ π/2）
    const towardRack = Math.abs(wrapAng(o.heading - Math.PI / 2));
    expect(towardRack).toBeGreaterThan(0.2);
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

  it('pickNavPoint 有 preferH 時偏好船頭前方', () => {
    const bounds = { x0: -100, x1: -20, z0: -50, z1: 50 };
    const from = { x: -60, z: 0 };
    // 航向 0＝朝 -z；固定序列仍應多數落在前方半球
    let ahead = 0;
    for (let seed = 0; seed < 20; seed++) {
      let i = seed * 17 + 3;
      const rnd = () => { i = (i * 1103515245 + 12345) >>> 0; return (i % 10000) / 10000; };
      const p = pickNavPoint(bounds, [], 8, 2, rnd, from, { minDist: 25, preferH: 0 });
      const toH = navHeadingTo(from.x, from.z, p.x, p.z);
      if (Math.abs(wrapAng(toH - 0)) < Math.PI / 2) ahead++;
    }
    expect(ahead).toBeGreaterThanOrEqual(14);
  });

  it('拖釣 maxTurn：下一點幾乎都在船頭前方錐內', () => {
    const bounds = { x0: -120, x1: -30, z0: -60, z1: 60 };
    const from = { x: -70, z: 0 };
    let tight = 0;
    for (let seed = 0; seed < 24; seed++) {
      let i = seed * 31 + 7;
      const rnd = () => { i = (i * 1103515245 + 12345) >>> 0; return (i % 10000) / 10000; };
      const p = pickNavPoint(bounds, [], 10, 2, rnd, from, {
        minDist: 40, preferH: 0, preferGain: 12, maxTurn: 1.05,
      });
      const turn = Math.abs(wrapAng(navHeadingTo(from.x, from.z, p.x, p.z) - 0));
      if (turn <= 1.2) tight++;
    }
    expect(tight).toBeGreaterThanOrEqual(20);
  });
});
