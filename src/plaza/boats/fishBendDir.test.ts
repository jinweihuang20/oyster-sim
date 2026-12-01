import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { bendAimFrom, newBendAim, newBendDir, stepBendDir, bendDirUnit, bendPhi, bendDirOfPhi, BEND_DEFAULT } from './fishBendDir';
import { makeRod, ROD_LEN } from './fishRod';

/** 遊戲裡竿子的擺法：竿身 +Y 往前（-Z）上仰 pitch，竿子座標 -Z＝往前下（掛線那面）。世界座標：右＝+X、前＝-Z、上＝+Y */
const rodQuat = (pitch = 0.8) => new THREE.Quaternion().setFromEuler(new THREE.Euler(-(Math.PI / 2 - pitch), 0, 0));
const toLocal = (q: THREE.Quaternion, v: THREE.Vector3) => v.clone().applyQuaternion(q.clone().invert());

describe('竿彎方向（t2246u）：純函式', () => {
  it('線往 -Z（前下方）＝預設彎向、可信度滿', () => {
    const a = bendAimFrom(0, 0, -3);
    expect(a.x).toBeCloseTo(0); expect(a.z).toBeCloseTo(-1); expect(a.w).toBe(1);
    expect(bendPhi(a.x, a.z)).toBeCloseTo(0);
  });
  it('線往左右＝竿子座標 ∓X', () => {
    const l = bendAimFrom(-3, -1, -1), r = bendAimFrom(3, -1, -1);
    expect(l.x).toBeLessThan(-0.9); expect(r.x).toBeGreaterThan(0.9);
    expect(l.w).toBe(1); expect(r.w).toBe(1);
    expect(bendPhi(l.x, l.z)).toBeGreaterThan(0.5); expect(bendPhi(r.x, r.z)).toBeLessThan(-0.5);
  });
  it('世界座標：魚往左／往右／正下方／正前方（竿往前上仰）', () => {
    const q = rodQuat(), tip = new THREE.Vector3(0, ROD_LEN.float, 0);
    const dirOf = (w: THREE.Vector3) => { const v = toLocal(q, w); return bendAimFrom(v.x, v.y, v.z); };
    const left = dirOf(new THREE.Vector3(-5, -1, -3)), right = dirOf(new THREE.Vector3(5, -1, -3));
    expect(left.x).toBeLessThan(-0.8); expect(right.x).toBeGreaterThan(0.8);
    // 正下方（深處、靠船邊）：竿尖往下彎＝竿子座標往 -Z（竿身去掉沿竿分量後指向下）
    const below = dirOf(new THREE.Vector3(0, -3, 0));
    expect(below.z).toBeLessThan(-0.99); expect(Math.abs(below.x)).toBeLessThan(0.05); expect(below.w).toBe(1);
    // 正前方遠處（略低於竿尖）：往前下
    const fwd = dirOf(new THREE.Vector3(0, -1, -20));
    expect(fwd.z).toBeLessThan(-0.99); expect(fwd.w).toBe(1);
    void tip;
  });
  it('線順著竿軸或貼在竿尖＝可信度低（淡回預設）', () => {
    expect(bendAimFrom(0.01, 3, 0.01).w).toBe(0);
    expect(bendAimFrom(0.05, 0, 0.05).w).toBe(0);
    expect(bendAimFrom(0, 0, 0).w).toBe(0);
  });
  it('平滑：往左慢慢轉過去、沒線就回預設；φ 和方向互為反運算', () => {
    const s = newBendDir(), a = newBendAim(); bendAimFrom(-3, 0, 0, a);
    stepBendDir(s, a, 1 / 60);
    const u1 = bendDirUnit(s); expect(u1.x).toBeLessThan(0); expect(u1.x).toBeGreaterThan(-0.9);
    for (let i = 0; i < 120; i++) stepBendDir(s, a, 1 / 60);
    expect(bendDirUnit(s).x).toBeLessThan(-0.99);
    a.w = 0; for (let i = 0; i < 240; i++) stepBendDir(s, a, 1 / 60);
    const u2 = bendDirUnit(s); expect(u2.x).toBeCloseTo(BEND_DEFAULT.x, 1); expect(u2.z).toBeCloseTo(BEND_DEFAULT.z, 1);
    for (const p of [-2, -0.7, 0, 1.1, 3]) { const d = bendDirOfPhi(p); expect(bendPhi(d.x, d.z)).toBeCloseTo(Math.atan2(Math.sin(p), Math.cos(p))); }
  });
});

describe('竿子真的往魚的方向彎', () => {
  const settle = (kind: 'float' | 'lure', world: THREE.Vector3, bend = 0.9) => {
    const rod = makeRod(kind);
    rod.g.quaternion.copy(rodQuat()); rod.g.updateMatrixWorld(true);
    rod.setAim(null, 0.016); // 第一幀：竿子矩陣還沒算過，不能用
    for (let i = 0; i < 60; i++) { rod.setAim(world, 0.05); rod.setBend(bend); }
    const tip = rod.tipLocal(new THREE.Vector3()), straight = new THREE.Vector3(0, ROD_LEN[kind], 0);
    const d = tip.clone().sub(straight).applyQuaternion(rod.g.quaternion); // 世界座標的竿尖位移
    rod.dispose();
    return { tip, d };
  };
  for (const kind of ['float', 'lure'] as const) {
    it(`${kind}：魚在左邊竿尖往左、右邊往右、前方往前下`, () => {
      const L = settle(kind, new THREE.Vector3(-6, -1, -4)), R = settle(kind, new THREE.Vector3(6, -1, -4)), F = settle(kind, new THREE.Vector3(0, -1, -20));
      expect(L.d.x).toBeLessThan(-0.3); expect(R.d.x).toBeGreaterThan(0.3);
      expect(Math.abs(F.d.x)).toBeLessThan(0.05); expect(F.d.y).toBeLessThan(0);
      // 竿身沒有被拉長或縮短：中心線只是換了彎的面
      expect(L.tip.length()).toBeCloseTo(F.tip.length(), 2);
      expect(Math.hypot(L.tip.x, L.tip.z)).toBeCloseTo(Math.abs(F.tip.z), 2);
    });
    it(`${kind}：魚在正下方＝跟以前一樣往前下彎（不歪）`, () => {
      const B = settle(kind, new THREE.Vector3(0, -3, 0));
      expect(Math.abs(B.d.x)).toBeLessThan(0.05); expect(B.tip.z).toBeLessThan(0);
    });
    it(`${kind}：沒有線＝預設往 -Z、不變形`, () => {
      const N = settle(kind, null as unknown as THREE.Vector3);
      expect(N.tip.x).toBeCloseTo(0); expect(N.tip.z).toBeLessThan(0);
    });
  }
});
