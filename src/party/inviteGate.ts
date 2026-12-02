/** 休閒房邀請：要不要輪詢、現在能不能秀、用哪種畫面（純函式，方便測試） */

export const PLAZA_INVITE_AUTO_HIDE_MS = 20_000;

export type InviteScene = 'menu' | 'plaza' | 'blocked';

export type InviteGateInput = {
  inMenu: boolean;
  inPlaza: boolean;
  inTutorial: boolean;
  inDeathmatch: boolean;
  inRoom: boolean;
  inParty: boolean;
  inRace: boolean;
  /** 釣魚拉扯、吊魚、剛中魚等不該打斷的時候 */
  fishingBusy: boolean;
  fishingReplay: boolean;
  /** 圖鑑、商店、聊天、地圖等蓋住畫面的面板 */
  modalOpen: boolean;
};

export type InviteGate = {
  /** 向伺服器問有沒有邀請 */
  poll: boolean;
  /** menu＝主選單原彈窗；plaza＝廣場右上角通知 */
  scene: InviteScene;
  /** false＝先不要秀、也不要標成已看過，等忙完再秀 */
  showNow: boolean;
};

export type InviteShowPlan = 'menu-modal' | 'plaza-notice' | 'defer' | 'ignore';

export function inviteGate(s: InviteGateInput): InviteGate {
  if (s.inTutorial || s.inDeathmatch || s.inRoom || s.inParty || s.inRace) {
    return { poll: false, scene: 'blocked', showNow: false };
  }
  if (s.inPlaza) {
    const defer = s.fishingBusy || s.fishingReplay || s.modalOpen;
    return { poll: true, scene: 'plaza', showNow: !defer };
  }
  if (s.inMenu) return { poll: true, scene: 'menu', showNow: true };
  return { poll: false, scene: 'blocked', showNow: false };
}

/** 已看過或廣場自動藏起的邀請，這次不要再秀 */
export function inviteShowPlan(
  g: InviteGate,
  alreadySeen: boolean,
  plazaSnoozed: boolean,
): InviteShowPlan {
  if (alreadySeen || !g.poll) return 'ignore';
  if (g.scene === 'plaza' && plazaSnoozed) return 'ignore';
  if (!g.showNow) return 'defer';
  return g.scene === 'plaza' ? 'plaza-notice' : 'menu-modal';
}

/** 廣場通知文案：「暱稱 #標籤 邀你進房」；沒有標籤就省略 #tag */
export function inviteNoticeText(nick: string, tag?: string) {
  const name = String(nick || '').trim() || '好友';
  const t = String(tag || '').replace(/^#/, '').trim();
  return t ? `${name} #${t} 邀你進房` : `${name} 邀你進房`;
}
