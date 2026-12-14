/**
 * 「我的水族箱」面板：3D 大缸＋清單（點一下跟拍、放生要再確認）＋餵食＋擴充。
 * 從圖鑑「魚類」分頁、主畫面功能列、≡ 選單（工寮／廣場／主畫面都有）打開；只用 HTTP，不用在廣場也能看、能餵。
 * 舊伺服器／沒網路：面板照開，說明原因，不會壞。
 */
import { aquaGet, aquaFeed, aquaRelease, aquaExpand, aquaList, aquaUnlist, type AquaRes } from './aquaNet';
import { aquaErrText, aquaGroups, expandConfirmText, expandOffer, feedHint, fmtKg, fmtMoney, hungerLook, loadPlatesOn, savePlatesOn, normPrice, FEED_COOL_S, FEED_NAME, TIER_NAME, type Aqua, type AquaFish } from './aquaLogic';
import { fillDealBox } from './aquaDeals';
import { claimAquaPayouts } from './aquaPay';
import { mountAqua3d, type AquaView } from './aqua3d';

export type AquaDeps = {
  pid: () => string;
  money: () => number;
  spend: (n: number, via: string) => boolean;
  oysterLeft: () => number;
  useOyster: () => void;
  shrimp: () => number;
  useShrimp: () => void;
  lo: () => boolean;
  toast: (msg: string) => void;
  /** 放生、上架之後通知廣場水族館更新展示缸 */
  onChanged?: () => void;
  /** 售魚款入帳 */
  grant?: (pay: number) => void;
  /** 自己有沒有展示缸。沒有也能上架，只是別人要等你擺出來才買得到 */
  hasHall?: () => boolean;
};

let D: AquaDeps | null = null;
let box: HTMLDivElement | null = null;
let view: AquaView | null = null;
let aqua: Aqua | null = null;
let busy = false;
let confirmId: number | null = null;
/** 清單／3D 選中的魚（沒有 3D 也能選，才能放生） */
let selId: number | null = null;
let expandAsk = false;
/** 本地冷卻結束時刻（Date.now）；0＝沒有。只改按鈕文字，不另加動畫。 */
let coolUntil = 0;
let coolTick: number | null = null;
/** 從圖鑑打開的：關閉後回到圖鑑「魚類」分頁 */
let fromDex = false;
let platesOn = false;
/** 最後一次從伺服器拿到的魚缸（釣獲提示判斷滿不滿用）；old＝伺服器還沒開放 */
export const aquaCache: { aqua: Aqua | null; old: boolean } = { aqua: null, old: false };

export function initAquarium(deps: AquaDeps) { D = deps; }
export const aquariumOpen = () => !!box;
/** 別處（留下來養成功）拿到新魚缸：更新快取，面板開著就重畫 */
export function aquaUpdate(a: Aqua | null) {
  if (!a) return;
  aquaCache.aqua = a; aquaCache.old = false;
  if (box) { aqua = a; if (a.wait > 0) setCool(a.wait); paint(); }
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function syncPbd() {
  document.getElementById('pbd')?.classList.toggle('show', !!document.querySelector('.panel.sheet.show'));
}
function restoreDex() {
  const dex = document.getElementById('dex');
  if (!dex) return;
  dex.classList.add('show');
  document.querySelector<HTMLButtonElement>('#dexTabs button[data-t="fish"]')?.click();
  syncPbd();
}

/** 成交價開著時先收起這一層，水族箱本身還在。沒開就回 false。 */
export function closeAquariumDeals() {
  const dealBox = box?.querySelector<HTMLElement>('.aqDeals');
  if (!dealBox || dealBox.hidden) return false;
  dealBox.hidden = true;
  dealBox.innerHTML = '';
  const title = box?.querySelector('h2');
  if (title) title.textContent = '我的水族箱';
  return true;
}

export function closeAquarium() {
  const back = fromDex;
  fromDex = false;
  view?.stop(); view = null;
  if (coolTick != null) { clearInterval(coolTick); coolTick = null; }
  box?.remove(); box = null; confirmId = null; selId = null; expandAsk = false;
  syncPbd();
  if (back) restoreDex();
}

export function openAquarium() {
  if (!D) return;
  const dexOpen = !!document.getElementById('dex')?.classList.contains('show') || fromDex;
  fromDex = false;
  closeAquarium();
  fromDex = dexOpen;
  platesOn = loadPlatesOn();
  if (document.pointerLockElement) document.exitPointerLock();
  box = document.createElement('div');
  box.id = 'aquaPanel'; box.className = 'panel sheet show';
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '我的水族箱');
  box.innerHTML = `<div class="ph"><h2>我的水族箱</h2><button type="button" class="px aqClose" aria-label="關閉">✕</button></div>
    <div class="pb aqBody">
    <div class="aqStage"><canvas class="aqCv" aria-label="魚缸 3D，拖曳旋轉、雙指或滾輪縮放、點魚跟拍"></canvas><div class="aqPlates"></div>
      <button type="button" class="aqPlatesBtn" aria-pressed="false">顯示名牌</button>
      <button type="button" class="aqBack" hidden>回全景</button>
      <p class="aqNo3d" hidden>這台裝置看不到 3D，清單照常可以用</p></div>
    <div class="aqSide">
    <div class="aqTop">
      <div class="aqBar">
      <div class="aqCapRow"><p class="aqStat">讀取中…</p><div class="aqCap" aria-hidden="true"><i></i></div></div>
      <div class="aqActs"><button type="button" class="aqFeed">餵食</button><button type="button" class="aqExpand">擴充</button></div>
      </div>
      <p class="aqHunger" hidden></p>
      <div class="aqStockRow"><p class="aqStock"></p><span class="aqFull" hidden>已達上限</span><button type="button" class="aqInfoBtn" aria-expanded="false" aria-controls="aqFeedHint" aria-label="餵食說明">i</button></div>
      <p class="aqFeedHint" id="aqFeedHint" hidden></p>
      <div class="aqExpAsk" hidden><p class="aqExpAskT"></p><button type="button" class="aqExpYes">確定擴充</button><button type="button" class="aqExpNo">取消</button></div>
    </div>
    <div class="aqFocus" hidden aria-live="polite"></div>
    <div class="aqRoster">
      <div class="aqList" role="list" aria-label="魚缸裡的魚"></div>
      <p class="aqTip">點魚或清單會跟拍，選一尾可以自己開價。</p>
    </div>
    </div>
    </div>
    <div class="aqDeals" hidden></div>`;
  document.body.appendChild(box);
  const q = <T extends HTMLElement>(s: string) => box!.querySelector<T>(s)!;
  box.querySelectorAll<HTMLButtonElement>('.aqClose').forEach(b => b.onclick = () => { if (!closeAquariumDeals()) closeAquarium(); });
  q<HTMLButtonElement>('.aqFeed').onclick = () => void feed();
  q<HTMLButtonElement>('.aqExpand').onclick = () => askExpand();
  q<HTMLButtonElement>('.aqExpYes').onclick = () => void doExpand();
  q<HTMLButtonElement>('.aqExpNo').onclick = () => { expandAsk = false; paint(); };
  q<HTMLButtonElement>('.aqBack').onclick = () => { selId = null; confirmId = null; view?.follow(null); syncFollow(); };
  q<HTMLButtonElement>('.aqInfoBtn').onclick = () => {
    const hint = q<HTMLElement>('.aqFeedHint'), btn = q<HTMLButtonElement>('.aqInfoBtn');
    const open = hint.hidden; hint.hidden = !open; btn.setAttribute('aria-expanded', open ? 'true' : 'false'); btn.classList.toggle('on', open);
  };
  q<HTMLButtonElement>('.aqPlatesBtn').onclick = () => {
    platesOn = !platesOn; savePlatesOn(platesOn); view?.setPlatesAll(platesOn); syncPlatesBtn();
  };
  const listEl = q<HTMLElement>('.aqList');
  listEl.addEventListener('click', e => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-id]'); if (!row) return;
    select(Number(row.dataset.id));
  });
  listEl.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-id]'); if (!row) return;
    e.preventDefault(); select(Number(row.dataset.id));
  });
  q<HTMLElement>('.aqFocus').addEventListener('click', e => {
    const t = e.target as HTMLElement;
    if (selId == null) return;
    if (t.closest('.aqRel')) { confirmId = selId; syncFollow(); return; }
    if (t.closest('.aqRelNo')) { confirmId = null; syncFollow(); return; }
    if (t.closest('.aqRelYes')) { void release(selId); return; }
    if (t.closest('.aqListBtn')) { void listFish(selId); return; }
    if (t.closest('.aqUnlist')) { void unlistFish(selId); return; }
    if (t.closest('.aqDealBtn')) {
      const f = aqua?.fish.find(x => x.id === selId);
      const dealBox = box?.querySelector<HTMLElement>('.aqDeals');
      const title = box?.querySelector('h2');
      if (f && dealBox) {
        if (title) title.textContent = `${f.name}的成交價`;
        void fillDealBox(dealBox, f.sp, f.name);
      }
      return;
    }
  });
  view = mountAqua3d(q<HTMLCanvasElement>('.aqCv'), q<HTMLElement>('.aqPlates'), { lo: D.lo(), onPick: () => { selId = view?.following() ?? null; confirmId = null; syncFollow(); } });
  if (!view) q<HTMLElement>('.aqNo3d').hidden = false;
  view?.setPlatesAll(platesOn);
  syncPlatesBtn();
  aqua = aquaCache.aqua; paint();
  syncPbd();
  const dealBox = q<HTMLElement>('.aqDeals');
  const closeDeal = (e: Event) => {
    if (!(e.target as HTMLElement).closest('.aqDealX')) return;
    e.preventDefault();
    e.stopPropagation();
    closeAquariumDeals();
  };
  dealBox.addEventListener('pointerup', closeDeal);
  dealBox.addEventListener('click', closeDeal);
  void load();
  if (D.grant) void claimAquaPayouts(D.pid(), D.grant).then(pay => { if (pay > 0) D?.toast(`售魚入帳 ${fmtMoney(pay)}`); });
}

function syncPlatesBtn() {
  if (!box) return;
  const b = box.querySelector<HTMLButtonElement>('.aqPlatesBtn'); if (!b) return;
  b.setAttribute('aria-pressed', platesOn ? 'true' : 'false');
  b.classList.toggle('on', platesOn);
  b.textContent = platesOn ? '顯示名牌：開' : '顯示名牌';
}

function coolLeft() {
  if (coolUntil > 0) return Math.max(0, Math.ceil((coolUntil - Date.now()) / 1000));
  return Math.max(0, aqua?.wait ?? 0);
}
function setCool(waitS: number) {
  coolUntil = waitS > 0 ? Date.now() + waitS * 1000 : 0;
  armCoolTick();
}
function armCoolTick() {
  if (coolTick != null) { clearInterval(coolTick); coolTick = null; }
  if (!box || coolLeft() <= 0) return;
  coolTick = window.setInterval(() => {
    if (!box) { if (coolTick != null) clearInterval(coolTick); coolTick = null; return; }
    paintFeedBtn();
    if (coolLeft() <= 0) { if (coolTick != null) clearInterval(coolTick); coolTick = null; coolUntil = 0; }
  }, 250);
}
/** 只改餵食鈕與說明，不動清單，避免冷卻倒數把捲動位置重設掉 */
function paintFeedBtn() {
  if (!box || !D) return;
  const feedB = box.querySelector<HTMLButtonElement>('.aqFeed');
  const hint = box.querySelector<HTMLElement>('.aqFeedHint');
  if (!feedB || !hint) return;
  if (!aqua) { feedB.disabled = true; return; }
  const h = feedHint({ oyster: D.oysterLeft(), shrimp: D.shrimp(), hasFish: aqua.fish.length > 0, waitS: coolLeft() });
  feedB.disabled = busy || h.disabled;
  feedB.textContent = feedLabel(h.btn);
  feedB.setAttribute('aria-label', h.btn);
  hint.textContent = h.note;
  paintStock();
}

async function load() {
  const r = await aquaGet(D!.pid());
  if (!box) return;
  if (r.aqua) { aqua = r.aqua; aquaCache.aqua = r.aqua; aquaCache.old = false; setCool(r.aqua.wait); }
  else if (r.err === 'old_server') aquaCache.old = true;
  paint(r.aqua ? '' : r.err === 'old_server' ? '伺服器還沒更新，水族箱還不能用' : '連不上伺服器，等一下再打開看看');
}

/** 點清單：選這尾並跟拍；再點同一尾回全景 */
function select(id: number) {
  selId = selId === id ? null : id; confirmId = null;
  view?.follow(selId);
  syncFollow();
}

function syncFollow() {
  if (!box) return;
  const f = selId != null ? aqua?.fish.find(x => x.id === selId) ?? null : null;
  if (!f && selId != null) { selId = null; confirmId = null; view?.follow(null); }
  box.querySelector<HTMLElement>('.aqBack')!.hidden = selId == null;
  box.querySelectorAll<HTMLElement>('.aqList [data-id]').forEach(li => {
    const on = Number(li.dataset.id) === selId;
    li.classList.toggle('on', on); li.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const card = box.querySelector<HTMLElement>('.aqFocus')!;
  card.hidden = !f;
  card.className = f ? `aqFocus t${f.tier}${f.gold ? ' gold' : ''}` : 'aqFocus';
  card.innerHTML = f ? focusHtml(f) : '';
}

function focusHtml(f: AquaFish) {
  const listed = f.price > 0;
  const acts = confirmId === f.id
    ? `<span class="aqConfirm"><span class="aqConfirmT">放回海裡，不會拿到錢</span><button type="button" class="aqRelYes">確定放生</button><button type="button" class="aqRelNo">取消</button></span>`
    : `<div class="aqSaleRow"><label class="aqPriceLab">售價 <input class="aqPrice" type="number" inputmode="numeric" min="1" max="99999999" step="1" value="${listed ? f.price : ''}" placeholder="自己填"></label>
      <button type="button" class="aqListBtn">${listed ? '改價' : '上架'}</button>
      <button type="button" class="aqDealBtn">成交價</button></div>
      <div class="aqMoreRow">${listed ? '<button type="button" class="aqUnlist">下架</button>' : ''}<button type="button" class="aqRel">放生</button></div>`;
  const hallNote = D?.hasHall && !D.hasHall() ? '<small class="aqHallNote">還沒有展示缸，上架後要擺出來別人才買得到</small>' : '';
  return `<div class="aqFocusMain"><div class="aqFocusHead"><span class="aqTier">${TIER_NAME[f.tier] ?? ''}</span><b class="aqName">${f.gold ? '<i class="aqGd">金</i>' : ''}${esc(f.name)}</b></div>
    <small>${fmtKg(f.kg)} kg${f.val > 0 ? `・市價約 ${fmtMoney(f.val)}` : ''}${listed ? `・售價 ${fmtMoney(f.price)}` : '・還沒上架'}</small>${hallNote}</div><div class="aqFocusActs">${acts}</div>`;
}

function setCap(n: number, cap: number) {
  const bar = box?.querySelector<HTMLElement>('.aqCap i'); if (!bar) return;
  bar.style.width = `${cap > 0 ? Math.min(100, Math.round(n / cap * 100)) : 0}%`;
}

/** 直向手機狀態列很窄：餵食鈕只寫「餵食」（用哪種餌、剩幾個寫在下面一行與 i 說明裡）；其他尺寸與冷卻倒數照原文 */
const phonePortrait = () => typeof matchMedia === 'function' && matchMedia('(max-width:699px), (orientation:portrait) and (max-width:899px)').matches;
function feedLabel(btn: string) {
  return btn.startsWith('餵食') && phonePortrait() ? '餵食' : btn;
}

/** 餵食說明收在 i 裡，外面只留一行庫存 */
function paintStock() {
  const el = box?.querySelector<HTMLElement>('.aqStock'); if (!el || !D) return;
  el.textContent = `蚵仔肉 ${Math.max(0, D.oysterLeft())}・蝦仔餌 ${Math.max(0, D.shrimp())}`;
}

function paint(note = '') {
  if (!box || !D) return;
  const stat = box.querySelector<HTMLElement>('.aqStat')!, hun = box.querySelector<HTMLElement>('.aqHunger')!;
  const feedB = box.querySelector<HTMLButtonElement>('.aqFeed')!, expB = box.querySelector<HTMLButtonElement>('.aqExpand')!;
  const hint = box.querySelector<HTMLElement>('.aqFeedHint')!;
  const list = box.querySelector<HTMLElement>('.aqList')!;
  if (!aqua) {
    stat.textContent = note ? '讀不到魚缸資料' : '讀取中…'; hun.hidden = true; feedB.disabled = expB.disabled = true;
    list.innerHTML = `<p class="aqEmpty${note ? ' err' : ''}">${esc(note || '讀取中…')}</p>`;
    setCap(0, 0);
    const stock = box.querySelector<HTMLElement>('.aqStockRow'); if (stock) stock.hidden = true;
    const full0 = box.querySelector<HTMLElement>('.aqFull'); if (full0) full0.hidden = true;
    const ask = box.querySelector<HTMLElement>('.aqExpAsk'); if (ask) ask.hidden = true;
    expB.hidden = false; expB.textContent = '擴充';
    box.querySelector<HTMLElement>('.aqTop')?.classList.remove('aqCanExpand');
    view?.setFish([], 0); return;
  }
  const a = aqua, n = a.fish.length;
  const fedToday = a.fed === a.today && !!a.today;
  stat.textContent = note || `${n}／${a.cap} 尾・${n ? (fedToday ? '今天餵過了' : '今天還沒餵') : '還沒有魚，釣到時選「留下來養」'}`;
  const look = hungerLook(a.hungry, n > 0);
  hun.hidden = !look.text; hun.textContent = look.text;
  const h = feedHint({ oyster: D.oysterLeft(), shrimp: D.shrimp(), hasFish: n > 0, waitS: coolLeft() });
  feedB.disabled = busy || h.disabled;
  feedB.textContent = feedLabel(h.btn);
  feedB.setAttribute('aria-label', h.btn);
  hint.textContent = h.note;
  paintStock();
  const stockRow = box.querySelector<HTMLElement>('.aqStockRow'); if (stockRow) stockRow.hidden = false;
  armCoolTick();
  const off = expandOffer(a, D.money());
  // 已擴到最大：不再放一顆灰色「已達上限」大按鈕，改在容量列旁一個小標籤
  expB.hidden = off.kind === 'max';
  box.querySelector<HTMLElement>('.aqTop')!.classList.toggle('aqCanExpand', off.kind !== 'max');
  expB.textContent = off.btn;
  expB.disabled = busy || off.disabled;
  const full = box.querySelector<HTMLElement>('.aqFull'); if (full) full.hidden = off.kind !== 'max';
  const ask = box.querySelector<HTMLElement>('.aqExpAsk')!;
  if (expandAsk && off.kind === 'ok') {
    ask.hidden = false;
    ask.querySelector('.aqExpAskT')!.textContent = expandConfirmText(off);
    expB.disabled = true;
  } else {
    if (off.kind !== 'ok') expandAsk = false;
    ask.hidden = true;
  }
  view?.setLevel(a.lv);
  view?.setFish(a.fish, a.hungry);
  view?.setPlatesAll(platesOn);
  setCap(n, a.cap);
  // 重畫前記住捲動位置（捲的是 .aqRoster），畫完放回去：放生、餵食、擴充後不會跳回最上面
  const roster = box.querySelector<HTMLElement>('.aqRoster')!;
  const top = roster.scrollTop;
  list.innerHTML = n ? aquaGroups(a.fish).map(g => `<section class="aqSec t${g.tier}" aria-label="${g.name} ${g.fish.length} 尾">
      <h3 class="aqSecH"><span class="aqSecN">${g.name}</span><span class="aqSecC">${g.fish.length} 尾</span></h3>
      <div class="aqGrid">${g.fish.map(f => `<div data-id="${f.id}" class="aqCard t${f.tier}${f.gold ? ' gold' : ''}" role="button" tabindex="0" aria-pressed="false">
        <span class="aqName">${f.gold ? '<i class="aqGd">金</i>' : ''}${esc(f.name)}</span><span class="aqKg">${f.price > 0 ? fmtMoney(f.price) : `${fmtKg(f.kg)}<small> kg</small>`}</span>
      </div>`).join('')}</div>
    </section>`).join('') : '<p class="aqEmpty">魚缸裡還沒有魚。出海釣到時，選「留下來養」就會出現在這裡。</p>';
  const put = () => { if (box && roster.isConnected) roster.scrollTop = top; };
  put();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(put);
  syncFollow();
}

async function run(p: Promise<AquaRes>, okMsg: (r: AquaRes) => string | null) {
  busy = true; paint();
  const r = await p;
  busy = false;
  if (r.aqua) { aqua = r.aqua; aquaCache.aqua = r.aqua; }
  if (r.err === 'old_server') aquaCache.old = true;
  const wait = Math.max(r.wait ?? 0, r.aqua?.wait ?? 0);
  if (r.ok && wait > 0) setCool(wait);
  else if (r.err === 'cooldown') setCool(wait || FEED_COOL_S);
  const msg = r.ok ? okMsg(r) : aquaErrText(r.err, '現在不能這樣做', r.wait ?? r.aqua?.wait);
  if (msg) D?.toast(msg);
  if (box) paint();
  return r;
}

async function feed() {
  if (!D || !aqua || busy) return;
  const item = feedHint({ oyster: D.oysterLeft(), shrimp: D.shrimp(), hasFish: aqua.fish.length > 0, waitS: coolLeft() });
  if (item.disabled) return;
  const pick = (D.oysterLeft() > 0 ? 'oyster' : D.shrimp() > 0 ? 'shrimp' : null);
  if (!pick) return;
  const r = await run(aquaFeed(D.pid(), pick), () => {
    if (pick === 'oyster') D!.useOyster(); else D!.useShrimp();
    return `餵好了（用掉 1 個${FEED_NAME[pick]}）`;
  });
  if (r.ok) view?.playFeed();
}

async function listFish(id: number) {
  if (!D || busy) return;
  const input = box?.querySelector<HTMLInputElement>('.aqPrice');
  const price = normPrice(input?.value);
  if (price == null) { D.toast(aquaErrText('bad_price')); return; }
  const f = aqua?.fish.find(x => x.id === id);
  const r = await run(aquaList(D.pid(), id, price), () => `${f?.name ?? '魚'}已上架，售價 ${fmtMoney(price)}`);
  if (r.ok) D.onChanged?.();
}

async function unlistFish(id: number) {
  if (!D || busy) return;
  const f = aqua?.fish.find(x => x.id === id);
  const r = await run(aquaUnlist(D.pid(), id), () => `${f?.name ?? '魚'}已下架`);
  if (r.ok) D.onChanged?.();
}

async function release(id: number) {
  if (!D || busy) return;
  confirmId = null;
  const f = aqua?.fish.find(x => x.id === id);
  const r = await run(aquaRelease(D.pid(), id), () => `${f?.name ?? '魚'}放回海裡了`);
  if (r.ok) D.onChanged?.();
}

function askExpand() {
  if (!D || !aqua || busy) return;
  const off = expandOffer(aqua, D.money());
  if (off.disabled) {
    if (off.kind === 'need') D.toast(aquaErrText('money'));
    return;
  }
  expandAsk = true; paint();
}
async function doExpand() {
  if (!D || !aqua || busy) return;
  const off = expandOffer(aqua, D.money());
  if (off.kind !== 'ok') { expandAsk = false; paint(); if (off.kind === 'need') D.toast(aquaErrText('money')); return; }
  expandAsk = false;
  const r = await run(aquaExpand(D.pid(), off.toLv), r => {
    const c = Math.max(0, Math.floor(r.cost ?? off.cost));
    if (c && !D!.spend(c, 'aquaUp')) return '魚缸已擴充，但錢包扣款失敗，請再確認餘額';
    return `魚缸擴充好了，可以養 ${aqua?.cap ?? off.toCap} 尾`;
  });
  if (!r.ok) { /* run() 已用中文顯示原因 */ }
}
