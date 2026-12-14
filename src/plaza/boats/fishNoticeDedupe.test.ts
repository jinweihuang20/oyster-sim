import { describe, it, expect, beforeEach } from 'vitest';
import { fishBigIsMine, surgeStockCoveredByFishBig, fishBigSeenAgain, resetFishBigSeen, FISH_BIG_DUP_MS } from './fishNoticeDedupe';
import { surgeStockMsg } from './fishSurge';

describe('大物提示去重', () => {
  beforeEach(() => resetFishBigSeen());
  it('自己釣到的全服公告不跳', () => {
    expect(fishBigIsMine('c1', 'c1')).toBe(true);
    expect(fishBigIsMine('c2', 'c1')).toBe(false);
    expect(fishBigIsMine('', '')).toBe(false);
  });
  it('湧現巨物公告交給 FishBig', () => {
    expect(surgeStockCoveredByFishBig(3)).toBe(true);
    expect(surgeStockCoveredByFishBig(2)).toBe(false);
    // 原本的文字仍保留（其他地方可能用）
    expect(typeof surgeStockMsg).toBe('function');
  });
  it('同一則公告短時間重送只算一次，過了時間或不同魚不算', () => {
    const e = { connId: 'c9', name: '鞍帶石斑', kg: 215.2 };
    expect(fishBigSeenAgain(e, 1000)).toBe(false);
    expect(fishBigSeenAgain(e, 1500)).toBe(true);
    expect(fishBigSeenAgain({ ...e, kg: 180 }, 1600)).toBe(false);
    expect(fishBigSeenAgain(e, 1500 + FISH_BIG_DUP_MS + 1)).toBe(false);
  });
});
