/**
 * 跳水鈕（#boatDive）的短暫鎖定：在船上釣魚或搶巨物拉魚結束、回到船上畫面的那一刻，
 * 右下角原本的「收線」鈕收起來，「跳水」鈕會出現在同一個位置。手指還在那裡再點一下就會誤跳下水。
 * 結束後一小段時間內跳水鈕不接受按下，並變淡表示暫時不能按。
 */
export const BOAT_DIVE_LOCK_MS = 900;

let lockedUntil = 0;

/** 鎖住跳水 ms 毫秒（重複呼叫取比較晚的結束時間） */
export function lockBoatDive(ms = BOAT_DIVE_LOCK_MS, now = Date.now()): void {
  lockedUntil = Math.max(lockedUntil, now + Math.max(0, ms));
}
/** 現在是否鎖住 */
export function boatDiveLocked(now = Date.now()): boolean {
  return now < lockedUntil;
}
/** 測試用：解除鎖定 */
export function resetBoatDiveLock(): void { lockedUntil = 0; }
