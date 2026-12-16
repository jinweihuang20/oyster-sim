/**
 * 水族館展示缸。別人的缸可以看、查成交價；上架中的魚可以購入。自己的缸只看，上架在「我的水族箱」。
 */
import { fmtKg, fmtMoney, normAqua, type Aqua, type AquaFish } from '../aquarium/aquaLogic';
import { aquaErrText } from '../aquarium/aquaLogic';
import { fillDealBox } from '../aquarium/aquaDeals';
import { mountAqua3d, type AquaView } from '../aquarium/aqua3d';

export type HallBuyResult = { ok: boolean; err?: string; aqua: Aqua | null; mine: Aqua | null; pay: number; dexNew: boolean; sp: string; kg: number; gold?: boolean };

export type HallSeeMarket = {
  own: boolean;
  money: () => number;
  buy: (fishId: number, price: number) => Promise<HallBuyResult>;
  toast: (msg: string) => void;
  onBought?: (mine: Aqua | null, sp: string, kg: number, dexNew: boolean, gold: boolean) => void;
};

let box: HTMLDivElement | null = null;
let view: AquaView | null = null;
let aqua: Aqua | null = null;
let market: HallSeeMarket | null = null;
let selId: number | null = null;
let askBuy = false;
let busy = false;
let nickNow = '';
let dealSp = '';

export function hallSeeOpen() { return !!box; }

export function closeHallSee() {
  view?.stop();
  view = null;
  box?.remove();
  box = null;
  aqua = null;
  market = null;
  selId = null;
  askBuy = false;
  busy = false;
  dealSp = '';
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
}

function fishName(f: AquaFish) {
  return `${f.gold ? '金色 ' : ''}${f.name}`;
}

function rowOf(f: AquaFish) {
  const listed = f.price > 0;
  const on = selId === f.id ? ' on' : '';
  const price = listed ? fmtMoney(f.price) : '未上架';
  return `<li class="hsRow${on}${listed ? ' listed' : ''}" data-id="${f.id}" role="button" tabindex="0" aria-pressed="${selId === f.id ? 'true' : 'false'}"><span class="hsName">${esc(fishName(f))}</span><small class="hsKg">${fmtKg(f.kg)} kg</small><b class="hsPrice">${price}</b></li>`;
}

function hideDeals() {
  const dealBox = box?.querySelector<HTMLElement>('.hsDeals');
  if (!dealBox || dealBox.hidden) return false;
  dealBox.hidden = true;
  dealBox.innerHTML = '';
  dealSp = '';
  return true;
}

function selectFish(id: number | null) {
  const next = id != null && aqua?.fish.some(f => f.id === id) ? id : null;
  const same = selId === next;
  selId = next;
  if (!same) { askBuy = false; hideDeals(); }
  view?.follow(selId);
  paintList();
  if (selId != null) box?.querySelector<HTMLElement>(`.hsRow[data-id="${selId}"]`)?.scrollIntoView({ block: 'nearest' });
}

function paintList() {
  if (!box) return;
  const list = box.querySelector('.hsList');
  if (!list) return;
  const fish = aqua?.fish ?? [];
  list.innerHTML = fish.length ? fish.map(rowOf).join('') : `<li class="hsEmpty">這座缸裡還沒有魚</li>`;
  paintAct();
}

function paintAct() {
  if (!box) return;
  const act = box.querySelector<HTMLElement>('.hsAct');
  if (!act) return;
  const f = selId != null ? aqua?.fish.find(x => x.id === selId) ?? null : null;
  if (!f) {
    act.innerHTML = `<p class="hsPick">點名單或缸裡的魚</p>`;
    return;
  }
  const listed = f.price > 0;
  const price = listed ? `<b class="hsPrice">${fmtMoney(f.price)}</b>` : `<span class="hsIdle">未上架</span>`;
  const canBuy = !!market && !market.own && listed;
  const buy = !canBuy ? '' : askBuy
    ? `<span class="hsAsk"><span>用 ${fmtMoney(f.price)} 買下這尾？</span><button type="button" class="hsBuyYes">確定購入</button><button type="button" class="hsBuyNo">取消</button></span>`
    : `<button type="button" class="hsBuy">購入 ${fmtMoney(f.price)}</button>`;
  act.innerHTML = `<p class="hsPick"><b>${esc(fishName(f))}</b><span>${fmtKg(f.kg)} kg</span>${price}</p>
    <div class="hsActBtns">${buy}<button type="button" class="hsDeal">成交價</button></div>`;
}

export function openHallSee(nick: string, next: Aqua | null, why = '', sale: HallSeeMarket | null = null) {
  closeHallSee();
  if (document.pointerLockElement) document.exitPointerLock();
  aqua = next;
  market = sale;
  nickNow = nick;
  box = document.createElement('div');
  box.id = 'hallSee';
  box.className = 'panel sheet show';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', `${nick}的水族`);
  const note = sale?.own ? '這是你的缸。要上架請打開「我的水族箱」。' : '';
  const noteText = why || note;
  box.innerHTML = `<div class="ph"><h2>${esc(nick)}的水族</h2><button type="button" class="px hsClose" aria-label="關閉">✕</button></div>
    <div class="pb hsBody">
      <div class="hsStage"><canvas class="hsCv" aria-label="展示缸，拖曳旋轉、縮放"></canvas><div class="hsPlates"></div>
        <p class="hsNo3d" hidden>這台裝置看不到 3D，名單照常可以看</p></div>
      <div class="hsSide">
        ${noteText ? `<p class="hsNote">${esc(noteText)}</p>` : ''}
        <ul class="hsList"></ul>
        <div class="hsBar">
          <div class="hsDeals" hidden></div>
          <div class="hsAct"></div>
        </div>
      </div>
    </div>`;
  document.body.appendChild(box);
  box.querySelector('.hsClose')?.addEventListener('click', () => { if (!hideDeals()) closeHallSee(); });
  const pickRow = (row: HTMLElement | null) => {
    if (!row) return;
    selectFish(Number(row.dataset.id));
  };
  box.querySelector('.hsList')?.addEventListener('click', e => {
    pickRow((e.target as HTMLElement).closest<HTMLElement>('[data-id]'));
  });
  box.querySelector('.hsList')?.addEventListener('keydown', e => {
    const key = (e as KeyboardEvent).key;
    if (key !== 'Enter' && key !== ' ') return;
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
    if (!row) return;
    e.preventDefault();
    pickRow(row);
  });
  box.querySelector('.hsAct')?.addEventListener('click', e => {
    const t = e.target as HTMLElement;
    const f = selId != null ? aqua?.fish.find(x => x.id === selId) ?? null : null;
    if (!f) return;
    if (t.closest('.hsBuy')) { askBuy = true; paintAct(); return; }
    if (t.closest('.hsBuyNo')) { askBuy = false; paintAct(); return; }
    if (t.closest('.hsBuyYes')) { void buyFish(f); return; }
    if (t.closest('.hsDeal')) {
      const dealBox = box?.querySelector<HTMLElement>('.hsDeals');
      if (!dealBox) return;
      if (!dealBox.hidden && dealSp === f.sp) { hideDeals(); return; }
      dealSp = f.sp;
      void fillDealBox(dealBox, f.sp, f.name);
    }
  });
  const dealBox = box.querySelector('.hsDeals');
  const closeDeal = (e: Event) => {
    if (!(e.target as HTMLElement).closest('.aqDealX')) return;
    e.preventDefault();
    e.stopPropagation();
    hideDeals();
  };
  dealBox?.addEventListener('pointerup', closeDeal);
  dealBox?.addEventListener('click', closeDeal);
  paintList();
  const canvas = box.querySelector('.hsCv') as HTMLCanvasElement | null;
  const plates = box.querySelector('.hsPlates') as HTMLElement | null;
  if (canvas && plates && aqua) {
    view = mountAqua3d(canvas, plates, {
      lo: matchMedia('(pointer: coarse)').matches,
      keepPick: true,
      onPick: id => selectFish(id),
    });
    if (view) { view.setLevel(aqua.lv); view.setFish(aqua.fish, aqua.hungry); }
    else box.querySelector('.hsNo3d')?.removeAttribute('hidden');
  } else {
    box.querySelector('.hsNo3d')?.removeAttribute('hidden');
  }
}

async function buyFish(f: AquaFish) {
  if (!market || busy || market.own || f.price <= 0) return;
  if (market.money() < f.price) { market.toast('錢不夠'); askBuy = false; paintAct(); return; }
  busy = true;
  const r = await market.buy(f.id, f.price);
  busy = false;
  if (!box) return;
  if (!r.ok) {
    if (r.aqua) { aqua = r.aqua; paintList(); view?.setFish(aqua.fish, aqua.hungry); }
    market.toast(aquaErrText(r.err, '現在買不到'));
    askBuy = false;
    paintAct();
    return;
  }
  aqua = r.aqua ?? aqua;
  selId = null;
  askBuy = false;
  hideDeals();
  view?.follow(null);
  paintList();
  if (aqua) view?.setFish(aqua.fish, aqua.hungry);
  // 金色以上架時看到的魚為準，伺服器回傳有帶 gold 也算（買到的魚就是這一尾）
  market.onBought?.(r.mine, r.sp || f.sp, r.kg || f.kg, r.dexNew, f.gold === true || r.gold === true);
  market.toast(`買下${f.gold ? '金色 ' : ''}${f.name}，${fmtMoney(r.pay || f.price)}`);
}

export function hallAquaFrom(raw: unknown): Aqua | null {
  return normAqua(raw);
}

export function hallSeeNick() { return nickNow; }
