import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PROM, PROM_MAX_Z, PROM_MIN_Z, PROM_STEP_MAX, SAND, promWalkClamp, setPromSandOpen, onPromenade } from './promenade';
import { plazaGroundY, WALK_BOUND, WALK_BOUND_WEST, NORTH_DOCK } from './layout';
import { PB } from './boats/boatLogic';
import {
  TROPHY_GAP, TROPHY_FORWARD, checkPlace, trophyActions, trophyLines, trophyViewText, nearestBoard, normTrophy,
  trophySpotFrom, onSandArea, setTrophies, upsertTrophy, trophyList, trophyMine, resetTrophies, trophyEnabled, type TrophyBoard,
} from './trophyBoards';
import { resetHall, setHall } from './aquaHall';

/** 模擬 walkSeat.walkStep 的夾限順序（矩形 → 步道／沙地 → 工寮街北緣 → 爬升檢查） */
function walk(p: { x: number; z: number }, dx: number, dz: number, steps = 300, sp = 0.08) {
  const L = Math.hypot(dx, dz) || 1;
  for (let i = 0; i < steps; i++) {
    const px = p.x, pz = p.z, gy0 = plazaGroundY(px, pz);
    p.x += dx / L * sp; p.z += dz / L * sp;
    p.x = Math.max(PB.pierX1 + 0.35, Math.min(WALK_BOUND + 8, p.x));
    p.z = Math.max(PROM_MIN_Z, Math.min(PROM_MAX_Z, p.z));
    if (!promWalkClamp(p, px, pz)) {
      if (p.x < -WALK_BOUND_WEST && Math.abs(p.z) > PB.pierHalfW - 0.3) p.x = -WALK_BOUND_WEST;
      if (p.z < -WALK_BOUND && Math.abs(p.x) > NORTH_DOCK.xMax) {
        const adx = Math.abs(p.x) - NORTH_DOCK.xMax, adz = -WALK_BOUND - p.z;
        if (adx <= adz) p.x = Math.sign(p.x) * NORTH_DOCK.xMax; else p.z = -WALK_BOUND;
      }
      if (p.z < NORTH_DOCK.zMin) p.z = NORTH_DOCK.zMin;
    }
    if (plazaGroundY(p.x, p.z) - gy0 > 0.38) { p.x = px; p.z = pz; }
    expect(Math.abs(plazaGroundY(p.x, p.z) - gy0)).toBeLessThanOrEqual(PROM_STEP_MAX + 1e-6);
  }
  return p;
}

describe('步道東側沙地可以走（南北兩側）', () => {
  beforeEach(() => setPromSandOpen(true));
  afterEach(() => setPromSandOpen(false));

  it('數字跟伺服器 PlazaWorld.Promenade.cs 一致，東界避開南牆與工寮街', () => {
    expect(SAND).toMatchObject({ x0: -19.5, x1: -11.6, gateZ: [17, 44, 62], gateHalf: 1 });
    expect(SAND.x1).toBeLessThan(-10.7);
    expect(SAND.x1).toBeLessThan(-NORTH_DOCK.xMax);
    expect(SAND.x0).toBeGreaterThan(PROM.landX + 0.42);
  });

  it('從廣場邊緣直接走進沙地：南北兩側都走得進去、走得到盡頭', () => {
    for (const side of [1, -1]) {
      const p = { x: -15, z: side * 10 };
      walk(p, 0, side, 900);
      expect(Math.abs(p.z)).toBeGreaterThan(PROM_MAX_Z - 0.4);
      expect(p.x).toBeCloseTo(-15, 3);
      expect(onSandArea(p.x, p.z)).toBe(true);
    }
  });

  it('人行道經缺口走進沙地：三處缺口、南北都通', () => {
    for (const side of [1, -1]) for (const g of SAND.gateZ) {
      const p = { x: -23.6, z: side * g };
      walk(p, 1, 0, 200);
      expect(p.x).toBeGreaterThan(SAND.x1 - 0.7);
      expect(p.x).toBeLessThanOrEqual(SAND.x1 + 1e-6);
      expect(p.z).toBeCloseTo(side * g, 1);
    }
  });

  it('缺口以外的石墩線擋得住；西邊不會走進海、東邊停在沙地東界', () => {
    for (const side of [1, -1]) {
      const a = { x: -23.6, z: side * 30 };
      walk(a, 1, 0, 200);
      expect(a.x).toBeLessThan(PROM.landX);
      const b = { x: -15, z: side * 40 };
      walk(b, -1, 0, 200);
      expect(b.x).toBeGreaterThanOrEqual(SAND.x0 - 1e-6);
      const c = { x: -15, z: side * 40 };
      walk(c, 1, 0, 200);
      expect(c.x).toBeLessThanOrEqual(SAND.x1 + 1e-6);
      const d = { x: -15, z: side * 40 };
      walk(d, 0, side, 900);
      expect(Math.abs(d.z)).toBeLessThanOrEqual(PROM_MAX_Z + 1e-6);
    }
  });

  it('沙地外維持原樣：北側工寮街不被打破、海面與消波塊不能走', () => {
    const w = { x: -8, z: -13 };
    walk(w, -1, 0, 200);
    expect(w.x).toBeGreaterThanOrEqual(-NORTH_DOCK.xMax - 1e-6);
    const n = { x: 0, z: -10 };
    walk(n, 0, -1, 300);
    expect(n.z).toBeGreaterThanOrEqual(NORTH_DOCK.zMin - 1e-6);
    expect(onPromenade(-25, 40)).toBe(false); // 觀景台上層以外、消波塊帶旁的海面
    expect(onPromenade(-27, 50)).toBe(false);
    expect(onPromenade(-15, 40)).toBe(true);
    expect(onPromenade(-15, -40)).toBe(true);
    expect(onPromenade(-10, 40)).toBe(false);
    expect(onPromenade(-15, 5)).toBe(false);
  });
});

describe('沙地關閉（舊伺服器）', () => {
  it('不開沙地：走不進去，跟之前一樣', () => {
    setPromSandOpen(false);
    for (const side of [1, -1]) {
      const p = { x: -15, z: side * 10 };
      walk(p, 0, side, 400);
      expect(Math.abs(p.z)).toBeLessThan(PROM.z0 + 0.6);
    }
    const g = { x: -23.6, z: 17 };
    walk(g, 1, 0, 200);
    expect(g.x).toBeLessThan(PROM.landX);
  });
});

const B = (k: string, x: number, z: number, o: Partial<TrophyBoard> = {}): TrophyBoard =>
  ({ k, nick: '暱稱' + k, tag: '', x, z, yaw: 0, sp: '', name: '', kg: 0, placed: true, ...o });

describe('展示板規則：每人一座、不重疊、查看任何一座、只能撤自己的', () => {
  afterEach(() => { resetTrophies(); resetHall(); });

  it('擺在面前 0.9 m；沙地內才能擺（南北兩側）', () => {
    const s = trophySpotFrom(-15, 20, 0);
    expect(s.x).toBeCloseTo(-15, 6); expect(s.z).toBeCloseTo(20 - TROPHY_FORWARD, 6);
    const n = trophySpotFrom(-15, -20, Math.PI);
    expect(n.z).toBeCloseTo(-20 + TROPHY_FORWARD, 5);
    expect(checkPlace(-15, 20, 0, [], 'me')).toBe('ok');
    expect(checkPlace(-15, -20, Math.PI, [], 'me')).toBe('ok');
    setHall([], 'me');
    expect(checkPlace(-15, -20, Math.PI, [], 'me')).toBe('not_sand');
    expect(trophyActions(-15, -20, [], 'me').place).toBe(false);
    expect(checkPlace(-15, 5, 0, [], 'me')).toBe('not_sand');
    expect(checkPlace(-23.6, 20, 0, [], 'me')).toBe('not_sand');
    expect(checkPlace(-19.4, 30, Math.PI / 2, [], 'me')).toBe('bounds');
    expect(checkPlace(-15, 12.5, 0, [], 'me')).toBe('bounds');
  });

  it('每人最多一座：已經有就不能再擺；撤除後可以重擺', () => {
    const mine = B('me', -15, 19.1);
    expect(checkPlace(-13, 40, 0, [mine], 'me')).toBe('already');
    expect(checkPlace(-13, 40, 0, [mine], 'other')).toBe('ok');
    expect(trophyActions(-13, 40, [mine], 'me').place).toBe(false);
    expect(trophyActions(-13, 40, [], 'me').place).toBe(true);
    setTrophies([mine], 'me');
    expect(trophyMine()?.k).toBe('me');
    upsertTrophy({ k: 'me', x: -15, z: 19.1, yaw: 0, placed: false });
    expect(trophyMine()).toBeNull();
    expect(trophyList()).toHaveLength(0);
    expect(checkPlace(-15, 20, 0, trophyList(), 'me')).toBe('ok');
  });

  it('跟別人的板重疊就擺不了，剛好留夠間距可以', () => {
    const other = B('other', -15, 19.1);
    expect(checkPlace(-15, 19.9, 0, [other], 'me')).toBe('too_close');
    expect(checkPlace(-15, 19.1 + TROPHY_FORWARD + TROPHY_GAP + 0.01, 0, [other], 'me')).toBe('ok');
    expect(checkPlace(-15 + TROPHY_GAP - 0.1, 20, 0, [other], 'me')).toBe('too_close');
    // 撤掉的板不佔位置
    expect(checkPlace(-15, 19.9, 0, [{ ...other, placed: false }], 'me')).toBe('ok');
  });

  it('靠近任何一座都能「查看」，只有自己的才有「撤除」', () => {
    const list = [B('me', -15, 20), B('other', -15, 30, { sp: 'suzuki', name: '金目鱸', kg: 88 })];
    const atOther = trophyActions(-15, 31, list, 'me');
    expect(atOther.view?.k).toBe('other');
    expect(atOther.remove).toBeNull();
    const atMine = trophyActions(-15, 21, list, 'me');
    expect(atMine.view?.k).toBe('me');
    expect(atMine.remove?.k).toBe('me');
    const away = trophyActions(-15, 25, list, 'me');
    expect(away.view).toBeNull(); expect(away.remove).toBeNull();
    expect(nearestBoard(-15, 25, list)).toBeNull();
    // 沒有自己的鍵（舊資料／還沒進場）：絕不出現撤除
    expect(trophyActions(-15, 21, list, '').remove).toBeNull();
    expect(trophyViewText(list[1])).toBe('暱稱other的最大漁獲：金目鱸  88.0 kg');
    expect(trophyViewText(list[0], true)).toBe('你的展示板：還沒有紀錄');
  });

  it('牌子寫暱稱、魚名與公斤；沒有紀錄寫「還沒有紀錄」', () => {
    expect(trophyLines(B('a', 0, 0, { sp: 'manta', name: '鬼蝠魟', kg: 420.5, nick: '小美' }))).toEqual(['小美', '鬼蝠魟  420.5 kg']);
    expect(trophyLines(B('a', 0, 0, { nick: '小美' }))).toEqual(['小美', '還沒有紀錄']);
  });

  it('解析伺服器回傳（camelCase 與 PascalCase 都收），壞資料略過', () => {
    expect(normTrophy({ K: 'abc', Nick: '甲', X: 1, Z: 2, Yaw: 0.5, Sp: 'kisu', Name: '沙鮻', Kg: 0.25, Placed: true })).toMatchObject({ k: 'abc', nick: '甲', sp: 'kisu', kg: 0.25, placed: true });
    expect(normTrophy({ k: 'abc', x: 1, z: 2, placed: false })?.placed).toBe(false);
    expect(normTrophy(null)).toBeNull();
    expect(normTrophy({ k: '', x: 1, z: 2 })).toBeNull();
    expect(normTrophy({ k: 'a', x: 'x', z: 2 })).toBeNull();
  });

  it('進場整份覆蓋才算新伺服器；重置後關閉', () => {
    expect(trophyEnabled()).toBe(false);
    setTrophies([B('a', -15, 20), { k: 'bad' }], 'a');
    expect(trophyEnabled()).toBe(true);
    expect(trophyList()).toHaveLength(1);
    resetTrophies();
    expect(trophyEnabled()).toBe(false);
  });
});
