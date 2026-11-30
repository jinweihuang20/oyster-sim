/**
 * 東石壽島地標「壽島馬桶」：白色蹲式馬桶放在一塊舊水泥塊上，立在海邊（純邏輯，不碰 three.js）。
 *
 * 世界單位＝公尺；北＝-Z、西＝-X（地圖「北 ↑ 碼頭」、棧橋往西伸進海）。
 * 位置：碼頭棧橋西端（PB.pierX1＝-40, z＝0，「碼頭釣魚」站的地方）往西北 50 m：
 *   (-40 - 50/√2, -50/√2) ≈ (-75.4, -35.4)。在海面範圍內（x -140～-25、z ±75），
 *   離沙洲（-132, 0）約 67 m、離北側海堤觀景台（x ≥ -27.6）約 48 m，煙火在 x ≤ -175，都不重疊。
 * t2170u：可以登陸——船靠過去下船、游過去爬上去，站在水泥塊上釣魚、賣魚（規則同沙洲）。
 * 船／游泳會被水泥塊和底下一圈碎石擋住。伺服器 StatsServer/Plaza/PlazaWorld.Toilet.cs 用同一組數字。
 */
/** 碼頭棧橋西端 x（＝PB.pierX1；這裡不 import boatLogic，免得循環引用） */
const PIER_X1 = -40;
const D = 50 / Math.SQRT2;
export const TOILET_MARK = {
  name: '壽島馬桶',
  /** 水泥塊中心（世界 xz） */
  x: Math.round((PIER_X1 - D) * 100) / 100,
  z: Math.round(-D * 100) / 100,
  /** 水泥塊長邊朝西北－東南的垂直方向：長側面朝碼頭，馬桶也是側面（看得到前端圓罩） */
  yaw: Math.PI / 4,
  /** 比實物放大一點，從碼頭比較看得到 */
  scale: 1.35,
  /** 水泥塊（實物約 2.5 × 1.5 × 0.6 m，未放大）頂面高度：水面 -0.42 之上約 0.6 m */
  topY: 0.2,
  /** 外觀半徑（霧裁、提示用） */
  r: 2.2,
  /** 靠近多少公尺跳一次名字提示 */
  hintR: 14,
  /** 水泥塊頂面一半長、一半寬（放大後，塊自己的座標：長邊＝x） */
  hw: 1.69, hd: 1.01,
  /** 站得到的地面高度（塊頂＋風化層） */
  groundY: 0.22,
  /** 船／游泳擋住的範圍（含底下一圈碎石）一半長、一半寬 */
  cw: 2.2, cd: 1.45,
  /** 賣魚：船離水泥塊多近可以賣 */
  sellBoatR: 7,
} as const;

const M = 0.3;
const C = Math.cos(TOILET_MARK.yaw), S = Math.sin(TOILET_MARK.yaw);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** 世界 → 塊自己的座標（長邊＝lx） */
export function toiletLocal(x: number, z: number): { lx: number; lz: number } {
  const dx = x - TOILET_MARK.x, dz = z - TOILET_MARK.z;
  return { lx: dx * C - dz * S, lz: dx * S + dz * C };
}
/** 塊自己的座標 → 世界 */
export function toiletWorld(lx: number, lz: number): { x: number; z: number } {
  return { x: TOILET_MARK.x + lx * C + lz * S, z: TOILET_MARK.z - lx * S + lz * C };
}
/** 在水泥塊上（站得住） */
export function onToiletLand(x: number, z: number): boolean {
  const { lx, lz } = toiletLocal(x, z);
  return Math.abs(lx) <= TOILET_MARK.hw + 0.05 && Math.abs(lz) <= TOILET_MARK.hd + 0.05;
}
/** 可以走的範圍（離邊 0.3） */
export function onToiletWalk(x: number, z: number): boolean {
  const { lx, lz } = toiletLocal(x, z);
  return Math.abs(lx) <= TOILET_MARK.hw - M && Math.abs(lz) <= TOILET_MARK.hd - M;
}
/** 到水泥塊邊緣的水平距離（上岸、下船用） */
export function distToToilet(x: number, z: number): number {
  const { lx, lz } = toiletLocal(x, z);
  return Math.hypot(Math.max(0, Math.abs(lx) - TOILET_MARK.hw), Math.max(0, Math.abs(lz) - TOILET_MARK.hd));
}
/** 夾到可以走的範圍 */
export function toiletClampToWalk(x: number, z: number): { x: number; z: number } {
  if (onToiletWalk(x, z)) return { x, z };
  const { lx, lz } = toiletLocal(x, z);
  // 往裡多收 1 cm：同步時座標四捨五入後還在可走範圍內
  const e = M + 0.01;
  return toiletWorld(clamp(lx, -(TOILET_MARK.hw - e), TOILET_MARK.hw - e), clamp(lz, -(TOILET_MARK.hd - e), TOILET_MARK.hd - e));
}
/** 從船／水裡上去的落點；太遠回 null */
export function toiletLandSpot(x: number, z: number, maxD: number): { x: number; z: number } | null {
  if (distToToilet(x, z) > maxD) return null;
  return toiletClampToWalk(x, z);
}
/** 地面高度（不在塊上＝0） */
export const toiletGroundY = (x: number, z: number) => (onToiletLand(x, z) ? TOILET_MARK.groundY : 0);
/** 站在塊上四面都是海，可以釣魚 */
export const toiletFishable = (x: number, z: number) => onToiletWalk(x, z);
/** 可以賣魚：人站在塊上，或船靠在旁邊 */
export const toiletSellNear = (x: number, z: number, boatR: number = TOILET_MARK.sellBoatR) => onToiletWalk(x, z) || distToToilet(x, z) <= boatR;
/**
 * 走動夾限：人在塊上（或上一步在），只准留在可走範圍；從海面一步跨不上來（要靠下船／游上岸）。
 * 回 true＝這一步歸塊管（呼叫端不要再套碼頭／步道夾限）。
 */
export function toiletWalkClamp(p: { x: number; z: number }, prevX: number, prevZ: number): boolean {
  if (!onToiletWalk(prevX, prevZ) && !onToiletLand(prevX, prevZ)) return false;
  if (onToiletWalk(p.x, p.z)) return true;
  const q = toiletClampToWalk(p.x, p.z); p.x = q.x; p.z = q.z;
  return true;
}
/** 從塊上下水的落點：往外推到碎石外側，仍在海面範圍內；人要先站在塊上 */
export function toiletDiveSpot(x: number, z: number): { x: number; z: number } | null {
  if (!onToiletWalk(x, z) && !onToiletLand(x, z)) return null;
  const { lx, lz } = toiletLocal(x, z);
  // 往最近的那一邊跳（長邊兩側優先）
  const dirs: [number, number][] = [];
  const ex = TOILET_MARK.hw - Math.abs(lx), ez = TOILET_MARK.hd - Math.abs(lz);
  if (ez <= ex) dirs.push([0, lz >= 0 ? 1 : -1], [lx >= 0 ? 1 : -1, 0]); else dirs.push([lx >= 0 ? 1 : -1, 0], [0, lz >= 0 ? 1 : -1]);
  dirs.push([0, 1], [0, -1], [1, 0], [-1, 0]);
  for (const [ux, uz] of dirs) {
    const qlx = ux ? ux * (TOILET_MARK.cw + 0.6) : lx, qlz = uz ? uz * (TOILET_MARK.cd + 0.6) : lz;
    const q = toiletWorld(qlx, qlz);
    q.x = clamp(q.x, -140, -25); q.z = clamp(q.z, -75, 75);
    const d = Math.hypot(q.x - x, q.z - z);
    if (!onToiletLand(q.x, q.z) && d >= 0.8 && d <= 5.8) return q;
  }
  return null;
}
/** 船／游泳者撞到水泥塊（含碎石）：推出去。r＝自己的半徑。回傳有沒有撞到。 */
export function toiletPushOut(o: { x: number; z: number }, r: number): boolean {
  if (Math.abs(o.x - TOILET_MARK.x) > 12 || Math.abs(o.z - TOILET_MARK.z) > 12) return false;
  const { lx, lz } = toiletLocal(o.x, o.z);
  const qx = clamp(lx, -TOILET_MARK.cw, TOILET_MARK.cw), qz = clamp(lz, -TOILET_MARK.cd, TOILET_MARK.cd);
  const dx = lx - qx, dz = lz - qz, d = Math.hypot(dx, dz);
  if (d >= r) return false;
  let nx: number, nz: number;
  if (d > 1e-4) { const k = r / d; nx = qx + dx * k; nz = qz + dz * k; }
  else {
    // 圓心在塊裡：往最近的邊推出去
    const ex = TOILET_MARK.cw - Math.abs(lx), ez = TOILET_MARK.cd - Math.abs(lz);
    if (ex < ez) { nx = (lx >= 0 ? 1 : -1) * (TOILET_MARK.cw + r); nz = lz; } else { nx = lx; nz = (lz >= 0 ? 1 : -1) * (TOILET_MARK.cd + r); }
  }
  const w = toiletWorld(nx, nz); o.x = w.x; o.z = w.z;
  return true;
}

/** 到地標邊緣的水平距離（霧裁用） */
export const toiletFogDist = (x: number, z: number) => Math.max(0, Math.hypot(x - TOILET_MARK.x, z - TOILET_MARK.z) - TOILET_MARK.r * TOILET_MARK.scale);
/** 夠近就提示名字 */
export const toiletNear = (x: number, z: number) => Math.hypot(x - TOILET_MARK.x, z - TOILET_MARK.z) <= TOILET_MARK.hintR;
