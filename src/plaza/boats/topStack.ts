/**
 * 頂端堆疊（#pzTopStack）：頂列／釣魚小鈕那一排的正下方，一欄由上往下排——魚群湧現細條、自動駕駛列。
 * 兩者都在同一個 flex 欄裡，彼此不可能疊在一起；其他浮在上方的東西（提示、船速框、雷達、公告）
 * 讀這裡量到的兩個 CSS 變數往下讓：
 *   --stk-b：堆疊實際底緣（距畫面頂，px；沒有任何內容＝0）
 *   --stk-h：堆疊高度＋10（沒有內容＝0），給 margin-top 用
 */
export const TOP_STACK_ID = 'pzTopStack';
let key = '';
export function topStackBox(): { bottom: number; h: number } {
  if (typeof document === 'undefined') return { bottom: 0, h: 0 };
  const el = document.getElementById(TOP_STACK_ID);
  if (!el) return { bottom: 0, h: 0 };
  let any = false;
  for (const c of Array.from(el.children)) if ((c as HTMLElement).offsetHeight > 0) { any = true; break; }
  if (!any) return { bottom: 0, h: 0 };
  const r = el.getBoundingClientRect();
  return { bottom: r.bottom, h: r.height };
}
/** 量一次並寫進 :root；沒變就不寫 */
export function syncTopStackVars() {
  if (typeof document === 'undefined') return;
  const { bottom, h } = topStackBox();
  const b = Math.round(bottom), hh = h > 0 ? Math.round(h) + 10 : 0;
  const k = `${b}|${hh}`;
  if (k === key) return;
  key = k;
  const st = document.documentElement.style;
  if (b > 0) { st.setProperty('--stk-b', `${b}px`); st.setProperty('--stk-h', `${hh}px`); }
  else { st.removeProperty('--stk-b'); st.removeProperty('--stk-h'); }
}
export function clearTopStackVars() {
  key = '';
  if (typeof document === 'undefined') return;
  const st = document.documentElement.style;
  st.removeProperty('--stk-b'); st.removeProperty('--stk-h');
}
