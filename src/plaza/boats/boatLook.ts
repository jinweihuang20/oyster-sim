/**
 * 船上／水裡鏡頭的上下看（純邏輯）：上下滑（拖曳）調整仰角，跟岸上一樣「往上滑＝往上看」，
 * 可以抬頭看外海煙火。只改鏡頭看的方向，不碰駕駛搖桿、轉向、拋竿方向（拋竿看的是水平 yaw）。
 */
export const BOAT_LOOK = {
  /** 額外仰角（弧度）：最多往下 0.35、往上 0.95（約 54°） */
  min: -0.35, max: 0.95,
  /** 觸控拖曳靈敏度（同岸上 0.006 × 設定靈敏度） */
  touchK: 0.006,
  /** 滑鼠鎖定靈敏度（同岸上 0.0022 × 設定靈敏度） */
  mouseK: 0.0022,
  /** 最後實際仰角上下限（避免看到正上方翻轉） */
  elMin: -1.2, elMax: 1.25,
} as const;

export const clampBoatLook = (v: number) =>
  Number.isFinite(v) ? Math.max(BOAT_LOOK.min, Math.min(BOAT_LOOK.max, v)) : 0;

/** 拖曳：起點仰角＋手指位移（dy＜0＝往上滑＝往上看）；invY＝設定裡的上下反轉 */
export function boatLookDrag(start: number, dy: number, sens: number, invY: boolean, k: number = BOAT_LOOK.touchK) {
  return clampBoatLook(start - dy * k * sens * (invY ? -1 : 1));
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
