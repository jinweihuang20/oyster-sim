/**
 * 廣場西側海面：膠筏的純邏輯（不碰 three.js／DOM，方便測試）。
 * 座標、距離門檻和伺服器 StatsServer/Plaza/PlazaWorld.Boats.cs 一致（客戶端提示略嚴一點，免得按了被拒）。
 * 船頭方向 h：前進向量 = (-sin h, -cos h)，跟出海採蚵同一套。
 */
import { SEA } from '../../sea/seaLogic';
import { promPushOut } from '../promenade';
import { distToIslet, isletLandSpot, isletPushOut, onIsletLand } from '../islet';
import { distToToilet, toiletLandSpot, toiletPushOut, onToiletLand } from '../toiletMark';

/** 調整用數字（改這裡就好） */
export const PB = {
  /** 碼頭的船（2026-11：5 → 10 艘，兩側各 5 艘；伺服器 BoatCount 同值） */
  count: 10, seats: 4,
  /** 岸線 x（再往西是海）；碼頭從岸線往西伸 */
  shoreX: -24, pierX0: -24, pierX1: -40, pierHalfW: 1.2,
  /** 廣場西緣可以上岸的 z 範圍 */
  shoreZ: 11,
  sea: { x0: -140, x1: -25, z0: -75, z1: 75 },
  /** 水面高度（廣場地面＝0，碼頭甲板＝0） */
  waterY: -0.42,
  // 操作手感：沿用出海採蚵的極速／加速／轉向（空船不載蚵）
  maxSpd: SEA.maxSpd, rev: SEA.rev, accel: SEA.accel, turn: SEA.turn,
  /** 船身＝前後兩個圓（同出海採蚵） */
  hullR: SEA.boatR, hullHalf: SEA.boatHalf,
  /** 碰撞：速度 ×bump，撞到碼頭 ×0.4 */
  bump: SEA.bump, pierBump: 0.4,
  /** 客戶端提示距離（量船中心；伺服器：上船 4.6、下船 5.2、救人 3.6／船速 2.5） */
  boardR: 4.3, landR: 4.6, rescueR: 3.0, rescueMaxV: 2.0,
  /** 撞船：撞人那艘要多快（m/s）才會把對方撞下水（伺服器同值） */
  ramSpeed: 4.0, ramCd: 2.5,
  /** 游泳：速度、倒退、轉向、上岸距離 */
  // 2026-11：游泳速度 1.35 → 2.1 m/s（快約 55%，還是比船慢很多；伺服器 SwimMaxV 同值）
  swimSpd: 2.1, swimRev: 0.5, swimTurn: 2.2, climbR: 1.6,
  /** 被殼打中：船晃秒數 */
  swayT: 1.1,
  /** 網路：駕駛回報頻率、游泳回報頻率 */
  driveHz: 10, swimHz: 5,
  /** 遠處船改用低模（公尺） */
  lodFar: 34,
} as const;

/**
 * 12 人座大船（t2404u）：碼頭最西端多停一艘（id＝PB.count，排在 10 艘膠筏之後）。
 * 寬度、極速同膠筏；長約 1.4 倍、轉向稍慢；船身較高（甲板 deckY）。
 * 下面幾個數字是唯一來源：船長、排距、座位排法都從這裡算；伺服器 PlazaWorld.Boats.cs 的 BigLen／BigRowPitch 要同值。
 */
export const BIG = {
  id: 10,
  /** 船身總長（m；膠筏約 4.8） */
  len: 6.6,
  /** 座位數（6 排 × 2：船尾那排＝駕駛＋1） */
  seats: 12,
  /** 每排左右 x、排距、船尾第一排離船尾多遠 */
  rowX: 0.45, rowPitch: 0.65, sternGap: 0.68,
  /** 轉向倍率（比膠筏慢一點，開起來有重量感） */
  turnK: 0.8,
  /** 甲板高度（船身座標；膠筏甲板約 0.255）：乘客蹲在甲板上 */
  deckY: 0.62,
  /** 繫泊位置：碼頭尖端再往西、船頭朝西（h=π/2）、船尾對著碼頭尖端 */
  dockGap: 0.45,
} as const;
/** 是不是大船 */
export const isBig = (id: number | undefined) => id === BIG.id;
/** 船上最多幾艘（膠筏＋大船）；伺服器舊版只有 PB.count 艘 */
export const BOAT_MAX = PB.count + 1;
/** 船身前後最遠的圓心離船中多遠 */
export const hullHalfOf = (id?: number) => (isBig(id) ? BIG.len / 2 - PB.hullR : PB.hullHalf);
/** 船身圓心沿船軸的位置（膠筏 2 個；大船平均分佈、間距不超過膠筏的 2.6） */
export function hullOffs(id?: number): readonly number[] {
  if (!isBig(id)) return RAFT_OFFS;
  return BIG_OFFS;
}
const RAFT_OFFS = [PB.hullHalf, -PB.hullHalf] as const;
const BIG_OFFS = (() => {
  const h = BIG.len / 2 - PB.hullR, n = Math.max(2, Math.ceil((2 * h) / (2 * PB.hullHalf)) + 1);
  return Array.from({ length: n }, (_, i) => h - (2 * h * i) / (n - 1));
})();
/**
 * 量距離用的船軸半長：上船／下船／救人／撈箱子門檻原本都量「船中心」，
 * 大船改量到這段船軸（兩端各再短一個膠筏半長），門檻數字就跟膠筏一樣。膠筏＝0（等於量中心）。
 */
export const reachHalf = (id?: number) => Math.max(0, hullHalfOf(id) - PB.hullHalf);
/** 點到船軸的距離（膠筏就是到船中心） */
export function distToBoat(o: { x: number; z: number; h: number; id?: number }, px: number, pz: number) {
  const L = reachHalf(o.id);
  if (L <= 0) return Math.hypot(px - o.x, pz - o.z);
  const fx = -Math.sin(o.h), fz = -Math.cos(o.h);
  const t = Math.max(-L, Math.min(L, (px - o.x) * fx + (pz - o.z) * fz));
  return Math.hypot(px - (o.x + fx * t), pz - (o.z + fz * t));
}
/** 兩船船軸之間的距離（撞船判定） */
export function boatGap(a: { x: number; z: number; h: number; id?: number }, b: { x: number; z: number; h: number; id?: number }) {
  // 船軸線段最近距離：取樣夠用（船軸最長 1 m 多）
  const La = reachHalf(a.id);
  if (La <= 0) return distToBoat(b, a.x, a.z);
  let best = Infinity;
  const fx = -Math.sin(a.h), fz = -Math.cos(a.h);
  for (let i = 0; i <= 8; i++) { const t = -La + (2 * La * i) / 8; best = Math.min(best, distToBoat(b, a.x + fx * t, a.z + fz * t)); }
  return best;
}

/** 船軸上離岸最近的點（下船判定／落點用；膠筏就是船中心） */
export function boatLandPt(o: { x: number; z: number; h: number; id?: number }) {
  const L = reachHalf(o.id);
  if (L <= 0) return { x: o.x, z: o.z };
  const fx = -Math.sin(o.h), fz = -Math.cos(o.h);
  let bx = o.x, bz = o.z, bd = Infinity;
  for (let i = 0; i <= 8; i++) {
    const t = -L + (2 * L * i) / 8, x = o.x + fx * t, z = o.z + fz * t, d = distToLand(x, z);
    if (d < bd - 1e-6) { bd = d; bx = x; bz = z; }
  }
  return { x: bx, z: bz };
}

/** 碼頭排位：偶數在北側（船頭朝北 h=0）、奇數在南側（h=π），船尾靠碼頭。大船在碼頭尖端外。與伺服器 DockSlot 一致 */
export function dockSlot(i: number) {
  if (isBig(i)) return { x: PB.pierX1 - BIG.dockGap - BIG.len / 2, z: 0, h: Math.PI / 2 };
  const side = i % 2 === 0 ? -1 : 1, k = Math.floor(i / 2);
  // 每側 5 艘、間隔 3.15 m（船寬 2.2 m，留約 1 m），全部在碼頭範圍內
  return { x: -27.2 - k * 3.15, z: side * 4.2, h: side < 0 ? 0 : Math.PI };
}

/** 船上的座位（船身座標）：0＝船尾駕駛座、1＝冰桶上、2／3＝甲板 */
export const SEATS: readonly { x: number; y: number; z: number; pose: 'drive' | 'sit' | 'deck' | 'crouch' }[] = [
  { x: -0.4, y: 0.59, z: 1.72, pose: 'drive' },
  { x: 0.55, y: 0.71, z: 0.9, pose: 'sit' },
  { x: -0.45, y: 0.28, z: -0.1, pose: 'deck' },
  { x: 0.42, y: 0.28, z: -0.75, pose: 'deck' },
];

export type SeatDef = { x: number; y: number; z: number; pose: 'drive' | 'sit' | 'deck' | 'crouch' };
/**
 * 大船座位：6 排 × 2（x＝±rowX），船尾第一排＝駕駛（左）＋1 個乘客（右），往船頭每排間隔 rowPitch。
 * 乘客一律蹲在甲板上（crouch）；駕駛坐船尾座位握舵。
 */
export const BIG_SEATS: readonly SeatDef[] = (() => {
  const out: SeatDef[] = [], z0 = BIG.len / 2 - BIG.sternGap;
  for (let i = 0; i < BIG.seats; i++) {
    const row = Math.floor(i / 2), side = i % 2 === 0 ? -1 : 1, z = z0 - row * BIG.rowPitch;
    out.push(i === 0 ? { x: -BIG.rowX, y: BIG.deckY + 0.34, z, pose: 'drive' } : { x: side * BIG.rowX, y: BIG.deckY, z, pose: 'crouch' });
  }
  return out;
})();
/** 這艘船的座位表 */
export const seatsOf = (id?: number): readonly SeatDef[] => (isBig(id) ? BIG_SEATS : SEATS);
/** 這艘船有幾個座位 */
export const seatCount = (id?: number) => seatsOf(id).length;
/** 空座位陣列 */
export const emptySeats = (id?: number) => Array.from({ length: seatCount(id) }, () => '');

export type Hull = { x: number; z: number; h: number; v: number; id?: number };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const fwd = (h: number) => [-Math.sin(h), -Math.cos(h)] as const;

/** 開船一步（跟出海採蚵同手感，不載蚵、沒有淺灘）；slow＝被打中暫時減速倍率 */
export function stepPlazaBoat(b: Hull, thr: number, steer: number, dt: number, slow = 1) {
  const maxV = PB.maxSpd * slow;
  const target = thr >= 0 ? thr * maxV : thr * maxV * PB.rev;
  const dv = target - b.v, step = PB.accel * dt;
  b.v += Math.abs(dv) <= step ? dv : Math.sign(dv) * step;
  // 沒油門時水的阻力讓船慢慢停
  if (thr === 0) b.v *= Math.exp(-0.6 * dt);
  const turnK = PB.turn * (isBig(b.id) ? BIG.turnK : 1) * Math.min(1, Math.abs(b.v) / 2.5 + 0.25);
  b.h -= steer * turnK * dt * (b.v < -0.05 ? -1 : 1);
  const [fx, fz] = fwd(b.h);
  b.x += fx * b.v * dt; b.z += fz * b.v * dt;
}

/** 點到碼頭矩形的最近點 */
export function pierNearest(x: number, z: number) {
  return { x: clamp(x, PB.pierX1, PB.pierX0), z: clamp(z, -PB.pierHalfW, PB.pierHalfW) };
}
export function distToPier(x: number, z: number) {
  const q = pierNearest(x, z); return Math.hypot(x - q.x, z - q.z);
}
/** 到可上岸地方（碼頭、廣場西緣、或西邊沙洲）的距離 */
export function distToLand(x: number, z: number) {
  const shore = Math.abs(z) <= PB.shoreZ ? Math.max(0, PB.shoreX - x) : 999;
  return Math.min(shore, distToPier(x, z), distToIslet(x, z), distToToilet(x, z));
}
/** 站得住的岸上位置（碼頭上、廣場裡、或西邊沙洲／棧橋） */
export function onLand(x: number, z: number) {
  return x >= PB.shoreX - 0.05 || (x >= PB.pierX1 - 0.05 && Math.abs(z) <= PB.pierHalfW + 0.05) || onIsletLand(x, z) || onToiletLand(x, z);
}
/** 從船／水裡上岸的落點：碼頭上（離邊 0.35）、廣場西緣、或沙洲／棧橋；太遠回 null */
export function landSpot(x: number, z: number, maxD: number = PB.landR): { x: number; z: number } | null {
  const m = 0.35;
  const pier = { x: clamp(x, PB.pierX1 + m, PB.pierX0 - m), z: clamp(z, -PB.pierHalfW + m, PB.pierHalfW - m) };
  const dp = distToPier(x, z);
  const ds = Math.abs(z) <= PB.shoreZ ? Math.max(0, PB.shoreX - x) : 999;
  const islet = isletLandSpot(x, z, maxD);
  const di = distToIslet(x, z);
  // 壽島馬桶（t2170u）：離其他岸都很遠，靠近了就上這塊
  const dt = distToToilet(x, z);
  if (dt <= maxD && dt <= di && dt <= dp && dt <= ds) { const t = toiletLandSpot(x, z, maxD); if (t) return t; }
  if (Math.min(dp, ds, di) > maxD) return null;
  if (di <= dp && di <= ds && islet) return islet;
  if (dp <= ds) return pier;
  return { x: PB.shoreX + 0.6, z: clamp(z, -PB.shoreZ + 0.5, PB.shoreZ - 0.5) };
}

/** 船身圓心（膠筏前後 2 個；大船沿船軸多個，第一個是船頭） */
export function hullPts(o: { x: number; z: number; h: number; id?: number }): readonly (readonly [number, number])[] {
  const [fx, fz] = fwd(o.h);
  return hullOffs(o.id).map(k => [o.x + fx * k, o.z + fz * k] as const);
}

const _hp = { x: 0, z: 0 };
/** 推出碼頭／岸線／觀景台／海面範圍；回傳有沒有撞到（撞到會減速） */
export function pushStatic(b: Hull) {
  const r = PB.hullR; let hit = false;
  for (let it = 0; it < 2; it++) for (const [px, pz] of hullPts(b)) {
    // 岸線（整條西緣都是護岸）
    if (px > PB.shoreX - r) { b.x -= px - (PB.shoreX - r); hit = true; }
    // 碼頭
    const q = pierNearest(px, pz), dx = px - q.x, dz = pz - q.z, d = Math.hypot(dx, dz);
    if (d < r) {
      if (d > 1e-4) { const k = (r - d) / d; b.x += dx * k; b.z += dz * k; }
      else { const s = pz >= 0 ? 1 : -1; b.z += s * (PB.pierHalfW + r - Math.abs(pz)); }
      hit = true;
    }
    // 西南角海堤步道外的消波塊、觀景台（CR-38）
    _hp.x = px; _hp.z = pz;
    if (promPushOut(_hp, r)) { b.x += _hp.x - px; b.z += _hp.z - pz; hit = true; }
  }
  // 西邊沙洲（CR-39）：用船心＋船長半徑一次推，避免兩頭對向互抵、船卡在沙洲中間
  _hp.x = b.x; _hp.z = b.z;
  if (isletPushOut(_hp, r + hullHalfOf(b.id))) { b.x = _hp.x; b.z = _hp.z; hit = true; }
  // 壽島馬桶的水泥塊＋碎石（t2170u）
  _hp.x = b.x; _hp.z = b.z;
  if (toiletPushOut(_hp, r + hullHalfOf(b.id))) { b.x = _hp.x; b.z = _hp.z; hit = true; }
  const S = PB.sea;
  b.x = clamp(b.x, S.x0, S.x1); b.z = clamp(b.z, S.z0, S.z1);
  if (hit) b.v *= PB.pierBump;
  return hit;
}

/** 自己的船撞到別艘（別艘不動）：把自己推開；回傳撞擊方向（null＝沒撞） */
export function pushFromBoat(me: Hull, o: { x: number; z: number; h: number; id?: number }): { ux: number; uz: number } | null {
  const m = PB.hullR * 2; let hit: { ux: number; uz: number } | null = null;
  for (let it = 0; it < 2; it++) for (const [ax, az] of hullPts(me)) for (const [bx, bz] of hullPts(o)) {
    const dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz);
    if (d >= m) continue;
    const ux = d > 1e-4 ? dx / d : 1, uz = d > 1e-4 ? dz / d : 0;
    me.x += ux * (m - d); me.z += uz * (m - d);
    hit = { ux: -ux, uz: -uz };
  }
  return hit;
}

/** 撞得夠猛（撞人那艘的速度）才會讓對方落水 */
export const isHardRam = (v: number) => Math.abs(v) >= PB.ramSpeed;

export type Swimmer = { x: number; z: number; h: number };
/** 游泳一步：坦克式（前後＋轉向），不能游進碼頭、不能游上岸（上岸要按鈕） */
export function stepSwim(s: Swimmer, thr: number, steer: number, dt: number) {
  s.h -= steer * PB.swimTurn * dt;
  const sp = thr >= 0 ? thr * PB.swimSpd : thr * PB.swimSpd * PB.swimRev;
  const [fx, fz] = fwd(s.h);
  s.x += fx * sp * dt; s.z += fz * sp * dt;
  const q = pierNearest(s.x, s.z), dx = s.x - q.x, dz = s.z - q.z, d = Math.hypot(dx, dz), r = 0.45;
  if (d < r) { if (d > 1e-4) { s.x = q.x + dx / d * r; s.z = q.z + dz / d * r; } else s.z = (s.z >= 0 ? 1 : -1) * (PB.pierHalfW + r); }
  if (s.x > PB.shoreX - 0.4) s.x = PB.shoreX - 0.4;
  promPushOut(s, 0.45);
  isletPushOut(s, 0.45);
  toiletPushOut(s, 0.45);
  const S = PB.sea;
  s.x = clamp(s.x, S.x0, S.x1); s.z = clamp(s.z, S.z0, S.z1);
}

/** 第一個空的乘客位（1～3）；沒有回 -1 */
export const freePassengerSeat = (seats: readonly string[]) => { for (let i = 1; i < seats.length; i++) if (!seats[i]) return i; return -1; };
export const boatEmpty = (seats: readonly string[]) => seats.every(s => !s);

/** 落水位置：沿撞擊方向甩出、左右錯開（伺服器同公式） */
export function knockSpot(t: { x: number; z: number }, ux: number, uz: number, k: number) {
  const side = (k % 2 === 0 ? 1 : -1) * (0.8 + 0.5 * k);
  return { x: clamp(t.x + ux * 2.6 - uz * side, PB.sea.x0, PB.sea.x1), z: clamp(t.z + uz * 2.6 + ux * side, PB.sea.z0, PB.sea.z1) };
}

/** 撞船落水名單：船上的人一律不落水（任何狀態，含沒在釣魚）。回傳空陣列；船停下／冷卻／撞擊音效由呼叫端處理。fishing 參數保留，呼叫端不必改。 */
export function ramKnockSeats(
  _seats: readonly string[],
  _boat: { x: number; z: number; h: number },
  _ux: number, _uz: number,
  _fishing?: (connId: string) => boolean,
) {
  return [] as { connId: string; x: number; z: number; h: number }[];
}

/** 船身擺動（跟出海採蚵的 placeRaft 一致）：回傳 y 偏移、rx、rz */
export function boatBob(x: number, z: number, t: number, v: number, sway = 0) {
  const y = PB.waterY + 0.05 + Math.sin(t * 2.1 + x) * 0.05;
  const rx = Math.sin(t * 1.7 + z) * 0.03 - Math.min(0.06, Math.abs(v) * 0.008);
  const rz = Math.sin(t * 1.3 + x * 0.3) * 0.04 + sway * Math.sin(t * 14) * 0.16;
  return { y, rx, rz };
}

/** 夜晚程度 0→1（17:30 開始暗、19:30 全夜；05:00 開始亮、06:30 全亮） */
export function nightK(hour: number) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 19.5 || h < 5) return 1;
  if (h >= 17.5) return (h - 17.5) / 2;
  if (h < 6.5) return 1 - (h - 5) / 1.5;
  return 0;
}

/** 碼頭近到多少公尺、又在畫面內，就收起碼頭指示 */
export const DOCK_IND_NEAR = 45;
/** 離碼頭這麼近（公尺）不論看不看得到都收起 */
export const DOCK_IND_HERE = 8;
/**
 * 畫面邊緣的碼頭指示位置（純數學，可測）：
 * ndc＝碼頭投影（-1～1），behind＝在鏡頭後面；ins＝四邊要避開的 px（按鈕／搖桿）。
 * 回 null＝碼頭在畫面內而且夠近（不用指）；否則回指示中心 px 與箭頭角度（0°＝朝右，順時針）。
 */
export function dockEdge(ndcX: number, ndcY: number, behind: boolean, W: number, H: number, dist: number,
  ins: { l: number; r: number; t: number; b: number; bl?: readonly [number, number]; br?: readonly [number, number] }, near: number = DOCK_IND_NEAR, here: number = DOCK_IND_HERE) {
  const minX = ins.l, maxX = W - ins.r, minY = ins.t, maxY = H - ins.b;
  const px = W / 2 + ndcX * W / 2, py = H / 2 - ndcY * H / 2;
  const ccx = (minX + maxX) / 2, ccy = (minY + maxY) / 2;
  // 就在碼頭旁邊（碼頭可能剛好在鏡頭下緣外）：不用指
  if (dist < here) return null;
  const inside = !behind && px >= minX && px <= maxX && py >= minY && py <= maxY;
  if (inside && dist < near) return null;
  if (inside) {
    // 看得到但很遠：在碼頭正上方一點、箭頭朝下指著它
    return { x: px, y: Math.max(minY, py - 34), deg: 90, edge: false };
  }
  let dx = px - ccx, dy = py - ccy;
  if (behind) {
    // 鏡頭後面：貼左／右邊（往下斜一點），不要擺在畫面正下方蓋住自己的船
    const sx = -(px - W / 2);
    dx = sx >= 0 ? 1 : -1; dy = 0.5 * (maxY - minY) / Math.max(1, maxX - minX);
  }
  let k = Infinity;
  if (dx > 0) k = Math.min(k, (maxX - ccx) / dx); else if (dx < 0) k = Math.min(k, (minX - ccx) / dx);
  if (dy > 0) k = Math.min(k, (maxY - ccy) / dy); else if (dy < 0) k = Math.min(k, (minY - ccy) / dy);
  if (!isFinite(k)) k = 0;
  let ex = ccx + dx * k, ey = ccy + dy * k;
  // 角落避讓：左下搖桿、右下按鈕欄
  if (ins.bl && ex < ins.bl[0] && ey > H - ins.bl[1]) ey = H - ins.bl[1];
  if (ins.br && ex > W - ins.br[0] && ey > H - ins.br[1]) ey = H - ins.br[1];
  return { x: ex, y: ey, deg: Math.atan2(dy, dx) * 180 / Math.PI, edge: true };
}

export type ScreenBox = { l: number; t: number; r: number; b: number };
/**
 * 碼頭指示不要壓到按鈕：指示框（中心 x,y 往外 hw／上 up／下 down）跟任何按鈕框重疊，
 * 就往上下左右四個方向推出去，選移動最少、而且還在畫面內的；推完可能碰到別顆，最多重複幾次。
 */
export function avoidBoxes(x: number, y: number, W: number, H: number, boxes: readonly ScreenBox[],
  sz: { hw: number; up: number; down: number } = { hw: 30, up: 24, down: 42 }, pad = 6) {
  for (let it = 0; it < 5; it++) {
    let moved = false;
    for (const q of boxes) {
      const l = q.l - sz.hw - pad, r = q.r + sz.hw + pad, t = q.t - sz.down - pad, b = q.b + sz.up + pad;
      if (x <= l || x >= r || y <= t || y >= b) continue;
      let best: [number, number] | null = null, bd = Infinity;
      for (const [cx, cy] of [[x, t], [x, b], [l, y], [r, y]] as [number, number][]) {
        if (cx < sz.hw || cx > W - sz.hw || cy < sz.up || cy > H - sz.down) continue;
        const d = Math.abs(cx - x) + Math.abs(cy - y);
        if (d < bd) { bd = d; best = [cx, cy]; }
      }
      if (!best) continue;
      x = best[0]; y = best[1]; moved = true;
    }
    if (!moved) break;
  }
  return { x, y };
}

/** 撈箱子距離（伺服器 3.8／2.2；金箱 5.5／3.5，客戶端略嚴） */
export const DRIFT = { boatR: 3.3, swimR: 1.8, goldBoatR: 5, goldSwimR: 3.1, bobHz: 1.7 };
/** 最近的漂流箱（沒有回 null） */
export function nearestDrift<T extends { x: number; z: number }>(x: number, z: number, boxes: readonly T[]) {
  let best: T | null = null, bd = Infinity;
  for (const b of boxes) { const d = Math.hypot(b.x - x, b.z - z); if (d < bd) { bd = d; best = b; } }
  return best ? { box: best, dist: bd } : null;
}

/** 右下操作鈕那一欄，由下往上的順序（plazaBoats 每 0.12 秒排一次） */
export const ACT_STACK_IDS = ['poseBtn', 'medBtn', 'standBtn', 'giveUp', 'boatQuickRow', 'boatMenuBtn', 'boatDive', 'boatShell', 'puffBtn', 'mgFireBtn', 'mgReloadBtn', 'fishBar', 'boatRackBar'] as const;
/** 左下格線／左下列／船務抽屜裡的鈕不要排進右欄；廣場閒逛的藥品例外（CSS 會改 fixed 排在動作鈕上面） */
export function actStackSkipLeft(id: string, parentId: string | null | undefined, plazaRoam: boolean) {
  if (parentId === 'boatMenuGrid' || parentId === 'boatQuickRow') return true;
  if (parentId !== 'btnsCorner' && parentId !== 'btnsL') return false;
  return !(plazaRoam && id === 'medBtn');
}
/** 依序疊高：看不到的（高度 0）回 -1、不佔位；回傳每顆的 CSS bottom（px） */
export function stackActs(heights: readonly number[], base: number, gap = 8) {
  let y = base;
  return heights.map(h => { if (!(h > 0)) return -1; const b = Math.round(y); y += h + gap; return b; });
}
