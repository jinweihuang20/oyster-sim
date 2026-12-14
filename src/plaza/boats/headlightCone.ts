/**
 * 船頭燈打在水面的光錐（純數學，給 boatScene.coneTex 畫貼圖、給測試檢查方向）。
 * d＝離船頭往前多遠，0＝船頭、1＝光錐最遠端（幾何 z＝0 → z＝-1）。
 * 從船頭看：船頭附近窄而亮，越往前越寬、越淡。
 */

/** 光錐半寬（貼圖寬度的比例） */
export const coneHalfWidth = (d: number) => 0.12 + 0.38 * d;

/** 光錐中心線的亮度 0～1；船頭那一點用 min(1, d*6) 慢慢淡入，不留硬邊 */
export function coneAlpha(d: number, u = 0): number {
  const half = coneHalfWidth(d);
  return Math.max(0, 1 - Math.abs(u) / half) * Math.pow(1 - d, 1.3) * Math.min(1, d * 6);
}

/**
 * 貼圖第 y 列（0＝畫布最上列）對應的 d。
 * CanvasTexture 預設 flipY＝true：畫布最上列對到 UV v＝1，而光錐平面的 v＝1 在 z＝-1（最遠端）。
 * 所以貼圖不翻轉（flipY＝false）時，畫布最下列才是船頭；這裡照 flipY＝false 的對應回傳。
 */
export const coneRowD = (y: number, height = 128) => 1 - y / (height - 1);
