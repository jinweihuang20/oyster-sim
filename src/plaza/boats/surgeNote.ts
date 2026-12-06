/**
 * 開始畫面「釣魚」卡副標：有下一波就寫「下一波 22:00 巨物出沒」（種類不知道則「下一波魚群 20:40」），
 * 夠寬再加第二行「每天 20:00 大魚覓食・22:00 巨物出沒」；窄螢幕寧願拿掉第二行，也不把 HH:mm 拆開。
 * 資料來自公開唯讀的 GET /s/plaza/fish-surge/next；時段文字從伺服器的 goldenSlots 組，不寫死；時間顯示裝置本地 HH:mm。
 * 舊伺服器（404）、連不上、格式不對、沒有下一波：副標回到「直達廣場碼頭」。
 */
import { normNextInfo, startCardNextText, startCardSlotsText } from './fishSurge';

const SUB_ID = 'oFishSub';
const FALLBACK = '直達廣場碼頭';
const REFRESH_MS = 20_000;
let at = 0;
let busy = false;
let resizeBound = false;

function apiBase() {
  return import.meta.env.DEV ? 'http://127.0.0.1:8787/s' : 'https://game-status.gwtech.org/s';
}

export type SurgeNoteParts = { next: string; slots: string };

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

function bindResize() {
  if (resizeBound || typeof window === 'undefined') return;
  resizeBound = true;
  window.addEventListener('resize', () => {
    const el = document.getElementById(SUB_ID);
    if (el) fitSlots(el);
  });
}

function paint(parts: SurgeNoteParts) {
  const el = document.getElementById(SUB_ID);
  if (!el) return;
  el.replaceChildren();
  const next = document.createElement('span');
  next.className = 'fsNext';
  appendWithNowrapTimes(next, parts.next || FALLBACK);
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
  const run = () => fitSlots(el);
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
    return { next: startCardNextText(info, now), slots: startCardSlotsText(info) };
  } catch { return empty; }
}

/** 抓一次並畫到釣魚卡副標（20 秒內不重抓，除非 force）。失敗＝「直達廣場碼頭」。 */
export async function refreshSurgeNote(force = false, base = apiBase()) {
  if (busy || typeof document === 'undefined') return;
  if (!force && at && Date.now() - at < REFRESH_MS) return;
  busy = true;
  try {
    paint(await fetchSurgeNoteText(base));
    at = Date.now();
  } finally { busy = false; }
}
