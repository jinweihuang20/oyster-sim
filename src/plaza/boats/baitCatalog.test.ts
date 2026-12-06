/**
 * t2233u 方案 C：餌／假魚共用分區與短標籤、推薦餌一定釣得到、三個介面共用同一份定義。
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, it, expect, beforeAll } from 'vitest';
import { FISH, ITEM_NAME, TROLL_LURES, type ItemKey } from './fishLogic';
import { FISH_REQ, ITEM_HINT, BIG_LURES, SQUID_LURES, fishRecItems, fishClue, fishSeenClue, fishBestLures, FISH_TAGS } from './fishHints';
import { BAIT_DEF, BAIT_LABELS, BAIT_SECTIONS, ITEM_ORDER, directionOf, groupBySection, labelText } from './baitCatalog';
import { FISH_SPECIES } from './fishModel';
import { fishShopHtml, fishShopRows } from '../../shop/fishShop';

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  g.requestAnimationFrame ??= () => 0;
  g.cancelAnimationFrame ??= () => {};
  if (!g.localStorage) {
    const m = new Map<string, string>();
    g.localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() };
  }
});

const ALL: ItemKey[] = [...FISH.baits.map(b => b.k), ...FISH.lures.map(l => l.k)];
/** 只能船拖的假餌（垂釣不能、不能拖釣的魚不能列） */
const TROLL_ONLY: readonly ItemKey[] = ['trollskirt', 'flyfish'];
const isTroll = (k: ItemKey) => (TROLL_LURES as readonly string[]).includes(k);

describe('共用分區與短標籤', () => {
  it('分區順序固定：天然餌、表層、中深層／可拖、深水／貼底、鐵板、頭足類', () => {
    expect(BAIT_SECTIONS.map(s => s.n)).toEqual(['天然餌', '表層', '中深層／可拖', '深水／貼底', '鐵板', '頭足類']);
  });
  it('每個餌都有分區和 1～3 個固定短標籤', () => {
    for (const k of ALL) {
      const d = BAIT_DEF[k];
      expect(d, k).toBeTruthy();
      expect(BAIT_SECTIONS.some(s => s.k === d.sec), k).toBe(true);
      expect(d.labels.length, k).toBeGreaterThan(0);
      expect(d.labels.length, k).toBeLessThanOrEqual(3);
      for (const l of d.labels) expect(BAIT_LABELS, `${k}:${l}`).toContain(l);
    }
    expect(ITEM_ORDER).toHaveLength(ALL.length);
    expect(new Set(ITEM_ORDER).size).toBe(ALL.length);
  });
  it('「可拖釣」＝伺服器可拖假餌、「大物」＝進階大物、「頭足類」＝專釣頭足類、「大餌」＝整尾鯖魚', () => {
    for (const k of ALL) {
      const L = BAIT_DEF[k].labels as readonly string[];
      expect(L.includes('可拖釣'), k).toBe(isTroll(k));
      expect(L.includes('大物'), k).toBe((BIG_LURES as readonly string[]).includes(k));
      expect(L.includes('頭足類'), k).toBe((SQUID_LURES as readonly string[]).includes(k));
      expect(L.includes('大餌'), k).toBe(k === 'mackerel');
    }
    expect(BAIT_DEF.sunjig.labels).toContain('白天反光');
    expect(BAIT_DEF.glowjig.labels).toContain('夜晚發光');
    expect(BAIT_DEF.popper.labels).toContain('晨昏');
  });
  it('天然餌只放垂釣餌；可拖的中深層區都能拖', () => {
    for (const k of ALL) expect(BAIT_DEF[k].sec === 'natural', k).toBe(FISH.baits.some(b => b.k === k));
    for (const k of ALL.filter(x => BAIT_DEF[x].sec === 'mid')) expect(isTroll(k), k).toBe(true);
  });
  it('換餌格子的標籤文字：可拖的一律「可拖釣」開頭，不再有「拖釣・大物」「白天・大物」', () => {
    for (const k of TROLL_LURES) expect(labelText(k).startsWith('可拖釣'), k).toBe(true);
    for (const k of ALL) expect(labelText(k)).not.toMatch(/^拖釣・大物|白天・大物|巡游|可拖$/);
    expect(labelText('sunjig')).toBe('白天反光・大物');
    expect(labelText('trollskirt')).toBe('可拖釣・大物');
    expect(labelText('flyfish')).toBe('可拖釣・大物');
  });
});

/** 解析伺服器 FishReq 的 Where，算出每種魚在哪些時段出現得了（跟客戶端 time 比對） */
const SRV = ['/workspace/gss-fish-surge/StatsServer/Plaza/PlazaWorld.FishReq.cs', '/workspace/gss-bait-catalog/StatsServer/Plaza/PlazaWorld.FishReq.cs', '/workspace/game-stats-server-box/StatsServer/Plaza/PlazaWorld.FishReq.cs'].find(p => existsSync(p)) ?? '';
function srvHours(): Record<string, number[]> {
  const src = readFileSync(SRV, 'utf8');
  const dawnDusk = (h: number) => (h >= 5 && h < 7) || (h >= 17 && h < 19);
  const n19 = (h: number) => h >= 19 || h < 5;
  const deepN = (h: number) => h >= 22 || h < 4;
  const out: Record<string, number[]> = {};
  for (const [, id, body] of src.matchAll(/\["([a-z]+)"\] = new\(c => (.*?), It\(/g)) {
    const js = body.replace(/(?<![<>!=])==(?!=)/g, '===').replace(/!=(?!=)/g, '!==');
    // eslint-disable-next-line no-new-func
    const where = new Function('c', 'FishDawnDusk', 'FishNight19', 'FishDeepNight', 'FishFastTrollV', 'SurgeSmall', 'SurgePred', 'SurgeGiant', `return ${js};`) as (...a: unknown[]) => boolean;
    const hs: number[] = [];
    for (let h = 0.25; h < 24; h += 0.5) {
      let ok = false;
      for (const Deep of [true, false]) for (const Troll of [true, false]) for (const Spot of ['', 'toilet', 'islet']) for (const Surge of [0, 1, 2, 3]) {
        // Surge：魚群湧現種類（0＝沒有、1 小魚群、2 掠食者追獵、3 巨物出沒）
        const c = { Hour: h, Deep, Troll, Tide: true, NearRack: true, Dock: !Deep, Spot, V: 3.2, Surge };
        if (where(c, dawnDusk, n19, deepN, 3.0, 1, 2, 3)) ok = true;
      }
      if (ok) hs.push(h);
    }
    out[id] = hs;
  }
  return out;
}

describe('推薦餌在魚的條件下一定釣得到', () => {
  const night19 = (h: number) => h >= 19 || h < 5;
  it('新魚：要拖釣只列可拖假餌；不能拖釣不列船拖專用；夜魚不列日光鐵板／波趴；日魚不列夜光鐵板', () => {
    for (const [id, rq] of Object.entries(FISH_REQ)) {
      const { items } = fishRecItems(id);
      expect(items, id).toEqual([...rq.items]);
      for (const k of items) {
        expect(ALL, `${id}:${k} 買得到`).toContain(k);
        if (rq.speed === 'troll' || rq.speed === 'fast') expect(isTroll(k), `${id} 要拖釣，不能列 ${k}`).toBe(true);
        if (rq.speed === 'no') expect(TROLL_ONLY.includes(k), `${id} 不能拖釣，不能列 ${k}`).toBe(false);
        if (rq.time === 'night') { expect(k, id).not.toBe('sunjig'); expect(k, id).not.toBe('popper'); }
        if (rq.time === 'day') expect(k, id).not.toBe('glowjig');
      }
    }
  });
  it('時段標記跟條件文字一致', () => {
    for (const [id, rq] of Object.entries(FISH_REQ)) {
      if (rq.time === 'night') expect(rq.when, id).toMatch(/^(晚上 19–|深夜 22–)/);
      if (rq.time === 'day') expect(rq.when, id).toMatch(/^(白天|清晨) \d\d–\d\d/);
    }
  });
  it.skipIf(!SRV)('時段標記跟伺服器 FishReq 的 Where 一致', () => {
    const hs = srvHours();
    expect(Object.keys(hs).sort()).toEqual(Object.keys(FISH_REQ).sort());
    for (const [id, rq] of Object.entries(FISH_REQ)) {
      const h = hs[id];
      expect(h.length, id).toBeGreaterThan(0);
      const want = h.every(night19) ? 'night' : h.every(x => !night19(x)) ? 'day' : 'any';
      expect(rq.time, id).toBe(want);
    }
  });
  it('大青鯊不推整尾鯖魚餌、灰鯖鯊不推日光鐵板', () => {
    expect(FISH_REQ.yoshikiri.items).not.toContain('mackerel');
    expect(FISH_REQ.aozame.items).not.toContain('sunjig');
    expect(FISH_REQ.aozame.hint).not.toMatch(/反光/);
    expect(fishRecItems('yoshikiri').notes).toContain('要拖釣');
    expect(fishRecItems('aozame').notes).toContain('要拖釣（快拖）');
    expect(fishRecItems('megamouth').notes).toContain('只吃這些');
    expect(fishRecItems('kue').notes).toContain('不能拖釣');
  });
  it('商店說明寫的目標魚，若是新魚，該餌一定在牠的指定餌裡（以 FishReq 為準）', () => {
    for (const k of ALL) {
      const h = ITEM_HINT[k];
      for (const f of [...h.fish, ...(h.bigFish ?? [])]) if (FISH_REQ[f]) expect(FISH_REQ[f].items, `${k} 寫了 ${f}`).toContain(k);
    }
    expect(ITEM_HINT.sunjig.fish).not.toContain('amadai');
    expect(ITEM_HINT.sunjig.fish).not.toContain('ishidai');
    expect(ITEM_HINT.sunjig.bigFish).not.toContain('aozame');
  });
  it('舊魚：夜釣魚不推日光鐵板、非夜釣魚不推夜光鐵板', () => {
    for (const s of FISH_SPECIES.filter(x => !FISH_REQ[x.id])) {
      const { items } = fishRecItems(s.id);
      expect(items.length, s.id).toBeGreaterThan(0);
      expect(items, s.id).toEqual(expect.arrayContaining(fishBestLures(s.id)));
      const night = (FISH_TAGS[s.id] ?? []).includes('night');
      if (night) expect(items, s.id).not.toContain('sunjig');
      else expect(items, s.id).not.toContain('glowjig');
    }
  });
});

describe('見過階段：餌的方向涵蓋全部可用餌，但不寫商品名', () => {
  it('每個指定餌的分區都出現在方向裡', () => {
    for (const [id, rq] of Object.entries(FISH_REQ)) {
      const d = directionOf(rq.items, rq.time);
      for (const k of rq.items) expect(d.secs, `${id}:${k}`).toContain(BAIT_SECTIONS.find(s => s.k === BAIT_DEF[k].sec)!.n);
      const c = fishSeenClue(id);
      for (const k of ALL) if (!BAIT_SECTIONS.some(s => s.n.includes(ITEM_NAME[k]))) expect(c, `${id}:${k}`).not.toContain(ITEM_NAME[k]);
      expect(fishClue(id, true)).toContain('餌的方向：');
    }
  });
  it('先前漏列的餌現在都涵蓋到', () => {
    const dir = (id: string) => { const d = directionOf(FISH_REQ[id].items, FISH_REQ[id].time); return [...d.secs, ...d.labels]; };
    expect(dir('ushizame')).toEqual(expect.arrayContaining(['鐵板', '白天反光']));
    expect(dir('gomafuedai')).toContain('中深層／可拖');
    expect(dir('nanyouhata')).toContain('天然餌');
    expect(dir('akafude')).toEqual(expect.arrayContaining(['天然餌', '大餌']));
    expect(dir('kue')).toEqual(expect.arrayContaining(['鐵板', '深水／貼底']));
    // 白天的魚不出現夜釣標籤
    expect(dir('akafude')).not.toContain('夜釣');
    expect(dir('tsubame')).not.toContain('夜釣');
  });
});

describe('三個介面用同一份分區', () => {
  const fmt = { qtyHtml: () => '', px: (_k: string, b: number) => b, pxHtml: (_k: string, b: number) => `$${b}`, pxCd: () => '' };
  const svgs = { rod: '<svg></svg>', bait: '<svg></svg>', lure: '<svg></svg>' };
  it('商店：釣竿在前，之後照分區小標題排列，每張卡片在自己的分區下並帶共用標籤', () => {
    const html = fishShopHtml({ money: 0, meds: {} }, svgs, fmt);
    const heads = [...html.matchAll(/<h4 class="shopSec"[^>]*>([^<]+)<\/h4>/g)].map(m => m[1]);
    expect(heads).toEqual(['釣竿', '船用', ...BAIT_SECTIONS.map(s => s.n)]);
    const groups = groupBySection(fishShopRows().filter(r => r.tk).map(r => ({ k: r.tk! as ItemKey, r })));
    for (const g of groups) {
      const start = html.indexOf(`data-sec="${g.sec}"`);
      const next = html.indexOf('class="shopSec"', start + 1);
      const part = html.slice(start, next < 0 ? undefined : next);
      for (const { r, k } of g.items) {
        expect(part, `${g.n}:${r.n}`).toContain(`data-fishbuy="${r.id}"`);
        for (const l of BAIT_DEF[k].labels) expect(part).toContain(`<span class="bcTag">${l}</span>`);
      }
    }
  });
});

describe('圖鑑：釣到列餌圖示＋名稱，見過只給方向', () => {
  it('釣到：每個推薦餌都有圖示位（data-tk）和商品名，限定／拖釣有注記', async () => {
    const { fishRecHtml } = await import('./fishDex');
    for (const id of ['megamouth', 'aozame', 'kue', 'kurodai']) {
      const html = fishRecHtml(id);
      for (const k of fishRecItems(id).items) { expect(html, id).toContain(`data-tk="${k}"`); expect(html, id).toContain(ITEM_NAME[k]); }
    }
    expect(fishRecHtml('megamouth')).toContain('只吃這些');
    expect(fishRecHtml('aozame')).toContain('要拖釣');
  });
  it('見過：只有分區與標籤，沒有商品圖、沒有商品名', async () => {
    const { fishDirHtml } = await import('./fishDex');
    for (const id of Object.keys(FISH_REQ)) {
      const html = fishDirHtml(id);
      expect(html, id).toContain('餌的方向');
      expect(html, id).not.toContain('data-tk');
      expect(html, id).not.toContain('<img');
      for (const k of ALL) if (!BAIT_SECTIONS.some(s => s.n.includes(ITEM_NAME[k]))) expect(html, `${id}:${k}`).not.toContain(ITEM_NAME[k]);
    }
    expect(fishDirHtml('kurodai')).toBe('');
  });
});

describe('換餌面板：依分區小標題排列，標籤用共用詞', () => {
  it('路亞竿：5 個假餌分區依序出現，每格標籤＝labelText；垂釣竿：天然餌一區', async () => {
    const { fishGearBodyHtml } = await import('./plazaFish');
    const base = { pick: { float: 'oyster', lure: 'minnow' } as Record<'float' | 'lure', ItemKey>, owns: () => true, countOf: () => 3, holdN: 0, holdVal: 0 };
    const lure = fishGearBodyHtml({ ...base, rod: 'lure' });
    const heads = [...lure.matchAll(/<h5 class="fpSec"[^>]*>([^<]+)<\/h5>/g)].map(m => m[1]);
    expect(heads).toEqual(['表層', '中深層／可拖', '深水／貼底', '鐵板', '頭足類']);
    for (const l of FISH.lures) expect(lure).toContain(`data-item="${l.k}" class="fpPick${l.k === 'minnow' ? ' on' : ''}"><b>${l.n}</b><small class="fpTag">${labelText(l.k)}</small>`);
    // 說明在竿子後面、餌清單前面（不要塞在最底下）
    const tipAt = lure.indexOf('fpHintBox');
    const baitAt = lure.indexOf('<h4>假魚</h4>');
    expect(tipAt).toBeGreaterThan(0);
    expect(tipAt).toBeLessThan(baitAt);
    // 看著已掛上的：沒有掛上鈕；說明有名稱
    expect(lure).not.toContain('data-equip');
    expect(lure).toContain('fpHintLbl');
    expect(lure).toContain('fpHintName');
    // 點別的餌只換說明：peek 有 .peek、出現「掛上」；已掛上的仍是 .on
    const peek = fishGearBodyHtml({ ...base, rod: 'lure', peek: 'popper' });
    expect(peek).toContain('data-item="minnow" class="fpPick on"');
    expect(peek).toContain('data-item="popper" class="fpPick peek"');
    expect(peek).toContain('data-equip="popper"');
    expect(peek).toContain(`掛上${ITEM_NAME.popper}`);
    expect(peek.indexOf('fpHintBox')).toBeLessThan(peek.indexOf('data-equip="popper"'));
    const float = fishGearBodyHtml({ ...base, rod: 'float' });
    expect([...float.matchAll(/<h5 class="fpSec"[^>]*>([^<]+)<\/h5>/g)].map(m => m[1])).toEqual(['天然餌']);
  });
});
