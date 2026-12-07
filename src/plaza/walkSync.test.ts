import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { plazaSyncMoving, remoteWalkOn, syncWalkSpeed, WALK_SYNC_SPD, REMOTE_WALK_ON, REMOTE_WALK_OFF } from './walkSync';

describe('發送端：Sync 的 moving 依實際位移，不是搖桿', () => {
  it('站著走路（速度超過門檻）才送 moving', () => {
    expect(plazaSyncMoving({ speed: 0 })).toBe(false);
    expect(plazaSyncMoving({ speed: WALK_SYNC_SPD })).toBe(false);
    expect(plazaSyncMoving({ speed: WALK_SYNC_SPD + 0.01 })).toBe(true);
    expect(plazaSyncMoving({ speed: 1.2 })).toBe(true);
  });
  it('搖桿按著但人沒動（釣魚時本地角色其實沒走）：不送走路', () => {
    expect(plazaSyncMoving({ speed: 0, fishing: true })).toBe(false);
    expect(plazaSyncMoving({ speed: 1.2, fishing: true })).toBe(false);
  });
  it('拋竿、等待、收線、船上與岸邊各種釣魚都不送走路', () => {
    expect(plazaSyncMoving({ speed: 1.2, fishing: true, mounted: false })).toBe(false);
    expect(plazaSyncMoving({ speed: 1.2, fishing: true, mounted: true })).toBe(false);
  });
  it('坐下或在船上／水裡（座標跟著船走）不送走路', () => {
    expect(plazaSyncMoving({ speed: 1.2, seated: true })).toBe(false);
    expect(plazaSyncMoving({ speed: 3, mounted: true })).toBe(false);
  });
  it('沒在釣魚的正常走路不受影響', () => {
    expect(plazaSyncMoving({ speed: 1.2, fishing: false, seated: false, mounted: false })).toBe(true);
  });
});

describe('接收端：對方在釣魚就不播走路（舊版送來 moving 也有效）', () => {
  it('舊版客戶端釣魚中仍送 moving＝true、位移也幾乎為 0：不播走路', () => {
    expect(remoteWalkOn({ fishing: true, moveSp: 0, flagged: true, prev: false })).toBe(false);
    expect(remoteWalkOn({ fishing: true, moveSp: 0, flagged: true, prev: true })).toBe(false);
    expect(remoteWalkOn({ fishing: true, moveSp: 1.5, flagged: true, prev: true })).toBe(false);
  });
  it('沒在釣魚、旗標或速度達標：照常播走路', () => {
    expect(remoteWalkOn({ fishing: false, moveSp: 0, flagged: true, prev: false })).toBe(true);
    expect(remoteWalkOn({ fishing: false, moveSp: REMOTE_WALK_ON + 0.01, flagged: false, prev: false })).toBe(true);
    expect(remoteWalkOn({ fishing: false, moveSp: 1.2, flagged: false, prev: false })).toBe(true);
  });
  it('沒在釣魚、速度低於門檻且沒有旗標：站著', () => {
    expect(remoteWalkOn({ fishing: false, moveSp: 0, flagged: false, prev: false })).toBe(false);
    expect(remoteWalkOn({ fishing: false, moveSp: REMOTE_WALK_ON, flagged: false, prev: false })).toBe(false);
  });
  it('遲滯：已經在走時，速度掉到下限之前還繼續走', () => {
    expect(remoteWalkOn({ moveSp: REMOTE_WALK_OFF + 0.01, flagged: false, prev: true })).toBe(true);
    expect(remoteWalkOn({ moveSp: REMOTE_WALK_OFF, flagged: false, prev: true })).toBe(false);
  });
  it('坐下、蹲、躺：不播走路', () => {
    expect(remoteWalkOn({ seated: true, moveSp: 1, flagged: true, prev: true })).toBe(false);
    expect(remoteWalkOn({ posed: true, moveSp: 1, flagged: true, prev: true })).toBe(false);
  });
  it('釣完之後，正常走路恢復', () => {
    expect(remoteWalkOn({ fishing: false, moveSp: 1.2, flagged: true, prev: false })).toBe(true);
  });
});

describe('實際位移速度', () => {
  it('兩次採樣算出水平速度；間隔太短、太長或瞬間跳很遠都不算走路', () => {
    const a = syncWalkSpeed(null, 0, 0, 1000);
    expect(a.speed).toBe(0);
    const b = syncWalkSpeed(a.samp, 0.12, 0, 1100); // 0.1 秒走 0.12 m＝1.2 m/s
    expect(b.speed).toBeCloseTo(1.2, 5);
    expect(syncWalkSpeed(b.samp, 0.13, 0, 1110).speed).toBe(0); // 10ms 太短
    expect(syncWalkSpeed(b.samp, 0.12, 0, 2100).speed).toBe(0); // 1s 太長
    expect(syncWalkSpeed(b.samp, 20, 0, 1200).speed).toBe(0); // 瞬間跳超過 3 m
  });
});

describe('接線：釣魚接收端與發送端都改到判斷函式', () => {
  it('worldView 用 remoteWalkOn，釣魚中（fishPosts）不播走路', () => {
    const s = readFileSync(new URL('./worldView.ts', import.meta.url), 'utf8');
    expect(s).toMatch(/const fishing = fishPosts\.has\(r\.connId\)/);
    expect(s).toMatch(/remoteWalkOn\(\{ seated: !!r\.seated, fishing, posed, moveSp, flagged: !!r\.moving/);
  });
  it('session Sync 的 moving 用實際速度與 plazaSyncMoving，不用搖桿 getMoving', () => {
    const s = readFileSync(new URL('./session.ts', import.meta.url), 'utf8');
    expect(s).toMatch(/plazaSyncMoving\(\{/);
    expect(s).toMatch(/fishing: !!deps\.getFishing/);
    expect(s).toMatch(/speed: syncWalkSpeed\(/);
    expect(s).not.toMatch(/const moving = !seated && deps\.getMoving\(\)/);
  });
  it('船上遠端釣魚姿勢不再另外播走路循環', () => {
    const s = readFileSync(new URL('./boats/plazaBoats.ts', import.meta.url), 'utf8');
    const fn = s.slice(s.indexOf('function poseFisher'), s.indexOf('function poseFisher') + 800);
    expect(fn).not.toMatch(/posePlazaWalkCycle/);
  });
});
