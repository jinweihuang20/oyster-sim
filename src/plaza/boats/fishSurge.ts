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
  /** 手動叫出的額外場；舊伺服器沒這個欄位＝false */
  manual: boolean;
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
    manual: !!g(o, 'manual'),
  };
}

/** 伺服器的 surges 陣列（沒有或不是陣列＝空）。單筆無效的略過。 */
export function normSurges(o: unknown, now = Date.now()): SurgeState[] {
  if (!Array.isArray(o)) return [];
  const out: SurgeState[] = [];
  for (const x of o) { const s = normSurge(x, now); if (s) out.push(s); }
  return out;
}

/** 進場狀態：有 surges 就用陣列（可並存）；舊伺服器只有單一 surge。 */
export function surgeListFromState(single: SurgeState | null, all?: SurgeState[] | null): SurgeState[] {
  if (all && all.length) return all.slice();
  return single ? [single] : [];
}

/** 套用一則事件：結束只拿掉同一個 id，其他場留下；同一場則更新。 */
export function applySurgeEvt(list: readonly SurgeState[], ev: { type: string; surge: SurgeState }): SurgeState[] {
  if (ev.type === 'end') return list.filter(s => s.id !== ev.surge.id);
  const i = list.findIndex(s => s.id === ev.surge.id);
  if (i < 0) return [...list, ev.surge];
  const next = list.slice();
  next[i] = ev.surge;
  return next;
}

/** 兩場並存時用「｜」接起來，並改用窄版文字避免擠掉倒數。只有一場時跟原本一樣。 */
export function surgeHudManyText(list: readonly SurgeState[], now: number): string {
  const live = list.filter(s => surgePhaseAt(s, now) !== 'over');
  const compact = live.length > 1;
  return live.map(s => surgeHudText(s, now, compact)).filter(Boolean).join(' ｜ ');
}

// ---- 下一波（伺服器預先決定：黃金時段與隨機排程取較早者；黃金時段知道種類，隨機的不知道） ----
export type SurgeNext = { at: number; kind: SurgeKind | 0 };
/** 頂端細條：離下一波不到這麼久才顯示（其餘時間不佔畫面，改放圖鑑頂端） */
export const NEXT_STRIP_MS = 15 * 60_000;
/** 伺服器預告時長（與 PlazaWorld.SurgeWarnMs 相同）：開始前 1 分鐘 */
export const SURGE_WARN_MS = 60_000;
/** 表定開始已過、但開始事件還沒到：最多再顯示「魚群快到了」這麼久（含客戶端時鐘偏快） */
export const NEXT_PENDING_MS = 2 * 60_000;

/** 伺服器的 nextAt（unix ms）／nextKind → 本機狀態。undefined＝這個封包沒帶（舊伺服器，不要動）；null＝伺服器還不知道。 */
export function normNext(nextAt: unknown, nextKind: unknown): SurgeNext | null | undefined {
  if (nextAt === undefined || nextAt === null) return undefined;
  const at = num(nextAt);
  if (at <= 0) return null;
  const k = num(nextKind, -1);
  return { at, kind: k === 1 || k === 2 || k === 3 ? k : 0 };
}
const p2 = (n: number) => String(n).padStart(2, '0');
/** 裝置本地時間 HH:mm */
export const fmtHm = (ms: number) => { const d = new Date(ms); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
/** 時間文字：同一天只寫 HH:mm，隔天加「明天」，更遠的寫月／日 */
export function fmtWhen(ms: number, now: number) {
  const d = new Date(ms), n = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(n)) / 86_400_000);
  const hm = fmtHm(ms);
  return diff <= 0 ? hm : diff === 1 ? `明天 ${hm}` : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
/** 表定開始已到、伺服器還沒確認開始：顯示「魚群快到了」。太久沒確認才清掉。 */
export function nextPendingText(at: number, now: number): string {
  const late = now - at;
  return late >= 0 && late <= NEXT_PENDING_MS ? '魚群快到了' : '';
}
/** 頂端細條（沒有湧現進行時）：15 分鐘內才有字。種類知道就寫「下一波 22:00 巨物出沒」，不知道寫「下一波魚群 20:40」。
 *  本機時鐘若比伺服器快、表定時間已到但開始事件還沒到：不要空白，改寫「魚群快到了」。now 請傳已對過伺服器時間的時鐘（有偏移才調）。 */
export function nextStripText(n: SurgeNext | null, now: number): string {
  if (!n) return '';
  const left = n.at - now;
  if (left > NEXT_STRIP_MS) return '';
  if (left <= 0) return nextPendingText(n.at, now);
  return n.kind ? `下一波 ${fmtHm(n.at)} ${SURGE_KIND_NAME[n.kind]}` : `下一波魚群 ${fmtHm(n.at)}`;
}
/** 圖鑑頂端的一行（不佔固定畫面）：「下一波魚群約 20:40（巨物出沒）」；不知道＝空字串；剛過表定、尚未確認開始＝「魚群快到了」 */
export function nextInfoText(n: SurgeNext | null, now: number): string {
  if (!n) return '';
  if (n.at <= now) return nextPendingText(n.at, now);
  return `下一波魚群約 ${fmtWhen(n.at, now)}${n.kind ? `（${SURGE_KIND_NAME[n.kind]}）` : ''}`;
}

/** 公開 API 的 now／serverTime（unix ms）相對本機時鐘的偏移；不是合理的伺服器時間＝0。 */
export function surgeClockOffset(serverTime: unknown, clientNow: number): number {
  const st = Number(serverTime);
  if (!Number.isFinite(st) || st < 1_000_000_000_000) return 0;
  const off = st - clientNow;
  if (!Number.isFinite(off) || Math.abs(off) > 86_400_000) return 0;
  return off;
}
let clockOff = 0;
/** 記住最近一次有效的伺服器時鐘偏移（給廣場細條用）。無效值不動。 */
export function applySurgeClock(serverTime: unknown, clientNow = Date.now()): number {
  const st = Number(serverTime);
  if (!Number.isFinite(st) || st < 1_000_000_000_000 || Math.abs(st - clientNow) > 86_400_000) return clockOff;
  clockOff = st - clientNow;
  return clockOff;
}
export const getSurgeClockOffset = () => clockOff;
export const setSurgeClockOffset = (ms: number) => { clockOff = Number.isFinite(ms) ? ms : 0; };
/** 本機現在＋已記住的伺服器偏移；沒有偏移就等於 Date.now() */
export const surgeClockNow = (now = Date.now()) => now + clockOff;

/** 目前在伺服器那頭的下一波（給圖鑑讀；舊伺服器＝null） */
let nextWave: SurgeNext | null = null;
export const getNextWave = () => nextWave;
export const setNextWave = (n: SurgeNext | null) => { nextWave = n; };

/** 開始畫面：HTTP /s/plaza/fish-surge/next 的內容。active／startAt／endAt 是後來加的，舊伺服器沒有。 */
export type SurgeNextInfo = {
  next: SurgeNext | null;
  slots: { hm: string; kind: SurgeKind | 0 }[];
  /** 目前有魚群（預告中或進行中）；舊伺服器沒這個欄位＝false */
  active?: boolean;
  kind?: SurgeKind | 0;
  startAt?: number;
  endAt?: number;
  left?: number;
  max?: number;
  /** 伺服器 unix ms（公開 API 的 now）；沒有或格式不對＝undefined */
  serverTime?: number;
};
export function normNextInfo(o: unknown): SurgeNextInfo | null {
  if (!o || typeof o !== 'object') return null;
  const nx = normNext(g(o, 'nextAt'), g(o, 'nextKind'));
  if (nx === undefined) return null; // 欄位不對＝不是這支 API
  const raw = g(o, 'goldenSlots');
  const slots: SurgeNextInfo['slots'] = [];
  if (Array.isArray(raw)) {
    for (const x of raw) {
      const at = num(g(x, 'at')), time = String(g(x, 'time') ?? '');
      const hm = at > 0 ? fmtHm(at) : /^\d{1,2}:\d{2}$/.test(time) ? time : '';
      const k = num(g(x, 'kind'), -1);
      if (hm) slots.push({ hm, kind: k === 1 || k === 2 || k === 3 ? k : 0 });
    }
    slots.sort((a, b) => a.hm.localeCompare(b.hm));
  }
  const ck = num(g(o, 'kind'), 0);
  const rawNow = g(o, 'now') ?? g(o, 'serverTime');
  const st = num(rawNow);
  return {
    next: nx, slots,
    active: !!g(o, 'active'),
    kind: ck === 1 || ck === 2 || ck === 3 ? ck : 0,
    startAt: num(g(o, 'startAt')),
    endAt: num(g(o, 'endAt')),
    left: g(o, 'left') == null ? undefined : num(g(o, 'left')),
    max: g(o, 'max') == null ? undefined : num(g(o, 'max')),
    serverTime: st >= 1_000_000_000_000 ? st : undefined,
  };
}
/** 正在發生／快到了的副標：head 一定顯示，remain 是「・剩12分」或「・快結束」（窄螢幕可拿掉）。沒有進行中＝null（舊伺服器也是）。 */
export function startCardLiveParts(info: SurgeNextInfo | null, now: number): { head: string; remain: string } | null {
  if (!info?.active) return null;
  const kind = info.kind;
  if (kind !== 1 && kind !== 2 && kind !== 3) return null;
  const name = SURGE_KIND_NAME[kind];
  const startAt = info.startAt ?? 0;
  const endAt = info.endAt ?? 0;
  if (startAt > now) return { head: `魚群快來了・${name}`, remain: '' };
  if (endAt <= now || (info.left != null && info.left <= 0)) return null;
  const mins = Math.floor((endAt - now) / 60_000);
  return { head: `魚群來了！${name}`, remain: mins >= 1 ? `・剩${mins}分` : '・快結束' };
}
/** 該重抓的時間點（由早到晚）：下一波的預告（nextAt − 60s）、開始（nextAt）；進行中再加開始／剩不到 1 分鐘／結束。沒有＝空陣列 */
export function startCardRefreshTimes(info: SurgeNextInfo | null, now: number): number[] {
  const pts: number[] = [];
  const add = (t: number) => { if (t > now) pts.push(t); };
  if (info?.active) {
    const startAt = info.startAt ?? 0, endAt = info.endAt ?? 0;
    add(startAt);
    if (startAt <= now) {
      add(endAt - 60_000);
      add(endAt);
    }
  }
  const nextAt = info?.next?.at ?? 0;
  if (nextAt > 0) {
    add(nextAt - SURGE_WARN_MS);
    add(nextAt);
  }
  pts.sort((a, b) => a - b);
  return pts.filter((t, i) => i === 0 || t !== pts[i - 1]);
}
/** 下一次該重抓的時間（startCardRefreshTimes 裡最早的）；沒有＝0 */
export function startCardRefreshAt(info: SurgeNextInfo | null, now: number): number {
  return startCardRefreshTimes(info, now)[0] ?? 0;
}
/** 釣魚卡副標第一行：魚群進行中／預告中優先；否則種類知道就「下一波 22:00 巨物出沒」，不知道寫「下一波魚群 20:40」；表定已到但還沒確認開始＝「魚群快到了」；沒有下一波／過太久＝空字串（畫面改回「直達廣場碼頭」） */
export function startCardNextText(info: SurgeNextInfo | null, now: number): string {
  const live = startCardLiveParts(info, now);
  if (live) return live.head + live.remain;
  if (!info?.next) return '';
  if (info.next.at <= now) return nextPendingText(info.next.at, now);
  return info.next.kind ? `下一波 ${fmtWhen(info.next.at, now)} ${SURGE_KIND_NAME[info.next.kind]}` : `下一波魚群 ${fmtWhen(info.next.at, now)}`;
}
/** 釣魚卡副標第二行（夠寬才顯示）：「每天 20:00 大魚覓食・22:00 巨物出沒」；時段從伺服器來，不寫死 */
export function startCardSlotsText(info: SurgeNextInfo | null): string {
  if (!info?.slots.length) return '';
  return `每天 ${info.slots.map(s => (s.kind ? `${s.hm} ${SURGE_KIND_NAME[s.kind]}` : `${s.hm} 魚群`)).join('・')}`;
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

/** 細條一段：desc 不夠寬可省略，time（倒數／開始時刻）必須整段看得見。 */
export type SurgeHudSeg = { desc: string; time: string };
/** 預告或進行中的一場 → 說明＋倒數；結束＝null。compact＝不加效果短語。 */
export function surgeHudSeg(s: SurgeState, now: number, compact = false): SurgeHudSeg | null {
  const ph = surgePhaseAt(s, now);
  if (ph === 'over') return null;
  const fx = compact ? '' : `（${SURGE_KIND_EFFECT[s.kind]}）`;
  const stock = ph === 'on' ? `　魚群 ${s.left}／${s.max}` : '';
  const desc = `${SURGE_KIND_NAME[s.kind]}${fx}・${s.place || '海上'}${stock}`;
  const time = ph === 'warn' ? `${fmtSurgeClock(s.startAt - now)} 後開始` : `剩 ${fmtSurgeClock(s.endAt - now)}`;
  return { desc, time };
}
/** 頂端提示列文字（測試／無 DOM 時用）。compact＝窄畫面，不加效果短語。 */
export function surgeHudText(s: SurgeState, now: number, compact = false): string {
  const p = surgeHudSeg(s, now, compact);
  return p ? `${p.desc}　${p.time}` : '';
}
/** 並存的各場（手動＋排程）都拆成 desc＋time，兩場以上自動 compact。 */
export function surgeHudManySegs(list: readonly SurgeState[], now: number): SurgeHudSeg[] {
  const live = list.filter(s => surgePhaseAt(s, now) !== 'over');
  const compact = live.length > 1;
  const out: SurgeHudSeg[] = [];
  for (const s of live) { const p = surgeHudSeg(s, now, compact); if (p) out.push(p); }
  return out;
}
/** 下一波細條：時刻（HH:mm）放到 time，其餘當可省略的說明；「魚群快到了」沒有獨立時刻。 */
export function nextStripSeg(n: SurgeNext | null, now: number): SurgeHudSeg | null {
  const t = nextStripText(n, now);
  if (!t) return null;
  const m = t.match(/(\d{1,2}:\d{2})/);
  if (!m || m.index == null) return { desc: t, time: '' };
  const time = m[1];
  const desc = `${t.slice(0, m.index)}${t.slice(m.index + time.length)}`.replace(/\s+/g, ' ').trim();
  return { desc, time };
}

/** 在範圍內（用餌的位置；這裡用船／人的位置當近似，給提示用） */
export const inSurge = (s: SurgeState | null, x: number, z: number) => !!s && Math.hypot(x - s.x, z - s.z) <= s.r;

/**
 * 預告公告：照實際離開始的時間講。排程預告 1 分鐘 →「約 1 分鐘後」；
 * 手動叫出只預告 5 秒 →「約 5 秒後」；不到 3 秒 →「即將開始」。
 */
export function surgeWarnLeadText(leadMs: number) {
  const sec = Math.ceil(leadMs / 1000);
  if (sec < 3) return '即將開始';
  if (sec <= 15) return `約 ${sec} 秒後`;
  if (sec < 90) return '約 1 分鐘後';
  return `約 ${Math.round(sec / 60)} 分鐘後`;
}
export function surgeWarnMsg(s: SurgeState, now = Date.now()) {
  return `魚群湧現預告：「${SURGE_KIND_NAME[s.kind]}」${surgeWarnLeadText(s.startAt - now)}在${s.place || '海上'}出現${s.near ? '（岸上也拋得到）' : ''}，雷達上有標記`;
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
  if (reason === 'golden') return `「${name}」先收了，固定時段的魚群馬上就來`;
  return `「${name}」的魚群散了，這次湧現結束`;
}
