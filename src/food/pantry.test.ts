import { describe, it, expect } from 'vitest';
import { FOOD_BY_ID, FOOD_RATE } from './ingredients';
import { shuckFoodOf, countPairedScoop } from './pantry';

/** 固定種子亂數（mulberry32） */
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

describe('入碗額外撈到大蚵／石蚵（比照蝦仁／花枝）', () => {
  it('機率設定：與蝦仁／花枝同一套地點機率，撈到時大蚵、石蚵各一半', () => {
    expect(FOOD_RATE.oyBigShare).toBe(0.5);
    expect(FOOD_RATE.oyBigShare).toBe(FOOD_RATE.shrimpShare);
    expect(FOOD_RATE.scoop.home).toBe(0.50);
    expect(FOOD_RATE.scoop.waisan).toBe(0.70);
    expect(FOOD_RATE.scoop.plaza).toBe(0.60);
    expect('bigShare' in FOOD_RATE).toBe(false);
    expect('rockShare' in FOOD_RATE).toBe(false);
  });

  it('各大點：大蚵、石蚵各自機率等於同地點的蝦仁、花枝', () => {
    const N = 40_000;
    for (const loc of ['home', 'wanggong', 'dongshi', 'budai', 'waisan', 'plaza'] as const) {
      const p = FOOD_RATE.scoop[loc];
      const exp = p * 0.5;
      const sea = { first: 0, second: 0 }, oy = { first: 0, second: 0 };
      const rSea = rng(42 + loc.length * 17), rOy = rng(42 + loc.length * 17);
      for (let i = 0; i < N; i++) {
        const a = countPairedScoop(loc, 1, FOOD_RATE.shrimpShare, false, rSea);
        sea.first += a.first; sea.second += a.second;
        const b = countPairedScoop(loc, 1, FOOD_RATE.oyBigShare, false, rOy);
        oy.first += b.first; oy.second += b.second;
      }
      expect(sea.first, `${loc} 蝦仁`).toBe(oy.first);
      expect(sea.second, `${loc} 花枝`).toBe(oy.second);
      expect(oy.first / N).toBeGreaterThan(exp - 0.015);
      expect(oy.first / N).toBeLessThan(exp + 0.015);
      expect(oy.second / N).toBeGreaterThan(exp - 0.015);
      expect(oy.second / N).toBeLessThan(exp + 0.015);
    }
  });

  it('一般蚵仔入碗仍給一份 oyster，大蚵／石蚵是另外撈到、不取代', () => {
    const r = rng(9);
    for (let i = 0; i < 300; i++) expect(shuckFoodOf('oyster', false, false)).toBe('oyster');
    // 額外掉落即使每次都中，也不會改寫 shuck 的一般蚵仔
    const hit = countPairedScoop('waisan', 1, FOOD_RATE.oyBigShare, false, r);
    expect((hit.first + hit.second) <= 1).toBe(true);
    expect(shuckFoodOf('oyster')).toBe('oyster');
  });

  it('外傘頂洲、圖鑑大蚵／臉盆蚵固定給大蚵', () => {
    expect(shuckFoodOf('oyster', true, false)).toBe('bigoy');
    expect(shuckFoodOf('bigoy', false, false)).toBe('bigoy');
    expect(shuckFoodOf('bigoy', true, false)).toBe('bigoy');
  });

  it('圖鑑石蚵固定給石蚵', () => {
    expect(shuckFoodOf('rockoy', false, false)).toBe('rockoy');
    expect(shuckFoodOf('rockoy')).toBe('rockoy');
  });

  it('教學不給：入碗主料與額外大蚵／石蚵都不發', () => {
    expect(shuckFoodOf('oyster', false, true)).toBeNull();
    expect(shuckFoodOf('oyster', true, true)).toBeNull();
    expect(shuckFoodOf('bigoy', false, true)).toBeNull();
    expect(shuckFoodOf('rockoy', false, true)).toBeNull();
    const always = () => 0;
    expect(countPairedScoop('home', 10, FOOD_RATE.oyBigShare, true, always)).toEqual({ first: 0, second: 0 });
    expect(countPairedScoop('waisan', 10, FOOD_RATE.shrimpShare, true, always)).toEqual({ first: 0, second: 0 });
  });

  it('食材介紹符合新規則：不寫機率數字；烹飪缺料提示沿用 how', () => {
    expect(FOOD_BY_ID.bigoy.how).toBe('剝蚵仔入碗時常會順便撈到；外傘頂洲每顆都是大蚵，剝到圖鑑的大蚵或大如臉盆的蚵也一定得一份');
    expect(FOOD_BY_ID.rockoy.how).toBe('剝蚵仔入碗時常會順便撈到；剝到圖鑑的石蚵一定得一份');
    expect(FOOD_BY_ID.bigoy.how).not.toMatch(/\d|%/);
    expect(FOOD_BY_ID.rockoy.how).not.toMatch(/\d|%/);
  });
});
