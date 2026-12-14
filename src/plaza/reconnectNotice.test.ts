import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { rejoinOkNotice, type RejoinSeatResult } from './reconnectNotice';

/** 模擬一次重連成功：狀態條與上方提示各算一則看得到的提示 */
function noticesForOneReconnect(seat: RejoinSeatResult): string[] {
  const n = rejoinOkNotice(seat);
  return [n.banner, n.toast].filter((t): t is string => !!t);
}

describe('廣場重連成功只跳一則提示', () => {
  it('一次重連只跳一則「廣場已重新連線」', () => {
    expect(noticesForOneReconnect('none')).toEqual(['廣場已重新連線']);
  });
  it('連續重連兩次，每次各只跳一則', () => {
    const all = [...noticesForOneReconnect('none'), ...noticesForOneReconnect('none')];
    expect(all).toEqual(['廣場已重新連線', '廣場已重新連線']);
    expect(noticesForOneReconnect('none')).toHaveLength(1);
  });
  it('坐著時重連：位子還在／被佔／要重找，也都只跳一則，而且保留原本的說明', () => {
    expect(noticesForOneReconnect('kept')).toEqual(['已重連，位子還在']);
    expect(noticesForOneReconnect('taken')).toEqual(['已重連，原位子有人了，請另找空位']);
    expect(noticesForOneReconnect('lost')).toEqual(['已重連，請重新找位子坐下']);
  });
  it('session 重連成功不再同時呼叫 flashNetOk 和 toast；斷線提示不變', () => {
    const src = readFileSync(new URL('./session.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/flashNetOk\(/);
    const restore = src.slice(src.indexOf('async function restoreAfterRejoin'), src.indexOf('function wireClient'));
    expect(restore.match(/deps\.toast\(/g) ?? []).toHaveLength(0);
    expect(restore.match(/showRejoinOk\(/g) ?? []).toHaveLength(3);
    expect(src).toContain("D.toast(raceMode ? '對戰連線中斷，正在重連…' : '廣場連線中斷，正在重連…', '#ffb08a', 3, 'top')");
    expect(src).toContain("if (attempt === 1) D.toast('廣場連線中斷，正在重連…', '#ffb08a', 3, 'top')");
  });
});
