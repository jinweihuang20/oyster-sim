import { describe, it, expect } from 'vitest';
import { ISLET } from '../islet';
import { TOILET_MARK } from '../toiletMark';
import { hitCircle, stepAutoNav, navHeadingTo, wrapAng, loopNormDist, blockedAt } from '../../nav/autoNav';
import {
  boatStaticNavObs, boatRackNavObs, boatPeerNavObs, stepBoatAutopilot,
  newBoatApRuntime, defaultBoatAp, boatLoopGoal, loopTangentHeading, loopRailHeading,
  buildLoopRing, pickLoopWpIndex, pickLoopEntryWpIndex, updateOrbitWatch,
  LOOP_WP_N, RACK_NAV_R,
} from './boatAutopilot';
import { PB, stepPlazaBoat, dockSlot } from './boatLogic';

/** 與伺服器 RackPublicSpots 對齊的公共棚大致座標 */
const PUB_RACKS = [
  { x: -52, z: -24 }, { x: -56, z: 22 }, { x: -76, z: -52 }, { x: -72, z: 58 },
  { x: -100, z: 12 }, { x: -112, z: 48 }, { x: -124, z: -40 },
];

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
    expect(boatRackNavObs([{ x: -80, z: 10 }])[0].r).toBe(RACK_NAV_R);
    expect(RACK_NAV_R).toBeLessThan(4);
    const peers = boatPeerNavObs(0, [{ id: 0, x: 0, z: 0 }, { id: 1, x: -50, z: 5 }, { id: 2, x: -60, z: -5 }]);
    expect(peers).toHaveLength(2);
    const moving = boatPeerNavObs(0, [{ id: 1, x: -50, z: 0, h: 0, v: 3 }]);
    expect(moving[0].vz).toBeDefined();
    expect(Math.abs(moving[0].vz!)).toBeGreaterThan(1);
  });

  it('loop 為貼海域外緣的橢圓（南北半軸明顯大於舊中圓）', () => {
    const g = boatLoopGoal();
    expect(g.kind).toBe('loop');
    if (g.kind !== 'loop') return;
    expect(g.rx ?? 0).toBeGreaterThan(30);
    expect(g.rz ?? 0).toBeGreaterThan(55);
    expect(g.clockwise).toBe(false);
    // 北緣貼近海域邊（留 margin）
    const north = g.cz + (g.rz ?? 0);
    expect(north).toBeGreaterThan(55);
    expect(north).toBeLessThan(PB.sea.z1 - 5);
  });

  it('離碼頭外海＋公共棚：loop 進場不直指最近棚', () => {
    // 已離開泊位、朝外海；公共棚在航道上
    const me = { x: -48, z: 8, h: Math.PI / 2, v: 2.5 }; // 朝 -x
    const racks = boatRackNavObs(PUB_RACKS);
    const obs = [...boatStaticNavObs(), ...racks];
    const goal = boatLoopGoal();
    const o = stepAutoNav({
      agent: me,
      goal,
      obstacles: obs,
      bounds: { ...PB.sea },
      boundsPad: 3.5,
      horizon: 4,
      look: 16,
      avoidPad: 1.35,
    });
    expect(o.go).toBeGreaterThan(0);
    let nearest = PUB_RACKS[0];
    let nd = Infinity;
    for (const r of PUB_RACKS) {
      const d = Math.hypot(r.x - me.x, r.z - me.z);
      if (d < nd) { nd = d; nearest = r; }
    }
    const toRack = navHeadingTo(me.x, me.z, nearest.x, nearest.z);
    expect(Math.abs(wrapAng(o.heading - toRack))).toBeGreaterThan(0.25);
  });

  it('公共棚帶：A* 折線＋首段不朝最近棚中心硬切', () => {
    const me = { x: -48, z: 0, h: Math.PI / 2, v: 2.8 };
    const rt = newBoatApRuntime(me.x, me.z);
    const obs = [...boatStaticNavObs(), ...boatRackNavObs(PUB_RACKS)];
    const settings = { on: true, route: 'wander' as const, speed: 'mid' as const };
    rt.wander = { wx: -120, wz: 0 }; // 對岸，直線易穿棚
    let thrSum = 0;
    for (let i = 0; i < 20; i++) {
      const o = stepBoatAutopilot(me, settings, rt, obs, 1 / 30);
      thrSum += o.thr;
    }
    expect(thrSum / 20).toBeGreaterThan(0.1);
    // 應排出 A* 路徑（失敗才走 via）
    expect(rt.path.length >= 2 || rt.via.until > 0).toBe(true);
    if (rt.path.length >= 2) {
      const wp = rt.path[Math.min(rt.pathI, rt.path.length - 1)];
      // 第一個追蹤點不應落在最近公共棚圓心附近
      expect(Math.hypot(wp.x - (-52), wp.z - (-24))).toBeGreaterThan(8);
    }
    const toNearest = navHeadingTo(me.x, me.z, -52, -24);
    if (rt.smHInit) {
      expect(Math.abs(wrapAng(rt.smH - toNearest))).toBeGreaterThan(0.15);
    }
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

  it('updateOrbitWatch：同向繞障累積會判定為空轉', () => {
    const rt = newBoatApRuntime(-60, 0);
    const wall = boatRackNavObs([{ x: -70, z: 0 }]);
    let hit = false;
    // 繞棚心轉超過約 150°
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * 3.0;
      const me = { x: -70 + Math.cos(a) * 8, z: Math.sin(a) * 8, h: a + Math.PI / 2, v: 3 };
      hit = updateOrbitWatch(rt, me, wall, 1 / 30, { x: -100, z: 0 }, false);
    }
    expect(hit).toBe(true);
    expect(rt.orbAcc).toBeGreaterThan(2.4);
  });

  it('密棚牆＋目標在後方：隨機巡航數秒後會脫離原地小圓', () => {
    const wall: { x: number; z: number }[] = [];
    for (let z = -24; z <= 24; z += 8) wall.push({ x: -72, z });
    const obs = [...boatStaticNavObs(), ...boatRackNavObs(wall)];
    const rt = newBoatApRuntime(-58, 0);
    const me = { x: -58, z: 0, h: Math.PI / 2, v: 3 }; // 朝 -x 撞牆
    rt.wander = { wx: -105, wz: 0 }; // 牆另一側
    const settings = { on: true, route: 'wander' as const, speed: 'mid' as const };
    const start = { x: me.x, z: me.z };
    let maxAway = 0;
    for (let i = 0; i < 30 * 22; i++) {
      const o = stepBoatAutopilot(me, settings, rt, obs, 1 / 30, { troll: true });
      stepPlazaBoat(me, o.thr, o.steer, 1 / 30);
      maxAway = Math.max(maxAway, Math.hypot(me.x - start.x, me.z - start.z));
    }
    // 應被繞圈偵測拉開，而不是 22 秒還黏在起點 12 m 內畫圓
    expect(maxAway).toBeGreaterThan(18);
  });

  it('拖釣隨機巡航：換點大致在船頭前方（餌在船尾）', () => {
    const rt = newBoatApRuntime(-90, 0);
    const me = { x: -90, z: 0, h: 0, v: 3.5 };
    // 故意放在船後方，進場後應換到前方
    rt.wander = { wx: -90, wz: 40 };
    const settings = { on: true, route: 'wander' as const, speed: 'mid' as const };
    const obs = boatStaticNavObs();
    // 先走到「到達」距離觸發換點
    me.x = -90; me.z = 35;
    for (let i = 0; i < 5; i++) {
      stepBoatAutopilot(me, settings, rt, obs, 1 / 30, { troll: true });
    }
    const toH = navHeadingTo(me.x, me.z, rt.wander.wx, rt.wander.wz);
    expect(Math.abs(wrapAng(toH - me.h))).toBeLessThan(1.25);
  });

  it('空曠海域隨機巡航：朝固定目標一段路軌跡拉得直', () => {
    const rt = newBoatApRuntime(-95, 5);
    const me = { x: -95, z: 5, h: 0, v: 3 };
    const settings = { on: true, route: 'wander' as const, speed: 'mid' as const };
    // 遠到 12 秒內到不了，只量單一航段，避免換點轉彎拉低比值
    rt.wander = { wx: -120, wz: -55 };
    const obs = boatStaticNavObs();
    const start = { x: me.x, z: me.z };
    let pathLen = 0;
    let px = me.x, pz = me.z;
    for (let i = 0; i < 30 * 12; i++) {
      const o = stepBoatAutopilot(me, settings, rt, obs, 1 / 30);
      stepPlazaBoat(me, o.thr, o.steer, 1 / 30);
      pathLen += Math.hypot(me.x - px, me.z - pz);
      px = me.x; pz = me.z;
    }
    const net = Math.hypot(me.x - start.x, me.z - start.z);
    expect(pathLen).toBeGreaterThan(25);
    expect(net / pathLen).toBeGreaterThan(0.55);
    expect(Math.abs(me.v)).toBeGreaterThan(1.5);
  });

  it('目標在右前方時給正舵（與 KeyD／物理 h-=steer 同號）', () => {
    // 船在海域內、頭朝 -z；目標在 +x／-z → 航向為負角 → 應右舵（steer>0）
    const rt = newBoatApRuntime(-90, 10);
    const me = { x: -90, z: 10, h: 0, v: 3 };
    const settings = { on: true, route: 'wander' as const, speed: 'mid' as const };
    rt.wander = { wx: -60, wz: -25 };
    let steer = 0;
    for (let i = 0; i < 12; i++) {
      // 假裝有前進，避免 stillT 觸發倒車脫困
      me.x += 0.15; me.z -= 0.2;
      rt.lx = me.x; rt.lz = me.z;
      const o = stepBoatAutopilot(me, settings, rt, [], 1 / 30);
      steer = o.steer;
      expect(o.thr).toBeGreaterThan(0.15);
    }
    expect(steer).toBeGreaterThan(0.08);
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

  it('碼頭前密棚：進場點偏外海且幾秒內能離開碼頭喉嚨', () => {
    const g = boatLoopGoal();
    expect(g.kind).toBe('loop');
    if (g.kind !== 'loop') return;
    // placeApart≈9.5 的密棚帶堵在碼頭外
    const dense: { x: number; z: number }[] = [];
    for (let x = -48; x >= -100; x -= 9.5) {
      for (let z = -40; z <= 40; z += 9.5) dense.push({ x, z });
    }
    const racks = boatRackNavObs(dense);
    const dock = dockSlot(0);
    const staticObs = [...boatStaticNavObs(), ...racks];
    const ring = buildLoopRing(g, staticObs);
    const entry = pickLoopEntryWpIndex(dock, g, ring, staticObs);
    expect(entry).toBeGreaterThanOrEqual(0);
    // 進場點應比碼頭更靠外海，不要鎖在喉嚨東緣
    expect(ring[entry].x).toBeLessThan(dock.x - 12);

    const rt = newBoatApRuntime(dock.x, dock.z);
    const me = { x: dock.x, z: dock.z, h: Math.PI / 2, v: 0 }; // 朝外海
    const settings = { on: true, route: 'loop' as const, speed: 'mid' as const };
    const obs = staticObs;
    for (let i = 0; i < 240; i++) {
      const o = stepBoatAutopilot(me, settings, rt, obs, 1 / 30);
      stepPlazaBoat(me, o.thr, o.steer, 1 / 30);
    }
    expect(me.x).toBeLessThan(dock.x - 8);
    expect(Math.hypot(me.x - dock.x, me.z - dock.z)).toBeGreaterThan(10);
  });

  it('loop 切線：+x 點逆時針朝 +z 側', () => {
    const g = boatLoopGoal();
    expect(g.kind).toBe('loop');
    if (g.kind !== 'loop') return;
    const x = g.cx + (g.rx ?? g.radius);
    const z = g.cz;
    const h = loopTangentHeading(x, z, g);
    // 前進向量 (-sin h, -cos h) 應有明顯 +z 分量（逆時針從 +x 往 +z）
    const fz = -Math.cos(h);
    expect(fz).toBeGreaterThan(0.35);
  });

  it('外圈航點環：N 點且落在棚上的會被推離', () => {
    const g = boatLoopGoal();
    expect(g.kind).toBe('loop');
    if (g.kind !== 'loop') return;
    const racks = boatRackNavObs(PUB_RACKS);
    const obs = [...boatStaticNavObs(), ...racks];
    const ring = buildLoopRing(g, obs);
    expect(ring).toHaveLength(LOOP_WP_N);
    for (const p of ring) {
      // 不應還卡在公共棚核心
      for (const r of PUB_RACKS) {
        expect(Math.hypot(p.x - r.x, p.z - r.z)).toBeGreaterThan(RACK_NAV_R + 0.2);
      }
      expect(blockedAt(p.x, p.z, racks, 0.4)).toBe(false);
    }
    const me = { x: g.cx + (g.rx ?? g.radius) * 0.98, z: g.cz };
    const i = pickLoopWpIndex(me, g, ring);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(i).toBeLessThan(LOOP_WP_N);
  });

  it('外圍繞圈：數秒內沿航點前進且少原地打轉', () => {
    const g = boatLoopGoal();
    expect(g.kind).toBe('loop');
    if (g.kind !== 'loop') return;
    const me = {
      x: g.cx + (g.rx ?? g.radius) * 0.98,
      z: g.cz,
      h: loopRailHeading({ x: g.cx + (g.rx ?? g.radius) * 0.98, z: g.cz, h: 0, v: 3 }, g),
      v: 2.5,
    };
    const rt = newBoatApRuntime(me.x, me.z);
    const settings = { on: true, route: 'loop' as const, speed: 'mid' as const };
    const obs = boatStaticNavObs();
    const a0 = Math.atan2((me.z - g.cz) / (g.rz ?? 1), (me.x - g.cx) / (g.rx ?? 1));
    let thrSum = 0;
    let steerAbs = 0;
    for (let i = 0; i < 180; i++) {
      const o = stepBoatAutopilot(me, settings, rt, obs, 1 / 30);
      thrSum += o.thr;
      steerAbs += Math.abs(o.steer);
      stepPlazaBoat(me, o.thr, o.steer, 1 / 30);
    }
    expect(thrSum / 180).toBeGreaterThan(0.35);
    expect(steerAbs / 180).toBeLessThan(0.85);
    expect(loopNormDist(me.x, me.z, g)).toBeLessThan(1.35);
    expect(rt.loopRing.length).toBe(LOOP_WP_N);
    expect(rt.loopWpI).toBeGreaterThanOrEqual(0);
    const a1 = Math.atan2((me.z - g.cz) / (g.rz ?? 1), (me.x - g.cx) / (g.rx ?? 1));
    expect(wrapAng(a1 - a0)).toBeGreaterThan(0.25);
  });

  it('外圍繞圈遇公共棚：A* 折線不直穿棚心', () => {
    const g = boatLoopGoal();
    expect(g.kind).toBe('loop');
    if (g.kind !== 'loop') return;
    const me = {
      x: g.cx + (g.rx ?? g.radius) * 0.98,
      z: g.cz,
      h: loopTangentHeading(g.cx + (g.rx ?? g.radius) * 0.98, g.cz, g),
      v: 2.8,
    };
    const rt = newBoatApRuntime(me.x, me.z);
    const obs = [...boatStaticNavObs(), ...boatRackNavObs(PUB_RACKS)];
    const settings = { on: true, route: 'loop' as const, speed: 'mid' as const };
    for (let i = 0; i < 25; i++) {
      stepBoatAutopilot(me, settings, rt, obs, 1 / 30);
    }
    expect(rt.loopRing.length).toBe(LOOP_WP_N);
    expect(rt.path.length >= 2 || rt.loopWpI >= 0).toBe(true);
    if (rt.path.length >= 2) {
      for (const wp of rt.path) {
        for (const r of PUB_RACKS) {
          expect(Math.hypot(wp.x - r.x, wp.z - r.z)).toBeGreaterThan(4);
        }
      }
    }
  });

  it('有 A* 折線時舵向跟航點，不被旁邊靜態棚拉開', () => {
    const g = boatLoopGoal();
    expect(g.kind).toBe('loop');
    if (g.kind !== 'loop') return;
    const me = {
      x: g.cx + (g.rx ?? g.radius) * 0.95,
      z: g.cz + 8,
      h: loopTangentHeading(g.cx + (g.rx ?? g.radius) * 0.95, g.cz + 8, g),
      v: 3.2,
    };
    const rt = newBoatApRuntime(me.x, me.z);
    const obs = [...boatStaticNavObs(), ...boatRackNavObs(PUB_RACKS)];
    const settings = { on: true, route: 'loop' as const, speed: 'mid' as const };
    let aligned = 0;
    let frames = 0;
    for (let i = 0; i < 60; i++) {
      const o = stepBoatAutopilot(me, settings, rt, obs, 1 / 30);
      if (rt.path.length >= 2) {
        frames++;
        const wp = rt.path[Math.min(rt.pathI, rt.path.length - 1)];
        const toWp = navHeadingTo(me.x, me.z, wp.x, wp.z);
        if (Math.abs(wrapAng(rt.smH - toWp)) < 0.85) aligned++;
        expect(o.thr).toBeGreaterThan(0.15);
      }
      stepPlazaBoat(me, o.thr, o.steer, 1 / 30);
    }
    expect(frames).toBeGreaterThan(10);
    expect(aligned / frames).toBeGreaterThan(0.55);
  });

  it('進場後能平順繞圈：前進為主、航點走完大半圈，且少鑽進棚心', () => {
    const g = boatLoopGoal();
    expect(g.kind).toBe('loop');
    if (g.kind !== 'loop') return;
    const rx = g.rx ?? g.radius, rz = g.rz ?? g.radius;
    const racks = [...PUB_RACKS];
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      racks.push({ x: g.cx + Math.cos(ang) * rx * 0.92, z: g.cz + Math.sin(ang) * rz * 0.92 });
    }
    const obs = [...boatStaticNavObs(), ...boatRackNavObs(racks)];
    const me = {
      x: g.cx + rx * 0.98,
      z: g.cz,
      h: loopTangentHeading(g.cx + rx * 0.98, g.cz, g),
      v: 3,
    };
    const rt = newBoatApRuntime(me.x, me.z);
    const settings = { on: true, route: 'loop' as const, speed: 'mid' as const };
    const frames = 30 * 90;
    let angProg = 0;
    let prevA = Math.atan2((me.z - g.cz) / rz, (me.x - g.cx) / rx);
    let thrPos = 0, thrNeg = 0, steerAbs = 0, rackHits = 0;
    const wpSeen = new Set<number>();
    for (let i = 0; i < frames; i++) {
      const o = stepBoatAutopilot(me, settings, rt, obs, 1 / 30);
      if (o.thr > 0.1) thrPos++;
      if (o.thr < -0.1) thrNeg++;
      steerAbs += Math.abs(o.steer);
      if (rt.loopWpI >= 0) wpSeen.add(rt.loopWpI);
      stepPlazaBoat(me, o.thr, o.steer, 1 / 30);
      const a = Math.atan2((me.z - g.cz) / rz, (me.x - g.cx) / rx);
      const da = wrapAng(a - prevA);
      if (da > 0) angProg += da;
      prevA = a;
      for (const r of racks) {
        if (Math.hypot(me.x - r.x, me.z - r.z) < RACK_NAV_R * 0.7) rackHits++;
      }
    }
    expect(angProg).toBeGreaterThan(Math.PI * 1.5); // ≥ 3/4 圈
    expect(thrPos / frames).toBeGreaterThan(0.9);
    expect(thrNeg / frames).toBeLessThan(0.05);
    expect(steerAbs / frames).toBeLessThan(0.55);
    expect(wpSeen.size).toBeGreaterThan(LOOP_WP_N * 0.5);
    // 允許短暫擦邊；不應長時間埋在棚導航圓裡
    expect(rackHits / frames).toBeLessThan(0.03);
  });
});
