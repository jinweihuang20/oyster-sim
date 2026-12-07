import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { OY_KINDS, OY_BY_ID, OY_TIER, oyDexOrder } from './oyKinds';
import { rollOyKind, oyWeight, oyCondOk, rollOySize, oyGrams, oyPay, oySpecial, OY_PITY_RARE, OY_PITY_LEGEND, OY_COND_MUL, OY_SIZE_P, type OyRollCtx } from './oyRoll';
import { parseOyDex, mergeOyDex, mergeOyDexRaw, setOyStore, oyRecord, oyDex, oyOwnedCount, oySpecialCount, oyRareTotal, oyTierDone, oyPity, setOyPity, OY_DEX_KEY, OY_TITLES } from './oyDex';
import { normalizeOyDexFilter, toggleOyDexTier, setOyDexStatus, filterOyDex, loadOyDexFilter, saveOyDexFilter, OY_DEX_FILTER_LS_KEY } from './oyDexFilter';
import { ODD } from '../shop/oddities';
import { ECO_DEFAULTS, eco, applyEconomy } from '../core/economy';

/** 固定種子亂數（mulberry32） */
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const memStore = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };
const DAY: OyRollCtx = { diff: 1, luck: 0, night: false, tide: false };

describe('蚵仔品種表', () => {
  it('36 種：id、名字都不重複，稀有度 10／10／10／6', () => {
    expect(OY_KINDS.length).toBe(36);
    expect(new Set(OY_KINDS.map(k => k.id)).size).toBe(36);
    expect(new Set(OY_KINDS.map(k => k.name)).size).toBe(36);
    expect([0, 1, 2, 3].map(t => OY_KINDS.filter(k => k.tier === t).length)).toEqual([10, 10, 10, 6]);
  });
  it('名字不和奇物（殼裡找到的東西）重複', () => {
    const odd = new Set(ODD.map(o => o.name));
    for (const k of OY_KINDS) expect(odd.has(k.name), k.name).toBe(false);
  });
  it('說明只寫樣子和個性：不寫地點、時間、取得方法；不用 emoji', () => {
    const banned = ['王功', '東石', '布袋', '外傘頂', '廣場', '工寮', '蚵寮', '烤台', '夜班', '白天', '晚上', '夜裡', '半夜', '漲潮', '退潮', '潮水', '難度', '硬殼', '超硬', '機率', '保底', '幸運', '取得', '獲得', '才會', '只在', '出現在', '剝到', '開到', '收集'];
    const emoji = /\p{Extended_Pictographic}/u;
    for (const k of OY_KINDS) {
      for (const w of banned) expect(k.desc.includes(w), `${k.name}：${w}`).toBe(false);
      expect(emoji.test(k.desc + k.line + k.name), k.name).toBe(false);
      expect(k.desc.length).toBeGreaterThan(8);
    }
  });
  it('圖鑑裡的蚵是剝出來的肉：名字、說明、反應句都不寫殼和藤壺', () => {
    for (const k of OY_KINDS) for (const w of ['殼', '藤壺']) expect((k.name + k.desc + k.line).includes(w), `${k.name}：${w}`).toBe(false);
  });
  it('圖鑑排序：普通 → 少見 → 稀有 → 傳說，同級照表的順序', () => {
    const o = oyDexOrder();
    for (let i = 1; i < o.length; i++) expect(o[i].tier).toBeGreaterThanOrEqual(o[i - 1].tier);
    expect(o[0].id).toBe('plain');
    expect(OY_TIER).toEqual(['普通', '少見', '稀有', '傳說']);
  });
  it('只能往後加：前面的 id 順序固定（存檔／跑馬燈用索引）', () => {
    expect(OY_KINDS.slice(0, 4).map(k => k.id)).toEqual(['plain', 'skinny', 'crooked', 'chubby']);
    expect(OY_KINDS[35].id).toBe('neon');
    expect(OY_BY_ID.stone.food).toBe('rockoy');
    expect(OY_BY_ID.big.food).toBe('bigoy');
  });
});

describe('抽品種與保底', () => {
  it('條件：曬傷只在白天、霓虹只在夜裡、暈船只在漲潮', () => {
    expect(oyCondOk(OY_BY_ID.sunburnt, DAY)).toBe(true);
    expect(oyCondOk(OY_BY_ID.sunburnt, { ...DAY, night: true })).toBe(false);
    expect(oyCondOk(OY_BY_ID.neon, DAY)).toBe(false);
    expect(oyCondOk(OY_BY_ID.neon, { ...DAY, night: true })).toBe(true);
    expect(oyCondOk(OY_BY_ID.seasick, DAY)).toBe(false);
    expect(oyCondOk(OY_BY_ID.seasick, { ...DAY, tide: true })).toBe(true);
  });
  it('難度越硬、越幸運，少見以上越多；普通不變；傳說的幸運加成最多 ×1.3', () => {
    const k = OY_BY_ID.heart;
    expect(oyWeight(k, { ...DAY, diff: 0 })).toBeCloseTo(k.w * 0.7);
    expect(oyWeight(k, { ...DAY, diff: 3 })).toBeCloseTo(k.w * 1.6);
    expect(oyWeight(OY_BY_ID.plain, { ...DAY, diff: 3, luck: 5 })).toBe(OY_BY_ID.plain.w);
    expect(oyWeight(OY_BY_ID.king, { ...DAY, luck: 10 })).toBeCloseTo(OY_BY_ID.king.w * 1.3);
  });
  it('保底門檻：稀有 300 顆、傳說 400 顆', () => {
    expect(OY_PITY_RARE).toBe(300); expect(OY_PITY_LEGEND).toBe(400);
    expect(OY_COND_MUL).toBe(2);
  });
  it('權重：一般蚵仔 7370，其餘普通合計 1600、少見 738、稀有 252、傳說 40，總和 10000；同一級越後面越稀有', () => {
    expect(OY_BY_ID.plain.w).toBe(7370);
    const sum = (t: number, pred: (k: typeof OY_KINDS[number]) => boolean = () => true) =>
      OY_KINDS.filter(k => k.tier === t && pred(k)).reduce((a, k) => a + k.w, 0);
    expect(sum(0, k => k.id !== 'plain')).toBe(1600);
    expect(sum(1)).toBe(738);
    expect(sum(2)).toBe(252);
    expect(sum(3)).toBe(40);
    expect(OY_KINDS.reduce((a, k) => a + k.w, 0)).toBe(10000);
    for (const t of [0, 1, 2, 3] as const) {
      const ks = OY_KINDS.filter(k => k.tier === t);
      for (let i = 1; i < ks.length; i++) expect(ks[i].w, `${ks[i].id} 應比 ${ks[i - 1].id} 稀有`).toBeLessThan(ks[i - 1].w);
    }
  });
  it('機率大致照權重（20 萬顆模擬，關掉保底；小數權重也抽得到）', () => {
    const r = rng(42), N = 200_000, cnt = [0, 0, 0, 0];
    let p = { r: 0, l: 0 };
    for (let i = 0; i < N; i++) { const x = rollOyKind(DAY, p, () => true, r); cnt[x.kind.tier]++; p = { r: 0, l: 0 }; void x; }
    const W = OY_KINDS.reduce((a, k) => a + oyWeight(k, DAY), 0);
    const exp = [0, 1, 2, 3].map(t => OY_KINDS.filter(k => k.tier === t).reduce((a, k) => a + oyWeight(k, DAY), 0) / W);
    for (let t = 0; t < 4; t++) expect(Math.abs(cnt[t] / N - exp[t])).toBeLessThan(Math.max(0.004, exp[t] * 0.2));
    // 白天、沒漲潮：曬傷 ×2、暈船與霓虹權重 0
    expect(exp[0]).toBeGreaterThan(0.88); expect(exp[0]).toBeLessThan(0.91);
    expect(exp[1]).toBeGreaterThan(0.07); expect(exp[1]).toBeLessThan(0.09);
    expect(exp[2]).toBeGreaterThan(0.018); expect(exp[2]).toBeLessThan(0.030);
    expect(exp[3]).toBeGreaterThan(0.002); expect(exp[3]).toBeLessThan(0.006);
    expect(cnt[3]).toBeGreaterThan(0);
  });
  it('保底：連續 299 顆沒稀有，第 300 顆必定稀有以上，而且先給沒收集過的', () => {
    const r = rng(7);
    const x = rollOyKind(DAY, { r: OY_PITY_RARE - 1, l: 0 }, id => id !== 'taiwan' && OY_BY_ID[id].tier >= 2 ? true : false, r);
    expect(x.forced).toBe('rare');
    expect(x.kind.tier).toBeGreaterThanOrEqual(2);
    const y = rollOyKind(DAY, { r: OY_PITY_RARE - 1, l: 0 }, id => id !== 'taiwan', r);
    expect(y.kind.id).toBe('taiwan');
    expect(y.pity.r).toBe(0);
  });
  it('保底：連續 399 顆沒傳說，第 400 顆必定傳說；還有其他傳說沒收集時，白天保底不會給霓虹蚵', () => {
    const r = rng(9);
    for (let i = 0; i < 50; i++) {
      const x = rollOyKind(DAY, { r: 0, l: OY_PITY_LEGEND - 1 }, () => false, r);
      expect(x.kind.tier).toBe(3); expect(x.kind.id).not.toBe('neon'); expect(x.pity).toEqual({ r: 0, l: 0 });
    }
  });
  it('條件符合時，限定品種權重再乘 2', () => {
    expect(oyWeight(OY_BY_ID.sunburnt, DAY)).toBe(OY_BY_ID.sunburnt.w * OY_COND_MUL);
    expect(oyWeight(OY_BY_ID.neon, { ...DAY, night: true })).toBeCloseTo(OY_BY_ID.neon.w * OY_COND_MUL);
    expect(oyWeight(OY_BY_ID.seasick, { ...DAY, tide: true })).toBeCloseTo(OY_BY_ID.seasick.w * OY_COND_MUL);
    expect(oyWeight(OY_BY_ID.neon, DAY)).toBe(0);
    expect(oyWeight(OY_BY_ID.seasick, DAY)).toBe(0);
  });
  it('抽到某一級時，先給還沒收集的', () => {
    const r = rng(11);
    const have = (id: string) => id !== 'hat';
    let hat = 0, otherUnc = 0;
    for (let i = 0; i < 4000; i++) {
      const x = rollOyKind(DAY, { r: 0, l: 0 }, have, r);
      if (x.kind.tier !== 1) continue;
      if (x.kind.id === 'hat') hat++; else otherUnc++;
    }
    expect(hat).toBeGreaterThan(0);
    expect(otherUnc).toBe(0);
  });
  it('這一級只剩條件不符的未收集時，下一顆該級會補給它', () => {
    const r = rng(13);
    const haveRare = (id: string) => id !== 'seasick';
    const pityRare = rollOyKind(DAY, { r: OY_PITY_RARE - 1, l: 0 }, haveRare, r);
    expect(pityRare.forced).toBe('rare');
    expect(pityRare.kind.id).toBe('seasick');
    let gotSeasick = false;
    for (let i = 0; i < 3000; i++) {
      const y = rollOyKind(DAY, { r: 0, l: 0 }, haveRare, r);
      if (y.kind.tier === 2) { expect(y.kind.id).toBe('seasick'); gotSeasick = true; break; }
    }
    expect(gotSeasick).toBe(true);
    const haveLeg = (id: string) => id !== 'neon';
    const pityLeg = rollOyKind(DAY, { r: 0, l: OY_PITY_LEGEND - 1 }, haveLeg, r);
    expect(pityLeg.forced).toBe('legend');
    expect(pityLeg.kind.id).toBe('neon');
  });
  it('保底計數：普通／少見 +1，稀有歸零稀有計數，傳說兩個都歸零', () => {
    const r = rng(1);
    let p = { r: 0, l: 0 };
    for (let i = 0; i < 3000; i++) {
      const x = rollOyKind(DAY, p, () => true, r);
      if (x.kind.tier >= 2) expect(x.pity.r).toBe(0); else expect(x.pity.r).toBe(p.r + 1);
      if (x.kind.tier === 3) expect(x.pity.l).toBe(0); else expect(x.pity.l).toBe(p.l + 1);
      expect(x.pity.r).toBeLessThan(OY_PITY_RARE); expect(x.pity.l).toBeLessThan(OY_PITY_LEGEND);
      p = x.pity;
    }
  });
  it('大小與重量：機率加總 1、重量落在品種範圍內、越大越重', () => {
    expect(OY_SIZE_P.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    const r = rng(3), cnt = [0, 0, 0, 0];
    for (let i = 0; i < 20000; i++) cnt[rollOySize(r)]++;
    expect(cnt[3] / 20000).toBeGreaterThan(0.04); expect(cnt[3] / 20000).toBeLessThan(0.06);
    for (const k of OY_KINDS) for (let s = 0; s < 4; s++) {
      const g = oyGrams(k, s, () => 0.5);
      expect(g).toBeGreaterThanOrEqual(k.g[0]); expect(g).toBeLessThanOrEqual(k.g[1]);
      if (s) expect(g).toBeGreaterThan(oyGrams(k, s - 1, () => 0.5));
    }
    expect(oySpecial(3, true)).toBe(true); expect(oySpecial(3, false)).toBe(false); expect(oySpecial(2, true)).toBe(false);
  });
});

describe('經濟數字', () => {
  it('預設值：大小 ×0.8／1／1.5／2.5、名蚵加給 0／2／12／140、特級加給 ×2', () => {
    expect(ECO_DEFAULTS.oySizeMul).toEqual([0.8, 1, 1.5, 2.5]);
    expect(ECO_DEFAULTS.oyBonus).toEqual([0, 2, 12, 140]);
    expect(ECO_DEFAULTS.oySpecialMul).toBe(2);
  });
  it('賣價＝蚵肉 × 大小 ＋ 加給（特級加給 ×2；外傘頂洲大蚵不另加給）', () => {
    expect(oyPay(8, 0, 0, false, ECO_DEFAULTS)).toEqual({ pay: 6, bonus: 0 });
    expect(oyPay(8, 1, 1, false, ECO_DEFAULTS)).toEqual({ pay: 10, bonus: 2 });
    expect(oyPay(8, 2, 2, false, ECO_DEFAULTS)).toEqual({ pay: 24, bonus: 12 });
    expect(oyPay(8, 3, 3, true, ECO_DEFAULTS)).toEqual({ pay: 300, bonus: 280 });
    expect(oyPay(16, 1, 3, true, ECO_DEFAULTS, true)).toEqual({ pay: 40, bonus: 0 });
  });
  it('後台可以改；不合理的值退回預設', () => {
    applyEconomy({ oySizeMul: [1, 1, 2, 3], oyBonus: [0, 5, 50, 500], oySpecialMul: 3 });
    expect(eco.oySizeMul).toEqual([1, 1, 2, 3]); expect(eco.oyBonus).toEqual([0, 5, 50, 500]); expect(eco.oySpecialMul).toBe(3);
    applyEconomy({ oySizeMul: [1, -1, 2] as number[], oyBonus: [0, 'x', 50, 500] as unknown as number[], oySpecialMul: 0 });
    expect(eco.oySizeMul).toEqual(ECO_DEFAULTS.oySizeMul); expect(eco.oyBonus).toEqual([0, 2, 50, 500]); expect(eco.oySpecialMul).toBe(2);
    applyEconomy({ ...ECO_DEFAULTS });
  });
  it('平均每顆：大小倍率期望 1.16；名蚵加給期望約 $1（普通難度、白天、不計保底）', () => {
    const sz = OY_SIZE_P.reduce((a, p, i) => a + p * ECO_DEFAULTS.oySizeMul[i], 0);
    expect(sz).toBeCloseTo(1.16);
    const W = OY_KINDS.reduce((a, k) => a + oyWeight(k, DAY), 0);
    const ev = OY_KINDS.reduce((a, k) => a + oyWeight(k, DAY) / W * ECO_DEFAULTS.oyBonus[k.tier] * (1 + OY_SIZE_P[3] * (ECO_DEFAULTS.oySpecialMul - 1)), 0);
    expect(ev).toBeGreaterThan(0.8); expect(ev).toBeLessThan(1.3);
  });
});

describe('圖鑑存檔與雲端合併', () => {
  let st: ReturnType<typeof memStore>;
  beforeEach(() => { st = memStore(); setOyStore(st); });
  it('記錄：第一次、特級、最重；計數正確', () => {
    expect(oyRecord('plain', 20, false, 1000)).toEqual({ first: true, firstSpecial: false, heaviest: false });
    expect(oyRecord('plain', 25, true, 2000)).toEqual({ first: false, firstSpecial: true, heaviest: true });
    oyRecord('king', 60, false, 3000);
    oyRecord('stone', 30, false, 3000);
    expect(oyDex().plain).toEqual({ n: 2, g: 25, at: 1000, s: 1, sg: 25, sa: 2000 });
    expect(oyOwnedCount()).toBe(3); expect(oySpecialCount()).toBe(1); expect(oyRareTotal()).toBe(2);
    expect(JSON.parse(st.m.get(OY_DEX_KEY)!).king.n).toBe(1);
    setOyStore(st); expect(oyDex().king.g).toBe(60);
  });
  it('壞資料、不認得的品種都丟掉', () => {
    expect(parseOyDex('{bad')).toEqual({});
    expect(parseOyDex(JSON.stringify({ nope: { n: 3 }, plain: { n: 0 }, king: { n: 2, g: 50, at: 5 } }))).toEqual({ king: { n: 2, g: 50, at: 5 } });
  });
  it('合併：次數、最重取大；日期取早；兩邊各自有的都留著', () => {
    const a = { plain: { n: 5, g: 20, at: 300 }, heart: { n: 1, g: 15, at: 50, s: 1, sg: 15, sa: 50 } };
    const b = { plain: { n: 3, g: 28, at: 100, s: 2, sg: 30, sa: 200 }, king: { n: 1, g: 70, at: 400 } };
    const m = mergeOyDex(a, b);
    expect(m.plain).toEqual({ n: 5, g: 28, at: 100, s: 2, sg: 30, sa: 200 });
    expect(m.heart).toEqual(a.heart); expect(m.king).toEqual(b.king);
    expect(JSON.parse(mergeOyDexRaw(JSON.stringify(a), JSON.stringify(b)))).toEqual(m);
    expect(JSON.parse(mergeOyDexRaw(null, JSON.stringify(b)))).toEqual(b);
  });
  it('保底計數存取', () => {
    expect(oyPity()).toEqual({ r: 0, l: 0 });
    setOyPity({ r: 12, l: 345 }); expect(oyPity()).toEqual({ r: 12, l: 345 });
  });
  it('稱號：各稀有度全收集、全部收集', () => {
    expect(OY_TITLES.map(t => t.n)).toEqual(['蚵仔鑑賞家', '怪蚵蒐藏家', '蚵界奇人', '傳說見證人', '蚵仔博物館館長']);
    for (const k of OY_KINDS.filter(k => k.tier === 3)) oyRecord(k.id, 10, false);
    expect(oyTierDone(3)).toBe(true); expect(oyTierDone(0)).toBe(false);
    expect(OY_TITLES[3].ok()).toBe(true); expect(OY_TITLES[4].ok()).toBe(false);
    for (const k of OY_KINDS) oyRecord(k.id, 10, false);
    expect(OY_TITLES.every(t => t.ok())).toBe(true);
  });
});

describe('圖鑑篩選', () => {
  const got = new Set(['plain', 'heart', 'king']), sp = new Set(['plain']);
  it('稀有度複選；四種都選＝全部；狀態單選', () => {
    let f = toggleOyDexTier({ tiers: [], status: 'all' }, 1);
    expect(f.tiers).toEqual([1]);
    f = toggleOyDexTier(f, 3); expect(f.tiers).toEqual([1, 3]);
    f = toggleOyDexTier(toggleOyDexTier(f, 0), 2); expect(f.tiers).toEqual([]);
    expect(setOyDexStatus(f, 'zzz').status).toBe('all');
    expect(normalizeOyDexFilter({ tiers: [9, 1, 1], status: 'got' })).toEqual({ tiers: [1], status: 'got' });
  });
  it('篩選不改順序', () => {
    const o = oyDexOrder();
    expect(filterOyDex(o, got, sp, { tiers: [], status: 'got' }).map(k => k.id)).toEqual(['plain', 'heart', 'king']);
    expect(filterOyDex(o, got, sp, { tiers: [1, 3], status: 'got' }).map(k => k.id)).toEqual(['heart', 'king']);
    expect(filterOyDex(o, got, sp, { tiers: [], status: 'missing' }).length).toBe(33);
    expect(filterOyDex(o, got, sp, { tiers: [0], status: 'nospecial' }).length).toBe(9);
  });
  it('記住上次的條件（新鍵）', () => {
    const s = memStore();
    saveOyDexFilter({ tiers: [2], status: 'missing' }, s);
    expect(JSON.parse(s.m.get(OY_DEX_FILTER_LS_KEY)!)).toEqual({ tiers: [2], status: 'missing' });
    expect(loadOyDexFilter(s)).toEqual({ tiers: [2], status: 'missing' });
  });
});

describe('圖鑑分頁順序', () => {
  it('蚵仔在最左邊，其餘維持珍珠和奇物、蚵仔煎、魚類；從主畫面打開預設蚵仔', () => {
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    const block = html.match(/id="dexTabs"[^>]*>([\s\S]*?)<\/div>/);
    expect(block).toBeTruthy();
    const tabs = [...block![1].matchAll(/data-t="([^"]+)"[^>]*>([^<]+)/g)].map(x => [x[1], x[2].trim()]);
    expect(tabs).toEqual([['oy', '蚵仔'], ['pearl', '珍珠和奇物'], ['cook', '蚵仔煎'], ['fish', '魚類']]);
    expect(block![1]).toMatch(/data-t="oy"[^>]*class="on"/);
    const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
    expect(main).toMatch(/dexBtn[\s\S]*?dexTab\('oy'\)/);
    // 從煎台圖鑑打開仍進蚵仔煎，不是改成預設第一頁
    const cook = readFileSync(new URL('../cook/cookUi.ts', import.meta.url), 'utf8');
    expect(cook).toMatch(/export function openDex[\s\S]*?dexTab\('cook'\)/);
  });
});
