/**
 * 蚵仔圖鑑：抽品種、保底、大小與名蚵加給（純函式，方便測試）。
 * - 難度越硬，少見以上越容易出（OY_DIFF_MUL）；幸運再加成（傳說最多 ×1.3，同珍珠規則）。
 * - 保底：連續 OY_PITY_RARE 顆沒有稀有以上 → 下一顆必出稀有以上；
 *         連續 OY_PITY_LEGEND 顆沒有傳說 → 下一顆必出傳說。保底優先給還沒收集的。
 * - 條件 cond：day 白天、night 夜裡、tide 漲潮時才可能出現；不符合時權重 0。
 */
import { OY_KINDS, type OyKind } from './oyKinds';

export const OY_PITY_RARE = 800;
export const OY_PITY_LEGEND = 2500;
/** 難度（易／普／硬／超硬）對少見以上權重的倍率 */
export const OY_DIFF_MUL = [0.7, 1, 1.3, 1.6] as const;
/** 大小：小／中／大／特大 的機率 */
export const OY_SIZE_P = [0.2, 0.5, 0.25, 0.05] as const;
export const OY_SIZE_NAME = ['小', '中', '大', '特大'] as const;
/** 每種大小在該品種重量範圍裡的位置（0～1） */
const SIZE_BAND: readonly [number, number][] = [[0, 0.3], [0.3, 0.7], [0.7, 0.92], [0.92, 1]];

export type OyRollCtx = { diff: number; luck: number; night: boolean; tide: boolean };
export type OyPity = { r: number; l: number };
export type OyEco = { oySizeMul: readonly number[]; oyBonus: readonly number[]; oySpecialMul: number };

export const oyCondOk = (k: OyKind, c: OyRollCtx) =>
  !k.cond || (k.cond === 'day' ? !c.night : k.cond === 'night' ? c.night : c.tide);

export function oyWeight(k: OyKind, c: OyRollCtx): number {
  if (!oyCondOk(k, c)) return 0;
  if (k.tier === 0) return k.w;
  const d = OY_DIFF_MUL[Math.max(0, Math.min(3, c.diff | 0))];
  const lk = 1 + 0.15 * Math.max(0, c.luck || 0);
  return k.w * d * (k.tier === 3 ? Math.min(1.3, lk) : lk);
}

function pickW(list: OyKind[], c: OyRollCtx, rng: () => number): OyKind {
  const ws = list.map(k => oyWeight(k, c));
  const tot = ws.reduce((a, b) => a + b, 0);
  let r = rng() * tot;
  for (let i = 0; i < list.length; i++) { r -= ws[i]; if (r < 0 && ws[i] > 0) return list[i]; }
  for (let i = list.length - 1; i >= 0; i--) if (ws[i] > 0) return list[i];
  return list[0];
}

export type OyRoll = { kind: OyKind; pity: OyPity; forced: '' | 'rare' | 'legend' };

/** 抽一顆的品種，回傳新的保底計數 */
export function rollOyKind(c: OyRollCtx, pity: OyPity, have: (id: string) => boolean, rng: () => number = Math.random): OyRoll {
  let kind: OyKind; let forced: OyRoll['forced'] = '';
  const okList = (minTier: number) => {
    const all = OY_KINDS.filter(k => k.tier >= minTier && oyCondOk(k, c));
    const fresh = all.filter(k => !have(k.id));
    return fresh.length ? fresh : all;
  };
  if (pity.l + 1 >= OY_PITY_LEGEND) { kind = pickW(okList(3), c, rng); forced = 'legend'; }
  else if (pity.r + 1 >= OY_PITY_RARE) { kind = pickW(okList(2), c, rng); forced = 'rare'; }
  else kind = pickW(OY_KINDS as OyKind[], c, rng);
  return { kind, forced, pity: { r: kind.tier >= 2 ? 0 : pity.r + 1, l: kind.tier >= 3 ? 0 : pity.l + 1 } };
}

export function rollOySize(rng: () => number = Math.random): number {
  let r = rng();
  for (let i = 0; i < OY_SIZE_P.length; i++) { r -= OY_SIZE_P[i]; if (r < 0) return i; }
  return 1;
}

/** 這一顆的重量（克，0.1 克精度） */
export function oyGrams(k: OyKind, size: number, rng: () => number = Math.random): number {
  const [a, b] = SIZE_BAND[Math.max(0, Math.min(3, size | 0))];
  const t = a + (b - a) * rng();
  const g = k.g[0] + (k.g[1] - k.g[0]) * t;
  return Math.round(g * 10) / 10;
}
export const oyGramText = (g: number) => (g >= 1000 ? `${(g / 1000).toFixed(2)} 公斤` : g < 1 ? `${g.toFixed(1)} 克` : `${Math.round(g)} 克`);

/** 特級＝特大＋完整開殼（沒有殼屑） */
export const oySpecial = (size: number, intact: boolean) => size === 3 && intact;

/** 名蚵的賣價：蚵肉價 × 大小倍率 ＋ 名蚵加給（特級加給 × oySpecialMul） */
export function oyPay(meat: number, tier: number, size: number, special: boolean, eco: OyEco, noBonus = false): { pay: number; bonus: number } {
  const mul = eco.oySizeMul[Math.max(0, Math.min(3, size | 0))] ?? 1;
  const bonus = noBonus ? 0 : Math.round((eco.oyBonus[Math.max(0, Math.min(3, tier | 0))] ?? 0) * (special ? eco.oySpecialMul : 1));
  return { pay: Math.round(meat * mul) + bonus, bonus };
}
