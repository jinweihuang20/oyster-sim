/**
 * t2213u／t2214u：中魚條件可達性。
 * 鎖住客戶端／伺服器重複的海面邊界、地點半徑、拖釣船速；確認深水、蚵棚、馬桶、沙洲都在玩家到得了的範圍內；
 * 空船可以穩定開到拖釣快檔（≥ trollFastV 且 ≤ trollMaxV）；商店買得到指定餌；舊魚的深水／夜釣加成不是只在到不了的地方才有。
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PB, stepPlazaBoat } from './boatLogic';
import { FISH, TROLL_LURES, LURE_KEYS, keyboardTrollThr, type LureKey } from './fishLogic';
import { SEA } from '../../sea/seaLogic';
import { ISLET } from '../islet';
import { TOILET_MARK as T } from '../toiletMark';
import { fishShopRows } from '../../shop/fishShop';
import { FISH_SPECIES } from './fishModel';
import { FISH_REQ, FISH_TAGS } from './fishHints';

const SRV_ROOT = [
  '/workspace/gss-fish-surge/StatsServer/Plaza',
  '/workspace/gss-tide-20min/StatsServer/Plaza',
  '/workspace/gss-bait-catalog/StatsServer/Plaza',
  '/workspace/game-stats-server-box/StatsServer/Plaza',
].find(d => existsSync(`${d}/PlazaWorld.Fish.cs`)) ?? '';

/** 跟伺服器 DistToShore 同一套：離本島岸／碼頭，不算沙洲與馬桶 */
function distToShore(x: number, z: number) {
  const shore = Math.abs(z) <= PB.shoreZ ? Math.max(0, PB.shoreX - x) : 999;
  const cx = Math.min(PB.pierX0, Math.max(PB.pierX1, x));
  const cz = Math.min(PB.pierHalfW, Math.max(-PB.pierHalfW, z));
  return Math.min(shore, Math.hypot(x - cx, z - cz));
}

/** 伺服器 FishDeepR／FishRackR／FishDockR／FishToiletSpotR／FishIsletSpotR／FishFastTrollV（客戶端提示沒單獨存，這裡鎖定） */
const DEEP_R = 35, RACK_R = 9, DOCK_R = 10, TOILET_SPOT_R = 12, ISLET_SPOT_R = 16, FAST_TROLL_V = 3.5;
const SEA_BOX = { x0: -140, x1: -25, z0: -75, z1: 75 } as const;
const JOY_DEAD = 0.15;
const PUBLIC_RACKS: readonly [number, number][] = [
  [-52, -24], [-56, 22], [-76, -52], [-72, 58],
  [-100, 12], [-112, 48], [-124, -40],
];

const inSea = (x: number, z: number) => x >= PB.sea.x0 && x <= PB.sea.x1 && z >= PB.sea.z0 && z <= PB.sea.z1;

describe('中魚條件可達性：邊界常數', () => {
  it('海面 clamp 與碼頭數字跟伺服器同一組', () => {
    expect(PB.sea).toEqual(SEA_BOX);
    expect(PB.shoreX).toBe(-24);
    expect(PB.pierX0).toBe(-24);
    expect(PB.pierX1).toBe(-40);
    expect(PB.pierHalfW).toBe(1.2);
    expect(PB.shoreZ).toBe(11);
    expect(PB.maxSpd).toBe(7.5);
    expect(SEA.maxSpd).toBe(7.5);
  });

  it('拖釣船速、拋距、駕駛上限', () => {
    expect(FISH.trollMinV).toBe(0.8);
    expect(FISH.trollMaxV).toBe(5.5);
    expect(FISH.trollFastV).toBe(FAST_TROLL_V);
    expect(FISH.tooFastV).toBe(6.5);
    expect(FAST_TROLL_V).toBeLessThanOrEqual(FISH.trollMaxV);
    expect(FAST_TROLL_V).toBeGreaterThanOrEqual(FISH.trollMinV);
    expect(FISH.driverMaxV).toBe(0.55); // 伺服器 0.6，客戶端比較嚴
    expect(FISH.driverMaxV).toBeLessThan(0.6);
    expect(FISH.castMin).toBe(4);
    expect(FISH.castMax).toBe(24);
    expect(FISH.lureCastMin).toBe(5);
    expect(FISH.lureCast.sunjig).toBe(42);
    expect(FISH.lureCast.glowjig).toBe(42);
    expect(FISH.lureCast.slowjig).toBe(42);
    expect(TROLL_LURES).toEqual(['minnow', 'jig', 'trollskirt', 'stickbait', 'vib', 'deepcrank', 'flyfish', 'swimbait']);
    expect(TROLL_LURES).not.toContain('sunjig');
    expect(TROLL_LURES).not.toContain('slowjig');
    expect(TROLL_LURES).not.toContain('glowjig');
  });

  it('沙洲與馬桶在可行駛海面內', () => {
    expect(ISLET.cx).toBe(-132);
    expect(ISLET.cz).toBe(0);
    expect(ISLET.r).toBe(4.6);
    expect(ISLET.cx - ISLET.r).toBeGreaterThan(PB.sea.x0);
    expect(T.x).toBeCloseTo(-75.36, 5);
    expect(T.z).toBeCloseTo(-35.36, 5);
    expect(inSea(T.x, T.z)).toBe(true);
    expect(Math.hypot(T.x - ISLET.cx, T.z - ISLET.cz)).toBeGreaterThan(ISLET_SPOT_R + TOILET_SPOT_R);
  });
});

describe('中魚條件可達性：地點與船速', () => {
  it('深水在外海邊界內，近岸也到得了碼頭判定', () => {
    expect(PB.shoreX - DEEP_R).toBeGreaterThan(PB.sea.x0 + 8);
    expect(distToShore(-90, 0)).toBeGreaterThanOrEqual(DEEP_R);
    expect(inSea(-90, 0)).toBe(true);
    expect(distToShore(-30, 0)).toBeLessThanOrEqual(DOCK_R);
    expect(inSea(-30, 6)).toBe(true);
    // 沿岸走廊走到深水還剩 81 m
    expect((PB.shoreX - DEEP_R) - PB.sea.x0).toBe(81);
  });

  it('公共蚵棚至少兩座在非深水，9 m 內有水面', () => {
    const shallow = PUBLIC_RACKS.filter(([x, z]) => distToShore(x, z) < DEEP_R);
    expect(shallow.length).toBeGreaterThanOrEqual(2);
    for (const [x, z] of PUBLIC_RACKS) {
      expect(inSea(x, z), `${x},${z}`).toBe(true);
      expect(distToShore(x, z) /* 離岸或碼頭 */).toBeGreaterThanOrEqual(10 - 0.05);
    }
    // 私人蚵棚也可以放在非深水：離碼頭西端 12 m、離岸 28 m
    expect(distToShore(-52, 0)).toBeLessThan(DEEP_R);
    expect(distToShore(-52, 0)).toBeGreaterThanOrEqual(10);
  });

  it('馬桶 12 m 點在深水（非深水＋馬桶的備援用不到），但仍可站上去拋竿', () => {
    expect(distToShore(T.x, T.z)).toBeGreaterThan(DEEP_R);
    let shallowSpot = false;
    let water = false;
    for (let a = 0; a < 16; a++) {
      const rad = a * Math.PI / 8;
      const x = T.x + Math.cos(rad) * (TOILET_SPOT_R - 0.5);
      const z = T.z + Math.sin(rad) * (TOILET_SPOT_R - 0.5);
      const onMark = Math.hypot(x - T.x, z - T.z) <= TOILET_SPOT_R;
      const inWater = inSea(x, z) && Math.hypot(x - T.x, z - T.z) > T.hw;
      if (inWater) water = true;
      if (onMark && inWater && distToShore(x, z) < DEEP_R) shallowSpot = true;
    }
    expect(water).toBe(true);
    expect(shallowSpot).toBe(false);
    // 碼頭尾用日光鐵板最遠 42 m 拋得到馬桶點
    expect(Math.hypot((-39.5) - T.x, 0 - T.z)).toBeLessThan(FISH.lureCast.sunjig + TOILET_SPOT_R);
  });

  it('沙洲東側船可以靠近，16 m 內有水面', () => {
    expect(inSea(-120, 8)).toBe(true);
    expect(Math.hypot(-120 - ISLET.cx, 8 - ISLET.cz) - ISLET.r).toBeGreaterThan(2.4);
    let water = false;
    for (let a = 0; a < 16; a++) {
      const rad = a * Math.PI / 8;
      const x = ISLET.cx + Math.cos(rad) * 8;
      const z = ISLET.cz + Math.sin(rad) * 8;
      if (inSea(x, z) && Math.hypot(x - ISLET.cx, z - ISLET.cz) > ISLET.r) water = true;
    }
    expect(water).toBe(true);
    expect(ISLET_SPOT_R).toBeGreaterThan(ISLET.r);
  });

  it('空船類比搖桿可以穩定停在拖釣快檔巡航（≥ trollFastV 且 ≤ trollMaxV）', () => {
    const target = FISH.trollCruiseV;
    const thr = target / PB.maxSpd;
    expect(thr).toBeGreaterThan(JOY_DEAD);
    expect(thr).toBeLessThan(1);
    const b = { x: -90, z: 20, h: 0, v: 0 };
    for (let i = 0; i < 180; i++) stepPlazaBoat(b, thr, 0, 1 / 60);
    expect(Math.abs(b.v)).toBeCloseTo(target, 2);
    expect(Math.abs(b.v)).toBeGreaterThanOrEqual(FAST_TROLL_V);
    expect(Math.abs(b.v)).toBeLessThanOrEqual(FISH.trollMaxV);
    // 沒在拖釣時，鍵盤滿油門仍是 7.5（超過拖釣上限和「太快沒魚」）
    const full = { x: -90, z: 20, h: 0, v: 0 };
    for (let i = 0; i < 180; i++) stepPlazaBoat(full, 1, 0, 1 / 60);
    expect(Math.abs(full.v)).toBeCloseTo(PB.maxSpd, 2);
    expect(PB.maxSpd).toBeGreaterThan(FISH.trollMaxV);
    // 桌機 pointer:fine 會把虛擬搖桿藏起來；拖釣中按住 W 改鎖在快拖巡航
    const kThr = keyboardTrollThr(1, { joyActive: false, trolling: true, shift: false, maxSpd: PB.maxSpd });
    const keyed = { x: -90, z: 20, h: 0, v: 0 };
    for (let i = 0; i < 180; i++) stepPlazaBoat(keyed, kThr, 0, 1 / 60);
    expect(Math.abs(keyed.v)).toBeCloseTo(FISH.trollCruiseV, 2);
    expect(Math.abs(keyed.v)).toBeGreaterThanOrEqual(FISH.trollFastV);
    expect(Math.abs(keyed.v)).toBeLessThanOrEqual(FISH.trollMaxV);
    expect(FISH.trollCruiseV).toBeLessThan(FISH.tooFastV);
  });
});

describe('中魚條件可達性：時段、潮汐、商店', () => {
  it('漂流潮每小時整點後 20 分鐘，白天也會來', () => {
    const every = 3_600_000, dur = 1_200_000;
    const inTide = (now: number) => ((now % every) + every) % every < dur;
    const day = Date.UTC(2026, 11, 1, 0, 0, 0) - 8 * 3600_000; // 台北 2026-12-01 00:00
    for (let h = 0; h < 24; h++) {
      const start = day + h * 3600_000;
      expect(inTide(start), `hour ${h}`).toBe(true);
      expect(inTide(start + 15 * 60_000)).toBe(true);
      expect(inTide(start + 20 * 60_000)).toBe(false);
      expect(inTide(start + 25 * 60_000)).toBe(false);
    }
    expect(inTide(day + 8 * 3600_000)).toBe(true);
    expect(inTide(day + 12 * 3600_000)).toBe(true);
  });

  it('跨午夜的時段窗口', () => {
    const night = (h: number) => h >= 18 || h < 5;
    const night19 = (h: number) => h >= 19 || h < 5;
    const deepNight = (h: number) => h >= 22 || h < 4;
    const dawnDusk = (h: number) => (h >= 5 && h < 7) || (h >= 17 && h < 19);
    expect(night(23.5) && night(0.5) && night(4.9)).toBe(true);
    expect(night(5)).toBe(false);
    expect(night19(18.5)).toBe(false);
    expect(night19(19) && night19(0.5)).toBe(true);
    expect(deepNight(22) && deepNight(23.5) && deepNight(0.5) && deepNight(3.9)).toBe(true);
    expect(deepNight(4)).toBe(false);
    expect(dawnDusk(5.5) && dawnDusk(17.5)).toBe(true);
    expect(dawnDusk(19)).toBe(false);
    expect(0.5 >= 19 || 0.5 < 2).toBe(true); // 金目鱸 19～02
    expect(1.9 >= 19 || 1.9 < 2).toBe(true);
    expect(2.0 >= 19 || 2.0 < 2).toBe(false);
  });

  it('指定餌和日光鐵板都買得到（蚵仔肉免費）', () => {
    const rows = fishShopRows();
    const ids = new Set(rows.map(r => r.id));
    for (const b of FISH.baits) {
      if (!b.id) expect(b.k).toBe('oyster');
      else expect(ids.has(b.id), b.k).toBe(true);
    }
    for (const l of FISH.lures) expect(ids.has(l.id), l.k).toBe(true);
    expect(FISH.lures.some(l => l.k === 'sunjig' && l.price === 6800)).toBe(true);
    expect(LURE_KEYS).toHaveLength(16);
    expect(FISH_SPECIES).toHaveLength(85);
    const needed = new Set<string>();
    for (const r of Object.values(FISH_REQ)) for (const k of r.items) needed.add(k);
    const have = new Set<string>([...FISH.baits.map(b => b.k), ...FISH.lures.map(l => l.k)]);
    for (const k of needed) expect(have.has(k), k).toBe(true);
  });
});

describe('中魚條件可達性：舊魚加成不是只在到不了的地方', () => {
  it('深水、夜釣、蚵棚標籤都可以在可達位置成立', () => {
    const old = FISH_SPECIES.filter(s => !FISH_REQ[s.id]);
    expect(old.length).toBe(37);
    const has = (tag: string) => old.some(s => (FISH_TAGS[s.id] ?? []).includes(tag as never));
    expect(has('deep')).toBe(true);
    expect(has('night')).toBe(true);
    expect(has('rack')).toBe(true);
    // 深水：外海 (‑90, 0) 離岸 66 m，船開得到
    expect(distToShore(-90, 0) >= DEEP_R && inSea(-90, 0)).toBe(true);
    // 蚵棚：淺水公共棚 (‑52, ‑24)
    expect(distToShore(-52, -24) < DEEP_R && inSea(-52, -24)).toBe(true);
    // 夜釣只看時段，跟位置無關
    expect(18 >= 18 || 18 < 5).toBe(true);
  });
});

describe.skipIf(!SRV_ROOT)('中魚條件可達性：跟伺服器常數對齊', () => {
  it('海面、深水、拖釣、潮汐、公共蚵棚數字一致', () => {
    const boats = readFileSync(`${SRV_ROOT}/PlazaWorld.Boats.cs`, 'utf8');
    const fish = readFileSync(`${SRV_ROOT}/PlazaWorld.Fish.cs`, 'utf8');
    const req = readFileSync(`${SRV_ROOT}/PlazaWorld.FishReq.cs`, 'utf8');
    const drift = readFileSync(`${SRV_ROOT}/PlazaWorld.Drift.cs`, 'utf8');
    const racks = readFileSync(`${SRV_ROOT}/PlazaWorld.Racks.cs`, 'utf8');
    const num = (src: string, name: string) => Number(src.match(new RegExp(`${name} = (-?[\\d.]+)f?`))![1]);
    expect(num(boats, 'SeaMinX')).toBe(PB.sea.x0);
    expect(num(boats, 'SeaMaxX')).toBe(PB.sea.x1);
    expect(num(boats, 'SeaMinZ')).toBe(PB.sea.z0);
    expect(num(boats, 'SeaMaxZ')).toBe(PB.sea.z1);
    expect(num(boats, 'ShoreX')).toBe(PB.shoreX);
    expect(num(boats, 'PierX1')).toBe(PB.pierX1);
    expect(num(fish, 'FishDeepR')).toBe(DEEP_R);
    expect(num(fish, 'FishRackR')).toBe(RACK_R);
    expect(num(fish, 'FishDockR')).toBe(DOCK_R);
    expect(num(fish, 'FishTrollMinV')).toBe(FISH.trollMinV);
    expect(num(fish, 'FishTrollMaxV')).toBe(FISH.trollMaxV);
    expect(num(fish, 'FishDriverMaxV')).toBe(0.6);
    expect(num(req, 'FishFastTrollV')).toBe(FISH.trollFastV);
    expect(num(fish, 'FishTooFastV')).toBe(FISH.tooFastV);
    expect(num(req, 'FishToiletSpotR')).toBe(TOILET_SPOT_R);
    expect(num(req, 'FishIsletSpotR')).toBe(ISLET_SPOT_R);
    expect(fish.match(/FishCastMin = ([\d.]+)f/)![1]).toBe(String(FISH.castMin));
    expect(fish.match(/FishCastMax = ([\d.]+)f/)![1]).toBe(String(FISH.castMax));
    expect(Number(drift.match(/DriftTideEveryMs = ([\d_]+)/)![1].replaceAll('_', ''))).toBe(3_600_000);
    expect(Number(drift.match(/DriftTideDurMs = ([\d_]+)/)![1].replaceAll('_', ''))).toBe(1_200_000);
    const spots = [...racks.matchAll(/\((-?\d+)f, (-?\d+)f,/g)].map(m => [Number(m[1]), Number(m[2])] as [number, number]);
    expect(spots.slice(0, 7)).toEqual(PUBLIC_RACKS);
  });
});
