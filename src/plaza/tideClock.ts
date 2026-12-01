/**
 * 漂流潮時鐘（跟伺服器 PlazaWorld.Drift.cs 同一份）：
 * InTide(now) = now % DriftTideEveryMs < DriftTideDurMs，每小時整點後 20 分鐘（台北整點＝UTC 整點，+8 是整數小時）。
 * 釣魚時天氣小字下面顯示「漂流潮」或「下次漂流潮 N 分」。
 */
export const TIDE_EVERY_MS = 3_600_000;
export const TIDE_DUR_MS = 1_200_000;

const mod = (a: number, b: number) => ((a % b) + b) % b;
export const inDriftTide = (now: number) => mod(now, TIDE_EVERY_MS) < TIDE_DUR_MS;
/** 下次漂流潮開始的時間（ms） */
export const nextDriftTideAt = (now: number) => now - mod(now, TIDE_EVERY_MS) + TIDE_EVERY_MS;

/** 天氣小字的漂流潮那一行：潮中「漂流潮」；否則「下次漂流潮 N 分」（無條件進位，最少 1 分） */
export function tideHudText(now: number): { txt: string; on: boolean } {
  if (inDriftTide(now)) return { txt: '漂流潮', on: true };
  const min = Math.max(1, Math.ceil((nextDriftTideAt(now) - now) / 60_000));
  return { txt: `下次漂流潮 ${min} 分`, on: false };
}
