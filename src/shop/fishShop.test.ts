import { describe, it, expect } from 'vitest';
import { loadSave } from '../core/save';
import { FISH } from '../plaza/boats/fishLogic';
import { readFileSync } from 'node:fs';
import {
  FISH_BUY_ATTR, fishShopRows, fishShopHtml, fishBuyRowOf, eachFishBuyButton, shopMeds,
  fishShopBuyCount, fishShopStockAdd,
} from './fishShop';

const fmt = {
  qtyHtml: (k: string) => `<div class="qtyBox" data-qk="${k}"></div>`,
  px: (_k: string, base: number) => base,
  pxHtml: (_k: string, base: number) => `$${base}`,
  pxCd: () => '',
};
const svgs = { rod: '<svg id="rod"></svg>', bait: '<svg id="bait"></svg>', lure: '<svg id="lure"></svg>' };

describe('雜貨店釣具', () => {
  it('商品列有垂釣竿、路亞竿、三種餌、十二種假魚，不含免費蚵仔肉', () => {
    const ids = fishShopRows().map(r => r.id);
    expect(ids).toEqual([
      FISH.rods.float.id, FISH.rods.lure.id, 'autoHelm',
      'fishBaitShrimp', 'fishBaitWorm', 'fishBaitSquid', 'fishBaitMackerel',
      'fishLureMinnow', 'fishLureJig', 'fishLureSoft', 'fishLurePopper',
      'fishLureStickbait', 'fishLureTrollSkirt', 'fishLureSlowJig', 'fishLureEgi',
      'fishLureVib', 'fishLureTaiRubber', 'fishLureDeepCrank', 'fishLureSquidJig',
      'fishLureGlowJig', 'fishLureFlyFish', 'fishLureSunJig', 'fishLureSwimbait',
    ]);
    expect(ids.some(id => !id)).toBe(false);
  });

  it('HTML 用 data-fishbuy，不會跟廣場旗幟的 data-fbuy 撞名', () => {
    const html = fishShopHtml({ money: 20_000, meds: {} }, svgs, fmt);
    expect(html).toContain('<h3>');
    expect(html).toContain('釣具');
    expect(html).toContain('垂釣竿');
    expect(html).toContain('路亞竿');
    expect(html).toContain('船用');
    expect(html).toContain(`${FISH_BUY_ATTR}="autoHelm"`);
    expect(html).toContain(`${FISH_BUY_ATTR}="fishRodFloat"`);
    expect(html).toContain(`${FISH_BUY_ATTR}="fishLurePopper"`);
    expect(html).not.toMatch(/data-fbuy[\s=>]/);
    expect((html.match(/data-fishbuy=/g) || []).length).toBe(fishShopRows().length);
  });

  it('舊存檔沒有 meds（或 meds 是 undefined）也能產出列表，不會讀 undefined.id', () => {
    const raw = { money: 8_000, tutDone: 1, days: 12, shop: { owned: ['basic'], equipped: { knife: 'basic' } } };
    const loaded = loadSave({ getItem: () => JSON.stringify(raw), setItem: () => {} });
    expect(loaded.meds).toEqual({});
    const bare = { money: 8_000 } as { money: number; meds?: Record<string, number> };
    expect(bare.meds).toBeUndefined();
    expect(shopMeds(bare)).toEqual({});
    expect(bare.meds).toEqual({});
    expect(() => fishShopHtml(loaded, svgs, fmt)).not.toThrow();
    expect(() => fishShopHtml({ money: 8_000 }, svgs, fmt)).not.toThrow();
    const html = fishShopHtml({ money: 8_000 }, svgs, fmt);
    expect(html).toContain('一次買斷');
    expect(html).toContain('持有 0');
  });

  it('已擁有的釣竿顯示已擁有、不再出現購買鈕', () => {
    const html = fishShopHtml({ money: 20_000, meds: { fishRodFloat: 1 } }, svgs, fmt);
    expect(html).toContain('已擁有');
    expect(html).not.toContain(`${FISH_BUY_ATTR}="fishRodFloat"`);
    expect(html).toContain(`${FISH_BUY_ATTR}="fishRodLure"`);
  });

  it('廣場旗幟那種空的 data-fbuy 對不到任何釣具，綁定時會略過而不是炸掉', () => {
    expect(fishBuyRowOf('')).toBeUndefined();
    expect(fishBuyRowOf(undefined)).toBeUndefined();
    expect(fishBuyRowOf('fishRodFloat')?.n).toBe('垂釣竿');

    const flagBtn = { getAttribute: (n: string) => n === 'data-fbuy' ? '' : n === 'data-fishbuy' ? null : null };
    const fishBtn = { getAttribute: (n: string) => n === 'data-fishbuy' ? 'fishBaitShrimp' : null };
    // 模擬舊寫法：整份商店清單 query button[data-fbuy]，旗幟鈕會進來
    expect(() => {
      const r = fishBuyRowOf(flagBtn.getAttribute('data-fbuy'));
      r!.id;
    }).toThrow();

    const bound: string[] = [];
    const root = {
      querySelectorAll: (sel: string) => {
        if (sel === `button[${FISH_BUY_ATTR}]`) return [fishBtn];
        if (sel === 'button[data-fbuy]') return [flagBtn, fishBtn];
        return [];
      },
    };
    expect(() => eachFishBuyButton(root, fishShopRows(), (_b, r) => { bound.push(r.id); })).not.toThrow();
    expect(bound).toEqual(['fishBaitShrimp']);
  });

  it('四款進階大物路亞：價格、data-fishbuy、說明都有', () => {
    const want: Record<string, number> = { fishLureStickbait: 4_000, fishLureTrollSkirt: 5_500, fishLureSlowJig: 4_800, fishLureEgi: 3_200 };
    const rows = fishShopRows();
    for (const [id, price] of Object.entries(want)) {
      const r = rows.find(x => x.id === id)!;
      expect(r.kind).toBe('lure'); expect(r.price).toBe(price); expect(r.once).toBeFalsy();
      expect(r.good.length).toBeGreaterThan(6);
    }
    const html = fishShopHtml({ money: 99_000, meds: {} }, svgs, fmt);
    for (const id of Object.keys(want)) expect(html).toContain(`${FISH_BUY_ATTR}="${id}"`);
    for (const n of ['大鉛筆餌', '船拖裙尾假餌', '慢搖鐵板', '大號木蝦']) expect(html).toContain(n);
    expect(html).not.toMatch(/data-fbuy[\s=>]/);
    expect((html.match(/data-fishbuy="fishLure/g) || []).length).toBe(16);
  });

  it('釣具購買不再把數量夾在 20；整尾鯖魚餌買 30 組要加 90 個', () => {
    const row = fishShopRows().find(r => r.id === 'fishBaitMackerel')!;
    expect(row.pack).toBe(3);
    expect(row.price).toBe(900);
    expect(row.once).toBeFalsy();
    const n = fishShopBuyCount(row.once, 30, 30 * row.price, row.price);
    expect(n).toBe(30);
    expect(fishShopStockAdd(row, n)).toBe(90);
    // 以前隱藏上限 20 組只會加 60；現在照數量框，最多 99 組
    expect(fishShopBuyCount(false, 30, 99_999, 900)).toBe(30);
    expect(fishShopStockAdd(row, 20)).toBe(60);
    expect(fishShopBuyCount(false, 99, 99 * 900, 900)).toBe(99);
    expect(fishShopStockAdd(row, 99)).toBe(297);
    // 錢只夠 20 組時，仍只成交 20 組
    expect(fishShopBuyCount(false, 30, 20 * 900, 900)).toBe(20);
    expect(fishShopStockAdd(row, 20)).toBe(60);
    expect(fishShopBuyCount(false, 30, 0, 900)).toBe(0);
    // 一次買斷的釣竿仍是 1
    expect(fishShopBuyCount(true, 30, 99_999, 5_000)).toBe(1);
  });

  it('main.ts 釣具結帳走 fishShopBuyCount，不再寫死 20 組上限；蚵棚一次最多 8 座仍在', () => {
    const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
    expect(main).toContain('fishShopBuyCount(');
    expect(main).toContain('fishShopStockAdd(');
    expect(main).not.toMatch(/Math\.min\(getQty\(k\), Math\.floor\(save\.money \/ pr\), 20\)/);
    expect(main).toMatch(/Math\.min\(getQty\(k\), Math\.floor\(save\.money \/ pr\), 8\)/);
  });
});
