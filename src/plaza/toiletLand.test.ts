import { describe, it, expect } from 'vitest';
import { TOILET_MARK as T, toiletLocal, toiletWorld, onToiletLand, onToiletWalk, distToToilet, toiletClampToWalk, toiletWalkClamp, toiletDiveSpot, toiletPushOut, toiletFishable, toiletSellNear, toiletGroundY } from './toiletMark';
import { PB, distToLand, onLand, landSpot, pushStatic, stepSwim } from './boats/boatLogic';
import { canFishAt, castHitsLand } from './boats/fishLogic';
import { plazaGroundY } from './layout';
import { toiletParts } from './boats/toiletGeo';

describe('壽島馬桶可以登陸、釣魚、賣魚（t2170u）', () => {
  it('塊自己的座標跟模型一樣轉（來回轉回原點）；碼頭西端 50 m 沒變', () => {
    const w = toiletWorld(1.2, -0.4), l = toiletLocal(w.x, w.z);
    expect(l.lx).toBeCloseTo(1.2, 6); expect(l.lz).toBeCloseTo(-0.4, 6);
    expect(Math.hypot(T.x - PB.pierX1, T.z)).toBeCloseTo(50, 1);
  });
  it('站得住的範圍＝模型的水泥塊頂面（不是碎石）', () => {
    const { concrete } = toiletParts(false);
    const pos = concrete.attributes.position; let maxLx = 0, maxLz = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i); if (y < T.topY - 0.01) continue;
      const { lx, lz } = toiletLocal(pos.getX(i), pos.getZ(i));
      // 頂面那層（不算掉在上面的小碎塊）
      if (y > T.topY + 0.03) continue;
      maxLx = Math.max(maxLx, Math.abs(lx)); maxLz = Math.max(maxLz, Math.abs(lz));
    }
    concrete.dispose();
    expect(Math.abs(maxLx - T.hw)).toBeLessThan(0.08); expect(Math.abs(maxLz - T.hd)).toBeLessThan(0.08);
    expect(onToiletLand(T.x, T.z)).toBe(true); expect(onToiletWalk(T.x, T.z)).toBe(true);
    const edge = toiletWorld(T.hw - 0.1, 0);
    expect(onToiletLand(edge.x, edge.z)).toBe(true); expect(onToiletWalk(edge.x, edge.z)).toBe(false);
    const out = toiletWorld(0, T.hd + 0.3);
    expect(onToiletLand(out.x, out.z)).toBe(false);
  });
  it('算岸：上岸距離、落點夾到塊上、地面高度跟塊頂一樣', () => {
    const near = toiletWorld(0, T.hd + 2);
    expect(distToToilet(near.x, near.z)).toBeCloseTo(2, 5);
    expect(distToLand(near.x, near.z)).toBeCloseTo(2, 5);
    expect(onLand(T.x, T.z)).toBe(true);
    const s = landSpot(near.x, near.z)!;
    expect(s).not.toBeNull(); expect(onToiletWalk(s.x, s.z)).toBe(true);
    expect(landSpot(...Object.values(toiletWorld(0, T.hd + 9)) as [number, number])).toBeNull();
    expect(toiletGroundY(T.x, T.z)).toBe(T.groundY); expect(plazaGroundY(T.x, T.z)).toBe(T.groundY);
    expect(plazaGroundY(near.x, near.z)).toBe(0);
    const c = toiletClampToWalk(near.x, near.z); expect(onToiletWalk(c.x, c.z)).toBe(true);
  });
  it('走動：在塊上走不出去（停在邊上）；從海面一步跨不上來', () => {
    const p = { ...toiletWorld(0, 0) }; const prev = { ...p };
    const far = toiletWorld(0, 3); p.x = far.x; p.z = far.z;
    expect(toiletWalkClamp(p, prev.x, prev.z)).toBe(true); expect(onToiletWalk(p.x, p.z)).toBe(true);
    const sea = toiletWorld(0, 4), q = { ...toiletWorld(0, 0.2) };
    expect(toiletWalkClamp(q, sea.x, sea.z)).toBe(false);
  });
  it('釣魚：站在塊上可以釣、拋到塊上算打到岸；旁邊的海不算岸', () => {
    expect(toiletFishable(T.x, T.z)).toBe(true);
    expect(canFishAt('walk', { x: T.x, z: T.z })).toBe(true);
    expect(castHitsLand(T.x, T.z)).toBe(true);
    const w = toiletWorld(0, 8); expect(castHitsLand(w.x, w.z)).toBe(false);
  });
  it('賣魚：站在塊上、或船靠在 7 m 內可以賣；遠一點不行', () => {
    expect(toiletSellNear(T.x, T.z)).toBe(true);
    const b = toiletWorld(0, T.hd + 6.5); expect(toiletSellNear(b.x, b.z)).toBe(true);
    const f = toiletWorld(0, T.hd + 9); expect(toiletSellNear(f.x, f.z)).toBe(false);
  });
  it('下水：往最近的長邊跳到碎石外、在海裡', () => {
    const s = toiletDiveSpot(T.x, T.z)!;
    expect(s).not.toBeNull(); expect(onToiletLand(s.x, s.z)).toBe(false);
    const l = toiletLocal(s.x, s.z); expect(Math.abs(l.lz)).toBeGreaterThan(T.cd);
    expect(toiletDiveSpot(...Object.values(toiletWorld(0, 5)) as [number, number])).toBeNull();
  });
  it('跟伺服器 PlazaToiletTests 同一批點（兩邊一起改）', () => {
    for (const [x, z] of [[-75.36, -35.36], [-74.16, -35.85], [-76.70, -34.87], [-74.51, -35.78]]) { expect(onToiletWalk(x, z)).toBe(true); expect(onLand(x, z)).toBe(true); }
    for (const [x, z] of [[-73.24, -33.24], [-73.24, -37.48], [-78.19, -38.19]]) { expect(onToiletLand(x, z)).toBe(false); expect(onLand(x, z)).toBe(false); }
    expect(onToiletLand(-73.59, -35.85)).toBe(true); expect(onToiletWalk(-73.59, -35.85)).toBe(false);
    expect(distToToilet(-72.88, -32.88)).toBeCloseTo(2.5, 2);
    expect(T.x).toBe(-75.36); expect(T.z).toBe(-35.36);
    // 夾到可走範圍後四捨五入到公分還在範圍內
    const c = toiletClampToWalk(-60, -20); expect(onToiletWalk(+c.x.toFixed(2), +c.z.toFixed(2))).toBe(true);
  });
  it('船／游泳撞到水泥塊被推出去（四面都擋），不會穿過去', () => {
    for (const [lx, lz] of [[0, 1.2], [0, -1.2], [2.3, 0], [-2.3, 0], [0, 0]]) {
      const o = toiletWorld(lx, lz);
      expect(toiletPushOut(o, 0.45)).toBe(true);
      const l = toiletLocal(o.x, o.z);
      expect(Math.abs(l.lx) > T.cw + 0.44 || Math.abs(l.lz) > T.cd + 0.44).toBe(true);
    }
    // 船從南邊直直開過去：一直被擋在塊外
    const c = toiletWorld(0, 8); const b = { x: c.x, z: c.z, h: 0, v: 6 };
    const [fx, fz] = [T.x - c.x, T.z - c.z]; b.h = Math.atan2(-fx, -fz);
    for (let i = 0; i < 120; i++) { b.x += -Math.sin(b.h) * 0.1; b.z += -Math.cos(b.h) * 0.1; pushStatic(b as any); }
    const l = toiletLocal(b.x, b.z); expect(Math.abs(l.lz) > T.cd || Math.abs(l.lx) > T.cw).toBe(true);
    // 游過去也一樣
    const s = { ...toiletWorld(0, 4), h: 0 }; s.h = Math.atan2(-(T.x - s.x), -(T.z - s.z));
    for (let i = 0; i < 200; i++) stepSwim(s, 1, 0, 1 / 30);
    const ls = toiletLocal(s.x, s.z); expect(Math.abs(ls.lz) > T.cd + 0.4 || Math.abs(ls.lx) > T.cw + 0.4).toBe(true);
  });
});
