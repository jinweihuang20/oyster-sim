import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HubConnectionState } from '@microsoft/signalr';
import { normSurge, normSurges, surgeListFromState, applySurgeEvt, surgeHudText, surgeHudManyText, surgePhaseAt, fmtSurgeClock, inSurge, surgeWarnMsg, surgeStartMsg, surgeStockMsg, surgeEndMsg, SURGE_FISH, SURGE_KIND_NAME, SURGE_KIND_EFFECT, type SurgeState } from './fishSurge';
import { makeBoatNet, type SurgeEvt } from './boatNet';
import { buildRadarMarks } from './rackRadar';
import { FISH_SPECIES, FISH_DESC, fishModelIds } from './fishModel';
import { FISH_REQ, FISH_TAGS } from './fishHints';
import { FISH_CLIENT_V } from './plazaFish';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const wire = (o: Partial<Record<string, unknown>> = {}) => ({ id: 7, kind: 1, phase: 'on', x: -50, z: 0, r: 12, left: 18, max: 40, mul: 3, startIn: -60_000, endIn: 300_000, place: '碼頭棧橋外', near: true, ...o });
const EMOJI = /\p{Extended_Pictographic}/u;

describe('魚群湧現：伺服器資料正規化', () => {
  it('startIn／endIn 換成本機時間；大小寫欄位都吃', () => {
    const s = normSurge(wire(), 1_000_000)!;
    expect(s).toMatchObject({ id: 7, kind: 1, phase: 'on', x: -50, z: 0, r: 12, left: 18, max: 40, place: '碼頭棧橋外', near: true });
    expect(s.startAt).toBe(940_000); expect(s.endAt).toBe(1_300_000);
    const P = normSurge({ Id: 2, Kind: 3, Phase: 'warn', X: -82, Z: 10, R: 14, Left: 15, Max: 15, Mul: 1, StartIn: 60_000, EndIn: 540_000, Place: '外海中段偏南', Near: false }, 0)!;
    expect(P).toMatchObject({ id: 2, kind: 3, phase: 'warn', r: 14, startAt: 60_000, endAt: 540_000 });
  });
  it('壞資料＝null（不認得的種類、沒有座標、沒有半徑）', () => {
    expect(normSurge(null)).toBeNull();
    expect(normSurge(wire({ kind: 4 }))).toBeNull();
    expect(normSurge(wire({ x: undefined }))).toBeNull();
    expect(normSurge(wire({ r: 0 }))).toBeNull();
  });
});

describe('魚群湧現：倒數與剩餘數量', () => {
  const s = (o: Partial<SurgeState> = {}): SurgeState => ({ ...normSurge(wire(), 0)!, ...o });
  it('預告中：顯示幾秒後開始；進行中：顯示「魚群 18／40」和剩餘時間；結束：空字串', () => {
    const w = s({ phase: 'warn', startAt: 45_000, endAt: 525_000, left: 40 });
    expect(surgePhaseAt(w, 0)).toBe('warn');
    expect(surgeHudText(w, 0)).toBe('小魚群（咬餌超快）・碼頭棧橋外　0:45 後開始');
    expect(surgeHudText(w, 0, true)).toBe('小魚群・碼頭棧橋外　0:45 後開始');
    // 開始事件晚到：時間到了就當進行中
    expect(surgePhaseAt(w, 46_000)).toBe('on');
    const on = s({ endAt: 372_000 });
    expect(surgeHudText(on, 0)).toBe('小魚群（咬餌超快）・碼頭棧橋外　魚群 18／40　剩 6:12');
    expect(surgeHudText(on, 0, true)).toBe('小魚群・碼頭棧橋外　魚群 18／40　剩 6:12');
    expect(surgeHudText(on, 372_000)).toBe('');
    expect(surgePhaseAt(s({ left: 0 }), 0)).toBe('over');
  });
  it('m:ss 不會負的', () => {
    expect(fmtSurgeClock(-5)).toBe('0:00');
    expect(fmtSurgeClock(61_000)).toBe('1:01');
    expect(fmtSurgeClock(480_000)).toBe('8:00');
  });
  it('範圍判斷', () => {
    const x = s();
    expect(inSurge(x, -50, 11.9)).toBe(true);
    expect(inSurge(x, -50, 12.1)).toBe(false);
    expect(inSurge(null, 0, 0)).toBe(false);
  });
  it('公告：預告／開始／結束都有；只有巨物被釣到才全服公告；不用表情符號', () => {
    const big = s({ kind: 3, place: '南側外海', near: false, max: 15 });
    const pred = s({ kind: 2, place: '南側外海', near: false, max: 25 });
    const msgs = [surgeWarnMsg(s()), surgeStartMsg(big), surgeEndMsg(big, 'empty'), surgeEndMsg(big, 'time'), surgeEndMsg(big, 'admin')];
    expect(surgeWarnMsg(s({ phase: 'warn', startAt: Date.now() + 60_000 }))).toContain('約 1 分鐘後'); expect(surgeWarnMsg(s({ phase: 'warn', startAt: Date.now() + 5_000, manual: true }))).toContain('約 5 秒後'); expect(msgs[0]).toContain('碼頭棧橋外'); expect(msgs[0]).toContain('岸上也拋得到');
    expect(msgs[1]).toBe('魚群湧現開始：「巨物出沒」（巨物現身），在南側外海，全服共 15 條，釣完就結束');
    expect(surgeStartMsg(pred)).toBe('魚群湧現開始：「大魚覓食」（稀有、傳說魚變多），在南側外海，全服共 25 條，釣完就結束');
    expect(surgeStartMsg(s())).toContain('（咬餌超快）');
    expect(msgs[2]).toContain('釣完');
    expect(surgeStockMsg({ surge: big, by: '阿明 #21140', fish: '絲鯊', kg: 123.45, tier: 3 })).toBe('阿明 #21140 在「巨物出沒」釣到絲鯊 123.5 公斤！');
    expect(surgeStockMsg({ surge: s(), by: 'a', fish: '四破', kg: 0.3, tier: 0 })).toBe('');
    for (const m of msgs) expect(EMOJI.test(m), m).toBe(false);
  });
});

describe('魚群湧現：連線', () => {
  function fake(answers: Record<string, unknown | Error>) {
    const handlers: Record<string, (x: unknown) => void> = {};
    const client: any = {
      afterJoin: [] as (() => void)[],
      bindExtra(f: (c: any) => void) { f({ on: (n: string, h: (x: unknown) => void) => { handlers[n] = h; } }); },
      conn: {
        state: HubConnectionState.Connected,
        async invoke(m: string) { const a = answers[m]; if (a instanceof Error) throw a; return a ?? { ok: false, err: 'nope' }; },
      },
    };
    return { client, handlers };
  }
  const snap = { ok: true, state: { boats: [], swimmers: [], t: 1, v: 1 } };
  it('新伺服器：進場拿狀態；事件轉成預告／開始／剩餘／結束', async () => {
    const { client, handlers } = fake({ BoatState: snap, FishSurgeState: { ok: true, surge: wire(), allowed: true } });
    const got: [SurgeState | null, boolean][] = []; const evs: SurgeEvt[] = [];
    const net = makeBoatNet(client, { state: () => {}, surgeState: (s, a) => got.push([s, a]), surge: e => evs.push(e) } as any);
    await net.fetchState(1, 0); await new Promise(r => setTimeout(r, 0));
    expect(got).toHaveLength(1); expect(got[0][0]?.left).toBe(18); expect(got[0][1]).toBe(true);
    handlers.SurgeWarn({ surge: wire({ phase: 'warn' }) });
    handlers.SurgeStart({ surge: wire() });
    handlers.SurgeStock({ surge: wire({ left: 17 }), by: 'b #1', fish: '絲鯊', kg: 80, tier: 3 });
    handlers.SurgeEnd({ surge: wire({ left: 0 }), reason: 'empty' });
    handlers.SurgeStart({ surge: { kind: 9 } });
    expect(evs.map(e => e.type)).toEqual(['warn', 'start', 'stock', 'end']);
    expect(evs[2]).toMatchObject({ by: 'b #1', fish: '絲鯊', kg: 80, tier: 3 });
    expect(evs[3].reason).toBe('empty');
  });
  it('舊伺服器（沒有 FishSurgeState）：安靜地沒有湧現，不報錯', async () => {
    const { client } = fake({ BoatState: snap, FishSurgeState: new Error("Method does not exist."), FishSurgeTrigger: new Error("Method does not exist.") });
    const got: unknown[] = [];
    const net = makeBoatNet(client, { state: () => {}, surgeState: (s: unknown) => got.push(s) } as any);
    await net.fetchState(1, 0); await new Promise(r => setTimeout(r, 0));
    expect(got).toEqual([]);
    expect(net.supported()).toBe(true);
    expect((await net.surgeTrigger(1)).err).toBe('old_server');
  });
});

describe('魚群湧現：雷達', () => {
  const base = { boat: { x: 0, z: 0, h: 0 }, racks: [], me: 'me', now: 0, pier: { x: -20, z: 0 } };
  it('有湧現就畫；太遠貼在邊上；沒有就不畫', () => {
    expect(buildRadarMarks(base).some(m => m.kind === 'surge')).toBe(false);
    const near = buildRadarMarks({ ...base, surge: { x: -10, z: 0, r: 12, warn: true } }).find(m => m.kind === 'surge')!;
    expect(near.clamped).toBe(false); expect(near.r).toBe(12); expect(near.warn).toBe(true);
    const far = buildRadarMarks({ ...base, surge: { x: -500, z: 0, r: 14, warn: false } }).find(m => m.kind === 'surge')!;
    expect(far.clamped).toBe(true);
    const two = buildRadarMarks({ ...base, surges: [{ x: -10, z: 0, r: 12, warn: true }, { x: -20, z: 8, r: 14, warn: false }] }).filter(m => m.kind === 'surge');
    expect(two).toHaveLength(2);
    expect(two[0].warn).toBe(true);
    expect(two[1].warn).toBe(false);
  });
});

describe('魚群湧現並存：狀態與橫幅', () => {
  const w = (id: number, kind: 1 | 2 | 3 = 1, extra: Record<string, unknown> = {}) => normSurge({
    id, kind, phase: 'on', x: id, z: 0, r: 10, left: 10, max: 40, mul: kind === 1 ? 3 : 1,
    startIn: -1000, endIn: 60_000, place: '外海', near: false, ...extra,
  }, 0)!;
  it('normSurges 略過無效的；清單可從單一或陣列組出來', () => {
    expect(normSurges(null)).toEqual([]);
    expect(normSurges([w(1), { kind: 9 }, w(2)]).map(s => s.id)).toEqual([1, 2]);
    expect(surgeListFromState(w(1)).map(s => s.id)).toEqual([1]);
    expect(surgeListFromState(w(1), [w(2), w(3)]).map(s => s.id)).toEqual([2, 3]);
    expect(normSurge(w(8, 1, { manual: true }))!.manual).toBe(true);
    expect(w(1).manual).toBe(false);
  });
  it('結束一場只拿掉同一個 id；另一場留下來', () => {
    const a = w(1), b = w(2, 3);
    const after = applySurgeEvt([a, b], { type: 'end', surge: a });
    expect(after.map(s => s.id)).toEqual([2]);
    const upd = applySurgeEvt([a, b], { type: 'stock', surge: { ...a, left: 3 } });
    expect(upd[0].left).toBe(3);
    expect(upd[1].id).toBe(2);
    expect(applySurgeEvt([a], { type: 'warn', surge: b }).map(s => s.id)).toEqual([1, 2]);
  });
  it('兩場橫幅用分隔接起來，單場維持原文', () => {
    const a = w(1), b = w(2, 3);
    expect(surgeHudManyText([a], 0)).toBe(surgeHudText(a, 0));
    const two = surgeHudManyText([a, b], 0);
    expect(two).toContain('｜');
    expect(two).toContain('小魚群');
    expect(two).toContain('巨物出沒');
    expect(two).not.toContain('咬餌超快'); // 兩場用窄版，不加效果短語
  });
});

describe('魚群湧現限定魚', () => {
  const ids = ['muroaji', 'binnaga', 'kurotogari'];
  it('接在最後（第 62～64 號）：四破普通、長鰭鮪傳說、絲鯊巨物；每種湧現一種', () => {
    expect(FISH_SPECIES.slice(62, 65)).toEqual([{ id: 'muroaji', name: '四破', tier: 0 }, { id: 'binnaga', name: '長鰭鮪', tier: 2 }, { id: 'kurotogari', name: '絲鯊', tier: 3 }]);
    expect(Object.values(SURGE_FISH)).toEqual(ids);
    expect(SURGE_KIND_NAME[1]).toBe('小魚群');
    expect(SURGE_KIND_NAME[2]).toBe('大魚覓食');
    expect(SURGE_KIND_NAME[3]).toBe('巨物出沒');
    expect(SURGE_KIND_EFFECT).toEqual({ 1: '咬餌超快', 2: '稀有、傳說魚變多', 3: '巨物現身' });
  });
  it('有模型、外觀說明（不寫季節／餌／地點／湧現）、標籤、出沒條件（線索寫「魚群湧現時才出現」）', () => {
    for (const id of ids) {
      expect(fishModelIds()).toContain(id);
      expect(FISH_DESC[id]).toBeTruthy();
      expect(FISH_DESC[id]).not.toMatch(/季|春|夏|秋|冬|餌|碼頭|外海|湧現|魚群|晚上|白天/);
      expect(FISH_TAGS[id]?.length).toBeGreaterThan(0);
      const rq = FISH_REQ[id]!;
      expect(rq.hint.startsWith('魚群湧現時才出現')).toBe(true);
      expect(rq.when).toContain('魚群湧現');
      expect(rq.time).toBe('any');
      expect(rq.hint).not.toContain(FISH_SPECIES.find(s => s.id === id)!.name);
    }
  });
  it('客戶端版本 ≥4：伺服器只給 v>=4 的客戶端湧現限定魚', () => {
    expect(FISH_CLIENT_V).toBeGreaterThanOrEqual(4);
    const p = ['/workspace/gss-fish-surge/StatsServer/Plaza/PlazaWorld.FishReq.cs', '/workspace/game-stats-server-box/StatsServer/Plaza/PlazaWorld.FishReq.cs'].find(f => existsSync(f));
    if (!p) return;
    const src = readFileSync(p, 'utf8');
    if (!src.includes('"muroaji"')) return;
    for (const id of ids) expect(src).toMatch(new RegExp(`\\["${id}"\\] = new\\(c => c\\.Surge == Surge\\w+,.*MinV: 4\\)`));
  });
});

describe('魚群湧現畫面：靜態、不加毛玻璃', () => {
  it('海面標記沒有逐幀動畫；樣式沒有 backdrop-filter／animation', () => {
    const v = read('./surgeView.ts');
    expect(v).not.toMatch(/requestAnimationFrame|performance\.now|\.rotation\.[xyz]\s*\+=|\.position\.[xyz]\s*\+=|opacity\s*\+=/);
    const css = read('../../style.css');
    const rules = css.split('\n').filter(l => l.includes('#surgeHud'));
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) { expect(r).not.toContain('backdrop-filter'); expect(r).not.toMatch(/animation|transition/); }
    expect(css).toMatch(/@media \(max-width:540px\)\{#surgeHud \.surgeHudFx\{display:none\}\}/);
    expect(v).toContain('surgeHudFx');
  });
  it('白名單面板可以叫出／結束湧現', () => {
    const fw = read('../fireworks/plazaFireworks.ts');
    expect(fw).toContain("call('FishSurgeTrigger'");
    expect(fw).toContain("call('FishSurgeStop')");
    expect(fw + read('../fireworks/fwPanelUi.ts')).toContain("'大魚覓食'");
    expect(fw).not.toContain('掠食者');
  });
});
