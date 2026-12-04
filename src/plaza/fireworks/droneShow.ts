/**
 * 外海無人機燈光秀：純邏輯（不碰 three／DOM）。
 * 伺服器排好 steps（時間、編隊、色相），客戶端用同 index 連續插值＋呼吸燈。
 */

export const DRONE_FLEET = 128;
/** 外海表演區（對齊煙火海面，略偏西） */
export const DRONE_CX = -187;
export const DRONE_CZ = 0;
export const DRONE_WATER_Y = -0.42;

export const DRONE_FORM = {
  wake: 0,
  constellation: 1,
  ring: 2,
  heart: 3,
  wave: 4,
  star: 5,
  finale: 6,
  land: 7,
  helix: 8,
  twinRing: 9,
  ribbon: 10,
  spiralLand: 11,
  /** 點陣字：朝碼頭（＋X）的 YZ 立面 */
  textLove: 12,
  textHi: 13,
  textGo: 14,
} as const;

export const DRONE_MODES = ['shapes', 'orbit'] as const;
export type DroneMode = (typeof DRONE_MODES)[number];
export const DRONE_MODE_LABEL: Record<DroneMode, string> = {
  shapes: '造型敘事',
  orbit: '流動編隊',
};
export const isDroneMode = (m: unknown): m is DroneMode =>
  typeof m === 'string' && (DRONE_MODES as readonly string[]).includes(m);

export type DroneStep = { t: number; form: number; hue: number };
export type DroneShow = {
  id: number;
  by: string;
  mode: DroneMode | string;
  startIn: number;
  durationMs: number;
  count: number;
  steps: DroneStep[];
};

export function normDroneShow(raw: unknown): DroneShow | null {
  const o = raw as any;
  if (!o || typeof o !== 'object') return null;
  const id = Number(o.id ?? o.Id);
  const startIn = Number(o.startIn ?? o.StartIn);
  const durationMs = Number(o.durationMs ?? o.DurationMs);
  const count = Math.max(1, Math.min(256, Number(o.count ?? o.Count) || DRONE_FLEET));
  const stepsRaw = o.steps ?? o.Steps;
  if (!Number.isFinite(id) || !Number.isFinite(startIn) || !Number.isFinite(durationMs) || !Array.isArray(stepsRaw) || stepsRaw.length < 1)
    return null;
  const steps: DroneStep[] = [];
  for (const s of stepsRaw) {
    const t = Number(s?.t ?? s?.T);
    const form = Number(s?.form ?? s?.Form);
    const hue = Number(s?.hue ?? s?.Hue);
    if (!Number.isFinite(t) || !Number.isFinite(form)) continue;
    steps.push({ t: Math.max(0, t | 0), form: form | 0, hue: Number.isFinite(hue) ? ((hue % 360) + 360) % 360 : 40 });
  }
  if (!steps.length) return null;
  steps.sort((a, b) => a.t - b.t);
  return {
    id,
    by: String(o.by ?? o.By ?? ''),
    mode: String(o.mode ?? o.Mode ?? 'shapes'),
    startIn: startIn | 0,
    durationMs: Math.max(1000, durationMs | 0),
    count,
    steps,
  };
}

export const droneLocalStart = (nowSec: number, startInMs: number) => nowSec + startInMs / 1000;

export function droneAnnounce(s: DroneShow, elapsedSec: number, joinedLate = false) {
  const left = Math.max(0, s.durationMs / 1000 - Math.max(0, elapsedSec));
  const d = left < 60 ? `${Math.max(1, Math.round(left))} 秒` : `${Math.max(1, Math.round(left / 60))} 分`;
  return joinedLate
    ? `外海正在放無人機表演，還有約 ${d}，往碼頭西邊海上看`
    : `無人機表演開始，約 ${d}，往碼頭西邊海上看`;
}

export function droneErrText(err: string | undefined, waitMs?: number) {
  switch (err) {
    case 'forbidden': return '這個號碼不能放無人機表演';
    case 'cooldown': return `還在準備，${Math.max(1, Math.ceil((waitMs ?? 0) / 1000))} 秒後再放`;
    case 'show_running': return '天空秀正在放，等這場放完';
    case 'no_show': return '現在沒有在放的無人機表演';
    case 'slow': return '按太快了，稍等一下';
    case 'not_joined': case 'offline': case 'timeout': return '連線不穩，等重新連上再放';
    case 'old_server': return '伺服器還沒開放這個功能';
    case 'bad_mode': return '這種表演模式伺服器還不認得';
    default: return '無人機表演沒開始，再試一次';
  }
}

/** 寫入 out[i*3..]；同 index 連續以便 morph */
export function fillDroneFormation(form: number, n: number, out: Float32Array, animT = 0) {
  const N = Math.min(n, (out.length / 3) | 0);
  switch (form) {
    case DRONE_FORM.wake: return formWake(N, out, animT);
    case DRONE_FORM.constellation: return formConstellation(N, out);
    case DRONE_FORM.ring: return formRing(N, out, animT);
    case DRONE_FORM.heart: return formHeart(N, out);
    case DRONE_FORM.wave: return formWave(N, out, animT);
    case DRONE_FORM.star: return formStar(N, out, animT);
    case DRONE_FORM.finale: return formFinale(N, out, animT);
    case DRONE_FORM.land: return formLand(N, out, animT);
    case DRONE_FORM.helix: return formHelix(N, out, animT);
    case DRONE_FORM.twinRing: return formTwinRing(N, out, animT);
    case DRONE_FORM.ribbon: return formRibbon(N, out, animT);
    case DRONE_FORM.spiralLand: return formSpiralLand(N, out, animT);
    case DRONE_FORM.textLove: return formText(N, out, 'LOVE');
    case DRONE_FORM.textHi: return formText(N, out, 'HI');
    case DRONE_FORM.textGo: return formText(N, out, 'GO');
    default: return formRing(N, out, animT);
  }
}

function set(out: Float32Array, i: number, x: number, y: number, z: number) {
  const o = i * 3;
  out[o] = x; out[o + 1] = y; out[o + 2] = z;
}

function formWake(n: number, out: Float32Array, t: number) {
  const cols = 16, rows = Math.ceil(n / cols);
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = (i / cols) | 0;
    const lit = Math.min(1, Math.max(0, t * 0.35 - r * 0.08));
    const x = DRONE_CX + (c - (cols - 1) / 2) * 2.2;
    const z = DRONE_CZ + (r - (rows - 1) / 2) * 2.2;
    const y = DRONE_WATER_Y + 1.2 + lit * (18 + r * 0.35);
    set(out, i, x, y, z);
  }
}

function formConstellation(n: number, out: Float32Array) {
  for (let i = 0; i < n; i++) {
    const a = i * 2.399963; // golden angle
    const rad = 6 + (i % 17) * 1.35;
    const y = 28 + (i % 11) * 1.1;
    set(out, i, DRONE_CX + Math.cos(a) * rad, y, DRONE_CZ + Math.sin(a) * rad * 0.85);
  }
}

function formRing(n: number, out: Float32Array, t: number) {
  const spin = t * 0.25;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + spin;
    set(out, i, DRONE_CX + Math.cos(a) * 28, 36, DRONE_CZ + Math.sin(a) * 28);
  }
}

/** 愛心參數曲線（平面朝觀眾略傾） */
function formHeart(n: number, out: Float32Array) {
  for (let i = 0; i < n; i++) {
    const u = (i / n) * Math.PI * 2;
    const hx = 16 * Math.sin(u) ** 3;
    const hy = 13 * Math.cos(u) - 5 * Math.cos(2 * u) - 2 * Math.cos(3 * u) - Math.cos(4 * u);
    set(out, i, DRONE_CX + hx * 1.15, 34 + hy * 0.95, DRONE_CZ + Math.sin(u) * 3);
  }
}

function formWave(n: number, out: Float32Array, t: number) {
  const cols = 16, rows = Math.ceil(n / cols);
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = (i / cols) | 0;
    const x = DRONE_CX + (c - (cols - 1) / 2) * 2.4;
    const z = DRONE_CZ + (r - (rows - 1) / 2) * 2.6;
    const y = 32 + Math.sin(c * 0.55 + t * 2.2) * 4.5 + Math.cos(r * 0.4 - t * 1.4) * 2.2;
    set(out, i, x, y, z);
  }
}

function formStar(n: number, out: Float32Array, t: number) {
  const tips = 5;
  for (let i = 0; i < n; i++) {
    const ring = i < n * 0.55;
    if (ring) {
      const k = i / Math.max(1, (n * 0.55) | 0);
      const tip = Math.floor(k * tips) % tips;
      const f = k * tips - tip;
      const a0 = -Math.PI / 2 + tip * (Math.PI * 2 / tips);
      const a1 = a0 + Math.PI * 2 / tips;
      const r0 = 26, r1 = 12;
      const ra = f < 0.5 ? r0 + (r1 - r0) * (f * 2) : r1 + (r0 - r1) * ((f - 0.5) * 2);
      const a = a0 + (a1 - a0) * f;
      const spin = t * 0.15;
      set(out, i, DRONE_CX + Math.cos(a + spin) * ra, 38, DRONE_CZ + Math.sin(a + spin) * ra);
    } else {
      const j = i - ((n * 0.55) | 0);
      const a = (j / Math.max(1, n - ((n * 0.55) | 0))) * Math.PI * 2 + t * 0.4;
      set(out, i, DRONE_CX + Math.cos(a) * 6, 38 + Math.sin(t + j) * 1.2, DRONE_CZ + Math.sin(a) * 6);
    }
  }
}

function formFinale(n: number, out: Float32Array, t: number) {
  for (let i = 0; i < n; i++) {
    const a = i * 2.399963 + t * 0.2;
    const u = i / n;
    const r = 8 + u * 22;
    const y = 30 + Math.cos(a * 0.7) * 10;
    set(out, i, DRONE_CX + Math.sin(a) * r, y, DRONE_CZ + Math.cos(a) * r);
  }
}

function formLand(n: number, out: Float32Array, t: number) {
  const cols = 16, rows = Math.ceil(n / cols);
  const drop = Math.min(1, t * 0.2);
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = (i / cols) | 0;
    const x = DRONE_CX + (c - (cols - 1) / 2) * 2.2;
    const z = DRONE_CZ + (r - (rows - 1) / 2) * 2.2;
    const y0 = 28 + (r % 3);
    const y = y0 + (DRONE_WATER_Y + 1.5 - y0) * drop;
    set(out, i, x, y, z);
  }
}

function formHelix(n: number, out: Float32Array, t: number) {
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const a = u * Math.PI * 8 + t * 0.9;
    const y = 16 + u * 36;
    const r = 10 + u * 8;
    set(out, i, DRONE_CX + Math.cos(a) * r, y, DRONE_CZ + Math.sin(a) * r);
  }
}

function formTwinRing(n: number, out: Float32Array, t: number) {
  const half = (n / 2) | 0;
  for (let i = 0; i < n; i++) {
    const top = i < half;
    const j = top ? i : i - half;
    const m = top ? half : n - half;
    const a = (j / Math.max(1, m)) * Math.PI * 2 + t * (top ? 0.35 : -0.45);
    const y = top ? 42 : 30;
    const r = top ? 22 : 26;
    set(out, i, DRONE_CX + Math.cos(a) * r, y, DRONE_CZ + Math.sin(a) * r);
  }
}

function formRibbon(n: number, out: Float32Array, t: number) {
  for (let i = 0; i < n; i++) {
    const u = i / Math.max(1, n - 1);
    const z = DRONE_CZ + (u - 0.5) * 55;
    const x = DRONE_CX + Math.sin(u * Math.PI * 3 + t * 1.6) * 14;
    const y = 34 + Math.sin(u * Math.PI * 2 - t * 2) * 6;
    set(out, i, x, y, z);
  }
}

function formSpiralLand(n: number, out: Float32Array, t: number) {
  const drop = Math.min(1, t * 0.18);
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const a = u * Math.PI * 10 + t * 0.5;
    const r = 22 * (1 - drop * 0.7) * (0.3 + u);
    const y = 40 * (1 - drop) + DRONE_WATER_Y + 2;
    set(out, i, DRONE_CX + Math.cos(a) * r, y, DRONE_CZ + Math.sin(a) * r);
  }
}

/** 5×7 點陣（1＝亮）；遠距可讀的短字 */
const FONT5x7: Record<string, string[]> = {
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '01010', '01010', '00100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
};

/**
 * 文字立在 YZ 面、朝碼頭（＋X）。多餘機位排在字後方淡環，不搶字面。
 */
function formText(n: number, out: Float32Array, word: string) {
  const cell = word.length <= 2 ? 2.6 : 2.1;
  const gap = 1;
  const rows = 7;
  const cols = 5;
  const lit: { y: number; z: number }[] = [];
  const W = word.length * (cols + gap) - gap;
  const z0 = -((W - 1) * cell) / 2;
  const y0 = 28;
  for (let ci = 0; ci < word.length; ci++) {
    const g = FONT5x7[word[ci]] ?? FONT5x7.O;
    for (let r = 0; r < rows; r++) {
      const line = g[r] ?? '00000';
      for (let c = 0; c < cols; c++) {
        if (line[c] !== '1') continue;
        // 往西看時右＝−Z：字從左到右要讓 Z 隨字序遞減
        lit.push({
          z: -(z0 + (ci * (cols + gap) + c) * cell),
          y: y0 + (rows - 1 - r) * cell,
        });
      }
    }
  }
  const m = lit.length;
  for (let i = 0; i < n; i++) {
    if (i < m) {
      const p = lit[i];
      set(out, i, DRONE_CX, p.y, DRONE_CZ + p.z);
    } else {
      // 多的機：字後方小弧，不搶字面
      const j = i - m;
      const a = (j / Math.max(1, n - m)) * Math.PI * 1.2 - 0.6;
      set(out, i, DRONE_CX - 4, 34 + Math.sin(a) * 6, DRONE_CZ + Math.cos(a) * 10);
    }
  }
}

/** hsl → rgb 0–1 */
export function droneHueRgb(hue: number, s = 0.85, l = 0.58): [number, number, number] {
  const h = (((hue % 360) + 360) % 360) / 360;
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    let x = t;
    if (x < 0) x += 1; if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
