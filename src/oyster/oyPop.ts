/**
 * 開到新品種的反應卡（只跳一次，不會一直動）：稀有度、蚵仔小圖、名字、一句話、分享鈕。
 * 不擋遊戲：點卡片外照常剝；點「收進圖鑑」或 7 秒後自己收起來。
 */
import { OY_BY_ID, OY_TIER } from './oyKinds';
import { oyThumb, oy3dDbg, releaseOy3d } from './oy3d';
import { oyGramText } from './oyRoll';

let el: HTMLDivElement | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

export function closeOyPop() {
  if (timer) { clearTimeout(timer); timer = null; }
  el?.remove(); el = null;
}

export type OyPopInfo = { id: string; grams: number; special: boolean; first: boolean; onShare?: () => void };
export function showOyPop(info: OyPopInfo) {
  const k = OY_BY_ID[info.id]; if (!k) return;
  closeOyPop();
  const live = oy3dDbg().live;
  const url = oyThumb(k.id, false);
  if (!live) releaseOy3d(); // 反應卡只畫一張，畫完放掉 WebGL（圖鑑開著就留著）
  const d = document.createElement('div');
  d.className = `oyPop t${k.tier}`;
  d.setAttribute('role', 'status');
  d.innerHTML = `<div class="oyPopHead"><span class="oyPopTier">${OY_TIER[k.tier]}</span><span>${info.first ? '新收集' : '又開到了'}${info.special ? '・特級' : ''}</span></div>
    <div class="oyPopBody">${url ? `<img src="${url}" alt="">` : ''}<div><b>${esc(k.name)}</b><p>${esc(k.line)}</p><small>${esc(oyGramText(info.grams))}</small></div></div>
    <div class="oyPopBtns"><button type="button" class="oyPopOk">收進圖鑑</button>${info.onShare ? '<button type="button" class="oyPopShare">分享</button>' : ''}</div>`;
  d.querySelector('.oyPopOk')!.addEventListener('click', e => { e.stopPropagation(); closeOyPop(); });
  d.querySelector('.oyPopShare')?.addEventListener('click', e => { e.stopPropagation(); info.onShare?.(); closeOyPop(); });
  d.addEventListener('pointerdown', e => e.stopPropagation());
  document.body.appendChild(d);
  el = d;
  timer = setTimeout(closeOyPop, 7000);
}
