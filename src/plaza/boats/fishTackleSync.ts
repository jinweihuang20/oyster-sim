/**
 * 把目前餌／假魚塞進 FishSync 的 tn（不用改伺服器）。
 * 伺服器 tn 夾在 0～1、兩位小數；拉魚＝張力、路亞等待抽竿＝0.1～0.9。
 * 其餘姿勢用「避開整數十分位」的百分位編碼餌種，對方解碼後記住，抽竿／拉魚時仍看得到同一顆。
 */
import { FISH, type ItemKey } from './fishLogic';

/** 穩定順序（只能尾端追加）；index 0 → tn 0.01 */
export const TACKLE_SYNC_KEYS: readonly ItemKey[] = [
  ...FISH.baits.map(b => b.k),
  ...FISH.lures.map(l => l.k),
];

/** 百分位避開 10／20／…（那些留給 jerkTn） */
function slotToHundredths(slot: number) {
  return slot + Math.floor((slot - 1) / 9);
}
function hundredthsToSlot(h: number) {
  return h - Math.floor(h / 10);
}

/** 編進 tn：0＝沒認得；舊客戶端當 0～0.22 的小數字，不影響拉魚／抽竿 */
export function encodeTackleTn(item: ItemKey): number {
  const i = TACKLE_SYNC_KEYS.indexOf(item);
  if (i < 0) return 0;
  return slotToHundredths(i + 1) / 100;
}

export function decodeTackleTn(tn: number): ItemKey | null {
  const h = Math.round(Math.max(0, Math.min(1, tn)) * 100);
  if (h < 1 || h % 10 === 0) return null;
  const slot = hundredthsToSlot(h);
  if (slot < 1 || slot > TACKLE_SYNC_KEYS.length) return null;
  return TACKLE_SYNC_KEYS[slot - 1] ?? null;
}

export const isTackleTn = (tn: number) => decodeTackleTn(tn) != null;

