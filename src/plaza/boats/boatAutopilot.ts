/**
 * 開船自動駕駛：薄適配層，核心避障／路線在 src/nav/autoNav.ts。
 * 含卡困偵測、倒車脫困、油門／轉向平滑、A* 靜態折線。
 * 外圍繞圈：貼橢圓軌道切線巡航；進場鎖定目標避免每幀重規劃。
 * 控制原則：前進優先，禁止無油門原地滿舵空轉。
 */
import { ISLET } from '../islet';
import { TOILET_MARK } from '../toiletMark';
import { PROM_SOLID } from '../promenade';
import {
  PB, type Hull,
} from './boatLogic';
import { FISH } from './fishLogic';
import {
  stepAutoNav, navSteer, navSmooth, pickNavPoint, nearestObs, wrapAng, newNavAvoidSt, newNavViaSt, clearNavVia, navFwd,
  navGoalPoint, corridorMinClear, loopNormDist, navHeadingTo,
  type NavCircle, type NavGoal, type NavWanderSt, type NavAvoidSt, type NavViaSt,
} from '../../nav/autoNav';
import {
  planStaticPath, filterStaticNavObs, staticObsHash, defaultInflatePad,
} from '../../nav/gridPath';

export const AUTO_HELM_ID = 'autoHelm';
export const AUTO_HELM_PRICE = 800_000;

export type BoatApRoute = 'wander' | 'loop';
export type BoatApSpeed = 'slow' | 'mid' | 'fast';

export type BoatApSettings = {
  on: boolean;
  route: BoatApRoute;
  speed: BoatApSpeed;
};

const LS_KEY = 'oyBoatAp';
/** 油門目標；慢檔也要夠推得動，避免「開了卻像沒開」 */
const THR: Record<BoatApSpeed, number> = { slow: 0.48, mid: 0.68, fast: 0.9 };
export const BOAT_AP_SPEED_LABEL: Record<BoatApSpeed, string> = { slow: '慢', mid: '中', fast: '快' };
export const BOAT_AP_ROUTE_LABEL: Record<BoatApRoute, string> = { wander: '隨機巡航', loop: '外圍繞圈' };

export function defaultBoatAp(): BoatApSettings {
  return { on: false, route: 'loop', speed: 'mid' };
}

export function loadBoatAp(): BoatApSettings {
  const d = defaultBoatAp();
  try {
    const o = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
    return {
      on: false,
      route: o?.route === 'wander' || o?.route === 'loop' ? o.route : d.route,
      speed: o?.speed === 'slow' || o?.speed === 'mid' || o?.speed === 'fast' ? o.speed : d.speed,
    };
  } catch { return d; }
}

export function saveBoatAp(s: BoatApSettings) {
  try { localStorage.setItem(LS_KEY, JSON.stringify({ route: s.route, speed: s.speed })); } catch { /* */ }
}

function rectCircles(x0: number, x1: number, z0: number, z1: number, step = 4, pad = 1.2): NavCircle[] {
  const out: NavCircle[] = [];
  const r = Math.max(step * 0.65, pad);
  for (let x = x0; x <= x1 + 1e-6; x += step) for (let z = z0; z <= z1 + 1e-6; z += step) {
    out.push({ x, z, r });
  }
  out.push({ x: x0, z: z0, r }, { x: x0, z: z1, r }, { x: x1, z: z0, r }, { x: x1, z: z1, r });
  return out;
}

export function boatStaticNavObs(): NavCircle[] {
  const out: NavCircle[] = [];
  for (let x = PB.pierX1 + 1; x <= PB.pierX0 - 0.5; x += 2.8) {
    out.push({ x, z: 0, r: PB.pierHalfW + 0.85 });
  }
  for (const r of PROM_SOLID) {
    out.push(...rectCircles(r.x0, r.x1, r.z0, r.z1, 4.5, 1.6));
  }
  for (const z of [-16, -12, 12, 16, -6, 6]) {
    if (Math.abs(z) < PB.pierHalfW + 3) continue;
    out.push({ x: PB.shoreX - 0.4, z, r: 2.2 });
  }
  out.push({ x: ISLET.cx, z: ISLET.cz, r: ISLET.r + 3.2 });
  out.push(...rectCircles(ISLET.jetX0 - 1, ISLET.jetX1 + 1.5, ISLET.jetZ0 - 1.2, ISLET.jetZ1 + 1.2, 2.2, 2));
  const toiletR = Math.hypot(TOILET_MARK.cw, TOILET_MARK.cd) + 1.6;
  out.push({ x: TOILET_MARK.x, z: TOILET_MARK.z, r: toiletR });
  return out;
}

export function boatPeerNavObs(
  meId: number,
  boats: readonly { id: number; x: number; z: number; h?: number; v?: number }[],
  pad = 1.15,
): NavCircle[] {
  const out: NavCircle[] = [];
  for (const b of boats) {
    if (b.id === meId) continue;
    const v = b.v ?? 0;
    const h = b.h ?? 0;
    if (Math.abs(v) > 0.35) {
      const [fx, fz] = navFwd(h);
      const r = PB.hullR * 2 + pad + 0.35;
      out.push({ x: b.x, z: b.z, r, vx: fx * v, vz: fz * v });
    } else {
      out.push({ x: b.x, z: b.z, r: PB.hullR * 2 + Math.min(pad, 0.9) });
    }
  }
  return out;
}

/** 蚵棚：比物理半長再大一圈，提早繞開密棚帶 */
export function boatRackNavObs(racks: readonly { x: number; z: number }[]): NavCircle[] {
  return racks.map(r => ({ x: r.x, z: r.z, r: 5.8 }));
}

export function boatSeaBounds() {
  return { ...PB.sea };
}

export function boatLoopGoal(): NavGoal {
  const S = PB.sea;
  // 貼海域外緣的橢圓跑道（東側多留碼頭／岸；西側避開沙洲）
  const mW = 18, mE = 22, mN = 14, mS = 14;
  const x0 = S.x0 + mW, x1 = S.x1 - mE;
  const z0 = S.z0 + mS, z1 = S.z1 - mN;
  const cx = (x0 + x1) * 0.5;
  const cz = (z0 + z1) * 0.5;
  const rx = Math.max(28, (x1 - x0) * 0.5);
  const rz = Math.max(28, (z1 - z0) * 0.5);
  return {
    kind: 'loop', cx, cz,
    radius: Math.min(rx, rz),
    rx, rz,
    clockwise: false,
  };
}

export function boatWanderGoal(): NavGoal {
  return { kind: 'wander', bounds: boatSeaBounds(), margin: 18, arriveR: 7, minDist: 48 };
}

export type BoatApRuntime = {
  wander: NavWanderSt;
  avoid: NavAvoidSt;
  via: NavViaSt;
  /** A* 折線航點 */
  path: { x: number; z: number }[];
  pathI: number;
  pathGx: number;
  pathGz: number;
  pathHash: number;
  pathAge: number;
  /** 外圍繞圈進場鎖定點（避免切線目標每幀變導致狂重規劃） */
  loopEntry: { x: number; z: number } | null;
  lx: number;
  lz: number;
  stillT: number;
  escapeT: number;
  escapeSteer: number;
  smThr: number;
  smSteer: number;
  smH: number;
  smHInit: boolean;
};

export function newBoatApRuntime(x = 0, z = 0): BoatApRuntime {
  return {
    wander: { wx: x, wz: z },
    avoid: newNavAvoidSt(),
    via: newNavViaSt(),
    path: [], pathI: 0, pathGx: x, pathGz: z, pathHash: 0, pathAge: 99,
    loopEntry: null,
    lx: x, lz: z, stillT: 0, escapeT: 0, escapeSteer: 0,
    smThr: 0, smSteer: 0, smH: 0, smHInit: false,
  };
}

const PATH_ARRIVE = 7;
const PATH_REFRESH = 2.5;
const PATH_INFLATE = () => defaultInflatePad(PB.hullR);

function clearApPath(rt: BoatApRuntime) {
  rt.path = []; rt.pathI = 0; rt.pathAge = 99;
}

/** loop 已在橢圓軌道附近：只追切線，不做每幀 A* */
function loopOnRail(me: Hull, goal: NavGoal): boolean {
  if (goal.kind !== 'loop') return false;
  return loopNormDist(me.x, me.z, goal) <= 1.12;
}

/** 橢圓參數角上的切線航向（逆時針／順時針） */
export function loopTangentHeading(x: number, z: number, goal: Extract<NavGoal, { kind: 'loop' }>): number {
  const rx = Math.max(8, goal.rx ?? goal.radius);
  const rz = Math.max(8, goal.rz ?? goal.radius);
  const a = Math.atan2((z - goal.cz) / rz, (x - goal.cx) / rx);
  const s = goal.clockwise ? -1 : 1;
  const tx = s * (-rx * Math.sin(a));
  const tz = s * (rz * Math.cos(a));
  return Math.atan2(-tx, -tz);
}

/** 切線＋徑向修正：偏內推外、偏外拉回，減少甩出／切進 */
export function loopRailHeading(me: Hull, goal: Extract<NavGoal, { kind: 'loop' }>): number {
  let h = loopTangentHeading(me.x, me.z, goal);
  const n = loopNormDist(me.x, me.z, goal);
  if (n > 1.05) {
    const inward = navHeadingTo(me.x, me.z, goal.cx, goal.cz);
    h = wrapAng(h + wrapAng(inward - h) * clamp((n - 1.05) / 0.25, 0, 0.55));
  } else if (n < 0.92) {
    const outward = navHeadingTo(goal.cx, goal.cz, me.x, me.z);
    h = wrapAng(h + wrapAng(outward - h) * clamp((0.92 - n) / 0.25, 0, 0.45));
  }
  return h;
}

function ensureApPath(
  me: Hull,
  final: { x: number; z: number },
  rt: BoatApRuntime,
  obstacles: readonly NavCircle[],
  dt: number,
  force = false,
) {
  rt.pathAge += dt;
  const staticObs = filterStaticNavObs(obstacles);
  const hash = staticObsHash(staticObs);
  const goalMoved = Math.hypot(final.x - rt.pathGx, final.z - rt.pathGz) > 6;
  const need =
    force
    || rt.path.length < 2
    || goalMoved
    || (rt.pathAge >= PATH_REFRESH && hash !== rt.pathHash);

  let blockedSeg = false;
  if (!need && rt.pathI < rt.path.length) {
    const wp = rt.path[rt.pathI];
    if (corridorMinClear(me.x, me.z, wp.x, wp.z, staticObs, PATH_INFLATE() * 0.35, 10) < 0.4) {
      blockedSeg = true;
    }
  }

  if (!need && !blockedSeg) return;

  const raw = planStaticPath(
    me, final, boatSeaBounds(), staticObs, PATH_INFLATE(),
  );
  rt.pathHash = hash;
  rt.pathGx = final.x; rt.pathGz = final.z;
  rt.pathAge = 0;
  if (raw.length >= 2) {
    rt.path = raw;
    rt.pathI = Math.min(1, raw.length - 1);
    clearNavVia(rt.via);
  } else {
    clearApPath(rt);
  }
}

function chaseFromPath(me: Hull, final: { x: number; z: number }, rt: BoatApRuntime): { x: number; z: number } {
  while (rt.pathI < rt.path.length) {
    const wp = rt.path[rt.pathI];
    if (Math.hypot(wp.x - me.x, wp.z - me.z) <= PATH_ARRIVE) {
      rt.pathI++;
      continue;
    }
    return wp;
  }
  return final;
}

/** 拖釣時各速度檔對應的目標船速（m/s） */
const TROLL_V: Record<BoatApSpeed, number> = {
  slow: FISH.trollSlowV,
  mid: (FISH.trollMinV + FISH.trollFastV) * 0.5,
  fast: FISH.trollCruiseV,
};

/**
 * 回傳平滑後的油門／轉向。dt＝本幀秒數（卡困／平滑用）。
 * opts.troll＝駕駛自助拖釣中，前進油門鎖在拖釣船速。
 */
export function stepBoatAutopilot(
  me: Hull,
  settings: BoatApSettings,
  rt: BoatApRuntime,
  obstacles: readonly NavCircle[],
  dt = 1 / 60,
  opts?: { troll?: boolean },
): { thr: number; steer: number } {
  if (!settings.on) {
    rt.smThr = 0; rt.smSteer = 0; rt.stillT = 0; rt.escapeT = 0; rt.smHInit = false;
    rt.avoid.side = 0; rt.avoid.t = 0;
    rt.loopEntry = null;
    clearNavVia(rt.via);
    clearApPath(rt);
    return { thr: 0, steer: 0 };
  }
  const dtCl = Math.min(0.1, Math.max(0.001, dt));
  const routeGoal = settings.route === 'loop' ? boatLoopGoal() : boatWanderGoal();
  const cruise = opts?.troll
    ? Math.min(0.95, TROLL_V[settings.speed] / PB.maxSpd)
    : THR[settings.speed];

  const moved = Math.hypot(me.x - rt.lx, me.z - rt.lz);
  if (moved > 0.55) { rt.lx = me.x; rt.lz = me.z; rt.stillT = 0; }
  else if (rt.escapeT <= 0) rt.stillT += dtCl;

  const onRail = settings.route === 'loop' && routeGoal.kind === 'loop' && loopOnRail(me, routeGoal);

  // —— 外圍繞圈貼軌：切線巡航，不跑預測取樣（避免跟軌道互搶打轉）——
  if (onRail && routeGoal.kind === 'loop') {
    rt.loopEntry = null;
    clearApPath(rt);
    clearNavVia(rt.via);
    // 貼軌時大幅提高脫困門檻，避免輕微擦棚就倒車空轉
    if (rt.escapeT > 0) {
      rt.escapeT -= dtCl;
    } else if (rt.stillT > 3.2 && Math.abs(me.v) < 0.45) {
      rt.escapeT = 0.7;
      rt.escapeSteer = Math.random() < 0.5 ? 1 : -1;
      rt.stillT = 0;
    }

    let thrTarget: number;
    let steerTarget: number;
    if (rt.escapeT > 0) {
      thrTarget = -0.55;
      steerTarget = rt.escapeSteer * 0.7;
    } else {
      const want = loopRailHeading(me, routeGoal);
      if (!rt.smHInit) { rt.smH = want; rt.smHInit = true; }
      const dh = wrapAng(want - rt.smH);
      rt.smH = wrapAng(rt.smH + dh * (1 - Math.exp(-5.5 * dtCl)));
      const err = wrapAng(me.h - rt.smH);
      steerTarget = clamp(err * 1.05, -0.85, 0.85);
      // 貼軌維持前進；低速仍給足夠油門與適度舵
      thrTarget = Math.max(cruise * 0.72, cruise * (0.55 + 0.45 * clamp(Math.abs(me.v) / 2.5, 0, 1)));
      if (Math.abs(err) > 1.2) {
        steerTarget *= 0.65;
        thrTarget = Math.max(thrTarget, cruise * 0.65);
      }
    }
    rt.smThr = navSmooth(rt.smThr, thrTarget, dtCl, thrTarget < 0 ? 8 : 4.5);
    rt.smSteer = navSmooth(rt.smSteer, steerTarget, dtCl, 4.2);
    let thr = rt.smThr;
    if (rt.escapeT <= 0 && thrTarget > 0) thr = Math.max(thr, cruise * 0.5);
    if (opts?.troll && thr > 0) thr = Math.min(thr, TROLL_V[settings.speed] / PB.maxSpd);
    return {
      thr: Math.max(-0.85, Math.min(1, thr)),
      steer: Math.max(-1, Math.min(1, rt.smSteer)),
    };
  }

  // —— 進場／隨機巡航：A*＋局部預測 ——
  const agent = { x: me.x, z: me.z, h: me.h, v: me.v };
  let navGoal: NavGoal = routeGoal;

  if (settings.route === 'loop' && routeGoal.kind === 'loop') {
    if (!rt.loopEntry) {
      const entry = navGoalPoint(agent, routeGoal, rt.wander, obstacles);
      rt.loopEntry = { x: entry.x, z: entry.z };
    }
    ensureApPath(me, rt.loopEntry, rt, obstacles, dtCl);
    if (rt.path.length >= 2) {
      const chase = chaseFromPath(me, rt.loopEntry, rt);
      navGoal = { kind: 'point', x: chase.x, z: chase.z, arriveR: PATH_ARRIVE };
    } else {
      navGoal = { kind: 'point', x: rt.loopEntry.x, z: rt.loopEntry.z, arriveR: 8 };
    }
  } else {
    rt.loopEntry = null;
    const final = navGoalPoint(agent, routeGoal, rt.wander, obstacles);
    ensureApPath(me, final, rt, obstacles, dtCl);
    if (rt.path.length >= 2) {
      const chase = chaseFromPath(me, final, rt);
      navGoal = { kind: 'point', x: chase.x, z: chase.z, arriveR: PATH_ARRIVE };
    }
  }

  const out = stepAutoNav({
    agent,
    goal: navGoal,
    obstacles,
    bounds: boatSeaBounds(),
    boundsPad: 3.5,
    look: 16,
    avoidPad: 1.35,
    wander: rt.wander,
    avoid: rt.avoid,
    via: rt.path.length >= 2 ? undefined : rt.via,
    horizon: 4.0,
    predDt: 0.22,
    dt: dtCl,
  });

  const stuckLong = rt.stillT > 1.8 && Math.abs(me.v) < 1.0;
  if ((stuckLong || out.go < -0.2) && rt.escapeT <= 0) {
    rt.escapeT = stuckLong ? 1.2 : 0.85;
    if (out.escapeSteer) rt.escapeSteer = out.escapeSteer;
    else {
      const near = nearestObs(me.x, me.z, obstacles, 0.3);
      if (near) {
        const awayH = Math.atan2(-(me.x - near.c.x), -(me.z - near.c.z));
        rt.escapeSteer = navSteer(me.h, awayH) >= 0 ? 1 : -1;
      } else rt.escapeSteer = Math.random() < 0.5 ? 1 : -1;
    }
    if (settings.route === 'wander') {
      const p = pickNavPoint(boatSeaBounds(), obstacles, 18, 5.2, Math.random, me, { minDist: 48 });
      rt.wander.wx = p.x; rt.wander.wz = p.z;
    }
    // 進場卡住：換一個進場點再規劃
    if (settings.route === 'loop') rt.loopEntry = null;
    clearNavVia(rt.via);
    clearApPath(rt);
    rt.stillT = 0;
  }

  let thrTarget: number;
  let steerTarget: number;

  if (rt.escapeT > 0) {
    rt.escapeT -= dtCl;
    thrTarget = -0.65;
    steerTarget = rt.escapeSteer * 0.85;
  } else {
    thrTarget = cruise * Math.max(0, out.go);
    if (out.go < 0) thrTarget = Math.max(-0.75, out.go);

    if (!rt.smHInit) { rt.smH = out.heading; rt.smHInit = true; }
    const dh = wrapAng(out.heading - rt.smH);
    rt.smH = wrapAng(rt.smH + dh * (1 - Math.exp(-7 * dtCl)));

    const err = wrapAng(me.h - rt.smH);
    steerTarget = clamp(err * 1.15, -1, 1);
    const spdGate = clamp(0.4 + Math.abs(me.v) / 3.2, 0.4, 1);
    steerTarget *= spdGate;
    if (Math.abs(err) > 1.1 && thrTarget > 0) {
      steerTarget *= 0.55;
      if (out.clearFwd >= 0.35) thrTarget = Math.max(thrTarget, cruise * 0.55);
    }
  }

  rt.smThr = navSmooth(rt.smThr, thrTarget, dtCl, thrTarget < 0 ? 8 : 5.5);
  rt.smSteer = navSmooth(rt.smSteer, steerTarget, dtCl, 5);

  let thr = rt.smThr;
  if (rt.escapeT <= 0 && out.go >= 0 && thrTarget > 0 && out.clearFwd >= 0.35 && out.go >= 0.4) {
    thr = Math.max(thr, cruise * 0.42);
  }
  if (opts?.troll && thr > 0) {
    thr = Math.min(thr, TROLL_V[settings.speed] / PB.maxSpd);
  }
  thr = Math.max(-0.85, Math.min(1, thr));
  const steer = Math.max(-1, Math.min(1, rt.smSteer));
  return { thr, steer };
}

function clamp(v: number, a: number, b: number) {
  return v < a ? a : v > b ? b : v;
}

export function boatApManualInterrupt(thr: number, steer: number) {
  return Math.abs(thr) > 0.22 || Math.abs(steer) > 0.28;
}
