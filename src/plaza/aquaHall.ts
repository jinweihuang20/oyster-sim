/**
 * 北側水族館：長廊兩側展示缸。玩家選一座，一直佔到自己撤掉。
 * 牆、門和缸的碰撞跟外觀用同一組開口；走路範圍仍是北側沙地。
 * 伺服器 PlazaAquaHall.cs 用同一組槽位。
 */
import { SAND } from './promenade';

export const HALL = {
  x0: SAND.x0,
  x1: SAND.x1,
  /** 北端、南端（南端朝廣場） */
  z0: -67.4,
  z1: -14.6,
  slotsPerSide: 14,
  /** 原本每側 8 座。已佔的缸留著舊槽號，多出來的缸接在後面。 */
  oldSlotsPerSide: 8,
  /** 走近展示缸的距離（公尺）。長廊中線離兩側站位 1.8，要比這個小。 */
  near: 1.25,
  /** 西側門口半寬，對準沙地缺口；南側正門半寬 */
  doorHalf: 1.2,
  southHalf: 1.35,
  wallR: 0.28,
  tankR: 0.5,
} as const;

/** 水族館門口：西側三個缺口、南側正門。外觀與碰撞共用。 */
export const HALL_GATES = [-17, -44, -62] as const;

export type HallFish = { sp: string; kg: number; gold: boolean };
export type HallSlot = { slot: number; k: string; nick: string; tag: string; fish: HallFish[]; fishCount: number };

export type HallTank = {
  slot: number;
  /** 缸心 */
  x: number;
  z: number;
  /** 人站在長廊上看這座缸的位置 */
  standX: number;
  standZ: number;
  side: 'west' | 'east';
};

/** 展示缸避開西側門口，門洞前面留出走道。 */
const TANK_Z = (() => {
  const clear = HALL.doorHalf + 1.2;
  const bands: [number, number, number][] = [
    [HALL.z0 + 1.35, HALL_GATES[2] - clear, 1],
    [HALL_GATES[2] + clear, HALL_GATES[1] - clear, 5],
    [HALL_GATES[1] + clear, HALL_GATES[0] - clear, 8],
  ];
  const zs: number[] = [];
  for (const [a, b, n] of bands) {
    const step = (b - a) / n;
    for (let i = 0; i < n; i++) zs.push(a + (i + 0.5) * step);
  }
  return zs;
})();

/** 舊槽 0～7 在西側、8～15 在東側，各佔靠北的 8 個位置。新增的西側是 16～21，東側是 22～27。 */
export function hallSlotAt(side: 'west' | 'east', index: number): number {
  if (index < HALL.oldSlotsPerSide) return side === 'west' ? index : index + HALL.oldSlotsPerSide;
  const extra = index - HALL.oldSlotsPerSide;
  return side === 'west' ? HALL.oldSlotsPerSide * 2 + extra : HALL.oldSlotsPerSide * 2 + (HALL.slotsPerSide - HALL.oldSlotsPerSide) + extra;
}

const tanks: HallTank[] = (() => {
  const out: HallTank[] = [];
  for (let i = 0; i < HALL.slotsPerSide; i++) {
    const z = TANK_Z[i];
    out.push({ slot: hallSlotAt('west', i), x: HALL.x0 + 0.7, z, standX: HALL.x0 + 2.15, standZ: z, side: 'west' });
    out.push({ slot: hallSlotAt('east', i), x: HALL.x1 - 0.7, z, standX: HALL.x1 - 2.15, standZ: z, side: 'east' });
  }
  return out;
})();

export const hallTanks = (): readonly HallTank[] => tanks;

export function hallTank(slot: number): HallTank | null {
  return tanks.find(t => t.slot === slot) ?? null;
}

/** 走近範圍內最近的展示缸 */
export function nearestHallTank(x: number, z: number, r: number = HALL.near): HallTank | null {
  let best: HallTank | null = null, bd = r * r;
  for (const t of tanks) {
    const dx = x - t.standX, dz = z - t.standZ, d = dx * dx + dz * dz;
    if (d <= bd) { bd = d; best = t; }
  }
  return best;
}

export function normHallFish(o: unknown): HallFish | null {
  if (!o || typeof o !== 'object') return null;
  const g = o as Record<string, unknown>;
  const sp = String(g.sp ?? g.Sp ?? '');
  if (!sp) return null;
  const kg = Number(g.kg ?? g.Kg);
  return { sp, kg: Number.isFinite(kg) ? kg : 0, gold: g.gold === true || g.Gold === true };
}

export function normHallSlot(o: unknown): HallSlot | null {
  if (!o || typeof o !== 'object') return null;
  const g = o as Record<string, unknown>;
  const slot = Number(g.slot ?? g.Slot);
  if (!Number.isInteger(slot) || slot < 0 || slot >= HALL.slotsPerSide * 2) return null;
  const fishRaw = g.fish ?? g.Fish;
  const fish = Array.isArray(fishRaw) ? fishRaw.map(normHallFish).filter((f): f is HallFish => !!f).slice(0, 8) : [];
  const rawCount = Number(g.fishCount ?? g.FishCount);
  const fishCount = Number.isFinite(rawCount) && rawCount >= 0 ? Math.floor(rawCount) : fish.length;
  return {
    slot,
    k: String(g.k ?? g.K ?? ''),
    nick: String(g.nick ?? g.Nick ?? '剝蚵人'),
    tag: String(g.tag ?? g.Tag ?? ''),
    fish,
    fishCount,
  };
}

let enabled = false;
let myKey = '';
const slots = new Map<number, HallSlot>();
const listeners = new Set<() => void>();
const emit = () => { for (const fn of listeners) { try { fn(); } catch { /* */ } } };

export const hallEnabled = () => enabled;
export const hallMyKey = () => myKey;
export const hallList = (): HallSlot[] => [...slots.values()];
export function hallSlotOf(slot: number) { return slots.get(slot) ?? null; }
export function hallMine(): HallSlot | null {
  if (!myKey) return null;
  for (const s of slots.values()) if (s.k === myKey) return s;
  return null;
}
export function onHallChange(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }

export function setHall(list: unknown[], me: string) {
  slots.clear();
  for (const e of list) {
    const s = normHallSlot(e);
    if (s && s.k) slots.set(s.slot, s);
  }
  myKey = me || '';
  enabled = true;
  emit();
}

export function upsertHall(e: unknown) {
  const g = e && typeof e === 'object' ? e as Record<string, unknown> : null;
  const slot = Number(g?.slot ?? g?.Slot);
  if (!Number.isInteger(slot)) return;
  const k = String(g?.k ?? g?.K ?? '');
  if (!k) { slots.delete(slot); emit(); return; }
  const s = normHallSlot(e);
  if (s) slots.set(s.slot, s);
  emit();
}

export function resetHall() {
  enabled = false; myKey = ''; slots.clear(); emit();
}

function pushSeg(out: [number, number, number][], x0: number, z0: number, x1: number, z1: number, r: number) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.15) return;
  const n = Math.max(1, Math.ceil(len / 0.42));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, r]);
  }
}

/** 館開著才擋路。門口留空，長廊和缸前站位都走得進去。 */
export function hallObstacles(): [number, number, number][] {
  if (!enabled) return [];
  const out: [number, number, number][] = [];
  const wx = HALL.x0 + 0.18, ex = HALL.x1 - 0.18;
  const gates = [...HALL_GATES].sort((a, b) => a - b);
  let cursor = HALL.z0;
  for (const g of gates) {
    pushSeg(out, wx, cursor, wx, g - HALL.doorHalf, HALL.wallR);
    cursor = g + HALL.doorHalf;
  }
  pushSeg(out, wx, cursor, wx, HALL.z1, HALL.wallR);
  pushSeg(out, ex, HALL.z0, ex, HALL.z1, HALL.wallR);
  pushSeg(out, HALL.x0, HALL.z0 + 0.18, HALL.x1, HALL.z0 + 0.18, HALL.wallR);
  const cx = (HALL.x0 + HALL.x1) / 2;
  pushSeg(out, HALL.x0, HALL.z1 - 0.18, cx - HALL.southHalf, HALL.z1 - 0.18, HALL.wallR);
  pushSeg(out, cx + HALL.southHalf, HALL.z1 - 0.18, HALL.x1, HALL.z1 - 0.18, HALL.wallR);
  for (const t of tanks) {
    out.push([t.x, t.z - 0.7, HALL.tankR]);
    out.push([t.x, t.z, HALL.tankR]);
    out.push([t.x, t.z + 0.7, HALL.tankR]);
  }
  return out;
}

/** 這一點會不會被牆或展示缸擋住（含走路半徑） */
export function hallBlocked(x: number, z: number, pad = 0.2): boolean {
  for (const [ox, oz, r] of hallObstacles()) {
    const dx = x - ox, dz = z - oz;
    if (dx * dx + dz * dz < (r + pad) * (r + pad)) return true;
  }
  return false;
}
