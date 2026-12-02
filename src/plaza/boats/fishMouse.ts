/**
 * 電腦版釣魚的滑鼠操作（純邏輯，跟鍵盤並存）。
 *
 * 對照：左鍵＝空白鍵（待機時按住蓄力、放開拋竿；拋出去之後按住收線／收竿）、右鍵＝J（抽竿）。
 *
 * 拖曳與釣魚怎麼共存：電腦版滑鼠看鏡頭靠 Pointer Lock（鎖住游標後，滑鼠一動鏡頭就轉，跟有沒有按鍵無關）。
 * 所以「轉鏡頭」和「按鈕」本來就是兩條獨立的線：按住左鍵蓄力或收線時照樣可以一邊移動滑鼠轉鏡頭
 * （蓄力時邊轉邊瞄準，放開就往鏡頭方向拋），動作只看「鍵有沒有按著」，不看滑鼠有沒有移動，
 * 所以拖曳不會取消、也不會卡住釣魚。純轉鏡頭（沒按鍵）不會產生任何釣魚動作。
 * 還沒鎖住游標時的那一下點擊只是用來鎖住游標（由廣場主程式處理），不算釣魚動作。
 */
export type FishMouseHeld = 'cast' | 'reel' | null;
export type FishMouseState = { held: FishMouseHeld };
export const FISH_MOUSE_IDLE: FishMouseState = { held: null };

/** 這一刻滑鼠能不能操作釣魚 */
export type FishMouseCtx = {
  /** 釣魚狀態機階段（'off'＝沒在釣魚） */
  phase: string;
  /** 精彩回放中（回放有自己的操作） */
  replay: boolean;
  /** 換餌／圖鑑面板開著 */
  panel: boolean;
  /** 游標已鎖住（滑鼠看鏡頭中）；沒鎖住的點擊只拿來鎖游標 */
  locked: boolean;
  /** 事件來自被鎖住的那個畫布（不是畫面上別的按鈕、輸入框） */
  onLockTarget: boolean;
};
export type FishMouseEv = { kind: 'down' | 'up' | 'cancel'; button?: number };
export type FishMouseDo = 'charge' | 'release' | 'reelDown' | 'reelUp' | 'jerk' | null;

export function fishMouseCanAct(c: FishMouseCtx): boolean {
  return c.phase !== 'off' && !c.replay && !c.panel && c.locked && c.onLockTarget;
}

/**
 * 滑鼠事件 → 釣魚動作。
 * 按下：左鍵待機＝蓄力、其他階段＝收線；右鍵＝抽竿（左鍵按住時也能抽，路亞邊收邊抽）。
 * 放開／取消（視窗失焦、離開釣魚）：照這次按下的動作收尾，就算中途面板開了、游標解鎖了也一定放得掉。
 */
export function fishMouseStep(s: FishMouseState, ev: FishMouseEv, c: FishMouseCtx): { state: FishMouseState; act: FishMouseDo } {
  if (ev.kind === 'down') {
    if (!fishMouseCanAct(c)) return { state: s, act: null };
    if (ev.button === 2) return { state: s, act: 'jerk' };
    if (ev.button === 0 && !s.held) return c.phase === 'idle' ? { state: { held: 'cast' }, act: 'charge' } : { state: { held: 'reel' }, act: 'reelDown' };
    return { state: s, act: null };
  }
  if (ev.kind === 'up' && ev.button !== 0) return { state: s, act: null };
  if (s.held === 'cast') return { state: FISH_MOUSE_IDLE, act: 'release' };
  if (s.held === 'reel') return { state: FISH_MOUSE_IDLE, act: 'reelUp' };
  return { state: s, act: null };
}
