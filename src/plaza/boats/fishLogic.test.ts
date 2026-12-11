import { describe, it, expect } from 'vitest';
import { PB, stepPlazaBoat } from './boatLogic';
import { FISH, FishSM, chargePower, castDist, castPoint, yawOf, newLure, stepLure, rhythmOk, lureDepthZone, inDepthZone, LURE_KEYS, newFight, stepFight, trollOk, oysterLeft, taipeiDay, keyboardTrollThr, lureWaitSt, anyPassengerLureWait, TROLL_WAIT_TIP, TROLL_DRIVE_TIP, type LureKey, type LureSt } from './fishLogic';

const run = (sm: FishSM, s: number, inp = { reel: false, jerk: false, dir: 0 }) => { const evs: string[] = []; for (let t = 0; t < s; t += 1 / 60) { const e = sm.tick(1 / 60, inp); if (e) evs.push(e); } return evs; };

describe('釣魚：拋竿', () => {
  it('力道條來回擺、距離 4～24 m、落點在面向前方', () => {
    expect(chargePower(0)).toBe(0);
    expect(chargePower(FISH.chargePeriod / 2)).toBeCloseTo(1);
    expect(chargePower(FISH.chargePeriod)).toBeCloseTo(0);
    expect(castDist(0)).toBe(4); expect(castDist(1)).toBe(24); expect(castDist(9)).toBe(24);
    const p = castPoint(-30, 0, Math.PI / 2, 0.5);
    expect(p.x).toBeCloseTo(-44); expect(p.z).toBeCloseTo(0);
    expect(yawOf(-1, 0)).toBeCloseTo(Math.PI / 2);
  });
  it('拖釣：乘客、米諾／鐵板、船速 0.8～5.5', () => {
    expect(trollOk(1, 'minnow', 2)).toBe(true);
    expect(trollOk(0, 'minnow', 2)).toBe(true); // 駕駛也可拖釣
    expect(trollOk(-1, 'minnow', 2)).toBe(false);
    expect(trollOk(1, 'soft', 2)).toBe(false);
    expect(trollOk(1, 'jig', 5)).toBe(true); // 快拖上限已拉到 5.5
    expect(trollOk(1, 'jig', 6)).toBe(false);
  });
  it('蚵仔肉每天 20 塊，隔天重算', () => {
    const d = taipeiDay(Date.UTC(2026, 10, 25, 20, 0)); // 台北 11/26 04:00
    expect(d).toBe(20261126);
    expect(oysterLeft(d, d, 5)).toBe(15);
    expect(oysterLeft(d, d - 1, 20)).toBe(20);
  });
});

describe('釣魚：狀態機', () => {
  it('垂釣：蓄力 → 拋 → 等 → 小抖 → 沉 → 收竿 → 拉扯 → 上岸', () => {
    const sm = new FishSM(); sm.gear = 'float'; sm.item = 'worm';
    expect(sm.startCharge()).toBe(false); // 還沒進釣魚模式
    sm.enter();
    expect(sm.startCharge()).toBe(true);
    run(sm, FISH.chargePeriod / 2);
    const pw = sm.release()!;
    expect(pw).toBeGreaterThan(0.9);
    expect(sm.phase).toBe('cast');
    sm.castOk(7, castDist(pw));
    expect(sm.phase).toBe('fly');
    run(sm, FISH.flyS + 0.05);
    expect(sm.phase).toBe('wait');
    sm.bite(1000);
    expect(sm.phase).toBe('nibble');
    expect(run(sm, 1.05)).toEqual(['sink']);
    expect(sm.pressReel()).toBe(true);
    expect(sm.phase).toBe('hook');
    sm.hooked(0.3, 2500);
    expect(sm.phase).toBe('fight');
    // 收收停停：張力不爆，幾秒內拉上來
    let ev: string | null = null;
    for (let i = 0; i < 60 * 10 && !ev; i++) ev = sm.tick(1 / 60, { reel: sm.fight!.ten < 0.7, jerk: false, dir: 0 });
    expect(ev).toBe('landed');
    expect(sm.phase).toBe('land');
    sm.reset(); expect(sm.phase).toBe('idle');
  });
  it('沉下去沒收：時間窗過了就 missed', () => {
    const sm = new FishSM(); sm.enter(); sm.startCharge(); sm.release(); sm.castOk(1, 8); run(sm, 1);
    sm.bite(0);
    expect(sm.phase).toBe('sink');
    expect(run(sm, FISH.windowS + 0.5)).toEqual(['missed']);
  });
  it('路亞：收線收到腳邊就 back', () => {
    const sm = new FishSM(); sm.gear = 'lure'; sm.item = 'minnow'; sm.enter(); sm.startCharge(); sm.release(); sm.castOk(1, 10); run(sm, 1);
    expect(sm.lure).not.toBeNull();
    const evs = run(sm, 8, { reel: true, jerk: false, dir: 0 });
    expect(evs).toContain('back');
  });
});

describe('釣魚：路亞節奏', () => {
  const sim = (item: 'minnow' | 'jig' | 'soft' | 'popper', pat: (t: number) => { reel: boolean; jerk: boolean }, s = 6) => {
    const l = newLure(60, item); let t = 0;
    while (t < s) { const p = pat(t); stepLure(l, item, p.reel, p.jerk, 1 / 60); t += 1 / 60; }
    return l;
  };
  const every = (t: number, per: number) => Math.floor(t * 60) % Math.round(per * 60) === 0;
  it('米諾：一直收＋偶爾抽 → 對；只慢慢收 → 不對', () => {
    expect(sim('minnow', t => ({ reel: true, jerk: every(t, 1.2) })).follow).toBe(true);
    expect(sim('minnow', t => ({ reel: Math.floor(t * 2) % 2 === 0, jerk: false })).follow).toBe(false);
  });
  it('軟蟲：先沉、收收停停貼底 → 對；一直狂收 → 不對', () => {
    expect(sim('soft', t => ({ reel: t > 3 && Math.floor(t * 3) % 3 === 0, jerk: false }), 9).follow).toBe(true);
    expect(sim('soft', () => ({ reel: true, jerk: false })).follow).toBe(false);
  });
  it('鐵板：沉下去再抽 → 對；在水面亂收 → 不對', () => {
    expect(sim('jig', t => ({ reel: false, jerk: t > 3 && every(t, 1) }), 8).follow).toBe(true);
    expect(sim('jig', () => ({ reel: true, jerk: false })).follow).toBe(false);
  });
  it('波趴：抽一下停一下 → 對；一直收 → 不對', () => {
    expect(sim('popper', t => ({ reel: false, jerk: every(t, 0.9) })).follow).toBe(true);
    const l = sim('popper', () => ({ reel: true, jerk: false }));
    expect(rhythmOk('popper', l)).toBe(false);
  });
  it('拖釣：自動算對', () => {
    const l = newLure(12, 'jig');
    for (let i = 0; i < 90; i++) stepLure(l, 'jig', false, false, 1 / 60, true);
    expect(l.follow).toBe(true);
  });
});

describe('釣魚：路亞水深區間', () => {
  const zones: Record<LureKey, [number, number]> = {
    popper: [0, 0.12], stickbait: [0, 0.45], trollskirt: [0, 0.45], minnow: [0, 1],
    egi: [0.3, 1], jig: [0.4, 1], slowjig: [0.45, 1], soft: [0.55, 1],
    vib: [0.35, 0.85], tairubber: [0.65, 1], deepcrank: [0.4, 0.8], squidjig: [0.45, 1],
    glowjig: [0.45, 1], flyfish: [0, 0.45], sunjig: [0.45, 1], swimbait: [0.4, 1],
  };
  const good: Record<LureKey, Partial<LureSt>> = {
    popper: { jerk: 1.2, hold: 0 }, stickbait: { spd: 1.5, jerk: 1 }, trollskirt: { spd: 2 },
    minnow: { spd: 2, jerk: 1 }, egi: { jerk: 1, hold: 0, spd: 0.5 }, jig: { jerk: 1, hold: 0 },
    slowjig: { jerk: 1, hold: 0 }, soft: { spd: 0.6, jerk: 0 },
    vib: { spd: 1.5 }, tairubber: { spd: 0.8, jerk: 0 }, deepcrank: { spd: 1.2 }, squidjig: { jerk: 1, hold: 0, spd: 0.5 },
    glowjig: { jerk: 1, hold: 0 }, flyfish: { spd: 2 }, sunjig: { jerk: 1, hold: 0 }, swimbait: { spd: 0.9, jerk: 0 },
  };
  const st = (depth: number, extra: Partial<LureSt> = {}): LureSt => ({ dist: 20, depth, holdS: 0, hold: 0, spd: 0, jerk: 0, okT: 0, follow: false, ...extra });
  it('假餌的 lureDepthZone 跟 rhythmOk 水深門檻同一份，界線含內不含外', () => {
    expect(LURE_KEYS).toHaveLength(16);
    for (const k of LURE_KEYS) {
      const z = lureDepthZone(k);
      expect(z).toEqual({ min: zones[k][0], max: zones[k][1] });
      expect(inDepthZone(k, z.min)).toBe(true);
      expect(inDepthZone(k, z.max)).toBe(true);
      if (z.min > 0) expect(inDepthZone(k, z.min - 1e-6)).toBe(false);
      if (z.max < 1) expect(inDepthZone(k, z.max + 1e-6)).toBe(false);
      expect(rhythmOk(k, st(z.min, good[k]))).toBe(true);
      expect(rhythmOk(k, st(z.max, good[k]))).toBe(true);
      if (z.min > 0) expect(rhythmOk(k, st(z.min - 1e-6, good[k]))).toBe(false);
      if (z.max < 1) expect(rhythmOk(k, st(z.max + 1e-6, good[k]))).toBe(false);
    }
  });
});

describe('釣魚：拉扯張力', () => {

  it('一直按著收線 → 張力爆 → 斷線', () => {
    const f = newFight(0.9, 20000, true); let r = null;
    for (let i = 0; i < 600 && !r; i++) r = stepFight(f, true, 0, 1 / 60, () => 0.9);
    expect(r).toBe('snap');
  });
  it('路亞完全不收 → 張力太低 → 脫鉤；垂釣不會脫鉤', () => {
    const f = newFight(0.5, 8000, true); let r = null;
    for (let i = 0; i < 600 && !r; i++) r = stepFight(f, false, 0, 1 / 60, () => 0.1);
    expect(r).toBe('unhook');
    const g = newFight(0.5, 8000, false); r = null;
    for (let i = 0; i < 600 && !r; i++) r = stepFight(g, false, 0, 1 / 60);
    expect(r).toBeNull();
  });
  it('路亞：搖桿往魚衝的反方向拉比較快拉上來', () => {
    const play = (smart: boolean) => {
      const f = newFight(0.7, 12000, true); let seq = 0; const rnd = () => [0.5, 0.3, 0.9, 0.3][seq++ % 4];
      for (let i = 0; i < 60 * 40; i++) {
        const r = stepFight(f, f.ten < 0.65, smart ? -f.run : f.run, 1 / 60, rnd);
        if (r === 'landed') return f.t;
        if (r) return 999;
      }
      return 999;
    };
    const smart = play(true), dumb = play(false);
    expect(smart).toBeLessThan(30);
    expect(smart).toBeLessThan(dumb);
  });
  it('拉扯時間大約照伺服器給的（最少一半，伺服器擋太快）', () => {
    const f = newFight(0.3, 2500, false); let r = null;
    for (let i = 0; i < 60 * 20 && !r; i++) r = stepFight(f, true, 0, 1 / 60);
    expect(r).toBe('landed');
    expect(f.t * 1000).toBeGreaterThan(2500 / 2);
  });
});


describe('鍵盤拖釣速度（桌機沒有虛擬搖桿）', () => {
  const tooFastV = FISH.tooFastV; // 伺服器 FishTooFastV：超過就沒有魚咬
  const hold = (thr: number, seconds = 3) => {
    const b = { x: -90, z: 20, h: 0, v: 0 };
    for (let i = 0; i < Math.round(seconds * 60); i++) stepPlazaBoat(b, thr, 0, 1 / 60);
    return Math.abs(b.v);
  };

  it('快拖／慢拖落在拖釣範圍，且低於「太快沒魚」', () => {
    expect(FISH.trollCruiseV).toBe(4.8);
    expect(FISH.trollSlowV).toBe(1.5);
    expect(FISH.trollCruiseV).toBeGreaterThanOrEqual(FISH.trollFastV);
    expect(FISH.trollCruiseV).toBeLessThanOrEqual(FISH.trollMaxV);
    expect(FISH.trollSlowV).toBeGreaterThanOrEqual(FISH.trollMinV);
    expect(FISH.trollSlowV).toBeLessThanOrEqual(FISH.trollMaxV);
    expect(FISH.trollCruiseV).toBeLessThan(tooFastV);
    expect(FISH.trollSlowV).toBeLessThan(tooFastV);
    expect(PB.maxSpd).toBeGreaterThan(tooFastV);
  });

  it('鍵盤前進且拖釣中：油門鎖在快拖巡航；按住 Shift 改慢拖 1.5', () => {
    const fast = keyboardTrollThr(1, { joyActive: false, trolling: true, shift: false, maxSpd: PB.maxSpd });
    const slow = keyboardTrollThr(1, { joyActive: false, trolling: true, shift: true, maxSpd: PB.maxSpd });
    expect(fast).toBeCloseTo(FISH.trollCruiseV / PB.maxSpd, 5);
    expect(slow).toBeCloseTo(FISH.trollSlowV / PB.maxSpd, 5);
    expect(hold(fast)).toBeCloseTo(FISH.trollCruiseV, 2);
    expect(hold(slow)).toBeCloseTo(FISH.trollSlowV, 2);
    expect(hold(fast)).toBeGreaterThanOrEqual(FISH.trollFastV);
    expect(hold(fast)).toBeLessThanOrEqual(FISH.trollMaxV);
    expect(trollOk(1, 'trollskirt', hold(fast))).toBe(true);
    expect(trollOk(1, 'flyfish', hold(slow))).toBe(true);
  });

  it('搖桿、沒在拖釣、收線後的倒車／沒油門：行為跟現在一樣', () => {
    expect(keyboardTrollThr(1, { joyActive: true, trolling: true, shift: false })).toBe(1);
    expect(keyboardTrollThr(0.4, { joyActive: true, trolling: true, shift: false })).toBe(0.4);
    expect(keyboardTrollThr(1, { joyActive: false, trolling: false, shift: false })).toBe(1);
    expect(keyboardTrollThr(1, { joyActive: false, trolling: false, shift: true })).toBe(1);
    expect(keyboardTrollThr(0, { joyActive: false, trolling: true, shift: false })).toBe(0);
    expect(keyboardTrollThr(-1, { joyActive: false, trolling: true, shift: false })).toBe(-1);
    expect(hold(1)).toBeCloseTo(PB.maxSpd, 2);
  });

  it('只在路亞等魚時算拖釣中；收線、拉魚不算', () => {
    expect(lureWaitSt(4 | 16)).toBe(true);
    expect(lureWaitSt(4)).toBe(false);
    expect(lureWaitSt(6 | 16)).toBe(false);
    expect(lureWaitSt(5 | 16)).toBe(false);
    expect(lureWaitSt(3 | 16)).toBe(false);
    expect(lureWaitSt(0)).toBe(false);
    const seats = ['driver', 'p1', 'p2', ''];
    expect(anyPassengerLureWait(seats, 'driver', c => c === 'p1' ? (4 | 16) : 0)).toBe(true);
    expect(anyPassengerLureWait(seats, 'driver', c => c === 'p1' ? (6 | 16) : 0)).toBe(false);
    expect(anyPassengerLureWait(seats, 'driver', c => c === 'p1' ? (5 | 16) : 0)).toBe(false);
    expect(anyPassengerLureWait(seats, 'driver', () => 4 | 16)).toBe(true);
    expect(anyPassengerLureWait(['driver', '', '', ''], 'driver', () => 4 | 16)).toBe(false);
    expect(anyPassengerLureWait(seats, 'driver', () => undefined)).toBe(false);
  });

  it('提示說明鍵盤怎麼開，沒有用表情符號', () => {
    expect(TROLL_DRIVE_TIP).toMatch(/按住 W/);
    expect(TROLL_DRIVE_TIP).toMatch(/Shift/);
    expect(TROLL_WAIT_TIP).toMatch(/按住 W/);
    expect(TROLL_WAIT_TIP).toMatch(/Shift/);
    expect(TROLL_WAIT_TIP).toMatch(/搖桿/);
    expect(TROLL_DRIVE_TIP + TROLL_WAIT_TIP).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
  });
});
