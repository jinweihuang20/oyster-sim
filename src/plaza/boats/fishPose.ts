/**
 * 釣魚動作：持竿、甩竿（往後蓄力→往前甩）、拉竿（竿子立高、身體後仰、竿彎）、捲線（左手轉捲線器搖把）。
 * stepFishPose＝純數值（平滑跟隨，可測試）；applyFishPose＝把數值套到人物手臂＋釣竿。
 * 手的座標都是 torso 座標（前方＝-Z、右手＝+X）。
 */
import * as THREE from 'three';
import { placePlazaArmChain, type PlayerRig } from '../../dm/character';
import type { Rod } from './fishRod';
import { ROD_GRIP } from './fishRod';
import { jerkSt } from './fishSync';

export type FishPhase = 'off' | 'hold' | 'charge' | 'cast' | 'wait' | 'fight' | 'show';
export type FishPoseIn = {
  phase: FishPhase;
  /** 蓄力 0～1 */
  power: number;
  /** 正在捲線 */
  reel: boolean;
  /** 拉扯張力 0～1（拉魚時） */
  tension: number;
  /** 路亞竿 */
  lure: boolean;
  /** 魚在咬／動竿：小抖動 0～1 */
  twitch: number;
  /** 抽竿次數（每按一次 +1；跟上次不一樣＝這幀抽竿）。路亞等待／捲線中才有動作 */
  jerk?: number;
  /** 拉魚／收線時搖桿左右 -1～1（往左拉＜0、往右拉＞0）；別人的沒有就當 0 */
  steer?: number;
};
export type FishPoseSt = {
  pitch: number; side: number;
  hx: number; hy: number; hz: number;
  lean: number;
  bend: number; bendV: number;
  crank: number;
  /** 甩竿開始後經過的秒數（<0＝不在甩） */
  castT: number;
  /** 中魚揚竿（剛進入拉魚）後經過的秒數（<0＝不在揚竿） */
  hookT: number;
  /** 腳站穩（弓步、膝蓋微彎、重心放低）0～1；braceW＝腳現在是不是被這裡改過（收掉時要還原一次） */
  brace: number; braceW: boolean;
  /** 抽竿動作開始後經過的秒數（<0＝不在抽）；jerkN＝看過的抽竿次數 */
  jerkT: number; jerkN: number;
  /** 拉魚／收線往左右拉（平滑後 -1～1）；rollW＝torso 側傾被這裡改過（收掉時還原一次） */
  steer: number; rollW: boolean;
  /** 左右拉的幅度：0＝收線輕輕帶竿（STEER_REEL）、1＝中魚搏鬥（STEER）；平滑切換 */
  steerK: number;
  prev: FishPhase;
  t: number;
};

/** 甩竿往前甩的時間（秒）：短＝甩得快、俐落（以前 0.32） */
export const CAST_FLICK = 0.26;
/** 甩完的順勢（秒）：竿子往前下壓過頭一點、身體跟著往前，再慢慢回到等魚姿勢 */
export const CAST_FOLLOW = 0.34;
/** 中魚揚竿：往上猛拉的時間（秒） */
export const HOOK_SET = 0.38;
/** 抽竿：手腕往上往後一甩、再慢慢放回（秒） */
export const JERK_T = 0.36;
/** 抽竿往上甩到頂的時間點（佔整段比例） */
const JERK_UP = 0.24;
/** 抽竿的力道曲線 0→1→0：前段很快甩到頂、後段平順放回 */
export function jerkEnv(u: number) {
  if (u <= 0 || u >= 1) return 0;
  return u < JERK_UP ? Math.sin((Math.PI / 2) * (u / JERK_UP)) : 0.5 + 0.5 * Math.cos((Math.PI * (u - JERK_UP)) / (1 - JERK_UP));
}
/** 抽竿疊在目標姿勢上的量：竿子猛往上、手往上往胸口收、身體往後仰一點、竿彎（竿尖被線拉住） */
/** 拉魚往左右拉：平滑速度（越小越沉、越有重量）、竿子往那邊掃、右手往那邊、身體側傾、上身轉向 */
/** 幅度要從第三人稱、別人的畫面上一眼看得出來：竿尖左右掃約 2.5 m、上身側傾約 17°、胸口轉約 23° */
/** 拉到底要看起來快過肩：竿子從背後看往那邊倒到離垂直約 72°（左）／83°（右），幾乎平放在肩旁（以前 side 0.8、roll 0.3：約 56°／66°）；
 *  右手跟到身體側邊、上身側傾約 24°、胸口轉約 20°（轉太多右邊竿子會跑到背後） */
export const STEER = { rate: 4.5, side: 1.1, hx: 0.3, roll: 0.42, twist: 0.35 };
/** 拉魚左右拉疊上去的量（純數值，給 applyFishPose 和測試用）；s＝平滑後的 steer */
/**
 * 收線（沒中魚）時左右帶竿：只是輕輕把竿子往旁邊帶、控線走位，不像搏鬥那樣整個人甩過去。
 * 竿尖左右約 0.9 m、上身側傾約 5°、轉身約 7°（搏鬥的 1/3 左右）。
 */
export const STEER_REEL = { side: 0.28, hx: 0.06, roll: 0.09, twist: 0.12 };
/** 左右拉疊上去的量（純數值，給 applyFishPose 和測試用）；s＝平滑後的 steer；k＝1 搏鬥、0 收線（中間＝平滑過渡） */
export function steerPose(s: number, k = 1) {
  const m = (a: number, b: number) => b + (a - b) * k;
  return { side: m(STEER.side, STEER_REEL.side) * s, hx: m(STEER.hx, STEER_REEL.hx) * s, roll: -m(STEER.roll, STEER_REEL.roll) * s, twist: -m(STEER.twist, STEER_REEL.twist) * s };
}
/** 這個姿勢能不能左右拉：拉魚（搏鬥）或收線中（等待時按住收線） */
export const steerablePhase = (inp: { phase: FishPhase; reel: boolean }) => inp.phase === 'fight' || (inp.phase === 'wait' && inp.reel);
/** 蓄力幅度（以前：仰角 1.2＋0.85×力、後仰 0.1×力、不站開） */
export const CHARGE = { pitch0: 1.25, pitch: 1.15, lean: 0.22, brace: 0.45 } as const;
/** 往前甩：從竿仰角 from 甩到 to（以前 2.0→0.15），竿彎峰值 bend（以前 0.42） */
export const CAST_SWING = { from: 2.35, to: 0.05, bend: 0.62 } as const;
export const JERK_AMP = { pitch: 0.78, hy: 0.14, hz: 0.1, lean: 0.13, bend: 0.3, side: -0.04 };

export function newFishPose(): FishPoseSt {
  return { pitch: 0.6, side: 0.1, hx: 0.14, hy: 0.02, hz: -0.3, lean: 0, bend: 0, bendV: 0, crank: 0, castT: -1, hookT: -1, brace: 0, braceW: false, jerkT: -1, jerkN: 0, steer: 0, rollW: false, steerK: 1, prev: 'off', t: 0 };
}

export type FishPoseTg = { pitch: number; hx: number; hy: number; hz: number; lean: number; bend: number; side: number; brace: number };
const _tg: FishPoseTg = { pitch: 0, hx: 0, hy: 0, hz: 0, lean: 0, bend: 0, side: 0, brace: 0 };
const T = (pitch: number, hx: number, hy: number, hz: number, lean: number, bend: number, side: number, brace = 0, out: FishPoseTg = _tg) => {
  out.pitch = pitch; out.hx = hx; out.hy = hy; out.hz = hz; out.lean = lean; out.bend = bend; out.side = side; out.brace = brace; return out;
};
/**
 * 拉魚：竿子立高、雙手往上往胸口拉、身體大幅後仰、腳站穩；跟著張力和魚掙扎「拉一下、放一下捲線」（pump）。
 * 竿彎跟張力走，再疊一點魚在掙扎的快速抖動。hookT≥0＝剛中魚的揚竿猛拉。
 */
export function fightTarget(k: number, t: number, hookT: number, out: FishPoseTg = _tg) {
  k = Math.max(0, Math.min(1, k));
  const pump = Math.sin(t * (2.1 + 1.3 * k)), pa = 0.45 + 0.55 * k;
  const pulse = Math.sin(t * 13.7) * 0.05 * (0.4 + k) + Math.sin(t * 5.3) * 0.04 * k;
  let pitch = 1.08 + 0.32 * k + 0.24 * pump * pa, hy = 0.18 + 0.12 * k + 0.07 * pump * pa, hz = -0.2 + 0.05 * pump * pa;
  let lean = 0.24 + 0.22 * k + 0.09 * pump * pa, bend = 0.5 + 0.48 * k - 0.07 * pump * pa + pulse;
  if (hookT >= 0 && hookT < HOOK_SET) {
    // 揚竿：一下子往上往後猛拉，竿子瞬間彎下去
    const u = hookT / HOOK_SET, e = Math.sin(Math.PI * Math.min(1, u * 1.25)) * (1 - 0.3 * u);
    pitch += 0.6 * e; hy += 0.14 * e; hz += 0.08 * e; lean += 0.22 * e; bend += 0.35 * e;
  }
  return T(pitch, 0.08, hy, hz, Math.min(0.62, lean), Math.min(1, bend), 0.05, 1, out);
}

/** 各狀態的目標：竿子仰角（0＝水平往前、π/2＝直立、更大＝往後）、右手位置、身體後仰、竿彎、腳站穩（回傳共用物件，不配置） */
export function fishPoseTarget(inp: FishPoseIn, castT: number, t: number, hookT = -1): FishPoseTg {
  switch (inp.phase) {
    case 'charge': {
      // 蓄力：竿子越拉越往肩膀後面（滿力約 137°）、手舉到肩上往後、身體後仰、腳站開，竿尖往後垂
      const p = Math.max(0, Math.min(1, inp.power));
      return T(CHARGE.pitch0 + CHARGE.pitch * p, 0.18, 0.18 + 0.26 * p, -0.14 + 0.2 * p, 0.08 + CHARGE.lean * p, -0.08 - 0.2 * p, 0.2, CHARGE.brace * p);
    }
    case 'cast': {
      if (castT >= 0 && castT < CAST_FLICK) {
        // 往前甩：手從肩後快速往前下揮（先慢後快再收），身體往前壓，竿尖落後（大彎）
        const u = castT / CAST_FLICK, e = 1 - (1 - u) * (1 - u) * (1 - u);
        return T(CAST_SWING.from - (CAST_SWING.from - CAST_SWING.to) * e, 0.15, 0.4 - 0.4 * e, -0.04 - 0.4 * e, 0.2 - 0.4 * e, CAST_SWING.bend * Math.sin(Math.PI * u), 0.1, 0.5);
      }
      if (castT >= CAST_FLICK && castT < CAST_FLICK + CAST_FOLLOW) {
        // 順勢：竿子停在前下方一下再抬回等魚高度，身體慢慢站直
        const u = (castT - CAST_FLICK) / CAST_FOLLOW, e = u * u * (3 - 2 * u);
        return T(CAST_SWING.to + (0.3 - CAST_SWING.to) * e, 0.14, 0.0 + 0.04 * e, -0.44 + 0.08 * e, -0.2 + 0.1 * e, 0.12, 0.08, 0.5 * (1 - e));
      }
      return T(0.3, 0.14, 0.04, -0.36, -0.1, 0.12, 0.08);
    }
    case 'wait': {
      const tw = inp.twitch > 0 ? Math.sin(t * 38) * 0.06 * inp.twitch : 0;
      if (inp.lure) return T(inp.reel ? 0.28 : 0.42, 0.12, 0.0, -0.3, 0, (inp.reel ? 0.16 : 0.08) + tw, 0.14);
      return T(0.62, 0.12, 0.02, -0.28, 0, 0.1 + tw, 0.1);
    }
    case 'fight':
      return fightTarget(inp.tension, t, hookT);
    case 'show': {
      // 釣上來了：竿子舉高、魚掛在竿尖晃，身體微微後仰
      const wob = Math.sin(t * 6) * 0.04;
      return T(1.45 + wob, 0.14, 0.2, -0.22, -0.05, 0.28 + wob, 0.12, 0.35);
    }
    case 'hold':
      return T(0.75, 0.14, 0.0, -0.26, 0, 0.03, 0.12);
    default:
      return T(1.35, 0.24, -0.12, -0.06, 0, 0, 0.06);
  }
}

/** 往下一幀走（dt 秒）；不配置新物件 */
export function stepFishPose(st: FishPoseSt, inp: FishPoseIn, dt: number) {
  dt = Math.min(0.1, Math.max(0, dt));
  st.t += dt;
  if (inp.phase === 'cast' && st.prev !== 'cast') st.castT = 0;
  else if (inp.phase === 'cast' && st.castT >= 0) st.castT += dt;
  else if (inp.phase !== 'cast') st.castT = -1;
  // 中魚：從等魚／收竿變成拉魚的那一下＝揚竿
  if (inp.phase === 'fight' && st.prev !== 'fight') st.hookT = st.prev === 'off' ? -1 : 0;
  else if (inp.phase === 'fight' && st.hookT >= 0) { st.hookT += dt; if (st.hookT >= HOOK_SET) st.hookT = -1; }
  else if (inp.phase !== 'fight') st.hookT = -1;
  // 抽竿：只有路亞等待／捲線時才甩；連續抽也接得順（從目前的高度接著往上甩，不會先掉回原位）
  const jn = inp.jerk ?? st.jerkN;
  if (jn !== st.jerkN) {
    st.jerkN = jn;
    if (inp.phase === 'wait' && inp.lure) {
      const e = st.jerkT >= 0 ? jerkEnv(st.jerkT / JERK_T) : 0;
      st.jerkT = (Math.asin(Math.min(1, e)) / (Math.PI / 2)) * JERK_UP * JERK_T;
      st.bendV += 7 * (1 - 0.5 * e);
    }
  } else if (st.jerkT >= 0) { st.jerkT += dt; if (st.jerkT >= JERK_T) st.jerkT = -1; }
  if (inp.phase !== 'wait') st.jerkT = -1;
  // 拉魚／收線往左右拉：有重量地慢慢轉過去，不能拉了就慢慢回正；幅度看是搏鬥（大）還是收線（小）
  const sg = steerablePhase(inp) ? Math.max(-1, Math.min(1, inp.steer ?? 0)) : 0;
  const kg = inp.phase === 'fight' ? 1 : inp.phase === 'wait' ? 0 : st.steerK;
  st.steerK += (kg - st.steerK) * (1 - Math.exp(-dt * 3));
  // 沒在左右拉（正中）幅度看不出來：直接換；快到了也直接對齊
  if (st.steer === 0 || Math.abs(kg - st.steerK) < 0.002) st.steerK = kg;
  st.steer += (sg - st.steer) * (1 - Math.exp(-dt * STEER.rate));
  if (sg === 0 && Math.abs(st.steer) < 0.002) st.steer = 0;
  st.prev = inp.phase;
  const tg = fishPoseTarget(inp, st.castT, st.t, st.hookT);
  const jerking = st.jerkT >= 0;
  if (jerking) {
    const e = jerkEnv(st.jerkT / JERK_T);
    tg.pitch += JERK_AMP.pitch * e; tg.hy += JERK_AMP.hy * e; tg.hz += JERK_AMP.hz * e;
    tg.lean += JERK_AMP.lean * e; tg.bend += JERK_AMP.bend * e; tg.side += JERK_AMP.side * e;
  }
  const flick = inp.phase === 'cast' && st.castT >= 0 && st.castT < CAST_FLICK + CAST_FOLLOW;
  const yank = st.hookT >= 0;
  const k = flick ? 1 : 1 - Math.exp(-dt * (yank ? 22 : jerking ? 28 : inp.phase === 'charge' ? 7 : inp.phase === 'fight' ? 11 : 9));
  st.brace += (tg.brace - st.brace) * (1 - Math.exp(-dt * 6));
  if (st.brace < 0.002 && tg.brace === 0) st.brace = 0;
  st.pitch += (tg.pitch - st.pitch) * k;
  st.side += (tg.side - st.side) * k;
  st.hx += (tg.hx - st.hx) * k; st.hy += (tg.hy - st.hy) * k; st.hz += (tg.hz - st.hz) * k;
  st.lean += (tg.lean - st.lean) * k;
  // 竿彎：彈簧（甩完會抖幾下）
  st.bendV += ((tg.bend - st.bend) * (yank || jerking ? 520 : 260) - st.bendV * 18) * dt;
  st.bend += st.bendV * dt;
  if (st.bend > 1) { st.bend = 1; st.bendV = 0; } else if (st.bend < -1) { st.bend = -1; st.bendV = 0; }
  // 捲線：左手轉搖把（約每秒 2.2 圈；拉魚時跟著張力慢一點）
  const reeling = inp.reel && (inp.phase === 'wait' || inp.phase === 'fight');
  if (reeling) st.crank = (st.crank + dt * Math.PI * 2 * (inp.phase === 'fight' ? 1.6 - inp.tension * 0.6 : 2.2)) % (Math.PI * 2);
  return st;
}

/** 拉魚／收線往左拉（st bit 5）／往右拉（st bit 6）。舊客戶端只看 code & 15 跟 code & 16，不受影響。 */
export const FISH_STEER_LEFT = 32;
export const FISH_STEER_RIGHT = 64;
/** 超過這個才編碼成左／右，避免搖桿在中間附近來回送 */
export const FISH_STEER_DEAD = 0.25;
export function fishSteerBits(steer: number) {
  return steer <= -FISH_STEER_DEAD ? FISH_STEER_LEFT : steer >= FISH_STEER_DEAD ? FISH_STEER_RIGHT : 0;
}
/** 有左右 bit 的代碼：5 拉魚、6 捲線 */
const steerCode = (b: number) => b === 5 || b === 6;
/** 拉魚／捲線時解出左右方向（-1 左、0 中、+1 右）；其他姿勢或左右同時設＝0 */
export function fishSteerOf(code: number): -1 | 0 | 1 {
  if (!steerCode(code & 15)) return 0;
  const L = (code & FISH_STEER_LEFT) !== 0, R = (code & FISH_STEER_RIGHT) !== 0;
  return L === R ? 0 : L ? -1 : 1;
}

/** 線上同步用的姿勢代碼：0 沒在釣、1 持竿、2 蓄力、3 甩竿、4 等待、5 拉魚、6 捲線、7 秀漁獲；+16＝路亞竿；拉魚／捲線時 +32＝往左拉、+64＝往右拉 */
export function fishPoseCode(phase: FishPhase, reel: boolean, lure: boolean, steer = 0) {
  const b = phase === 'off' ? 0 : phase === 'hold' ? 1 : phase === 'charge' ? 2 : phase === 'cast' ? 3 : phase === 'fight' ? 5 : phase === 'show' ? 7 : reel ? 6 : 4;
  return b === 0 ? 0 : b + (lure ? 16 : 0) + (steerCode(b) ? fishSteerBits(steer) : 0);
}
export function fishPoseDecode(code: number): FishPoseIn {
  const lure = (code & 16) !== 0, b = code & 15;
  const phase: FishPhase = b === 1 ? 'hold' : b === 2 ? 'charge' : b === 3 ? 'cast' : b === 4 || b === 6 ? 'wait' : b === 5 ? 'fight' : b === 7 ? 'show' : 'off';
  return { phase, power: 0.8, reel: b === 6 || b === 5, tension: 0.5, lure, twitch: 0, steer: fishSteerOf(code) };
}
/** 解碼到既有物件（每幀用，不配置） */
export function fishPoseDecodeInto(code: number, out: FishPoseIn, tension = 0.5): FishPoseIn {
  const lure = (code & 16) !== 0, b = code & 15;
  out.phase = b === 1 ? 'hold' : b === 2 ? 'charge' : b === 3 ? 'cast' : b === 4 || b === 6 ? 'wait' : b === 5 ? 'fight' : b === 7 ? 'show' : 'off';
  out.power = 0.8; out.reel = b === 6 || b === 5; out.tension = tension; out.lure = lure; out.twitch = 0;
  out.steer = fishSteerOf(code);
  return out;
}
/**
 * 抽竿透過 FishSync 的 tn 送給別人（不用改伺服器）：tn 只有拉魚時是張力，路亞等待／捲線（st 4／6）時改送抽竿計數
 * 0.1～0.9 輪流（0＝還沒抽過）；舊版客戶端在等待時不看 tn，不受影響。
 */
export const jerkTn = (n: number) => (n > 0 ? ((n - 1) % 9 + 1) / 10 : 0);
/** 收到別人的 FishSync：前後都是路亞等待／捲線、tn 換了（不是 0）＝對方抽了一下竿 */
export function jerkFromSync(prevSt: number, prevTn: number, st: number, tn: number) {
  return jerkSt(prevSt) && jerkSt(st) && tn > 0 && Math.abs(tn - prevTn) > 0.04;
}

const _dir = new THREE.Vector3(), _b = new THREE.Vector3(), _x = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4(), _hl = new THREE.Vector3();

function armTo(rig: PlayerRig, side: number, hx: number, hy: number, hz: number, bendOut: number) {
  const sx = side * 0.22, sy = 0.33, sz = 0;
  const ex = (sx + hx) / 2 + side * bendOut, ey = (sy + hy) / 2 - 0.1, ez = (sz + hz) / 2 + 0.06;
  placePlazaArmChain(side < 0 ? rig.upperL : rig.upperR, side < 0 ? rig.lowerL : rig.lowerR, sx, sy, sz, ex, ey, ez, hx, hy, hz);
}

/**
 * 套用：竿子掛在 torso 上、握點在右手；左手握竿前段（垂釣竿／拉魚）或轉捲線器搖把（路亞竿捲線）。
 * baseLean＝原本的 torso 前傾（走路／坐的時候），會加上釣魚後仰。
 */
export function applyFishPose(rig: PlayerRig, st: FishPoseSt, rod: Rod, inp: FishPoseIn, baseLean = 0) {
  rig.weaponMount.visible = false; rig.handL.visible = false; rig.handR.visible = false;
  if (rod.g.parent !== rig.torso) rig.torso.add(rod.g);
  dropOtherRods(rig.torso, rod.g);
  // 保險：竿子一定看得到（舊版合併人物網格會把它藏起來）
  for (const c of rod.g.children) if (!c.visible) c.visible = true;
  // 竿方向：仰角 pitch、往右外側偏 side
  // 拉魚／收線往左右拉：竿子往那邊掃、右手跟過去（左手握在竿上會跟著）
  const sp = steerPose(st.steer, st.steerK), hx = st.hx + sp.hx;
  _dir.set(st.side + sp.side, Math.sin(st.pitch), -Math.cos(st.pitch)).normalize();
  // 竿彎的方向＝被線拉過去的那邊：線從竿尖往前下方的水面（torso 座標約 (0, -0.35, -1)），去掉沿竿分量。
  // 不要用「世界往下」：揚竿把竿子舉過頭（pitch > 90°）時，往下會變成往人身後，竿子反彎到背後
  _b.set(0, -0.35, -1).normalize();
  _b.addScaledVector(_dir, -_b.dot(_dir));
  if (_b.lengthSq() < 1e-4) _b.set(0, -1, 0);
  _b.normalize();
  _z.copy(_b).multiplyScalar(-1);
  _x.crossVectors(_dir, _z).normalize();
  _z.crossVectors(_x, _dir);
  _m.makeBasis(_x, _dir, _z);
  rod.g.quaternion.setFromRotationMatrix(_m);
  const grip = ROD_GRIP[rod.kind];
  rod.g.position.set(hx - _dir.x * grip, st.hy - _dir.y * grip, st.hz - _dir.z * grip);
  rod.setBend(st.bend);
  rod.setCrank(st.crank);
  armTo(rig, 1, hx, st.hy, st.hz, 0.08);
  // 左手：路亞竿捲線／等待時握搖把；其他時候握竿前段（雙手持竿）
  rod.g.updateMatrix();
  const crankHand = inp.lure && (inp.phase === 'wait' || inp.phase === 'fight');
  if (crankHand || !inp.lure || inp.phase === 'fight' || inp.phase === 'charge' || inp.phase === 'cast') {
    rod.handLLocal(_hl);
    if (!crankHand && inp.lure) _hl.set(0, grip + 0.14, 0);
    _hl.applyMatrix4(rod.g.matrix);
    armTo(rig, -1, _hl.x, _hl.y, _hl.z, 0.06);
  } else {
    armTo(rig, -1, -0.2, -0.12, -0.2, 0.06);
  }
  rig.torso.rotation.x = baseLean + st.lean;
  rig.torso.rotation.y = -0.12 - 0.1 * st.brace + sp.twist;
  // 側傾：只在拉魚左右拉時改（走路擺動自己管 z）；剛回正時還原一次
  if (st.steer !== 0) { rig.torso.rotation.z = sp.roll; st.rollW = true; }
  else if (st.rollW) { rig.torso.rotation.z = 0; st.rollW = false; }
  // 頭：後仰時還是看著魚（往前低一點），不要跟著身體一起朝天
  rig.head.rotation.x = Math.min(0.3, Math.max(-0.2, -st.lean * 0.45 + (inp.phase === 'wait' ? 0.12 : 0) + 0.12 * st.brace));
  braceLegs(rig, st);
}

/**
 * 腳站穩：左腳往前跨、右腳往後撐、膝蓋微彎、重心放低（拉魚、秀漁獲）。沒在站穩就不碰腳（走路／坐姿自己管）；
 * 剛收掉時還原一次。
 */
function braceLegs(rig: PlayerRig, st: FishPoseSt) {
  const b = st.brace;
  if (b <= 0) {
    if (st.braceW) { st.braceW = false; rig.legL.rotation.set(0, 0, 0); rig.legR.rotation.set(0, 0, 0); rig.shinL.rotation.x = 0; rig.shinR.rotation.x = 0; rig.root.position.y = 0; }
    return;
  }
  st.braceW = true;
  rig.legL.rotation.set(0.42 * b, 0, 0.08 * b);
  rig.legR.rotation.set(-0.3 * b, 0, -0.08 * b);
  rig.shinL.rotation.x = -0.32 * b;
  rig.shinR.rotation.x = -0.14 * b;
  rig.root.position.y = -0.05 * b;
}

/**
 * 一個人身上只能有一支竿：別的竿（換竿種、斷線重連換了 connId 但同一個人物、上下船換了擺姿勢的人）留在身上就拿掉。
 * 不配置；torso 底下只有幾個子物件。
 */
export function dropOtherRods(torso: THREE.Object3D, keep: THREE.Object3D | null) {
  const ch = torso.children;
  for (let i = ch.length - 1; i >= 0; i--) { const c = ch[i]; if (c !== keep && c.name === 'fishRod') torso.remove(c); }
}
/** 世界座標的竿尖（線從這裡出去） */
export function rodTipWorld(rod: Rod, out: THREE.Vector3) {
  rod.tipLocal(out);
  rod.g.updateWorldMatrix(true, false);
  return out.applyMatrix4(rod.g.matrixWorld);
}
