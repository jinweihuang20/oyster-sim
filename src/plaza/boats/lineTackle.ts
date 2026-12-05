/**
 * 釣線線頭要顯示的假魚／浮標：路亞用雜貨店同一套 tackleModel；垂釣維持浮標球。
 * 純資料（不碰 three），方便測試。
 */
import { isLure, type Gear, type ItemKey, type LureKey } from './fishLogic';

/** 假魚在線頭的相對大小（乘上 LINE_TACKLE_M 才是世界尺度） */
export const LURE_LINE_SIZE: Record<LureKey, number> = {
  minnow: 0.75, jig: 0.7, soft: 0.7, popper: 0.8,
  stickbait: 0.9, trollskirt: 0.95, slowjig: 0.85, egi: 0.85,
  vib: 0.75, tairubber: 0.75, deepcrank: 0.8, squidjig: 0.8,
  glowjig: 0.85, flyfish: 0.95, sunjig: 0.85,
};

/** tackleGeometry 最長邊＝1；線頭世界長度約這個數（公尺） */
export const LINE_TACKLE_M = 0.22;

/** 線頭要用哪一個釣具模型；垂釣／沒假魚＝null（畫浮標） */
export function lineTackleKey(gear: Gear, item: ItemKey): LureKey | null {
  return gear === 'lure' && isLure(item) ? item : null;
}

/** 線頭假魚世界縮放（最長邊公尺） */
export function lineTackleScale(item: LureKey): number {
  return (LURE_LINE_SIZE[item] ?? 0.8) * LINE_TACKLE_M;
}
