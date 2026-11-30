/**
 * 東石壽島地標「壽島馬桶」：白色蹲式馬桶放在一塊舊水泥塊上，立在海邊（純邏輯，不碰 three.js）。
 *
 * 世界單位＝公尺；北＝-Z、西＝-X（地圖「北 ↑ 碼頭」、棧橋往西伸進海）。
 * 位置：碼頭棧橋西端（PB.pierX1＝-40, z＝0，「碼頭釣魚」站的地方）往西北 50 m：
 *   (-40 - 50/√2, -50/√2) ≈ (-75.4, -35.4)。在海面範圍內（x -140～-25、z ±75），
 *   離沙洲（-132, 0）約 67 m、離北側海堤觀景台（x ≥ -27.6）約 48 m，煙火在 x ≤ -175，都不重疊。
 * 只是外觀（伺服器沒有碰撞，船／游泳會穿過去），所以只放在空曠海面。
 */
import { PB } from './boats/boatLogic';

const D = 50 / Math.SQRT2;
export const TOILET_MARK = {
  name: '壽島馬桶',
  /** 水泥塊中心（世界 xz） */
  x: Math.round((PB.pierX1 - D) * 100) / 100,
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
} as const;

/** 到地標邊緣的水平距離（霧裁用） */
export const toiletFogDist = (x: number, z: number) => Math.max(0, Math.hypot(x - TOILET_MARK.x, z - TOILET_MARK.z) - TOILET_MARK.r * TOILET_MARK.scale);
/** 夠近就提示名字 */
export const toiletNear = (x: number, z: number) => Math.hypot(x - TOILET_MARK.x, z - TOILET_MARK.z) <= TOILET_MARK.hintR;
