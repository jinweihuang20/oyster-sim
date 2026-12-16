/**
 * 搶巨物（原「巨物天降」，純邏輯，不碰 three／DOM）：伺服器 SkyDropState／SkyDropWarn／SkyDropStart／SkyDropUpd／SkyDropHit／SkyDropEnd 的資料正規化、
 * 頂端細條文字、落下高度與翻滾、水面陰影、能不能拉、進度條顯示、雷達標記。
 * 玩法：一次一隻巨物。公告落點（落地前 10 秒）→ 落下 → 浮在海面 → 拔河撈魚（按住「拉」）→ 撈到的人護送回碼頭交貨圈。
 * 時間：伺服器給的是「離現在幾毫秒」（startIn／endIn／landIn），收到時加上本機 Date.now() 換成本機時間。
 */
import { PB, distToBoat } from './boatLogic';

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
  /**
   * 可以拉的距離（船軸到魚，公尺，跟伺服器 BoatAxisDist 同一套量法；膠筏＝船中心）與船速上限（m/s，同伺服器）。
   * 伺服器另外多給 1.5 m 寬限（船位延遲）：客戶端開始拉只用 pullR（比較嚴），拉著的時候放寬到 keepR（仍小於伺服器的 7.5）。
   * 「拉」按鈕在 btnR 內出現；超過 pullR 按下去會提示靠近一點。
   */
  pullR: 6, pullMaxV: 2.6, srvGraceM: 1.5, keepR: 7.1, btnR: 10,
  /** 附近其他拉魚玩家的進度條：多遠內顯示（公尺） */
  othersR: 40,
  /** 按住「拉」時多久重送一次保持（毫秒，舊伺服器的按住拉） */
  holdSendMs: 500,
  /** 拉扯輸入：變化時送（最快每 80 毫秒一次），沒變也每 400 毫秒重送當作保持 */
  inputMinMs: 80, inputKeepMs: 400,
  /** 客戶端的協定版本：8＝拉扯（一般釣魚那套）；伺服器 ver 低於 8 就退回按住拉 */
  ver: 8,
  /** 伺服器 ver 到這個才是拉扯模式 */
  fightVer: 8,
  /** 對帳：差太多直接用伺服器的，不然每次往伺服器拉近 blend */
  snapProg: 0.12, snapTen: 0.25, blend: 0.35,
} as const;

export type SkyStage = 'idle' | 'drop' | 'float' | 'carry';
export type SkyStruggle = 'none' | 'warn' | 'on';
export type SkyPull = { connId: string; boat: number; nick: string; p: number; holding: boolean;
  /** 拉扯（v8）：進度、張力、魚現在往哪衝、幾毫秒後換成 nextRun、伺服器看到的收線 */
  prog: number; ten: number; run: number; runIn: number; nextRun: number; reel: boolean };
export type SkyDropState = {
  id: number; phase: 'warn' | 'on'; stage: SkyStage; round: number; startAt: number; endAt: number; minutes: number; place: string;
  fishId: number; sp: string; kg: number; x: number; z: number; landAt: number; sinkIn: number;
  struggle: SkyStruggle; struggleIn: number;
  carryConn: string; carryBoat: number; carryNick: string;
  goalX: number; goalZ: number; goalR: number; ver: number; pulls: SkyPull[];
  /** 拉扯參數（v8；舊伺服器＝0） */
  fightMs: number; power: number; runGraceMs: number;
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
    prog: num(g(p, 'prog')), ten: Math.max(0, Math.min(1, num(g(p, 'ten')))), run: Math.sign(num(g(p, 'run'))), runIn: Math.max(0, num(g(p, 'runIn'))), nextRun: Math.sign(num(g(p, 'nextRun'))), reel: g(p, 'reel') === true,
  }));
  return {
    id, phase: now + num(g(o, 'startIn')) > now ? 'warn' : 'on', stage, round: num(g(o, 'round')),
    startAt: now + num(g(o, 'startIn')), endAt: now + endIn, minutes: num(g(o, 'minutes')), place: String(g(o, 'place') ?? ''),
    fishId: num(g(o, 'fishId')), sp: String(g(o, 'sp') ?? ''), kg: num(g(o, 'kg')), x: num(g(o, 'x')), z: num(g(o, 'z')),
    landAt: now + num(g(o, 'landIn')), sinkIn: num(g(o, 'sinkIn')),
    struggle: st === 'warn' || st === 'on' ? st : 'none', struggleIn: num(g(o, 'struggleIn')),
    carryConn: String(g(o, 'carryConn') ?? ''), carryBoat: num(g(o, 'carryBoat'), -1), carryNick: String(g(o, 'carryNick') ?? ''),
    goalX: num(g(o, 'goalX'), -54), goalZ: num(g(o, 'goalZ'), 0), goalR: num(g(o, 'goalR'), 4) || 4, ver: num(g(o, 'ver'), 7), pulls,
    fightMs: Math.max(0, num(g(o, 'fightMs'))), power: Math.max(0, Math.min(1, num(g(o, 'power')))), runGraceMs: Math.max(0, num(g(o, 'runGraceMs'))), at: now,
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
export function skyStartMsg(d: SkyDropState, onBoat: boolean) { return (skyFightOn(d) ? '搶巨物開始了！看雷達找落點，靠近浮著的巨物按「拉」，像釣魚一樣收線把牠拉上船' : '搶巨物開始了！看雷達找落點，靠近浮著的巨物按住「拉」把牠撈上船') + (onBoat ? '' : '。' + SKY_SHORE_HINT); }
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
    case 'fast': return SKY_FAST_HINT;
    case 'far': return SKY_FAR_HINT;
    case 'locked': return '剛掉了魚，等 3 秒再拉';
    case 'stunned': return '等一下再甩線';
    case 'busy': return '先把手上這一竿收好';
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

// ---- 拔河／拉扯 ----
export const SKY_FAR_HINT = '離巨物太遠，再靠近一點';
export const SKY_FAST_HINT = '船太快了，慢下來再拉';
export type SkyPullBoat = { x: number; z: number; h?: number; id?: number; v?: number };
/** 伺服器是拉扯模式（v8）；舊伺服器＝按住拉 */
export const skyFightOn = (d: SkyDropState | null) => !!d && d.ver >= SKY_DROP.fightVer;
/** 船到魚的距離：跟伺服器一樣量船軸（膠筏＝船中心，大船＝頭尾各短一個膠筏半長的那段軸） */
export function skyPullDist(d: { x: number; z: number }, boat: SkyPullBoat): number {
  return distToBoat({ x: boat.x, z: boat.z, h: boat.h ?? 0, id: boat.id }, d.x, d.z);
}
/** 為什麼現在不能拉：''＝可以；far＝太遠；fast＝船太快；keep＝拉著的時候用比較寬的距離 */
export function skyPullBlock(d: SkyDropState | null, boat: SkyPullBoat | null, keep = false): '' | 'far' | 'fast' | 'none' {
  if (!d || d.stage !== 'float' || !boat) return 'none';
  if (skyPullDist(d, boat) > (keep ? SKY_DROP.keepR : SKY_DROP.pullR)) return 'far';
  if (Math.abs(boat.v ?? 0) > SKY_DROP.pullMaxV) return 'fast';
  return '';
}
/** 自己現在能不能拉：坐船、魚浮著、船軸離魚 6 m 內（拉著時 7.1 m）、船速不快。都比伺服器（7.5 m）嚴一點 */
export function skyCanPull(d: SkyDropState | null, boat: SkyPullBoat | null, keep = false): boolean {
  return skyPullBlock(d, boat, keep) === '';
}
/** 「拉」按鈕要不要出現：魚浮著而且自己坐船、船軸離魚 10 m 內；超過 6 m 按下去會提示靠近一點 */
export function skyPullBtnVisible(d: SkyDropState | null, boat: SkyPullBoat | null): boolean {
  if (!d || d.stage !== 'float' || !boat) return false;
  return skyPullDist(d, boat) <= SKY_DROP.btnR;
}
/** 自己的拉扯資料（沒有＝null） */
export function skyMyPull(d: SkyDropState | null, me: string): SkyPull | null {
  if (!d || d.stage !== 'float' || !me) return null;
  return d.pulls.find(p => p.connId === me) ?? null;
}
/**
 * 共用的魚衝方向（2026-12-16）：只有一條魚，同一輪所有拉的人看到同一串方向。
 * 伺服器把共用的 run／runIn／nextRun 放在每位掛線者的資料裡（每個人都一樣），所以協定不用改、舊的 v8 客戶端也照樣讀得到。
 * 優先用自己的（自己掛著線時），不然用任何一位掛著線的人；沒有人掛線＝魚沒在衝（active＝false）。
 */
export type SkySharedRun = { active: boolean; run: number; runIn: number; nextRun: number };
export function skySharedRun(d: SkyDropState | null, me = ''): SkySharedRun {
  const none: SkySharedRun = { active: false, run: 0, runIn: 0, nextRun: 0 };
  if (!d || d.stage !== 'float') return none;
  const hs = d.pulls.filter(p => p.holding);
  const p = hs.find(q => me && q.connId === me) ?? hs[0];
  return p ? { active: true, run: p.run, runIn: p.runIn, nextRun: p.nextRun } : none;
}
/**
 * 浮在海面的巨物跟著共用方向轉／游：run＝-1 往一邊、1 往另一邊、0 回正。
 * yaw＝繞垂直軸轉的角度（弧度，約 29°），dz＝往那一邊偏的距離（公尺）。沒人拉時都是 0。
 */
export const SKY_RUN_YAW = 0.5, SKY_RUN_DZ = 0.7;
export function skyFishRunPose(run: number, active: boolean): { yaw: number; dz: number } {
  if (!active || !run) return { yaw: 0, dz: 0 };
  const r = Math.sign(run);
  // 魚頭朝 +x：繞 y 轉 -θ 會讓頭轉向 +z，所以往 +z 偏時 yaw 取負
  return { yaw: -r * SKY_RUN_YAW, dz: r * SKY_RUN_DZ };
}
/** 本機預測跟伺服器對帳：差太多（進度 0.12、張力 0.25）直接用伺服器的，不然往伺服器拉近 35% */
export function skyReconcile(local: { prog: number; ten: number }, srv: { prog: number; ten: number }): { prog: number; ten: number } {
  const k = SKY_DROP.blend;
  const prog = Math.abs(srv.prog - local.prog) > SKY_DROP.snapProg ? srv.prog : local.prog + (srv.prog - local.prog) * k;
  const ten = Math.abs(srv.ten - local.ten) > SKY_DROP.snapTen ? srv.ten : local.ten + (srv.ten - local.ten) * k;
  return { prog, ten: Math.max(0, Math.min(1, ten)) };
}
/** 拉扯輸入要不要送：有變化（最快每 80 毫秒）或超過 400 毫秒沒送（保持） */
export function skyInputDue(last: { reel: boolean; dir: number; at: number } | null, cur: { reel: boolean; dir: number }, now: number): boolean {
  if (!last) return true;
  const changed = last.reel !== cur.reel || last.dir !== cur.dir;
  if (changed) return now - last.at >= SKY_DROP.inputMinMs;
  return now - last.at >= SKY_DROP.inputKeepMs;
}
/** 拉扯結束的提示（自己的線離開魚） */
export function skyFightEndMsg(kind: string): string {
  switch (kind) {
    case 'snap': return '線斷了，等一下再甩線';
    case 'unhook': return '線太鬆，巨物脫鉤了';
    case 'far': return SKY_FAR_HINT;
    case 'fast': return SKY_FAST_HINT;
    default: return '';
  }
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
  if (!d || d.stage !== 'float' || skyFightOn(d)) return '';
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
