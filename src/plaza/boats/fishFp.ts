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
import { steerPose, solveFishHands, newFishHands, CAST_FLICK, CHARGE, type FishPoseSt, type FishPoseIn, type FishPhase } from './fishPose';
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

export type FpRodPose = { a: number; yaw: number; roll: number; px: number; py: number; pz: number; bend: number; camYaw: number; camRoll: number; camPitch: number };
/** fight＝拉魚中才有：steer＝玩家搖桿左右（-1 左～1 右，原始值）、pull＝魚／線在鏡頭的哪一邊（弧度，正＝左）、ten＝張力 0～1 */
export type FpPoseIn = { phase: FishPhase; twitch: number; fight?: { steer: number; pull: number; ten: number } | null; /** 線頭世界座標（竿子往那邊彎；沒有＝預設彎向） */ aim?: { x: number; y: number; z: number } | null };
/** 拉魚左右對抗：前景平滑後的量（k＝拉魚權重 0～1，進出拉魚平順淡入淡出） */
export type FpFight = { k: number; s: number; pull: number; ten: number };
export const newFpFight = (): FpFight => ({ k: 0, s: 0, pull: 0, ten: 0 });
/**
 * 拉魚對抗幅度（弧度／鏡頭座標公尺）：
 * 玩家往左右拉（steer）：竿子往那邊倒、雙手和肩膀跟著移——直接照第三人稱的雙手解（fpSteerFrom3p），這裡只多偏一點 yawS、鏡頭跟著轉 camS；
 * 魚往哪邊拉（pull）：竿尖被拖過去 yawP、側傾 rollP、手被拖 pxP、鏡頭被帶 camP；張力越大竿越彎 bendT。
 * rate＝反應速度（玩家反拉要跟手：比第三人稱的 STEER.rate 4.5 快很多）。
 */
export const FP_FIGHT = { yawS: 0, camS: 0.06, camRollS: 0.05, yawP: 0.4, rollP: 0.3, pxP: 0.05, camP: 0.07, rollMax: 1.45, pullMax: 0.7, bendT: 0.14, bendS: 0.08, rateS: 12, rateP: 7, rateK: 6 } as const;
/** 往下一幀（純數值、不配置）：玩家反拉快速跟上、魚拉的方向稍慢、不在拉魚就淡出 */
export function stepFpFight(f: FpFight, raw: FpPoseIn['fight'], dt: number): FpFight {
  dt = Math.max(0, Math.min(0.1, dt));
  const e = (r: number) => 1 - Math.exp(-dt * r);
  const on = !!raw;
  f.k += ((on ? 1 : 0) - f.k) * e(FP_FIGHT.rateK);
  const sT = on ? Math.max(-1, Math.min(1, raw!.steer || 0)) : 0;
  const pT = on ? Math.max(-FP_FIGHT.pullMax, Math.min(FP_FIGHT.pullMax, Number.isFinite(raw!.pull) ? raw!.pull : 0)) : 0;
  f.s += (sT - f.s) * e(FP_FIGHT.rateS);
  f.pull += (pT - f.pull) * e(FP_FIGHT.rateP);
  f.ten += ((on ? Math.max(0, Math.min(1, raw!.ten || 0)) : 0) - f.ten) * e(10);
  if (!on && f.k < 0.002) { f.k = 0; f.s = 0; f.pull = 0; f.ten = 0; }
  return f;
}
/**
 * 第三人稱姿勢 → 前景竿子：a＝竿子仰角（0＝水平往前），yaw＝往左偏，(px,py,pz)＝握把在鏡頭座標的位置（不含畫面比例），bend＝竿彎。
 * 蓄力＝竿往上往後（會出畫面）、甩竿＝往前揮下來；咬餌＝竿尖多往下彎一點再抖；捲線／拉魚＝照姿勢。
 */
/**
 * 拋竿幅度（前景）：蓄力 k＝0～1（照竿子往後的程度）——手抬高 py、往右 px、竿往右後倒 roll／yaw、竿可以立到 aMax、鏡頭微微後仰 camUp；
 * 往前甩：鏡頭往前點一下 camDown、竿多彎 bend（以前：手只抬 0.06／右 0.03、竿最多 1.3、沒有側倒和鏡頭）。
 */
export const FP_CAST = { py: 0.12, px: 0.07, roll: 0.3, yaw: 0.2, aMax: 1.55, camUp: 0.06, camDown: 0.05, bend: 0.15 } as const;
/** 第三人稱蓄力滿力仰角；前景 k 照這個對齊側拋幅度（不要再用舊的過頂 2.4） */
const FP_CHARGE_PITCH = CHARGE.pitch0 + CHARGE.pitch;
export function fpRodPose(st: Pick<FishPoseSt, 'pitch' | 'bend' | 'hy' | 'hz' | 'steer' | 'steerK'> & { castT?: number }, inp: FpPoseIn, t: number, out: FpRodPose, fx?: FpFight | null, wide = 1, sv?: FpSteer | null): FpRodPose {
  const casting = inp.phase === 'charge' || inp.phase === 'cast';
  // 收線時輕輕帶竿（照第三人稱姿勢）；拉魚的左右對抗另外用 fx（比較大、比較快），兩個交叉淡入
  const fk = fx ? fx.k : 0;
  out.yaw = 0.2; out.roll = -0.08; out.camYaw = 0; out.camRoll = 0; out.camPitch = 0;
  out.px = 0; out.py = (st.hy - 0.02) * 0.45; out.pz = (st.hz + 0.28) * 0.45;
  // 左右拉（收線輕帶／拉魚拉到底）：照第三人稱雙手解——竿子往那邊倒、雙手跟著移
  if (sv) { out.roll += sv.roll; out.yaw += sv.yaw; out.px += sv.dx; out.py += sv.dy; out.pz += sv.dz; }
  // 蓄力往後：握把也往上往後一點
  // 蓄力／甩竿前段：竿子越往後，手越往右上舉、竿往右後倒（側拋），鏡頭跟著身體微微後仰
  let bk = 0;
  let k = 0;
  if (casting) {
    k = Math.max(0, Math.min(1, (st.pitch - 0.75) / Math.max(0.2, FP_CHARGE_PITCH - 0.75)));
    out.py += FP_CAST.py * k; out.px += FP_CAST.px * k * (wide - 0.5) * 2; out.roll -= FP_CAST.roll * k * wide; out.yaw -= FP_CAST.yaw * k * wide; out.camPitch += FP_CAST.camUp * k;
    // 往前甩那一下：鏡頭往前點、竿身多彎（竿尖落後）
    const ct = st.castT ?? -1;
    if (inp.phase === 'cast' && ct >= 0 && ct < CAST_FLICK) { const w = Math.sin(Math.PI * ct / CAST_FLICK); out.camPitch -= FP_CAST.camDown * w; bk = FP_CAST.bend * w; }
  }
  // 拋竿仰角跟第三人稱 pitch 對齊（滿力→aMax、甩到前下→低），不要卡在中段
  out.a = casting
    ? Math.max(-0.1, Math.min(FP_CAST.aMax, st.pitch * (FP_CAST.aMax / FP_CHARGE_PITCH)))
    : Math.max(-0.1, Math.min(1.3, st.pitch * 0.66 + 0.04));
  // 握把不要往鏡頭靠（手會突然變很大）
  // 往肩上拉的時候握把往身體收（靠近鏡頭一點）
  out.pz = Math.min(out.pz, 0.02 + (sv ? Math.max(0, sv.dz) : 0));
  let b = st.bend + bk;
  // 咬餌／浮標沉下：竿尖往下壓＋快速抖（第三人稱的 ±0.06 在近距離看不出來，前景放大）
  if (inp.twitch > 0 && inp.phase === 'wait') b += inp.twitch * (0.14 + Math.sin(t * 34) * 0.09);
  if (fx && fk > 0) {
    // 拉魚對抗：玩家往右拉＝竿子／手往右、鏡頭微微右轉；魚往左拉＝竿尖被拖到左邊；張力大竿更彎
    const F = FP_FIGHT;
    // 魚拉的部分 wide＝畫面寬窄（直式手機小一點）；玩家拉的部分照第三人稱（sv），直式手機竿子、手可以出畫面一部分
    out.yaw += fk * (-fx.s * F.yawS + fx.pull * F.yawP);
    out.roll = Math.max(-F.rollMax, Math.min(F.rollMax, out.roll + fk * fx.pull * F.rollP));
    out.px += fk * wide * -fx.pull * F.pxP;
    out.camYaw = fk * (-fx.s * F.camS + fx.pull * F.camP);
    out.camRoll = fk * (-fx.s * F.camRollS);
    b += fk * (fx.ten * F.bendT + Math.abs(fx.s) * F.bendS);
  }
  out.bend = Math.max(-1, Math.min(1, b));
  return out;
}

/**
 * 第三人稱雙手解換到第一人稱：pull＝往肩上拉的量（0～1）、dir＝拉到那時竿子的方向（鏡頭座標：第三人稱看到的世界方向，含身體後仰），
 * yaw＝收線輕帶的偏、握把位移 dx／dy／dz（公尺，鏡頭≈身體座標）、兩邊肩膀位移；roll 保留給舊呼叫（現在都是 0）
 */
export type FpSteer = { roll: number; yaw: number; dx: number; dy: number; dz: number; pull: number; dir: THREE.Vector3; shR: THREE.Vector3; shL: THREE.Vector3 };
export const newFpSteer = (): FpSteer => ({ roll: 0, yaw: 0, dx: 0, dy: 0, dz: 0, pull: 0, dir: new THREE.Vector3(0, 1, 0), shR: new THREE.Vector3(), shL: new THREE.Vector3() });
const _h1 = newFishHands(), _h0 = newFishHands(), _sq = new THREE.Quaternion(), _se = new THREE.Euler(), _sv = new THREE.Vector3(), _sw = new THREE.Vector3();
const _pin: FishPoseIn = { phase: 'fight', power: 0, reel: true, tension: 0, lure: true, twitch: 0, steer: 0 };
const _ax = new THREE.Vector3(1, 0, 0);
const yawAng = (v: THREE.Vector3) => Math.atan2(v.x, -v.z);
/**
 * 第一人稱的手＝第三人稱人物自己看到的手：同一個 solveFishHands（竿方向、右手握把、左手在竿上），
 * 加上胸口轉向／側傾（身體座標），跟沒左右拉時比的差＝前景竿子要多倒多少、手和肩膀要移多少。
 * 拉魚（k＝1）用前景比較快的 s；收線輕帶（k＝0）用第三人稱的 st.steer，竿子平平往前所以用偏（yaw）不用倒（roll）。
 */
export function fpSteerFrom3p(st: FishPoseSt, gear: Gear, phase: FishPhase, fx: FpFight | null, rod: Rod, out: FpSteer): FpSteer {
  const fk = fx ? fx.k : 0;
  const s = st.steer + ((fx ? fx.s : 0) - st.steer) * fk, k = st.steerK + (1 - st.steerK) * fk;
  out.roll = 0; out.yaw = 0; out.dx = 0; out.dy = 0; out.dz = 0; out.pull = 0; out.shR.set(0, 0, 0); out.shL.set(0, 0, 0);
  if (Math.abs(s) < 1e-4 || (phase !== 'fight' && phase !== 'wait')) return out;
  _pin.phase = phase; _pin.lure = gear === 'lure'; _pin.tension = fx ? fx.ten : 0;
  solveFishHands(st, _pin, rod, _h0, 0, k);
  solveFishHands(st, _pin, rod, _h1, s, k);
  const sp = steerPose(s, k);
  // 竿子：跟第三人稱一樣在身體座標（把胸口轉向、側傾、站姿右轉的那份加回來）
  _se.set(0, sp.twist + (-0.12 - 0.1 * st.brace) * Math.min(1, Math.abs(s)) * k, sp.roll); _sq.setFromEuler(_se);
  _sv.copy(_h1.dir).applyQuaternion(_sq);
  // 拉魚：竿子要轉到的方向（往那邊肩膀上方、往後）＝第三人稱世界裡看到的（加上身體後仰；鏡頭不跟著後仰）
  out.pull = _h1.pull * FP_PULL.turn;
  out.dir.copy(_sv).applyAxisAngle(_ax, st.lean);
  out.yaw = -(yawAng(_sv) - yawAng(_h0.dir)) * (1 - k);
  // 握把位移：往肩上拉的時候鏡頭（頭）跟著胸口一起傾，握把在胸口座標裡往肩膀收就是畫面上看到的（不再加側傾，不然變成往下倒）
  const np = 1 - _h1.pull;
  _se.set(0, sp.twist * np, sp.roll * np); _sq.setFromEuler(_se);
  _sw.copy(_h1.grip).applyQuaternion(_sq).sub(_h0.grip);
  _se.set(0, sp.twist, sp.roll); _sq.setFromEuler(_se);
  // 前景比例：鏡頭就在肩膀旁邊，照第三人稱整個舉上來手臂會蓋住半個畫面——往上、往鏡頭只取一部分
  out.dx = _sw.x; out.dy = _sw.y * (1 - (1 - FP_PULL.lift) * _h1.pull); out.dz = _sw.z * (1 - (1 - FP_PULL.near) * _h1.pull);
  for (const [o, x] of [[out.shR, 0.22], [out.shL, -0.22]] as const) o.set(x, 0.33, 0).applyQuaternion(_sq).sub(_sw.set(x, 0.33, 0));
  return out;
}

/** 握把在畫面的位置：右下角（依畫面比例，直式手機不會跑出畫面、手不會太大） */
export function fpGripSpot(fovDeg: number, aspect: number, out: THREE.Vector3) {
  // 直式手機：畫面窄，手放遠一點（看起來小一點），不要佔掉半個畫面
  const z = 0.6 / Math.pow(Math.max(0.5, Math.min(1, aspect)), 0.85), hh = Math.tan((fovDeg * Math.PI) / 360) * z, hw = hh * Math.max(0.3, aspect);
  return out.set(Math.min(0.2, hw * 0.58), -hh * 0.6, -z);
}

/** 畫面寬窄係數：直式手機（約 0.46）≈0.55、方形以上＝1 */
export const fpWide = (aspect: number) => 0.55 + 0.45 * Math.max(0, Math.min(1, (aspect - 0.45) / 0.55));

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
  update(cam: THREE.PerspectiveCamera, gear: Gear, st: FishPoseSt, inp: FpPoseIn, t: number, dt?: number): void;
  /** 拉魚對抗的平滑狀態（測試／除錯） */
  readonly fight: FpFight;
  /** 竿尖世界座標（線從這裡出去） */
  tipWorld(out: THREE.Vector3): THREE.Vector3;
  hide(): void;
  readonly rod: Rod | null;
  dispose(): void;
};

const _pinVm: FishPoseIn = { phase: 'fight', power: 0, reel: true, tension: 0, lure: false, twitch: 0, steer: 0 };
/** 肩膀（鏡頭座標，畫面外） */
const SH_R = new THREE.Vector3(0.3, -0.5, 0.2), SH_L = new THREE.Vector3(-0.32, -0.52, 0.2);

/**
 * 拉魚左右拉時的前景手臂（t2167u）：拳頭跟前臂是一塊（手腕不另外轉），竿子穿過拳頭（拳頭 +Y＝竿子方向、大拇指在上），
 * 竿子倒向一邊是整條前臂跟著轉（像真的旋前／旋後），不是手腕手掌自己轉。
 * 前臂方向＝從手往手肘：肩膀（畫面外）到手做兩段 IK，手肘往外、往下（右手往右下、左手往左下），
 * 跟第三人稱的肩－肘－手同一個做法；再限制前臂跟竿子的夾角在 90°±wrist（手腕不會往後折）。
 * limb＝上臂／前臂各是肩到手距離的幾倍（越大手肘越彎）。
 */
/** 第一人稱往肩上拉：握把往上／往鏡頭取第三人稱的幾成、竿子轉過去幾成（其餘留在畫面裡） */
export const FP_PULL = { lift: 0.45, near: 0.4, turn: 0.8 } as const;
export const FP_ARM = { wrist: 0.65, limb: 0.62, poleOut: 0.8, poleDown: 1, poleBack: 1.2 } as const;
const _fa = new THREE.Vector3(), _fb = new THREE.Vector3(), _fc = new THREE.Vector3(), _fm = new THREE.Matrix4();
/** 前臂方向（從手往手肘，root 座標）；side＝+1 右手、-1 左手；g＝拳頭握的竿子方向（單位向量） */
export function fpForearmDir(hand: THREE.Vector3, shoulder: THREE.Vector3, g: THREE.Vector3, side: number, out: THREE.Vector3) {
  _fa.copy(shoulder).sub(hand);
  const L = Math.max(1e-4, _fa.length()); _fa.multiplyScalar(1 / L);
  const u = FP_ARM.limb * L, a = L / 2, h = Math.sqrt(Math.max(0, u * u - a * a));
  _fb.set(side * FP_ARM.poleOut, -FP_ARM.poleDown, FP_ARM.poleBack);
  _fb.addScaledVector(_fa, -_fb.dot(_fa));
  if (_fb.lengthSq() < 1e-8) _fb.set(side, 0, 0); else _fb.normalize();
  out.copy(_fa).multiplyScalar(a).addScaledVector(_fb, h).normalize();
  // 手腕：前臂跟竿子的夾角夾在 90°±wrist
  const c = out.dot(g), lim = Math.sin(FP_ARM.wrist);
  if (Math.abs(c) > lim) {
    _fc.copy(out).addScaledVector(g, -c);
    if (_fc.lengthSq() < 1e-8) _fc.set(0, -1, 0).addScaledVector(g, -g.y);
    _fc.normalize();
    out.copy(_fc).multiplyScalar(Math.cos(FP_ARM.wrist)).addScaledVector(g, Math.sign(c) * lim).normalize();
  }
  return out;
}
/** 拳頭＋前臂的方向：+Z＝前臂（往手肘）、+Y＝竿子穿過拳頭的方向（去掉沿前臂的分量） */
export function fpArmQuat(fore: THREE.Vector3, g: THREE.Vector3, out: THREE.Quaternion) {
  _fb.copy(g).addScaledVector(fore, -g.dot(fore));
  if (_fb.lengthSq() < 1e-8) _fb.set(0, 1, 0).addScaledVector(fore, -fore.y);
  _fb.normalize();
  _fc.crossVectors(_fb, fore).normalize();
  _fm.makeBasis(_fc, _fb, fore);
  return out.setFromRotationMatrix(_fm);
}

export function makeFpViewmodel(scene: THREE.Object3D, lo: boolean): FpViewmodel {
  const root = new THREE.Group(); root.name = 'fishFpVm'; root.visible = false; root.matrixAutoUpdate = true;
  const pivot = new THREE.Group(); pivot.rotation.order = 'YXZ'; root.add(pivot);
  const armMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: lo });
  const armR = new THREE.Mesh(fpArmGeo(lo, false), armMat), armL = new THREE.Mesh(fpArmGeo(lo, true), armMat);
  for (const m of [armR, armL]) { m.frustumCulled = false; m.castShadow = m.receiveShadow = false; m.renderOrder = 1; root.add(m); }
  scene.add(root);
  let rod: Rod | null = null;
  const pose: FpRodPose = { a: 0, yaw: 0, roll: 0, px: 0, py: 0, pz: 0, bend: 0, camYaw: 0, camRoll: 0, camPitch: 0 };
  const fight = newFpFight();
  const grip = new THREE.Vector3(), v = new THREE.Vector3(), sh = new THREE.Vector3(), shR = new THREE.Vector3(), shL = new THREE.Vector3();
  const sv = newFpSteer(), hands = newFishHands();
  const setLayer = () => root.traverse(o => o.layers.set(FP_VM_LAYER));
  setLayer();
  const rodDir = new THREE.Vector3(), fore = new THREE.Vector3(), qFight = new THREE.Quaternion();
  /**
   * 手臂放在 at（root 座標），朝肩膀 to；拉魚（fk）淡入成「拳頭跟前臂一塊、竿子穿過拳頭、前臂從手肘來」
   * （以前一直是直直指向肩膀＋固定扭一下：竿子倒向一邊時看起來像手腕手掌在轉、往右拉手臂從反方向過來）
   */
  const place = (m: THREE.Mesh, at: THREE.Vector3, to: THREE.Vector3, roll: number, side: number, fk: number) => {
    m.position.copy(at);
    // lookAt 在 root 底下：先算世界的肩膀點
    m.up.set(0, 1, 0);
    m.lookAt(sh.copy(to).applyMatrix4(root.matrixWorld));
    m.rotateZ(roll);
    if (fk > 0.001) {
      fpArmQuat(fpForearmDir(at, to, rodDir, side, fore), rodDir, qFight);
      m.quaternion.slerp(qFight, Math.min(1, fk));
    }
  };
  return {
    root,
    get rod() { return rod; },
    fight,
    update(cam, gear, st, inp, t, dt = 1 / 60) {
      if (!rod || rod.kind !== gear) {
        rod?.dispose(); rod = makeRod(gear);
        rod.g.position.set(0, -ROD_GRIP[gear], 0);
        rod.g.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = m.receiveShadow = false; m.frustumCulled = false; } });
        pivot.add(rod.g); setLayer();
      }
      stepFpFight(fight, inp.phase === 'fight' ? inp.fight : null, dt);
      fpSteerFrom3p(st, gear, inp.phase, fight, rod, sv);
      fpRodPose(st, inp, t, pose, fight, fpWide(cam.aspect), sv);
      // 拉魚／拋竿：鏡頭被帶著轉一點（main 每幀重擺鏡頭，這裡只疊在這一幀上）
      if (pose.camYaw || pose.camRoll || pose.camPitch) {
        cam.rotation.order = 'YXZ';
        cam.rotation.x += pose.camPitch; cam.rotation.y += pose.camYaw; cam.rotation.z += pose.camRoll;
      }
      cam.updateMatrixWorld();
      cam.matrixWorld.decompose(root.position, root.quaternion, root.scale);
      root.scale.set(1, 1, 1);
      fpGripSpot(cam.fov, cam.aspect, grip);
      // 路亞竿短、捲線器在握把前下方：手抬高一點、竿子仰高一點，捲線器和搖把才看得到
      if (gear === 'lure') { grip.y *= 0.7; grip.x *= 0.85; pose.a = Math.min(1.3, pose.a + 0.14); }
      // 左右擺動時手不要跑出畫面（直式手機最窄）
      // 用握把實際的深度算（往肩上拉的時候握把會靠近鏡頭）
      const hw = Math.tan((cam.fov * Math.PI) / 360) * -(grip.z + pose.pz) * Math.max(0.3, cam.aspect);
      // 左右拉：手跟著竿子移（第三人稱的位移），直式手機可以到畫面邊上一點，但拳頭還看得到
      const gx = Math.max(-hw * (0.75 + 0.15 * sv.pull), Math.min(hw * (0.78 + 0.15 * sv.pull), grip.x + pose.px));
      pivot.position.set(gx, grip.y + pose.py, grip.z + pose.pz);
      pivot.rotation.set(pose.a - Math.PI / 2, pose.yaw, pose.roll);
      // 拉魚往左右拉：竿子往那邊肩膀上方、往後立起來（轉到第三人稱同一個方向）
      if (sv.pull > 0) {
        rodDir.set(0, 1, 0).applyQuaternion(pivot.quaternion);
        fore.copy(rodDir).lerp(sv.dir, sv.pull).normalize();
        pivot.quaternion.premultiply(qFight.setFromUnitVectors(rodDir, fore));
      }
      rod.setAim(inp.aim ?? null, dt);
      rod.setBend(pose.bend);
      rod.setCrank(st.crank);
      root.visible = true;
      root.updateMatrixWorld(true);
      // 右手握握把（竿子在拳頭裡）；左手：路亞＝捏著搖把（跟著轉），垂釣＝握在前面的竿身
      // 肩膀跟著身體側傾／轉向（第三人稱同一份）
      shR.copy(SH_R).add(sv.shR); shL.copy(SH_L).add(sv.shL);
      rodDir.set(0, 1, 0).applyQuaternion(pivot.quaternion);
      // 只在左右拉的時候換成新的手臂（拉魚正中間維持原本的樣子）：拉越多越淡入
      const sa = Math.min(1, Math.abs(fight.s) / 0.6), fk = fight.k * sa * sa * (3 - 2 * sa);
      place(armR, v.copy(pivot.position).add(sh.set(0.012, -0.012, 0.01)), shR, 0.2, 1, fk);
      // 拋竿（蓄力／甩）：左手改握竿尾（雙手握把），不然竿子立起來時左手臂會橫過整個畫面
      const castHold = inp.phase === 'charge' || inp.phase === 'cast';
      // 垂釣竿拉魚：左手握在右手上面一點（不要握到前面竿身，左右擺的時候手臂才不會橫過畫面）
      if (castHold) v.set(0, 0.05, 0);
      else if (gear === 'float' && inp.phase === 'fight') {
        // 跟第三人稱同一個握法：握在右手上面一點，往右拉到底滑到右手下面握竿尾
        _pinVm.phase = 'fight'; _pinVm.lure = false;
        const fk = fight.k, s = st.steer + (fight.s - st.steer) * fk;
        v.copy(solveFishHands(st, _pinVm, rod, hands, s, st.steerK + (1 - st.steerK) * fk).handLRod);
      } else rod.handLLocal(v);
      rod.g.localToWorld(v); root.worldToLocal(v);
      if (gear === 'lure' && !castHold) v.x -= 0.03;
      place(armL, v, shL, -0.3, -1, fk);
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
