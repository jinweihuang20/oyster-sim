/**
 * 水族箱魚的習性與空間限制（純邏輯，可在測試裡跑）。
 * 底棲貼沙、小魚成群、巨物慢轉大彎；所有魚避開玻璃、不穿出缸外，大魚不穿過岩石。
 */
import { TANK, swimBox, swimSpeed, type AquaFish, type TankDims } from './aquaLogic';

/** 水面略低於缸頂（跟 3D 水體同一高度） */
export const WATER_TOP = TANK.h - 0.16;

/** 缸內石頭（xz 與半徑；跟 aqua3d 擺的位置一致） */
export const TANK_ROCKS: ReadonlyArray<{ x: number; z: number; r: number }> = [
  { x: -4.6, z: -2.2, r: 0.72 }, { x: -3.9, z: -2.5, r: 0.45 }, { x: 4.2, z: -2.1, r: 0.85 },
  { x: 1.2, z: -2.6, r: 0.4 }, { x: 5.2, z: 1.8, r: 0.36 },
];

/** 打氣石位置（左後角） */
export const AIR_STONE = { x: -5.15, z: -2.55, y: TANK.sand + 0.08 } as const;

const BENTHIC = new Set([
  'hata', 'torahata', 'tamakai', 'kue', 'nanyouhata', 'akahata',
  'hirame', 'ei', 'tako', 'gusoku', 'hamo', 'ishidai', 'amadai',
]);

export type Habit = 'benthic' | 'giant' | 'school' | 'cruise';

/** 底棲：石斑、比目、魟（不含鬼蝠魟）、章魚、具足蟲、海鰻、石鯛等 */
export const isBenthic = (sp: string) => BENTHIC.has(sp);

export function habitOf(f: Pick<AquaFish, 'sp' | 'tier' | 'kg'>): Habit {
  if (isBenthic(f.sp)) return 'benthic';
  if (f.tier >= 3) return 'giant';
  if (f.tier === 0) return 'school';
  return 'cruise';
}

export function habitYRange(habit: Habit, len: number, t: TankDims = TANK) {
  const b = swimBox(len, t);
  const top = Math.min(b.y1, t.h - 0.16 - Math.max(0.12, len * 0.15));
  if (habit === 'benthic') {
    const y0 = t.sand + Math.max(0.05, len * 0.14);
    return { y0, y1: y0 + Math.max(0.1, len * 0.22) };
  }
  if (habit === 'giant') return { y0: b.y0, y1: top };
  if (habit === 'school') return { y0: b.y0 + (top - b.y0) * 0.15, y1: top };
  return { y0: b.y0, y1: top };
}

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

/** 把位置夾在缸內（含身長邊距）；底棲限制在沙地附近 */
export function clampInTank(p: { x: number; y: number; z: number }, len: number, habit: Habit, t: TankDims = TANK) {
  const b = swimBox(len, t), y = habitYRange(habit, len, t);
  return { x: clamp(p.x, -b.hx, b.hx), y: clamp(p.y, y.y0, y.y1), z: clamp(p.z, -b.hz, b.hz) };
}

/**
 * 大魚（身長 ≥ 0.55 m）被岩石推開；小魚可從縫鑽過。
 * 只在水平面推（不把底棲魚抬離沙地）。
 */
export function pushOutRocks(p: { x: number; y: number; z: number }, len: number, rocks: ReadonlyArray<{ x: number; z: number; r: number }> = TANK_ROCKS) {
  if (len < 0.55) return p;
  let { x, y, z } = p;
  const need = len * 0.35;
  for (const r of rocks) {
    const dx = x - r.x, dz = z - r.z, d = Math.hypot(dx, dz), min = r.r + need;
    if (d < min) {
      const nx = d < 1e-4 ? 1 : dx / d;
      const nz = d < 1e-4 ? 0 : dz / d;
      x = r.x + nx * min;
      z = r.z + nz * min;
    }
  }
  return { x, y, z };
}

/** 靠近玻璃時把朝牆的速度削掉，避免撞上再彈 */
export function steerOffGlass(p: { x: number; y: number; z: number }, v: { x: number; y: number; z: number }, len: number, habit: Habit, t: TankDims = TANK) {
  const b = swimBox(len, t), y = habitYRange(habit, len, t);
  const margin = Math.max(0.25, len * 0.35);
  const out = { ...v };
  const soft = (pos: number, lim: number, vel: number) => {
    const room = lim - Math.abs(pos);
    if (room >= margin) return vel;
    const into = pos > 0 ? vel : -vel;
    if (into <= 0) return vel;
    const k = Math.max(0, room / margin);
    const n = vel * k;
    return pos > 0 ? Math.min(vel, n) : Math.max(vel, -Math.abs(n));
  };
  out.x = soft(p.x, b.hx, v.x);
  out.z = soft(p.z, b.hz, v.z);
  out.y = soft(p.y - (y.y0 + y.y1) / 2, (y.y1 - y.y0) / 2, v.y);
  return out;
}

export function habitSpeed(habit: Habit, len: number, hungerK = 1) {
  const base = swimSpeed(len, hungerK);
  if (habit === 'giant') return base * 0.62;
  if (habit === 'benthic') return base * 0.55;
  if (habit === 'school') return base * 1.08;
  return base;
}

/** 轉向有多快：巨物轉大彎（小）、底棲中等、小魚較靈活 */
export const habitTurn = (habit: Habit) => habit === 'giant' ? 0.85 : habit === 'benthic' ? 1.4 : habit === 'school' ? 2.6 : 2.0;

export type Vec3 = { x: number; y: number; z: number };

/** 簡單 boids：靠近同種／同為成群的夥伴（分離、靠攏、對齊）。加速度很小，不會把魚推出缸。 */
export function schoolSteer(self: Vec3, mates: ReadonlyArray<Vec3 & { vx: number; vz: number }>, sep = 0.55): Vec3 {
  let ax = 0, ay = 0, az = 0, n = 0, cx = 0, cy = 0, cz = 0, avx = 0, avz = 0;
  for (const m of mates) {
    const dx = self.x - m.x, dy = self.y - m.y, dz = self.z - m.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 0.04 || d > 2.8) continue;
    n++; cx += m.x; cy += m.y; cz += m.z; avx += m.vx; avz += m.vz;
    if (d < sep) { const k = (sep - d) / d; ax += dx * k; ay += dy * k * 0.4; az += dz * k; }
  }
  if (!n) return { x: 0, y: 0, z: 0 };
  ax += (cx / n - self.x) * 0.35 + avx / n * 0.2;
  ay += (cy / n - self.y) * 0.2;
  az += (cz / n - self.z) * 0.35 + avz / n * 0.2;
  return { x: ax, y: ay, z: az };
}

/** 沙地上魚影：離沙越近越清楚、越大略跟身長成正比 */
export function sandShadow(y: number, len: number) {
  const h = Math.max(0, y - TANK.sand);
  const fade = Math.max(0, 1 - h / Math.max(0.7, len * 2.2));
  return { opacity: 0.06 + fade * 0.34, scale: len * (0.45 + fade * 0.25) };
}

export type FoodBit = { x: number; y: number; z: number; vy: number; eaten: boolean };

/** 餵料從水面慢慢沉；沉到沙上就停 */
export function stepFood(f: FoodBit, dt: number, floorY = TANK.sand + 0.04, waterTop = WATER_TOP): FoodBit {
  if (f.eaten) return f;
  const y = Math.max(floorY, f.y + f.vy * dt);
  return { ...f, y, vy: y <= floorY ? 0 : f.vy };
}

/** 魚往最近一顆還沒被吃掉、距離夠近的餵料游（回目標點；沒有則 null） */
export function foodTarget(p: Vec3, foods: readonly FoodBit[], reach = 1.8): Vec3 | null {
  let best: FoodBit | null = null, bd = reach;
  for (const f of foods) {
    if (f.eaten) continue;
    const d = Math.hypot(p.x - f.x, p.y - f.y, p.z - f.z);
    if (d < bd) { bd = d; best = f; }
  }
  return best ? { x: best.x, y: best.y, z: best.z } : null;
}

export const foodEaten = (p: Vec3, f: FoodBit, r = 0.22) => !f.eaten && Math.hypot(p.x - f.x, p.y - f.y, p.z - f.z) < r;
