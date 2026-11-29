/**
 * 廣場走路鏡頭的上下範圍（純邏輯）。
 * 第三人稱：上下滑改 tpPitch（鏡頭繞人的仰角）。以前只能 0.05～1.1（只能俯看），
 * 現在往下滑可以一路把鏡頭降到人後面低處、再抬頭看天空（看外海煙火），往上滑可以更接近正上方俯看。
 * 鏡頭高度不低於地面＋camFloor，不鑽進地板；抬頭的額外仰角上限跟船上一樣（BOAT_LOOK.max）。
 * 第一人稱：走路時可以往上看到 fpUp、往下 fpDown。
 */
import { BOAT_LOOK } from '../plaza/boats/boatLook';

export const PLAZA_LOOK = {
  /** tpPitch 範圍：負的＝抬頭看天 */
  tpMin: -0.6, tpMax: 1.25,
  /** 鏡頭繞人的實際仰角範圍（低於 0 一點點＝鏡頭在眼睛下方） */
  orbitElMin: -0.12, orbitElMax: 1.25,
  /** tpPitch 低於這個才開始抬頭 */
  lookUpStart: 0.05,
  /** 鏡頭離地最低（公尺） */
  camFloor: 0.4,
  /** 第一人稱走路：往上／往下（弧度） */
  fpUp: BOAT_LOOK.max, fpDown: -1.25,
} as const;

/** 抬頭額外仰角：tpMin 時剛好等於船上上限 */
const LOOK_UP_GAIN = BOAT_LOOK.max / (PLAZA_LOOK.lookUpStart - PLAZA_LOOK.tpMin);

export const clampTpPitch = (v: number) =>
  Number.isFinite(v) ? Math.max(PLAZA_LOOK.tpMin, Math.min(PLAZA_LOOK.tpMax, v)) : 0.41;

/** tpPitch → 鏡頭繞人的仰角 el、額外抬頭 lookUp（0＝跟以前一樣看人） */
export function plazaTpOrbit(tpPitch: number): { el: number; lookUp: number } {
  const p = clampTpPitch(tpPitch);
  const el = Math.max(PLAZA_LOOK.orbitElMin, Math.min(PLAZA_LOOK.orbitElMax, p));
  const lookUp = Math.min(BOAT_LOOK.max, Math.max(0, (PLAZA_LOOK.lookUpStart - p) * LOOK_UP_GAIN));
  return { el, lookUp };
}

/** 鏡頭高度：不低於地面＋camFloor */
export const plazaCamFloorY = (y: number, groundY: number) => Math.max(y, groundY + PLAZA_LOOK.camFloor);
