/** 太陽鸚鵡、角蛙：方塊風格（同阿康／阿珀），貼地跟著走；走路時鸚鵡小跳步拍翅、角蛙一跳一跳 */
import * as THREE from 'three';
import { rbox } from '../core/geo';
import type { PetAnimState } from './pets';

export const PARROT_ID = 'pt_parrot';
export const HFROG_ID = 'pt_hfrog';

const mat = (color: number, extra?: THREE.MeshStandardMaterialParameters) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.04, ...extra });
function box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D) {
  const o = new THREE.Mesh(rbox(w, h, d), m);
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}
function sleepZ(parent: THREE.Object3D, x: number, y: number, z: number) {
  const zMat = new THREE.MeshBasicMaterial({ color: 0xc8d4e8, transparent: true, opacity: 0.9 });
  const g = new THREE.Group(); g.name = 'petSleep';
  const z1 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.005), zMat); z1.position.set(x, y, z);
  const z2 = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.005), zMat); z2.position.set(x + 0.03, y + 0.03, z);
  g.add(z1, z2); g.visible = false; parent.add(g);
  return g;
}
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** 太陽鸚鵡：橘紅臉、黃橘身體、綠色翅膀帶黃邊（尖端偏藍綠）、深灰鉤嘴、粉色腳 */
export function makeParrot(): THREE.Group {
  const g = new THREE.Group(); g.name = 'pet_parrot';
  const bodyM = mat(0xf7b324), bellyM = mat(0xf79a22), faceM = mat(0xf2581e), headM = mat(0xf9a51c);
  const wingM = mat(0x3f9a3c), edgeM = mat(0xe6cf3a), tipM = mat(0x2a6f86), tailM = mat(0x4a9a48);
  const beakM = mat(0x3a3d42, { roughness: 0.35 }), ringM = mat(0xf3eee2), eyeM = mat(0x111111, { roughness: 0.25, metalness: 0.3 });
  const footM = mat(0xd9a6a0);
  const spark = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const bodyG = new THREE.Group(); bodyG.name = 'parrotBody';
  // 身體：直立、胸口略往前
  const torso = new THREE.Group(); torso.position.set(0, 0.1, 0); torso.rotation.x = -0.28; bodyG.add(torso);
  box(0.078, 0.105, 0.085, bodyM, 0, 0, 0, torso);
  box(0.062, 0.075, 0.02, bellyM, 0, -0.008, -0.039, torso);
  // 頭
  const headG = new THREE.Group(); headG.position.set(0, 0.178, -0.028); bodyG.add(headG);
  box(0.072, 0.068, 0.072, headM, 0, 0, 0, headG);
  box(0.074, 0.044, 0.03, faceM, 0, -0.008, -0.025, headG);
  box(0.06, 0.02, 0.05, faceM, 0, -0.03, -0.008, headG);
  for (const s of [-1, 1]) {
    box(0.006, 0.024, 0.024, ringM, s * 0.037, 0.008, -0.01, headG);
    box(0.006, 0.014, 0.014, eyeM, s * 0.0395, 0.008, -0.01, headG);
    box(0.003, 0.005, 0.005, spark, s * 0.042, 0.012, -0.014, headG);
  }
  // 鉤嘴：上嘴往下彎、下嘴小
  box(0.026, 0.024, 0.026, beakM, 0, -0.008, -0.046, headG);
  const hook = box(0.018, 0.02, 0.014, beakM, 0, -0.024, -0.056, headG); hook.rotation.x = 0.35;
  box(0.02, 0.012, 0.016, beakM, 0, -0.03, -0.04, headG);
  const sleepG = sleepZ(headG, 0.05, 0.06, 0);
  // 翅膀：肩膀為軸，綠色＋上緣黃邊＋尾端藍綠
  const wing = (s: number) => {
    const w = new THREE.Group(); w.position.set(s * 0.042, 0.135, 0.0); torso.parent!.add(w);
    const inner = new THREE.Group(); inner.rotation.x = -0.28; w.add(inner);
    box(0.016, 0.07, 0.07, wingM, 0, -0.035, 0.008, inner);
    box(0.018, 0.016, 0.06, edgeM, 0, -0.004, 0.004, inner);
    box(0.014, 0.036, 0.05, tipM, 0, -0.075, 0.03, inner);
    return w;
  };
  const wl = wing(-1), wr = wing(1);
  // 尾巴：長、往後下
  const tailG = new THREE.Group(); tailG.position.set(0, 0.078, 0.05); tailG.rotation.x = 0.55; bodyG.add(tailG);
  box(0.032, 0.012, 0.1, tailM, 0, 0, 0.05, tailG);
  box(0.026, 0.01, 0.035, tipM, 0, 0, 0.11, tailG);
  // 腳：短、粉色，兩隻腳一起跳
  for (const s of [-1, 1]) {
    box(0.012, 0.04, 0.012, footM, s * 0.02, 0.03, 0.0, bodyG);
    box(0.02, 0.008, 0.03, footM, s * 0.02, 0.006, -0.004, bodyG);
  }
  g.add(bodyG);

  const tickAnim = (_m: THREE.Group, st: PetAnimState) => {
    const ud = g.userData as { t?: number; phase?: number };
    ud.t = (ud.t ?? 0) + st.dt;
    const k = 1 - Math.exp(-12 * st.dt);
    if (st.sleep) {
      sleepG.visible = true;
      bodyG.position.y = lerp(bodyG.position.y, -0.012, k);
      headG.rotation.x = lerp(headG.rotation.x, 0.55, k);
      headG.rotation.z = lerp(headG.rotation.z, 0, k);
      wl.rotation.z = lerp(wl.rotation.z, 0, k); wr.rotation.z = lerp(wr.rotation.z, 0, k);
      return;
    }
    sleepG.visible = false;
    if (st.walk) {
      // 小跳步：兩腳一起蹬，離地時拍一下翅膀
      const spd = Math.max(0.7, st.speed);
      ud.phase = (ud.phase ?? 0) + st.dt * spd * 6.5;
      const hop = Math.abs(Math.sin(ud.phase));
      bodyG.position.y = hop * 0.04;
      bodyG.rotation.x = -hop * 0.12;
      const flap = 0.15 + hop * 0.9;
      wl.rotation.z = -flap; wr.rotation.z = flap;
      headG.rotation.x = lerp(headG.rotation.x, -0.08, k);
      headG.rotation.z = lerp(headG.rotation.z, 0, k);
      tailG.rotation.x = 0.55 + hop * 0.2;
    } else {
      // 閒置：歪頭看人、輕輕呼吸
      const t = ud.t;
      bodyG.position.y = lerp(bodyG.position.y, Math.sin(t * 2.2) * 0.003, k);
      bodyG.rotation.x = lerp(bodyG.rotation.x, 0, k);
      headG.rotation.x = lerp(headG.rotation.x, 0, k);
      headG.rotation.z = lerp(headG.rotation.z, Math.sin(t * 0.9) * 0.22, k);
      wl.rotation.z = lerp(wl.rotation.z, 0, k); wr.rotation.z = lerp(wr.rotation.z, 0, k);
      tailG.rotation.x = lerp(tailG.rotation.x, 0.55, k);
    }
  };
  g.userData.sleep = sleepG;
  g.userData.body = bodyG;
  g.userData.head = headG;
  g.userData.tail = tailG;
  g.userData.tickAnim = tickAnim;
  g.userData.groundPet = true;
  g.userData.worldScale = 1;
  g.userData.petId = PARROT_ID;
  return g;
}

/** 角蛙：亮萊姆綠、深橄欖褐斑紋、又寬又扁、大嘴、眼睛上方尖角、淺色肚子 */
export function makeHornedFrog(): THREE.Group {
  const g = new THREE.Group(); g.name = 'pet_hfrog';
  const greenM = mat(0x9fd23a), darkM = mat(0x4d4a1f), brownM = mat(0x6a5226), bellyM = mat(0xece6c6);
  const mouthM = mat(0x2e2a14), eyeM = mat(0xd8b23c, { roughness: 0.3 }), pupilM = mat(0x111111, { roughness: 0.25, metalness: 0.3 });
  const spark = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const bodyG = new THREE.Group(); bodyG.name = 'frogBody';
  // 身體：寬扁，頭跟身體連在一起
  box(0.16, 0.068, 0.15, greenM, 0, 0.052, 0.01, bodyG);
  box(0.15, 0.022, 0.14, bellyM, 0, 0.022, 0.01, bodyG);
  // 下巴／喉嚨（呼吸會鼓）
  const throat = box(0.11, 0.018, 0.05, bellyM, 0, 0.02, -0.036, bodyG);
  // 大嘴：前緣一條深色線，兩邊往後彎
  box(0.14, 0.006, 0.006, mouthM, 0, 0.04, -0.064, bodyG);
  for (const s of [-1, 1]) { const c = box(0.006, 0.006, 0.05, mouthM, s * 0.075, 0.04, -0.04, bodyG); c.rotation.y = s * 0.25; }
  // 背上斑紋：深橄欖、褐色塊
  const patch = (w: number, d: number, x: number, z: number, m: THREE.Material, ry = 0) => { const p = box(w, 0.006, d, m, x, 0.088, z, bodyG); p.rotation.y = ry; };
  patch(0.03, 0.09, 0, 0.03, darkM);
  patch(0.026, 0.05, -0.05, 0.05, brownM, 0.3);
  patch(0.026, 0.05, 0.05, 0.05, brownM, -0.3);
  patch(0.05, 0.02, -0.035, -0.015, darkM, -0.4);
  patch(0.05, 0.02, 0.035, -0.015, darkM, 0.4);
  patch(0.02, 0.03, -0.065, 0.0, darkM);
  patch(0.02, 0.03, 0.065, 0.0, darkM);
  // 眼睛：凸起＋金色眼＋橫瞳；眼睛上方尖角
  const eyes: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    box(0.042, 0.03, 0.04, greenM, s * 0.045, 0.092, -0.035, bodyG);
    const e = box(0.026, 0.02, 0.022, eyeM, s * 0.05, 0.1, -0.052, bodyG); eyes.push(e);
    box(0.018, 0.005, 0.004, pupilM, s * 0.05, 0.1, -0.064, bodyG);
    box(0.004, 0.004, 0.003, spark, s * 0.044, 0.106, -0.065, bodyG);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.032, 4), greenM);
    horn.position.set(s * 0.048, 0.122, -0.03); horn.rotation.z = -s * 0.25; bodyG.add(horn);
    const hornTip = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.012, 4), darkM);
    hornTip.position.set(s * 0.052, 0.138, -0.03); hornTip.rotation.z = -s * 0.25; bodyG.add(hornTip);
  }
  const sleepG = sleepZ(bodyG, 0.07, 0.15, -0.02);
  g.add(bodyG);
  // 前腳：短、撐在前面；後腳：大腿折起來，跳的時候往後伸
  const fl = new THREE.Group(), fr = new THREE.Group();
  for (const [lg, s] of [[fl, -1], [fr, 1]] as const) {
    lg.position.set(s * 0.07, 0.04, -0.04);
    box(0.02, 0.036, 0.02, greenM, 0, -0.018, 0, lg);
    box(0.034, 0.008, 0.03, greenM, s * 0.006, -0.036, -0.008, lg);
    bodyG.add(lg);
  }
  const hl = new THREE.Group(), hr = new THREE.Group();
  for (const [lg, s] of [[hl, -1], [hr, 1]] as const) {
    lg.position.set(s * 0.078, 0.04, 0.05);
    box(0.03, 0.03, 0.07, greenM, 0, 0, 0.01, lg);
    box(0.03, 0.006, 0.05, darkM, 0, 0.016, 0.01, lg);
    box(0.036, 0.01, 0.05, greenM, s * 0.006, -0.032, -0.01, lg);
    bodyG.add(lg);
  }

  const tickAnim = (_m: THREE.Group, st: PetAnimState) => {
    const ud = g.userData as { t?: number; phase?: number };
    ud.t = (ud.t ?? 0) + st.dt;
    const k = 1 - Math.exp(-12 * st.dt);
    if (st.sleep) {
      sleepG.visible = true;
      for (const e of eyes) e.scale.y = 0.25;
      bodyG.position.y = lerp(bodyG.position.y, -0.006, k);
      bodyG.rotation.x = lerp(bodyG.rotation.x, 0, k);
      hl.rotation.x = lerp(hl.rotation.x, 0, k); hr.rotation.x = lerp(hr.rotation.x, 0, k);
      throat.scale.y = 1;
      return;
    }
    sleepG.visible = false;
    for (const e of eyes) e.scale.y = 1;
    if (st.walk) {
      // 一跳一跳：蹬後腳、頭抬起來、落地趴平
      const spd = Math.max(0.7, st.speed);
      ud.phase = (ud.phase ?? 0) + st.dt * spd * 3.6;
      const air = Math.max(0, Math.sin(ud.phase));
      bodyG.position.y = air * 0.07;
      bodyG.rotation.x = -air * 0.3;
      hl.rotation.x = air * 1.1; hr.rotation.x = air * 1.1;
      fl.rotation.x = -air * 0.5; fr.rotation.x = -air * 0.5;
      throat.scale.y = 1;
    } else {
      // 閒置：趴著不動，喉嚨慢慢鼓
      bodyG.position.y = lerp(bodyG.position.y, 0, k);
      bodyG.rotation.x = lerp(bodyG.rotation.x, 0, k);
      hl.rotation.x = lerp(hl.rotation.x, 0, k); hr.rotation.x = lerp(hr.rotation.x, 0, k);
      fl.rotation.x = lerp(fl.rotation.x, 0, k); fr.rotation.x = lerp(fr.rotation.x, 0, k);
      throat.scale.y = 1 + Math.max(0, Math.sin(ud.t * 2.4)) * 0.8;
    }
  };
  g.userData.sleep = sleepG;
  g.userData.body = bodyG;
  g.userData.tickAnim = tickAnim;
  g.userData.groundPet = true;
  g.userData.worldScale = 1;
  g.userData.petId = HFROG_ID;
  return g;
}
