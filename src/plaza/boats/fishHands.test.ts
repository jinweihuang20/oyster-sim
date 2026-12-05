/**
 * t2162u：左右拉的時候雙手一定握在竿上（竿子從手轉，不是從一個固定點轉）、竿子不穿過身體；第一人稱的手跟著第三人稱的雙手解。
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { newFishPose, stepFishPose, applyFishPose, solveFishHands, newFishHands, ARM, type FishPoseIn } from './fishPose';
import { makeRod, ROD_GRIP } from './fishRod';
import { makeFpViewmodel, FP_ARM } from './fishFp';
import { makePlayerAvatar } from '../../dm/character';
import { makeMeshHelpers } from '../../dm/mesh';

const dt = 1 / 60;
const inp = (o: Partial<FishPoseIn> = {}): FishPoseIn => ({ phase: 'fight', power: 0.7, reel: true, tension: 0.6, lure: true, twitch: 0, steer: 0, ...o });
const mk = () => { const { M, add } = makeMeshHelpers(new THREE.Scene(), true); return makePlayerAvatar({ shirt: 0x3a7ab8, hair: 0x222222, pants: 0x2a2a40 }, M, add, false) as any; };
/** 前臂末端（手）在 torso 座標 */
const hand = (seg: THREE.Group) => new THREE.Vector3(0, seg.userData.restLen / 2, 0).applyQuaternion(seg.quaternion).add(seg.position);

describe('第三人稱：左右拉雙手一直握在竿上', () => {
  for (const g of ['lure', 'float'] as const) {
    it(`${g}：拉魚整個左右範圍、收線、拋竿，手離握點 < 1 cm；竿子只有竿尾貼著身體`, () => {
      const cases: Array<[FishPoseIn['phase'], number]> = [];
      for (const s of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]) cases.push(['fight', s]);
      for (const s of [-1, 0, 1]) cases.push(['wait', s]);
      cases.push(['charge', 0], ['hold', 0]);
      for (const [ph, s] of cases) {
        const rig = mk(), rod = makeRod(g), st = newFishPose(), i = inp({ phase: ph, steer: s, lure: g === 'lure' });
        for (let k = 0; k < 200; k++) stepFishPose(st, i, dt);
        applyFishPose(rig, st, rod, i); rod.g.updateMatrix();
        const H = solveFishHands(st, i, rod, newFishHands());
        // 右手＝握把
        const grip = new THREE.Vector3(0, ROD_GRIP[g], 0).applyMatrix4(rod.g.matrix);
        expect(hand(rig.lowerR).distanceTo(grip), `${ph} ${s} 右手`).toBeLessThan(0.01);
        // 左手：在竿上（握竿／搖把）就要剛好在那個點
        if (H.leftOnRod) {
          const at = H.handLRod.clone().applyMatrix4(rod.g.matrix);
          expect(hand(rig.lowerL).distanceTo(at), `${ph} ${s} 左手`).toBeLessThan(0.01);
        }
        // 手都伸得到（不會把手臂拉長）
        expect(H.grip.clone().sub(new THREE.Vector3(ARM.sx, ARM.sy, 0)).length()).toBeLessThanOrEqual(ARM.reach + 1e-6);
        // 拉魚時竿身（離竿尾 15 cm 以後）不穿過身體
        if (ph === 'fight') for (let k = 3; k <= 40; k++) {
          const q = new THREE.Vector3(0, k * 0.05, 0).applyMatrix4(rod.g.matrix);
          expect(Math.abs(q.x) < 0.19 && q.y > -0.21 && q.y < 0.36 && Math.abs(q.z) < 0.11, `${ph} ${s} 竿身 ${k * 0.05} m 穿過身體`).toBe(false);
        }
        rod.dispose();
      }
    });
  }
  it('收線（還沒中魚）：左手轉搖把，右手和竿子不跟著晃（以前每轉一圈晃 5～10 cm）', () => {
    for (const s of [0, -1, 1]) {
      const rig = mk(), rod = makeRod('lure'), st = newFishPose(), i = inp({ phase: 'wait', reel: true, steer: s });
      for (let k = 0; k < 200; k++) stepFishPose(st, i, dt);
      const lo = new THREE.Vector3(9, 9, 9), hi = new THREE.Vector3(-9, -9, -9), dLo = new THREE.Vector3(9, 9, 9), dHi = new THREE.Vector3(-9, -9, -9);
      for (let k = 0; k < 60; k++) {
        stepFishPose(st, i, dt); applyFishPose(rig, st, rod, i);
        const r = hand(rig.lowerR); lo.min(r); hi.max(r);
        const d = new THREE.Vector3(0, 1, 0).applyQuaternion(rod.g.quaternion); dLo.min(d); dHi.max(d);
        // 左手一直握在搖把上
        const H = solveFishHands(st, i, rod, newFishHands());
        expect(hand(rig.lowerL).distanceTo(H.handLRod.clone().applyMatrix4(rod.g.matrix))).toBeLessThan(0.01);
      }
      expect(hi.clone().sub(lo).length(), `右手晃 s=${s}`).toBeLessThan(0.005);
      expect(dHi.clone().sub(dLo).length(), `竿子晃 s=${s}`).toBeLessThan(0.005);
      rod.dispose();
    }
  });
  it('往肩上拉（t2168u）：握把收到同一邊肩膀前面（往上、往身體）、竿子往那邊肩膀上方往後立起來、沒碰到頭', () => {
    const res: Record<string, { g: THREE.Vector3; ax: THREE.Vector3; head: boolean }> = {};
    for (const [k, s] of [['L', -1], ['N', 0], ['R', 1]] as const) {
      const rig = mk(), scene = new THREE.Scene(); scene.add(rig.outer);
      const rod = makeRod('float'), st = newFishPose(), i = inp({ steer: s, lure: false });
      for (let n = 0; n < 200; n++) stepFishPose(st, i, dt);
      applyFishPose(rig, st, rod, i); scene.updateMatrixWorld(true); rod.g.updateMatrix();
      const ax = new THREE.Vector3(0, 1, 0).transformDirection(rod.g.matrixWorld);
      let head = false;
      for (let n = 0; n <= 40; n++) { const q = new THREE.Vector3(0, n * 0.05, 0).applyMatrix4(rod.g.matrix); if (Math.abs(q.x) < 0.19 && Math.abs(q.y - 0.54) < 0.17 && Math.abs(q.z) < 0.16) head = true; }
      res[k] = { g: hand(rig.lowerR), ax, head };
      rod.dispose();
    }
    const shR = new THREE.Vector3(ARM.sx, ARM.sy, 0), shL = new THREE.Vector3(-ARM.sx, ARM.sy, 0);
    // 握把往同一邊肩膀收：離那邊肩膀近很多、往上、往身體
    expect(res.R.g.distanceTo(shR)).toBeLessThan(res.N.g.distanceTo(shR) - 0.07);
    expect(res.L.g.distanceTo(shL)).toBeLessThan(res.N.g.distanceTo(shL) - 0.15);
    for (const k of ['L', 'R']) {
      expect(res[k].g.y, k).toBeGreaterThan(res.N.g.y + 0.1);
      expect(res[k].g.z, k).toBeGreaterThan(res.N.g.z + 0.03);
      // 竿子往那邊、往上（不是平放）、往後（越過肩膀）
      const sg = k === 'R' ? 1 : -1;
      expect(res[k].ax.x * sg, k).toBeGreaterThan(0.5);
      expect(res[k].ax.y, k).toBeGreaterThan(0.45);
      expect(res[k].ax.z, k).toBeGreaterThan(res.N.ax.z + 0.15);
      expect(res[k].head, `${k} 竿子穿過頭`).toBe(false);
    }
    // 左右對稱
    expect(Math.abs(res.L.ax.x + res.R.ax.x)).toBeLessThan(0.05); expect(Math.abs(res.L.ax.y - res.R.ax.y)).toBeLessThan(0.05);
  });
});

describe('拋竿啟動：右上臂不整圈轉', () => {
  it('持竿→蓄力前半秒，右上臂相鄰幀角度 < 75°', () => {
    const rig = mk(), rod = makeRod('lure'), st = newFishPose();
    const hold = inp({ phase: 'hold', lure: true, reel: false, tension: 0 });
    for (let k = 0; k < 60; k++) { stepFishPose(st, hold, dt); applyFishPose(rig, st, rod, hold); }
    let prev = (rig as any).upperR.quaternion.clone() as THREE.Quaternion, maxA = 0;
    const charge = inp({ phase: 'charge', power: 0, lure: true, reel: false, tension: 0 });
    for (let k = 0; k < 40; k++) {
      charge.power = Math.min(1, k / 50);
      stepFishPose(st, charge, dt); applyFishPose(rig, st, rod, charge);
      maxA = Math.max(maxA, prev.angleTo((rig as any).upperR.quaternion));
      prev.copy((rig as any).upperR.quaternion);
    }
    expect(maxA * 57.3).toBeLessThan(75);
    rod.dispose();
  });
});

describe('拉魚收線：右上臂扭轉不跳', () => {
  it('中魚按住收線兩秒，右上臂相鄰幀角度 < 90°（以前近垂直時會整圈轉）', () => {
    for (const g of ['lure', 'float'] as const) {
      const rig = mk(), rod = makeRod(g), st = newFishPose(), i = inp({ reel: true, tension: 0.75, lure: g === 'lure' });
      for (let k = 0; k < 90; k++) stepFishPose(st, i, dt);
      applyFishPose(rig, st, rod, i);
      let prev = (rig as any).upperR.quaternion.clone() as THREE.Quaternion;
      let worst = 0;
      for (let k = 0; k < 120; k++) {
        stepFishPose(st, i, dt);
        applyFishPose(rig, st, rod, i);
        const a = prev.angleTo((rig as any).upperR.quaternion);
        if (a > worst) worst = a;
        prev.copy((rig as any).upperR.quaternion);
      }
      expect(worst, g).toBeLessThan(Math.PI / 2);
      rod.dispose();
    }
  });
});

describe('拋竿：竿身不穿頭、路徑偏右肩外側', () => {
  const hitsHead = (q: THREE.Vector3) => Math.abs(q.x) < 0.15 && Math.abs(q.y - 0.54) < 0.15 && Math.abs(q.z) < 0.13;
  it('蓄力滿力＋甩竿全程：竿身（握把前 10 cm 起）不穿頭；握把偏右肩', () => {
    for (const g of ['lure', 'float'] as const) {
      const rig = mk(), rod = makeRod(g), st = newFishPose();
      // 蓄力滿力
      const charge = inp({ phase: 'charge', power: 1, lure: g === 'lure', reel: false, tension: 0 });
      for (let k = 0; k < 90; k++) stepFishPose(st, charge, dt);
      applyFishPose(rig, st, rod, charge); rod.g.updateMatrix();
      const gripR = hand(rig.lowerR);
      expect(gripR.x, `${g} 蓄力握把偏右`).toBeGreaterThan(0.2);
      // 開弓：握把在右耳後上方（高於肩、偏後），下臂上勾不是垂著
      expect(gripR.y, `${g} 蓄力握把高於肩`).toBeGreaterThan(ARM.sy + 0.08);
      expect(gripR.z, `${g} 蓄力握把在身後`).toBeGreaterThan(0.05);
      expect(gripR.y, `${g} 蓄力下臂末端高於肘`).toBeGreaterThan(rig.upperR.position.y);
      expect(st.lean, `${g} 蓄力後仰`).toBeGreaterThan(0.28);
      expect(st.brace, `${g} 蓄力腳開`).toBeGreaterThan(0.45);
      for (let n = 2; n <= 36; n++) {
        const q = new THREE.Vector3(0, n * 0.05, 0).applyMatrix4(rod.g.matrix);
        expect(hitsHead(q), `${g} 蓄力竿穿頭 @${(n * 0.05).toFixed(2)}`).toBe(false);
      }
      // 甩竿
      const cast = inp({ phase: 'cast', power: 1, lure: g === 'lure', reel: false, tension: 0 });
      st.prev = 'charge';
      for (let k = 0; k < 50; k++) {
        stepFishPose(st, cast, dt);
        applyFishPose(rig, st, rod, cast); rod.g.updateMatrix();
        expect(hand(rig.lowerR).x, `${g} 甩竿握把偏右 k=${k}`).toBeGreaterThan(0.12);
        for (let n = 2; n <= 36; n++) {
          const q = new THREE.Vector3(0, n * 0.05, 0).applyMatrix4(rod.g.matrix);
          expect(hitsHead(q), `${g} 甩竿穿頭 k=${k} @${(n * 0.05).toFixed(2)}`).toBe(false);
        }
      }
      rod.dispose();
    }
  });
});

describe('第一人稱：手跟著竿子（照第三人稱）', () => {
  for (const [w, h] of [[390, 844], [1280, 800]]) for (const g of ['lure', 'float'] as const) {
    it(`${w}x${h} ${g}：左右拉到底，右手握把、左手在竿上，拳頭在畫面裡（直式可以貼邊）`, () => {
      const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(62, w / h, 0.05, 100);
      const vm = makeFpViewmodel(scene, true);
      const st = newFishPose(); st.pitch = 1.3; st.bend = 0.6; st.hy = 0.3; st.hz = -0.2; st.hx = 0.08;
      const gx: number[] = [];
      for (const s of [-1, 0, 1]) {
        for (let i = 0; i < 90; i++) { cam.position.set(0, 1.5, 0); cam.rotation.set(-0.1, 0, 0, 'YXZ'); vm.update(cam, g, st, { phase: 'fight', twitch: 0, fight: { steer: s, pull: 0, ten: 0.6 } }, i / 60, 1 / 60); }
        const arms = vm.root.children.filter(c => (c as THREE.Mesh).isMesh) as THREE.Mesh[];
        const pivot = vm.rod!.g.parent!;
        // 右手拳頭＝握把（pivot）
        expect(arms[0].position.distanceTo(pivot.position)).toBeLessThan(0.03);
        // 左手在竿上：到竿軸的距離很小
        const lp = vm.rod!.g.worldToLocal(arms[1].getWorldPosition(new THREE.Vector3()));
        expect(Math.hypot(lp.x, lp.z), `左手離竿 s=${s}`).toBeLessThan(g === 'lure' ? 0.2 : 0.06);
        const p = pivot.getWorldPosition(new THREE.Vector3()).project(cam);
        expect(Math.abs(p.x)).toBeLessThan(1); expect(Math.abs(p.y)).toBeLessThan(1);
        gx.push(p.x);
      }
      // 手跟著往那邊移
      expect(gx[2]).toBeGreaterThan(gx[1] + 0.1); expect(gx[0]).toBeLessThan(gx[1] - 0.1);
      vm.dispose();
    });
  }
});

describe('第一人稱左右拉：手腕不亂轉、前臂從下面接過來（t2167u）', () => {
  for (const [w, h] of [[390, 844], [1280, 800]]) for (const g of ['lure', 'float'] as const) {
    it(`${w}x${h} ${g}：往左／往右拉到底，竿子穿過拳頭、手腕彎不超過 ${Math.round(FP_ARM.wrist * 57.3)}°、前臂往下往鏡頭、不從反方向過來`, () => {
      const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(62, w / h, 0.05, 100);
      const vm = makeFpViewmodel(scene, true);
      const st = newFishPose(); st.pitch = 1.3; st.bend = 0.6; st.hy = 0.3; st.hz = -0.2; st.hx = 0.08;
      for (const s of [-1, 1]) {
        for (let i = 0; i < 90; i++) { cam.position.set(0, 1.5, 0); cam.rotation.set(-0.1, 0, 0, 'YXZ'); vm.update(cam, g, st, { phase: 'fight', twitch: 0, fight: { steer: s, pull: 0, ten: 0.6 } }, i / 60, 1 / 60); }
        const arms = vm.root.children.filter(c => (c as THREE.Mesh).isMesh) as THREE.Mesh[];
        const rd = new THREE.Vector3(0, 1, 0).applyQuaternion(vm.rod!.g.parent!.quaternion);
        for (const [side, m] of [[1, arms[0]], [-1, arms[1]]] as const) {
          const Y = new THREE.Vector3(0, 1, 0).applyQuaternion(m.quaternion), Z = new THREE.Vector3(0, 0, 1).applyQuaternion(m.quaternion);
          const tag = `s=${s} ${side > 0 ? '右' : '左'}手`;
          // 拳頭不會自己繞前臂轉：拳頭的 +Y 就是竿子在「垂直前臂的平面」上的方向
          const proj = rd.clone().addScaledVector(Z, -rd.dot(Z)).normalize();
          expect(Y.angleTo(proj) * 57.3, `${tag} 手掌扭轉`).toBeLessThan(3);
          // 手腕彎（竿子跟拳頭方向）在範圍內＝前臂跟竿子大約垂直
          expect(Y.angleTo(rd), `${tag} 手腕彎`).toBeLessThan(FP_ARM.wrist + 0.02);
          // 前臂從畫面下面往鏡頭接過來、不從反方向橫過去
          expect(Z.y, `${tag} 前臂往下`).toBeLessThan(-0.22); // 往肩上拉握把抬高，前臂比較平但還是往下
          expect(Z.z, `${tag} 前臂往鏡頭`).toBeGreaterThan(0.3);
          expect(Z.x * side, `${tag} 前臂不從另一邊過來`).toBeGreaterThan(-0.1);
        }
      }
      vm.dispose();
    });
  }
});
