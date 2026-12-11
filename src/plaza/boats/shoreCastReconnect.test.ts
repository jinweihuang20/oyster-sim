import { describe, it, expect, vi, afterEach } from 'vitest';
import { HubConnectionState } from '@microsoft/signalr';
import { FISH, LURE_KEYS, castAimYaw, castDist, castPoint, castRange, castHitsLand, fishErr, fishNetErr, type LureKey } from './fishLogic';
import { makeBoatNet, BOAT_CALL_TIMEOUT_MS } from './boatNet';
import { plazaDockSpawn } from '../dockSpawn';

afterEach(() => { vi.useRealTimers(); });

/** 伺服器 PlazaWorld.Fish.cs FishLureCastMax／FishCastMax（兩邊要同值，說明文字也照這份） */
const SERVER_LURE_MAX: Record<LureKey, number> = {
  minnow: 26, soft: 22, popper: 30, jig: 40, stickbait: 34, trollskirt: 28, slowjig: 42, egi: 24,
  vib: 32, tairubber: 30, deepcrank: 28, squidjig: 26, glowjig: 42, flyfish: 30, sunjig: 42, swimbait: 30,
};

describe('岸上拋竿方向：照人物面向，不跟鏡頭', () => {
  it('岸上：人物面向優先（鏡頭環視／平滑延遲都不算）', () => {
    expect(castAimYaw('walk', Math.PI / 2, Math.PI / 2 + 2.6)).toBe(Math.PI / 2);
    expect(castAimYaw('walk', 2.111, 1.924)).toBe(2.111);
  });
  it('船上：照鏡頭方向（甲板上拖曳鏡頭轉向）', () => {
    expect(castAimYaw('boat', 1, 0.3)).toBe(0.3);
  });
  it('沒有人物面向就用鏡頭；都沒有用上一竿', () => {
    expect(castAimYaw('walk', undefined, 0.7)).toBe(0.7);
    expect(castAimYaw('walk', NaN, null, 1.2)).toBe(1.2);
  });
  it('落點在面向正前方（前進＝(-sin h, -cos h)），距離＝力道對應的距離', () => {
    for (const h of [0, Math.PI / 2, -Math.PI / 2, 2.3, -2.9]) {
      for (const p of [0, 0.5, 1]) {
        const o = { x: -38.5, z: 0.2 };
        const c = castPoint(o.x, o.z, h, p, 'jig');
        const d = Math.hypot(c.x - o.x, c.z - o.z);
        expect(d).toBeCloseTo(castDist(p, 'jig'), 6);
        expect((c.x - o.x) / d).toBeCloseTo(-Math.sin(h), 6);
        expect((c.z - o.z) / d).toBeCloseTo(-Math.cos(h), 6);
      }
    }
  });
});

describe('各假魚說明的最遠距離＝實際最遠（跟伺服器同一份）', () => {
  it('每種假魚：滿力＝說明的最遠、最小力＝最近', () => {
    for (const k of LURE_KEYS) {
      const r = castRange(k);
      expect(r.max).toBe(SERVER_LURE_MAX[k]);
      expect(r.min).toBe(5);
      expect(castDist(1, k)).toBe(r.max);
      expect(castDist(0, k)).toBe(r.min);
      expect(castDist(2, k)).toBe(r.max);
    }
  });
  it('垂釣竿 4～24 m', () => {
    expect(castRange('oyster')).toEqual({ min: FISH.castMin, max: FISH.castMax });
    expect(castDist(1, 'shrimp')).toBe(24);
  });
  it('碼頭出生點面向海：每種假魚滿力都拋得出去、落在說明的最遠距離', () => {
    const s = plazaDockSpawn(() => 0.5);
    for (const k of LURE_KEYS) {
      const c = castPoint(s.x, s.z, s.yaw, 1, k);
      expect(castHitsLand(c.x, c.z)).toBe(false);
      expect(Math.hypot(c.x - s.x, c.z - s.z)).toBeCloseTo(SERVER_LURE_MAX[k], 6);
    }
  });
});

/** 假 PlazaClient：joined 可切換；invoke 依 answers 回（'hang'＝永遠不回） */
function fakeClient(answers: Record<string, unknown>) {
  const calls: string[] = [];
  let drops = 0;
  const client: any = {
    joined: true,
    afterJoin: [] as (() => void)[],
    bindExtra() { /* */ },
    dropStale() { drops++; client.joined = false; return true; },
    conn: {
      state: HubConnectionState.Connected,
      invoke(m: string) {
        calls.push(m);
        const a = answers[m];
        if (a === 'hang') return new Promise(() => { /* 半開 socket：永遠等不到 */ });
        return Promise.resolve(a ?? { ok: false, err: 'nope' });
      },
    },
  };
  return { client, calls, drops: () => drops };
}

describe('斷線重連：還沒重新 Join 不送、呼叫卡死會斷線重連', () => {
  it('socket 連著但還沒重新 Join：不送（不會拿舊狀態打伺服器），Join 完才送', async () => {
    const { client, calls } = fakeClient({ FishSell: { ok: true, pay: 10 } });
    const net = makeBoatNet(client, {} as any);
    client.joined = false;
    expect(net.live()).toBe(false);
    expect((await net.fish('FishSell')).err).toBe('offline');
    expect(calls).toEqual([]);
    client.joined = true;
    expect(net.live()).toBe(true);
    expect((await net.fish('FishSell')).ok).toBe(true);
    expect(calls).toEqual(['FishSell']);
  });
  it('呼叫等不到回應：逾時回 timeout、主動斷線重連，上船／賣魚不會一直卡住', async () => {
    vi.useFakeTimers();
    const { client, drops } = fakeClient({ BoatBoard: 'hang' });
    const net = makeBoatNet(client, {} as any);
    let done: any = null;
    void net.board(0, 0).then(r => { done = r; });
    await vi.advanceTimersByTimeAsync(BOAT_CALL_TIMEOUT_MS - 50);
    expect(done).toBeNull();
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toMatchObject({ ok: false, err: 'timeout' });
    expect(drops()).toBe(1);
    expect(net.live()).toBe(false);
  });
  it('timeout 算連線問題，有中文說明', () => {
    expect(fishNetErr('timeout')).toBe(true);
    expect(fishErr('timeout')).toContain('重新連線');
  });
});
