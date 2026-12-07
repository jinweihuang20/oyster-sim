import { describe, it, expect } from 'vitest';
import { FOOD_BY_ID, FOOD_RATE } from './ingredients';
import { shuckFoodOf } from './pantry';

/** 固定種子亂數（mulberry32） */
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

describe('一般蚵仔入碗改給大蚵／石蚵', () => {
  it('機率設定：大蚵、石蚵各 5%，其餘一般蚵仔', () => {
    expect(FOOD_RATE.bigShare).toBe(0.05);
    expect(FOOD_RATE.rockShare).toBe(0.05);
    expect(FOOD_RATE.bigShare + FOOD_RATE.rockShare).toBeCloseTo(0.1);
  });

  it('一般蚵仔約 5% 給大蚵、約 5% 給石蚵、其餘一般蚵仔（互斥、只給一份）', () => {
    const r = rng(42), N = 40_000, cnt = { oyster: 0, bigoy: 0, rockoy: 0, none: 0 };
    for (let i = 0; i < N; i++) {
      const id = shuckFoodOf('oyster', false, false, r);
      if (!id) cnt.none++; else cnt[id]++;
    }
    expect(cnt.none).toBe(0);
    expect(cnt.oyster + cnt.bigoy + cnt.rockoy).toBe(N);
    expect(cnt.bigoy / N).toBeGreaterThan(0.04);
    expect(cnt.bigoy / N).toBeLessThan(0.06);
    expect(cnt.rockoy / N).toBeGreaterThan(0.04);
    expect(cnt.rockoy / N).toBeLessThan(0.06);
    expect(cnt.oyster / N).toBeGreaterThan(0.88);
    expect(cnt.oyster / N).toBeLessThan(0.92);
  });

  it('邊界：擲到的值落在哪一段就給對應那一份', () => {
    expect(shuckFoodOf('oyster', false, false, () => 0)).toBe('bigoy');
    expect(shuckFoodOf('oyster', false, false, () => FOOD_RATE.bigShare - 1e-12)).toBe('bigoy');
    expect(shuckFoodOf('oyster', false, false, () => FOOD_RATE.bigShare)).toBe('rockoy');
    expect(shuckFoodOf('oyster', false, false, () => FOOD_RATE.bigShare + FOOD_RATE.rockShare - 1e-12)).toBe('rockoy');
    expect(shuckFoodOf('oyster', false, false, () => FOOD_RATE.bigShare + FOOD_RATE.rockShare)).toBe('oyster');
    expect(shuckFoodOf('oyster', false, false, () => 0.99)).toBe('oyster');
  });

  it('外傘頂洲、圖鑑大蚵／臉盆蚵固定給大蚵，不受 5% 影響', () => {
    const alwaysRock = () => 0.06; // 若誤走一般路徑會給石蚵
    expect(shuckFoodOf('oyster', true, false, alwaysRock)).toBe('bigoy');
    expect(shuckFoodOf('bigoy', false, false, alwaysRock)).toBe('bigoy');
    expect(shuckFoodOf('bigoy', true, false, () => 0.99)).toBe('bigoy');
    const r = rng(7);
    for (let i = 0; i < 200; i++) {
      expect(shuckFoodOf('oyster', true, false, r)).toBe('bigoy');
      expect(shuckFoodOf('bigoy', false, false, r)).toBe('bigoy');
    }
  });

  it('圖鑑石蚵固定給石蚵', () => {
    expect(shuckFoodOf('rockoy', false, false, () => 0)).toBe('rockoy');
    expect(shuckFoodOf('rockoy', false, false, () => 0.99)).toBe('rockoy');
  });

  it('教學不給', () => {
    expect(shuckFoodOf('oyster', false, true, () => 0)).toBeNull();
    expect(shuckFoodOf('oyster', true, true, () => 0)).toBeNull();
    expect(shuckFoodOf('bigoy', false, true, () => 0)).toBeNull();
    expect(shuckFoodOf('rockoy', false, true, () => 0)).toBeNull();
  });

  it('食材介紹符合新規則：不寫機率數字；烹飪缺料提示沿用 how', () => {
    expect(FOOD_BY_ID.bigoy.how).toBe('剝蚵仔入碗時偶爾會是大蚵；外傘頂洲每顆都是大蚵，剝到圖鑑的大蚵或大如臉盆的蚵也一定得一份');
    expect(FOOD_BY_ID.rockoy.how).toBe('剝蚵仔入碗時偶爾會是石蚵；剝到圖鑑的石蚵一定得一份');
    expect(FOOD_BY_ID.bigoy.how).not.toMatch(/\d|%/);
    expect(FOOD_BY_ID.rockoy.how).not.toMatch(/\d|%/);
  });
});
