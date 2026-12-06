import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { FISH_SPECIES } from './fishModel';
import { fishDexOrder, mountFishDex } from './fishDex';
import {
  FISH_DEX_FILTER_LS_KEY, FISH_DEX_FILTER_DEFAULT, FISH_DEX_FILTER_EMPTY, FISH_DEX_STATUS_LABEL,
  FISH_DEX_TIER_LABELS, FISH_DEX_STATUS,
  normalizeFishDexFilter, parseFishDexFilter, toggleFishDexTier, setFishDexStatus,
  filterFishDex, loadFishDexFilter, saveFishDexFilter,
  type FishDexFilter,
} from './fishDexFilter';

const store = new Map<string, string>();
beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  g.requestAnimationFrame ??= () => 0;
  g.cancelAnimationFrame ??= () => {};
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
});
beforeEach(() => { store.clear(); });

const fakeHost = () => {
  const stub = { addEventListener() {}, querySelectorAll: () => [] as unknown[], classList: { add() {} } };
  return { innerHTML: '', scrollTop: 0, querySelectorAll: () => [] as unknown[], querySelector: () => stub, classList: { add() {} } } as unknown as HTMLElement & { innerHTML: string };
};

/** 能接 click 的簡易 host：innerHTML 一改就重解析 button，讓 mountFishDex 綁到的 listener 測得到 */
function liveHost() {
  let html = '';
  let nodes: Array<{
    className: string; dataset: { ft?: string; fs?: string; sp?: string };
    getAttribute(n: string): string | null; addEventListener(t: string, fn: (e: Event) => void): void; click(): void;
    classList: { contains(c: string): boolean; add(): void }; isConnected: boolean;
  }> | null = null;
  const ev = () => ({ preventDefault() {}, stopPropagation() {} } as Event);
  const parse = () => {
    if (nodes) return nodes;
    nodes = [...html.matchAll(/<button\b([^>]*)>/gi)].map(m => {
      const attrs = m[1];
      const className = /class="([^"]*)"/.exec(attrs)?.[1] ?? '';
      const attr = (n: string) => new RegExp(`${n}="([^"]*)"`).exec(attrs)?.[1] ?? null;
      const listeners: Array<(e: Event) => void> = [];
      return {
        className,
        dataset: { ft: attr('data-ft') ?? undefined, fs: attr('data-fs') ?? undefined, sp: attr('data-sp') ?? undefined },
        getAttribute: (n: string) => attr(n),
        addEventListener: (_t: string, fn: (e: Event) => void) => { listeners.push(fn); },
        click() { for (const fn of listeners) fn(ev()); },
        classList: { contains: (c: string) => className.split(/\s+/).includes(c), add() {} },
        isConnected: true,
      };
    });
    return nodes;
  };
  const stub = { addEventListener() {}, querySelectorAll: () => [] as unknown[], classList: { add() {} } };
  const host = {
    scrollTop: 0,
    get innerHTML() { return html; },
    set innerHTML(v: string) { html = v; nodes = null; },
    querySelectorAll(sel: string) {
      const all = parse();
      if (sel.includes('fdxFiltChip')) return all.filter(e => e.className.includes('fdxFiltChip'));
      if (sel.includes('fdxCard')) return all.filter(e => e.className.includes('fdxCard'));
      return [] as typeof all;
    },
    querySelector(sel: string) { return host.querySelectorAll(sel)[0] ?? stub; },
    classList: { add() {} },
  };
  return host as unknown as HTMLElement & { innerHTML: string; querySelectorAll: (sel: string) => Array<{ className: string; dataset: { ft?: string; fs?: string }; getAttribute(n: string): string | null; click(): void; classList: { contains(c: string): boolean } }> };
}

const chipOn = (h: { innerHTML: string; querySelectorAll: (sel: string) => Array<{ dataset: { ft?: string; fs?: string }; classList: { contains(c: string): boolean }; getAttribute(n: string): string | null }> }, key: { ft?: string; fs?: string }) => {
  const el = h.querySelectorAll('.fdxFiltChip').find(c => (key.ft != null && c.dataset.ft === key.ft) || (key.fs != null && c.dataset.fs === key.fs));
  return { on: !!el?.classList.contains('on'), pressed: el?.getAttribute('aria-pressed') };
};

const sp = (id: string, tier: number) => ({ id, tier });
const order = () => fishDexOrder().map(s => ({ id: s.id, tier: s.tier }));
const ids = (list: { id: string }[]) => list.map(s => s.id);
const caught = (...id: string[]) => new Set(id);
const gold = (...id: string[]) => new Set(id);
const f = (partial: Partial<FishDexFilter> = {}): FishDexFilter => ({ tiers: [], status: 'all', ...partial });

describe('整理條件：全部／四種都選／一個都沒選都當成全部', () => {
  it('空的、壞的、不認得的欄位＝預設全部', () => {
    expect(normalizeFishDexFilter(null)).toEqual(FISH_DEX_FILTER_DEFAULT);
    expect(normalizeFishDexFilter(undefined)).toEqual(FISH_DEX_FILTER_DEFAULT);
    expect(normalizeFishDexFilter('x')).toEqual(FISH_DEX_FILTER_DEFAULT);
    expect(normalizeFishDexFilter([])).toEqual(FISH_DEX_FILTER_DEFAULT);
    expect(normalizeFishDexFilter({ tiers: [9, 'a', 1, 1, 0], status: 'nope' })).toEqual({ tiers: [0, 1], status: 'all' });
  });
  it('四種都選、或一個都沒選，整理後 tiers 是空的', () => {
    expect(normalizeFishDexFilter({ tiers: [], status: 'caught' })).toEqual({ tiers: [], status: 'caught' });
    expect(normalizeFishDexFilter({ tiers: [3, 0, 2, 1], status: 'nogold' })).toEqual({ tiers: [], status: 'nogold' });
    expect(normalizeFishDexFilter({ tiers: [0, 1, 2, 3, 3], status: 'all' })).toEqual({ tiers: [], status: 'all' });
  });
  it('重複、亂序會排好去重', () => {
    expect(normalizeFishDexFilter({ tiers: [3, 1, 3, 1], status: 'uncaught' })).toEqual({ tiers: [1, 3], status: 'uncaught' });
  });
});

describe('稀有度複選', () => {
  it('點「全部」清掉其他', () => {
    expect(toggleFishDexTier(f({ tiers: [0, 2] }), 'all')).toEqual({ tiers: [], status: 'all' });
    expect(toggleFishDexTier(f({ tiers: [1], status: 'caught' }), 'all')).toEqual({ tiers: [], status: 'caught' });
  });
  it('從全部點一種就只留那種', () => {
    expect(toggleFishDexTier(f(), 0)).toEqual({ tiers: [0], status: 'all' });
    expect(toggleFishDexTier(f({ status: 'nogold' }), 3)).toEqual({ tiers: [3], status: 'nogold' });
  });
  it('可複選、再點一次取消；取消最後一種或選滿四種都回到全部', () => {
    const a = toggleFishDexTier(f(), 0);
    const b = toggleFishDexTier(a, 2);
    expect(b).toEqual({ tiers: [0, 2], status: 'all' });
    expect(toggleFishDexTier(b, 2)).toEqual({ tiers: [0], status: 'all' });
    expect(toggleFishDexTier({ tiers: [0], status: 'caught' }, 0)).toEqual({ tiers: [], status: 'caught' });
    const almost = toggleFishDexTier(f({ tiers: [0, 1, 2] }), 3);
    expect(almost).toEqual({ tiers: [], status: 'all' });
  });
  it('不認得的稀有度不動原本條件', () => {
    expect(toggleFishDexTier(f({ tiers: [1] }), 9)).toEqual({ tiers: [1], status: 'all' });
  });
});

describe('收集狀態單選', () => {
  it('四種狀態都可以切過去；不認得的當成全部', () => {
    expect(setFishDexStatus(f({ tiers: [2] }), 'caught')).toEqual({ tiers: [2], status: 'caught' });
    expect(setFishDexStatus(f({ status: 'caught' }), 'uncaught')).toEqual({ tiers: [], status: 'uncaught' });
    expect(setFishDexStatus(f({ status: 'uncaught' }), 'nogold')).toEqual({ tiers: [], status: 'nogold' });
    expect(setFishDexStatus(f({ status: 'nogold' }), 'all')).toEqual({ tiers: [], status: 'all' });
    expect(setFishDexStatus(f({ tiers: [1], status: 'caught' }), '???')).toEqual({ tiers: [1], status: 'all' });
  });
});

describe('篩選結果：各狀態、兩排組合、排序不變', () => {
  const list = [
    sp('n1', 0), sp('n2', 0),
    sp('r1', 1),
    sp('l1', 2), sp('l2', 2),
    sp('g1', 3), sp('g2', 3),
  ];
  const c = caught('n1', 'l1', 'g1');
  const g = gold('l1'); // n1、g1 釣過但還沒金色

  it('沒篩選＝全部，順序跟輸入一樣', () => {
    expect(ids(filterFishDex(list, c, g, f()))).toEqual(ids(list));
  });
  it('稀有度複選只留選中的級，同級順序不變', () => {
    expect(ids(filterFishDex(list, c, g, f({ tiers: [0] })))).toEqual(['n1', 'n2']);
    expect(ids(filterFishDex(list, c, g, f({ tiers: [2, 0] })))).toEqual(['n1', 'n2', 'l1', 'l2']);
    expect(ids(filterFishDex(list, c, g, f({ tiers: [0, 1, 2, 3] })))).toEqual(ids(list));
  });
  it('已釣到／未釣到／缺金色', () => {
    expect(ids(filterFishDex(list, c, g, f({ status: 'caught' })))).toEqual(['n1', 'l1', 'g1']);
    expect(ids(filterFishDex(list, c, g, f({ status: 'uncaught' })))).toEqual(['n2', 'r1', 'l2', 'g2']);
    // 缺金色＝還沒釣到金色，不管一般有沒有釣過
    expect(ids(filterFishDex(list, c, g, f({ status: 'nogold' })))).toEqual(['n1', 'n2', 'r1', 'l2', 'g1', 'g2']);
    expect(ids(filterFishDex(list, c, g, f({ status: 'all' })))).toEqual(ids(list));
  });
  it('兩排一起用：例如傳說＋缺金色', () => {
    expect(ids(filterFishDex(list, c, g, f({ tiers: [2], status: 'nogold' })))).toEqual(['l2']);
    expect(ids(filterFishDex(list, c, g, f({ tiers: [0, 3], status: 'caught' })))).toEqual(['n1', 'g1']);
    expect(ids(filterFishDex(list, c, g, f({ tiers: [1], status: 'caught' })))).toEqual([]);
  });
  it('真實圖鑑順序：普通→稀有→傳說→巨物，篩完也不會倒退', () => {
    const src = order();
    expect(src).toHaveLength(FISH_SPECIES.length);
    const got = filterFishDex(src, caught('kurodai', 'madai'), gold('kurodai'), f({ tiers: [0, 2], status: 'nogold' }));
    for (let i = 1; i < got.length; i++) expect(got[i].tier).toBeGreaterThanOrEqual(got[i - 1].tier);
    expect(got.every(s => s.tier === 0 || s.tier === 2)).toBe(true);
    expect(got.some(s => s.id === 'kurodai')).toBe(false); // 已有金色，缺金色就不會出現
    expect(got.filter(s => s.tier === 0).map(s => s.id)).toEqual(src.filter(s => s.tier === 0 && s.id !== 'kurodai').map(s => s.id));
  });
});

describe('記住上次選的條件', () => {
  it('存檔鍵是新的，壞字串／空的都當全部', () => {
    expect(FISH_DEX_FILTER_LS_KEY).toBe('oysterFishDexFilter1');
    expect(parseFishDexFilter(null)).toEqual(FISH_DEX_FILTER_DEFAULT);
    expect(parseFishDexFilter('')).toEqual(FISH_DEX_FILTER_DEFAULT);
    expect(parseFishDexFilter('{')).toEqual(FISH_DEX_FILTER_DEFAULT);
    expect(parseFishDexFilter('[]')).toEqual(FISH_DEX_FILTER_DEFAULT);
    expect(loadFishDexFilter()).toEqual(FISH_DEX_FILTER_DEFAULT);
  });
  it('存起來再讀回來還是同一組；四種都選會存成全部', () => {
    const next = saveFishDexFilter({ tiers: [3, 1], status: 'nogold' });
    expect(next).toEqual({ tiers: [1, 3], status: 'nogold' });
    expect(JSON.parse(store.get(FISH_DEX_FILTER_LS_KEY)!)).toEqual({ tiers: [1, 3], status: 'nogold' });
    expect(loadFishDexFilter()).toEqual({ tiers: [1, 3], status: 'nogold' });
    saveFishDexFilter({ tiers: [0, 1, 2, 3], status: 'caught' });
    expect(loadFishDexFilter()).toEqual({ tiers: [], status: 'caught' });
  });
});

describe('圖鑑畫面：篩選列在進度下面，進度不受篩選影響', () => {
  it('標籤文字固定，空狀態用指定那句', () => {
    expect([...FISH_DEX_TIER_LABELS]).toEqual(['普通', '稀有', '傳說', '巨物']);
    expect(FISH_DEX_STATUS.map(s => FISH_DEX_STATUS_LABEL[s])).toEqual(['全部', '已釣到', '未釣到', '缺金色']);
    expect(FISH_DEX_FILTER_EMPTY).toBe('這個條件沒有魚');
  });
  it('預設：進度在最上面，兩排篩選緊接在下面，65 張卡都在', () => {
    const h = fakeHost();
    const v = mountFishDex(h);
    const headAt = h.innerHTML.indexOf('class="fdxHead"');
    const filtAt = h.innerHTML.indexOf('class="fdxFilt"');
    const gridAt = h.innerHTML.indexOf('class="fdxGrid"');
    expect(headAt).toBeGreaterThanOrEqual(0);
    expect(filtAt).toBeGreaterThan(headAt);
    expect(gridAt).toBeGreaterThan(filtAt);
    expect(h.innerHTML).toMatch(/已經釣過 0／\d+ 種/);
    expect(h.innerHTML).toContain(`金色 0／${FISH_SPECIES.length}`);
    expect((h.innerHTML.match(/class="fdxCard /g) || []).length).toBe(FISH_SPECIES.length);
    expect(h.innerHTML).toContain('data-ft="all"');
    expect(h.innerHTML).toContain('data-fs="nogold"');
    expect(h.innerHTML).not.toContain(FISH_DEX_FILTER_EMPTY);
    v.stop(false);
  });
  it('存過「已釣到」且還沒釣過任何魚：進度仍是 0／總數，格子改成空狀態那句', () => {
    saveFishDexFilter({ tiers: [], status: 'caught' });
    const h = fakeHost();
    const v = mountFishDex(h);
    const head = h.innerHTML.match(/<p class="fdxHead">(.*?)<\/p>/)![1];
    expect(head).toContain(`已經釣過 0／${FISH_SPECIES.length} 種`);
    expect(head).toContain(`金色 0／${FISH_SPECIES.length}`);
    expect(h.innerHTML).toContain(FISH_DEX_FILTER_EMPTY);
    expect(h.innerHTML).not.toContain('class="fdxGrid"');
    expect(h.innerHTML).toMatch(/data-fs="caught"[^>]*aria-pressed="true"/);
    v.stop(false);
  });
});

describe('圖鑑篩選：點選後選中樣式與屬性會更新', () => {
  const click = (h: ReturnType<typeof liveHost>, key: { ft?: string; fs?: string }) => {
    const el = h.querySelectorAll('.fdxFiltChip').find(c => (key.ft != null && c.dataset.ft === key.ft) || (key.fs != null && c.dataset.fs === key.fs));
    el!.click();
  };
  it('預設「全部」是選中；點稀有度後只有該晶片是選中，再點全部會回來', () => {
    const h = liveHost();
    const v = mountFishDex(h);
    expect(chipOn(h, { ft: 'all' })).toEqual({ on: true, pressed: 'true' });
    expect(chipOn(h, { ft: '2' })).toEqual({ on: false, pressed: 'false' });
    expect(chipOn(h, { fs: 'all' })).toEqual({ on: true, pressed: 'true' });
    click(h, { ft: '2' });
    expect(chipOn(h, { ft: 'all' })).toEqual({ on: false, pressed: 'false' });
    expect(chipOn(h, { ft: '2' })).toEqual({ on: true, pressed: 'true' });
    expect(chipOn(h, { fs: 'all' })).toEqual({ on: true, pressed: 'true' });
    click(h, { ft: 'all' });
    expect(chipOn(h, { ft: 'all' })).toEqual({ on: true, pressed: 'true' });
    expect(chipOn(h, { ft: '2' })).toEqual({ on: false, pressed: 'false' });
    v.stop(false);
  });
  it('四種稀有度都選時，當成全部：只有「全部」是選中', () => {
    saveFishDexFilter({ tiers: [0, 1, 2, 3], status: 'all' });
    const h = liveHost();
    const v = mountFishDex(h);
    expect(chipOn(h, { ft: 'all' })).toEqual({ on: true, pressed: 'true' });
    for (const ft of ['0', '1', '2', '3']) expect(chipOn(h, { ft })).toEqual({ on: false, pressed: 'false' });
    v.stop(false);
  });
  it('點收集狀態會單選切換，並寫上選中 class 與 aria-pressed', () => {
    const h = liveHost();
    const v = mountFishDex(h);
    click(h, { fs: 'nogold' });
    expect(chipOn(h, { fs: 'all' })).toEqual({ on: false, pressed: 'false' });
    expect(chipOn(h, { fs: 'nogold' })).toEqual({ on: true, pressed: 'true' });
    expect(chipOn(h, { ft: 'all' })).toEqual({ on: true, pressed: 'true' });
    v.stop(false);
  });
});

describe('圖鑑篩選不會被全站按鈕底漆蓋掉', () => {
  it('糖果鍵與米白紙卡的排除名單都有 .fdxFiltChip（否則選中／未選會變成同一種米色）', () => {
    const css = readFileSync(new URL('../../style.css', import.meta.url), 'utf8');
    const blocks = [...css.matchAll(/:where\(body\) button:not\(:where\(([^)]+)\)\)/g)].map(m => m[1]);
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    for (const list of blocks) expect(list).toContain('.fdxFiltChip');
    // 選中樣式本身不用 !important：排除後一般規則就壓得過 button
    const chipOn = css.match(/\.fdxHost \.fdxFiltChip\.on\{([^}]+)\}/)?.[1] ?? '';
    expect(chipOn).toMatch(/background:#2a5a86/);
    expect(chipOn).toMatch(/color:#fff/);
    expect(chipOn).not.toMatch(/!important/);
  });
});
