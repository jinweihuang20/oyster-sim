/**
 * 蚵仔圖鑑紀錄（存檔鍵 oysterOyDex1；保底計數 oysterOyPity1）。
 * 一格：n 開到幾顆、g 最重（克）、at 第一次日期（ms）、s 特級幾顆、sg 特級最重、sa 第一次特級日期。
 * 雲端合併：次數、最重取大；日期取最早（兩台各自玩過不會互相蓋掉）。
 * 存取器由 main 注入（預覽版有 preview: 前綴），測試時可換成記憶體版。
 */
import { OY_BY_ID, OY_KINDS } from './oyKinds';
import type { OyPity } from './oyRoll';

export const OY_DEX_KEY = 'oysterOyDex1';
export const OY_PITY_KEY = 'oysterOyPity1';
export type OyRow = { n: number; g: number; at: number; s?: number; sg?: number; sa?: number };
export type OyDex = Record<string, OyRow>;
export type OyStore = { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void };

let store: OyStore | null = null;
let cache: OyDex | null = null;
export function setOyStore(s: OyStore | null) { store = s; cache = null; }
const ls = (): OyStore | null => {
  if (store) return store;
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
};
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

export function parseOyDex(raw: string | null | undefined): OyDex {
  const out: OyDex = {};
  if (!raw) return out;
  let o: unknown;
  try { o = JSON.parse(raw); } catch { return out; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
  for (const [id, r] of Object.entries(o as Record<string, unknown>)) {
    if (!OY_BY_ID[id] || !r || typeof r !== 'object') continue;
    const x = r as Record<string, unknown>;
    const n = Math.floor(num(x.n));
    if (!n) continue;
    const row: OyRow = { n, g: num(x.g), at: num(x.at) };
    const s = Math.floor(num(x.s));
    if (s) { row.s = s; row.sg = num(x.sg); row.sa = num(x.sa); }
    out[id] = row;
  }
  return out;
}

const minAt = (a = 0, b = 0) => (a && b ? Math.min(a, b) : a || b);
export function mergeOyDex(a: OyDex, b: OyDex): OyDex {
  const out: OyDex = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[id], y = b[id];
    if (!x || !y) { out[id] = { ...(x || y) }; continue; }
    const r: OyRow = { n: Math.max(x.n, y.n), g: Math.max(x.g, y.g), at: minAt(x.at, y.at) };
    const s = Math.max(x.s || 0, y.s || 0);
    if (s) { r.s = s; r.sg = Math.max(x.sg || 0, y.sg || 0); r.sa = minAt(x.sa, y.sa); }
    out[id] = r;
  }
  return out;
}
/** 雲端套用時：把雲端的圖鑑和本機的合併（回傳要寫回的字串） */
export const mergeOyDexRaw = (localRaw: string | null, remoteRaw: string | null) =>
  JSON.stringify(mergeOyDex(parseOyDex(localRaw), parseOyDex(remoteRaw)));

export function oyDex(): OyDex {
  if (cache) return cache;
  let raw: string | null = null;
  try { raw = ls()?.getItem(OY_DEX_KEY) ?? null; } catch { /* */ }
  cache = parseOyDex(raw);
  return cache;
}
const persist = () => { try { ls()?.setItem(OY_DEX_KEY, JSON.stringify(oyDex())); } catch { /* */ } };
export const oyHave = (id: string) => !!oyDex()[id];
export const oyOwnedCount = () => OY_KINDS.filter(k => oyDex()[k.id]).length;
export const oySpecialCount = () => OY_KINDS.filter(k => (oyDex()[k.id]?.s || 0) > 0).length;
/** 稀有以上總共開到幾顆 */
export const oyRareTotal = () => OY_KINDS.reduce((a, k) => a + (k.tier >= 2 ? oyDex()[k.id]?.n || 0 : 0), 0);
export const oyTierDone = (tier: number) => OY_KINDS.filter(k => k.tier === tier).every(k => oyDex()[k.id]);

export type OyRecordResult = { first: boolean; firstSpecial: boolean; heaviest: boolean };
export function oyRecord(id: string, g: number, special: boolean, now = Date.now()): OyRecordResult {
  if (!OY_BY_ID[id]) return { first: false, firstSpecial: false, heaviest: false };
  const d = oyDex();
  const r = d[id];
  const res: OyRecordResult = { first: !r, firstSpecial: special && !(r?.s), heaviest: !!r && g > r.g };
  const row: OyRow = r ? { ...r } : { n: 0, g: 0, at: now };
  row.n += 1; row.g = Math.max(row.g, g);
  if (special) { row.s = (row.s || 0) + 1; row.sg = Math.max(row.sg || 0, g); row.sa = row.sa || now; }
  d[id] = row;
  persist();
  return res;
}

export function oyPity(): OyPity {
  try {
    const o = JSON.parse(ls()?.getItem(OY_PITY_KEY) || '{}') as Partial<OyPity>;
    return { r: Math.max(0, Math.floor(Number(o.r) || 0)), l: Math.max(0, Math.floor(Number(o.l) || 0)) };
  } catch { return { r: 0, l: 0 }; }
}
export function setOyPity(p: OyPity) { try { ls()?.setItem(OY_PITY_KEY, JSON.stringify(p)); } catch { /* */ } }
/** 測試用 */
export function _resetOyDexCache() { cache = null; }

/** 蚵仔圖鑑稱號（伺服器 Social.AchTitles 有同一份白名單） */
export const OY_TITLES: readonly { n: string; d: string; ok: () => boolean }[] = [
  { n: '蚵仔鑑賞家', d: '蚵仔圖鑑「普通」全部收集', ok: () => oyTierDone(0) },
  { n: '怪蚵蒐藏家', d: '蚵仔圖鑑「少見」全部收集', ok: () => oyTierDone(1) },
  { n: '蚵界奇人', d: '蚵仔圖鑑「稀有」全部收集', ok: () => oyTierDone(2) },
  { n: '傳說見證人', d: '蚵仔圖鑑「傳說」全部收集', ok: () => oyTierDone(3) },
  { n: '蚵仔博物館館長', d: '蚵仔圖鑑全部收集', ok: () => oyOwnedCount() >= OY_KINDS.length },
];
