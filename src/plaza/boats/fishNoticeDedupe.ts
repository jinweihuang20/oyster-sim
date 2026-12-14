/**
 * 大物釣獲提示去重（純邏輯）：同一尾傳說魚／巨物只讓玩家看到一則提示。
 * - 自己釣到的：自己的釣獲提示（「釣到巨物 ○○」＋公斤・約值・新魚種／最大紀錄）已經講了，全服公告 FishBig 是自己的就不跳。
 * - 湧現裡釣到巨物：伺服器同時廣播 FishBig 和 SurgeStock（「○○ 在「巨物出沒」釣到○○ 215.2 公斤！」），只留 FishBig。
 * - 同一則 FishBig 短時間內重送（重連等）：只跳一次。
 */

/** 全服大物公告是不是自己釣的（用連線 id 比；任一邊是空的就不當作自己） */
export function fishBigIsMine(connId: string, myConn: string): boolean {
  return !!connId && !!myConn && connId === myConn;
}

/** 湧現巨物公告是否已被 FishBig 涵蓋：巨物（tier 3）一定也會發 FishBig（伺服器 tier ≥ 2 就公告） */
export const surgeStockCoveredByFishBig = (tier: number) => Number(tier) === 3;

export const FISH_BIG_DUP_MS = 8000;
const recent = new Map<string, number>();

/** 同一則全服大物公告（同連線、同魚名、同公斤）在 FISH_BIG_DUP_MS 內再來＝重複，回 true */
export function fishBigSeenAgain(e: { connId: string; name: string; kg: number }, now: number): boolean {
  for (const [k, t] of recent) if (now - t > FISH_BIG_DUP_MS) recent.delete(k);
  const key = `${e.connId}|${e.name}|${Number(e.kg).toFixed(2)}`;
  const seen = recent.has(key);
  recent.set(key, now);
  return seen;
}
/** 測試用：清掉紀錄 */
export function resetFishBigSeen() { recent.clear(); }
