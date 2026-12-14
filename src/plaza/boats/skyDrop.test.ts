import { describe, expect, it } from 'vitest';
import {
  SKY_DROP, applySkyEvt, normSkyDrop, skyClaimErrText, skyClaimPick, skyClaimPicks, skyExpire, skyFallPose, skyFishAirborne, skyFishScale, skyHeightAt,
  skyHudText, skyIsFar, skyPhaseAt, skyPrune, skyRadarDrops, skyRadarStyle, skyRingHit, skyShadow, skyShadowInView, skyShadowSize, type SkyDropState,
} from './skyDrop';
import { buildRadarMarks } from './rackRadar';
import { PB } from './boatLogic';

const NOW = 1_000_000;
/** 伺服器格式：預告 60 秒、持續 12 分鐘；三條落點分別在開始後 10／22／35 秒 */
function wire(extra: Partial<Record<string, unknown>> = {}) {
  return {
    id: 3, phase: 'warn', x: -82, z: 10, r: 14, startIn: 60_000, endIn: 60_000 + 12 * 60_000, place: '外海中段', minutes: 12, ringR: 4,
    drops: [
      { id: 12, landIn: 82_000, x: -80, z: 12, sp: 'kajiki', state: 'wait' },
      { id: 11, landIn: 70_000, x: -85, z: 8, sp: 'samekiri', state: 'wait' },
      { id: 13, landIn: 95_000, x: -78, z: 5, sp: 'maguro', state: 'wait' },
    ],
    ...extra,
  };
}
const st = (): SkyDropState => normSkyDrop(wire(), NOW)!;

describe('巨物天降：資料正規化', () => {
  it('相對時間換成本機時間、落點依落地時間排序', () => {
    const d = st();
    expect(d.startAt).toBe(NOW + 60_000);
    expect(d.endAt).toBe(NOW + 13 * 60_000);
    expect(d.fish.map(f => f.id)).toEqual([11, 12, 13]);
    expect(d.fish[0].landAt).toBe(NOW + 70_000);
    expect(d.ringR).toBe(4);
  });
  it('壞資料／舊伺服器回 null，不丟例外', () => {
    expect(normSkyDrop(null, NOW)).toBeNull();
    expect(normSkyDrop({}, NOW)).toBeNull();
    expect(normSkyDrop({ id: 1 }, NOW)).toBeNull();
    expect(normSkyDrop('x', NOW)).toBeNull();
    expect(normSkyDrop(wire({ drops: 'bad' }), NOW)!.fish).toEqual([]);
  });
  it('PascalCase 欄位也認得', () => {
    const d = normSkyDrop({ Id: 5, StartIn: 0, EndIn: 1000, Drops: [{ Id: 1, LandIn: 500, X: 1, Z: 2, Sp: 'kajiki', State: 'caught' }] }, NOW)!;
    expect(d.id).toBe(5);
    expect(d.fish[0].state).toBe('caught');
  });
});

describe('巨物天降：頂端細條文字', () => {
  it('預告中：巨物快掉下來了', () => {
    const d = st();
    expect(skyPhaseAt(d, NOW)).toBe('warn');
    expect(skyHudText(d, NOW)).toBe('巨物快掉下來了60秒後開始');
  });
  it('進行中：巨物天降！剩12分（進位到分，不到 1 分鐘改秒）', () => {
    const d = st();
    expect(skyHudText(d, NOW + 60_000)).toBe('巨物天降！剩12分');
    expect(skyHudText(d, NOW + 60_000 + 30_000)).toBe('巨物天降！剩12分');
    expect(skyHudText(d, NOW + 13 * 60_000 - 40_000)).toBe('巨物天降！剩40秒');
  });
  it('結束後沒有文字', () => {
    const d = st();
    expect(skyHudText(d, d.endAt)).toBe('');
    expect(skyHudText(null, NOW)).toBe('');
  });
});

describe('巨物天降：水面陰影（只靠高度算出）與掉落', () => {
  const fish = () => st().fish[0];
  it('高度：落地前 3 秒 60 公尺，落地 0；更早的往上推', () => {
    const f = fish();
    expect(skyHeightAt(f, f.landAt)).toBe(0);
    expect(skyHeightAt(f, f.landAt - 3_000)).toBeCloseTo(60);
    expect(skyHeightAt(f, f.landAt - 1_500)).toBeCloseTo(15);
    expect(skyHeightAt(f, f.landAt - 5_000)).toBeGreaterThan(60);
    expect(skyHeightAt(f, f.landAt + 800)).toBe(0);
  });
  it('魚在空中只有落地前 3 秒到落地；被接走就沒有', () => {
    const f = fish();
    expect(skyFishAirborne(f, f.landAt - 3_001)).toBe(false);
    expect(skyFishAirborne(f, f.landAt - 3_000)).toBe(true);
    expect(skyFishAirborne(f, f.landAt)).toBe(true);
    expect(skyFishAirborne(f, f.landAt + 1)).toBe(false);
    f.state = 'caught';
    expect(skyFishAirborne(f, f.landAt - 1_000)).toBe(false);
  });
  it('陰影：落地前 5 秒才出現，落地後收掉，被接走立刻不見', () => {
    const f = fish();
    expect(skyShadow(f, f.landAt - 5_001).on).toBe(false);
    expect(skyShadow(f, f.landAt - 5_000).on).toBe(true);
    expect(skyShadow(f, f.landAt).on).toBe(true);
    expect(skyShadow(f, f.landAt + 1).on).toBe(false);
    f.state = 'caught';
    expect(skyShadow(f, f.landAt - 1_000).on).toBe(false);
  });
  it('陰影：越高越小越淡、越低越大越深；大小從最大尺寸的 0.6 倍長到 1 倍，不會超過 1 倍；全程單調，沒有循環', () => {
    const f = fish();
    const far = skyShadow(f, f.landAt - 5_000), land = skyShadow(f, f.landAt);
    expect(far.size).toBeCloseTo(SKY_DROP.shadowSizeFar);
    expect(land.size).toBeCloseTo(1);
    expect(far.alpha).toBeCloseTo(SKY_DROP.shadowAlphaFar);
    expect(land.alpha).toBeCloseTo(SKY_DROP.shadowAlphaNear);
    let ps = -1, pa = -1;
    for (let ms = 5_000; ms >= 0; ms -= 100) {
      const s = skyShadow(f, f.landAt - ms);
      expect(s.size).toBeGreaterThanOrEqual(ps - 1e-9); expect(s.size).toBeLessThanOrEqual(1 + 1e-9);
      expect(s.alpha).toBeGreaterThanOrEqual(pa - 1e-9);
      ps = s.size; pa = s.alpha;
    }
    // 同一時刻重複算結果一樣（沒有隱藏狀態／計時器）
    expect(skyShadow(f, f.landAt - 2_345)).toEqual(skyShadow(f, f.landAt - 2_345));
  });
  it('陰影橢圓：最大尺寸長軸＝魚身長×1.1、短軸＝魚身長×0.45；size 超過 1 也只到最大尺寸', () => {
    const L = 2.2;
    const m = skyShadowSize(L, 1);
    expect(m.halfLong * 2).toBeCloseTo(L * 1.1);
    expect(m.halfShort * 2).toBeCloseTo(L * 0.45);
    const small = skyShadowSize(L, 0.6);
    expect(small.halfLong * 2).toBeCloseTo(L * 1.1 * 0.6);
    expect(small.halfShort * 2).toBeCloseTo(L * 0.45 * 0.6);
    expect(skyShadowSize(L, 3)).toEqual(m);
    // 比 4 公尺的接魚圈小很多：長軸全長約 2.4 公尺
    expect(m.halfLong * 2).toBeLessThan(4);
  });
  it('只畫離自己 120 公尺內的陰影；沒有自己的位置就畫', () => {
    const f = fish();
    expect(skyShadowInView(f, { x: f.x + 119, z: f.z })).toBe(true);
    expect(skyShadowInView(f, { x: f.x + 121, z: f.z })).toBe(false);
    expect(skyShadowInView(f, null)).toBe(true);
  });
  it('翻滾姿勢：高度同 skyHeightAt（水面高度＋），尾跡越接近落地越長，同一時刻結果相同', () => {
    const f = fish();
    const p0 = skyFallPose(f, f.landAt - 3_000), p1 = skyFallPose(f, f.landAt - 100);
    expect(p0.y).toBeCloseTo(PB.waterY + 60);
    expect(p1.y).toBeLessThan(p0.y);
    expect(p1.trail).toBeGreaterThan(p0.trail);
    expect(skyFallPose(f, f.landAt - 1_000)).toEqual(skyFallPose(f, f.landAt - 1_000));
  });
  it('遠的魚放大、近的不放大；超過 90 公尺算遠', () => {
    expect(skyFishScale(10)).toBeCloseTo(2.2);
    expect(skyFishScale(160)).toBeGreaterThan(skyFishScale(60));
    expect(skyFishScale(1000)).toBeCloseTo(2.2 * 2.5);
    expect(skyIsFar(91)).toBe(true); expect(skyIsFar(90)).toBe(false);
  });
  it('清單清理：結束超過 6 秒的清掉，等待中的留著', () => {
    const d = st();
    d.fish[0].state = 'miss';
    expect(skyPrune(d, d.fish[0].landAt + 5_999)).toBe(0);
    expect(skyPrune(d, d.fish[0].landAt + 6_001)).toBe(1);
    expect(d.fish.every(f => f.state === 'wait')).toBe(true);
  });
  it('數量上限：一般 20、省電 8', () => {
    expect(SKY_DROP.maxFalls).toBe(20); expect(SKY_DROP.maxFallsLo).toBe(8);
  });
});


describe('巨物天降：船身碰圈（同伺服器）', () => {
  // 膠筏船頭朝北（h=0）：前後圓心在 z∓1.3；碰圈門檻＝圈 4 m＋船身 1.1 m
  it('船中心壓在落點上：碰到', () => {
    expect(skyRingHit({ id: 0, x: 0, z: 0, h: 0 }, 0, 0)).toBe(true);
  });
  it('橫向 4.6 m（前後圓心 √(4.6²+1.3²)≈4.78）：碰到；6.5 m：沒碰到', () => {
    expect(PB.hullR).toBeCloseTo(1.1);
    expect(skyRingHit({ id: 0, x: 4.6, z: 0, h: 0 }, 0, 0)).toBe(true);
    expect(skyRingHit({ id: 0, x: 6.5, z: 0, h: 0 }, 0, 0)).toBe(false);
  });
  it('縱向：船頭圓心往前 1.3 m，所以船中心離 6.3 m 也碰得到', () => {
    expect(skyRingHit({ id: 0, x: 0, z: 6.3, h: 0 }, 0, 0)).toBe(true);
    expect(skyRingHit({ id: 0, x: 0, z: 6.5, h: 0 }, 0, 0)).toBe(false);
  });
});

describe('巨物天降：何時送接魚', () => {
  const boatAt = (x: number, z: number) => ({ id: 0, x, z, h: 0 });
  it('落地那一刻船在圈裡才送；落地前不送；太晚不送；送過不再送', () => {
    const d = st(); const f = d.fish[0];
    expect(skyClaimPick(d, f.landAt - 10, boatAt(f.x, f.z), new Set())).toBeNull();
    expect(skyClaimPick(d, f.landAt, boatAt(f.x, f.z), new Set())?.id).toBe(f.id);
    expect(skyClaimPick(d, f.landAt + SKY_DROP.claimLateMs + 1, boatAt(f.x, f.z), new Set())).toBeNull();
    expect(skyClaimPick(d, f.landAt, boatAt(f.x, f.z), new Set([f.id]))).toBeNull();
  });
  it('沒坐船、船不在圈裡：不送', () => {
    const d = st(); const f = d.fish[0];
    expect(skyClaimPick(d, f.landAt, null, new Set())).toBeNull();
    expect(skyClaimPick(d, f.landAt, boatAt(f.x + 20, f.z), new Set())).toBeNull();
  });
  it('失敗提示：被搶走了／魚獲滿；沒碰到不提示', () => {
    expect(skyClaimErrText('taken')).toBe('被搶走了');
    expect(skyClaimErrText('hold_full')).toContain('魚獲滿了');
    expect(skyClaimErrText('miss')).toBe('');
    expect(skyClaimErrText('late')).toBe('');
  });
});

describe('巨物天降：事件', () => {
  it('caught 標記那一條；end 收掉；warn 換成新的一場', () => {
    let d: SkyDropState | null = st();
    d = applySkyEvt(d, 'caught', null, 12, '阿明 #1');
    expect(d!.fish.find(f => f.id === 12)!.state).toBe('caught');
    const nd = normSkyDrop(wire({ id: 4 }), NOW)!;
    expect(applySkyEvt(d, 'warn', nd, 0, '')!.id).toBe(4);
    expect(applySkyEvt(d, 'end', normSkyDrop(wire(), NOW), 0, '')).toBeNull();
  });
  it('過了接魚時間還沒人接＝落海', () => {
    const d = st(); const f = d.fish[0];
    expect(skyExpire(d, f.landAt + 2_500)).toEqual([]);
    expect(skyExpire(d, f.landAt + 2_501).map(x => x.id)).toEqual([11]);
    expect(f.state).toBe('miss');
  });
});

describe('巨物天降：雷達落點', () => {
  it('只標落地前 15 秒內的；預告中還有 70 秒就不標', () => {
    expect(skyRadarDrops(st(), NOW)).toEqual([]);
    // NOW+68s：11 剩 2 秒、12 剩 14 秒、13 剩 27 秒
    const r = skyRadarDrops(st(), NOW + 68_000);
    expect(r.map(x => [x.id, x.secs, x.next])).toEqual([[11, 2, true], [12, 14, false]]);
  });
  it('被接走或落海的立刻移除', () => {
    const d = st();
    d.fish[0].state = 'caught';
    expect(skyRadarDrops(d, NOW + 68_000).map(x => x.id)).toEqual([12]);
    d.fish[1].state = 'miss';
    expect(skyRadarDrops(d, NOW + 68_000)).toEqual([]);
  });
  it('已落地的不標；整場結束後不標', () => {
    const d = st();
    expect(skyRadarDrops(d, d.fish[0].landAt + 1).map(x => x.id)).toEqual([12]);
    expect(skyRadarDrops(d, d.endAt)).toEqual([]);
    expect(skyRadarDrops(null, NOW)).toEqual([]);
  });
  it('只標雷達範圍內的；範圍外不標', () => {
    const d = st();
    const t = NOW + 68_000;
    expect(skyRadarDrops(d, t, { x: -85, z: 8 }, 100).map(x => x.id)).toEqual([11, 12]);
    expect(skyRadarDrops(d, t, { x: 500, z: 8 }, 100)).toEqual([]);
    expect(skyRadarDrops(d, t, { x: -85 + 40, z: 8 }, 30).map(x => x.id)).toEqual([]);
  });
  it('一次最多 8 個，只留最快落地的', () => {
    const mk = (i: number) => ({ id: i, landAt: NOW + 1_000 + i * 500, x: i, z: 0, sp: 'kajiki', state: 'wait' as const });
    const d = { ...st(), fish: Array.from({ length: 20 }, (_, i) => mk(i + 1)) } as SkyDropState;
    const r = skyRadarDrops(d, NOW);
    expect(r).toHaveLength(8);
    expect(r.map(x => x.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(r.filter(x => x.next)).toHaveLength(1);
  });
  it('樣式：越接近落地越大、越不透明；只看整數秒（同一秒內不變，不閃爍）', () => {
    const far = skyRadarStyle(15), mid = skyRadarStyle(7), near = skyRadarStyle(1), land = skyRadarStyle(0);
    expect(far.alpha).toBeLessThan(mid.alpha);
    expect(mid.alpha).toBeLessThan(near.alpha);
    expect(near.alpha).toBeLessThan(land.alpha);
    expect(far.size).toBeLessThan(near.size);
    expect(skyRadarStyle(40)).toEqual(far);
    expect(skyRadarStyle(6.1)).toEqual(skyRadarStyle(6.9));
    let prev = -1;
    for (let s = 15; s >= 0; s--) { const a = skyRadarStyle(s).alpha; expect(a).toBeGreaterThan(prev); prev = a; }
  });
  it('buildRadarMarks：落點換成船頭朝上座標；範圍外不標、不貼邊', () => {
    const boat = { x: 0, z: 0, h: 0 };
    const marks = buildRadarMarks({ boat, racks: [], me: '', now: 0, pier: { x: 0, z: 0 }, skyDrops: [
      { id: 1, x: 0, z: -20, secs: 3, next: true },
      { id: 2, x: 0, z: -300, secs: 12, next: false },
    ] });
    const sky = marks.filter(m => m.kind === 'skyDrop');
    expect(sky).toHaveLength(1);
    expect(sky[0].x).toBeCloseTo(0); expect(sky[0].y).toBeCloseTo(-20);
    expect(sky[0].secs).toBe(3); expect(sky[0].next).toBe(true); expect(sky[0].clamped).toBe(false);
    expect(buildRadarMarks({ boat, racks: [], me: '', now: 0, pier: { x: 0, z: 0 } }).some(m => m.kind === 'skyDrop')).toBe(false);
  });
});


describe('巨物天降：連續掉落（滾動排程）', () => {
  /** 每 1.5 秒一條，從開始後 70 秒起，共 10 條 */
  function rain(): SkyDropState {
    const mk = (id: number, landIn: number, x: number, z: number) => ({ id, landIn, x, z, sp: 'kajiki', state: 'wait' });
    return normSkyDrop(wire({ drops: Array.from({ length: 10 }, (_, i) => mk(i + 1, 70_000 + i * 1_500, -120 + i * 8, -40 + i * 9)) }), NOW)!;
  }
  it('add 事件：把新排的魚加進來、依落地時間排序、同 id 不重複', () => {
    let d: SkyDropState | null = rain();
    const extra = normSkyDrop(wire({ drops: [{ id: 11, landIn: 86_000, x: -60, z: 0, sp: 'maguro', state: 'wait' }, { id: 3, landIn: 71_500, x: 1, z: 1, sp: 'kajiki', state: 'wait' }] }), NOW)!;
    d = applySkyEvt(d, 'add', extra, 0, '');
    expect(d!.fish).toHaveLength(11);
    expect(d!.fish.map(f => f.landAt)).toEqual([...d!.fish.map(f => f.landAt)].sort((a, b) => a - b));
    expect(d!.fish.find(f => f.id === 3)!.x).not.toBe(1);
  });
  it('add 事件：不同場次的不加；沒有進行中的場次就直接採用', () => {
    const cur = rain();
    const other = normSkyDrop(wire({ id: 99, drops: [{ id: 50, landIn: 80_000, x: 0, z: 0, sp: 'kajiki', state: 'wait' }] }), NOW)!;
    expect(applySkyEvt(cur, 'add', other, 0, '')!.fish).toHaveLength(10);
  });
  it('同一時刻有好幾個陰影：每條各自算', () => {
    const d = rain();
    // 第 1 條落地前 3 秒：第 1 條剩 3 秒、第 2 條剩 4.5 秒在 5 秒內，第 3 條剩 6 秒還沒出現
    const t = d.fish[0].landAt - 3_000;
    expect(d.fish.filter(f => skyShadow(f, t).on).map(f => f.id)).toEqual([1, 2]);
  });
  it('接魚：船身碰到的每一條各送一次，送過的不再送', () => {
    const d = rain();
    const t = d.fish[0].landAt;
    const boat = { id: 0, x: d.fish[0].x, z: d.fish[0].z, h: 0 };
    expect(skyClaimPicks(d, t, boat, new Set()).map(f => f.id)).toEqual([1]);
    expect(skyClaimPicks(d, t, boat, new Set([1]))).toEqual([]);
    d.fish[1].x = d.fish[0].x + 3; d.fish[1].z = d.fish[0].z;
    // 第 2 條要等它自己落地才能送
    expect(skyClaimPicks(d, d.fish[1].landAt, boat, new Set([1])).map(f => f.id)).toEqual([2]);
  });
  it('接魚：被別人接走的那條不再送', () => {
    const d = rain();
    d.fish[0].state = 'caught';
    expect(skyClaimPicks(d, d.fish[0].landAt, { id: 0, x: d.fish[0].x, z: d.fish[0].z, h: 0 }, new Set())).toEqual([]);
  });
});
