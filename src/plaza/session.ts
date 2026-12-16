import * as THREE from 'three';
import { PB } from './boats/boatLogic';
import { PROM_MAX_Z, PROM_MIN_Z, promWalkClamp, setPromSandOpen } from './promenade';
import { trophyActions, trophyEnabled, trophyList, trophyMyKey, setTrophies, upsertTrophy, setTrophyMe, resetTrophies, checkPlace, trophyViewText, type TrophyAction, type PlaceCheck } from './trophyBoards';
import { hallEnabled, hallMine, hallMyKey, hallObstacles, hallSlotOf, nearestHallTank, resetHall, setHall, upsertHall, type HallTank } from './aquaHall';
import { makeAquaHall, type AquaHallView } from './aquaHallView';
import { closeHallSee, hallAquaFrom, openHallSee } from './aquaHallUi';
import { aquaUpdate } from '../aquarium/aquaUi';
import { fishDexMerge, fishDexRows } from './boats/fishDex';
import { goldRecordBought } from './boats/fishGold';
import { claimAquaPayouts } from '../aquarium/aquaPay';
import { ISLET, isletWalkClamp } from './islet';
import { TOILET_MARK, toiletWalkClamp } from './toiletMark';
import { PlazaClient } from './hubClient';
import {
  PILE_COUNT, SLOTS_PER_PILE, PLAZA_CAPACITY, WALK_BOUND, SIT_DIST, plazaWalkBounds, plazaClampWalk, plazaCafeObstacles, NORTH_DOCK,
  seatPose, seatKey, nearestFreeSeat, nearestFreePlaceSeat, pileObstacles, pileCenter, randomWalkSpawn, resolveWalkSpawn,
  isSmokePile, isLeisurePile, isRestPile, isMgPile, plazaSmokeObstacles, isPlazaAber, SMOKE_PILE_ID, SMOKE_ABER_SLOT,
  MG_PILE_ID, MG_SIT_PRICE, MG_SIT_AMMO, MG_SIT_MS, CENTER_PILE_ID, CENTER_SEAT_COUNT,
  type PlazaSeatRef, type PlazaSpawnMemory,
  SHED_DOORS, shedDoorAt, plazaShedObstacles, foodStallAt, foodQueueSlot, foodQueueAt, foodStallSpawn, cookObstacles, cookSeatAt, cookSeatPos, cookPanPos, cookPlatePos, COOK_SEATS,
  setPlazaCookPiles, FOOD_USE_MS,
} from './layout';
import { plazaShedPosts } from './props';
import { shedName } from './shedRow';
import { plazaStallObstacles } from './ambiance';
import { fishTrophyObstacles } from './boats/fishTrophy';
import { plazaSyncMoving, syncWalkSpeed as walkSpeedFromSamp } from './walkSync';
import { weighHoistObstacles } from './hoistLayout';
import { buildPlazaMapMarkers, drawPlazaMap } from './map';
import { createPlazaWorldView, tickPlazaTags, type PlazaWorldView } from './worldView';
import type { PlazaAimTarget, PlazaChat, PlazaPlayer, PlazaShellEvent, PlazaShellHitEvent, PlazaSnapshot, PlazaStealEvent, PlazaGrillOyster, PlazaGrillTakenEvent, PlazaSeatWish, PlazaSeatWishEnd, PlazaFoodQueue, PlazaCookState } from './types';
import { makeCookArea, type CookArea } from './cookArea';
import { comboName, comboHasFood } from '../cook/combo';
import { feedLine } from '../cook/feedScore';
import { buildDish, buildPlate, disposeDish } from '../cook/dish3d';
import { cookedDishCount, feedBusy } from '../cook/feed';
import { plazaDisplayName, normSeatWishEnd } from './types';
import { postDiscordPlazaChat, postDiscordPlazaPresence } from '../core/discord';
import { plazaSoftCapClient } from '../core/economy';
import { myTag } from '../meta/social';
import { achCheck, achS } from '../meta/achievements';
import { parseCosmetics } from './cosmetics';
import { apoLine } from '../shop/apoTalk';
import { clipFlagText, flagErrText, flagPlantPos, flagSlowText, type PlazaFlagState } from './flags';
import { flagSpotErr } from './flagSpot';
import { pileDiffOf, pileDiffName, parsePileDiffs, weightsFor, PILE_DIFF_MIXED } from './pileDiff';
import { rejoinOkNotice, rejoinNoticeRepeat, type RejoinSeatResult } from './reconnectNotice';
import { netReconnectingText, netClosedText, netRejoinFailText, netManualFailText, netBootFailText, NET_BOOT_ERROR_TEXT } from './netNotice';

export type PlazaDeps = {
  id: string;
  nick: () => string;
  toast: (t: string, c?: string, sec?: number, place?: 'mid' | 'top') => void;
  audio: () => void;
  scene: THREE.Scene;
  camera: () => THREE.Camera;
  /** 遠端進場預編譯著色器用 */
  renderer?: THREE.WebGLRenderer;
  /** 預熱遠端角色／臉盆進 GPU（visible=false 也要先暖，否則準心第一次掃到才卡） */
  warmGpu?: (root: THREE.Object3D) => void;
  bubbles: HTMLElement;
  /** 與工寮同款蚵殼幾何／材質 */
  shellGeo: THREE.BufferGeometry;
  shellMat: THREE.Material;
  /** 連上後進廣場自由走動 */
  enterWalk: () => void;
  /** 第一次坐下：開始無 NPC 剝蚵工班 */
  beginShift: (pileId: number, slot: number) => void;
  /** 已在工班中再坐下（換位） */
  resumeSit: (pileId: number, slot: number) => void;
  /** 重連後搶回原位：盆子換成這桌難度並補滿（手上那顆照舊） */
  refillBasin?: () => void;
  /** 吸菸區坐下：不開剝蚵工班 */
  enterSmokeSit: (slot: number) => void;
  /** 樸子腳門口等純坐座位：不抽菸、不開工班 */
  enterRestSit: (slot: number) => void;
  /** 蚵仔機關槍座：上機；fromMeat＝用碗內蚵肉當子彈（發射才扣碗） */
  enterMgSit: (slot: number, expireAt: number, ammo: number, fromMeat?: boolean) => void;
  /** 讀取／扣除金錢（機關槍付費） */
  getMoney: () => number;
  spendMoney: (n: number, reason: string) => boolean;
  /** 扣除／退回碗內庫存當子彈（不重算本趟入碗結算數；負數＝退庫存） */
  spendBowlMeat: (n: number, reason: string) => boolean;
  /** 站起恢復走動（不結束工班） */
  goWalk: () => void;
  applySeatPose: (pos: THREE.Vector3, yaw: number) => void;
  getPhase: () => string;
  /** 同步用相位（可含 throwAim 等表現態；預設同 getPhase） */
  getSyncPhase?: () => string;
  /** 本趟入碗結算數（換座位不重算） */
  getCount: () => number;
  /** 碗內尚可動用（機關槍子彈／同步給別人偷） */
  getBowlStock: () => number;
  getWalkXZ: () => { x: number; z: number };
  getYaw: () => number;
  getMoving: () => boolean;
  /** 自己正在釣魚：Sync 不送走路（搖桿按著人其實沒動） */
  getFishing?: () => boolean;
  /** 在船上或水裡：世界座標跟著載具走，不當成走路 */
  getMounted?: () => boolean;
  /** 是否正撐傘（同步給其他人） */
  getUmb: () => boolean;
  /** 坐下時左右轉頭（相對座位）；第一人稱走動也可送，第三人稱走動為 0 */
  getLookYaw?: () => number;
  /** 機關槍槍管用：含環視 flYaw，需與鏡頭一致 */
  getAimYaw?: () => number;
  /** 視角俯仰；第三人稱走動鎖 0，其餘照本機 */
  getPitch?: () => number;
  /** 是否第三人稱（走動時用來決定要不要鎖頭／俯仰同步） */
  getTpv?: () => boolean;
  /** 目前五件裝備 id（進場／換裝同步） */
  getOutfit?: () => { hair: string; head: string; hand: string; body: string; legs: string; feet: string };
  /** 目前廣場外觀旗標（進場／開關後同步） */
  getCosmetics?: () => string;
  /** 本機是否已買廣場旗幟 */
  ownsFlag?: () => boolean;
  /** 機關槍：遠端開火／自己被打／廣場提示 */
  onMgFire?: (e: import('./hubClient').PlazaMgFireEvent) => void;
  onMgHit?: (e: import('./hubClient').PlazaMgHitEvent) => void;
  onPlazaAlert?: (e: { kind?: string; text: string; nick?: string; connId?: string; expireAt?: number; ammo?: number }) => void;
  /** 機關槍時間到被伺服器踢下 */
  onMgExpired?: () => void;
  /** 別人丟殼飛過（含打向自己，先播飛行動畫） */
  onShellThrow?: (e: PlazaShellEvent) => void;
  /** 殼飛到自己：結算擋／中 */
  onShellInbound?: (e: PlazaShellEvent) => void;
  /** 自己丟的殼被對方完美反彈打回來 */
  onShellReflectHit?: (e: PlazaShellEvent) => void;
  /** 自己丟的殼被對方雨傘擋住（非完美反彈） */
  onShellBlocked?: (e: PlazaShellEvent) => void;
  /** 有人被殼砸中：全場噴血 */
  onShellHit?: (e: PlazaShellHitEvent) => void;
  onNpcMoon?: (e: any) => void;
  /** 偷肉結果（含自己被偷） */
  onStealResult?: (e: PlazaStealEvent) => void;
  /** 共烤蚵同步 */
  onGrillUpsert?: (o: PlazaGrillOyster) => void;
  onGrillRemove?: (id: string, byConnId: string, byNick: string) => void;
  onGrillTaken?: (e: PlazaGrillTakenEvent) => void;
  /** 其他人的阿珀垃圾話（顯示在那隻阿珀頭頂） */
  onPetSay?: (e: { connId: string; pid: string; line: number }) => void;
  /** 其他人的阿珀貓拳 */
  onPetPunch?: (e: { connId: string; pid: string; targetConnId: string; stole: boolean; scold: number }) => void;
  track: (t: string, d?: Record<string, unknown>) => void;
  onPayout: (clamped: number, meta: { oysters: number; dur: number; raw: number }) => void;
  /** 廣場任務獎金（送座位等），走跟死鬥一樣的入帳路徑 */
  grantMoney?: (amount: number, via: string) => void;
  persist?: () => void;
  onExit: () => void;
  /** 入場時連不上後端：不要進廣場，回主選單 */
  onEnterFail?: (err?: string) => void;
  /** 讀取上次離開廣場的站位 */
  getPlazaSpawn?: () => PlazaSpawnMemory | null | undefined;
  /** 離開時寫入站位（坐著離開會帶 pileId/slot） */
  persistPlazaSpawn?: (spawn: PlazaSpawnMemory) => void;
  /** 離開廣場前（記站位之前）：海面把人送回岸上 */
  beforeClose?: () => void;
  /** 省電模式（廣場簡化／降負載） */
  getEco?: () => boolean;
  /** 北碼頭工寮：是否已解鎖、提示文字、站在圈內按「進入」 */
  shedUnlocked?: (loc: string) => boolean;
  shedPromptInfo?: (loc: string) => string;
  openShedDoor?: (loc: string) => void;
  /** 站在食材攤圓圈按「逛食材攤」 */
  openFoodStall?: () => void;
  /** 食材攤時間到／被踢：關掉購買畫面 */
  closeFoodStall?: () => void;
  /** 烹煮區：佔到位子後開煎台面板、面板是否開著、關面板（不回呼放位子）、開圖鑑看某盤 */
  openCook?: (seat: number) => void;
  cookOpen?: () => boolean;
  closeCook?: () => void;
  openCookDex?: (combo?: number, owner?: string) => void;
  /** 食材攤購買畫面是否開著 */
  foodStallOpen?: () => boolean;
  /** 自己裝備了寵物（坐姿時寵物在頭頂、聊天泡泡要讓位） */
  hasOwnPet?: () => boolean;
  /** 自己頭上帽子高出髮蓋頂的量（公尺）；有寵物+坐姿時聊天泡泡要再多抬這麼多 */
  selfHatLift?: () => number;
  /** 1v1 競速：連 Race hub、關休閒玩法 */
  race?: {
    code: string;
    mode: string;
    param?: number;
    goalMeat?: number;
    durationSec?: number;
    /** 雙方共用蚵仔抽取種子 */
    fairSeed?: number;
    onState?: (snap: any) => void;
    onResults?: (r: any) => void;
  };
  /** 多人休閒房：連 Party hub、中央八座 */
  party?: {
    code?: string;
    create?: boolean;
    onState?: (snap: any) => void;
  };
};

let active = false;
/** 1v1 競速（獨立 Race hub） */
let raceMode = false;
/** 多人休閒房（獨立 Party hub；與 raceMode 互斥） */
let partyMode = false;
/** 雙方共用蚵仔 RNG 種子；0＝未就緒 */
let raceFairSeed = 0;
/** 第幾次補盆（雙方同步遞增） */
let raceFillGen = 0;
/** 競速入場中：先忽略 State 搶套座位，等 enterWalk 後再強制坐好 */
let raceBooting = false;
/** 已成功進場並公告過（離場才再公告；重連／連線失敗不重複） */
let plazaIoAnnounced = false;
let client: PlazaClient | null = null;
let view: PlazaWorldView | null = null;
let ui: HTMLElement | null = null;
let myPile: number | null = null;
let mySlot: number | null = null;
let snap: PlazaSnapshot | null = null;
let seatWishes: PlazaSeatWish[] = [];
const paidWishIds = new Set<string>();
let phaseTimer = 0;
/** 廣場地圖重畫累積（開著才跑） */
let mapRedrawAcc = 0;
let deps: PlazaDeps | null = null;
let seated = false;
let shiftStarted = false;
let near: PlazaSeatRef | null = null;
let nearCarry: { connId: string; nick: string } | null = null;
let nearPlace: PlazaSeatRef | null = null;
/** 站在哪間工寮的門口圓圈內 */
let nearShed: string | null = null;
/** 站在食材攤圓圈內（一般廣場才有，休閒房／競速不開） */
let nearFood = false;
/** 食材攤排隊（伺服器權威）；foodQOff＝伺服器時間−本機時間 */
let foodQ: PlazaFoodQueue | null = null;
let foodQOff = 0;
/** 舊伺服器沒有排隊方法：直接開購買畫面 */
let foodQOk = true;
let nearFoodQ = false;
let foodBusy = false;
/** 排隊鎖位：目前站位（平滑往目標走） */
let foodPin: { x: number; z: number } | null = null;
let foodPinAt = 0;
/** 剛輪到：先走到攤前圓圈 */
let foodGlide = false;
/** 烹煮區（伺服器權威座位／展示盤） */
let cookSt: PlazaCookState | null = null;
let cookArea: CookArea | null = null;
let mySeat: number | null = null;
let nearCook: number | null = null;
let nearPlate: { combo: number; nick: string } | null = null;
let cookBusy = false;
let cookOk = true;
let cookSendAt = 0;
let cookPend: [number, number] | null = null;
let cookTimer = 0;
/** 新伺服器 Join 會帶 carryNpc；舊服沒有則不顯示抱起／放下 */
let carryNpcOk = false;
/** 新伺服器 Join 會帶 flags 陣列；舊服沒有則不顯示插旗 */
let flagOk = false;
let flagList: PlazaFlagState[] = [];
let myFlagText: string | null = null;
let plantBusy = false;
let sittingBusy = false;
/** 本機機關槍是否用碗內蚵肉當子彈（重連還原用；買彈夾後清掉） */
let mgFromMeat = false;
/** 斷線後手動重連 timer */
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
/** 手機切到背景再回來：背景超過這麼久就先確認連線（socket 常常看起來連著、其實已經死了） */
const RESUME_PROBE_MS = 15_000;
let hiddenAt = 0;
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = performance.now(); return; }
    const away = hiddenAt ? performance.now() - hiddenAt : 0;
    hiddenAt = 0;
    if (active && client && away >= RESUME_PROBE_MS) void client.probe();
  });
}
let netDown = false;
/** 聊天縮小時未讀數；打開後清零 */
let chatUnread = 0;
let chatPeekTimer: ReturnType<typeof setTimeout> | null = null;

export const isPlazaActive = () => active;
export const isPlazaRaceMode = () => raceMode;
export const isPlazaPartyMode = () => partyMode;
export function setRaceFairSeed(seed: number) {
  const s = (seed >>> 0) || 1;
  // 同一場重連／重複 State：不要把補盆代數歸零，否則雙方序列會岔開
  if (raceFairSeed === s) return;
  raceFairSeed = s;
  raceFillGen = 0;
}
export function raceBeginBasinFill(): (() => number) | null {
  if (!raceMode || !raceFairSeed) return null;
  let s = (raceFairSeed ^ Math.imul(raceFillGen + 1, 0x9e3779b9)) >>> 0;
  if (!s) s = 1;
  raceFillGen++;
  return () => {
    // mulberry32
    s |= 0; s = s + 0x6D2B79F5 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export const plazaSeated = () => seated;
export const plazaSittingBusy = () => sittingBusy;
export const plazaShiftStarted = () => shiftStarted;
export function plazaMySeat() { return myPile != null && mySlot != null ? { pileId: myPile, slot: mySlot } : null; }
/** 坐下撈一把時用的桌種權重；無座或非剝蚵堆當綜合；競速固定綜合 */
export function plazaScoopWeights(): number[] {
  if (raceMode) return weightsFor(PILE_DIFF_MIXED);
  const seat = plazaMySeat();
  const kind = pileDiffOf(seat ? seat.pileId : -1, snap?.pileDiffs);
  return weightsFor(kind < 0 ? PILE_DIFF_MIXED : kind);
}

/** 休閒房圍牆半寬（與 worldView partyHalf 對齊，略內縮當可走界） */
const PARTY_WALK_HALF = 6.4;

/** @deprecated 對稱邊界；走動請用 plazaWalkRect */
export function plazaWalkBound() { return partyMode ? PARTY_WALK_HALF : WALK_BOUND; }
export function plazaWalkRect() {
  if (partyMode) {
    const c = pileCenter(CENTER_PILE_ID);
    return {
      minX: c.x - PARTY_WALK_HALF,
      maxX: c.x + PARTY_WALK_HALF,
      minZ: c.z - PARTY_WALK_HALF,
      maxZ: c.z + PARTY_WALK_HALF,
    };
  }
  if (raceMode) {
    const c = pileCenter(0);
    const h = 3.1;
    return { minX: c.x - h, maxX: c.x + h, minZ: c.z - h, maxZ: c.z + h };
  }
  // 一般廣場：西側長碼頭可以走到尾端（出了西緣只准在碼頭寬度內，見 plazaWalkClamp）
  // 南／北緣外：海堤步道＋觀景台（CR-38）。西緣外：碼頭，以及更西的沙洲（CR-39，見 isletWalkClamp）
  // 壽島馬桶（t2170u）在西北海上，z 比步道還北：範圍放到塊外一點（實際能不能站由 toiletWalkClamp 管）
  return { ...plazaWalkBounds(), minX: ISLET.cx - ISLET.r - 0.8, minZ: Math.min(PROM_MIN_Z, TOILET_MARK.z - 3), maxZ: PROM_MAX_Z };
}
/** 西側碼頭：出了廣場西緣只准在碼頭木板上（往位移較小的方向推回） */
function pierWalkClamp(p: { x: number; z: number }) {
  if (p.x >= PB.shoreX) return;
  const hw = PB.pierHalfW - 0.3;
  if (Math.abs(p.z) <= hw) {
    // 碼頭中線不再延伸到海裡（沙洲是獨立的一塊，不從碼頭走過去）
    if (p.x < PB.pierX1 + 0.35) p.x = PB.pierX1 + 0.35;
    return;
  }
  const dx = PB.shoreX - p.x, dz = Math.abs(p.z) - hw;
  if (dx <= dz) p.x = PB.shoreX; else p.z = Math.sign(p.z) * hw;
}
/** 東延咖啡前庭夾限（在矩形夾限之後呼叫）；休閒房／單挑只夾矩形 */
export function plazaWalkClamp(p: { x: number; z: number }, prevX = p.x, prevZ = p.z) {
  if (partyMode || raceMode) {
    const r = plazaWalkRect();
    p.x = Math.max(r.minX, Math.min(r.maxX, p.x));
    p.z = Math.max(r.minZ, Math.min(r.maxZ, p.z));
    return;
  }
  // 沙洲上：只准留在沙洲／棧橋（不要再套碼頭夾限，免得被拉回碼頭西端）
  // 壽島馬桶上（t2170u）：只准在水泥塊上
  if (toiletWalkClamp(p, prevX, prevZ) || isletWalkClamp(p, prevX, prevZ)) {
    foodPinWalk(p);
    if (mySeat != null) { const sp = cookSeatPos(mySeat); p.x = sp.x; p.z = sp.z; }
    return;
  }
  // 出了廣場南／北緣、在步道那條西岸帶上：只准在海堤步道／觀景台上（欄杆、上下層不會一步掉下去）
  // 走在步道上就不要再套工寮街夾限（不然西北角會被推回 |x|≤10.5）
  if (!promWalkClamp(p, prevX, prevZ)) {
    pierWalkClamp(p);
    plazaClampWalk(p);
    if (p.z < NORTH_DOCK.zMin) p.z = NORTH_DOCK.zMin;
  }
  foodPinWalk(p);
  if (mySeat != null) { const sp = cookSeatPos(mySeat); p.x = sp.x; p.z = sp.z; }
}
export function plazaPileObs(): [number, number, number][] {
  const out = pileObstacles();
  for (const p of plazaShedPosts()) out.push([p.x, p.z, 0.22]);
  for (const o of plazaStallObstacles()) out.push(o);
  for (const o of plazaShedObstacles()) out.push(o);
  for (const o of plazaSmokeObstacles()) out.push(o);
  for (const o of plazaCafeObstacles()) out.push(o);
  for (const o of cookObstacles()) out.push(o);
  for (const o of fishTrophyObstacles()) out.push(o);
  for (const o of weighHoistObstacles()) out.push(o);
  for (const o of hallObstacles()) out.push(o);
  return out;
}
/** 走動時遠端玩家碰撞圓 `[x,z,r,isLie]`（擋路不推擠；坐下略過） */
export function plazaWalkBodies(): [number, number, number, number][] {
  return view?.walkBodies() ?? [];
}
/** 遠端／廣場阿婆的頭，供鏡頭靠近時暫時藏起 */
export function plazaHeadObjects(): THREE.Object3D[] {
  return view?.headObjects() ?? [];
}
/** 入場障礙：棚柱＋攤位 */
function plazaSpawnExtraObs(): [number, number, number][] {
  const posts: [number, number, number][] = plazaShedPosts().map(p => [p.x, p.z, 0.22]);
  return [...posts, ...plazaStallObstacles(), ...plazaSmokeObstacles(), ...plazaCafeObstacles(), ...cookObstacles(), ...fishTrophyObstacles(), ...weighHoistObstacles()];
}

/** 入場隨機站位（避開蚵堆／棚柱／攤位，面向中心） */
export function plazaRandomSpawn() {
  return randomWalkSpawn(plazaSpawnExtraObs());
}

/** 目前有人坐的座位（入場用；不含自己，因尚未坐下） */
function occupiedSeatKeys(): Set<string> {
  const t = new Set<string>();
  for (const p of snap?.players ?? []) {
    if (p.carriedBy || (p.isNpc && (p.phase || '') === 'moon')) continue; // 被抱走／飛彈飛走的阿婆讓出座位
    if (!p.seated || p.pileId < 0 || p.slot < 0) continue;
    t.add(seatKey(p.pileId, p.slot));
  }
  return t;
}

/** 入場站位：優先上次離開位置；坐著離開且椅被佔則站旁邊避開 */
export function plazaResolveEnterSpawn() {
  return resolveWalkSpawn(deps?.getPlazaSpawn?.() ?? null, {
    extraObs: plazaSpawnExtraObs(),
    takenSeats: occupiedSeatKeys(),
  });
}
const CARRY_DIST = 0.95;

function myCarriedNpc(): PlazaPlayer | null {
  const cid = client?.connectionId ?? '';
  if (!cid) return null;
  return snap?.players.find((p) => p.isNpc && p.carriedBy === cid) ?? null;
}

export function plazaCarrying() { return !!myCarriedNpc(); }

/** 抱著的阿婆不是自己放下就不見了：抱太久被放在原地，提示一下 */
let carryWatchId = '';
let carryPlacing = false;
function checkCarryLost() {
  const n = myCarriedNpc();
  if (n) { carryWatchId = n.connId; return; }
  if (!carryWatchId) return;
  const id = carryWatchId;
  carryWatchId = '';
  if (carryPlacing) return;
  const p = snap?.players.find((x) => x.connId === id);
  if (p && (p.phase || '') === 'stand') deps?.toast(`抱太久手痠了，${npcWho(p)}先放在原地站著`, '#ffb08a');
}

function npcWho(p?: { pid?: string; nick?: string } | null) {
  return p && isPlazaAber(p) ? '阿伯' : '阿婆';
}

function seatLabel(pileId: number, slot: number) {
  if (pileId === SMOKE_PILE_ID && slot === SMOKE_ABER_SLOT) return '吸菸區・阿伯的位子';
  if (pileId === 100) return `吸菸區・座 ${slot + 1}`;
  if (pileId === 101) return `多那芝吸菸區・座 ${slot + 1}`;
  if (pileId === 102) return `樸子腳・座 ${slot + 1}`;
  if (isMgPile(pileId)) {
    const meats = deps?.getBowlStock() ?? 0;
    return meats > 0
      ? `蚵仔機關槍・座 ${slot + 1}　碗內 ${meats} 顆可當子彈`
      : `蚵仔機關槍・座 ${slot + 1}　花 $${MG_SIT_PRICE}／${MG_SIT_AMMO} 發`;
  }
  if (slot >= SLOTS_PER_PILE) return `第 ${pileId + 1} 堆・阿婆座 ${slot - SLOTS_PER_PILE + 1}${pileDiffSeatSuffix(pileId)}`;
  return `第 ${pileId + 1} 堆・座 ${slot + 1}${pileDiffSeatSuffix(pileId)}`;
}

function pileDiffSeatSuffix(pileId: number): string {
  // 單挑／多人休閒房不顯示難易度；公開廣場照常
  if (partyMode || raceMode) return '';
  const name = pileDiffName(pileDiffOf(pileId, snap?.pileDiffs));
  return name ? `（${name}）` : '';
}

export type PlazaNearPrompt = {
  kind: 'sit' | 'carry' | 'place' | 'shed' | 'shop' | 'trophy' | 'hall';
  info: string;
  btn: string;
  /** 按鈕線條圖示 class（預設椅子） */
  icon?: string;
  /** 第二顆按鈕（機關槍：碗內蚵肉當子彈） */
  altBtn?: string;
  altIcon?: string;
  /** 第二顆按鈕的用途（預設＝機關槍用蚵肉） */
  altAct?: 'feed' | 'trophyPlace' | 'trophyRemove' | 'hallRelease';
  /** 主按鈕的用途（展示板：查看／擺展示板；水族館：使用／查看） */
  act?: 'trophyView' | 'trophyPlace' | 'hallClaim' | 'hallSee';
  shedLoc?: string;
  pileId?: number;
  slot?: number;
};

/** 機關槍上機：money＝付錢滿彈；meat＝碗內蚵肉當子彈；auto＝有肉優先用肉 */
export type PlazaMgPay = 'money' | 'meat' | 'auto';

export function plazaNearPrompt(): PlazaNearPrompt | null {
  if (!active || seated) return null;
  if (nearShed) {
    const name = shedName(nearShed);
    if (carryNpcOk && myCarriedNpc()) return { kind: 'shed', info: `${name}　抱著人不能進去`, btn: '先放下再進去', icon: 'ic-lock', shedLoc: nearShed };
    const open = deps?.shedUnlocked?.(nearShed) ?? true;
    return {
      kind: 'shed',
      info: deps?.shedPromptInfo?.(nearShed) ?? name,
      btn: open ? `進入 ${name}` : `解鎖 ${name}`,
      icon: open ? 'ic-pin' : 'ic-lock',
      shedLoc: nearShed,
    };
  }
  const fq = foodQPrompt() ?? cookPrompt();
  if (fq) return fq;
  if (carryNpcOk && myCarriedNpc()) {
    if (!nearPlace) return null;
    const w = seatWishes.find(x => x.npcConnId === myCarriedNpc()!.connId);
    const atTarget = !!(w && w.pileId === nearPlace.pileId && w.slot === nearPlace.slot);
    return { kind: 'place', info: atTarget ? `送到這裡：${seatLabel(nearPlace.pileId, nearPlace.slot)}` : seatLabel(nearPlace.pileId, nearPlace.slot), btn: atTarget ? '送到這裡' : '放這裡', pileId: nearPlace.pileId, slot: nearPlace.slot };
  }
  if (carryNpcOk && nearCarry) {
    const carry = nearCarry;
    const w = seatWishes.find(x => x.npcConnId === carry.connId);
    const info = w ? (w.carrierConnId && w.carrierConnId !== plazaConnId() ? '已有人在送' : (w.line || `${carry.nick}　站旁邊就能抱起來`)) : `${carry.nick}　站旁邊就能抱起來`;
    const feed = feedable(carry.nick);
    return { kind: 'carry', info, btn: carry.nick === '阿伯' ? '抱起阿伯' : '抱起阿婆', ...(feed ? { altBtn: '請阿婆吃', altIcon: 'ic-bowl', altAct: 'feed' as const } : {}) };
  }
  if (near) {
    const mg = isMgPile(near.pileId);
    return {
      kind: 'sit',
      info: seatLabel(near.pileId, near.slot),
      btn: mg ? `花錢 $${MG_SIT_PRICE}` : '坐這裡',
      icon: mg ? 'ic-coin' : undefined,
      altBtn: mg ? '用我的蚵仔肉' : undefined,
      altIcon: mg ? 'ic-oyster' : undefined,
      pileId: near.pileId,
      slot: near.slot,
    };
  }
  return hallPrompt() ?? trophyPrompt();
}

export function plazaNearSeat() { return nearPlace ?? near; }
/** 目前站在哪間工寮門口（沒有則 null） */
export function plazaNearShed() { return active && !seated ? nearShed : null; }
/** 目前站在食材攤圓圈內 */
export function plazaNearFood() { return active && !seated && nearFood; }
/** 點擊射線打到哪一堆（給補蚵用） */
export function plazaHitPile(raycaster: THREE.Raycaster): number | null {
  return view?.hitPile(raycaster) ?? null;
}
/** 自己坐下的那堆中心（補蚵飛出起點） */
const _pileOrigin = new THREE.Vector3();
export function plazaMyPileOrigin(out = _pileOrigin) {
  if (myPile == null || isLeisurePile(myPile)) return null;
  return pileCenter(myPile, out);
}

export function plazaConnId() { return client?.connectionId ?? ''; }
/** 廣場海面用：一般廣場的連線（休閒房／單挑沒有海） */
export function plazaBoatClient() { return raceMode || partyMode ? null : client; }
/** 休閒房房主增刪阿婆 */
export async function plazaSetNpcCount(count: number) {
  if (!partyMode || !client?.connected) return { ok: false as const, err: 'not_joined' };
  return client.setNpcCount(count);
}
export function plazaWorldView() { return view; }
export function plazaMyNick() { return deps?.nick() ?? ''; }

/** 坐下遠端玩家瞄準點 */
export function plazaAimTargets(leisureNpc = false, standPlayers = false): PlazaAimTarget[] {
  return view?.aimTargets(leisureNpc, standPlayers) ?? [];
}

/** 遠端目前頭部位置（飛殼追移動中的人）；找不到回 null */
export function plazaRemoteHead(connId: string) {
  return view?.remoteHead(connId) ?? null;
}

/** 與伺服器的來回時間（毫秒，平滑）；沒連線或還沒量到為 null */
export function plazaRttMs(): number | null {
  return client?.rttMs ?? null;
}

/** 遠端是否為阿婆；找不到回 null */
export function plazaRemoteIsNpc(connId: string) {
  return view?.remoteIsNpc(connId) ?? null;
}

export async function plazaThrowAt(
  targetConnId: string,
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
) {
  if (!client?.connected) return { ok: false as const, err: 'no_conn' };
  return client.throwAt(targetConnId, from.x, from.y, from.z, to.x, to.y, to.z);
}

/** 飛殼純視覺（丟空／丟地上），其他人看得到 */
export async function plazaShellFx(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
) {
  if (!client?.connected) return { ok: false as const, err: 'no_conn' };
  return client.shellFx(from.x, from.y, from.z, to.x, to.y, to.z);
}

/** 完美反彈：殼飛回原丟殼者並造成傷害 */
export async function plazaShellReflect(
  originalThrowerConnId: string,
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
) {
  if (!client?.connected) return { ok: false as const, err: 'no_conn' };
  return client.shellReflect(originalThrowerConnId, from.x, from.y, from.z, to.x, to.y, to.z);
}

/** 一般擋下：通知原丟殼者 */
export async function plazaShellBlocked(originalThrowerConnId: string) {
  if (!client?.connected) return { ok: false as const, err: 'no_conn' };
  return client.shellBlocked(originalThrowerConnId);
}

/** 飛彈鐵拳炸阿婆（伺服器先到先算） */
/** 離線測試用本機阿婆（只在連不到伺服器時出現，其他人看不到） */
const LOCAL_AMA = 'local-ama';
let localAmaOn = false, localAmaMoonUntil = 0;
function localAmaPlayer(phase: string) {
  return normPlayer({ connId: LOCAL_AMA, pid: 'npc-local', isNpc: true, nick: '阿婆', pileId: 1, slot: SLOTS_PER_PILE, seated: true, phase });
}
setInterval(() => {
  const want = !!(active && netDown && view);
  if (want && !localAmaOn) { localAmaOn = true; localAmaMoonUntil = 0; view!.upsert(localAmaPlayer('pick'), '\0'); }
  else if (!want && localAmaOn) { localAmaOn = false; try { view?.remove(localAmaPlayer('pick')); } catch { /* ignore */ } }
  else if (localAmaOn && localAmaMoonUntil && Date.now() > localAmaMoonUntil) { localAmaMoonUntil = 0; view!.setPhase(localAmaPlayer('pick')); }
}, 500);
export async function plazaMoonNpc(connId: string, from: { x: number; y: number; z: number }) {
  if (connId === LOCAL_AMA) {
    if (!localAmaOn || localAmaMoonUntil) return { ok: false as const, err: 'gone' };
    localAmaMoonUntil = Date.now() + 30_000; view?.setPhase(localAmaPlayer('moon')); view?.moonLaunch(connId, 700, from.x, from.z);
    void from; return { ok: true as const };
  }
  if (!client?.connected) return { ok: false as const, err: 'no_conn' };
  const r = await client.moonNpc(connId, from.x, from.y, from.z);
  if (r.ok) view?.moonLaunch(connId, 700, from.x, from.z);
  return r;
}

/** 被殼砸中：廣播噴血點給廣場所有人 */
export async function plazaShellHit(at: { x: number; y: number; z: number }) {
  if (!client?.connected) return { ok: false as const, err: 'no_conn' };
  return client.shellHit(at.x, at.y, at.z);
}

/** 機關槍開火（伺服器扣彈並廣播彈道） */
export async function plazaMgFire(
  from: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
) {
  if (!client?.connected) return { ok: false as const, err: 'no_conn' };
  return client.mgFire(from.x, from.y, from.z, dir.x, dir.y, dir.z);
}

/** 機關槍命中走動玩家 */
export async function plazaMgHit(targetConnId: string, at: { x: number; y: number; z: number }) {
  if (!client?.connected) return { ok: false as const, err: 'no_conn' };
  return client.mgHit(targetConnId, at.x, at.y, at.z);
}

/** 機關槍買彈夾（客戶端先扣款再呼叫） */
export async function plazaMgReload() {
  if (!client?.connected) return { ok: false as const, err: 'no_conn', ammo: 0 };
  const r = await client.mgReload();
  if (r.ok) mgFromMeat = false; // 之後改付費彈，不扣碗
  return r;
}

/** 本機瞄準機關槍管 */
export function plazaAimMg(slot: number, lookYaw: number, pitch: number) {
  view?.aimMg(slot, lookYaw, pitch);
}

/** 機關槍特效系統（子彈／火花／彈殼） */
export function plazaMgFx() {
  return view?.mgFx ?? null;
}

export function plazaMgMount(slot: number) {
  return view?.mgMounts[slot] ?? null;
}

export function plazaMgHitTargets() {
  return view?.mgHitTargets() ?? [];
}

/** 是否正坐在機關槍座 */
export function plazaOnMg() {
  return !!(seated && myPile != null && isMgPile(myPile));
}

/** 遠端丟殼甩臂 */
export function plazaPlayThrowFx(connId: string) {
  view?.playThrowFx(connId);
}

/** 阿婆被殼砸中（抱頭／貼布；對齊工寮） */
export function plazaNpcHurt(connId: string, gore = true) {
  view?.playNpcHurt(connId, { gore });
}

/** 吸菸區抽一口同步；離線／未連線不送；舊伺服器無方法時 invoke catch 略過 */
export async function plazaSendPuff(start: boolean, holdMs = 0) {
  if (!client?.connected) return { ok: false as const, err: 'no_conn' };
  return client.plazaPuff(start, holdMs);
}

/** 阿珀垃圾話：只送編號。未連線／舊服回 nosup，呼叫端改走本機氣泡。 */
export async function plazaPetSay(line: number) {
  if (!client?.connected) return { ok: false as const, err: 'nosup' };
  return client.petSay(line);
}

/** 阿珀貓拳同步。未連線／舊服回 nosup，本機仍可自己播動畫。 */
export async function plazaPetPunch(targetConnId: string, steal = false, scold = 0) {
  if (!client?.connected) return { ok: false as const, err: 'nosup', stole: false, scold };
  return client.petPunch(targetConnId, steal, scold);
}

export async function plazaStealFrom(targetConnId: string, caught = false) {
  if (!client?.connected) return { ok: false as const, err: 'no_conn', steal: undefined };
  return client.stealFrom(targetConnId, caught);
}

/** 共烤：放生蚵上烤網（lx/lz 相對堆心） */
export async function plazaGrillPlace(lx: number, lz: number, diff: number) {
  if (raceMode) return { ok: false as const, err: 'not_grill', oyster: undefined };
  if (myPile != null && view?.grill.tooClose(myPile, lx, lz)) return { ok: false as const, err: 'grill_overlap', oyster: undefined };
  if (!client?.connected) {
    // 離線單機烤：本機建一顆，烤熟／掀殼由烤網畫面自己推進
    if (myPile == null) return { ok: false as const, err: 'no_seat', oyster: undefined };
    const now = Date.now(), d = Math.max(0, Math.min(3, diff | 0));
    const oyster: PlazaGrillOyster = { id: 'off' + Math.random().toString(36).slice(2, 10), pileId: myPile, lx, lz, state: 'cooking', placedAt: now, openAt: now + 20000 + d * 800, ownerConnId: '', ownerNick: deps?.nick() ?? '', diff: d };
    return { ok: true as const, err: undefined, oyster };
  }
  return client.grillPlace(lx, lz, diff);
}
export async function plazaGrillFlip(oysterId: string) {
  if (!client?.connected) return { ok: true as const, err: undefined, oyster: undefined }; // 離線：本機已樂觀翻面
  return client.grillFlip(oysterId);
}
export async function plazaGrillTake(oysterId: string) {
  if (!client?.connected) return { ok: true as const, err: undefined, oyster: undefined, count: (deps?.getBowlStock() ?? 0) + 1 }; // 離線單機烤
  return client.grillTake(oysterId);
}
/** 點擊／最近可搶的共烤蚵（同堆 open／flipped） */
export function plazaGrillNearest(cx: number, cy: number, cam: THREE.Camera) {
  if (myPile == null || !view) return null;
  return view.grill.nearestAtPile(myPile, cam, cx, cy);
}
export function plazaGrillHit(raycaster: THREE.Raycaster) {
  return view?.grill.hit(raycaster) ?? null;
}
/** 本機樂觀更新（防連掀／連拿搶點） */
export function plazaGrillUpsertLocal(o: PlazaGrillOyster) {
  view?.grill.upsert(o);
}
export function plazaGrillRemoveLocal(id: string) {
  view?.grill.remove(id);
}

const ERR_ZH: Record<string, string> = {
  taken: '這個位子有人了',
  full: '廣場滿了，等有人離開再來',
  bad_seat: '位子不對',
  locked_seat: '競速不能換位置',
  not_joined: '還沒連上廣場',
  no_seat: '請先選位子',
  slow: '太快了，稍等一下',
  connect_fail: '連不上廣場伺服器',
  join_fail: '進廣場失敗',
  already_paid: '這一工已經結過算了',
  bad_token: '場次失效，請重新進廣場',
  no_target: '對方不在了',
  target_walk: '對方站起來了',
  bad_target: '不能對自己',
  empty: '碗裡沒肉了',
  throw_fail: '丟殼失敗',
  steal_fail: '偷失敗',
  other_pile: '只能偷同一堆的人',
  newcomer: '剛坐下要先剝一會才能偷',
  protected: '對方碗裡太少，先別偷',
  umb: '對方撐著傘，偷不到',
  busy: '對方正在撬殼，下手不了',
  immune: '對方剛被偷過，先等等',
  pair_cd: '同一個目標要隔一下再偷',
  victim_cap: '對方這分鐘被偷太多次了',
  steal_ban: '偷被抓太多次，先冷靜一下',
  watching: '阿婆正看著你，偷不到',
  grill_full: '烤網滿了，先等別人拿走',
  off_grill: '要點在烤網上',
  not_grill: '這裡不是烤蚵位',
  not_ready: '還沒烤開',
  no_mg: '不在機關槍座位上',
  no_ammo: '子彈打光了，先買彈夾',
  mg_time: '機關槍時間到了',
  target_seated: '對方坐著打不到',
  bad_dir: '瞄準方向不對',
  money: '錢不夠',
  already_flipped: '上殼掀掉了',
  need_flip: '先掀上殼再拿',
  gone: '被別人搶走了',
  carrying: '抱著阿婆時不能這樣',
  already_carry: '已經抱著一位阿婆了',
  seated: '請先站起來再抱阿婆',
  notcarrier: '不是你抱著的',
  carried: '阿婆正被抱著',
  notnpc: '這不是阿婆',
  far: '再靠近一點才能抱起阿婆',
  carry_fail: '抱不起來',
  place_fail: '放不下',
  wrong_pile: '只能動自己這堆烤網上的',
};

export function plazaZhErr(e?: string) { return (e && ERR_ZH[e]) || e || '失敗了'; }
function zhNpcErr(e: string | undefined, who: string) {
  const table: Record<string, string> = {
    carrying: `抱著${who}時不能這樣`,
    already_carry: '已經抱著一位了',
    seated: `請先站起來再抱${who}`,
    notcarrier: '不是你抱著的',
    carried: `${who}正被抱著`,
    notnpc: `這不是${who}`,
    far: `再靠近一點才能抱起${who}`,
    carry_fail: '抱不起來',
    place_fail: '放不下',
  };
  return (e && table[e]) || plazaZhErr(e);
}
function zhErr(e?: string) { return plazaZhErr(e); }

function forceResetPlazaLocal() {
  active = false; raceMode = false; partyMode = false; raceFairSeed = 0; raceFillGen = 0; seated = false; shiftStarted = false; netDown = false; plazaIoAnnounced = false;
  chatUnread = 0; hideChatPeek();
  clearReconnectTimer();
  const old = client; client = null;
  if (old) void old.disconnect({ depart: false });
  try { view?.dispose(); } catch { /* */ }
  view = null;
  try { ui?.remove(); } catch { /* */ }
  ui = null;
  clearPlazaHudLayout();
  myPile = null; mySlot = null; snap = null; seatWishes = []; paidWishIds.clear();
  deps = null; near = null; nearShed = null; nearFood = false; nearFoodQ = false; nearCarry = null; nearPlace = null; foodQ = null; foodPin = null; foodGlide = false; foodQOk = true; cookSt = null; cookArea = null; mySeat = null; nearCook = null; nearPlate = null; cookOk = true; cookPend = null;
  carryNpcOk = false; flagOk = false; flagList = []; resetTrophyState(); myFlagText = null;
  removeFlagBtn();
  teardownPlayersChrome();
  syncPlazaPeopleHud();
  try { document.body.classList.remove('raceMode', 'partyMode'); } catch { /* */ }
}

export function openPlaza(D: PlazaDeps) {
  // 上次入場半殘（active 卡住）時同步清掉再進，避免按鈕沒反應
  if (active) forceResetPlazaLocal();
  active = true;
  raceMode = !!D.race?.code;
  partyMode = !!(!raceMode && (D.party?.code || D.party?.create));
  // 一般廣場：第 5 堆＋中央堆是煎台；休閒房／競速中央桌照舊剝蚵
  setPlazaCookPiles(!raceMode && !partyMode);
  raceBooting = !!D.race?.code;
  seated = false; shiftStarted = false; plazaIoAnnounced = false; deps = D;
  myPile = null; mySlot = null; snap = null; seatWishes = []; paidWishIds.clear(); near = null; nearShed = null; nearFood = false; nearFoodQ = false; nearCarry = null; nearPlace = null; foodQ = null; foodPin = null; foodGlide = false; foodQOk = true; cookSt = null; cookArea = null; mySeat = null; nearCook = null; nearPlate = null; cookOk = true; cookPend = null; carryNpcOk = false; flagOk = false; flagList = []; resetTrophyState(); myFlagText = null; sittingBusy = false; mgFromMeat = false;
  raceFairSeed = 0; raceFillGen = 0;
  if (raceMode) {
    document.body.classList.add('raceMode');
    const fs = Number(D.race?.fairSeed ?? 0) | 0;
    if (fs) setRaceFairSeed(fs);
  }
  if (partyMode) document.body.classList.add('partyMode');
  D.audio();
  try {
    client = new PlazaClient();
    if (D.race?.code) client.raceCode = D.race.code;
    if (partyMode) {
      if (D.party?.code) client.partyCode = D.party.code;
      if (D.party?.create) client.partyCreate = true;
    }
    view = createPlazaWorldView(D.scene, D.bubbles, {
      shellGeo: D.shellGeo,
      shellMat: D.shellMat,
      // 手機或省電：少幾何／少燈；執行中仍可依 getEco 再降動態負載
      lowDetail: matchMedia('(pointer: coarse)').matches || !!D.getEco?.(),
      eco: () => !!D.getEco?.(),
      getTpv: () => !!D.getTpv?.(),
      hasOwnPet: () => raceMode ? false : !!D.hasOwnPet?.(),
      selfHatLift: () => D.selfHatLift?.() ?? 0,
      getRenderer: () => D.renderer,
      warmGpu: root => D.warmGpu?.(root),
      raceArena: raceMode,
      partyArena: partyMode,
    });
    if (!raceMode && !partyMode) { cookArea = makeCookArea(); view.root.add(cookArea.group); }
    buildUi();
    wireClient(D);
    void boot(D);
  } catch (e) {
    console.error('openPlaza', e);
    active = false;
    client = null;
    try { view?.dispose(); } catch { /* */ }
    view = null;
    try { ui?.remove(); } catch { /* */ }
    ui = null;
    clearPlazaHudLayout();
    deps = null;
    teardownPlayersChrome();
    D.onEnterFail?.('open_fail');
  }
}

async function abortEnter(D: PlazaDeps, err?: string) {
  active = false; seated = false; shiftStarted = false; netDown = false;
  clearReconnectTimer();
  syncPlazaPeopleHud();
  await client?.disconnect();
  client = null;
  view?.dispose(); view = null;
  ui?.remove(); ui = null;
  clearPlazaHudLayout();
  myPile = null; mySlot = null; snap = null; seatWishes = []; paidWishIds.clear(); near = null; nearShed = null; nearFood = false; nearFoodQ = false; nearCarry = null; nearPlace = null; foodQ = null; foodPin = null; foodGlide = false; foodQOk = true; cookSt = null; cookArea = null; mySeat = null; nearCook = null; nearPlate = null; cookOk = true; cookPend = null; carryNpcOk = false; flagOk = false; flagList = []; resetTrophyState(); deps = null;
  removeFlagBtn();
  D.onEnterFail?.(err);
}


function applySeatWishes(list: PlazaSeatWish[] | undefined | null) {
  seatWishes = Array.isArray(list) ? list.slice() : [];
  view?.setSeatWishes?.(seatWishes, plazaConnId() || '');
}

function upsertSeatWish(w: PlazaSeatWish) {
  const i = seatWishes.findIndex(x => x.wishId === w.wishId || x.npcConnId === w.npcConnId);
  if (i >= 0) seatWishes[i] = w; else seatWishes.push(w);
  view?.setSeatWishes?.(seatWishes, plazaConnId() || '');
}

function applySeatWishEnd(e: PlazaSeatWishEnd) {
  seatWishes = seatWishes.filter(x => x.wishId !== e.wishId && x.npcConnId !== e.npcConnId);
  view?.setSeatWishes?.(seatWishes, plazaConnId() || '');
  const me = plazaConnId();
  if (e.reason === 'done' && e.carrierConnId && me && e.carrierConnId === me && e.wishId && !paidWishIds.has(e.wishId)) {
    paidWishIds.add(e.wishId);
    const pay = Math.max(0, Math.floor(e.pay || 0));
    if (pay > 0) {
      deps?.grantMoney?.(pay, 'seat-wish');
      deps?.toast(`送到了，拿到 $${pay.toLocaleString('zh-TW')}`, '#9be37a');
    } else if (e.capped) {
      deps?.toast('今日獎金已達上限', '#ffd76a', 3, 'top');
    } else {
      deps?.toast('送到了', '#9be37a');
    }
    const st = achS().st;
    const tot = Math.max(st.seatdel ?? 0, e.total || 0, (st.seatdel ?? 0) + 1);
    st.seatdel = tot;
    achCheck();
    deps?.persist?.();
    deps?.track?.('seat_wish', { pay, capped: !!e.capped, total: tot, fast: !!e.fast });
  }
}

async function boot(D: PlazaDeps) {
  try {
  setHud(raceMode ? '進入對戰…' : partyMode ? '進入休閒房…' : '連線中…');
  lastSync.at = 0;
  const r = await client!.connect(D.id, D.nick(), raceMode && D.race?.code
    ? { raceCode: D.race.code }
    : partyMode
      ? { partyCode: D.party?.code, partyCreate: !!D.party?.create }
      : undefined);
  if (!active || !client) return; // 入場中被取消
  if (!r.ok) {
    if (raceMode || partyMode) {
      raceBooting = false;
      D.toast(zhErr(r.err) || (partyMode ? '進休閒房失敗' : '進對戰失敗'), '#ff8a7a', 3, 'top');
      void abortEnter(D, r.err || 'join_fail');
      return;
    }
    // 連不上也照樣進廣場：先離線逛，背景持續重連
    netDown = true;
    const why = (r.err || '').trim();
    // preview／本機常見：CORS（請用 localhost 勿用 127.0.0.1）或正式 hub 被擋
    // 連線狀態只寫在狀態條（不再另外跳上方提示）
    D.enterWalk();
    showRoamUi();
    setHud('離線中　可以先坐下自己剝、自己烤');
    syncPlazaPeopleHud();
    setNetBanner(netBootFailText(why));
    scheduleManualReconnect(3000);
    return;
  }
  snap = r.snap ? normalizeSnap(r.snap) : null;
  if (raceMode && r.snap) {
    const fs = Number((r.snap as any).fairSeed ?? (r.snap as any).FairSeed ?? 0) | 0;
    if (fs) setRaceFairSeed(fs);
  }
  carryNpcOk = (raceMode || partyMode) ? false : !!(r as any).carryNpc;
  if (!raceMode && !partyMode) applyJoinFlags((r as any).flags);
  if (snap) view?.syncRoster(snap, D.id);
  if (!raceMode && !partyMode) applySeatWishes((r as any).wishes);
  if (!raceMode && !partyMode && r.grills) view?.grill.syncAll(r.grills);
  applyChatHistory(r.chat);
  void plazaPushOutfit();
  if (!raceMode && !partyMode) {
    // 整頁重開（不是中途斷線重連）：伺服器會沿用 120 秒休眠的座位／船／游泳
    // （直接關遊戲沒走 Depart）。本地卻一律 enterWalk，會變成看起來在岸上、
    // 伺服器仍當你在船上或座位上，上船／釣魚回「先站起來」或「你已經在船上了」。
    const rr = await client.resetToShore();
    if (!active || !client) return;
    if (rr.ok && rr.snap) {
      snap = normalizeSnap(rr.snap);
      view?.syncRoster(snap, D.id);
    } else {
      try { await client.leaveSeat(); } catch { /* 舊服沒有 ResetToShore 時，至少先離座 */ }
    }
  }
  // 休閒房：先寫 HUD 代碼，再 enterWalk（toast 才帶得上房號）
  if (partyMode && D.party?.onState && r.snap) D.party.onState(r.snap);
  // 先 enterWalk（掛 plazaMode／plazaRoam）再 sync，否則玩家鈕不會掛上
  D.enterWalk();
  showRoamUi();
  if (raceMode) {
    setHud('單挑競速・對座剝蚵');
    // enterWalk 之後才套座位（State 在 Join 當下可能已搶先套過，會被走動沖掉）
    seated = false;
    shiftStarted = false;
    myPile = null;
    mySlot = null;
    applyRaceSeatFromSnap(D, true);
    if (!seated) await forceRaceSit(D);
    raceBooting = false;
    // boot 結束後若 State 早到時被 raceBooting 擋住，補坐一次
    if (!seated) applyRaceSeatFromSnap(D, true);
    if (!seated) await forceRaceSit(D);
    if (D.race?.onState && r.snap) D.race.onState(r.snap);
  } else if (partyMode) {
    setHud('休閒房・中央八座');
    seated = false;
    shiftStarted = false;
    myPile = null;
    mySlot = null;
    applyPartySeatFromSnap(D, true);
    if (!seated) await forcePartySit(D);
  } else {
    setHud(`${plazaHudPeople(snap)}　隨便坐、不趕時間`);
  }
  syncPlazaPeopleHud();
  if (!raceMode && !partyMode && !plazaIoAnnounced) {
    plazaIoAnnounced = true;
    const online = snap?.occupied ?? snap?.players?.filter((p) => !p.isNpc).length ?? null;
    void postDiscordPlazaPresence(D.nick(), 'join', { online, tag: myTag() });
  }
  } catch (e) {
    console.error('plaza boot', e);
    if (!active) return;
    if (raceMode || partyMode) {
      D.toast(partyMode ? '進休閒房異常' : '進對戰異常', '#ff8a7a', 3, 'top');
      void abortEnter(D, 'boot_fail');
      return;
    }
    // 進場例外：仍放行離線逛，避免卡在「正在入場」
    netDown = true;
    try { setHud('離線中　可以先坐下自己剝、自己烤'); } catch { /* */ }
    try { D.enterWalk(); showRoamUi(); syncPlazaPeopleHud(); setNetBanner(NET_BOOT_ERROR_TEXT); } catch { void abortEnter(D, 'boot_fail'); return; }
    scheduleManualReconnect(3000);
  }
}

/** 競速開局：伺服器已坐 pile0 對座，本機對齊姿勢並開工班 */
function applyRaceSeatFromSnap(D: PlazaDeps, force = false) {
  if (!snap || (seated && !force)) return;
  const cid = client?.connectionId || '';
  const me = snap.players.find(p => (!!p.pid && p.pid === D.id) || (!!cid && p.connId === cid));
  if (!me || me.pileId < 0 || me.slot < 0) return;
  applyRaceSitLocal(D, me.pileId, me.slot);
}

function applyRaceSitLocal(D: PlazaDeps, pileId: number, slot: number) {
  myPile = pileId;
  mySlot = slot;
  const pose = seatPose(pileId, slot);
  D.applySeatPose(pose.pos, pose.yaw);
  view?.highlight(pileId, slot);
  seated = true;
  near = null;
  syncSeatChrome();
  if (!shiftStarted) {
    shiftStarted = true;
    D.beginShift(pileId, slot);
  } else {
    D.resumeSit(pileId, slot);
  }
}

/** 快照沒座位時：向伺服器搶 pile0 對座 */
async function forceRaceSit(D: PlazaDeps) {
  if (!client?.connected || seated) return;
  const taken = new Set(
    (snap?.players ?? [])
      .filter(p => p.seated && p.pileId === 0 && (p.slot === 0 || p.slot === 2))
      .map(p => p.slot),
  );
  const prefer = taken.has(0) ? 2 : 0;
  const order = prefer === 0 ? [0, 2] : [2, 0];
  for (const slot of order) {
    const r = await client.claimSeat(0, slot, 0);
    if (!r.ok) continue;
    if (r.snap) {
      snap = normalizeSnap(r.snap);
      view?.syncRoster(snap, D.id);
    }
    applyRaceSitLocal(D, 0, slot);
    return;
  }
  D.toast('對戰座位坐不上，請靠近藍色板凳再坐', '#ffb08a', 3, 'top');
}

/** 休閒房：對齊伺服器已自動入座的中央桌 */
function applyPartySeatFromSnap(D: PlazaDeps, force = false) {
  if (!snap || (seated && !force)) return;
  const cid = client?.connectionId || '';
  const me = snap.players.find(p => (!!p.pid && p.pid === D.id) || (!!cid && p.connId === cid));
  if (!me || me.pileId < 0 || me.slot < 0) return;
  applyRaceSitLocal(D, me.pileId, me.slot);
}

/** 快照沒座位時：搶中央 pile5 空位 */
async function forcePartySit(D: PlazaDeps) {
  if (!client?.connected || seated) return;
  const taken = new Set(
    (snap?.players ?? [])
      .filter(p => p.seated && p.pileId === CENTER_PILE_ID && p.slot >= 0 && p.slot < CENTER_SEAT_COUNT)
      .map(p => p.slot),
  );
  for (let slot = 0; slot < CENTER_SEAT_COUNT; slot++) {
    if (taken.has(slot)) continue;
    const r = await client.claimSeat(CENTER_PILE_ID, slot, 0);
    if (!r.ok) continue;
    if (r.snap) {
      snap = normalizeSnap(r.snap);
      view?.syncRoster(snap, D.id);
    }
    applyRaceSitLocal(D, CENTER_PILE_ID, slot);
    return;
  }
  D.toast('休閒房座位坐不上，請靠近板凳再坐', '#ffb08a', 3, 'top');
}

/** 把本機目前裝備推到廣場（進場／換裝／重連後） */
export async function plazaPushOutfit() {
  if (!client?.connected || !deps?.getOutfit) return;
  const o = deps.getOutfit();
  await client.setOutfit(o.head, o.hand, o.body, o.legs, o.feet, o.hair);
  await plazaPushCosmetics();
}

export async function plazaPushCosmetics() {
  if (!client?.connected || !deps?.getCosmetics) return;
  await client.setCosmetics(deps.getCosmetics());
}

function clearReconnectTimer() {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
}

function scheduleManualReconnect(delayMs = 3000) {
  clearReconnectTimer();
  if (!active || !client) return;
  reconnectTimer = setTimeout(() => { void doManualReconnect(); }, delayMs);
}

async function doManualReconnect() {
  reconnectTimer = null;
  if (!active || !client || !deps) return;
  setNetBanner(netClosedText(raceMode));
  const r = await client.tryManualReconnect();
  if (!active) return;
  if (r.ok) {
    carryNpcOk = !!(r as any).carryNpc;
    applyJoinFlags((r as any).flags);
  }
  if (!r.ok) {
    // 狀態條一則就好（原因也寫在同一則裡，不再另外跳上方提示）
    setNetBanner(netManualFailText(zhErr((r as { err?: string }).err)));
    scheduleManualReconnect(Math.min(20000, 4000 + Math.random() * 2000));
  }
}

/** 重連成功：收掉狀態條上的「正在重連…」，只跳一則上方提示（以前狀態條和上方提示各顯示一次，會重複） */
let lastRejoinToast = { text: '', at: 0 };
function showRejoinOk(seat: RejoinSeatResult) {
  if (!deps) return;
  const n = rejoinOkNotice(seat);
  setNetBanner(n.banner);
  // 同一次重連被處理兩次（自動重連和手動重連同時成功）：第二次不再跳
  const now = performance.now();
  if (rejoinNoticeRepeat(lastRejoinToast.text, lastRejoinToast.at, n.toast, now)) return;
  lastRejoinToast = { text: n.toast, at: now };
  deps.toast(n.toast, n.color, n.sec, 'top');
}

async function restoreAfterRejoin(s?: PlazaSnapshot, chat?: PlazaChat[], grills?: PlazaGrillOyster[], flags?: PlazaFlagState[], wishes?: PlazaSeatWish[]) {
  if (!deps || !client) return;
  netDown = false;
  clearReconnectTimer();
  syncSeatChrome();
  // 重連後先清掉可能殘留的「自己」遠端分身，再套 roster
  view?.pruneSelf(deps.id);
  if (s) {
    snap = normalizeSnap(s);
    view?.syncRoster(snap, deps.id);
  }
  if (wishes) applySeatWishes(wishes);
  if (grills) view?.grill.syncAll(grills);
  applyJoinFlags(flags);
  // 補離線期間錯過的聊天
  applyChatHistory(chat);
  void plazaPushOutfit();
  // 斷線期間座位已被清掉：若本地還坐著，試著搶回原位
  if (seated && myPile != null && mySlot != null) {
    const r = await client.claimSeat(myPile, mySlot);
    if (r.ok) {
      if ((r as any).token) client.token = (r as any).token;
      if (r.snap) { snap = normalizeSnap(r.snap); view?.syncRoster(snap, deps.id); }
      if (isMgPile(myPile) && mySlot != null) {
        const info = (r as any).mg as { expireAt?: number; ExpireAt?: number; ammo?: number; Ammo?: number } | undefined;
        const ammo = typeof info?.ammo === 'number' ? info.ammo : (typeof info?.Ammo === 'number' ? info.Ammo : MG_SIT_AMMO);
        const rawExp = Number(info?.expireAt ?? info?.ExpireAt ?? 0);
        const expireAt = Number.isFinite(rawExp) && rawExp > Date.now() + 2000 ? rawExp : (Date.now() + MG_SIT_MS);
        deps.enterMgSit(mySlot, expireAt, ammo, mgFromMeat);
      } else if (shiftStarted && !isLeisurePile(myPile)) deps.refillBasin?.();
      showRejoinOk('kept');
      setHud(plazaHudPeople(snap));
      return;
    }
    // 位子被佔：站起來繼續逛
    myPile = null; mySlot = null; seated = false;
    view?.highlight(null, null);
    syncSeatChrome();
    deps.goWalk();
    showRejoinOk(r.err === 'taken' ? 'taken' : 'lost');
    setHud(`${plazaHudPeople(snap)}　靠近空位坐下`);
    return;
  }
  showRejoinOk('none');
  if (!seated) setHud(`${plazaHudPeople(snap)}　靠近空位坐下`);
}

function wireClient(D: PlazaDeps) {
  client!.setHandlers({
    onRoster: (s) => {
      snap = normalizeSnap(s);
      view?.syncRoster(snap, D.id);
      checkCarryLost();
      syncPlazaPeopleHud();
      // 機關槍 90 秒到期：先 goWalk（仍有 myPile 算高台離座點），再清座位
      if (seated && myPile != null && isMgPile(myPile)) {
        const me = snap.players.find(p => (!!p.pid && p.pid === D.id) || (!!client?.connectionId && p.connId === client.connectionId));
        if (me && !me.seated) {
          D.onMgExpired?.();
          D.goWalk();
          seated = false; myPile = null; mySlot = null; mgFromMeat = false;
          view?.highlight(null, null);
          syncSeatChrome();
          D.toast('機關槍時間到了', '#ffb08a');
          setHud(`${plazaHudPeople(snap)}　靠近空位坐下`);
          return;
        }
      }
      if (!netDown && !seated) setHud(`${plazaHudPeople(snap)}　靠近空位坐下`);
    },
    onJoined: (p) => {
      const n = normPlayer(p);
      // 休眠重連同 pid：只更新，不當新進場（避免「離開／進來」連跳）
      const existed = !!(snap && n.pid && snap.players.some(x => x.pid === n.pid));
      view?.applyPose(n, D.id);
      if (snap) {
        const i = snap.players.findIndex(x => x.connId === n.connId || (!!n.pid && x.pid === n.pid));
        if (i < 0) snap.players.push(n); else snap.players[i] = { ...snap.players[i], ...n };
        snap.occupied = snap.players.filter((x) => !x.isNpc).length;
      }
      syncPlazaPeopleHud();
      if (!existed && !n.isNpc && n.pid && n.pid !== D.id) D.toast(`${plazaDisplayName(n.nick, n.tag)} 進來廣場了`, '#9fe0ff', 2.5, 'top');
    },
    onLeft: (p) => {
      const n = normPlayer(p);
      view?.remove(n);
      if (snap) {
        snap.players = snap.players.filter(x => x.connId !== n.connId && !(n.pid && x.pid === n.pid));
        snap.occupied = snap.players.filter((x) => !x.isNpc).length;
      }
      syncPlazaPeopleHud();
      if (!n.isNpc && n.pid && n.pid !== D.id) D.toast(`${plazaDisplayName(n.nick, n.tag)} 離開廣場了`, '#ffb08a', 2.5, 'top');
    },
    onSeatChanged: (p) => { const n = normPlayer(p); mergePlayer(n); view?.applyPose(n, D.id); },
    onPose: (p) => { const n = normPlayer(p); mergePlayer(n); view?.applyPose(n, D.id); },
    onPoses: (moves) => {
      const me = client?.connectionId ?? '';
      for (const m of moves) {
        if (!m.connId || m.connId === me) continue;
        const i = findPlayerIdx({ connId: m.connId });
        if (i < 0 || !snap) continue;
        const sp = snap.players[i];
        if (!sp.pid || sp.pid === D.id) continue;
        // 就地更新（不複製整個物件）：小地圖等讀 snap 的地方跟著動
        sp.phase = m.phase || sp.phase; sp.count = m.count; sp.umb = m.umb;
        sp.lookYaw = m.lookYaw; sp.pitch = m.pitch;
        if (!sp.seated && !sp.carriedBy) { sp.x = m.x; sp.z = m.z; sp.yaw = m.yaw; sp.moving = m.moving; }
        if (!view?.applyMove(sp.pid, m)) view?.applyPose(sp, D.id);
      }
    },
    onPhase: (p) => { const n = normPlayer(p); mergePlayer(n); view?.applyPose(n, D.id); },
    onChat: (m) => pushChat(normChat(m)),
    // 阿婆氣泡：比照工寮 say，只顯示頭上字、不進聊天窗／角標／Discord
    onNpcSay: (m) => {
      const n = normChat(m);
      if (!n.text) return;
      view?.showChat({ connId: n.connId || undefined, pid: n.pid || undefined, nick: n.nick, text: n.text });
    },
    onSeatWish: (w) => { upsertSeatWish(w); },
    onSeatWishEnd: (e) => { applySeatWishEnd(e); },
    onFoodQueue: (q, fresh) => applyFoodQ(q, fresh),
    onFoodTurn: (q) => { applyFoodQ(q); onFoodTurn(); },
    onFoodKick: (reason) => onFoodKick(reason),
    onCookState: (st, fresh) => applyCook(st, fresh),
    onCookSeat: (cs) => {
      if (!cookSt) return;
      const i = cookSt.seats.findIndex(x => x.seat === cs.seat);
      if (i >= 0) cookSt.seats[i] = cs; else cookSt.seats.push(cs);
      cookArea?.setState(cookSt, myConn());
    },
    onShellThrow: (e) => { try { D.onShellThrow?.(e); } catch (err) { console.error('onShellThrow', err); } },
    onShellInbound: (e) => { try { D.onShellInbound?.(e); } catch (err) { console.error('onShellInbound', err); } },
    onShellReflectHit: (e) => { try { D.onShellReflectHit?.(e); } catch (err) { console.error('onShellReflectHit', err); } },
    onShellBlocked: (e) => { try { D.onShellBlocked?.(e); } catch (err) { console.error('onShellBlocked', err); } },
    onNpcFeed: (e) => { try { onRemoteFeed(e); } catch (err) { console.error('onNpcFeed', err); } },
    onNpcMoon: (e) => { try { view?.moonLaunch(e.connId, 700, e.fromX, e.fromZ); D.onNpcMoon?.(e); } catch (err) { console.error('onNpcMoon', err); } },
    onShellHit: (e) => { try { D.onShellHit?.(e); } catch (err) { console.error('onShellHit', err); } },
    onMgFire: (e) => { try { D.onMgFire?.(e); } catch (err) { console.error('onMgFire', err); } },
    onMgHit: (e) => { try { D.onMgHit?.(e); } catch (err) { console.error('onMgHit', err); } },
    onPlazaAlert: (e) => { try { D.onPlazaAlert?.(e); } catch (err) { console.error('onPlazaAlert', err); } },
    onStealResult: (e) => { try { D.onStealResult?.(e); } catch (err) { console.error('onStealResult', err); } },
    onGrillUpsert: (o) => {
      const prev = view?.grill.get(o.id)?.state;
      view?.grill.upsert(o);
      if (o.state === 'open' && prev !== 'open' && myPile === o.pileId)
        D.toast('有蚵烤開了！搶掀上殼', '#ffd76a');
      try { D.onGrillUpsert?.(o); } catch (err) { console.error('onGrillUpsert', err); }
    },
    onGrillRemove: (id, byConnId, byNick) => {
      view?.grill.remove(id);
      try { D.onGrillRemove?.(id, byConnId, byNick); } catch (err) { console.error('onGrillRemove', err); }
    },
    onGrillTaken: (e) => {
      view?.grill.remove(e.oyster.id);
      try { D.onGrillTaken?.(e); } catch (err) { console.error('onGrillTaken', err); }
    },
    onPlazaPuff: (e) => {
      const me = client?.connectionId ?? '';
      if (e.connId && me && e.connId === me) return; // 忽略自己回聲
      view?.applyRemotePuff(e);
    },
    onPetSay: (e) => {
      const me = client?.connectionId ?? '';
      if (e.connId && me && e.connId === me) return;
      view?.showPetChat({ connId: e.connId, pid: e.pid, text: apoLine(e.line) });
      try { D.onPetSay?.(e); } catch (err) { console.error('onPetSay', err); }
    },
    onPetPunch: (e) => {
      const me = client?.connectionId ?? '';
      if (e.connId && me && e.connId === me) return;
      view?.playPetPunch({ connId: e.connId, pid: e.pid, targetConnId: e.targetConnId, stole: e.stole, scold: e.scold });
      try { D.onPetPunch?.(e); } catch (err) { console.error('onPetPunch', err); }
    },
    onReconnecting: (attempt) => {
      if (!active) return;
      netDown = true;
      setNetBanner(netReconnectingText(attempt, raceMode));
    },
    onSocketReconnected: () => {
      if (!active) return;
      setNetBanner('連上了，正在回到廣場…');
    },
    onFlagUpsert: (f) => { upsertFlag(f); },
    // 新伺服器進場／重連帶 trophies：開沙地、畫展示板；舊伺服器不會觸發，沙地維持關閉
    onHall: (list, me) => {
      if (!active || raceMode || partyMode) return;
      setHall(list, me);
      ensureHallView();
      void takeAquaPay();
    },
    onAquaSold: (e) => {
      if (!active) return;
      void takeAquaPay().then(pay => {
        if (pay > 0) deps?.toast(`${e.name || '魚'}售出，入帳 $${pay.toLocaleString('zh-TW')}`, '#f5c84b', 2.4, 'top');
      });
    },
    onHallUpsert: (s) => { if (active && !raceMode && !partyMode) upsertHall(s); },
    onTrophies: (list, me) => {
      if (!active || raceMode || partyMode) return;
      setPromSandOpen(true);
      setTrophies(hallEnabled() ? list.filter(b => b.z >= 0) : list, me);
    },
    onTrophyUpsert: (b) => { if (active && !raceMode && !partyMode && !(hallEnabled() && b.placed && b.z < 0)) upsertTrophy(b); },
    onRejoined: (s, chat, grills, flags, wishes) => { lastSync.at = 0; if (active) void restoreAfterRejoin(s, chat, grills, flags, wishes); },
    onRejoinFail: (err, attempt) => {
      if (!active) return;
      netDown = true;
      setNetBanner(netRejoinFailText(attempt, zhErr(err) || '重連失敗，繼續嘗試'));
    },
    onClose: () => {
      if (!active) return;
      netDown = true;
      setNetBanner(netClosedText(raceMode));
      scheduleManualReconnect(1500);
    },
    onRaceState: (raw) => {
      if (!raceMode || !active) return;
      try {
        const ns = normalizeSnap(raw);
        snap = ns;
        view?.syncRoster(ns, D.id);
        syncPlazaPeopleHud();
        // boot 期間忽略搶套座位（否則會先 beginShift，再被 enterWalk 沖掉 walking／seatRig／phase）
        if (!raceBooting && !seated) applyRaceSeatFromSnap(D);
        const fs = Number(raw?.fairSeed ?? raw?.FairSeed ?? 0) | 0;
        if (fs && !raceFairSeed) setRaceFairSeed(fs);
        D.race?.onState?.(raw);
      } catch (err) { console.error('onRaceState', err); }
    },
    onRaceResults: (raw) => {
      if (!raceMode || !active) return;
      try {
        D.race?.onResults?.(raw);
      } catch (err) { console.error('onRaceResults', err); }
    },
    onPartyState: (raw) => {
      if (!partyMode || !active) return;
      try {
        const ns = normalizeSnap(raw);
        snap = ns;
        view?.syncRoster(ns, D.id);
        syncPlazaPeopleHud();
        if (!seated) applyPartySeatFromSnap(D);
        D.party?.onState?.(raw);
      } catch (err) { console.error('onPartyState', err); }
    },
  });
}

function normalizeSnap(s: any): PlazaSnapshot {
  const players: PlazaPlayer[] = (s?.players ?? s?.Players ?? []).map(normPlayer);
  // occupied = 真人在場人數（不含阿婆）；優先用後端 Occupied
  const rawOcc = s?.occupied ?? s?.Occupied;
  const humanN = players.filter((p) => !p.isNpc).length;
  const occupied = typeof rawOcc === 'number' ? rawOcc
    : (humanN > 0 ? humanN : players.length);
  return {
    players,
    pileCount: s?.pileCount ?? s?.PileCount ?? PILE_COUNT,
    slotsPerPile: s?.slotsPerPile ?? s?.SlotsPerPile ?? SLOTS_PER_PILE,
    occupied,
    capacity: s?.capacity ?? s?.Capacity ?? (raceMode ? 2 : partyMode ? CENTER_SEAT_COUNT : PLAZA_CAPACITY),
    pileDiffs: (() => {
      const d = parsePileDiffs(s?.pileDiffs ?? s?.PileDiffs);
      // 競速固定綜合堆，雙方難度權重一致
      if (raceMode) {
        for (let i = 0; i < d.length; i++) if (d[i] >= 0) d[i] = PILE_DIFF_MIXED;
      }
      return d;
    })(),
  };
}

/** HUD：目前在場幾人（不含阿婆） */
function plazaHudPeople(s?: PlazaSnapshot | null) {
  const humans = s?.players?.filter((p) => !p.isNpc) ?? [];
  const n = humans.length > 0 ? humans.length : (s?.occupied ?? 0);
  const cap = s?.capacity ?? (partyMode ? CENTER_SEAT_COUNT : PLAZA_CAPACITY);
  if (partyMode) return `休閒房・目前 ${n}/${cap}`;
  return `廣場休閒・目前 ${n} 人（可坐 ${cap}）`;
}
/** snap.players 的 pid／connId → 索引快取；陣列換掉或對不上就重建（避免每個 Pose 都線性搜尋） */
let pIdxArr: PlazaPlayer[] | null = null;
const pIdx = new Map<string, number>();
function findPlayerIdx(n: { connId?: string; pid?: string }): number {
  if (!snap) return -1;
  const arr = snap.players;
  const ok = (i: number | undefined) => i != null && i < arr.length
    && ((!!n.connId && arr[i].connId === n.connId) || (!!n.pid && arr[i].pid === n.pid));
  if (pIdxArr === arr) {
    const a = n.pid ? pIdx.get('p:' + n.pid) : undefined;
    if (ok(a)) return a!;
    const b = n.connId ? pIdx.get('c:' + n.connId) : undefined;
    if (ok(b)) return b!;
  }
  pIdxArr = arr; pIdx.clear();
  for (let i = 0; i < arr.length; i++) {
    if (arr[i].pid) pIdx.set('p:' + arr[i].pid, i);
    if (arr[i].connId) pIdx.set('c:' + arr[i].connId, i);
  }
  const a = n.pid ? pIdx.get('p:' + n.pid) : undefined;
  if (ok(a)) return a!;
  const b = n.connId ? pIdx.get('c:' + n.connId) : undefined;
  return ok(b) ? b! : -1;
}
function mergePlayer(n: PlazaPlayer) {
  if (!snap || !n) return;
  const i = findPlayerIdx(n);
  if (i < 0) { snap.players.push(n); pIdxArr = null; }
  else snap.players[i] = { ...snap.players[i], ...n };
}

function normPlayer(p: any): PlazaPlayer {
  const carriedBy = String(p?.carriedBy ?? p?.CarriedBy ?? '') || undefined;
  const rawSeated = !!(p?.seated ?? p?.Seated ?? ((p?.pileId ?? p?.PileId ?? -1) >= 0));
  const seated = rawSeated && !carriedBy;
  const pid = p?.pid ?? p?.Pid ?? '';
  const isNpc = !!(p?.isNpc ?? p?.IsNpc) || String(pid).startsWith('npc-');
  const grudge = Number(p?.grudge ?? p?.Grudge);
  return {
    connId: p?.connId ?? p?.ConnId ?? '',
    pid,
    nick: p?.nick ?? p?.Nick ?? (isNpc ? '阿婆' : '剝蚵人'),
    tag: isNpc ? undefined : (String(p?.tag ?? p?.Tag ?? '').replace(/^#/, '') || undefined),
    pileId: carriedBy ? -1 : (p?.pileId ?? p?.PileId ?? -1),
    slot: carriedBy ? -1 : (p?.slot ?? p?.Slot ?? -1),
    phase: p?.phase ?? p?.Phase ?? 'idle',
    count: p?.count ?? p?.Count ?? 0,
    joinedAt: p?.joinedAt ?? p?.JoinedAt ?? 0,
    x: Number(p?.x ?? p?.X ?? 0),
    z: Number(p?.z ?? p?.Z ?? 0),
    yaw: Number(p?.yaw ?? p?.Yaw ?? 0),
    seated,
    moving: !!(p?.moving ?? p?.Moving),
    umb: !!(p?.umb ?? p?.Umb),
    lookYaw: Number(p?.lookYaw ?? p?.LookYaw ?? 0),
    pitch: Number(p?.pitch ?? p?.Pitch ?? 0),
    hair: p?.hair ?? p?.Hair ?? 'hr_basic',
    head: p?.head ?? p?.Head ?? 'hd_basic',
    hand: p?.hand ?? p?.Hand ?? 'hn_basic',
    body: p?.body ?? p?.Body ?? 'bd_basic',
    legs: p?.legs ?? p?.Legs ?? 'lg_basic',
    feet: p?.feet ?? p?.Feet ?? 'ft_basic',
    cosmetics: (p?.cosmetics ?? p?.Cosmetics) == null ? undefined : String(p.cosmetics ?? p.Cosmetics ?? ''),
    isNpc,
    carriedBy,
    grudge: Number.isFinite(grudge) ? Math.max(0, Math.min(100, Math.round(grudge))) : 0,
  };
}
function normChat(m: any): PlazaChat {
  return {
    connId: m?.connId ?? m?.ConnId ?? '',
    pid: m?.pid ?? m?.Pid ?? '',
    nick: m?.nick ?? m?.Nick ?? '?',
    tag: String(m?.tag ?? m?.Tag ?? '').replace(/^#/, '') || undefined,
    text: m?.text ?? m?.Text ?? '',
    pileId: m?.pileId ?? m?.PileId ?? null,
    at: m?.at ?? m?.At ?? Date.now(),
    via: String(m?.via ?? m?.Via ?? '') || undefined,
  };
}

function takenSet(exceptMine = true) {
  const t = new Set<string>();
  for (const p of snap?.players ?? []) {
    if (exceptMine && deps && p.pid === deps.id) continue;
    if (p.carriedBy || (p.isNpc && (p.phase || '') === 'moon')) continue; // 被抱走／飛彈飛走的阿婆讓出座位
    if (!p.seated || p.pileId < 0 || p.slot < 0) continue;
    t.add(seatKey(p.pileId, p.slot));
  }
  return t;
}

function buildUi() {
  ui = document.createElement('div');
  ui.id = 'plazaRoot';
  ui.innerHTML = `
<style>
/* 層級見 style.css :root 的 --z-*：--z-hud-root 高於名牌、座位卡；面板／對話框都在它之上 */
#plazaRoot{position:fixed;inset:0;z-index:var(--z-hud-root);pointer-events:none;font-family:inherit}
#plazaRoot *{box-sizing:border-box}
/* 人數提示改走遊戲 #top；此層僅保留作內部狀態字串，預設隱藏以免蓋住 HUD */
#pzHud{display:none}
#pzNet{display:none;pointer-events:none;position:absolute;top:calc(var(--sa-top) + 108px);left:50%;transform:translateX(-50%);max-width:min(86vw,360px);background:rgba(80,28,12,.92);border:2px solid #ffb08a;border-radius:12px;padding:8px 14px;font-weight:900;font-size:14px;color:#ffe0c0;text-align:center;line-height:1.35;z-index:4;box-shadow:0 4px 14px #0008}
#pzNet.on{display:block}
#pzNet.ok{background:rgba(20,48,28,.92);border-color:#9be37a;color:#d8ffc8}
/* 右下：避開上方狀態列、左下搖桿／聊天 */
/* 地圖／離開：狀態列下方左側並排圓形圖示鈕。釣魚中「換餌／圖鑑／不釣了」另掛在同一排右側（#fishActs）。top 由 syncPlazaHudLayout 依 #top 實際底緣覆寫 */
#pzLeftFabs{pointer-events:none;position:absolute;left:calc(var(--sa-left) + 10px);right:auto;top:var(--pz-fabs-top, calc(var(--sa-top) + 58px));bottom:auto;z-index:2;display:flex;flex-direction:row;align-items:center;gap:8px}
#pzLeftFabs>button{pointer-events:auto;position:relative;width:36px;height:36px;min-width:36px;min-height:36px;padding:0;border:1px solid rgba(232,246,255,.4);border-radius:50%;background:rgba(32,72,96,.5);color:#e8f6ff;font-weight:900;font-size:0;box-shadow:0 2px 8px rgba(0,0,0,.22);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);display:inline-flex;align-items:center;justify-content:center}
#pzLeftFabs>button:active{background:rgba(42,90,134,.72)}
#pzLeftFabs>button .ic{width:18px;height:18px;background:currentColor}
#pzLeftFabs>button .key{display:none}
/* 離開：門在右、箭頭朝左（原圖示旋轉 180°） */
#pzX .ic{transform:rotate(180deg)}
#pzX.hide{display:none}
@media (pointer:fine){#pzLeftFabs{top:var(--pz-fabs-top, calc(var(--sa-top) + 58px));left:calc(var(--sa-left) + 10px);z-index:2}}
@media (pointer:coarse) and (orientation:landscape){
  #pzLeftFabs{top:var(--pz-fabs-top, calc(var(--sa-top) + 52px));left:calc(var(--sa-left) + 8px);gap:8px;z-index:2}
}
#pzLeaveAsk{display:none;pointer-events:auto;position:absolute;inset:0;z-index:8;align-items:center;justify-content:center;padding:24px;background:rgba(8,10,12,.62);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
#pzLeaveAsk.open{display:flex}
#pzLeaveAsk .pzLeaveBox{width:min(92vw,360px);padding:22px 20px 16px;border-radius:16px;background:rgba(22,28,36,.82);border:1px solid rgba(255,255,255,.22);box-shadow:0 8px 28px rgba(0,0,0,.35);color:#f2f4f7;text-align:center}
#pzLeaveAsk .pzLeaveBox p{margin:0 0 16px;font-size:17px;font-weight:800}
#pzLeaveAsk .pzLeaveBtns{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
#pzLeaveAsk .pzLeaveBtns button{pointer-events:auto;min-width:96px;min-height:44px;padding:0 16px;border-radius:12px;border:1px solid rgba(255,255,255,.28);background:rgba(255,255,255,.10);color:#f2f4f7;font-weight:800;font-size:15px}
#pzLeaveAsk .pzLeaveBtns #pzLeaveOk{background:rgba(42,90,134,.85);border-color:rgba(232,246,255,.4)}
#pzLeaveAsk .pzLeaveBtns button:active{background:rgba(255,255,255,.2)}
#pzLeaveAsk .pzLeaveBtns #pzLeaveOk:active{background:rgba(42,90,134,1)}
/* 離開／地圖仍在狀態列下左側；聊天鈕改跟視窗一起對齊藥品／換位置／搖桿 */
#pzChatFab{pointer-events:auto;position:absolute;left:calc(var(--sa-left) + 10px);right:auto;top:var(--pz-fabs-top, calc(var(--sa-top) + 58px));bottom:auto;z-index:3;width:36px;height:36px;min-width:36px;min-height:36px;padding:0;border:1px solid rgba(232,246,255,.4);border-radius:50%;background:rgba(32,72,96,.5);color:#e8f6ff;font-weight:900;font-size:0;box-shadow:0 2px 8px rgba(0,0,0,.22);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);display:inline-flex;align-items:center;justify-content:center}
#pzChatFab:active{background:rgba(42,90,134,.72)}
#pzChatFab .ic{width:18px;height:18px;background:currentColor}
#pzChatFab .key{display:none}
#pzChatFab .pzBadge{display:none;position:absolute;top:-4px;right:-4px;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:#e23b2f;color:#fff;font-size:10px;font-weight:900;line-height:16px;text-align:center;pointer-events:none;z-index:1}
#pzChatFab.hasUnread .pzBadge{display:block}
#pzChatFab.hasUnread{animation:pzFabPulse .9s ease-in-out 2}
#pzChatFab.mobDock{right:auto;bottom:auto}
#pzChatFab.dockHidden{display:none!important}
@keyframes pzFabPulse{0%,100%{transform:scale(1)}40%{transform:scale(1.06)}}
/* 聊天／預覽：對齊廣場 HUD（深藍毛玻璃＋淡藍細框，勿用橘金） */
#pzChatPeek{display:none;pointer-events:auto;position:absolute;left:calc(var(--sa-left) + 10px);right:auto;top:calc(var(--pz-fabs-top, calc(var(--sa-top) + 58px)) + 44px);bottom:auto;max-width:min(72vw,320px);background:rgba(22,28,36,.92);border:1.5px solid rgba(232,246,255,.28);border-radius:12px;padding:8px 10px;color:#e8f6ff;font-size:12px;line-height:1.35;z-index:3;cursor:pointer;box-shadow:0 8px 22px rgba(0,0,0,.35);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
#pzChatPeek.on{display:block}
#pzChatPeek b{color:#9ec9ef;font-weight:900}
#pzChat{display:none;pointer-events:auto;position:absolute;left:calc(var(--sa-left) + 10px);right:auto;top:calc(var(--pz-fabs-top, calc(var(--sa-top) + 58px)) + 44px);bottom:auto;width:min(64vw,300px);max-width:calc(100vw - 24px);background:rgba(22,28,36,.92);border:1.5px solid rgba(232,246,255,.28);border-radius:12px;padding:8px;color:#e8f6ff;z-index:3;box-shadow:0 8px 22px rgba(0,0,0,.35);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
#pzChat.open{display:block}
@media (pointer:fine) and (min-width:900px){
  #pzChat{width:min(40vw,480px)}
  #pzChatPeek{max-width:min(40vw,480px)}
  #pzLog{height:88px}
}
@media (pointer:coarse) and (orientation:landscape){
  #pzChatPeek{max-width:min(52vw,340px)}
  #pzChat{width:min(52vw,340px)}
}
/* 手機對齊藥品／換位置／搖桿：位置由 placePlazaChat 寫入；高度不夠時紀錄區可縮小 */
#pzChat.mobDock,#pzChatPeek.mobDock,#pzChatFab.mobDock{right:auto;top:auto;bottom:auto}
#pzChat.kbLift{z-index:5;overflow:hidden;justify-content:flex-end}
body.pzChatKb{overflow:hidden;overscroll-behavior:none}
body.pzChatKb #previewBadge{visibility:hidden!important}
#pzChat.open.mobDock{display:flex;flex-direction:column;min-height:0}
#pzChat.mobDock.maxed #pzLog{flex:1 1 auto;min-height:28px;height:auto;max-height:none}
#pzChat.kbLift #pzLog{flex:1 1 auto;min-height:0;height:auto;margin-bottom:4px}
#pzChat.kbLift #pzRow{flex:0 0 auto}
#pzChatHd{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;font-size:12px;font-weight:800;color:#e8f6ff}
#pzChatMin{pointer-events:auto;background:transparent;border:0;color:#c5d8ea;font-size:18px;line-height:1;padding:2px 6px;font-weight:900}
#pzChatMin:active{color:#fff}
#pzLog{height:64px;overflow:auto;font-size:12px;line-height:1.35;margin-bottom:6px;color:#e8f6ff}
#pzLog b{color:#9ec9ef;font-weight:800}
#pzRow{display:flex;gap:6px}
#pzRow input{flex:1;min-width:0;border-radius:8px;border:1.5px solid rgba(232,246,255,.28);background:rgba(12,18,26,.75);color:#e8f6ff;padding:6px 8px;font-size:14px;outline:none}
#pzRow input::placeholder{color:rgba(232,246,255,.45)}
#pzRow input:focus{border-color:rgba(158,201,239,.65)}
#pzRow button{pointer-events:auto;background:rgba(42,90,134,.95);color:#fff;border:1px solid rgba(232,246,255,.35);border-radius:10px;font-weight:800;padding:8px 12px}
#pzRow button:active{background:rgba(52,110,160,1)}
@media (max-width:420px){#pzChat{width:min(78vw,280px)}#pzLog{height:52px}}
/* 電腦：隱藏聊天鈕；左下常駐聊天列（一般線上遊戲風） */
@media (pointer:fine){
  #pzChatFab,#pzChatPeek{display:none!important}
  #pzChat,#pzChat.open{
    display:flex!important;flex-direction:column;
    left:calc(var(--sa-left) + 12px);right:auto;
    top:auto;bottom:calc(var(--sa-bottom) + 14px);
    width:min(38vw,440px);max-width:440px;
    background:rgba(22,28,36,.42);border-color:rgba(232,246,255,.16);
    box-shadow:none;padding:6px 8px;
  }
  #pzChat.typing{
    background:rgba(22,28,36,.92);border-color:rgba(232,246,255,.28);
    box-shadow:0 8px 22px rgba(0,0,0,.35);
  }
  #pzChatHd{margin-bottom:2px;font-size:11px;opacity:.7}
  #pzChatMin{display:none}
  #pzLog{height:128px;margin-bottom:4px;mask-image:linear-gradient(to bottom,transparent 0%,#000 18%);-webkit-mask-image:linear-gradient(to bottom,transparent 0%,#000 18%)}
  #pzChat:not(.typing) #pzRow{opacity:.5}
  #pzChat.typing #pzRow{opacity:1}
}
/* 地圖：左下聊天上方；開圖時全螢幕半透明＋中央畫布 */
/* 左上：狀態列（#top／#stats）下方 */
/* z-index 低於聊天／離開；狀態列另在 style.css 抬到 plazaRoot 之上 */
/* 直向手機：狀態列下方；桌面／橫向：與 #top 同一列左側（地圖-狀態列） */
/* 地圖／離開樣式見 #pzLeftFabs */
#pzMap{display:none;pointer-events:auto;position:absolute;inset:0;z-index:6;background:rgba(8,10,12,.72);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);align-items:center;justify-content:center;padding:calc(var(--sa-top) + 16px) calc(var(--sa-right) + 16px) calc(var(--sa-bottom) + 16px) calc(var(--sa-left) + 16px)}
#pzMap.open{display:flex;flex-direction:column;gap:10px}
#pzMapHd{display:flex;align-items:center;justify-content:space-between;gap:10px;width:min(92vw,420px);color:#ffe6b0;font-weight:900;font-size:16px}
#pzMapHd button{pointer-events:auto;background:#d9952b;color:#2a1600;border:0;border-radius:10px;font-weight:800;padding:8px 14px;font-size:14px}
#pzMapCvs{width:min(92vw,min(72vh,420px));height:min(92vw,min(72vh,420px));max-width:100%;border-radius:14px;border:2px solid rgba(217,149,43,.65);box-shadow:0 8px 28px #000a;background:#1a2218;touch-action:none;aspect-ratio:1;flex:0 1 auto}
#pzMapLeg{width:min(92vw,420px);display:flex;flex-wrap:wrap;gap:8px 14px;font-size:12px;color:#d8e0d0;font-weight:700}
#pzMapLeg span{display:inline-flex;align-items:center;gap:5px}
#pzMapLeg i{width:10px;height:10px;border-radius:50%;display:inline-block}
/* 桌面／手機橫向：地圖盡量撐滿可視區（預留標題＋圖例） */
@media (pointer:fine),(pointer:coarse) and (orientation:landscape){
  #pzMap{padding:calc(var(--sa-top) + 8px) calc(var(--sa-right) + 12px) calc(var(--sa-bottom) + 8px) calc(var(--sa-left) + 12px);gap:8px}
  #pzMapHd,#pzMapLeg{width:min(96vw,calc(100dvh - var(--sa-top) - var(--sa-bottom) - 84px));max-width:96vw}
  #pzMapCvs{
    width:min(96vw,calc(100dvh - var(--sa-top) - var(--sa-bottom) - 84px));
    height:min(96vw,calc(100dvh - var(--sa-top) - var(--sa-bottom) - 84px));
    max-width:96vw;
    max-height:calc(100dvh - var(--sa-top) - var(--sa-bottom) - 84px);
  }
}
</style>
<div id="pzLeftFabs">
<button id="pzX" type="button" aria-label="離開廣場" title="離開廣場"><i class="ic ic-exit"></i></button>
<button id="pzMapFab" type="button" aria-label="地圖" title="地圖 (M)"><i class="ic ic-pin"></i><span class="key"> (M)</span></button>
</div>
<div id="pzLeaveAsk" role="dialog" aria-modal="true" aria-label="確定離開廣場？">
  <div class="pzLeaveBox">
    <p>確定離開廣場？</p>
    <div class="pzLeaveBtns">
      <button id="pzLeaveOk" type="button">確定</button>
      <button id="pzLeaveNo" type="button">取消</button>
    </div>
  </div>
</div>
<div id="pzHud">準備中…</div>
<div id="pzWx" role="status" aria-label="東石即時天氣"></div>
<div id="pzNet" role="status" aria-live="polite"></div>
<button id="pzChatFab" type="button" aria-label="聊天" title="聊天 (ENTER)"><i class="ic ic-chat"></i><span class="key"> (ENTER)</span><span class="pzBadge" aria-hidden="true">0</span></button>
<button id="pzChatPeek" type="button" aria-label="打開聊天"></button>
<div id="pzChat">
  <div id="pzChatHd"><span>${raceMode ? '對戰聊天' : partyMode ? '休閒房聊天' : '廣場聊天'}</span><button id="pzChatMin" type="button" aria-label="縮小">–</button></div>
  <div id="pzLog"></div>
  <div id="pzRow"><input id="pzIn" maxlength="80" placeholder="${raceMode ? '跟對手說…' : partyMode ? '跟房內說…' : '跟廣場打招呼…'}"/><button id="pzSend" type="button">送</button></div>
</div>
<div id="pzMap" role="dialog" aria-label="廣場地圖">
  <div id="pzMapHd"><span>廣場地圖</span><button id="pzMapClose" type="button">關閉</button></div>
  <canvas id="pzMapCvs" width="420" height="420" aria-hidden="true"></canvas>
  <div id="pzMapLeg">
    <span><i style="background:#5ad0ff"></i>你</span>
    <span><i style="background:#ff7a6a"></i>走動</span>
    <span><i style="background:#ffb060"></i>坐下</span>
    <span><i style="background:#b45a28;border-radius:2px"></i>烤台</span>
    <span><i style="background:#464e3e;border-radius:2px"></i>蚵堆</span>
  </div>
</div>`;
  document.body.appendChild(ui);
  ui.querySelector('#pzX')!.addEventListener('click', () => plazaAskLeave());
  ui.querySelector('#pzLeaveNo')!.addEventListener('click', () => plazaCloseLeaveAsk());
  ui.querySelector('#pzLeaveOk')!.addEventListener('click', () => {
    plazaCloseLeaveAsk();
    plazaLeaveNow();
  });
  ui.querySelector('#pzLeaveAsk')!.addEventListener('click', (e) => {
    if (e.target === ui!.querySelector('#pzLeaveAsk')) plazaCloseLeaveAsk();
  });
  const chat = ui.querySelector('#pzChat') as HTMLElement;
  const fab = ui.querySelector('#pzChatFab') as HTMLElement;
  const peek = ui.querySelector('#pzChatPeek') as HTMLElement;
  const inp = ui.querySelector('#pzIn') as HTMLInputElement;
  fab.addEventListener('click', () => {
    if (chat.classList.contains('open')) plazaCloseChat();
    else plazaFocusChat();
  });
  peek.addEventListener('click', () => plazaFocusChat());
  ui.querySelector('#pzChatMin')!.addEventListener('click', () => plazaCloseChat());
  ui.querySelector('#pzSend')!.addEventListener('click', sendChat);
  inp.addEventListener('keydown', (e) => {
    const ke = e as KeyboardEvent;
    if (ke.key === 'Enter') { ke.preventDefault(); sendChat(); }
    if (ke.key === 'Escape') { ke.preventDefault(); plazaCloseChat(); }
  });
  // 電腦常駐列：點輸入框也進入／離開打字態
  inp.addEventListener('focus', () => {
    if (pcChatDock()) {
      chat.classList.add('open', 'pcDock', 'typing');
      return;
    }
    setChatKbLock(true);
    placePlazaChat(true);
  });
  inp.addEventListener('blur', () => {
    if (pcChatDock()) {
      chat.classList.remove('typing');
      return;
    }
    setChatKbLock(false);
    placePlazaChat(true);
  });
  ui.querySelector('#pzMapFab')!.addEventListener('click', () => plazaToggleMap());
  ui.querySelector('#pzMapClose')!.addEventListener('click', () => plazaCloseMap());
  ui.querySelector('#pzMap')!.addEventListener('click', (e) => {
    if (e.target === ui!.querySelector('#pzMap')) plazaCloseMap();
  });
  chatUnread = 0;
  plazaCloseMap();
  hideChatPeek();
  if (pcChatDock()) {
    const chat = ui.querySelector('#pzChat') as HTMLElement;
    chat.classList.add('open', 'pcDock');
    chat.classList.remove('typing');
    requestAnimationFrame(() => requestAnimationFrame(scrollChatLogToEnd));
  } else {
    plazaCloseChat();
  }
  ensurePlazaChatLayoutHooks();
  placePlazaChat(true);
}

/** 電腦版左下常駐聊天（無 FAB） */
function pcChatDock() {
  return matchMedia('(pointer:fine)').matches;
}

function scrollChatLogToEnd() {
  const log = ui?.querySelector('#pzLog') as HTMLElement | null;
  if (!log) return;
  log.scrollTop = log.scrollHeight;
}

function setChatOpen(open: boolean) {
  const chat = ui?.querySelector('#pzChat') as HTMLElement | null;
  const fab = ui?.querySelector('#pzChatFab') as HTMLElement | null;
  if (!chat) return;
  if (pcChatDock()) {
    chat.classList.add('open', 'pcDock');
    chat.classList.toggle('typing', open);
    if (open) {
      chatUnread = 0;
      hideChatPeek();
      syncChatBadge();
      requestAnimationFrame(() => requestAnimationFrame(scrollChatLogToEnd));
    }
    return;
  }
  if (!fab) return;
  chat.classList.toggle('open', open);
  fab.classList.toggle('dockHidden', open);
  fab.style.opacity = '';
  if (open) {
    chatUnread = 0;
    hideChatPeek();
    syncChatBadge();
    // 縮小時 display:none，展開後才有正確 scrollHeight；雙 rAF 等 layout
    requestAnimationFrame(() => requestAnimationFrame(() => { placePlazaChat(true); scrollChatLogToEnd(); }));
  } else {
    placePlazaChat(true);
  }
}

function syncChatBadge() {
  const fab = ui?.querySelector('#pzChatFab') as HTMLElement | null;
  const badge = fab?.querySelector('.pzBadge') as HTMLElement | null;
  if (!fab || !badge) return;
  const n = chatUnread;
  fab.classList.toggle('hasUnread', n > 0);
  badge.textContent = n > 99 ? '99+' : String(n);
  fab.setAttribute('aria-label', n > 0 ? `聊天，${n} 則未讀` : '聊天');
}

function hideChatPeek() {
  if (chatPeekTimer) { clearTimeout(chatPeekTimer); chatPeekTimer = null; }
  ui?.querySelector('#pzChatPeek')?.classList.remove('on');
}

/** 縮小中：短暫預覽最新一句，點了開聊天（電腦常駐列不需要） */
function showChatPeek(nick: string, text: string) {
  if (pcChatDock()) return;
  const peek = ui?.querySelector('#pzChatPeek') as HTMLElement | null;
  if (!peek || plazaChatIsOpen()) return;
  const short = text.length > 36 ? text.slice(0, 35) + '…' : text;
  peek.innerHTML = `<b>${escChat(nick)}</b> ${escChat(short)}`;
  peek.classList.add('on');
  placePlazaChat(true);
  if (chatPeekTimer) clearTimeout(chatPeekTimer);
  chatPeekTimer = setTimeout(() => { chatPeekTimer = null; peek.classList.remove('on'); }, 4200);
}

function escChat(s: string) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

/** Enter／點聊天：打開並直接打字（電腦＝聚焦左下常駐輸入） */
export function plazaFocusChat() {
  if (!active || !ui) return false;
  setChatOpen(true);
  const inp = ui.querySelector('#pzIn') as HTMLInputElement | null;
  if (!inp) return true;
  // 下一幀 focus，避開 pointer lock 剛退出／按鍵還在冒泡
  requestAnimationFrame(() => {
    try { inp.focus({ preventScroll: true }); } catch { inp.focus(); }
  });
  return true;
}

export function plazaCloseChat() {
  const inp = ui?.querySelector('#pzIn') as HTMLInputElement | null;
  if (inp && document.activeElement === inp) inp.blur();
  // 電腦常駐列：只取消打字態，不藏窗
  if (pcChatDock()) {
    ui?.querySelector('#pzChat')?.classList.remove('typing');
    return true;
  }
  setChatOpen(false);
  return true;
}

export function plazaChatIsOpen() {
  const chat = ui?.querySelector('#pzChat');
  if (!chat) return false;
  // 電腦：正在打字才算「開著」（避免 Enter 被當成已開而無效）
  if (pcChatDock()) return chat.classList.contains('typing') || document.activeElement?.id === 'pzIn';
  return chat.classList.contains('open');
}


function applyJoinFlags(raw: PlazaFlagState[] | undefined) {
  if (!Array.isArray(raw)) {
    flagOk = false;
    flagList = [];
    view?.syncFlags?.([]);
    syncFlagBtn();
    return;
  }
  flagOk = true;
  flagList = raw.filter(f => f.planted && f.k);
  view?.syncFlags?.(flagList);
  syncFlagBtn();
}

function upsertFlag(f: PlazaFlagState) {
  if (!f.k) return;
  const i = flagList.findIndex(x => x.k === f.k);
  if (!f.planted) {
    if (i >= 0) flagList.splice(i, 1);
  } else if (i >= 0) flagList[i] = f;
  else flagList.push(f);
  view?.syncFlags?.(flagList);
}

function ensureFlagBtn() {
  if (document.getElementById('flagBtn')) return;
  const b = document.createElement('button');
  b.id = 'flagBtn';
  b.type = 'button';
  b.innerHTML = '<i class="ic ic-flagPlant" aria-hidden="true"></i><span>插旗</span>';
  b.addEventListener('click', () => { void plantMyFlag(); });
  (document.getElementById('btns') || document.body).appendChild(b);
  const pb = document.createElement('button');
  pb.id = 'flagPullBtn';
  pb.type = 'button';
  pb.innerHTML = '<i class="ic ic-flagPull" aria-hidden="true"></i><span>收旗</span>';
  pb.addEventListener('click', () => { void pullMyFlag(); });
  b.after(pb);
}

function removeFlagBtn() {
  document.getElementById('flagBtn')?.remove();
  document.getElementById('flagPullBtn')?.remove();
}

let pullBusy = false;
async function pullMyFlag() {
  if (!deps || pullBusy) return;
  pullBusy = true;
  try {
    const r = await plazaTryRemoveFlag();
    if (!r.ok) { deps.toast(r.err === 'not_planted' ? '你的旗還沒插在廣場上' : r.err === 'nosup' ? '這台伺服器還沒開放收旗' : flagSlowText(r.err, r.waitMs, 'remove'), '#ffb08a'); return; }
    deps.toast('旗收起來了，文字和升級都會保留', '#9be37a', 3, 'top');
    deps.track('flag_pull', {});
  } finally { pullBusy = false; }
}

export async function plazaTryShowFlag() {
  if (client?.connected) {
    const r = await client.showFlag();
    if (r.ok && r.flag) upsertFlag(r.flag);
    return { ok: !!r.ok, err: r.err, mine: r.flag ?? null, waitMs: r.waitMs };
  }
  return { ok: false as const, err: 'no_conn', mine: null };
}

export async function plazaTryRemoveFlag() {
  if (client?.connected) {
    const r = await client.removeFlag();
    if (r.ok && r.flag) upsertFlag(r.flag);
    return { ok: !!r.ok, err: r.err, mine: r.flag ?? null, waitMs: r.waitMs };
  }
  return { ok: false as const, err: 'no_conn', mine: null };
}

function syncFlagBtn() {
  const show = active && flagOk && !seated && !netDown && !!deps?.ownsFlag?.();
  if (show) ensureFlagBtn();
  const b = document.getElementById('flagBtn') as HTMLButtonElement | null;
  if (b) b.classList.toggle('on', show);
  document.getElementById('flagPullBtn')?.classList.toggle('on', show);
  syncFlagBtnSpot();
}

/** 面前半步若在禁插區（含蚵堆周圍），插旗鈕維持原位但停用，並寫上原因 */
function syncFlagBtnSpot() {
  const b = document.getElementById('flagBtn') as HTMLButtonElement | null;
  if (!b) return;
  const show = b.classList.contains('on');
  if (!show || !deps || seated) {
    b.disabled = false;
    b.removeAttribute('title');
    b.setAttribute('aria-label', '插旗');
    return;
  }
  const feet = deps.getWalkXZ();
  const p = flagPlantPos(feet.x, feet.z, deps.getYaw());
  const err = flagSpotErr(p.x, p.z);
  if (err) {
    const tip = flagErrText(err);
    b.disabled = true;
    b.title = tip;
    b.setAttribute('aria-label', `插旗，${tip}`);
  } else {
    b.disabled = false;
    b.removeAttribute('title');
    b.setAttribute('aria-label', '插旗');
  }
}

/* ───────── 漁獲展示板（步道東側沙地） ───────── */

let trophyAct: TrophyAction | null = null;
let trophyChk: PlaceCheck = 'not_sand';
let trophyBusy = false;

let hallTankNear: HallTank | null = null;
let hallBusy = false;
let hallView: AquaHallView | null = null;

function ensureHallView() {
  if (hallView || !view || raceMode || partyMode) return;
  hallView = makeAquaHall(view.root);
}

function resetTrophyState() {
  trophyAct = null; trophyChk = 'not_sand'; trophyBusy = false;
  hallTankNear = null; hallBusy = false;
  closeHallSee();
  try { hallView?.dispose(); } catch { /* */ }
  hallView = null;
  resetHall();
  setPromSandOpen(false);
  resetTrophies();
}

function updateHallNear(x: number, z: number) {
  if (seated || raceMode || partyMode || !hallEnabled()) { hallTankNear = null; return; }
  hallTankNear = nearestHallTank(x, z);
}

function hallPrompt(): PlazaNearPrompt | null {
  const t = hallTankNear;
  if (!t) return null;
  const slot = hallSlotOf(t.slot);
  const mine = hallMine();
  if (slot) {
    const own = !!hallMyKey() && slot.k === hallMyKey();
    return {
      kind: 'hall',
      info: own ? '你的展示缸' : `${slot.nick}的展示缸・走近可查看`,
      btn: '查看',
      icon: 'ic-pin',
      act: 'hallSee',
      ...(own ? { altBtn: '撤掉', altIcon: 'ic-exit', altAct: 'hallRelease' as const } : {}),
    };
  }
  const info = mine ? `空缸・尚未有人使用・你現在用的是第 ${mine.slot + 1} 座` : '空缸・尚未有人使用';
  return { kind: 'hall', info, btn: mine ? '改用這座' : '使用這座', icon: 'ic-pin', act: 'hallClaim' };
}

/** 每幀：算目前位置該出現哪些按鈕（走動中才算；坐著、單挑、休閒房不出現） */
function updateTrophyNear(x: number, z: number) {
  if (seated || raceMode || partyMode || !trophyEnabled()) { trophyAct = null; return; }
  const list = trophyList(), me = trophyMyKey();
  trophyAct = trophyActions(x, z, list, me);
  trophyChk = trophyAct.place ? checkPlace(x, z, deps?.getYaw() ?? 0, list, me) : 'not_sand';
}

function trophyPrompt(): PlazaNearPrompt | null {
  const a = trophyAct;
  if (!a || (!a.view && !a.place)) return null;
  const placeOk = a.place && trophyChk === 'ok';
  if (a.view) {
    const mine = !!a.remove;
    const alt = a.remove
      ? { altBtn: '撤除', altIcon: 'ic-exit', altAct: 'trophyRemove' as const }
      : placeOk ? { altBtn: '擺展示板', altIcon: 'ic-pin', altAct: 'trophyPlace' as const } : {};
    return { kind: 'trophy', info: mine ? '你的漁獲展示板' : `${a.view.nick}的漁獲展示板`, btn: '查看', icon: 'ic-pin', act: 'trophyView', ...alt };
  }
  const info = trophyChk === 'ok' ? '東側沙地・可以在面前擺一座漁獲展示板（每人一座）'
    : trophyChk === 'too_close' ? '這裡離別人的展示板太近了，換個位置'
    : trophyChk === 'bounds' ? '再往沙地內側站一點，面前才擺得下'
    : '東側沙地';
  return { kind: 'trophy', info, btn: '擺展示板', icon: 'ic-pin', act: 'trophyPlace' };
}

const TROPHY_ERR: Record<string, string> = {
  not_sand: '要站在步道東側的沙地上才能擺展示板',
  bounds: '這個位置擺不下，往沙地內側站一點再試',
  too_close: '離別人的展示板太近了，換個位置',
  already: '你已經擺過展示板了',
  seated: '坐著不能擺展示板',
  not_placed: '你還沒有擺展示板',
  slow: '操作太頻繁，稍等一下再試',
  nosup: '伺服器還沒支援展示板',
  north_hall: '北側沙地已經是水族館，展示板請擺在南側',
  no_conn: '連線中斷，稍後再試',
  not_joined: '還沒進到廣場，稍後再試',
};

/** 展示板按鈕：查看（任何人的板）／擺展示板／撤除（只能撤自己的） */
export async function plazaTrophyDo(act: 'view' | 'place' | 'remove') {
  if (!deps || !active || seated) return;
  if (act === 'view') {
    const b = trophyAct?.view;
    if (b) deps.toast(trophyViewText(b, b.k === trophyMyKey()), '#ffe9a8', 4.5, 'top');
    return;
  }
  if (!client?.connected) { deps.toast(TROPHY_ERR.no_conn, '#ffb08a'); return; }
  if (trophyBusy) return;
  trophyBusy = true;
  try {
    if (act === 'place') {
      const feet = deps.getWalkXZ(), yaw = deps.getYaw();
      const chk = checkPlace(feet.x, feet.z, yaw, trophyList(), trophyMyKey());
      if (chk !== 'ok') { deps.toast(TROPHY_ERR[chk] ?? '現在不能擺', '#ffb08a'); return; }
      // 先把目前位置與面向送給伺服器，板才會擺在畫面上看到的位置
      const lockLook = deps.getTpv?.() ?? false;
      await client.sync(feet.x, feet.z, yaw, 'walk', deps.getBowlStock(), false, deps.getUmb(),
        lockLook ? 0 : (deps.getLookYaw?.() ?? 0), lockLook ? 0 : (deps.getPitch?.() ?? 0));
      lastSync.at = 0;
      const r = await client.placeTrophy();
      if (!r.ok) { deps.toast(TROPHY_ERR[r.err ?? ''] ?? '現在不能擺', '#ffb08a'); return; }
      if (r.trophy) { setTrophyMe(r.trophy.k); upsertTrophy(r.trophy); }
      deps.toast('展示板擺好了', '#9be37a', 2.5, 'top');
    } else {
      const r = await client.removeTrophy();
      if (!r.ok) { deps.toast(TROPHY_ERR[r.err ?? ''] ?? '現在不能撤除', '#ffb08a'); return; }
      if (r.trophy) upsertTrophy(r.trophy);
      deps.toast('展示板已撤除，可以重新擺', '#9be37a', 2.5, 'top');
    }
  } finally {
    trophyBusy = false;
  }
}

const HALL_ERR: Record<string, string> = {
  taken: '這座已經有人用了',
  far: '再靠近這座展示缸一點',
  bad_slot: '找不到這座展示缸',
  empty: '這座缸還沒有人用',
  not_claimed: '你還沒有展示缸',
  seated: '坐著不能換展示缸',
  own: '不能買自己的魚',
  not_listed: '這尾還沒上架',
  price_changed: '售價剛改過，請再看一次',
  full: '你的魚缸滿了，先放生或擴充',
  gone: '這尾已經不在了',
  slow: '操作太頻繁，稍等一下再試',
  nosup: '伺服器還沒開放水族館',
  no_conn: '連線中斷，稍後再試',
  not_joined: '還沒進到廣場，稍後再試',
};

/** 水族館：使用／改用／查看／撤掉展示缸 */
export async function plazaHallDo(act: 'claim' | 'see' | 'release') {
  if (!deps || !active || seated) return;
  const t = hallTankNear ?? (act === 'release' && hallMine() ? nearestHallTank(deps.getWalkXZ().x, deps.getWalkXZ().z, 99) : null);
  if (act === 'see') {
    const slot = t ? hallSlotOf(t.slot) : null;
    if (!slot || !client?.connected) { deps.toast(HALL_ERR[client?.connected ? 'empty' : 'no_conn'], '#ffb08a'); return; }
    if (hallBusy) return;
    hallBusy = true;
    try {
      const r = await client.hallSee(slot.slot);
      if (!r.ok) { deps.toast(HALL_ERR[r.err ?? ''] ?? '現在不能看', '#ffb08a'); return; }
      const own = !!hallMyKey() && slot.k === hallMyKey();
      openHallSee(r.nick || slot.nick, hallAquaFrom(r.aqua), '', {
        own,
        money: () => deps?.getMoney?.() ?? 0,
        buy: async (fishId, price) => {
          const feet = deps!.getWalkXZ();
          await client!.sync(feet.x, feet.z, deps!.getYaw(), 'walk', deps!.getBowlStock(), false, deps!.getUmb(), 0, 0);
          const bought = await client!.hallBuy(slot.slot, fishId, price);
          if (bought.ok) {
            const pay = Math.max(0, Math.floor(bought.pay || price));
            if (pay && !deps!.spendMoney(pay, 'aqua-buy')) deps!.toast('魚已買到，但錢包扣款失敗，請再確認餘額', '#ffb08a', 2.4);
          }
          return { ok: bought.ok, err: bought.err, aqua: hallAquaFrom(bought.aqua), mine: hallAquaFrom(bought.mine), pay: bought.pay, dexNew: bought.dexNew, sp: bought.sp, kg: bought.kg, gold: bought.gold };
        },
        toast: (msg) => deps!.toast(msg, '#ffb08a'),
        onBought: (mine, sp, kg, dexNew, gold) => {
          if (mine) aquaUpdate(mine);
          if (dexNew && sp && !fishDexRows().has(sp)) fishDexMerge([{ sp, kg, n: 1 }]);
          // 買到金色魚：圖鑑的金色紀錄也要補上（只記本機金色紀錄，不算釣獲、不動排行榜）
          if (sp) goldRecordBought(sp, kg, gold === true);
        },
      });
    } finally { hallBusy = false; }
    return;
  }
  if (!client?.connected) { deps.toast(HALL_ERR.no_conn, '#ffb08a'); return; }
  if (hallBusy) return;
  hallBusy = true;
  try {
    const feet = deps.getWalkXZ();
    await client.sync(feet.x, feet.z, deps.getYaw(), 'walk', deps.getBowlStock(), false, deps.getUmb(), 0, 0);
    lastSync.at = 0;
    if (act === 'claim') {
      if (!t) { deps.toast(HALL_ERR.far, '#ffb08a'); return; }
      const r = await client.hallClaim(t.slot);
      if (!r.ok) { deps.toast(HALL_ERR[r.err ?? ''] ?? '現在不能用這座', '#ffb08a'); return; }
      if (typeof r.freed === 'number' && r.freed >= 0) upsertHall({ slot: r.freed, k: '' });
      if (r.slot) upsertHall(r.slot);
      deps.toast(r.freed != null && r.freed >= 0 ? '展示缸換好了' : '這座展示缸是你的了', '#9be37a', 2.5, 'top');
    } else {
      const r = await client.hallRelease();
      if (!r.ok) { deps.toast(HALL_ERR[r.err ?? ''] ?? '現在不能撤掉', '#ffb08a'); return; }
      if (r.slot != null && r.slot >= 0) upsertHall({ slot: r.slot, k: '' });
      deps.toast('展示缸已撤掉，可以再選一座', '#9be37a', 2.5, 'top');
    }
  } finally { hallBusy = false; }
}

async function takeAquaPay() {
  const pid = client?.pid ?? '';
  if (!pid || !deps?.grantMoney) return 0;
  return claimAquaPayouts(pid, pay => deps!.grantMoney!(pay, 'aqua-sale'));
}

/** 自己的水族變了，通知水族館更新展示缸 */
export function plazaHallTouch() {
  if (!active || !hallEnabled() || !client?.connected) return;
  void client.hallTouch();
}

async function plantMyFlag() {
  if (!deps || !client) return;
  if (!flagOk) { deps.toast(flagErrText('nosup'), '#ffb08a'); return; }
  if (!deps.ownsFlag?.()) return;
  if (!client.connected) { deps.toast(flagErrText('no_conn'), '#ffb08a'); return; }
  if (seated) { deps.toast(flagErrText('seated'), '#ffb08a'); return; }
  if (plantBusy) return;
  const feet = deps.getWalkXZ();
  const yaw = deps.getYaw();
  const p = flagPlantPos(feet.x, feet.z, yaw);
  const localErr = flagSpotErr(p.x, p.z);
  if (localErr) { deps.toast(flagErrText(localErr), '#ffb08a'); return; }
  plantBusy = true;
  try {
    // 不帶文字：伺服器會保留已儲存的旗面文字（避免被名字蓋回去）
    const text = myFlagText ?? '';
    let r = await client.plantFlag(p.x, p.z, yaw, text);
    if (!r.ok && r.err === 'seated' && !seated) {
      // 本機已站著但伺服器還記著座位：先釋座、送出目前位置再插一次
      await client.leaveSeat();
      const lockLook = deps.getTpv?.() ?? false;
      const now = deps.getWalkXZ();
      const yaw2 = deps.getYaw();
      await client.sync(now.x, now.z, yaw2, 'walk', deps.getBowlStock(), false, deps.getUmb(),
        lockLook ? 0 : (deps.getLookYaw?.() ?? 0), lockLook ? 0 : (deps.getPitch?.() ?? 0));
      const p2 = flagPlantPos(now.x, now.z, yaw2);
      const err2 = flagSpotErr(p2.x, p2.z);
      if (err2) { deps.toast(flagErrText(err2), '#ffb08a'); return; }
      r = await client.plantFlag(p2.x, p2.z, yaw2, text);
    }
    if (!r.ok) { deps.toast(flagSlowText(r.err, r.waitMs, 'plant'), '#ffb08a'); return; }
    if (r.flag) {
      myFlagText = r.flag.text;
      upsertFlag(r.flag);
    }
    deps.toast('旗插好了', '#9be37a', 2.5, 'top');
    deps.track('flag_plant', {});
  } finally {
    plantBusy = false;
  }
}

export function plazaRefreshFlagUi() {
  syncFlagBtn();
}

export async function plazaTrySetFlagText(text: string) {
  if (client?.connected) {
    const r = await client.setFlagText(text);
    if (r.ok && r.flag) {
      myFlagText = r.flag.text;
      if (r.flag.planted) upsertFlag(r.flag);
    }
    return { ok: !!r.ok, err: r.err, mine: r.flag ?? null, waitMs: r.waitMs };
  }
  return { ok: false as const, err: 'no_conn', mine: null };
}

export async function plazaTryUpgradeFlag(track: string, from?: number) {
  if (client?.connected) {
    const r = await client.upgradeFlag(track, from);
    if (r.ok && r.flag?.planted) upsertFlag(r.flag);
    return { ok: !!r.ok, err: r.err, mine: r.flag ?? null, waitMs: r.waitMs };
  }
  return { ok: false as const, err: 'no_conn', mine: null };
}

export async function plazaTrySelectFlag(track: string, level: number) {
  if (client?.connected) {
    const r = await client.selectFlag(track, level);
    if (r.ok && r.flag?.planted) upsertFlag(r.flag);
    return { ok: !!r.ok, err: r.err, mine: r.flag ?? null, waitMs: r.waitMs };
  }
  return { ok: false as const, err: 'no_conn', mine: null };
}

function showRoamUi() {
  syncSeatChrome();
}

/** 地圖／離開始終顯示在狀態列下方，坐下也不收進選單 */
function syncSeatChrome() {
  const leave = ui?.querySelector('#pzX') as HTMLElement | null;
  if (leave) leave.classList.remove('hide');
  syncFlagBtn();
}

function setHud(t: string) {
  const el = ui?.querySelector('#pzHud'); if (el) el.textContent = t;
  syncSeatChrome();
  syncPlazaPeopleHud();
}

/** 廣場人數顯示在遊戲 #stats 的 #onHud（人數圖示），坐下／閒逛皆可見 */
function syncPlazaPeopleHud() {
  const h = document.getElementById('onHud');
  const nEl = document.getElementById('onHudN');
  if (!h || !nEl) return;
  // 手機橫向矮螢幕 #stats 會藏起來：在 #top 另放一份廣場人數（CSS 只在橫向顯示）
  let top = document.getElementById('pzTopOn');
  const topBar = document.getElementById('top');
  if (!top && topBar) {
    top = document.createElement('span');
    top.id = 'pzTopOn';
    top.className = 'hudItem';
    const svg = h.querySelector('svg');
    top.innerHTML = `${svg ? svg.outerHTML : ''}<span class="hudV" id="pzTopOnN">0</span>`;
    const shop = topBar.querySelector('#shopBtn');
    topBar.insertBefore(top, shop);
  }
  if (!active) {
    top?.classList.remove('on');
    delete h.dataset.plaza;
    h.style.display = 'none';
    h.removeAttribute('title');
    h.setAttribute('aria-label', '目前線上人數');
    teardownPlayersChrome();
    return;
  }
  const n = snap
    ? (typeof snap.occupied === 'number' ? snap.occupied : snap.players.filter((p) => !p.isNpc).length)
    : 0;
  const cap = snap?.capacity ?? PLAZA_CAPACITY;
  h.dataset.plaza = '1';
  h.style.display = '';
  nEl.textContent = String(n);
  h.title = `廣場目前 ${n} 人（可坐 ${cap}）`;
  h.setAttribute('aria-label', h.title);
  if (top) {
    top.classList.add('on');
    const tn = top.querySelector('#pzTopOnN');
    if (tn) tn.textContent = String(n);
    top.title = h.title;
    top.setAttribute('aria-label', h.title);
  }
  const badge = document.querySelector('#pzPlayersBtn .pzPBadge') as HTMLElement | null;
  if (badge) {
    badge.textContent = String(n);
    badge.hidden = n <= 0;
  }
  const pbtn = document.getElementById('pzPlayersBtn');
  if (pbtn) {
    pbtn.title = `廣場玩家（${n} 人，可坐 ${cap}）(Tab)`;
    pbtn.setAttribute('aria-label', pbtn.title);
  }
  // 等 plazaMode 再掛玩家鈕，避免入場 loading 期間搬 #camBtn 出錯卡住
  if (document.body.classList.contains('plazaMode') || document.body.classList.contains('plazaRoam')) {
    try {
      placePlayersChrome();
      if (document.getElementById('pzPlayersWrap')?.classList.contains('open')) paintPlayersDrop();
    } catch (e) { console.error('placePlayersChrome', e); }
  }
}

const PZ_PLAYERS_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2c2.8.1 5 2.4 5 5.8"/></svg>`;

function escHtml(s: string) {
  return s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
}

let playersDropTab: 'plaza' | 'friends' = 'plaza';

async function paintPlayersDrop() {
  const drop = document.getElementById('pzPlayersDrop');
  if (!drop) return;
  const fr = await import('../meta/friends');
  await fr.refreshFriendIds();
  const data = await fr.loadFriends();
  const selfId = deps?.id ?? '';
  const humans = (snap?.players ?? []).filter(p => !p.isNpc);
  const others = humans
    .filter(p => p.pid !== selfId)
    .slice()
    .sort((a, b) => plazaDisplayName(a.nick, a.tag).localeCompare(plazaDisplayName(b.nick, b.tag), 'zh'));
  const selfSnap = humans.find(p => p.pid === selfId);
  const selfName = plazaDisplayName(deps?.nick?.() ?? selfSnap?.nick, myTag() || selfSnap?.tag);
  const selfMeat = deps?.getBowlStock?.() ?? selfSnap?.count ?? 0;

  const tabs = `<div class="pzPTabs" role="tablist">
    <button type="button" class="pzPTab${playersDropTab === 'plaza' ? ' on' : ''}" data-pzptab="plaza">廣場</button>
    <button type="button" class="pzPTab${playersDropTab === 'friends' ? ' on' : ''}" data-pzptab="friends">好友</button>
  </div>`;

  let body = '';
  if (playersDropTab === 'plaza') {
    const rows = [
      { name: `${selfName}（你）`, meat: selfMeat, self: true, act: '' },
      ...others.map(p => {
        const mark = fr.friendMark(p.tag);
        const name = plazaDisplayName(p.nick, p.tag) + (mark || '');
        return { name, meat: p.count | 0, self: false, act: fr.friendActionBtn('', p.tag, p.nick, true) };
      }),
    ];
    body = rows.map(r =>
      `<div class="pzPRow${r.self ? ' self' : ''}"><span class="pzPName">${escHtml(r.name)}</span>${r.act || ''}<span class="pzPMeat"><i class="ic ic-oyster"></i> ${r.meat}</span></div>`,
    ).join('') || '<div class="pzPEmpty">廣場還沒有其他人</div>';
  } else {
    const friends = data?.friends ?? [];
    const plazaByTag = new Map(humans.map(p => [String(p.tag || ''), p]));
    const row = (f: (typeof friends)[number]) => {
      const inPz = plazaByTag.get(String(f.tag || ''));
      const meat = inPz ? (inPz.count | 0) : null;
      const loc = f.online ? (inPz ? '廣場中' : (f.whereZh || '線上')) : '離線';
      return `<div class="pzPRow"><span class="pzPWho"><span class="frDotLive${f.online ? ' on' : ''}" title="${f.online ? '上線' : '離線'}"></span><span class="pzPName">${escHtml(f.nick)} <small>#${escHtml(f.tag)}</small></span></span>
        <span class="pzPLoc">${escHtml(loc)}${meat != null ? ` · <i class="ic ic-oyster"></i> ${meat}` : ''}</span></div>`;
    };
    if (!friends.length) body = '<div class="pzPEmpty">還沒有好友</div>';
    else {
      const on = friends.filter(f => f.online);
      const off = friends.filter(f => !f.online);
      body = `${on.length ? `<div class="pzPSec">上線中（${on.length}）</div>${on.map(row).join('')}` : ''}${off.length ? `<div class="pzPSec">離線（${off.length}）</div>${off.map(row).join('')}` : ''}`;
    }
  }

  drop.innerHTML = tabs + body;
  drop.querySelectorAll('[data-pzptab]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    playersDropTab = (b as HTMLElement).dataset.pzptab as 'plaza' | 'friends';
    void paintPlayersDrop();
  }));
  fr.bindFriendActions(drop, () => { void paintPlayersDrop(); });
}

/** 列表掛回按鈕旁（關閉時） */
function nestPlayersDrop() {
  const wrap = document.getElementById('pzPlayersWrap');
  const drop = document.getElementById('pzPlayersDrop');
  if (wrap && drop && drop.parentElement !== wrap) wrap.appendChild(drop);
}

/** 列表掛到 body，避開 #top transform／#plazaRoot 層級，才能蓋過離開／地圖／聊天 */
function portalPlayersDrop() {
  const drop = document.getElementById('pzPlayersDrop');
  if (drop && drop.parentElement !== document.body) document.body.appendChild(drop);
}

function closePlayersDrop() {
  const wrap = document.getElementById('pzPlayersWrap');
  const btn = document.getElementById('pzPlayersBtn');
  wrap?.classList.remove('open');
  btn?.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('pzPlayersOpen');
  nestPlayersDrop();
}

export function plazaPlayersIsOpen() {
  return !!document.getElementById('pzPlayersWrap')?.classList.contains('open');
}

export function plazaClosePlayers() { closePlayersDrop(); }

function onPlayersDocPointer(e: Event) {
  const wrap = document.getElementById('pzPlayersWrap');
  const drop = document.getElementById('pzPlayersDrop');
  if (!wrap?.classList.contains('open')) return;
  if (e.target instanceof Node && (wrap.contains(e.target) || drop?.contains(e.target))) return;
  closePlayersDrop();
}

let playersOrientBound = false;
function ensurePlayersChrome() {
  let cluster = document.getElementById('pzCamCluster');
  if (!cluster) {
    cluster = document.createElement('div');
    cluster.id = 'pzCamCluster';
  }
  let wrap = document.getElementById('pzPlayersWrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'pzPlayersWrap';
    wrap.innerHTML = `<button id="pzPlayersBtn" type="button" aria-label="廣場玩家 (Tab)" aria-expanded="false" aria-haspopup="listbox" title="廣場玩家 (Tab)">${PZ_PLAYERS_SVG}<span class="pzPBadge" hidden>0</span></button><div id="pzPlayersDrop" role="listbox" aria-label="廣場玩家列表"></div>`;
    const btn = wrap.querySelector('#pzPlayersBtn') as HTMLButtonElement;
    btn.addEventListener('click', e => {
      e.stopPropagation();
      plazaTogglePlayers();
    });
    document.addEventListener('pointerdown', onPlayersDocPointer, true);
  }
  if (wrap.parentElement !== cluster) cluster.insertBefore(wrap, cluster.firstChild);
  if (!playersOrientBound) {
    playersOrientBound = true;
    const reloc = () => { if (active) placePlayersChrome(); };
    matchMedia('(orientation: landscape)').addEventListener('change', reloc);
    matchMedia('(pointer: fine)').addEventListener('change', reloc);
    addEventListener('orientationchange', () => setTimeout(reloc, 80));
  }
  return cluster;
}

/** 開／關廣場玩家下拉（按鈕與 Tab） */
export function plazaTogglePlayers() {
  if (!active) return;
  placePlayersChrome();
  const wrap = document.getElementById('pzPlayersWrap');
  const btn = document.getElementById('pzPlayersBtn');
  if (!wrap || !btn) return;
  const open = !wrap.classList.contains('open');
  if (open) {
    plazaCloseMap();
    plazaCloseChat();
    portalPlayersDrop();
    paintPlayersDrop();
    wrap.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    document.body.classList.add('pzPlayersOpen');
  } else closePlayersDrop();
}

function placePlayersChrome() {
  if (!active) { teardownPlayersChrome(); return; }
  const cluster = ensurePlayersChrome();
  cluster.classList.add('on');
  const cam = document.getElementById('camBtn');
  const host = document.getElementById('top');
  if (!host) return;
  if (cluster.parentElement !== host) host.appendChild(cluster);
  if (cam && cam.parentElement !== cluster) cluster.appendChild(cam);
  // 環視鈕在視角鈕左邊
  const look = document.getElementById('lookBtn');
  if (look && cam && (look.parentElement !== cluster || look.nextElementSibling !== cam)) cluster.insertBefore(look, cam);
  look?.classList.add('hudLook');
  const menu = document.getElementById('hudMenuBtn');
  if (menu && menu.parentElement !== cluster) cluster.appendChild(menu);
  cam?.classList.add('hudCam', 'on');
  if (cam) cam.style.display = '';
}

function teardownPlayersChrome() {
  closePlayersDrop();
  document.body.classList.remove('pzPlayersOpen');
  document.removeEventListener('pointerdown', onPlayersDocPointer, true);
  const cluster = document.getElementById('pzCamCluster');
  const cam = document.getElementById('camBtn');
  const menu = document.getElementById('hudMenuBtn');
  const top = document.getElementById('top');
  const shop = document.getElementById('shopBtn');
  if (menu && cluster && menu.parentElement === cluster) {
    if (shop && top && shop.parentElement === top) top.insertBefore(menu, shop);
    else top?.appendChild(menu);
  }
  const look = document.getElementById('lookBtn');
  if (cluster && cam && cam.parentElement === cluster) {
    if (matchMedia('(pointer: fine)').matches) {
      document.getElementById('btns')?.appendChild(cam);
      cam.classList.remove('hudCam', 'on');
      cam.style.display = '';
      // 桌面不顯示環視；先掛回 body 避免跟 cluster 一起被刪
      if (look && look.parentElement === cluster) document.body.appendChild(look);
    } else {
      const land = matchMedia('(orientation: landscape)').matches;
      const host = document.getElementById(land ? 'top' : 'stats');
      host?.appendChild(cam);
      if (look && host) host.insertBefore(look, cam);
    }
  } else if (look && cluster && look.parentElement === cluster) {
    document.body.appendChild(look);
  }
  document.getElementById('pzPlayersWrap')?.remove();
  cluster?.remove();
}

/** 連線狀態條：坐下時也顯示（不跟 #pzHud 一起藏） */
function setNetBanner(t: string | null, ok = false) {
  const el = ui?.querySelector('#pzNet') as HTMLElement | null;
  if (!el) return;
  if (!t) { el.classList.remove('on', 'ok'); el.textContent = ''; return; }
  el.textContent = t;
  el.classList.add('on');
  el.classList.toggle('ok', ok);
}

function nearestCarryNpc(wx: number, wz: number) {
  let best: { connId: string; nick: string; dist: number } | null = null;
  for (const p of snap?.players ?? []) {
    if (!p.isNpc) continue;
    if ((p.phase || '') === 'moon' || p.carriedBy) continue;
    // 坐著看座位；被放在原地站著的看她本人位置
    const sit = p.seated && p.pileId >= 0 && p.slot >= 0;
    if (!sit && (p.phase || '') !== 'stand') continue;
    const pos = sit ? seatPose(p.pileId, p.slot).pos : { x: p.x, z: p.z };
    const d = Math.hypot(wx - pos.x, wz - pos.z);
    if (d > CARRY_DIST) continue;
    if (!best || d < best.dist) best = { connId: p.connId, nick: p.nick || '阿婆', dist: d };
  }
  return best;
}

/* ───────── 請阿婆吃蚵仔煎（只在一般廣場；純本機獎勵） ───────── */
/** 有收好的盤子、不在吃的動畫中才出現「請阿婆吃」 */
const feedable = (nick: string) => active && !partyMode && !raceMode && nick !== '阿伯' && !feedBusy() && cookedDishCount() > 0;
/** 旁邊可以請吃的阿婆 */
export function plazaFeedTarget(): { connId: string; nick: string } | null {
  return !seated && nearCarry && feedable(nearCarry.nick) ? { ...nearCarry } : null;
}
function npcAim(connId: string) {
  return view?.aimTargets(true).find(t => t.connId === connId && t.isNpc && !t.carriedBy && t.phase !== 'carried') ?? null;
}
/** 還站在那位阿婆旁邊（選菜時走開就收起選單） */
export function plazaFeedStillNear(connId: string) {
  if (!active || !deps || seated || myCarriedNpc()) return false;
  const t = npcAim(connId); if (!t) return false;
  const w = deps.getWalkXZ();
  return Math.hypot(w.x - t.head.x, w.z - t.head.z) <= CARRY_DIST + 0.9;
}
/** 開始吃時說的（還沒評分，不先講好不好吃） */
const EAT_LINES = ['來，阿婆吃看看', '謝謝你喔，我嚐一口', '好香，我試看看', '哎呀，請我吃喔', '我來吃看覓'];
/** 阿婆吃：盤子飛到嘴邊、三口吃完；開始說一句，吃完冒評分 */
export function plazaNpcEat(connId: string, combo: number, after?: string): boolean {
  if (!view || !plazaFeedStillNear(connId)) return false;
  return npcEatAnim(connId, combo, EAT_LINES[Math.floor(Math.random() * EAT_LINES.length)], after, deps!.getWalkXZ());
}
/** 請吃結果轉給同廣場其他人（賞金只在自己這邊） */
export function plazaFeedRelay(npcConnId: string, combo: number, score: number, rep: boolean, li: number) {
  if (!active || partyMode || raceMode || !client?.connected || npcConnId === LOCAL_AMA) return;
  void client.npcFeed(npcConnId, combo, score, rep, li);
}
/** 收到別人請阿婆吃：同樣的吃動畫，頭上冒「菜名＋分數＋評語」 */
function onRemoteFeed(e: any) {
  if (!active || !view) return;
  const connId = String(e?.connId ?? e?.ConnId ?? '');
  const combo = Number(e?.combo ?? e?.Combo), score = Number(e?.score ?? e?.Score);
  if (!connId || !comboHasFood(combo) || !Number.isInteger(score) || score < 0 || score > 100) return;
  if (!npcAim(connId)) return;
  const by = plazaDisplayName(String(e?.by ?? e?.By ?? ''), '') || '有人';
  const byConn = String(e?.byConn ?? e?.ByConn ?? '');
  const fp = snap?.players.find(p => p.connId === byConn);
  const from = fp && Number.isFinite(fp.x) && Number.isFinite(fp.z) ? { x: fp.x, z: fp.z } : null;
  const line = feedLine(score, e?.rep || e?.Rep ? 1 : 0, Number(e?.li ?? e?.Li) || 0);
  npcEatAnim(connId, combo, `${by}請我吃，我嚐看看`, `〈${comboName(combo)}〉${score} 分　${line}`, from);
}
function npcEatAnim(connId: string, combo: number, startLine: string, after: string | undefined, src: { x: number; z: number } | null): boolean {
  const t = npcAim(connId); if (!view || !t) return false;
  view.showChat({ connId, text: startLine });
  // 吃完講評分（分數＋一句話）
  // 評分泡泡至少停 4.5 秒，阿婆隨口講的話不會馬上蓋掉
  if (after) window.setTimeout(() => { if (active) view?.showChat({ connId, text: after, hold: 4500 }); }, 2100);
  const w = src ?? { x: t.head.x + 0.6, z: t.head.z };
  const head = new THREE.Vector3(t.head.x, t.head.y, t.head.z);
  const dx = w.x - head.x, dz = w.z - head.z, dl = Math.hypot(dx, dz) || 1;
  const front = head.clone().add(new THREE.Vector3(dx / dl * 0.32, -0.22, dz / dl * 0.32));
  const g = new THREE.Group();
  const holder = new THREE.Group(); holder.scale.setScalar(0.1);
  holder.add(buildPlate());
  const dish = buildDish(combo); dish.position.y = 0.04; holder.add(dish);
  g.add(holder); g.position.copy(front).add(new THREE.Vector3(dx / dl * 0.35, -0.2, dz / dl * 0.35));
  const root = view.root; root.add(g);
  const from = g.position.clone(), t0 = performance.now(), DUR = 2100;
  const tick = () => {
    if (!g.parent) { disposeDish(g); return; }
    const k = Math.min(1, (performance.now() - t0) / DUR);
    // 0–0.25 遞到嘴邊；之後三口，每口縮一截並輕晃
    const a = Math.min(1, k / 0.25);
    g.position.lerpVectors(from, front, a * a * (3 - 2 * a));
    const bites = k < 0.25 ? 0 : Math.min(3, Math.floor((k - 0.25) / 0.25) + 1);
    dish.scale.setScalar(Math.max(0.05, 1 - bites * 0.32));
    g.position.y += Math.sin(k * Math.PI * 9) * 0.012 * (k > 0.25 ? 1 : 0);
    g.rotation.y = k * 1.2;
    if (k < 1) requestAnimationFrame(tick);
    else { root.remove(g); disposeDish(g); }
  };
  requestAnimationFrame(tick);
  return true;
}

function markCarryUnsupported(err?: string) {
  if (/does not exist|MethodDoesNotExist|Unknown hub method|not be found|does not contain/i.test(err || '')) {
    carryNpcOk = false;
  }
}

/** 走動時更新附近空位／可抱的阿婆（資訊只走遊戲 #seatCard） */
export function plazaUpdateNear(wx: number, wz: number) {
  if (!active || seated) {
    near = null; nearCarry = null; nearPlace = null; nearShed = null; nearFood = false; nearFoodQ = false;
    view?.highlightNear(null);
    return null;
  }
  near = null; nearCarry = null; nearPlace = null;
  // 競速：關工寮門／抱人；不可換位（開局已對座）
  if (raceMode) {
    nearShed = null; nearFood = false; nearFoodQ = false;
    near = null;
    view?.highlightNear(null);
    return null;
  }
  // 工寮門口圓圈在碼頭上，離座位很遠：站進圈內就只提示進工寮
  nearShed = shedDoorAt(wx, wz);
  if (nearShed) { nearFood = false; view?.highlightNear(null); return null; }
  nearFood = !partyMode && foodStallAt(wx, wz);
  nearFoodQ = !partyMode && !nearFood && foodJoinSlot() != null && foodQueueAt(foodJoinSlot()!, wx, wz);
  nearCook = !partyMode && mySeat == null ? cookSeatAt(wx, wz) : null;
  nearPlate = !partyMode && nearCook == null ? plateNear(wx, wz) : null;
  if (nearFood || nearFoodQ || foodQueueIdx() >= 0 || nearCook != null || nearPlate || mySeat != null) { view?.highlightNear(null); return null; }
  if (carryNpcOk && myCarriedNpc()) {
    const n = nearestFreePlaceSeat(wx, wz, takenSet(true), SIT_DIST);
    nearPlace = n ? { pileId: n.pileId, slot: n.slot } : null;
    view?.highlightNear(nearPlace);
    return nearPlace;
  }
  if (carryNpcOk) {
    const c = nearestCarryNpc(wx, wz);
    const s0 = c ? nearestFreeSeat(wx, wz, takenSet(true), SIT_DIST) : null;
    // 空位和阿婆都在範圍內：看哪個比較近
    if (c && !(s0 && s0.dist < c.dist)) {
      nearCarry = { connId: c.connId, nick: c.nick };
      view?.highlightNear(null);
      return null;
    }
  }
  const n = nearestFreeSeat(wx, wz, takenSet(true), SIT_DIST);
  near = n && (!partyMode || n.pileId === CENTER_PILE_ID) ? { pileId: n.pileId, slot: n.slot } : null;
  view?.highlightNear(near);
  return near;
}

async function plazaDoCarry(npcConnId: string): Promise<boolean> {
  if (!deps || !client?.connected) { deps?.toast('還沒收好連線', '#ffb08a'); return false; }
  sittingBusy = true;
  try {
    const r = await client.carryNpc(npcConnId);
    if (!r.ok) {
      markCarryUnsupported(r.err);
      const who = nearCarry?.nick === '阿伯' ? '阿伯' : '阿婆';
      deps.toast(r.err === 'taken' ? '已有人在送' : zhNpcErr(r.err, who), '#ff8a7a');
      return false;
    }
    deps.toast('抱起來了，靠近空位再放下', '#9be37a');
    return true;
  } finally { sittingBusy = false; }
}

async function plazaDoPlace(seat: PlazaSeatRef): Promise<boolean> {
  if (!deps || !client?.connected) { deps?.toast('還沒收好連線', '#ffb08a'); return false; }
  const npc = myCarriedNpc();
  if (!npc) { deps.toast('沒有抱著阿婆', '#ffb08a'); return false; }
  const who = npcWho(npc);
  sittingBusy = true;
  carryPlacing = true;
  try {
    const r = await client.placeNpc(npc.connId, seat.pileId, seat.slot);
    if (!r.ok) {
      markCarryUnsupported(r.err);
      deps.toast(zhNpcErr(r.err, who), '#ff8a7a');
      if (r.snap) { snap = normalizeSnap(r.snap); view?.syncRoster(snap, deps.id); }
      return false;
    }
    if (r.snap) { snap = normalizeSnap(r.snap); view?.syncRoster(snap, deps.id); }
    const deliver = normSeatWishEnd((r as any).deliver);
    if (deliver) applySeatWishEnd(deliver);
    else deps.toast(`${who}坐好了`, '#9be37a');
    return true;
  } finally { sittingBusy = false; carryPlacing = false; checkCarryLost(); }
}

/** 嘗試坐附近空位（E／按鈕）；機關槍可指定付錢或用蚵肉 */
export async function plazaTrySit(mgPay: PlazaMgPay = 'auto'): Promise<boolean> {
  if (!deps || !active || seated || sittingBusy) return false;
  if (nearShed) {
    if (carryNpcOk && myCarriedNpc()) { deps.toast('抱著人不能進工寮，先放下', '#ffb08a'); return false; }
    deps.openShedDoor?.(nearShed);
    return false;
  }
  if (foodQueueIdx() >= 0) { void plazaFoodLeave(); return false; }
  if (nearFood || nearFoodQ) { void foodEnter(); return false; }
  if (mySeat != null || nearCook != null || nearPlate) { void cookEnter(); return false; }
  // 水族館展示缸優先於南側展示板
  if (!near && !nearCarry && hallTankNear && !(carryNpcOk && myCarriedNpc())) {
    const slot = hallSlotOf(hallTankNear.slot);
    void plazaHallDo(slot ? 'see' : 'claim');
    return false;
  }
  // 沙地展示板：按 E／主按鈕＝查看（附近有板）或擺展示板
  if (!near && !nearCarry && trophyAct && (trophyAct.view || trophyAct.place) && !(carryNpcOk && myCarriedNpc())) { void plazaTrophyDo(trophyAct.view ? 'view' : 'place'); return false; }
  if (carryNpcOk && myCarriedNpc()) {
    const seat = nearPlace ?? (() => {
      const n = nearestFreePlaceSeat(deps!.getWalkXZ().x, deps!.getWalkXZ().z, takenSet(true), SIT_DIST);
      return n ? { pileId: n.pileId, slot: n.slot } : null;
    })();
    if (!seat) { deps.toast(`靠近空位再放下${npcWho(myCarriedNpc())}`, '#ffb08a'); return false; }
    return plazaDoPlace(seat);
  }
  if (!raceMode && carryNpcOk && nearCarry) return plazaDoCarry(nearCarry.connId);
  const seat = near ?? nearestFreeSeat(deps.getWalkXZ().x, deps.getWalkXZ().z, takenSet(true), SIT_DIST);
  if (!seat) { deps.toast('靠近空的藍色板凳再坐', '#ffb08a'); return false; }
  if (raceMode) {
    deps.toast('競速不能換位置', '#ffb08a'); return false;
  }
  if (partyMode && seat.pileId !== CENTER_PILE_ID) {
    deps.toast('休閒房只能坐中央那桌', '#ffb08a'); return false;
  }
  sittingBusy = true;
  const mg = raceMode ? false : isMgPile(seat.pileId);
  let paidMgMoney = false;
  /** 用碗內蚵肉當子彈：彈藥＝目前庫存；發射時才從碗扣 */
  let meatAmmo = 0;
  try {
    if (mg) {
      const meats = deps.getBowlStock();
      const wantMeat = mgPay === 'meat' || (mgPay === 'auto' && meats >= 1);
      if (wantMeat) {
        if (meats < 1) {
          deps.toast('碗裡沒有蚵仔肉，改花錢解鎖或先去剝一些', '#ffb08a');
          return false;
        }
        meatAmmo = meats;
      } else {
        if (deps.getMoney() < MG_SIT_PRICE) {
          deps.toast(`花錢上機要 $${MG_SIT_PRICE}（${MG_SIT_AMMO} 發），你錢不夠`, '#ffb08a');
          return false;
        }
        if (!deps.spendMoney(MG_SIT_PRICE, 'mg-sit')) {
          deps.toast(`花錢上機要 $${MG_SIT_PRICE}（${MG_SIT_AMMO} 發），你錢不夠`, '#ffb08a');
          return false;
        }
        paidMgMoney = true;
      }
    }
    const smoke = isSmokePile(seat.pileId);
    const first = !shiftStarted;
    // 蚵肉＝顆數；付錢＝MG_SIT_AMMO（伺服器 mgAmmo≤0 也會給付費發數）
    const claimAmmo = meatAmmo > 0 ? meatAmmo : MG_SIT_AMMO;
    const offlineAmmo = claimAmmo;
    // 離線：先在本機坐下；重連後 restoreAfterRejoin 會向伺服器補登記座位
    const r = !client?.connected
      ? { ok: true as const, err: undefined, snap: undefined, mg: mg ? { expireAt: Date.now() + MG_SIT_MS, ammo: offlineAmmo } : undefined }
      : first || myPile == null
      ? await client.claimSeat(seat.pileId, seat.slot, meatAmmo > 0 ? meatAmmo : 0)
      : await client.changeSeat(seat.pileId, seat.slot, meatAmmo > 0 ? meatAmmo : 0);
    if (!r.ok) {
      if (paidMgMoney) deps.spendMoney(-MG_SIT_PRICE, 'mg-sit-refund');
      deps.toast(zhErr(r.err), '#ff8a7a');
      if (r.snap) { snap = normalizeSnap(r.snap); view?.syncRoster(snap, deps.id); }
      return false;
    }
    if (r.snap) { snap = normalizeSnap(r.snap); view?.syncRoster(snap, deps.id); }
    if ((r as any).token && client) client.token = (r as any).token;
    myPile = seat.pileId; mySlot = seat.slot;
    const pose = seatPose(seat.pileId, seat.slot);
    deps.applySeatPose(pose.pos, pose.yaw);
    view?.highlight(seat.pileId, seat.slot);
    seated = true; near = null;
    syncSeatChrome();
    if (mg) {
      const info = (r as any).mg as { expireAt?: number; ExpireAt?: number; ammo?: number; Ammo?: number } | undefined;
      const ammo = typeof info?.ammo === 'number' ? info.ammo : (typeof info?.Ammo === 'number' ? info.Ammo : offlineAmmo);
      const fromMeat = meatAmmo > 0;
      mgFromMeat = fromMeat;
      // expireAt 必須是未來時間；0／缺欄位時用本機 90 秒，避免一上機就被踢
      const rawExp = Number(info?.expireAt ?? info?.ExpireAt ?? 0);
      const expireAt = Number.isFinite(rawExp) && rawExp > Date.now() + 2000 ? rawExp : (Date.now() + MG_SIT_MS);
      if (fromMeat) deps.toast(`碗裡 ${ammo} 顆蚵肉當子彈・發射才扣碗`, '#ffd76a');
      else deps.toast(`付 $${MG_SIT_PRICE} 上機・${ammo} 發（不扣碗內蚵肉）`, '#ffd76a');
      deps.enterMgSit(seat.slot, expireAt, ammo, fromMeat);
    } else if (smoke) deps.enterSmokeSit(seat.slot);
    else if (isRestPile(seat.pileId)) deps.enterRestSit(seat.slot);
    else if (first) { shiftStarted = true; deps.beginShift(seat.pileId, seat.slot); }
    else deps.resumeSit(seat.pileId, seat.slot);
    return true;
  } finally { sittingBusy = false; }
}

/** 站起：釋座並恢復走動（工班繼續） */
export async function plazaStandWalk() {
  if (!deps || !active || !seated) return;
  if (raceMode) {
    deps.toast('競速不能換位置', '#ffb08a');
    return;
  }
  // 先 goWalk（仍留著 myPile／mySlot 算站起點），再清座位並通知伺服器
  seated = false;
  mgFromMeat = false;
  deps.goWalk();
  myPile = null; mySlot = null;
  view?.highlight(null, null);
  setHud(`${plazaHudPeople(snap)}　靠近空位坐下，不趕時間`);
  syncSeatChrome();
  await client?.leaveSeat();
  // 立刻把站起後座標推出去，避免遠端還停在椅上或飛向舊 Sync 點
  if (client?.connected && deps) {
    const p = deps.getWalkXZ();
    const lockLook = deps.getTpv?.() ?? false;
    void client.sync(
      p.x, p.z, deps.getYaw(), 'walk', deps.getBowlStock(), false, deps.getUmb(),
      lockLook ? 0 : (deps.getLookYaw?.() ?? 0),
      lockLook ? 0 : (deps.getPitch?.() ?? 0),
    );
  }
}

function sendChat() {
  const input = ui?.querySelector('#pzIn') as HTMLInputElement | null;
  if (!input || !client) return;
  const t = input.value.trim(); if (!t) return;
  input.value = '';
  void client.chat(t, false).then(r => { if (!r.ok) deps?.toast(zhErr(r.err), '#ff8a7a'); });
}

function chatRowKey(m: PlazaChat) {
  return `${m.at}|${m.pid || ''}|${m.nick}|${m.text}`;
}

function chatTagOf(m: PlazaChat) {
  if (m.tag) return m.tag;
  if (!m.pid || !snap) return '';
  const p = snap.players.find(x => x.pid === m.pid);
  return p?.tag || '';
}

function appendChatRow(m: PlazaChat) {
  const log = ui?.querySelector('#pzLog'); if (!log) return;
  const row = document.createElement('div');
  row.dataset.ck = chatRowKey(m);
  const where = m.pileId != null ? `[堆${m.pileId + 1}] ` : '';
  row.textContent = `${where}${plazaDisplayName(m.nick, chatTagOf(m))}：${m.text}`;
  log.appendChild(row);
  while (log.childElementCount > 40) log.firstChild?.remove();
  log.scrollTop = log.scrollHeight;
}

/** 進場／重連：用伺服器近期紀錄覆寫聊天窗（補離線空窗；不彈泡泡） */
function applyChatHistory(msgs?: PlazaChat[] | null) {
  const log = ui?.querySelector('#pzLog'); if (!log) return;
  if (!msgs?.length) return;
  const normalized = msgs.map(normChat).filter(m => m.text && m.via !== 'npc' && !(m.pid && m.pid.startsWith('npc-')));
  if (!normalized.length) return;
  log.innerHTML = '';
  for (const m of normalized) appendChatRow(m);
}

function pushChat(m: PlazaChat) {
  // 阿婆若誤走 Chat：只出氣泡，不進聊天窗
  if (m.via === 'npc' || (m.pid && m.pid.startsWith('npc-'))) {
    if (m.text) view?.showChat({ connId: m.connId || undefined, pid: m.pid || undefined, nick: m.nick, text: m.text });
    return;
  }
  const log = ui?.querySelector('#pzLog'); if (!log) return;
  const key = chatRowKey(m);
  // 與歷史回放重複則略過（避免重連後又收到同則即時包）
  if (Array.from(log.children).some(el => (el as HTMLElement).dataset.ck === key)) return;
  appendChatRow(m);
  const isSelf = Boolean(deps && (m.pid === deps.id || (!!m.connId && m.connId === client?.connectionId)));
  view?.showChat({ connId: m.connId || undefined, pid: m.pid || undefined, nick: m.nick, text: m.text, self: isSelf });
  // 僅發言端送 Discord；來自 Discord 的勿回貼（訊息已在頻道裡），避免迴圈
  if (isSelf && m.text && m.via !== 'discord')
    void postDiscordPlazaChat(m.nick || '剝蚵人', m.text, { pileId: m.pileId, tag: myTag() });
  // 縮小中：角標＋短暫預覽（不自動展開，避免打斷剝蚵）；電腦常駐列只捲到底
  if (pcChatDock()) {
    requestAnimationFrame(() => requestAnimationFrame(scrollChatLogToEnd));
  } else if (!isSelf && !plazaChatIsOpen()) {
    chatUnread = Math.min(99, chatUnread + 1);
    syncChatBadge();
    showChatPeek(plazaDisplayName(m.nick, m.tag) || '誰', m.text || '');
  }
}

/** 清掉依 HUD 量到的地圖鈕位置，離開廣場時還原工寮狀態列 */
function clearPlazaHudLayout() {
  plazaHudLayoutKey = '';
  plazaChatLayoutKey = '';
  const st = document.documentElement.style;
  st.removeProperty('--pz-fabs-top');
  st.removeProperty('--pz-top-left');
  st.removeProperty('--pz-hint-top');
  clearPlazaChatDockStyles();
}

function visHudBox(el: HTMLElement | null): DOMRect | null {
  if (!el) return null;
  const st = getComputedStyle(el);
  if (st.display === 'none' || st.visibility === 'hidden') return null;
  const r = el.getBoundingClientRect();
  return r.width >= 1 && r.height >= 1 ? r : null;
}

/** 地圖／離開一律放在合併後狀態列實際底緣下方，直向橫向、主畫面 App／瀏覽器都量測，避免重疊。 */
let plazaHudLayoutKey = '';
function syncPlazaHudLayout() {
  if (!ui) { clearPlazaHudLayout(); return; }
  const root = document.documentElement.style;
  const fabs = ui.querySelector('#pzLeftFabs') as HTMLElement | null;
  const fabSt = fabs ? getComputedStyle(fabs) : null;
  if (!fabs || !fabSt || fabSt.display === 'none' || fabSt.visibility === 'hidden') {
    if (plazaHudLayoutKey !== 'off') {
      plazaHudLayoutKey = 'off';
      root.removeProperty('--pz-fabs-top');
      root.removeProperty('--pz-top-left');
      root.removeProperty('--pz-hint-top');
    }
    return;
  }
  const topBox = visHudBox(document.getElementById('top'));
  const statsBox = visHudBox(document.getElementById('stats'));
  const hudBottom = Math.max(topBox?.bottom ?? 0, statsBox?.bottom ?? 0);
  const fabW = fabs.getBoundingClientRect().width;
  const key = `${Math.round(hudBottom)}|${Math.round(fabW)}`;
  if (key === plazaHudLayoutKey) return;
  plazaHudLayoutKey = key;

  const gap = 8;
  if (hudBottom <= 0) {
    root.removeProperty('--pz-fabs-top');
    root.removeProperty('--pz-top-left');
    root.removeProperty('--pz-hint-top');
    return;
  }
  root.setProperty('--pz-fabs-top', `${Math.round(hudBottom + gap)}px`);
  root.removeProperty('--pz-top-left');
  const fr = fabs.getBoundingClientRect();
  const hintTop = Math.round(Math.max(fr.bottom, hudBottom) + gap);
  root.setProperty('--pz-hint-top', `${hintTop}px`);
}

const CHAT_DOCK_GAP = 8;
let plazaChatLayoutKey = '';
let plazaChatHooksBound = false;
let chatKbLocked = false;

type ChatViewBox = { left: number; top: number; right: number; bottom: number };

function chatKbActive() {
  if (pcChatDock()) return false;
  const inp = ui?.querySelector('#pzIn') as HTMLInputElement | null;
  return !!inp && document.activeElement === inp;
}

/** 輸入框聚焦且可視區確實被鍵盤（或測試覆寫）縮小，才把視窗抬到鍵盤上方 */
function chatKbVisible() {
  if (!chatKbActive()) return false;
  const w = window as Window & { __pzChatView?: ChatViewBox };
  if (w.__pzChatView) return true;
  const view = chatViewBox();
  return (view.bottom - view.top) < innerHeight - 80;
}

function setChatKbLock(on: boolean) {
  chatKbLocked = on;
  document.body.classList.toggle('pzChatKb', on);
  document.documentElement.style.overflow = on ? 'hidden' : '';
  document.body.style.overflow = on ? 'hidden' : '';
  window.scrollTo(0, 0);
}

function chatKbExtraPad() {
  const w = window as Window & { __pzChatView?: ChatViewBox };
  // 測試覆寫已代表可用底緣，不再另外扣附件列
  if (w.__pzChatView) return 0;
  // iOS 附件列（完成／前後項）有時不算進 visualViewport
  const ua = navigator.userAgent || '';
  const ios = /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && 'ontouchend' in document);
  return ios ? 44 : 8;
}

function clearPlazaChatDockEl(el: HTMLElement | null) {
  if (!el) return;
  el.classList.remove('mobDock', 'maxed', 'dockHidden', 'kbLift');
  for (const k of ['left', 'right', 'top', 'bottom', 'width', 'height', 'max-width', 'max-height', 'opacity'] as const)
    el.style.removeProperty(k);
}

function clearPlazaChatDockStyles() {
  clearPlazaChatDockEl(ui?.querySelector('#pzChat') as HTMLElement | null);
  clearPlazaChatDockEl(ui?.querySelector('#pzChatPeek') as HTMLElement | null);
  clearPlazaChatDockEl(ui?.querySelector('#pzChatFab') as HTMLElement | null);
}

function chatViewBox(): ChatViewBox {
  const w = window as Window & { __pzChatView?: ChatViewBox };
  if (w.__pzChatView) return w.__pzChatView;
  const vv = window.visualViewport;
  if (vv) {
    return { left: vv.offsetLeft, top: vv.offsetTop, right: vv.offsetLeft + vv.width, bottom: vv.offsetTop + vv.height };
  }
  return { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
}

function chatSaInsets() {
  const cs = getComputedStyle(document.documentElement);
  const n = (name: string) => {
    const v = parseFloat(cs.getPropertyValue(name));
    return Number.isFinite(v) ? v : 0;
  };
  return { top: n('--sa-top'), right: n('--sa-right'), bottom: n('--sa-bottom'), left: n('--sa-left') };
}

function measureDockEl(el: HTMLElement) {
  const prev = {
    display: el.style.display,
    visibility: el.style.visibility,
    maxWidth: el.style.maxWidth,
    maxHeight: el.style.maxHeight,
    width: el.style.width,
    height: el.style.height,
  };
  const hadMaxed = el.classList.contains('maxed');
  const hadLift = el.classList.contains('kbLift');
  el.classList.remove('maxed', 'kbLift');
  el.style.removeProperty('max-width');
  el.style.removeProperty('max-height');
  el.style.removeProperty('width');
  el.style.removeProperty('height');
  const hide = getComputedStyle(el).display === 'none';
  if (hide) {
    el.style.visibility = 'hidden';
    el.style.display = 'block';
  }
  const r = el.getBoundingClientRect();
  const w = r.width;
  const h = r.height;
  el.style.display = prev.display;
  el.style.visibility = prev.visibility;
  el.style.maxWidth = prev.maxWidth;
  el.style.maxHeight = prev.maxHeight;
  el.style.width = prev.width;
  el.style.height = prev.height;
  el.classList.toggle('maxed', hadMaxed);
  el.classList.toggle('kbLift', hadLift);
  return { w, h };
}

function boxesOverlap(a: { left: number; right: number; top: number; bottom: number }, b: DOMRect, gap: number) {
  return a.left < b.right + gap && a.right > b.left - gap && a.top < b.bottom + gap && a.bottom > b.top - gap;
}

function collectChatObstacles(skip: HTMLElement[]) {
  const skipSet = new Set(skip.filter(Boolean));
  // 不含 #pzLeftFabs：頂部離開／地圖列已用 padT 避開。若把它當障礙物，
  // 「上方」模式會把視窗一路抬到左上角，看起來跟舊版沒變。
  // 不含 #seatCard：座位／阿婆選項應被聊天蓋住，不可把視窗往上擠開。
  const ids = ['joy', 'medBtn', 'standBtn', 'giveUp', 'poseBtn', 'jumpBtn', 'crouchBtn', 'lieBtn', 'flagBtn', 'flagPullBtn', 'rotL', 'rotR', 'puffBtn', 'mgFireBtn', 'mgReloadBtn'];
  const out: DOMRect[] = [];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el || skipSet.has(el)) continue;
    const r = visHudBox(el);
    if (r) out.push(r);
  }
  return out;
}

function applyChatDock(el: HTMLElement, mode: 'above' | 'right', dock: { left: number; right: number; top: number; bottom: number }, obstacles: DOMRect[], align: 'start' | 'end' = 'start') {
  const root = ui!.getBoundingClientRect();
  const view = chatViewBox();
  const sa = chatSaInsets();
  const gap = CHAT_DOCK_GAP;
  const padL = Math.max(view.left + sa.left + gap, root.left + sa.left + gap);
  const padR = Math.min(view.right - sa.right - gap, root.right - sa.right - gap);
  const fabs = visHudBox(ui!.querySelector('#pzLeftFabs') as HTMLElement | null);
  const hardT = Math.max(view.top + sa.top + gap, root.top + sa.top + gap);
  let padT = Math.max(hardT, fabs ? fabs.bottom + gap : 0);
  const kb = chatKbVisible();
  let padB = Math.min(view.bottom - gap, root.bottom - sa.bottom - gap);
  if (kb) {
    padB = Math.min(padB, view.bottom - gap - chatKbExtraPad());
    const badge = visHudBox(document.getElementById('previewBadge'));
    if (badge) padB = Math.min(padB, badge.top - gap);
    const row = el.id === 'pzChat' ? el.querySelector('#pzRow') as HTMLElement | null : null;
    const rowH = row ? Math.ceil(row.getBoundingClientRect().height) : 48;
    const minH = rowH + 20;
    if (padB - padT < minH) padT = hardT;
    if (padB - padT < minH) padB = Math.min(view.bottom - gap, root.bottom - sa.bottom - gap);
    if (badge) padB = Math.min(padB, badge.top - gap);
    if (padB - padT < minH) padT = Math.max(hardT, padB - minH);
  }
  const natural = measureDockEl(el);
  let w = natural.w;
  let h = natural.h;
  const maxW = Math.max(120, padR - padL);
  const maxH = Math.max(72, padB - padT);
  if (w > maxW) w = maxW;
  if (h > maxH) h = maxH;

  // 先貼齊錨點：直向＝底緣在錨點上方；橫向＝左緣在錨點右方、底緣對齊
  // align=end：上方模式改貼齊錨點右緣（右欄有額外動作鈕時）
  let left = mode === 'above' ? (align === 'end' ? dock.right - w : dock.left) : dock.right + gap;
  let top = mode === 'above' ? dock.top - gap - h : dock.bottom - h;

  const clampPad = () => {
    if (w > padR - padL) w = padR - padL;
    if (h > padB - padT) h = padB - padT;
    if (mode === 'above' && align === 'end') left = dock.right - w;
    if (left + w > padR) left = padR - w;
    if (left < padL) left = padL;
    if (top + h > padB) top = padB - h;
    // 打字時改貼齊可視區底部（鍵盤上方），不要再被搖桿／藥品錨點拉回去
    if (!kb && mode === 'above' && top + h > dock.top - gap) top = dock.top - gap - h;
    if (kb && top + h > padB) top = padB - h;
    if (top < padT) top = padT;
  };
  clampPad();

  // 打字＋鍵盤升起時，錨點（搖桿等）多半已在鍵盤下方，不再為避讓把它往上抬
  if (!kb) for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const o of obstacles) {
      const box = { left, right: left + w, top, bottom: top + h };
      if (!boxesOverlap(box, o, gap)) continue;
      if (o.left > left + 48) {
        const cap = o.left - gap - left;
        if (cap >= 160) { w = Math.min(w, cap); moved = true; continue; }
      }
      if (mode === 'above' && o.bottom > box.top && o.top < dock.top + 4) {
        const above = o.top - gap - h;
        if (above >= padT) {
          if (above < top) { top = above; moved = true; }
        } else {
          const room = o.top - gap - padT;
          if (room >= 72 && room < h) { h = room; top = padT; moved = true; }
        }
      } else if (mode === 'right' && o.left >= dock.right - 1) {
        const cap = o.left - gap - left;
        if (cap >= 160) { w = Math.min(w, cap); moved = true; }
      }
    }
    clampPad();
    if (!moved) break;
  }

  el.classList.add('mobDock');
  el.classList.toggle('maxed', h + 0.5 < natural.h);
  if (el.id === 'pzChat') el.classList.toggle('kbLift', kb);
  el.style.left = `${Math.round(left - root.left)}px`;
  el.style.top = `${Math.round(top - root.top)}px`;
  el.style.right = 'auto';
  el.style.bottom = 'auto';
  el.style.maxWidth = `${Math.round(w)}px`;
  if (h + 0.5 < natural.h || kb) el.style.maxHeight = `${Math.round(h)}px`;
  else el.style.removeProperty('max-height');
  if (kb && el.id === 'pzChat') el.style.height = `${Math.round(h)}px`;
  else el.style.removeProperty('height');
}

/** 手機：聊天鈕與視窗同一錨點——直向坐著在藥品／道具上方、站著在搖桿上方；橫向坐著在換位置右方、站著在搖桿右方。抽煙／機槍／休息座位藥品在右欄時，改貼齊右欄上緣右緣。電腦維持左下常駐列。 */
function placePlazaChat(force = false) {
  if (!ui) { plazaChatLayoutKey = ''; return; }
  const chat = ui.querySelector('#pzChat') as HTMLElement | null;
  const peek = ui.querySelector('#pzChatPeek') as HTMLElement | null;
  if (pcChatDock()) {
    if (plazaChatLayoutKey !== 'pc') {
      plazaChatLayoutKey = 'pc';
      clearPlazaChatDockStyles();
    }
    return;
  }
  if (!chat) return;

  const land = matchMedia('(orientation: landscape)').matches;
  const joyEl = document.getElementById('joy');
  const medEl = document.getElementById('medBtn');
  const standEl = document.getElementById('standBtn');
  const giveEl = document.getElementById('giveUp');
  const cornerEl = document.getElementById('btnsCorner');
  const puffEl = document.getElementById('puffBtn');
  const mgFireEl = document.getElementById('mgFireBtn');
  const mgReloadEl = document.getElementById('mgReloadBtn');
  const joy = visHudBox(joyEl);
  const med = visHudBox(medEl);
  const stand = visHudBox(standEl);
  const give = visHudBox(giveEl);
  const corner = visHudBox(cornerEl);
  const puff = visHudBox(puffEl);
  const mgFire = visHudBox(mgFireEl);
  const mgReload = visHudBox(mgReloadEl);
  const walking = !seated && !!joy;
  const rightColSit = !walking && (
    document.body.classList.contains('plazaSmokeSit')
    || document.body.classList.contains('plazaMgSit')
  );
  let mode: 'above' | 'right' = land ? 'right' : 'above';
  let align: 'start' | 'end' = 'start';
  let anchor: DOMRect | null = null;
  let skip: HTMLElement[] = [];
  if (walking) {
    anchor = joy;
    skip = joyEl ? [joyEl] : [];
    mode = land ? 'right' : 'above';
  } else if (rightColSit) {
    // 抽煙／機槍／休息座位：藥品與額外動作鈕在右欄，聊天鈕貼齊整欄上緣右緣
    const col = [med, puff, mgFire, mgReload].filter((b): b is DOMRect => !!b);
    anchor = col[0] || stand || give || corner;
    skip = [standEl, medEl, giveEl, cornerEl, puffEl, mgFireEl, mgReloadEl].filter((e): e is HTMLElement => !!e);
    mode = 'above';
    align = 'end';
  } else if (land) {
    // 橫向坐下：貼在「換位置」右方；沒顯示時改用藥品或左下角簇
    anchor = stand || med || give || corner;
    skip = [standEl, medEl, giveEl, cornerEl].filter((e): e is HTMLElement => !!e);
    mode = 'right';
  } else {
    // 直向坐下：貼在「藥品/道具」上方（含其上方的放棄這顆）
    anchor = med || stand || give || corner;
    skip = [standEl, medEl, giveEl, cornerEl].filter((e): e is HTMLElement => !!e);
    mode = 'above';
  }

  const box = chatViewBox();
  const vkey = `${Math.round(box.left)}|${Math.round(box.top)}|${Math.round(box.right)}|${Math.round(box.bottom)}`;
  if (!anchor) {
    const key = `css|${vkey}`;
    if (!force && key === plazaChatLayoutKey) return;
    plazaChatLayoutKey = key;
    clearPlazaChatDockStyles();
    return;
  }

  const dock = { left: anchor.left, right: anchor.right, top: anchor.top, bottom: anchor.bottom };
  if (rightColSit) {
    for (const b of [med, puff, mgFire, mgReload]) {
      if (!b) continue;
      dock.left = Math.min(dock.left, b.left);
      dock.right = Math.max(dock.right, b.right);
      dock.top = Math.min(dock.top, b.top);
      dock.bottom = Math.max(dock.bottom, b.bottom);
    }
  } else if (mode === 'above' && !walking) {
    for (const b of [med, stand, give, corner]) {
      if (!b) continue;
      if (Math.min(dock.right, b.right) - Math.max(dock.left, b.left) > 8)
        dock.top = Math.min(dock.top, b.top);
    }
  }

  const fab = ui.querySelector('#pzChatFab') as HTMLElement | null;
  const open = chat.classList.contains('open') ? 1 : 0;
  const peekOn = peek?.classList.contains('on') ? 1 : 0;
  const kb = chatKbVisible() ? 1 : 0;
  const key = `${land ? 'L' : 'P'}|${walking ? 'W' : 'S'}|${mode}|${align}|${Math.round(dock.left)}|${Math.round(dock.top)}|${Math.round(dock.right)}|${Math.round(dock.bottom)}|${open}|${peekOn}|${kb}|${vkey}`;
  if (!force && key === plazaChatLayoutKey) return;
  plazaChatLayoutKey = key;

  const obstacles = collectChatObstacles(skip);
  // 開著：視窗佔錨點；收合：聊天鈕佔同一錨點，未讀預覽貼在鈕上方
  applyChatDock(chat, mode, dock, obstacles, align);
  if (fab) {
    fab.classList.add('mobDock');
    fab.classList.toggle('dockHidden', !!open);
    if (!open) applyChatDock(fab, mode, dock, obstacles, align);
  }
  if (peek) {
    const fabBox = !open && fab ? visHudBox(fab) : null;
    applyChatDock(peek, fabBox ? 'above' : mode, fabBox ?? dock, obstacles);
  }
}

function ensurePlazaChatLayoutHooks() {
  if (plazaChatHooksBound) return;
  plazaChatHooksBound = true;
  const bump = () => {
    if (chatKbLocked || chatKbActive()) window.scrollTo(0, 0);
    plazaChatLayoutKey = '';
    if (active) placePlazaChat(true);
  };
  addEventListener('resize', bump);
  addEventListener('orientationchange', () => setTimeout(bump, 80));
  matchMedia('(orientation: landscape)').addEventListener('change', bump);
  matchMedia('(pointer: fine)').addEventListener('change', bump);
  window.visualViewport?.addEventListener('resize', bump);
  window.visualViewport?.addEventListener('scroll', bump);
}


function refreshPlazaMap() {
  if (!ui || !deps || !plazaMapIsOpen()) return;
  const cvs = ui.querySelector('#pzMapCvs') as HTMLCanvasElement | null;
  if (!cvs) return;
  const p = deps.getWalkXZ();
  const markers = buildPlazaMapMarkers(snap?.players ?? [], {
    pid: deps.id,
    x: p.x,
    z: p.z,
    yaw: deps.getYaw(),
    seated,
    nick: deps.nick(),
  });
  const wishPins = seatWishes.map(w => {
    const pose = seatPose(w.pileId, w.slot);
    const who = (w.npcNick || '阿婆').slice(0, 2);
    return { x: pose.pos.x, z: pose.pos.z, label: who };
  });
  drawPlazaMap(cvs, markers, wishPins);
}

export function plazaMapIsOpen() {
  return !!ui?.querySelector('#pzMap')?.classList.contains('open');
}
export function plazaLeaveAskIsOpen() {
  return !!ui?.querySelector('#pzLeaveAsk')?.classList.contains('open');
}
export function plazaCloseLeaveAsk() {
  ui?.querySelector('#pzLeaveAsk')?.classList.remove('open');
}
function plazaAskLeave() {
  if (!ui) return;
  plazaCloseMap();
  plazaCloseChat();
  closePlayersDrop();
  ui.querySelector('#pzLeaveAsk')?.classList.add('open');
}
function plazaLeaveNow() {
  // 一律交給 onExit：先蓋上「正在回主畫面」再 closePlaza。
  // 以前沒開班時先 closePlaza 再 onExit：拆場景（船、海、遠端角色）＋等伺服器離座／斷線的那段時間，
  // 畫面還沒有轉場、HUD 也還在，就會看到只剩自己站在空藍天裡。
  ui?.querySelector('#pzLeaveAsk')?.classList.remove('open');
  deps?.onExit();
}
export function plazaCloseMap() {
  ui?.querySelector('#pzMap')?.classList.remove('open');
}
export function plazaToggleMap() {
  if (!ui) return;
  const panel = ui.querySelector('#pzMap') as HTMLElement | null;
  if (!panel) return;
  if (panel.classList.contains('open')) { plazaCloseMap(); return; }
  plazaCloseChat();
  closePlayersDrop();
  panel.classList.add('open');
  refreshPlazaMap();
}

/** 自己蹲／躺／跳的程度，給抱著的阿婆調高度 */
export function plazaSetSelfBody(pz: string, pk: number, jy: number) { view?.setSelfBody(pz, pk, jy); }

/** 鏡頭／tpLook 更新後呼叫：木牆厝頂半透明（必須在 camTick 之後） */
export function tickPlazaTpOcclude(dt: number, camera: THREE.Camera, focus: THREE.Vector3, snap = false) {
  if (!active || !view) return;
  view.tickTpOcclude(dt, camera, focus, snap);
}

export function tickPlaza(dt: number) {
  if (!active || !deps) return;
  // walkPos（非鏡頭）驅動 zone streamer／視距；setSelfPose 寫入 view 後 tick 內串流
  const p = deps.getWalkXZ();
  const smokeSit = seated && myPile != null && isSmokePile(myPile);
  const restSit = seated && myPile != null && isRestPile(myPile);
  const mgSit = seated && myPile != null && isMgPile(myPile);
  view?.setSelfPose(p.x, p.z, deps.getYaw(), seated, smokeSit, client?.connectionId ?? '');
  {
    const cushOn = seated && parseCosmetics(deps.getCosmetics?.() || '').cushion;
    view?.setSelfCushion(seated && cushOn, myPile ?? -1, mySlot ?? -1);
  }
  // 本機機關槍：槍管跟鏡頭（含環視），避免大角度時槍管／準心分家
  if (mgSit && mySlot != null) {
    const lockLook = !!(deps.getTpv?.() ?? false);
    const lookYaw = lockLook ? 0 : (deps.getAimYaw?.() ?? deps.getLookYaw?.() ?? 0);
    const pitch = lockLook ? 0 : (deps.getPitch?.() ?? 0);
    view?.aimMg(mySlot, lookYaw, pitch);
  }
  tickPlazaTags(view, deps.camera(), dt);
  // 子彈飛行／命中（本機子彈才回報 MgHit；環境彈痕所有人都算）
  if (view?.mgFx) {
    const hit = view.mgFx.tick(dt, view.mgHitTargets(), plazaPileObs());
    if (hit && client?.connected) {
      void client.mgHit(hit.target.connId, hit.at.x, hit.at.y, hit.at.z);
    }
  }
  if (!seated) plazaUpdateNear(p.x, p.z);
  else { nearShed = null; nearFood = false; nearFoodQ = false; }
  updateHallNear(p.x, p.z);
  hallView?.tick(performance.now() / 1000, p.x, p.z);
  updateTrophyNear(p.x, p.z);
  if (document.getElementById('flagBtn')?.classList.contains('on')) syncFlagBtnSpot();
  view?.setFoodStallActive(nearFood);
  foodQTick(p);
  cookTick();
  if (view) for (const d of SHED_DOORS) view.setShedDoorState(d.loc, { locked: !(deps.shedUnlocked?.(d.loc) ?? true), active: nearShed === d.loc });
  placePlazaChat();
  syncPlazaHudLayout();
  // 地圖開著：約 8Hz 重畫（每幀全清 canvas 很燙）
  if (plazaMapIsOpen()) {
    mapRedrawAcc += dt;
    if (mapRedrawAcc >= 0.12) { mapRedrawAcc = 0; refreshPlazaMap(); }
  } else mapRedrawAcc = 0;
  if (!client?.connected) return;
  phaseTimer += dt;
  // ~10Hz 同步位置＋動作
  if (phaseTimer >= 0.1) {
    phaseTimer = 0;
    const yaw = deps.getYaw();
    const sp = deps.getSyncPhase?.();
    const phase = seated
      ? (mgSit ? 'mg' : smokeSit ? 'smoke' : restSit ? 'rest' : (sp ?? deps.getPhase()))
      : (sp === 'jump' || sp === 'crouch' || sp === 'lie' ? sp : 'walk');
    const moving = plazaSyncMoving({
      seated,
      fishing: !!deps.getFishing?.(),
      mounted: !!deps.getMounted?.(),
      speed: syncWalkSpeed(p.x, p.z, nowMsForWalk()),
    });
    // 第三人稱（走動／坐下／躺著繞鏡頭）：鎖 look，身體朝向用 yaw；第一人稱坐下仍同步轉頭
    const lockLook = !!(deps.getTpv?.() ?? false);
    const lookYaw = lockLook ? 0 : (deps.getLookYaw?.() ?? 0);
    const pitch = lockLook ? 0 : (deps.getPitch?.() ?? 0);
    const count = deps.getBowlStock();
    const umb = deps.getUmb();
    // 只在有變化時送（位置 3cm、角度 0.03rad、動作／碗數／雨傘），靜止時每秒心跳一次；坐著最多 5Hz
    const nowMs = performance.now();
    const L = lastSync;
    const sinceMs = nowMs - L.at;
    const changed = L.at === 0
      || L.phase !== phase || L.count !== count || L.moving !== moving || L.umb !== umb
      || Math.abs(L.x - p.x) > 0.03 || Math.abs(L.z - p.z) > 0.03
      || angDiff(L.yaw, yaw) > 0.03 || Math.abs(L.lookYaw - lookYaw) > 0.03 || Math.abs(L.pitch - pitch) > 0.03;
    const minGap = seated ? 200 : 100;
    if ((changed && sinceMs >= minGap - 5) || sinceMs >= 1000) {
      L.at = nowMs; L.x = p.x; L.z = p.z; L.yaw = yaw; L.phase = phase; L.count = count;
      L.moving = moving; L.umb = umb; L.lookYaw = lookYaw; L.pitch = pitch;
      void client.sync(p.x, p.z, yaw, phase, count, moving, umb, lookYaw, pitch);
    }
  }
}

/** 上次採樣的本機位置（算實際水平速度，不用搖桿） */
const walkSamp = { x: 0, z: 0, t: 0 };
function nowMsForWalk() { return typeof performance !== 'undefined' ? performance.now() : 0; }
function syncWalkSpeed(x: number, z: number, nowMs: number): number {
  const r = walkSpeedFromSamp(walkSamp.t ? walkSamp : null, x, z, nowMs);
  walkSamp.x = r.samp.x; walkSamp.z = r.samp.z; walkSamp.t = r.samp.t;
  return r.speed;
}
function resetSyncWalkSpeed() { walkSamp.t = 0; }
/** 上次送出的 Sync（變化偵測用；at=0 表示下一次一定送） */
const lastSync = { at: 0, x: 0, z: 0, yaw: 0, phase: '', count: -1, moving: false, umb: false, lookYaw: 0, pitch: 0 };
function angDiff(a: number, b: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}
/** 強迫下一幀送一次 Sync（坐下／站起／重連後） */
export function plazaForceSync() { lastSync.at = 0; resetSyncWalkSpeed(); }

/** 收工／結算時藏廣場 UI（離開鈕、聊天、地圖），避免擋結果面板 */
export function plazaHideChrome(hide = true) {
  if (!ui) return;
  if (hide) { plazaCloseMap(); plazaCloseLeaveAsk(); }
  ui.style.display = hide ? 'none' : '';
}

export async function plazaReportEarn(raw: number, oysters: number, durationSec: number): Promise<number> {
  if (!client || !deps) return Math.max(0, Math.floor(raw));
  const r = await client.reportEarn(Math.floor(raw), oysters, durationSec);
  if (!r.ok) {
    deps.toast(zhErr(r.err) + '（暫用本機結算）', '#ffb08a');
    return Math.max(0, Math.min(plazaSoftCapClient(oysters, durationSec), Math.floor(raw)));
  }
  deps.track('plaza_reward', { amount: r.payout, via: 'plaza' });
  return r.payout;
}

/**
 * 競速剝蚵工錢：成功則伺服器 AddIncome 入榜；失敗回本機試算（呼叫端再 addPlayIncome）。
 * 勝負獎金另由 FinishLocked 發放，不走這裡。
 */
export async function plazaSettleRaceMeat(raw: number, oysters: number, durationSec: number): Promise<{ payout: number; server: boolean }> {
  const soft = Math.max(0, Math.min(plazaSoftCapClient(oysters, durationSec), Math.floor(raw)));
  if (!client || !deps) return { payout: soft, server: false };
  const r = await client.reportEarn(Math.floor(raw), oysters, durationSec);
  if (!r.ok) {
    deps.toast(zhErr(r.err) + '（剝蚵工錢暫用本機）', '#ffb08a');
    return { payout: soft, server: false };
  }
  const payout = Math.max(0, Math.floor(r.payout ?? 0));
  deps.track('race_meat', { amount: payout, via: 'race' });
  return { payout, server: true };
}

export async function closePlaza(leaveSeat = true) {
  if (!active) return;
  const nick = deps?.nick() ?? '剝蚵人';
  const online = snap?.occupied ?? snap?.players?.filter((p) => !p.isNpc).length ?? null;
  const announceLeave = plazaIoAnnounced && !raceMode && !partyMode;
  try { deps?.beforeClose?.(); } catch (e) { console.error('plaza beforeClose', e); }
  // 先記住離開站位（含坐著離開的椅旁點），再清狀態
  if (deps?.persistPlazaSpawn) {
    if (seated && myPile != null && mySlot != null) {
      const pose = seatPose(myPile, mySlot);
      deps.persistPlazaSpawn({
        x: pose.pos.x + Math.sin(pose.yaw) * 0.55,
        z: pose.pos.z + Math.cos(pose.yaw) * 0.55,
        yaw: pose.yaw,
        pileId: myPile,
        slot: mySlot,
      });
    } else {
      const p = deps.getWalkXZ();
      deps.persistPlazaSpawn({ x: p.x, z: p.z, yaw: deps.getYaw() });
    }
  }
  active = false; raceMode = false; partyMode = false; raceFairSeed = 0; raceFillGen = 0; seated = false; shiftStarted = false; netDown = false; plazaIoAnnounced = false;
  chatUnread = 0; hideChatPeek();
  clearReconnectTimer();
  syncPlazaPeopleHud();
  if (leaveSeat) await client?.leaveSeat();
  await client?.disconnect({ depart: true });
  client = null;
  view?.dispose(); view = null;
  ui?.remove(); ui = null;
  clearPlazaHudLayout();
  myPile = null; mySlot = null; snap = null; seatWishes = []; paidWishIds.clear(); deps = null; near = null; nearShed = null; nearFood = false; nearFoodQ = false; nearCarry = null; nearPlace = null; foodQ = null; foodPin = null; foodGlide = false; foodQOk = true; cookSt = null; cookArea = null; mySeat = null; nearCook = null; nearPlate = null; cookOk = true; cookPend = null; carryNpcOk = false; flagOk = false; flagList = []; resetTrophyState(); myFlagText = null;
  removeFlagBtn();
  try { document.body.classList.remove('raceMode', 'partyMode'); } catch { /* */ }
  if (announceLeave) void postDiscordPlazaPresence(nick, 'leave', { online: online != null ? Math.max(0, online - 1) : null, tag: myTag() });
}

export function plazaEndCleanup() {
  plazaHideChrome(true);
}

/* ───────── 食材攤排隊 ───────── */

function myConn() { return client?.connectionId ?? ''; }
function foodIsUser() { return !!foodQ && !!foodQ.userConn && foodQ.userConn === myConn(); }
function foodQueueIdx() { return foodQ ? foodQ.queue.findIndex(e => e.connId === myConn()) : -1; }
function foodStallBusy() { return !!foodQ && (!!foodQ.userConn || foodQ.queue.length > 0); }
/** 排隊圓圈的位次（隊伍最後面）；不需要排隊或已滿回 null */
function foodJoinSlot(): number | null {
  if (!foodQ || !foodQOk || partyMode || raceMode || !foodStallBusy() || foodIsUser() || foodQueueIdx() >= 0) return null;
  return foodQ.queue.length < foodQ.max ? foodQ.queue.length : null;
}
/** 自己買食材剩下的毫秒 */
export function plazaFoodLeftMs() {
  if (!foodIsUser() || !foodQ) return 0;
  return Math.max(0, foodQ.endsAt - (Date.now() + foodQOff));
}
const mmss = (ms: number) => { const t = Math.ceil(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

function applyFoodQ(q: PlazaFoodQueue, fresh = false) {
  // 伺服器重開後 seq 從頭算：剛加入／重連拿到的狀態一律採用，不然會一直用舊隊伍（大家擠在同一個圓圈、隊伍不會動）
  if (foodQ && q.seq < foodQ.seq && !fresh) return;
  foodQAt = performance.now();
  const wasIdx = foodQueueIdx();
  foodQ = q;
  if (q.now > 0) foodQOff = q.now - Date.now();
  const idx = foodQueueIdx();
  if (idx >= 0 && !foodPin && deps) { const w = deps.getWalkXZ(); foodPin = { x: w.x, z: w.z }; foodPinAt = performance.now(); }
  if (idx < 0 && !foodGlide) foodPin = null;
  if (wasIdx > 0 && idx >= 0 && idx < wasIdx) deps?.toast(`隊伍往前，前面還有 ${idx} 人`, '#cfe3f5');
  if (foodIsUser()) foodTimerStart(); else foodTimerStop();
}

/** 站上圓圈按鈕：沒人就直接進，有人就排隊 */
async function foodEnter() {
  if (!deps || foodBusy) return;
  if (foodIsUser() || !foodQOk || !client?.connected) { deps.openFoodStall?.(); return; }
  foodBusy = true;
  try {
    const r = await client.foodQueueJoin();
    if (!r.ok && /does not exist|MethodDoesNotExist|Unknown hub method|not be found|does not contain/i.test(r.err || '')) {
      foodQOk = false; deps.openFoodStall?.(); return;
    }
    if (r.state) applyFoodQ(r.state);
    if (!r.ok) {
      const msg: Record<string, string> = { full: '排隊的人太多了，等一下再來', seated: '先站起來再排隊', carrying: '抱著人不能排隊', slow: '慢一點' };
      deps.toast(msg[r.err ?? ''] ?? '排隊失敗，再試一次', '#ffb08a');
      return;
    }
    if (r.mode === 'use') { foodGlide = false; foodPin = null; deps.openFoodStall?.(); }
    else deps.toast(`已加入排隊，前面還有 ${Math.max(0, foodQueueIdx())} 人；輪到你會自動打開食材攤`, '#9be37a');
  } finally { foodBusy = false; }
}

/** 離開隊伍／買完離開攤子 */
export async function plazaFoodLeave() {
  if (!client?.connected || (!foodIsUser() && foodQueueIdx() < 0)) return;
  const wasQueued = foodQueueIdx() >= 0;
  const st = await client.foodQueueLeave();
  if (st) applyFoodQ(st);
  foodPin = null; foodGlide = false;
  if (wasQueued) deps?.toast('已離開隊伍', '#cfe3f5');
}

/** 能不能開食材攤畫面（輪到自己，或伺服器不支援排隊） */
export function plazaFoodCanOpen() {
  if (!active || partyMode || raceMode) return false;
  if (!foodQOk || !foodQ) return true;
  return foodIsUser();
}

function onFoodTurn() {
  if (!deps) return;
  // 從隊伍走到攤前圓圈，再開畫面
  const w = deps.getWalkXZ();
  foodPin = { x: w.x, z: w.z }; foodPinAt = performance.now(); foodGlide = true;
  deps.openFoodStall?.();
  // 面板有開就用面板裡的倒數條，不再浮一行字蓋住清單
  if (!(deps.foodStallOpen?.() ?? false)) deps.toast('輪到你了！買食材限時 90 秒', '#9be37a');
}

function onFoodKick(reason: string) {
  deps?.closeFoodStall?.();
  foodPin = null; foodGlide = false;
  deps?.toast(reason === 'timeout' ? '90 秒到了，換下一位；還要買請重新排隊' : '輪到你時不在，已離開隊伍', '#ffb08a');
}

/** 排隊中鎖住位置，平滑跟著隊伍往前 */
function foodPinWalk(p: { x: number; z: number }) {
  if (!foodPin) return;
  const idx = foodQueueIdx();
  const tgt = idx >= 0 ? foodQueueSlot(idx) : foodGlide ? foodStallSpawn() : null;
  if (!tgt) { foodPin = null; return; }
  const now = performance.now();
  const dt = Math.min(0.1, (now - foodPinAt) / 1000); foodPinAt = now;
  const dx = tgt.x - foodPin.x, dz = tgt.z - foodPin.z, d = Math.hypot(dx, dz);
  const step = 2.6 * dt;
  if (d <= step) {
    foodPin.x = tgt.x; foodPin.z = tgt.z;
    if (idx < 0) foodGlide = false;
  } else { foodPin.x += dx / d * step; foodPin.z += dz / d * step; }
  p.x = foodPin.x; p.z = foodPin.z;
  if (!foodGlide && idx < 0) foodPin = null;
}

/** 排隊中：不能走動 */
export function plazaFoodLocked() { return active && (foodQueueIdx() >= 0 || foodGlide || mySeat != null); }

function foodQPrompt(): PlazaNearPrompt | null {
  if (partyMode || raceMode) return null;
  const idx = foodQueueIdx();
  if (idx >= 0) {
    const left = foodQ?.userConn ? `，目前的人還剩 ${mmss(Math.max(0, foodQ.endsAt - (Date.now() + foodQOff)))}` : '';
    return { kind: 'shop', info: idx === 0 ? `排隊中・下一位就是你${left}` : `排隊中・前面還有 ${idx} 人${left}`, btn: '離開隊伍', icon: 'ic-exit' };
  }
  if (nearFood) {
    if (foodIsUser()) return { kind: 'shop', info: `輪到你了・剩 ${mmss(plazaFoodLeftMs())}`, btn: '逛食材攤', icon: 'ic-bowl' };
    if (foodQOk && foodStallBusy()) {
      const n = foodQ!.queue.length;
      if (n >= foodQ!.max) return { kind: 'shop', info: '食材攤排隊已滿，等一下再來', btn: '逛食材攤', icon: 'ic-bowl' };
      return { kind: 'shop', info: `有人在買${n ? `、${n} 人排隊` : ''}・每人限時 90 秒`, btn: '加入排隊', icon: 'ic-bowl' };
    }
    return { kind: 'shop', info: '食材攤・每人限時 90 秒', btn: '逛食材攤', icon: 'ic-bowl' };
  }
  if (nearFoodQ) {
    const n = foodQ?.queue.length ?? 0;
    return { kind: 'shop', info: `排隊圓圈・前面還有 ${n} 人，每人限時 90 秒`, btn: '加入排隊', icon: 'ic-bowl' };
  }
  return null;
}

/**
 * 食材攤面板裡的倒數（條＋「剩 N 秒」）。
 * 面板開著時主迴圈會暫停（panelOpen → isPaused），tickPlaza 不跑，所以另用計時器每 250ms 更新。
 */
let foodTimerIv: ReturnType<typeof setInterval> | null = null;
function foodTimerPaint() {
  const nEl = document.getElementById('foodStallNote');
  if (!nEl) return;
  if (!active || !foodIsUser() || !foodQ) {
    if (!active && foodTimerIv) { clearInterval(foodTimerIv); foodTimerIv = null; }
    if (!nEl.hidden) nEl.hidden = true;
    return;
  }
  const ms = plazaFoodLeftMs();
  const sec = Math.ceil(ms / 1000), low = ms < 15_000;
  if (nEl.hidden) nEl.hidden = false;
  nEl.classList.toggle('low', low);
  const tEl = document.getElementById('foodStallTimer');
  if (tEl) { const t = `剩 ${sec} 秒`; if (tEl.textContent !== t) tEl.textContent = t; }
  const bEl = document.getElementById('foodStallBar');
  if (bEl) bEl.style.width = `${Math.max(0, Math.min(100, (ms / Math.max(1, foodQ.useMs || FOOD_USE_MS)) * 100)).toFixed(1)}%`;
}
function foodTimerStart() { if (!foodTimerIv) foodTimerIv = setInterval(foodTimerPaint, 250); foodTimerPaint(); }
function foodTimerStop() { if (foodTimerIv) { clearInterval(foodTimerIv); foodTimerIv = null; } foodTimerPaint(); }

/** 每幀：排隊圓圈顯示、計時文字、走離攤子自動結束 */
let foodQAt = 0, foodQGetBusy = false;
function foodQTick(p: { x: number; z: number }) {
  // 自己在排隊／在用攤子：每 5 秒跟伺服器對一次隊伍（漏掉更新也不會卡住）；
  // 只是站在攤子附近而攤子有人：15 秒一次；其他人不輪詢（靠伺服器推播）
  const mineQ = foodQueueIdx() >= 0 || foodIsUser();
  const qGap = mineQ ? 5000 : (foodStallBusy() && (nearFood || nearFoodQ)) ? 15000 : 0;
  if (qGap && foodQOk && foodQ && client?.connected && !foodQGetBusy && performance.now() - foodQAt > qGap) {
    foodQGetBusy = true; foodQAt = performance.now();
    void client.foodQueueGet().then(st => { if (st && active) applyFoodQ(st, true); }).finally(() => { foodQGetBusy = false; });
  }
  const slot = foodJoinSlot();
  view?.setFoodQueueRing(slot != null ? foodQueueSlot(slot) : null, nearFoodQ);
  foodTimerPaint();
  // 畫面關了又走出圓圈＝買完了，讓給下一位
  if (foodIsUser() && !foodGlide && !foodBusy && !(deps?.foodStallOpen?.() ?? false) && !foodStallAt(p.x, p.z)) void plazaFoodLeave();
}

/* ───────── 烹煮區 ───────── */

function applyCook(st: PlazaCookState, fresh = false) {
  if (cookSt && st.seq < cookSt.seq && !fresh) return;
  cookSt = st;
  cookArea?.setState(st, myConn());
  if (mySeat != null && !st.seats.some(x => x.seat === mySeat && x.connId === myConn())) {
    // 伺服器放掉了（斷線重連、坐下等）
    mySeat = null;
    if (deps?.cookOpen?.()) { deps.closeCook?.(); deps.toast('已離開煎台', '#cfe3f5'); }
  }
}

function plateNear(x: number, z: number): { combo: number; nick: string } | null {
  if (!cookSt) return null;
  let best: { combo: number; nick: string } | null = null, bd = 1.0;
  for (const d of cookSt.displays) {
    const p = cookPlatePos(d.seat, d.slot);
    const seatP = cookSeatPos(d.seat);
    // 站在煎台前（位子附近）就能看
    const dd = Math.min(Math.hypot(x - p.x, z - p.z), Math.hypot(x - seatP.x, z - seatP.z) + 0.3);
    if (dd < bd) { bd = dd; best = { combo: d.combo, nick: d.nick }; }
  }
  return best;
}

function cookPrompt(): PlazaNearPrompt | null {
  if (partyMode || raceMode) return null;
  if (mySeat != null) return { kind: 'shop', info: `煎台 ${mySeat + 1} 號`, btn: '打開煎台', icon: 'ic-bowl' };
  if (nearCook != null) {
    const who = cookSt?.seats.find(x => x.seat === nearCook && x.connId !== myConn());
    if (who) return { kind: 'shop', info: `煎台 ${nearCook + 1} 號・${who.nick || '有人'}正在煎`, btn: '蚵仔煎圖鑑', icon: 'ic-book' };
    return { kind: 'shop', info: `煎台 ${nearCook + 1} 號・空位，自由煎不限時`, btn: '開始煎', icon: 'ic-bowl' };
  }
  if (nearPlate) return { kind: 'shop', info: `${nearPlate.nick || '玩家'}的「${comboName(nearPlate.combo)}」`, btn: '看看', icon: 'ic-eye' };
  return null;
}

async function cookEnter() {
  if (!deps || cookBusy) return;
  if (mySeat != null) { deps.openCook?.(mySeat); return; }
  if (nearCook == null) { if (nearPlate) deps.openCookDex?.(nearPlate.combo, nearPlate.nick); return; }
  const seat = nearCook;
  if (cookSt?.seats.some(x => x.seat === seat && x.connId !== myConn())) { deps.openCookDex?.(); return; }
  if (!client?.connected) { deps.toast('連線中，等一下再試', '#ffb08a'); return; }
  cookBusy = true;
  try {
    const r = await client.cookClaim(seat);
    if (!r.ok && /does not exist|MethodDoesNotExist|Unknown hub method|not be found|does not contain/i.test(r.err || '')) {
      cookOk = false; deps.toast('伺服器還沒開放烹煮區，晚點再來', '#ffb08a'); return;
    }
    if (r.state) applyCook(r.state);
    if (!r.ok) {
      const msg: Record<string, string> = { taken: '這個位子有人了，換一個', far: '站進位子的圓圈裡再按', seated: '先站起來', carrying: '抱著人不能煎', food_queue: '排隊中不能煎', slow: '慢一點' };
      deps.toast(msg[r.err ?? ''] ?? '佔位失敗，再試一次', '#ffb08a');
      return;
    }
    mySeat = seat;
    deps.openCook?.(seat);
  } finally { cookBusy = false; }
}

/** 煎台面板關了＝放掉位子 */
export function plazaCookLeave() {
  if (mySeat == null) return;
  const s = mySeat; mySeat = null;
  cookArea?.clearPan(s);
  void client?.cookLeave();
}

/** 煎的進度：步驟顆粒度、至少間隔 300ms（最後一筆一定送） */
export function plazaCookProgress(stage: number, combo: number) {
  if (mySeat == null || !client || !cookOk) return;
  cookPend = [stage, combo];
  const flush = () => {
    cookTimer = 0;
    if (!cookPend || !client) return;
    const [a, b] = cookPend; cookPend = null; cookSendAt = performance.now();
    void client.cookProgress(a, b);
  };
  const wait = 300 - (performance.now() - cookSendAt);
  if (wait <= 0) flush(); else if (!cookTimer) cookTimer = window.setTimeout(flush, wait);
}

export function plazaCookMyPan(combo: number) {
  if (mySeat != null) cookArea?.setMyPan(mySeat, combo);
}

export async function plazaCookDisplay(combo: number): Promise<boolean> {
  if (!client?.connected) return false;
  const r = await client.cookDisplay(combo);
  if (r.state) applyCook(r.state);
  return r.ok;
}

function cookTick() {
  if (!cookArea) return;
  cookArea.setActive(mySeat ?? nearCook);
  cookArea.tick(performance.now() / 1000);
  // 面板不知怎麼被關掉（例如一鍵關全部）：放掉位子
  if (mySeat != null && !(deps?.cookOpen?.() ?? true)) plazaCookLeave();
}
