/**
 * 廣場連線狀態文字（純邏輯）。
 * 廣場裡的連線狀態（斷線、重連第 N 次、重連失敗、連不上先離線逛）一律只寫在連線狀態條 #pzNet，
 * 不再另外跳上方提示（#toast）。以前同一件事會同時出現兩則：
 *   上方深藍色「廣場連線中斷，正在重連…」＋狀態條棕色「連線不穩，正在重連（第 1 次）…」。
 * 狀態條只有一格，下一個狀態直接換字，所以重連第 N 次只會更新同一則。
 * 重連成功的提示在 reconnectNotice.ts（狀態條收掉，只跳一則上方提示）。
 */

/** 自動重連中（第 N 次）：race＝對戰連線 */
export function netReconnectingText(attempt: number, race = false): string {
  return (race ? '對戰' : '廣場') + '連線中斷，正在重連（第 ' + attempt + ' 次）…';
}
/** 自動重連用完、連線關掉，準備手動重連 */
export function netClosedText(race = false): string {
  return race ? '對戰連線中斷，正在重連…' : '廣場連線中斷，正在重連…';
}
/** 重連 Join 沒成功（reason＝已翻成中文的原因，可以沒有） */
export function netRejoinFailText(attempt: number | undefined, reason?: string): string {
  const n = '重連中（第 ' + (attempt ?? '?') + ' 次）';
  return reason ? n + '：' + reason : n + '…';
}
/** 手動重連這一輪失敗，稍後再試 */
export function netManualFailText(reason?: string): string {
  return reason ? '廣場重連失敗（' + reason + '），持續嘗試中…' : '廣場重連失敗，持續嘗試中…';
}
/** 進廣場時連不上，先離線逛、背景持續重連（why＝連線錯誤原因） */
export function netBootFailText(why?: string): string {
  const w = (why || '').trim();
  return w ? '廣場連不上（' + w + '），先離線逛，正在重連…' : '廣場暫時連不上，先離線逛，連上會自動同步';
}
/** 進場流程例外，先離線逛 */
export const NET_BOOT_ERROR_TEXT = '廣場入場異常，先離線逛，正在重連…';
