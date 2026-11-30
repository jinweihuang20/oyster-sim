import { ODD } from '../shop/oddities';
import type { AchSave } from '../meta/achievements';
import { comboHasFood, COMBO_TOTAL } from '../cook/combo';

export const SAVE_V = 3;
export const LIFE_KEYS = ['opened', 'inBowl', 'missed', 'wasteShells', 'cracked', 'perfects', 'abandoned', 'stabs', 'steals', 'caught', 'meatHits', 'shellHits', 'hitsTaken', 'blocks', 'reflects', 'lost', 'bestCombo'] as const;
export type Life = Record<typeof LIFE_KEYS[number], number>;
/** 食材一批：id、數量、取得時間（ms，算保存期限）、品質（1＝完整） */
export type FoodBatch = { id: string; n: number; at: number; q?: number };
export type Save = {
  v: number; dex: number[]; odd: number[]; best: number; money: number; days: number; queen: number; life: Life;
  titles: Record<string, number>; shop: { owned: string[]; equipped: Record<string, string> };
  evClaim?: string[]; svClaim?: number[]; seat?: string; bonusDay?: string; bonusN?: number; streakDay?: number;
  lastBonusDay?: string; lastSeen?: string; retDay?: string; tutDone?: number; locs?: string[]; loc?: string;
  name?: string; locSeen?: string[]; gear?: Record<string, boolean>; radioSt?: number; ach?: AchSave;
  redeemed: string[]; meds: Record<string, number>; trial?: { id: string; left: number }; equip?: Record<string, string>;
  namePrompted?: number; tpv?: number; legendDry?: number; legendN?: number;
  /** 生涯玩法收入（工寮／廣場收工、死鬥獎金）；不含禮物／簽到／成就金 */
  earn: number;
  /** 週榜頒獎台紀錄（伺服器 /s/me 的 podium，只增不減） */
  podium?: { n: number; wins: number; best: number };
  /** 釣魚成就紀錄 id（伺服器 /s/me 的 fish，只增不減） */
  fishAch?: string[];
  /** 生涯各難度入碗蚵肉數 [易, 普通, 硬, 超硬] */
  bowlByDiff: [number, number, number, number];
  /** 上次離開廣場的站位（含坐著離開時記住的椅旁站點） */
  plazaSpawn?: { x: number; z: number; yaw: number; pileId?: number; slot?: number };
  /** 已成功進過廣場（舊存檔有 plazaSpawn 也會補上） */
  plazaVisited?: number;
  /** 教學結束後的廣場導引已顯示過 */
  plazaGuideSeen?: number;
  /** 食材（每批記取得時間，過期自動清） */
  food?: FoodBatch[];
  /** 拿過的食材種類（第一次取得提示用） */
  foodSeen?: string[];
  /** 蚵仔煎圖鑑：組合 id → 第一次煎出的時間 */
  cookDex?: Record<string, number>;
  /** 煎好留著的蚵仔煎：組合 id → 盤數（請阿婆吃會扣） */
  cookDish?: Record<string, number>;
  /** 請阿婆吃：今天（本機日期）每款請過幾次，同款重複會扣滿意度 */
  feedDay?: { d: string; c: Record<string, number> };
};

export const START_MONEY = 10000;

export type SaveStorage = {
  getItem: (k: string) => string | null;
  setItem: (k: string, v: string) => void;
};

export function defaultSave(): Save {
  return {
    v: SAVE_V, redeemed: [], meds: {}, dex: [0, 0, 0, 0], odd: ODD.map(() => 0), best: 0, money: START_MONEY, days: 0, queen: 0,
    earn: 0, bowlByDiff: [0, 0, 0, 0],
    life: Object.fromEntries(LIFE_KEYS.map(k => [k, 0])) as Life, titles: {}, shop: { owned: [], equipped: {} }, locs: [], gear: {},
    // 第一次遊玩預設穿著：男生短髮＋基本頭巾／袖套／衣服／褲／鞋
    equip: {
      hair: 'hr_basic', head: 'hd_basic', hand: 'hn_basic',
      body: 'bd_basic', legs: 'lg_basic', feet: 'ft_basic',
    },
  };
}


/** 圖鑑日期只顯示年月日，存檔用 yyyymmdd 就夠（與 fmtDate 同一套本機日曆）。 */
export function dayNum(ts: number) {
  const d = new Date(ts);
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}
export function dayNumToTs(n: number) {
  const y = Math.floor(n / 10000), m = Math.floor(n / 100) % 100, d = n % 100;
  if (!Number.isInteger(n) || n <= 0 || y < 1970 || m < 1 || m > 12 || d < 1 || d > 31) return 0;
  return new Date(y, m - 1, d, 12, 0, 0).getTime();
}

function parseCookDex(raw: unknown): Record<string, number> | undefined {
  const out: Record<string, number> = {};
  const add = (id: number, ts: number) => {
    if (Number.isInteger(id) && id >= 0 && id < COMBO_TOTAL && ts > 0) out[String(id)] = ts;
  };
  if (Array.isArray(raw)) {
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const id = Number(raw[i]), day = Number(raw[i + 1]);
      add(id, day > 1e11 ? day : dayNumToTs(day)); // 舊毫秒誤存成陣列時也能讀
    }
  } else if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) add(Number(k), typeof v === 'number' && isFinite(v) ? v : 0);
  } else return undefined;
  return Object.keys(out).length ? out : undefined;
}
function parseCookDish(raw: unknown): Record<string, number> | undefined {
  const out: Record<string, number> = {};
  const add = (id: number, n: number) => {
    if (comboHasFood(id) && Number.isInteger(n) && n > 0) out[String(id)] = Math.min(n, 99_999);
  };
  if (Array.isArray(raw)) {
    for (let i = 0; i + 1 < raw.length; i += 2) add(Number(raw[i]), Math.floor(Number(raw[i + 1])));
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) add(Number(k), Math.floor(typeof v === 'number' && isFinite(v) ? v : 0));
  } else return undefined;
  return Object.keys(out).length ? out : undefined;
}
export function packCookDex(dex?: Record<string, number>): number[] | undefined {
  if (!dex) return undefined;
  const out: number[] = [];
  for (const id of Object.keys(dex).map(Number).filter(n => Number.isInteger(n)).sort((a, b) => a - b)) {
    const ts = dex[String(id)];
    if (!(ts > 0) || id < 0 || id >= COMBO_TOTAL) continue;
    out.push(id, dayNum(ts));
  }
  return out.length ? out : undefined;
}
export function packCookDish(dish?: Record<string, number>): number[] | undefined {
  if (!dish) return undefined;
  const out: number[] = [];
  for (const id of Object.keys(dish).map(Number).filter(n => Number.isInteger(n)).sort((a, b) => a - b)) {
    const n = Math.floor(Number(dish[String(id)]));
    if (!comboHasFood(id) || n <= 0) continue;
    out.push(id, Math.min(n, 99_999));
  }
  return out.length ? out : undefined;
}

export function loadSave(LS: SaveStorage): Save {
  const d = defaultSave(); let raw: any = null;
  try { raw = JSON.parse(LS.getItem('oyster-sim') || 'null'); } catch { raw = null; }
  if (!raw || typeof raw !== 'object') return d;
  const num = (x: any, def = 0) => (typeof x === 'number' && isFinite(x) ? x : def);
  const arr4 = (a: any) => [0, 1, 2, 3].map(i => num(Array.isArray(a) ? a[i] : 0));
  const out: Save = { ...d, dex: arr4(raw.dex), odd: ODD.map((_, i) => num(Array.isArray(raw.odd) ? raw.odd[i] : 0)), best: num(raw.best), money: num(raw.money), days: num(raw.days), queen: num(raw.queen) };
  for (const k of LIFE_KEYS) out.life[k] = num(raw.life?.[k]);
  out.earn = Math.max(0, Math.floor(num(raw.earn)));
  out.bowlByDiff = [0, 1, 2, 3].map(i => Math.max(0, Math.floor(num(Array.isArray(raw.bowlByDiff) ? raw.bowlByDiff[i] : 0)))) as [number, number, number, number];
  if (raw.titles && typeof raw.titles === 'object') for (const [k0, v] of Object.entries(raw.titles)) { const k = k0 === '👑 今日蚵后' ? '👑 今日剝蚵冠軍' : k0; out.titles[k] = (out.titles[k] ?? 0) + num(v); }
  if (raw.namePrompted) out.namePrompted = 1;
  if (raw.tpv) out.tpv = 1;
  if (Array.isArray(raw.evClaim)) out.evClaim = raw.evClaim.filter((x: unknown) => typeof x === 'string').slice(-30);
  if (Array.isArray(raw.svClaim)) out.svClaim = raw.svClaim.filter((x: unknown) => typeof x === 'number' && Number.isInteger(x) && x > 0).slice(-50);
  out.legendDry = Math.max(0, Math.floor(num(raw.legendDry))); if (typeof raw.legendN === 'number') out.legendN = raw.legendN;
  if (raw.equip && typeof raw.equip === 'object') { out.equip = {}; for (const [k, v] of Object.entries(raw.equip)) if (typeof v === 'string') out.equip[k] = v; }
  if (Array.isArray(raw.shop?.owned)) out.shop.owned = raw.shop.owned.filter((x: any) => typeof x === 'string');
  if (raw.shop?.equipped && typeof raw.shop.equipped === 'object') for (const [k, v] of Object.entries(raw.shop.equipped)) if (typeof v === 'string') out.shop.equipped[k] = v;
  if (typeof raw.seat === 'string') out.seat = raw.seat;
  if (typeof raw.bonusDay === 'string') out.bonusDay = raw.bonusDay;
  for (const k of ['lastBonusDay', 'lastSeen', 'retDay'] as const) if (typeof raw[k] === 'string') out[k] = raw[k];
  out.streakDay = Math.min(7, Math.max(0, Math.floor(num(raw.streakDay))));
  out.bonusN = num(raw.bonusN); out.tutDone = num(raw.tutDone);
  if (raw.meds && typeof raw.meds === 'object') for (const [k, v] of Object.entries(raw.meds)) out.meds[k] = Math.max(0, Math.floor(num(v)));
  out.locs = Array.isArray(raw.locs) ? raw.locs.filter((x: any) => typeof x === 'string') : [];
  if (typeof raw.loc === 'string') out.loc = raw.loc;
  out.gear = {}; if (raw.gear && typeof raw.gear === 'object') for (const [k, v] of Object.entries(raw.gear)) out.gear[k] = !!v;
  if (typeof raw.name === 'string' && raw.name.trim()) out.name = raw.name.slice(0, 16);
  if (Array.isArray(raw.locSeen)) out.locSeen = raw.locSeen.filter((x: any) => typeof x === 'string');
  if (raw.trial && typeof raw.trial.id === 'string' && num(raw.trial.left) > 0) out.trial = { id: raw.trial.id, left: num(raw.trial.left) };
  if (raw.ach && typeof raw.ach === 'object') {
    const A = raw.ach, sa = (x: any) => Array.isArray(x) ? x.filter((y: any) => typeof y === 'string').slice(0, 60) : [],
      rec = (x: any) => { const o: Record<string, number> = {}; if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) o[k] = Math.max(0, Math.floor(num(v))); return o; };
    out.ach = { got: rec(A.got), st: rec(A.st), locs: sa(A.locs), seats: sa(A.seats), radio: sa(A.radio), sets: sa(A.sets), fresh: sa(A.fresh), title: typeof A.title === 'string' ? A.title.slice(0, 12) : '', pts: Math.max(0, Math.floor(num(A.pts))) };
  }
  if (Array.isArray(raw.redeemed)) out.redeemed = raw.redeemed.filter((x: any) => typeof x === 'string');
  if (raw.plazaSpawn && typeof raw.plazaSpawn === 'object') {
    const p = raw.plazaSpawn;
    const x = num(p.x, NaN), z = num(p.z, NaN), yaw = num(p.yaw, NaN);
    if (Number.isFinite(x + z + yaw)) {
      out.plazaSpawn = { x, z, yaw };
      const pileId = Math.floor(num(p.pileId, -1));
      const slot = Math.floor(num(p.slot, -1));
      if (pileId >= 0 && slot >= 0) { out.plazaSpawn.pileId = pileId; out.plazaSpawn.slot = slot; }
    }
  }
  if (num(raw.plazaVisited) || out.plazaSpawn) out.plazaVisited = 1;
  if (num(raw.plazaGuideSeen)) out.plazaGuideSeen = 1;
  if (Array.isArray(raw.food)) {
    out.food = [];
    for (const b of raw.food.slice(-300)) {
      if (!b || typeof b.id !== 'string' || b.id.length > 16) continue;
      const n = Math.floor(num(b.n)), at = num(b.at), q = Math.floor(num(b.q));
      if (n > 0 && at > 0) out.food.push(q === 1 ? { id: b.id, n, at, q } : { id: b.id, n, at });
    }
  }
  const dex = parseCookDex(raw.cookDex); if (dex) out.cookDex = dex;
  const dish = parseCookDish(raw.cookDish); if (dish) out.cookDish = dish;
  if (raw.feedDay && typeof raw.feedDay === 'object' && typeof (raw.feedDay as any).d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test((raw.feedDay as any).d)) {
    const fd = raw.feedDay as { d: string; c?: unknown };
    out.feedDay = { d: fd.d, c: {} };
    if (fd.c && typeof fd.c === 'object' && !Array.isArray(fd.c)) {
      for (const [k, v] of Object.entries(fd.c as Record<string, unknown>)) {
        const id = Number(k), n = Math.floor(num(v));
        if (comboHasFood(id) && n > 0) out.feedDay.c[String(id)] = Math.min(n, 9_999);
      }
    }
  }
  if (raw.podium && typeof raw.podium === 'object') {
    const p = raw.podium, n = Math.max(0, Math.floor(num(p.n))), wins = Math.min(n, Math.max(0, Math.floor(num(p.wins))));
    if (n > 0) out.podium = { n, wins, best: Math.min(3, Math.max(0, Math.floor(num(p.best)))) };
  }
  if (Array.isArray(raw.fishAch)) { const f = raw.fishAch.filter((x: unknown) => typeof x === 'string' && x.length <= 16).slice(0, 20); if (f.length) out.fishAch = f; }
  if (Array.isArray(raw.foodSeen)) out.foodSeen = raw.foodSeen.filter((x: unknown) => typeof x === 'string').slice(0, 40);
  return out;
}

export function writeSave(LS: SaveStorage, save: Save) {
  try {
    const out: Record<string, unknown> = { ...save };
    const dex = packCookDex(save.cookDex);
    const dish = packCookDish(save.cookDish);
    if (dex) out.cookDex = dex; else delete out.cookDex;
    if (dish) out.cookDish = dish; else delete out.cookDish;
    LS.setItem('oyster-sim', JSON.stringify(out));
  } catch { /* 私密模式等 */ }
}

export const DAILY_PAYS = [1000, 1200, 1500, 1800, 2200, 2600, 3000];
export const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
