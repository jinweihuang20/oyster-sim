/**
 * 我的水族箱（第一階段：自己養）— 純邏輯（不碰 DOM／WebGL，可以在測試裡跑）。
 * 伺服器：PlazaAquarium.cs（存魚、容量、餵食日）；留下來養走廣場 hub AquaKeep，其他走 HTTP /s/aqua。
 * 魚不會死：幾天沒餵只影響外觀（2 天起游慢、燈變暗；4 天起躲到缸底後面）。
 */
export type AquaFish = { id: number; sp: string; name: string; tier: number; kg: number; gold: boolean; val: number; at: number };
export type Aqua = { lv: number; cap: number; caps: number[]; upCost: number[]; fed: string; today: string; hungry: number; fish: AquaFish[] };

const g = (o: any, k: string) => o?.[k] ?? o?.[k[0].toUpperCase() + k.slice(1)];
const num = (v: unknown, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const nums = (v: unknown) => Array.isArray(v) ? v.map(x => num(x)).filter(x => x > 0) : [];

/** 伺服器格式 → 本機格式；格式不對回 null（不要把畫面清空） */
export function normAqua(x: unknown): Aqua | null {
  if (!x || typeof x !== 'object') return null;
  const fishRaw = g(x, 'fish');
  if (!Array.isArray(fishRaw)) return null;
  const fish: AquaFish[] = [];
  for (const f of fishRaw) {
    const id = num(g(f, 'id'), -1), sp = String(g(f, 'sp') ?? '');
    if (id <= 0 || !sp) continue;
    fish.push({ id, sp, name: String(g(f, 'name') ?? sp), tier: Math.max(0, Math.min(3, num(g(f, 'tier')))), kg: Math.max(0, num(g(f, 'kg'))), gold: g(f, 'gold') === true, val: Math.max(0, num(g(f, 'val'))), at: num(g(f, 'at')) });
  }
  const caps = nums(g(x, 'caps'));
  return {
    lv: Math.max(0, num(g(x, 'lv'))), cap: Math.max(0, num(g(x, 'cap'), caps[0] ?? 8)), caps: caps.length ? caps : [8, 12, 16],
    upCost: nums(g(x, 'upCost')), fed: String(g(x, 'fed') ?? ''), today: String(g(x, 'today') ?? ''), hungry: Math.max(0, num(g(x, 'hungry'))), fish,
  };
}

/** 幾天沒餵的外觀：speed＝游速倍率、dim＝燈光暗多少（0～1）、hide＝躲起來 */
export type HungerLook = { speed: number; dim: number; hide: boolean; text: string };
export function hungerLook(hungry: number, hasFish = true): HungerLook {
  if (!hasFish || hungry < 2) return { speed: 1, dim: 0, hide: false, text: '' };
  if (hungry < 4) return { speed: 0.55, dim: 0.3, hide: false, text: `${hungry} 天沒餵，魚好像有點餓` };
  return { speed: 0.3, dim: 0.42, hide: true, text: `${hungry} 天沒餵，魚餓到躲起來了，餵一次就會出來` };
}

/** 釣獲提示「留下來養」等多久自動放進魚獲：金色／傳說／巨物稍長 */
export const KEEP_WAIT_S = 10, KEEP_WAIT_BIG_S = 16;
export const keepWaitS = (f: { tier: number; gold: boolean }) => (f.gold || f.tier >= 2 ? KEEP_WAIT_BIG_S : KEEP_WAIT_S);
export const fmtMoney = (n: number) => `$${Math.round(n).toLocaleString('zh-TW')}`;
export const keepBtnText = (val: number) => `留下來養（放棄約 ${fmtMoney(val)}）`;
export const fmtKg = (kg: number) => kg.toFixed(kg < 10 ? 2 : 1);

/** 留下來養能不能按：沒連線、舊伺服器、滿缸時只給「放進魚獲」並說明 */
export type KeepGate = { ok: true } | { ok: false; why: string };
export function keepGate(o: { online: boolean; oldServer: boolean; aqua: Aqua | null }): KeepGate {
  if (o.oldServer) return { ok: false, why: '伺服器還沒開放水族箱' };
  if (!o.online) return { ok: false, why: '連上廣場才能養' };
  if (o.aqua && o.aqua.fish.length >= o.aqua.cap) return { ok: false, why: '魚缸滿了，先放生或擴充' };
  return { ok: true };
}

const ERR: Record<string, string> = {
  full: '魚缸滿了，先放生或擴充', gone: '這尾已經不在魚獲裡了', slow: '太快了，等一下再試', not_joined: '還沒連上廣場',
  old_server: '伺服器還沒開放水族箱', offline: '還沒連上線', fed_today: '今天已經餵過了', empty: '魚缸裡還沒有魚',
  bad_item: '這個不能拿來餵', max: '已經擴充到最大了', bad_lv: '擴充狀態變了，重新整理再試', money: '錢不夠',
};
export const aquaErrText = (err: unknown, fallback = '現在不能這樣做') => ERR[String(err ?? '')] ?? fallback;

/** 餵食：蚵仔肉（每天免費額度）優先，沒有就蝦仔餌；都沒有＝null */
export function feedPick(oysterLeft: number, shrimp: number): 'oyster' | 'shrimp' | null {
  return oysterLeft > 0 ? 'oyster' : shrimp > 0 ? 'shrimp' : null;
}
export const FEED_NAME = { oyster: '蚵仔肉', shrimp: '蝦仔餌' } as const;
/** 蚵仔肉每天免費額度（跟出海釣魚共用）；跟 fishLogic.FISH.oysterPerDay 同一個數字 */
export const OYSTER_DAY = 20;

export type FeedHint = { btn: string; note: string; disabled: boolean };
/** 餵食鈕文字＋旁邊一直顯示的說明（有幾個餌、一天一次、沒有時哪裡取得、今天餵過下次何時） */
export function feedHint(o: { oyster: number; shrimp: number; fedToday: boolean; hasFish: boolean }): FeedHint {
  const stock = `現在有蚵仔肉 ${Math.max(0, o.oyster)} 塊、蝦仔餌 ${Math.max(0, o.shrimp)} 個。`;
  const how = '用 1 個蚵仔肉或蝦仔餌餵整缸，一天一次。';
  const get = `蚵仔肉每天有 ${OYSTER_DAY} 塊免費額度（跟出海釣魚共用），蝦仔餌在雜貨店可以買。`;
  const next = '今天已經餵過了，下次可以餵是台北時間明天 0:00。';
  if (!o.hasFish) return { btn: '餵食', note: `${how}${stock}魚缸裡還沒有魚。`, disabled: true };
  if (o.fedToday) return { btn: '今天餵過了', note: `${how}${stock}${next}`, disabled: true };
  const pick = feedPick(o.oyster, o.shrimp);
  if (!pick) return { btn: '需要蚵仔肉或蝦仔餌', note: `${how}${stock}${get}`, disabled: true };
  return { btn: `餵食（用 1 個${FEED_NAME[pick]}）`, note: `${how}${stock}`, disabled: false };
}

const platesKey = () => (typeof __PREVIEW__ !== 'undefined' && __PREVIEW__ ? 'preview:' : '') + 'aquaPlates';
/** 顯示名牌開關（預設關：全景不顯示，跟拍只顯示那一尾） */
export function loadPlatesOn(): boolean {
  try { return localStorage.getItem(platesKey()) === '1'; } catch { return false; }
}
export function savePlatesOn(on: boolean) {
  try { localStorage.setItem(platesKey(), on ? '1' : '0'); } catch { /* */ }
}

/**
 * 超大型展示缸（公尺；固定大小，像水族館的大缸）：最大的魚（fishLenM 上限 2.2 m）照真實比例也游得開。
 * 所有魚照真實比例（fishLenM），不另外縮小。
 */
export const TANK = { w: 12, h: 5, d: 6, sand: 0.4, wall: 0.15 } as const;
/** 這麼長的魚，身體中心可以去的範圍（半寬；y 從缸底起算的最低／最高） */
export function swimBox(len: number) {
  const m = Math.max(0.12, len * 0.55);
  return { hx: TANK.w / 2 - m, hz: TANK.d / 2 - Math.max(0.12, len * 0.3), y0: TANK.sand + Math.max(0.1, len * 0.18), y1: TANK.h - Math.max(0.15, len * 0.2) };
}
/** 隨機下一個游動目標（rng 0～1）；hide＝躲到缸底後面 */
export function swimTarget(len: number, rng: () => number, hide: boolean) {
  const b = swimBox(len);
  if (hide) return { x: (rng() * 2 - 1) * b.hx * 0.85, y: b.y0 + (b.y1 - b.y0) * 0.08 * rng(), z: -b.hz * (0.75 + 0.25 * rng()) };
  return { x: (rng() * 2 - 1) * b.hx, y: b.y0 + (b.y1 - b.y0) * rng(), z: (rng() * 2 - 1) * b.hz };
}
/** 游速（公尺／秒）：大魚游得比較快但相對身長比較慢；hunger 倍率 */
export const swimSpeed = (len: number, k = 1) => (0.25 + len * 0.35) * k;

/** 全景鏡頭距離範圍（公尺）、跟拍時離魚多遠 */
export const CAM = { full: 13.5, min: 2.5, max: 22, followK: 2.6, followMin: 0.75 } as const;
export const followDist = (len: number) => Math.max(CAM.followMin, len * CAM.followK);

/** 列表排序：巨物、傳說先，同級大的先 */
export const aquaOrder = (fish: readonly AquaFish[]) => [...fish].sort((a, b) => b.tier - a.tier || b.kg - a.kg || a.id - b.id);
export const TIER_NAME = ['普通', '稀有', '傳說', '巨物'];
/** 銘牌文字（真名、公斤、金色） */
export const plateText = (f: AquaFish) => `${f.gold ? '金色 ' : ''}${f.name}・${fmtKg(f.kg)} kg`;
