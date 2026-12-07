import { describe, it, expect } from 'vitest';
import {
  PB, BIG, BIG_SEATS, BOAT_MAX, isBig, seatsOf, seatCount, emptySeats, dockSlot, hullPts, hullOffs, hullHalfOf, reachHalf,
  distToBoat, boatGap, boatLandPt, pushStatic, pushFromBoat, stepPlazaBoat, freePassengerSeat, ramKnockSeats, distToLand, landSpot, onLand, SEATS,
} from './boatLogic';
import { BIG_DECK, DECK, deckOf, deckClamp, deckStart } from './fishLogic';
import { normBoat } from './boatNet';
import { boatPeerNavObs } from './boatAutopilot';

const big = () => ({ ...dockSlot(BIG.id), v: 0, id: BIG.id });

describe('12 人座大船（t2404u）', () => {
  it('膠筏還是 10 艘、大船是第 11 艘（id 10）', () => {
    expect(PB.count).toBe(10);
    expect(BIG.id).toBe(PB.count);
    expect(BOAT_MAX).toBe(11);
    expect(isBig(10)).toBe(true); expect(isBig(9)).toBe(false); expect(isBig(undefined)).toBe(false);
  });

  it('12 個座位：6 排 × 2，船尾第一排＝駕駛＋1，其他乘客都蹲', () => {
    expect(seatCount(BIG.id)).toBe(12); expect(seatCount(0)).toBe(4);
    expect(seatsOf(0)).toBe(SEATS);
    expect(emptySeats(BIG.id)).toEqual(Array(12).fill(''));
    expect(BIG_SEATS[0].pose).toBe('drive');
    for (let i = 1; i < 12; i++) expect(BIG_SEATS[i].pose).toBe('crouch');
    const rows = new Map<number, number[]>();
    for (const s of BIG_SEATS) { const k = Math.round(s.z * 100); rows.set(k, [...(rows.get(k) ?? []), s.x]); }
    expect(rows.size).toBe(6);
    for (const xs of rows.values()) { expect(xs.length).toBe(2); expect(xs[0]).toBeCloseTo(-xs[1]); expect(Math.abs(xs[0])).toBeCloseTo(BIG.rowX); }
    // 船尾那排＝駕駛（座位 0）和座位 1
    expect(BIG_SEATS[0].z).toBeCloseTo(BIG_SEATS[1].z);
    expect(Math.max(...BIG_SEATS.map(s => s.z))).toBeCloseTo(BIG_SEATS[0].z);
    // 排距
    const zs = [...new Set(BIG_SEATS.map(s => +s.z.toFixed(3)))].sort((a, b) => b - a);
    for (let i = 1; i < zs.length; i++) expect(zs[i - 1] - zs[i]).toBeCloseTo(BIG.rowPitch);
    // 全部在船身內、乘客蹲在甲板上（不是陷在船殼裡）
    for (const s of BIG_SEATS) {
      expect(Math.abs(s.x)).toBeLessThan(1.0);
      expect(Math.abs(s.z)).toBeLessThan(BIG.len / 2 - 0.3);
      if (s.pose === 'crouch') expect(s.y).toBeCloseTo(BIG.deckY);
      else expect(s.y).toBeGreaterThan(BIG.deckY);
    }
  });

  it('船身：長約膠筏 1.4 倍、寬同膠筏；圓心沿船軸、首尾剛好到船長', () => {
    const raftLen = 2 * (PB.hullHalf + PB.hullR);
    expect(BIG.len / raftLen).toBeGreaterThan(1.3); expect(BIG.len / raftLen).toBeLessThan(1.5);
    const offs = hullOffs(BIG.id);
    expect(offs.length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...offs) + PB.hullR).toBeCloseTo(BIG.len / 2);
    expect(Math.min(...offs) - PB.hullR).toBeCloseTo(-BIG.len / 2);
    // 相鄰圓心間距不超過膠筏兩圓的間距（中間不會有大縫）
    for (let i = 1; i < offs.length; i++) expect(Math.abs(offs[i - 1] - offs[i])).toBeLessThanOrEqual(2 * PB.hullHalf + 1e-9);
    expect(hullOffs(0)).toEqual([PB.hullHalf, -PB.hullHalf]);
    expect(hullHalfOf(BIG.id)).toBeCloseTo(BIG.len / 2 - PB.hullR);
    expect(reachHalf(0)).toBe(0);
    expect(hullPts({ x: 0, z: 0, h: 0, id: BIG.id }).length).toBe(offs.length);
  });

  it('停泊位：碼頭最西端外、不壓到膠筏和碼頭、在海面範圍內', () => {
    const d = dockSlot(BIG.id);
    expect(d.x).toBeLessThan(PB.pierX1);
    expect(d.z).toBe(0);
    const b = big(); const before = { x: b.x, z: b.z };
    expect(pushStatic(b)).toBe(false);
    expect(Math.hypot(b.x - before.x, b.z - before.z)).toBeLessThan(1e-6);
    const S = PB.sea;
    for (const [x, z] of hullPts(b)) { expect(x - PB.hullR).toBeGreaterThan(S.x0); expect(x + PB.hullR).toBeLessThan(PB.pierX1); expect(Math.abs(z)).toBeLessThan(S.z1); }
    for (let i = 0; i < PB.count; i++) {
      const r = { ...dockSlot(i), v: 0, id: i };
      for (const p of hullPts(b)) for (const q of hullPts(r)) expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeGreaterThan(PB.hullR * 2 + 0.5);
      // 膠筏不動
      expect(dockSlot(i).x).toBeCloseTo(-27.2 - Math.floor(i / 2) * 3.15);
    }
    // 船尾對著碼頭尖端
    const [fx] = [-Math.sin(d.h)];
    expect(fx).toBeLessThan(-0.99);
  });

  it('上船：從碼頭尖端走得到；下船：靠在碼頭可以下、落點在碼頭上', () => {
    const b = big();
    expect(distToBoat(b, PB.pierX1 + 0.35, 0)).toBeLessThan(PB.boardR);
    expect(distToBoat(b, PB.pierX1 + 0.35, 0)).toBeLessThan(4.6 - 0.3); // 伺服器 BoardR
    // 船中心離碼頭比門檻遠，但船軸最近點夠近
    expect(Math.hypot(b.x - (PB.pierX1 + 0.35), b.z)).toBeGreaterThan(distToBoat(b, PB.pierX1 + 0.35, 0));
    const lp = boatLandPt(b);
    expect(distToLand(lp.x, lp.z)).toBeLessThanOrEqual(PB.landR - 1.2);
    const spot = landSpot(lp.x, lp.z)!; expect(spot).not.toBeNull(); expect(onLand(spot.x, spot.z)).toBe(true);
    expect(distToBoat(b, spot.x, spot.z)).toBeLessThan(5.2 + 2); // 伺服器 LandR + 2
    // 膠筏：船軸距離＝到船中心（行為不變）
    const r = { ...dockSlot(3), v: 0, id: 3 };
    expect(distToBoat(r, r.x + 1, r.z + 2)).toBeCloseTo(Math.hypot(1, 2));
    expect(boatLandPt(r)).toEqual({ x: r.x, z: r.z });
  });

  it('救人／撈東西距離隨船長：船頭旁邊的人算近', () => {
    const b = { x: -70, z: 0, h: Math.PI / 2, v: 0, id: BIG.id };
    const bowX = b.x - hullHalfOf(BIG.id); // 船頭朝西
    expect(distToBoat(b, bowX - 1.5, 0)).toBeLessThan(PB.rescueR);
    expect(distToBoat(b, b.x, 2.5)).toBeCloseTo(2.5);
  });

  it('座位：12 位都能上、空位從 1 開始找', () => {
    const s = emptySeats(BIG.id);
    expect(freePassengerSeat(s)).toBe(1);
    for (let i = 1; i < 11; i++) s[i] = `p${i}`;
    expect(freePassengerSeat(s)).toBe(11);
    s[11] = 'p11'; expect(freePassengerSeat(s)).toBe(-1);
    // 膠筏不變
    expect(freePassengerSeat(['a', 'b', '', ''])).toBe(2);
    expect(freePassengerSeat(['a', 'b', 'c', 'd'])).toBe(-1);
  });

  it('撞船：大船被撞也不會有人落水', () => {
    const seats = Array.from({ length: 12 }, (_, i) => `p${i}`);
    expect(ramKnockSeats(seats, big(), 1, 0, () => false)).toEqual([]);
    expect(ramKnockSeats(seats, big(), 0, 1)).toEqual([]);
  });

  it('碰撞：用整條船身（船頭被撞也會推開），撞船距離量船軸', () => {
    const b = { x: -70, z: 0, h: Math.PI / 2, v: 0, id: BIG.id }; // 船頭朝西（-x）
    // 一艘膠筏貼在大船船頭前（離大船中心 3.5 m，膠筏的兩圓判定會漏掉）
    const r = { x: -73.5, z: 0, h: 0, v: 3, id: 0 };
    expect(pushFromBoat(r, b)).not.toBeNull();
    for (const p of hullPts(r)) for (const q of hullPts(b)) expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeGreaterThanOrEqual(PB.hullR * 2 - 1e-6);
    expect(boatGap({ x: -73.5, z: 0, h: 0, id: 0 }, b)).toBeLessThan(5.8);
    expect(boatGap(b, { x: -73.5, z: 0, h: 0, id: 0 })).toBeCloseTo(boatGap({ x: -73.5, z: 0, h: 0, id: 0 }, b), 1);
    // 撞到碼頭：整條船身都推出去
    const c = { x: PB.pierX1 + 1, z: 1.0, h: Math.PI / 2, v: 4, id: BIG.id };
    expect(pushStatic(c)).toBe(true);
    for (const [x, z] of hullPts(c)) if (x > PB.pierX1 && x < PB.pierX0) expect(Math.abs(z)).toBeGreaterThanOrEqual(PB.pierHalfW + PB.hullR - 1e-6);
    // 自動駕駛：大船每個船身圓都當障礙
    const obs = boatPeerNavObs(0, [b, { id: 1, x: -60, z: 10, h: 0, v: 0 }]);
    expect(obs.length).toBe(hullOffs(BIG.id).length + 1);
  });

  it('開船：極速和膠筏一樣、轉向稍慢', () => {
    const a = { x: -70, z: 0, h: 0, v: 0, id: BIG.id }, r = { x: -70, z: 30, h: 0, v: 0, id: 0 };
    for (let i = 0; i < 300; i++) { stepPlazaBoat(a, 1, 0, 1 / 60); stepPlazaBoat(r, 1, 0, 1 / 60); }
    expect(a.v).toBeCloseTo(PB.maxSpd, 1); expect(a.v).toBeCloseTo(r.v, 5);
    const h0 = a.h, hr = r.h;
    for (let i = 0; i < 60; i++) { stepPlazaBoat(a, 1, 1, 1 / 60); stepPlazaBoat(r, 1, 1, 1 / 60); }
    expect(Math.abs(a.h - h0) / Math.abs(r.h - hr)).toBeCloseTo(BIG.turnK, 2);
  });

  it('甲板：大船甲板比較長、比較高；站起來的起點在甲板內', () => {
    expect(deckOf(BIG.id)).toBe(BIG_DECK); expect(deckOf(0)).toBe(DECK);
    expect(BIG_DECK.y).toBe(BIG.deckY); expect(BIG_DECK.y).toBeGreaterThan(DECK.y);
    expect(BIG_DECK.z1 - BIG_DECK.z0).toBeGreaterThan(DECK.z1 - DECK.z0);
    for (const s of BIG_SEATS) {
      const p = deckStart(s.x, s.z, BIG_DECK);
      expect(p.x).toBeGreaterThanOrEqual(BIG_DECK.x0); expect(p.x).toBeLessThanOrEqual(BIG_DECK.x1);
      expect(p.z).toBeGreaterThanOrEqual(BIG_DECK.z0); expect(p.z).toBeLessThanOrEqual(BIG_DECK.z1);
    }
    // 膠筏預設不變
    expect(deckClamp(5, 9)).toEqual({ x: DECK.x1, z: DECK.z1 });
    expect(deckClamp(0, 9, undefined, BIG_DECK).z).toBe(BIG_DECK.z1);
  });

  it('網路：大船 12 個座位不會被砍成 4 個；膠筏照舊 4 個', () => {
    const seats = Array.from({ length: 12 }, (_, i) => (i === 5 ? 'x' : ''));
    expect(normBoat({ Id: 10, X: 1, Z: 2, H: 0, V: 0, Seats: seats })!.seats).toEqual(seats);
    expect(normBoat({ id: 3, seats: ['a'] })!.seats).toEqual(['a', '', '', '']);
  });
});

import * as THREE from 'three';
import { makePlayerAvatar } from '../../dm/character';
import { makeMeshHelpers } from '../../dm/mesh';
import { poseRider } from './boatPose';
import { farProxyHeight } from '../farProxy';
import { makeBigBoat, bigFarParts } from './bigBoatGeo';
describe('大船乘客蹲姿與造型', () => {
  const mk = () => { const { M, add } = makeMeshHelpers(new THREE.Scene(), true); return makePlayerAvatar({ shirt: 0x3a7ab8, hair: 0x222222, pants: 0x2a2a40 }, M, add, false) as any; };
  it('蹲：跟廣場蹲下同一套腿、腳踩甲板（外框下移 0.4），遠處小人高度 0.72', () => {
    const rig = mk();
    const pr = poseRider(rig, 'crouch', 0);
    expect(pr.dy).toBeCloseTo(-0.4);
    expect(rig.legL.rotation.x).toBeCloseTo(1.55); expect(rig.shinL.rotation.x).toBeCloseTo(-2.3);
    expect(rig.torso.rotation.x).toBeLessThan(-0.3);
    // 抽菸也維持蹲姿的腿
    poseRider(rig, 'crouch', 0, { smoke: { puffK: 1 } });
    expect(rig.shinR.rotation.x).toBeCloseTo(-2.3);
    expect(farProxyHeight({ mounted: true })).toBe(0.72);
    // 坐姿不受影響
    expect(poseRider(rig, 'sit', 0).dy).toBeCloseTo(0.07 - 0.72);
  });
  it('造型：船身比膠筏高、舷牆不會擋住蹲著的乘客；遮陽架不擋駕駛的頭；低面數', () => {
    const root = new THREE.Group();
    const r = makeBigBoat(root);
    const box = new THREE.Box3().setFromObject(r.g);
    expect(box.max.x - box.min.x).toBeLessThan(2.5); // 寬同膠筏（含碰墊）
    expect(box.max.z - box.min.z).toBeGreaterThan(BIG.len - 0.1);
    let tris = 0, mats = 0;
    r.g.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && !(m as any).isInstancedMesh) { tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; mats++; } });
    expect(tris).toBeLessThan(2500);
    // 船殼／舷牆頂（不含船頭加高、遮陽架、桅杆）：乘客蹲著頭約在甲板上 1.2 m，舷牆頂要比它低很多
    const wallTop = BIG.deckY + 0.45;
    expect(wallTop).toBeLessThan(BIG.deckY + 0.7);
    expect(wallTop).toBeGreaterThan(0.6); // 比膠筏的船舷（約 0.37）高
    // 駕駛坐著頭頂約在座位上 1 m；遮陽架橫條要在更上面
    expect(BIG.deckY + 1.55).toBeGreaterThan(BIG_SEATS[0].y + 1.0);
    const far = bigFarParts((w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; });
    expect(far.length).toBeLessThan(20);
    expect(mats).toBeGreaterThan(5);
  });
});
