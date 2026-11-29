import { describe, it, expect } from 'vitest';
import { menuRedDotOn, menuItemDot, achFreshAfterTabSeen, type MenuAlertFlags } from './menuAlerts';

const off: MenuAlertFlags = { friends: false, notice: false, daily: false, ach: false, gift: false };

describe('選單紅點同一套來源', () => {
  it('全部沒事時 ≡ 不亮，各格也沒有點', () => {
    expect(menuRedDotOn(off)).toBe(false);
    for (const k of ['friends', 'notice', 'daily', 'ach', 'gift', 'shop'] as const)
      expect(menuItemDot(k, off)).toBeUndefined();
  });

  it('只有成就未看時，≡ 和成就格都亮，其他格不亮', () => {
    const f = { ...off, ach: true };
    expect(menuRedDotOn(f)).toBe(true);
    expect(menuItemDot('ach', f)).toBe('fr');
    expect(menuItemDot('friends', f)).toBeUndefined();
    expect(menuItemDot('notice', f)).toBeUndefined();
    expect(menuItemDot('daily', f)).toBeUndefined();
    expect(menuItemDot('gift', f)).toBeUndefined();
  });

  it('成就已看完但好友／簽到／禮物還有事，≡ 仍亮，且對應格子看得到點', () => {
    const f = { ...off, friends: true };
    expect(menuRedDotOn(f)).toBe(true);
    expect(menuItemDot('friends', f)).toBe('fr');
    expect(menuItemDot('ach', f)).toBeUndefined();
    expect(menuRedDotOn({ ...off, daily: true })).toBe(true);
    expect(menuItemDot('daily', { ...off, daily: true })).toBe('fr');
    expect(menuRedDotOn({ ...off, gift: true })).toBe(true);
    expect(menuItemDot('gift', { ...off, gift: true })).toBe('fr');
    expect(menuRedDotOn({ ...off, notice: true })).toBe(true);
  });

  it('雜貨新品用「新」字，不單獨撐起紅色圓點', () => {
    const f = { ...off, shop: true };
    expect(menuRedDotOn(f)).toBe(false);
    expect(menuItemDot('shop', f)).toBe('new');
  });

  it('看過某個成就分頁後只清掉該頁，其他頁未看的還在', () => {
    const defs = [
      { id: 'inbowl', cat: 'shuck' },
      { id: 'locs', cat: 'travel' },
      { id: 'days', cat: 'veteran' },
    ];
    const left = achFreshAfterTabSeen(['inbowl', 'locs', 'days'], 'shuck', defs);
    expect(left).toEqual(['locs', 'days']);
    expect(achFreshAfterTabSeen(left, 'travel', defs)).toEqual(['days']);
    expect(achFreshAfterTabSeen(['inbowl'], 'shuck', defs)).toEqual([]);
    expect(menuRedDotOn({ ...off, ach: ['locs', 'days'].length > 0 })).toBe(true);
    expect(menuRedDotOn({ ...off, ach: [].length > 0 })).toBe(false);
  });
});
