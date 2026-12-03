import { describe, expect, it } from 'vitest';
import { parseFishLb } from '../../meta/fishBoard';
import { PB } from './boatLogic';
import { PROM, PLAT, PROM_WALK_S } from '../promenade';
import {
  dockTrophyFromLb, mineTrophyFromLb, dockPlaqueLines, minePlaqueLines,
  trophyFishLen, trophyFitScale, fishTrophyObstacles, fishTrophyPlacement,
  FISH_TROPHY_DOCK, FISH_TROPHY_MINE,
} from './fishTrophy';

const row = (o: Record<string, unknown>) => ({
  rank: 1, k: 'aaaaaaaa', nick: '小美', tag: '12345', title: null, atitle: null, foil: false, me: false,
  kg: 0, sp: '', name: '', total: 0, n: 0, rev: 0, ...o,
});
const lb = (big: { rows: unknown[]; mine?: unknown | null; count?: number }) =>
  parseFishLb({ big, weight: { rows: [] }, rev: { rows: [] } });

describe('碼頭展示全服大物榜第一名', () => {
  it('解析出第一名與自己的最大，牌子寫暱稱、魚名、公斤', () => {
    const show = dockTrophyFromLb(lb({
      rows: [row({ kg: 420.5, sp: 'manta', name: '鬼蝠魟' }), row({ rank: 2, k: 'bbbbbbbb', nick: '小華', kg: 0.25, sp: 'kisu', name: '沙鮻', me: true })],
      mine: row({ rank: 2, k: 'bbbbbbbb', nick: '小華', kg: 0.25, sp: 'kisu', name: '沙鮻', me: true }),
      count: 2,
    }));
    expect(show.first).toEqual({ nick: '小美', sp: 'manta', name: '鬼蝠魟', kg: 420.5 });
    expect(show.mine).toEqual({ name: '沙鮻', kg: 0.25 });
    const lines = dockPlaqueLines(show);
    expect(lines[0]).toBe('小美');
    expect(lines[1]).toBe('鬼蝠魟  420.5 kg');
    expect(lines[2]).toBe('你的最大：沙鮻  0.25 kg');
  });

  it('空榜、舊伺服器或壞資料：架子空著，牌子寫還沒有紀錄', () => {
    expect(dockPlaqueLines(dockTrophyFromLb(null))).toEqual(['還沒有紀錄']);
    expect(dockPlaqueLines(dockTrophyFromLb(parseFishLb({ rows: [] })))).toEqual(['還沒有紀錄']);
    expect(dockTrophyFromLb(lb({ rows: [], mine: null })).first).toBeNull();
  });

  it('自己就是第一名時不重複「你的最大」', () => {
    const byMe = dockTrophyFromLb(lb({
      rows: [row({ kg: 88, sp: 'suzuki', name: '金目鱸', me: true, k: 'me' })],
      mine: row({ rank: 1, kg: 88, sp: 'suzuki', name: '金目鱸', me: true, k: 'me' }),
    }));
    expect(byMe.first?.name).toBe('金目鱸');
    expect(byMe.mine).toBeNull();
    expect(dockPlaqueLines(byMe).join('\n')).not.toContain('你的最大');

    const byRank = dockTrophyFromLb(lb({
      rows: [row({ kg: 12, sp: 'bream', name: '黑鯛', k: 'xx' })],
      mine: row({ rank: 1, kg: 12, sp: 'bream', name: '黑鯛', k: 'yy' }),
    }));
    expect(byRank.mine).toBeNull();

    const byKey = dockTrophyFromLb(lb({
      rows: [row({ kg: 12, sp: 'bream', name: '黑鯛', k: 'same' })],
      mine: row({ rank: 1, kg: 12, sp: 'bream', name: '黑鯛', k: 'same', me: false }),
    }));
    expect(byKey.mine).toBeNull();
  });
});

describe('觀景步道東側展示自己的最大漁獲', () => {
  it('只掛自己的最大，不放全服第一名', () => {
    const show = mineTrophyFromLb(lb({
      rows: [row({ kg: 420.5, sp: 'manta', name: '鬼蝠魟', nick: '小美' })],
      mine: row({ rank: 2, k: 'bbbbbbbb', nick: '小華', kg: 0.25, sp: 'kisu', name: '沙鮻', me: true }),
    }));
    expect(show.mine).toEqual({ nick: '小華', sp: 'kisu', name: '沙鮻', kg: 0.25 });
    const lines = minePlaqueLines(show);
    expect(lines).toEqual(['我的最大漁獲', '沙鮻  0.25 kg']);
    expect(lines.join('\n')).not.toContain('小美');
    expect(lines.join('\n')).not.toContain('鬼蝠魟');
  });

  it('自己沒有紀錄時架子空著', () => {
    const empty = mineTrophyFromLb(lb({
      rows: [row({ kg: 420.5, sp: 'manta', name: '鬼蝠魟' })],
      mine: null,
    }));
    expect(empty.mine).toBeNull();
    expect(minePlaqueLines(empty)).toEqual(['還沒有紀錄']);
    expect(minePlaqueLines(mineTrophyFromLb(null))).toEqual(['還沒有紀錄']);
  });

  it('自己就是第一名時，這座仍只寫自己的最大漁獲', () => {
    const show = mineTrophyFromLb(lb({
      rows: [row({ kg: 88, sp: 'suzuki', name: '金目鱸', me: true, k: 'me', nick: '小華' })],
      mine: row({ rank: 1, kg: 88, sp: 'suzuki', name: '金目鱸', me: true, k: 'me', nick: '小華' }),
    }));
    expect(minePlaqueLines(show)).toEqual(['我的最大漁獲', '金目鱸  88.0 kg']);
  });
});

describe('展示架位置與魚的縮放', () => {
  it('碼頭架在岸上棧橋南側；自己的架在觀景步道東側沙地，不擋可走步道', () => {
    const p = fishTrophyPlacement();
    expect(p.dockOnLand).toBe(true);
    expect(p.dockSouthOfPier).toBe(true);
    expect(p.mineEastOfProm).toBe(true);
    expect(p.mineSouthOfPlaza).toBe(true);
    expect(p.mineWestOfSandEnd).toBe(true);
    expect(p.mineAwayFromPlatform).toBe(true);
    expect(FISH_TROPHY_DOCK.x).toBeGreaterThan(PB.shoreX);
    expect(FISH_TROPHY_MINE.x).toBeGreaterThan(PROM.landX + 0.42);
    expect(FISH_TROPHY_MINE.z).toBeGreaterThan(PROM.z0);
    for (const r of PROM_WALK_S) {
      const inWalk = FISH_TROPHY_MINE.x >= r.x0 && FISH_TROPHY_MINE.x <= r.x1
        && FISH_TROPHY_MINE.z >= r.z0 && FISH_TROPHY_MINE.z <= r.z1;
      expect(inWalk).toBe(false);
    }
    expect(FISH_TROPHY_MINE.x).toBeGreaterThan(PLAT.stairX1);
  });

  it('巨物縮進背板，小魚也有最小長度', () => {
    expect(trophyFishLen(0.2)).toBe(0.38);
    expect(trophyFishLen(420)).toBeLessThanOrEqual(1);
    expect(trophyFitScale(1, { x: 1, y: 0.8, z: 0.4 })).toBeLessThan(1);
    expect(trophyFitScale(0.5, { x: 1, y: 0.2, z: 0.15 })).toBeCloseTo(0.5);
  });

  it('兩座都有碰撞圓', () => {
    const obs = fishTrophyObstacles();
    expect(obs).toHaveLength(2);
    expect(obs[0]).toEqual([FISH_TROPHY_DOCK.x, FISH_TROPHY_DOCK.z, FISH_TROPHY_DOCK.r]);
    expect(obs[1]).toEqual([FISH_TROPHY_MINE.x, FISH_TROPHY_MINE.z, FISH_TROPHY_MINE.r]);
  });
});
