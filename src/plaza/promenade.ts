/**
 * CR-38：西岸海堤步道＋白色兩層觀景台（純邏輯，不碰 three.js，方便測試）。
 *
 * 位置：廣場西南角與西北角各一段，沿護岸一路走到海堤盡頭（護岸石塊約到 z＝±70）。
 * 北＝世界 -Z、海＝世界 -X；廣場地面 y=0。北側是南側對 z＝0 的鏡像（同一組 x，z 變號）。
 *
 *   步道（南側 z 11.5～68／北側 z -11.5～-68）：
 *     靠海側碎石步道（較高）＋兩階＋靠陸側石紋人行道＋陸側石墩；海側白色欄杆＋深色木扶手、欄杆外消波塊。
 *     人行道從廣場一路通到盡頭，在觀景台旁邊可以不爬樓梯直接走過去。
 *   觀景台（南側 z 24～36／北側鏡像）坐落在步道中段：
 *     下層甲板凸出海面；上層在靠海側（底下白色結構不能鑽）；東側陸側帶有近端、遠端兩座樓梯，可以從一邊上去、另一邊下來。
 *
 * 北側工寮街（|x|≤10.5、z≥-14）在步道東側約 9 m 外，不會擋住走道、店家、NPC 或北側漁船。
 *
 * 伺服器 StatsServer/Plaza/PlazaWorld.Promenade.cs 用同一組數字（兩邊測試都檢查同一批點）。
 */

/** 廣場南緣（跟 layout.ts WALK_BOUND 同值；這裡不 import 避免循環） */
const PLAZA_SOUTH_Z = 11.5;

/** 步道（南側數字；北側 z 變號） */
export const PROM = {
  /** 海側欄杆線（＝岸線 PB.shoreX） */
  seaX: -24,
  /** 陸側石墩內緣 */
  landX: -20.2,
  /** 近廣場那端接廣場南／北緣 */
  z0: PLAZA_SOUTH_Z,
  /** 海堤盡頭（護岸石塊約到 ±70，留一點給盡頭欄杆） */
  zEnd: 68,
  /** 碎石步道東緣、台階東緣（再往東是石紋人行道） */
  gravelX1: -22.4, stepX1: -21.8,
  /** 碎石步道高度（比人行道高兩階） */
  pathY: 0.34,
  /** 進場台階長度 */
  rampL: 0.6,
  /** 消波塊外緣（再往西才是能開船的水面） */
  tetraX: -25.6,
} as const;

/** 觀景台（南側數字；北側 z 變號） */
export const PLAT = {
  /** 下層甲板凸出海面的西緣、南北範圍 */
  x0: -27.6, z0: 24, z1: 36,
  /** 上層（底下白色結構） */
  upX0: -25.2, upX1: -23.0, upZ0: 28, upZ1: 32,
  /** 樓梯東緣（再往東是可以繞過去的人行道） */
  stairX1: -21.6,
  /** 近廣場端樓梯：從步道爬到上層；遠端樓梯：從上層下回步道 */
  nearZ0: 24.4, nearZ1: 28, farZ0: 32, farZ1: 35.6,
  /** 下層、上層地板高度 */
  lowY: 0.34, topY: 2.7,
  /** 上層花架頂 */
  pergolaY: 4.85,
} as const;

/** 欄杆／牆內縮（人的半徑） */
export const PROM_M = 0.25;

export type Rect = { x0: number; x1: number; z0: number; z1: number };
const M = PROM_M;
const flipZ = (r: Rect): Rect => ({ x0: r.x0, x1: r.x1, z0: -r.z1, z1: -r.z0 });
const pathHi = PROM.zEnd - M;

/** 南側可以走的地方（已扣掉欄杆內縮）；彼此重疊的地方才能互通 */
export const PROM_WALK_S: readonly Rect[] = [
  // 陸側人行道：從廣場一路到盡頭（觀景台旁邊可以繞過去）
  { x0: PLAT.stairX1 + M, x1: PROM.landX - M, z0: PROM.z0, z1: pathHi },
  // 碎石步道：廣場到近端樓梯
  { x0: PROM.seaX + M, x1: PLAT.stairX1 + M, z0: PROM.z0, z1: PLAT.nearZ0 + 0.3 },
  // 碎石步道：遠端樓梯到盡頭
  { x0: PROM.seaX + M, x1: PLAT.stairX1 + M, z0: PLAT.farZ1 - 0.3, z1: pathHi },
  // 下層凸出海面的甲板（繞過上層白色結構的靠海側）
  { x0: PLAT.x0 + M, x1: PLAT.upX0 - M, z0: PLAT.z0 + M, z1: PLAT.z1 - M },
  // 觀景台前後的下層連接（接上碎石步道）
  { x0: PLAT.x0 + M, x1: PLAT.stairX1 + M, z0: PLAT.z0 + M, z1: PLAT.nearZ0 + 0.3 },
  { x0: PLAT.x0 + M, x1: PLAT.stairX1 + M, z0: PLAT.farZ1 - 0.3, z1: PLAT.z1 - M },
  // 近端樓梯、遠端樓梯
  { x0: PLAT.upX1 + M, x1: PLAT.stairX1 - M, z0: PLAT.nearZ0, z1: PLAT.nearZ1 + 0.15 },
  { x0: PLAT.upX1 + M, x1: PLAT.stairX1 - M, z0: PLAT.farZ0 - 0.15, z1: PLAT.farZ1 },
  // 上層＋東側樓梯頂平台
  { x0: PLAT.upX0 + M, x1: PLAT.upX1 - M, z0: PLAT.upZ0 + M, z1: PLAT.upZ1 - M },
  { x0: PLAT.upX1 - 0.3, x1: PLAT.stairX1 - M, z0: PLAT.nearZ1, z1: PLAT.farZ0 },
];
export const PROM_WALK_N: readonly Rect[] = PROM_WALK_S.map(flipZ);
export const PROM_WALK: readonly Rect[] = [...PROM_WALK_S, ...PROM_WALK_N];

/**
 * 步道東側畸零沙地（t2265u）：陸側石墩（landX 東 0.42）以東、一路到海堤盡頭，南北各一片，玩家可以走進去、自己決定要不要擺展示板。
 * 東界 x1 避開南牆（x≤10.7）與北側工寮街（|x|≤10.5）；三處缺口讓人行道能走進沙地（石墩在缺口斷開）。
 * 伺服器 PlazaWorld.SandX0/SandX1/SandGate* 同值；舊伺服器不認得沙地，所以要等進場回應帶 trophies 才開（setPromSandOpen）。
 */
export const SAND = { x0: -19.5, x1: -11.6, gateZ: [17, 44, 62], gateHalf: 1 } as const;
export const SAND_WALK_S: readonly Rect[] = [
  { x0: SAND.x0, x1: SAND.x1, z0: PROM.z0, z1: pathHi },
  ...SAND.gateZ.map((g): Rect => ({ x0: PROM.landX - M, x1: SAND.x0 + 0.1, z0: g - SAND.gateHalf, z1: g + SAND.gateHalf })),
];
export const SAND_WALK_N: readonly Rect[] = SAND_WALK_S.map(flipZ);
const WALK_S_OPEN: readonly Rect[] = [...PROM_WALK_S, ...SAND_WALK_S];
const WALK_N_OPEN: readonly Rect[] = [...PROM_WALK_N, ...SAND_WALK_N];
let sandOpen = false;
/** 開／關沙地可走（進場回應有 trophies ＝ 新伺服器才開；離開廣場關掉） */
export function setPromSandOpen(v: boolean) { sandOpen = v; }
export function isPromSandOpen() { return sandOpen; }
/** 船／游泳撞得到的實心範圍：全程消波塊帶、凸出海面的觀景台 */
export const PROM_SOLID_S: readonly Rect[] = [
  { x0: PROM.tetraX, x1: PROM.seaX, z0: PROM.z0, z1: PROM.zEnd },
  { x0: PLAT.x0, x1: PROM.seaX, z0: PLAT.z0, z1: PLAT.z1 },
];
export const PROM_SOLID_N: readonly Rect[] = PROM_SOLID_S.map(flipZ);
export const PROM_SOLID: readonly Rect[] = [...PROM_SOLID_S, ...PROM_SOLID_N];
/** 能走到的最南／最北 z（給走動矩形） */
export const PROM_MAX_Z = pathHi;
export const PROM_MIN_Z = -PROM_MAX_Z;

const inR = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const clamp01 = (v: number) => clamp(v, 0, 1);

/** 地面高度（南側 z≥0 的數字）；北側把 z 取絕對值再算。 */
function promGroundYAt(x: number, z: number): number {
  if (z <= PROM.z0 || z > PROM.zEnd || x < PLAT.x0 || x > PROM.landX) return 0;
  const P = PLAT;
  // 上層（含東側樓梯頂平台）
  if (z >= P.upZ0 && z <= P.upZ1 && x >= P.upX0 && x <= P.stairX1) return P.topY;
  // 近端樓梯（往外爬）
  if (x > P.upX1 && x <= P.stairX1 && z >= P.nearZ0 && z < P.upZ0)
    return P.lowY + (P.topY - P.lowY) * clamp01((z - P.nearZ0) / (P.upZ0 - P.nearZ0));
  // 遠端樓梯（往外下）
  if (x > P.upX1 && x <= P.stairX1 && z > P.upZ1 && z <= P.farZ1)
    return P.topY + (P.lowY - P.topY) * clamp01((z - P.upZ1) / (P.farZ1 - P.upZ1));
  // 下層甲板（上層白色結構底下不能走，高度仍算下層，走路夾限會擋）
  if (z >= P.z0 && z <= P.z1 && x < P.upX0) return P.lowY;
  if (z >= P.z0 && z <= P.nearZ0 && x <= P.upX1) return P.lowY;
  if (z >= P.farZ1 && z <= P.z1 && x <= P.upX1) return P.lowY;
  // 步道：碎石步道高、台階斜、人行道 0；近廣場有進場台階
  if (x > PROM.landX) return 0;
  const raised = x <= PROM.gravelX1 ? 1 : x >= PROM.stepX1 ? 0 : (PROM.stepX1 - x) / (PROM.stepX1 - PROM.gravelX1);
  const near = clamp01((z - PROM.z0) / PROM.rampL);
  return PROM.pathY * raised * (z < PROM.z0 + PROM.rampL ? near : 1);
}

/** 地面高度：步道／觀景台；其他地方 0。每幀呼叫，不配置。 */
export function promGroundY(x: number, z: number): number {
  return z < 0 ? promGroundYAt(x, -z) : promGroundYAt(x, z);
}

/** 這一點在步道／觀景台可走範圍內（南北兩側） */
export function onPromenade(x: number, z: number): boolean {
  if (Math.abs(z) <= PROM.z0) return false;
  for (const r of PROM_WALK) if (inR(r, x, z)) return true;
  if (sandOpen) {
    const rs = z > 0 ? SAND_WALK_S : SAND_WALK_N;
    for (const r of rs) if (inR(r, x, z)) return true;
  }
  return false;
}

/** 欄杆／牆最多能一步跨多高（樓梯一格約 0.2 m，一幀走不到 0.3 m 高差） */
export const PROM_STEP_MAX = 0.45;
const _best = { x: 0, z: 0 };
/**
 * 走動夾限（在廣場矩形夾限之後呼叫）：出了廣場南／北緣、又在步道那條西岸帶上，只准在步道／觀景台上。
 * 北側工寮街（更東、z≥-14）不歸這裡管。
 * 走出可走範圍就推回最近、而且高度接得上的地方（沿欄杆滑）；接不上就退回上一步（上層不會一步掉到下層）。
 * 回 true＝這一步歸步道管（呼叫端不要再套碼頭／工寮街夾限）。
 */
export function promWalkClamp(p: { x: number; z: number }, prevX: number, prevZ: number): boolean {
  // 南側：出了廣場南緣都歸這裡管（沙地要開了才能走）。北側：只處理步道這條西岸帶，避免把工寮街的走動搶過來。
  const side = p.z > PROM.z0 || prevZ > PROM.z0 ? 1 : p.z < -PROM.z0 || prevZ < -PROM.z0 ? -1 : 0;
  if (!side) return false;
  const stripHi = sandOpen ? SAND.x1 + 0.5 : PROM.landX + 1;
  const inStrip = (x: number) => x <= stripHi && x >= PLAT.x0 - 1;
  if (side === -1 && !inStrip(p.x) && !inStrip(prevX)) return false;
  const edge = side * PROM.z0;
  const gy0 = promGroundY(prevX, prevZ);
  const leaving = side === 1 ? p.z <= edge : p.z >= edge;
  if (leaving) {
    if (p.x >= PROM.seaX && Math.abs(gy0) <= PROM_STEP_MAX) return false;
  } else if (onPromenade(p.x, p.z) && Math.abs(promGroundY(p.x, p.z) - gy0) <= PROM_STEP_MAX) return true;
  let bd = Infinity, found = false;
  const tryPt = (x: number, z: number) => {
    const d = (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z);
    if (d >= bd || Math.abs(promGroundY(x, z) - gy0) > PROM_STEP_MAX) return;
    bd = d; _best.x = x; _best.z = z; found = true;
  };
  const walk = sandOpen ? (side === 1 ? WALK_S_OPEN : WALK_N_OPEN) : side === 1 ? PROM_WALK_S : PROM_WALK_N;
  for (const r of walk) {
    const z0 = side === 1 ? Math.max(r.z0, edge + 1e-3) : r.z0;
    const z1 = side === 1 ? r.z1 : Math.min(r.z1, edge - 1e-3);
    tryPt(clamp(p.x, r.x0, r.x1), clamp(p.z, z0, z1));
  }
  if (p.x >= PROM.seaX) tryPt(p.x, edge);
  if (found) { p.x = _best.x; p.z = _best.z; } else { p.x = prevX; p.z = prevZ; }
  return true;
}

/** 站在步道靠海欄杆邊、或觀景台上下層靠海那一側（可以釣魚；含觀景台以外繼續延伸的步道） */
export const PROM_FISH_X = -23;
export function promFishable(x: number, z: number): boolean {
  const az = Math.abs(z);
  return az > PROM.z0 && az <= PROM.zEnd && x <= PROM_FISH_X && x >= PLAT.x0;
}

/** 船／游泳者撞步道外的消波塊、觀景台：推出去（r＝碰撞半徑）。回傳有沒有撞到。不配置。 */
export function promPushOut(o: { x: number; z: number }, r: number): boolean {
  if (o.x > PROM.seaX + 1) return false;
  const az = Math.abs(o.z);
  if (az < PROM.z0 - r - 1 || az > PROM.zEnd + r + 1) return false;
  let hit = false;
  for (const s of PROM_SOLID) {
    const qx = clamp(o.x, s.x0, s.x1), qz = clamp(o.z, s.z0, s.z1);
    const dx = o.x - qx, dz = o.z - qz, d = Math.hypot(dx, dz);
    if (d >= r) continue;
    if (d > 1e-4) { const k = (r - d) / d; o.x += dx * k; o.z += dz * k; }
    else o.x = s.x0 - r;
    hit = true;
  }
  return hit;
}
/** 拋到這裡算打到岸上（觀景台／消波塊） */
export function promSolidAt(x: number, z: number): boolean {
  for (const s of PROM_SOLID) if (inR(s, x, z)) return true;
  return false;
}
