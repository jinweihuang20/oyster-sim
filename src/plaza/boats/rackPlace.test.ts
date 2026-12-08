import { describe, it, expect } from 'vitest';
import { planRackPlace, rackPlaceSpot, placeWhyText, fmtShort, RACK_PLACE } from './rackPlace';
import { distToLand } from './boatLogic';
import { readFileSync } from 'node:fs';

const pub = [
  { x: -52, z: -24 }, { x: -56, z: 22 }, { x: -76, z: -52 }, { x: -72, z: 58 },
  { x: -100, z: 12 }, { x: -112, z: 48 }, { x: -124, z: -40 },
];
const boat = (x: number, z: number, h = 0, v = 0) => ({ id: 0, x, z, h, v });

describe('放蚵棚預判（跟伺服器 RackPlace 同一套）', () => {
  it('蚵棚放在右舷外 3.3 m，架子跟船平行', () => {
    const p = rackPlaceSpot({ x: -80, z: 0, h: 0 }, 1);
    expect(p.x).toBeCloseTo(-76.7, 5);
    expect(p.z).toBeCloseTo(0, 5);
    expect(p.h).toBeCloseTo(Math.PI / 2, 5);
    const q = rackPlaceSpot({ x: -80, z: 0, h: 0 }, -1);
    expect(q.x).toBeCloseTo(-83.3, 5);
  });

  it('舊版藏按鈕的 6.7～10 m：船離碼頭 9.3 m，但蚵棚放在往外海那一舷 → 可以放', () => {
    // 船頭朝北（h=0）：右舷（+x）往碼頭、左舷（−x）往外海
    const b = boat(-48.5, 5, 0);
    expect(distToLand(b.x, b.z)).toBeCloseTo(9.31, 1); // 舊版客戶端要求船中心 ≥10.5 → 藏按鈕
    const plan = planRackPlace(b, pub, [b], 0, 0);
    expect(plan.ok).toBe(true);
    if (plan.ok) { expect(plan.spot.side).toBe(-1); expect(distToLand(plan.spot.x, plan.spot.z)).toBeGreaterThanOrEqual(10); }
  });

  it('靠海的西邊邊帶：船在 x=-138，兩舷蚵棚都在 x<-136 → 太靠海的邊邊了', () => {
    // 船頭朝西（h=π/2），兩舷一北一南，x 都是 −138 < −136（避開西邊沙洲）
    const b = boat(-138, 30, Math.PI / 2);
    const plan = planRackPlace(b, pub, [b], 0, 0);
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.err).toBe('edge');
  });

  it('南北邊帶：蚵棚中心 |z|>71 → edge', () => {
    const plan = planRackPlace(boat(-80, -73, 0), pub, [], 0, 0);
    // h=0：兩舷一東一西，z 都是 −73
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.err).toBe('edge');
  });

  it('離別的蚵棚太近：算出還差幾公尺', () => {
    const r = [{ x: -80, z: 0 }];
    const b = boat(-80, 6.7, 0); // 船頭朝北，兩舷在東西
    const plan = planRackPlace(b, r, [], 0, 0);
    expect(plan.ok).toBe(false);
    if (!plan.ok) {
      expect(plan.err).toBe('near_rack');
      // 蚵棚中心在船東／西 3.3 m → 離蚵棚 hypot(3.3, 6.7)≈7.47 → 差約 1.53
      expect(plan.short).toBeCloseTo(9 - Math.hypot(3.3, 6.7), 3);
      expect(placeWhyText(plan.err, plan.short)).toBe('離最近的蚵棚還差 1.6 公尺');
    }
  });

  it('兩舷都失敗：回右舷的原因（同伺服器 firstErr）', () => {
    // 右舷（+x）靠西邊外、左舷往東：船 x=-140 船頭朝北 → 右舷 x=-136.7 ok? 西邊界 −136
    const b = boat(-139.5, 30, Math.PI / 2);
    const plan = planRackPlace(b, pub, [], 0, 0);
    expect(plan.ok).toBe(false);
    if (!plan.ok) { expect(plan.sides[0].side).toBe(1); expect(plan.err).toBe(plan.sides[0].err); }
  });

  it('自己放滿 4 座／全海 120 座', () => {
    const b = boat(-80, 0, 0);
    const a = planRackPlace(b, pub, [], 4, 10);
    expect(!a.ok && a.err).toBe('own_max');
    const c = planRackPlace(b, pub, [], 1, 120);
    expect(!c.ok && c.err).toBe('sea_full');
    expect(placeWhyText('own_max')).toBe('你已經放滿 4 座蚵棚');
    expect(placeWhyText('sea_full')).toBe('海上蚵棚已滿');
  });

  it('船太快（伺服器 2.6）', () => {
    const p = planRackPlace(boat(-80, 0, 0, 2.7), pub, [], 0, 0);
    expect(!p.ok && p.err).toBe('fast');
    expect(planRackPlace(boat(-80, 0, 0, 2.5), pub, [], 0, 0).ok).toBe(true);
  });

  it('旁邊有別的船擋著：兩舷都被船壓到 → near_boat', () => {
    const b = boat(-80, 0, 0);
    const right = rackPlaceSpot(b, 1), left = rackPlaceSpot(b, -1);
    const others = [b, { id: 1, x: right.x, z: right.z, h: right.h }, { id: 2, x: left.x, z: left.z, h: left.h }];
    const p = planRackPlace(b, pub, others, 0, 0);
    expect(!p.ok && p.err).toBe('near_boat');
  });

  it('差幾公尺無條件進位到 0.1', () => {
    expect(fmtShort(2.31)).toBe('2.4');
    expect(fmtShort(2.3)).toBe('2.3');
    expect(fmtShort(0.01)).toBe('0.1');
    expect(RACK_PLACE.minLand).toBe(10);
    expect(RACK_PLACE.minApart).toBe(9);
  });

  it('蚵棚相關錯誤訊息沒有空字串（以前 slow 是空的，放太快只跳空白提示）', () => {
    const src = readFileSync(new URL('./plazaRacks.ts', import.meta.url), 'utf8');
    const blk = src.slice(src.indexOf('const ERR: Record<string, string> = {'), src.indexOf('};', src.indexOf('const ERR: Record<string, string> = {')));
    const vals = [...blk.matchAll(/(\w+): '((?:[^'\\]|\\.)*)'/g)].map(m => [m[1], m[2]] as const);
    expect(vals.length).toBeGreaterThan(15);
    for (const [k, v] of vals) expect(v.trim(), k).not.toBe('');
    expect(vals.find(([k]) => k === 'slow')?.[1]).toBe('放太快了，稍等幾秒再放');
  });
});
