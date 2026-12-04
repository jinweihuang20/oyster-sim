/**
 * 通用自動導航（純邏輯，不碰 three／DOM）。
 * 船隻用「目標航向 + 短時程預測取樣 + 簡易 Velocity Obstacle」避障；
 * 不採 ORCA／全向瞬間改速假設。
 *
 * 座標與遊戲一致：前進向量 = (-sin h, -cos h)。
 */

export type NavCircle = {
  x: number; z: number; r: number;
  /** 動態障礙速度（世界 xz）；缺省＝靜態 */
  vx?: number; vz?: number;
};
export type NavBounds = { x0: number; x1: number; z0: number; z1: number };

/** point＝走到點；wander＝範圍內隨機換點；loop＝繞橢圓／圓（rx/rz 缺省＝radius） */
export type NavGoal =
  | { kind: 'point'; x: number; z: number; arriveR?: number }
  | { kind: 'wander'; bounds: NavBounds; margin?: number; arriveR?: number; /** 下一點距船至少這麼遠（公尺） */ minDist?: number }
  | { kind: 'loop'; cx: number; cz: number; radius: number; rx?: number; rz?: number; clockwise?: boolean };

export type NavAgent = { x: number; z: number; /** yaw */ h: number; /** 目前船速（可選，影響預測） */ v?: number };

export type NavWanderSt = { wx: number; wz: number };

/** 通過側滯後：鎖定左／右繞一段時間，避免左右抖 */
export type NavAvoidSt = { side: -1 | 0 | 1; t: number };

/** 中程繞行航點；until＝剩餘鎖定秒數（≤0 視為無效） */
export type NavViaSt = { x: number; z: number; until: number };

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
  avoid?: NavAvoidSt;
  /** 中程 via（呼叫端持有） */
  via?: NavViaSt;
  /** 預測時程（秒） */
  horizon?: number;
  /** 預測步長（秒） */
  predDt?: number;
  /** 本幀 dt（滯後計時用） */
  dt?: number;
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

/** 直線走廊上的最小淨空（距離 − r − pad）；無障礙時回大值 */
export function corridorMinClear(
  x0: number, z0: number, x1: number, z1: number,
  obs: readonly NavCircle[], pad = 0, steps = 10,
): number {
  let minC = 80;
  for (let i = 1; i <= steps; i++) {
    const s = i / steps;
    const x = x0 + (x1 - x0) * s, z = z0 + (z1 - z0) * s;
    const n = nearestObs(x, z, obs, pad);
    if (n && n.d < minC) minC = n.d;
  }
  return minC;
}

export type PickNavOpts = {
  /** 距 from 至少這麼遠；找不到時放寬再挑一次 */
  minDist?: number;
  /** 偏好落在此航向前方（弧度，與遊戲 h 一致），減少空曠處大迴轉暈船 */
  preferH?: number;
  /** preferH 加權（預設 6.5；拖釣可加大） */
  preferGain?: number;
  /**
   * 與 preferH 夾角超過此值（弧度）的候選直接跳過。
   * 拖釣用 ≈1.0～1.2，讓下一點大致在船頭前：釣餌─船─→目標。
   */
  maxTurn?: number;
};

/**
 * 範圍內選點。若給 from，在候選裡偏好「落點淨空＋走廊淨空＋走得遠」。
 * 有 preferH 時再偏好船頭前方；maxTurn 可硬過濾背後點（拖釣）。
 */
export function pickNavPoint(
  bounds: NavBounds,
  obs: readonly NavCircle[],
  margin = 6,
  pad = 2,
  rnd: () => number = Math.random,
  from?: { x: number; z: number },
  opts?: PickNavOpts,
): { x: number; z: number } {
  const x0 = bounds.x0 + margin, x1 = bounds.x1 - margin;
  const z0 = bounds.z0 + margin, z1 = bounds.z1 - margin;
  const fallback = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
  const minDist = Math.max(0, opts?.minDist ?? 0);
  const preferH = opts?.preferH;
  const hasPrefer = preferH != null && Number.isFinite(preferH);
  const preferGain = opts?.preferGain ?? 6.5;
  const maxTurn = opts?.maxTurn;

  const tryPick = (needDist: number, turnCap?: number): { x: number; z: number } | null => {
    let best: { x: number; z: number } | null = null;
    let bestScore = -Infinity;
    for (let i = 0; i < 56; i++) {
      const x = x0 + rnd() * Math.max(0.1, x1 - x0);
      const z = z0 + rnd() * Math.max(0.1, z1 - z0);
      if (blockedAt(x, z, obs, pad)) continue;
      if (from && needDist > 0) {
        const d = Math.hypot(x - from.x, z - from.z);
        if (d < needDist) continue;
      }
      let turn = 0;
      if (from && hasPrefer) {
        const toH = navHeadingTo(from.x, from.z, x, z);
        turn = Math.abs(wrapAng(toH - preferH!));
        if (turnCap != null && turn > turnCap) continue;
      }
      const at = nearestObs(x, z, obs, 0);
      let score = at ? at.d : 40;
      if (from) {
        const d = Math.hypot(x - from.x, z - from.z);
        score += corridorMinClear(from.x, from.z, x, z, obs, pad * 0.65, 10) * 0.85;
        // 偏好走遠一點（有上限，避免永遠只挑對角）
        score += Math.min(d, 95) * 0.14;
        if (hasPrefer) {
          // 前方加分、背後重罰：拖釣時餌在船尾，目標應在船頭前方
          score += (1.25 - turn) * preferGain;
          if (turn > 1.8) score -= 12;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        best = { x, z };
        // 無 from 時維持舊行為：第一個合格點即回
        if (!from) return best;
      }
    }
    return best;
  };

  if (!from) return tryPick(0) ?? fallback;
  // 先嚴（maxTurn）再放寬，避免拖釣時完全選不到點
  if (hasPrefer && maxTurn != null) {
    return tryPick(minDist, maxTurn)
      ?? tryPick(minDist, Math.min(Math.PI * 0.75, maxTurn + 0.45))
      ?? tryPick(minDist * 0.55, Math.PI * 0.85)
      ?? tryPick(0)
      ?? fallback;
  }
  return tryPick(minDist) ?? tryPick(minDist * 0.55) ?? tryPick(0) ?? fallback;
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

function loopAxes(goal: Extract<NavGoal, { kind: 'loop' }>) {
  const rx = Math.max(8, goal.rx ?? goal.radius);
  const rz = Math.max(8, goal.rz ?? goal.radius);
  return { rx, rz };
}

function loopPoint(cx: number, cz: number, rx: number, rz: number, ang: number) {
  return { x: cx + Math.cos(ang) * rx, z: cz + Math.sin(ang) * rz };
}

/** 相對橢圓的正規化距離（1＝在軌道上） */
export function loopNormDist(x: number, z: number, goal: Extract<NavGoal, { kind: 'loop' }>) {
  const { rx, rz } = loopAxes(goal);
  return Math.hypot((x - goal.cx) / rx, (z - goal.cz) / rz);
}

/** 圈外進場：橢圓上多角度取樣，選障礙淨空最大（略偏近目前方位） */
function pickLoopEntry(
  agent: NavAgent,
  cx: number, cz: number, rx: number, rz: number,
  preferAng: number,
  clockwise: boolean,
  obs: readonly NavCircle[],
): { x: number; z: number } {
  const bias = clockwise ? -0.35 : 0.35;
  let best = loopPoint(cx, cz, rx, rz, preferAng + bias);
  let bestScore = -Infinity;
  const n = 24;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const p = loopPoint(cx, cz, rx, rz, a);
    if (blockedAt(p.x, p.z, obs, 2.5)) continue;
    const at = nearestObs(p.x, p.z, obs, 0);
    const clearAt = at ? at.d : 50;
    const corr = corridorMinClear(agent.x, agent.z, p.x, p.z, obs, 1.0, 12);
    const angDist = Math.abs(wrapAng(a - (preferAng + bias)));
    const score = clearAt * 1.1 + corr * 1.35 - angDist * 4.5;
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

/** 解析最終導航目標（wander／loop／point），供全域 A* 使用 */
export function navGoalPoint(
  agent: NavAgent, goal: NavGoal, wander: NavWanderSt | undefined, obs: readonly NavCircle[],
): { x: number; z: number; arriveR: number } {
  return targetOf(agent, goal, wander, obs);
}

function targetOf(agent: NavAgent, goal: NavGoal, wander: NavWanderSt | undefined, obs: readonly NavCircle[]): { x: number; z: number; arriveR: number } {
  if (goal.kind === 'point') return { x: goal.x, z: goal.z, arriveR: goal.arriveR ?? 2.5 };
  if (goal.kind === 'loop') {
    const { rx, rz } = loopAxes(goal);
    const ang = Math.atan2(agent.z - goal.cz, agent.x - goal.cx);
    const norm = loopNormDist(agent.x, agent.z, goal);
    if (norm > 1.12) {
      const p = pickLoopEntry(agent, goal.cx, goal.cz, rx, rz, ang, !!goal.clockwise, obs);
      return { x: p.x, z: p.z, arriveR: 7 };
    }
    // 沿軌道超前約 20 m（橢圓近似），逆時針＝ang 增加
    const stepLen = 20;
    const rApprox = Math.max(16, (rx + rz) * 0.5);
    const step = (goal.clockwise ? -1 : 1) * (stepLen / rApprox);
    const a = ang + step;
    const p = loopPoint(goal.cx, goal.cz, rx, rz, a);
    return { x: p.x, z: p.z, arriveR: 6 };
  }
  const arriveR = goal.arriveR ?? 5;
  const st = wander ?? { wx: agent.x, wz: agent.z };
  const margin = goal.margin ?? 8;
  const pad = 4.5;
  const minDist = goal.minDist ?? 0;
  const pickOpts = { minDist, preferH: agent.h };
  if (!wander) {
    const p = pickNavPoint(goal.bounds, obs, margin, pad, Math.random, agent, pickOpts);
    st.wx = p.x; st.wz = p.z;
  } else if (Math.hypot(agent.x - st.wx, agent.z - st.wz) <= arriveR) {
    const p = pickNavPoint(goal.bounds, obs, margin, pad, Math.random, agent, pickOpts);
    st.wx = p.x; st.wz = p.z;
  }
  if (wander) { wander.wx = st.wx; wander.wz = st.wz; }
  return { x: st.wx, z: st.wz, arriveR };
}

/** 直路淨空夠就不用 via */
const VIA_CLEAR_OK = 3.5;
const VIA_KEEP_CORR = 2.0;
const VIA_ARRIVE_R = 6;
const VIA_LOCK_S = 2.6;

/** 線段到圓心最近距離 − r（負＝穿過／重疊） */
export function segClearToCircle(
  x0: number, z0: number, x1: number, z1: number, c: NavCircle,
): number {
  const dx = x1 - x0, dz = z1 - z0;
  const len2 = dx * dx + dz * dz;
  let t = 0;
  if (len2 > 1e-8) {
    t = clamp(((c.x - x0) * dx + (c.z - z0) * dz) / len2, 0, 1);
  }
  const px = x0 + dx * t, pz = z0 + dz * t;
  return Math.hypot(px - c.x, pz - c.z) - c.r;
}

function pushViaCand(
  out: { x: number; z: number }[],
  x: number, z: number,
  obs: readonly NavCircle[],
  bounds: NavBounds | undefined, bPad: number,
) {
  if (bounds && outOfBounds(x, z, bounds, bPad + 1)) return;
  if (blockedAt(x, z, obs, 2.2)) return;
  out.push({ x, z });
}

/** 直路被擋時，在障礙兩側與中距離方位取 via 候選 */
export function collectViaCandidates(
  ax: number, az: number, gx: number, gz: number,
  obs: readonly NavCircle[],
  bounds?: NavBounds, bPad = 3.5,
): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  const dx = gx - ax, dz = gz - az;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len, uz = dz / len;
  const px = -uz, pz = ux; // 垂直

  for (const c of obs) {
    // 動態船留給 VO；via 主要繞靜態棚／岸
    if ((c.vx ?? 0) * (c.vx ?? 0) + (c.vz ?? 0) * (c.vz ?? 0) > 0.25) continue;
    if (segClearToCircle(ax, az, gx, gz, c) > 2.5) continue;
    const off = c.r + 8;
    pushViaCand(out, c.x + px * off, c.z + pz * off, obs, bounds, bPad);
    pushViaCand(out, c.x - px * off, c.z - pz * off, obs, bounds, bPad);
    pushViaCand(out, c.x + px * (off + 6), c.z + pz * (off + 6), obs, bounds, bPad);
    pushViaCand(out, c.x - px * (off + 6), c.z - pz * (off + 6), obs, bounds, bPad);
  }

  const goalH = navHeadingTo(ax, az, gx, gz);
  for (const dist of [28, 45]) {
    for (const ang of [0.9, -0.9, 1.4, -1.4, 2.0, -2.0]) {
      const h = wrapAng(goalH + ang);
      const [fx, fz] = navFwd(h);
      pushViaCand(out, ax + fx * dist, az + fz * dist, obs, bounds, bPad);
    }
  }
  return out;
}

function scoreVia(
  ax: number, az: number, vx: number, vz: number, gx: number, gz: number,
  obs: readonly NavCircle[], pad: number,
): number {
  const a = corridorMinClear(ax, az, vx, vz, obs, pad * 0.7, 12);
  const b = corridorMinClear(vx, vz, gx, gz, obs, pad * 0.7, 12);
  const bottleneck = Math.min(a, b);
  const prog = Math.hypot(gx - ax, gz - az) - Math.hypot(gx - vx, gz - vz);
  return bottleneck * 2.4 + clamp(prog, -20, 40) * 0.08;
}

/**
 * 直路淨空夠 → 追目標；否則鎖／重算中程 via。
 * 會就地更新 via（until 倒數）。
 */
export function resolveChaseTarget(
  agent: NavAgent,
  goal: { x: number; z: number },
  obs: readonly NavCircle[],
  pad: number,
  via: NavViaSt | undefined,
  bounds?: NavBounds,
  boundsPad = 3.5,
  dt = 1 / 30,
): { x: number; z: number; usingVia: boolean } {
  if (via && via.until > 0) via.until = Math.max(0, via.until - dt);

  const direct = corridorMinClear(agent.x, agent.z, goal.x, goal.z, obs, pad * 0.7, 16);
  if (direct >= VIA_CLEAR_OK) {
    if (via) via.until = 0;
    return { x: goal.x, z: goal.z, usingVia: false };
  }

  if (via && via.until > 0) {
    const toVia = Math.hypot(via.x - agent.x, via.z - agent.z);
    if (toVia > VIA_ARRIVE_R) {
      const corr = corridorMinClear(agent.x, agent.z, via.x, via.z, obs, pad * 0.7, 10);
      if (corr >= VIA_KEEP_CORR || corr > direct + 1) {
        return { x: via.x, z: via.z, usingVia: true };
      }
    }
  }

  const cands = collectViaCandidates(agent.x, agent.z, goal.x, goal.z, obs, bounds, boundsPad);
  let best: { x: number; z: number } | null = null;
  let bestScore = direct * 2.4; // 要比直路好才換
  for (const p of cands) {
    const s = scoreVia(agent.x, agent.z, p.x, p.z, goal.x, goal.z, obs, pad);
    if (s > bestScore) {
      bestScore = s;
      best = p;
    }
  }

  if (best && via) {
    via.x = best.x; via.z = best.z; via.until = VIA_LOCK_S;
    return { x: best.x, z: best.z, usingVia: true };
  }
  if (best) return { x: best.x, z: best.z, usingVia: true };
  return { x: goal.x, z: goal.z, usingVia: false };
}

/** 候選航向偏移（弧度）：約 0±15±30±50±75±105° */
const CAND_OFFS = [0, 0.26, -0.26, 0.52, -0.52, 0.87, -0.87, 1.31, -1.31, 1.83, -1.83];

/**
 * 簡易 VO：若以 candH、spd 前進，對動態圓在 τ 內最近距離是否會小於 r。
 * 回 0＝安全，越大越危險（約 0～1+）。
 * 用「我相對障礙中心」的運動：p = me−obs，v = vMe−vObs。
 */
export function voPenalty(
  x: number, z: number, candH: number, spd: number,
  c: NavCircle, tau: number,
): number {
  const ovx = c.vx ?? 0, ovz = c.vz ?? 0;
  if (ovx * ovx + ovz * ovz < 1e-6) return 0; // 靜態交給幾何預測
  const [fx, fz] = navFwd(candH);
  const rvx = fx * spd - ovx, rvz = fz * spd - ovz;
  const px = x - c.x, pz = z - c.z;
  const rr = c.r;
  const vv = rvx * rvx + rvz * rvz;
  if (vv < 1e-8) {
    const d0 = Math.hypot(px, pz);
    return d0 < rr ? 1.5 : 0;
  }
  let tStar = -(px * rvx + pz * rvz) / vv;
  tStar = clamp(tStar, 0, tau);
  const cx = px + rvx * tStar, cz = pz + rvz * tStar;
  const dMin = Math.hypot(cx, cz);
  if (dMin >= rr) return 0;
  const depth = (rr - dMin) / Math.max(0.4, rr);
  const soon = 1 - tStar / Math.max(0.2, tau);
  return depth * (0.55 + 0.45 * soon);
}

/**
 * 沿 candH 短時程預測：回清空時間、目標進度、路徑最小淨空、是否早撞。
 */
function predictCandidate(
  x0: number, z0: number, h0: number, candH: number, spd: number,
  tgt: { x: number; z: number },
  obs: readonly NavCircle[], pad: number,
  bounds: NavBounds | undefined, bPad: number,
  horizon: number, predDt: number,
): { clearT: number; progress: number; hitEarly: boolean; vo: number; minClear: number } {
  let x = x0, z = z0, h = h0;
  const dist0 = Math.hypot(tgt.x - x0, tgt.z - z0);
  let clearT = horizon;
  let hitEarly = false;
  let vo = 0;
  let minClear = 80;
  const steps = Math.max(1, Math.round(horizon / predDt));
  for (let i = 1; i <= steps; i++) {
    // 航向朝 candH 漸近（模擬有限轉向）
    const dh = wrapAng(candH - h);
    h = wrapAng(h + clamp(dh, -0.9 * predDt, 0.9 * predDt));
    const [fx, fz] = navFwd(h);
    x += fx * spd * predDt;
    z += fz * spd * predDt;
    const n = nearestObs(x, z, obs, pad * 0.85);
    if (n && n.d < minClear) minClear = n.d;
    // 預測用略小 pad，避免「旁邊一點空間都被當成撞」
    if (navBlocked(x, z, obs, pad * 0.85, bounds, bPad)) {
      clearT = (i - 1) * predDt;
      hitEarly = clearT < horizon * 0.4;
      break;
    }
  }
  // VO：用候選航向與假設速度對動態障礙
  for (const c of obs) {
    if ((c.vx ?? 0) * (c.vx ?? 0) + (c.vz ?? 0) * (c.vz ?? 0) < 1e-6) continue;
    vo = Math.max(vo, voPenalty(x0, z0, candH, spd, { ...c, r: c.r + pad }, horizon));
  }
  const dist1 = Math.hypot(tgt.x - x, tgt.z - z);
  const progress = dist0 - dist1;
  return { clearT, progress, hitEarly, vo, minClear };
}

/**
 * 一步導航：預測取樣選航向；前進優先；僅全面堵死才倒車。
 */
export function stepAutoNav(inp: NavStepIn): NavStepOut {
  const pad = inp.avoidPad ?? 1.35;
  const bPad = inp.boundsPad ?? 3.5;
  const look = inp.look ?? 14;
  const horizon = inp.horizon ?? 4.0;
  const predDt = inp.predDt ?? 0.22;
  const dt = Math.min(0.1, Math.max(0, inp.dt ?? 1 / 30));
  const obs = inp.obstacles ?? [];
  const { x, z, h } = inp.agent;
  const spd = Math.max(2.2, Math.min(6.5, Math.abs(inp.agent.v ?? 3.2) || 3.2));

  const goalPt = targetOf(inp.agent, inp.goal, inp.wander, obs);
  const distGoal = Math.hypot(goalPt.x - x, goalPt.z - z);
  const arrived = inp.goal.kind === 'point' && distGoal <= goalPt.arriveR;
  if (arrived) {
    if (inp.via) inp.via.until = 0;
    return { heading: h, go: 0, arrived: true, clearFwd: 1, escapeSteer: 0 };
  }

  const chase = resolveChaseTarget(
    inp.agent, goalPt, obs, pad, inp.via, inp.bounds, bPad, dt,
  );
  const tgt = { x: chase.x, z: chase.z };
  const dist = Math.hypot(tgt.x - x, tgt.z - z);

  const pref = navHeadingTo(x, z, tgt.x, tgt.z);
  const clearFwd = rayClear(x, z, h, look, obs, pad, inp.bounds, bPad, 6);

  // 滯後：倒數
  const avoid = inp.avoid;
  if (avoid && avoid.t > 0) avoid.t = Math.max(0, avoid.t - dt);
  if (avoid && avoid.t <= 0) avoid.side = 0;

  type Cand = { ang: number; off: number; score: number; clearT: number; hitEarly: boolean; minClear: number };
  const cands: Cand[] = [];
  for (const off of CAND_OFFS) {
    const ang = wrapAng(pref + off);
    const pred = predictCandidate(x, z, h, ang, spd, tgt, obs, pad, inp.bounds, bPad, horizon, predDt);
    const turn = Math.abs(wrapAng(ang - h));
    const bias = Math.abs(off);
    const clearRatio = pred.clearT / horizon;
    // 淨空差時壓低進度分，避免密棚場硬穿
    const progW = clearRatio < 0.55 ? 0.06 : clearRatio < 0.8 ? 0.12 : 0.2;
    const clearBonus = clamp(pred.minClear, -2, 14) * 0.22;
    let score =
      clearRatio * 3.6
      + pred.progress * progW
      + clearBonus
      - bias * 0.32
      - turn * 0.26
      - pred.vo * 2.4
      - (pred.hitEarly ? 3.6 : 0);
    if (avoid && avoid.side !== 0 && avoid.t > 0) {
      if (Math.sign(off) === avoid.side) score += 0.55;
      else if (Math.sign(off) === -avoid.side && Math.abs(off) > 0.35) score -= 0.85;
    }
    cands.push({ ang, off, score, clearT: pred.clearT, hitEarly: pred.hitEarly, minClear: pred.minClear });
  }
  cands.sort((a, b) => b.score - a.score || Math.abs(a.off) - Math.abs(b.off));
  const best = cands[0];

  // 已卡在障礙裡：先朝「離開最近障礙」的方向前進（不要一開始就倒車空轉）
  const overlapping = blockedAt(x, z, obs, pad * 0.5);
  if (overlapping) {
    const near = nearestObs(x, z, obs, 0);
    if (near) {
      const away = navHeadingTo(near.c.x, near.c.z, x, z);
      if (avoid) {
        const s = (wrapAng(away - pref) >= 0 ? 1 : -1) as -1 | 1;
        avoid.side = s; avoid.t = Math.max(avoid.t, 1.2);
      }
      return { heading: away, go: 0.55, arrived: false, clearFwd, escapeSteer: 0 };
    }
  }

  // 四面堵死：最佳候選也幾乎立刻撞，且正前淨空極差 → 才倒車
  const bestClear = best.clearT / horizon;
  if (bestClear < 0.12 && clearFwd < 0.12 && best.hitEarly) {
    const backL = rayClear(x, z, h + Math.PI + 0.55, look * 0.65, obs, pad, inp.bounds, bPad, 4);
    const backR = rayClear(x, z, h + Math.PI - 0.55, look * 0.65, obs, pad, inp.bounds, bPad, 4);
    const esc = (backL >= backR ? 1 : -1) as -1 | 1;
    if (avoid) { avoid.side = esc; avoid.t = 1.5; }
    return {
      heading: wrapAng(h + Math.PI + esc * 0.55),
      go: -0.62,
      arrived: false,
      clearFwd,
      escapeSteer: esc,
    };
  }

  // 更新通過側滯後
  if (avoid && Math.abs(best.off) > 0.35) {
    const s = (best.off > 0 ? 1 : -1) as -1 | 1;
    if (avoid.side !== s || avoid.t <= 0) {
      avoid.side = s;
      avoid.t = 1.5;
    } else {
      avoid.t = Math.max(avoid.t, 0.9);
    }
  }

  let go = clamp(best.clearT / horizon, 0.22, 1);
  if (best.minClear < 2.5) go *= 0.72;
  else if (best.minClear < 5) go *= 0.88;
  // 追 via 時不要因「離 via 近」猛收油；離最終目標近才收
  if (inp.goal.kind !== 'loop' && !chase.usingVia && distGoal < 10) go *= clamp(distGoal / 10, 0.5, 1);
  else if (chase.usingVia && dist < 8) go *= 0.85;
  const turnNeed = Math.abs(wrapAng(best.ang - h));
  if (turnNeed > 1.0) go *= 0.75;
  else if (turnNeed > 0.55) go *= 0.9;
  if (clearFwd < 0.28) go *= 0.7;
  // 正前很差時允許更低油門（仍偏航前進）
  const goFloor = clearFwd < 0.35 || best.minClear < 2 ? 0.12 : 0.28;
  go = clamp(go, goFloor, 1);

  return { heading: best.ang, go, arrived: false, clearFwd, escapeSteer: 0 };
}

export function navSteer(fromH: number, toH: number, turnScale = 1.8) {
  return clamp(wrapAng(toH - fromH) * turnScale, -1, 1);
}

/** 平滑逼近（油門／轉向／航向共用） */
export function navSmooth(cur: number, target: number, dt: number, rate: number) {
  const k = 1 - Math.exp(-rate * Math.max(0, dt));
  return cur + (target - cur) * k;
}

export function newNavAvoidSt(): NavAvoidSt {
  return { side: 0, t: 0 };
}

export function newNavViaSt(): NavViaSt {
  return { x: 0, z: 0, until: 0 };
}

export function clearNavVia(via: NavViaSt) {
  via.until = 0;
}
