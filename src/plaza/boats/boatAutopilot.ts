/**
 * 開船自動駕駛：薄適配層，核心避障／路線在 src/nav/autoNav.ts。
 * 含卡困偵測、倒車脫困、油門／轉向平滑、A* 靜態折線。
 * 外圍繞圈：橢圓離散成 N 航點，逐點 A* 導航（避開棚／岸等靜態物）。
 * 控制原則：前進優先，禁止無油門原地滿舵空轉。
 */
import { ISLET } from '../islet';
import { TOILET_MARK } from '../toiletMark';
import { PROM_SOLID } from '../promenade';
import {
  isBig, hullPts, PB, type Hull,
} from './boatLogic';
import { FISH } from './fishLogic';
import {
  stepAutoNav, navSteer, navSmooth, pickNavPoint, nearestObs, wrapAng, newNavAvoidSt, newNavViaSt, clearNavVia, navFwd,
  corridorMinClear, loopNormDist, navHeadingTo, blockedAt, segClearToCircle,
  type NavCircle, type NavGoal, type NavWanderSt, type NavAvoidSt, type NavViaSt,
} from '../../nav/autoNav';
import {
  planStaticPath, filterStaticNavObs, filterDynamicNavObs, staticObsHash,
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
export const BOAT_AP_ROUTE_SHORT: Record<BoatApRoute, string> = { wander: '巡航', loop: '繞圈' };
/** 收合狀態的自駕膠囊字樣：關＝「自駕：關」、開＝「自駕：巡航・慢」 */
export function boatApChipLabel(s: BoatApSettings): string {
  if (!s.on) return '自駕：關';
  return `自駕：${BOAT_AP_ROUTE_SHORT[s.route]}・${BOAT_AP_SPEED_LABEL[s.speed]}`;
}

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
    // 大船：沿船軸每個船身圓各一個障礙圓
    if (isBig(b.id)) {
      const r = PB.hullR * 2 + (Math.abs(v) > 0.35 ? pad + 0.35 : Math.min(pad, 0.9));
      const [fx, fz] = navFwd(h);
      for (const [x, z] of hullPts({ x: b.x, z: b.z, h, id: b.id })) out.push(Math.abs(v) > 0.35 ? { x, z, r, vx: fx * v, vz: fz * v } : { x, z, r });
      continue;
    }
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

/**
 * 蚵棚導航圓：略大於物理半長（RACK_HALF.len≈2.6）。
 * 玩家密放 placeApart≈9.5；若 r 再肥＋網格膨脹，通道會整片封死，碼頭前只能空轉。
 */
export const RACK_NAV_R = 2.9;
export function boatRackNavObs(racks: readonly { x: number; z: number }[]): NavCircle[] {
  return racks.map(r => ({ x: r.x, z: r.z, r: RACK_NAV_R }));
}

export function boatSeaBounds() {
  return { ...PB.sea };
}

export function boatLoopGoal(): NavGoal {
  const S = PB.sea;
  // 貼海域外緣的橢圓跑道（東側多留碼頭／岸，避免進場點卡在碼頭喉嚨；西側避開沙洲）
  const mW = 18, mE = 30, mN = 14, mS = 14;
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
  // arrive 略放寬，減少剛到點又急轉下一點的暈船感；minDist 拉開航段
  return { kind: 'wander', bounds: boatSeaBounds(), margin: 18, arriveR: 10, minDist: 55 };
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
  /** 外圈離散航點（避開障礙後的世界座標） */
  loopRing: { x: number; z: number }[];
  loopRingHash: number;
  /** 目前要追的外圈航點索引；<0＝尚未鎖定 */
  loopWpI: number;
  /** 剛卡住／規劃失敗的航點，進場重選時略過 */
  loopFailI: number;
  lx: number;
  lz: number;
  stillT: number;
  escapeT: number;
  escapeSteer: number;
  smThr: number;
  smSteer: number;
  smH: number;
  smHInit: boolean;
  /** 繞圈偵測：累積 |Δ航向|；錨點外移太遠就重算 */
  spinAcc: number;
  spinX: number;
  spinZ: number;
  prevH: number;
  /** 繞最近靜態障：同向累積方位角 */
  orbAcc: number;
  orbDir: number;
  orbAng: number;
  orbIdX: number;
  orbIdZ: number;
  /** 無 A* 卻走廊一直被擋的秒數 */
  blockedGoalT: number;
};

export function newBoatApRuntime(x = 0, z = 0): BoatApRuntime {
  return {
    wander: { wx: x, wz: z },
    avoid: newNavAvoidSt(),
    via: newNavViaSt(),
    path: [], pathI: 0, pathGx: x, pathGz: z, pathHash: 0, pathAge: 99,
    loopRing: [], loopRingHash: 0, loopWpI: -1, loopFailI: -1,
    lx: x, lz: z, stillT: 0, escapeT: 0, escapeSteer: 0,
    smThr: 0, smSteer: 0, smH: 0, smHInit: false,
    spinAcc: 0, spinX: x, spinZ: z, prevH: 0,
    orbAcc: 0, orbDir: 0, orbAng: 0, orbIdX: 0, orbIdZ: 0,
    blockedGoalT: 0,
  };
}

const PATH_ARRIVE = 7;
const PATH_REFRESH = 2.5;
/** 略收膨脹＋較細格：密棚 placeApart 9.5 仍留得過 A* 縫 */
const PATH_INFLATE = () => PB.hullR + 0.85;
const PATH_CELL = 3;
/** 外圈切成幾點；愈密愈貼橢圓，A* 段愈短 */
export const LOOP_WP_N = 28;
const LOOP_WP_ARRIVE = 11;

function clearApPath(rt: BoatApRuntime) {
  rt.path = []; rt.pathI = 0; rt.pathAge = 99;
}

function clearLoopRoute(rt: BoatApRuntime) {
  rt.loopRing = [];
  rt.loopRingHash = 0;
  rt.loopWpI = -1;
  rt.loopFailI = -1;
}

function resetOrbitWatch(rt: BoatApRuntime, x: number, z: number, h: number) {
  rt.spinAcc = 0; rt.spinX = x; rt.spinZ = z; rt.prevH = h;
  rt.orbAcc = 0; rt.orbDir = 0; rt.blockedGoalT = 0;
}

/**
 * 偵測「有速度但在小範圍內一直轉」或「貼同一障礙同向繞」。
 * 回 true＝應強制換目標／清鎖側，打斷空轉圓。
 */
export function updateOrbitWatch(
  rt: BoatApRuntime,
  me: { x: number; z: number; h: number; v?: number },
  staticObs: readonly NavCircle[],
  dt: number,
  chasing: { x: number; z: number } | null,
  hasAst: boolean,
): boolean {
  const dh = Math.abs(wrapAng(me.h - rt.prevH));
  rt.prevH = me.h;
  const awaySpin = Math.hypot(me.x - rt.spinX, me.z - rt.spinZ);
  if (awaySpin > 20) {
    rt.spinAcc = 0;
    rt.spinX = me.x; rt.spinZ = me.z;
  } else if (Math.abs(me.v ?? 0) > 0.6) {
    rt.spinAcc += dh;
  }

  const near = nearestObs(me.x, me.z, staticObs, 0);
  if (near && near.d < 11) {
    const a = Math.atan2(me.z - near.c.z, me.x - near.c.x);
    const same = Math.hypot(near.c.x - rt.orbIdX, near.c.z - rt.orbIdZ) < 2.5;
    if (!same) {
      rt.orbIdX = near.c.x; rt.orbIdZ = near.c.z;
      rt.orbAng = a; rt.orbAcc = 0; rt.orbDir = 0;
    } else {
      const da = wrapAng(a - rt.orbAng);
      rt.orbAng = a;
      const s = Math.sign(da) || rt.orbDir;
      if (rt.orbDir === 0 || s === rt.orbDir) {
        rt.orbDir = s;
        rt.orbAcc += Math.abs(da);
      } else {
        rt.orbDir = s;
        rt.orbAcc = Math.abs(da);
      }
    }
  } else {
    rt.orbAcc = 0; rt.orbDir = 0;
  }

  if (!hasAst && chasing) {
    const corr = corridorMinClear(me.x, me.z, chasing.x, chasing.z, staticObs, 1.2, 12);
    if (corr < 1.0) rt.blockedGoalT += dt;
    else rt.blockedGoalT = Math.max(0, rt.blockedGoalT - dt * 1.5);
  } else {
    rt.blockedGoalT = 0;
  }

  // 有 A* 折線時：正常沿棚邊走也會累方位角，不要誤判成空轉
  if (hasAst) {
    rt.orbAcc = 0;
    rt.orbDir = 0;
    return rt.spinAcc > 5.8 && awaySpin < 10;
  }
  const spinning = rt.spinAcc > 4.0 && awaySpin < 16;
  const wallOrbit = rt.orbAcc > 2.4;
  const goalBlocked = rt.blockedGoalT > 2.4;
  return spinning || wallOrbit || goalBlocked;
}

/** 打斷繞圈：清鎖側／路徑，換一個較遠且略放寬前方錐的目標 */
function breakOrbitSpin(
  rt: BoatApRuntime,
  me: Hull,
  settings: BoatApSettings,
  routeGoal: NavGoal,
  obstacles: readonly NavCircle[],
  trolling: boolean,
) {
  rt.avoid.side = 0; rt.avoid.t = 0;
  clearNavVia(rt.via);
  clearApPath(rt);
  resetOrbitWatch(rt, me.x, me.z, me.h);

  const near = nearestObs(me.x, me.z, filterStaticNavObs(obstacles), 0);
  // 略朝「離開最近障」偏一點，但仍偏船頭，避免拖釣大迴轉
  let preferH = me.h;
  if (near && near.d < 14) {
    const away = navHeadingTo(near.c.x, near.c.z, me.x, me.z);
    preferH = wrapAng(me.h + wrapAng(away - me.h) * 0.55);
  }

  if (settings.route === 'wander') {
    const p = pickNavPoint(boatSeaBounds(), obstacles, 18, 5.2, Math.random, me, {
      minDist: trolling ? 70 : 65,
      preferH,
      preferGain: trolling ? 7 : 5,
      maxTurn: trolling ? 1.65 : Math.PI * 0.85, // 比平時寬，才能脫離前方死牆
    });
    rt.wander.wx = p.x; rt.wander.wz = p.z;
  } else if (settings.route === 'loop' && routeGoal.kind === 'loop' && rt.loopRing.length > 0) {
    rt.loopFailI = rt.loopWpI;
    // 跳過數點＋重選，避免又鎖回同一死角
    let n = rt.loopWpI >= 0 ? rt.loopWpI : 0;
    for (let k = 0; k < 5; k++) n = nextLoopWpIndex(n, rt.loopRing.length, !!routeGoal.clockwise);
    const alt = firstReachableLoopWp(me, rt.loopRing, n, !!routeGoal.clockwise, obstacles, 10);
    rt.loopWpI = alt >= 0 ? alt : -1;
  }
}

/** 從 startI 起順繞試幾個航點，回第一個 A* 解得出來的索引；都失敗回 -1 */
function firstReachableLoopWp(
  me: Hull,
  ring: readonly { x: number; z: number }[],
  startI: number,
  clockwise: boolean,
  obstacles: readonly NavCircle[],
  tries = 8,
): number {
  if (ring.length === 0 || startI < 0) return -1;
  const staticObs = filterStaticNavObs(obstacles);
  const bounds = boatSeaBounds();
  const pad = PATH_INFLATE();
  let i = startI;
  for (let k = 0; k < Math.min(tries, ring.length); k++) {
    const tgt = ring[i];
    const path = planStaticPath(me, tgt, bounds, staticObs, pad, PATH_CELL);
    if (path.length >= 2) return i;
    i = nextLoopWpIndex(i, ring.length, clockwise);
  }
  return -1;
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

/** 切線＋徑向修正（測試／輔助；主迴圈改走航點 A*） */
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

function loopAxesOf(goal: Extract<NavGoal, { kind: 'loop' }>) {
  return {
    rx: Math.max(8, goal.rx ?? goal.radius),
    rz: Math.max(8, goal.rz ?? goal.radius),
  };
}

/** 幾何點若撞靜態圓，先徑向再切向推到淨空處（給 A* 當可達終點） */
function nudgeLoopPoint(
  x: number, z: number,
  cx: number, cz: number,
  obs: readonly NavCircle[],
  pad: number,
): { x: number; z: number } {
  if (!blockedAt(x, z, obs, pad)) return { x, z };
  const dx = x - cx, dz = z - cz;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len, uz = dz / len;
  const tx = -uz, tz = ux;
  for (let s = 1.04; s <= 1.45; s += 0.04) {
    const qx = cx + ux * len * s, qz = cz + uz * len * s;
    if (!blockedAt(qx, qz, obs, pad)) return { x: qx, z: qz };
  }
  for (let s = 0.96; s >= 0.62; s -= 0.04) {
    const qx = cx + ux * len * s, qz = cz + uz * len * s;
    if (!blockedAt(qx, qz, obs, pad)) return { x: qx, z: qz };
  }
  for (const side of [-1, 1] as const) {
    for (let t = 3; t <= 22; t += 2.5) {
      const qx = x + tx * side * t, qz = z + tz * side * t;
      if (!blockedAt(qx, qz, obs, pad)) return { x: qx, z: qz };
      // 切向＋略徑向
      const qx2 = qx + ux * 4, qz2 = qz + uz * 4;
      if (!blockedAt(qx2, qz2, obs, pad)) return { x: qx2, z: qz2 };
    }
  }
  return { x, z };
}

/**
 * 把外圈橢圓切成 N 點；落在障礙上的點徑向推開。
 * 角度 0＝+x，逆時針遞增（與 loop 預設一致）。
 */
export function buildLoopRing(
  goal: Extract<NavGoal, { kind: 'loop' }>,
  staticObs: readonly NavCircle[],
  n = LOOP_WP_N,
  pad = PATH_INFLATE(),
): { x: number; z: number }[] {
  const { rx, rz } = loopAxesOf(goal);
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = goal.cx + Math.cos(a) * rx;
    const z = goal.cz + Math.sin(a) * rz;
    out.push(nudgeLoopPoint(x, z, goal.cx, goal.cz, staticObs, pad));
  }
  return out;
}

/** 選「順繞方向往前」最近的外圈航點（已在軌上時用） */
export function pickLoopWpIndex(
  me: { x: number; z: number },
  goal: Extract<NavGoal, { kind: 'loop' }>,
  ring: readonly { x: number; z: number }[],
): number {
  if (ring.length === 0) return -1;
  const { rx, rz } = loopAxesOf(goal);
  const ang = Math.atan2((me.z - goal.cz) / rz, (me.x - goal.cx) / rx);
  const dir = goal.clockwise ? -1 : 1;
  let best = 0;
  let bestAhead = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const a = Math.atan2((p.z - goal.cz) / rz, (p.x - goal.cx) / rx);
    let da = wrapAng(a - ang) * dir;
    if (da < 0.2) da += Math.PI * 2;
    if (da < bestAhead) { bestAhead = da; best = i; }
  }
  return best;
}

/**
 * 離軌／碼頭進場：在航點環上挑「走廊淨空好、偏外海」的點，不要鎖最近角點（常卡在碼頭喉嚨）。
 * excludeI＝剛失敗過的點，略扣分。
 * preferH＝船頭朝向；拖釣時加大前方權重，讓進場點大致在船頭前（餌在船尾）。
 */
export function pickLoopEntryWpIndex(
  me: { x: number; z: number; h?: number },
  goal: Extract<NavGoal, { kind: 'loop' }>,
  ring: readonly { x: number; z: number }[],
  obs: readonly NavCircle[],
  excludeI = -1,
  opts?: { preferH?: number; troll?: boolean },
): number {
  if (ring.length === 0) return -1;
  const { rx, rz } = loopAxesOf(goal);
  const ang = Math.atan2((me.z - goal.cz) / rz, (me.x - goal.cx) / rx);
  const dir = goal.clockwise ? -1 : 1;
  const preferH = opts?.preferH ?? me.h;
  const troll = !!opts?.troll;
  let best = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    if (blockedAt(p.x, p.z, obs, 2.2)) continue;
    const near = nearestObs(p.x, p.z, obs, 0);
    const clearAt = near ? near.d : 40;
    const corr = corridorMinClear(me.x, me.z, p.x, p.z, obs, 1.0, 14);
    // 偏西（外海）加分；碼頭在 x≈-24～-40
    const west = clamp((-p.x - 45) / 50, 0, 1.8);
    const dist = Math.hypot(p.x - me.x, p.z - me.z);
    const distPen = dist > 100 ? (dist - 100) * 0.06 : dist < 18 ? (18 - dist) * 0.15 : 0;
    const a = Math.atan2((p.z - goal.cz) / rz, (p.x - goal.cx) / rx);
    let da = wrapAng(a - ang) * dir;
    if (da < 0) da += Math.PI * 2;
    const ahead = da < Math.PI ? 1.2 - da * 0.25 : -0.8;
    let score = clearAt * 1.15 + corr * 2.1 + west * 4.5 + ahead - distPen;
    if (preferH != null && Number.isFinite(preferH)) {
      const toH = navHeadingTo(me.x, me.z, p.x, p.z);
      const turn = Math.abs(wrapAng(toH - preferH));
      const gain = troll ? 11 : 4;
      score += (1.2 - turn) * gain;
      if (troll && turn > 1.25) score -= 14;
      else if (turn > 2.0) score -= 6;
    }
    if (i === excludeI) score -= 8;
    if (score > bestScore) { bestScore = score; best = i; }
  }
  return bestScore > -Infinity ? best : pickLoopWpIndex(me, goal, ring);
}

function nextLoopWpIndex(i: number, n: number, clockwise: boolean) {
  if (n <= 0) return -1;
  return clockwise ? (i - 1 + n) % n : (i + 1) % n;
}

function ensureLoopRing(
  rt: BoatApRuntime,
  goal: Extract<NavGoal, { kind: 'loop' }>,
  staticObs: readonly NavCircle[],
) {
  const hash = staticObsHash(staticObs);
  if (rt.loopRing.length === LOOP_WP_N && rt.loopRingHash === hash) return;
  rt.loopRing = buildLoopRing(goal, staticObs);
  rt.loopRingHash = hash;
  rt.loopWpI = -1;
  clearApPath(rt);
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
    me, final, boatSeaBounds(), staticObs, PATH_INFLATE(), PATH_CELL,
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

/** 沿 A* 折線取目前航點；略超前一格當胡蘿蔔，減少貼格抖舵 */
function chaseFromPath(me: Hull, final: { x: number; z: number }, rt: BoatApRuntime): { x: number; z: number } {
  while (rt.pathI < rt.path.length) {
    const wp = rt.path[rt.pathI];
    if (Math.hypot(wp.x - me.x, wp.z - me.z) <= PATH_ARRIVE) {
      rt.pathI++;
      continue;
    }
    // 下一格若幾乎同向且更遠，追更遠的（胡蘿蔔）
    if (rt.pathI + 1 < rt.path.length) {
      const n = rt.path[rt.pathI + 1];
      const d0 = Math.hypot(wp.x - me.x, wp.z - me.z);
      const d1 = Math.hypot(n.x - me.x, n.z - me.z);
      if (d0 < 12 && d1 > d0 + 2) return n;
    }
    return wp;
  }
  return final;
}

/**
 * 跟 A* 時的局部障礙：動態 peer 全留；靜態只留「擋在目前追點線段」或貼很近的，
 * 否則遠方棚會把預測取樣從航線拉開。
 */
function localObsWhileFollowingPath(
  me: Hull,
  chase: { x: number; z: number },
  obstacles: readonly NavCircle[],
): NavCircle[] {
  const out: NavCircle[] = [];
  for (const c of obstacles) {
    const vx = c.vx ?? 0, vz = c.vz ?? 0;
    if (vx * vx + vz * vz >= 0.2) {
      out.push(c);
      continue;
    }
    const near = Math.hypot(c.x - me.x, c.z - me.z) - c.r;
    if (near < 5.5) {
      out.push(c);
      continue;
    }
    if (segClearToCircle(me.x, me.z, chase.x, chase.z, c) < 1.2) out.push(c);
  }
  return out;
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
    clearLoopRoute(rt);
    clearNavVia(rt.via);
    clearApPath(rt);
    resetOrbitWatch(rt, me.x, me.z, me.h);
    return { thr: 0, steer: 0 };
  }
  const dtCl = Math.min(0.1, Math.max(0.001, dt));
  const routeGoal = settings.route === 'loop' ? boatLoopGoal() : boatWanderGoal();
  const trolling = !!opts?.troll;
  const cruise = trolling
    ? Math.min(0.95, TROLL_V[settings.speed] / PB.maxSpd)
    : THR[settings.speed];

  const moved = Math.hypot(me.x - rt.lx, me.z - rt.lz);
  if (moved > 0.55) { rt.lx = me.x; rt.lz = me.z; rt.stillT = 0; }
  else if (rt.escapeT <= 0) rt.stillT += dtCl;

  // —— A*＋局部預測（外圈＝航點環逐段；隨機＝wander 終點）——
  const agent = { x: me.x, z: me.z, h: me.h, v: me.v };
  let navGoal: NavGoal = routeGoal;
  const staticObs = filterStaticNavObs(obstacles);
  /** 空曠直攻終點：局部不要被遠方靜態帶歪 */
  let openDirect = false;
  /** 拖釣：下一點盡量在船頭前（釣餌─船─→目標），少大迴轉捲線 */
  const forwardPick = {
    preferH: me.h,
    preferGain: trolling ? 12 : 6.5,
    maxTurn: trolling ? 1.05 : undefined as number | undefined,
    minDist: trolling ? 60 : 55,
  };

  if (settings.route === 'loop' && routeGoal.kind === 'loop') {
    ensureLoopRing(rt, routeGoal, staticObs);
    const onRail = loopNormDist(me.x, me.z, routeGoal) <= 1.12;
    if (rt.loopWpI < 0 || rt.loopWpI >= rt.loopRing.length) {
      rt.loopWpI = onRail
        ? pickLoopWpIndex(me, routeGoal, rt.loopRing)
        : pickLoopEntryWpIndex(me, routeGoal, rt.loopRing, staticObs, rt.loopFailI, {
          preferH: me.h, troll: trolling,
        });
    }
    if (rt.loopWpI >= 0 && rt.loopRing.length > 0) {
      let tgt = rt.loopRing[rt.loopWpI];
      // 到達則鎖下一個外圈點，強制重規劃
      if (Math.hypot(tgt.x - me.x, tgt.z - me.z) <= LOOP_WP_ARRIVE) {
        rt.loopFailI = -1;
        rt.loopWpI = nextLoopWpIndex(rt.loopWpI, rt.loopRing.length, !!routeGoal.clockwise);
        tgt = rt.loopRing[rt.loopWpI];
        clearApPath(rt);
      }
      ensureApPath(me, tgt, rt, obstacles, dtCl);
      // 密棚封死目前點：順繞改鎖下一個 A* 解得出來的點，避免對著死路空轉
      if (rt.path.length < 2) {
        const alt = firstReachableLoopWp(
          me, rt.loopRing, nextLoopWpIndex(rt.loopWpI, rt.loopRing.length, !!routeGoal.clockwise),
          !!routeGoal.clockwise, obstacles,
        );
        if (alt >= 0 && alt !== rt.loopWpI) {
          rt.loopFailI = rt.loopWpI;
          rt.loopWpI = alt;
          tgt = rt.loopRing[alt];
          ensureApPath(me, tgt, rt, obstacles, dtCl, true);
        }
      }
      if (rt.path.length >= 2) {
        const chase = chaseFromPath(me, tgt, rt);
        navGoal = { kind: 'point', x: chase.x, z: chase.z, arriveR: PATH_ARRIVE };
      } else {
        navGoal = { kind: 'point', x: tgt.x, z: tgt.z, arriveR: LOOP_WP_ARRIVE };
      }
    }
  } else {
    clearLoopRoute(rt);
    const arriveR = trolling ? 11 : 10;
    // 自管換點：拖釣時硬偏好船頭前方，讓餌維持在船尾後方
    if (Math.hypot(me.x - rt.wander.wx, me.z - rt.wander.wz) <= arriveR) {
      const p = pickNavPoint(
        boatSeaBounds(), obstacles, 18, 5.2, Math.random, me, forwardPick,
      );
      rt.wander.wx = p.x; rt.wander.wz = p.z;
      clearApPath(rt);
    }
    const final = { x: rt.wander.wx, z: rt.wander.wz };
    // 空曠直路：不要走網格 A* 折線（會蛇行暈船），直接追終點
    const openSea = corridorMinClear(
      me.x, me.z, final.x, final.z, staticObs, 1.2, 16,
    ) >= 3.8;
    if (openSea) {
      openDirect = true;
      clearApPath(rt);
      navGoal = { kind: 'point', x: final.x, z: final.z, arriveR: Math.max(PATH_ARRIVE, arriveR) };
    } else {
      ensureApPath(me, final, rt, obstacles, dtCl);
      if (rt.path.length >= 2) {
        const chase = chaseFromPath(me, final, rt);
        navGoal = { kind: 'point', x: chase.x, z: chase.z, arriveR: PATH_ARRIVE };
      } else {
        navGoal = { kind: 'point', x: final.x, z: final.z, arriveR: arriveR };
      }
    }
  }

  // 已有 A*／空曠直攻：遠方靜態交給路徑或直線；局部少介入以免蛇行暈船
  const followingAst = rt.path.length >= 2;
  const chasePt = navGoal.kind === 'point' ? { x: navGoal.x, z: navGoal.z } : null;
  let localObs = obstacles;
  if (followingAst && chasePt) localObs = localObsWhileFollowingPath(me, chasePt, obstacles);
  else if (openDirect) localObs = filterDynamicNavObs(obstacles);
  if (followingAst || openDirect) clearNavVia(rt.via);

  const out = stepAutoNav({
    agent,
    goal: navGoal,
    obstacles: localObs,
    bounds: boatSeaBounds(),
    boundsPad: 3.5,
    look: 16,
    avoidPad: 1.35,
    wander: rt.wander,
    avoid: rt.avoid,
    via: (followingAst || openDirect) ? undefined : rt.via,
    horizon: 4.0,
    predDt: 0.22,
    dt: dtCl,
  });

  // 繞障／小範圍空轉：換遠點、清鎖側，下一幀走新目標
  const chaseWatch = navGoal.kind === 'point' ? { x: navGoal.x, z: navGoal.z } : null;
  if (updateOrbitWatch(rt, me, staticObs, dtCl, chaseWatch, followingAst)) {
    breakOrbitSpin(rt, me, settings, routeGoal, obstacles, trolling);
  }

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
      const p = pickNavPoint(boatSeaBounds(), obstacles, 18, 5.2, Math.random, me, forwardPick);
      rt.wander.wx = p.x; rt.wander.wz = p.z;
    }
    // 外圈卡住：離軌（碼頭前）整段重選進場點；已在軌則跳幾個航點
    if (settings.route === 'loop' && routeGoal.kind === 'loop' && rt.loopRing.length > 0) {
      const cur = rt.loopWpI >= 0 ? rt.loopWpI : 0;
      rt.loopFailI = cur;
      if (loopNormDist(me.x, me.z, routeGoal) > 1.12) {
        rt.loopWpI = -1; // 下一幀用進場評分重挑
      } else {
        let n = nextLoopWpIndex(cur, rt.loopRing.length, !!routeGoal.clockwise);
        n = nextLoopWpIndex(n, rt.loopRing.length, !!routeGoal.clockwise);
        n = nextLoopWpIndex(n, rt.loopRing.length, !!routeGoal.clockwise);
        rt.loopWpI = n;
      }
    }
    clearNavVia(rt.via);
    clearApPath(rt);
    rt.stillT = 0;
    resetOrbitWatch(rt, me.x, me.z, me.h);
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
