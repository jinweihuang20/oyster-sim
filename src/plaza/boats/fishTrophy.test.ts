import { describe, expect, it } from 'vitest';
import { parseFishLb } from '../../meta/fishBoard';
import { PB, dockSlot } from './boatLogic';
import { setTrophies, resetTrophies } from '../trophyBoards';
import {
  dockTrophyFromLb, dockPlaqueLines, dockSidePlaqueLines, formatTrophyDate,
  trophyFishLen, trophyFitScale, fishTrophyObstacles, fishTrophyPlacement,
  FISH_TROPHY_DOCK, DOCK_CHAMP, dockChampCorners,
  dockFishFit, dockFishPlacedBox, DOCK_FISH_FRAME, DOCK_FISH_MARGIN,
} from './fishTrophy';
import { FISH_SPECIES, fishGeometry } from './fishModel';

const row = (o: Record<string, unknown>) => ({
  rank: 1, k: 'aaaaaaaa', nick: '小美', tag: '12345', title: null, atitle: null, foil: false, me: false,
  kg: 0, sp: '', name: '', total: 0, n: 0, rev: 0, ...o,
});
const lb = (big: { rows: unknown[]; mine?: unknown | null; count?: number }) =>
  parseFishLb({ big, weight: { rows: [] }, rev: { rows: [] } });

describe('碼頭全服最強看板：前三名與你的最大', () => {
  it('主牌寫第一名暱稱、魚名、公斤；沒有日期欄位就省略日期', () => {
    const show = dockTrophyFromLb(lb({
      rows: [
        row({ kg: 420.5, sp: 'manta', name: '鬼蝠魟' }),
        row({ rank: 2, k: 'bbbbbbbb', nick: '小華', kg: 12, sp: 'suzuki', name: '金目鱸' }),
        row({ rank: 3, k: 'cccccccc', nick: '小珍', kg: 8, sp: 'bream', name: '黑鯛' }),
        row({ rank: 4, k: 'dddddddd', nick: '小陳', kg: 0.25, sp: 'kisu', name: '沙鮻', me: true }),
      ],
      mine: row({ rank: 4, k: 'dddddddd', nick: '小陳', kg: 0.25, sp: 'kisu', name: '沙鮻', me: true }),
      count: 4,
    }));
    expect(show.first).toEqual({ nick: '小美', sp: 'manta', name: '鬼蝠魟', kg: 420.5 });
    expect(show.second).toEqual({ nick: '小華', sp: 'suzuki', name: '金目鱸', kg: 12 });
    expect(show.third).toEqual({ nick: '小珍', sp: 'bream', name: '黑鯛', kg: 8 });
    expect(show.mine).toEqual({ name: '沙鮻', kg: 0.25 });
    const lines = dockPlaqueLines(show);
    expect(lines[0]).toBe('小美');
    expect(lines[1]).toBe('鬼蝠魟  420.5 kg');
    expect(lines.some(s => /\d+年/.test(s))).toBe(false);
    expect(lines[lines.length - 1]).toBe('你的最大：沙鮻  0.25 kg');
  });

  it('若伺服器有回傳釣到時間，主牌加上台北日期', () => {
    const at = Date.parse('2026-03-15T16:30:00+08:00');
    const show = dockTrophyFromLb(lb({
      rows: [row({ kg: 88, sp: 'suzuki', name: '金目鱸', at })],
      mine: null,
    }));
    expect(show.first?.at).toBe(at);
    expect(dockPlaqueLines(show)).toEqual(['小美', '金目鱸  88.0 kg', '2026年3月15日']);
    expect(formatTrophyDate(undefined)).toBeNull();
    expect(formatTrophyDate(0)).toBeNull();
    expect(formatTrophyDate(at / 1000)).toBe('2026年3月15日');
  });

  it('空榜、舊伺服器或壞資料：看板仍立著，主牌與側牌都寫虛位以待', () => {
    const empty = dockTrophyFromLb(null);
    expect(empty).toEqual({ first: null, second: null, third: null, mine: null });
    expect(dockPlaqueLines(empty)).toEqual(['虛位以待']);
    expect(dockPlaqueLines(dockTrophyFromLb(parseFishLb({ rows: [] })))).toEqual(['虛位以待']);
    expect(dockSidePlaqueLines(2, null)).toEqual(['第2名', '虛位以待']);
    expect(dockSidePlaqueLines(3, null)).toEqual(['第3名', '虛位以待']);
  });

  it('不足三名時，空的側位寫虛位以待', () => {
    const show = dockTrophyFromLb(lb({
      rows: [row({ kg: 88, sp: 'suzuki', name: '金目鱸' })],
      mine: null,
    }));
    expect(show.first?.name).toBe('金目鱸');
    expect(show.second).toBeNull();
    expect(show.third).toBeNull();
    expect(dockSidePlaqueLines(2, show.second)).toEqual(['第2名', '虛位以待']);
    expect(dockSidePlaqueLines(3, show.third)).toEqual(['第3名', '虛位以待']);
  });

  it('側牌寫名次、暱稱、魚名、公斤', () => {
    expect(dockSidePlaqueLines(2, { nick: '小華', sp: 'suzuki', name: '金目鱸', kg: 12 }))
      .toEqual(['第2名', '小華', '金目鱸  12.0 kg']);
    expect(dockSidePlaqueLines(3, { nick: '小珍', sp: 'bream', name: '黑鯛', kg: 8.25 }))
      .toEqual(['第3名', '小珍', '黑鯛  8.25 kg']);
  });

  it('自己在前三名時不重複「你的最大」；第四名才附一行', () => {
    const asFirst = dockTrophyFromLb(lb({
      rows: [row({ kg: 88, sp: 'suzuki', name: '金目鱸', me: true, k: 'me' })],
      mine: row({ rank: 1, kg: 88, sp: 'suzuki', name: '金目鱸', me: true, k: 'me' }),
    }));
    expect(asFirst.mine).toBeNull();
    expect(dockPlaqueLines(asFirst).join('\n')).not.toContain('你的最大');

    const asSecond = dockTrophyFromLb(lb({
      rows: [
        row({ kg: 100, sp: 'manta', name: '鬼蝠魟', k: 'aa' }),
        row({ rank: 2, k: 'me', nick: '小華', kg: 88, sp: 'suzuki', name: '金目鱸', me: true }),
      ],
      mine: row({ rank: 2, k: 'me', nick: '小華', kg: 88, sp: 'suzuki', name: '金目鱸', me: true }),
    }));
    expect(asSecond.second?.nick).toBe('小華');
    expect(asSecond.mine).toBeNull();
    expect(dockPlaqueLines(asSecond).join('\n')).not.toContain('你的最大');

    const asThird = dockTrophyFromLb(lb({
      rows: [
        row({ kg: 100, sp: 'manta', name: '鬼蝠魟', k: 'aa' }),
        row({ rank: 2, k: 'bb', nick: '乙', kg: 90, sp: 'tuna', name: '鮪魚' }),
        row({ rank: 3, k: 'same', nick: '小華', kg: 12, sp: 'bream', name: '黑鯛' }),
      ],
      mine: row({ rank: 3, k: 'same', nick: '小華', kg: 12, sp: 'bream', name: '黑鯛', me: false }),
    }));
    expect(asThird.mine).toBeNull();

    const byMeFlag = dockTrophyFromLb(lb({
      rows: [
        row({ kg: 100, sp: 'manta', name: '鬼蝠魟', k: 'aa' }),
        row({ rank: 2, k: 'xx', nick: '乙', kg: 12, sp: 'bream', name: '黑鯛', me: true }),
      ],
      mine: row({ rank: 2, k: 'yy', nick: '乙', kg: 12, sp: 'bream', name: '黑鯛', me: true }),
    }));
    expect(byMeFlag.mine).toBeNull();
  });
});

describe('展示架位置、碰撞與魚的縮放', () => {
  it('碼頭看板位置不變，約兩倍大，仍在岸上、不擋棧橋與第一艘南船', () => {
    const p = fishTrophyPlacement();
    expect(p.dockOnLand).toBe(true);
    expect(p.dockSouthOfPier).toBe(true);
    expect(FISH_TROPHY_DOCK.x).toBe(-22.35);
    expect(FISH_TROPHY_DOCK.z).toBe(3.85);
    expect(FISH_TROPHY_DOCK.x).toBeGreaterThan(PB.shoreX);
    expect(DOCK_CHAMP.w).toBeCloseTo(1.18 * 2, 5);
    expect(DOCK_CHAMP.h).toBeCloseTo(1.86 * 2, 5);
    expect(FISH_TROPHY_DOCK.r).toBe(DOCK_CHAMP.r);
    expect(FISH_TROPHY_DOCK.r).toBeGreaterThanOrEqual(1.45);
    // 棧橋可走區（|z|≤pierHalfW）加上人的半徑 0.2，還留得開
    expect(FISH_TROPHY_DOCK.z - PB.pierHalfW).toBeGreaterThan(FISH_TROPHY_DOCK.r + 0.25);
    const boat = dockSlot(1);
    const boatDist = Math.hypot(boat.x - FISH_TROPHY_DOCK.x, boat.z - FISH_TROPHY_DOCK.z);
    expect(boatDist).toBeGreaterThan(FISH_TROPHY_DOCK.r + 1.5);
    // 泥灘路燈
    for (const lamp of [{ x: -15.6, z: 2.3 }, { x: -20.6, z: -2.3 }]) {
      expect(Math.hypot(lamp.x - FISH_TROPHY_DOCK.x, lamp.z - FISH_TROPHY_DOCK.z))
        .toBeGreaterThan(FISH_TROPHY_DOCK.r + 0.5);
    }
    const c = dockChampCorners();
    for (const pt of [c.fl, c.fr, c.bl, c.br]) {
      expect(pt.x).toBeGreaterThan(PB.shoreX);
      expect(pt.z).toBeGreaterThan(PB.pierHalfW + 0.3);
    }
  });

  it('玩家展示板的魚縮放不變', () => {
    expect(trophyFishLen(0.2)).toBe(0.38);
    expect(trophyFishLen(420)).toBeLessThanOrEqual(1);
    expect(trophyFitScale(1, { x: 1, y: 0.8, z: 0.4 })).toBeLessThan(1);
    expect(trophyFitScale(0.5, { x: 1, y: 0.2, z: 0.15 })).toBeCloseTo(0.5);
  });

  it('碼頭架一定有碰撞圓（已加大）；玩家擺的板各多一圈，尺寸規則不變', () => {
    resetTrophies();
    expect(fishTrophyObstacles()).toEqual([[FISH_TROPHY_DOCK.x, FISH_TROPHY_DOCK.z, FISH_TROPHY_DOCK.r]]);
    setTrophies([{ k: 'aaaaaaaa', nick: '甲', x: -15, z: 20, yaw: 0, sp: '', name: '', kg: 0, placed: true }], 'aaaaaaaa');
    const obs = fishTrophyObstacles();
    expect(obs).toHaveLength(2);
    expect(obs[1].slice(0, 2)).toEqual([-15, 20]);
    expect(obs[1][2]).toBe(0.55);
    resetTrophies();
  });
});

function assertInsideFrame(id: string, geo: ReturnType<typeof fishGeometry>) {
  expect(geo, id).toBeTruthy();
  const fit = dockFishFit(geo!);
  const box = dockFishPlacedBox(geo!, fit);
  const F = DOCK_FISH_FRAME;
  const fw = F.x1 - F.x0, fh = F.y1 - F.y0;
  const eps = 1e-5;
  expect(box.min.x, `${id} 左`).toBeGreaterThanOrEqual(F.x0 - eps);
  expect(box.max.x, `${id} 右`).toBeLessThanOrEqual(F.x1 + eps);
  expect(box.min.y, `${id} 下`).toBeGreaterThanOrEqual(F.y0 - eps);
  expect(box.max.y, `${id} 上`).toBeLessThanOrEqual(F.y1 + eps);
  // 四周至少留 8% 邊距（實作取 9%，非緊軸會更多）
  const minM = 0.08 - 1e-4;
  expect((box.min.x - F.x0) / fw, `${id} 左邊距`).toBeGreaterThanOrEqual(minM);
  expect((F.x1 - box.max.x) / fw, `${id} 右邊距`).toBeGreaterThanOrEqual(minM);
  expect((box.min.y - F.y0) / fh, `${id} 下邊距`).toBeGreaterThanOrEqual(minM);
  expect((F.y1 - box.max.y) / fh, `${id} 上邊距`).toBeGreaterThanOrEqual(minM);
  return { fit, box, fw, fh };
}

describe('碼頭看板：魚依旋轉後包圍盒縮進內框', () => {
  it('內框在立柱金邊內、橫額下、主牌上', () => {
    const F = DOCK_FISH_FRAME;
    // 立柱內側金邊中心 ±0.89、寬 0.03 → 內緣 ±0.875
    expect(F.x1).toBeCloseTo(0.875, 5);
    expect(F.x0).toBeCloseTo(-0.875, 5);
    // 主牌上緣金邊 1.54±0.015；橫梁下緣金邊 3.26±0.02
    expect(F.y0).toBeGreaterThan(1.12 + 0.37); // 主牌文字面頂端
    expect(F.y0).toBeCloseTo(1.555, 5);
    expect(F.y1).toBeCloseTo(3.24, 5);
    expect(F.y1).toBeLessThan(3.72 - 0.38); // 低於橫額中線
    expect(DOCK_FISH_MARGIN).toBeGreaterThanOrEqual(0.08);
    expect(DOCK_FISH_MARGIN).toBeLessThanOrEqual(0.10);
  });

  it('所有魚種旋轉後都完整落在內框內，四周留約 8–10% 邊距', () => {
    expect(FISH_SPECIES.length).toBeGreaterThanOrEqual(65);
    let longest = { id: '', span: 0 }, widest = { id: '', span: 0 };
    for (const s of FISH_SPECIES) {
      const geo = fishGeometry(s.id);
      const { box, fw, fh } = assertInsideFrame(s.id, geo);
      const w = box.max.x - box.min.x, h = box.max.y - box.min.y;
      if (w / fw > longest.span) longest = { id: s.id, span: w / fw };
      if (w > widest.span) widest = { id: s.id, span: w };
      // 緊軸邊距約 9%（允許一點浮點誤差），不會縮到只剩很小一尾
      const mx = Math.min(box.min.x - DOCK_FISH_FRAME.x0, DOCK_FISH_FRAME.x1 - box.max.x) / fw;
      const my = Math.min(box.min.y - DOCK_FISH_FRAME.y0, DOCK_FISH_FRAME.y1 - box.max.y) / fh;
      const tight = Math.min(mx, my);
      expect(tight, `${s.id} 緊軸邊距`).toBeGreaterThanOrEqual(DOCK_FISH_MARGIN - 1e-4);
      if (Math.abs(mx - my) < 0.002) {
        expect(tight).toBeLessThanOrEqual(0.10 + 1e-3);
      } else {
        expect(Math.min(mx, my)).toBeLessThanOrEqual(0.10 + 1e-3);
      }
    }
    expect(longest.id).toBeTruthy();
    expect(widest.id).toBeTruthy();
  });

  it('最長、最寬與魟類都在內框內，而且明顯比玩家展示板的魚大', () => {
    const named = ['manta', 'ei', 'hirame', 'tachiuo', 'ryugu', 'daiouika', 'nitari', 'kajiki', 'mekajiki', 'manbou', 'hamo', 'kajiki'];
    const unique = [...new Set(named)];
    for (const id of unique) {
      const geo = fishGeometry(id);
      const { box } = assertInsideFrame(id, geo);
      const dw = box.max.x - box.min.x, dh = box.max.y - box.min.y;
      const playerMax = Math.max(1.0, 0.42, 0.22); // 玩家 SLOT
      expect(Math.max(dw, dh), `${id} 應比玩家板的魚大`).toBeGreaterThan(playerMax + 0.15);
    }
    // 依旋轉後包圍盒找出實際最長、最寬，再檢一次
    let longId = '', longW = 0, wideId = '', wideR = 0;
    for (const s of FISH_SPECIES) {
      const geo = fishGeometry(s.id)!;
      const unit = dockFishPlacedBox(geo, { scale: 1, x: 0, y: 0, z: 0 });
      const w = unit.max.x - unit.min.x, h = unit.max.y - unit.min.y, d = unit.max.z - unit.min.z;
      if (w > longW) { longW = w; longId = s.id; }
      if (Math.max(w, d) / Math.max(1e-4, h) > wideR) { wideR = Math.max(w, d) / Math.max(1e-4, h); wideId = s.id; }
    }
    expect(longId).toBeTruthy();
    expect(wideId).toBeTruthy();
    assertInsideFrame(longId, fishGeometry(longId));
    assertInsideFrame(wideId, fishGeometry(wideId));
  });
});
