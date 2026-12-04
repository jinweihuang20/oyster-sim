/**
 * 通用自動導航（純邏輯，不碰 three／DOM）。
 * 輸出希望朝向與油門建議（可為負＝倒車）；開船／廣場走路各自再換成控制量。
 *
 * 座標與遊戲一致：前進向量 = (-sin h, -cos h)。
 *
 * 原則：能前進就前進；只有四面堵死才倒車。避免「原地轉圈」。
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
    const dx = agent.x - goal.cx, dz = agent.z - goal.cz;
    const dist = Math.hypot(dx, dz);
    const ang = Math.atan2(dz, dx);
    // 在圈外：先切向切入點，別一直追圈上瞬時目標導致原地甩頭
    if (dist > goal.radius * 1.12) {
      const entry = ang + (goal.clockwise ? -0.35 : 0.35);
      return {
        x: goal.cx + Math.cos(entry) * goal.radius,
        z: goal.cz + Math.sin(entry) * goal.radius,
        arriveR: 6,
      };
    }
    const step = goal.clockwise ? -0.65 : 0.65;
    const a = ang + step;
    return {
      x: goal.cx + Math.cos(a) * goal.radius,
      z: goal.cz + Math.sin(a) * goal.radius,
      arriveR: 5,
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
 * 一步導航：多角度探測＋輕排斥；能往目標方向走就給正油門。
 * 倒車條件極嚴：正前幾乎堵死且最佳探測也很差。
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

  // 探測：偏目標方向的淨空；同分優先小偏角（減少無謂大轉）
  const offs = [0, -probeAng * 0.7, probeAng * 0.7, -probeAng * 1.4, probeAng * 1.4, -1.0, 1.0, -1.4, 1.4];
  const probes: { ang: number; clear: number; bias: number; score: number }[] = [];
  for (const off of offs) {
    const ah = desire + off;
    const clear = rayClear(x, z, ah, look, obs, pad, inp.bounds, bPad, 6);
    const bias = Math.abs(off);
    // 淨空為主，但明顯偏離目標要扣分，避免為了空曠原地掉頭
    const score = clear * 1.15 - bias * 0.18;
    probes.push({ ang: ah, clear, bias, score });
  }
  probes.sort((a, b) => b.score - a.score || a.bias - b.bias);
  const best = probes[0];
  desire = best.ang;
  const clearFwd = rayClear(x, z, h, look, obs, pad, inp.bounds, bPad, 6);
  const clearBest = best.clear;

  // 近距排斥：只在很近時微調，避免遠距障礙把航向甩來甩去
  let rx = 0, rz = 0;
  for (const c of obs) {
    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    const soft = c.r + pad + 3.5;
    if (d < 1e-4 || d >= soft) continue;
    const w = ((soft - d) / soft) ** 1.6;
    rx += (dx / d) * w; rz += (dz / d) * w;
  }
  if (rx * rx + rz * rz > 1e-6) {
    const pushH = navHeadingTo(0, 0, rx, rz);
    const near = nearestObs(x, z, obs, pad);
    const blend = near && near.d < 1.2 ? 0.4 : 0.18;
    desire = wrapAng(desire + wrapAng(pushH - desire) * blend);
  }

  // ── 油門：前進優先 ──
  // 只有「正前幾乎沒路」且「最好的探測也很差」才倒車
  const boxedIn = clearFwd < 0.1 && clearBest < 0.22;
  if (boxedIn) {
    const backL = rayClear(x, z, h + Math.PI + 0.55, look * 0.65, obs, pad, inp.bounds, bPad, 4);
    const backR = rayClear(x, z, h + Math.PI - 0.55, look * 0.65, obs, pad, inp.bounds, bPad, 4);
    const esc = backL >= backR ? 1 : -1;
    return {
      heading: wrapAng(h + Math.PI + esc * 0.55),
      go: -0.62,
      arrived: false,
      clearFwd,
      escapeSteer: esc,
    };
  }

  // 以最佳探測方向為準給油門；正前較堵也不倒車，改轉彎前進
  let go = Math.max(clearBest, clearFwd * 0.85);
  // 最低前進油門：只要沒被 boxedIn，至少給一點力，避免「只轉不走」
  go = clamp(go, 0.42, 1);
  if (inp.goal.kind !== 'loop' && dist < 10) go *= clamp(dist / 10, 0.5, 1);

  // 大轉彎時略降速，但維持可觀前進（不要降到像停車）
  const turnNeed = Math.abs(wrapAng(desire - h));
  if (turnNeed > 1.0) go *= 0.72;
  else if (turnNeed > 0.55) go *= 0.88;

  // 正前稍堵：再降一點，但仍前進
  if (clearFwd < 0.28) go *= 0.7;

  return { heading: desire, go: clamp(go, 0.28, 1), arrived: false, clearFwd, escapeSteer: 0 };
}

export function navSteer(fromH: number, toH: number, turnScale = 1.8) {
  return clamp(wrapAng(toH - fromH) * turnScale, -1, 1);
}

/** 平滑逼近（油門／轉向／航向共用） */
export function navSmooth(cur: number, target: number, dt: number, rate: number) {
  const k = 1 - Math.exp(-rate * Math.max(0, dt));
  return cur + (target - cur) * k;
}
