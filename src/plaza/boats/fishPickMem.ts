/**
 * 記住上次用的釣竿／餌／假魚（本機 localStorage）。
 * 進釣魚模式時還原；換竿換餌時寫入。壞掉或沒存＝預設垂釣竿＋蚵仔肉／米諾。
 */
import { FISH, isLure, type Gear, type ItemKey, type BaitKey, type LureKey } from './fishLogic';

export const FISH_PICK_KEY = 'oyster-fish-pick';

export type FishPickMem = { rod: Gear; float: BaitKey; lure: LureKey };
export const FISH_PICK_DEF: FishPickMem = { rod: 'float', float: 'oyster', lure: 'minnow' };

const BAIT_KEYS = FISH.baits.map(b => b.k) as readonly BaitKey[];
const isBait = (k: string): k is BaitKey => (BAIT_KEYS as readonly string[]).includes(k);
const isGear = (k: string): k is Gear => k === 'float' || k === 'lure';

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void } | null | undefined;

/** 解析存檔；欄位壞掉的用預設補齊，整包壞掉＝null */
export function parseFishPick(raw: unknown): FishPickMem | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const rod = typeof o.rod === 'string' && isGear(o.rod) ? o.rod : FISH_PICK_DEF.rod;
  const float = typeof o.float === 'string' && isBait(o.float) ? o.float : FISH_PICK_DEF.float;
  const lure = typeof o.lure === 'string' && isLure(o.lure) ? o.lure : FISH_PICK_DEF.lure;
  return { rod, float, lure };
}

export function loadFishPick(st: Store): FishPickMem {
  try {
    const t = st?.getItem(FISH_PICK_KEY);
    if (!t) return { ...FISH_PICK_DEF };
    const m = parseFishPick(JSON.parse(t));
    return m ? { ...m } : { ...FISH_PICK_DEF };
  } catch {
    return { ...FISH_PICK_DEF };
  }
}

export function saveFishPick(st: Store, m: FishPickMem) {
  try {
    const rod = isGear(m.rod) ? m.rod : FISH_PICK_DEF.rod;
    const float = isBait(m.float) ? m.float : FISH_PICK_DEF.float;
    const lure = isLure(m.lure) ? m.lure : FISH_PICK_DEF.lure;
    st?.setItem(FISH_PICK_KEY, JSON.stringify({ rod, float, lure }));
  } catch { /* 無痕／滿了：不記 */ }
}

/** 從目前選取組出要存的物件（float／lure 各自記，切竿回來還在） */
export function fishPickSnapshot(rod: Gear, pick: Record<Gear, ItemKey>): FishPickMem {
  const float = isBait(pick.float) ? pick.float : FISH_PICK_DEF.float;
  const lure = isLure(pick.lure) ? pick.lure : FISH_PICK_DEF.lure;
  return { rod: isGear(rod) ? rod : FISH_PICK_DEF.rod, float, lure };
}
