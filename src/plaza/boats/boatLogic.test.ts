import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { PB, dockSlot, stepPlazaBoat, pushStatic, pushFromBoat, isHardRam, stepSwim, freePassengerSeat, boatEmpty, distToLand, landSpot, onLand, knockSpot, ramKnockSeats, nightK, hullPts, dockEdge, DOCK_IND_NEAR } from './boatLogic';
import { fishingBusySt, fishPoseCode } from './fishPose';
import { fishingBusyPhase } from './fishLogic';

describe('廣場膠筏', () => {
  it('10 艘排在碼頭兩側（各 5 艘）、不互相重疊、船尾靠碼頭、從碼頭走得到', () => {
    expect(PB.count).toBe(10);
    const s = Array.from({ length: PB.count }, (_, i) => dockSlot(i));
    expect(s.filter(d => d.z < 0).length).toBe(5); expect(s.filter(d => d.z > 0).length).toBe(5);
    // 船身兩個圓（半徑 hullR）：同一側相鄰的船中間至少留 0.8 m
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
      const a = hullPts({ ...s[i], v: 0 }), b = hullPts({ ...s[j], v: 0 });
      for (const p of a) for (const q of b) expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeGreaterThan(PB.hullR * 2 + 0.8);
    }
    for (const d of s) {
      // 從碼頭上最近的一點走得到（上船距離）
      const px = Math.max(PB.pierX1, Math.min(PB.pierX0, d.x)), pz = Math.sign(d.z) * PB.pierHalfW;
      expect(Math.hypot(d.x - px, d.z - pz)).toBeLessThan(PB.boardR);
      // 離岸線夠遠（船身不會被推）
      expect(d.x + PB.hullR).toBeLessThan(PB.shoreX);
    }
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) expect(Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z)).toBeGreaterThan(2.4);
    for (const d of s) {
      expect(d.x).toBeLessThan(PB.pierX0); expect(d.x).toBeGreaterThan(PB.pierX1);
      const b = { ...d, v: 0 }; const before = { x: b.x, z: b.z };
      pushStatic(b); expect(Math.hypot(b.x - before.x, b.z - before.z)).toBeLessThan(0.01);
      // 船尾（+前進的反方向）朝碼頭
      const stern = d.z + Math.cos(d.h) * 2;
      expect(Math.abs(stern)).toBeLessThan(Math.abs(d.z));
    }
  });
  it('開船：油門加速到極速、放開慢慢停', () => {
    const b = { x: -60, z: 20, h: 0, v: 0 };
    for (let i = 0; i < 300; i++) stepPlazaBoat(b, 1, 0, 1 / 60);
    expect(b.v).toBeCloseTo(PB.maxSpd, 1);
    expect(b.z).toBeLessThan(20);
    const v = b.v; for (let i = 0; i < 120; i++) stepPlazaBoat(b, 0, 0, 1 / 60);
    expect(b.v).toBeLessThan(v * 0.7);
  });
  it('撞岸／撞碼頭會被推出去並減速', () => {
    const b = { x: -24.5, z: 20, h: 0, v: 5 };
    expect(pushStatic(b)).toBe(true);
    for (const [px] of hullPts(b)) expect(px).toBeLessThanOrEqual(PB.shoreX - PB.hullR + 1e-6);
    expect(b.v).toBeCloseTo(5 * PB.pierBump);
    const c = { x: -40, z: 0.5, h: Math.PI / 2, v: 3 };
    pushStatic(c);
    expect(Math.abs(c.z)).toBeGreaterThan(PB.pierHalfW);
  });
  it('兩艘相撞：只推開自己，回傳撞擊方向', () => {
    const me = { x: -60, z: 0, h: Math.PI / 2, v: 5 }, o = { x: -61, z: 0, h: Math.PI / 2 };
    const hit = pushFromBoat(me, o);
    expect(hit).not.toBeNull();
    expect(o.x).toBe(-61);
    expect(isHardRam(5)).toBe(true); expect(isHardRam(2)).toBe(false);
  });
  it('游泳慢、游不進碼頭也游不上岸', () => {
    const s = { x: -30, z: 8, h: 0 };
    for (let i = 0; i < 120; i++) stepSwim(s, 1, 0, 1 / 60);
    expect(8 - s.z).toBeCloseTo(PB.swimSpd * 2, 1);
    for (let i = 0; i < 600; i++) stepSwim(s, 1, 0, 1 / 60);
    expect(Math.abs(s.z)).toBeGreaterThan(PB.pierHalfW);
    const t = { x: -25, z: 8, h: -Math.PI / 2, v: 0 };
    for (let i = 0; i < 200; i++) stepSwim(t, 1, 0, 1 / 60);
    expect(t.x).toBeLessThan(PB.shoreX);
  });
  it('上岸點：碼頭或廣場西緣，太遠不行', () => {
    expect(onLand(-30, 0)).toBe(true); expect(onLand(-30, 3)).toBe(false); expect(onLand(-20, 30)).toBe(true);
    const p = landSpot(-40, 3.5)!; expect(p).not.toBeNull(); expect(onLand(p.x, p.z)).toBe(true);
    const q = landSpot(-26, 8)!; expect(q.x).toBeGreaterThan(PB.shoreX);
    expect(landSpot(-80, 30)).toBeNull();
    expect(distToLand(-30, 0)).toBe(0);
  });
  it('座位：駕駛＋最多 3 個乘客', () => {
    expect(freePassengerSeat(['a', '', '', ''])).toBe(1);
    expect(freePassengerSeat(['a', 'b', 'c', 'd'])).toBe(-1);
    expect(boatEmpty(['', '', '', ''])).toBe(true);
  });
  it('落水點在海面範圍內、左右錯開', () => {
    const a = knockSpot({ x: -60, z: 0 }, 1, 0, 0), b = knockSpot({ x: -60, z: 0 }, 1, 0, 1);
    expect(a.z).not.toBeCloseTo(b.z);
    const c = knockSpot({ x: PB.sea.x0, z: PB.sea.z1 }, -1, 0, 3);
    expect(c.x).toBeGreaterThanOrEqual(PB.sea.x0); expect(c.z).toBeLessThanOrEqual(PB.sea.z1);
  });
  it('夜晚程度', () => {
    expect(nightK(12)).toBe(0); expect(nightK(22)).toBe(1); expect(nightK(2)).toBe(1);
    expect(nightK(18.5)).toBeCloseTo(0.5); expect(nightK(5.75)).toBeCloseTo(0.5);
  });
  it('碼頭指示：畫面內又近＝收起；畫面外＝貼邊、避開按鈕', () => {
    const ins = { l: 56, r: 56, t: 92, b: 150 }, W = 844, H = 390;
    expect(dockEdge(0.1, 0, false, W, H, 20, ins)).toBeNull();
    // 就在旁邊：碼頭在畫面外也收起
    expect(dockEdge(0, -1.4, false, W, H, 4, ins)).toBeNull();
    // 看得到但很遠：還是指著
    const far = dockEdge(0.1, 0, false, W, H, DOCK_IND_NEAR + 30, ins)!;
    expect(far.deg).toBe(90); expect(far.edge).toBe(false);
    // 在右邊畫面外：貼右緣、箭頭朝右
    const r = dockEdge(3, 0, false, W, H, 80, ins)!;
    expect(r.x).toBeCloseTo(W - ins.r); expect(Math.abs(r.deg)).toBeLessThan(30);
    // 在鏡頭正後方：貼左右邊（不擺在畫面正下方蓋住自己的船）
    const b = dockEdge(0.3, 0, true, W, H, 80, ins)!;
    expect(b.x === ins.l || b.x === W - ins.r).toBe(true); expect(Math.abs(b.deg) < 30 || Math.abs(b.deg) > 150).toBe(true);
    // 角落避讓：左下搖桿區
    const c = dockEdge(-3, -3, false, W, H, 80, { ...ins, bl: [190, 150] })!;
    expect(c.y).toBeLessThanOrEqual(H - 150 + 0.01);
    // 不論哪個方向都在避讓框裡
    for (let a = 0; a < Math.PI * 2; a += 0.3) {
      const e = dockEdge(Math.cos(a) * 4, Math.sin(a) * 4, a > 3, W, H, 100, ins)!;
      expect(e.x).toBeGreaterThanOrEqual(ins.l - 0.01); expect(e.x).toBeLessThanOrEqual(W - ins.r + 0.01);
      expect(e.y).toBeGreaterThanOrEqual(ins.t - 0.01); expect(e.y).toBeLessThanOrEqual(H - ins.b + 0.01);
    }
  });
});

import { avoidBoxes } from './boatLogic';
describe('碼頭指示避開按鈕', () => {
  const W = 390, H = 844, sz = { hw: 30, up: 24, down: 42 };
  it('沒重疊不動；壓到右下按鈕就推出去，推完不再碰到任何一顆', () => {
    expect(avoidBoxes(100, 100, W, H, [{ l: 260, t: 500, r: 372, b: 548 }])).toEqual({ x: 100, y: 100 });
    const boxes = [{ l: 260, t: 500, r: 372, b: 548 }, { l: 250, t: 440, r: 372, b: 488 }, { l: 280, t: 630, r: 372, b: 676 }];
    const p = avoidBoxes(350, 470, W, H, boxes);
    for (const q of boxes) {
      const hit = p.x > q.l - sz.hw && p.x < q.r + sz.hw && p.y > q.t - sz.down && p.y < q.b + sz.up;
      expect(hit).toBe(false);
    }
    expect(p.x).toBeGreaterThanOrEqual(sz.hw); expect(p.x).toBeLessThanOrEqual(W - sz.hw);
  });
});

describe('撞船：釣魚中不會落海（t2221u）', () => {
  const boat = { x: -60, z: 0, h: 0 };
  it('沒在釣魚的人照舊被甩出去，釣魚中（已拋竿／等魚／收線／拉魚）會留下', () => {
    const seats = ['drv', 'pax', 'fish', ''];
    const busy = new Set(['fish']);
    const k = ramKnockSeats(seats, boat, 1, 0, c => busy.has(c));
    expect(k.map(x => x.connId)).toEqual(['drv', 'pax']);
    expect(k[0]).toEqual({ connId: 'drv', ...knockSpot(boat, 1, 0, 0), h: 0 });
    const none = ramKnockSeats(seats, boat, 1, 0, () => false);
    expect(none.map(x => x.connId)).toEqual(['drv', 'pax', 'fish']);
    const allFish = ramKnockSeats(seats, boat, 1, 0, c => c === 'drv' || c === 'pax' || c === 'fish');
    expect(allFish).toEqual([]);
  });
  it('姿勢代碼／自己的階段：甩竿到拉魚算釣魚中，拿竿、蓄力、秀漁獲不算', () => {
    expect(fishingBusySt(fishPoseCode('cast', false, false))).toBe(true);
    expect(fishingBusySt(fishPoseCode('wait', false, true))).toBe(true);
    expect(fishingBusySt(fishPoseCode('wait', true, true))).toBe(true); // 收線＝6
    expect(fishingBusySt(fishPoseCode('fight', false, false))).toBe(true);
    expect(fishingBusySt(fishPoseCode('fight', false, false, 1))).toBe(true);
    expect(fishingBusySt(fishPoseCode('hold', false, false))).toBe(false);
    expect(fishingBusySt(fishPoseCode('charge', false, false))).toBe(false);
    expect(fishingBusySt(fishPoseCode('show', false, false))).toBe(false);
    expect(fishingBusySt(0)).toBe(false);
    expect(fishingBusyPhase('cast')).toBe(true);
    expect(fishingBusyPhase('fly')).toBe(true);
    expect(fishingBusyPhase('wait')).toBe(true);
    expect(fishingBusyPhase('nibble')).toBe(true);
    expect(fishingBusyPhase('sink')).toBe(true);
    expect(fishingBusyPhase('hook')).toBe(true);
    expect(fishingBusyPhase('fight')).toBe(true);
    expect(fishingBusyPhase('idle')).toBe(false);
    expect(fishingBusyPhase('charge')).toBe(false);
    expect(fishingBusyPhase('land')).toBe(false);
    expect(fishingBusyPhase('off')).toBe(false);
  });
  it('本機預測假撞與 main 接線都用 ramKnockSeats，並以姿勢代碼判斷釣魚中', () => {
    const src = readFileSync(new URL('./plazaBoats.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/const knocked = ramKnockSeats\(o\.seats, o, ux, uz, ramFishing\)/);
    expect(src).toMatch(/fishingBusySt\(isMe\(c\) \? fishPoseNow\(\) : \(fishers\.get\(c\)\?\.st \?\? 0\)\)/);
  });
});
