/**
 * 通用自動導航（純邏輯，不碰 three／DOM）。
 * 輸出「想朝哪走、要不要前進」；開船／廣場走路各自再換成油門轉向或走路向量。
 *
 * 座標與遊戲一致：前進向量 = (-sin h, -cos h)。
 */

export type NavCircle = { x: number; z: number; r: number };
export type NavBounds = { x0: number; x1: number; z0: number; z1: number };

/** point＝走到點；wander＝範圍內隨機換點；loop＝繞圓 */
export type NavGoal =
  | { kind: 'point'; x: number; z: number; arriveR?: number }
  | { kind: 'wander'; bounds: NavBounds; margin?: number; arriveR?: number }
  | { kind: 'loop'; cx: number; cz: number; radius: number; clockwise?: boolean };

export type NavAgent = { x: number; z: number; /** yaw */ h: number };

export type NavWanderSt = { wx: number; wz: number };

export type NavStepIn = {
  agent: NavAgent;
  goal: NavGoal;
  obstacles?: readonly NavCircle[];
  /** 可行走／可行駛範圍；探測點超出也算堵住 */
  bounds?: NavBounds;
  /** 離 bounds 邊緣至少留多少公尺 */
  boundsPad?: number;
  /** 前方探測距離（公尺） */
  look?: number;
  /** 左右探測偏角（弧度） */
  probeAng?: number;
  /** 障礙外再留的閃避距離 */
  avoidPad?: number;
  /** wander 狀態（會就地更新） */
  wander?: NavWanderSt;
};

export type NavStepOut = {
  /** 希望朝向 */
  heading: number;
  /** 0～1：可前進程度（正前方被堵會降） */
  go: number;
  arrived: boolean;
};

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const wrapAng = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** 遊戲前進單位向量 */
export const navFwd = (h: number) => [-Math.sin(h), -Math.cos(h)] as const;
export const navHeadingTo = (fromX: number, fromZ: number, toX: number, toZ: number) =>
  Math.atan2(-(toX - fromX), -(toZ - fromZ));

export function hitCircle(x: number, z: number, c: NavCircle, pad = 0) {
  return Math.hypot(x - c.x, z - c.z) < c.r + pad;
}

/** 點是否撞到任一圓（含 pad） */
export function blockedAt(x: number, z: number, obs: readonly NavCircle[], pad = 0) {
  for (const c of obs) if (hitCircle(x, z, c, pad)) return true;
  return false;
}

export function outOfBounds(x: number, z: number, b: NavBounds, pad = 0) {
  return x < b.x0 + pad || x > b.x1 - pad || z < b.z0 + pad || z > b.z1 - pad;
}

/** 圓障礙或越界都算堵住 */
export function navBlocked(
  x: number, z: number,
  obs: readonly NavCircle[],
  pad = 0,
  bounds?: NavBounds,
  boundsPad = 0,
) {
  if (bounds && outOfBounds(x, z, bounds, boundsPad)) return true;
  return blockedAt(x, z, obs, pad);
}

/** 在 bounds 內隨機一點，避開障礙；失敗就回中心 */
export function pickNavPoint(
  bounds: NavBounds,
  obs: readonly NavCircle[],
  margin = 6,
  pad = 2,
  rnd: () => number = Math.random,
): { x: number; z: number } {
  const x0 = bounds.x0 + margin, x1 = bounds.x1 - margin;
  const z0 = bounds.z0 + margin, z1 = bounds.z1 - margin;
  for (let i = 0; i < 24; i++) {
    const x = x0 + rnd() * Math.max(0.1, x1 - x0);
    const z = z0 + rnd() * Math.max(0.1, z1 - z0);
    if (!blockedAt(x, z, obs, pad)) return { x, z };
  }
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
}

function targetOf(agent: NavAgent, goal: NavGoal, wander: NavWanderSt | undefined, obs: readonly NavCircle[]): { x: number; z: number; arriveR: number } {
  if (goal.kind === 'point') return { x: goal.x, z: goal.z, arriveR: goal.arriveR ?? 2.5 };
  if (goal.kind === 'loop') {
    const ang = Math.atan2(agent.z - goal.cz, agent.x - goal.cx);
    const step = goal.clockwise ? -0.55 : 0.55;
    const a = ang + step;
    return {
      x: goal.cx + Math.cos(a) * goal.radius,
      z: goal.cz + Math.sin(a) * goal.radius,
      arriveR: 4,
    };
  }
  // wander
  const arriveR = goal.arriveR ?? 5;
  const st = wander ?? { wx: agent.x, wz: agent.z };
  if (!wander) {
    const p = pickNavPoint(goal.bounds, obs, goal.margin ?? 8);
    st.wx = p.x; st.wz = p.z;
  } else if (Math.hypot(agent.x - st.wx, agent.z - st.wz) <= arriveR) {
    const p = pickNavPoint(goal.bounds, obs, goal.margin ?? 8);
    st.wx = p.x; st.wz = p.z;
  }
  if (wander) { wander.wx = st.wx; wander.wz = st.wz; }
  return { x: st.wx, z: st.wz, arriveR };
}

/**
 * 一步導航：朝目標，正前方／左右探測避障，再疊一點排斥力。
 */
export function stepAutoNav(inp: NavStepIn): NavStepOut {
  const look = inp.look ?? 10;
  const probeAng = inp.probeAng ?? 0.7;
  const pad = inp.avoidPad ?? 1.2;
  const bPad = inp.boundsPad ?? 3;
  const obs = inp.obstacles ?? [];
  const { x, z, h } = inp.agent;
  const tgt = targetOf(inp.agent, inp.goal, inp.wander, obs);
  const dist = Math.hypot(tgt.x - x, tgt.z - z);
  const arrived = inp.goal.kind === 'point' && dist <= tgt.arriveR;
  if (arrived) return { heading: h, go: 0, arrived: true };

  let desire = navHeadingTo(x, z, tgt.x, tgt.z);

  // 左右與正前探測：堵了就往較空的一側偏
  const probes: { ang: number; clear: number }[] = [];
  for (const off of [0, -probeAng, probeAng, -probeAng * 1.6, probeAng * 1.6]) {
    const ah = desire + off;
    const [fx, fz] = navFwd(ah);
    let clear = 1;
    for (const s of [0.35, 0.65, 1]) {
      const px = x + fx * look * s, pz = z + fz * look * s;
      if (navBlocked(px, pz, obs, pad, inp.bounds, bPad)) { clear = Math.min(clear, s * 0.35); break; }
    }
    probes.push({ ang: ah, clear });
  }
  probes.sort((a, b) => b.clear - a.clear || Math.abs(wrapAng(a.ang - desire)) - Math.abs(wrapAng(b.ang - desire)));
  const best = probes[0];
  desire = best.ang;
  let go = clamp(best.clear, 0.15, 1);

  // 近距排斥：把朝向略推離障礙
  let rx = 0, rz = 0;
  for (const c of obs) {
    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    const soft = c.r + pad + 4;
    if (d < 1e-4 || d >= soft) continue;
    const w = (soft - d) / soft;
    rx += (dx / d) * w; rz += (dz / d) * w;
  }
  if (rx * rx + rz * rz > 1e-6) {
    const pushH = navHeadingTo(0, 0, rx, rz);
    const blend = 0.35;
    desire = wrapAng(desire + wrapAng(pushH - desire) * blend);
  }

  // 快到點時放慢（point／wander）
  if (inp.goal.kind !== 'loop' && dist < 12) go *= clamp(dist / 12, 0.35, 1);

  return { heading: desire, go, arrived: false };
}

/**
 * 把希望朝向差轉成 -1～1 轉向量（坦克／船／走路共用）。
 * turnScale 越大越敏感。
 */
export function navSteer(fromH: number, toH: number, turnScale = 1.8) {
  return clamp(wrapAng(toH - fromH) * turnScale, -1, 1);
}
