/**
 * 頂端堆疊（#pzTopStack）：一欄由上往下排——魚群湧現細條、自動駕駛列，彼此不會疊。
 * 位置依狀態切一個 class（.stkUp）：
 *   走路／游泳／乘客（沒在釣魚、自己沒在開船）＝跟左上離開／地圖鈕同一列（置中，水平內縮避開常駐鈕）
 *   釣魚或自己開船＝維持在該列正下方（+46px，矮螢幕 +44px），避開 #fishActs、船貨、船速框
 * 其他浮在上方的東西（提示、船速框、雷達、公告）讀這裡量到的兩個 CSS 變數往下讓：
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

/** 頂端堆疊要不要上移：釣魚或自己開船時維持在頂列鈕下方，其餘上移到與離開／地圖鈕同一列。 */
export type PlazaTopStackKind = 'up' | 'down';
export function plazaTopStackKind(s: { fishing: boolean; driving: boolean }): PlazaTopStackKind {
  return s.fishing || s.driving ? 'down' : 'up';
}

/** 套用 .stkUp；位置變了就重算 --stk-b／--stk-h（含 transition 結束後再量一次）。 */
export function applyPlazaTopStackKind(kind: PlazaTopStackKind) {
  if (typeof document === 'undefined') return;
  const el = document.getElementById(TOP_STACK_ID);
  if (!el) return;
  const up = kind === 'up';
  if (el.classList.contains('stkUp') === up) return;
  el.classList.toggle('stkUp', up);
  syncTopStackVars();
  const done = (ev: TransitionEvent) => {
    if (ev.target !== el || (ev.propertyName && ev.propertyName !== 'top')) return;
    el.removeEventListener('transitionend', done);
    syncTopStackVars();
  };
  el.addEventListener('transitionend', done);
}
