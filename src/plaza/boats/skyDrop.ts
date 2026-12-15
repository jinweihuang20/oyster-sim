/**
 * 搶巨物（原「巨物天降」，純邏輯，不碰 three／DOM）：伺服器 SkyDropState／SkyDropWarn／SkyDropStart／SkyDropUpd／SkyDropHit／SkyDropEnd 的資料正規化、
 * 頂端細條文字、落下高度與翻滾、水面陰影、能不能拉、進度條顯示、雷達標記。
 * 玩法：一次一隻巨物。公告落點（落地前 10 秒）→ 落下 → 浮在海面 → 拔河撈魚（按住「拉」）→ 撈到的人護送回碼頭交貨圈。
 * 時間：伺服器給的是「離現在幾毫秒」（startIn／endIn／landIn），收到時加上本機 Date.now() 換成本機時間。
 */
import { PB } from './boatLogic';

export const SKY_DROP = {
  /** 水面陰影：落地前幾毫秒出現 */
  ringShowMs: 5_000,
  /** 魚從 fallH 高的地方掉到水面要多久 */
  fallMs: 3_000,
  fallH: 60,
  /** 陰影橢圓：長軸＝魚身長×這個、短軸＝魚身長×這個 */
  shadowLong: 1.1, shadowShort: 0.45,
  shadowSizeFar: 0.6,
  shadowAlphaFar: 0.12, shadowAlphaNear: 0.6,
  ringViewR: 120,
  farR: 90,
  /** 可以拉的距離（船到魚，公尺）與船速上限（m/s，同伺服器） */
  pullR: 6, pullMaxV: 2.6,
  /** 附近其他拉魚玩家的進度條：多遠內顯示（公尺） */
  othersR: 40,
  /** 按住「拉」時多久重送一次保持（毫秒） */
  holdSendMs: 500,
  /** 參加要的協定版本 */
  ver: 7,
} as const;

export type SkyStage = 'idle' | 'drop' | 'float' | 'carry';
export type SkyStruggle = 'none' | 'warn' | 'on';
export type SkyPull = { connId: string; boat: number; nick: string; p: number; holding: boolean };
export type SkyDropState = {
  id: number; phase: 'warn' | 'on'; stage: SkyStage; round: number; startAt: number; endAt: number; minutes: number; place: string;
  fishId: number; sp: string; kg: number; x: number; z: number; landAt: number; sinkIn: number;
  struggle: SkyStruggle; struggleIn: number;
  carryConn: string; carryBoat: number; carryNick: string;
  goalX: number; goalZ: number; goalR: number; ver: number; pulls: SkyPull[];
  /** 收到這份資料的本機時間 */
  at: number;
};
export type SkyDropEvtType = 'warn' | 'start' | 'upd' | 'hit' | 'end' | 'delivered';

const num = (v: unknown, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const g = (o: any, k: string) => o?.[k] ?? o?.[k[0].toUpperCase() + k.slice(1)];

/** 伺服器的資料 → 本機時間。格式不對或是舊伺服器的連續掉落格式（有 drops）＝null */
export function normSkyDrop(o: any, now: number): SkyDropState | null {
  if (!o || typeof o !== 'object') return null;
  const id = num(g(o, 'id'), -1); if (id <= 0) return null;
  const endIn = num(g(o, 'endIn'), NaN); if (!Number.isFinite(endIn)) return null;
  const stage = String(g(o, 'stage') ?? '');
  if (stage !== 'idle' && stage !== 'drop' && stage !== 'float' && stage !== 'carry') return null;
  const st = String(g(o, 'struggle') ?? 'none');
  const pulls: SkyPull[] = (Array.isArray(g(o, 'pulls')) ? g(o, 'pulls') as any[] : []).map(p => ({
    connId: String(g(p, 'connId') ?? ''), boat: num(g(p, 'boat'), -1), nick: String(g(p, 'nick') ?? ''), p: Math.max(0, Math.min(1, num(g(p, 'p')))), holding: g(p, 'holding') === true,
  }));
  return {
    id, phase: now + num(g(o, 'startIn')) > now ? 'warn' : 'on', stage, round: num(g(o, 'round')),
    startAt: now + num(g(o, 'startIn')), endAt: now + endIn, minutes: num(g(o, 'minutes')), place: String(g(o, 'place') ?? ''),
    fishId: num(g(o, 'fishId')), sp: String(g(o, 'sp') ?? ''), kg: num(g(o, 'kg')), x: num(g(o, 'x')), z: num(g(o, 'z')),
    landAt: now + num(g(o, 'landIn')), sinkIn: num(g(o, 'sinkIn')),
    struggle: st === 'warn' || st === 'on' ? st : 'none', struggleIn: num(g(o, 'struggleIn')),
    carryConn: String(g(o, 'carryConn') ?? ''), carryBoat: num(g(o, 'carryBoat'), -1), carryNick: String(g(o, 'carryNick') ?? ''),
    goalX: num(g(o, 'goalX'), -54), goalZ: num(g(o, 'goalZ'), 0), goalR: num(g(o, 'goalR'), 4) || 4, ver: num(g(o, 'ver'), 7), pulls, at: now,
  };
}

export function skyPhaseAt(d: SkyDropState | null, now: number): 'warn' | 'on' | 'over' {
  if (!d || now >= d.endAt + 90_000) return 'over';
  return now < d.startAt ? 'warn' : 'on';
}

export function skyRemainText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s >= 60 ? Math.ceil(s / 60) + '分' : s + '秒';
}
/** 頂端細條：預告「巨物快來了」＋秒數；進行中「搶巨物！」＋「剩12分」 */
export function skyHudSeg(d: SkyDropState | null, now: number): { desc: string; time: string } | null {
  const ph = skyPhaseAt(d, now);
  if (ph === 'over' || !d) return null;
  if (ph === 'warn') return { desc: '搶巨物快開始了', time: Math.max(0, Math.ceil((d.startAt - now) / 1000)) + '秒後開始' };
  return { desc: '搶巨物！', time: '剩' + skyRemainText(d.endAt - now) };
}
export function skyHudText(d: SkyDropState | null, now: number): string {
  const p = skyHudSeg(d, now);
  return p ? p.desc + p.time : '';
}

export const SKY_SHORE_HINT = '開船出海搶巨物';
export function skyWarnMsg(d: SkyDropState, onBoat: boolean) { return '搶巨物預告：約 1 分鐘後開始，一次一隻巨物，撈到後護送回碼頭交貨' + (onBoat ? '' : '。' + SKY_SHORE_HINT); }
export function skyStartMsg(_d: SkyDropState, onBoat: boolean) { return '搶巨物開始了！看雷達找落點，靠近浮著的巨物按住「拉」把牠撈上船' + (onBoat ? '' : '。' + SKY_SHORE_HINT); }
export function skyEndMsg(reason: string) { return reason === 'admin' ? '搶巨物提前結束了' : '搶巨物結束了'; }
export function skyUpdMsg(kind: string, by: string, onBoat: boolean, meCarrier: boolean): string {
  switch (kind) {
    case 'drop': return '巨物即將落下！看雷達上的落點';
    case 'caught': return meCarrier ? '撈到巨物了！護送回碼頭的交貨圈' : by + ' 撈到巨物，正在護送回碼頭';
    case 'dropfish': return '巨物掉回海裡了！重新搶';
    case 'sunk': return '巨物沉下去了';
    case 'holdfull': return meCarrier ? '魚獲滿了，先回碼頭賣魚才能交貨' : '';
    default: return '';
  }
  void onBoat;
}
export function skyDeliveredMsg(by: string, name: string) { return by + ' 把巨物' + (name ? '（' + name + '）' : '') + '送回碼頭'; }
export function skyPullErrText(err: string | undefined): string {
  switch (err) {
    case 'old_client': return '請更新版本才能參加';
    case 'not_on_boat': return SKY_SHORE_HINT;
    case 'fast': return '船太快了，慢下來再拉';
    case 'far': return '離巨物太遠';
    case 'locked': return '剛掉了魚，等 3 秒再拉';
    case 'stunned': return '被撞了，等一下再拉';
    default: return '';
  }
}

/** 收到事件：warn／start／upd＝整份換掉；end＝收掉 */
export function applySkyEvt(cur: SkyDropState | null, type: SkyDropEvtType, drop: SkyDropState | null): SkyDropState | null {
  if (type === 'end') return cur && drop && drop.id !== cur.id ? cur : null;
  if (type === 'warn' || type === 'start' || type === 'upd') return drop ?? cur;
  return cur;
}

// ---- 落下 ----
export type SkyFallFish = { id: number; landAt: number; x: number; z: number; sp: string };
export function skyFallFishOf(d: SkyDropState | null): SkyFallFish | null {
  if (!d || d.stage !== 'drop') return null;
  return { id: d.fishId, landAt: d.landAt, x: d.x, z: d.z, sp: d.sp };
}
export function skyHeightAt(f: SkyFallFish, now: number): number {
  const rem = Math.max(0, f.landAt - now) / SKY_DROP.fallMs;
  return SKY_DROP.fallH * rem * rem;
}
export function skyFishAirborne(f: SkyFallFish, now: number): boolean {
  return now >= f.landAt - SKY_DROP.fallMs && now <= f.landAt;
}
export function skyShadow(f: SkyFallFish, now: number): { on: boolean; size: number; alpha: number } {
  if (now < f.landAt - SKY_DROP.ringShowMs || now > f.landAt) return { on: false, size: 0, alpha: 0 };
  const hFar = SKY_DROP.fallH * (SKY_DROP.ringShowMs / SKY_DROP.fallMs) ** 2;
  const t = Math.min(1, Math.max(0, skyHeightAt(f, now) / hFar));
  return { on: true, size: 1 - (1 - SKY_DROP.shadowSizeFar) * t, alpha: SKY_DROP.shadowAlphaNear + (SKY_DROP.shadowAlphaFar - SKY_DROP.shadowAlphaNear) * t };
}
export function skyShadowSize(fishLen: number, size: number): { halfLong: number; halfShort: number } {
  const k = Math.min(1, Math.max(0, size));
  return { halfLong: fishLen * SKY_DROP.shadowLong / 2 * k, halfShort: fishLen * SKY_DROP.shadowShort / 2 * k };
}
export function skyFallPose(f: SkyFallFish, now: number): { y: number; yaw: number; pitch: number; roll: number; trail: number } {
  const e = (now - (f.landAt - SKY_DROP.fallMs)) / 1000;
  const k = (f.id % 7) * 0.9;
  const rem = Math.max(0, f.landAt - now) / SKY_DROP.fallMs;
  return { y: PB.waterY + skyHeightAt(f, now), yaw: k + 0.9 * e, pitch: 0.45 * Math.sin(e * 1.3 + k), roll: 0.35 * Math.sin(e * 0.9 + k * 1.7), trail: 2 + 8 * (1 - rem) };
}
export function skyFishScale(dist: number, base = 2.2): number {
  const far = Math.min(1.5, Math.max(0, (dist - 60) / 100));
  return base * (1 + far);
}
export const skyIsFar = (dist: number) => dist > SKY_DROP.farR;
export function skyShadowInView(f: { x: number; z: number }, me: { x: number; z: number } | null): boolean {
  if (!me) return true;
  return Math.hypot(f.x - me.x, f.z - me.z) <= SKY_DROP.ringViewR;
}

// ---- 拔河 ----
/** 自己現在能不能拉：坐船、魚浮著、船離魚 6 m 內、船速不快 */
export function skyCanPull(d: SkyDropState | null, boat: { x: number; z: number; v?: number } | null): boolean {
  if (!d || d.stage !== 'float' || !boat) return false;
  if (Math.hypot(boat.x - d.x, boat.z - d.z) > SKY_DROP.pullR + 1.5) return false;
  return true;
}
/** 「拉」按鈕要不要出現：魚浮著而且自己坐船、離魚 14 m 內（太遠就不顯示） */
export function skyPullBtnVisible(d: SkyDropState | null, boat: { x: number; z: number } | null): boolean {
  if (!d || d.stage !== 'float' || !boat) return false;
  return Math.hypot(boat.x - d.x, boat.z - d.z) <= 14;
}
/** 進度條：自己的進度（沒有＝0） */
export function skyMyProgress(d: SkyDropState | null, me: string): number {
  if (!d || d.stage !== 'float') return 0;
  return d.pulls.find(p => p.connId === me)?.p ?? 0;
}
/** 附近其他拉魚的人（40 m 內、不是自己） */
export function skyOtherPulls(d: SkyDropState | null, me: string, boats: readonly { id: number; x: number; z: number }[], pos: { x: number; z: number } | null): { boat: number; p: number; nick: string }[] {
  if (!d || d.stage !== 'float') return [];
  const out: { boat: number; p: number; nick: string }[] = [];
  for (const p of d.pulls) {
    if (p.connId === me) continue;
    const b = boats.find(q => q.id === p.boat); if (!b) continue;
    if (pos && Math.hypot(b.x - pos.x, b.z - pos.z) > SKY_DROP.othersR) continue;
    out.push({ boat: p.boat, p: p.p, nick: p.nick });
  }
  return out;
}
/** 掙扎狀態文字（畫面提示用） */
export function skyStruggleText(d: SkyDropState | null): string {
  if (!d || d.stage !== 'float') return '';
  return d.struggle === 'warn' ? '巨物要甩頭了，準備放開' : d.struggle === 'on' ? '巨物正在掙扎，快放開' : '';
}

// ---- 雷達 ----
export type SkyRadarMark = { kind: 'drop' | 'fish' | 'carrier' | 'goal'; x: number; z: number; secs: number };
/**
 * 雷達標記：公告／落下中＝落點；浮著＝魚；護送中＝載魚船；護送中才標交貨點。
 * 這些標記不受雷達範圍限制（畫面那邊超出範圍會貼在雷達邊緣指方向）。
 */
export function skyRadarMarks(d: SkyDropState | null, now: number, carrierBoat: { x: number; z: number } | null): SkyRadarMark[] {
  if (!d || skyPhaseAt(d, now) !== 'on') return [];
  const out: SkyRadarMark[] = [];
  if (d.stage === 'drop') out.push({ kind: 'drop', x: d.x, z: d.z, secs: Math.max(0, Math.ceil((d.landAt - now) / 1000)) });
  else if (d.stage === 'float') out.push({ kind: 'fish', x: d.x, z: d.z, secs: 0 });
  else if (d.stage === 'carry' && carrierBoat) out.push({ kind: 'carrier', x: carrierBoat.x, z: carrierBoat.z, secs: 0 });
  // 交貨點只在有人載著魚（護送中）時標出來，跟 3D 交貨圈與浮標一致
  if (d.stage === 'carry') out.push({ kind: 'goal', x: d.goalX, z: d.goalZ, secs: 0 });
  return out;
}
/** 舊介面保留（不再使用） */
export function skyRadarStyle(secs: number): { u: number; alpha: number; size: number } {
  const s = Math.max(0, Math.min(10, Math.ceil(secs)));
  const u = 1 - s / 10;
  return { u, alpha: +(0.55 + 0.4 * u).toFixed(3), size: +(0.03 + 0.02 * u).toFixed(4) };
}
export type SkyRadarDrop = SkyRadarMark;
