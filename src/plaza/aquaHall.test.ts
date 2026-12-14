import { afterEach, describe, expect, it } from 'vitest';
import { HALL, hallBlocked, hallObstacles, hallTank, hallTanks, nearestHallTank, normHallSlot, resetHall, setHall } from './aquaHall';

describe('北側水族館', () => {
  afterEach(() => resetHall());
  it('兩側各 14 座，舊槽號留在原側，新增的接在後面', () => {
    const tanks = hallTanks();
    expect(tanks).toHaveLength(HALL.slotsPerSide * 2);
    expect(new Set(tanks.map(t => t.slot)).size).toBe(tanks.length);
    for (const t of tanks) {
      expect(t.standX).toBeGreaterThan(HALL.x0);
      expect(t.standX).toBeLessThan(HALL.x1);
      expect(t.z).toBeLessThan(HALL.z1);
      expect(t.z).toBeGreaterThan(HALL.z0);
    }
    expect(hallTank(0)?.side).toBe('west');
    expect(hallTank(8)?.side).toBe('east');
    expect(hallTank(16)?.side).toBe('west');
    expect(hallTank(22)?.side).toBe('east');
    expect(hallTank(27)?.side).toBe('east');
    const west = tanks.filter(t => t.side === 'west').sort((a, b) => a.z - b.z);
    for (let i = 1; i < west.length; i++) {
      const gap = west[i].z - west[i - 1].z;
      if (gap < 4) expect(gap).toBeLessThan(3);
    }
  });

  it('站在缸前找得到最近的一座，走在長廊中間不會出現', () => {
    const t = hallTank(3)!;
    expect(nearestHallTank(t.standX, t.standZ)?.slot).toBe(3);
    expect(nearestHallTank(t.standX + 8, t.standZ)).toBeNull();
    const cx = (HALL.x0 + HALL.x1) / 2;
    expect(Math.abs(cx - t.standX)).toBeGreaterThan(HALL.near);
    expect(nearestHallTank(cx, t.standZ)).toBeNull();
  });

  it('槽位資料缺暱稱時仍能看', () => {
    const s = normHallSlot({ slot: 2, k: 'abc', fish: [{ sp: 'mullet', kg: 1.2, gold: true }] });
    expect(s?.nick).toBe('剝蚵人');
    expect(s?.fish[0]?.gold).toBe(true);
    expect(s?.fishCount).toBe(1);
    const many = normHallSlot({ slot: 2, k: 'abc', fishCount: 12, fish: Array.from({ length: 8 }, () => ({ sp: 'mullet', kg: 1 })) });
    expect(many?.fish).toHaveLength(8);
    expect(many?.fishCount).toBe(12);
    expect(normHallSlot({ slot: 99, k: 'abc' })).toBeNull();
  });

  it('館開著才有碰撞；牆和缸擋住，門口、長廊、缸前站位走得過', () => {
    expect(hallObstacles()).toEqual([]);
    setHall([], 'me');
    expect(hallObstacles().length).toBeGreaterThan(20);
    const cx = (HALL.x0 + HALL.x1) / 2;
    expect(hallBlocked(cx, -30)).toBe(false);
    expect(hallBlocked(cx, HALL.z1)).toBe(false);
    for (const g of [-17, -44, -62]) expect(hallBlocked(HALL.x0, g)).toBe(false);
    expect(hallBlocked((HALL.x0 + HALL.x1) / 2, HALL.z1)).toBe(false);
    expect(hallBlocked(HALL.x0 + 0.18, -30)).toBe(true);
    expect(hallBlocked(HALL.x1 - 0.18, -30)).toBe(true);
    expect(hallBlocked(cx, HALL.z0 + 0.18)).toBe(true);
    for (const t of hallTanks()) {
      expect(hallBlocked(t.standX, t.standZ)).toBe(false);
      expect(hallBlocked(t.x, t.z)).toBe(true);
    }
  });
});
