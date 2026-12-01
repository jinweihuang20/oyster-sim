/**
 * 視角靈敏度（純邏輯）：桌機 pointer lock 與觸控拖曳共用設定值，
 * 係數不同；單次異常大的滑鼠位移會丟掉，避免鏡頭暴跳。
 */
export const LOOK_SENS = {
  /** 觸控拖曳（px → 弧度）——不要改，手機手感維持原樣 */
  touchK: 0.006,
  /** 滑鼠 pointer lock（movementX → 弧度） */
  mouseK: 0.0022,
  /** 設定下限：高 DPI／高回報率滑鼠要把靈敏度再往下调才夠 */
  min: 0.05,
  max: 3,
  def: 1,
  /**
   * 單次 movement 任一分量超過就當異常跳動丟掉。
   * 正常快速甩鼠（含較高 DPI）單事件很少超過這個；螢幕寬度級的 jump 會超過。
   */
  spikePx: 1600,
  /** 剛進入 pointer lock 後忽略位移的毫秒數（避免鎖定瞬間從游標位置暴跳） */
  lockGraceMs: 80,
} as const;

export function clampLookSens(s: number): number {
  if (!Number.isFinite(s)) return LOOK_SENS.def;
  return Math.min(LOOK_SENS.max, Math.max(LOOK_SENS.min, s));
}

/** 設定面板顯示，例如 1.00× */
export function formatLookSens(s: number): string {
  return `${clampLookSens(s).toFixed(2)}×`;
}

/**
 * 視角增量（弧度）＝ −deltaPx × k × 靈敏度 × 反轉。
 * invert＝true 時方向相反（設定裡的左右／上下反轉）。
 */
export function lookDelta(deltaPx: number, sens: number, invert: boolean, k: number): number {
  if (!deltaPx || !k || !Number.isFinite(deltaPx) || !Number.isFinite(k)) return 0;
  return -deltaPx * k * clampLookSens(sens) * (invert ? -1 : 1);
}

/** 把一次滑鼠 movement 的異常跳動丟掉；正常位移原樣回傳。 */
export function filterMouseDelta(dx: number, dy: number, spike = LOOK_SENS.spikePx): { x: number; y: number } {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { x: 0, y: 0 };
  if (Math.abs(dx) > spike || Math.abs(dy) > spike) return { x: 0, y: 0 };
  return { x: dx, y: dy };
}

/** 剛鎖上滑鼠時是否該忽略這段位移 */
export function lookLockIgnores(now: number, lockAt: number, grace = LOOK_SENS.lockGraceMs): boolean {
  if (!Number.isFinite(now) || !Number.isFinite(lockAt) || lockAt <= 0) return false;
  return now - lockAt < grace;
}
