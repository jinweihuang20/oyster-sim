/**
 * 外海高空煙火：純邏輯（不碰 three.js／DOM）。
 * 伺服器排好整場（每發的時間、海面發射點、炸開點、顏色、火花數），廣播給整個廣場；
 * 這裡把它攤成一個 Points 緩衝（每顆粒子一組參數），之後每幀只更新一個時間 uniform，CPU 幾乎不用算。
 */

/** 一發（同伺服器 FireworksBurstDto）。t＝開場後幾 ms 炸開；rise＝升空 ms */
export type FwBurst = {
  t: number; rise: number;
  lx: number; lz: number;
  x: number; y: number; z: number;
  /** 0 牡丹、1 環狀、2 柳樹、3 雙色牡丹、4 愛心 */
  kind: number;
  hue: number; hue2: number;
  n: number; r: number;
};
export type FwShow = {
  id: number;
  by: string;
  type: FwType;
  color: FwColor;
  /** 距離開場還有幾 ms（收到當下；中途進場是負的） */
  startIn: number;
  durationMs: number;
  bursts: FwBurst[];
};

export const FW = {
  /** 每發最多火花（同伺服器 MaxSparks） */
  maxSparks: 96,
  maxBursts: 18,
  /** 升空尾巴顆數 */
  trail: 6,
  trailLag: 0.05,
  /** 粒子池上限（18 × 96 ＋ 18 × 6 ＝ 1836，留一點餘裕） */
  pool: 2048,
  /** 手機／省電：火花只畫這個比例 */
  lowK: 0.55,
  /** 海面高度（廣場地面 0） */
  waterY: -0.42,
  /** 點的世界尺寸（m）：大朵煙火靠放大點補密度，不加粒子數 */
  sparkSize: 3.6, willowSize: 3.2, trailSize: 2.4,
  /** 粒子種類（shader 用） */
  K_TRAIL: 0, K_SPARK: 1, K_WILLOW: 2,
} as const;

/** 種類（同伺服器白名單 PlazaFireworks.Types） */
export const FW_TYPES = ['peony', 'willow', 'ring', 'heart', 'salvo'] as const;
export type FwType = typeof FW_TYPES[number];
export const FW_TYPE_LABEL: Record<FwType, string> = { peony: '牡丹', willow: '柳樹', ring: '環狀', heart: '愛心', salvo: '連發' };
/** 顏色（同伺服器 ColorHues；random＝每發隨機） */
export const FW_COLORS = ['random', 'red', 'gold', 'green', 'blue', 'purple', 'pink'] as const;
export type FwColor = typeof FW_COLORS[number];
export const FW_COLOR_HUE: Record<Exclude<FwColor, 'random'>, number> = { red: 355, gold: 42, green: 135, blue: 205, purple: 280, pink: 325 };
export const FW_COLOR_LABEL: Record<FwColor, string> = { random: '隨機', red: '紅', gold: '金', green: '綠', blue: '藍', purple: '紫', pink: '粉' };
/** 圖示：icons.css 的 .ic-* 遮罩圖示（全站 .ic 是 background＋mask，不能直接放 <svg class="ic">，會變實心方塊） */
export const FW_ICON_IDS = {
  btn: 'fw', peony: 'fwPeony', willow: 'fwWillow', ring: 'fwRing', heart: 'fwHeart', salvo: 'fwSalvo', random: 'fwRandom', close: 'fwClose',
} as const satisfies Record<FwType | 'btn' | 'random' | 'close', string>;
export const fwIcon = (k: keyof typeof FW_ICON_IDS) => `<i class="ic ic-${FW_ICON_IDS[k]}" aria-hidden="true"></i>`;

export const isFwType = (t: unknown): t is FwType => typeof t === 'string' && (FW_TYPES as readonly string[]).includes(t);
export const isFwColor = (c: unknown): c is FwColor => typeof c === 'string' && (FW_COLORS as readonly string[]).includes(c);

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
    bursts.push({
      t: Math.max(0, t), rise: Math.max(200, Math.min(4000, rise)),
      lx: num(g(b, 'lx')), lz: num(g(b, 'lz')),
      x: num(g(b, 'x')), y: Math.max(5, num(g(b, 'y'), 45)), z: num(g(b, 'z')),
      kind: clampI(num(g(b, 'kind')), 0, 4),
      hue: ((Math.round(num(g(b, 'hue'))) % 360) + 360) % 360,
      hue2: ((Math.round(num(g(b, 'hue2'))) % 360) + 360) % 360,
      n: clampI(num(g(b, 'n'), 64), 1, FW.maxSparks),
      r: Math.max(4, Math.min(40, num(g(b, 'r'), 28))),
    });
  }
  if (!bursts.length) return null;
  const last = Math.max(...bursts.map(b => b.t));
  return {
    id: num(g(x, 'id')),
    by: String(g(x, 'by') ?? ''),
    type: isFwType(g(x, 'type')) ? g(x, 'type') : 'peony',
    color: isFwColor(g(x, 'color')) ? g(x, 'color') : 'random',
    startIn: num(g(x, 'startIn')),
    durationMs: Math.max(last + 2500, Math.min(60_000, num(g(x, 'durationMs'), last + 3800))),
    bursts,
  };
}

/** 這台要畫幾顆火花 */
export function sparksFor(n: number, low: boolean) {
  return low ? Math.max(12, Math.ceil(n * FW.lowK)) : n;
}

/** 整場粒子數（含升空尾巴），一定 ≤ FW.pool */
export function fwParticleCount(s: FwShow, low: boolean) {
  let c = 0;
  for (const b of s.bursts) c += FW.trail + sparksFor(b.n, low);
  return Math.min(FW.pool, c);
}

/** 秒；火花壽命 */
export function sparkLife(kind: number) { return kind === 2 ? 3.0 : 2.2; }
/** 火花阻尼（越大停得越快）；速度＝半徑 × 阻尼 → 最後剛好停在半徑附近 */
export function sparkDrag(kind: number) { return kind === 2 ? 1.6 : 2.4; }
export function sparkGrav(kind: number) { return kind === 2 ? 3.0 : 2.2; }

/** 整場最後一顆火花熄滅的時間（秒，相對開場） */
export function fwEndSec(s: FwShow) {
  let e = 0;
  // 壽命有 ±15% 亂數：取上限
  for (const b of s.bursts) e = Math.max(e, b.t / 1000 + sparkLife(b.kind) * 1.15 + 0.2);
  return e;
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

/** Points 緩衝：p0／p1 各 3、tm 4（開始秒, 壽命, 種類, 尾巴序／阻尼）、col 3 */
export type FwBuffers = { p0: Float32Array; p1: Float32Array; tm: Float32Array; col: Float32Array; size: Float32Array };

export function newFwBuffers(cap: number = FW.pool): FwBuffers {
  return { p0: new Float32Array(cap * 3), p1: new Float32Array(cap * 3), tm: new Float32Array(cap * 4), col: new Float32Array(cap * 3), size: new Float32Array(cap) };
}

/**
 * 把整場攤進緩衝；回傳實際用了幾顆。
 * 升空尾巴：p0＝海面發射點、p1＝炸開點、tm＝(發射秒, 升空秒, 0, 第幾顆)。
 * 火花：p0＝炸開點、p1＝初速度、tm＝(炸開秒, 壽命, 1 或 2, 阻尼)。
 */
export function fillFwBuffers(s: FwShow, buf: FwBuffers, low: boolean): number {
  const cap = buf.size.length;
  let i = 0;
  const put = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, t0: number, life: number, kind: number, w: number, c: [number, number, number], size: number) => {
    if (i >= cap) return false;
    buf.p0[i * 3] = x0; buf.p0[i * 3 + 1] = y0; buf.p0[i * 3 + 2] = z0;
    buf.p1[i * 3] = x1; buf.p1[i * 3 + 1] = y1; buf.p1[i * 3 + 2] = z1;
    buf.tm[i * 4] = t0; buf.tm[i * 4 + 1] = life; buf.tm[i * 4 + 2] = kind; buf.tm[i * 4 + 3] = w;
    buf.col[i * 3] = c[0]; buf.col[i * 3 + 1] = c[1]; buf.col[i * 3 + 2] = c[2];
    buf.size[i] = size;
    i++;
    return true;
  };
  const trailC = hsl(38, 0.9, 0.78);
  s.bursts.forEach((b, bi) => {
    const tb = b.t / 1000, rise = b.rise / 1000, tl = tb - rise;
    for (let j = 0; j < FW.trail; j++) {
      if (!put(b.lx, FW.waterY, b.lz, b.x, b.y, b.z, tl, rise, FW.K_TRAIL, j, trailC, FW.trailSize - j * 0.3)) return;
    }
    const rnd = mulberry32((s.id * 977 + bi * 7919 + b.kind * 131 + b.n) | 0);
    const n = sparksFor(b.n, low);
    const willow = b.kind === 2;
    const kind = willow ? FW.K_WILLOW : FW.K_SPARK;
    const drag = sparkDrag(b.kind), life = sparkLife(b.kind);
    const c1 = willow ? hsl(42, 0.85, 0.6) : hsl(b.hue, 0.9, 0.62);
    const c2 = hsl(b.hue2, 0.9, 0.64);
    // 圓環：環面大致朝東（廣場在東邊），看得到一個圈
    let ux = 0, uy = 1, uz = 0, vx = 0, vy = 0, vz = 1;
    if (b.kind === 1) {
      const tilt = (rnd() - 0.5) * 1.0, spin = rnd() * Math.PI;
      // 法線 ≈ (1, tilt, 0)；u、v 是環面上兩個正交方向
      const nx = 1, ny = tilt, nz = (rnd() - 0.5) * 0.6;
      const nl = Math.hypot(nx, ny, nz);
      const ax = nx / nl, ay = ny / nl, az = nz / nl;
      // 任取一個不平行的向量做外積
      let px = 0, py = 1, pz = 0;
      if (Math.abs(ay) > 0.9) { px = 0; py = 0; pz = 1; }
      ux = ay * pz - az * py; uy = az * px - ax * pz; uz = ax * py - ay * px;
      const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
      vx = ay * uz - az * uy; vy = az * ux - ax * uz; vz = ax * uy - ay * ux;
      const cs = Math.cos(spin), sn = Math.sin(spin);
      const ux2 = ux * cs + vx * sn, uy2 = uy * cs + vy * sn, uz2 = uz * cs + vz * sn;
      vx = vx * cs - ux * sn; vy = vy * cs - uy * sn; vz = vz * cs - uz * sn;
      ux = ux2; uy = uy2; uz = uz2;
    }
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let k = 0; k < n; k++) {
      let dx: number, dy: number, dz: number, sp = 1;
      if (b.kind === 4) {
        // 愛心：平面朝東（廣場看過去是正的），不加速度亂數，形狀才清楚
        const a = (k / n) * Math.PI * 2;
        const [hz, hy] = heartXY(a);
        dx = (rnd() - 0.5) * 0.08; dy = hy; dz = -hz;
        sp = 1;
      } else if (b.kind === 1) {
        const a = (k / n) * Math.PI * 2 + rnd() * 0.05;
        dx = ux * Math.cos(a) + vx * Math.sin(a);
        dy = uy * Math.cos(a) + vy * Math.sin(a);
        dz = uz * Math.cos(a) + vz * Math.sin(a);
        sp = 0.96 + rnd() * 0.06;
      } else {
        // 費氏球面：均勻分布，再加一點亂
        const y = 1 - ((k + 0.5) / n) * 2, rr = Math.sqrt(Math.max(0, 1 - y * y)), a = k * golden + rnd() * 0.3;
        dx = Math.cos(a) * rr; dy = y; dz = Math.sin(a) * rr;
        sp = 0.86 + rnd() * 0.18;
      }
      const inner = b.kind === 3 && k % 2 === 1;
      if (inner) sp *= 0.55;
      const v = b.r * drag * sp;
      const lifeK = life * (0.85 + rnd() * 0.3);
      if (!put(b.x, b.y, b.z, dx * v, dy * v, dz * v, tb, lifeK, kind, drag, inner ? c2 : c1, willow ? FW.willowSize : FW.sparkSize)) return;
    }
  });
  return i;
}

/** 愛心曲線（單位大小，最大約 1；y 朝上）：a＝0..2π */
export function heartXY(a: number): [number, number] {
  const s = Math.sin(a);
  const x = 16 * s * s * s;
  const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
  return [x / 17, (y + 2.5) / 17];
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

/** 按鈕錯誤訊息（國語、中性） */
export function fwErrText(err: string | undefined, waitMs?: number) {
  switch (err) {
    case 'forbidden': return '這個號碼不能放煙火';
    case 'cooldown': return `煙火還在準備，${Math.max(1, Math.ceil((waitMs ?? 0) / 1000))} 秒後再放`;
    case 'slow': return '按太快了，稍等一下';
    case 'not_joined': case 'offline': case 'timeout': return '連線不穩，等重新連上再放';
    case 'old_server': return '伺服器還沒開放煙火';
    case 'bad_type': return '這種煙火伺服器還不認得';
    case 'bad_color': return '這個顏色伺服器還不認得';
    default: return '煙火沒放出去，再試一次';
  }
}
