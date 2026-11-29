/**
 * 廣場霧裁剪：物件／整區被線性霧「完全蓋住」（距離 ≥ fog.far）就不畫，靠近再恢復。
 * 遲滯避免在霧遠平面來回抖動。
 */

/** 霧遠平面的回復緩衝（公尺）：到 fog.far 就藏，要退回 fog.far − hyst 才再畫 */
export const FOG_CULL_HYST = 4;

/**
 * 目前要不要藏：wasHidden＝上一幀狀態。
 * 消失條件：dist ≥ fogFar（已被霧完全蓋住）；出現條件：dist < fogFar − hyst。
 * 遲滯只放在「回來」那一側，不再把消失點往外推。
 */
export function fogCullHidden(
  dist: number,
  fogFar: number,
  wasHidden: boolean,
  hyst = FOG_CULL_HYST,
): boolean {
  if (!Number.isFinite(dist) || !Number.isFinite(fogFar) || fogFar <= 0) return false;
  const h = Math.max(0, hyst);
  return wasHidden ? dist >= fogFar - h : dist >= fogFar;
}

/** 無遲滯：單次判斷距離是否已超出霧遠平面（蚵棚／船這幀 skip 用） */
export function beyondFogFar(dist: number, fogFar: number): boolean {
  return Number.isFinite(dist) && Number.isFinite(fogFar) && fogFar > 0 && dist > fogFar;
}

/** 這幀實際可用的繪製半徑：不可超過霧遠平面（再加一點餘裕也沒意義） */
export function fogDrawRange(viewR: number, fogFar: number): number {
  if (!(fogFar > 0)) return viewR;
  if (!(viewR > 0)) return fogFar;
  return Math.min(viewR, fogFar);
}

/** 廣場霧裁焦點：中央棚附近；用鏡頭到此點的距離判斷整座廣場要不要畫 */
export const PLAZA_FOG_FOCUS = { x: 0, z: 0 } as const;

export function distToPlazaFogFocus(x: number, z: number): number {
  return Math.hypot(x - PLAZA_FOG_FOCUS.x, z - PLAZA_FOG_FOCUS.z);
}

/** 一般距離遲滯：dist ≥ hideAt 藏，dist < showAt 才再畫（showAt ≤ hideAt） */
export function rangeHidden(dist: number, hideAt: number, showAt: number, wasHidden: boolean): boolean {
  if (!Number.isFinite(dist)) return false;
  return wasHidden ? dist >= showAt : dist >= hideAt;
}

/** 廣場第一段距離裁剪：鏡頭離廣場最近邊緣 ≥ 50 m 藏小東西（椅子、蚵山、煎台、攤販小物、名牌），< 45 m 再畫 */
export const PLAZA_DETAIL_HIDE = 50;
export const PLAZA_DETAIL_SHOW = 45;

export type RectXZ = { minX: number; maxX: number; minZ: number; maxZ: number };

/** 點到 xz 矩形的水平距離（在矩形內＝0） */
export function distToRectXZ(x: number, z: number, r: RectXZ): number {
  const dx = x < r.minX ? r.minX - x : x > r.maxX ? x - r.maxX : 0;
  const dz = z < r.minZ ? r.minZ - z : z > r.maxZ ? z - r.maxZ : 0;
  return Math.hypot(dx, dz);
}

/** 廣場第二段：鏡頭離最近邊緣 ≥ 90 m 建築換成合併遠景剪影，< 85 m 換回 */
export const PLAZA_FARLOD_AT = 90;
export const PLAZA_FARLOD_SHOW = 85;
