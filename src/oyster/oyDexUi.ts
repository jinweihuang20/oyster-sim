/**
 * 蚵仔圖鑑（圖鑑面板第 4 頁「蚵仔」）：卡片格子（3D 縮圖）→ 點進去看可以拖曳轉的 3D 模型。
 * 版面、篩選、選中樣式都沿用魚類圖鑑（fdx* class）；沒收集的只顯示灰色剪影和「？？？」，也不給取得線索。
 */
import { OY_KINDS, OY_TIER, oyDexOrder } from './oyKinds';
import { oyDex, type OyRow } from './oyDex';
import { oyGramText } from './oyRoll';
import { fillOyThumbs, mountOyViewer, releaseOy3d } from './oy3d';
import {
  OY_DEX_STATUS, OY_DEX_STATUS_LABEL, OY_DEX_FILTER_EMPTY,
  loadOyDexFilter, saveOyDexFilter, toggleOyDexTier, setOyDexStatus, filterOyDex,
} from './oyDexFilter';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
export const oyDate = (ms: number) => { if (!ms) return ''; const d = new Date(ms); return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`; };

/** 各稀有度收集進度，例如「普通 3／10」 */
export function oyTierProgress(d: Readonly<Record<string, OyRow>>): string[] {
  return OY_TIER.map((name, t) => {
    const all = OY_KINDS.filter(k => k.tier === t);
    return `${name} ${all.filter(k => d[k.id]).length}／${all.length}`;
  });
}

export type OyDexView = { refresh(): void; stop(release?: boolean): void; open(id: string | null): void };
export function mountOyDex(host: HTMLElement, opts: { onShare?: (id: string) => void; onOpenDetail?: (id: string | null) => void } = {}): OyDexView {
  let detail: string | null = null;
  let stopViewer: (() => void) | null = null;
  let listTop = 0;
  const scroller = (): HTMLElement => {
    if (typeof getComputedStyle !== 'function') return host;
    for (let e: HTMLElement | null = host; e && e.parentElement; e = e.parentElement) {
      const oy = getComputedStyle(e).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && e.scrollHeight > e.clientHeight + 1) return e;
    }
    return host;
  };
  const render = () => {
    stopViewer?.(); stopViewer = null;
    const d = oyDex();
    if (detail) {
      const k = OY_KINDS.find(x => x.id === detail)!;
      const r = d[k.id];
      host.innerHTML = `<div class="fdxDet t${k.tier}">
        <div class="fdxNav"><span class="fdxBack" role="button" tabindex="0">返回圖鑑</span><span class="fdxTier">${OY_TIER[k.tier]}</span></div>
        <div class="fdxView"><canvas class="fdxCv" aria-label="${r ? esc(k.name) : '還沒收集的蚵仔'}的 3D 模型，可以拖曳旋轉"></canvas><small>拖曳可以轉</small></div>
        <h3 class="fdxName">${r ? esc(k.name) : '？？？'}</h3>
        ${r ? `<p class="fdxStat">最重 ${esc(oyGramText(r.g))}・開過 ${r.n} 顆</p>
          <p class="fdxStat fdxGoldStat${r.s ? ' on' : ''}"><span class="fdxGd${r.s ? ' on' : ''}" aria-hidden="true">特</span>${r.s ? `特級 ${r.s} 顆・最重 ${esc(oyGramText(r.sg || 0))}` : '還沒有特級'}</p>
          <p class="fdxStat">第一次：${esc(oyDate(r.at))}</p>
          <p class="fdxDesc">${esc(k.desc)}</p>
          ${opts.onShare ? '<button type="button" class="oyShareBtn">做分享卡</button>' : ''}`
        : '<p class="fdxDesc">還沒開過。開到之後才看得到牠的樣子和介紹。</p>'}
      </div>`;
      const back = host.querySelector<HTMLElement>('.fdxBack')!;
      const go = (e: Event) => { e.preventDefault(); e.stopPropagation(); detail = null; opts.onOpenDetail?.(null); render(); const sc = scroller(); sc.scrollTop = listTop; };
      back.addEventListener('click', go);
      back.addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Enter') go(e); });
      host.querySelector('.oyShareBtn')?.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); opts.onShare?.(k.id); });
      stopViewer = mountOyViewer(host.querySelector<HTMLCanvasElement>('.fdxCv')!, k.id, !r);
      return;
    }
    const got = OY_KINDS.filter(k => d[k.id]).length;
    const sp = OY_KINDS.filter(k => (d[k.id]?.s || 0) > 0).length;
    const filt = loadOyDexFilter();
    const gotSet = new Set(Object.keys(d)), spSet = new Set(OY_KINDS.filter(k => (d[k.id]?.s || 0) > 0).map(k => k.id));
    const list = filterOyDex(oyDexOrder(), gotSet, spSet, filt);
    const chip = (label: string, on: boolean, attr: string) =>
      `<button type="button" class="fdxFiltChip${on ? ' on' : ''}" ${attr} aria-pressed="${on ? 'true' : 'false'}">${esc(label)}</button>`;
    const filtHtml = `<div class="fdxFilt">
      <div class="fdxFiltRow" role="group" aria-label="稀有度">${chip('全部', filt.tiers.length === 0, 'data-ft="all"')}${OY_TIER.map((n, i) => chip(n, filt.tiers.includes(i), `data-ft="${i}"`)).join('')}</div>
      <div class="fdxFiltRow" role="group" aria-label="收集狀態">${OY_DEX_STATUS.map(st => chip(OY_DEX_STATUS_LABEL[st], filt.status === st, `data-fs="${st}"`)).join('')}</div>
    </div>`;
    const grid = list.length ? `<div class="fdxGrid">${list.map(k => {
      const r = d[k.id];
      return `<div class="fdxCard t${k.tier}${r ? '' : ' no'}" role="button" tabindex="0" data-oyk="${k.id}"><span class="fdxTier">${OY_TIER[k.tier]}</span><span class="fdxGd${r?.s ? ' on' : ''}" role="img" aria-label="特級${r?.s ? '已收集' : '還沒有'}">特</span><span class="fdxImg"><img alt="" data-oy="${k.id}" data-sil="${r ? 0 : 1}"></span><b>${r ? esc(k.name) : '？？？'}</b><small>${r ? `最重 ${esc(oyGramText(r.g))}・${r.n} 顆` : '還沒開過'}</small></div>`;
    }).join('')}</div>` : `<p class="fdxEmpty">${OY_DEX_FILTER_EMPTY}</p>`;
    host.innerHTML = `<p class="fdxHead">已經收集 ${got}／${OY_KINDS.length} 種<span class="fdxGoldHead">特級 ${sp} 種</span></p><p class="oyProg">${oyTierProgress(d).map(esc).join('・')}</p>${filtHtml}${grid}`;
    host.querySelectorAll<HTMLButtonElement>('.fdxFiltChip').forEach(btn => btn.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      const ft = btn.dataset.ft, fs = btn.dataset.fs, cur = loadOyDexFilter();
      saveOyDexFilter(ft != null ? toggleOyDexTier(cur, ft === 'all' ? 'all' : Number(ft)) : setOyDexStatus(cur, fs ?? 'all'));
      render();
    }));
    host.querySelectorAll<HTMLElement>('.fdxCard').forEach(c => {
      const open = (e: Event) => { e.preventDefault(); e.stopPropagation(); listTop = scroller().scrollTop; detail = c.dataset.oyk!; opts.onOpenDetail?.(detail); render(); host.scrollTop = 0; const sc = scroller(); if (sc !== host) sc.scrollTop = 0; };
      c.addEventListener('click', open);
      c.addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Enter') open(e); });
    });
    fillOyThumbs(host, (el, url) => { if (url) (el as HTMLImageElement).src = url; else el.parentElement?.classList.add('noGl'); });
  };
  render();
  return {
    refresh() { render(); },
    stop(release = true) { stopViewer?.(); stopViewer = null; if (release) releaseOy3d(); },
    open(id) { detail = id && OY_KINDS.some(k => k.id === id) ? id : null; opts.onOpenDetail?.(detail); render(); },
  };
}
