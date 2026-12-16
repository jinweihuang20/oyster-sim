import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import {
  GOLD_LS_KEY, GOLD_MIN_V, GOLD_VAL_MUL, parseGold, goldRows, goldRecord, goldRecordBought, goldResetForTest, goldCount, goldTotal, goldProgressText,
  goldStatText, goldDateText, goldIsMine, goldNamePrefix, fishBigText,
} from './fishGold';
import { FISH_SPECIES, goldTintColors, goldFishGeometry, fishGeometry, makeFishMesh } from './fishModel';
import { mountFishDex, fishDexOrder, fishDexMerge } from './fishDex';
import { normFish, FISH_CLIENT_V } from './plazaFish';
import { normFishSync, fishSyncChanged, copyFishSync, newFishSync } from './fishSync';
import { isTrophyGold } from './fishTrophy';

const store = new Map<string, string>();
beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  g.requestAnimationFrame ??= () => 0;
  g.cancelAnimationFrame ??= () => {};
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
});
beforeEach(() => { store.clear(); goldResetForTest(); });

const fakeHost = () => {
  const stub = { addEventListener() {}, querySelectorAll: () => [] as unknown[], classList: { add() {} }, getContext: () => null };
  return { innerHTML: '', scrollTop: 0, querySelectorAll: () => [] as unknown[], querySelector: () => stub, classList: { add() {} } } as unknown as HTMLElement & { innerHTML: string };
};
const T = 1_796_000_000_000; // 2026-11 左右

describe('金色存檔：遷移安全、預設空', () => {
  it('沒有這個鍵（舊存檔）／空字串／壞 JSON／陣列／錯型別：全都是空的，不丟例外', () => {
    for (const raw of [null, undefined, '', '{', 'null', '[]', '"x"', '123', '{"kurodai":1}', '{"kurodai":{"at":"x","kg":2}}', '{"kurodai":{"at":0,"kg":2}}', '{"kurodai":{"at":5,"kg":-1}}'])
      expect(parseGold(raw).size).toBe(0);
    expect(goldRows().size).toBe(0);
    expect(goldCount()).toBe(0);
  });
  it('不認得的魚種略過，認得的留下；重新讀取還在', () => {
    const id = FISH_SPECIES[0].id;
    const m = parseGold(JSON.stringify({ [id]: { at: T, kg: 2.5 }, nope: { at: T, kg: 1 } }));
    expect([...m.keys()]).toEqual([id]);
    expect(m.get(id)).toEqual({ at: T, kg: 2.5 });
    store.set(GOLD_LS_KEY, JSON.stringify({ [id]: { at: T, kg: 2.5 } }));
    goldResetForTest();
    expect(goldRows().get(id)).toEqual({ at: T, kg: 2.5 });
  });
  it('金色用自己的鍵（oyster 開頭、跟圖鑑分開），所以不會動到既有圖鑑資料', () => {
    expect(GOLD_LS_KEY).toBe('oysterFishGold1');
    expect(GOLD_LS_KEY).not.toBe('oysterFishDex1');
    const id = FISH_SPECIES[3].id;
    store.set('oysterFishDex1', JSON.stringify({ [id]: { kg: 3, n: 2 } }));
    goldRecord(id, 4, T);
    expect(store.get('oysterFishDex1')).toBe(JSON.stringify({ [id]: { kg: 3, n: 2 } }));
    expect(JSON.parse(store.get(GOLD_LS_KEY)!)).toEqual({ [id]: { at: T, kg: 4 } });
  });
});

describe('金色紀錄：首次日期、最重重量', () => {
  it('第一次記日期；之後只更新更重的，日期不變；較輕的不動', () => {
    const id = FISH_SPECIES[1].id;
    expect(goldRecord(id, 2, T)).toBe('first');
    expect(goldRecord(id, 1.5, T + 5000)).toBe('');
    expect(goldRecord(id, 3.2, T + 9000)).toBe('record');
    expect(goldRows().get(id)).toEqual({ at: T, kg: 3.2 });
    goldResetForTest();
    expect(goldRows().get(id)).toEqual({ at: T, kg: 3.2 });
  });
  it('壞輸入不記', () => {
    expect(goldRecord('nope', 2, T)).toBe('');
    expect(goldRecord(FISH_SPECIES[0].id, 0, T)).toBe('');
    expect(goldRecord(FISH_SPECIES[0].id, NaN, T)).toBe('');
    expect(goldRows().size).toBe(0);
  });
  it('詳情文字：沒釣到＝還沒釣到；釣到＝首次日期＋最重', () => {
    expect(goldStatText(undefined)).toBe('金色：還沒釣到');
    expect(goldStatText({ at: new Date(2026, 11, 7, 12).getTime(), kg: 12.34 })).toBe('金色：首次 2026/12/07・最重 12.3 kg');
    expect(goldStatText({ at: new Date(2026, 0, 2, 12).getTime(), kg: 1.234 })).toBe('金色：首次 2026/01/02・最重 1.23 kg');
    expect(goldDateText(new Date(2026, 11, 31, 8).getTime())).toBe('2026/12/31');
  });
});

describe('圖鑑：金色進度「金色 n／總數」', () => {
  it('總數從魚種表算（不寫死 65）；0 → n 隨紀錄增加', () => {
    expect(goldTotal()).toBe(FISH_SPECIES.length);
    expect(FISH_SPECIES.length).toBe(85);
    expect(goldProgressText()).toBe(`金色 0／${FISH_SPECIES.length}`);
    goldRecord(FISH_SPECIES[0].id, 1, T); goldRecord(FISH_SPECIES[7].id, 1, T); goldRecord(FISH_SPECIES[7].id, 5, T);
    expect(goldCount()).toBe(2);
    expect(goldProgressText()).toBe(`金色 2／${FISH_SPECIES.length}`);
    // 假設以後魚種變多：自己帶總數進去也會跟著變
    expect(goldProgressText(goldRows(), 70)).toBe('金色 2／70');
    expect(readFileSync(new URL('./fishGold.ts', import.meta.url), 'utf8')).not.toMatch(/／\s*65|\/\s*65/);
  });
  it('畫出來的圖鑑：最上面有進度；每種魚都有金色標記，沒釣到＝灰、釣到＝亮；排序仍是普通→稀有→傳說→巨物', () => {
    const gold = FISH_SPECIES[5];
    fishDexMerge(FISH_SPECIES.map(s => ({ sp: s.id, kg: 1, n: 1 })));
    goldRecord(gold.id, 2.5, T);
    const h = fakeHost();
    mountFishDex(h);
    const head = h.innerHTML.match(/<p class="fdxHead">(.*?)<\/p>/)![1];
    expect(head).toContain(`金色 1／${FISH_SPECIES.length}`);
    const cards = [...h.innerHTML.matchAll(/<div class="fdxCard t(\d)[^"]*"[^>]*data-sp="([^"]+)">(.*?)<\/div>/g)];
    expect(cards.length).toBe(FISH_SPECIES.length);
    const marks = cards.map(c => ({ tier: +c[1], id: c[2], on: /class="fdxGd on"/.test(c[3]), has: /class="fdxGd[ "]/.test(c[3]) }));
    expect(marks.every(m => m.has)).toBe(true);
    expect(marks.filter(m => m.on).map(m => m.id)).toEqual([gold.id]);
    for (let i = 1; i < marks.length; i++) expect(marks[i].tier).toBeGreaterThanOrEqual(marks[i - 1].tier);
    expect(marks.map(m => m.id)).toEqual(fishDexOrder().map(s => s.id));
  });
  it('詳情：釣到金色顯示首次日期與最重；沒釣到顯示還沒釣到', () => {
    const a = FISH_SPECIES[2], b = FISH_SPECIES[4];
    fishDexMerge([{ sp: a.id, kg: 1, n: 1 }, { sp: b.id, kg: 1, n: 1 }]);
    goldRecord(a.id, 3.5, new Date(2026, 11, 7, 12).getTime());
    const h = fakeHost();
    const v = mountFishDex(h);
    v.open(a.id);
    expect(h.innerHTML).toContain('金色：首次 2026/12/07・最重 3.50 kg');
    v.open(b.id);
    expect(h.innerHTML).toContain('金色：還沒釣到');
  });
});

describe('價錢：由伺服器算好（金色 ×3），客戶端照收、不自己算', () => {
  it('normFish：gold 與 val 照伺服器；舊伺服器沒有 gold ＝ false', () => {
    expect(normFish({ sp: 'kurodai', name: '黑鯛', tier: 0, kg: 1.2, val: 300, gold: true })).toEqual({ sp: 'kurodai', name: '黑鯛', tier: 0, kg: 1.2, val: 300, gold: true });
    expect(normFish({ Sp: 'kurodai', Name: '黑鯛', Tier: 0, Kg: 1.2, Val: 100, Gold: true })!.gold).toBe(true);
    const old = normFish({ sp: 'kurodai', name: '黑鯛', tier: 0, kg: 1.2, val: 100 })!;
    expect(old.gold).toBe(false);
    expect(old.val).toBe(100);
    expect(normFish({ sp: 'x', gold: 'true' })!.gold).toBe(false); // 只認真正的 true
    expect(normFish(null)).toBeNull();
  });
  it('魚獲總價＝各條 val 加總（金色那條已含 ×3）', () => {
    const hold = [normFish({ sp: 'a', val: 100 })!, normFish({ sp: 'b', val: 300, gold: true })!];
    expect(hold.reduce((s, f) => s + f.val, 0)).toBe(400);
    expect(GOLD_VAL_MUL).toBe(3);
  });
  it('跟伺服器同步：版本 ≥5、倍率 3、機率（若本機有伺服器原始碼）', () => {
    expect(FISH_CLIENT_V).toBeGreaterThanOrEqual(GOLD_MIN_V);
    const p = ['/workspace/gold-fish-server/StatsServer/Plaza/PlazaWorld.Fish.cs', '/workspace/game-stats-server-box/StatsServer/Plaza/PlazaWorld.Fish.cs'].find(f => existsSync(f));
    if (!p) return;
    const src = readFileSync(p, 'utf8');
    if (!src.includes('FishGoldMul')) return;
    expect(src).toMatch(new RegExp(`FishGoldMul = ${GOLD_VAL_MUL};`));
    expect(src).toMatch(new RegExp(`FishGoldMinV = ${GOLD_MIN_V};`));
    expect(src).toMatch(/FishGoldChance = \[0\.005, 0\.01, 0\.03, 0\.05\]/);
  });
});

describe('公告與魚獲提示文字', () => {
  it('金色傳說／巨物公告：XXX 釣到了金色的 絲鯊 123.4 公斤', () => {
    const t = fishBigText({ nick: '阿明', name: '絲鯊', kg: 123.44, tier: 3, gold: true });
    expect(`${t.label} ${t.amount}`).toBe('阿明 釣到了金色的 絲鯊 123.4 公斤');
    expect(fishBigText({ nick: '', name: '絲鯊', kg: 5, tier: 2, gold: true }).label).toBe('有人 釣到了金色的 絲鯊');
  });
  it('一般公告不變', () => {
    expect(fishBigText({ nick: '阿明', name: '絲鯊', kg: 123.44, tier: 3 })).toEqual({ label: '阿明 釣到巨物：絲鯊', amount: '123.4 kg' });
    expect(fishBigText({ nick: '阿明', name: '黃鰭鮪', kg: 20, tier: 2, gold: false })).toEqual({ label: '阿明 釣到傳說魚：黃鰭鮪', amount: '20.0 kg' });
  });
  it('釣獲卡的名字前綴：金色＝「金色 」，一般＝空', () => {
    expect(goldNamePrefix(true)).toBe('金色 ');
    expect(goldNamePrefix(false)).toBe('');
    expect(goldNamePrefix(undefined)).toBe('');
    const src = readFileSync(new URL('./plazaFish.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/\$\{goldNamePrefix\(fish\.gold\)\}\$\{fish\.name\}/);
  });
});

describe('別人看到的秀漁獲金色（FishSync）', () => {
  it('伺服器轉來 gold:true 才有；沒有／其他值＝一般', () => {
    const base = { connId: 'c', st: 7, sp: 'kurodai', kg: 2 };
    expect(normFishSync({ ...base, gold: true })!.gold).toBe(true);
    expect(normFishSync(base)!.gold).toBeUndefined();
    expect(normFishSync({ ...base, gold: 'yes' })!.gold).toBeUndefined();
  });
  it('金色換了算有變化；copy 會帶過去；新的一筆預設沒有金色', () => {
    const a = { ...newFishSync(), st: 7, sp: 'kurodai', kg: 2 }, b = { ...a, gold: true };
    expect(fishSyncChanged(a, b)).toBe(true);
    expect(fishSyncChanged(b, { ...b })).toBe(false);
    expect(copyFishSync(b, newFishSync()).gold).toBe(true);
    expect(newFishSync().gold).toBeUndefined();
  });
});

describe('金色模型：靜態色調', () => {
  it('goldTintColors：每個顏色在 0～1、介於深琥珀與亮金之間；越亮的原色越亮，且是偏黃的金色', () => {
    const out = goldTintColors([0, 0, 0, 1, 1, 1, 0.2, 0.4, 0.8]);
    for (const v of out) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    const lum = (i: number) => out[i] * 0.299 + out[i + 1] * 0.587 + out[i + 2] * 0.114;
    expect(lum(3)).toBeGreaterThan(lum(6));
    expect(lum(6)).toBeGreaterThan(lum(0));
    for (let i = 0; i < 9; i += 3) { expect(out[i]).toBeGreaterThan(out[i + 1]); expect(out[i + 1]).toBeGreaterThan(out[i + 2]); }
  });
  it('金色幾何是另一份（不動原本的魚）；顏色不同、位置一樣；同一種魚只做一次', () => {
    const id = FISH_SPECIES.find(s => fishGeometry(s.id))!.id;
    const base = fishGeometry(id)!, gold = goldFishGeometry(id)!;
    expect(gold).not.toBe(base);
    expect(goldFishGeometry(id)).toBe(gold);
    expect(gold.getAttribute('position').count).toBe(base.getAttribute('position').count);
    const bc = base.getAttribute('color'), gc = gold.getAttribute('color');
    expect(bc && gc).toBeTruthy();
    let diff = 0; for (let i = 0; i < bc.count * 3; i++) if (Math.abs(bc.array[i] - gc.array[i]) > 1e-4) diff++;
    expect(diff).toBeGreaterThan(0);
    expect(makeFishMesh(id, true)!.geometry).toBe(gold);
    expect(makeFishMesh(id)!.geometry).toBe(base);
  });
  it('每一種魚都做得出金色（含湧現限定魚）', () => {
    for (const s of FISH_SPECIES) expect(makeFishMesh(s.id, true), s.id).not.toBeNull();
  });
  it('樣式與程式：金色沒有 animation、backdrop-filter、emoji', () => {
    const css = readFileSync(new URL('../../style.css', import.meta.url), 'utf8').split('\n').filter(l => /fdxGd|fdxGold|rwT\.gold/.test(l));
    expect(css.length).toBeGreaterThan(3);
    for (const l of css) expect(l).not.toMatch(/animation|backdrop-filter|@keyframes|transition/);
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    for (const f of ['./fishGold.ts', './fishDex.ts']) expect(readFileSync(new URL(f, import.meta.url), 'utf8')).not.toMatch(emoji);
  });
});

describe('展示板：只有自己釣的那條金色魚才上色', () => {
  it('自己而且本機金色最重＝同一條 → gold；別人或對不上 → 一般', () => {
    const sp = FISH_SPECIES[0].id;
    goldRecord(sp, 12.34, T);
    expect(goldIsMine(sp, 12.34)).toBe(true);
    expect(isTrophyGold(sp, 12.34, true)).toBe(true);
    expect(isTrophyGold(sp, 12.34, false)).toBe(false);
    expect(isTrophyGold(sp, 50, true)).toBe(false);
  });
});

describe('水族館購買：金色魚也要記進圖鑑的金色', () => {
  it('買到金色魚：記首次日期與重量；再買同一種更重的金色：更新最重', () => {
    const id = FISH_SPECIES[0].id;
    expect(goldRows().has(id)).toBe(false);
    expect(goldRecordBought(id, 2.5, true, T)).toBe('first');
    expect(goldRows().get(id)).toEqual({ at: T, kg: 2.5 });
    expect(goldRecordBought(id, 3.1, true, T + 1000)).toBe('record');
    expect(goldRows().get(id)).toEqual({ at: T, kg: 3.1 });
  });
  it('買到一般魚：不記金色', () => {
    const id = FISH_SPECIES[0].id;
    expect(goldRecordBought(id, 2.5, false, T)).toBe('');
    expect(goldRows().has(id)).toBe(false);
  });
  it('購買流程有把金色帶進購買回呼，回呼會補記金色', () => {
    const ui = readFileSync(new URL('../aquaHallUi.ts', import.meta.url), 'utf8');
    const hub = readFileSync(new URL('../hubClient.ts', import.meta.url), 'utf8');
    const ses = readFileSync(new URL('../session.ts', import.meta.url), 'utf8');
    expect(ui).toContain('market.onBought?.(r.mine, r.sp || f.sp, r.kg || f.kg, r.dexNew, f.gold === true || r.gold === true)');
    expect(hub).toContain('gold: r?.fish?.gold === true || r?.fish?.Gold === true');
    expect(ses).toContain('goldRecordBought(sp, kg, gold === true)');
  });
});
