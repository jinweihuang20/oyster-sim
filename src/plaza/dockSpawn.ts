/**
 * 主選單「釣魚」：進廣場直接站到西側碼頭棧橋上、面向大海（純邏輯，不碰 three.js／DOM）。
 * 棧橋從岸線 PB.pierX0（-24）往西伸到 PB.pierX1（-40），寬 ±PB.pierHalfW；
 * 走路夾限（session pierWalkClamp）只准站在 |z| ≤ pierHalfW − 0.3、x ≥ pierX1 + 0.35。
 * yaw 跟走路同一套：前進向量 = (-sin yaw, -cos yaw)，yaw = π/2 → 朝 -x（西邊外海）。
 */
import { PB } from './boats/boatLogic';

/** 站位範圍：棧橋最西端（離端點 0.6～1.8 m），正前方就是外海，往前拋不會打到棧橋 */
export const DOCK_SPAWN = {
  x0: PB.pierX1 + 0.6,
  x1: PB.pierX1 + 1.8,
  halfZ: 0.6,
  /** 面向西邊外海 */
  yaw: Math.PI / 2,
} as const;

/** 碼頭站位：在棧橋端隨機挑一點（多人同時按不會疊在一起），面向大海 */
export function plazaDockSpawn(rng: () => number = Math.random): { x: number; z: number; yaw: number } {
  const r1 = Math.min(1, Math.max(0, rng())), r2 = Math.min(1, Math.max(0, rng()));
  const x = DOCK_SPAWN.x0 + r1 * (DOCK_SPAWN.x1 - DOCK_SPAWN.x0);
  const z = (r2 * 2 - 1) * DOCK_SPAWN.halfZ;
  return { x, z, yaw: DOCK_SPAWN.yaw };
}
