/**
 * 漁港過磅吊架（廣場和碼頭之間的泥地）：純座標與規格，不碰 three／DOM。
 * 蚵棚架（tidalFlat.ts）、吊架 3D（boats/weighHoist.ts）、碰撞（session.ts）共用同一份數字。
 *
 * 本地座標：原點在吊架底座中心；+Z 是正面（朝廣場，從中央棚走過來看到的那一面）；
 * +X 是站在正面看過去的右邊；Y 向上。旋轉 yaw 後，本地 +Z 對到世界 +X（朝東），本地 +X 對到世界 -Z。
 */
export const HOIST = { x: -17.9, z: 0, yaw: Math.PI / 2 } as const;

/** 吊架本體尺寸（公尺） */
export const HOIST_DIM = {
  /** 兩根立柱的本地 x（對稱） */
  postX: 4.1,
  postH: 4.8,
  postT: 0.24,
  /** 頂樑中心高度與厚度 */
  beamY: 4.55,
  beamT: 0.3,
  /** 下橫檔（釘木牌的那一根）中心高度 */
  railY: 1.2,
  /** 底座（木棧板）本地 z 範圍與厚度 */
  deckZ0: -1.15,
  deckZ1: 0.85,
  deckH: 0.1,
  /** 斜撐後腳落地點（本地 z） */
  strutFootZ: -1.0,
  /** 木牌 */
  plaqueW: 1.8,
  plaqueH: 0.95,
  plaqueY0: 0.72,
  /** 吊秤立柱本地 x（在右柱外側） */
  scaleX: 5.9,
} as const;

/** 頂樑下緣、木牌上緣：魚只能掛在這兩者之間 */
export const HOIST_BEAM_BOTTOM = HOIST_DIM.beamY - HOIST_DIM.beamT / 2;
export const HOIST_PLAQUE_TOP = HOIST_DIM.plaqueY0 + HOIST_DIM.plaqueH;

/** 魚的位置格（本地座標）。第一名在中間、掛得最高、格子最大；二、三名在左右 */
export type HoistSlot = { rank: 1 | 2 | 3; cx: number; y0: number; y1: number; hw: number; hd: number };
export const HOIST_SLOTS: readonly HoistSlot[] = [
  { rank: 1, cx: 0, y0: 1.95, y1: 4.0, hw: 1.3, hd: 0.55 },
  { rank: 2, cx: -2.45, y0: 1.85, y1: 3.65, hw: 0.95, hd: 0.55 },
  { rank: 3, cx: 2.45, y0: 1.85, y1: 3.65, hw: 0.95, hd: 0.55 },
];
/** 魚的本地 z（吊在頂樑那一面） */
export const HOIST_FISH_Z = 0.02;
/** 魚四周留的邊距（佔格子的比例） */
export const HOIST_MARGIN = 0.10;

/** 本地 (lx, lz) → 世界 (x, z) */
export function hoistToWorld(lx: number, lz: number): { x: number; z: number } {
  const s = Math.sin(HOIST.yaw), c = Math.cos(HOIST.yaw);
  return { x: HOIST.x + lx * c + lz * s, z: HOIST.z - lx * s + lz * c };
}

/**
 * 被吊架換掉的蚵串架範圍（世界座標）：只清掉這個矩形裡的竹架，兩端的蚵串架照舊。
 * x 看架列中心（兩排靠碼頭那側），z 看每根竹柱。
 */
export const HOIST_RACK_CLEAR = { xMin: -19.3, xMax: -16.6, zMin: -6.2, zMax: 6.2 } as const;
export const hoistClearsRack = (rowCenterX: number, poleZ: number) =>
  rowCenterX >= HOIST_RACK_CLEAR.xMin && rowCenterX <= HOIST_RACK_CLEAR.xMax
  && poleZ >= HOIST_RACK_CLEAR.zMin && poleZ <= HOIST_RACK_CLEAR.zMax;

/** 碰撞圓 [x, z, r]：兩根立柱、吊秤立柱，加上沿下橫檔一排（人不會穿過木牌） */
export function weighHoistObstacles(): [number, number, number][] {
  const out: [number, number, number][] = [];
  const add = (lx: number, lz: number, r: number) => { const p = hoistToWorld(lx, lz); out.push([p.x, p.z, r]); };
  const px = HOIST_DIM.postX;
  for (let lx = -px; lx <= px + 1e-6; lx += 0.9) add(lx, 0.1, 0.45);
  add(HOIST_DIM.scaleX, 0, 0.3);
  return out;
}
