/**
 * 天空表演與魚群面板（#fwPick）的純邏輯：選擇記憶、狀態文字、結束鈕兩段確認。
 * 畫面在 plazaFireworks.ts。
 */
import { SURGE_KIND_NAME, fmtSurgeClock, fmtWhen, nextPendingText, surgePhaseAt, type SurgeKind, type SurgeNext, type SurgeState } from '../boats/fishSurge';
import { skyPhaseAt, type SkyDropState } from '../boats/skyDrop';

export type FwTab = 'single' | 'show' | 'drone' | 'surge' | 'sky';
export const FW_TABS: readonly FwTab[] = ['single', 'show', 'drone', 'surge', 'sky'];
export const isFwTab = (t: unknown): t is FwTab => typeof t === 'string' && (FW_TABS as readonly string[]).includes(t);

/** 搶巨物時長選項（分鐘） */
export const SKY_MIN_PRESETS = [3, 5, 8, 15, 30] as const;
export const SKY_MIN_DEFAULT = 8;

/** 魚群湧現：種類 0＝隨機、1～3；地點 -1＝隨機、1＝靠岸、0＝外海 */
export const SURGE_KIND_OPTS: readonly [number, string][] = [[0, '隨機'], [1, '小魚群'], [2, '大魚覓食'], [3, '巨物出沒']];
export const SURGE_NEAR_OPTS: readonly [number, string][] = [[-1, '隨機'], [1, '靠岸'], [0, '外海']];
export const surgeKindOptLabel = (k: number) => SURGE_KIND_OPTS.find(([v]) => v === k)?.[1] ?? '隨機';
export const surgeNearOptLabel = (n: number) => SURGE_NEAR_OPTS.find(([v]) => v === n)?.[1] ?? '隨機';

/** 舊資料只有 sec（大秀／無人機共用）；新資料分 showSec、droneSec，沒有新欄位就沿用舊 sec */
export function splitSecs(o: any, valid: readonly number[], dflt = 60): { showSec: number; droneSec: number } {
  const ok = (v: unknown) => typeof v === 'number' && valid.includes(v);
  const legacy = ok(o?.sec) ? (o.sec as number) : dflt;
  return { showSec: ok(o?.showSec) ? o.showSec : legacy, droneSec: ok(o?.droneSec) ? o.droneSec : legacy };
}

export function loadSurgePick(o: any): { kind: number; near: number } {
  const k = Number(o?.surgeKind), n = Number(o?.surgeNear);
  return {
    kind: SURGE_KIND_OPTS.some(([v]) => v === k) && o?.surgeKind != null ? k : 0,
    near: SURGE_NEAR_OPTS.some(([v]) => v === n) && o?.surgeNear != null ? n : -1,
  };
}
export function loadSkyMin(o: any): number {
  const m = Number(o?.skyMin);
  return (SKY_MIN_PRESETS as readonly number[]).includes(m) ? m : SKY_MIN_DEFAULT;
}
export function loadLastShot<T extends string, C extends string>(o: any, isType: (v: unknown) => v is T, isColor: (v: unknown) => v is C): { type: T; color: C } | null {
  const l = o?.last;
  return l && isType(l.type) && isColor(l.color) ? { type: l.type, color: l.color } : null;
}

/** 入口按鈕與面板標題：#5636（伺服器說可以叫魚群）多了魚群 */
export function fwEntryLabel(surgeOk: boolean) { return surgeOk ? '表演／魚群' : '煙火／無人機'; }
export function fwPanelTitle(surgeOk: boolean) { return surgeOk ? '天空表演與魚群' : '天空表演'; }

/** 天空表演狀態：進行中／準備中（每秒倒數）／閒置 */
export function skyShowStatusText(o: { bigShow: boolean; drone: boolean; single: boolean; cdLeftMs: number }) {
  if (o.drone) return '無人機進行中';
  if (o.bigShow) return '煙火大秀進行中';
  if (o.cdLeftMs > 0) return `準備中，${Math.ceil(o.cdLeftMs / 1000)} 秒後可放`;
  if (o.single) return '單發煙火施放中';
  return '閒置，可以施放';
}

/** 一場湧現的狀態文字：「手動｜大魚覓食・南側外海｜魚群 12／25｜剩 3:20」 */
export function surgeStatusLine(s: SurgeState, now: number) {
  const ph = surgePhaseAt(s, now);
  const head = `${s.manual ? '手動' : '排程'}｜${SURGE_KIND_NAME[s.kind]}・${s.place || '海上'}`;
  if (ph === 'warn') return `${head}｜${fmtSurgeClock(s.startAt - now)} 後開始`;
  return `${head}｜魚群 ${s.left}／${s.max}｜剩 ${fmtSurgeClock(s.endAt - now)}`;
}
/** 沒有湧現時：下一波 */
export function surgeIdleLine(n: SurgeNext | null, now: number) {
  if (!n) return '目前沒有湧現';
  if (n.at <= now) return nextPendingText(n.at, now) || '目前沒有湧現';
  return `目前沒有湧現｜下一波 ${fmtWhen(n.at, now)}${n.kind ? ` ${SURGE_KIND_NAME[n.kind as SurgeKind]}` : ''}`;
}
export function surgeStatusLines(list: readonly SurgeState[], next: SurgeNext | null, now: number): string[] {
  const live = list.filter(s => surgePhaseAt(s, now) !== 'over');
  return live.length ? live.map(s => surgeStatusLine(s, now)) : [surgeIdleLine(next, now)];
}

/** 結束鈕要停哪一場（同伺服器 SurgeStop：有手動場只停手動場，沒有才停排程場） */
export function surgeStopTarget(list: readonly SurgeState[], now: number): 'manual' | 'scheduled' | null {
  const live = list.filter(s => surgePhaseAt(s, now) !== 'over');
  if (live.some(s => s.manual)) return 'manual';
  if (live.length) return 'scheduled';
  return null;
}
export function surgeStopLabel(t: 'manual' | 'scheduled' | null) {
  return t === 'manual' ? '結束手動湧現' : t === 'scheduled' ? '結束排程湧現' : '目前無湧現';
}

export function skyStatusLine(d: SkyDropState | null, now: number) {
  const ph = skyPhaseAt(d, now);
  if (ph === 'over' || !d) return '搶巨物：目前沒有';
  if (ph === 'warn') return `搶巨物：預告中，${Math.max(0, Math.ceil((d.startAt - now) / 1000))} 秒後開始`;
  return `搶巨物：進行中，剩 ${fmtSurgeClock(d.endAt - now)}`;
}
export const skyActive = (d: SkyDropState | null, now: number) => skyPhaseAt(d, now) !== 'over';

/** 叫出鈕文字：「叫出：大魚覓食・靠岸」 */
export function surgeGoLabel(kind: number, near: number) {
  return `叫出：${surgeKindOptLabel(kind)}・${surgeNearOptLabel(near)}`;
}

/** 結束鈕兩段確認：第一次按＝進入確認（回 false），確認中再按＝真的結束（回 true） */
export const CONFIRM_MS = 4000;
export const CONFIRM_TEXT = '再按一次確認結束';
export type ConfirmState = { key: string | null; until: number };
export function confirmTap(st: ConfirmState, key: string, now: number, ms = CONFIRM_MS): { fire: boolean; next: ConfirmState } {
  if (st.key === key && now < st.until) return { fire: true, next: { key: null, until: 0 } };
  return { fire: false, next: { key, until: now + ms } };
}
export const confirmActive = (st: ConfirmState, key: string, now: number) => st.key === key && now < st.until;


/** 魚群湧現一鍵卡：種類、地點同伺服器 FishSurgeTrigger 參數（種類 0／地點 -1＝隨機） */
export type SurgePreset = { kind: number; near: number; name: string; sub: string };
export const SURGE_PRESETS: readonly SurgePreset[] = [
  { kind: 1, near: 1, name: '小魚群', sub: '靠岸' },
  { kind: 2, near: 1, name: '大魚覓食', sub: '靠岸' },
  { kind: 3, near: 0, name: '巨物出沒', sub: '外海' },
  { kind: 0, near: -1, name: '隨機湧現', sub: '種類、地點隨機' },
];
export const surgePresetLabel = (p: SurgePreset) => p.kind === 0 && p.near === -1 ? p.name : p.name + '・' + p.sub;
export const SURGE_NOTE = '5 秒後開始，持續 8 分鐘；只換手動場，不動排程';
/** 叫出後的提示：「已叫出：大魚覓食・靠岸，5 秒後開始」 */
export function surgeCalledText(kindName: string, placeName: string, leadSec: number) {
  return '已叫出：' + kindName + '・' + placeName + '，' + Math.max(1, Math.round(leadSec)) + ' 秒後開始';
}

/** 導演台頂端一行狀態（短版）：天空表演 */
export function skyShowShort(o: { bigShow: boolean; drone: boolean; single: boolean; cdLeftMs: number }) {
  if (o.drone) return '無人機表演中';
  if (o.bigShow) return '煙火大秀中';
  if (o.cdLeftMs > 0) return '冷卻 ' + Math.ceil(o.cdLeftMs / 1000) + ' 秒';
  if (o.single) return '煙火施放中';
  return '煙火可施放';
}
/** 短版魚群湧現：手動場優先；「湧現：手動大魚覓食 12/25 剩 3:20」 */
export function surgeShort(list: readonly SurgeState[], next: SurgeNext | null, now: number) {
  const live = list.filter(s => surgePhaseAt(s, now) !== 'over').sort((a, b) => Number(b.manual) - Number(a.manual));
  if (!live.length) return next && next.at > now ? '湧現：下一波 ' + fmtWhen(next.at, now) : '湧現：無';
  const s = live[0];
  const head = (s.manual ? '手動' : '排程') + SURGE_KIND_NAME[s.kind];
  const body = surgePhaseAt(s, now) === 'warn'
    ? fmtSurgeClock(s.startAt - now) + ' 後開始'
    : s.left + '/' + s.max + ' 剩 ' + fmtSurgeClock(s.endAt - now);
  return '湧現：' + head + ' ' + body + (live.length > 1 ? '（另 ' + (live.length - 1) + ' 場）' : '');
}
/** 短版搶巨物：沒有就不顯示 */
export function skyDropShort(d: SkyDropState | null, now: number) {
  const ph = skyPhaseAt(d, now);
  if (ph === 'over' || !d) return '';
  if (ph === 'warn') return '搶巨物 ' + Math.max(0, Math.ceil((d.startAt - now) / 1000)) + ' 秒後';
  return '搶巨物 剩 ' + fmtSurgeClock(d.endAt - now);
}
export const dockStatusLine = (parts: readonly string[]) => parts.filter(Boolean).join(' · ');

