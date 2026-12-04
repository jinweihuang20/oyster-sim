/**
 * 開船自動駕駛：薄適配層，核心避障／路線在 src/nav/autoNav.ts。
 * 之後廣場走路導航可直接用 autoNav，不必經過本檔。
 */
import { ISLET } from '../islet';
import { TOILET_MARK } from '../toiletMark';
import { PROM, PLAT } from '../promenade';
import {
  PB, pierNearest, type Hull,
} from './boatLogic';
import {
  stepAutoNav, navSteer, type NavCircle, type NavGoal, type NavWanderSt,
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
const THR: Record<BoatApSpeed, number> = { slow: 0.38, mid: 0.62, fast: 0.88 };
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
      on: false, // 每次上船預設關，避免上線就自己衝
      route: o?.route === 'wander' || o?.route === 'loop' ? o.route : d.route,
      speed: o?.speed === 'slow' || o?.speed === 'mid' || o?.speed === 'fast' ? o.speed : d.speed,
    };
  } catch { return d; }
}

export function saveBoatAp(s: BoatApSettings) {
  try { localStorage.setItem(LS_KEY, JSON.stringify({ route: s.route, speed: s.speed })); } catch { /* */ }
}

/** 矩形用一串重疊圓近似（給導航探測用） */
function rectCircles(x0: number, x1: number, z0: number, z1: number, step = 4, pad = 1.2): NavCircle[] {
  const out: NavCircle[] = [];
  const r = Math.max(step * 0.65, pad);
  for (let x = x0; x <= x1 + 1e-6; x += step) for (let z = z0; z <= z1 + 1e-6; z += step) {
    out.push({ x, z, r });
  }
  // 角落再補一點，避免步進漏縫
  out.push({ x: x0, z: z0, r }, { x: x0, z: z1, r }, { x: x1, z: z0, r }, { x: x1, z: z1, r });
  return out;
}

/**
 * 海面靜態障礙：碼頭、岸線、消波塊／觀景台、沙洲＋棧橋、壽島馬桶（含碎石）。
 * 蚵棚是動態的，見 boatRackNavObs。
 */
export function boatStaticNavObs(): NavCircle[] {
  const out: NavCircle[] = [];
  // 碼頭整段（船尾停靠區）
  out.push(...rectCircles(PB.pierX1 - 1, PB.pierX0 + 1, -PB.pierHalfW - 2, PB.pierHalfW + 2, 3.2, 2.2));
  const pier = pierNearest(-32, 0);
  out.push({ x: pier.x, z: pier.z, r: 6 });

  // 西岸護岸＋南北消波塊／觀景台（船不能貼上去）
  out.push(...rectCircles(PROM.tetraX - 1.5, PB.shoreX + 0.5, PROM.z0 - 1, PROM.zEnd + 1, 5, 3));
  out.push(...rectCircles(PROM.tetraX - 1.5, PB.shoreX + 0.5, -(PROM.zEnd + 1), -(PROM.z0 - 1), 5, 3));
  // 觀景台凸出海面的甲板
  out.push(...rectCircles(PLAT.x0 - 1.5, PROM.seaX + 0.5, PLAT.z0 - 1, PLAT.z1 + 1, 3.5, 2.5));
  out.push(...rectCircles(PLAT.x0 - 1.5, PROM.seaX + 0.5, -(PLAT.z1 + 1), -(PLAT.z0 - 1), 3.5, 2.5));
  // 岸線中段（碼頭南北之間）
  for (const z of [-8, 0, 8]) out.push({ x: PB.shoreX - 1.2, z, r: 3.8 });

  // 沙洲本體＋東側木棧橋
  out.push({ x: ISLET.cx, z: ISLET.cz, r: ISLET.r + 3.6 });
  out.push(...rectCircles(ISLET.jetX0 - 1, ISLET.jetX1 + 1.5, ISLET.jetZ0 - 1.2, ISLET.jetZ1 + 1.2, 2.2, 2));

  // 壽島馬桶：水泥塊＋底下一圈碎石（用擋船半徑）
  const toiletR = Math.hypot(TOILET_MARK.cw, TOILET_MARK.cd) + 1.8;
  out.push({ x: TOILET_MARK.x, z: TOILET_MARK.z, r: toiletR });

  return out;
}

/** 其他船（含空船／假船） */
export function boatPeerNavObs(
  meId: number,
  boats: readonly { id: number; x: number; z: number }[],
  pad = 2.6,
): NavCircle[] {
  const r = PB.hullR * 2 + pad;
  const out: NavCircle[] = [];
  for (const b of boats) {
    if (b.id === meId) continue;
    out.push({ x: b.x, z: b.z, r });
  }
  return out;
}

/** 蚵棚：每座用略大於實際碰撞的圓 */
export function boatRackNavObs(racks: readonly { x: number; z: number }[]): NavCircle[] {
  return racks.map(r => ({ x: r.x, z: r.z, r: 3.8 }));
}

export function boatSeaBounds() {
  return { ...PB.sea };
}

export function boatLoopGoal(): NavGoal {
  const S = PB.sea;
  const cx = (S.x0 + S.x1) * 0.5;
  const cz = (S.z0 + S.z1) * 0.5;
  // 外圈：離邊界／沙洲留白，路徑本身就少撞靜態物
  const radius = Math.min((S.x1 - S.x0) * 0.5, (S.z1 - S.z0) * 0.5) - 22;
  return { kind: 'loop', cx, cz, radius: Math.max(26, radius), clockwise: false };
}

export function boatWanderGoal(): NavGoal {
  return { kind: 'wander', bounds: boatSeaBounds(), margin: 16, arriveR: 6 };
}

export type BoatApRuntime = {
  wander: NavWanderSt;
};

export function newBoatApRuntime(): BoatApRuntime {
  return { wander: { wx: 0, wz: 0 } };
}

/**
 * 回傳油門／轉向（-1～1）。obstacles＝本幀合併後的圓（船／蚵棚／靜態）。
 */
export function stepBoatAutopilot(
  me: Hull,
  settings: BoatApSettings,
  rt: BoatApRuntime,
  obstacles: readonly NavCircle[],
): { thr: number; steer: number } {
  if (!settings.on) return { thr: 0, steer: 0 };
  const goal = settings.route === 'loop' ? boatLoopGoal() : boatWanderGoal();
  const out = stepAutoNav({
    agent: { x: me.x, z: me.z, h: me.h },
    goal,
    obstacles,
    bounds: boatSeaBounds(),
    boundsPad: 4,
    look: 16,
    probeAng: 0.8,
    avoidPad: 1.6,
    wander: rt.wander,
  });
  const thr = THR[settings.speed] * out.go;
  const steer = navSteer(me.h, out.heading, 1.65);
  return { thr, steer };
}

/** 手動油門／轉向夠大就視為要接管 */
export function boatApManualInterrupt(thr: number, steer: number) {
  return Math.abs(thr) > 0.22 || Math.abs(steer) > 0.28;
}
