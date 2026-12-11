/**
 * 餌／假魚的共用分類（方案 C）：雜貨店「釣具」、釣魚「換餌」面板、魚類圖鑑都用這一份。
 * - 分區（BAIT_SECTIONS）：決定排列順序和小標題
 * - 短標籤（BAIT_LABELS）：固定的一組詞，每個餌最多 3 個；「可拖釣」＝伺服器 FishTrollLures，
 *   「大物」＝FishBigLures、「頭足類」＝FishSquidLures、「大餌」＝整尾鯖魚餌（baitCatalog.test.ts 鎖住）
 * 不要在別的地方另外寫標籤文字。
 */
import { FISH, type ItemKey } from './fishLogic';

export type BaitSection = 'natural' | 'surface' | 'mid' | 'deep' | 'jig' | 'squid';
export const BAIT_SECTIONS: readonly { k: BaitSection; n: string }[] = [
  { k: 'natural', n: '天然餌' },
  { k: 'surface', n: '表層' },
  { k: 'mid', n: '中深層／可拖' },
  { k: 'deep', n: '深水／貼底' },
  { k: 'jig', n: '鐵板' },
  { k: 'squid', n: '頭足類' },
];
export const sectionName = (k: BaitSection) => BAIT_SECTIONS.find(s => s.k === k)!.n;

/** 固定短標籤（順序＝顯示順序） */
export const BAIT_LABELS = ['可拖釣', '表層', '深水', '貼底', '晨昏', '夜釣', '白天反光', '夜晚發光', '大餌', '大物', '頭足類', '免費', '通吃'] as const;
export type BaitLabel = typeof BAIT_LABELS[number];

export type BaitDef = { sec: BaitSection; labels: readonly BaitLabel[] };
export const BAIT_DEF: Readonly<Record<ItemKey, BaitDef>> = {
  oyster: { sec: 'natural', labels: ['免費'] },
  shrimp: { sec: 'natural', labels: ['通吃'] },
  worm: { sec: 'natural', labels: ['貼底'] },
  squid: { sec: 'natural', labels: ['夜釣'] },
  mackerel: { sec: 'natural', labels: ['大餌', '夜釣'] },
  popper: { sec: 'surface', labels: ['表層', '晨昏'] },
  stickbait: { sec: 'surface', labels: ['可拖釣', '表層', '大物'] },
  minnow: { sec: 'mid', labels: ['可拖釣'] },
  vib: { sec: 'mid', labels: ['可拖釣'] },
  deepcrank: { sec: 'mid', labels: ['可拖釣'] },
  trollskirt: { sec: 'mid', labels: ['可拖釣', '大物'] },
  flyfish: { sec: 'mid', labels: ['可拖釣', '大物'] },
  soft: { sec: 'deep', labels: ['貼底'] },
  tairubber: { sec: 'deep', labels: ['深水', '貼底'] },
  swimbait: { sec: 'deep', labels: ['可拖釣', '貼底', '大物'] },
  jig: { sec: 'jig', labels: ['可拖釣', '深水'] },
  slowjig: { sec: 'jig', labels: ['深水', '大物'] },
  glowjig: { sec: 'jig', labels: ['夜晚發光', '大物'] },
  sunjig: { sec: 'jig', labels: ['白天反光', '大物'] },
  egi: { sec: 'squid', labels: ['頭足類'] },
  squidjig: { sec: 'squid', labels: ['頭足類', '夜釣'] },
};

/** 一個餌的短標籤文字（換餌格子用）：「可拖釣・表層・大物」 */
export const labelText = (k: ItemKey) => BAIT_DEF[k].labels.join('・');
/** 標籤小晶片 HTML */
export const labelChips = (labels: readonly string[], cls = 'bcTag') => labels.map(l => `<span class="${cls}">${l}</span>`).join('');

/** 依分區分組（分區順序固定，同一區照傳進來的順序）；空的分區不回傳 */
export function groupBySection<T extends { k: ItemKey }>(items: readonly T[]): { sec: BaitSection; n: string; items: T[] }[] {
  return BAIT_SECTIONS.map(s => ({ sec: s.k, n: s.n, items: items.filter(it => BAIT_DEF[it.k].sec === s.k) })).filter(g => g.items.length > 0);
}

/** 商店／換餌的餌順序：先照分區，再照 FISH 原本的順序 */
export const ITEM_ORDER: readonly ItemKey[] = groupBySection([...FISH.baits.map(b => ({ k: b.k as ItemKey })), ...FISH.lures.map(l => ({ k: l.k as ItemKey }))]).flatMap(g => g.items.map(i => i.k));

/**
 * 見過但還沒釣到的魚：只給方向（分區名＋短標籤），不寫商品名。
 * 回傳去重後的分區與標籤（照固定順序）；免費、通吃這種跟方向無關的不列；
 * time＝這條魚出現的時段：白天的魚不列夜釣／夜晚發光，晚上的魚不列白天反光／晨昏（避免看起來矛盾）。
 */
export function directionOf(items: readonly ItemKey[], time: 'day' | 'night' | 'any' = 'any'): { secs: string[]; labels: BaitLabel[] } {
  const secs = BAIT_SECTIONS.filter(s => items.some(k => BAIT_DEF[k].sec === s.k)).map(s => s.n);
  const skip: BaitLabel[] = ['免費', '通吃'];
  if (time === 'day') skip.push('夜釣', '夜晚發光');
  if (time === 'night') skip.push('白天反光', '晨昏');
  const labels = BAIT_LABELS.filter(l => !skip.includes(l) && items.some(k => BAIT_DEF[k].labels.includes(l)));
  return { secs, labels };
}
