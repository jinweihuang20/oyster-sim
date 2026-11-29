/**
 * 遊戲按鈕的觸發方式（main.ts 的 btn()、成就鈕都用這個）。
 * - 電腦：按下（pointerdown）就觸發，反應快。
 *   但程式呼叫 el.click()（右上「選單」的格子就是這樣轉按主畫面按鈕）只有 click、沒有 pointerdown
 *   → 也要觸發。只認程式發的 click（isTrusted＝false）：滑鼠點的 click 已經在按下時觸發過，
 *   鍵盤空白鍵按到還停在焦點上的按鈕也不會誤觸（上工時空白鍵有別的用途）。
 * - 手機：放開才觸發，移動超過 12px 算滑動；iOS 偶爾吃掉 pointerup → click 備援，700ms 內不重複。
 * - 按住型（傳 up：雨傘、方向、連射）：按下開始、放開／離開結束，不接 click。
 */
type Ev = Event & { clientX?: number; clientY?: number; isTrusted?: boolean };
export type TapTarget = { addEventListener(type: string, fn: (e: Ev) => void): void };
export type TapOpts = {
  coarse: boolean;
  up?: () => void;
  /** 第一次互動時喚醒音效 */
  resume?: () => void;
  now?: () => number;
};

export function bindTap(el: TapTarget, f: () => void, o: TapOpts) {
  const now = o.now ?? (() => performance.now());
  if (o.up || !o.coarse) {
    el.addEventListener('pointerdown', e => { e.stopPropagation(); o.resume?.(); f(); });
    if (o.up) { el.addEventListener('pointerup', o.up); el.addEventListener('pointerleave', o.up); return; }
    // 程式發的 click（選單 .click() 轉按）：沒有 pointerdown，這裡補觸發
    el.addEventListener('click', e => { if (e.isTrusted === false) f(); });
    return;
  }
  let sx = 0, sy = 0, st = 0, ok = false, fired = -Infinity;
  el.addEventListener('pointerdown', e => { e.stopPropagation(); o.resume?.(); sx = e.clientX ?? 0; sy = e.clientY ?? 0; st = now(); ok = true; });
  el.addEventListener('pointermove', e => { if (ok && Math.hypot((e.clientX ?? 0) - sx, (e.clientY ?? 0) - sy) > 12) ok = false; });
  el.addEventListener('pointercancel', () => { ok = false; });
  el.addEventListener('pointerup', e => { e.stopPropagation(); if (ok && now() - st < 800) { fired = now(); f(); } ok = false; });
  el.addEventListener('click', e => { e.stopPropagation(); if (now() - fired > 700) { fired = now(); f(); } });
}
