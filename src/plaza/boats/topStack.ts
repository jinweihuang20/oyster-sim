/**
 * 頂端堆疊（#pzTopStack）：一欄由上往下排——魚群湧現細條、自動駕駛列，彼此不會疊。
 * 位置依畫面上「實際看得見」的頂列元件切 class（.stkUp／.stkEnd），不是只看「在船上」：
 *   釣魚工具列（#fishActs）看得見＝維持在頂列正下方（+46px，矮螢幕 +44px），讓開釣魚小鈕
 *   沒有釣魚列、但船貨（#boatCargo）在頂列正中且螢幕夠寬＝跟頂列同一高、靠右（用釣魚列空出來的位置，避開置中船貨）
 *   其餘（走路／游泳／船上還沒釣魚也沒船貨）＝跟離開／地圖鈕同一列（置中，水平內縮避開常駐鈕）
 * 窄螢幕有船貨時右邊塞不下，改走「頂列下方」，避免蓋住船貨。
 * 其他浮在上方的東西（提示、船速框、雷達、公告）讀這裡量到的兩個 CSS 變數往下讓：
 *   --stk-b：堆疊實際底緣（距畫面頂，px；沒有任何內容＝0）
 *   --stk-h：堆疊高度＋10（沒有內容＝0），給 margin-top 用
 */
export const TOP_STACK_ID = 'pzTopStack';
/** 有船貨時，要靠右跟頂列同一高，螢幕寬至少要這麼多，否則改排到頂列下方。 */
export const TOP_STACK_WIDE_MIN = 900;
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

/** 頂列元件是不是真的佔了位置（看尺寸，不是只看狀態旗標；display:none／!important 隱藏都算看不見）。 */
export function plazaHudElVisible(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  return el.offsetWidth > 0 && el.offsetHeight > 0;
}

export type PlazaTopHudFlags = { fishActs: boolean; cargo: boolean; wide: boolean };
/** 讀目前畫面上釣魚工具列、船貨是否看得見，以及畫面夠不夠寬。 */
export function plazaTopHudFlags(): PlazaTopHudFlags {
  if (typeof document === 'undefined') return { fishActs: false, cargo: false, wide: true };
  const w = typeof innerWidth === 'number' ? innerWidth : TOP_STACK_WIDE_MIN;
  return {
    fishActs: plazaHudElVisible(document.getElementById('fishActs')),
    cargo: plazaHudElVisible(document.getElementById('boatCargo')),
    wide: w >= TOP_STACK_WIDE_MIN,
  };
}

/** up＝與離開／地圖同一列置中；upEnd＝同一列靠右（避開置中船貨）；down＝該列下方。 */
export type PlazaTopStackKind = 'up' | 'upEnd' | 'down';
export function plazaTopStackKind(s: PlazaTopHudFlags): PlazaTopStackKind {
  if (s.fishActs) return 'down';
  if (s.cargo) return s.wide ? 'upEnd' : 'down';
  return 'up';
}

/** 套用 .stkUp／.stkEnd；位置變了就重算 --stk-b／--stk-h（含 transition 結束後再量一次）。 */
export function applyPlazaTopStackKind(kind: PlazaTopStackKind) {
  if (typeof document === 'undefined') return;
  const el = document.getElementById(TOP_STACK_ID);
  if (!el) return;
  const up = kind !== 'down';
  const end = kind === 'upEnd';
  if (el.classList.contains('stkUp') === up && el.classList.contains('stkEnd') === end) return;
  el.classList.toggle('stkUp', up);
  el.classList.toggle('stkEnd', end);
  syncTopStackVars();
  const done = (ev: TransitionEvent) => {
    if (ev.target !== el || (ev.propertyName && ev.propertyName !== 'top')) return;
    el.removeEventListener('transitionend', done);
    syncTopStackVars();
  };
  el.addEventListener('transitionend', done);
}
