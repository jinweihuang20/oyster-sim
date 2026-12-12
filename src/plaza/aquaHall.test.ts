import { describe, expect, it } from 'vitest';
import { HALL, hallTank, hallTanks, nearestHallTank, normHallSlot } from './aquaHall';

describe('北側海生館', () => {
  it('兩側各 8 座，槽號不重複，站位在長廊上', () => {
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
  });

  it('站在缸前找得到最近的一座', () => {
    const t = hallTank(3)!;
    expect(nearestHallTank(t.standX, t.standZ)?.slot).toBe(3);
    expect(nearestHallTank(t.standX + 8, t.standZ)).toBeNull();
  });

  it('槽位資料缺暱稱時仍能看', () => {
    const s = normHallSlot({ slot: 2, k: 'abc', fish: [{ sp: 'mullet', kg: 1.2, gold: true }] });
    expect(s?.nick).toBe('剝蚵人');
    expect(s?.fish[0]?.gold).toBe(true);
    expect(normHallSlot({ slot: 99, k: 'abc' })).toBeNull();
  });
});
