import { describe, expect, it } from 'vitest';
import { setTrophies, resetTrophies } from '../trophyBoards';
import { trophyFishLen, trophyFitScale, fishTrophyObstacles } from './fishTrophy';

describe('玩家展示板：魚縮放與碰撞', () => {
  it('玩家展示板的魚縮放不變', () => {
    expect(trophyFishLen(0.2)).toBe(0.38);
    expect(trophyFishLen(420)).toBeLessThanOrEqual(1);
    expect(trophyFitScale(1, { x: 1, y: 0.8, z: 0.4 })).toBeLessThan(1);
    expect(trophyFitScale(0.5, { x: 1, y: 0.2, z: 0.15 })).toBeCloseTo(0.5);
  });

  it('沒有固定碼頭看板碰撞；玩家擺的板各一圈，尺寸規則不變', () => {
    resetTrophies();
    expect(fishTrophyObstacles()).toEqual([]);
    setTrophies([{ k: 'aaaaaaaa', nick: '甲', x: -15, z: 20, yaw: 0, sp: '', name: '', kg: 0, placed: true }], 'aaaaaaaa');
    const obs = fishTrophyObstacles();
    expect(obs).toHaveLength(1);
    expect(obs[0].slice(0, 2)).toEqual([-15, 20]);
    expect(obs[0][2]).toBe(0.55);
    resetTrophies();
  });
});
