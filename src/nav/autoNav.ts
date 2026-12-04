/**
 * 通用自動導航（純邏輯，不碰 three／DOM）。
 * 輸出希望朝向與油門建議（可為負＝倒車）；開船／廣場走路各自再換成控制量。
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
  bounds?: NavBounds;
  boundsPad?: number;
  look?: number;
  probeAng?: number;
  avoidPad?: number;
  wander?: NavWanderSt;
};

export type NavStepOut = {
  heading: number;
  /** -1～1：負＝倒車；正前被堵會變小或變負 */
  go: number;
  arrived: boolean;
  /** 正前方淨空 0～1 */
  clearFwd: number;
  /** 建議脫困轉向（-1／1），未卡死為 0 */
  escapeSteer: number;
};

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const wrapAng = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const navFwd = (h: number) => [-Math.sin(h), -Math.cos(h)] as const;
export const navHeadingTo = (fromX: number, fromZ: number, toX: number, toZ: number) =>
  Math.atan2(-(toX - fromX), -(toZ - fromZ));

export function hitCircle(x: number, z: number, c: NavCircle, pad = 0) {
  return Math.hypot(x - c.x, z - c.z) < c.r + pad;
}

export function blockedAt(x: number, z: number, obs: readonly NavCircle[], pad = 0) {
  for (const c of obs) if (hitCircle(x, z, c, pad)) return true;
  return false;
}

export function outOfBounds(x: number, z: number, b: NavBounds, pad = 0) {
  return x < b.x0 + pad || x > b.x1 - pad || z < b.z0 + pad || z > b.z1 - pad;
}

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

/** 沿朝向看 look 公尺的淨空分數 0～1（越早撞越低） */
export function rayClear(
  x: number, z: number, h: number, look: number,
  obs: readonly NavCircle[], pad: number,
  bounds?: NavBounds, boundsPad = 0,
  steps = 5,
) {
  const [fx, fz] = navFwd(h);
  for (let i = 1; i <= steps; i++) {
    const s = i / steps;
    const px = x + fx * look * s, pz = z + fz * look * s;
    if (navBlocked(px, pz, obs, pad, bounds, boundsPad)) return Math.max(0, (i - 1) / steps);
  }
  return 1;
}

export function pickNavPoint(
  bounds: NavBounds,
  obs: readonly NavCircle[],
  margin = 6,
  pad = 2,
  rnd: () => number = Math.random,
): { x: number; z: number } {
  const x0 = bounds.x0 + margin, x1 = bounds.x1 - margin;
  const z0 = bounds.z0 + margin, z1 = bounds.z1 - margin;
  for (let i = 0; i < 32; i++) {
    const x = x0 + rnd() * Math.max(0.1, x1 - x0);
    const z = z0 + rnd() * Math.max(0.1, z1 - z0);
    if (!blockedAt(x, z, obs, pad)) return { x, z };
  }
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
}

/** 最近障礙（含 pad）；沒有回 null */
export function nearestObs(x: number, z: number, obs: readonly NavCircle[], pad = 0) {
  let best: { c: NavCircle; d: number } | null = null;
  for (const c of obs) {
    const d = Math.hypot(x - c.x, z - c.z) - c.r - pad;
    if (!best || d < best.d) best = { c, d };
  }
  return best;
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
  const arriveR = goal.arriveR ?? 5;
  const st = wander ?? { wx: agent.x, wz: agent.z };
  if (!wander) {
    const p = pickNavPoint(goal.bounds, obs, goal.margin ?? 8, 3.5);
    st.wx = p.x; st.wz = p.z;
  } else if (Math.hypot(agent.x - st.wx, agent.z - st.wz) <= arriveR) {
    const p = pickNavPoint(goal.bounds, obs, goal.margin ?? 8, 3.5);
    st.wx = p.x; st.wz = p.z;
  }
  if (wander) { wander.wx = st.wx; wander.wz = st.wz; }
  return { x: st.wx, z: st.wz, arriveR };
}

/**
 * 一步導航：多角度探測＋排斥；正前太堵就建議倒車。
 */
export function stepAutoNav(inp: NavStepIn): NavStepOut {
  const look = inp.look ?? 12;
  const probeAng = inp.probeAng ?? 0.55;
  const pad = inp.avoidPad ?? 1.4;
  const bPad = inp.boundsPad ?? 3;
  const obs = inp.obstacles ?? [];
  const { x, z, h } = inp.agent;
  const tgt = targetOf(inp.agent, inp.goal, inp.wander, obs);
  const dist = Math.hypot(tgt.x - x, tgt.z - z);
  const arrived = inp.goal.kind === 'point' && dist <= tgt.arriveR;
  if (arrived) return { heading: h, go: 0, arrived: true, clearFwd: 1, escapeSteer: 0 };

  let desire = navHeadingTo(x, z, tgt.x, tgt.z);

  // 多角度探測（含大角度），挑淨空最好、又別離目標太遠的
  const offs = [0, -probeAng, probeAng, -probeAng * 1.7, probeAng * 1.7, -1.15, 1.15, -1.55, 1.55];
  const probes: { ang: number; clear: number; bias: number }[] = [];
  for (const off of offs) {
    const ah = desire + off;
    const clear = rayClear(x, z, ah, look, obs, pad, inp.bounds, bPad, 6);
    const bias = Math.abs(off);
    probes.push({ ang: ah, clear, bias });
  }
  probes.sort((a, b) => b.clear - a.clear || a.bias - b.bias);
  const best = probes[0];
  desire = best.ang;
  const clearFwd = rayClear(x, z, h, look, obs, pad, inp.bounds, bPad, 6);
  const clearBest = best.clear;

  // 近距排斥：越近權重越大
  let rx = 0, rz = 0;
  for (const c of obs) {
    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    const soft = c.r + pad + 6;
    if (d < 1e-4 || d >= soft) continue;
    const w = ((soft - d) / soft) ** 1.4;
    rx += (dx / d) * w; rz += (dz / d) * w;
  }
  if (rx * rx + rz * rz > 1e-6) {
    const pushH = navHeadingTo(0, 0, rx, rz);
    const near = nearestObs(x, z, obs, pad);
    const blend = near && near.d < 2 ? 0.55 : 0.32;
    desire = wrapAng(desire + wrapAng(pushH - desire) * blend);
  }

  // 油門：正前／最佳方向淨空決定；太堵就倒車
  let go = clearBest;
  if (clearFwd < 0.35) go = Math.min(go, clearFwd);
  if (clearFwd < 0.22 || clearBest < 0.18) {
    // 倒車：朝較空的側後方轉
    const backL = rayClear(x, z, h + Math.PI + 0.5, look * 0.7, obs, pad, inp.bounds, bPad, 4);
    const backR = rayClear(x, z, h + Math.PI - 0.5, look * 0.7, obs, pad, inp.bounds, bPad, 4);
    const esc = backL >= backR ? 1 : -1;
    desire = wrapAng(h + Math.PI + esc * 0.7);
    go = -0.55 - (0.22 - Math.min(clearFwd, 0.22)) * 1.2;
    go = clamp(go, -0.85, -0.35);
    if (inp.goal.kind !== 'loop' && dist < 12) { /* 倒車不減速到點 */ }
    return { heading: desire, go, arrived: false, clearFwd, escapeSteer: esc };
  }

  go = clamp(go, 0.12, 1);
  if (inp.goal.kind !== 'loop' && dist < 12) go *= clamp(dist / 12, 0.4, 1);

  // 轉彎大時先放慢，比較不甩尾撞棚
  const turnNeed = Math.abs(wrapAng(desire - h));
  if (turnNeed > 0.7) go *= clamp(1.15 - turnNeed * 0.45, 0.35, 1);

  return { heading: desire, go, arrived: false, clearFwd, escapeSteer: 0 };
}

export function navSteer(fromH: number, toH: number, turnScale = 1.8) {
  return clamp(wrapAng(toH - fromH) * turnScale, -1, 1);
}

/** 平滑逼近（油門／轉向／航向共用） */
export function navSmooth(cur: number, target: number, dt: number, rate: number) {
  const k = 1 - Math.exp(-rate * Math.max(0, dt));
  return cur + (target - cur) * k;
}
