/**
 * 週榜頒獎台（伺服器 /s/me 的 podium）：每週一結算上週日榜／週榜（收入、剝蚵、珍珠、死鬥）前三名，伺服器永久記錄。
 * n＝上過前三的週數、wins＝拿過第一的週數、best＝最好名次（0＝沒有）。
 * 「上週X冠軍」只掛一週；這裡的成就與稱號是永久的。稱號配戴時伺服器會再驗一次（Social.PodiumTitleNeed）。
 */
export type Podium = { n: number; wins: number; best: number };
export const NO_PODIUM: Podium = { n: 0, wins: 0, best: 0 };

const int = (v: unknown, max: number) => { const x = Math.floor(Number(v)); return Number.isFinite(x) ? Math.max(0, Math.min(max, x)) : 0; };
/** 伺服器格式 → Podium；壞資料回 null（舊伺服器沒有 podium 也回 null，不要蓋掉存檔裡的） */
export function normPodium(x: unknown): Podium | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (!('n' in o) && !('wins' in o)) return null;
  const n = int(o.n, 10_000), wins = Math.min(n, int(o.wins, 10_000));
  return { n, wins, best: int(o.best, 3) };
}
/** 存檔只會變多（伺服器暫時查不到時不倒退） */
export function mergePodium(old: Podium | null | undefined, cur: Podium): Podium {
  const o = old ?? NO_PODIUM;
  const bs = [o.best, cur.best].filter(b => b > 0);
  return { n: Math.max(o.n, cur.n), wins: Math.max(o.wins, cur.wins), best: bs.length ? Math.min(...bs) : 0 };
}

/** 成就（同伺服器 PodiumTitleNeed 的門檻） */
export const PODIUM_ACHS = [
  { id: 'podium', n: '站上頒獎台', d: '每週一結算時，擠進上週日榜／週榜（收入、剝蚵、珍珠、死鬥）任一榜前三名', t: [1, 5, 20], key: 'n' as const, unit: '週' },
  { id: 'wchamp', n: '週榜冠軍', d: '每週一結算時，拿下上週日榜／週榜任一榜第一名', t: [1, 3, 10], key: 'wins' as const, unit: '週' },
];
/** 稱號（名稱要和伺服器 Social.AchTitles／PodiumTitleNeed 一致） */
export const PODIUM_TITLES = [
  { n: '站上頒獎台', d: '週榜前三名 1 週（「站上頒獎台」銅牌）', ok: (p: Podium) => p.n >= 1 },
  { n: '週榜冠軍', d: '週榜第一名 1 週（「週榜冠軍」銅牌）', ok: (p: Podium) => p.wins >= 1 },
  { n: '週榜霸主', d: '週榜第一名 10 週（「週榜冠軍」金牌）', ok: (p: Podium) => p.wins >= 10 },
];
