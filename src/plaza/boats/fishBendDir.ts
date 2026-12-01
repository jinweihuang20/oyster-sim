/**
 * 竿子往魚的方向彎（t2246u）：純數值、不配置（可測試）。
 * 竿子座標：竿身沿 +Y、原本只往 -Z（掛線那面）彎。這裡把「彎的那個面」繞竿身轉到線拉的方向：
 * 線從（沒彎的）竿尖到線頭的向量 v（竿子座標），去掉沿竿身（Y）的分量，剩下的水平方向 (x, z) 就是竿尖該被拉去的方向。
 * 魚往左衝＝竿尖往左彎；魚在正下方／很遠的前方＝跟本來一樣往前下彎（-Z）。
 */
export type BendAim = { x: number; z: number; w: number };
export const newBendAim = (): BendAim => ({ x: 0, z: -1, w: 0 });
/** 沒有線／線太靠近竿軸時的預設彎向（跟以前一樣往 -Z） */
export const BEND_DEFAULT = { x: 0, z: -1 } as const;
/** 跟得多快（1/秒）：魚繞著竿子衝時彎向平順跟著走，不抖 */
export const BEND_DIR_RATE = 9;
const ss = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * v＝竿尖指向線頭的向量（竿子座標）。out.x／out.z＝單位水平方向、out.w＝可信度 0～1：
 * 線幾乎順著竿軸（垂直分量太小，方向不穩）或線頭貼在竿尖（太近）就淡回預設。
 */
export function bendAimFrom(vx: number, vy: number, vz: number, out: BendAim = newBendAim()): BendAim {
  const perp = Math.hypot(vx, vz), len = Math.hypot(vx, vy, vz);
  if (perp < 1e-6 || len < 1e-6) { out.x = BEND_DEFAULT.x; out.z = BEND_DEFAULT.z; out.w = 0; return out; }
  out.x = vx / perp; out.z = vz / perp;
  out.w = ss(0.12, 0.4, perp / len) * ss(0.25, 1.0, len);
  return out;
}

/** 平滑的彎向（水平向量，長度不一定是 1） */
export type BendDirSt = { x: number; z: number };
export const newBendDir = (): BendDirSt => ({ x: BEND_DEFAULT.x, z: BEND_DEFAULT.z });
/** 往目標方向（依可信度混進預設）平滑走一步 */
export function stepBendDir(s: BendDirSt, aim: BendAim, dt: number): BendDirSt {
  const tx = BEND_DEFAULT.x + (aim.x - BEND_DEFAULT.x) * aim.w, tz = BEND_DEFAULT.z + (aim.z - BEND_DEFAULT.z) * aim.w;
  const k = 1 - Math.exp(-BEND_DIR_RATE * Math.max(0, dt));
  s.x += (tx - s.x) * k; s.z += (tz - s.z) * k;
  return s;
}
/** 單位彎向（平滑向量太短＝預設） */
export function bendDirUnit(s: BendDirSt, out: { x: number; z: number } = { x: 0, z: 0 }) {
  const l = Math.hypot(s.x, s.z);
  if (l < 0.05) { out.x = BEND_DEFAULT.x; out.z = BEND_DEFAULT.z; } else { out.x = s.x / l; out.z = s.z / l; }
  return out;
}
/** 彎向轉成繞竿身的轉角 φ（弧度，0＝預設 -Z；轉的方式跟 THREE 繞 Y 軸一樣） */
export const bendPhi = (ux: number, uz: number) => Math.atan2(-ux, -uz);
/** 彎向換成單位方向（φ 的反運算）：(−sinφ, −cosφ) */
export const bendDirOfPhi = (phi: number, out: { x: number; z: number } = { x: 0, z: 0 }) => { out.x = -Math.sin(phi); out.z = -Math.cos(phi); return out; };
