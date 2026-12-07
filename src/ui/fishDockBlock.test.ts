import { describe, expect, it } from 'vitest';
import { fishDockBlock } from './menu';
import { defaultSave, START_MONEY } from '../core/save';
import { FISH, oysterLeft, canFishAt, CAST_HINT_MAX, castHintOn } from '../plaza/boats/fishLogic';
import { plazaDockSpawn } from '../plaza/dockSpawn';

describe('主畫面「釣魚」不因新手教學擋住', () => {
  it('還沒做／還沒完成教學，在主畫面也可以直接進碼頭', () => {
    const ctx = { busy: false, overlayShow: true };
    expect(fishDockBlock(ctx)).toBeNull();
    expect(fishDockBlock(ctx, 0)).toBeNull();
    expect(fishDockBlock(ctx, undefined)).toBeNull();
  });

  it('做完教學一樣可以進，不會改成別的行為', () => {
    expect(fishDockBlock({ busy: false, overlayShow: true }, 1)).toBeNull();
  });

  it('已經上工或主選單沒開著時，仍會擋住（跟教學無關）', () => {
    expect(fishDockBlock({ busy: true, overlayShow: true }, 0)).toBe('收工回主選單後再去碼頭');
    expect(fishDockBlock({ busy: false, overlayShow: false }, 0)).toBe('回到主選單後再去碼頭');
  });
});

describe('跳過教學直接釣魚：初始狀態不會缺東西卡住', () => {
  it('新存檔沒有 tutDone，起始金夠買最便宜的垂釣竿', () => {
    const s = defaultSave();
    expect(s.tutDone).toBeFalsy();
    expect(s.days).toBe(0);
    expect(s.money).toBe(START_MONEY);
    expect(s.money).toBeGreaterThanOrEqual(FISH.rods.float.price);
    expect(s.meds.fishRodFloat ?? 0).toBe(0);
  });

  it('不必先買餌：每天有免費蚵仔肉；碼頭岸釣站位不必先有船也可以釣', () => {
    const s = defaultSave();
    expect(oysterLeft(20261207, s.meds.fishOyDay ?? 0, s.meds.fishOyUsed ?? 0)).toBe(FISH.oysterPerDay);
    expect(FISH.oysterPerDay).toBe(20);
    const dock = plazaDockSpawn(() => 0.5);
    expect(canFishAt('walk', dock, false)).toBe(true);
  });

  it('第一次拋竿提示只出現前幾次，不會擋住進入釣魚', () => {
    expect(CAST_HINT_MAX).toBe(3);
    expect(castHintOn(0)).toBe(true);
    expect(castHintOn(CAST_HINT_MAX)).toBe(false);
  });
});
