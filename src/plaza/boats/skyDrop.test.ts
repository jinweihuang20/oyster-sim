import { describe, expect, it } from 'vitest';
import {
  SKY_DROP, applySkyEvt, normSkyDrop, skyClaimErrText, skyClaimPick, skyClaimPicks, skyCountdown, skyExpire, skyFallU, skyHudText, skyPhaseAt,
  skyRadarDrops, skyRadarStyle, skyRingHit, skyRingOn, type SkyDropState,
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

describe('巨物天降：落點圈與倒數', () => {
  it('圈在落地前 5 秒才出現，落地後收掉', () => {
    const f = st().fish[0];
    expect(SKY_DROP.ringShowMs).toBe(5_000);
    expect(skyRingOn(f, f.landAt - 5_001)).toBe(false);
    expect(skyRingOn(f, f.landAt - 5_000)).toBe(true);
    expect(skyRingOn(f, f.landAt)).toBe(true);
    expect(skyRingOn(f, f.landAt + 1)).toBe(false);
    expect(skyCountdown(f, f.landAt - 4_200)).toBe(5);
    expect(skyCountdown(f, f.landAt - 1)).toBe(1);
    expect(skyCountdown(f, f.landAt + 500)).toBe(0);
  });
  it('被接走的那條圈立刻不見', () => {
    const f = st().fish[0];
    f.state = 'caught';
    expect(skyRingOn(f, f.landAt - 1000)).toBe(false);
  });
  it('掉落動畫只在落地前 1.2 秒', () => {
    const f = st().fish[0];
    expect(skyFallU(f, f.landAt - 1_300)).toBe(-1);
    expect(skyFallU(f, f.landAt - 1_200)).toBe(0);
    expect(skyFallU(f, f.landAt)).toBe(1);
    expect(skyFallU(f, f.landAt + 10)).toBe(-1);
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
  it('預告中也至少標下一條（就算還有 70 秒）', () => {
    const r = skyRadarDrops(st(), NOW);
    expect(r.map(x => x.id)).toEqual([11]);
    expect(r[0].next).toBe(true);
    expect(r[0].secs).toBe(70);
  });
  it('15 秒內的全部標，超過 15 秒的（下一條除外）不標', () => {
    const d = st();
    // NOW+68s：11 剩 2 秒、12 剩 14 秒、13 剩 27 秒
    const r = skyRadarDrops(d, NOW + 68_000);
    expect(r.map(x => [x.id, x.secs, x.next])).toEqual([[11, 2, true], [12, 14, false]]);
  });
  it('被接走或落海的立刻移除，下一條補上', () => {
    const d = st();
    d.fish[0].state = 'caught';
    expect(skyRadarDrops(d, NOW + 68_000).map(x => x.id)).toEqual([12]);
    d.fish[1].state = 'miss';
    expect(skyRadarDrops(d, NOW + 68_000).map(x => x.id)).toEqual([13]);
  });
  it('已落地的不標；整場結束後不標', () => {
    const d = st();
    expect(skyRadarDrops(d, d.fish[0].landAt + 1).map(x => x.id)).toEqual([12]);
    expect(skyRadarDrops(d, d.endAt)).toEqual([]);
    expect(skyRadarDrops(null, NOW)).toEqual([]);
  });
  it('樣式：越接近落地越大、越不透明；只看整數秒（同一秒內不變，不閃爍）', () => {
    const far = skyRadarStyle(15), mid = skyRadarStyle(7), near = skyRadarStyle(1), land = skyRadarStyle(0);
    expect(far.alpha).toBeLessThan(mid.alpha);
    expect(mid.alpha).toBeLessThan(near.alpha);
    expect(near.alpha).toBeLessThan(land.alpha);
    expect(far.size).toBeLessThan(near.size);
    expect(skyRadarStyle(40)).toEqual(far);
    // 同一秒內（6.1 秒與 6.9 秒都算 7）樣式一樣
    expect(skyRadarStyle(6.1)).toEqual(skyRadarStyle(6.9));
    let prev = -1;
    for (let s = 15; s >= 0; s--) { const a = skyRadarStyle(s).alpha; expect(a).toBeGreaterThan(prev); prev = a; }
  });
  it('buildRadarMarks：落點換成船頭朝上座標，太遠貼邊', () => {
    const boat = { x: 0, z: 0, h: 0 };
    const marks = buildRadarMarks({ boat, racks: [], me: '', now: 0, pier: { x: 0, z: 0 }, skyDrops: [
      { id: 1, x: 0, z: -20, secs: 3, next: true },
      { id: 2, x: 0, z: -300, secs: 12, next: false },
    ] });
    const sky = marks.filter(m => m.kind === 'skyDrop');
    expect(sky).toHaveLength(2);
    // 正前方 20 m：雷達 y=-20
    expect(sky[0].x).toBeCloseTo(0); expect(sky[0].y).toBeCloseTo(-20);
    expect(sky[0].secs).toBe(3); expect(sky[0].next).toBe(true); expect(sky[0].clamped).toBe(false);
    expect(sky[1].clamped).toBe(true);
    expect(buildRadarMarks({ boat, racks: [], me: '', now: 0, pier: { x: 0, z: 0 } }).some(m => m.kind === 'skyDrop')).toBe(false);
  });
});

describe('巨物天降：同一批多條', () => {
  /** 三批：第一批 3 條同時（NOW+70s）、第二批 2 條（NOW+75s）、第三批 3 條（NOW+81s）、第四批 2 條（NOW+86s） */
  function batched(): SkyDropState {
    const mk = (id: number, landIn: number, x: number, z: number, state = 'wait') => ({ id, landIn, x, z, sp: 'kajiki', state });
    return normSkyDrop(wire({
      drops: [
        mk(1, 70_000, -85, 8), mk(2, 70_000, -70, 8), mk(3, 70_000, -78, 22),
        mk(4, 75_000, -84, 4), mk(5, 75_000, -68, 16),
        mk(6, 81_000, -86, 12), mk(7, 81_000, -71, 2), mk(8, 81_000, -76, 20),
        mk(9, 86_000, -82, 6), mk(10, 86_000, -66, 10),
      ],
    }), NOW)!;
  }
  it('雷達：預告中下一批的 3 條都標（都算 next）', () => {
    const r = skyRadarDrops(batched(), NOW);
    expect(r.map(x => x.id)).toEqual([1, 2, 3]);
    expect(r.every(x => x.next)).toBe(true);
  });
  it('雷達：15 秒內的全部標，超過 8 個只留最快落地的 8 個', () => {
    const d = batched();
    // 全部 10 條都在 15 秒外？ NOW+70s 才第一批：在 NOW+69s 看，第一批剩 1 秒、第四批剩 17 秒
    const all = skyRadarDrops(d, NOW + 69_000, 15_000, 99);
    expect(all.map(x => x.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const capped = skyRadarDrops(d, NOW + 69_000);
    expect(SKY_DROP.radarMax).toBe(8);
    expect(capped).toHaveLength(8);
    expect(capped.map(x => x.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
  it('雷達：下一批超過 15 秒時，整批都標（不受 15 秒限制）', () => {
    const r = skyRadarDrops(batched(), NOW + 10_000);
    expect(r.map(x => x.id)).toEqual([1, 2, 3]);
  });
  it('雷達：同一批被接走的那條立刻移除，其他條留著', () => {
    const d = batched();
    d.fish[1].state = 'caught';
    expect(skyRadarDrops(d, NOW).map(x => x.id)).toEqual([1, 3]);
    d.fish[0].state = 'miss'; d.fish[2].state = 'caught';
    // 第一批都沒了：下一批（4、5）變成 next
    const r = skyRadarDrops(d, NOW);
    expect(r.map(x => x.id)).toEqual([4, 5]);
    expect(r.every(x => x.next)).toBe(true);
  });
  it('水面圈：同一批 3 條同時出現各自的圈與倒數', () => {
    const d = batched();
    const t = NOW + 70_000 - 3_000;
    expect(d.fish.filter(f => skyRingOn(f, t)).map(f => f.id)).toEqual([1, 2, 3]);
    // 第二批在第一批落地前 0 秒不會出現？第二批 75s，落地前 5 秒＝70s，跟第一批落地同時
    expect(d.fish.filter(f => skyRingOn(f, NOW + 70_000)).map(f => f.id)).toEqual([1, 2, 3, 4, 5]);
  });
  it('接魚：同一批船身碰到的每一條各送一次（各自 id），送過的不再送', () => {
    const d = batched();
    const t = NOW + 70_000;
    // 船在第 1 條上
    const boat = { id: 0, x: -85, z: 8, h: 0 };
    expect(skyClaimPicks(d, t, boat, new Set()).map(f => f.id)).toEqual([1]);
    expect(skyClaimPicks(d, t, boat, new Set([1]))).toEqual([]);
    // 同時碰到兩條（把第 2 條搬到第 1 條旁邊 3 m，模擬真的碰到兩個圈）
    d.fish[1].x = -82; d.fish[1].z = 8;
    expect(skyClaimPicks(d, t, boat, new Set()).map(f => f.id)).toEqual([1, 2]);
    expect(skyClaimPicks(d, t, boat, new Set([1])).map(f => f.id)).toEqual([2]);
    // 15 m 外的第 3 條碰不到
    expect(skyClaimPicks(d, t, boat, new Set()).some(f => f.id === 3)).toBe(false);
  });
  it('接魚：同一批裡被別人接走的那條不再送，其他條照送', () => {
    const d = batched();
    d.fish[0].state = 'caught';
    d.fish[1].x = -82; d.fish[1].z = 8;
    expect(skyClaimPicks(d, NOW + 70_000, { id: 0, x: -85, z: 8, h: 0 }, new Set()).map(f => f.id)).toEqual([2]);
  });
});
