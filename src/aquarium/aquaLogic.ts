/**
 * 我的水族箱（第一階段：自己養）— 純邏輯（不碰 DOM／WebGL，可以在測試裡跑）。
 * 伺服器：PlazaAquarium.cs（存魚、容量、餵食日）；留下來養走廣場 hub AquaKeep，其他走 HTTP /s/aqua。
 * 魚不會死：幾天沒餵只影響外觀（2 天起游慢、燈變暗；4 天起躲到缸底後面）。
 */
export type AquaFish = { id: number; sp: string; name: string; tier: number; kg: number; gold: boolean; val: number; at: number; price: number };
export type AquaDeal = { id: number; sp: string; name: string; kg: number; gold: boolean; price: number; pricePerKg: number; at: number };
export type AquaPayout = { id: number; pay: number; at: number };
/** 伺服器沒回 caps 時的預設：8 → 12 → 16 → 32 → 48 尾（舊伺服器會回自己的 [8, 12, 16]，照舊只有三級） */
export const DEFAULT_CAPS = [8, 12, 16, 32, 48] as const;
export type Aqua = { lv: number; cap: number; caps: number[]; upCost: number[]; fed: string; today: string; hungry: number; wait: number; fish: AquaFish[] };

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
    fish.push({ id, sp, name: String(g(f, 'name') ?? sp), tier: Math.max(0, Math.min(3, num(g(f, 'tier')))), kg: Math.max(0, num(g(f, 'kg'))), gold: g(f, 'gold') === true || g(f, 'Gold') === true, val: Math.max(0, num(g(f, 'val'))), at: num(g(f, 'at')), price: Math.max(0, Math.floor(num(g(f, 'price')))) });
  }
  const caps = nums(g(x, 'caps'));
  return {
    lv: Math.max(0, num(g(x, 'lv'))), cap: Math.max(0, num(g(x, 'cap'), caps[0] ?? 8)), caps: caps.length ? caps : [...DEFAULT_CAPS],
    upCost: nums(g(x, 'upCost')), fed: String(g(x, 'fed') ?? ''), today: String(g(x, 'today') ?? ''), hungry: Math.max(0, num(g(x, 'hungry'))), wait: Math.max(0, num(g(x, 'wait'))), fish,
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
export const PRICE_MIN = 1, PRICE_MAX = 99_999_999;
export function normPrice(v: unknown): number | null {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= PRICE_MIN && n <= PRICE_MAX ? n : null;
}
export function pricePerKg(price: number, kg: number) {
  if (!(kg > 0) || !(price > 0)) return 0;
  return Math.round(price / kg);
}
export function normDeal(x: unknown): AquaDeal | null {
  if (!x || typeof x !== 'object') return null;
  const id = num(g(x, 'id'), -1), sp = String(g(x, 'sp') ?? '');
  const price = Math.floor(num(g(x, 'price')));
  if (id <= 0 || !sp || price <= 0) return null;
  const kg = Math.max(0, num(g(x, 'kg')));
  const per = num(g(x, 'pricePerKg'));
  return { id, sp, name: String(g(x, 'name') ?? sp), kg, gold: g(x, 'gold') === true || g(x, 'Gold') === true, price, pricePerKg: per > 0 ? per : pricePerKg(price, kg), at: num(g(x, 'at')) };
}
export function normPayout(x: unknown): AquaPayout | null {
  if (!x || typeof x !== 'object') return null;
  const id = num(g(x, 'id'), -1), pay = Math.floor(num(g(x, 'pay')));
  if (id <= 0 || pay <= 0) return null;
  return { id, pay, at: num(g(x, 'at')) };
}
export function dealWhen(at: number) {
  if (!(at > 0)) return '';
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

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
  cooldown: '再等一下才能餵',
  bad_price: '售價要在 $1 到 $99,999,999 之間',
  not_listed: '這尾還沒上架',
  price_changed: '售價剛改過，請再看一次',
  own: '不能買自己的魚',
};
/** wait＝冷卻還剩幾秒（伺服器 cooldown 會帶）；舊伺服器的 fed_today 仍顯示「今天已經餵過了」 */
export const aquaErrText = (err: unknown, fallback = '現在不能這樣做', wait?: number) => {
  if (String(err) === 'cooldown' && wait != null && wait > 0) return `再等 ${Math.ceil(wait)} 秒才能餵`;
  return ERR[String(err ?? '')] ?? fallback;
};

/** 餵食：蚵仔肉（每天免費額度）優先，沒有就蝦仔餌；都沒有＝null */
export function feedPick(oysterLeft: number, shrimp: number): 'oyster' | 'shrimp' | null {
  return oysterLeft > 0 ? 'oyster' : shrimp > 0 ? 'shrimp' : null;
}
export const FEED_NAME = { oyster: '蚵仔肉', shrimp: '蝦仔餌' } as const;
/** 兩次餵食最短間隔（秒）；跟伺服器 PlazaAquarium.FeedCoolMs 同一個數字 */
export const FEED_COOL_S = 30;
/** 蚵仔肉每天免費額度（跟出海釣魚共用）；跟 fishLogic.FISH.oysterPerDay 同一個數字 */
export const OYSTER_DAY = 20;

export type FeedHint = { btn: string; note: string; disabled: boolean };
/** 餵食鈕文字＋旁邊一直顯示的說明（有幾個餌、隨時可餵、冷卻秒數、沒有時哪裡取得） */
export function feedHint(o: { oyster: number; shrimp: number; hasFish: boolean; waitS?: number }): FeedHint {
  const stock = `現在有蚵仔肉 ${Math.max(0, o.oyster)} 塊、蝦仔餌 ${Math.max(0, o.shrimp)} 個。`;
  const how = '用 1 個蚵仔肉或蝦仔餌餵整缸，每天第一次餵會讓魚恢復精神，之後可以再餵來看魚搶食。';
  const get = `蚵仔肉每天有 ${OYSTER_DAY} 塊免費額度（跟出海釣魚共用），蝦仔餌在雜貨店可以買。`;
  if (!o.hasFish) return { btn: '餵食', note: `${how}${stock}魚缸裡還沒有魚。`, disabled: true };
  const waitS = Math.max(0, Math.ceil(o.waitS ?? 0));
  if (waitS > 0) return { btn: `再等 ${waitS} 秒`, note: `${how}${stock}`, disabled: true };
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
export type TankDims = { readonly w: number; readonly h: number; readonly d: number; readonly sand: number; readonly wall: number };
/**
 * 3D 缸依擴充等級變大：lv 0～2（含舊伺服器、沒有等級）維持原本大小；lv 3 寬與深 ×1.4；lv 4 寬與深 ×1.8。高度不變。
 * 只影響自己的水族箱 3D 與看別人的缸（hallSee）用的 3D；廣場水族館的展示缸模型不變。
 */
export const TANK_SCALE_LV3 = 1.4, TANK_SCALE_LV4 = 1.8;
export function tankScaleForLv(lv: unknown): number {
  const n = Number(lv);
  if (!Number.isFinite(n)) return 1;
  return n >= 4 ? TANK_SCALE_LV4 : n >= 3 ? TANK_SCALE_LV3 : 1;
}
export function tankForLv(lv: unknown): TankDims {
  const k = tankScaleForLv(lv);
  return k === 1 ? TANK : { w: TANK.w * k, h: TANK.h, d: TANK.d * k, sand: TANK.sand, wall: TANK.wall };
}
/** 這麼長的魚，身體中心可以去的範圍（半寬；y 從缸底起算的最低／最高） */
export function swimBox(len: number, t: TankDims = TANK) {
  const m = Math.max(0.12, len * 0.55);
  return { hx: t.w / 2 - m, hz: t.d / 2 - Math.max(0.12, len * 0.3), y0: t.sand + Math.max(0.1, len * 0.18), y1: t.h - Math.max(0.15, len * 0.2) };
}
/** 隨機下一個游動目標（rng 0～1）；hide＝躲到缸底後面 */
export function swimTarget(len: number, rng: () => number, hide: boolean, t: TankDims = TANK) {
  const b = swimBox(len, t);
  if (hide) return { x: (rng() * 2 - 1) * b.hx * 0.85, y: b.y0 + (b.y1 - b.y0) * 0.08 * rng(), z: -b.hz * (0.75 + 0.25 * rng()) };
  return { x: (rng() * 2 - 1) * b.hx, y: b.y0 + (b.y1 - b.y0) * rng(), z: (rng() * 2 - 1) * b.hz };
}
/** 游速（公尺／秒）：大魚游得比較快但相對身長比較慢；hunger 倍率 */
export const swimSpeed = (len: number, k = 1) => (0.25 + len * 0.35) * k;

/** 全景鏡頭距離範圍（公尺）、跟拍預設距離與縮放倍率、俯仰範圍 */
export const CAM = {
  full: 13.5, min: 2.5, max: 22, followK: 2.6, followMin: 0.75,
  /** 俯仰（弧度）：負＝從下方看、正＝從上方看 */
  pitchMin: -0.6, pitchMax: 1.35,
  /** 水平／垂直拖曳靈敏度（一樣） */
  sens: 0.008,
  /** 跟拍距離＝followDist × 倍率 */
  followZoomMin: 0.45, followZoomMax: 2.5,
  /** 鏡頭最低要高過沙面多少（公尺），避免穿進沙地 */
  sandClear: 0.08,
} as const;
export const followDist = (len: number) => Math.max(CAM.followMin, len * CAM.followK);
export const clampPitch = (p: number) => Math.max(CAM.pitchMin, Math.min(CAM.pitchMax, p));
export const clampDist = (d: number) => Math.max(CAM.min, Math.min(CAM.max, d));
export const clampFollowZoom = (z: number) => Math.max(CAM.followZoomMin, Math.min(CAM.followZoomMax, z));
/** 跟拍實際距離：以 followDist 為預設，再乘縮放倍率 */
export const followCamDist = (len: number, zoom = 1) => Math.max(CAM.followMin, followDist(len) * clampFollowZoom(zoom));
/**
 * 全景預設距離：讓整個缸（含底座）剛好完整入鏡，四周只留一點邊。
 * aspect＝畫布寬／高；直向手機以前固定 13.5 m，缸左右被裁掉、上下卻空一大片深色。
 * 依預設角度（yaw 0、pitch 0.12）算缸 8 個角投影後的範圍，取剛好不超出 margin 的最近距離。
 */
export function fitFullDist(aspect: number, fovDeg = 48, margin = 0.94, t: TankDims = TANK): number {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  const th = Math.tan(fovDeg * Math.PI / 360);
  const pitch = 0.12, cy = t.h / 2;
  const corners: CamVec[] = [];
  for (const x of [-t.w / 2, t.w / 2]) for (const y of [-t.wall, t.h]) for (const z of [-t.d / 2, t.d / 2]) corners.push({ x, y, z });
  const fits = (dist: number) => {
    // 鏡頭座標：往前 f、往上 u；yaw 0 時 right = +x
    const py = Math.max(sandFloorY(), cy + Math.sin(pitch) * dist), pz = Math.cos(pitch) * dist;
    let fl = -Math.sin(pitch) * dist, ff = -Math.cos(pitch) * dist;
    const n = Math.hypot(fl, ff) || 1; fl /= n; ff /= n;
    // up = right × forward 的相反方向整理：u = (0, -ff, fl)
    const uy = -ff, uz = fl;
    for (const c of corners) {
      const vx = c.x, vy = c.y - py, vz = c.z - pz;
      const depth = vy * fl + vz * ff;
      if (depth <= 0.01) return false;
      const sx = vx / (depth * th * a), sy = (vy * uy + vz * uz) / (depth * th);
      if (Math.abs(sx) > margin || Math.abs(sy) > margin) return false;
    }
    return true;
  };
  let lo = 1, hi = 80;
  if (fits(lo)) return lo;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
  return hi;
}
/** 沙面高度＋一點空隙：鏡頭 y 不得低於此 */
export const sandFloorY = (clear = CAM.sandClear) => TANK.sand + clear;

export type CamVec = { x: number; y: number; z: number };
/**
 * 球座標偏移（全景、跟拍同一套）：yaw 繞鉛垂軸、pitch 俯仰，dist 為距離。
 * x = sin(yaw) cos(pitch) dist，y = sin(pitch) dist，z = cos(yaw) cos(pitch) dist。
 */
export function orbitOffset(yaw: number, pitch: number, dist: number): CamVec {
  const cp = Math.cos(pitch);
  return { x: Math.sin(yaw) * cp * dist, y: Math.sin(pitch) * dist, z: Math.cos(yaw) * cp * dist };
}
/** 鏡頭位置＝注視點＋球座標偏移；y 低於沙面時夾在沙面上（不穿過缸底）。 */
export function orbitCam(target: CamVec, yaw: number, pitch: number, dist: number, floorY = sandFloorY()): CamVec {
  const o = orbitOffset(yaw, pitch, dist);
  return { x: target.x + o.x, y: Math.max(floorY, target.y + o.y), z: target.z + o.z };
}

/** 列表排序：巨物、傳說先，同級大的先 */
export const aquaOrder = (fish: readonly AquaFish[]) => [...fish].sort((a, b) => b.tier - a.tier || b.kg - a.kg || a.id - b.id);
export const TIER_NAME = ['普通', '稀有', '傳說', '巨物'];
/** 清單分區（跟釣魚圖鑑同順序）：普通→稀有→傳說→巨物；區內金色先、再重的先；沒有魚的分區不出現 */
export type AquaGroup = { tier: number; name: string; fish: AquaFish[] };
export function aquaGroups(fish: readonly AquaFish[]): AquaGroup[] {
  const out: AquaGroup[] = [];
  for (let t = 0; t < TIER_NAME.length; t++) {
    const fs = fish.filter(f => f.tier === t).sort((a, b) => Number(b.gold) - Number(a.gold) || b.kg - a.kg || a.id - b.id);
    if (fs.length) out.push({ tier: t, name: TIER_NAME[t], fish: fs });
  }
  return out;
}
/** 銘牌文字（真名、公斤、金色） */
export const plateText = (f: AquaFish) => `${f.gold ? '金色 ' : ''}${f.name}・${fmtKg(f.kg)} kg`;

/**
 * 伺服器 UpCost 是「還沒買的下一級起」的價錢，不是依 lv 對位的完整表。
 * 例：lv=0 容量 8 → [8000, 20000, 50000, 120000]；lv=1 容量 12 → [20000, 50000, 120000]；lv=2 容量 16 → [50000, 120000]；
 * lv=3 容量 32 → [120000]；lv=4 已滿（48 尾）→ []。舊伺服器最多到 lv=2，回的 caps 只有三級，lv=2 就是已滿。
 * 取下一級價錢要用 upCost[0]，不能用 upCost[lv]（第二段會拿到空的，按鈕失效）。
 */
export type ExpandOffer =
  | { kind: 'max'; btn: string; disabled: true }
  | { kind: 'need'; btn: string; disabled: true; cost: number; toLv: number; toCap: number }
  | { kind: 'ok'; btn: string; disabled: false; cost: number; toLv: number; toCap: number };
export function expandOffer(a: Pick<Aqua, 'lv' | 'cap' | 'caps' | 'upCost'>, money: number): ExpandOffer {
  const toLv = a.lv + 1;
  const cost = a.upCost[0];
  const toCap = a.caps[toLv];
  if (a.lv >= a.caps.length - 1 || cost == null || toCap == null) return { kind: 'max', btn: '已達上限', disabled: true };
  if (money < cost) return { kind: 'need', btn: `需要 ${fmtMoney(cost)}`, disabled: true, cost, toLv, toCap };
  return { kind: 'ok', btn: `擴充到 ${toCap} 尾（${fmtMoney(cost)}）`, disabled: false, cost, toLv, toCap };
}
export const expandConfirmText = (o: { cost: number; toCap: number }) => `花 ${fmtMoney(o.cost)} 把魚缸擴充到 ${o.toCap} 尾？`;
