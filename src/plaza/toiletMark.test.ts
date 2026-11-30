import { describe, it, expect } from 'vitest';
import { TOILET_MARK as T, toiletFogDist, toiletNear } from './toiletMark';
import { PB, dockSlot, distToPier } from './boats/boatLogic';
import { ISLET } from './islet';
import { PLAT } from './promenade';
import { toiletParts } from './boats/toiletGeo';

describe('壽島馬桶地標', () => {
  it('在碼頭西端往西北 50 m（北＝-Z、西＝-X）', () => {
    const dx = T.x - PB.pierX1, dz = T.z - 0;
    expect(Math.hypot(dx, dz)).toBeCloseTo(50, 1);
    expect(dx).toBeLessThan(0); expect(dz).toBeLessThan(0);
    expect(Math.abs(Math.abs(dx) - Math.abs(dz))).toBeLessThan(0.05);
  });

  it('在海面範圍內，離岸、碼頭船位、沙洲、海堤觀景台、煙火區都夠遠', () => {
    const R = T.r * T.scale;
    expect(T.x - R).toBeGreaterThan(PB.sea.x0); expect(T.x + R).toBeLessThan(PB.sea.x1);
    expect(T.z - R).toBeGreaterThan(PB.sea.z0); expect(T.z + R).toBeLessThan(PB.sea.z1);
    // 離碼頭／本島岸都遠（自己現在也算岸，t2170u）
    expect(Math.min(distToPier(T.x, T.z), PB.shoreX - T.x)).toBeGreaterThan(20);
    for (let i = 0; i < PB.count; i++) { const s = dockSlot(i); expect(Math.hypot(s.x - T.x, s.z - T.z)).toBeGreaterThan(30); }
    expect(Math.hypot(ISLET.cx - T.x, ISLET.cz - T.z)).toBeGreaterThan(40);
    expect(PLAT.x0 - T.x).toBeGreaterThan(40);
    expect(T.x).toBeGreaterThan(-175 + 50); // 煙火在 x ≤ -175
  });

  it('霧裁距離與靠近提示', () => {
    expect(toiletFogDist(T.x, T.z)).toBe(0);
    expect(toiletFogDist(PB.pierX1, 0)).toBeGreaterThan(45);
    expect(toiletNear(T.x + 10, T.z)).toBe(true);
    expect(toiletNear(PB.pierX1, 0)).toBe(false);
  });

  it('模型：兩組幾何、在地標位置、塊頂高出水面、大小約 2.5 × 1.5 m（放大後）', () => {
    for (const lo of [false, true]) {
      const { concrete, porcelain } = toiletParts(lo);
      concrete.computeBoundingBox(); porcelain.computeBoundingBox();
      const cb = concrete.boundingBox!, pb = porcelain.boundingBox!;
      const cx = (cb.min.x + cb.max.x) / 2, cz = (cb.min.z + cb.max.z) / 2;
      expect(Math.hypot(cx - T.x, cz - T.z)).toBeLessThan(0.5);
      expect(pb.min.y).toBeGreaterThan(PB.waterY + 0.4);
      expect(pb.max.y).toBeLessThan(T.topY + 0.5);
      expect(cb.max.y).toBeGreaterThan(PB.waterY + 0.5);
      expect(cb.min.y).toBeLessThan(PB.waterY);
      expect(porcelain.attributes.color).toBeTruthy();
      expect(porcelain.attributes.position.count).toBeLessThan(2500);
      concrete.dispose(); porcelain.dispose();
    }
  });
});
