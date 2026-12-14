/**
 * 廣場重連成功後要顯示的提示（純邏輯）。
 * 以前同一句話同時寫在連線狀態條 #pzNet（綠框）和上方提示 #toast，玩家會看到兩則一樣的「廣場已重新連線」。
 * 現在每次重連只跳一則上方提示；狀態條只負責收掉「正在重連…」（banner＝null）。
 * 斷線／重連中的提示不經過這裡，維持原樣。
 */
export type RejoinSeatResult = 'none' | 'kept' | 'taken' | 'lost';
export type RejoinNotice = { banner: null; toast: string; color: string; sec: number };

export function rejoinOkNotice(seat: RejoinSeatResult): RejoinNotice {
  if (seat === 'kept') return { banner: null, toast: '已重連，位子還在', color: '#9be37a', sec: 2.5 };
  if (seat === 'taken') return { banner: null, toast: '已重連，原位子有人了，請另找空位', color: '#ffd76a', sec: 3 };
  if (seat === 'lost') return { banner: null, toast: '已重連，請重新找位子坐下', color: '#ffd76a', sec: 3 };
  return { banner: null, toast: '廣場已重新連線', color: '#9be37a', sec: 2.5 };
}

/** 同一句重連成功提示在 gapMs 內又要跳（同一次重連被處理兩次）＝重複，不跳 */
export const REJOIN_DUP_MS = 3000;
export function rejoinNoticeRepeat(lastText: string, lastAt: number, text: string, now: number, gapMs = REJOIN_DUP_MS): boolean {
  return !!lastText && lastText === text && now - lastAt < gapMs;
}
