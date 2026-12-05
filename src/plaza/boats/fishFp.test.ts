import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { FISH_FP_KEY, loadFishFp, saveFishFp, fpPitchFromTp, fpPitchFromBoat, FP_PITCH, fpRodPose, fpSteerFrom3p, newFpSteer, fpGripSpot, makeFpViewmodel, FP_VM_LAYER, fpArmGeo, newFpFight, stepFpFight, type FpRodPose } from './fishFp';
import { newFishPose, stepFishPose, CAST_FLICK, CHARGE, ARM } from './fishPose';
import { makeRod } from './fishRod';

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
  const out: FpRodPose = { a: 0, yaw: 0, roll: 0, px: 0, py: 0, pz: 0, bend: 0, camYaw: 0, camRoll: 0, camPitch: 0 };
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

describe('第一人稱釣魚：拉魚左右對抗', () => {
  const out: FpRodPose = { a: 0, yaw: 0, roll: 0, px: 0, py: 0, pz: 0, bend: 0, camYaw: 0, camRoll: 0, camPitch: 0 };
  const st = () => { const p = newFishPose(); p.pitch = 1.3; p.bend = 0.6; return p; };
  const run = (steer: number, pull: number, ten: number, sec: number, f = newFpFight()) => { for (let i = 0; i < sec * 60; i++) stepFpFight(f, { steer, pull, ten }, 1 / 60); return f; };
  it('玩家往右拉：竿子往右肩上拉、雙手和肩膀跟著往右（照第三人稱雙手解）、鏡頭微微右轉；往左相反', () => {
    const pose = (s: number) => { const f = run(s, 0, 0.5, 1); return { ...fpRodPose(st(), { phase: 'fight', twitch: 0 }, 0, out, f, 1, { ...fpSteerFrom3p(st(), 'lure', 'fight', f, makeRod('lure'), newFpSteer()) }) }; };
    const base = pose(0), r = pose(1), l = pose(-1);
    // 竿子不再只往旁邊倒（往肩上立起來的轉法在 viewmodel 裡，見下一個測試）
    expect(Math.abs(r.roll)).toBeLessThan(0.3); expect(Math.abs(l.roll)).toBeLessThan(0.3);
    // 手跟著竿子移（往那邊肩膀收）
    expect(r.px).toBeGreaterThan(base.px + 0.2); expect(l.px).toBeLessThan(base.px - 0.2);
    expect(r.camYaw).toBeLessThan(-0.03);
    expect(r.bend).toBeGreaterThan(base.bend);
    // 肩膀跟著身體側傾：往右拉右肩往下、左肩往右
    const fR = run(1, 0, 0.5, 1), sv = fpSteerFrom3p(st(), 'lure', 'fight', fR, makeRod('lure'), newFpSteer());
    expect(sv.shR.y).toBeLessThan(-0.05); expect(sv.shL.x).toBeGreaterThan(0.05);
  });
  for (const [w, h] of [[390, 844], [1280, 800]]) it(`${w}x${h} 往肩上拉（t2168u）：握把往那邊肩膀收（往上、往鏡頭）、竿子往那邊上方立起來往後、不是平放`, () => {
    const res: Record<string, { p: THREE.Vector3; d: THREE.Vector3 }> = {};
    for (const [k, s] of [['L', -1], ['N', 0], ['R', 1]] as const) {
      const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(62, w / h, 0.05, 100), vm = makeFpViewmodel(scene, true);
      const p = st(); p.hy = 0.3; p.hz = -0.2; p.hx = 0.08;
      for (let i = 0; i < 90; i++) { cam.position.set(0, 1.5, 0); cam.rotation.set(-0.1, 0, 0, 'YXZ'); vm.update(cam, 'lure', p, { phase: 'fight', twitch: 0, fight: { steer: s, pull: 0, ten: 0.6 } }, i / 60, 1 / 60); }
      const pv = vm.rod!.g.parent!;
      res[k] = { p: pv.position.clone(), d: new THREE.Vector3(0, 1, 0).applyQuaternion(pv.quaternion) };
      vm.dispose();
    }
    for (const [k, sg] of [['R', 1], ['L', -1]] as const) {
      expect((res[k].p.x - res.N.p.x) * sg, k).toBeGreaterThan(k === 'R' && w < h ? 0.04 : 0.1);
      expect(res[k].p.y, k).toBeGreaterThan(res.N.p.y + 0.03);
      expect(res[k].p.z, k).toBeGreaterThan(res.N.p.z);
      expect(res[k].d.x * sg, k).toBeGreaterThan(0.6);
      expect(res[k].d.y, k).toBeGreaterThan(0.6);
      expect(res[k].d.z, k).toBeGreaterThan(res.N.d.z + 0.2);
    }
  });
  it('魚往左拉：竿尖被拖到左邊、鏡頭被帶過去；張力大竿更彎', () => {
    const c = { ...fpRodPose(st(), { phase: 'fight', twitch: 0 }, 0, out, run(0, 0, 0.2, 1)) };
    const p = { ...fpRodPose(st(), { phase: 'fight', twitch: 0 }, 0, out, run(0, 0.7, 1, 1)) };
    expect(p.yaw - c.yaw).toBeGreaterThan(0.25);
    expect(p.camYaw).toBeGreaterThan(0.03);
    expect(p.bend).toBeGreaterThan(c.bend + 0.08);
  });
  it('反拉跟手：0.15 秒內就到大半；拉魚結束淡出歸零', () => {
    const f = run(-1, 0, 0.5, 1);
    run(1, 0, 0.5, 0.15, f);
    expect(f.s).toBeGreaterThan(0.6);
    for (let i = 0; i < 120; i++) stepFpFight(f, null, 1 / 60);
    expect(f.k).toBe(0); expect(f.s).toBe(0);
  });
  it('沒在拉魚：沒有對抗動作（等魚、待機不受影響）', () => {
    const a = { ...fpRodPose(st(), { phase: 'wait', twitch: 0 }, 0, out, newFpFight()) };
    const b = { ...fpRodPose(st(), { phase: 'wait', twitch: 0 }, 0, out) };
    expect(a).toEqual(b);
    expect(a.camYaw).toBe(0); expect(a.camRoll).toBe(0);
  });
  it('直式手機：用力往右／左拉手還在畫面裡、竿尖接線', () => {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(62, 390 / 844, 0.05, 100);
    const vm = makeFpViewmodel(scene, true);
    for (const s of [1, -1]) {
      for (let i = 0; i < 90; i++) { cam.position.set(0, 1.5, 0); cam.rotation.set(-0.1, 0, 0, 'YXZ'); vm.update(cam, 'lure', st(), { phase: 'fight', twitch: 0, fight: { steer: s, pull: -s * 0.7, ten: 1 } }, i / 60, 1 / 60); }
      const g = vm.rod!.g.parent!.getWorldPosition(new THREE.Vector3()).project(cam);
      expect(Math.abs(g.x)).toBeLessThan(1); expect(Math.abs(g.y)).toBeLessThan(1);
      expect(Number.isFinite(vm.tipWorld(new THREE.Vector3()).x)).toBe(true);
    }
    vm.dispose();
  });
});

describe('拋竿動作加大', () => {
  const out: FpRodPose = { a: 0, yaw: 0, roll: 0, px: 0, py: 0, pz: 0, bend: 0, camYaw: 0, camRoll: 0, camPitch: 0 };
  it('第三人稱：蓄力側後舉竿、身體後仰、腳站開；甩出去快、竿彎大、有順勢', () => {
    const st = newFishPose();
    const inp = (o: object) => ({ phase: 'hold', power: 0, reel: false, tension: 0, lure: true, twitch: 0, ...o }) as Parameters<typeof stepFishPose>[1];
    for (let i = 0; i < 90; i++) stepFishPose(st, inp({ phase: 'charge', power: 1 }), 1 / 60);
    expect(st.pitch).toBeGreaterThan(1.7); expect(st.lean).toBeGreaterThan(0.3); expect(st.brace).toBeGreaterThan(0.5);
    expect(st.hy).toBeGreaterThan(ARM.sy); expect(st.hz).toBeGreaterThan(0.08);
    let maxB = 0, t = 0, reach = -1, minP = 9;
    for (let i = 0; i < 40; i++) { stepFishPose(st, inp({ phase: 'cast' }), 1 / 60); t += 1 / 60; maxB = Math.max(maxB, st.bend); if (reach < 0 && st.pitch < 0.4) reach = t; minP = Math.min(minP, st.pitch); }
    expect(maxB).toBeGreaterThan(0.4);
    expect(reach).toBeGreaterThan(0); expect(reach).toBeLessThan(0.28);
    expect(minP).toBeLessThan(0.18);
    // 順勢結束：回到等魚高度附近
    for (let i = 0; i < 30; i++) stepFishPose(st, inp({ phase: 'cast' }), 1 / 60);
    expect(st.pitch).toBeGreaterThan(0.2);
  });
  it('第一人稱：蓄力手舉高、竿往右後倒、鏡頭微仰；甩那一下鏡頭往前點', () => {
    const st = newFishPose();
    st.pitch = 0.75; const hold = { ...fpRodPose(st, { phase: 'charge', twitch: 0 }, 0, out) };
    st.pitch = CHARGE.pitch0 + CHARGE.pitch; const back = { ...fpRodPose(st, { phase: 'charge', twitch: 0 }, 0, out) };
    expect(back.py - hold.py).toBeGreaterThan(0.1);
    expect(back.roll).toBeLessThan(hold.roll - 0.25);
    expect(back.camPitch).toBeGreaterThan(0.05);
    expect(back.a).toBeGreaterThan(1.4);
    st.pitch = 1.2; (st as { castT: number }).castT = CAST_FLICK / 2;
    const fl = { ...fpRodPose(st, { phase: 'cast', twitch: 0 }, 0, out) };
    expect(fl.camPitch).toBeLessThan(0);
    st.pitch = 0.62; (st as { castT: number }).castT = -1;
    expect(fpRodPose(st, { phase: 'wait', twitch: 0 }, 0, out).camPitch).toBe(0);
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
