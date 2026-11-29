import { describe, it, expect } from 'vitest';
import { AdaptiveDpr, ADAPTIVE_DPR as A } from './adaptiveDpr';

/** 以固定間隔餵 ms 毫秒，回傳過程中檔位變化次數 */
function feed(c: AdaptiveDpr, t0: number, dur: number, dt: number, eligible = true) {
  let t = t0, changes = 0;
  while (t < t0 + dur) { t += dt; if (c.sample(t, eligible)) changes++; }
  return { t, changes };
}

describe('手機自適應 DPR', () => {
  it('預設 1.25；順暢 60fps 不降', () => {
    const c = new AdaptiveDpr();
    expect(c.level).toBe(A.HI);
    feed(c, 0, 60000, 16.7);
    expect(c.level).toBe(A.HI);
  });

  it('持續 40fps 約 2.5–5 秒內降到 1.0，不會更早', () => {
    const c = new AdaptiveDpr();
    let r = feed(c, 0, 2000, 25);
    expect(c.level).toBe(A.HI);
    r = feed(c, r.t, 3100, 25);
    expect(c.level).toBe(A.LO);
    expect(r.changes).toBe(1);
  });

  it('門檻中間（50fps）維持現狀：高檔不降、低檔不升', () => {
    const c = new AdaptiveDpr();
    feed(c, 0, 30000, 20);
    expect(c.level).toBe(A.HI);
    const d = new AdaptiveDpr();
    const r = feed(d, 0, 5000, 30);
    expect(d.level).toBe(A.LO);
    feed(d, r.t, 60000, 20);
    expect(d.level).toBe(A.LO);
  });

  it('降級後要順暢滿 10 秒才升回', () => {
    const c = new AdaptiveDpr();
    let r = feed(c, 0, 5000, 30);
    expect(c.level).toBe(A.LO);
    r = feed(c, r.t, 9000, 16.7);
    expect(c.level).toBe(A.LO);
    r = feed(c, r.t, 12000, 16.7);
    expect(c.level).toBe(A.HI);
  });

  it('尖峰（著色器編譯／載入）不計：60fps 中夾 400 ms 卡頓不降級', () => {
    const c = new AdaptiveDpr();
    let t = 0;
    for (let i = 0; i < 20; i++) {
      const r = feed(c, t, 1000, 16.7); t = r.t + 400; c.sample(t, true);
    }
    expect(c.level).toBe(A.HI);
  });

  it('選單 15fps／靜止 30fps 標成不計：不會因為間隔長而降級', () => {
    const c = new AdaptiveDpr();
    feed(c, 0, 30000, 66.7, false);
    feed(c, 30000, 30000, 33.3, false);
    expect(c.level).toBe(A.HI);
    // 從 30fps 切回 60fps：第一個間隔不計
    c.sample(60000, true); c.sample(60033, true);
    const r = feed(c, 60033, 10000, 16.7);
    expect(c.level).toBe(A.HI);
    expect(r.changes).toBe(0);
  });

  it('來回切：升回後 30 秒內又降，升級觀察窗加倍（上限 60 秒）', () => {
    const c = new AdaptiveDpr();
    let t = 0;
    for (let k = 0; k < 6; k++) {
      t = feed(c, t, 5000, 30).t;             // 降
      expect(c.level).toBe(A.LO);
      t = feed(c, t, c.restoreWindow + 3000, 16.7).t; // 升
      expect(c.level).toBe(A.HI);
    }
    t = feed(c, t, 5000, 30).t;
    expect(c.restoreWindow).toBe(A.MAX_RESTORE);
    // 低檔要順暢滿 60 秒才升
    t = feed(c, t, 30000, 16.7).t;
    expect(c.level).toBe(A.LO);
    t = feed(c, t, 35000, 16.7).t;
    expect(c.level).toBe(A.HI);
    // 穩定高檔超過 30 秒：觀察窗還原
    feed(c, t, 40000, 16.7);
    expect(c.restoreWindow).toBe(A.RESTORE_WINDOW);
  });

  it('一分鐘內 40/60fps 交替（每 2 秒換）切換次數有限', () => {
    const c = new AdaptiveDpr();
    let t = 0, changes = 0;
    for (let i = 0; i < 60; i++) { const r = feed(c, t, 2000, i % 2 ? 16.7 : 25); t = r.t; changes += r.changes; }
    expect(changes).toBeLessThanOrEqual(2);
  });
});
