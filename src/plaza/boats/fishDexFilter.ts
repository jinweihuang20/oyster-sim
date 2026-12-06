/**
 * 魚類圖鑑篩選（純資料，不碰 DOM）。
 * - 稀有度可複選；全部／四種都選／一個都不選，都當成「全部」。
 * - 收集狀態單選：全部／已釣到／未釣到／缺金色（缺金色＝還沒釣到金色，不管一般有沒有釣過）。
 * - 篩選不改排序：維持普通 → 稀有 → 傳說 → 巨物，同一級照原本順序。
 * - 上次選的條件存在本機新鍵 oysterFishDexFilter1。
 */
import { FISH_TIER } from './fishModel';

/** 存檔鍵（新鍵，不動圖鑑／金色存檔） */
export const FISH_DEX_FILTER_LS_KEY = 'oysterFishDexFilter1';

export const FISH_DEX_TIER_LABELS = FISH_TIER;
export type FishDexStatus = 'all' | 'caught' | 'uncaught' | 'nogold';
export const FISH_DEX_STATUS = ['all', 'caught', 'uncaught', 'nogold'] as const;
export const FISH_DEX_STATUS_LABEL: Record<FishDexStatus, string> = {
  all: '全部',
  caught: '已釣到',
  uncaught: '未釣到',
  nogold: '缺金色',
};
export const FISH_DEX_FILTER_EMPTY = '這個條件沒有魚';

export type FishDexFilter = {
  /** 選中的稀有度（0～3）；空陣列＝全部 */
  tiers: number[];
  status: FishDexStatus;
};
export const FISH_DEX_FILTER_DEFAULT: FishDexFilter = { tiers: [], status: 'all' };

const TIERS = [0, 1, 2, 3];
const isTier = (t: number): t is 0 | 1 | 2 | 3 => t === 0 || t === 1 || t === 2 || t === 3;
const isStatus = (s: unknown): s is FishDexStatus => typeof s === 'string' && (FISH_DEX_STATUS as readonly string[]).includes(s);

/** 整理條件：不認得的丟掉；四種都選或一個都沒選 → 當成全部（空陣列） */
export function normalizeFishDexFilter(raw: unknown): FishDexFilter {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const src = Array.isArray(o.tiers) ? o.tiers : [];
  const tiers = [...new Set(src.map(Number).filter(isTier))].sort((a, b) => a - b);
  return {
    tiers: tiers.length === 0 || tiers.length === TIERS.length ? [] : tiers,
    status: isStatus(o.status) ? o.status : 'all',
  };
}

/** 把存檔字串解成篩選條件；壞掉、空的＝預設（全部） */
export function parseFishDexFilter(raw: string | null | undefined): FishDexFilter {
  if (!raw) return { ...FISH_DEX_FILTER_DEFAULT };
  try { return normalizeFishDexFilter(JSON.parse(raw)); }
  catch { return { ...FISH_DEX_FILTER_DEFAULT }; }
}

/** 切換稀有度：點「全部」清掉其他；從「全部」點一種就只留那種；四種都選或最後一種取消 → 回到全部 */
export function toggleFishDexTier(filter: FishDexFilter, tier: number | 'all'): FishDexFilter {
  const cur = normalizeFishDexFilter(filter);
  if (tier === 'all') return { tiers: [], status: cur.status };
  if (!isTier(tier)) return cur;
  if (cur.tiers.length === 0) return { tiers: [tier], status: cur.status };
  const set = new Set(cur.tiers);
  if (set.has(tier)) set.delete(tier); else set.add(tier);
  return normalizeFishDexFilter({ tiers: [...set], status: cur.status });
}

/** 切換收集狀態（單選；不認得的當成全部） */
export function setFishDexStatus(filter: FishDexFilter, status: FishDexStatus | string): FishDexFilter {
  const cur = normalizeFishDexFilter(filter);
  return { tiers: cur.tiers, status: isStatus(status) ? status : 'all' };
}

export type FishDexFilterStore = Pick<Storage, 'getItem' | 'setItem'>;
const ls = (): FishDexFilterStore | null => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };

/** 讀上次選的篩選；沒有或壞掉＝全部 */
export function loadFishDexFilter(store: FishDexFilterStore | null = ls()): FishDexFilter {
  try { return parseFishDexFilter(store?.getItem(FISH_DEX_FILTER_LS_KEY) ?? null); }
  catch { return { ...FISH_DEX_FILTER_DEFAULT }; }
}
/** 記住這次選的篩選（先整理再存） */
export function saveFishDexFilter(filter: FishDexFilter, store: FishDexFilterStore | null = ls()): FishDexFilter {
  const next = normalizeFishDexFilter(filter);
  try { store?.setItem(FISH_DEX_FILTER_LS_KEY, JSON.stringify(next)); } catch { /* 滿了就算了 */ }
  return next;
}

type HasIdTier = { id: string; tier: number };

/**
 * 依條件篩選；輸入要已經排好（普通 → 稀有 → 傳說 → 巨物），輸出維持同一順序。
 * caught／gold 有這個 id 就當成釣過／釣過金色。
 */
export function filterFishDex<T extends HasIdTier>(
  ordered: readonly T[],
  caught: ReadonlyMap<string, unknown> | ReadonlySet<string>,
  gold: ReadonlyMap<string, unknown> | ReadonlySet<string>,
  filter: FishDexFilter,
): T[] {
  const f = normalizeFishDexFilter(filter);
  const has = (m: ReadonlyMap<string, unknown> | ReadonlySet<string>, id: string) => m.has(id);
  return ordered.filter(s => {
    if (f.tiers.length && !f.tiers.includes(s.tier)) return false;
    if (f.status === 'caught' && !has(caught, s.id)) return false;
    if (f.status === 'uncaught' && has(caught, s.id)) return false;
    if (f.status === 'nogold' && has(gold, s.id)) return false;
    return true;
  });
}
