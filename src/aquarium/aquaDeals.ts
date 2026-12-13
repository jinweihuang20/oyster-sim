/** 水族館成交價查詢。依魚種看最近實際成交，沒有成交就寫尚無成交紀錄。 */
import { dealWhen, fmtKg, fmtMoney, type AquaDeal } from './aquaLogic';
import { aquaDeals } from './aquaNet';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function dealRowsHtml(deals: AquaDeal[], why = '') {
  if (why) return `<p class="aqDealEmpty">${esc(why)}</p>`;
  if (!deals.length) return '<p class="aqDealEmpty">尚無成交紀錄</p>';
  return `<ul class="aqDealList">${deals.map(d => `<li class="aqDealRow">
    <span>${d.gold ? '金色 ' : ''}${esc(d.name)}・${fmtKg(d.kg)} kg</span>
    <b>${fmtMoney(d.price)}</b>
    <small>每公斤 ${fmtMoney(Math.round(d.pricePerKg))}・${esc(dealWhen(d.at))}</small>
  </li>`).join('')}</ul>`;
}

export async function fillDealBox(box: HTMLElement, sp: string, name: string) {
  box.hidden = false;
  box.innerHTML = `<div class="aqDealHead"><b>${esc(name)}的成交價</b><button type="button" class="aqDealX" aria-label="關閉成交價">✕</button></div><p class="aqDealEmpty">讀取中…</p>`;
  const r = await aquaDeals(sp);
  if (!box.isConnected) return;
  const why = r.ok ? '' : r.err === 'old_server' ? '伺服器還沒開放成交價' : '成交價暫時讀不到';
  box.innerHTML = `<div class="aqDealHead"><b>${esc(name)}的成交價</b><button type="button" class="aqDealX" aria-label="關閉成交價">✕</button></div>${dealRowsHtml(r.deals, why)}`;
}
