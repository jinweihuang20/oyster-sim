import { describe, it, expect, vi } from 'vitest';
import { createWeatherFeed, nextFetchDelay, readWxCache, WX_CACHE_KEY, WX_EVERY_MS, WX_RETRY_MS, WX_STALE_MS, WX_TIMEOUT_MS, type WeatherFeedDeps } from './weatherFeed';
import type { WeatherObs } from './weather';

const BODY = { current: { time: 't', interval: 900, temperature_2m: 26, is_day: 1, precipitation: 0, weather_code: 3, cloud_cover: 90, wind_speed_10m: 4, wind_direction_10m: 45, wind_gusts_10m: 6 } };

/** 假時鐘＋假計時器＋假 storage，完全不連網 */
function harness(fetchImpl: (url: string, s: AbortSignal) => Promise<unknown>) {
  let now = 1_000_000_000;
  let id = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const store = new Map<string, string>();
  let vis = true;
  const visFns = new Set<() => void>();
  const deps: WeatherFeedDeps = {
    fetchJson: vi.fn(fetchImpl),
    now: () => now,
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } },
    setTimer: (fn, ms) => { timers.set(++id, { at: now + ms, fn }); return id; },
    clearTimer: (h) => { timers.delete(h as number); },
    visible: () => vis,
    onVisibility: (fn) => { visFns.add(fn); return () => visFns.delete(fn); },
  };
  const flush = () => new Promise<void>((r) => setTimeout(r, 0));
  async function advance(ms: number) {
    const end = now + ms;
    for (;;) {
      let next: [number, { at: number; fn: () => void }] | null = null;
      for (const e of timers) if (e[1].at <= end && (!next || e[1].at < next[1].at)) next = e;
      if (!next) break;
      now = next[1].at;
      timers.delete(next[0]);
      next[1].fn();
      await flush(); await flush();
    }
    now = end;
  }
  return {
    deps, store, timers, advance, flush,
    setVisible: (v: boolean) => { vis = v; for (const f of visFns) f(); },
    get now() { return now; },
  };
}

describe('東石天氣來源（純客戶端）', () => {
  it('開始就抓一次，之後每 5 分鐘抓一次', async () => {
    const h = harness(async () => BODY);
    const got: (WeatherObs | null)[] = [];
    const f = createWeatherFeed(h.deps, (o) => got.push(o));
    f.start();
    await h.advance(0);
    expect(h.deps.fetchJson).toHaveBeenCalledTimes(1);
    expect(f.current()?.cloud).toBe(90);
    expect(got.length).toBe(1);
    await h.advance(WX_EVERY_MS - 1000);
    expect(h.deps.fetchJson).toHaveBeenCalledTimes(1);
    await h.advance(1000);
    expect(h.deps.fetchJson).toHaveBeenCalledTimes(2);
    // 天氣一樣不重複通知
    expect(got.length).toBe(1);
    f.stop();
  });

  it('分頁藏起來就停；回來時過期立刻補抓', async () => {
    const h = harness(async () => BODY);
    const f = createWeatherFeed(h.deps, () => {});
    f.start();
    await h.advance(0);
    h.setVisible(false);
    expect(h.timers.size).toBe(0);
    await h.advance(WX_EVERY_MS * 3);
    expect(h.deps.fetchJson).toHaveBeenCalledTimes(1);
    h.setVisible(true);
    await h.advance(0);
    expect(h.deps.fetchJson).toHaveBeenCalledTimes(2);
    f.stop();
  });

  it('寫進 localStorage；重新整理先用快取，不重抓也不閃回預設', async () => {
    const h = harness(async () => BODY);
    const f1 = createWeatherFeed(h.deps, () => {});
    f1.start();
    await h.advance(0);
    f1.stop();
    expect(h.store.get(WX_CACHE_KEY)).toBeTruthy();
    await h.advance(60_000);
    const got: (WeatherObs | null)[] = [];
    const f2 = createWeatherFeed(h.deps, (o) => got.push(o));
    f2.start();
    expect(got[0]?.cloud).toBe(90);
    await h.advance(0);
    expect(h.deps.fetchJson).toHaveBeenCalledTimes(1);
    await h.advance(WX_EVERY_MS - 60_000);
    expect(h.deps.fetchJson).toHaveBeenCalledTimes(2);
    f2.stop();
  });

  it('失敗沿用上一筆，60 秒後重試', async () => {
    let fail = false;
    const h = harness(async () => { if (fail) throw new Error('down'); return BODY; });
    const got: (WeatherObs | null)[] = [];
    const f = createWeatherFeed(h.deps, (o) => got.push(o));
    f.start();
    await h.advance(0);
    fail = true;
    await h.advance(WX_EVERY_MS);
    expect(h.deps.fetchJson).toHaveBeenCalledTimes(2);
    expect(f.current()?.cloud).toBe(90);
    await h.advance(WX_RETRY_MS);
    expect(h.deps.fetchJson).toHaveBeenCalledTimes(3);
    expect(got).toHaveLength(1);
    f.stop();
  });

  it('一直失敗超過 3 小時就回預設天氣（null）', async () => {
    let fail = false;
    const h = harness(async () => { if (fail) throw new Error('down'); return BODY; });
    const got: (WeatherObs | null)[] = [];
    const f = createWeatherFeed(h.deps, (o) => got.push(o));
    f.start();
    await h.advance(0);
    fail = true;
    await h.advance(WX_STALE_MS + WX_RETRY_MS * 2);
    expect(f.current()).toBeNull();
    expect(got[got.length - 1]).toBeNull();
    f.stop();
  });

  it('從沒成功過：維持預設（null），格式錯也算失敗', async () => {
    const h = harness(async () => ({ hello: 1 }));
    const got: (WeatherObs | null)[] = [];
    const f = createWeatherFeed(h.deps, (o) => got.push(o));
    f.start();
    await h.advance(0);
    expect(f.current()).toBeNull();
    expect(got).toHaveLength(0);
    f.stop();
  });

  it('逾時：8 秒沒回就中止', async () => {
    let aborted = false;
    const h = harness((_u, s) => new Promise((_r, rej) => { s.addEventListener('abort', () => { aborted = true; rej(new Error('abort')); }); }));
    const f = createWeatherFeed(h.deps, () => {});
    f.start();
    await h.advance(WX_TIMEOUT_MS - 1);
    expect(aborted).toBe(false);
    await h.advance(1);
    expect(aborted).toBe(true);
    expect(f.current()).toBeNull();
    f.stop();
  });

  it('快取太舊或壞掉不用；排程延遲計算', () => {
    const st = new Map<string, string>();
    const s = { getItem: (k: string) => st.get(k) ?? null, setItem: (k: string, v: string) => { st.set(k, v); } };
    expect(readWxCache(s, 0)).toBeNull();
    st.set(WX_CACHE_KEY, '{bad');
    expect(readWxCache(s, 0)).toBeNull();
    st.set(WX_CACHE_KEY, JSON.stringify({ at: 0, obs: { cloud: 1 } }));
    expect(readWxCache(s, WX_STALE_MS + 1)).toBeNull();
    expect(readWxCache(s, 1000)).not.toBeNull();
    expect(nextFetchDelay(0, 0, 5)).toBe(0);
    expect(nextFetchDelay(100, 0, 100)).toBe(WX_EVERY_MS);
    expect(nextFetchDelay(100, 200, 200)).toBe(WX_RETRY_MS);
  });
});
