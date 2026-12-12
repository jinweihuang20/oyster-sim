/**
 * 外海跳傘（純邏輯，不碰 three.js／DOM）。
 * 船開到外海（離岸 ≥ CHUTE.deepR，跟釣魚深水同一條線）才能跳。
 * 小飛機照伺服器時間繞圈，大家看到同一架；跳下去後本機模擬，位置回報伺服器。
 * 伺服器 StatsServer/Plaza/PlazaWorld.Chute.cs 用同一組數字。
 */
import { PB } from './boatLogic';

export const CHUTE = {
  /** 離岸多遠才算外海、可以跳（伺服器 ChuteDeepR 同值；釣魚 FishDeepR 也是 35） */
  deepR: 35,
  /** 客戶端按鈕門檻，比伺服器嚴一點，免得按了被拒 */
  hintR: 36,
  /** 飛機高度、繞圈半徑、圈心（全在海面範圍內） */
  planeY: 46,
  radius: 26,
  cx: -96,
  cz: 0,
  /** 繞一圈秒數 */
  period: 26,
  /** 自由落體秒數，之後自動開傘 */
  freeFallS: 1.7,
  /** 開傘後下沉速度、往前飄速度、轉向 */
  sink: 3.4,
  fwd: 5.2,
  turn: 1.5,
  /** 風速（公尺／秒），方向慢慢轉 */
  wind: 1.1,
  /** 位置回報頻率 */
  syncHz: 5,
  /** 最久幾秒一定落水 */
  maxS: 22,
  /** 至少飛這麼久才准落地（伺服器同值） */
  minLandS: 5,
} as const;

/** 離本島岸（碼頭或廣場西緣）；不算沙洲、馬桶。同伺服器 DistToShore。 */
export function distToShore(x: number, z: number) {
  const shore = Math.abs(z) <= PB.shoreZ ? Math.max(0, PB.shoreX - x) : 999;
  const cx = Math.min(PB.pierX0, Math.max(PB.pierX1, x));
  const cz = Math.min(PB.pierHalfW, Math.max(-PB.pierHalfW, z));
  return Math.min(shore, Math.hypot(x - cx, z - cz));
}

/** 船在外海才顯示跳傘鈕 */
export const chuteOffshore = (x: number, z: number, hint = true) => distToShore(x, z) >= (hint ? CHUTE.hintR : CHUTE.deepR);

export type PlanePose = { x: number; y: number; z: number; h: number };

/** 把角度收進 (−π, π]，避免伺服器時間直接乘出來變成很大的數，單精度浮點就對不準 */
export function wrapHeading(h: number) {
  return Math.atan2(Math.sin(h), Math.cos(h));
}

/** 飛機在 nowMs（伺服器毫秒時間）的位置與朝向。前進向量跟船一樣：(-sin h, -cos h)。 */
export function planeAt(nowMs: number): PlanePose {
  // 先收成圈內的相位，unix 毫秒也不會把角度撐到幾億弧度
  const turn = ((nowMs / 1000) % CHUTE.period + CHUTE.period) % CHUTE.period;
  const a = (turn / CHUTE.period) * Math.PI * 2;
  const x = CHUTE.cx + Math.cos(a) * CHUTE.radius;
  const z = CHUTE.cz + Math.sin(a) * CHUTE.radius;
  // dx/da = -sin a，dz/da = cos a；要 (-sin h, -cos h) 同向 → h = π − a
  const h = wrapHeading(Math.PI - a);
  return { x, y: CHUTE.planeY, z, h };
}

export type ChuteSt = {
  x: number; y: number; z: number; h: number;
  /** 垂直速度（往下為負） */
  vy: number;
  /** 已飛秒數 */
  t: number;
  /** 傘已打開 */
  open: boolean;
};

export function newChute(x: number, y: number, z: number, h: number): ChuteSt {
  return { x, y, z, h, vy: -2, t: 0, open: false };
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** 風：慢慢轉一圈，大家同一時刻同一方向（跟飛機一樣用絕對時間） */
export function chuteWind(nowMs: number) {
  const a = ((nowMs / 1000) % (Math.PI * 2 / 0.07)) * 0.07;
  return { x: Math.cos(a) * CHUTE.wind, z: Math.sin(a) * CHUTE.wind };
}

/**
 * 跳傘一步。thr −1～1（W 往前飄快一點、S 收慢）、steer −1～1（A／D）。
 * 開傘前幾乎不能轉；開傘後自動往前飄，不用一直按。
 */
export function stepChute(s: ChuteSt, thr: number, steer: number, dt: number, nowMs: number) {
  s.t += dt;
  if (!s.open && s.t >= CHUTE.freeFallS) s.open = true;
  const turn = s.open ? CHUTE.turn : 0.45;
  s.h = wrapHeading(s.h - clamp(steer, -1, 1) * turn * dt);
  const fx = -Math.sin(s.h), fz = -Math.cos(s.h);
  if (!s.open) {
    s.vy = Math.max(-16, s.vy - 18 * dt);
    const sp = 3.2;
    s.x += fx * sp * dt;
    s.z += fz * sp * dt;
  } else {
    s.vy += (-CHUTE.sink - s.vy) * Math.min(1, dt * 4);
    const go = thr < -0.05 ? 0.45 : 0.72 + 0.28 * Math.max(0, clamp(thr, -1, 1));
    const w = chuteWind(nowMs);
    s.x += (fx * CHUTE.fwd * go + w.x) * dt;
    s.z += (fz * CHUTE.fwd * go + w.z) * dt;
  }
  s.y += s.vy * dt;
  s.x = clamp(s.x, PB.sea.x0, PB.sea.x1);
  s.z = clamp(s.z, PB.sea.z0, PB.sea.z1);
  if (s.t >= CHUTE.maxS) s.y = Math.min(s.y, PB.waterY);
}

/** 碰到水面（或飛太久）就算落水 */
export const chuteLanded = (s: ChuteSt) => s.y <= PB.waterY + 0.28 || s.t >= CHUTE.maxS;
