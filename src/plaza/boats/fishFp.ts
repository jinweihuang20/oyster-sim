/**
 * 廣場釣魚第一人稱：鏡頭在自己頭的眼睛高度、往拋竿方向看；前景只畫兩隻手（膚色＋深色袖子）和手上的竿（路亞竿有紡車捲線器）。
 * 前景模型放在 FP_VM_LAYER，主畫面畫完、清深度後最後才畫（不會插進碼頭／船／海裡）。
 * 動作全部跟著第三人稱同一份姿勢數值（fishPose）：甩竿往前揮、咬餌竿尖往下抖一下、收線搖把轉、拉魚竿彎；待著不動＝靜止。
 * 別人畫面看到的還是第三人稱的你（同步內容不變）。
 * 鏡頭座標：前方＝-Z、右＝+X、上＝+Y。
 */
import * as THREE from 'three';
import type { Gear } from './fishLogic';
import { makeRod, ROD_GRIP, type Rod } from './fishRod';
import { steerPose, type FishPoseSt, type FishPhase } from './fishPose';
import { clampTpPitch } from '../../world/plazaLook';
import { BOAT_LOOK } from './boatLook';

/** 本機偏好（這台、這個玩家；跟其他 oyster- 設定一起） */
export const FISH_FP_KEY = 'oyster-fish-fp';
type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void } | null | undefined;
export function loadFishFp(st: Store): boolean { try { return st?.getItem(FISH_FP_KEY) === '1'; } catch { return false; } }
export function saveFishFp(st: Store, on: boolean) { try { st?.setItem(FISH_FP_KEY, on ? '1' : '0'); } catch { /* 無痕／滿了 */ } }

/** 前景（手＋竿）專用圖層：主畫面、本機角色、對話泡泡都畫完，清深度後才畫 */
export const FP_VM_LAYER = 5;

/** 俯仰：預設稍微往下看水面；上下限（弧度） */
export const FP_PITCH = { def: -0.12, min: -0.95, max: BOAT_LOOK.max, fov: 62, eyeFwd: 0.09 } as const;
const clampP = (v: number) => Math.max(FP_PITCH.min, Math.min(FP_PITCH.max, v));
/** 岸上：沿用第三人稱上下拖的 tpPitch（往下拖＝抬頭、往上拖＝低頭；0.41＝預設） */
export const fpPitchFromTp = (tpPitch: number) => clampP(FP_PITCH.def - (clampTpPitch(tpPitch) - 0.41) * 0.95);
/** 船上：沿用船上上下看的 lookPitch（0＝預設、正的＝抬頭） */
export const fpPitchFromBoat = (look: number) => clampP(FP_PITCH.def + (Number.isFinite(look) ? look : 0));

export type FpRodPose = { a: number; yaw: number; px: number; py: number; pz: number; bend: number };
export type FpPoseIn = { phase: FishPhase; twitch: number };
/**
 * 第三人稱姿勢 → 前景竿子：a＝竿子仰角（0＝水平往前），yaw＝往左偏，(px,py,pz)＝握把在鏡頭座標的位置（不含畫面比例），bend＝竿彎。
 * 蓄力＝竿往上往後（會出畫面）、甩竿＝往前揮下來；咬餌＝竿尖多往下彎一點再抖；捲線／拉魚＝照姿勢。
 */
export function fpRodPose(st: Pick<FishPoseSt, 'pitch' | 'bend' | 'hy' | 'hz' | 'steer' | 'steerK'>, inp: FpPoseIn, t: number, out: FpRodPose): FpRodPose {
  out.a = Math.max(-0.1, Math.min(1.3, st.pitch * 0.66 + 0.04));
  const sd = st.steer ? steerPose(st.steer, st.steerK).side : 0;
  out.yaw = 0.2 - sd * 0.45;
  out.px = 0; out.py = (st.hy - 0.02) * 0.45; out.pz = (st.hz + 0.28) * 0.45;
  // 蓄力往後：握把也往上往後一點
  if (inp.phase === 'charge') { const k = Math.max(0, Math.min(1, (st.pitch - 0.75) / 1.3)); out.py += 0.06 * k; out.px += 0.03 * k; }
  // 握把不要往鏡頭靠（手會突然變很大）
  out.pz = Math.min(out.pz, 0.02);
  let b = st.bend;
  // 咬餌／浮標沉下：竿尖往下壓＋快速抖（第三人稱的 ±0.06 在近距離看不出來，前景放大）
  if (inp.twitch > 0 && inp.phase === 'wait') b += inp.twitch * (0.14 + Math.sin(t * 34) * 0.09);
  out.bend = Math.max(-1, Math.min(1, b));
  return out;
}

/** 握把在畫面的位置：右下角（依畫面比例，直式手機不會跑出畫面、手不會太大） */
export function fpGripSpot(fovDeg: number, aspect: number, out: THREE.Vector3) {
  // 直式手機：畫面窄，手放遠一點（看起來小一點），不要佔掉半個畫面
  const z = 0.6 / Math.pow(Math.max(0.5, Math.min(1, aspect)), 0.85), hh = Math.tan((fovDeg * Math.PI) / 360) * z, hw = hh * Math.max(0.3, aspect);
  return out.set(Math.min(0.2, hw * 0.58), -hh * 0.6, -z);
}

/** 頂點色小工具 */
const COL = new THREE.Color();
function paint(g: THREE.BufferGeometry, hex: number) {
  const gg = g.index ? g.toNonIndexed() : g; if (gg !== g) g.dispose();
  const n = gg.getAttribute('position').count, a = new Float32Array(n * 3); COL.setHex(hex);
  for (let i = 0; i < n; i++) { a[i * 3] = COL.r; a[i * 3 + 1] = COL.g; a[i * 3 + 2] = COL.b; }
  gg.setAttribute('color', new THREE.BufferAttribute(a, 3)); gg.deleteAttribute('uv');
  return gg;
}
const SKIN = 0xe8bc98, SLEEVE = 0x2b3440, CUFF = 0x1d242d;
/**
 * 一隻手臂（一個 mesh）：拳頭在原點、手臂沿 +Z 往後（lookAt 肩膀）。lo＝手機／省電：少一點面、沒有大拇指和袖口。
 * 手臂長約 1.3 公尺（後段一定在畫面外）。
 */
export function fpArmGeo(lo: boolean, left: boolean) {
  const parts: THREE.BufferGeometry[] = [];
  const fist = new THREE.BoxGeometry(0.066, 0.06, 0.08); fist.translate(0, 0, 0.0); parts.push(paint(fist, SKIN));
  if (!lo) {
    const th = new THREE.BoxGeometry(0.026, 0.026, 0.05); th.translate(left ? 0.03 : -0.03, 0.022, -0.016); parts.push(paint(th, SKIN));
  }
  const wr = new THREE.CylinderGeometry(0.026, 0.028, 0.07, lo ? 5 : 7); wr.rotateX(Math.PI / 2); wr.translate(0, 0, 0.07); parts.push(paint(wr, SKIN));
  if (!lo) { const cf = new THREE.CylinderGeometry(0.041, 0.041, 0.03, 8); cf.rotateX(Math.PI / 2); cf.translate(0, 0, 0.11); parts.push(paint(cf, CUFF)); }
  const sl = new THREE.CylinderGeometry(0.038, 0.055, 1.2, lo ? 5 : 8); sl.rotateX(Math.PI / 2); sl.translate(0, 0, 0.11 + 0.6); parts.push(paint(sl, SLEEVE));
  // 合併
  let n = 0; for (const p of parts) n += p.getAttribute('position').count;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
  for (const p of parts) { pos.set(p.getAttribute('position').array as Float32Array, o * 3); col.set(p.getAttribute('color').array as Float32Array, o * 3); o += p.getAttribute('position').count; p.dispose(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export type FpViewmodel = {
  root: THREE.Group;
  /** 每幀（鏡頭擺好之後）：跟著鏡頭、照姿勢擺竿和手 */
  update(cam: THREE.PerspectiveCamera, gear: Gear, st: FishPoseSt, inp: FpPoseIn, t: number): void;
  /** 竿尖世界座標（線從這裡出去） */
  tipWorld(out: THREE.Vector3): THREE.Vector3;
  hide(): void;
  readonly rod: Rod | null;
  dispose(): void;
};

/** 肩膀（鏡頭座標，畫面外） */
const SH_R = new THREE.Vector3(0.3, -0.5, 0.2), SH_L = new THREE.Vector3(-0.32, -0.52, 0.2);

export function makeFpViewmodel(scene: THREE.Object3D, lo: boolean): FpViewmodel {
  const root = new THREE.Group(); root.name = 'fishFpVm'; root.visible = false; root.matrixAutoUpdate = true;
  const pivot = new THREE.Group(); pivot.rotation.order = 'YXZ'; root.add(pivot);
  const armMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: lo });
  const armR = new THREE.Mesh(fpArmGeo(lo, false), armMat), armL = new THREE.Mesh(fpArmGeo(lo, true), armMat);
  for (const m of [armR, armL]) { m.frustumCulled = false; m.castShadow = m.receiveShadow = false; m.renderOrder = 1; root.add(m); }
  scene.add(root);
  let rod: Rod | null = null;
  const pose: FpRodPose = { a: 0, yaw: 0, px: 0, py: 0, pz: 0, bend: 0 };
  const grip = new THREE.Vector3(), v = new THREE.Vector3(), sh = new THREE.Vector3();
  const setLayer = () => root.traverse(o => o.layers.set(FP_VM_LAYER));
  setLayer();
  /** 手臂放在 at（root 座標），朝肩膀 to */
  const place = (m: THREE.Mesh, at: THREE.Vector3, to: THREE.Vector3, roll: number) => {
    m.position.copy(at);
    // lookAt 在 root 底下：先算世界的肩膀點
    m.up.set(0, 1, 0);
    m.lookAt(sh.copy(to).applyMatrix4(root.matrixWorld));
    m.rotateZ(roll);
  };
  return {
    root,
    get rod() { return rod; },
    update(cam, gear, st, inp, t) {
      if (!rod || rod.kind !== gear) {
        rod?.dispose(); rod = makeRod(gear);
        rod.g.position.set(0, -ROD_GRIP[gear], 0);
        rod.g.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = m.receiveShadow = false; m.frustumCulled = false; } });
        pivot.add(rod.g); setLayer();
      }
      cam.updateMatrixWorld();
      cam.matrixWorld.decompose(root.position, root.quaternion, root.scale);
      root.scale.set(1, 1, 1);
      fpRodPose(st, inp, t, pose);
      fpGripSpot(cam.fov, cam.aspect, grip);
      // 路亞竿短、捲線器在握把前下方：手抬高一點、竿子仰高一點，捲線器和搖把才看得到
      if (gear === 'lure') { grip.y *= 0.7; grip.x *= 0.85; pose.a = Math.min(1.3, pose.a + 0.14); }
      pivot.position.set(grip.x + pose.px, grip.y + pose.py, grip.z + pose.pz);
      pivot.rotation.set(pose.a - Math.PI / 2, pose.yaw, -0.08);
      rod.setBend(pose.bend);
      rod.setCrank(st.crank);
      root.visible = true;
      root.updateMatrixWorld(true);
      // 右手握握把（竿子在拳頭裡）；左手：路亞＝捏著搖把（跟著轉），垂釣＝握在前面的竿身
      place(armR, v.copy(pivot.position).add(sh.set(0.012, -0.012, 0.01)), SH_R, 0.2);
      rod.handLLocal(v);
      rod.g.localToWorld(v); root.worldToLocal(v);
      if (gear === 'lure') v.x -= 0.03;
      place(armL, v, SH_L, -0.3);
      root.updateMatrixWorld(true);
    },
    tipWorld(out) {
      if (!rod) return out.copy(root.position);
      rod.tipLocal(out); rod.g.updateWorldMatrix(true, false);
      return out.applyMatrix4(rod.g.matrixWorld);
    },
    hide() { root.visible = false; },
    dispose() {
      rod?.dispose(); rod = null;
      armR.geometry.dispose(); armL.geometry.dispose(); armMat.dispose();
      root.removeFromParent();
    },
  };
}
