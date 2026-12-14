import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { normAqua, hungerLook, keepWaitS, keepBtnText, keepGate, feedPick, feedHint, expandOffer, expandConfirmText, swimBox, swimTarget, TANK, CAM, aquaOrder, aquaGroups, aquaErrText, plateText, OYSTER_DAY, FEED_COOL_S, followDist, followCamDist, clampPitch, clampDist, clampFollowZoom, orbitOffset, orbitCam, sandFloorY, tankScaleForLv, tankForLv, fitFullDist, type Aqua, type AquaFish } from './aquaLogic';
import { habitOf, isBenthic, habitYRange, clampInTank, pushOutRocks, steerOffGlass, TANK_ROCKS, WATER_TOP, sandShadow, stepFood, foodTarget, foodEaten } from './aquaHabit';
import { aquaGet, aquaFeed, aquaRelease, aquaExpand, aquaList, aquaUnlist, aquaDeals, aquaPayouts } from './aquaNet';
import { dealRowsHtml } from './aquaDeals';
import { normPrice } from './aquaLogic';
import { fishLenM } from '../plaza/boats/fishHoist';
import { fishGearBodyHtml } from '../plaza/boats/plazaFish';
import { FISH } from '../plaza/boats/fishLogic';

const srv = { v: 1, lv: 0, cap: 8, caps: [8, 12, 16], upCost: [8000, 20000], fed: '2026-12-07', today: '2026-12-07', hungry: 0,
  fish: [{ id: 3, sp: 'gt', name: '浪人鰺', tier: 3, kg: 40.5, gold: true, val: 9000, at: 1 }, { id: 1, sp: 'tilapia', name: '吳郭魚', tier: 0, kg: 0.8, gold: false, val: 10, at: 2 }] };

describe('水族箱資料', () => {
  it('normAqua 接伺服器 camelCase、壞資料回 null', () => {
    const a = normAqua(srv)!;
    expect(a.cap).toBe(8); expect(a.fish).toHaveLength(2); expect(a.fish[0].gold).toBe(true);
    expect(a.wait).toBe(0);
    expect(normAqua(null)).toBeNull(); expect(normAqua({ lv: 1 })).toBeNull();
    expect(normAqua({ ...srv, fish: [{ id: 0, sp: '' }] })!.fish).toHaveLength(0);
  });
  it('PascalCase 也接得住', () => {
    expect(normAqua({ Lv: 1, Cap: 12, Caps: [8, 12, 16], Fish: [] })!.cap).toBe(12);
  });
  it('列表：巨物先、同級大的先', () => {
    expect(aquaOrder(normAqua(srv)!.fish).map(f => f.id)).toEqual([3, 1]);
  });
  it('分區順序跟圖鑑一樣，普通→稀有→傳說→巨物；區內金色先、再重的先', () => {
    const f = (o: Partial<AquaFish> & Pick<AquaFish, 'id' | 'tier' | 'kg'>): AquaFish => ({
      sp: 'x', name: '魚', gold: false, val: 0, at: 0, ...o,
    });
    expect(aquaGroups([])).toEqual([]);
    const g = aquaGroups([
      f({ id: 1, name: '小傳說', tier: 2, kg: 2 }),
      f({ id: 2, name: '大普通', tier: 0, kg: 3 }),
      f({ id: 3, name: '小普通', tier: 0, kg: 1 }),
      f({ id: 4, name: '金普通', tier: 0, kg: 0.5, gold: true }),
      f({ id: 5, name: '巨物', tier: 3, kg: 40 }),
      f({ id: 6, name: '稀有', tier: 1, kg: 5 }),
    ]);
    expect(g.map(x => x.name)).toEqual(['普通', '稀有', '傳說', '巨物']);
    expect(g.map(x => x.fish.map(y => y.id))).toEqual([[4, 2, 3], [6], [1], [5]]);
  });
  it('沒有魚的分區不會出現', () => {
    expect(aquaGroups([{ id: 1, sp: 'gt', name: '浪人鰺', tier: 3, kg: 40, gold: false, val: 0, at: 0 }]).map(x => x.tier)).toEqual([3]);
  });
  it('銘牌寫真名、公斤、金色', () => {
    expect(plateText(normAqua(srv)!.fish[0])).toBe('金色 浪人鰺・40.5 kg');
  });
});

describe('餓的外觀（魚不會死）', () => {
  it('0～1 天正常、2 天游慢變暗、4 天躲起來', () => {
    expect(hungerLook(1)).toMatchObject({ speed: 1, dim: 0, hide: false });
    const h2 = hungerLook(2); expect(h2.speed).toBeLessThan(1); expect(h2.dim).toBeGreaterThan(0); expect(h2.hide).toBe(false);
    expect(hungerLook(4).hide).toBe(true); expect(hungerLook(30).hide).toBe(true);
    expect(hungerLook(9, false).text).toBe('');
  });
});

describe('釣獲提示', () => {
  it('10 秒；金色、傳說、巨物比較久', () => {
    expect(keepWaitS({ tier: 0, gold: false })).toBe(10);
    expect(keepWaitS({ tier: 1, gold: false })).toBe(10);
    expect(keepWaitS({ tier: 2, gold: false })).toBeGreaterThan(10);
    expect(keepWaitS({ tier: 0, gold: true })).toBeGreaterThan(10);
    expect(keepWaitS({ tier: 3, gold: false })).toBeGreaterThan(10);
  });
  it('按鈕寫放棄多少錢', () => { expect(keepBtnText(1234)).toBe('留下來養（放棄約 $1,234）'); });
  it('滿缸、沒連線、舊伺服器只能放進魚獲並說原因', () => {
    const full: Aqua = { ...normAqua(srv)!, cap: 2 };
    expect(keepGate({ online: true, oldServer: false, aqua: full })).toEqual({ ok: false, why: expect.stringContaining('滿') });
    expect(keepGate({ online: false, oldServer: false, aqua: null }).ok).toBe(false);
    expect(keepGate({ online: true, oldServer: true, aqua: null })).toEqual({ ok: false, why: expect.stringContaining('伺服器') });
    expect(keepGate({ online: true, oldServer: false, aqua: null }).ok).toBe(true);
    expect(keepGate({ online: true, oldServer: false, aqua: normAqua(srv) }).ok).toBe(true);
  });
  it('錯誤碼都有中文', () => {
    for (const k of ['full', 'gone', 'old_server', 'fed_today', 'max', 'offline', 'cooldown']) expect(aquaErrText(k)).toMatch(/[\u4e00-\u9fff]/);
    expect(aquaErrText('???', '預設')).toBe('預設');
    expect(aquaErrText('cooldown', '預設', 12)).toBe('再等 12 秒才能餵');
    expect(aquaErrText('fed_today')).toContain('今天已經餵過了');
  });
});

describe('餵食', () => {
  it('蚵仔肉優先、再來蝦仔餌、都沒有不能餵', () => {
    expect(feedPick(3, 5)).toBe('oyster'); expect(feedPick(0, 5)).toBe('shrimp'); expect(feedPick(0, 0)).toBeNull();
  });
});

describe('超大型魚缸：真實比例', () => {
  it('最大的魚（2.2 m）照原尺寸也游得開', () => {
    const big = fishLenM(1e6);
    expect(big).toBeCloseTo(2.2, 5);
    const b = swimBox(big);
    expect(b.hx).toBeGreaterThan(big * 1.5); expect(b.hz).toBeGreaterThan(big * 0.6); expect(b.y1 - b.y0).toBeGreaterThan(big);
  });
  it('游動目標都在缸內（含魚身）', () => {
    let s = 1; const rng = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (const len of [0.22, 0.8, 2.2]) for (const hide of [false, true]) for (let i = 0; i < 200; i++) {
      const p = swimTarget(len, rng, hide);
      expect(Math.abs(p.x) + len / 2).toBeLessThanOrEqual(TANK.w / 2);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(TANK.d / 2);
      expect(p.y).toBeGreaterThan(TANK.sand); expect(p.y).toBeLessThan(TANK.h);
      if (hide) expect(p.z).toBeLessThan(0);
    }
  });
});

describe('水族箱連線（HTTP，任何地方都能開）', () => {
  const mk = (status: number, body: unknown, seen: { url?: string; init?: RequestInit }) =>
    (async (url: string, init?: RequestInit) => { seen.url = url; seen.init = init; return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch;
  it('GET 帶玩家 id', async () => {
    const seen: { url?: string } = {};
    const r = await aquaGet('abc-12345', mk(200, { ok: true, aqua: srv }, seen), 'http://x/s');
    expect(seen.url).toBe('http://x/s/aqua?id=abc-12345'); expect(r.ok).toBe(true); expect(r.aqua!.fish).toHaveLength(2);
  });
  it('舊伺服器 404＝old_server，不會壞', async () => {
    const r = await aquaGet('abc-12345', mk(404, {}, {}), 'http://x/s');
    expect(r).toMatchObject({ ok: false, err: 'old_server', aqua: null });
  });
  it('沒網路＝offline', async () => {
    const r = await aquaGet('abc-12345', (async () => { throw new Error('net'); }) as unknown as typeof fetch, 'http://x/s');
    expect(r.err).toBe('offline');
  });
  it('上架與下架送魚和售價', async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    await aquaList('abc-12345', 3, 1800, mk(200, { ok: true, aqua: srv }, seen), 'http://x/s');
    expect(seen.url).toBe('http://x/s/aqua/list');
    expect(JSON.parse(String(seen.init!.body))).toEqual({ id: 'abc-12345', fish: 3, price: 1800 });
    await aquaUnlist('abc-12345', 3, mk(200, { ok: true, aqua: srv }, seen), 'http://x/s');
    expect(seen.url).toBe('http://x/s/aqua/unlist');
  });
  it('成交價與售魚款讀得出來', async () => {
    const deals = await aquaDeals('gt', (async () => new Response(JSON.stringify({ ok: true, deals: [{ id: 4, sp: 'gt', name: '浪人鰺', kg: 40, gold: false, price: 8000, pricePerKg: 200, at: 1 }] }))) as unknown as typeof fetch, 'http://x/s');
    expect(deals.deals[0]).toMatchObject({ sp: 'gt', price: 8000, pricePerKg: 200 });
    const empty = await aquaDeals('mullet', (async () => new Response(JSON.stringify({ ok: true, deals: [] }))) as unknown as typeof fetch, 'http://x/s');
    expect(empty.deals).toEqual([]);
    const pay = await aquaPayouts('abc-12345', (async () => new Response(JSON.stringify({ ok: true, payouts: [{ id: 9, pay: 1800, at: 2 }] }))) as unknown as typeof fetch, 'http://x/s');
    expect(pay.payouts).toEqual([{ id: 9, pay: 1800, at: 2 }]);
  });
  it('售價要是範圍內的整數', () => {
    expect(normPrice(1800)).toBe(1800);
    expect(normPrice(0)).toBeNull();
    expect(normPrice(1.8)).toBe(1);
    expect(dealRowsHtml([])).toContain('尚無成交紀錄');
  });
  it('餵食／放生／擴充送對的欄位', async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    await aquaFeed('abc-12345', 'shrimp', mk(200, { ok: true, aqua: srv }, seen), 'http://x/s');
    expect(seen.url).toBe('http://x/s/aqua/feed'); expect(JSON.parse(String(seen.init!.body))).toEqual({ id: 'abc-12345', item: 'shrimp' });
    await aquaRelease('abc-12345', 3, mk(200, { ok: true, aqua: srv }, seen), 'http://x/s');
    expect(JSON.parse(String(seen.init!.body))).toEqual({ id: 'abc-12345', fish: 3 });
    const r = await aquaExpand('abc-12345', 1, mk(200, { ok: true, aqua: srv, cost: 8000, lv: 1 }, seen), 'http://x/s');
    expect(JSON.parse(String(seen.init!.body))).toEqual({ id: 'abc-12345', lv: 1 }); expect(r.cost).toBe(8000);
  });
  it('伺服器回錯誤碼照實傳回', async () => {
    const r = await aquaFeed('abc-12345', 'oyster', mk(200, { ok: false, err: 'fed_today', aqua: srv }, {}), 'http://x/s');
    expect(r).toMatchObject({ ok: false, err: 'fed_today' }); expect(r.aqua).not.toBeNull();
  });
  it('冷卻錯誤帶剩餘秒數', async () => {
    const r = await aquaFeed('abc-12345', 'oyster', mk(200, { ok: false, err: 'cooldown', wait: 12, aqua: { ...srv, wait: 12 } }, {}), 'http://x/s');
    expect(r).toMatchObject({ ok: false, err: 'cooldown', wait: 12 });
    expect(r.aqua!.wait).toBe(12);
  });
});

describe('釣具面板魚獲清單', () => {
  const base = { rod: 'float' as const, pick: { float: 'shrimp', lure: FISH.lures[0].k } as any, owns: () => true, countOf: () => 1, holdN: 1, holdVal: 300 };
  const hold = [{ sp: 'gt', name: '浪人鰺', tier: 3, kg: 40.5, val: 300, gold: true }];
  it('每尾有留下來養', () => {
    const h = fishGearBodyHtml({ ...base, hold });
    expect(h).toContain('data-keep="0"'); expect(h).toContain('留下來養（放棄約 $300）'); expect(h).toContain('金色 浪人鰺');
  });
  it('不能養只說原因、沒有按鈕', () => {
    const h = fishGearBodyHtml({ ...base, hold, keepWhy: '魚缸滿了，先放生或擴充' });
    expect(h).not.toContain('data-keep'); expect(h).toContain('魚缸滿了');
  });
  it('舊呼叫（沒給 hold）不變', () => { expect(fishGearBodyHtml(base)).not.toContain('fpHold'); });
});

describe('餵食說明', () => {
  it('額度數字跟釣魚共用的每天免費塊數一致', () => {
    expect(OYSTER_DAY).toBe(FISH.oysterPerDay);
  });
  it('冷卻秒數跟伺服器一致', () => {
    expect(FEED_COOL_S).toBe(30);
  });
  it('一直說明用什麼餵、有幾個，以及每天第一次恢復精神', () => {
    const h = feedHint({ oyster: 18, shrimp: 3, hasFish: true });
    expect(h.disabled).toBe(false);
    expect(h.btn).toContain('蚵仔肉');
    expect(h.note).toContain('餵整缸');
    expect(h.note).toContain('每天第一次餵會讓魚恢復精神');
    expect(h.note).toContain('再餵來看魚搶食');
    expect(h.note).toContain('蚵仔肉 18 塊');
    expect(h.note).toContain('蝦仔餌 3 個');
    expect(h.note).not.toContain('一天一次');
    expect(h.note).not.toContain('明天 0:00');
  });
  it('兩樣都沒有：鈕寫需要哪種餌，並說明哪裡取得', () => {
    const h = feedHint({ oyster: 0, shrimp: 0, hasFish: true });
    expect(h.disabled).toBe(true);
    expect(h.btn).toBe('需要蚵仔肉或蝦仔餌');
    expect(h.note).toContain('免費額度');
    expect(h.note).toContain('雜貨店');
    expect(h.note).not.toMatch(/剝蚵/);
  });
  it('今天餵過仍可再餵：鈕不會停在今天餵過了', () => {
    const h = feedHint({ oyster: 20, shrimp: 0, hasFish: true });
    expect(h.disabled).toBe(false);
    expect(h.btn).toContain('餵食');
    expect(h.btn).not.toBe('今天餵過了');
    expect(h.note).not.toContain('明天 0:00');
    expect(h.note).toContain('蚵仔肉 20 塊');
  });
  it('冷卻中：鈕寫再等幾秒並停用', () => {
    const h = feedHint({ oyster: 20, shrimp: 1, hasFish: true, waitS: 12 });
    expect(h.disabled).toBe(true);
    expect(h.btn).toBe('再等 12 秒');
    expect(h.note).toContain('蚵仔肉 20 塊');
  });
  it('還沒有魚也可以看到說明', () => {
    const h = feedHint({ oyster: 20, shrimp: 1, hasFish: false, waitS: 12 });
    expect(h.disabled).toBe(true);
    expect(h.btn).toBe('餵食');
    expect(h.note).toContain('還沒有魚');
  });
});

describe('水族箱鏡頭（全景與跟拍同一套球座標）', () => {
  const almost = (a: number, b: number) => expect(a).toBeCloseTo(b, 8);
  const eq = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => { almost(a.x, b.x); almost(a.y, b.y); almost(a.z, b.z); };

  it('全景與跟拍用同一套偏移公式，只差注視點和距離', () => {
    const yaw = 0.4, pitch = 0.3, dist = 8;
    const o = orbitOffset(yaw, pitch, dist);
    const mid = { x: 0, y: TANK.h / 2, z: 0 };
    const fish = { x: 1.2, y: 1.5, z: -0.8 };
    const full = orbitCam(mid, yaw, pitch, dist);
    const fol = orbitCam(fish, yaw, pitch, dist);
    almost(full.x - mid.x, o.x); almost(full.y - mid.y, o.y); almost(full.z - mid.z, o.z);
    almost(fol.x - fish.x, o.x); almost(fol.y - fish.y, o.y); almost(fol.z - fish.z, o.z);
  });

  it('跟拍時改 pitch 會改變鏡頭高度（可從魚下方看到上方）', () => {
    const fish = { x: 0, y: 2, z: 0 }, yaw = 0.2, dist = 4;
    const lo = orbitCam(fish, yaw, CAM.pitchMin, dist);
    const hi = orbitCam(fish, yaw, CAM.pitchMax, dist);
    expect(lo.y).toBeLessThan(fish.y);
    expect(hi.y).toBeGreaterThan(fish.y);
    expect(hi.y).toBeGreaterThan(lo.y);
    // 俯仰 0：鏡頭與魚同高（還沒碰到沙面時）
    almost(orbitCam(fish, yaw, 0, dist).y, fish.y);
  });

  it('俯仰範圍夠從下方看到上方，垂直靈敏度與水平相同', () => {
    expect(CAM.pitchMin).toBeLessThanOrEqual(-0.6);
    expect(CAM.pitchMax).toBeGreaterThanOrEqual(1.35);
    expect(CAM.sens).toBeCloseTo(0.008);
    expect(clampPitch(-10)).toBe(CAM.pitchMin);
    expect(clampPitch(10)).toBe(CAM.pitchMax);
    expect(clampPitch(0.2)).toBeCloseTo(0.2);
  });

  it('鏡頭 y 低於沙面時夾住，不會穿過缸底', () => {
    const floor = sandFloorY();
    expect(floor).toBeGreaterThan(TANK.sand);
    const mid = { x: 0, y: TANK.h / 2, z: 0 };
    const cam = orbitCam(mid, 0, CAM.pitchMin, CAM.full);
    expect(cam.y).toBe(floor);
    // 高處俯視不會被夾
    expect(orbitCam(mid, 0, 0.4, 6).y).toBeGreaterThan(floor);
  });

  it('跟拍預設距離是 followDist，縮放倍率有合理範圍', () => {
    const len = 1;
    expect(followCamDist(len, 1)).toBe(followDist(len));
    expect(followCamDist(len, 2)).toBeCloseTo(followDist(len) * 2);
    expect(followCamDist(len, 99)).toBeCloseTo(followDist(len) * CAM.followZoomMax);
    expect(followCamDist(len, 0)).toBeCloseTo(followDist(len) * CAM.followZoomMin);
    expect(clampFollowZoom(0)).toBe(CAM.followZoomMin);
    expect(clampDist(0)).toBe(CAM.min);
    expect(clampDist(99)).toBe(CAM.max);
  });

  it('切換跟拍／全景時同一組 yaw、pitch 方向不變（不跳角度）', () => {
    const yaw = 1.1, pitch = 0.25;
    const a = orbitOffset(yaw, pitch, 13.5);
    const b = orbitOffset(yaw, pitch, followCamDist(0.8, 1));
    const lenA = Math.hypot(a.x, a.y, a.z), lenB = Math.hypot(b.x, b.y, b.z);
    almost(a.x / lenA, b.x / lenB);
    almost(a.y / lenA, b.y / lenB);
    almost(a.z / lenA, b.z / lenB);
  });
});

describe('水族箱擴充價錢（伺服器 upCost 是剩餘價錢，不是依等級對位）', () => {
  const base = { cap: 8, caps: [8, 12, 16], fed: '', today: '', hungry: 0, fish: [] as Aqua['fish'] };
  it('第一段：lv 0、upCost[0] 是 8000，可擴到 12 尾', () => {
    const o = expandOffer({ ...base, lv: 0, cap: 8, upCost: [8000, 20000] }, 8000);
    expect(o).toMatchObject({ kind: 'ok', disabled: false, cost: 8000, toLv: 1, toCap: 12 });
    expect(o.btn).toContain('12 尾'); expect(o.btn).toContain('$8,000');
  });
  it('第二段（12 尾再擴到 16）：不能用 upCost[lv]，要用剩餘價錢的第一筆', () => {
    const a = { ...base, lv: 1, cap: 12, upCost: [20000] };
    expect(a.upCost[a.lv]).toBeUndefined(); // 舊寫法會讓按鈕失效、按了沒反應
    const o = expandOffer(a, 20000);
    expect(o).toMatchObject({ kind: 'ok', disabled: false, cost: 20000, toLv: 2, toCap: 16 });
    expect(o.btn).toBe('擴充到 16 尾（$20,000）');
    expect(expandConfirmText(o as { cost: number; toCap: number })).toBe('花 $20,000 把魚缸擴充到 16 尾？');
  });
  it('後台改價也照伺服器回的剩餘價錢（例如 16000）', () => {
    const o = expandOffer({ ...base, lv: 1, cap: 12, upCost: [16000] }, 16000);
    expect(o).toMatchObject({ kind: 'ok', cost: 16000, toLv: 2, toCap: 16 });
    expect(o.btn).toContain('$16,000');
  });
  it('錢不夠：鈕變灰，寫需要多少錢', () => {
    const o = expandOffer({ ...base, lv: 1, cap: 12, upCost: [20000] }, 19999);
    expect(o).toMatchObject({ kind: 'need', disabled: true, cost: 20000 });
    expect(o.btn).toBe('需要 $20,000');
  });
  it('已達 16 尾：寫已達上限', () => {
    const o = expandOffer({ ...base, lv: 2, cap: 16, upCost: [] }, 99999);
    expect(o).toMatchObject({ kind: 'max', disabled: true });
    expect(o.btn).toBe('已達上限');
    expect(expandOffer({ ...base, lv: 2, cap: 16, upCost: [20000] }, 99999).kind).toBe('max');
  });
});

describe('水族箱擴充到 32、48 尾', () => {
  const caps = [8, 12, 16, 32, 48];
  it('lv 2 錢夠：可以擴充到 32 尾', () => {
    const o = expandOffer({ lv: 2, cap: 16, caps, upCost: [50000, 120000] }, 50000);
    expect(o).toMatchObject({ kind: 'ok', cost: 50000, toLv: 3, toCap: 32 });
    expect(o.btn).toBe('擴充到 32 尾（$50,000）');
  });
  it('lv 3 錢夠：可以擴充到 48 尾', () => {
    const o = expandOffer({ lv: 3, cap: 32, caps, upCost: [120000] }, 120000);
    expect(o).toMatchObject({ kind: 'ok', cost: 120000, toLv: 4, toCap: 48 });
    expect(o.btn).toBe('擴充到 48 尾（$120,000）');
  });
  it('lv 4：已達上限', () => {
    const o = expandOffer({ lv: 4, cap: 48, caps, upCost: [] }, 9e9);
    expect(o).toMatchObject({ kind: 'max', disabled: true });
    expect(o.btn).toBe('已達上限');
  });
  it('伺服器沒回 caps：預設五級', () => {
    expect(normAqua({ lv: 0, cap: 8, fish: [] })!.caps).toEqual([8, 12, 16, 32, 48]);
  });
  it('舊伺服器回三級 caps：照舊只有三級，lv 2 就是已達上限', () => {
    const a = normAqua({ lv: 2, cap: 16, caps: [8, 12, 16], upCost: [], fish: [] })!;
    expect(a.caps).toEqual([8, 12, 16]);
    expect(expandOffer(a, 9e9).btn).toBe('已達上限');
  });
});

describe('3D 缸依等級變大', () => {
  it('lv 0～2、沒有等級、壞值：原本大小；lv 3 ×1.4；lv 4 以上 ×1.8', () => {
    for (const lv of [0, 1, 2, null, undefined, 'x', -1]) expect(tankScaleForLv(lv)).toBe(1);
    expect(tankScaleForLv(3)).toBe(1.4);
    expect(tankScaleForLv(4)).toBe(1.8);
    expect(tankScaleForLv(9)).toBe(1.8);
  });
  it('只有寬與深變大，高度、沙厚、底座不變', () => {
    expect(tankForLv(2)).toEqual(TANK);
    const t3 = tankForLv(3), t4 = tankForLv(4);
    expect(t3.w).toBeCloseTo(TANK.w * 1.4); expect(t3.d).toBeCloseTo(TANK.d * 1.4);
    expect(t4.w).toBeCloseTo(TANK.w * 1.8); expect(t4.d).toBeCloseTo(TANK.d * 1.8);
    for (const t of [t3, t4]) { expect(t.h).toBe(TANK.h); expect(t.sand).toBe(TANK.sand); expect(t.wall).toBe(TANK.wall); }
  });
  it('游動範圍跟著缸的大小', () => {
    const b0 = swimBox(0.5), b4 = swimBox(0.5, tankForLv(4));
    expect(b4.hx).toBeCloseTo(TANK.w * 1.8 / 2 - (TANK.w / 2 - b0.hx));
    expect(b4.hz).toBeCloseTo(TANK.d * 1.8 / 2 - (TANK.d / 2 - b0.hz));
    expect(b4.y1).toBe(b0.y1);
  });
  it('大缸的全景距離比較遠，整個缸裝得下', () => {
    for (const asp of [0.6, 1.2, 2.2]) {
      expect(fitFullDist(asp, 48, 0.94, tankForLv(3))).toBeGreaterThan(fitFullDist(asp));
      expect(fitFullDist(asp, 48, 0.94, tankForLv(4))).toBeGreaterThan(fitFullDist(asp, 48, 0.94, tankForLv(3)));
    }
  });
});

describe('水族箱習性（避壁、底棲、不出缸）', () => {
  it('石斑、比目、魟、章魚是底棲；鬼蝠魟、旗魚、普通泳魚不是', () => {
    expect(isBenthic('hata')).toBe(true);
    expect(isBenthic('hirame')).toBe(true);
    expect(isBenthic('ei')).toBe(true);
    expect(isBenthic('kue')).toBe(true);
    expect(isBenthic('tako')).toBe(true);
    expect(isBenthic('manta')).toBe(false);
    expect(isBenthic('kajiki')).toBe(false);
    expect(habitOf({ sp: 'hata', tier: 0, kg: 0.4, name: '', gold: false, val: 0, id: 1, at: 0 })).toBe('benthic');
    expect(habitOf({ sp: 'jinbei', tier: 3, kg: 400, name: '', gold: false, val: 0, id: 1, at: 0 })).toBe('giant');
    expect(habitOf({ sp: 'aji', tier: 0, kg: 0.3, name: '', gold: false, val: 0, id: 1, at: 0 })).toBe('school');
    expect(habitOf({ sp: 'gt', tier: 2, kg: 20, name: '', gold: false, val: 0, id: 1, at: 0 })).toBe('cruise');
  });
  it('底棲高度貼在沙地附近，不會浮到水面', () => {
    const y = habitYRange('benthic', 0.6);
    expect(y.y0).toBeGreaterThan(TANK.sand);
    expect(y.y1).toBeLessThan(TANK.sand + 0.5);
    expect(y.y1).toBeLessThan(WATER_TOP - 1);
    const mid = habitYRange('cruise', 0.6);
    expect(mid.y1).toBeGreaterThan(y.y1);
  });
  it('clampInTank 不會讓魚穿出缸外（含身長邊距）', () => {
    const p = clampInTank({ x: 99, y: 99, z: -99 }, 1.2, 'cruise');
    expect(Math.abs(p.x)).toBeLessThan(TANK.w / 2);
    expect(Math.abs(p.z)).toBeLessThan(TANK.d / 2);
    expect(p.y).toBeLessThanOrEqual(WATER_TOP);
    expect(p.y).toBeGreaterThan(TANK.sand);
    const b = clampInTank({ x: 0, y: 4, z: 0 }, 0.5, 'benthic');
    expect(b.y).toBeLessThan(TANK.sand + 0.5);
  });
  it('大魚被岩石推開，小魚可以從縫鑽', () => {
    const rock = TANK_ROCKS[0];
    const big = pushOutRocks({ x: rock.x, y: 1, z: rock.z }, 1.2);
    expect(Math.hypot(big.x - rock.x, big.z - rock.z)).toBeGreaterThan(rock.r);
    const small = pushOutRocks({ x: rock.x, y: 1, z: rock.z }, 0.3);
    expect(small.x).toBe(rock.x);
  });
  it('朝玻璃游會把朝牆的速度削掉', () => {
    const v = steerOffGlass({ x: 5.4, y: 2, z: 0 }, { x: 2, y: 0, z: 0 }, 0.8, 'cruise');
    expect(v.x).toBeLessThan(2);
    expect(v.x).toBeGreaterThanOrEqual(0);
  });
  it('魚影離沙越近越清楚', () => {
    const near = sandShadow(TANK.sand + 0.1, 1);
    const far = sandShadow(TANK.sand + 2.5, 1);
    expect(near.opacity).toBeGreaterThan(far.opacity);
    expect(near.scale).toBeGreaterThan(0.3);
  });
  it('餵料從水面沉到沙上就停；靠近會吃掉', () => {
    let f = { x: 0, y: WATER_TOP, z: 0, vy: -0.8, eaten: false };
    for (let i = 0; i < 40; i++) f = stepFood(f, 0.2);
    expect(f.y).toBeCloseTo(TANK.sand + 0.04, 5);
    expect(f.vy).toBe(0);
    expect(foodTarget({ x: 0, y: 2, z: 0 }, [f], 3)).toMatchObject({ x: 0, z: 0 });
    expect(foodEaten({ x: 0, y: f.y, z: 0 }, f, 0.3)).toBe(true);
  });
});

describe('水族箱畫面：魚缸＋狀態＋分區名冊（防止名冊被擠成 0）', () => {
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  const ui = readFileSync(new URL('./aquaUi.ts', import.meta.url), 'utf8');
  const aquaCss = css.slice(css.indexOf('我的水族箱（aquarium/aquaUi.ts）'), css.indexOf('釣獲提示：留下來養'));
  const rule = (sel: string) => {
    const k = aquaCss.indexOf(sel + '{'); expect(k, sel).toBeGreaterThan(-1);
    return aquaCss.slice(k + sel.length + 1, aquaCss.indexOf('}', k));
  };
  const px = (decl: string, prop: string) => { const m = new RegExp(`(?:^|;)${prop}:(\\d+)px`).exec(decl); return m ? Number(m[1]) : 0; };
  it('回歸 1cd97a2：名冊所在欄有最小高度，魚缸可以縮，所以矮螢幕（664px 高）名冊不會只剩 13px', () => {
    const side = rule('#aquaPanel .aqSide');
    expect(px(side, 'min-height')).toBeGreaterThanOrEqual(180);
    const stage = rule('#aquaPanel .aqStage');
    // 直向手機缸改扁（約寬的 46%、最多 32dvh），仍然可以縮，矮螢幕名冊不會被擠掉
    expect(stage).toMatch(/flex:0 1 auto/);
    expect(stage).toMatch(/height:min\(46vw,32dvh,280px\)/);
    expect(px(stage, 'min-height')).toBeGreaterThanOrEqual(140);
  });
  it('面板高度固定（不是只有 max-height），flex 分配才有依據', () => {
    expect(rule('#aquaPanel.panel.sheet.show')).toMatch(/(^|;)height:calc\(100dvh/);
    expect(rule('#aquaPanel.panel.sheet.show')).toMatch(/overflow:hidden!important/);
    expect(rule('#aquaPanel.panel.sheet.show>.pb.aqBody')).toMatch(/overflow:hidden!important/);
  });
  it('只有 .aqRoster 一層會捲，並有慣性、contain、pan-y', () => {
    const ro = rule('#aquaPanel .aqRoster');
    expect(ro).toMatch(/flex:1 1 0/); expect(ro).toMatch(/min-height:0/);
    expect(ro).toMatch(/overflow-y:auto/); expect(ro).toMatch(/-webkit-overflow-scrolling:touch/);
    expect(ro).toMatch(/overscroll-behavior:contain/); expect(ro).toMatch(/touch-action:pan-y/);
    expect(aquaCss.match(/overflow-y:auto|overflow:auto|overflow-y:scroll/g)).toHaveLength(1);
  });
  it('分區標題 sticky 且不透明（壓過全域 .panel h3 的 background:none!important）', () => {
    const h = rule('#aquaPanel .aqSecH');
    expect(h).toMatch(/position:sticky/); expect(h).toMatch(/background:var\(--paint\)!important/);
  });
  it('寬螢幕／橫向左缸右名冊', () => {
    expect(aquaCss).toMatch(/@media \(min-width:700px\) and \(orientation:landscape\),\(min-width:900px\)\{/);
    expect(aquaCss).toMatch(/#aquaPanel\.panel\.sheet\.show>\.pb\.aqBody\{flex-direction:row/);
  });
  it('重畫前記住名冊捲動位置、畫完還原', () => {
    expect(ui).toMatch(/const top = roster\.scrollTop/);
    expect(ui).toMatch(/roster\.scrollTop = top/);
  });
  it('空缸、連線失敗都在名冊區寫說明', () => {
    expect(ui).toMatch(/魚缸裡還沒有魚。出海釣到時，選「留下來養」就會出現在這裡。/);
    expect(ui).toMatch(/aqEmpty\$\{note \? ' err' : ''\}/);
  });
  it('分區卡片；選中的魚在清單上方顯示資料，放生要再確認', () => {
    expect(ui).toMatch(/aquaGroups\(a\.fish\)/);
    expect(ui).toMatch(/class="aqSecH"/);
    expect(ui).toMatch(/class="aqCard/);
    expect(ui).toMatch(/class="aqRel"/);
    expect(ui).toMatch(/class="aqRelYes"/);
    expect(ui).toMatch(/class="aqRelNo"/);
    expect(ui).toMatch(/class="aqSaleRow"/);
    expect(ui.indexOf('class="aqFocus"')).toBeGreaterThan(ui.indexOf('class="aqStage"'));
    expect(ui).toMatch(/點魚或清單會跟拍，選一尾可以自己開價。/);
    expect(rule('#aquaPanel .aqFocus')).not.toMatch(/position:absolute/);
  });
  it('成交價畫面不放進會捲的名冊，手機上才蓋得住水族箱', () => {
    const roster = ui.slice(ui.indexOf('class="aqRoster"'), ui.indexOf('class="aqTip"'));
    expect(roster).not.toContain('aqDeals');
    expect(ui.indexOf('class="aqDeals"')).toBeGreaterThan(ui.indexOf('class="aqTip"'));
  });
  it('餵食、擴充的按鈕與說明還在', () => {
    for (const c of ['aqFeed', 'aqExpand', 'aqFeedHint', 'aqExpAsk']) expect(ui).toContain(`class="${c}"`);
  });
  it('不加 backdrop-filter、不加持續動畫', () => {
    expect(aquaCss).not.toMatch(/backdrop-filter|animation:/);
  });
});
