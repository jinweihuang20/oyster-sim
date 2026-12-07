/**
 * 「我的水族箱」面板：3D 大缸＋清單（點一下跟拍、放生要再確認）＋餵食＋擴充。
 * 從圖鑑「魚類」分頁、≡ 選單（工寮／廣場／主畫面都有）打開；只用 HTTP，不用在廣場也能看、能餵。
 * 舊伺服器／沒網路：面板照開，說明原因，不會壞。
 */
import { aquaGet, aquaFeed, aquaRelease, aquaExpand, type AquaRes } from './aquaNet';
import { aquaErrText, aquaOrder, feedPick, fmtKg, fmtMoney, hungerLook, FEED_NAME, TIER_NAME, type Aqua } from './aquaLogic';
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
};

let D: AquaDeps | null = null;
let box: HTMLDivElement | null = null;
let view: AquaView | null = null;
let aqua: Aqua | null = null;
let busy = false;
let confirmId: number | null = null;
/** 最後一次從伺服器拿到的魚缸（釣獲提示判斷滿不滿用）；old＝伺服器還沒開放 */
export const aquaCache: { aqua: Aqua | null; old: boolean } = { aqua: null, old: false };

export function initAquarium(deps: AquaDeps) { D = deps; }
export const aquariumOpen = () => !!box;
/** 別處（留下來養成功）拿到新魚缸：更新快取，面板開著就重畫 */
export function aquaUpdate(a: Aqua | null) {
  if (!a) return;
  aquaCache.aqua = a; aquaCache.old = false;
  if (box) { aqua = a; paint(); }
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function closeAquarium() {
  view?.stop(); view = null;
  box?.remove(); box = null; confirmId = null;
}

export function openAquarium() {
  if (!D) return;
  closeAquarium();
  if (document.pointerLockElement) document.exitPointerLock();
  box = document.createElement('div');
  box.id = 'aquaPanel'; box.className = 'panel show';
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '我的水族箱');
  box.innerHTML = `<h2>我的水族箱</h2>
    <div class="aqStage"><canvas class="aqCv" aria-label="魚缸 3D，拖曳旋轉、雙指或滾輪縮放、點魚跟拍"></canvas><div class="aqPlates"></div>
      <button type="button" class="aqBack" hidden>回全景</button><p class="aqNo3d" hidden>這台裝置看不到 3D，清單照常可以用</p></div>
    <p class="aqTip">拖曳旋轉、雙指或滾輪縮放；點魚或清單跟拍，再點一次回全景</p>
    <p class="aqStat">讀取中…</p><p class="aqHunger" hidden></p>
    <div class="aqActs"><button type="button" class="aqFeed">餵食</button><button type="button" class="aqExpand">擴充</button></div>
    <ul class="aqList"></ul>
    <button type="button" class="aqClose">關閉</button>`;
  document.body.appendChild(box);
  const q = <T extends HTMLElement>(s: string) => box!.querySelector<T>(s)!;
  q<HTMLButtonElement>('.aqClose').onclick = closeAquarium;
  q<HTMLButtonElement>('.aqFeed').onclick = () => void feed();
  q<HTMLButtonElement>('.aqExpand').onclick = () => void expand();
  q<HTMLButtonElement>('.aqBack').onclick = () => { view?.follow(null); syncFollow(); };
  q<HTMLUListElement>('.aqList').addEventListener('click', e => {
    const t = e.target as HTMLElement;
    const row = t.closest<HTMLElement>('[data-id]'); if (!row) return;
    const id = Number(row.dataset.id);
    if (t.closest('.aqRel')) { confirmId = id; paint(); return; }
    if (t.closest('.aqRelNo')) { confirmId = null; paint(); return; }
    if (t.closest('.aqRelYes')) { void release(id); return; }
    view?.follow(view.following() === id ? null : id); syncFollow();
  });
  view = mountAqua3d(q<HTMLCanvasElement>('.aqCv'), q<HTMLElement>('.aqPlates'), { lo: D.lo(), onPick: () => syncFollow() });
  if (!view) q<HTMLElement>('.aqNo3d').hidden = false;
  aqua = aquaCache.aqua; paint();
  void load();
}

async function load() {
  const r = await aquaGet(D!.pid());
  if (!box) return;
  if (r.aqua) { aqua = r.aqua; aquaCache.aqua = r.aqua; aquaCache.old = false; }
  else if (r.err === 'old_server') aquaCache.old = true;
  paint(r.aqua ? '' : r.err === 'old_server' ? '伺服器還沒更新，水族箱還不能用' : '連不上伺服器，等一下再打開看看');
}

function syncFollow() {
  if (!box) return;
  const id = view?.following() ?? null;
  box.querySelector<HTMLElement>('.aqBack')!.hidden = id == null;
  box.querySelectorAll<HTMLElement>('.aqList [data-id]').forEach(li => li.classList.toggle('on', Number(li.dataset.id) === id));
}

function paint(note = '') {
  if (!box || !D) return;
  const stat = box.querySelector<HTMLElement>('.aqStat')!, hun = box.querySelector<HTMLElement>('.aqHunger')!;
  const feedB = box.querySelector<HTMLButtonElement>('.aqFeed')!, expB = box.querySelector<HTMLButtonElement>('.aqExpand')!;
  const list = box.querySelector<HTMLUListElement>('.aqList')!;
  if (!aqua) {
    stat.textContent = note || '讀取中…'; hun.hidden = true; feedB.disabled = expB.disabled = true; list.innerHTML = '';
    view?.setFish([], 0); return;
  }
  const a = aqua, n = a.fish.length;
  const fedToday = a.fed === a.today && !!a.today;
  stat.textContent = note || `${n}／${a.cap} 尾・${n ? (fedToday ? '今天餵過了' : '今天還沒餵') : '還沒有魚，釣到時選「留下來養」'}`;
  const look = hungerLook(a.hungry, n > 0);
  hun.hidden = !look.text; hun.textContent = look.text;
  const pick = feedPick(D.oysterLeft(), D.shrimp());
  feedB.disabled = busy || !n || fedToday || !pick;
  feedB.textContent = !n ? '餵食' : fedToday ? '今天餵過了' : pick ? `餵食（用 1 個${FEED_NAME[pick]}）` : '沒有蚵仔肉或蝦仔餌';
  const up = a.lv < a.caps.length - 1 ? a.upCost[a.lv] : undefined;
  expB.hidden = up == null;
  if (up != null) { expB.textContent = `擴充到 ${a.caps[a.lv + 1]} 尾（${fmtMoney(up)}）`; expB.disabled = busy || D.money() < up; }
  view?.setFish(a.fish, a.hungry);
  list.innerHTML = aquaOrder(a.fish).map(f => `<li data-id="${f.id}" class="t${f.tier}${f.gold ? ' gold' : ''}" role="button" tabindex="0">
      <span class="aqName">${f.gold ? '<i class="aqGd">金</i>' : ''}${esc(f.name)}</span><small>${TIER_NAME[f.tier] ?? ''}・${fmtKg(f.kg)} kg</small>
      ${confirmId === f.id ? `<span class="aqConfirm">放回海裡，不會拿到錢<button type="button" class="aqRelYes">確定放生</button><button type="button" class="aqRelNo">取消</button></span>` : '<button type="button" class="aqRel">放生</button>'}
    </li>`).join('');
  syncFollow();
}

async function run(p: Promise<AquaRes>, okMsg: (r: AquaRes) => string | null) {
  busy = true; paint();
  const r = await p;
  busy = false;
  if (r.aqua) { aqua = r.aqua; aquaCache.aqua = r.aqua; }
  if (r.err === 'old_server') aquaCache.old = true;
  const msg = r.ok ? okMsg(r) : aquaErrText(r.err);
  if (msg) D?.toast(msg);
  if (box) paint();
  return r;
}

async function feed() {
  if (!D || !aqua || busy) return;
  const item = feedPick(D.oysterLeft(), D.shrimp()); if (!item) return;
  await run(aquaFeed(D.pid(), item), () => {
    if (item === 'oyster') D!.useOyster(); else D!.useShrimp();
    return `餵好了（用掉 1 個${FEED_NAME[item]}）`;
  });
}

async function release(id: number) {
  if (!D || busy) return;
  confirmId = null;
  const f = aqua?.fish.find(x => x.id === id);
  await run(aquaRelease(D.pid(), id), () => `${f?.name ?? '魚'}放回海裡了`);
}

async function expand() {
  if (!D || !aqua || busy) return;
  const lv = aqua.lv + 1, cost = aqua.upCost[aqua.lv];
  if (cost == null) return;
  if (D.money() < cost) { D.toast(aquaErrText('money')); return; }
  await run(aquaExpand(D.pid(), lv), r => {
    const c = Math.max(0, Math.floor(r.cost ?? cost));
    D!.spend(c, 'aquaUp');
    return `魚缸擴充好了，可以養 ${aqua?.cap ?? ''} 尾`;
  });
}
