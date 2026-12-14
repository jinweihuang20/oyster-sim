/**
 * 撞船提示（純邏輯）：同一次撞船，自己只看到一則。
 * 以前自己撞人又自己掉下水時，會先跳「撞太猛，自己也掉下去了！」再跳「撞翻了！N 人落水」，
 * 後一則直接把前一則蓋掉（共用的上方提示只有一格）。現在合成一則，兩邊的資訊都留著。
 */
export type RamNotice = { text: string; color: string; sec: number };

/** by＝撞人的人、byNick＝他的暱稱、knocked＝這次落水的人（connId）、me＝自己；跟自己無關回 null */
export function ramNotice(by: string, byNick: string, knocked: readonly string[], me: string): RamNotice | null {
  const selfIn = knocked.includes(me);
  const iRam = by === me;
  if (iRam) {
    const others = knocked.length - (selfIn ? 1 : 0);
    if (selfIn && others > 0) return { text: '撞翻了！' + others + ' 人落水，撞太猛自己也掉下去了！', color: '#9fe0ff', sec: 2.4 };
    if (selfIn) return { text: '撞太猛，自己也掉下去了！', color: '#9fe0ff', sec: 2.4 };
    if (others > 0) return { text: '撞翻了！' + others + ' 人落水', color: '#ffd23a', sec: 1.6 };
    return null;
  }
  if (selfIn) return { text: '被 ' + (byNick || '別人') + ' 撞下水了！游回岸邊或等人救', color: '#9fe0ff', sec: 2.4 };
  return null;
}
