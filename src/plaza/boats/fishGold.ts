/**
 * 金色異色（2026-12-07）：純資料／字串，不碰 three／DOM。
 * - 伺服器在中魚當下決定這條是不是金色（FishReel 回傳的 fish.gold），客戶端只負責顯示；賣價 ×3 也是伺服器算好放在 fish.val，客戶端不自己算價錢。
 * - 只有釣魚版本 ≥ 5 的客戶端才會中到金色（FISH_CLIENT_V＝5；伺服器沒擲＝舊客戶端／舊伺服器永遠是一般的魚）。
 * - 圖鑑的金色紀錄存在本機（跟圖鑑 oysterFishDex1 一樣的存法：不加預覽前綴；只放新鍵，所以預覽版與正式版互相不會蓋掉對方）：
 *   每種魚第一次釣到金色的日期、最重的金色重量。壞資料／舊存檔＝空的（沒有任何金色）。
 * - 金色也算一般釣獲：圖鑑、最大紀錄、排行榜都照原本的算（plazaFish 一樣先記一般，再多記金色）。
 */
import { FISH_SPECIES } from './fishModel';

/** 存檔鍵（oyster 開頭，正式版跟著雲端存檔一起帶走） */
export const GOLD_LS_KEY = 'oysterFishGold1';
/** 釣魚版本：5＝認得金色異色（FishCast2 的 v；伺服器 FishGoldMinV 同值） */
export const GOLD_MIN_V = 5;
/** 賣價倍率（只用在說明文字與測試；實際價錢由伺服器給） */
export const GOLD_VAL_MUL = 3;
/** 顯示用名稱 */
export const GOLD_LABEL = '金色';

export type GoldRow = { at: number; kg: number };
export type GoldStore = Pick<Storage, 'getItem' | 'setItem'>;

let rows: Map<string, GoldRow> | null = null;

/** 把存檔字串解成金色紀錄；壞掉、欄位缺、不認得的魚一律略過（回空的＝遷移安全預設） */
export function parseGold(raw: string | null | undefined): Map<string, GoldRow> {
  const m = new Map<string, GoldRow>();
  if (!raw) return m;
  try {
    const o = JSON.parse(raw) as unknown;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return m;
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      const r = v as { at?: unknown; kg?: unknown } | null;
      const at = Number(r?.at), kg = Number(r?.kg);
      if (FISH_SPECIES.some(s => s.id === k) && Number.isFinite(at) && at > 0 && Number.isFinite(kg) && kg > 0) m.set(k, { at: Math.floor(at), kg });
    }
  } catch { /* 壞掉就當沒有 */ }
  return m;
}
const ls = (): GoldStore | null => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };
function load(): Map<string, GoldRow> {
  if (rows) return rows;
  let raw: string | null = null;
  try { raw = ls()?.getItem(GOLD_LS_KEY) ?? null; } catch { /* 讀不到就當沒有 */ }
  return (rows = parseGold(raw));
}
function save() {
  try { ls()?.setItem(GOLD_LS_KEY, JSON.stringify(Object.fromEntries(load()))); } catch { /* 滿了就算了 */ }
}
/** 目前的金色紀錄（唯讀） */
export const goldRows = (): ReadonlyMap<string, GoldRow> => load();
/** 測試用：清掉記憶體快取（重新從 localStorage 讀） */
export const goldResetForTest = () => { rows = null; };

/**
 * 記一條金色魚：第一次＝記日期；之後只更新「最重」。回傳 'first'（這種魚第一條金色）／'record'（金色最重紀錄）／''。
 * 日期只記第一次，之後釣到更重的也不改。
 */
export function goldRecord(sp: string, kg: number, at = Date.now()): 'first' | 'record' | '' {
  if (!FISH_SPECIES.some(s => s.id === sp) || !(kg > 0) || !Number.isFinite(kg)) return '';
  const m = load(), o = m.get(sp);
  if (!o) { m.set(sp, { at: Math.max(1, Math.floor(at)), kg }); save(); return 'first'; }
  if (kg > o.kg) { m.set(sp, { at: o.at, kg }); save(); return 'record'; }
  return '';
}

/**
 * 從別人的水族館買到魚：金色的話補記圖鑑的金色紀錄（跟釣到金色一樣：首次日期、最重）。
 * 一般魚種的圖鑑由購買流程另外處理；這裡不動釣獲條數、最大紀錄以外的統計，也不碰排行榜。
 */
export function goldRecordBought(sp: string, kg: number, gold: boolean, at = Date.now()): 'first' | 'record' | '' {
  return gold ? goldRecord(sp, kg, at) : '';
}

/** 釣過金色的魚種數（只算現在還認得的魚種） */
export const goldCount = (m: ReadonlyMap<string, GoldRow> = load()) => FISH_SPECIES.filter(s => m.has(s.id)).length;
/** 總魚種數（從魚種表算，不寫死） */
export const goldTotal = () => FISH_SPECIES.length;
/** 圖鑑最上面的進度：「金色 n／總數」（總數由魚種數算出） */
export const goldProgressText = (m: ReadonlyMap<string, GoldRow> = load(), total = goldTotal()) => `${GOLD_LABEL} ${goldCount(m)}／${total}`;
/** yyyy/MM/dd（本機時區） */
export function goldDateText(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}
/** 圖鑑詳情那一行：沒釣到＝「還沒釣到」；釣到＝首次日期＋最重 */
export function goldStatText(r: GoldRow | undefined): string {
  if (!r) return `${GOLD_LABEL}：還沒釣到`;
  return `${GOLD_LABEL}：首次 ${goldDateText(r.at)}・最重 ${r.kg.toFixed(r.kg < 10 ? 2 : 1)} kg`;
}
/** 展示板上的魚是不是我釣的那條金色魚：同魚種、同公斤數（伺服器紀錄到小數 2 位） */
export function goldIsMine(sp: string, kg: number, m: ReadonlyMap<string, GoldRow> = load()): boolean {
  const r = m.get(sp);
  return !!r && Math.abs(r.kg - kg) < 0.006;
}

/** 魚獲提示（自己）的魚名前綴：金色魚＝「金色 」，一般魚＝空字串 */
export const goldNamePrefix = (gold: boolean | undefined) => (gold ? `${GOLD_LABEL} ` : '');
/** 全服公告（傳說魚／巨物）：金色＝「XXX 釣到了金色的 絲鯊」＋「123.4 公斤」；一般＝跟以前一樣 */
export function fishBigText(e: { nick: string; name: string; kg: number; tier?: number; gold?: boolean }): { label: string; amount: string } {
  const who = e.nick || '有人';
  if (e.gold) return { label: `${who} 釣到了${GOLD_LABEL}的 ${e.name}`, amount: `${e.kg.toFixed(1)} 公斤` };
  const giant = Number(e.tier) >= 3;
  return { label: `${who} 釣到${giant ? '巨物' : '傳說魚'}：${e.name}`, amount: `${e.kg.toFixed(1)} kg` };
}
