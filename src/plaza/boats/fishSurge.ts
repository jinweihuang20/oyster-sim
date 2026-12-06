/**
 * 魚群湧現（2026-12-06）：伺服器排程的限時漁場（PlazaWorld.Surge.cs）。
 * 這裡只放純邏輯（正規化伺服器資料、倒數／剩餘數量文字、公告文字），畫面在 surgeView.ts。
 * 舊伺服器沒有 FishSurgeState／Surge* 事件：什麼都不顯示（不提示、不報錯）。
 */

/** 1 小魚群、2 大魚覓食（內部 kind 仍是 2）、3 巨物出沒 */
export type SurgeKind = 1 | 2 | 3;
export const SURGE_KIND_NAME: Record<SurgeKind, string> = { 1: '小魚群', 2: '大魚覓食', 3: '巨物出沒' };
/** 橫幅、開始公告用的效果短語；窄畫面橫幅會拿掉，避免擠掉倒數 */
export const SURGE_KIND_EFFECT: Record<SurgeKind, string> = { 1: '咬餌超快', 2: '稀有、傳說魚變多', 3: '巨物現身' };
/** 湧現限定魚（伺服器 FishReq MinV=4）：每一種湧現各一種 */
export const SURGE_FISH: Record<SurgeKind, string> = { 1: 'muroaji', 2: 'binnaga', 3: 'kurotogari' };

export type SurgeState = {
  id: number; kind: SurgeKind;
  /** warn＝預告中（還沒開始）、on＝進行中 */
  phase: 'warn' | 'on';
  x: number; z: number; r: number;
  /** 全服共用庫存：剩下／一開始 */
  left: number; max: number;
  /** 咬餌倍率（只是顯示用；伺服器自己算） */
  mul: number;
  /** 本機時鐘（Date.now() 毫秒）：開始、結束的時間 */
  startAt: number; endAt: number;
  place: string; near: boolean;
};

const num = (v: unknown, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const g = (o: any, k: string) => o?.[k] ?? o?.[k[0].toUpperCase() + k.slice(1)];

/** 伺服器 FishSurgeWire → 本機狀態；startIn／endIn 是「離開始／結束還有幾毫秒」，換成本機時鐘 */
export function normSurge(o: unknown, now = Date.now()): SurgeState | null {
  if (!o || typeof o !== 'object') return null;
  const kind = num(g(o, 'kind'));
  if (kind !== 1 && kind !== 2 && kind !== 3) return null;
  const phase = String(g(o, 'phase') ?? '') === 'on' ? 'on' : 'warn';
  const x = num(g(o, 'x'), NaN), z = num(g(o, 'z'), NaN), r = num(g(o, 'r'));
  if (!Number.isFinite(x) || !Number.isFinite(z) || r <= 0) return null;
  const max = Math.max(1, num(g(o, 'max'), 1));
  return {
    id: num(g(o, 'id')), kind, phase, x, z, r,
    left: Math.max(0, Math.min(max, num(g(o, 'left'), max))), max,
    mul: num(g(o, 'mul'), 1),
    startAt: now + num(g(o, 'startIn')), endAt: now + num(g(o, 'endIn')),
    place: String(g(o, 'place') ?? ''), near: !!g(o, 'near'),
  };
}

/** 秒數 → m:ss（負的當 0） */
export function fmtSurgeClock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 現在的階段（用本機時鐘推；伺服器事件晚到也不會倒數成負的） */
export function surgePhaseAt(s: SurgeState, now: number): 'warn' | 'on' | 'over' {
  if (now >= s.endAt || s.left <= 0) return 'over';
  if (s.phase === 'warn' && now < s.startAt) return 'warn';
  return 'on';
}

/** 頂端提示列。compact＝窄畫面，不加效果短語，避免把倒數擠掉。
 * 預告「小魚群（咬餌超快）・碼頭棧橋外　0:45 後開始」；進行中再加「魚群 18／40　剩 6:12」。 */
export function surgeHudText(s: SurgeState, now: number, compact = false): string {
  const ph = surgePhaseAt(s, now);
  const fx = compact ? '' : `（${SURGE_KIND_EFFECT[s.kind]}）`;
  const head = `${SURGE_KIND_NAME[s.kind]}${fx}・${s.place || '海上'}`;
  if (ph === 'over') return '';
  if (ph === 'warn') return `${head}　${fmtSurgeClock(s.startAt - now)} 後開始`;
  return `${head}　魚群 ${s.left}／${s.max}　剩 ${fmtSurgeClock(s.endAt - now)}`;
}

/** 在範圍內（用餌的位置；這裡用船／人的位置當近似，給提示用） */
export const inSurge = (s: SurgeState | null, x: number, z: number) => !!s && Math.hypot(x - s.x, z - s.z) <= s.r;

export function surgeWarnMsg(s: SurgeState) {
  return `魚群湧現預告：「${SURGE_KIND_NAME[s.kind]}」約 1 分鐘後在${s.place || '海上'}出現${s.near ? '（岸上也拋得到）' : ''}，雷達上有標記`;
}
export function surgeStartMsg(s: SurgeState) {
  return `魚群湧現開始：「${SURGE_KIND_NAME[s.kind]}」（${SURGE_KIND_EFFECT[s.kind]}），在${s.place || '海上'}，全服共 ${s.max} 條，釣完就結束`;
}
/** 有人在湧現裡釣到魚：只有巨物要全服公告 */
export function surgeStockMsg(e: { surge: SurgeState; by: string; fish: string; kg: number; tier: number }) {
  if (e.tier !== 3) return '';
  const who = e.by || '有人';
  return `${who} 在「${SURGE_KIND_NAME[e.surge.kind]}」釣到${e.fish || '巨物'} ${e.kg.toFixed(1)} 公斤！`;
}
export function surgeEndMsg(s: SurgeState, reason: string) {
  const name = SURGE_KIND_NAME[s.kind];
  if (reason === 'empty') return `「${name}」的魚群被釣完了，這次湧現結束`;
  if (reason === 'admin') return `「${name}」這次湧現結束了`;
  return `「${name}」的魚群散了，這次湧現結束`;
}
