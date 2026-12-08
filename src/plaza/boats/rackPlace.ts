/**
 * 放蚵棚：客戶端預判（純邏輯，不碰 three／DOM）。
 * 跟伺服器 PlazaWorld.Racks.cs 的 RackPlace 同一套規則、同一個順序：
 *   船太快 → 自己放滿 → 全海私人蚵棚滿 → 蚵棚放在船的右舷外 3.3 m（不行換左舷），
 *   檢查「蚵棚中心」：海的邊邊 → 離岸／碼頭／沙洲／馬桶 → 離別的蚵棚 → 壓到船 → 壓到大船停泊位。
 * 兩邊都放不下時，伺服器回「右舷」那個原因（firstErr），這裡也一樣。
 */
import { PB, BIG, distToLand, hullOffs, dockSlot } from './boatLogic';

export const RACK_PLACE = {
  /** 伺服器 RackSideOff：蚵棚中心離船中心（側邊） */
  sideOff: 3.3,
  /** 伺服器 RackMinLand／RackMinApart（客戶端舊版用 10.5／9.5 量「船中心」，比伺服器嚴也不準） */
  minLand: 10, minApart: 9,
  /** 伺服器 RackHaulMaxV */
  maxV: 2.6,
  /** 伺服器 RackOwnMax／RackPrivTotalMax */
  ownMax: 4, privTotalMax: 120,
  /** 伺服器海的邊邊：西 SeaMinX+4、北南 SeaMinZ+4／SeaMaxZ−4、東 SeaMaxX */
  edge: { x0: PB.sea.x0 + 4, x1: PB.sea.x1, z0: PB.sea.z0 + 4, z1: PB.sea.z1 - 4 },
  /** 蚵棚架子半長／半寬、船身圓半徑、架子離船身至少空多少 */
  halfLen: 2.6, halfWid: 1.2, hullR: PB.hullR, boatClear: 0.4,
} as const;

export type PlaceBoat = { id?: number; x: number; z: number; h: number };
export type PlaceErr = 'fast' | 'own_max' | 'sea_full' | 'edge' | 'near_land' | 'near_rack' | 'near_boat';
export type PlaceSide = {
  side: 1 | -1; x: number; z: number; h: number;
  err: PlaceErr | null;
  /** near_land／near_rack：還差幾公尺才夠；其他 0 */
  short: number;
};
export type PlacePlan =
  | { ok: true; spot: PlaceSide }
  | { ok: false; err: PlaceErr; short: number; sides: PlaceSide[] };

/** 蚵棚要放的位置：side＝1 右舷、−1 左舷；架子跟船平行（朝向＝船頭 +90°） */
export function rackPlaceSpot(b: { x: number; z: number; h: number }, side: 1 | -1) {
  return {
    x: b.x + Math.cos(b.h) * RACK_PLACE.sideOff * side,
    z: b.z - Math.sin(b.h) * RACK_PLACE.sideOff * side,
    h: b.h + Math.PI / 2,
  };
}

/** 伺服器 RackHitsBoat：架子（中心 rx,rz、朝向 rh）跟船身圓距離 < 船身半徑＋clear */
export function rackHitsBoat(rx: number, rz: number, rh: number, o: PlaceBoat, clear: number = RACK_PLACE.boatClear) {
  const c = Math.cos(rh), s = Math.sin(rh);
  const fx = -Math.sin(o.h), fz = -Math.cos(o.h);
  for (const off of hullOffs(o.id)) {
    const px = o.x + fx * off, pz = o.z + fz * off;
    const dx = px - rx, dz = pz - rz;
    const lx = c * dx - s * dz, lz = s * dx + c * dz;
    const qx = Math.max(-RACK_PLACE.halfLen, Math.min(RACK_PLACE.halfLen, lx));
    const qz = Math.max(-RACK_PLACE.halfWid, Math.min(RACK_PLACE.halfWid, lz));
    if (Math.hypot(lx - qx, lz - qz) < RACK_PLACE.hullR + clear) return true;
  }
  return false;
}

function checkSide(b: { x: number; z: number; h: number }, side: 1 | -1, racks: readonly { x: number; z: number }[], boats: readonly PlaceBoat[]): PlaceSide {
  const p = rackPlaceSpot(b, side);
  const out = (err: PlaceErr | null, short = 0): PlaceSide => ({ side, ...p, err, short });
  const E = RACK_PLACE.edge;
  if (p.x < E.x0 || p.x > E.x1 || p.z < E.z0 || p.z > E.z1) return out('edge');
  const dl = distToLand(p.x, p.z);
  if (dl < RACK_PLACE.minLand) return out('near_land', RACK_PLACE.minLand - dl);
  let nr = Infinity;
  for (const r of racks) nr = Math.min(nr, Math.hypot(r.x - p.x, r.z - p.z));
  if (nr < RACK_PLACE.minApart) return out('near_rack', RACK_PLACE.minApart - nr);
  if (boats.some(o => rackHitsBoat(p.x, p.z, p.h, o))) return out('near_boat');
  // 大船開出去時，也不能放在它的碼頭停泊位上
  const bd = dockSlot(BIG.id);
  if (rackHitsBoat(p.x, p.z, p.h, { id: BIG.id, ...bd })) return out('near_boat');
  return out(null);
}

/**
 * 現在按「放蚵棚」伺服器會不會接受。
 * boat 要有速度 v；ownCount＝自己的私人蚵棚數；privCount＝全海私人蚵棚數；boats＝客戶端知道的所有船（含自己坐的）。
 */
export function planRackPlace(
  boat: { id?: number; x: number; z: number; h: number; v: number },
  racks: readonly { x: number; z: number }[],
  boats: readonly PlaceBoat[],
  ownCount: number, privCount: number,
  caps: { ownMax: number; privTotalMax: number } = RACK_PLACE,
): PlacePlan {
  if (Math.abs(boat.v) > RACK_PLACE.maxV) return { ok: false, err: 'fast', short: 0, sides: [] };
  if (ownCount >= caps.ownMax) return { ok: false, err: 'own_max', short: 0, sides: [] };
  if (privCount >= caps.privTotalMax) return { ok: false, err: 'sea_full', short: 0, sides: [] };
  const sides = [checkSide(boat, 1, racks, boats), checkSide(boat, -1, racks, boats)];
  const good = sides.find(s => s.err === null);
  if (good) return { ok: true, spot: good };
  return { ok: false, err: sides[0].err!, short: sides[0].short, sides };
}

/** 差幾公尺：無條件進位到 0.1，不會顯示「還差 0.0 公尺」 */
export function fmtShort(m: number) {
  return (Math.ceil(Math.max(0, m) * 10 - 1e-6) / 10).toFixed(1);
}

/** 放不了的原因（按鈕旁邊的小字／按下去的提示） */
export function placeWhyText(err: PlaceErr, short = 0, ownMax: number = RACK_PLACE.ownMax) {
  switch (err) {
    case 'fast': return '船太快了，慢下來再放';
    case 'own_max': return `你已經放滿 ${ownMax} 座蚵棚`;
    case 'sea_full': return '海上蚵棚已滿';
    case 'edge': return '太靠海的邊邊了';
    case 'near_land': return `離岸邊還差 ${fmtShort(short)} 公尺`;
    case 'near_rack': return `離最近的蚵棚還差 ${fmtShort(short)} 公尺`;
    case 'near_boat': return '旁邊有船擋著，換個地方再放';
  }
}
