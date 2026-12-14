/**
 * 獎勵提示（撈到漂流箱等）：獨立一條，不跟共用的 #toast 搶位子。
 * - 共用 #toast 只有一格，誰最後呼叫誰贏（有人進出廣場、撞船、其他提示都會把它蓋掉），而且上方小條是半透明＋毛玻璃，海面天空一霧就糊。
 * - 這裡：淺色細條、無 backdrop-filter／無發光陰影、同行小字金額；自己的計時（不吃主迴圈 dt），約 2.8 秒後淡出。
 */
export type RewardKind = 'mine' | 'feed';
export type RewardItem = { id: number; key: string; kind: RewardKind; label: string; amount: string; until: number };

export const REWARD_SEC = { mine: 2.8, feed: 2.6, fade: 0.35, max: 3 } as const;

/** 純邏輯：加一筆（同 key 只留新的；超過上限丟最舊的） */
export function pushReward(list: RewardItem[], it: RewardItem, max: number = REWARD_SEC.max): RewardItem[] {
  const out = list.filter(x => x.key !== it.key);
  out.push(it);
  while (out.length > max) out.shift();
  return out;
}
/** 純邏輯：過期的拿掉 */
export const liveRewards = (list: RewardItem[], now: number) => list.filter(x => x.until > now);

let host: HTMLElement | null = null;
let seq = 0;
let items: RewardItem[] = [];
const nodes = new Map<number, HTMLElement>();

function ensureHost() {
  if (host && host.isConnected) return host;
  host = document.createElement('div');
  host.id = 'rewardToasts';
  host.setAttribute('aria-live', 'polite');
  document.body.appendChild(host);
  watchBelow();
  return host;
}

function drop(id: number) {
  const el = nodes.get(id); if (!el) return;
  nodes.delete(id);
  el.classList.remove('on'); el.classList.add('out');
  window.setTimeout(() => el.remove(), REWARD_SEC.fade * 1000 + 40);
}

/** 顯示一筆獎勵。kind=mine：自己拿到；feed：別人拿到的公告（膠囊） */
export function rewardToast(label: string, amount: string, kind: RewardKind = 'mine', key = `${kind}:${label}:${amount}`, sec?: number, gold = false) {
  if (typeof document === 'undefined') return;
  const h = ensureHost();
  const life = sec ?? REWARD_SEC[kind];
  const it: RewardItem = { id: ++seq, key, kind, label, amount, until: performance.now() + life * 1000 };
  const before = new Set(items.map(x => x.id));
  items = pushReward(items, it);
  for (const id of before) if (!items.some(x => x.id === id)) drop(id);
  const el = document.createElement('div');
  el.className = `rwT ${kind}${gold ? ' gold' : ''}`; // gold＝金色異色魚：靜態金色框（沒有動畫、沒有發光）
  const a = document.createElement('b'); a.className = 'rwAmt'; a.textContent = amount;
  const l = document.createElement('span'); l.className = 'rwLbl'; l.textContent = label;
  if (kind === 'mine') el.append(l, a); else el.append(l, document.createTextNode(' '), a);
  h.appendChild(el); nodes.set(it.id, el);
  // 下一幀再加 .on，才有淡入
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
  window.setTimeout(() => { items = liveRewards(items, performance.now() + 1); drop(it.id); }, life * 1000);
}

/** 離開廣場時清掉 */
export function clearRewardToasts() {
  for (const id of [...nodes.keys()]) drop(id);
  items = [];
}

// ---------------- 上方提示不要疊在獎勵提示上 ----------------
// 釣魚中 #toast.top／#bcBanner 和 #rewardToasts 用同一個 top，同時出現會疊在一起。
// 獎勵提示還在畫面上時，把跟它重疊的上方提示往下排到獎勵提示下面；獎勵提示收掉就還原。
const BELOW_GAP = 6;
let belowObs: MutationObserver | null = null;
let belowQueued = false;
const shifted = new Set<HTMLElement>();

/** 純邏輯：兩個矩形有沒有重疊（邊碰邊不算） */
export function rectsOverlap(a: { top: number; bottom: number; left: number; right: number }, b: { top: number; bottom: number; left: number; right: number }): boolean {
  return a.top < b.bottom && b.top < a.bottom && a.left < b.right && b.left < a.right;
}

function rewardBox(): DOMRect | null {
  if (!host || !host.isConnected) return null;
  let box: DOMRect | null = null;
  for (const c of Array.from(host.children) as HTMLElement[]) {
    if (c.classList.contains('out') || c.offsetHeight <= 0) continue;
    const r = c.getBoundingClientRect();
    box = box ? new DOMRect(Math.min(box.left, r.left), Math.min(box.top, r.top), Math.max(box.right, r.right) - Math.min(box.left, r.left), Math.max(box.bottom, r.bottom) - Math.min(box.top, r.top)) : r;
  }
  return box;
}

function syncBelow() {
  belowQueued = false;
  if (typeof document === 'undefined') return;
  const targets = [document.getElementById('toast'), document.getElementById('bcBanner')].filter((e): e is HTMLElement => !!e);
  const box = rewardBox();
  for (const t of targets) {
    const isTop = t.id === 'bcBanner' || t.classList.contains('top');
    if (!box || !isTop || !t.classList.contains('on')) { if (shifted.delete(t)) t.style.removeProperty('top'); continue; }
    // 先拿掉自己上次的位移，量原本的位置
    if (shifted.has(t)) t.style.removeProperty('top');
    const r = t.getBoundingClientRect();
    if (r.height > 0 && rectsOverlap(r, box)) {
      t.style.setProperty('top', `${Math.round(box.bottom + BELOW_GAP)}px`, 'important');
      shifted.add(t);
    } else shifted.delete(t);
  }
}
function queueBelow() {
  if (belowQueued || typeof requestAnimationFrame === 'undefined') return;
  belowQueued = true;
  requestAnimationFrame(() => requestAnimationFrame(syncBelow));
}
function watchBelow() {
  if (belowObs || typeof MutationObserver === 'undefined') return;
  belowObs = new MutationObserver(muts => {
    for (const m of muts) for (const n of Array.from(m.addedNodes)) {
      const e = n as HTMLElement;
      if (e.nodeType === 1 && e.id === 'bcBanner') belowObs!.observe(e, { attributes: true, attributeFilter: ['class'], childList: true });
    }
    queueBelow();
  });
  // 只看這幾個提示本身的 class 與內容，不看整個 body（避免每幀都重量）
  const opt: MutationObserverInit = { attributes: true, attributeFilter: ['class'], childList: true };
  if (host) belowObs.observe(host, opt);
  for (const id of ['toast', 'bcBanner']) { const e = document.getElementById(id); if (e) belowObs.observe(e, opt); }
  // #bcBanner 可能比較晚才建立：加進 body 時再開始看它
  belowObs.observe(document.body, { childList: true });
  window.addEventListener('resize', queueBelow);
}
