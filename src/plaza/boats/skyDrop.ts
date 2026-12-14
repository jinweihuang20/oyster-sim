/**
 * 巨物天降（純邏輯，不碰 three／DOM）：伺服器 SkyDropState／SkyDropWarn／SkyDropStart／SkyDropAdd／SkyDropCaught／SkyDropEnd 的資料正規化、
 * 頂端細條文字、水面陰影（隨魚的高度算出大小與深淺）、掉落高度與翻滾、船身碰陰影判定、該不該送接魚、雷達標記。
 * 時間：伺服器給的是「離現在幾毫秒」（startIn／endIn／landIn），收到時加上本機 Date.now() 換成本機時間，不受兩邊時鐘差影響。
 * 伺服器整片海一直掉（每 1～2 秒一條），排程是滾動的：每條落地前約 15 秒用 SkyDropAdd 送來（雷達用），水面陰影在落地前 5 秒才畫。
 */
import { PB, hullOffs } from './boatLogic';

export const SKY_DROP = {
  /** 水面陰影：落地前幾毫秒出現（魚還在更高的地方，高度照同一條公式往上推） */
  ringShowMs: 5_000,
  /** 雷達：落地前幾毫秒內的才標 */
  radarLeadMs: 15_000,
  /** 魚從 fallH 高的地方掉到水面要多久（落地前這麼久，魚剛好在 fallH 高度、開始看得到） */
  fallMs: 3_000,
  /** 落地後多久內送接魚（伺服器容許 2.5 秒，留一點網路時間） */
  claimLateMs: 1_200,
  /** 落點圈半徑（伺服器沒給就用這個；同伺服器 SkyDropRingR）：落地那一刻的陰影半徑就是它 */
  ringR: 4,
  /** 魚出現的高度（公尺） */
  fallH: 60,
  /** 陰影是橢圓：長軸＝魚身長×這個、短軸＝魚身長×這個（這就是最大尺寸，永遠不會更大） */
  shadowLong: 1.1, shadowShort: 0.45,
  /** 陰影大小：最高處（落地前 5 秒）是最大尺寸的幾倍，落地前一刻變成 1 倍（越接近越大、越清楚） */
  shadowSizeFar: 0.6,
  /** 陰影不透明度：最高處（很淡）～落地前一刻（最深） */
  shadowAlphaFar: 0.12, shadowAlphaNear: 0.6,
  /** 只畫離自己這麼近的陰影（公尺），省繪製 */
  ringViewR: 120,
  /** 同時在空中的魚最多幾條：一般／省電 */
  maxFalls: 20, maxFallsLo: 8,
  /** 離自己超過這個距離（公尺）改用便宜材質、模型放大一點才看得清 */
  farR: 90,
  /** 雷達最多標幾個落點（多的時候只留最快落地的這幾個） */
  radarMax: 8,
  /** 已經結束的魚留多久（毫秒）才從清單清掉 */
  keepMs: 6_000,
} as const;

export type SkyFishState = 'wait' | 'caught' | 'miss';
export type SkyFish = { id: number; landAt: number; x: number; z: number; sp: string; state: SkyFishState; by: string };
export type SkyDropState = { id: number; x: number; z: number; r: number; startAt: number; endAt: number; place: string; minutes: number; ringR: number; fish: SkyFish[] };
export type SkyDropEvtType = 'warn' | 'start' | 'add' | 'caught' | 'end';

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

/** 收到事件：warn／start＝整場換掉；add＝把新排好的魚加進來；caught＝那一條標成被接走；end＝收掉 */
export function applySkyEvt(cur: SkyDropState | null, type: SkyDropEvtType, drop: SkyDropState | null, fishId: number, by: string): SkyDropState | null {
  if (type === 'end') return cur && drop && drop.id !== cur.id ? cur : null;
  if (type === 'warn' || type === 'start') return drop ?? cur;
  if (type === 'add') {
    if (!drop) return cur;
    if (!cur || cur.id !== drop.id) return cur ? cur : drop;
    const have = new Set(cur.fish.map(f => f.id));
    for (const f of drop.fish) if (!have.has(f.id)) cur.fish.push(f);
    cur.fish.sort((a, b) => a.landAt - b.landAt);
    return cur;
  }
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

/** 已經結束（被接走／落海）很久的魚從清單清掉，清單不會越積越多；回傳清掉幾條 */
export function skyPrune(d: SkyDropState | null, now: number): number {
  if (!d) return 0;
  const n = d.fish.length;
  d.fish = d.fish.filter(f => f.state === 'wait' || f.landAt >= now - SKY_DROP.keepMs);
  return n - d.fish.length;
}

/** 魚的離水高度（公尺）：落地前 fallMs 時在 fallH 高，之後等加速度掉到 0（h＝fallH×(剩餘時間÷fallMs)²）；更早的時候同一條公式往上推 */
export function skyHeightAt(f: SkyFish, now: number): number {
  const rem = Math.max(0, f.landAt - now) / SKY_DROP.fallMs;
  return SKY_DROP.fallH * rem * rem;
}
/** 魚在不在空中（看得到模型）：還沒被接走、落地前 fallMs 內到落地那一刻 */
export function skyFishAirborne(f: SkyFish, now: number): boolean {
  return f.state === 'wait' && now >= f.landAt - SKY_DROP.fallMs && now <= f.landAt;
}
/**
 * 水面陰影（只靠高度算出，不是動畫）：落地前 5 秒到落地那一刻、還沒被接走才畫。
 * 回傳 size＝目前大小佔最大尺寸的比例（最高處 shadowSizeFar，落地前一刻 1）、alpha＝不透明度（越高越淡、越低越深）。
 * 大小本身依魚身長算（skyShadowSize），跟 4 公尺的接魚範圍無關；接魚判定仍照落點圈半徑。
 */
export function skyShadow(f: SkyFish, now: number): { on: boolean; size: number; alpha: number } {
  if (f.state !== 'wait' || now < f.landAt - SKY_DROP.ringShowMs || now > f.landAt) return { on: false, size: 0, alpha: 0 };
  const hFar = SKY_DROP.fallH * (SKY_DROP.ringShowMs / SKY_DROP.fallMs) ** 2;
  const t = Math.min(1, Math.max(0, skyHeightAt(f, now) / hFar));
  return {
    on: true,
    size: 1 - (1 - SKY_DROP.shadowSizeFar) * t,
    alpha: SKY_DROP.shadowAlphaNear + (SKY_DROP.shadowAlphaFar - SKY_DROP.shadowAlphaNear) * t,
  };
}
/** 陰影橢圓的半長軸、半短軸（公尺）：最大尺寸＝魚身長×(1.1, 0.45) 的一半，再乘目前的 size（≤1） */
export function skyShadowSize(fishLen: number, size: number): { halfLong: number; halfShort: number } {
  const k = Math.min(1, Math.max(0, size));
  return { halfLong: fishLen * SKY_DROP.shadowLong / 2 * k, halfShort: fishLen * SKY_DROP.shadowShort / 2 * k };
}

/** 空中那條魚的姿勢：y＝世界高度、yaw／pitch／roll＝緩慢翻滾（只靠時間算，魚落地就收掉，不是持續動畫）；trail＝尾跡長度（公尺） */
export function skyFallPose(f: SkyFish, now: number): { y: number; yaw: number; pitch: number; roll: number; trail: number } {
  const e = (now - (f.landAt - SKY_DROP.fallMs)) / 1000;
  const k = (f.id % 7) * 0.9;
  const rem = Math.max(0, f.landAt - now) / SKY_DROP.fallMs;
  return {
    y: PB.waterY + skyHeightAt(f, now),
    yaw: k + 0.9 * e,
    pitch: 0.45 * Math.sin(e * 1.3 + k),
    roll: 0.35 * Math.sin(e * 0.9 + k * 1.7),
    // 越快越長：剛出現 2 公尺，落地前 10 公尺
    trail: 2 + 8 * (1 - rem),
  };
}
/** 魚離自己多遠算「遠」：遠的用便宜材質、模型放大（最多 ×2.5）才看得清是哪種魚 */
export function skyFishScale(dist: number, base = 2.2): number {
  const far = Math.min(1.5, Math.max(0, (dist - 60) / 100));
  return base * (1 + far);
}
export const skyIsFar = (dist: number) => dist > SKY_DROP.farR;
/** 陰影要不要畫（離自己多遠）：沒有自己的位置＝畫 */
export function skyShadowInView(f: SkyFish, me: { x: number; z: number } | null): boolean {
  if (!me) return true;
  return Math.hypot(f.x - me.x, f.z - me.z) <= SKY_DROP.ringViewR;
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

/** 雷達上的落點：x／z＝世界座標；secs＝離落地幾秒（無條件進位）；next＝最快落地的那一條 */
export type SkyRadarDrop = { id: number; x: number; z: number; secs: number; next: boolean };
/**
 * 要標在雷達上的落點：還沒落地、還沒被接走、落地前 radarLeadMs（15 秒）內，而且在雷達範圍內的（不貼邊）；
 * 最多 maxN 個，超過就只留最快落地的 maxN 個。boat／range 沒給＝不看距離。
 */
export function skyRadarDrops(d: SkyDropState | null, now: number, boat: { x: number; z: number } | null = null, range = 100, leadMs: number = SKY_DROP.radarLeadMs, maxN: number = SKY_DROP.radarMax): SkyRadarDrop[] {
  if (!d || now >= d.endAt) return [];
  const out: SkyRadarDrop[] = [];
  for (const f of d.fish) {
    if (f.state !== 'wait' || f.landAt < now) continue;
    if (f.landAt - now > leadMs) break;
    if (boat && Math.hypot(f.x - boat.x, f.z - boat.z) > range) continue;
    out.push({ id: f.id, x: f.x, z: f.z, secs: Math.max(0, Math.ceil((f.landAt - now) / 1000)), next: out.length === 0 });
    if (maxN > 0 && out.length >= maxN) break;
  }
  return out;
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
