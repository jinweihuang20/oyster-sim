import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { FISH_FP_KEY, loadFishFp, saveFishFp, fpPitchFromTp, fpPitchFromBoat, FP_PITCH, fpRodPose, fpGripSpot, makeFpViewmodel, FP_VM_LAYER, fpArmGeo } from './fishFp';
import { newFishPose } from './fishPose';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };

describe('第一人稱釣魚：偏好', () => {
  it('預設關、存了會記住', () => {
    const st = mem();
    expect(loadFishFp(st)).toBe(false);
    saveFishFp(st, true); expect(st.m.get(FISH_FP_KEY)).toBe('1'); expect(loadFishFp(st)).toBe(true);
    saveFishFp(st, false); expect(loadFishFp(st)).toBe(false);
    expect(loadFishFp(null)).toBe(false);
  });
});

describe('第一人稱釣魚：俯仰', () => {
  it('岸上沿用 tpPitch：預設稍微往下、往下拖抬頭、往上拖低頭，夾在範圍內', () => {
    expect(fpPitchFromTp(0.41)).toBeCloseTo(FP_PITCH.def);
    expect(fpPitchFromTp(-0.6)).toBeGreaterThan(0.5);
    expect(fpPitchFromTp(1.25)).toBeLessThan(-0.7);
    for (const p of [-9, -0.6, 0, 0.41, 1.25, 9, NaN]) { const v = fpPitchFromTp(p); expect(v).toBeGreaterThanOrEqual(FP_PITCH.min); expect(v).toBeLessThanOrEqual(FP_PITCH.max); }
  });
  it('船上沿用 lookPitch', () => {
    expect(fpPitchFromBoat(0)).toBeCloseTo(FP_PITCH.def);
    expect(fpPitchFromBoat(0.5)).toBeCloseTo(FP_PITCH.def + 0.5);
    expect(fpPitchFromBoat(NaN)).toBeCloseTo(FP_PITCH.def);
  });
});

describe('第一人稱釣魚：前景竿子姿勢', () => {
  const out = { a: 0, yaw: 0, px: 0, py: 0, pz: 0, bend: 0 };
  it('待著＝不隨時間動（沒有待機動畫）', () => {
    const st = newFishPose(); st.pitch = 0.62; st.bend = 0.1;
    const a = { ...fpRodPose(st, { phase: 'wait', twitch: 0 }, 1, out) };
    const b = { ...fpRodPose(st, { phase: 'wait', twitch: 0 }, 7.3, out) };
    expect(b).toEqual(a);
  });
  it('咬餌：竿尖往下壓（彎比較多）而且會抖', () => {
    const st = newFishPose(); st.pitch = 0.62; st.bend = 0.1;
    const calm = fpRodPose(st, { phase: 'wait', twitch: 0 }, 1, out).bend;
    const bs = [0, 0.02, 0.05, 0.08].map(t => fpRodPose(st, { phase: 'wait', twitch: 1 }, t, out).bend);
    expect(Math.max(...bs)).toBeGreaterThan(calm + 0.1);
    expect(Math.max(...bs) - Math.min(...bs)).toBeGreaterThan(0.05);
  });
  it('蓄力竿子往上往後、甩出去後往前放低', () => {
    const st = newFishPose();
    st.pitch = 2.0; const up = fpRodPose(st, { phase: 'charge', twitch: 0 }, 0, out).a;
    st.pitch = 0.3; const down = fpRodPose(st, { phase: 'cast', twitch: 0 }, 0, out).a;
    expect(up).toBeGreaterThan(1.15); expect(down).toBeLessThan(0.3);
  });
  it('握把在畫面裡（直式、橫式）', () => {
    const v = new THREE.Vector3();
    for (const asp of [0.46, 1, 2.1]) {
      fpGripSpot(62, asp, v);
      const hh = Math.tan(31 * Math.PI / 180) * -v.z, hw = hh * asp;
      expect(Math.abs(v.x)).toBeLessThan(hw); expect(Math.abs(v.y)).toBeLessThan(hh); expect(v.x).toBeGreaterThan(0); expect(v.y).toBeLessThan(0);
    }
  });
});

describe('第一人稱釣魚：前景模型', () => {
  it('全部在前景圖層、draw call 少；竿尖跟著鏡頭；手機版面數比較少', () => {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(62, 0.5, 0.05, 100);
    cam.position.set(-30, 1.5, 0); cam.rotation.set(-0.1, Math.PI / 2, 0, 'YXZ');
    const vm = makeFpViewmodel(scene, false);
    const st = newFishPose(); st.pitch = 0.62;
    vm.update(cam, 'lure', st, { phase: 'wait', twitch: 0 }, 0);
    let meshes = 0;
    vm.root.traverse(o => { expect(o.layers.mask).toBe(1 << FP_VM_LAYER); if ((o as THREE.Mesh).isMesh) meshes++; });
    expect(meshes).toBeLessThanOrEqual(5);
    expect(vm.root.visible).toBe(true);
    const tip = vm.tipWorld(new THREE.Vector3());
    // 鏡頭朝 -X（yaw=π/2）：竿尖在鏡頭前面
    expect(tip.x).toBeLessThan(cam.position.x - 0.8);
    // 換成垂釣竿：竿比較長
    vm.update(cam, 'float', st, { phase: 'wait', twitch: 0 }, 0);
    expect(vm.rod?.kind).toBe('float');
    expect(vm.tipWorld(new THREE.Vector3()).x).toBeLessThan(tip.x);
    vm.hide(); expect(vm.root.visible).toBe(false);
    vm.dispose(); expect(vm.root.parent).toBe(null);
    expect(fpArmGeo(true, true).getAttribute('position').count).toBeLessThan(fpArmGeo(false, true).getAttribute('position').count);
  });
});
