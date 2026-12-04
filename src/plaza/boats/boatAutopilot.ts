/**
 * 開船自動駕駛：薄適配層，核心避障／路線在 src/nav/autoNav.ts。
 * 含卡困偵測、倒車脫困、油門／轉向平滑、預計航跡。
 * 控制原則：前進優先，禁止無油門原地滿舵空轉。
 */
import { ISLET } from '../islet';
import { TOILET_MARK } from '../toiletMark';
import { PROM_SOLID } from '../promenade';
import {
  PB, stepPlazaBoat, type Hull,
} from './boatLogic';
import { FISH } from './fishLogic';
import {
  stepAutoNav, navSteer, navSmooth, pickNavPoint, nearestObs, wrapAng, newNavAvoidSt, newNavViaSt, clearNavVia, navFwd,
  navGoalPoint, corridorMinClear, loopNormDist,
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
  // 碼頭木板：沿中線一串小圓，不要蓋到兩側泊位水面
  for (let x = PB.pierX1 + 1; x <= PB.pierX0 - 0.5; x += 2.8) {
    out.push({ x, z: 0, r: PB.pierHalfW + 0.85 });
  }
  // 海堤／觀景台實體（PROM_SOLID），pad 適中、不往泊位縫滲
  for (const r of PROM_SOLID) {
    out.push(...rectCircles(r.x0, r.x1, r.z0, r.z1, 4.5, 1.6));
  }
  // 岸線消波：只貼 shoreX，避開碼頭泊位 z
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
  // 靜止空船用較小圓，留給碼頭出航縫；行駛中才當動態 VO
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
  // radius 保留給舊邏輯／測試；真正軌道用 rx/rz（逆時針）
  return {
    kind: 'loop', cx, cz,
    radius: Math.min(rx, rz),
    rx, rz,
    clockwise: false,
  };
}

export function boatWanderGoal(): NavGoal {
  // minDist：下一航點至少約半個海域寬，避免原地附近連換短點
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
  const goalMoved = Math.hypot(final.x - rt.pathGx, final.z - rt.pathGz) > 4;
  const need =
    force
    || rt.path.length < 2
    || goalMoved
    || (rt.pathAge >= PATH_REFRESH && hash !== rt.pathHash);

  // 目前路段被靜態堵住 → 重規劃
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
    rt.pathI = Math.min(1, raw.length - 1); // 0 是自己，從下一點開始追
    clearNavVia(rt.via);
  } else {
    clearApPath(rt); // 失敗 → 交給 via／直追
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

/** 拖釣時各速度檔對應的目標船速（m/s），落在 trollMin～trollMax */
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
    clearNavVia(rt.via);
    clearApPath(rt);
    return { thr: 0, steer: 0 };
  }
  const dtCl = Math.min(0.1, Math.max(0.001, dt));
  const routeGoal = settings.route === 'loop' ? boatLoopGoal() : boatWanderGoal();

  // 卡困：要真的幾乎沒動才算（轉圈不重置，但門檻拉高）
  const moved = Math.hypot(me.x - rt.lx, me.z - rt.lz);
  if (moved > 0.7) { rt.lx = me.x; rt.lz = me.z; rt.stillT = 0; }
  else if (rt.escapeT <= 0) rt.stillT += dtCl;

  const agent = { x: me.x, z: me.z, h: me.h, v: me.v };
  const final = navGoalPoint(agent, routeGoal, rt.wander, obstacles);

  // 全域 A*：圈上只追切線；其餘追折線航點，失敗則 via 備援
  let navGoal: NavGoal = routeGoal;
  if (loopOnRail(me, routeGoal)) {
    clearApPath(rt);
  } else {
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
    via: rt.path.length >= 2 ? undefined : rt.via, // 有 A* 就不跑單點 via
    horizon: 4.0,
    predDt: 0.22,
    dt: dtCl,
  });

  // 強制脫困：只在真卡住（久未位移）或導航已判定倒車
  const stuckLong = rt.stillT > 1.6 && Math.abs(me.v) < 1.1;
  if ((stuckLong || out.go < -0.2) && rt.escapeT <= 0) {
    rt.escapeT = stuckLong ? 1.4 : 0.9;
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
    // 前進優先：go 已保證下限；再乘速度檔（拖釣時改鎖拖釣船速）
    const cruise = opts?.troll
      ? Math.min(0.95, TROLL_V[settings.speed] / PB.maxSpd)
      : THR[settings.speed];
    thrTarget = cruise * Math.max(0, out.go);
    if (out.go < 0) thrTarget = Math.max(-0.75, out.go);

    if (!rt.smHInit) { rt.smH = out.heading; rt.smHInit = true; }
    const dh = wrapAng(out.heading - rt.smH);
    rt.smH = wrapAng(rt.smH + dh * (1 - Math.exp(-7 * dtCl)));

    // 物理：前進時 h -= steer*…；右舵（+steer／KeyD）讓 h 變小。
    // 因此舵角要跟「目前航向 − 目標航向」同號，不能用目標−目前。
    const err = wrapAng(me.h - rt.smH);
    steerTarget = clamp(err * 1.15, -1, 1);
    // 低速限制舵角，避免「沒速卻在原地轉」
    const spdGate = clamp(0.35 + Math.abs(me.v) / 3.2, 0.35, 1);
    steerTarget *= spdGate;
    if (Math.abs(err) > 1.1 && thrTarget > 0) {
      steerTarget *= 0.55;
      // 正前淨空差時不要硬抬油門往障礙推
      if (out.clearFwd >= 0.35) thrTarget = Math.max(thrTarget, cruise * 0.55);
    }
  }

  rt.smThr = navSmooth(rt.smThr, thrTarget, dtCl, thrTarget < 0 ? 8 : 5.5);
  rt.smSteer = navSmooth(rt.smSteer, steerTarget, dtCl, 5);

  let thr = rt.smThr;
  // 低淨空／導航已壓油門時取消強制 floor，避免硬推入棚
  if (rt.escapeT <= 0 && out.go >= 0 && thrTarget > 0 && out.clearFwd >= 0.35 && out.go >= 0.4) {
    const floor = (opts?.troll ? Math.min(0.95, TROLL_V[settings.speed] / PB.maxSpd) : THR[settings.speed]) * 0.42;
    thr = Math.max(thr, floor);
  }
  // 拖釣：前進油門硬上限，避免平滑／脫困後超速沒魚咬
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

/** 雷達預計航跡：往前模擬幾秒（粗步長，約略即可） */
export const AP_PATH = { horizon: 5, dt: 0.14, sampleEvery: 0.28 } as const;

function cloneApRt(rt: BoatApRuntime): BoatApRuntime {
  return {
    wander: { wx: rt.wander.wx, wz: rt.wander.wz },
    avoid: { side: rt.avoid.side, t: rt.avoid.t },
    via: { x: rt.via.x, z: rt.via.z, until: rt.via.until },
    path: rt.path.map(p => ({ ...p })),
    pathI: rt.pathI, pathGx: rt.pathGx, pathGz: rt.pathGz, pathHash: rt.pathHash, pathAge: rt.pathAge,
    lx: rt.lx, lz: rt.lz, stillT: rt.stillT, escapeT: rt.escapeT, escapeSteer: rt.escapeSteer,
    smThr: rt.smThr, smSteer: rt.smSteer, smH: rt.smH, smHInit: rt.smHInit,
  };
}

/**
 * 以目前自勘狀態往前推 horizon 秒，回世界座標點列（含起點）。
 * 不改動傳入的 rt；略過實體推擠，僅近似。
 */
export function predictBoatApPath(
  me: Hull,
  settings: BoatApSettings,
  rt: BoatApRuntime,
  obstacles: readonly NavCircle[],
  opts?: { horizon?: number; dt?: number; sampleEvery?: number },
): { x: number; z: number }[] {
  if (!settings.on) return [];
  const horizon = opts?.horizon ?? AP_PATH.horizon;
  const dt = opts?.dt ?? AP_PATH.dt;
  const sampleEvery = opts?.sampleEvery ?? AP_PATH.sampleEvery;
  const hull: Hull = { x: me.x, z: me.z, h: me.h, v: me.v };
  const sim = cloneApRt(rt);
  const path: { x: number; z: number }[] = [{ x: hull.x, z: hull.z }];
  let t = 0, sinceSamp = 0;
  while (t < horizon - 1e-9) {
    const { thr, steer } = stepBoatAutopilot(hull, settings, sim, obstacles, dt);
    stepPlazaBoat(hull, thr, steer, dt);
    t += dt; sinceSamp += dt;
    if (sinceSamp >= sampleEvery - 1e-9) {
      path.push({ x: hull.x, z: hull.z });
      sinceSamp = 0;
    }
  }
  if (sinceSamp > 1e-3) path.push({ x: hull.x, z: hull.z });
  return path;
}
