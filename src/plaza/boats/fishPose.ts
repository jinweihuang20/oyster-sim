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
import { isTackleTn } from './fishTackleSync';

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
/**
 * 拉魚往左右拉（t2168u）：不是把竿子往旁邊放倒，而是「把竿子往那邊肩膀上拉」——
 * 竿子往上、往後、往那一邊立起來（越過那邊肩膀，竿子在身體座標朝 PULL 方向），雙手把握把往那邊肩膀收（PULL_GRIP），
 * 手肘往內往後夾；上身往那邊側傾 roll、胸口轉 twist。rate＝平滑速度。
 */
export const STEER = { rate: 4.5, roll: 0.42, twist: 0.35 };
/** 拉到底竿子的方向（身體座標，x 往拉的那邊、y 上、z 往後）：離垂直約 45°、往那邊約 40°、往後約 20° */
export const PULL = { x: 0.72, y: 0.7, z: 0.08 } as const;
/** 拉到底右手（握把）的位置（torso 座標）：往右拉＝收到右肩前下方；往左拉＝右手橫過胸口收到左肩前下方 */
export const PULL_GRIP = { R: [0.3, 0.4, -0.12], L: [-0.24, 0.4, -0.16] } as const;
/** 拉魚左右拉疊上去的量（純數值，給 applyFishPose 和測試用）；s＝平滑後的 steer */
/**
 * 收線（沒中魚）時左右帶竿：只是輕輕把竿子往旁邊帶、控線走位，不像搏鬥那樣整個人甩過去。
 * 竿尖左右約 0.9 m、上身側傾約 5°、轉身約 7°（搏鬥的 1/3 左右）。
 */
export const STEER_REEL = { side: 0.28, hx: 0.06, roll: 0.09, twist: 0.12 };
/** 左右拉疊上去的量（純數值，給 applyFishPose 和測試用）；s＝平滑後的 steer；k＝1 搏鬥、0 收線（中間＝平滑過渡） */
export function steerPose(s: number, k = 1) {
  const m = (a: number, b: number) => b + (a - b) * k;
  // 搏鬥的竿子／手另外算（solveFishHands：往肩上拉），這裡的 side／hx 只給收線（k＝0）淡出
  return { side: STEER_REEL.side * (1 - k) * s, hx: STEER_REEL.hx * (1 - k) * s, roll: -m(STEER.roll, STEER_REEL.roll) * s, twist: -m(STEER.twist, STEER_REEL.twist) * s };
}
/** 這個姿勢能不能左右拉：拉魚（搏鬥）或收線中（等待時按住收線） */
export const steerablePhase = (inp: { phase: FishPhase; reel: boolean }) => inp.phase === 'fight' || (inp.phase === 'wait' && inp.reel);
/** 蓄力：側後方大開弓（滿力約 109°），握把在右耳後上方；竿尖偏右不穿頭 */
export const CHARGE = { pitch0: 1.28, pitch: 0.62, lean: 0.4, brace: 0.72 } as const;
/** 往前甩：從側後高點砸到前下方；大弧、竿身彈彎明顯 */
export const CAST_SWING = { from: 1.9, to: 0.06, bend: 0.62 } as const;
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
      // 蓄力開弓：從持竿附近平滑拉到右耳後上方（e＝0 勿跳，否則手臂會先轉一圈）
      const p = Math.max(0, Math.min(1, inp.power));
      const e = p * p * (3 - 2 * p);
      return T(
        0.8 + (CHARGE.pitch0 + CHARGE.pitch - 0.8) * e,
        0.16 + 0.2 * e,
        0.04 + 0.48 * e,
        -0.24 + 0.42 * e,
        0.04 + CHARGE.lean * e,
        -0.04 - 0.24 * e,
        0.14 + 0.3 * e,
        CHARGE.brace * e,
      );
    }
    case 'cast': {
      if (castT >= 0 && castT < CAST_FLICK) {
        // 豪邁往前砸：從右耳後開弓收成正前方（side／hx 快速歸中，不要甩成右斜前）
        const u = castT / CAST_FLICK, e = 1 - (1 - u) * (1 - u) * (1 - u);
        return T(
          CAST_SWING.from - (CAST_SWING.from - CAST_SWING.to) * e,
          0.32 - 0.16 * e,
          0.52 - 0.48 * e,
          0.18 - 0.58 * e,
          0.22 - 0.52 * e,
          CAST_SWING.bend * Math.sin(Math.PI * u),
          0.4 * (1 - e),
          0.65,
        );
      }
      if (castT >= CAST_FLICK && castT < CAST_FLICK + CAST_FOLLOW) {
        // 順勢：竿尖朝前壓過水平再抬回等魚高度，身體慢慢站直
        const u = (castT - CAST_FLICK) / CAST_FOLLOW, e = u * u * (3 - 2 * u);
        return T(CAST_SWING.to + (0.4 - CAST_SWING.to) * e, 0.16, 0.02 + 0.02 * e, -0.4 + 0.1 * e, -0.22 + 0.16 * e, 0.12, 0.1 - 0.02 * e, 0.45 * (1 - e));
      }
      return T(0.4, 0.16, 0.04, -0.32, -0.06, 0.1, 0.1);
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
  const k = flick ? 1 : 1 - Math.exp(-dt * (yank ? 22 : jerking ? 28 : inp.phase === 'charge' ? 10 : inp.phase === 'fight' ? 11 : 9));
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

/** 已拋竿（甩竿／等魚／收線／拉魚）：撞船時不要落海。不含只拿著竿、蓄力、展示漁獲。 */
export const fishingBusySt = (st: number) => { const b = st & 15; return b === 3 || b === 4 || b === 5 || b === 6; };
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
/** 收到別人的 FishSync：前後都是路亞等待／捲線、tn 換了（不是餌種編碼）＝對方抽了一下竿 */
export function jerkFromSync(prevSt: number, prevTn: number, st: number, tn: number) {
  if (!jerkSt(prevSt) || !jerkSt(st) || !(tn > 0) || isTackleTn(tn)) return false;
  return Math.abs(tn - prevTn) > 0.04;
}

const _dir = new THREE.Vector3(), _b = new THREE.Vector3(), _x = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4(), _hl = new THREE.Vector3();
const _hc = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _t = new THREE.Vector3(), _n = new THREE.Vector3(), _p = new THREE.Vector3();

/** 手臂（torso 座標）：肩膀 (±0.22, 0.33, 0)、上臂 0.26、前臂 0.24（跟 character.ts 一樣）；reach＝手伸直最遠（留一點彎） */
export const ARM = { sx: 0.22, sy: 0.33, u: 0.26, l: 0.24, reach: 0.49 } as const;
/** 左右拉的時候，左手（垂釣竿握前段）往右拉時改滑到右手下面握竿尾，手才搆得到（真實拉竿也是這樣） */
export const FIGHT_HAND_L = { fore: 0.17, butt: -0.17 } as const;

/** 手放到 target（torso 座標）：伸不到就停在最遠處（回傳實際的手） */
function clampReach(side: number, v: THREE.Vector3) {
  _t.set(v.x - side * ARM.sx, v.y - ARM.sy, v.z);
  const d = _t.length();
  if (d > ARM.reach) v.set(side * ARM.sx, ARM.sy, 0).addScaledVector(_t, ARM.reach / d);
  return v;
}

/**
 * 兩段手臂 IK：肩膀固定、手（前臂末端）剛好在 (hx,hy,hz)，手肘往外下方彎（bendOut 越大越往外）。
 * 以前是「先猜手肘、再用固定長度」，手會跟竿子對不上（差到 0.1～0.45 m）。
 */
function armTo(rig: PlayerRig, side: number, hx: number, hy: number, hz: number, bendOut: number, pull = 0) {
  const upper = side < 0 ? rig.upperL : rig.upperR, lower = side < 0 ? rig.lowerL : rig.lowerR;
  const sx = side * ARM.sx, sy = ARM.sy, sz = 0, u = ARM.u, l = ARM.l;
  _t.set(hx - sx, hy - sy, hz - sz);
  let d = _t.length();
  if (d < 1e-5) { _t.set(0, -1, 0); d = 1e-5; }
  _n.copy(_t).multiplyScalar(1 / d);
  d = Math.max(Math.abs(u - l) + 0.02, Math.min(u + l - 1e-4, d));
  const a = (u * u - l * l + d * d) / (2 * d), h = Math.sqrt(Math.max(0, u * u - a * a));
  // 手肘方向：往外、往下、稍微往後；往肩上拉時往內夾、往後
  _p.set(side * (0.5 + bendOut * 4) * (1 - 0.7 * pull), -1, 0.35 + 1.1 * pull);
  _p.addScaledVector(_n, -_p.dot(_n));
  if (_p.lengthSq() < 1e-6) _p.set(0, 0, 1).addScaledVector(_n, -_n.z);
  _p.normalize();
  // 跟上一幀手肘同側，避免開弓瞬間繞肩轉一圈
  const prev = upper.userData.elbow as THREE.Vector3 | undefined;
  let ex = sx + _n.x * a + _p.x * h, ey = sy + _n.y * a + _p.y * h, ez = sz + _n.z * a + _p.z * h;
  if (prev) {
    const fx = sx + _n.x * a - _p.x * h, fy = sy + _n.y * a - _p.y * h, fz = sz + _n.z * a - _p.z * h;
    const d0 = (ex - prev.x) ** 2 + (ey - prev.y) ** 2 + (ez - prev.z) ** 2;
    const d1 = (fx - prev.x) ** 2 + (fy - prev.y) ** 2 + (fz - prev.z) ** 2;
    if (d1 < d0) { ex = fx; ey = fy; ez = fz; }
  }
  if (!upper.userData.elbow) upper.userData.elbow = new THREE.Vector3();
  (upper.userData.elbow as THREE.Vector3).set(ex, ey, ez);
  placePlazaArmChain(upper, lower, sx, sy, sz, ex, ey, ez, sx + _n.x * d, sy + _n.y * d, sz + _n.z * d);
}

/** 雙手和竿子的解（torso 座標）：dir＝竿子方向、grip＝右手（握把）、handL＝左手（null＝沒握竿，垂在旁邊） */
export type FishHands = { dir: THREE.Vector3; quat: THREE.Quaternion; grip: THREE.Vector3; handL: THREE.Vector3 | null; leftOnRod: boolean; handLRod: THREE.Vector3; pull: number };
export const newFishHands = (): FishHands => ({ dir: new THREE.Vector3(), quat: new THREE.Quaternion(), grip: new THREE.Vector3(), handL: new THREE.Vector3(), leftOnRod: false, handLRod: new THREE.Vector3(), pull: 0 });

/**
 * 第三人稱和第一人稱共用：從姿勢算竿子方向、雙手位置（手一定握在竿上、伸得到）。
 * 拉魚左右拉：竿子在「身體」座標往那邊倒，身體轉／側傾之後換回 torso 座標（竿子才不會跟著胸口轉到背後）；
 * 右手往那邊移，左手跟著握在竿上；伸不到時整支竿（雙手）往身體靠，竿子從手轉、不是從一個固定點轉。
 * steer 給了就用它（第一人稱反應比較快），不然用 st.steer。
 */
export function solveFishHands(st: FishPoseSt, inp: FishPoseIn, rod: Rod, out: FishHands, steer = st.steer, steerK = st.steerK): FishHands {
  const sp = steerPose(steer, steerK);
  _dir.set(st.side, Math.sin(st.pitch), -Math.cos(st.pitch)).normalize();
  // 收線（steerK＝0）：竿尖往左右輕輕帶：加在 x、跟著身體轉
  if (steer !== 0) _dir.x += sp.side;
  _dir.normalize();
  // 搏鬥（steerK＝1）：拉越多竿子越往那邊肩膀上方、往後立起來（身體座標），再扣掉胸口轉向／側傾、站姿本來的右轉
  const pa = Math.min(1, Math.abs(steer)), pe = pa * pa * (3 - 2 * pa) * steerK, sg = steer < 0 ? -1 : 1;
  if (pe > 0) {
    _t.set(sg * PULL.x, PULL.y, PULL.z).normalize();
    _t.lerp(_p.copy(_dir), 1 - pe).normalize();
    _e.set(0, sp.twist + (-0.12 - 0.1 * st.brace) * pa * steerK, sp.roll); _q.setFromEuler(_e).invert(); _t.applyQuaternion(_q);
    _dir.copy(_t);
  }
  out.dir.copy(_dir);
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
  out.quat.setFromRotationMatrix(_m);
  const grip = ROD_GRIP[rod.kind];
  // 拉到底雙手把握把往那邊肩膀收（往上、往身體、往那邊）
  const g = out.grip.set(st.hx + sp.hx, st.hy, st.hz);
  if (pe > 0) { const G = sg > 0 ? PULL_GRIP.R : PULL_GRIP.L; g.lerp(_p.set(G[0], G[1], G[2]), pe); }
  out.pull = pe;
  // 左手：路亞竿捲線／等待時握搖把；其他時候握竿前段；垂釣竿等待時在旁邊
  const casting = inp.phase === 'charge' || inp.phase === 'cast';
  const crankHand = inp.lure && (inp.phase === 'wait' || inp.phase === 'fight');
  // 拋竿（蓄力／甩）：左手放開只右手甩，避免雙手擠右肩穿頭；垂釣其他階段與路亞捲線／拉魚仍握竿
  out.leftOnRod = crankHand || (!inp.lure && !casting);
  // 左手在竿子座標（相對握把）
  rod.handLLocal(_hl);
  if (!crankHand && inp.lure) _hl.set(0, grip + 0.14, 0);
  if (!inp.lure && inp.phase === 'fight') {
    // 垂釣竿拉魚：左手握在右手上面一點；往右拉到底滑到右手下面握竿尾（左手才搆得到）
    const k = Math.max(0, Math.min(1, (steer * steerK - 0.25) / 0.6));
    _hl.set(0, grip + FIGHT_HAND_L.fore + (FIGHT_HAND_L.butt - FIGHT_HAND_L.fore) * (k * k * (3 - 2 * k)), 0);
  }
  out.handLRod.copy(_hl);
  _hl.y -= grip;
  _hl.applyQuaternion(out.quat);
  // 轉搖把：用整圈裡離左肩最遠的那一點算搆不搆得到（固定的，不跟著轉）——不然左手每轉一圈都把整支竿、右手拖著晃 5～10 cm
  // 只在收線（還沒中魚）用；拉魚維持原本的（t2164u：不動搏鬥）
  const hubR = crankHand && inp.phase === 'wait' ? rod.crankHub(_hc) : null;
  if (hubR !== null) {
    _hc.y -= grip;
    // 圓心 → 左肩方向的反方向（在搖把轉的平面上）＝最遠點
    _x.set(1, 0, 0).applyQuaternion(out.quat);
    _hc.applyQuaternion(out.quat);
  }
  // 雙手都要搆得到：右手先夾在伸得到的範圍；左手伸不到就整支竿往左肩靠一點（幾次就收斂）
  // 拋竿優先保握把外甩路徑，不因左手搆距把竿往胸口拉
  for (let i = 0; i < 4; i++) {
    clampReach(1, g);
    if (!out.leftOnRod || casting) break;
    if (hubR !== null) {
      // 左肩到圓心 v；去掉沿轉軸（竿子座標 x）的分量就是圓面上的方向，最遠點＝圓心＋半徑×那個方向
      _t.copy(g).add(_hc).sub(_n.set(-ARM.sx, ARM.sy, 0));
      _p.copy(_t).addScaledVector(_x, -_t.dot(_x));
      if (_p.lengthSq() > 1e-8) _t.addScaledVector(_p.normalize(), hubR);
    } else _t.copy(g).add(_hl).sub(_n.set(-ARM.sx, ARM.sy, 0));
    const over = _t.length() - ARM.reach;
    if (over <= 1e-4) break;
    g.addScaledVector(_t, -(over + 0.002) / _t.length());
  }
  clampReach(1, g);
  if (out.leftOnRod) out.handL!.copy(g).add(_hl);
  else if (casting) {
    // 左手收到肚子前：跟 brace 走，一進蓄力不要瞬間跳過去
    const k = Math.min(1, st.brace / 0.45);
    out.handL!.set(-0.2 + 0.16 * k, -0.12 + 0.04 * k, -0.2 - 0.02 * k);
  } else out.handL!.set(-0.2, -0.12, -0.2);
  return out;
}

const _hands = newFishHands();

/**
 * 套用：竿子掛在 torso 上、握點在右手；左手握竿前段（垂釣竿／拉魚）或轉捲線器搖把（路亞竿捲線）。
 * baseLean＝原本的 torso 前傾（走路／坐的時候），會加上釣魚後仰。aim＝線頭世界座標（竿子往那邊彎；null＝預設彎向）、dt＝彎向平滑用。
 */
export function applyFishPose(rig: PlayerRig, st: FishPoseSt, rod: Rod, inp: FishPoseIn, baseLean = 0, aim: { x: number; y: number; z: number } | null = null, dt = 1 / 60) {
  rig.weaponMount.visible = false; rig.handL.visible = false; rig.handR.visible = false;
  if (rod.g.parent !== rig.torso) rig.torso.add(rod.g);
  dropOtherRods(rig.torso, rod.g);
  // 保險：竿子一定看得到（舊版合併人物網格會把它藏起來）
  for (const c of rod.g.children) if (!c.visible) c.visible = true;
  // 竿子往線頭（魚）的方向彎（t2246u）；用上一幀的線頭位置，一幀的落後看不出來
  rod.setAim(aim, dt);
  rod.setBend(st.bend);
  rod.setCrank(st.crank);
  const sp = steerPose(st.steer, st.steerK);
  const H = solveFishHands(st, inp, rod, _hands);
  const grip = ROD_GRIP[rod.kind];
  rod.g.quaternion.copy(H.quat);
  rod.g.position.copy(H.grip).addScaledVector(H.dir, -grip);
  rod.g.updateMatrix();
  // 拋竿：手肘外展跟 brace 爬升，避免一進蓄力肘平面翻面轉一圈
  const casting = inp.phase === 'charge' || inp.phase === 'cast';
  const castK = casting ? Math.min(1, st.brace / 0.5) : 0;
  const castOut = 0.08 + 0.3 * castK;
  armTo(rig, 1, H.grip.x, H.grip.y, H.grip.z, castOut, H.pull);
  armTo(rig, -1, H.handL!.x, H.handL!.y, H.handL!.z, 0.08 - 0.02 * castK, H.pull);
  rig.torso.rotation.x = baseLean + st.lean;
  // 蓄力胸口往右扭開弓（跟 brace）；往前甩時扭轉收回，竿才會朝正前
  let yaw = -0.12 - 0.1 * st.brace + sp.twist;
  if (inp.phase === 'charge') yaw -= (0.28 + 0.12 * st.brace) * castK;
  else if (inp.phase === 'cast' && st.castT >= 0 && st.castT < CAST_FLICK) {
    const u = st.castT / CAST_FLICK, e = 1 - (1 - u) * (1 - u) * (1 - u);
    yaw = THREE.MathUtils.lerp(yaw - (0.28 + 0.12 * st.brace), 0, e);
  } else if (inp.phase === 'cast') yaw = THREE.MathUtils.lerp(yaw, 0, 0.7);
  rig.torso.rotation.y = yaw;
  // 側傾：只在拉魚左右拉時改（走路擺動自己管 z）；剛回正時還原一次
  if (st.steer !== 0) { rig.torso.rotation.z = sp.roll; st.rollW = true; }
  else if (st.rollW) { rig.torso.rotation.z = 0; st.rollW = false; }
  // 頭：後仰時還是看著魚（往前低一點），不要跟著身體一起朝天
  rig.head.rotation.x = Math.min(0.3, Math.max(-0.2, -st.lean * 0.45 + (inp.phase === 'wait' ? 0.12 : 0) + 0.12 * st.brace));
  braceLegs(rig, st);
}

/**
 * 腳站穩：前弓箭步（左前右後、膝蓋微彎、重心放低）。左右拉只轉身體，腳姿不動。
 * 沒在站穩就不碰腳（走路／坐姿自己管）；剛收掉時還原一次。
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
