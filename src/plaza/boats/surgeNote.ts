/**
 * 開始畫面（還沒進廣場）的一行小字：「下一波魚群約 20:40｜每天 20:00 大魚覓食、22:00 巨物出沒」。
 * 資料來自公開唯讀的 GET /s/plaza/fish-surge/next（伺服器預先決定的下一波＋設定的黃金時段）；
 * 時段文字從伺服器的 goldenSlots 組，不寫死；時間顯示裝置本地 HH:mm。
 * 舊伺服器（404）、連不上、格式不對：悄悄藏起來，不提示、不報錯。
 */
import { normNextInfo, startNoteText } from './fishSurge';

const NOTE_ID = 'surgeNote';
const REFRESH_MS = 20_000;
let at = 0;
let busy = false;

function apiBase() {
  return import.meta.env.DEV ? 'http://127.0.0.1:8787/s' : 'https://game-status.gwtech.org/s';
}

/** 時間和名稱之間不換行（窄螢幕只在「｜」「、」處換行，不會把「巨物出沒」拆開） */
const glue = (t: string) => t.replace(/(\d{1,2}:\d{2}) (?=\S)/g, '$1\u00a0');

function paint(raw: string) {
  const text = glue(raw);
  const el = document.getElementById(NOTE_ID);
  if (!el) return;
  if (el.textContent !== text) el.textContent = text;
  el.hidden = !text;
}

/** 抓一次、組成那一行字；任何失敗（404 舊伺服器、連不上、格式不對）都是空字串 */
export async function fetchSurgeNoteText(base = apiBase(), fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<string> {
  try {
    const r = await fetchImpl(`${base}/plaza/fish-surge/next`, { mode: 'cors', cache: 'no-store' });
    if (!r.ok) return '';
    return startNoteText(normNextInfo(await r.json()), now);
  } catch { return ''; }
}

/** 抓一次並畫出來（20 秒內不重抓，除非 force）。失敗＝藏起來。 */
export async function refreshSurgeNote(force = false, base = apiBase()) {
  if (busy || typeof document === 'undefined') return;
  if (!force && at && Date.now() - at < REFRESH_MS) return;
  busy = true;
  try {
    paint(await fetchSurgeNoteText(base));
    at = Date.now();
  } finally { busy = false; }
}
