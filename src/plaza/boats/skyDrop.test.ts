import { describe, expect, it } from 'vitest';
import {
  SKY_DROP, applySkyEvt, normSkyDrop, skyCanPull, skyFallFishOf, skyHudText, skyMyProgress, skyOtherPulls, skyPhaseAt, skyPullBtnVisible, skyPullErrText,
  skyRadarMarks, skyShadow, skyShadowSize, skyStruggleText, type SkyDropState,
} from './skyDrop';

const NOW = 1_000_000;
function wire(extra: Record<string, unknown> = {}) {
  return {
    id: 3, phase: 'on', stage: 'float', round: 1, startIn: -60_000, endIn: 7 * 60_000, minutes: 8, place: '整片海面',
    fishId: 9, sp: 'jinbei', kg: 120, x: -100, z: 20, landIn: 0, sinkIn: 50_000, struggle: 'none', struggleIn: 3000,
    carryConn: '', carryBoat: -1, carryNick: '', goalX: -54, goalZ: 0, goalR: 8, ver: 7, pulls: [],
    ...extra,
  };
}
const st = (extra: Record<string, unknown> = {}): SkyDropState => normSkyDrop(wire(extra), NOW)!;

describe('搶巨物：資料正規化', () => {
  it('相對時間換成本機時間、進度清單', () => {
    const d = st({ stage: 'drop', landIn: 8_000, pulls: [{ connId: 'a', boat: 1, nick: 'A', p: 0.5, holding: true }] });
    expect(d.landAt).toBe(NOW + 8_000);
    expect(d.endAt).toBe(NOW + 7 * 60_000);
    expect(d.stage).toBe('drop');
    expect(d.pulls[0].p).toBe(0.5);
    expect(d.goalX).toBe(-54);
  });
  it('舊伺服器的連續掉落格式（沒有 stage）或壞資料＝null，不丟例外', () => {
    expect(normSkyDrop({ id: 3, endIn: 1000, drops: [] }, NOW)).toBeNull();
    expect(normSkyDrop(null, NOW)).toBeNull();
    expect(normSkyDrop({ id: 0, stage: 'float', endIn: 1 }, NOW)).toBeNull();
  });
  it('PascalCase 欄位也認得', () => {
    const d = normSkyDrop({ Id: 2, Stage: 'carry', EndIn: 5000, StartIn: -1, CarryBoat: 4, CarryConn: 'x' }, NOW)!;
    expect(d.stage).toBe('carry'); expect(d.carryBoat).toBe(4); expect(d.carryConn).toBe('x');
  });
});

describe('搶巨物：狀態與頂端細條', () => {
  it('預告／進行中文字；結束後沒有', () => {
    expect(skyPhaseAt(st({ startIn: 30_000 }), NOW)).toBe('warn');
    expect(skyHudText(st({ startIn: 30_000 }), NOW)).toBe('搶巨物快開始了30秒後開始');
    expect(skyHudText(st(), NOW)).toBe('搶巨物！剩7分');
    expect(skyPhaseAt(st(), NOW + 7 * 60_000 + 91_000)).toBe('over');
  });
  it('事件：upd 整份換掉；end 收掉', () => {
    const a = st();
    const b = st({ stage: 'carry', carryConn: 'a' });
    expect(applySkyEvt(a, 'upd', b)!.stage).toBe('carry');
    expect(applySkyEvt(a, 'end', null)).toBeNull();
  });
});

describe('搶巨物：落下與陰影', () => {
  it('只有 drop 階段有落下的魚', () => {
    expect(skyFallFishOf(st())).toBeNull();
    expect(skyFallFishOf(st({ stage: 'drop', landIn: 4_000 }))!.landAt).toBe(NOW + 4_000);
  });
  it('陰影：落地前 5 秒出現，越高越小越淡，落地前一刻最大最深；橢圓最大尺寸依身長', () => {
    const f = skyFallFishOf(st({ stage: 'drop', landIn: 5_000 }))!;
    expect(skyShadow(f, f.landAt - 5_001).on).toBe(false);
    const far = skyShadow(f, f.landAt - 5_000), land = skyShadow(f, f.landAt);
    expect(far.size).toBeCloseTo(SKY_DROP.shadowSizeFar);
    expect(land.size).toBeCloseTo(1);
    expect(far.alpha).toBeLessThan(land.alpha);
    const m = skyShadowSize(2.2, 1);
    expect(m.halfLong * 2).toBeCloseTo(2.2 * 1.1);
    expect(m.halfShort * 2).toBeCloseTo(2.2 * 0.45);
  });
});

describe('搶巨物：拔河', () => {
  const boat = { x: -100 + 4, z: 20 };
  it('拉按鈕：浮著、坐船、離魚 14 m 內才出現；能拉要在範圍內', () => {
    expect(skyPullBtnVisible(st(), boat)).toBe(true);
    expect(skyPullBtnVisible(st(), { x: -100 + 20, z: 20 })).toBe(false);
    expect(skyPullBtnVisible(st(), null)).toBe(false);
    expect(skyPullBtnVisible(st({ stage: 'carry' }), boat)).toBe(false);
    expect(skyCanPull(st(), boat)).toBe(true);
    expect(skyCanPull(st(), { x: -100 + 12, z: 20 })).toBe(false);
  });
  it('自己的進度與附近其他人的進度（40 m 內）', () => {
    const d = st({ pulls: [{ connId: 'me', boat: 0, nick: 'M', p: 0.4, holding: true }, { connId: 'b', boat: 1, nick: 'B', p: 0.7, holding: true }, { connId: 'c', boat: 2, nick: 'C', p: 0.2, holding: false }] });
    expect(skyMyProgress(d, 'me')).toBe(0.4);
    expect(skyMyProgress(d, 'zz')).toBe(0);
    const boats = [{ id: 0, x: -96, z: 20 }, { id: 1, x: -104, z: 20 }, { id: 2, x: -20, z: 20 }];
    const o = skyOtherPulls(d, 'me', boats, { x: -96, z: 20 });
    expect(o.map(x => x.boat)).toEqual([1]);
  });
  it('掙扎提示文字', () => {
    expect(skyStruggleText(st())).toBe('');
    expect(skyStruggleText(st({ struggle: 'warn' }))).toContain('準備放開');
    expect(skyStruggleText(st({ struggle: 'on' }))).toContain('快放開');
  });
  it('失敗提示：舊版要請更新', () => {
    expect(skyPullErrText('old_client')).toBe('請更新版本才能參加');
    expect(skyPullErrText('weird')).toBe('');
  });
});

describe('搶巨物：雷達', () => {
  it('公告／落下中標落點；浮著標魚；護送中標載魚船；都標交貨圈', () => {
    expect(skyRadarMarks(st({ stage: 'drop', landIn: 7_000 }), NOW, null).map(m => m.kind)).toEqual(['drop', 'goal']);
    expect(skyRadarMarks(st({ stage: 'drop', landIn: 7_000 }), NOW, null)[0].secs).toBe(7);
    expect(skyRadarMarks(st(), NOW, null).map(m => m.kind)).toEqual(['fish', 'goal']);
    const c = skyRadarMarks(st({ stage: 'carry', carryBoat: 2 }), NOW, { x: -70, z: 5 });
    expect(c.map(m => m.kind)).toEqual(['carrier', 'goal']);
    expect(c[0].x).toBe(-70);
    expect(skyRadarMarks(st({ stage: 'idle' }), NOW, null)).toEqual([]);
    expect(skyRadarMarks(st({ startIn: 30_000 }), NOW, null)).toEqual([]);
    expect(skyRadarMarks(null, NOW, null)).toEqual([]);
  });
});
