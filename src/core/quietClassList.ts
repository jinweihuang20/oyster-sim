/**
 * CR-46 降溫：classList.add／remove 依規格「不管有沒有變」都會重寫 class 屬性，產生 MutationRecord。
 * 主迴圈每幀 add 已有的 class（環視鈕、撐傘鈕、body 的 onShift…），每秒觸發上百筆變動，
 * 連帶喚醒好幾個 MutationObserver（動態牆定位會 getBoundingClientRect 強制排版、文字標記掃整頁）。
 * 這裡只在真的有變時才呼叫原生方法，結果完全相同。
 */
export function installQuietClassList() {
  const P = typeof DOMTokenList !== 'undefined' ? DOMTokenList.prototype : null;
  if (!P || (P as any).__quiet) return;
  const add = P.add, remove = P.remove;
  P.add = function (this: DOMTokenList, ...tokens: string[]) {
    for (const t of tokens) if (!this.contains(t)) return add.apply(this, tokens);
  };
  P.remove = function (this: DOMTokenList, ...tokens: string[]) {
    for (const t of tokens) if (this.contains(t)) return remove.apply(this, tokens);
  };
  (P as any).__quiet = true;
}
installQuietClassList();
