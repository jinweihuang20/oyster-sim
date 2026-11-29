import { parseOpenMeteo, WX_URL, type WeatherObs } from './weather';

/** 每 5 分鐘抓一次 */
export const WX_EVERY_MS = 5 * 60_000;
/** 失敗後 60 秒再試 */
export const WX_RETRY_MS = 60_000;
/** 單次請求逾時 */
export const WX_TIMEOUT_MS = 8_000;
/** 最後一次成功超過 3 小時就不再沿用，回預設天氣 */
export const WX_STALE_MS = 3 * 3600_000;
export const WX_CACHE_KEY = 'oyster.wx.dongshi.v1';

type Cache = { at: number; obs: WeatherObs };

export type WeatherFeedDeps = {
  fetchJson: (url: string, signal: AbortSignal) => Promise<unknown>;
  now: () => number;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (h: unknown) => void;
  /** 分頁是否看得見 */
  visible: () => boolean;
  /** 訂閱「看得見／藏起來」變化，回傳取消函式 */
  onVisibility: (fn: () => void) => () => void;
};

export type WeatherFeed = {
  start: () => void;
  stop: () => void;
  /** 目前天氣；null＝用預設 */
  current: () => WeatherObs | null;
  /** 最後成功時間（ms），沒有＝0 */
  lastOk: () => number;
  /** 測試／除錯：立刻抓 */
  fetchNow: () => Promise<boolean>;
};

/** 讀快取（重新整理不閃回預設）；太舊或壞掉回 null */
export function readWxCache(storage: WeatherFeedDeps['storage'], now: number): Cache | null {
  try {
    const raw = storage?.getItem(WX_CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Cache;
    if (!c || typeof c.at !== 'number' || !c.obs || typeof c.obs.cloud !== 'number') return null;
    if (now - c.at > WX_STALE_MS || c.at > now + 60_000) return null;
    return c;
  } catch { return null; }
}

/** 下次抓的延遲：成功後 5 分鐘、失敗 60 秒；從快取接續時扣掉已經過的時間 */
export function nextFetchDelay(lastOk: number, lastFailAt: number, now: number): number {
  if (lastFailAt > lastOk) return Math.max(0, lastFailAt + WX_RETRY_MS - now);
  if (!lastOk) return 0;
  return Math.max(0, lastOk + WX_EVERY_MS - now);
}

/**
 * 東石天氣來源：只在畫面看得見時抓；分頁藏起來就停，回來時過期就馬上補抓。
 * onChange 只在天氣真的變了（或回到預設）時呼叫。
 */
export function createWeatherFeed(deps: WeatherFeedDeps, onChange: (o: WeatherObs | null) => void): WeatherFeed {
  let obs: WeatherObs | null = null;
  let okAt = 0;
  let failAt = 0;
  let timer: unknown = null;
  let running = false;
  let inFlight: Promise<boolean> | null = null;
  let unVis: (() => void) | null = null;

  const same = (a: WeatherObs | null, b: WeatherObs | null) => JSON.stringify(a) === JSON.stringify(b);
  const set = (o: WeatherObs | null) => { if (!same(o, obs)) { obs = o; onChange(o); } };

  function expireIfStale() {
    if (obs && deps.now() - okAt > WX_STALE_MS) set(null);
  }

  function schedule() {
    if (timer != null) { deps.clearTimer(timer); timer = null; }
    if (!running || !deps.visible()) return;
    const ms = nextFetchDelay(okAt, failAt, deps.now());
    timer = deps.setTimer(() => { timer = null; void fetchNow().then(schedule); }, ms);
  }

  function fetchNow(): Promise<boolean> {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const ac = new AbortController();
      const to = deps.setTimer(() => ac.abort(), WX_TIMEOUT_MS);
      try {
        const j = await deps.fetchJson(WX_URL, ac.signal);
        const o = parseOpenMeteo(j);
        if (!o) throw new Error('bad weather payload');
        okAt = deps.now();
        try { deps.storage?.setItem(WX_CACHE_KEY, JSON.stringify({ at: okAt, obs: o } satisfies Cache)); } catch { /* 無痕／滿了 */ }
        set(o);
        return true;
      } catch {
        failAt = deps.now();
        expireIfStale();
        return false;
      } finally {
        deps.clearTimer(to);
        inFlight = null;
      }
    })();
    return inFlight;
  }

  function onVis() {
    if (!running) return;
    if (deps.visible()) { expireIfStale(); schedule(); }
    else if (timer != null) { deps.clearTimer(timer); timer = null; }
  }

  return {
    start() {
      if (running) return;
      running = true;
      if (!obs) {
        const c = readWxCache(deps.storage, deps.now());
        if (c) { okAt = c.at; set(c.obs); }
      }
      expireIfStale();
      unVis = deps.onVisibility(onVis);
      schedule();
    },
    stop() {
      running = false;
      if (timer != null) { deps.clearTimer(timer); timer = null; }
      unVis?.(); unVis = null;
    },
    current: () => obs,
    lastOk: () => okAt,
    fetchNow,
  };
}

/** 瀏覽器版依賴 */
export function browserWeatherDeps(): WeatherFeedDeps {
  let storage: Storage | null = null;
  try { storage = window.localStorage; } catch { storage = null; }
  return {
    fetchJson: async (url, signal) => {
      const r = await fetch(url, { signal, cache: 'no-store' });
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    },
    now: () => Date.now(),
    storage,
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (h) => window.clearTimeout(h as number),
    visible: () => document.visibilityState !== 'hidden',
    onVisibility: (fn) => {
      document.addEventListener('visibilitychange', fn);
      return () => document.removeEventListener('visibilitychange', fn);
    },
  };
}
