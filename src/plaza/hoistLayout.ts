/**
 * 漁港過磅吊架（門樓式巨物展示）：純座標與規格，不碰 three／DOM。
 * 吊架 3D（boats/weighHoist.ts）、碰撞（session.ts）共用同一份數字。
 *
 * 位置：南側海堤步道入口、靠海側白色欄杆外側（消波塊那一側）。
 * 判斷依據：promenade.ts 寫明南側步道從廣場南緣 PROM.z0＝11.5 接到海堤盡頭，
 * 海側欄杆在 PROM.seaX＝-24（promenadeGeo 從 z0+0.05 一路拉到盡頭）。
 * 步道本身只有約 3.8 m 寬，門樓不再橫跨通道，改靠欄杆、正面朝步道（世界 +X，走進來的人往海看就看到正面）。
 *
 * 本地座標：原點在底座中心；+Z 是正面（朝步道）；+X 是站在正面看過去的右邊（往北、往入口）；Y 向上。
 * 旋轉 yaw 後，本地 +Z 對到世界 +X，本地 +X 對到世界 -Z。
 * 只有兩根立柱有碰撞，都在欄杆外側，不擋步道、不把人推出欄杆外。
 */
import { PROM } from './promenade';

export const HOIST = { x: -24.40, z: 16.8, y: PROM.pathY, yaw: Math.PI / 2 } as const;

/** 步道欄杆扶手頂（相對步道地面 PROM.pathY）；門樓不再跨通道，魚／橫額只要高過扶手、好看就好 */
export const HOIST_RAIL_TOP = 0.95;

/** 吊架本體尺寸（公尺；比跨在泥地通道時略縮，才靠得住欄杆、不伸出入口） */
export const HOIST_DIM = {
  /** 兩根立柱的本地 x（對稱） */
  postX: 3.5,
  postH: 4.2,
  postT: 0.24,
  /** 頂樑中心高度與厚度 */
  beamY: 3.95,
  beamT: 0.26,
  /** 頂樑下方大橫額（一條、三格） */
  bannerW: 6.4,
  bannerH: 1.05,
  /** 橫額下緣高度（相對步道地面；高過欄杆扶手） */
  bannerY0: 1.20,
  /** 橫額木板厚度（沿本地 z） */
  bannerT: 0.06,
  /** 吊秤立柱本地 x（負＝觀看者左邊＝世界南，遠離入口） */
  scaleX: -5.15,
} as const;

/** 頂樑下緣、橫額上緣／下緣：魚掛在頂樑與橫額之間 */
export const HOIST_BEAM_BOTTOM = HOIST_DIM.beamY - HOIST_DIM.beamT / 2;
export const HOIST_BANNER_TOP = HOIST_DIM.bannerY0 + HOIST_DIM.bannerH;
export const HOIST_BANNER_BOTTOM = HOIST_DIM.bannerY0;
/** 橫額貼圖面：稍微貼在木板兩外側（+Z 步道、−Z 海） */
export const HOIST_BANNER_FACE_Z = HOIST_DIM.bannerT / 2 + 0.008;
/** 橫額貼圖解析度（要夠大，幾步外也看得清） */
export const HOIST_BANNER_TEX = { w: 4096, h: 512 } as const;

/** 魚的位置格（本地座標）。第一名在中間、掛得最高、格子最大；二、三名在左右，對準橫額那一格 */
export type HoistSlot = { rank: 1 | 2 | 3; cx: number; y0: number; y1: number; hw: number; hd: number };
const cell = HOIST_DIM.bannerW / 3;
export const HOIST_SLOTS: readonly HoistSlot[] = [
  { rank: 1, cx: 0, y0: 2.38, y1: 3.68, hw: 1.05, hd: 0.45 },
  { rank: 2, cx: -cell, y0: 2.32, y1: 3.42, hw: 0.85, hd: 0.45 },
  { rank: 3, cx: cell, y0: 2.32, y1: 3.42, hw: 0.85, hd: 0.45 },
];
/** 魚的本地 z（吊在門樓中線，略靠正面） */
export const HOIST_FISH_Z = 0.02;
/** 魚四周留的邊距（佔格子的比例） */
export const HOIST_MARGIN = 0.10;

/** 鐵鉤（部分圓環）半徑與管徑，用來算鉤子最低點 */
export const HOIST_HOOK_R = 0.1;
export const HOIST_HOOK_TUBE = 0.022;

/** 鐵鍊長度與鐵鉤位置：從頂樑下緣垂到魚的頂點（沒魚就垂到格子上緣） */
export function hoistChainHang(fishTopY: number): { len: number; hookY: number; hookBottom: number } {
  const len = Math.max(0.08, HOIST_BEAM_BOTTOM - fishTopY - 0.1);
  const hookY = HOIST_BEAM_BOTTOM - len - 0.02;
  const hookBottom = hookY - (HOIST_HOOK_R + HOIST_HOOK_TUBE);
  return { len, hookY, hookBottom };
}

export type HoistBannerSide = 'plaza' | 'dock';

/** 橫額兩面：各用一片正面朝外的面（不要 DoubleSide，文字才不會鏡像） */
export function hoistBannerFaces(): { plaza: { z: number; rotY: number }; dock: { z: number; rotY: number } } {
  return {
    plaza: { z: HOIST_BANNER_FACE_Z, rotY: 0 },
    dock: { z: -HOIST_BANNER_FACE_Z, rotY: Math.PI },
  };
}

/**
 * 某一面從觀看者左邊到右邊的名次。
 * 中間永遠是第一名。步道那面（plaza）觀看者面對正面，左邊是本地 −X＝第二名；
 * 海那面轉了 180 度，觀看者左邊變成本地 +X，是第三名。
 */
export function hoistBannerRankOrder(side: HoistBannerSide): readonly [1 | 2 | 3, 1 | 2 | 3, 1 | 2 | 3] {
  return side === 'plaza' ? [2, 1, 3] : [3, 1, 2];
}

/**
 * 某一面、從觀看者左邊數來第幾格（0、1、2）的格子中心，在吊架本地座標的 x。
 * 由這一面的旋轉算出（貼圖左邊＝平面本地 −X），不查魚的位置，才能拿去跟魚對。
 */
export function hoistBannerCellLocalX(side: HoistBannerSide, cellFromLeft: 0 | 1 | 2): number {
  const planeLocalX = (cellFromLeft - 1) * (HOIST_DIM.bannerW / 3);
  return planeLocalX * Math.cos(hoistBannerFaces()[side].rotY);
}

/** 某一面某一格中心的世界座標，以及這格要寫的名次 */
export function hoistBannerCellWorld(side: HoistBannerSide, cellFromLeft: 0 | 1 | 2): { x: number; z: number; rank: 1 | 2 | 3 } {
  const p = hoistToWorld(hoistBannerCellLocalX(side, cellFromLeft), hoistBannerFaces()[side].z);
  return { x: p.x, z: p.z, rank: hoistBannerRankOrder(side)[cellFromLeft] };
}

/** 本地 (lx, lz) → 世界 (x, z) */
export function hoistToWorld(lx: number, lz: number): { x: number; z: number } {
  const s = Math.sin(HOIST.yaw), c = Math.cos(HOIST.yaw);
  return { x: HOIST.x + lx * c + lz * s, z: HOIST.z - lx * s + lz * c };
}

/** 立柱碰撞圓半徑；走路另外還有 0.2 公尺的人半徑（見 walkSeat） */
export const HOIST_OBS_R = 0.28;
/** 走路推出障礙圓時加的人半徑，跟 src/world/walkSeat.ts 一致 */
export const HOIST_WALK_PAD = 0.2;
/** 兩柱內側之間的幾何淨寬（不含碰撞；這座門樓不橫跨步道，人從旁邊走） */
export function hoistInnerWidth(): number {
  return 2 * HOIST_DIM.postX - HOIST_DIM.postT;
}

/** 碰撞圓 [x, z, r]：只有兩根立柱各一個小圓，都在欄杆外側 */
export function weighHoistObstacles(): [number, number, number][] {
  const out: [number, number, number][] = [];
  const add = (lx: number, lz: number, r: number) => { const p = hoistToWorld(lx, lz); out.push([p.x, p.z, r]); };
  add(-HOIST_DIM.postX, 0, HOIST_OBS_R);
  add(HOIST_DIM.postX, 0, HOIST_OBS_R);
  return out;
}
