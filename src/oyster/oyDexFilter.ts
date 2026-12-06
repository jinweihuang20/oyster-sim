/**
 * 蚵仔圖鑑篩選（純資料，不碰 DOM；規則同魚類圖鑑篩選）。
 * - 稀有度可複選；全部／四種都選／一個都不選，都當成「全部」。
 * - 收集狀態單選：全部／已收集／未收集／缺特級。
 * - 篩選不改排序：維持普通 → 少見 → 稀有 → 傳說。
 * - 上次選的條件存在本機新鍵 oysterOyDexFilter1。
 */
export const OY_DEX_FILTER_LS_KEY = 'oysterOyDexFilter1';
export type OyDexStatus = 'all' | 'got' | 'missing' | 'nospecial';
export const OY_DEX_STATUS = ['all', 'got', 'missing', 'nospecial'] as const;
export const OY_DEX_STATUS_LABEL: Record<OyDexStatus, string> = { all: '全部', got: '已收集', missing: '未收集', nospecial: '缺特級' };
export const OY_DEX_FILTER_EMPTY = '這個條件沒有蚵仔';
export type OyDexFilter = { tiers: number[]; status: OyDexStatus };
export const OY_DEX_FILTER_DEFAULT: OyDexFilter = { tiers: [], status: 'all' };

const isTier = (t: number): t is 0 | 1 | 2 | 3 => t === 0 || t === 1 || t === 2 || t === 3;
const isStatus = (s: unknown): s is OyDexStatus => typeof s === 'string' && (OY_DEX_STATUS as readonly string[]).includes(s);

export function normalizeOyDexFilter(raw: unknown): OyDexFilter {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const src = Array.isArray(o.tiers) ? o.tiers : [];
  const tiers = [...new Set(src.map(Number).filter(isTier))].sort((a, b) => a - b);
  return { tiers: tiers.length === 0 || tiers.length === 4 ? [] : tiers, status: isStatus(o.status) ? o.status : 'all' };
}
export function parseOyDexFilter(raw: string | null | undefined): OyDexFilter {
  if (!raw) return { ...OY_DEX_FILTER_DEFAULT };
  try { return normalizeOyDexFilter(JSON.parse(raw)); } catch { return { ...OY_DEX_FILTER_DEFAULT }; }
}
export function toggleOyDexTier(filter: OyDexFilter, tier: number | 'all'): OyDexFilter {
  const cur = normalizeOyDexFilter(filter);
  if (tier === 'all') return { tiers: [], status: cur.status };
  if (!isTier(tier)) return cur;
  if (cur.tiers.length === 0) return { tiers: [tier], status: cur.status };
  const set = new Set(cur.tiers);
  if (set.has(tier)) set.delete(tier); else set.add(tier);
  return normalizeOyDexFilter({ tiers: [...set], status: cur.status });
}
export function setOyDexStatus(filter: OyDexFilter, status: string): OyDexFilter {
  const cur = normalizeOyDexFilter(filter);
  return { tiers: cur.tiers, status: isStatus(status) ? status : 'all' };
}
export type OyDexFilterStore = { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void };
const ls = (): OyDexFilterStore | null => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };
export function loadOyDexFilter(store: OyDexFilterStore | null = ls()): OyDexFilter {
  try { return parseOyDexFilter(store?.getItem(OY_DEX_FILTER_LS_KEY) ?? null); } catch { return { ...OY_DEX_FILTER_DEFAULT }; }
}
export function saveOyDexFilter(filter: OyDexFilter, store: OyDexFilterStore | null = ls()): OyDexFilter {
  const next = normalizeOyDexFilter(filter);
  try { store?.setItem(OY_DEX_FILTER_LS_KEY, JSON.stringify(next)); } catch { /* */ }
  return next;
}
/** got：收集過的 id；special：有特級的 id。輸入已排序，輸出維持順序 */
export function filterOyDex<T extends { id: string; tier: number }>(ordered: readonly T[], got: ReadonlySet<string>, special: ReadonlySet<string>, filter: OyDexFilter): T[] {
  const f = normalizeOyDexFilter(filter);
  return ordered.filter(s => {
    if (f.tiers.length && !f.tiers.includes(s.tier)) return false;
    if (f.status === 'got' && !got.has(s.id)) return false;
    if (f.status === 'missing' && got.has(s.id)) return false;
    if (f.status === 'nospecial' && special.has(s.id)) return false;
    return true;
  });
}
