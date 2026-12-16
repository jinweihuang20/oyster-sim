import { describe, expect, it } from 'vitest';
import {
  SKY_DROP, applySkyEvt, normSkyDrop, skyCanPull, skyFallFishOf, skyHudText, skyMyProgress, skyOtherPulls, skyPhaseAt, skyPullBtnVisible, skyPullErrText,
  skyRadarMarks, skyShadow, skyShadowSize, skyStruggleText, type SkyDropState,
  skyFightOn, skySharedRun, skyFishRunPose, skyPullDist, skyPullBlock, skyMyPull, skyReconcile, skyInputDue, skyFightEndMsg, SKY_FAR_HINT,
} from './skyDrop';
import { BIG, reachHalf } from './boatLogic';
import { FISH, newFight, stepFight, fishPower } from './fishLogic';

const NOW = 1_000_000;
function wire(extra: Record<string, unknown> = {}) {
  return {
    id: 3, phase: 'on', stage: 'float', round: 1, startIn: -60_000, endIn: 7 * 60_000, minutes: 8, place: '整片海面',
    fishId: 9, sp: 'jinbei', kg: 120, x: -100, z: 20, landIn: 0, sinkIn: 50_000, struggle: 'none', struggleIn: 3000,
    carryConn: '', carryBoat: -1, carryNick: '', goalX: -54, goalZ: 0, goalR: 4, ver: 7, pulls: [],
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
  it('公告／落下中標落點；浮著標魚；護送中標載魚船與交貨點；落下中、浮著時不標交貨點', () => {
    expect(skyRadarMarks(st({ stage: 'drop', landIn: 7_000 }), NOW, null).map(m => m.kind)).toEqual(['drop']);
    expect(skyRadarMarks(st({ stage: 'drop', landIn: 7_000 }), NOW, null)[0].secs).toBe(7);
    expect(skyRadarMarks(st(), NOW, null).map(m => m.kind)).toEqual(['fish']);
    const c = skyRadarMarks(st({ stage: 'carry', carryBoat: 2 }), NOW, { x: -70, z: 5 });
    expect(c.map(m => m.kind)).toEqual(['carrier', 'goal']);
    expect(c[0].x).toBe(-70);
    expect(skyRadarMarks(st({ stage: 'idle' }), NOW, null)).toEqual([]);
    expect(skyRadarMarks(st({ startIn: 30_000 }), NOW, null)).toEqual([]);
    expect(skyRadarMarks(null, NOW, null)).toEqual([]);
  });
});

describe('搶巨物拉扯（v8）：資料與退回', () => {
  it('v8 伺服器帶拉扯欄位；舊伺服器（v7）沒有＝0，退回按住拉', () => {
    const d = st({ ver: 8, fightMs: 5500, power: 1, runGraceMs: 350, pulls: [{ connId: 'a', boat: 1, nick: 'A', p: 0.4, holding: true, prog: 0.4, ten: 0.7, run: -1, runIn: 900, nextRun: 1, reel: true }] });
    expect(skyFightOn(d)).toBe(true);
    expect(d.fightMs).toBe(5500); expect(d.power).toBe(1); expect(d.runGraceMs).toBe(350);
    expect(d.pulls[0]).toMatchObject({ prog: 0.4, ten: 0.7, run: -1, runIn: 900, nextRun: 1, reel: true });
    const old = st({ pulls: [{ connId: 'a', boat: 1, nick: 'A', p: 0.4, holding: true }] });
    expect(skyFightOn(old)).toBe(false);
    expect(old.fightMs).toBe(0);
    expect(old.pulls[0]).toMatchObject({ prog: 0, ten: 0, run: 0, runIn: 0, nextRun: 0, reel: false });
    expect(SKY_DROP.ver).toBe(8);
    expect(skyMyPull(d, 'a')?.run).toBe(-1);
    expect(skyMyPull(d, 'b')).toBeNull();
  });
  it('拉扯模式不再有舊的掙扎提示', () => {
    expect(skyStruggleText(st({ ver: 8, struggle: 'on' }))).toBe('');
    expect(skyStruggleText(st({ ver: 7, struggle: 'on' }))).not.toBe('');
  });
  it('對帳：差一點往伺服器拉近 35%，差很多直接用伺服器的', () => {
    const a = skyReconcile({ prog: 0.5, ten: 0.5 }, { prog: 0.55, ten: 0.6 });
    expect(a.prog).toBeCloseTo(0.5175, 4); expect(a.ten).toBeCloseTo(0.535, 4);
    const b = skyReconcile({ prog: 0.5, ten: 0.2 }, { prog: 0.8, ten: 0.9 });
    expect(b).toEqual({ prog: 0.8, ten: 0.9 });
  });
  it('輸入：有變化最快每 80 毫秒送一次，沒變每 400 毫秒保持一次', () => {
    expect(skyInputDue(null, { reel: true, dir: 0 }, 0)).toBe(true);
    const last = { reel: true, dir: 0, at: 1000 };
    expect(skyInputDue(last, { reel: false, dir: 0 }, 1050)).toBe(false);
    expect(skyInputDue(last, { reel: false, dir: 0 }, 1080)).toBe(true);
    expect(skyInputDue(last, { reel: true, dir: 0 }, 1399)).toBe(false);
    expect(skyInputDue(last, { reel: true, dir: 0 }, 1400)).toBe(true);
  });
  it('結束提示：國語、沒有 emoji', () => {
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    for (const k of ['snap', 'unhook', 'far', 'fast']) { const m = skyFightEndMsg(k); expect(m).not.toBe(''); expect(m).not.toMatch(emoji); }
    expect(skyFightEndMsg('landed')).toBe('');
  });
  it('巨物用一般釣魚的拉扯公式：正常一放一收＋反拉，約 6～10 秒拉上來（伺服器 SkyFightMs＝5500）', () => {
    let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const power = fishPower(300, 3);
    expect(power).toBeGreaterThan(0.9);
    let tot = 0; const n = 20;
    for (let i = 0; i < n; i++) {
      const f = newFight(power, 5500, true); let reel = true, t = 0;
      for (; t < 30; t += 0.05) {
        if (reel && f.ten > 0.9) reel = false; else if (!reel && f.ten < 0.6) reel = true;
        if (stepFight(f, reel, -f.run, 0.05, rnd)) break;
      }
      tot += t;
    }
    expect(tot / n).toBeGreaterThan(6); expect(tot / n).toBeLessThan(10);
    expect(FISH.snapT).toBe(0.95); expect(FISH.snapS).toBe(0.35);
  });
});

describe('搶巨物：可拉距離（跟伺服器同一套量法，客戶端比較嚴）', () => {
  const f = (x = 0, z = 0) => st({ ver: 8, x, z });
  it('膠筏量船中心；大船量船軸（頭尾各短一個膠筏半長）', () => {
    expect(skyPullDist({ x: 7, z: 0 }, { x: 0, z: 0, h: 0, id: 0 })).toBeCloseTo(7, 5);
    const L = reachHalf(BIG.id);
    expect(L).toBeGreaterThan(0);
    // h＝0 船頭朝 -z：魚在船頭前 5＋L 公尺 → 船軸距離 5 m（以前量船中心＝5＋L，大船在頭尾會被誤判太遠）
    expect(skyPullDist({ x: 0, z: -(5 + L) }, { x: 0, z: 0, h: 0, id: BIG.id })).toBeCloseTo(5, 5);
    expect(skyCanPull(f(0, -(5.5 + L)), { x: 0, z: 0, h: 0, id: BIG.id })).toBe(true);
  });
  it('開始拉 6 m、拉著 7.1 m，都比伺服器的 7.5 m 嚴；按鈕 10 m 內出現', () => {
    const boat = (x: number, v = 0) => ({ x, z: 0, h: 0, id: 0, v });
    expect(SKY_DROP.pullR).toBe(6);
    expect(SKY_DROP.keepR).toBeLessThan(SKY_DROP.pullR + SKY_DROP.srvGraceM);
    expect(skyCanPull(f(), boat(5.9))).toBe(true);
    expect(skyPullBlock(f(), boat(6.3))).toBe('far');
    expect(skyCanPull(f(), boat(6.3), true)).toBe(true);
    expect(skyCanPull(f(), boat(7.2), true)).toBe(false);
    // 以前的 bug：客戶端用 7.5 m（跟伺服器寬限一樣），船位稍晚到伺服器就被判太遠；按鈕 14 m 就出現但超過 7.5 m 按了沒反應
    expect(skyPullBtnVisible(f(), boat(9.9))).toBe(true);
    expect(skyPullBtnVisible(f(), boat(10.5))).toBe(false);
    expect(skyPullBlock(f(), boat(3, 3))).toBe('fast');
    expect(skyPullErrText('far')).toBe(SKY_FAR_HINT);
  });
});

describe('搶巨物：同一輪共用一串魚衝方向', () => {
  const pulls = [
    { connId: 'a', boat: 1, nick: 'A', p: 0.3, holding: true, prog: 0.3, ten: 0.5, run: -1, runIn: 700, nextRun: 1, reel: true },
    { connId: 'b', boat: 2, nick: 'B', p: 0.2, holding: true, prog: 0.2, ten: 0.4, run: -1, runIn: 700, nextRun: 1, reel: false },
    { connId: 'c', boat: 3, nick: 'C', p: 0.1, holding: false, prog: 0, ten: 0, run: 0, runIn: 0, nextRun: 0, reel: false },
  ];
  it('自己掛著線用自己的；旁觀或沒掛線的人用任何一位掛線者的（伺服器給的都一樣）', () => {
    const d = st({ ver: 8, pulls });
    expect(skySharedRun(d, 'a')).toEqual({ active: true, run: -1, runIn: 700, nextRun: 1 });
    expect(skySharedRun(d, 'b')).toEqual(skySharedRun(d, 'a'));
    expect(skySharedRun(d, 'c')).toEqual(skySharedRun(d, 'a'));
    expect(skySharedRun(d, '')).toEqual(skySharedRun(d, 'a'));
  });
  it('沒有人掛線、魚不在海面、或沒有活動＝沒在衝', () => {
    expect(skySharedRun(st({ ver: 8, pulls: [pulls[2]] }), 'c').active).toBe(false);
    expect(skySharedRun(st({ ver: 8, stage: 'carry', pulls }), 'a').active).toBe(false);
    expect(skySharedRun(null).active).toBe(false);
  });
  it('巨物姿勢：往衝的方向轉頭並偏過去，頭轉的方向跟偏移同一邊；不衝或沒人拉回正', () => {
    const r = skyFishRunPose(1, true), l = skyFishRunPose(-1, true);
    expect(r.dz).toBeGreaterThan(0); expect(l.dz).toBe(-r.dz);
    // 魚頭朝 +x，繞 y 轉 θ 後頭的 z 分量是 -sinθ：yaw 的正負要讓頭朝 dz 那一邊
    expect(-Math.sin(r.yaw)).toBeGreaterThan(0);
    expect(-Math.sin(l.yaw)).toBeLessThan(0);
    expect(Math.abs(r.yaw)).toBeLessThan(1);
    expect(skyFishRunPose(0, true)).toEqual({ yaw: 0, dz: 0 });
    expect(skyFishRunPose(1, false)).toEqual({ yaw: 0, dz: 0 });
  });
});
