/**
 * 魚類圖鑑（廣場釣魚的面板、主選單的「圖鑑」頁共用）：魚種卡片（3D 縮圖，韓國魚用照片）＋點進去看可以轉的 3D 模型（照片魚顯示 2D 圖）。
 * 沒釣過的只顯示灰色剪影和「？？？」，不寫魚名，只給「出沒線索」（照伺服器標籤，fishHints.ts）；釣過的另外顯示推薦假餌／餌料。
 * 資料：本機快取（localStorage）＋廣場伺服器 FishState＋REST /s/fishdex，取最大值合併。
 */
import { FISH_SPECIES, FISH_DESC, FISH_TIER, FISH_PHOTO } from './fishModel';
import { fishThumb, mountFishViewer, releaseFish3d, tackleThumbCached, fillTackleThumbs } from './fish3d';
import { fishClue, fishSeenClue, fishRecItems, fishReqLine, FISH_REQ } from './fishHints';
import { ITEM_NAME, type ItemKey } from './fishLogic';
import { getNextWave, nextInfoText, surgeClockNow } from './fishSurge';
import { directionOf, labelChips } from './baitCatalog';
import { goldRows, goldProgressText, goldStatText, GOLD_LABEL } from './fishGold';
import {
  FISH_DEX_TIER_LABELS, FISH_DEX_STATUS, FISH_DEX_STATUS_LABEL, FISH_DEX_FILTER_EMPTY,
  loadFishDexFilter, saveFishDexFilter, toggleFishDexTier, setFishDexStatus, filterFishDex,
} from './fishDexFilter';

export type FishDexRow = { kg: number; n: number };
const LS_KEY = 'oysterFishDex1';
const TIER: readonly string[] = FISH_TIER;
let rows: Map<string, FishDexRow> | null = null;

function load(): Map<string, FishDexRow> {
  if (rows) return rows;
  rows = new Map();
  try {
    const o = JSON.parse(localStorage.getItem(LS_KEY) || '{}') as Record<string, unknown>;
    for (const [k, v] of Object.entries(o)) {
      const r = v as { kg?: unknown; n?: unknown };
      const kg = Number(r?.kg), n = Number(r?.n);
      if (FISH_SPECIES.some(s => s.id === k) && Number.isFinite(kg) && Number.isFinite(n) && n > 0) rows.set(k, { kg: Math.max(0, kg), n: Math.floor(n) });
    }
  } catch { /* 壞掉就當沒有 */ }
  return rows;
}
function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(Object.fromEntries(load()))); } catch { /* 滿了就算了 */ }
}
/** 目前的圖鑑（唯讀） */
export function fishDexRows(): ReadonlyMap<string, FishDexRow> { return load(); }
/** 新魚種：到過對的時段地點（伺服器 FishState.seen），圖鑑多給一行明確線索；只增不減，存本機 */
const LS_SEEN = 'oysterFishSeen1';
let seen: Set<string> | null = null;
function loadSeen(): Set<string> {
  if (seen) return seen;
  seen = new Set();
  try { for (const v of JSON.parse(localStorage.getItem(LS_SEEN) || '[]') as unknown[]) if (typeof v === 'string' && FISH_SPECIES.some(s => s.id === v)) seen.add(v); } catch { /* 壞掉就當沒有 */ }
  return seen;
}
export const fishSeen = (id: string) => loadSeen().has(id);
/** 合併伺服器的 seen；有新的才存、回傳 true */
export function fishSeenMerge(list: Iterable<string>) {
  const s = loadSeen(); let ch = false;
  for (const id of list) if (FISH_SPECIES.some(x => x.id === id) && !s.has(id)) { s.add(id); ch = true; }
  if (ch) { try { localStorage.setItem(LS_SEEN, JSON.stringify([...s])); } catch { /* 滿了就算了 */ } }
  return ch;
}
/** 測試用：清掉記憶體快取（重新從 localStorage 讀） */
export function fishSeenResetForTest() { seen = null; }
/** 合併（伺服器／剛釣到）：重量、條數都取大的；有變才存 */
export function fishDexMerge(list: Iterable<{ sp: string; kg: number; n: number }>) {
  const m = load(); let ch = false;
  for (const r of list) {
    if (!r?.sp || !FISH_SPECIES.some(s => s.id === r.sp) || !(r.n > 0)) continue;
    const o = m.get(r.sp);
    const kg = Math.max(o?.kg ?? 0, Number(r.kg) || 0), n = Math.max(o?.n ?? 0, Math.floor(Number(r.n) || 0));
    if (!o || o.kg !== kg || o.n !== n) { m.set(r.sp, { kg, n }); ch = true; }
  }
  if (ch) save();
  return ch;
}

/**
 * 圖鑑顯示順序：普通 → 稀有 → 傳說 → 巨物，同一級照 FISH_SPECIES 定義順序（穩定排序）。
 * FISH_SPECIES 本身只能往後加（跟伺服器同順序、舊存檔照 id 對），之後新增魚種也會自動排進對的稀有度。
 */
export const fishDexOrder = () => FISH_SPECIES.map((s, i) => ({ s, i })).sort((a, b) => a.s.tier - b.s.tier || a.i - b.i).map(x => x.s);

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const kgS = (kg: number) => kg.toFixed(kg < 10 ? 2 : 1);

/** 圖鑑餌圖示：顯示 48×30，依螢幕密度畫 2～3 倍（跟雜貨店同一組 3D 縮圖） */
const tkPx = () => { const k = Math.min(3, Math.max(2, Math.round((typeof window !== 'undefined' && window.devicePixelRatio) || 1))); return { w: 48 * k, h: 30 * k }; };
const tkImg = (url: string) => `<img class="fdxBaitImg" src="${url}" alt="" width="48" height="30" draggable="false">`;
/** 釣到後：能釣到這條魚的餌（小圖示＋商品名）＋注記（只吃這些、要拖釣…） */
export function fishRecHtml(sp: string): string {
  const r = fishRecItems(sp), px = tkPx();
  const ic = (k: ItemKey) => { const u = tackleThumbCached(k, px.w, px.h); return u ? `<span class="fdxBaitIc" data-tk="${k}" data-tkok="1">${tkImg(u)}</span>` : `<span class="fdxBaitIc" data-tk="${k}"></span>`; };
  const list = r.items.length
    ? `<div class="fdxBaits">${r.items.map(k => `<span class="fdxBait" data-item="${k}">${ic(k)}<span class="fdxBaitN">${esc(ITEM_NAME[k])}</span></span>`).join('')}</div>`
    : '<span class="fdxBaitNone">什麼餌都可能</span>';
  return `<div class="fdxHint fdxRec"><b class="fdxRecH">能釣到的餌</b>${list}${r.notes.length ? `<span class="bcTags">${labelChips(r.notes, 'bcTag bcNote')}</span>` : ''}</div>`;
}
/** 見過但還沒釣到：只給分區和短標籤的方向，不寫商品名、不放商品圖 */
export function fishDirHtml(sp: string): string {
  const rq = FISH_REQ[sp]; if (!rq) return '';
  const d = directionOf(rq.items, rq.time);
  return `<div class="fdxHint fdxDir"><b class="fdxRecH">餌的方向</b><span class="bcTags">${labelChips(d.secs, 'bcTag bcSec')}${labelChips(d.labels)}${rq.only ? labelChips(['只認這些'], 'bcTag bcNote') : ''}</span></div>`;
}

export type FishDexView = { refresh(): void; stop(release?: boolean): void; open(id: string | null): void };
/**
 * 把圖鑑畫進 host（格子 → 點卡片看 3D／照片）；回傳 refresh（資料變了重畫）／stop（關掉：停 3D、放掉 WebGL）／open（打開某條魚的詳情）。
 */
export function mountFishDex(host: HTMLElement, opts: { onOpenDetail?: (id: string | null) => void; onAquarium?: () => void } = {}): FishDexView {
  let detail: string | null = null;
  let stopViewer: (() => void) | null = null;
  let thumbJob = 0;
  // 返回圖鑑時回到原本捲到的位置：記住打開詳情前，實際在捲的那一層（host 自己或外層面板）
  let listScroll: { el: HTMLElement; top: number } | null = null;
  const scroller = (): HTMLElement => {
    if (typeof getComputedStyle !== 'function') return host;
    for (let e: HTMLElement | null = host; e && e.parentElement; e = e.parentElement) {
      const oy = getComputedStyle(e).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && e.scrollHeight > e.clientHeight + 1) return e;
    }
    return host;
  };
  const saveList = () => { if (!detail) { const el = scroller(); listScroll = { el, top: el.scrollTop }; } };
  const restoreList = () => {
    const sv = listScroll; listScroll = null; if (!sv) return;
    const put = () => { if (!detail && sv.el.isConnected) sv.el.scrollTop = sv.top; };
    put(); if (typeof requestAnimationFrame === 'function') requestAnimationFrame(put);
  };
  const render = () => {
    stopViewer?.(); stopViewer = null;
    cancelAnimationFrame(thumbJob);
    const m = load();
    const gm = goldRows();
    if (detail) {
      const s = FISH_SPECIES.find(x => x.id === detail)!;
      const d = m.get(s.id);
      const photo = FISH_PHOTO[s.id];
      const view = photo
        ? `<div class="fdxView"><img class="fdxViewImg${d ? '' : ' sil'}" src="${esc(photo)}" alt="${d ? esc(s.name) : '還沒釣過的魚'}"></div>`
        : `<div class="fdxView"><canvas class="fdxCv" aria-label="${d ? esc(s.name) : '還沒釣過的魚'}的 3D 模型，可以拖曳旋轉"></canvas><small>拖曳可以轉</small></div>`;
      host.innerHTML = `<div class="fdxDet t${s.tier}">
        <div class="fdxNav"><span class="fdxBack" role="button" tabindex="0">返回圖鑑</span><span class="fdxTier">${TIER[s.tier] ?? ''}</span></div>
        ${view}
        <h3 class="fdxName">${d ? esc(s.name) : '？？？'}</h3>
        ${d ? `<p class="fdxStat">最大 ${kgS(d.kg)} kg・釣過 ${d.n} 條</p><p class="fdxStat fdxGoldStat${gm.has(s.id) ? ' on' : ''}"><span class="fdxGd${gm.has(s.id) ? ' on' : ''}" aria-hidden="true">金</span>${esc(goldStatText(gm.get(s.id)))}</p>${fishRecHtml(s.id)}<p class="fdxHint fdxClue">${esc(fishReqLine(s.id) ?? fishClue(s.id).replace('線索：', '出沒：'))}</p><p class="fdxDesc">${esc(FISH_DESC[s.id] ?? '')}</p>` : (FISH_REQ[s.id] && fishSeen(s.id) ? `<p class="fdxHint fdxClue">${esc(fishSeenClue(s.id))}</p>${fishDirHtml(s.id)}` : `<p class="fdxHint fdxClue">${esc(fishClue(s.id))}</p>`) + `<p class="fdxDesc">還沒釣過。釣到之後才看得到牠的樣子、介紹和能釣到牠的餌。</p>`}
      </div>`;
      const back = host.querySelector<HTMLElement>('.fdxBack')!;
      const go = (e: Event) => { e.preventDefault(); e.stopPropagation(); detail = null; opts.onOpenDetail?.(null); render(); restoreList(); };
      back.addEventListener('click', go);
      back.addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Enter') go(e); });
      if (!photo) stopViewer = mountFishViewer(host.querySelector<HTMLCanvasElement>('.fdxCv')!, s.id, !d);
      // 餌圖示：沒畫過的分批補上（不能 3D 就只留商品名）
      if (d) { const px = tkPx(); fillTackleThumbs(host, (el, url) => { if (url) el.innerHTML = tkImg(url); }, px.w, px.h); }
      return;
    }
    const got = FISH_SPECIES.filter(s => m.has(s.id)).length;
    const nw = nextInfoText(getNextWave(), surgeClockNow());
    const filt = loadFishDexFilter();
    const list = filterFishDex(fishDexOrder(), m, gm, filt);
    const tierAll = filt.tiers.length === 0;
    const chip = (label: string, on: boolean, attr: string) =>
      `<button type="button" class="fdxFiltChip${on ? ' on' : ''}" ${attr} aria-pressed="${on ? 'true' : 'false'}">${esc(label)}</button>`;
    const filtHtml = `<div class="fdxFilt">
      <div class="fdxFiltRow" role="group" aria-label="稀有度">${chip('全部', tierAll, 'data-ft="all"')}${FISH_DEX_TIER_LABELS.map((name, i) => chip(name, filt.tiers.includes(i), `data-ft="${i}"`)).join('')}</div>
      <div class="fdxFiltRow" role="group" aria-label="收集狀態">${FISH_DEX_STATUS.map(st => chip(FISH_DEX_STATUS_LABEL[st], filt.status === st, `data-fs="${st}"`)).join('')}</div>
    </div>`;
    const gridHtml = list.length
      ? `<div class="fdxGrid">${list.map(s => {
      const d = m.get(s.id);
      const photo = FISH_PHOTO[s.id];
      const img = photo
        ? `<img class="fdxPhoto${d ? '' : ' sil'}" alt="" data-sp="${s.id}" data-sil="${d ? 0 : 1}" src="${esc(photo)}">`
        : `<img alt="" data-sp="${s.id}" data-sil="${d ? 0 : 1}">`;
      return `<div class="fdxCard t${s.tier}${d ? '' : ' no'}" role="button" tabindex="0" data-sp="${s.id}"><span class="fdxTier">${TIER[s.tier] ?? ''}</span><span class="fdxGd${gm.has(s.id) ? ' on' : ''}" role="img" aria-label="${GOLD_LABEL}${gm.has(s.id) ? '已釣到' : '還沒釣到'}">金</span><span class="fdxImg">${img}</span><b>${d ? esc(s.name) : '？？？'}</b><small>${d ? `最大 ${kgS(d.kg)} kg・${d.n} 條` : '還沒釣過'}</small></div>`;
    }).join('')}</div>`
      : `<p class="fdxEmpty">${FISH_DEX_FILTER_EMPTY}</p>`;
    host.innerHTML = `<p class="fdxHead">已經釣過 ${got}／${FISH_SPECIES.length} 種<span class="fdxGoldHead">${esc(goldProgressText(gm))}</span></p>${opts.onAquarium ? '<p class="fdxAqua"><button type="button" class="fdxAquaBtn">我的水族箱</button></p>' : ''}${filtHtml}${nw ? `<p class="fdxNext">${esc(nw)}</p>` : ''}${gridHtml}`;
    host.querySelector<HTMLButtonElement>('.fdxAquaBtn')?.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); opts.onAquarium?.(); });
    host.querySelectorAll<HTMLButtonElement>('.fdxFiltChip').forEach(btn => {
      btn.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        const ft = btn.dataset.ft, fs = btn.dataset.fs;
        const cur = loadFishDexFilter();
        const next = ft != null ? toggleFishDexTier(cur, ft === 'all' ? 'all' : Number(ft)) : setFishDexStatus(cur, fs ?? 'all');
        saveFishDexFilter(next);
        render();
      });
    });
    host.querySelectorAll<HTMLElement>('.fdxCard').forEach(c => {
      const open = (e: Event) => { e.preventDefault(); e.stopPropagation(); saveList(); detail = c.dataset.sp!; opts.onOpenDetail?.(detail); render(); host.scrollTop = 0; const sc = listScroll?.el; if (sc && sc !== host) sc.scrollTop = 0; };
      c.addEventListener('click', open);
      c.addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Enter') open(e); });
    });
    // 縮圖：每幀畫 3 張，不要一次卡住
    const imgs = Array.from(host.querySelectorAll<HTMLImageElement>('img[data-sp]:not(.fdxPhoto)'));
    let i = 0;
    const step = () => {
      for (let k = 0; k < 3 && i < imgs.length; k++, i++) {
        const im = imgs[i]; if (!im.isConnected) return;
        const url = fishThumb(im.dataset.sp!, im.dataset.sil === '1');
        if (url) im.src = url; else im.parentElement?.classList.add('noGl');
      }
      if (i < imgs.length) thumbJob = requestAnimationFrame(step);
    };
    step();
  };
  render();
  return {
    refresh() { render(); },
    stop(release = true) { stopViewer?.(); stopViewer = null; cancelAnimationFrame(thumbJob); if (release) releaseFish3d(); },
    open(id) { const nx = id && FISH_SPECIES.some(s => s.id === id) ? id : null; if (nx) saveList(); const back = !!detail && !nx; detail = nx; opts.onOpenDetail?.(detail); render(); if (detail) host.scrollTop = 0; else if (back) restoreList(); },
  };
}
