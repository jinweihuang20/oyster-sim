import { describe, it, expect } from 'vitest';
import { HubConnectionState } from '@microsoft/signalr';
import { makeBoatNet } from './boatNet';
import { fishSyncInvoke, newFishSync, type FishSyncMsg } from './fishSync';

/**
 * 迴歸：金色異色上線後，伺服器把 FishSync 改成 11 個參數（最後一個選填），但 SignalR 的 hub 方法引數數量必須剛好相等，
 * 少帶一個整個呼叫就失敗，結果所有人的釣魚動作都傳不出去（別人看起來只是在原地走路）。
 * 現在：一般一律 10 個引數的 FishSync；秀金色魚才走 11 個引數的 FishSyncGold，伺服器沒有這個方法就退回 FishSync。
 */
const msg = (o: Partial<FishSyncMsg> = {}): FishSyncMsg => ({ ...newFishSync(), st: 7, boat: true, dx: 1, dz: 2, yaw: 0.5, ch: 0.1, cd: 12, tn: 0.4, sp: 'kurodai', kg: 2, ...o });

describe('fishSyncInvoke：呼叫哪個方法、幾個引數', () => {
  it('沒有金色：FishSync，剛好 10 個引數（新舊伺服器都認得）', () => {
    const r = fishSyncInvoke(msg(), false);
    expect(r.method).toBe('FishSync');
    expect(r.args).toEqual([7, true, 1, 2, 0.5, 0.1, 12, 0.4, 'kurodai', 2]);
    expect(r.args).toHaveLength(10);
  });
  it('金色且伺服器認得 FishSyncGold：11 個引數，最後是 true', () => {
    const r = fishSyncInvoke(msg({ gold: true }), false);
    expect(r.method).toBe('FishSyncGold');
    expect(r.args).toHaveLength(11);
    expect(r.args[10]).toBe(true);
    expect(r.args.slice(0, 10)).toEqual(fishSyncInvoke(msg(), false).args);
  });
  it('金色但伺服器沒有 FishSyncGold：退回 10 個引數的 FishSync', () => {
    const r = fishSyncInvoke(msg({ gold: true }), true);
    expect(r.method).toBe('FishSync');
    expect(r.args).toHaveLength(10);
  });
});

describe('boatNet.fishSync：實際送出的呼叫', () => {
  function fake(missing: string[] = []) {
    const calls: { m: string; n: number }[] = [];
    const client: any = {
      afterJoin: [] as (() => void)[],
      bindExtra() { /* 不需要事件 */ },
      conn: {
        state: HubConnectionState.Connected,
        async invoke(m: string, ...a: unknown[]) {
          if (m === 'BoatState') return { ok: true, state: { boats: [], swimmers: [], t: 1, v: 1 } };
          if (m.startsWith('FishSync')) calls.push({ m, n: a.length });
          if (missing.includes(m)) throw new Error(`Failed to invoke '${m}' due to an error on the server. HubException: Method does not exist.`);
          return { ok: true };
        },
      },
    };
    return { client, calls };
  }
  const tick = () => new Promise(r => setTimeout(r, 0));
  it('一般與金色：FishSync 10 個、FishSyncGold 11 個', async () => {
    const { client, calls } = fake();
    const net = makeBoatNet(client, { state: () => {} } as any); await net.fetchState(1, 0);
    expect(net.fishSync(msg())).toBe(true); await tick();
    expect(net.fishSync(msg({ gold: true }))).toBe(true); await tick();
    expect(calls).toEqual([{ m: 'FishSync', n: 10 }, { m: 'FishSyncGold', n: 11 }]);
  });
  it('伺服器沒有 FishSyncGold：這筆通知重送，之後金色也走 10 個引數的 FishSync', async () => {
    const { client, calls } = fake(['FishSyncGold']);
    const net = makeBoatNet(client, { state: () => {} } as any); await net.fetchState(1, 0);
    let lost = 0;
    expect(net.fishSync(msg({ gold: true }), () => { lost++; })).toBe(true); await tick();
    expect(lost).toBe(1);
    expect(net.fishSync(msg({ gold: true }), () => { lost++; })).toBe(true); await tick();
    expect(calls).toEqual([{ m: 'FishSyncGold', n: 11 }, { m: 'FishSync', n: 10 }]);
    expect(lost).toBe(1);
  });
  it('原始碼不再有「條件式多帶一個引數」的寫法', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const src = readFileSync(fileURLToPath(new URL('./boatNet.ts', import.meta.url)), 'utf8');
    expect(src).not.toMatch(/call\('FishSync',[^\n]*\.\.\.\(/);
  });
});
