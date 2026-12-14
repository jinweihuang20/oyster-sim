import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { netReconnectingText, netClosedText, netRejoinFailText, netManualFailText, netBootFailText, NET_BOOT_ERROR_TEXT } from './netNotice';
import { rejoinNoticeRepeat } from './reconnectNotice';

const src = readFileSync(new URL('./session.ts', import.meta.url), 'utf8');
/** 從某個標記開始、到下一個標記為止的原始碼 */
const between = (a: string, b: string) => { const i = src.indexOf(a); expect(i, a).toBeGreaterThan(-1); const j = src.indexOf(b, i + a.length); expect(j, b).toBeGreaterThan(i); return src.slice(i, j); };
const toastCalls = (code: string) => (code.match(/\b(?:D|deps)\??\.toast\(/g) ?? []).length;

/** 狀態條只有一格：照順序套用每個狀態，最後畫面上只會有最後一則 */
function bannerAfter(steps: string[]): string[] {
  let cur = '';
  const seen: string[] = [];
  for (const t of steps) { cur = t; seen.push(cur); }
  return [cur];
}

describe('廣場斷線／重連：連線狀態只寫在狀態條，不再另外跳上方提示', () => {
  it('斷線（自動重連第 1 次）：狀態條一則，沒有上方提示', () => {
    const h = between('onReconnecting: (attempt) =>', 'onSocketReconnected');
    expect(toastCalls(h)).toBe(0);
    expect(h).toContain('setNetBanner(netReconnectingText(attempt, raceMode))');
  });
  it('重連第 N 次只更新同一則狀態條，次數寫在字裡', () => {
    expect(netReconnectingText(1)).toBe('廣場連線中斷，正在重連（第 1 次）…');
    expect(netReconnectingText(2)).toBe('廣場連線中斷，正在重連（第 2 次）…');
    expect(netReconnectingText(3, true)).toBe('對戰連線中斷，正在重連（第 3 次）…');
    expect(bannerAfter([netReconnectingText(1), netReconnectingText(2), netReconnectingText(3)])).toEqual([netReconnectingText(3)]);
  });
  it('自動重連用完 onClose：狀態條一則，沒有上方提示', () => {
    const h = between('onClose: () => {\n      if (!active) return;\n      netDown = true;', 'onRaceState');
    expect(toastCalls(h)).toBe(0);
    expect(h).toContain('setNetBanner(netClosedText(raceMode))');
    expect(netClosedText()).toBe('廣場連線中斷，正在重連…');
    expect(netClosedText(true)).toBe('對戰連線中斷，正在重連…');
  });
  it('重連 Join 失敗：原因寫進狀態條，沒有上方提示', () => {
    const h = between('onRejoinFail: (err, attempt) =>', 'onClose: () =>');
    expect(toastCalls(h)).toBe(0);
    expect(netRejoinFailText(2, '連線逾時')).toBe('重連中（第 2 次）：連線逾時');
    expect(netRejoinFailText(undefined)).toBe('重連中（第 ? 次）…');
  });
  it('手動重連失敗：同一次失敗不再跳兩個提示，只剩狀態條一則', () => {
    const h = between('async function doManualReconnect()', 'function showRejoinOk');
    expect(toastCalls(h)).toBe(0);
    expect(netManualFailText()).toBe('廣場重連失敗，持續嘗試中…');
    expect(netManualFailText('連線逾時')).toBe('廣場重連失敗（連線逾時），持續嘗試中…');
  });
  it('進廣場連不上、進場例外：先離線逛的說明也寫在狀態條，沒有另外跳上方提示', () => {
    const a = between('// 連不上也照樣進廣場', 'scheduleManualReconnect(3000);\n    return;');
    expect(toastCalls(a)).toBe(0);
    expect(a).toContain('setNetBanner(netBootFailText(why))');
    const b = between('// 進場例外：仍放行離線逛', 'scheduleManualReconnect(3000);\n  }');
    expect(toastCalls(b)).toBe(0);
    expect(b).toContain('setNetBanner(NET_BOOT_ERROR_TEXT)');
    expect(netBootFailText('Failed to fetch')).toBe('廣場連不上（Failed to fetch），先離線逛，正在重連…');
    expect(netBootFailText('')).toBe('廣場暫時連不上，先離線逛，連上會自動同步');
    expect(NET_BOOT_ERROR_TEXT).toBe('廣場入場異常，先離線逛，正在重連…');
  });
  it('連線文字沒有表情符號', () => {
    const EMOJI = /\p{Extended_Pictographic}/u;
    for (const t of [netReconnectingText(1), netClosedText(), netRejoinFailText(1, 'x'), netManualFailText('x'), netBootFailText('x'), NET_BOOT_ERROR_TEXT]) expect(EMOJI.test(t)).toBe(false);
  });
});

describe('重連成功提示：同一次重連被處理兩次也只跳一則', () => {
  it('3 秒內同一句不再跳；不同句或過了時間才跳', () => {
    expect(rejoinNoticeRepeat('', 0, '廣場已重新連線', 100)).toBe(false);
    expect(rejoinNoticeRepeat('廣場已重新連線', 100, '廣場已重新連線', 600)).toBe(true);
    expect(rejoinNoticeRepeat('廣場已重新連線', 100, '已重連，位子還在', 600)).toBe(false);
    expect(rejoinNoticeRepeat('廣場已重新連線', 100, '廣場已重新連線', 3200)).toBe(false);
  });
});
