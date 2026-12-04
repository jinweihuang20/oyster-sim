/**
 * 開船自動駕駛：薄適配層，核心避障／路線在 src/nav/autoNav.ts。
 * 含卡困偵測、倒車脫困、油門／轉向平滑、預計航跡。
 */
import { ISLET } from '../islet';
import { TOILET_MARK } from '../toiletMark';
import { PROM, PLAT } from '../promenade';
import {
  PB, pierNearest, stepPlazaBoat, type Hull,
} from './boatLogic';
import {
  stepAutoNav, navSteer, navSmooth, pickNavPoint, nearestObs, wrapAng,
  type NavCircle, type NavGoal, type NavWanderSt,
} from '../../nav/autoNav';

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
const THR: Record<BoatApSpeed, number> = { slow: 0.36, mid: 0.58, fast: 0.82 };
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
  out.push(...rectCircles(PB.pierX1 - 1, PB.pierX0 + 1, -PB.pierHalfW - 2, PB.pierHalfW + 2, 3.2, 2.2));
  const pier = pierNearest(-32, 0);
  out.push({ x: pier.x, z: pier.z, r: 6 });
  out.push(...rectCircles(PROM.tetraX - 1.5, PB.shoreX + 0.5, PROM.z0 - 1, PROM.zEnd + 1, 5, 3));
  out.push(...rectCircles(PROM.tetraX - 1.5, PB.shoreX + 0.5, -(PROM.zEnd + 1), -(PROM.z0 - 1), 5, 3));
  out.push(...rectCircles(PLAT.x0 - 1.5, PROM.seaX + 0.5, PLAT.z0 - 1, PLAT.z1 + 1, 3.5, 2.5));
  out.push(...rectCircles(PLAT.x0 - 1.5, PROM.seaX + 0.5, -(PLAT.z1 + 1), -(PLAT.z0 - 1), 3.5, 2.5));
  for (const z of [-8, 0, 8]) out.push({ x: PB.shoreX - 1.2, z, r: 3.8 });
  out.push({ x: ISLET.cx, z: ISLET.cz, r: ISLET.r + 3.6 });
  out.push(...rectCircles(ISLET.jetX0 - 1, ISLET.jetX1 + 1.5, ISLET.jetZ0 - 1.2, ISLET.jetZ1 + 1.2, 2.2, 2));
  const toiletR = Math.hypot(TOILET_MARK.cw, TOILET_MARK.cd) + 1.8;
  out.push({ x: TOILET_MARK.x, z: TOILET_MARK.z, r: toiletR });
  return out;
}

export function boatPeerNavObs(
  meId: number,
  boats: readonly { id: number; x: number; z: number }[],
  pad = 2.8,
): NavCircle[] {
  const r = PB.hullR * 2 + pad;
  const out: NavCircle[] = [];
  for (const b of boats) {
    if (b.id === meId) continue;
    out.push({ x: b.x, z: b.z, r });
  }
  return out;
}

/** 蚵棚：比物理碰撞再大一圈，提早繞開 */
export function boatRackNavObs(racks: readonly { x: number; z: number }[]): NavCircle[] {
  return racks.map(r => ({ x: r.x, z: r.z, r: 4.6 }));
}

export function boatSeaBounds() {
  return { ...PB.sea };
}

export function boatLoopGoal(): NavGoal {
  const S = PB.sea;
  const cx = (S.x0 + S.x1) * 0.5;
  const cz = (S.z0 + S.z1) * 0.5;
  const radius = Math.min((S.x1 - S.x0) * 0.5, (S.z1 - S.z0) * 0.5) - 22;
  return { kind: 'loop', cx, cz, radius: Math.max(26, radius), clockwise: false };
}

export function boatWanderGoal(): NavGoal {
  return { kind: 'wander', bounds: boatSeaBounds(), margin: 16, arriveR: 6 };
}

export type BoatApRuntime = {
  wander: NavWanderSt;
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
    lx: x, lz: z, stillT: 0, escapeT: 0, escapeSteer: 0,
    smThr: 0, smSteer: 0, smH: 0, smHInit: false,
  };
}

/**
 * 回傳平滑後的油門／轉向。dt＝本幀秒數（卡困／平滑用）。
 */
export function stepBoatAutopilot(
  me: Hull,
  settings: BoatApSettings,
  rt: BoatApRuntime,
  obstacles: readonly NavCircle[],
  dt = 1 / 60,
): { thr: number; steer: number } {
  if (!settings.on) {
    rt.smThr = 0; rt.smSteer = 0; rt.stillT = 0; rt.escapeT = 0; rt.smHInit = false;
    return { thr: 0, steer: 0 };
  }
  const dtCl = Math.min(0.1, Math.max(0.001, dt));
  const goal = settings.route === 'loop' ? boatLoopGoal() : boatWanderGoal();

  // 卡困：幾乎沒位移就累積時間
  const moved = Math.hypot(me.x - rt.lx, me.z - rt.lz);
  if (moved > 0.45) { rt.lx = me.x; rt.lz = me.z; rt.stillT = 0; }
  else rt.stillT += dtCl;

  const out = stepAutoNav({
    agent: { x: me.x, z: me.z, h: me.h },
    goal,
    obstacles,
    bounds: boatSeaBounds(),
    boundsPad: 4,
    look: 18,
    probeAng: 0.5,
    avoidPad: 1.8,
    wander: rt.wander,
  });

  // 卡住或正前幾乎沒路 → 強制倒車脫困一段時間
  const stuck = rt.stillT > 0.9 || (out.clearFwd < 0.18 && Math.abs(me.v) < 0.8);
  if (stuck && rt.escapeT <= 0) {
    rt.escapeT = 1.8 + Math.min(1.2, rt.stillT * 0.4);
    if (out.escapeSteer) rt.escapeSteer = out.escapeSteer;
    else {
      const near = nearestObs(me.x, me.z, obstacles, 0.5);
      if (near) {
        // 航向＝背離最近障礙
        const awayH = Math.atan2(-(me.x - near.c.x), -(me.z - near.c.z));
        rt.escapeSteer = navSteer(me.h, awayH) >= 0 ? 1 : -1;
      } else rt.escapeSteer = Math.random() < 0.5 ? 1 : -1;
    }
    // wander：換個目標，別一直撞同一棚
    if (settings.route === 'wander') {
      const p = pickNavPoint(boatSeaBounds(), obstacles, 18, 5);
      rt.wander.wx = p.x; rt.wander.wz = p.z;
    }
    rt.stillT = 0;
  }

  let thrTarget: number;
  let steerTarget: number;
  let heading = out.heading;

  if (rt.escapeT > 0) {
    rt.escapeT -= dtCl;
    thrTarget = -0.7;
    steerTarget = rt.escapeSteer;
    // 倒車時船頭控制相反手感已在 stepPlazaBoat；這裡給固定側轉即可
  } else {
    thrTarget = THR[settings.speed] * out.go;
    if (!rt.smHInit) { rt.smH = heading; rt.smHInit = true; }
    // 航向平滑，避免左右狂甩
    let dh = wrapAng(heading - rt.smH);
    rt.smH = wrapAng(rt.smH + dh * (1 - Math.exp(-5.5 * dtCl)));
    heading = rt.smH;
    steerTarget = navSteer(me.h, heading, out.go < 0 ? 1.2 : 1.55);
    // 倒車時轉向再柔一點
    if (thrTarget < 0) steerTarget *= 0.85;
  }

  rt.smThr = navSmooth(rt.smThr, thrTarget, dtCl, thrTarget < 0 || rt.escapeT > 0 ? 7 : 4.2);
  rt.smSteer = navSmooth(rt.smSteer, steerTarget, dtCl, 6.5);

  // 夾一下，避免平滑過衝
  const thr = Math.max(-0.9, Math.min(1, rt.smThr));
  const steer = Math.max(-1, Math.min(1, rt.smSteer));
  return { thr, steer };
}

export function boatApManualInterrupt(thr: number, steer: number) {
  return Math.abs(thr) > 0.22 || Math.abs(steer) > 0.28;
}

/** 雷達預計航跡：往前模擬幾秒（粗步長，約略即可） */
export const AP_PATH = { horizon: 5, dt: 0.14, sampleEvery: 0.28 } as const;

function cloneApRt(rt: BoatApRuntime): BoatApRuntime {
  return {
    wander: { wx: rt.wander.wx, wz: rt.wander.wz },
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
