/**
 * 漁獲展示板（t2265u）：步道東側沙地玩家自己決定要不要擺，每人最多一座，掛自己目前的最大漁獲。
 * 這裡是純邏輯＋狀態（擺放規則與伺服器 PlazaTrophies 同值）；3D 在 boats/fishTrophy.ts，連線在 hubClient.ts。
 * 舊伺服器進場回應沒有 trophies：不開沙地、不顯示按鈕，其他玩法照舊。
 */
import { SAND } from './promenade';
import { hallEnabled } from './aquaHall';
import { fmtKg } from '../meta/fishBoard';

/** 擺放位置：從站的位置沿面向前移（公尺）；跟伺服器 PlazaTrophies.Forward 同值 */
export const TROPHY_FORWARD = 0.9;
/** 兩座板心至少相距；跟伺服器 PlazaTrophies.MinGap 同值 */
export const TROPHY_GAP = 1.7;
/** 板心可放範圍（離沙地邊緣、缺口 0.4 m 以上，南北兩側）；跟伺服器 TrophySpotOk 同值 */
export const TROPHY_SPOT = { x0: -19.1, x1: -12.0, z0: 12.3, z1: 67.3 } as const;
/** 走近到這個距離內出現「查看」（板中心到人，公尺） */
export const TROPHY_NEAR = 2.2;
/** 碰撞半徑（板底座與立柱） */
export const TROPHY_R = 0.55;

export type TrophyBoard = {
  /** 玩家雜湊鍵（伺服器 Social.KeyOf） */
  k: string;
  nick: string;
  tag: string;
  x: number;
  z: number;
  yaw: number;
  /** 魚種 id；沒有紀錄是空字串 */
  sp: string;
  name: string;
  kg: number;
  placed: boolean;
};

export function normTrophy(e: any): TrophyBoard | null {
  if (!e || typeof e !== 'object') return null;
  const k = String(e.k ?? e.K ?? '');
  const x = Number(e.x ?? e.X), z = Number(e.z ?? e.Z), yaw = Number(e.yaw ?? e.Yaw ?? 0);
  if (!k || !Number.isFinite(x) || !Number.isFinite(z)) return null;
  const kg = Number(e.kg ?? e.Kg ?? 0);
  return {
    k,
    nick: String(e.nick ?? e.Nick ?? '').trim() || '剝蚵人',
    tag: String(e.tag ?? e.Tag ?? ''),
    x, z, yaw: Number.isFinite(yaw) ? yaw : 0,
    sp: String(e.sp ?? e.Sp ?? ''),
    name: String(e.name ?? e.Name ?? ''),
    kg: Number.isFinite(kg) && kg > 0 ? kg : 0,
    placed: (e.placed ?? e.Placed) !== false,
  };
}

/** 站在沙地上（可以擺板）：南北兩側，|z|≥12；跟伺服器 OnSandBoardArea 同值（伺服器另有 0.3 容差） */
export function onSandArea(x: number, z: number): boolean {
  const az = Math.abs(z);
  return x >= SAND.x0 && x <= SAND.x1 && az >= 12 && az <= 67.75;
}

/** 擺板位置：站的位置 + 面向 (-sin yaw, -cos yaw) 前 0.9 m */
export function trophySpotFrom(x: number, z: number, yaw: number) {
  return { x: x - Math.sin(yaw) * TROPHY_FORWARD, z: z - Math.cos(yaw) * TROPHY_FORWARD };
}

export function trophySpotOk(x: number, z: number): boolean {
  const az = Math.abs(z);
  return x >= TROPHY_SPOT.x0 && x <= TROPHY_SPOT.x1 && az >= TROPHY_SPOT.z0 && az <= TROPHY_SPOT.z1;
}

/** 這個位置離別人的板太近（自己的不算：每人一座，會先被「已經有了」擋下） */
export function trophyTooClose(x: number, z: number, boards: Iterable<TrophyBoard>, selfK = ''): boolean {
  for (const b of boards) {
    if (!b.placed || b.k === selfK) continue;
    const dx = x - b.x, dz = z - b.z;
    if (dx * dx + dz * dz < TROPHY_GAP * TROPHY_GAP) return true;
  }
  return false;
}

/** 站在 (x,z) 面向 yaw，能不能擺：ok／已經有了／不在沙地／位置出界／太近 */
export type PlaceCheck = 'ok' | 'already' | 'not_sand' | 'bounds' | 'too_close';
export function checkPlace(x: number, z: number, yaw: number, boards: Iterable<TrophyBoard>, myK: string): PlaceCheck {
  const list = [...boards];
  if (myK && list.some(b => b.placed && b.k === myK)) return 'already';
  if (!onSandArea(x, z) || (hallEnabled() && z < 0)) return 'not_sand';
  const s = trophySpotFrom(x, z, yaw);
  if (!trophySpotOk(s.x, s.z)) return 'bounds';
  if (trophyTooClose(s.x, s.z, list, myK)) return 'too_close';
  return 'ok';
}

/** 走近範圍內最近的板（任何人的都算；查看用） */
export function nearestBoard(x: number, z: number, boards: Iterable<TrophyBoard>, r = TROPHY_NEAR): TrophyBoard | null {
  let best: TrophyBoard | null = null, bd = r * r;
  for (const b of boards) {
    if (!b.placed) continue;
    const dx = x - b.x, dz = z - b.z, d = dx * dx + dz * dz;
    if (d <= bd) { bd = d; best = b; }
  }
  return best;
}

/** 牌子上的字：暱稱、魚名與公斤；沒有紀錄寫「還沒有紀錄」 */
export function trophyLines(b: TrophyBoard): string[] {
  if (!b.sp && !b.name && !(b.kg > 0)) return [b.nick, '還沒有紀錄'];
  return [b.nick, `${b.name || '魚'}  ${fmtKg(b.kg)} kg`];
}

/** 「查看」跳出的一句話 */
export function trophyViewText(b: TrophyBoard, mine = false): string {
  const who = mine ? '你' : b.nick;
  if (!b.sp && !b.name && !(b.kg > 0)) return `${who}的展示板：還沒有紀錄`;
  return `${who}的最大漁獲：${b.name || '魚'}  ${fmtKg(b.kg)} kg`;
}

export type TrophyAction = { view: TrophyBoard | null; remove: TrophyBoard | null; place: boolean };
/**
 * 目前位置該出現哪些按鈕：
 * - 查看：走近任何一座板；撤除：走近的是自己的板；
 * - 擺展示板：站在沙地上、自己還沒有板（附近有別人的板時仍可擺，只要位置不重疊）。
 */
export function trophyActions(x: number, z: number, boards: Iterable<TrophyBoard>, myK: string): TrophyAction {
  const list = [...boards];
  const near = nearestBoard(x, z, list);
  const mine = near && myK && near.k === myK ? near : null;
  const has = !!myK && list.some(b => b.placed && b.k === myK);
  return { view: near, remove: mine, place: !has && onSandArea(x, z) && !(hallEnabled() && z < 0) };
}

// ---------- 狀態 ----------
const boards = new Map<string, TrophyBoard>();
let myKey = '';
let enabled = false;
const listeners = new Set<() => void>();
const emit = () => { for (const fn of listeners) { try { fn(); } catch { /* */ } } };

export const trophyEnabled = () => enabled;
export const trophyMyKey = () => myKey;
export const trophyList = (): TrophyBoard[] => [...boards.values()];
export const trophyMine = (): TrophyBoard | null => (myKey ? boards.get(myKey) ?? null : null);
export function onTrophyChange(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }

/** 進場／重連：整份覆蓋（伺服器回 trophies 才算新伺服器，沙地才開） */
export function setTrophies(list: unknown[], me: string) {
  boards.clear();
  for (const e of list) { const b = normTrophy(e); if (b && b.placed) boards.set(b.k, b); }
  myKey = me || '';
  enabled = true;
  emit();
}

/** 有人擺／撤（placed=false 是撤除） */
export function upsertTrophy(e: unknown) {
  const b = normTrophy(e);
  if (!b) return;
  if (b.placed) boards.set(b.k, b); else boards.delete(b.k);
  emit();
}

export function setTrophyMe(k: string) { if (k) { myKey = k; emit(); } }

export function resetTrophies() {
  boards.clear(); myKey = ''; enabled = false;
  emit();
}

/** 碰撞圓：每座板一個 */
export function trophyBoardObstacles(): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const b of boards.values()) out.push([b.x, b.z, TROPHY_R]);
  return out;
}
