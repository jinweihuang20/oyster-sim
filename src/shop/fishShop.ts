/**
 * 雜貨店「釣具」分頁：列商品、產出卡片 HTML、找出購買鈕。
 * 購買鈕用 data-fishbuy（不要用 data-fbuy：廣場旗幟的購買鈕已經用這個名字，
 * 整份商店清單一起 query 會對不到商品、一開雜貨店就炸掉）。
 */
import { FISH, type LureKey } from '../plaza/boats/fishLogic';
import type { TackleKey } from './tackleModel';
import { itemHintHtml } from '../plaza/boats/fishHints';
import { BAIT_DEF, groupBySection, labelChips } from '../plaza/boats/baitCatalog';

export const FISH_BUY_ATTR = 'data-fishbuy';

/** 假魚卡片的說明（簡短；不寫出現機率） */
export const LURE_GOOD: Record<LureKey, string> = {
  minnow: '路亞：會游、會潛的小魚樣，快收加偶爾抽竿，掠食魚會追',
  jig: '路亞：丟得遠、沉得深，深水大魚',
  soft: '路亞：慢慢收貼底爬，石斑愛吃',
  popper: '路亞：抽一下停一下在水面濺水花，只有清晨和黃昏有效，晚上沒用',
  stickbait: '進階大物：像在水面下 S 形逃竄的小魚，表層滑行，整天都能引出大物',
  trollskirt: '進階大物：坐船拖釣專用，外海高速大魚最愛',
  slowjig: '進階大物：拋最遠、沉最深，慢抽飄落引出深海巨物',
  egi: '抽一下沉一下，專釣軟絲、花枝和章魚',
  vib: '路亞：沉到中層一直收，靠高頻震動引魚，不用抽竿',
  tairubber: '路亞：沉到底慢慢等速收，貼底的魚最愛',
  deepcrank: '路亞：會游、會潛，按住收線就自己潛到中深層，最好上手',
  squidjig: '路亞：中底層輕抽短停，專釣軟絲、花枝、章魚，白帶魚也愛',
  glowjig: '進階大物：晚上 19–05 才會發光，深夜沉到最深處輕抽慢落，引出被光吸引的深海大傢伙',
  flyfish: '進階大物：像一條逃命的飛魚，坐船拖釣、船開越快越像，外海追飛魚的快速大魚最愛',
  sunjig: '進階大物：白天 05–19 在深水會反光，太陽愈亮愈像小魚，輕抽慢落引出白天的大傢伙；晚上幾乎沒用，也不能拖釣',
  swimbait: '進階大物：一節一節的軟身會像真魚一樣擺尾，沉到中底層慢慢收，大型掠食魚最愛；收太快就不像了，只能慢速拖釣',
};

export type FishShopRow = {
  id: string; n: string; price: number; kind: 'rod' | 'bait' | 'lure' | 'boat';
  good: string; bad?: string; pack?: number; once?: boolean;
  /** 3D 縮圖用的餌／假魚模型（tackleModel.ts）；釣竿／船用沒有 */
  tk?: TackleKey;
};

/** 釣具分頁額外一次買斷（不在 FISH 竿／餌／假魚表裡；catalog 也要列） */
export const FISH_SHOP_BOAT = [
  {
    id: 'autoHelm', n: '自動舵機', price: 800_000,
    good: '開船可開自動駕駛（釣魚中也能開）：自助拖釣、選船速與隨機／外圍繞圈，閃避其他船、蚵棚、沙洲、馬桶與海堤',
    bad: '一次買斷；坐著手動油門／轉向會關掉自動駕駛',
  },
] as const;

export type FishShopSave = { meds?: Record<string, number>; money: number };

export type FishShopFmt = {
  qtyHtml: (k: string) => string;
  px: (k: string, base: number) => number;
  pxHtml: (k: string, base: number) => string;
  pxCd: (k: string) => string;
};

/** 舊存檔可能沒有 meds：一律當成空的，不要直接讀 undefined[id] */
export function shopMeds(save: FishShopSave): Record<string, number> {
  return save.meds ?? (save.meds = {});
}

/**
 * 釣具結帳組數：一次買斷（釣竿）固定 1 組；其餘照數量框與錢包，不另設隱藏上限。
 * 數量框本身最多 99。錢不夠就買到買得起的組數；買不起回傳 0。
 */
export function fishShopBuyCount(once: boolean | undefined, requested: number, money: number, unitPrice: number): number {
  if (once) return 1;
  const n = Math.min(requested, Math.floor(money / unitPrice));
  return n < 1 ? 0 : n;
}

/** 這次購買加進庫存的個數：餌一組 pack 個，路亞一組 1 個 */
export function fishShopStockAdd(row: { pack?: number }, count: number): number {
  return count * (row.pack ?? 1);
}

export function fishShopRows(): FishShopRow[] {
  return [
    { id: FISH.rods.float.id, n: FISH.rods.float.n, price: FISH.rods.float.price, kind: 'rod', good: '掛餌拋出去等魚咬：浮標整個沉下去再收竿，好上手', bad: '中魚後一樣要搏鬥：魚會左右衝，張力太高斷線、太低脫鉤', once: true },
    { id: FISH.rods.lure.id, n: FISH.rods.lure.n, price: FISH.rods.lure.price, kind: 'rod', good: '拋假魚、靠收線節奏引魚：比較難，但大魚和稀有魚比較多；坐船還能拖釣', bad: '引魚要抓節奏，假魚斷線就沒了', once: true },
    ...FISH_SHOP_BOAT.map(g => ({
      id: g.id, n: g.n, price: g.price, kind: 'boat' as const, once: true, good: g.good, bad: g.bad,
    })),
    ...FISH.baits.filter(b => b.id).map(b => ({
      id: b.id, n: `${b.n}（${b.pack} 個）`, price: b.price, kind: 'bait' as const, pack: b.pack, tk: b.k,
      good: b.k === 'shrimp' ? '垂釣用，什麼魚都吃一點' : b.k === 'worm' ? '垂釣用，魚比較愛咬，也比較容易釣到大魚' : b.k === 'mackerel' ? '垂釣用的大餌：整條魚的油脂和血味會散開，小魚吞不下，夜裡聞血而來、咬住不放的大傢伙最愛' : '垂釣用，晚上特別有效，白帶魚愛吃',
      bad: '魚咬了（不管有沒有釣到）就用掉一個',
    })),
    ...FISH.lures.map(l => ({
      id: l.id, n: l.n, price: l.price, kind: 'lure' as const, tk: l.k,
      good: LURE_GOOD[l.k],
      bad: '可以一直用；線斷了就沒了',
    })),
  ];
}

export function fishShopIntroHtml() {
  return `<h3><i class="ic ic-shop"></i> 釣具</h3><p style="font-size:12px;opacity:.8">在廣場碼頭邊或坐船出海按「釣魚」。蚵仔肉當餌免費，每天可以帶 ${FISH.oysterPerDay} 塊出海。釣到的魚在碼頭賣。</p>`;
}

/** 3D 縮圖已經畫好就直接放圖；還沒畫就先放線條圖示＋data-tk，等 fillTackleThumbs 分批換掉 */
export function tackleIcHtml(r: FishShopRow, svg: string, thumb?: (k: TackleKey) => string | undefined) {
  if (!r.tk) return `<div class="itemIc tkIc">${svg}</div>`;
  const url = thumb?.(r.tk);
  return url ? `<div class="itemIc tkIc" data-tk="${r.tk}" data-tkok="1">${tackleImgHtml(url, r.n)}</div>` : `<div class="itemIc tkIc" data-tk="${r.tk}">${svg}</div>`;
}
export const tackleImgHtml = (url: string, alt: string) => `<img class="tkImg" src="${url}" alt="${alt.replace(/[<>"&]/g, '')}" width="72" height="45" draggable="false">`;

export function fishCardHtml(r: FishShopRow, save: FishShopSave, svg: string, fmt: FishShopFmt, thumb?: (k: TackleKey) => string | undefined) {
  const meds = shopMeds(save);
  const own = meds[r.id] ?? 0;
  const k = 'item-' + r.id;
  const btn = r.once && own > 0
    ? `<span class="shopOwnPx"><i class="ic ic-check" aria-hidden="true"></i> 已擁有</span>`
    : `${r.once ? '' : fmt.qtyHtml(k)}<button ${FISH_BUY_ATTR}="${r.id}" ${save.money < fmt.px(k, r.price) ? 'disabled' : ''}>${fmt.pxHtml(k, r.price)}</button>`;
  return `<div class="itemCard">${tackleIcHtml(r, svg, thumb)}<div class="itemTx"><b>${r.n}</b>${r.tk ? `<span class="bcTags">${labelChips(BAIT_DEF[r.tk].labels)}</span>` : ''}<small style="color:#9be37a">${r.good}</small>${r.tk ? itemHintHtml(r.tk, 'fhHint shopHint') : ''}${r.bad ? `<small style="color:#ff8a7a">${r.bad}</small>` : ''}<small>${r.once ? (own > 0 ? '已擁有' : '一次買斷') : `持有 ${own}`}</small>${fmt.pxCd(k)}</div><div class="buyRow">${btn}</div></div>`;
}

export function fishShopHtml(save: FishShopSave, svgs: { rod: string; bait: string; lure: string; boat?: string }, fmt: FishShopFmt, thumb?: (k: TackleKey) => string | undefined) {
  const rows = fishShopRows();
  const boatSvg = svgs.boat ?? svgs.rod;
  const svgOf = (r: FishShopRow) => r.kind === 'rod' ? svgs.rod : r.kind === 'bait' ? svgs.bait : r.kind === 'boat' ? boatSvg : svgs.lure;
  // 釣竿／船用在最上面；餌和假魚依共用分區（baitCatalog）排列，每區一個小標題
  const card = (r: FishShopRow) => fishCardHtml(r, save, svgOf(r), fmt, thumb);
  const rods = rows.filter(r => r.kind === 'rod');
  const boats = rows.filter(r => r.kind === 'boat');
  const tk = rows.filter((r): r is FishShopRow & { tk: TackleKey } => !!r.tk).map(r => ({ ...r, k: r.tk as keyof typeof BAIT_DEF }));
  return fishShopIntroHtml()
    + `<h4 class="shopSec">釣竿</h4>` + rods.map(card).join('')
    + (boats.length ? `<h4 class="shopSec">船用</h4>` + boats.map(card).join('') : '')
    + groupBySection(tk).map(g => `<h4 class="shopSec" data-sec="${g.sec}">${g.n}</h4>` + g.items.map(card).join('')).join('');
}

/** 從按鈕讀釣具 id；對不到（例如誤抓到廣場旗幟的空 data-fbuy）就回傳 undefined，呼叫端必須略過，不能直接讀 .id */
export function fishBuyRowOf(attrVal: string | null | undefined, rows: FishShopRow[] = fishShopRows()) {
  if (!attrVal) return undefined;
  return rows.find(x => x.id === attrVal);
}

export function eachFishBuyButton(
  root: { querySelectorAll: (sel: string) => ArrayLike<{ getAttribute: (n: string) => string | null }> },
  rows: FishShopRow[],
  fn: (btn: { getAttribute: (n: string) => string | null }, row: FishShopRow) => void,
) {
  const list = root.querySelectorAll(`button[${FISH_BUY_ATTR}]`);
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    const r = fishBuyRowOf(b.getAttribute('data-fishbuy'), rows);
    if (!r) continue;
    fn(b, r);
  }
}
