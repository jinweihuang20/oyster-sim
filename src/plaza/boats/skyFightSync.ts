/**
 * 搶巨物拉扯的對帳：
 * 本機每幀用 stepFight 預測張力／進度；伺服器約每 200 毫秒廣播一次，但廣播裡的數值是「過去」的
 * （玩家操作晚一個單程才到伺服器，廣播又晚一個單程才到本機，合計約一個來回延遲 RTT）。
 * 舊做法直接把本機往這個舊值拉近 35%，按住收線時每次都把張力條往回拉一下，看起來一直抖。
 * 新做法：
 * 1. 記下最近的本機操作與魚衝方向（含換方向後的寬限）。
 * 2. 收到廣播時，把伺服器的張力／進度用這段紀錄往前推算「延遲時間」那麼久，得到伺服器「現在」應該的值。
 * 3. 跟本機比：差很小就不動（死區）；差一些就排進修正量，接下來約 200 毫秒內每幀平滑補上；差很多（斷線、卡住）才直接跳過去。
 */
import { stepFight, newFight, type Fight } from './fishLogic';

export const SKY_SYNC = {
  /** 還沒量到來回時間時的預設（毫秒） */
  rttDefault: 100,
  rttMin: 20, rttMax: 500,
  /** 往前推算的時間上限（毫秒） */
  lagMax: 700,
  /** 操作紀錄保留時間（毫秒） */
  histMs: 3000,
  /** 死區：差距小於此不動 */
  deadTen: 0.02, deadProg: 0.02,
  /** 差距大於此直接用推算值（真的不同步） */
  snapTen: 0.35, snapProg: 0.25,
  /** 平滑修正：大約這麼久補完（毫秒） */
  smoothMs: 200,
  /** 方向時間補償（單程）範圍 */
  oneWayMin: 30, oneWayMax: 250,
} as const;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** 來回時間（毫秒）：沒量到用預設，限制在 20～500 */
export function skyRttMs(rtt: number | null | undefined): number {
  if (rtt == null || !Number.isFinite(rtt) || rtt <= 0) return SKY_SYNC.rttDefault;
  return clamp(rtt, SKY_SYNC.rttMin, SKY_SYNC.rttMax);
}
/** 單程延遲（毫秒）＝來回的一半，限制在 30～250：魚衝方向換的時間往前抓這麼多 */
export function skyOneWayMs(rtt: number | null | undefined): number {
  return clamp(skyRttMs(rtt) / 2, SKY_SYNC.oneWayMin, SKY_SYNC.oneWayMax);
}

/**
 * 一筆本機紀錄：t＝時間（毫秒）；reel＝按住收線；dir＝搖桿左右；
 * run＝這一步實際用的魚衝方向（換方向後寬限中＝0）；offT＝這一步開始前已連續沒有收線幾秒；fightT＝拉扯開始後幾秒。
 */
export type SkyHistSample = { t: number; reel: boolean; dir: number; run: number; offT: number; fightT: number };

/** 加一筆紀錄並丟掉太舊的（保留 histMs，且至少留一筆在範圍之前，往前推算時才知道那段時間的操作） */
export function skyHistPush(hist: SkyHistSample[], s: SkyHistSample): void {
  hist.push(s);
  const cut = s.t - SKY_SYNC.histMs;
  let i = 0;
  while (i + 1 < hist.length && hist[i + 1].t < cut) i++;
  if (i > 0) hist.splice(0, i);
}

/** 時間 t 當下有效的那一筆（最後一筆 t' <= t）；都比 t 晚就用第一筆 */
function sampleAt(hist: readonly SkyHistSample[], t: number): SkyHistSample | null {
  if (!hist.length) return null;
  let best = hist[0];
  for (const s of hist) { if (s.t <= t) best = s; else break; }
  return best;
}

/**
 * 把伺服器廣播的張力／進度往前推算 lagMs 毫秒到「現在」（now）。
 * 從 now − lagMs 開始，照本機紀錄的操作與魚衝方向，用同一個 stepFight 一步一步算到 now。
 * 起點的 offT／fightT 用當時那一筆紀錄的值（連續沒拉的秒數只影響進度，不影響張力）。
 */
export function skyForwardSim(srv: { prog: number; ten: number }, hist: readonly SkyHistSample[], now: number, lagMs: number, power: number, fightMs: number): { prog: number; ten: number } {
  const lag = clamp(lagMs, 0, SKY_SYNC.lagMax);
  if (!(lag > 0) || !hist.length) return { prog: srv.prog, ten: srv.ten };
  const t0 = now - lag;
  const first = sampleAt(hist, t0)!;
  const f: Fight = newFight(power, fightMs, true);
  f.prog = srv.prog; f.ten = srv.ten; f.runT = 1e9;
  f.offT = first.offT; f.t = first.fightT;
  // 時間點：t0、之後每一筆紀錄的時間、now
  const pts: number[] = [t0];
  for (const s of hist) if (s.t > t0 && s.t < now) pts.push(s.t);
  pts.push(now);
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const s = sampleAt(hist, a)!;
    let left = (b - a) / 1000;
    while (left > 1e-6) {
      const dt = Math.min(left, 1 / 60);
      f.run = s.run; f.runT = 1e9;
      stepFight(f, s.reel, s.dir, dt, () => 0.5);
      left -= dt;
    }
  }
  return { prog: f.prog, ten: f.ten };
}

export type SkyCorrKind = 'none' | 'dead' | 'smooth' | 'snap';
export type SkyCorr = { ten: number; prog: number };

/**
 * 對帳一次：est＝推算到現在的伺服器值，local＝本機現在的值，corr＝還沒補完的平滑修正量（會被改寫）。
 * 回傳 kind 與要立刻加到本機的量（snap 時＝差距，其他＝0）。
 */
export function skyReconcileSmooth(local: { prog: number; ten: number }, est: { prog: number; ten: number }, corr: SkyCorr): { kind: SkyCorrKind; ten: number; prog: number } {
  const eT = est.ten - local.ten, eP = est.prog - local.prog;
  if (Math.abs(eT) > SKY_SYNC.snapTen || Math.abs(eP) > SKY_SYNC.snapProg) {
    corr.ten = 0; corr.prog = 0;
    return { kind: 'snap', ten: eT, prog: eP };
  }
  const dT = Math.abs(eT) < SKY_SYNC.deadTen, dP = Math.abs(eP) < SKY_SYNC.deadProg;
  if (dT && dP) return { kind: 'dead', ten: 0, prog: 0 };
  // 死區內的那一項不改原本排著的修正
  if (!dT) corr.ten = eT;
  if (!dP) corr.prog = eP;
  return { kind: 'smooth', ten: 0, prog: 0 };
}

/** 每幀補一部分平滑修正：回傳這一幀要加到本機的量（約 smoothMs 內補完 95%） */
export function skyCorrStep(corr: SkyCorr, dt: number): { ten: number; prog: number } {
  if (corr.ten === 0 && corr.prog === 0) return { ten: 0, prog: 0 };
  const tau = SKY_SYNC.smoothMs / 3000; // 3 個時間常數 ≈ smoothMs
  const k = 1 - Math.exp(-Math.max(0, dt) / tau);
  const ten = corr.ten * k, prog = corr.prog * k;
  corr.ten -= ten; corr.prog -= prog;
  if (Math.abs(corr.ten) < 1e-4) corr.ten = 0;
  if (Math.abs(corr.prog) < 1e-4) corr.prog = 0;
  return { ten, prog };
}
