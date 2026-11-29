/**
 * 外海高空煙火：純邏輯（不碰 three.js／DOM）。
 * 伺服器排好整場（每發的時間、海面發射點、炸開點、樣式、顏色、星數），廣播給整個廣場；
 * 客戶端在每一發升空前一刻才把它寫進粒子池（環狀配置，用完的空間重複用），之後每幀只更新一個時間 uniform。
 * 粒子數一律照伺服器同一張預算表（CostOf／MaxNOf），大秀也不會撐爆池子。
 */

/** 一發（同伺服器 FireworksBurstDto）。t＝開場後幾 ms 炸開；rise＝升空 ms */
export type FwBurst = {
  t: number; rise: number;
  lx: number; lz: number;
  x: number; y: number; z: number;
  /** 見 FW_KIND */
  kind: number;
  hue: number; hue2: number;
  /** 星數（椰樹＝枝數、十字星＝母星數） */
  n: number; r: number;
};
export type FwMode = 'single' | 'random' | 'choreo';
export type FwShow = {
  id: number;
  by: string;
  type: FwType | 'show';
  color: FwColor;
  mode: FwMode;
  /** 距離開場還有幾 ms（收到當下；中途進場是負的） */
  startIn: number;
  durationMs: number;
  bursts: FwBurst[];
};

/** 樣式編號（同伺服器 Kind*） */
export const FW_KIND = {
  peony: 0, ring: 1, willow: 2, duo: 3, heart: 4, chrys: 5, palm: 6, crossette: 7,
  kamuro: 8, strobe: 9, pistil: 10, saturn: 11, smiley: 12,
} as const;
export const FW_KIND_COUNT = 13;

export const FW = {
  /** 每發最多星數（一般；個別樣式見 fwMaxN） */
  maxSparks: 96,
  /** 一場最多幾發（大秀；同伺服器 MaxShowBursts） */
  maxBursts: 1400,
  /** 升空尾巴顆數（同伺服器 TrailParticles） */
  trail: 6,
  trailLag: 0.05,
  /** 粒子池（同時在空中的上限 1500，留碎片空間） */
  pool: 2048,
  /** 同伺服器 MaxConcurrent */
  maxConcurrent: 1500,
  /** 手機／省電：星只畫這個比例 */
  lowK: 0.55,
  /** 海面高度（廣場地面 0） */
  waterY: -0.42,
  /** 點的世界尺寸（m）：大朵煙火靠放大點補密度，不加粒子數 */
  sparkSize: 3.6, willowSize: 3.2, trailSize: 2.4,
  /** 粒子種類（shader 用）：0 升空尾巴、1 星 */
  K_TRAIL: 0, K_SPARK: 1,
  /** 每一發提前多久寫進粒子池（秒） */
  lookahead: 0.12,
} as const;

/** 單發可選的種類（同伺服器白名單 PlazaFireworks.Types） */
export const FW_TYPES = ['peony', 'willow', 'ring', 'heart', 'salvo', 'chrysanthemum', 'palm', 'crossette', 'kamuro', 'strobe', 'pistil', 'saturn', 'smiley'] as const;
export type FwType = typeof FW_TYPES[number];
export const FW_TYPE_LABEL: Record<FwType, string> = {
  peony: '牡丹', willow: '柳樹', ring: '環狀', heart: '愛心', salvo: '連發',
  chrysanthemum: '菊花', palm: '椰樹', crossette: '十字星', kamuro: '金冠', strobe: '閃光', pistil: '花心', saturn: '土星', smiley: '笑臉',
};
/** 大秀模式（同伺服器 ShowModes） */
export const FW_SHOW_MODES = ['random', 'choreo'] as const;
export type FwShowMode = typeof FW_SHOW_MODES[number];
export const FW_SHOW_MODE_LABEL: Record<FwShowMode, string> = { random: '隨機輪流', choreo: '同步編排' };
/** 大秀長度選項（秒；伺服器會再夾範圍） */
export const FW_SHOW_SECS = [30, 60, 120, 180, 300] as const;
export const fwSecLabel = (s: number) => (s < 60 ? `${s} 秒` : `${Math.round(s / 60)} 分`);
/** 顏色（同伺服器 ColorHues；random＝每發隨機） */
export const FW_COLORS = ['random', 'red', 'gold', 'green', 'blue', 'purple', 'pink'] as const;
export type FwColor = typeof FW_COLORS[number];
export const FW_COLOR_HUE: Record<Exclude<FwColor, 'random'>, number> = { red: 355, gold: 42, green: 135, blue: 205, purple: 280, pink: 325 };
export const FW_COLOR_LABEL: Record<FwColor, string> = { random: '隨機', red: '紅', gold: '金', green: '綠', blue: '藍', purple: '紫', pink: '粉' };
/** 圖示：icons.css 的 .ic-* 遮罩圖示（全站 .ic 是 background＋mask，不能直接放帶 ic class 的 svg，會變實心方塊） */
export const FW_ICON_IDS = {
  btn: 'fw', peony: 'fwPeony', willow: 'fwWillow', ring: 'fwRing', heart: 'fwHeart', salvo: 'fwSalvo', random: 'fwRandom', close: 'fwClose',
  chrysanthemum: 'fwChrys', palm: 'fwPalm', crossette: 'fwCross', kamuro: 'fwKamuro', strobe: 'fwStrobe', pistil: 'fwPistil', saturn: 'fwSaturn', smiley: 'fwSmiley',
  show: 'fwShow', choreo: 'fwChoreo', stop: 'fwStop', time: 'fwTime',
} as const satisfies Record<FwType | 'btn' | 'random' | 'close' | 'show' | 'choreo' | 'stop' | 'time', string>;
export const fwIcon = (k: keyof typeof FW_ICON_IDS) => `<i class="ic ic-${FW_ICON_IDS[k]}" aria-hidden="true"></i>`;

export const isFwType = (t: unknown): t is FwType => typeof t === 'string' && (FW_TYPES as readonly string[]).includes(t);
export const isFwColor = (c: unknown): c is FwColor => typeof c === 'string' && (FW_COLORS as readonly string[]).includes(c);
export const isFwShowMode = (m: unknown): m is FwShowMode => typeof m === 'string' && (FW_SHOW_MODES as readonly string[]).includes(m);

// ---------- 粒子預算（伺服器 PlazaFireworks 同一張表） ----------
const K = FW_KIND;
/** 每種星數上限 */
export function fwMaxN(kind: number) {
  return kind === K.palm ? 14 : kind === K.crossette ? 28 : kind === K.chrys || kind === K.kamuro ? 80 : FW.maxSparks;
}
/** 每顆星畫幾顆粒子 */
export function fwPerStar(kind: number) {
  return kind === K.chrys || kind === K.kamuro ? 2 : kind === K.palm ? 7 : kind === K.crossette ? 5 : 1;
}
/** 一發要用的粒子數（含升空尾巴；伺服器 CostOf） */
export function fwCost(kind: number, n: number) {
  return FW.trail + Math.max(1, Math.min(fwMaxN(kind), Math.round(n))) * fwPerStar(kind);
}
/** 星的壽命（秒，不含 ±15% 亂數；伺服器 LifeOf） */
export function sparkLife(kind: number) {
  switch (kind) {
    case K.willow: return 3.0;
    case K.chrys: return 2.4;
    case K.palm: return 2.8;
    case K.crossette: return 2.0;
    case K.kamuro: return 4.2;
    case K.strobe: return 3.2;
    default: return 2.2;
  }
}
/** 星阻尼（越大停得越快）；速度＝半徑 × 阻尼 → 最後剛好停在半徑附近 */
export function sparkDrag(kind: number) {
  switch (kind) {
    case K.willow: return 1.6;
    case K.palm: return 1.3;
    case K.kamuro: return 1.4;
    case K.strobe: return 2.6;
    default: return 2.4;
  }
}
export function sparkGrav(kind: number) {
  switch (kind) {
    case K.willow: return 3.0;
    case K.palm: return 5.0;
    case K.kamuro: return 2.0;
    case K.strobe: return 0.8;
    default: return 2.2;
  }
}
/** 一發在空中的時間窗（秒，相對開場）；伺服器 AliveOf */
export function fwAlive(b: FwBurst): [number, number] {
  return [(b.t - b.rise) / 1000, b.t / 1000 + Math.ceil(sparkLife(b.kind) * 1.15 * 1000) / 1000 + 0.4];
}

const num = (v: unknown, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const g = (o: any, k: string) => o?.[k] ?? o?.[k[0].toUpperCase() + k.slice(1)];
const clampI = (v: number, a: number, b: number) => Math.max(a, Math.min(b, Math.round(v)));

/** 伺服器格式 → FwShow；壞資料回 null。數量一律夾在上限內（不信任網路資料撐爆粒子池） */
export function normFwShow(x: unknown): FwShow | null {
  if (!x || typeof x !== 'object') return null;
  const raw = g(x, 'bursts');
  if (!Array.isArray(raw) || !raw.length) return null;
  const bursts: FwBurst[] = [];
  for (const b of raw.slice(0, FW.maxBursts)) {
    const t = num(g(b, 't'), NaN), rise = num(g(b, 'rise'), NaN);
    if (!Number.isFinite(t) || !Number.isFinite(rise)) continue;
    const kind = clampI(num(g(b, 'kind')), 0, FW_KIND_COUNT - 1);
    bursts.push({
      t: Math.max(0, t), rise: Math.max(200, Math.min(4000, rise)),
      lx: num(g(b, 'lx')), lz: num(g(b, 'lz')),
      x: num(g(b, 'x')), y: Math.max(5, num(g(b, 'y'), 45)), z: num(g(b, 'z')),
      kind,
      hue: ((Math.round(num(g(b, 'hue'))) % 360) + 360) % 360,
      hue2: ((Math.round(num(g(b, 'hue2'))) % 360) + 360) % 360,
      n: clampI(num(g(b, 'n'), 64), 1, fwMaxN(kind)),
      r: Math.max(4, Math.min(40, num(g(b, 'r'), 28))),
    });
  }
  if (!bursts.length) return null;
  bursts.sort((a, b) => a.t - b.t);
  const last = Math.max(...bursts.map(b => b.t));
  const mode = g(x, 'mode');
  const type = g(x, 'type');
  return {
    id: num(g(x, 'id')),
    by: String(g(x, 'by') ?? ''),
    type: type === 'show' ? 'show' : isFwType(type) ? type : 'peony',
    color: isFwColor(g(x, 'color')) ? g(x, 'color') : 'random',
    mode: mode === 'random' || mode === 'choreo' ? mode : 'single',
    startIn: num(g(x, 'startIn')),
    durationMs: Math.max(last + 2500, Math.min(700_000, num(g(x, 'durationMs'), last + 3800))),
    bursts,
  };
}

/** 這台要畫幾顆星（手機／省電少畫） */
export function sparksFor(n: number, low: boolean) {
  return low ? Math.max(Math.min(n, 10), Math.ceil(n * FW.lowK)) : n;
}
/** 這台實際要用的粒子數（一發） */
export function fwBurstCount(b: FwBurst, low: boolean) {
  const n = Math.min(fwMaxN(b.kind), b.n);
  return FW.trail + sparksFor(n, low) * fwPerStar(b.kind);
}

/** 整場全部攤開的粒子數（單發用；大秀是邊放邊配置） */
export function fwParticleCount(s: FwShow, low: boolean) {
  let c = 0;
  for (const b of s.bursts) c += fwBurstCount(b, low);
  return Math.min(FW.pool, c);
}

/** 整場最後一顆星熄滅的時間（秒，相對開場） */
export function fwEndSec(s: FwShow) {
  let e = 0;
  for (const b of s.bursts) e = Math.max(e, fwAlive(b)[1]);
  return e;
}

/** 某一時刻（秒）這台在空中的粒子數 */
export function fwConcurrentAt(s: FwShow, sec: number, low: boolean) {
  let c = 0;
  for (const b of s.bursts) { const [a, z] = fwAlive(b); if (a <= sec && sec < z) c += fwBurstCount(b, low); }
  return c;
}

/** 決定性亂數（同一場、同一發，每台機器同一組方向） */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** HSL（0–360, 0–1, 0–1）→ RGB 0–1 */
export function hsl(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

/** Points 緩衝：p0／p1 各 3、tm 4（開始秒, 壽命, 種類, 阻尼）、col 3、size 1、fx 4（重力, 閃爍 Hz, 落後秒, 相位） */
export type FwBuffers = { p0: Float32Array; p1: Float32Array; tm: Float32Array; col: Float32Array; size: Float32Array; fx: Float32Array };

export function newFwBuffers(cap: number = FW.pool): FwBuffers {
  const b = { p0: new Float32Array(cap * 3), p1: new Float32Array(cap * 3), tm: new Float32Array(cap * 4), col: new Float32Array(cap * 3), size: new Float32Array(cap), fx: new Float32Array(cap * 4) };
  clearFwBuffers(b);
  return b;
}
/** 全部設成「已熄滅」（換場時用） */
export function clearFwBuffers(b: FwBuffers) {
  for (let i = 0; i < b.size.length; i++) { b.tm[i * 4] = -1e6; b.tm[i * 4 + 1] = 0; }
}

/** 愛心曲線（單位大小，最大約 1；y 朝上）：a＝0..2π */
export function heartXY(a: number): [number, number] {
  const s = Math.sin(a);
  const x = 16 * s * s * s;
  const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
  return [x / 17, (y + 2.5) / 17];
}

/** 笑臉（單位大小）：第 k／n 顆在臉框、眼睛或嘴巴上；回傳 [水平, 垂直] */
export function smileyXY(k: number, n: number): [number, number] {
  const ring = Math.round(n * 0.55), eye = Math.max(2, Math.round(n * 0.1)), mouth = n - ring - eye * 2;
  if (k < ring) { const a = (k / ring) * Math.PI * 2; return [Math.cos(a), Math.sin(a)]; }
  k -= ring;
  if (k < eye * 2) {
    const side = k < eye ? -1 : 1, j = k % eye, a = (j / eye) * Math.PI * 2;
    return [side * 0.36 + Math.cos(a) * 0.1, 0.3 + Math.sin(a) * 0.12];
  }
  k -= eye * 2;
  const a = Math.PI * (1.15 + 0.7 * (k / Math.max(1, mouth - 1)));
  return [Math.cos(a) * 0.58, -0.05 + Math.sin(a) * 0.55];
}

type C3 = [number, number, number];
const dim = (c: C3, k: number): C3 => [c[0] * k, c[1] * k, c[2] * k];

/**
 * 把一發寫進緩衝 [start, start + fwBurstCount)；回傳寫了幾顆。
 * 升空尾巴：p0＝海面發射點、p1＝炸開點、tm＝(發射秒, 升空秒, 0, 第幾顆)。
 * 星：p0＝起點、p1＝初速度、tm＝(開始秒, 壽命, 1, 阻尼)、fx＝(重力, 閃爍, 落後, 相位)。
 */
export function fillFwBurst(buf: FwBuffers, start: number, b: FwBurst, seed: number, low: boolean): number {
  const cap = buf.size.length;
  let i = start;
  const put = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, t0: number, life: number, kind: number, w: number, c: C3, size: number, grav = 0, blink = 0, lag = 0, ph = 0) => {
    if (i >= cap) return false;
    buf.p0[i * 3] = x0; buf.p0[i * 3 + 1] = y0; buf.p0[i * 3 + 2] = z0;
    buf.p1[i * 3] = x1; buf.p1[i * 3 + 1] = y1; buf.p1[i * 3 + 2] = z1;
    buf.tm[i * 4] = t0; buf.tm[i * 4 + 1] = life; buf.tm[i * 4 + 2] = kind; buf.tm[i * 4 + 3] = w;
    buf.col[i * 3] = c[0]; buf.col[i * 3 + 1] = c[1]; buf.col[i * 3 + 2] = c[2];
    buf.size[i] = size;
    buf.fx[i * 4] = grav; buf.fx[i * 4 + 1] = blink; buf.fx[i * 4 + 2] = lag; buf.fx[i * 4 + 3] = ph;
    i++;
    return true;
  };
  const tb = b.t / 1000, rise = b.rise / 1000, tl = tb - rise;
  const trailC = b.kind === K.palm ? hsl(40, 0.85, 0.7) : hsl(38, 0.9, 0.78);
  for (let j = 0; j < FW.trail; j++) {
    if (!put(b.lx, FW.waterY, b.lz, b.x, b.y, b.z, tl, rise, FW.K_TRAIL, j, trailC, (b.kind === K.palm ? FW.trailSize + 0.8 : FW.trailSize) - j * 0.3)) return i - start;
  }
  const rnd = mulberry32(seed | 0);
  const kind = b.kind;
  const n = sparksFor(Math.min(fwMaxN(kind), b.n), low);
  const drag = sparkDrag(kind), life = sparkLife(kind), grav = sparkGrav(kind);
  const gold = kind === K.willow || kind === K.kamuro;
  const c1: C3 = gold ? hsl(b.hue || 42, 0.85, kind === K.kamuro ? 0.56 : 0.6) : kind === K.strobe ? hsl(b.hue, 0.45, 0.82) : hsl(b.hue, 0.9, 0.62);
  const c2: C3 = hsl(b.hue2, 0.9, 0.64);
  const size = gold ? FW.willowSize : FW.sparkSize;
  // 平面造型（愛心／笑臉）朝東；環狀：環面大致朝東
  const ringAxes = () => {
    const tilt = (rnd() - 0.5) * 1.0, spin = rnd() * Math.PI;
    const nx = 1, ny = tilt, nz = (rnd() - 0.5) * 0.6;
    const nl = Math.hypot(nx, ny, nz);
    const ax = nx / nl, ay = ny / nl, az = nz / nl;
    let px = 0, py = 1, pz = 0;
    if (Math.abs(ay) > 0.9) { px = 0; py = 0; pz = 1; }
    let ux = ay * pz - az * py, uy = az * px - ax * pz, uz = ax * py - ay * px;
    const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    let vx = ay * uz - az * uy, vy = az * ux - ax * uz, vz = ax * uy - ay * ux;
    const cs = Math.cos(spin), sn = Math.sin(spin);
    const u: C3 = [ux * cs + vx * sn, uy * cs + vy * sn, uz * cs + vz * sn];
    const v: C3 = [vx * cs - ux * sn, vy * cs - uy * sn, vz * cs - uz * sn];
    return [u, v] as const;
  };
  const [ru, rv] = kind === K.ring || kind === K.saturn ? ringAxes() : [[0, 1, 0] as C3, [0, 0, 1] as C3];
  const golden = Math.PI * (3 - Math.sqrt(5));
  const sphere = (k: number, m: number): C3 => {
    const y = 1 - ((k + 0.5) / m) * 2, rr = Math.sqrt(Math.max(0, 1 - y * y)), a = k * golden + rnd() * 0.3;
    return [Math.cos(a) * rr, y, Math.sin(a) * rr];
  };
  const ring = (k: number, m: number): C3 => {
    const a = (k / m) * Math.PI * 2 + rnd() * 0.05;
    return [ru[0] * Math.cos(a) + rv[0] * Math.sin(a), ru[1] * Math.cos(a) + rv[1] * Math.sin(a), ru[2] * Math.cos(a) + rv[2] * Math.sin(a)];
  };
  const star = (d: C3, sp: number, c: C3, opts?: { life?: number; grav?: number; blink?: number; size?: number; drag?: number }) => {
    const dr = opts?.drag ?? drag;
    const v = b.r * dr * sp;
    const lf = (opts?.life ?? life) * (0.85 + rnd() * 0.3);
    return put(b.x, b.y, b.z, d[0] * v, d[1] * v, d[2] * v, tb, lf, FW.K_SPARK, dr, c, opts?.size ?? size, opts?.grav ?? grav, opts?.blink ?? 0, 0, rnd());
  };
  for (let k = 0; k < n; k++) {
    switch (kind) {
      case K.ring: if (!star(ring(k, n), 0.96 + rnd() * 0.06, c1)) return i - start; break;
      case K.heart: {
        const [hz, hy] = heartXY((k / n) * Math.PI * 2);
        if (!star([(rnd() - 0.5) * 0.08, hy, -hz], 1, c1)) return i - start;
        break;
      }
      case K.smiley: {
        const [h, v] = smileyXY(k, n);
        if (!star([(rnd() - 0.5) * 0.06, v, -h], 1, c1, { grav: 0.9 })) return i - start;
        break;
      }
      case K.willow: if (!star(sphere(k, n), 0.86 + rnd() * 0.18, c1, { blink: -14 })) return i - start; break;
      case K.duo: if (!star(sphere(k, n), (0.86 + rnd() * 0.18) * (k % 2 ? 0.55 : 1), k % 2 ? c2 : c1)) return i - start; break;
      case K.pistil: {
        const inner = k % 10 < 3;
        if (!star(sphere(k, n), inner ? 0.3 + rnd() * 0.08 : 0.88 + rnd() * 0.14, inner ? c2 : c1, inner ? { size: FW.sparkSize * 0.9 } : undefined)) return i - start;
        break;
      }
      case K.saturn: {
        const onRing = k % 20 >= 11;
        if (onRing) { if (!star(ring(k, n), 1.0, c2)) return i - start; }
        else if (!star(sphere(k, n), 0.5 + rnd() * 0.08, c1)) return i - start;
        break;
      }
      case K.strobe: {
        const d = sphere(k, n);
        if (!star(d, 0.3 + rnd() * 0.7, c1, { blink: 7 + rnd() * 5, size: FW.sparkSize * 0.85 })) return i - start;
        break;
      }
      case K.chrys: case K.kamuro: {
        // 星＋一顆落後的尾巴（暗一點、小一點）
        const d = sphere(k, n), sp = 0.86 + rnd() * 0.18;
        const v = b.r * drag * sp, lf = life * (0.85 + rnd() * 0.3), ph = rnd();
        const blink = kind === K.kamuro ? -12 : 0;
        if (!put(b.x, b.y, b.z, d[0] * v, d[1] * v, d[2] * v, tb, lf, FW.K_SPARK, drag, c1, size, grav, blink, 0, ph)) return i - start;
        const tc = kind === K.kamuro ? dim(c1, 0.55) : dim(hsl(38, 0.8, 0.6), 0.6);
        if (!put(b.x, b.y, b.z, d[0] * v, d[1] * v, d[2] * v, tb, lf, FW.K_SPARK, drag, tc, size * 0.7, grav, blink, kind === K.kamuro ? 0.1 : 0.07, ph)) return i - start;
        break;
      }
      case K.palm: {
        // 粗枝：往上半球散開，每枝 7 顆依序落後，重力大 → 往下垂
        const a = (k / n) * Math.PI * 2 + rnd() * 0.2, el = 0.15 + rnd() * 0.75;
        const d: C3 = [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)];
        const v = b.r * drag * (1.15 + rnd() * 0.1), lf = life * (0.9 + rnd() * 0.2);
        for (let j = 0; j < 7; j++) {
          if (!put(b.x, b.y, b.z, d[0] * v, d[1] * v, d[2] * v, tb, lf, FW.K_SPARK, drag, dim(c1, 1 - j * 0.1), size * (1.15 - j * 0.09), grav, 0, j * 0.045, 0)) return i - start;
        }
        break;
      }
      case K.crossette: {
        // 母星飛 0.7 秒後裂成四顆，往母星方向的上下左右散開
        const d = sphere(k, n), sp = 0.9 + rnd() * 0.15, split = 0.7;
        const v = b.r * drag * sp;
        if (!put(b.x, b.y, b.z, d[0] * v, d[1] * v, d[2] * v, tb, split, FW.K_SPARK, drag, c1, size, grav, 0, 0, 0)) return i - start;
        const e = (1 - Math.exp(-drag * split)) / drag;
        const sx = b.x + d[0] * v * e, sy = b.y + d[1] * v * e - 0.5 * grav * split * split, sz = b.z + d[2] * v * e;
        // 跟母星方向垂直的兩軸
        let ux = -d[2], uy = 0, uz = d[0];
        let ul = Math.hypot(ux, uy, uz);
        if (ul < 1e-3) { ux = 1; uy = 0; uz = 0; ul = 1; }
        ux /= ul; uz /= ul;
        const wx = d[1] * uz - d[2] * uy, wy = d[2] * ux - d[0] * uz, wz = d[0] * uy - d[1] * ux;
        const cv = b.r * 0.4 * 2.2;
        const axes: C3[] = [[ux, uy, uz], [-ux, -uy, -uz], [wx, wy, wz], [-wx, -wy, -wz]];
        for (const ax of axes) {
          const cx = ax[0] + d[0] * 0.3, cy = ax[1] + d[1] * 0.3, cz = ax[2] + d[2] * 0.3;
          if (!put(sx, sy, sz, cx * cv, cy * cv, cz * cv, tb + split, 1.3 * (0.9 + rnd() * 0.2), FW.K_SPARK, 2.2, c2, size * 0.85, grav, 0, 0, 0)) return i - start;
        }
        break;
      }
      default: if (!star(sphere(k, n), 0.86 + rnd() * 0.18, c1)) return i - start; break;
    }
  }
  return i - start;
}

/** 每一發的亂數種子（同一場同一發，每台一樣） */
export const fwBurstSeed = (showId: number, bi: number, b: FwBurst) => (showId * 977 + bi * 7919 + b.kind * 131 + b.n) | 0;

/** 單發：整場一次攤進緩衝；回傳用了幾顆 */
export function fillFwBuffers(s: FwShow, buf: FwBuffers, low: boolean): number {
  let used = 0;
  s.bursts.forEach((b, bi) => {
    if (used + fwBurstCount(b, low) > buf.size.length) return;
    used += fillFwBurst(buf, used, b, fwBurstSeed(s.id, bi, b), low);
  });
  return used;
}

/**
 * 粒子池環狀配置：每發要一段連續空間，熄滅（end 秒過了）就還回去。
 * 找得到空位回起點，找不到回 -1（那一發就不放，不會擠掉在空中的）。
 */
export function makeFwAlloc(cap: number = FW.pool) {
  let blocks: { s: number; n: number; end: number }[] = [];
  let cursor = 0;
  return {
    alloc(n: number, now: number, end: number): number {
      if (n <= 0 || n > cap) return -1;
      blocks = blocks.filter(b => b.end > now);
      blocks.sort((a, b) => a.s - b.s);
      const fits = (s: number) => s + n <= cap && blocks.every(b => s + n <= b.s || s >= b.s + b.n);
      // 先從游標往後找，再從頭找（先進先出，最舊的先熄）
      const cands = [cursor, ...blocks.map(b => b.s + b.n), 0];
      let pick = -1;
      for (const c of cands) if (c >= cursor && fits(c)) { pick = c; break; }
      if (pick < 0) for (const c of cands) if (fits(c)) { pick = c; break; }
      if (pick < 0) return -1;
      blocks.push({ s: pick, n, end });
      cursor = pick + n >= cap ? 0 : pick + n;
      return pick;
    },
    live(now: number) { return blocks.filter(b => b.end > now).reduce((a, b) => a + b.n, 0); },
    reset() { blocks = []; cursor = 0; },
  };
}

/**
 * 一場的排程器：每幀問「現在該寫哪幾發」（升空前 lookahead 秒），中途進場時已經在空中的也會補上。
 * stop(sec)＝之後還沒升空的都不放。
 */
export function makeFwStream(s: FwShow) {
  const order = s.bursts.map((b, bi) => ({ b, bi, launch: (b.t - b.rise) / 1000, end: fwAlive(b)[1] })).sort((a, b) => a.launch - b.launch);
  let next = 0;
  let stopAt = Infinity;
  return {
    /** 回傳這次要寫的發（含 index），已經熄滅的跳過 */
    due(sec: number) {
      const out: { b: FwBurst; bi: number; end: number }[] = [];
      while (next < order.length && order[next].launch <= sec + FW.lookahead) {
        const o = order[next++];
        if (o.launch >= stopAt) continue;
        if (o.end <= sec) continue;
        out.push(o);
      }
      return out;
    },
    stop(sec: number) { stopAt = Math.min(stopAt, sec); },
    stopped: () => stopAt < Infinity,
    /** 還有沒放的發 */
    pending: () => next < order.length && order[next].launch < stopAt,
  };
}

/** 收到廣播的當下（本機秒）＋ startIn → 本機開場秒 */
export function fwLocalStart(nowSec: number, startInMs: number) {
  return nowSec + startInMs / 1000;
}

/** 這一幀新炸開的發（用來放爆炸聲）：上一幀秒 < t ≤ 這一幀秒 */
export function fwBurstsBetween(s: FwShow, prevSec: number, nowSec: number): FwBurst[] {
  const out: FwBurst[] = [];
  for (const b of s.bursts) { const t = b.t / 1000; if (t > prevSec && t <= nowSec) out.push(b); }
  return out;
}

/** 時間長度文字：55 秒以下講秒，其餘講分鐘（四捨五入，至少 1 分鐘） */
export function fwDurText(sec: number) {
  const s = Math.max(1, Math.ceil(sec));
  return s < 55 ? `${s} 秒` : `${Math.max(1, Math.round(s / 60))} 分鐘`;
}

/**
 * 開放時的公告（不講是誰放的）：時間從排程算（最後一顆星熄滅），中途進場算剩下的。
 * elapsedSec＝現在是開場後幾秒（還沒開場是負的）。
 */
export function fwAnnounce(s: FwShow, elapsedSec: number, joinedLate = false) {
  const left = fwEndSec(s) - Math.max(0, elapsedSec);
  const d = fwDurText(left);
  if (s.mode === 'single') return `外海有煙火，往碼頭西邊海上看（約 ${d}）`;
  return joinedLate ? `外海正在放煙火大秀，還有約 ${d}，往碼頭西邊海上看` : `煙火大秀開始，約 ${d}，往碼頭西邊海上看`;
}

/** 按鈕錯誤訊息（國語、中性） */
export function fwErrText(err: string | undefined, waitMs?: number) {
  switch (err) {
    case 'forbidden': return '這個號碼不能放煙火';
    case 'cooldown': return `煙火還在準備，${Math.max(1, Math.ceil((waitMs ?? 0) / 1000))} 秒後再放`;
    case 'show_running': return '煙火大秀正在放，等這場放完';
    case 'no_show': return '現在沒有在放的煙火';
    case 'slow': return '按太快了，稍等一下';
    case 'not_joined': case 'offline': case 'timeout': return '連線不穩，等重新連上再放';
    case 'old_server': return '伺服器還沒開放這個功能';
    case 'bad_type': return '這種煙火伺服器還不認得';
    case 'bad_color': return '這個顏色伺服器還不認得';
    case 'bad_mode': return '這種大秀模式伺服器還不認得';
    default: return '煙火沒放出去，再試一次';
  }
}
