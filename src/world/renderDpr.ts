/**
 * 暫時拉高畫布解析度：main.ts 的 resize() 會先看這裡。
 * 錄高畫質影片、煙火播放可以同時要，取較高的那個；
 * 某個結束就只清自己的，還有別的就留著。全部清掉後回到原本的（手機／省電上限）解析度。
 */
const boosts = new Map<string, number>();
let apply: (() => void) | null = null;

function peek(): number | null {
  let m = -Infinity;
  for (const v of boosts.values()) if (v > m) m = v;
  return m > 0 && Number.isFinite(m) ? m : null;
}

/** @param key 預設 record（釣魚回放）；煙火用 'fw'，或直接呼叫 setFireworksDpr */
export function setRenderDprBoost(v: number | null, key = 'record') {
  const prev = peek();
  const next = v != null && Number.isFinite(v) && v > 0 ? v : null;
  if (next == null) boosts.delete(key);
  else boosts.set(key, next);
  if (peek() !== prev) apply?.();
}
export const renderDprBoost = () => peek();
/** main.ts 註冊：倍率變了就重算畫布大小 */
export function onRenderDprChange(f: (() => void) | null) { apply = f; }

/** 煙火播放期間希望達到的解析度倍率（不超過裝置本身的 DPR） */
export const FW_DPR = 1.5;

/**
 * 煙火開始／結束：播放中把倍率設成約 1.5（不超過裝置 DPR）。
 * 實際畫布倍率由呼叫端跟原本上限取較高的那個，所以電腦原本 2 倍不會被拉低。
 */
export function setFireworksDpr(on: boolean, deviceDpr?: number) {
  const dev = deviceDpr ?? (typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1);
  setRenderDprBoost(on ? Math.min(FW_DPR, dev) : null, 'fw');
}

/**
 * 畫布實際倍率：原本上限與暫時拉高取較大，且不超過裝置 DPR。
 * 這樣電腦原本 2 倍不會被煙火的 1.5 拉低；手機／省電則會升到約 1.5。
 */
export function pickRenderDpr(device: number, cap: number, boost: number | null) {
  const d = Math.max(0.01, device);
  const c = Math.min(d, cap);
  return boost == null ? c : Math.max(c, Math.min(d, boost));
}
