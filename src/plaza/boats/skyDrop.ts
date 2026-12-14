/**
 * 巨物天降（純邏輯，不碰 three／DOM）：伺服器 SkyDropState／SkyDropWarn／SkyDropStart／SkyDropCaught／SkyDropEnd 的資料正規化、
 * 頂端細條文字、落點圈何時出現、倒數秒數、船身碰圈判定、該不該送接魚、雷達標記樣式。
 * 時間：伺服器給的是「離現在幾毫秒」（startIn／endIn／landIn），收到時加上本機 Date.now() 換成本機時間，不受兩邊時鐘差影響。
 * 伺服器一次送整段排程（每條落點都在 drops 裡），雷達因此可以提前顯示；水面陰影圈仍只在落地前 5 秒才出現。
 */
import { PB, hullOffs } from './boatLogic';

export const SKY_DROP = {
  /** 水面陰影圈＋倒數：落地前幾毫秒出現 */
  ringShowMs: 5_000,
  /** 雷達：落地前幾毫秒開始標（下一條不管多久都標） */
  radarLeadMs: 15_000,
  /** 魚從天上掉下來的動畫長度（落地前這麼久才出現在空中） */
  fallMs: 1_200,
  /** 落地後多久內送接魚（伺服器容許 2.5 秒，留一點網路時間） */
  claimLateMs: 1_200,
  /** 落點圈半徑（伺服器沒給就用這個；同伺服器 SkyDropRingR） */
  ringR: 4,
  /** 魚從多高掉下來 */
  fallH: 26,
  /** 雷達最多標幾個落點（多的時候只留最快落地的這幾個） */
  radarMax: 8,
} as const;

export type SkyFishState = 'wait' | 'caught' | 'miss';
export type SkyFish = { id: number; landAt: number; x: number; z: number; sp: string; state: SkyFishState; by: string };
export type SkyDropState = { id: number; x: number; z: number; r: number; startAt: number; endAt: number; place: string; minutes: number; ringR: number; fish: SkyFish[] };
export type SkyDropEvtType = 'warn' | 'start' | 'caught' | 'end';

const num = (v: unknown, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const g = (o: any, k: string) => o?.[k] ?? o?.[k[0].toUpperCase() + k.slice(1)];

/** 伺服器的 SkyDropWire → 本機時間。格式不對＝null（舊伺服器、壞資料都不會丟例外） */
export function normSkyDrop(o: any, now: number): SkyDropState | null {
  if (!o || typeof o !== 'object') return null;
  const id = num(g(o, 'id'), -1); if (id <= 0) return null;
  const endIn = num(g(o, 'endIn'), NaN); if (!Number.isFinite(endIn)) return null;
  const list = Array.isArray(g(o, 'drops')) ? (g(o, 'drops') as any[]) : [];
  const fish: SkyFish[] = [];
  for (const f of list) {
    const fid = num(g(f, 'id'), -1); if (fid <= 0) continue;
    const st = String(g(f, 'state') ?? 'wait');
    fish.push({ id: fid, landAt: now + num(g(f, 'landIn')), x: num(g(f, 'x')), z: num(g(f, 'z')), sp: String(g(f, 'sp') ?? ''), state: st === 'caught' || st === 'miss' ? st : 'wait', by: String(g(f, 'by') ?? '') });
  }
  fish.sort((a, b) => a.landAt - b.landAt);
  const ringR = num(g(o, 'ringR'), SKY_DROP.ringR);
  return {
    id, x: num(g(o, 'x')), z: num(g(o, 'z')), r: num(g(o, 'r'), 14), startAt: now + num(g(o, 'startIn')), endAt: now + endIn,
    place: String(g(o, 'place') ?? ''), minutes: num(g(o, 'minutes')), ringR: ringR > 0 ? ringR : SKY_DROP.ringR, fish,
  };
}

export function skyPhaseAt(d: SkyDropState | null, now: number): 'warn' | 'on' | 'over' {
  if (!d || now >= d.endAt) return 'over';
  return now < d.startAt ? 'warn' : 'on';
}

/** 頂端細條（跟魚群湧現同一條）：預告「巨物快掉下來了」＋「60秒後開始」（預告只有 1 分鐘，一律用秒）；進行中「巨物天降！」＋「剩12分」（不到 1 分鐘「剩40秒」） */
export function skyHudSeg(d: SkyDropState | null, now: number): { desc: string; time: string } | null {
  const ph = skyPhaseAt(d, now);
  if (ph === 'over' || !d) return null;
  if (ph === 'warn') return { desc: '巨物快掉下來了', time: Math.max(0, Math.ceil((d.startAt - now) / 1000)) + '秒後開始' };
  return { desc: '巨物天降！', time: '剩' + skyRemainText(d.endAt - now) };
}
/** 剩餘時間：≥1 分鐘無條件進位到分，否則秒 */
export function skyRemainText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s >= 60 ? Math.ceil(s / 60) + '分' : s + '秒';
}
/** 細條整句（測試／除錯用）：「巨物天降！剩12分」 */
export function skyHudText(d: SkyDropState | null, now: number): string {
  const p = skyHudSeg(d, now);
  return p ? p.desc + p.time : '';
}

export function skyWarnMsg(d: SkyDropState) { return '巨物天降預告：約 1 分鐘後在' + (d.place || '外海') + '開始，開船出海接魚'; }
export function skyStartMsg(d: SkyDropState, onBoat: boolean) {
  return '巨物天降開始了！看水面的陰影圈，落地那一刻船開進圈裡就接得到' + (onBoat ? '' : '。開船出海接魚');
}
export function skyEndMsg(reason: string) { return reason === 'admin' ? '巨物天降提前結束了' : '巨物天降結束了'; }
/** 岸上（沒坐船）的提示 */
export const SKY_SHORE_HINT = '開船出海接魚';
/** 接魚失敗的提示；回空字串＝不提示（例如船沒碰到圈、太早太晚，就是沒接到） */
export function skyClaimErrText(err: string | undefined): string {
  switch (err) {
    case 'taken': return '被搶走了';
    case 'hold_full': return '魚獲滿了，回碼頭賣魚再來接';
    case 'not_on_boat': return SKY_SHORE_HINT;
    case 'old_client': return '請重新整理遊戲再來接魚';
    default: return '';
  }
}

/** 收到事件：warn／start＝整場換掉；caught＝那一條標成被接走；end＝收掉 */
export function applySkyEvt(cur: SkyDropState | null, type: SkyDropEvtType, drop: SkyDropState | null, fishId: number, by: string): SkyDropState | null {
  if (type === 'end') return cur && drop && drop.id !== cur.id ? cur : null;
  if (type === 'warn' || type === 'start') return drop ?? cur;
  if (type === 'caught' && cur) {
    const f = cur.fish.find(q => q.id === fishId);
    if (f) { f.state = 'caught'; f.by = by; }
  }
  return cur;
}
/** 過了接魚時間還沒人接＝掉進海裡（本機推算；伺服器那邊同樣規則） */
export function skyExpire(d: SkyDropState | null, now: number, lateMs = 2_500): SkyFish[] {
  const out: SkyFish[] = [];
  if (!d) return out;
  for (const f of d.fish) if (f.state === 'wait' && now > f.landAt + lateMs) { f.state = 'miss'; out.push(f); }
  return out;
}

/** 水面陰影圈要不要畫：還沒被接走、還沒落海，落地前 5 秒到落地那一刻 */
export function skyRingOn(f: SkyFish, now: number): boolean {
  return f.state === 'wait' && now >= f.landAt - SKY_DROP.ringShowMs && now <= f.landAt;
}
/** 圈上倒數：剩幾秒（無條件進位，最小 0） */
export function skyCountdown(f: SkyFish, now: number): number {
  return Math.max(0, Math.ceil((f.landAt - now) / 1000));
}
/** 掉落動畫進度：0＝剛出現在空中、1＝碰到水面；不在動畫時間內＝-1 */
export function skyFallU(f: SkyFish, now: number): number {
  const t0 = f.landAt - SKY_DROP.fallMs;
  if (now < t0 || now > f.landAt) return -1;
  return (now - t0) / SKY_DROP.fallMs;
}
/** 掉落高度：等加速度（u²），從 fallH 掉到水面 */
export function skyFallY(u: number): number {
  return PB.waterY + SKY_DROP.fallH * (1 - u * u);
}

/** 船身碰不碰得到落點圈（同伺服器 SkyDropHit）：船身每個圓心到落點 ≤ 圈半徑＋船身圓半徑 */
export function skyRingHit(boat: { id?: number; x: number; z: number; h: number }, fx: number, fz: number, ringR: number = SKY_DROP.ringR): boolean {
  const ax = -Math.sin(boat.h), az = -Math.cos(boat.h);
  const lim = ringR + PB.hullR;
  for (const k of hullOffs(boat.id)) {
    const dx = boat.x + ax * k - fx, dz = boat.z + az * k - fz;
    if (dx * dx + dz * dz <= lim * lim) return true;
  }
  return false;
}
/**
 * 這一幀要送接魚的那幾條：落地後 claimLateMs 內、還沒送過、船身碰得到圈。每一條（各自的 id）各送一次接魚，
 * 同一批同時落地的幾條也各自判斷。沒坐船＝空陣列。一條只送一次（sent 記住已送過的 id）。
 */
export function skyClaimPicks(d: SkyDropState | null, now: number, boat: { id?: number; x: number; z: number; h: number } | null, sent: ReadonlySet<number>): SkyFish[] {
  if (!d || !boat) return [];
  const out: SkyFish[] = [];
  for (const f of d.fish) {
    if (f.state !== 'wait' || sent.has(f.id)) continue;
    if (now < f.landAt || now > f.landAt + SKY_DROP.claimLateMs) continue;
    if (skyRingHit(boat, f.x, f.z, d.ringR)) out.push(f);
  }
  return out;
}
/** 舊介面：只拿第一條（沒有＝null） */
export function skyClaimPick(d: SkyDropState | null, now: number, boat: { id?: number; x: number; z: number; h: number } | null, sent: ReadonlySet<number>): SkyFish | null {
  return skyClaimPicks(d, now, boat, sent)[0] ?? null;
}

/** 雷達上的落點：x／z＝世界座標；secs＝離落地幾秒（無條件進位）；next＝最近的那一條 */
export type SkyRadarDrop = { id: number; x: number; z: number; secs: number; next: boolean };
/**
 * 要標在雷達上的落點：還沒落地、還沒被接走的，落地前 radarLeadMs（15 秒）內的全部；
 * 最近的那一批不管多久都標（至少看得到下一批落點；同一批同時落地的都算「下一批」）。預告中（還沒開始）也一樣標。
 * 最多 maxN 個：超過就只留最快落地的 maxN 個（同一批不會被切開太多，照落地時間排序）。
 */
export function skyRadarDrops(d: SkyDropState | null, now: number, leadMs: number = SKY_DROP.radarLeadMs, maxN: number = SKY_DROP.radarMax): SkyRadarDrop[] {
  if (!d || now >= d.endAt) return [];
  const out: SkyRadarDrop[] = [];
  let firstAt = -1;
  for (const f of d.fish) {
    if (f.state !== 'wait' || f.landAt < now) continue;
    if (firstAt < 0) firstAt = f.landAt;
    const next = f.landAt === firstAt;
    if (!next && f.landAt - now > leadMs) break;
    out.push({ id: f.id, x: f.x, z: f.z, secs: Math.max(0, Math.ceil((f.landAt - now) / 1000)), next });
  }
  return maxN > 0 && out.length > maxN ? out.slice(0, maxN) : out;
}
/**
 * 雷達標記樣式：只看剩幾秒（整數秒才變，不閃爍、不循環）。
 * u＝0（15 秒以上）～1（剛好落地）；越接近落地越大、越不透明。size＝相對畫布邊長的半徑比例。
 */
export function skyRadarStyle(secs: number, leadSec: number = SKY_DROP.radarLeadMs / 1000): { u: number; alpha: number; size: number } {
  const s = Math.max(0, Math.min(leadSec, Math.ceil(secs)));
  const u = 1 - s / leadSec;
  return { u, alpha: +(0.35 + 0.6 * u).toFixed(3), size: +(0.022 + 0.03 * u).toFixed(4) };
}
