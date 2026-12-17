import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HubConnectionState } from '@microsoft/signalr';
import { normNext, fmtHm, fmtWhen, nextStripText, nextInfoText, nextPendingText, normNextInfo, startCardLiveParts, startCardNextText, startCardRefreshAt, startCardRefreshTimes, startCardSlotsText, surgeEndMsg, normSurge, NEXT_STRIP_MS, NEXT_PENDING_MS, SURGE_WARN_MS, surgeClockOffset, applySurgeClock, setSurgeClockOffset, surgeClockNow, type SurgeState } from './fishSurge';
import { fetchSurgeNoteText } from './surgeNote';
import { makeBoatNet } from './boatNet';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const EMOJI = /\p{Extended_Pictographic}/u;
/** 本地時間（測試不依賴時區） */
const L = (h: number, m = 0, d = 6) => new Date(2026, 11, d, h, m).getTime();
const MIN = 60_000;

describe('下一波魚群：伺服器資料', () => {
  it('nextAt／nextKind 正規化：沒帶＝undefined（舊伺服器不動）、0＝未知、種類不認得＝0', () => {
    expect(normNext(undefined, undefined)).toBeUndefined();
    expect(normNext(null, 2)).toBeUndefined();
    expect(normNext(0, -1)).toBeNull();
    expect(normNext(1_000, 2)).toEqual({ at: 1_000, kind: 2 });
    expect(normNext(1_000, -1)).toEqual({ at: 1_000, kind: 0 });
    expect(normNext(1_000, 9)).toEqual({ at: 1_000, kind: 0 });
    expect(normNext('2000', '3')).toEqual({ at: 2_000, kind: 3 });
  });
});

describe('下一波魚群：時間文字（裝置本地 HH:mm）', () => {
  it('fmtHm／fmtWhen：同天只寫時間、隔天加「明天」、更遠寫月／日', () => {
    expect(fmtHm(L(8, 5))).toBe('08:05');
    expect(fmtWhen(L(20, 40), L(19, 0))).toBe('20:40');
    expect(fmtWhen(L(1, 5, 7), L(23, 50))).toBe('明天 01:05');
    expect(fmtWhen(L(20, 0, 9), L(12, 0))).toBe('12/9 20:00');
  });
  it('頂端細條：15 分鐘內才顯示；種類知道就寫種類', () => {
    const now = L(20, 25);
    expect(nextStripText({ at: L(20, 40), kind: 0 }, now)).toBe('下一波魚群 20:40');
    expect(nextStripText({ at: L(22, 0), kind: 3 }, L(21, 50))).toBe('下一波 22:00 巨物出沒');
    expect(nextStripText({ at: L(20, 0), kind: 2 }, L(19, 50))).toBe('下一波 20:00 大魚覓食');
    // 剛好 15 分鐘還顯示；超過不顯示；表定已到但還沒確認開始＝「魚群快到了」；過太久才空白
    expect(nextStripText({ at: now + NEXT_STRIP_MS, kind: 0 }, now)).not.toBe('');
    expect(nextStripText({ at: now + NEXT_STRIP_MS + 1, kind: 0 }, now)).toBe('');
    expect(nextStripText({ at: now, kind: 0 }, now)).toBe('魚群快到了');
    expect(nextStripText({ at: now - 5, kind: 2 }, now)).toBe('魚群快到了');
    expect(nextStripText({ at: now - NEXT_PENDING_MS, kind: 2 }, now)).toBe('魚群快到了');
    expect(nextStripText({ at: now - NEXT_PENDING_MS - 1, kind: 2 }, now)).toBe('');
    expect(nextStripText(null, now)).toBe('');
  });
  it('圖鑑頂端一行：不限 15 分鐘；種類知道才加括號；剛過表定＝魚群快到了；過太久／不知道＝空', () => {
    const now = L(12, 0);
    expect(nextInfoText({ at: L(20, 40), kind: 0 }, now)).toBe('下一波魚群約 20:40');
    expect(nextInfoText({ at: L(22, 0), kind: 3 }, now)).toBe('下一波魚群約 22:00（巨物出沒）');
    expect(nextInfoText({ at: L(1, 0, 7), kind: 0 }, now)).toBe('下一波魚群約 明天 01:00');
    expect(nextInfoText({ at: now - 1, kind: 2 }, now)).toBe('魚群快到了');
    expect(nextInfoText({ at: now - NEXT_PENDING_MS - 1, kind: 2 }, now)).toBe('');
    expect(nextInfoText(null, now)).toBe('');
  });
  it('文字沒有表情符號，頂端細條在 360px 寬放得下（最長一句約 14 字）', () => {
    const longest = nextStripText({ at: L(22, 0), kind: 3 }, L(21, 50));
    expect(EMOJI.test(longest)).toBe(false);
    expect(longest.length).toBeLessThanOrEqual(14);
    expect(EMOJI.test(nextInfoText({ at: L(22, 0), kind: 3 }, L(12, 0)))).toBe(false);
  });
});

describe('開始畫面釣魚卡副標：HTTP /s/plaza/fish-surge/next', () => {
  const body = (o: Record<string, unknown> = {}) => ({
    now: 1, nextAt: L(20, 40), nextKind: -1, tz: 'Asia/Taipei',
    goldenSlots: [{ time: '22:00', kind: 3, at: L(22, 0) }, { time: '20:00', kind: 2, at: L(20, 0) }], ...o,
  });
  const empty = { next: '', slots: '' };
  it('種類知道就寫「下一波 22:00 巨物出沒」，不知道寫「下一波魚群 20:40」；時段另成第二行、依時間排序', () => {
    const info = normNextInfo(body());
    expect(startCardNextText(info, L(19, 0))).toBe('下一波魚群 20:40');
    expect(startCardSlotsText(info)).toBe('每天 20:00 大魚覓食・22:00 巨物出沒');
    expect(startCardNextText(normNextInfo(body({ nextAt: L(22, 0), nextKind: 3 })), L(19, 0))).toBe('下一波 22:00 巨物出沒');
    expect(startCardNextText(normNextInfo(body({ nextAt: L(20, 0), nextKind: 2 })), L(19, 0))).toBe('下一波 20:00 大魚覓食');
  });
  it('沒有時段只留下一波；沒有下一波／已過＝第一行空（畫面改回直達廣場碼頭），第二行仍留時段；時段沒有種類寫「魚群」', () => {
    expect(startCardNextText(normNextInfo(body({ goldenSlots: [] })), L(19, 0))).toBe('下一波魚群 20:40');
    expect(startCardSlotsText(normNextInfo(body({ goldenSlots: [] })))).toBe('');
    expect(startCardNextText(normNextInfo(body({ nextAt: 0 })), L(19, 0))).toBe('');
    expect(startCardSlotsText(normNextInfo(body({ nextAt: 0 })))).toBe('每天 20:00 大魚覓食・22:00 巨物出沒');
    expect(startCardNextText(normNextInfo(body({ goldenSlots: [{ time: '21:30', kind: -1, at: L(21, 30) }] })), L(19, 0))).toBe('下一波魚群 20:40');
    expect(startCardSlotsText(normNextInfo(body({ goldenSlots: [{ time: '21:30', kind: -1, at: L(21, 30) }] })))).toBe('每天 21:30 魚群');
    expect(startCardNextText(normNextInfo(body({ nextAt: L(18, 0) })), L(19, 0))).toBe('');
    expect(startCardSlotsText(normNextInfo(body({ nextAt: L(18, 0) })))).toBe('每天 20:00 大魚覓食・22:00 巨物出沒');
  });
  it('隔天／更遠用 fmtWhen；只有 time 沒有 at 也能用；壞格式不顯示', () => {
    expect(startCardNextText(normNextInfo(body({ nextAt: L(1, 5, 7), nextKind: 3 })), L(23, 50))).toBe('下一波 明天 01:05 巨物出沒');
    expect(startCardNextText(normNextInfo(body({ nextAt: L(20, 0, 9), nextKind: 0 })), L(12, 0))).toBe('下一波魚群 12/9 20:00');
    expect(startCardSlotsText(normNextInfo(body({ nextAt: 0, goldenSlots: [{ time: '20:00', kind: 2 }, { time: 'abc', kind: 1 }] })))).toBe('每天 20:00 大魚覓食');
    expect(normNextInfo(null)).toBeNull();
    expect(normNextInfo({ foo: 1 })).toBeNull();
    expect(startCardNextText(null, 0)).toBe('');
    expect(startCardSlotsText(null)).toBe('');
  });
  it('舊伺服器（404）、連不上、回傳不是 JSON：兩行都空，不丟錯', async () => {
    const json = (o: unknown, ok = true) => (async () => ({ ok, json: async () => o })) as unknown as typeof fetch;
    expect(await fetchSurgeNoteText('x', json(body()), L(19, 0))).toEqual({
      next: '下一波魚群 20:40', slots: '每天 20:00 大魚覓食・22:00 巨物出沒',
      refreshAt: L(20, 39), refreshTimes: [L(20, 39), L(20, 40)],
    });
    expect(await fetchSurgeNoteText('x', json(body({ nextAt: L(22, 0), nextKind: 3 })), L(19, 0))).toEqual({
      next: '下一波 22:00 巨物出沒', slots: '每天 20:00 大魚覓食・22:00 巨物出沒',
      refreshAt: L(21, 59), refreshTimes: [L(21, 59), L(22, 0)],
    });
    expect(await fetchSurgeNoteText('x', json({}, false))).toEqual(empty);
    expect(await fetchSurgeNoteText('x', (async () => { throw new TypeError('fail'); }) as unknown as typeof fetch)).toEqual(empty);
    expect(await fetchSurgeNoteText('x', (async () => ({ ok: true, json: async () => { throw new Error('bad'); } })) as unknown as typeof fetch)).toEqual(empty);
    let url = '';
    await fetchSurgeNoteText('https://h/s', (async (u: string) => { url = u; return { ok: false }; }) as unknown as typeof fetch);
    expect(url).toBe('https://h/s/plaza/fish-surge/next');
  });
  it('副標文字沒有表情符號', () => {
    expect(EMOJI.test(startCardNextText(normNextInfo(body({ nextAt: L(22, 0), nextKind: 3 })), L(19, 0)))).toBe(false);
    expect(EMOJI.test(startCardSlotsText(normNextInfo(body())))).toBe(false);
    const live = startCardNextText(normNextInfo(body({ active: true, kind: 2, startAt: L(19, 59), endAt: L(20, 12) })), L(20, 0));
    expect(live).toBe('魚群來了！大魚覓食・剩12分');
    expect(EMOJI.test(live)).toBe(false);
    expect(EMOJI.test('魚群快來了・巨物出沒')).toBe(false);
  });
});

describe('開始畫面釣魚卡副標：魚群正在發生', () => {
  const body = (o: Record<string, unknown> = {}) => ({
    now: 1, nextAt: L(22, 0), nextKind: 3, tz: 'Asia/Taipei',
    goldenSlots: [{ time: '22:00', kind: 3, at: L(22, 0) }, { time: '20:00', kind: 2, at: L(20, 0) }], ...o,
  });
  const text = (o: Record<string, unknown>, now: number) => startCardNextText(normNextInfo(body(o)), now);

  it('進行中：「魚群來了！大魚覓食・剩12分」；不到 1 分鐘改「快結束」；三種魚群同一句式', () => {
    const now = L(20, 0);
    expect(text({ active: true, kind: 2, startAt: L(19, 59), endAt: L(20, 12) }, now)).toBe('魚群來了！大魚覓食・剩12分');
    expect(text({ active: true, kind: 1, startAt: L(19, 59), endAt: now + 5 * MIN }, now)).toBe('魚群來了！小魚群・剩5分');
    expect(text({ active: true, kind: 3, startAt: L(19, 59), endAt: now + 8 * MIN }, now)).toBe('魚群來了！巨物出沒・剩8分');
    expect(text({ active: true, kind: 2, startAt: now - 1000, endAt: now + 11 * MIN + 59_000 }, now)).toBe('魚群來了！大魚覓食・剩11分');
    expect(text({ active: true, kind: 2, startAt: now - 1000, endAt: now + 59_999 }, now)).toBe('魚群來了！大魚覓食・快結束');
    expect(text({ active: true, kind: 3, startAt: now - 1000, endAt: now + 1 }, now)).toBe('魚群來了！巨物出沒・快結束');
  });

  it('預告中：「魚群快來了・大魚覓食」，不寫剩幾分', () => {
    const now = L(19, 59);
    expect(text({ active: true, kind: 2, startAt: L(20, 0), endAt: L(20, 8) }, now)).toBe('魚群快來了・大魚覓食');
    expect(text({ active: true, kind: 1, startAt: L(20, 0), endAt: L(20, 8) }, now)).toBe('魚群快來了・小魚群');
    expect(text({ active: true, kind: 3, startAt: L(20, 0), endAt: L(20, 8) }, now)).toBe('魚群快來了・巨物出沒');
  });

  it('結束、庫存釣完、active 為假：改回下一波文字', () => {
    const now = L(20, 10);
    expect(text({ active: true, kind: 2, startAt: L(20, 0), endAt: L(20, 8) }, now)).toBe('下一波 22:00 巨物出沒');
    expect(text({ active: true, kind: 2, startAt: L(20, 0), endAt: L(20, 20), left: 0 }, now)).toBe('下一波 22:00 巨物出沒');
    expect(text({ active: false, kind: 2, startAt: L(20, 0), endAt: L(20, 20) }, now)).toBe('下一波 22:00 巨物出沒');
  });

  it('舊伺服器沒有 active 欄位：仍顯示下一波，不把進行中的字寫上去', () => {
    expect(startCardNextText(normNextInfo(body()), L(19, 0))).toBe('下一波 22:00 巨物出沒');
    expect(startCardLiveParts(normNextInfo(body()), L(19, 0))).toBeNull();
    expect(startCardLiveParts(normNextInfo(body({ active: true, kind: 2, startAt: L(20, 0), endAt: L(20, 8) })), L(19, 0))).toEqual({ head: '魚群快來了・大魚覓食', remain: '' });
  });

  it('窄螢幕可拿掉 remain：進行中拆成 head＋「・剩12分／・快結束」，預告沒有 remain', () => {
    const now = L(20, 0);
    expect(startCardLiveParts(normNextInfo(body({ active: true, kind: 2, startAt: L(19, 59), endAt: L(20, 12) })), now)).toEqual({ head: '魚群來了！大魚覓食', remain: '・剩12分' });
    expect(startCardLiveParts(normNextInfo(body({ active: true, kind: 3, startAt: now - 1000, endAt: now + 30_000 })), now)).toEqual({ head: '魚群來了！巨物出沒', remain: '・快結束' });
    expect(startCardLiveParts(normNextInfo(body({ active: true, kind: 1, startAt: L(20, 1), endAt: L(20, 9) })), now)).toEqual({ head: '魚群快來了・小魚群', remain: '' });
    // 最長的完整一句在 10px 字級下遠小於 360px，單行放得下
    expect('魚群來了！巨物出沒・剩12分'.length).toBeLessThanOrEqual(16);
  });

  it('到開始、剩不到 1 分鐘、結束時會排出重抓時間；還沒開始則排預告與開始', () => {
    const now = L(19, 59);
    expect(startCardRefreshAt(normNextInfo(body({ active: true, kind: 2, startAt: L(20, 0), endAt: L(20, 8) })), now)).toBe(L(20, 0));
    expect(startCardRefreshAt(normNextInfo(body({ active: true, kind: 2, startAt: L(19, 59), endAt: L(20, 12) })), L(20, 0))).toBe(L(20, 11));
    expect(startCardRefreshAt(normNextInfo(body({ active: true, kind: 2, startAt: L(19, 59), endAt: L(20, 8) })), L(20, 7, 6) + 30_000)).toBe(L(20, 8));
    // 尚未 active：下一波 22:00 → 預告 21:59、開始 22:00
    expect(startCardRefreshAt(normNextInfo(body()), L(19, 0))).toBe(L(21, 59));
    expect(startCardRefreshTimes(normNextInfo(body()), L(19, 0))).toEqual([L(21, 59), L(22, 0)]);
    expect(SURGE_WARN_MS).toBe(60_000);
    expect(startCardRefreshAt(normNextInfo(body({ nextAt: 0 })), L(19, 0))).toBe(0);
  });

  it('HTTP 回傳進行中時，fetch 組成進行中的字；舊伺服器／沒有欄位仍是下一波', async () => {
    const json = (o: unknown, ok = true) => (async () => ({ ok, json: async () => o })) as unknown as typeof fetch;
    expect(await fetchSurgeNoteText('x', json(body({ active: true, kind: 2, startAt: L(19, 59), endAt: L(20, 12) })), L(20, 0))).toEqual({
      next: '魚群來了！大魚覓食・剩12分',
      slots: '每天 20:00 大魚覓食・22:00 巨物出沒',
      head: '魚群來了！大魚覓食',
      remain: '・剩12分',
      refreshAt: L(20, 11),
      refreshTimes: [L(20, 11), L(20, 12), L(21, 59), L(22, 0)],
    });
    expect(await fetchSurgeNoteText('x', json(body()), L(19, 0))).toEqual({
      next: '下一波 22:00 巨物出沒',
      slots: '每天 20:00 大魚覓食・22:00 巨物出沒',
      refreshAt: L(21, 59),
      refreshTimes: [L(21, 59), L(22, 0)],
    });
  });
});


describe('表定時間到了：準時重抓、時鐘偏快仍顯示魚群快到了', () => {
  const body = (o: Record<string, unknown> = {}) => ({
    now: 1, nextAt: L(20, 0), nextKind: 2, tz: 'Asia/Taipei',
    goldenSlots: [{ time: '20:00', kind: 2, at: L(20, 0) }], ...o,
  });
  it('還沒開始：重抓時間是預告（nextAt−60s）與開始（nextAt）', () => {
    expect(startCardRefreshTimes(normNextInfo(body()), L(19, 0))).toEqual([L(19, 59), L(20, 0)]);
    expect(startCardRefreshAt(normNextInfo(body()), L(19, 59) - 1)).toBe(L(19, 59));
    expect(startCardRefreshTimes(normNextInfo(body()), L(19, 59))).toEqual([L(20, 0)]);
  });
  it('表定開始已過、伺服器還沒把 active 打開：副標與細條寫「魚群快到了」，不要空白', () => {
    const now = L(20, 0);
    expect(startCardNextText(normNextInfo(body({ active: false })), now)).toBe('魚群快到了');
    expect(startCardNextText(normNextInfo(body({ active: false })), now + 30_000)).toBe('魚群快到了');
    expect(startCardNextText(normNextInfo(body({ active: false })), now + NEXT_PENDING_MS + 1)).toBe('');
    expect(nextPendingText(now, now)).toBe('魚群快到了');
    expect(nextStripText({ at: now, kind: 2 }, now)).toBe('魚群快到了');
  });
  it('本機時鐘偏快：用伺服器 now 當偏移，表定還沒到就仍顯示下一波', () => {
    const server = L(19, 59, 6) + 30_000; // 19:59:30
    const client = L(20, 0, 6) + 5_000; // 客戶端快 35 秒，已經過 20:00
    const off = surgeClockOffset(server, client);
    expect(off).toBe(server - client);
    expect(off).toBeLessThan(0);
    const clock = client + off;
    expect(clock).toBe(server);
    const info = normNextInfo(body({ now: server, nextAt: L(20, 0), nextKind: 2 }));
    expect(info?.serverTime).toBe(server);
    expect(startCardNextText(info, clock)).toBe('下一波 20:00 大魚覓食');
    expect(nextStripText({ at: L(20, 0), kind: 2 }, clock)).toBe('下一波 20:00 大魚覓食');
    // 連伺服器時間也過了：改寫魚群快到了
    expect(nextStripText({ at: L(20, 0), kind: 2 }, L(20, 0) + 1)).toBe('魚群快到了');
  });
  it('公開 API 的 now 太小或差太遠不當偏移；測試夾具 now:1 不影響', () => {
    expect(surgeClockOffset(1, L(19, 0))).toBe(0);
    expect(surgeClockOffset('x', L(19, 0))).toBe(0);
    expect(normNextInfo(body({ now: 1 }))?.serverTime).toBeUndefined();
    const st = L(19, 0);
    expect(normNextInfo(body({ now: st }))?.serverTime).toBe(st);
  });
  it('applySurgeClock 只在合理的 unix 時間才記住偏移', () => {
    setSurgeClockOffset(0);
    expect(applySurgeClock(1, L(19, 0))).toBe(0);
    const st = L(19, 0) + 2_000;
    expect(applySurgeClock(st, L(19, 0))).toBe(2_000);
    expect(surgeClockNow(L(19, 0))).toBe(st);
    setSurgeClockOffset(0);
    expect(surgeClockNow(L(19, 0))).toBe(L(19, 0));
  });
});

describe('下一波：經過 SignalR', () => {
  function fake(answers: Record<string, unknown | Error>) {
    const handlers: Record<string, (x: any) => void> = {};
    const client: any = {
      afterJoin: [] as (() => void)[],
      bindExtra(f: (c: any) => void) { f({ on: (n: string, h: (x: any) => void) => { handlers[n] = h; } }); },
      conn: {
        state: HubConnectionState.Connected,
        async invoke(m: string) { const a = answers[m]; if (a instanceof Error) throw a; return a ?? { ok: false, err: 'nope' }; },
      },
    };
    return { client, handlers };
  }
  const snap = { ok: true, state: { boats: [], swimmers: [], t: 1, v: 1 } };
  const wire = { id: 7, kind: 3, phase: 'on', x: -50, z: 0, r: 12, left: 18, max: 40, mul: 1, startIn: -60_000, endIn: 300_000, place: '碼頭棧橋外', near: true };
  it('FishSurgeState 帶 nextAt／nextKind；SurgeNext 廣播；事件順便帶；舊伺服器沒帶＝undefined', async () => {
    const { client, handlers } = fake({ BoatState: snap, FishSurgeState: { ok: true, surge: null, allowed: false, nextAt: 5_000, nextKind: 2 } });
    const st: unknown[] = []; const nx: unknown[] = []; const evs: any[] = [];
    const net = makeBoatNet(client, { state: () => {}, surgeState: (s: unknown, a: boolean, n: unknown) => st.push([s, a, n]), surgeNext: (n: unknown) => nx.push(n), surge: (e: unknown) => evs.push(e) } as any);
    await net.fetchState(1, 0); await new Promise(r => setTimeout(r, 0));
    expect(st).toEqual([[null, false, { at: 5_000, kind: 2 }]]);
    handlers.SurgeNext({ nextAt: 9_000, nextKind: -1 });
    handlers.SurgeNext({ nextAt: 0, nextKind: -1 });
    handlers.SurgeNext({}); // 舊格式：不通知
    expect(nx).toEqual([{ at: 9_000, kind: 0 }, null]);
    handlers.SurgeEnd({ surge: wire, reason: 'time', nextAt: 8_000, nextKind: 3 });
    handlers.SurgeStart({ surge: wire }); // 舊伺服器：沒有 nextAt
    expect(evs[0].next).toEqual({ at: 8_000, kind: 3 });
    expect(evs[1].next).toBeUndefined();
  });
  it('舊伺服器的 FishSurgeState（沒有 nextAt）：next＝undefined', async () => {
    const { client } = fake({ BoatState: snap, FishSurgeState: { ok: true, surge: null, allowed: false } });
    const st: unknown[][] = [];
    const net = makeBoatNet(client, { state: () => {}, surgeState: (...a: unknown[]) => st.push(a) } as any);
    await net.fetchState(1, 0); await new Promise(r => setTimeout(r, 0));
    expect(st[0][2]).toBeUndefined();
  });
});

describe('黃金時段把手動場切掉', () => {
  it('reason golden 有提示文字', () => {
    const s = normSurge({ id: 1, kind: 1, phase: 'on', x: 1, z: 1, r: 10, left: 5, max: 40, mul: 3, startIn: -1, endIn: 1000, place: '外海', near: false }, 0) as SurgeState;
    expect(surgeEndMsg(s, 'golden')).toContain('固定時段');
    expect(EMOJI.test(surgeEndMsg(s, 'golden'))).toBe(false);
  });
});

describe('魚群湧現分頁只給 #5636，下一波資訊不佔固定畫面', () => {
  it('煙火面板：魚群湧現分頁依伺服器 allowed 顯示，叫出／結束前再檢查；煙火白名單不動', () => {
    const fw = read('../fireworks/plazaFireworks.ts');
    expect(fw).toContain("import { surgeAllowed, surgeNowAll } from '../boats/surgeView'");
    expect(fw).toMatch(/if \(!allowed \|\| !surgeAllowed\(\) \|\| surgeBusy\) return/);
    expect(fw).toMatch(/b\.hidden = !surgeOk/);
    expect(fw).toContain("(pick.tab === 'surge' || pick.tab === 'sky')) pick.tab = 'single'");
    const bn = read('./boatNet.ts');
    expect(bn).toContain('ev.surgeState?.(normSurge(r.surge) ?? all?.[0] ?? null, !!r.allowed');
  });
  it('頂端細條用同一個 #surgeHud；開始畫面改放釣魚卡副標，沒有獨立灰框、動畫、毛玻璃', () => {
    const css = read('../../style.css');
    expect(css).not.toContain('#surgeNote');
    for (const l of css.split('\n').filter(x => x.includes('#oFishSub') || x.includes('.fsNext') || x.includes('.fsSlots') || x.includes('.fsNw') || x.includes('#surgeHud.nx'))) {
      expect(l).not.toContain('backdrop-filter'); expect(l).not.toMatch(/animation|transition/);
    }
    const html = read('../../../index.html');
    expect(html).not.toContain('surgeNote');
    expect(html).toContain('id="oFishSub"');
    expect(html).toContain('直達廣場碼頭');
    const note = read('./surgeNote.ts');
    expect(note).toContain("const SUB_ID = 'oFishSub'");
    expect(note).toContain('直達廣場碼頭');
    expect(note).toContain('startCardNextText');
    expect(note).toContain('startCardSlotsText');
    expect(note).toContain('const REFRESH_MS = 20_000');
    expect(note).toContain('startCardRefreshTimes');
    expect(note).toContain('surgeNoteRefreshTimes');
    const main = read('../../main.ts');
    expect(main).toContain('armMenuSurgeWake');
    expect(main).toContain('surgeNoteRefreshTimes()');
    expect(main).toContain('}, 20_000)');
    const v = read('./surgeView.ts');
    expect(v).toContain('nextStripSeg(next, surgeClockNow(now))');
    expect(v).not.toMatch(/requestAnimationFrame|performance\.now/);
    expect(read('./fishDex.ts')).toContain('nextInfoText(getNextWave(), surgeClockNow())');
    expect(main).toContain("return '隨便坐、無倒數'");
    expect(main).toContain("return '休閒多人・不趕時間'");
    expect(main).toContain('return `工錢 ×${plazaPayMult().toFixed(1)}`');
    expect(main).not.toContain('人在內');
    expect(main).not.toContain('人在廣場');
  });
});
