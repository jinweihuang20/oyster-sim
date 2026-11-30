import { describe, test, beforeEach, afterEach, expect, vi } from 'vitest';
import {
  cloudInit, cloudBoot, cloudTouch, cloudFlush, cloudFrozen, localAhead, saveEarn,
} from './cloudSync.ts';

/** 帳號同步但錢沒過來：開機時遊戲自己存一次檔，以前會把 rev 升成現在時間，舊裝置的存檔反過來蓋掉雲端。 */
type Mem = Record<string, string>;
const PID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
let mem: Mem;
let cloud: { rev: number; data: Record<string, unknown> } | null;
let posts: { rev: number; money: number }[];
let reloads: number;
const ls = {
  getItem: (k: string) => (k in mem ? mem[k] : null),
  setItem: (k: string, v: string) => { mem[k] = String(v); },
  removeItem: (k: string) => { delete mem[k]; },
};
const sim = (money: number, earn: number) => JSON.stringify({ v: 3, money, earn, days: 1 });
const localMoney = () => JSON.parse(mem['oyster-sim']).money as number;
const localRev = () => Number(mem['oyster-cloud-rev'] || 0);

beforeEach(() => {
  mem = {}; posts = []; reloads = 0; cloud = null;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { ...ls, get length() { return Object.keys(mem).length; }, key: (i: number) => Object.keys(mem)[i] ?? null },
  });
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { reload: () => { reloads++; } } });
  globalThis.fetch = (async (_u: unknown, o?: RequestInit) => {
    if (o?.method === 'POST') {
      const b = JSON.parse(String(o.body));
      posts.push({ rev: b.rev, money: JSON.parse(JSON.stringify(b.data['oyster-sim'])).money });
      if (cloud && cloud.rev > b.rev) return new Response(JSON.stringify({ ok: false, err: 'stale', pid: PID, data: cloud.data, rev: cloud.rev }), { status: 200 });
      cloud = { rev: b.rev, data: b.data };
      return new Response(JSON.stringify({ ok: true, rev: b.rev }), { status: 200 });
    }
    if (!cloud) return new Response(JSON.stringify({ ok: true, found: false }), { status: 200 });
    return new Response(JSON.stringify({ ok: true, found: true, pid: PID, data: cloud.data, rev: cloud.rev }), { status: 200 });
  }) as typeof fetch;
});
afterEach(() => { vi.useRealTimers(); });

describe('開機同步', () => {
  test('開機比對前存檔不升 rev：另一台雲端較新的錢會套用，不會被這台舊存檔蓋掉', async () => {
    mem['oyster-stats-id'] = PID; mem['oyster-cloud-rev'] = '1000'; mem['oyster-sim'] = sim(5, 100);
    cloud = { rev: 2000, data: { 'oyster-stats-id': PID, 'oyster-sim': JSON.parse(sim(99999, 5000)) } };
    cloudInit(PID, ls);
    // 開機時遊戲自己存檔（每日上工費等）
    mem['oyster-sim'] = sim(3005, 100); cloudTouch();
    expect(localRev()).toBe(1000);
    expect(await cloudBoot()).toBe(true);
    expect(posts).toEqual([]);
    expect(localMoney()).toBe(99999);
    expect(localRev()).toBe(2000);
    expect(reloads).toBe(1);
    // 等 reload 期間：不再升 rev、不上傳（記憶體裡是舊存檔）
    expect(cloudFrozen()).toBe(true);
    cloudTouch(); expect(localRev()).toBe(2000);
    expect(await cloudFlush()).toBe(false);
    expect(posts).toEqual([]);
  });

  test('比對前也不會被頁面隱藏時的同步搶先上傳', async () => {
    mem['oyster-cloud-rev'] = '1000'; mem['oyster-sim'] = sim(5, 100);
    cloud = { rev: 2000, data: { 'oyster-sim': JSON.parse(sim(99999, 5000)) } };
    cloudInit(PID, ls);
    expect(await cloudFlush()).toBe(false);
    expect(posts).toEqual([]);
  });

  test('雲端 rev 較新但本機累計收入比較多（兩台各自玩過）：留本機並上傳，錢不會被吃掉', async () => {
    mem['oyster-cloud-rev'] = '1000'; mem['oyster-sim'] = sim(99999, 5000);
    cloud = { rev: 2000, data: { 'oyster-sim': JSON.parse(sim(5, 100)) } };
    cloudInit(PID, ls);
    expect(await cloudBoot()).toBe(false);
    expect(reloads).toBe(0);
    expect(localMoney()).toBe(99999);
    expect(posts.length).toBe(1);
    expect(posts[0].money).toBe(99999);
    expect(posts[0].rev).toBeGreaterThan(2000);
    expect(cloud!.rev).toBe(posts[0].rev);
  });

  test('比對完、雲端和本機一樣：開機時存過的檔補傳', async () => {
    vi.useFakeTimers();
    mem['oyster-cloud-rev'] = '2000'; mem['oyster-sim'] = sim(5, 100);
    cloud = { rev: 2000, data: { 'oyster-sim': JSON.parse(sim(5, 100)) } };
    cloudInit(PID, ls);
    mem['oyster-sim'] = sim(1005, 100); cloudTouch();
    expect(localRev()).toBe(2000);
    expect(await cloudBoot()).toBe(false);
    expect(localRev()).toBeGreaterThan(2000);
    await vi.advanceTimersByTimeAsync(4500);
    expect(posts.map(p => p.money)).toEqual([1005]);
  });

  test('連不上雲端：之後的存檔照常升 rev', async () => {
    mem['oyster-cloud-rev'] = '1000'; mem['oyster-sim'] = sim(5, 100);
    cloudInit(PID, ls);
    globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
    expect(await cloudBoot()).toBe(false);
    cloudTouch();
    expect(localRev()).toBeGreaterThan(1000);
  });

  test('遊戲中上傳被另一台較新的 rev 擋下，但本機收入比較多：rev 拉高重傳一次', async () => {
    mem['oyster-cloud-rev'] = '1000'; mem['oyster-sim'] = sim(80000, 4000);
    cloud = { rev: 1000, data: { 'oyster-sim': JSON.parse(sim(80000, 4000)) } };
    cloudInit(PID, ls);
    await cloudBoot();
    cloud = { rev: Date.now() + 60_000, data: { 'oyster-sim': JSON.parse(sim(10, 200)) } };
    expect(await cloudFlush()).toBe(false);
    expect(reloads).toBe(0);
    expect(posts.at(-1)!.money).toBe(80000);
    expect(cloud!.rev).toBe(posts.at(-1)!.rev);
  });

  test('累計收入判斷：字串或物件都能讀；壞資料當 0', () => {
    expect(saveEarn(sim(1, 300))).toBe(300);
    expect(saveEarn({ earn: 7 })).toBe(7);
    expect(saveEarn('xx')).toBe(0);
    expect(localAhead({ 'oyster-sim': { earn: 10 } }, sim(0, 11))).toBe(true);
    expect(localAhead({ 'oyster-sim': { earn: 10 } }, sim(0, 10))).toBe(false);
    expect(localAhead(undefined, sim(0, 10))).toBe(false);
  });
});
