import { describe, it, expect } from 'vitest';
import { PB } from './boats/boatLogic';
import { canFishAt, castHitsLand } from './boats/fishLogic';
import { DOCK_SPAWN, plazaDockSpawn } from './dockSpawn';

describe('主選單「釣魚」碼頭站位', () => {
  const samples = [0, 0.25, 0.5, 0.75, 1].flatMap(a => [0, 0.5, 1].map(b => plazaDockSpawn(((v) => () => v.shift() ?? 0)([a, b]))));

  it('一定站在棧橋上、走路夾限內（不會被推回岸邊或掉進海）', () => {
    for (const p of samples) {
      expect(p.x).toBeLessThan(PB.shoreX);
      expect(p.x).toBeGreaterThanOrEqual(PB.pierX1 + 0.35);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(PB.pierHalfW - 0.3);
    }
  });

  it('站的地方可以直接釣魚', () => {
    for (const p of samples) expect(canFishAt('walk', p)).toBe(true);
  });

  it('面向西邊大海：正前方幾公尺都是海面，不會拋到岸上', () => {
    for (const p of samples) {
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      expect(fx).toBeCloseTo(-1, 6);
      expect(Math.abs(fz)).toBeLessThan(1e-6);
      for (const d of [4, 8, 15]) expect(castHitsLand(p.x + fx * d, p.z + fz * d)).toBe(false);
    }
  });

  it('隨機站位分散在棧橋端', () => {
    const a = plazaDockSpawn(() => 0), b = plazaDockSpawn(() => 1);
    expect(a.x).toBeCloseTo(DOCK_SPAWN.x0, 6);
    expect(b.x).toBeCloseTo(DOCK_SPAWN.x1, 6);
    expect(a.z).toBeCloseTo(-DOCK_SPAWN.halfZ, 6);
    expect(b.z).toBeCloseTo(DOCK_SPAWN.halfZ, 6);
    const p = plazaDockSpawn(() => 7);
    expect(p.x).toBeCloseTo(DOCK_SPAWN.x1, 6);
  });
});
