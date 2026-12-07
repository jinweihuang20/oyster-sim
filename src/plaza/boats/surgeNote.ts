/**
 * 開始畫面「釣魚」卡副標：魚群正在發生就寫「魚群來了！大魚覓食・剩12分」（預告中「魚群快來了・大魚覓食」），
 * 沒有進行中才寫下一波「下一波 22:00 巨物出沒」（種類不知道則「下一波魚群 20:40」）。
 * 夠寬再加第二行「每天 20:00 大魚覓食・22:00 巨物出沒」；窄螢幕寧願拿掉第二行，也不把 HH:mm 拆開。
 * 第一行若仍擠不下，拿掉「・剩12分／・快結束」，留下「魚群來了！大魚覓食」。
 * 資料來自公開唯讀的 GET /s/plaza/fish-surge/next；時段文字從伺服器的 goldenSlots 組，不寫死；時間顯示裝置本地 HH:mm。
 * 舊伺服器（沒有 active 欄位、404）、連不上、格式不對、沒有下一波：副標回到下一波或「直達廣場碼頭」。
 */
import { applySurgeClock, normNextInfo, startCardLiveParts, startCardNextText, startCardRefreshAt, startCardRefreshTimes, startCardSlotsText, surgeClockNow, surgeClockOffset } from './fishSurge';

const SUB_ID = 'oFishSub';
const FALLBACK = '直達廣場碼頭';
const REFRESH_MS = 20_000;
let at = 0;
let busy = false;
let resizeBound = false;

function apiBase() {
  return import.meta.env.DEV ? 'http://127.0.0.1:8787/s' : 'https://game-status.gwtech.org/s';
}

export type SurgeNoteParts = { next: string; slots: string; head?: string; remain?: string; refreshAt?: number; refreshTimes?: number[] };

/** 把「明天 01:05」「12/9 20:00」「22:00」包成不換行，避免時間從中間被拆開 */
const TIME_RE = /(明天\s+\d{1,2}:\d{2}|\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}|\d{1,2}:\d{2})/g;
function appendWithNowrapTimes(into: HTMLElement, text: string) {
  TIME_RE.lastIndex = 0;
  let last = 0;
  for (const m of text.matchAll(TIME_RE)) {
    const i = m.index ?? 0;
    if (i > last) into.append(text.slice(last, i));
    const sp = document.createElement('span');
    sp.className = 'fsNw';
    sp.textContent = m[0];
    into.append(sp);
    last = i + m[0].length;
  }
  if (last < text.length) into.append(text.slice(last));
}

function fitSlots(el: HTMLElement) {
  const s = el.querySelector('.fsSlots') as HTMLElement | null;
  if (!s) return;
  s.hidden = false;
  if (!s.clientWidth) return;
  if (s.scrollWidth > s.clientWidth + 1) s.hidden = true;
}

/** 剩餘時間不再藏起來：改由 .fsHead 省略，.fsRemain 不縮小。 */
function fitRemain(el: HTMLElement) {
  const rem = el.querySelector('.fsRemain') as HTMLElement | null;
  if (rem) rem.hidden = false;
}

function bindResize() {
  if (resizeBound || typeof window === 'undefined') return;
  resizeBound = true;
  window.addEventListener('resize', () => {
    const el = document.getElementById(SUB_ID);
    if (el) { fitSlots(el); fitRemain(el); }
  });
}

function paint(parts: SurgeNoteParts) {
  const el = document.getElementById(SUB_ID);
  if (!el) return;
  el.replaceChildren();
  const next = document.createElement('span');
  next.className = 'fsNext';
  if (parts.head) {
    const head = document.createElement('span');
    head.className = 'fsHead';
    appendWithNowrapTimes(head, parts.head);
    next.append(head);
    if (parts.remain) {
      const rem = document.createElement('span');
      rem.className = 'fsRemain';
      rem.textContent = parts.remain;
      next.append(rem);
    }
  } else {
    const raw = parts.next || FALLBACK;
    TIME_RE.lastIndex = 0;
    const m = TIME_RE.exec(raw);
    if (m && m.index != null) {
      const head = document.createElement('span');
      head.className = 'fsHead';
      appendWithNowrapTimes(head, `${raw.slice(0, m.index)}${raw.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim());
      next.append(head);
      const tm = document.createElement('span');
      tm.className = 'fsRemain';
      tm.textContent = m[0];
      next.append(tm);
    } else {
      const head = document.createElement('span');
      head.className = 'fsHead';
      appendWithNowrapTimes(head, raw);
      next.append(head);
    }
  }
  el.append(next);
  if (parts.slots) {
    const slots = document.createElement('span');
    slots.className = 'fsSlots';
    const bits = parts.slots.split('・');
    bits.forEach((bit, i) => {
      if (i) slots.append('・');
      const unit = document.createElement('span');
      unit.className = 'fsNw';
      appendWithNowrapTimes(unit, bit);
      slots.append(unit);
    });
    el.append(slots);
  }
  bindResize();
  const run = () => { fitSlots(el); fitRemain(el); };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
  else run();
}

/** 抓一次、組成副標兩行；任何失敗（404 舊伺服器、連不上、格式不對）都是空字串，畫面改回「直達廣場碼頭」 */
export async function fetchSurgeNoteText(base = apiBase(), fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<SurgeNoteParts> {
  const empty: SurgeNoteParts = { next: '', slots: '' };
  try {
    const r = await fetchImpl(`${base}/plaza/fish-surge/next`, { mode: 'cors', cache: 'no-store' });
    if (!r.ok) return empty;
    const info = normNextInfo(await r.json());
    if (info?.serverTime) applySurgeClock(info.serverTime, now);
    const clock = now + surgeClockOffset(info?.serverTime, now);
    const live = startCardLiveParts(info, clock);
    const parts: SurgeNoteParts = { next: startCardNextText(info, clock), slots: startCardSlotsText(info) };
    if (live) { parts.head = live.head; parts.remain = live.remain; }
    const refreshAt = startCardRefreshAt(info, clock);
    if (refreshAt) parts.refreshAt = refreshAt;
    const times = startCardRefreshTimes(info, clock);
    if (times.length) parts.refreshTimes = times;
    return parts;
  } catch { return empty; }
}

let refreshTimers: ReturnType<typeof setTimeout>[] = [];
let lastRefreshTimes: number[] = [];
/** 上次算到的重抓時間點（預告、開始；進行中另有快結束／結束）。給開始畫面選單輪詢對齊用。 */
export const surgeNoteRefreshTimes = () => lastRefreshTimes.slice();
function clearRefreshTimers() {
  for (const t of refreshTimers) clearTimeout(t);
  refreshTimers = [];
}
function scheduleRefresh(whens: number[] | undefined, base: string) {
  clearRefreshTimers();
  lastRefreshTimes = (whens ?? []).filter(w => w > 0);
  const clock = () => surgeClockNow();
  for (const when of lastRefreshTimes) {
    const wait = when - clock();
    if (wait <= 0) continue;
    const tm = setTimeout(() => { refreshTimers = refreshTimers.filter(x => x !== tm); void refreshSurgeNote(true, base); }, Math.min(wait + 50, 2_000_000_000));
    refreshTimers.push(tm);
  }
}

/** 抓一次並畫到釣魚卡副標（20 秒內不重抓，除非 force）。失敗＝「直達廣場碼頭」。會在下一波預告（nextAt−60s）、開始（nextAt），以及進行中的開始／剩不到 1 分鐘／結束再抓一次。 */
export async function refreshSurgeNote(force = false, base = apiBase()) {
  if (busy || typeof document === 'undefined') return;
  if (!force && at && Date.now() - at < REFRESH_MS) return;
  busy = true;
  try {
    const parts = await fetchSurgeNoteText(base);
    paint(parts);
    scheduleRefresh(parts.refreshTimes ?? (parts.refreshAt ? [parts.refreshAt] : []), base);
    at = Date.now();
  } finally { busy = false; }
}
