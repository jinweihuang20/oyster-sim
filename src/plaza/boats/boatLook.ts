import { LOOK_SENS, lookDelta } from '../../input/lookSens';

/**
 * 船上／水裡鏡頭的上下看（純邏輯）：上下滑（拖曳）調整仰角，跟岸上一樣「往上滑＝往上看」，
 * 可以抬頭看外海煙火。只改鏡頭看的方向，不碰駕駛搖桿、轉向、拋竿方向（拋竿看的是水平 yaw）。
 */
export const BOAT_LOOK = {
  /** 額外仰角（弧度）：最多往下 0.35、往上 0.95（約 54°） */
  min: -0.35, max: 0.95,
  /** 觸控拖曳靈敏度（同岸上 LOOK_SENS.touchK × 設定靈敏度） */
  touchK: LOOK_SENS.touchK,
  /** 滑鼠鎖定靈敏度（同岸上 LOOK_SENS.mouseK × 設定靈敏度） */
  mouseK: LOOK_SENS.mouseK,
  /** 最後實際仰角上下限（避免看到正上方翻轉） */
  elMin: -1.2, elMax: 1.25,
} as const;

export const clampBoatLook = (v: number) =>
  Number.isFinite(v) ? Math.max(BOAT_LOOK.min, Math.min(BOAT_LOOK.max, v)) : 0;

/** 拖曳：起點仰角＋手指位移（dy＜0＝往上滑＝往上看）；invY＝設定裡的上下反轉 */
export function boatLookDrag(start: number, dy: number, sens: number, invY: boolean, k: number = BOAT_LOOK.touchK) {
  return clampBoatLook(start + lookDelta(dy, sens, invY, k));
}

type V3 = { x: number; y: number; z: number };

/**
 * 把「鏡頭→注視點」的方向往上抬 add 弧度（水平方向不變），寫進 out。
 * add＝0 原樣回傳；最後仰角夾在 elMin～elMax。
 */
export function tiltLook(cam: V3, look: V3, add: number, out: V3): V3 {
  const dx = look.x - cam.x, dy = look.y - cam.y, dz = look.z - cam.z;
  if (!add) { out.x = look.x; out.y = look.y; out.z = look.z; return out; }
  const h = Math.hypot(dx, dz);
  const len = Math.hypot(h, dy) || 1;
  const el = Math.max(BOAT_LOOK.elMin, Math.min(BOAT_LOOK.elMax, Math.atan2(dy, h) + add));
  const hx = h > 1e-6 ? dx / h : 0, hz = h > 1e-6 ? dz / h : -1;
  out.x = cam.x + hx * Math.cos(el) * len;
  out.y = cam.y + Math.sin(el) * len;
  out.z = cam.z + hz * Math.cos(el) * len;
  return out;
}

/**
 * 開船／坐船／游泳的追船鏡頭左右轉（純邏輯）：左右滑（拖曳）把鏡頭繞著船轉，跟岸上一樣「往左滑＝往右看」的方向慣例
 * （同 main 的 tYaw：yaw −＝ dx）。不碰駕駛搖桿、方向鍵轉向、拋竿方向（站起來釣魚用自己的第三人稱鏡頭）。
 * 放開以後：船停著＝留在原地（可以慢慢看四周）；船在跑（或在游）＝停一下再慢慢轉回船後面，免得一直倒著開。
 */
export const BOAT_YAW = {
  /** 觸控拖曳靈敏度（同岸上 LOOK_SENS.touchK × 設定靈敏度） */
  touchK: LOOK_SENS.touchK,
  /** 滑鼠鎖定靈敏度（同岸上 LOOK_SENS.mouseK × 設定靈敏度） */
  mouseK: LOOK_SENS.mouseK,
  /** 放開後先停多久（秒）才開始轉回 */
  holdS: 1.2,
  /** 轉回速度（每秒剩下的比例 1−e^(−k·dt)） */
  backK: 1.8,
  /** 速度超過這個（公尺／秒）才轉回 */
  moveV: 1.2,
} as const;

/** 角度包到 −π～π */
export const wrapYaw = (a: number) => (Number.isFinite(a) ? Math.atan2(Math.sin(a), Math.cos(a)) : 0);

/** 拖曳：起點偏角＋手指水平位移（dx＞0＝往右滑＝鏡頭往左轉，同岸上）；invX＝設定裡的左右反轉 */
export function boatYawDrag(start: number, dx: number, sens: number, invX: boolean, k: number = BOAT_YAW.touchK) {
  return wrapYaw(start + lookDelta(dx, sens, invX, k));
}

export type BoatYawSt = { off: number; idle: number };
export const newBoatYaw = (): BoatYawSt => ({ off: 0, idle: 0 });

/** 每幀：held＝手指／滑鼠正在轉；speed＝船（或游泳）的速度。回傳 off */
export function stepBoatYaw(st: BoatYawSt, dt: number, held: boolean, speed: number): number {
  if (held) { st.idle = 0; return st.off; }
  st.idle += dt;
  if (st.off !== 0 && Math.abs(speed) > BOAT_YAW.moveV && st.idle > BOAT_YAW.holdS) {
    st.off *= Math.exp(-BOAT_YAW.backK * dt);
    if (Math.abs(st.off) < 0.002) st.off = 0;
  }
  return st.off;
}
