/**
 * 釣魚成就（伺服器 /s/me 的 fish：拿到的紀錄 id 清單）。伺服器在廣場拉上魚、賣魚時判定並永久記錄（Social.FishAch.cs），
 * 被超越、之後新增魚種都不會收回。稱號配戴時伺服器會再驗一次（Social.FishTitleNeed）。
 */
export const FISH_ACH_IDS = ['hall', 'big1', 'weight1', 'rev1', 'dex0', 'dex1', 'dex2', 'dex3', 'kg300', 'whale800'] as const;
export type FishAchId = typeof FISH_ACH_IDS[number];

/** 伺服器格式 → 認得的 id；舊伺服器沒有 fish、或格式不對回 null（不要蓋掉存檔） */
export function normFishAch(x: unknown): FishAchId[] | null {
  if (!Array.isArray(x)) return null;
  return FISH_ACH_IDS.filter(id => x.includes(id));
}
/** 存檔只會變多 */
export function mergeFishAch(old: readonly string[] | null | undefined, cur: readonly FishAchId[]): FishAchId[] {
  const o = old ?? [];
  return FISH_ACH_IDS.filter(id => o.includes(id) || cur.includes(id));
}

const BOARDS = '大物榜、累積總重、總賣魚收入';
/** 一個紀錄＝一個成就（單階）＋一個同名稱號；名稱要和伺服器 Social.AchTitles／FishTitleNeed 一致 */
export const FISH_ACHS: { id: FishAchId; n: string; d: string }[] = [
  { id: 'hall', n: '釣魚名人堂', d: `擠進釣魚歷史榜（${BOARDS}）任一榜前三名` },
  { id: 'big1', n: '巨物之王', d: '拿下釣魚大物榜（單尾最重）第一名' },
  { id: 'weight1', n: '漁獲最多的人', d: '拿下釣魚累積總重榜第一名' },
  { id: 'rev1', n: '魚市大亨', d: '拿下釣魚總賣魚收入榜第一名' },
  { id: 'dex0', n: '近海常客', d: '在廣場釣過全部普通魚種' },
  { id: 'dex1', n: '稀有魚獵人', d: '在廣場釣過全部稀有魚種' },
  { id: 'dex2', n: '傳說釣手', d: '在廣場釣過全部傳說魚種' },
  { id: 'dex3', n: '巨物獵人', d: '在廣場釣過全部巨物魚種' },
  { id: 'kg300', n: '千斤釣手', d: '在廣場釣到一尾 300 公斤以上的巨物' },
  { id: 'whale800', n: '海上傳奇', d: '在廣場釣到一尾 800 公斤以上的鯨鯊' },
];
export const FISH_TITLES = FISH_ACHS.map(a => ({ n: a.n, d: `「${a.n}」成就（拿到就永久保留）`, ok: (got: readonly string[]) => got.includes(a.id) }));
