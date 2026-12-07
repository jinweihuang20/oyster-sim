/**
 * 遊戲中（廣場／工寮）上方的「選單」：
 * 主畫面 sysGrid／頂列按鈕功能都收進來（排除單挑競速、多人休閒房、煎蚵仔煎、死鬥）。
 */
import { menuItemDot, type MenuAlertFlags } from './menuAlerts';

export type HudMenuDeps = {
  /** 雜貨店新品 */
  shopNew: () => boolean;
  /** 好友邀請／被接受 */
  friendAlert: () => boolean;
  /** 成就有未看過的 */
  achAlert: () => boolean;
  /** 公告未讀 */
  noticeAlert: () => boolean;
  /** 每日簽到可領 */
  dailyAlert: () => boolean;
  /** 有待領禮物 */
  giftAlert: () => boolean;
  openFriends: () => void;
  openCookDex: () => void;
  openFood: () => void;
  /** 我的水族箱（第一階段：自己養） */
  openAquarium?: () => void;
};

let D: HudMenuDeps;
let box: HTMLDivElement | null = null;

const sv = (p: string) => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ICON = {
  dex: sv('<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M9 7h6M9 11h4"/>'),
  cook: sv('<ellipse cx="10" cy="13" rx="8" ry="5"/><path d="M18 12l4-2"/><path d="M6 12.5c1-2 7-2 8 0"/>'),
  food: sv('<path d="M3 11h18"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M9 7c0-1.5 1-2 1-3M13 7c0-1.5 1-2 1-3"/>'),
  shop: sv('<path d="M3 10h18M5 10v10h14V10M4 10l2-5h12l2 5"/><path d="M10 20v-5h4v5"/>'),
  equip: sv('<path d="M8 3l-4 3 2 4 2-1v12h8V9l2 1 2-4-4-3c-1 1.5-2.5 2-4 2s-3-.5-4-2z"/>'),
  rank: sv('<path d="M4 20V12h4v8M10 20V6h4v14M16 20v-6h4v6"/>'),
  friends: sv('<path d="M16 11a4 4 0 1 0-3.2-6.4"/><circle cx="9" cy="8" r="3.5"/><path d="M2.5 19c.6-3.2 3-5 6.5-5s5.9 1.8 6.5 5"/><path d="M17 14.5c2.6.3 4.5 1.8 5 4.5"/><path d="M18 8h4M20 6v4"/>'),
  ach: sv('<path d="M8 4h8v3a4 4 0 0 1-8 0z"/><path d="M8 5H5a3 3 0 0 0 3 3M16 5h3a3 3 0 0 1-3 3"/><path d="M12 11v3M9 21h6M10 18h4v3h-4z"/>'),
  tut: sv('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.2 2.3c-.8.4-1.2.9-1.2 1.7V14"/><path d="M12 17h.01"/>'),
  notice: sv('<path d="M4 10v2a2 2 0 0 0 2 2h1l2 5h2l-1-5h4l3 2V7l-3 1H9"/><circle cx="18.5" cy="8.5" r="2.5"/>'),
  daily: sv('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M8 15h2M12 15h2M16 15h2M8 19h2M12 19h2"/>'),
  gift: sv('<rect x="4" y="10" width="16" height="10" rx="1"/><path d="M12 10v10M4 14h16M12 10c-2-3-5-3-5-1.2S10 10 12 10c2-3 5-3 5-1.2S14 10 12 10z"/>'),
  discord: sv('<path d="M8 9.5c.5 0 .9.3.9.8s-.4.8-.9.8-.9-.3-.9-.8.4-.8.9-.8zm8 0c.5 0 .9.3.9.8s-.4.8-.9.8-.9-.3-.9-.8.4-.8.9-.8z"/><path d="M6.2 6.5C7.6 5.4 9.4 5 12 5s4.4.4 5.8 1.5c1.1 2 1.5 4 1.5 6-.7.8-1.5 1.4-2.4 1.9l-.5-1.5c.5-.2.9-.4 1.3-.7-1 .5-2.1.8-3.4.9l-.4-.9c1.1-.1 2-.3 2.7-.6-.7.2-1.6.3-2.6.3h-1.2c-1 0-1.9-.1-2.6-.3.7.3 1.6.5 2.7.6l-.4.9c-1.3-.1-2.4-.4-3.4-.9.4.3.8.5 1.3.7l-.5 1.5C6.7 13.9 5.9 13.3 5.2 12.5c0-2 .4-4 1-6z"/>'),
  install: sv('<rect x="6" y="2.5" width="12" height="19" rx="2"/><path d="M12 16.5h.01M9 6h6"/>'),
  admin: sv('<path d="M5 20V10l7-5 7 5v10"/><path d="M10 20v-5h4v5"/>'),
  set: sv('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  aqua: sv('<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M3 15c3-1.5 6 1.5 9 0s6-1.5 9 0"/><path d="M8 10.5c1.5-1.6 4-1.6 5.5 0-1.5 1.6-4 1.6-5.5 0zM13.5 10.5l2-1.3v2.6z"/>'),
  x: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

const click = (id: string) => (document.getElementById(id) as HTMLElement | null)?.click();

/** 主畫面按鈕還在且沒被藏起來才進選單（禮物／後台／安裝 App） */
function btnShown(id: string) {
  const el = document.getElementById(id) as HTMLElement | null;
  if (!el) return false;
  if (el.hidden) return false;
  if (el.style.display === 'none') return false;
  return true;
}

export function hudMenuFlags(): MenuAlertFlags {
  return {
    friends: !!D?.friendAlert(),
    notice: !!D?.noticeAlert(),
    daily: !!D?.dailyAlert(),
    ach: !!D?.achAlert(),
    gift: !!D?.giftAlert(),
    shop: !!D?.shopNew(),
  };
}

/** 選單開著時立刻更新各格紅點，與 ≡ 同一套旗標 */
export function syncHudMenuDots(flags?: MenuAlertFlags) {
  if (!box) return;
  const f = flags ?? hudMenuFlags();
  for (const k of ['shop', 'ach', 'friends', 'notice', 'daily', 'gift'] as const) {
    const tile = box.querySelector(`.hmTile[data-k="${k}"]`);
    if (!tile) continue;
    const want = menuItemDot(k, f);
    const el = tile.querySelector('.hmDot');
    if (want && !el) {
      tile.insertAdjacentHTML('beforeend', want === 'new' ? '<i class="hmDot">新</i>' : '<i class="hmDot hmFr" aria-hidden="true"></i>');
    } else if (!want && el) el.remove();
  }
}


/** 有畫面蓋在遊戲上（選單、圖鑑、雜貨店、設定…）：body 加 uiCovered，廣場／工寮的浮動按鈕先藏起來 */
const COVER_SKIP = new Set(['overlay', 'npcTip']);
export function syncUiCovered() {
  let on = !!box;
  if (!on) for (const p of Array.from(document.querySelectorAll<HTMLElement>('.panel.show'))) {
    if (!COVER_SKIP.has(p.id) && p.getClientRects().length) { on = true; break; }
  }
  document.body.classList.toggle('uiCovered', on);
}

export function initHudMenu(deps: HudMenuDeps) {
  D = deps;
  window.setInterval(syncUiCovered, 200);
  document.addEventListener('click', () => queueMicrotask(syncUiCovered), true);
  document.addEventListener('click', () => window.setTimeout(syncUiCovered, 0));
  document.getElementById('hudMenuBtn')?.addEventListener('click', e => { e.stopPropagation(); if (box) closeHudMenu(); else openHudMenu(); });
}

export function hudMenuOpen() { return !!box; }
export function closeHudMenu() { box?.remove(); box = null; syncUiCovered(); }

export function openHudMenu() {
  if (!D) return;
  closeHudMenu();
  if (document.pointerLockElement) document.exitPointerLock();
  const flags = hudMenuFlags();
  type Dot = 'new' | 'fr';
  type Tile = { k: string; n: string; ic: string; dot?: Dot; go: () => void };
  const tiles: Tile[] = [
    { k: 'food', n: '食材', ic: ICON.food, go: () => D.openFood() },
    { k: 'equip', n: '裝備', ic: ICON.equip, go: () => click('eqBtn') },
    { k: 'shop', n: '雜貨店', ic: ICON.shop, dot: menuItemDot('shop', flags), go: () => click('shopBtn') },
    { k: 'ach', n: '成就', ic: ICON.ach, dot: menuItemDot('ach', flags), go: () => click('oAch') },
    { k: 'dex', n: '圖鑑', ic: ICON.dex, go: () => click('dexBtn') },
    { k: 'cook', n: '蚵仔煎圖鑑', ic: ICON.cook, go: () => D.openCookDex() },
    ...(D.openAquarium ? [{ k: 'aqua', n: '我的水族箱', ic: ICON.aqua, go: () => D.openAquarium?.() }] : []),
    { k: 'friends', n: '好友', ic: ICON.friends, dot: menuItemDot('friends', flags), go: () => D.openFriends() },
    { k: 'rank', n: '排行榜', ic: ICON.rank, go: () => click('oRank') },
    { k: 'tut', n: '教學', ic: ICON.tut, go: () => click('oTut') },
    { k: 'notice', n: '公告', ic: ICON.notice, dot: menuItemDot('notice', flags), go: () => click('oNotice') },
    { k: 'daily', n: '每日簽到', ic: ICON.daily, dot: menuItemDot('daily', flags), go: () => click('calBtn') },
    ...(btnShown('oGift') || flags.gift ? [{ k: 'gift', n: '禮物', ic: ICON.gift, dot: menuItemDot('gift', flags), go: () => click('oGift') }] : []),
    { k: 'discord', n: 'Discord', ic: ICON.discord, go: () => click('discordStart') },
    ...(btnShown('oInstall') ? [{ k: 'install', n: '安裝 App', ic: ICON.install, go: () => click('oInstall') }] : []),
    ...(btnShown('oAdmin') ? [{ k: 'admin', n: '後台', ic: ICON.admin, go: () => click('oAdmin') }] : []),
    { k: 'set', n: '設定', ic: ICON.set, go: () => click('setBtn') },
  ];
  const dotHtml = (d?: Dot) => d === 'new' ? '<i class="hmDot">新</i>' : d === 'fr' ? '<i class="hmDot hmFr" aria-hidden="true"></i>' : '';
  box = document.createElement('div');
  box.id = 'hudMenu';
  box.innerHTML = `<div class="hmCard" role="dialog" aria-label="選單"><div class="hmHead"><b>選單</b><button type="button" class="hmX" aria-label="關閉">${ICON.x}</button></div>`
    + `<div class="hmGrid">${tiles.map(t => `<button type="button" class="hmTile" data-k="${t.k}">${t.ic}<span>${t.n}</span>${dotHtml(t.dot)}</button>`).join('')}</div></div>`;
  box.addEventListener('pointerdown', e => { if (e.target === box) closeHudMenu(); });
  document.body.appendChild(box);
  box.querySelector<HTMLButtonElement>('.hmX')!.onclick = closeHudMenu;
  syncUiCovered();
  box.querySelectorAll<HTMLButtonElement>('.hmTile').forEach(b => b.onclick = () => {
    const t = tiles.find(x => x.k === b.dataset.k); closeHudMenu(); t?.go();
  });
}
