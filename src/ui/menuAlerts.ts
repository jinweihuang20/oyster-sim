/**
 * 主畫面／廣場選單共用的紅點規則。
 * 各按鈕與 ≡ 圓點都要看同一份旗標，不能一邊看 DOM class、一邊看存檔。
 */
export type MenuAlertFlags = {
  friends: boolean;
  notice: boolean;
  daily: boolean;
  ach: boolean;
  gift: boolean;
  shop?: boolean;
};

/** ≡ 選單鈕的紅點：好友／公告／簽到／成就／禮物任一有事就亮（雜貨「新」另用 newDot） */
export function menuRedDotOn(f: MenuAlertFlags): boolean {
  return !!(f.friends || f.notice || f.daily || f.ach || f.gift);
}

export type MenuDotKind = 'fr' | 'new';

/** 選單裡某一格要不要亮點 */
export function menuItemDot(k: keyof MenuAlertFlags, f: MenuAlertFlags): MenuDotKind | undefined {
  if (k === 'shop') return f.shop ? 'new' : undefined;
  return f[k] ? 'fr' : undefined;
}

/** 看過某個成就分頁後，還剩哪些未看（關閉或換頁時用） */
export function achFreshAfterTabSeen(
  fresh: readonly string[],
  tab: string,
  defs: readonly { id: string; cat: string }[],
): string[] {
  return fresh.filter(id => defs.find(a => a.id === id)?.cat !== tab);
}
