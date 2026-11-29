/**
 * CR-46 手機自適應解析度（DPR）：預設 1.25，持續卡頓降到 1.0，長時間順暢再升回 1.25。
 *
 * 只吃「60fps 目標下真的畫出來的幀」的間隔：選單 15fps／手機靜止 30fps／暫停／外海／
 * 背景分頁等狀態由呼叫端標成 ineligible，並清掉上一幀時間，回來後第一個間隔不計。
 * 單一間隔超過 SPIKE_MS（著色器編譯、區域載入、GC）整個略過，不讓偶發卡頓觸發降級。
 *
 * 遲滯：降級要連續 DROP_WINDOW 平均 > DROP_AVG；升級要連續 restoreWindow 每 1 秒平均都 < RESTORE_AVG，
 * 兩個門檻中間（約 45–56fps）維持現狀。升回後 FLAP_MS 內又降，升級觀察窗加倍（最長 MAX_RESTORE）；
 * 穩定待在高檔超過 FLAP_MS 才把觀察窗還原，避免來回切（setPixelRatio 會重配畫布，很貴）。
 */
export const ADAPTIVE_DPR = {
  HI: 1.25,
  LO: 1.0,
  /** 降級：平均幀間隔 > 22.2 ms（< 45fps） */
  DROP_AVG: 1000 / 45,
  /** 降級觀察窗 2.5 s */
  DROP_WINDOW: 2500,
  /** 升級：平均幀間隔 < 17.9 ms（> 56fps） */
  RESTORE_AVG: 1000 / 56,
  /** 升級觀察窗 10 s（被判定來回切時加倍，最長 60 s） */
  RESTORE_WINDOW: 10000,
  MAX_RESTORE: 60000,
  /** 低檔每 1 s 檢查一段，任何一段平均不夠順就重新起算 */
  RESTORE_BLOCK: 1000,
  /** 升回後 30 s 內又降級＝來回切 */
  FLAP_MS: 30000,
  /** 單幀間隔超過 100 ms 視為尖峰（載入／編譯／切頁），不計入 */
  SPIKE_MS: 100,
} as const;

export class AdaptiveDpr {
  level: number = ADAPTIVE_DPR.HI;
  restoreWindow: number = ADAPTIVE_DPR.RESTORE_WINDOW;
  private prev = -1;
  private winStart = -1;
  private sum = 0;
  private n = 0;
  private goodSince = -1;
  private lastRestoreAt = -Infinity;
  private lastChangeAt = -Infinity;

  /** 清掉量測（切狀態、回前景、eco 切換）；目前檔位保留 */
  reset() { this.prev = -1; this.winStart = -1; this.sum = 0; this.n = 0; this.goodSince = -1; }

  /**
   * 每畫一幀呼叫一次。eligible=false 時只清空量測。
   * @returns 檔位有變（呼叫端要套 setPixelRatio）
   */
  sample(now: number, eligible: boolean): boolean {
    if (!eligible) { this.reset(); return false; }
    const prev = this.prev;
    this.prev = now;
    if (prev < 0) return false;
    const dt = now - prev;
    if (dt <= 0 || dt > ADAPTIVE_DPR.SPIKE_MS) return false;
    if (this.winStart < 0) this.winStart = prev;
    if (this.goodSince < 0) this.goodSince = prev;
    this.sum += dt; this.n++;
    const span = now - this.winStart;
    const hi = this.level === ADAPTIVE_DPR.HI;
    // 低檔：每 1 秒一段，任何一段不夠順就從頭重算「連續順暢」時間
    const need = hi ? ADAPTIVE_DPR.DROP_WINDOW : ADAPTIVE_DPR.RESTORE_BLOCK;
    if (span < need) return false;
    const avg = this.sum / this.n;
    this.winStart = now; this.sum = 0; this.n = 0;
    if (!hi) {
      if (avg >= ADAPTIVE_DPR.RESTORE_AVG) { this.goodSince = now; return false; }
      if (now - this.goodSince < this.restoreWindow) return false;
    }
    // 高檔撐過一整個 FLAP_MS：觀察窗還原
    if (hi && now - this.lastRestoreAt > ADAPTIVE_DPR.FLAP_MS) this.restoreWindow = ADAPTIVE_DPR.RESTORE_WINDOW;
    if (hi && avg > ADAPTIVE_DPR.DROP_AVG) {
      if (now - this.lastRestoreAt < ADAPTIVE_DPR.FLAP_MS) this.restoreWindow = Math.min(this.restoreWindow * 2, ADAPTIVE_DPR.MAX_RESTORE);
      this.level = ADAPTIVE_DPR.LO; this.lastChangeAt = now; this.goodSince = now;
      return true;
    }
    if (!hi && avg < ADAPTIVE_DPR.RESTORE_AVG) {
      this.level = ADAPTIVE_DPR.HI; this.lastChangeAt = now; this.lastRestoreAt = now;
      return true;
    }
    return false;
  }

  get changedAt() { return this.lastChangeAt; }
}
