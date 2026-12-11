/**
 * 釣線線頭要顯示的假魚／餌／浮標：路亞用水裡的假魚模型；垂釣水面用浮標；
 * 還沒拋竿時（待機／蓄力）餌或假魚從竿尖自然垂落。純資料（不碰 three），方便測試。
 *
 * 長度：依市售常見規格（公分）換算；世界 1 單位＝1 公尺。
 * 再乘 TACKLE_VIEW_X（可視倍率）——純 1:1 在岸邊／船上十幾公尺外幾乎看不見。
 */
import { TACKLE_KEYS, tackleGeometry, type TackleKey } from '../../shop/tackleModel';
import { isLure, type Gear, type ItemKey, type LureKey } from './fishLogic';

/**
 * 市售常見體長（公分）。來源摘要：
 * - 米諾 7–12（入門常 9）／鐵板魚型 6–7／軟蟲 3–4"（約 8–10）／波趴 9–12
 * - 大鉛筆／GT stickbait 16–22／船拖裙尾整體約 15–20／慢搖鐵板 150–200g 約 10–12
 * - 大號木蝦 3.5# 約 10.5–13.5／VIB 約 6.5／深潛胖子約 7–8／飛魚假餌約 14–18
 * - 夜光／日光大物鐵板取偏長約 12–15／鯛魚頭＋裙約 8–12／小透抽軟餌約 10–12／大型仿生軟餌約 15–22
 * - 餌：蚵肉塊約 3–4、蝦約 5–8、沙蟲整條約 10–15、魷魚條約 8–10、整尾鯖約 20–25
 */
export const TACKLE_REAL_CM: Record<TackleKey, number> = {
  oyster: 4, shrimp: 6, worm: 12, squid: 9, mackerel: 22,
  minnow: 9, jig: 7, soft: 10, popper: 11,
  stickbait: 18, trollskirt: 20, slowjig: 12, egi: 12,
  vib: 7, tairubber: 10, deepcrank: 7.5, squidjig: 11,
  glowjig: 14, flyfish: 16, sunjig: 14, swimbait: 18,
};

/** 實長→畫面：約 1.8 倍，比例照真實；2.8 偏大，純 1:1 又太遠看不見 */
export const TACKLE_VIEW_X = 1.8;

/** 還沒拋竿：餌／假魚掛在竿尖下多遠（公尺） */
export const HANG_DROP_M = 0.45;

/** 線頭在水裡要用哪一個假魚模型；垂釣／沒假魚＝null（畫浮標） */
export function lineTackleKey(gear: Gear, item: ItemKey): LureKey | null {
  return gear === 'lure' && isLure(item) ? item : null;
}

/** 待機垂落：餌或假魚只要雜貨店有模型就掛 */
export function hangTackleKey(item: ItemKey): TackleKey | null {
  return (TACKLE_KEYS as readonly string[]).includes(item) ? (item as TackleKey) : null;
}

/** 實長 cm → 世界縮放（公尺；模型最長邊＝1） */
export function tackleLenM(item: TackleKey): number {
  return (TACKLE_REAL_CM[item] / 100) * TACKLE_VIEW_X;
}

/** 線頭假魚世界縮放 */
export function lineTackleScale(item: LureKey): number {
  return tackleLenM(item);
}

/** 垂落／線頭餌或假魚的世界縮放 */
export function hangTackleScale(item: ItemKey): number {
  const k = hangTackleKey(item);
  return k ? tackleLenM(k) : 0.08 * TACKLE_VIEW_X;
}

/**
 * 竿尖自然垂落的線頭位置：往下 HANG_DROP_M，左右輕晃；蓄力越滿晃越大。
 * out 可重用，回傳同一個物件。
 */
export function hangLineEnd(tipX: number, tipY: number, tipZ: number, time: number, chargePower: number, out: { x: number; y: number; z: number }) {
  const p = Math.max(0, Math.min(1, chargePower));
  const sway = 0.018 + p * 0.055;
  out.x = tipX + Math.sin(time * 1.55) * sway;
  out.y = tipY - HANG_DROP_M;
  out.z = tipZ + Math.cos(time * 1.2) * sway * 0.72;
  return out;
}

/**
 * 線眼在置中縮放後的模型座標（頭朝 +x）。
 * 多數綁在頭端；VIB 綁背上；深潛胖胖餌綁舌板線環。
 */
export function tackleTieLocal(item: TackleKey): { x: number; y: number; z: number } {
  const g = tackleGeometry(item);
  if (!g) return { x: 0.4, y: 0.02, z: 0 };
  if (!g.boundingBox) g.computeBoundingBox();
  const bb = g.boundingBox!;
  if (item === 'vib') return { x: bb.max.x * 0.2, y: bb.max.y * 0.88, z: 0 };
  if (item === 'deepcrank') return { x: bb.max.x * 0.78, y: bb.min.y * 0.35, z: 0 };
  return { x: bb.max.x * 0.9, y: Math.min(Math.max(bb.max.y * 0.12, 0), 0.08), z: 0 };
}
