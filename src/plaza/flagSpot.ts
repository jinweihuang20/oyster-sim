/** 廣場插旗位置檢查（本機）：蚵堆禁區、範圍、走道、店家前。與伺服器 PlazaFlags 對齊。 */

import {
  PILE_COUNT, PILE_SPACING, SEAT_RADIUS, NPC_SEAT_RADIUS, SIT_DIST,
  REMOVED_PILE_IDS, COOK_PILE_IDS, GRILL_PILE_IDS, NPC_PILE_IDS,
} from './layout';

/**
 * 一般剝蚵堆禁插半徑：椅子離堆心 + 入座互動距離。
 * 與伺服器 PlazaFlags.FlagPileKeepR 相同。
 */
export const FLAG_PILE_KEEP_R = SEAT_RADIUS + SIT_DIST;
/**
 * 有阿婆的剝蚵堆：阿婆椅更靠外，禁插半徑跟著加大。
 * 與伺服器 PlazaFlags.FlagNpcPileKeepR 相同。
 */
export const FLAG_NPC_PILE_KEEP_R = NPC_SEAT_RADIUS + SIT_DIST;

/** 一般廣場會拿來剝蚵的堆（不含已拆除、煎台、烤蚵台） */
export function isShuckPile(pileId: number): boolean {
  return pileId >= 0 && pileId < PILE_COUNT
    && !REMOVED_PILE_IDS.includes(pileId)
    && !COOK_PILE_IDS.includes(pileId)
    && !GRILL_PILE_IDS.includes(pileId);
}

export function flagPileKeepR(pileId: number): number {
  return NPC_PILE_IDS.includes(pileId) ? FLAG_NPC_PILE_KEEP_R : FLAG_PILE_KEEP_R;
}

export type FlagPileKeep = { id: number; x: number; z: number; r: number };

/** 各剝蚵堆中心與禁插半徑（座標算法與 pileCenter／伺服器相同） */
export function flagShuckPileKeeps(): FlagPileKeep[] {
  const out: FlagPileKeep[] = [];
  for (let i = 0; i < PILE_COUNT; i++) {
    if (!isShuckPile(i)) continue;
    const col = i % 4, row = Math.floor(i / 4);
    out.push({
      id: i,
      x: (col - 1.5) * PILE_SPACING,
      z: (row - 1.5) * PILE_SPACING,
      r: flagPileKeepR(i),
    });
  }
  return out;
}

export function inShuckPileKeep(x: number, z: number): boolean {
  for (const p of flagShuckPileKeeps()) {
    const dx = x - p.x, dz = z - p.z;
    if (dx * dx + dz * dz < p.r * p.r) return true;
  }
  return false;
}

/** 與伺服器 PlazaFlags 的 InPlaza 對齊（略內縮 0.35 公尺） */
export function flagInPlaza(x: number, z: number): boolean {
  const margin = 0.35;
  const west = 24, bound = 11.5, eastMax = 13.95, courtZMin = -7.7;
  if (x < -west + margin || z < -bound + margin || z > bound - margin) return false;
  if (x <= bound - margin) return true;
  return x <= eastMax - margin && z >= courtZMin + margin;
}

const FLAG_LANES = [-5.2, 0, 5.2];
const FLAG_LANE_HALF = 0.68;

/** 與伺服器 PlazaFlags 的 OnWalkway 對齊：蚵堆格子裡的十字主走道 */
export function flagOnWalkway(x: number, z: number): boolean {
  if (Math.abs(x) > 10.4 || Math.abs(z) > 10.4) return false;
  for (const lane of FLAG_LANES) {
    if (Math.abs(x - lane) < FLAG_LANE_HALF) return true;
    if (Math.abs(z - lane) < FLAG_LANE_HALF) return true;
  }
  return false;
}

/** 東南側店家前庭／烹煮區（與伺服器 InNoFlagZone 對齊） */
export const FLAG_NO_ZONE = { x0: 4.6, z0: -1.5 } as const;

export function flagInShopfrontZone(x: number, z: number): boolean {
  return x >= FLAG_NO_ZONE.x0 && z >= FLAG_NO_ZONE.z0;
}

/**
 * 本機先檢查插旗點。對齊伺服器 CheckSpot 的範圍、剝蚵堆禁區、走道、店家前。
 * 攤位、座位、兩旗距離仍由伺服器判定。
 */
export function flagSpotErr(x: number, z: number): string | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 'bounds';
  if (!flagInPlaza(x, z)) return 'bounds';
  if (inShuckPileKeep(x, z)) return 'pile';
  if (flagOnWalkway(x, z)) return 'walkway';
  if (flagInShopfrontZone(x, z)) return 'no_flag_zone';
  return null;
}
