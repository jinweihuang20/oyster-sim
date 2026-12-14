import * as THREE from 'three';
import { rboxEnv, rcyl } from '../core/geo';
import { remoteWalkOn } from './walkSync';
import { applyOutfitToRig, normalizeOutfitIds, outfitKey, headTopLift, setOutfitDetailVisible, setRigPlayerTag } from '../shop/equipVisual';
import { makePet, petRidesHead, petWorldScale, tickPetAnim } from '../shop/pets';
import { seatedGroundPetSpot, REMOTE_SEATED_BOWL, REMOTE_SEATED_BASIN } from '../shop/petSeat';
import { playApoPunch, apoHitSeconds } from '../shop/apoFx';
import { apoScold } from '../shop/apoTalk';
import {
  AMA_LOOKS, AMA_SCALE, AMA_SIT_LIFT, AMA_CARRY_TILT, AMA_CARRY_Y, AMA_CARRY_FWD, AMA_CARRY_ROLL, AMA_CARRY_LIE_BACK, AMA_CARRY_LIE_Y,
  amaCarrySide, pickAmaLook, amaShirtHex,
  dressPlazaAma, dressPlazaAber, applyAmaAppearance,
} from './amaLook';
import {
  makePlayerAvatar, posePlazaHangArms, posePlazaWalkSwingArms, posePlazaWalkCycle, plazaGaitRate, posePlazaJump,
  posePlazaSit, posePlazaStand, posePlazaSmokeSit, posePlazaCarried, posePlazaCarryHold, easeSmokePuff,
  clearPlazaSmokeCig, getPlazaSmokeCig, ensurePlazaSmokeCig,
  plazaJumpHeight, PLAZA_JUMP_DUR, posePlazaStallKeeper, applyPlazaBodyPose, resetPlazaPoseBase, type PlayerRig,
  PLAZA_SIT_ROOT_Y,
} from '../dm/character';
import { makeMeshHelpers } from '../dm/mesh';
import { makePlazaShedRow } from './shedRow';
import {
  PILE_COUNT, SLOTS_PER_PILE, NPC_SLOTS_PER_PILE, CENTER_PILE_ID, CENTER_SEAT_COUNT, playerSlotsOf,
  WALK_BOUND, PLAZA_LAMP_XZ, pileCenter, seatPose, seatKey,
  pileHasNpc, pileIsGrill, pileIsRemoved, isSmokePile, isLeisurePile, isRestPile, isMgPile,
  MG_PILE_ID, MG_DECK_Y, SMOKE_PILE_ID, SMOKE_SEAT_COUNT, SMOKE_ABER_SLOT, smokeNpcSeatPose, isPlazaAber, plazaGroundY,
  CAFE_SMOKE_PILE_ID, CAFE_SMOKE_SEAT_COUNT, SEAFOOD_PILE_ID, SEAFOOD_SEAT_COUNT, HQ_SEAT_SLOT,
  type PlazaSeatRef,
} from './layout';
import { makeYardLikePile, makePlazaGrill, makePlazaFloorMaps, makePlazaBigShed, CHAIR_SEAT_Y, PLAZA_ROOF_Y } from './props';
import { makeInstancedPlazaChairs, makeInstancedPads, type ChairPose } from './instancedProps';
import { bakeStaticLighting } from './bakeLighting';
import { mergeStaticMeshes, foldMergeStatic, buildFarSilhouette, countMeshes } from './mergeStatic';
import { makePlazaAmbiance, PLAZA_STALL_SITES } from './ambiance';
import { FarProxyPool, farLodStep, farProxyKind, farProxyHeight, type FarProxyKind } from './farProxy';
import { fogCullHidden, rangeHidden, distToRectXZ, PLAZA_DETAIL_HIDE, PLAZA_DETAIL_SHOW, PLAZA_FARLOD_AT, PLAZA_FARLOD_SHOW, type RectXZ } from './fogCull';
import { makePlazaSmokeArea } from './smokeArea';
import { makePlazaTidalFlat } from './tidalFlat';
import { buildMgMounts, aimMgMount, MgFxSystem, type MgHitTarget } from './mgGun';
import { makePlazaCafe } from './cafe';
import { makePlazaSeafood } from './seafood';
import { makePlazaHq } from './hq';
import { createGrillView, type PlazaGrillView } from './grillView';
import { PileShellBatch } from './pileBatch';
import { mergeFacades, cullFacadeParts } from './facadeAtlas';
import { CharcoalFireBatch } from './fireBatch';
import { makeCigSmoke, makeExhalePuff, spawnAshSpeck, type CharcoalFireFx } from './fireFx';
import { makeWorldLabel, type WorldLabel } from '../world/worldLabel';
import { makeFishBadge, setFishBadge } from './boats/fishBadge';
import { poseRider, swimPetSpot, type RiderPose } from './boats/boatPose';
import type { PlazaAimTarget, PlazaPlayer, PlazaSnapshot, PlazaSeatWish, PlazaMove } from './types';
import { pileDiffOf, DEFAULT_PILE_DIFFS, PILE_DIFF_NAMES, PILE_DIFF_MIXED } from './pileDiff';
import { plazaDisplayName } from './types';
import { GOLD_SMOKE_TINT, parseCosmetics } from './cosmetics';
import { createPlazaFlagView } from './flagView';
import type { PlazaFlagState } from './flags';
import {
  type PlazaZoneId, ZONE_LOAD_R, ZONE_UNLOAD_R, ZONE_PIN_R, ZONE_DISPOSE,
  CULL_NEAR, CULL_MID, CULL_ECO_SCALE, REMOTE_CROWD_SOFT, REMOTE_CROWD_MID,
  zoneAt, zonesWanted, zoneShouldUnload, distToZone, cullTier,
  corePilesInQuadrant, southGrillPiles, quadrantCenter,
} from './zones';
type Remote = {
  /** Map key＝pid（同一人只留一具模型，重連換 connId 不複製） */
  key: string;
  /** 目前 Hub connectionId（丟殼／偷肉瞄準用） */
  connId: string;
  pid: string;
  rig: PlayerRig;
  tag: WorldLabel;
  bubble: WorldLabel;
  bubUntil: number;
  pileId: number;
  slot: number;
  phase: string;
  count: number;
  nick: string;
  /** 社群 #號碼 */
  numTag: string;
  seated: boolean;
  moving: boolean;
  umb: boolean;
  umbMesh: THREE.Group;
  /** 坐下時面前的臉盆＋肉碗 */
  props: THREE.Group;
  bowlNode: THREE.Object3D;
  meatRoot: THREE.Group;
  meatMeshes: THREE.Mesh[];
  /** 手持蚵仔刀／蚵仔（掛 torso） */
  knife: THREE.Group;
  oyster: THREE.Group;
  tx: number; tz: number; tyaw: number;
  x: number; z: number; yaw: number;
  bob: number;
  cigSmoke?: CharcoalFireFx;
  /** 遠端丟殼甩臂剩餘秒數 */
  throwT: number;
  /** 目標／目前轉頭 */
  tLookYaw: number; lookYaw: number;
  tPitch: number; pitch: number;
  /** 工作姿勢附加的頭傾（再疊 look pitch） */
  headWorkX: number;
  /** 抽一口把菸舉到嘴邊的程度 0..1；越接近 1 越不套鏡頭俯仰／轉頭，嘴才對得到菸 */
  smokeK?: number;
  /** 剛進場、座標尚不可信：先藏模型，避免從原點高速滑行 */
  awaitingPose: boolean;
  isNpc?: boolean;
  carriedBy?: string;
  cosmetics?: string;
  /** 阿婆怒氣（工寮式） */
  grudge?: number;
  /** 被殼砸中抱頭剩餘秒數 */
  clutchT?: number;
  /** 頭上貼布／血包 */
  hurtBump?: THREE.Object3D;
  hurtBumpT?: number;
  /** 遠端「抽一口」：舉臂／吸氣／吐煙 */
  puff?: {
    held: boolean;
    animT: number;
    awayT: number;
    holdMs: number;
    /** performance.now：逾時自動放下 */
    autoEndAt: number;
    /** 放開後排程吐煙（0＝無） */
    releaseAt: number;
    exhaled: boolean;
  };
};

const SHIRTS = [0xc45c26, 0x3a6ea5, 0x2f7d4a, 0x8a3a6a, 0x6a5a2a, 0x4a4a7a];
const HAIRS = [0x222222, 0x555555, 0x888888, 0x3a2a1a, 0xdddddd];
/** 廣場阿婆外觀（花布衫、袖套、白髮包髻、駝背）見 amaLook */

/**
 * 玩家 1:1；阿婆見 AMA_SCALE。
 * 坐時髖略高於椅面：大腿 mesh 在髖下方，對齊 HIP 會整個人沉進椅子。
 */
const AVATAR_SCALE = 1;
/** 髖高於坐墊，讓大腿／屁股貼在椅面上（數值見 character.PLAZA_SIT_*） */
const SIT_HIP_LIFT = 0.14;
const SIT_ROOT_Y = PLAZA_SIT_ROOT_Y;

const _hangDir = new THREE.Vector3();
const _hangX = new THREE.Vector3();
const _hangZ = new THREE.Vector3();
/** tick 熱路徑暫存：彈烟灰／吐煙嘴位／貓拳目標（避免每幀 new Vector3） */
const _ashLocal = new THREE.Vector3(0.02, 0.02, -0.2);
const _mouthLocal = new THREE.Vector3();
const _punchTo = new THREE.Vector3();
const _hangMat = new THREE.Matrix4();

export type PlazaWorldView = {
  root: THREE.Group;
  pileGroups: THREE.Group[];
  syncRoster: (snap: PlazaSnapshot, selfPid: string) => void;
  upsert: (p: PlazaPlayer, selfPid: string) => void;
  remove: (p: PlazaPlayer) => void;
  pruneSelf: (selfPid: string) => void;
  applyPose: (p: PlazaPlayer, selfPid: string) => void;
  /** 批次走動（Poses）：只更新位置／動作／碗數／雨傘／轉頭；找不到這個人回 false */
  applyMove: (pid: string, m: PlazaMove) => boolean;
  setPhase: (p: PlazaPlayer) => void;
  highlight: (pileId: number | null, slot: number | null) => void;
  highlightNear: (seat: PlazaSeatRef | null) => void;
  hitPile: (raycaster: THREE.Raycaster) => number | null;
  /** 共烤網上蚵仔 */
  grill: PlazaGrillView;
  syncFlags: (list: PlazaFlagState[]) => void;
  /** 坐下遠端玩家的瞄準點（丟殼／偷肉） */
  aimTargets: (leisureNpc?: boolean, standPlayers?: boolean) => PlazaAimTarget[];
  /** 點阿婆名牌（工寮 tip） */
  hitNpcTag: (cx: number, cy: number, cam: THREE.Camera) => { nick: string; grudge: number } | null;
  /** 某遠端（玩家／阿婆）目前頭部世界座標；飛殼追著移動中的人 */
  remoteHead: (connId: string) => { x: number; y: number; z: number } | null;
  /** 某遠端是否為阿婆；找不到回 null */
  remoteIsNpc: (connId: string) => boolean | null;
  /** 走動碰撞用：遠端 `[x, z, radius, isLie]`；isLie=1 時跳躍夠高可越过 */
  walkBodies: () => [number, number, number, number][];
  /** 遠端／廣場阿婆的頭，供鏡頭靠近時暫時藏起 */
  headObjects: () => THREE.Object3D[];
  moonLaunch: (connId: string, delayMs?: number, fromX?: number, fromZ?: number) => void;
  /** 頭頂氣泡：最後一句聊天，約 5 秒 */
  showChat: (opts: { connId?: string; pid?: string; nick?: string; text: string; self?: boolean; hold?: number }) => void;
  /** 遠端阿珀頭頂垃圾話 */
  showPetChat: (opts: { connId?: string; pid?: string; text: string }) => void;
  /** 遠端阿珀對阿婆出貓拳（手臂從肩上連出去） */
  playPetPunch: (opts: { connId?: string; pid?: string; targetConnId: string; stole?: boolean; scold?: number }) => void;
  setSelfPose: (x: number, z: number, yaw: number, seated: boolean, smoke?: boolean, connId?: string) => void;
  setSelfBody: (pz: string, pk: number, jy: number) => void;
  setSelfCushion: (on: boolean, pileId: number, slot: number) => void;
  playThrowFx: (connId: string) => void;
  /** 阿婆被殼砸中：抱頭／貼布（對齊工寮 npcHurt） */
  playNpcHurt: (connId: string, opts?: { gore?: boolean }) => void;
  /** 遠端抽一口：start 舉臂吸氣；end 放下並依 holdMs 吐煙 */
  applyRemotePuff: (opts: { connId?: string; pid?: string; start: boolean; holdMs: number }) => void;
  tick: (dt: number, camera: THREE.Camera) => void;
  /** 鏡頭更新後呼叫：木牆／厝頂淡化（需當幀 camera／focus） */
  tickTpOcclude: (dt: number, camera: THREE.Camera, focus?: THREE.Vector3, snap?: boolean) => void;
  setSeatWishes: (list: PlazaSeatWish[], selfConnId?: string) => void;
  /** 北碼頭工寮門口：鎖定／玩家站在圈內 */
  setShedDoorState: (loc: string, st: { locked: boolean; active: boolean }) => void;
  setFoodStallActive: (on: boolean) => void;
  setFoodQueueRing: (at: { x: number; z: number; yaw: number } | null, active: boolean) => void;
  /** 機關槍座架 */
  mgMounts: THREE.Group[];
  aimMg: (slot: number, yaw: number, pitch: number) => void;
  mgFx: MgFxSystem;
  mgHitTargets: () => MgHitTarget[];
  /** 海面：遠端玩家在船上／水裡時，由船的模組每幀給位置與姿勢（null＝回到一般走動） */
  setRemoteMount: (connId: string, m: RemoteMount | null) => void;
  /** 岸上／碼頭釣魚：遠端走路姿勢擺完後再套釣魚動作（null＝收竿、手和身體還原） */
  setRemoteFish: (connId: string, post: ((rig: PlayerRig, dt: number, hidden: boolean) => void) | null) => void;
  /** 頭上狀態牌：0 不顯示、1 釣魚中、2 拉魚中！、3 釣到了！ */
  setRemoteBadge: (connId: string, kind: 0 | 1 | 2 | 3) => void;
  /** 測試：狀態牌位置／名牌位置 */
  fishBadgeDbg: () => { connId: string; kind: number; on: boolean; y: number; tagY: number; tagTop: number; w: number }[];
  /** 目前遠端名單（connId、暱稱）；船上丟殼找目標用 */
  remoteList: () => { connId: string; nick: string; isNpc: boolean; x: number; z: number }[];
  /** 自己在船上／水裡：關掉遠距隱形（遠處用一個 InstancedMesh 小人代替），回岸上恢復 */
  setSeaView: (on: boolean) => void;
  /** 精彩回放：其他玩家（含名牌、聊天泡泡、狀態牌、遠處小人、船上／岸上釣線）先不畫；false＝下一幀照常 */
  setReplayHide?: (on: boolean) => void;
  seaViewStats: () => { on: boolean; impostors: number; fullFar: number };
  dispose: () => void;
};
/** 船上座位／游泳的世界位置（y＝腳底外框高度基準：座位點或水面） */
export type RemoteMount = {
  x: number; y: number; z: number; yaw: number; pose: RiderPose; steer?: number; sway?: number; rx?: number; rz?: number; /** 游泳：0 踩水～1 自由式 */ swim?: number;
  /** 站在甲板上（船上釣魚）：不套坐姿，y＝腳底 */
  stand?: boolean;
  /** 擺完姿勢、位置之後再呼叫（船上釣魚：手、釣竿、釣線）；hidden＝這幀沒畫 */
  post?: (rig: PlayerRig, dt: number, hidden: boolean) => void;
};

export type PlazaWorldOpts = {
  shellGeo: THREE.BufferGeometry;
  shellMat: THREE.Material;
  lowDetail?: boolean;
  /** 省電：執行中動態降燈／炭火／遠距角色 */
  eco?: () => boolean;
  /** 第三人稱：厝頂／牆淡化僅在 TP 需要 */
  getTpv?: () => boolean;
  /** 自己裝備了寵物（坐姿時寵物在頭頂、聊天泡泡要讓位） */
  hasOwnPet?: () => boolean;
  /** 自己頭上帽子高出髮蓋頂的量（公尺）；有寵物+坐姿時聊天泡泡要再多抬這麼多 */
  selfHatLift?: () => number;
  /** 遠端進場時預編譯著色器，避免準心第一次掃到才卡 */
  getRenderer?: () => THREE.WebGLRenderer | null | undefined;
  /** 正確預熱（含 hidden 臉盆）；優先於 getRenderer.compile */
  warmGpu?: (root: THREE.Object3D) => void;
  /** 1v1 競速：只留 pile0 對座擂台，藏大廣場 */
  raceArena?: boolean;
  /** 多人休閒房：只留中央 pile5 八座 */
  partyArena?: boolean;
};

export function createPlazaWorldView(
  scene: THREE.Scene,
  bubblesHost: HTMLElement,
  opts: PlazaWorldOpts,
): PlazaWorldView {
  const LO = !!opts.lowDetail;
  const raceArena = !!opts.raceArena;
  const partyArena = !!opts.partyArena;
  /** 單挑藏阿婆；休閒房可有房主阿婆（遠端 NPC 照常畫） */
  const leisureHideNpc = raceArena;
  /** 休閒／單挑都藏廣場裝飾（攤販、難易度牌、吸菸阿伯） */
  const hidePlazaDecor = partyArena || raceArena;
  const MOBILE = matchMedia('(pointer: coarse)').matches;
  // 須在吸菸阿伯 ensureTag 之前宣告（阿伯建於函式中段，const 有 TDZ）
  const PLAZA_TAG_A = 0.58;
  const PLAZA_BUB_A = 0.52;
  const root = new THREE.Group(); root.name = 'plazaWorld'; scene.add(root);
  const { M, add } = makeMeshHelpers(scene, LO);
  const remotes = new Map<string, Remote>();
  const mounts = new Map<string, RemoteMount>();
  /** 岸上釣魚的遠端（手、竿、線交給船的模組） */
  const fishPosts = new Map<string, (rig: PlayerRig, dt: number, hidden: boolean) => void>();
  /** 頭上狀態牌（釣魚中…）：connId → 種類 */
  const fishBadges = new Map<string, 1 | 2 | 3>();
  /** 岸上收竿：釣魚動作藏起來的手、拿著的東西、身體角度還原 */
  /** 不釣了／下船：身上留著的釣竿拿掉（還在釣的話下一幀 post 會再掛回去，一個人只會有一支） */
  function dropRods(rig: PlayerRig) {
    const ch = rig.torso.children;
    for (let i = ch.length - 1; i >= 0; i--) if (ch[i].name === 'fishRod') rig.torso.remove(ch[i]);
  }
  function unfishRig(r: Remote) {
    const rj = r as any, rig = r.rig;
    const v = rj._fishVis as [boolean, boolean, boolean] | undefined;
    rig.weaponMount.visible = v ? v[0] : true; rig.handL.visible = v ? v[1] : true; rig.handR.visible = v ? v[2] : true;
    rj._fishVis = undefined;
    dropRods(rig);
    rig.torso.rotation.set(0, 0, 0); rig.head.rotation.set(0, 0, 0);
    rig.outer.rotation.set(0, r.yaw, 0);
    try { if (!r.seated) { posePlazaStand(rig); hangArms(r, false); } applyActionPose(r); } catch { /* */ }
  }
  // 遠端玩家 LOD：岸上、海上都一樣。REMOTE_FULL_R 內畫完整角色，更遠改畫 1 個 draw call 的共用小人（不隱形）
  let seaView = false;
  /** 精彩回放中：其他玩家先不畫（阿婆照常） */
  let replayHide = false;
  /**
   * 廣場距離裁剪（量鏡頭到廣場最近邊緣的水平距離，霧本身不動）：
   * A ≥ 50 m（< 45 m 恢復）藏小東西：椅子、坐墊、蚵山、煎台、機槍台、名牌類小精靈；
   * B ≥ 90 m（< 85 m 恢復）建築也換成一個合併的遠景剪影（1 個 draw call）；
   * C ≥ fog.far（< fog.far − 4 恢復）整座不畫（保險，正常走不到）。
   * 遠端角色／小人池／燈不在這裡關（燈開關會讓著色器重編）。
   */
  const plazaEdge: RectXZ = { minX: -1, maxX: 1, minZ: -1, maxZ: 1 };
  let plazaEdgeN = -1, plazaEdgeT = 0;
  let distStageA = false, distStageB = false, distStageC = false;
  let plazaFarLod: THREE.Group | null = null;
  const DETAIL_NAMES = new Set(['plazaPileShells', 'plazaGrillFire', 'plazaChairs', 'seatPadsIM', 'seatCushion', 'mgPlatform', 'mgMount', 'mgFx', 'plazaGrillOysters', 'plazaFlags', 'seatWishMarks']);
  const BUILDING_NAMES = new Set(['plazaBigShed', 'plazaAmbiance', 'plazaSmokeArea', 'plazaTidalFlat', 'plazaCafe', 'plazaSeafood', 'plazaHq', 'plazaEastFacade', 'plazaShedRow']);
  function distExempt(ch: THREE.Object3D) {
    if (ch.userData?.keepInFog || ch === plazaFarLod) return true;
    if ((ch as THREE.Light).isLight) return true;
    const n = ch.name || '';
    return n === 'plazaFarImpostors' || n === 'plazaFarAmaProxies';
  }
  function isPlazaDetail(ch: THREE.Object3D) {
    const n = ch.name || '';
    if (DETAIL_NAMES.has(n) || n.startsWith('grill-') || n.startsWith('pileDiff:')) return true;
    if ((ch as THREE.Sprite).isSprite) return true;
    return pileGroups.includes(ch as THREE.Group);
  }
  /** 廣場最近邊緣：建築／地面的外框（進場建齊後算一次，子物件數變了再算） */
  function refreshPlazaEdge() {
    if (plazaEdgeN === root.children.length) return;
    // 菸、特效常常進出 root：最多每 2 秒重算一次
    const tNow = performance.now();
    if (plazaEdgeN >= 0 && tNow - plazaEdgeT < 2000) return;
    plazaEdgeT = tNow;
    plazaEdgeN = root.children.length;
    const wasNested = nestedHid;
    setNestedHid(false);
    nestedDetail = collectNestedDetail();
    setNestedHid(wasNested);
    const b = new THREE.Box3(), cb = new THREE.Box3();
    for (const ch of root.children) {
      if (distExempt(ch) || (!BUILDING_NAMES.has(ch.name || '') && ch.name !== 'plazaFloor')) continue;
      cb.setFromObject(ch);
      if (!cb.isEmpty()) b.union(cb);
    }
    if (b.isEmpty()) return;
    plazaEdge.minX = b.min.x; plazaEdge.maxX = b.max.x; plazaEdge.minZ = b.min.z; plazaEdge.maxZ = b.max.z;
  }
  /** 建築群裡面的小東西（炭火、門口圓圈、菸、攤位 InstancedMesh）：別處會改它們的 visible，所以用 layers 關 */
  const NESTED_DETAIL = new Set(['charcoalFire', 'shedRing', 'cigSmoke', 'shedLock']);
  let nestedDetail: THREE.Object3D[] = [];
  let nestedHid = false;
  function collectNestedDetail() {
    const out: THREE.Object3D[] = [];
    for (const ch of root.children) {
      if (!BUILDING_NAMES.has(ch.name || '')) continue;
      ch.traverse(o => {
        if (!(o as THREE.Mesh).isMesh) return;
        let hit = (o as THREE.InstancedMesh).isInstancedMesh && ch.name === 'plazaAmbiance';
        for (let p: THREE.Object3D | null = o; !hit && p && p !== ch; p = p.parent) if (NESTED_DETAIL.has(p.name || '')) hit = true;
        if (hit) out.push(o);
      });
    }
    return out;
  }
  function setNestedHid(hid: boolean) {
    if (hid === nestedHid) return;
    nestedHid = hid;
    for (const o of nestedDetail) {
      if (hid) { o.userData._lm = o.layers.mask; o.layers.disableAll(); }
      else if (o.userData._lm !== undefined) { o.layers.mask = o.userData._lm; delete o.userData._lm; }
    }
  }
  function setDistHid(ch: THREE.Object3D, hid: boolean) {
    const u = ch.userData;
    if (hid) {
      if (u._distHid) return;
      u._distHid = true; u._fogWas = ch.visible; ch.visible = false;
    } else if (u._distHid) {
      ch.visible = !!u._fogWas;
      delete u._distHid; delete u._fogWas;
    }
  }
  function tickPlazaDistCull(cx: number, cz: number, fogFar: number) {
    refreshPlazaEdge();
    const d = distToRectXZ(cx, cz, plazaEdge);
    distStageA = rangeHidden(d, PLAZA_DETAIL_HIDE, PLAZA_DETAIL_SHOW, distStageA);
    distStageB = !!plazaFarLod && rangeHidden(d, PLAZA_FARLOD_AT, PLAZA_FARLOD_SHOW, distStageB);
    distStageC = fogCullHidden(d, fogFar, distStageC);
    for (const ch of root.children) {
      if (distExempt(ch)) continue;
      const hid = distStageC
        || ((distStageA || distStageB) && isPlazaDetail(ch))
        || (distStageB && BUILDING_NAMES.has(ch.name || ''));
      setDistHid(ch, hid);
    }
    setNestedHid(distStageA || distStageB || distStageC);
    if (plazaFarLod) plazaFarLod.visible = distStageB && !distStageC;
  }
  // 小人池：一般玩家／阿伯一池、阿婆一池，各 1 個 draw call（沒人在遠處就不畫）
  const impPlayer = new FarProxyPool('player', root), impAma = new FarProxyPool('ama', root);
  let impFullFar = 0;
  const _impC = new THREE.Color();
  /** 遠處小人的衣服顏色：依 connId 固定（分得出誰是誰） */
  function impHue(id: string) { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0; return (h % 360) / 360; }
  /** 遠端的小人顏色＋外型（建一次就快取）：阿婆用花衫底色、阿伯灰藍、玩家依 id 色相 */
  function remoteProxyStyle(r: Remote): { kind: FarProxyKind; color: THREE.Color } {
    const rj = r as any;
    let st = rj._impSt as { kind: FarProxyKind; color: THREE.Color } | undefined;
    if (st) return st;
    const aber = isAberRemote(r);
    const kind = farProxyKind(!!r.isNpc, aber);
    const color = new THREE.Color();
    if (kind === 'ama') color.setHex(amaShirtHex(pickAmaLook(r.pid || r.key)));
    else if (aber) color.setHex(0x4a6a8a);
    else color.setHSL(impHue(r.connId || r.key || ''), 0.45, 0.42);
    st = rj._impSt = { kind, color };
    return st;
  }
  function impBegin() { impPlayer.begin(); impAma.begin(); }
  function impFlush() { impPlayer.flush(); impAma.flush(); }
  /** 下船／爬上岸：把坐姿／游泳姿勢留下的關節與藏起來的手都還原，回到一般走路流程 */
  function unmountRig(r: Remote) {
    const rj = r as any, rig = r.rig;
    const v = rj._mountVis as [boolean, boolean, boolean] | undefined;
    rig.weaponMount.visible = v ? v[0] : true; rig.handL.visible = v ? v[1] : true; rig.handR.visible = v ? v[2] : true;
    rj._mountVis = undefined;
    dropRods(rig);
    rig.root.position.set(0, 0, 0);
    for (const j of [rig.legL, rig.legR, rig.shinL, rig.shinR]) j.rotation.set(0, 0, 0);
    rig.torso.rotation.set(0, 0, 0);
    if (rig.torso.userData.boatBaseY != null) rig.torso.position.y = rig.torso.userData.boatBaseY;
    rig.head.rotation.set(0, 0, 0);
    rig.outer.rotation.set(0, r.yaw, 0);
    // 走路速度視窗是船上的位置：清掉，免得一下船被當成在跑
    rj._wh = undefined; rj._walkOn = false; rj.jt = 0; rj.pk = 0;
    r.tx = r.x; r.tz = r.z; r.tyaw = r.yaw;
    if (r.puff) clearRemotePuff(r);
    clearPlazaSmokeCig(rig);
    try { if (!r.seated) { posePlazaStand(rig); hangArms(r, false); } applyActionPose(r); } catch { /* */ }
  }
  /** 遠端坐在船上（不是游泳）：可以抽菸 */
  const boatRider = (r: Remote) => { const m = mounts.size ? mounts.get(r.connId) : undefined; return !!m && m.pose !== 'swim'; };
  const seatMeshes = new Map<string, THREE.Mesh>();
  const pileGroups: THREE.Group[] = [];
  // 蚵山殼堆：全部共用一個 InstancedMesh（原本每座一個），每座仍各自做視錐判斷
  const pileBatch = new PileShellBatch(root);
  /** 東街三棟合批後的立面（分棟 drawRange 裁剪） */
  let eastFacadeGroup: THREE.Group | null = null;
  // 烤蚵台炭火：幾台的炭床／炭塊／炭光／煙各合成一包（每台仍各自燒紅程度與視錐判斷）
  const fireBatch = new CharcoalFireBatch(root);
  const chairsRoot = new THREE.Group();
  chairsRoot.name = 'plazaChairs';
  root.add(chairsRoot);
  const chairPoses: ChairPose[] = [];
  let nearKey: string | null = null;
  let padTaken = new Set<string>();
  const cushions = new Map<string, THREE.Group>();
  function makeSeatCushion() {
    const g = new THREE.Group();
    g.name = 'seatCushion';
    const fabric = new THREE.MeshLambertMaterial({ color: 0x8a1820 });
    const gold = new THREE.MeshLambertMaterial({ color: 0xd4af37, emissive: 0x3a2808, emissiveIntensity: 0.18 });
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.034, 0.38), fabric);
    g.add(pad);
    const tw = 0.016, th = 0.01;
    const rim: [number, number, number, number, number, number][] = [
      [0.40, th, tw, 0, 0.018, 0.182],
      [0.40, th, tw, 0, 0.018, -0.182],
      [tw, th, 0.348, 0.192, 0.018, 0],
      [tw, th, 0.348, -0.192, 0.018, 0],
    ];
    for (const [w, h, d, x, y, z] of rim) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), gold);
      m.position.set(x, y, z);
      g.add(m);
    }
    const dia = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.008, 0.09), gold);
    dia.rotation.y = Math.PI / 4;
    dia.position.y = 0.02;
    g.add(dia);
    return g;
  }
  function disposeCushion(g: THREE.Group) {
    root.remove(g);
    g.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) mat.forEach(x => x.dispose());
      else mat?.dispose();
    });
  }
  function syncCushion(key: string, on: boolean, pileId: number, slot: number) {
    const existing = cushions.get(key);
    if (!on || pileId < 0 || slot < 0) {
      if (existing) { disposeCushion(existing); cushions.delete(key); }
      return;
    }
    const pose = seatPose(pileId, slot);
    const g = existing ?? makeSeatCushion();
    if (!existing) { root.add(g); cushions.set(key, g); }
    g.position.set(pose.pos.x, CHAIR_SEAT_Y + 0.04, pose.pos.z);
    g.rotation.set(0, pose.yaw, 0);
  }

  // 水泥廣場貼皮（分格對齊蚵堆）
  const floorMaps = makePlazaFloorMaps(LO ? 256 : 512);
  const floorMat: THREE.Material = new THREE.MeshLambertMaterial({ map: floorMaps.map, color: 0xffffff });
  const raceCenter = pileCenter(0);
  const partyCenter = pileCenter(CENTER_PILE_ID);
  const arenaOnly = raceArena || partyArena;
  const arenaCenter = raceArena ? raceCenter : partyCenter;
  // 休閒房：地板／牆一起放大，活動空間比單挑擂台寬很多
  const partyHalf = 6.8;
  const floorSpan = raceArena ? 7.2 : partyArena ? partyHalf * 2 + 0.6 : WALK_BOUND * 2.4;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(floorSpan, floorSpan, LO ? 12 : (arenaOnly ? 24 : 48), LO ? 12 : (arenaOnly ? 24 : 48)),
    floorMat,
  );
  floor.name = 'plazaFloor';
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(arenaOnly ? arenaCenter.x : 0, 0.002, arenaOnly ? arenaCenter.z : 0);
  floor.receiveShadow = !LO;
  root.add(floor);

  const fireFx: CharcoalFireFx[] = [];
  const builtPiles = new Set<number>();
  const builtQuadrants = new Set<0 | 1 | 2 | 3>();

  // 椅子姿態：全部從 layout 預先登錄（mesh 可晚到；不擋進場）
  if (raceArena) {
    // 對座 0／2；不放相鄰椅，強化一對一
    for (const s of [0, 2]) {
      const pose = seatPose(0, s);
      chairPoses.push({ x: pose.pos.x, z: pose.pos.z, yaw: pose.yaw, key: seatKey(0, s) });
    }
  } else if (partyArena) {
    for (let s = 0; s < CENTER_SEAT_COUNT; s++) {
      const pose = seatPose(CENTER_PILE_ID, s);
      chairPoses.push({ x: pose.pos.x, z: pose.pos.z, yaw: pose.yaw, key: seatKey(CENTER_PILE_ID, s) });
    }
  } else {
    for (let i = 0; i < PILE_COUNT; i++) {
      if (pileIsRemoved(i)) continue;
      const seatN = playerSlotsOf(i) + (pileHasNpc(i) ? NPC_SLOTS_PER_PILE : 0);
      for (let s = 0; s < seatN; s++) {
        const pose = seatPose(i, s);
        chairPoses.push({ x: pose.pos.x, z: pose.pos.z, yaw: pose.yaw, key: seatKey(i, s) });
      }
    }
    for (let s = 0; s < SMOKE_SEAT_COUNT; s++) {
      const pose = seatPose(SMOKE_PILE_ID, s);
      chairPoses.push({ x: pose.pos.x, z: pose.pos.z, yaw: pose.yaw, key: seatKey(SMOKE_PILE_ID, s) });
    }
    {
      const pose = smokeNpcSeatPose();
      chairPoses.push({ x: pose.pos.x, z: pose.pos.z, yaw: pose.yaw, key: seatKey(SMOKE_PILE_ID, SMOKE_ABER_SLOT) });
    }
  }

  // 廣場大棚（鏽鐵皮＋外圈木柱；厝頂／高樑可第三人稱半透明）— 進場必建（競速擂台隱藏）
  const bigShed = makePlazaBigShed(M, add, LO);
  root.add(bigShed.group);
  if (raceArena || partyArena) {
    bigShed.group.visible = false;
  }
  const tpOccludeMats = bigShed.tpOccludeMats;
  let tpOccludeK = 0;
  let tpOccludeErrLogged = false;
  const _tpOccRay = new THREE.Raycaster();
  const _tpOccFrom = new THREE.Vector3();
  const _tpOccDir = new THREE.Vector3();

  type ZoneBundle = {
    group: THREE.Group;
    dispose?: () => void;
    tick?: (tSec: number, dt: number) => void;
  };
  let ambiance: (ReturnType<typeof makePlazaAmbiance> & ZoneBundle) | null = null;
  let smokeArea: (ReturnType<typeof makePlazaSmokeArea> & ZoneBundle) | null = null;
  let cafe: (ReturnType<typeof makePlazaCafe> & ZoneBundle) | null = null;
  let seafood: (ReturnType<typeof makePlazaSeafood> & ZoneBundle) | null = null;
  let hq: (ReturnType<typeof makePlazaHq> & ZoneBundle) | null = null;
  let shedRow: ReturnType<typeof makePlazaShedRow> | null = null;
  let tidalFlat: { group: THREE.Group } | null = null;
  const mgMounts: THREE.Group[] = [];
  const mgFx = new MgFxSystem(opts.shellGeo, opts.shellMat, LO);
  root.add(mgFx.root);
  const shedDoorState = new Map<string, { locked: boolean; active: boolean }>();
  const loadedZones = new Set<PlazaZoneId>(['core']);
  const zoneGroups = new Map<PlazaZoneId, THREE.Object3D[]>();
  const pendingZones: PlazaZoneId[] = [];
  const pendingQuadrants: (0 | 1 | 2 | 3)[] = [];
  let streamProbeT = 0;
  let streamBusy = false;
  let seatedZone: PlazaZoneId | null = null;
  let walkX = 0, walkZ = 0;
  const meshBefore = countMeshes(root);

  const padSet = new Set<THREE.Object3D>();
  const skipMerge = (m: THREE.Mesh) => {
    if (padSet.has(m)) return true;
    if (m.userData.tpOcclude) return true;
    let p: THREE.Object3D | null = m;
    while (p) {
      if (p.name === 'charcoalFire' || p.name === 'plazaCeilingFan' || p.name === 'cigSmoke' || p.name === 'seatCushion' || p.name === 'shedRing' || p.name === 'shedLock' || p.name === 'shedWheel' || p.name === 'plazaTpOcclude') return true;
      p = p.parent;
    }
    return false;
  };

  function bakeZone(g: THREE.Object3D) {
    bakeStaticLighting(g, {
      includeDirect: LO,
      sunDir: new THREE.Vector3(-3, 11, -5),
      lampXZ: PLAZA_LAMP_XZ,
      lampY: PLAZA_ROOF_Y - 0.55,
      lampPool: true,
    });
  }

  function absorbPads(from: Map<string, THREE.Mesh> | Iterable<[string, THREE.Mesh]>) {
    for (const [k, pad] of from) seatMeshes.set(k, pad);
  }

  function flushPadsToInstances() {
    if (!seatMeshes.size) return;
    root.updateMatrixWorld(true);
    const extraPadPoses: ChairPose[] = [];
    const _padW = new THREE.Vector3();
    const _padE = new THREE.Euler();
    const _padQ = new THREE.Quaternion();
    const _padS = new THREE.Vector3();
    for (const [key, mesh] of [...seatMeshes]) {
      mesh.updateWorldMatrix(true, false);
      mesh.matrixWorld.decompose(_padW, _padQ, _padS);
      _padE.setFromQuaternion(_padQ, 'YXZ');
      const py = key.startsWith(`${MG_PILE_ID}:`) ? Math.max(_padW.y, MG_DECK_Y + 0.14) : _padW.y;
      extraPadPoses.push({ x: _padW.x, y: py, z: _padW.z, yaw: _padE.y, key });
      mesh.removeFromParent();
      seatMeshes.delete(key);
    }
    if (!extraPadPoses.length) return;
    const pads = makeInstancedPads(extraPadPoses, M, LO);
    root.add(pads.mesh);
    allPads.push(pads);
    paintInstancedPads(padTaken);
  }

  function disposeZoneSubtree(obj: THREE.Object3D) {
    obj.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.geometry && !m.userData.sharedGeo && m.geometry !== opts.shellGeo) {
        try { m.geometry.dispose(); } catch { /* */ }
      }
      if (m.userData.sharedMat) return;
      const mat = m.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) mat.forEach(x => { if (x !== opts.shellMat) try { x.dispose(); } catch { /* */ } });
      else if (mat && mat !== opts.shellMat) try { mat.dispose(); } catch { /* */ }
    });
    obj.removeFromParent();
  }

  function buildOnePile(i: number) {
    if (builtPiles.has(i) || pileIsRemoved(i)) return;
    const c = pileCenter(i);
    const pile = pileIsGrill(i)
      ? makePlazaGrill(opts.shellGeo, opts.shellMat, i, LO)
      : makeYardLikePile(opts.shellGeo, opts.shellMat, i, LO ? 96 : 210);
    pile.position.copy(c);
    root.add(pile);
    pileGroups.push(pile);
    builtPiles.add(i);
    const fx = pile.userData.fireFx as CharcoalFireFx | undefined;
    if (fx) fireFx.push(fx);
    mergeStaticMeshes(pile, { skip: skipMerge, name: `pileMerged_${i}` });
    bakeZone(pile);
    foldMergeStatic(pile, { skip: skipMerge, name: `pileFold_${i}` });
    if (!pileIsGrill(i)) pileBatch.add(pile);
    else if (fx) fireBatch.add(fx);
  }

  /**
   * 擂台／休閒房圍牆。
   * party：牆往外推、半透明（第三人稱不擋鏡頭）；race：不透明小擂台。
   */
  function buildRaceArenaBooth(c: THREE.Vector3, kind: 'race' | 'party' = 'race') {
    const booth = new THREE.Group();
    booth.name = kind === 'party' ? 'partyArenaBooth' : 'raceArenaBooth';
    const seeThru = kind === 'party';
    const wallMat = seeThru
      ? new THREE.MeshLambertMaterial({
        color: 0x6a90b0,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      : new THREE.MeshLambertMaterial({ color: 0x3a4a5c });
    const rimMat = seeThru
      ? new THREE.MeshLambertMaterial({
        color: 0x9ec8e8,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      })
      : new THREE.MeshLambertMaterial({ color: 0x6a7e94 });
    const half = kind === 'party' ? partyHalf : 3.35;
    const h = kind === 'party' ? 2.35 : 2.55;
    const t = seeThru ? 0.14 : 0.22;
    const walls: [number, number, number, number, number, number][] = [
      [half * 2 + t, h, t, 0, h / 2, -half],
      [half * 2 + t, h, t, 0, h / 2, half],
      [t, h, half * 2, -half, h / 2, 0],
      [t, h, half * 2, half, h / 2, 0],
    ];
    for (const [w, hh, d, x, y, z] of walls) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), wallMat);
      m.position.set(c.x + x, y, c.z + z);
      m.renderOrder = seeThru ? 2 : 0;
      booth.add(m);
    }
    for (const [x, z] of [[0, -half], [0, half], [-half, 0], [half, 0]] as const) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(x === 0 ? half * 2 : t * 1.4, 0.08, z === 0 ? half * 2 : t * 1.4), rimMat);
      rim.position.set(c.x + x, h + 0.02, c.z + z);
      rim.renderOrder = seeThru ? 2 : 0;
      booth.add(rim);
    }
    // 提亮：主燈＋補光（休閒房空間大，燈距略拉長）
    const lampR = kind === 'party' ? 18 : 12;
    const lamp = new THREE.PointLight(0xffe6c0, LO ? 1.6 : 2.2, lampR, 1.4);
    lamp.position.set(c.x, kind === 'party' ? 3.1 : 2.55, c.z);
    booth.add(lamp);
    const fill = new THREE.PointLight(0xd8ecff, LO ? 0.7 : 1.0, kind === 'party' ? 14 : 10, 1.6);
    fill.position.set(c.x, 1.8, c.z);
    booth.add(fill);
    const hemi = new THREE.HemisphereLight(0xfff2dc, 0x4a5a6a, LO ? 0.55 : 0.75);
    hemi.position.set(c.x, 3, c.z);
    booth.add(hemi);
    root.add(booth);
  }

  function buildQuadrant(q: 0 | 1 | 2 | 3) {
    if (builtQuadrants.has(q)) return;
    for (const id of corePilesInQuadrant(q)) buildOnePile(id);
    builtQuadrants.add(q);
  }

  type DetailLod = { box: THREE.Box3; small: THREE.Object3D[]; signs: THREE.Object3D[]; smallOn: boolean; signOn: boolean; group: THREE.Object3D };
  const detailLods: DetailLod[] = [];
  let lodT = 0;
  const _lodP = new THREE.Vector3();

  function registerDetailLod(g: THREE.Object3D, pads?: Iterable<THREE.Object3D>, box?: THREE.Box3) {
    const localPads = new Set<THREE.Object3D>(pads ? [...pads] : []);
    g.updateMatrixWorld(true);
    const d: DetailLod = { box: box ?? new THREE.Box3().setFromObject(g), small: [], signs: [], smallOn: true, signOn: true, group: g };
    const sph = new THREE.Sphere(), sc = new THREE.Vector3();
    const walk = (o: THREE.Object3D) => {
      if (o.userData.noLod || localPads.has(o)) return;
      const m = o as THREE.Mesh;
      if (m.isMesh && o.visible && m.userData.detailSign) { d.signs.push(o); return; }
      if (m.isMesh && o.visible && !(m as any).isInstancedMesh) {
        const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
        const geo = m.geometry;
        o.getWorldScale(sc);
        const pg = geo as THREE.PlaneGeometry;
        if (mat?.map && geo.type === 'PlaneGeometry' && pg.parameters.height * sc.y <= 0.8) { d.signs.push(o); return; }
        if (mat?.map) { for (const c of o.children) walk(c); return; }
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        sph.copy(geo.boundingSphere!);
        if (sph.radius * Math.max(sc.x, sc.y, sc.z) < 0.3) { d.small.push(o); return; }
      }
      for (const c of o.children) walk(c);
    };
    walk(g);
    detailLods.push(d);
  }

  /** 常態細節 LOD：mid 關小零件、far 關招牌（門檻隨 eco 縮） */
  function tickDetailLod(dt: number, cx: number, cz: number, eco: boolean) {
    if ((lodT -= dt) > 0) return;
    lodT = 0.25;
    const s = eco ? CULL_ECO_SCALE : 1;
    const smallHi = CULL_NEAR * s + 3; // ~11 / ~9
    const smallLo = smallHi - 2;
    const signHi = CULL_MID * s + 3; // ~17 / ~13.5
    const signLo = signHi - 2;
    for (const d of detailLods) {
      if (!d.group.parent) continue;
      _lodP.set(cx, (d.box.min.y + d.box.max.y) / 2, cz);
      d.box.clampPoint(_lodP, _lodP);
      const dist = Math.hypot(_lodP.x - cx, _lodP.z - cz);
      const smallOn = d.smallOn ? dist < smallHi : dist < smallLo;
      const signOn = d.signOn ? dist < signHi : dist < signLo;
      if (smallOn !== d.smallOn) { d.smallOn = smallOn; for (const o of d.small) o.visible = smallOn; }
      if (signOn !== d.signOn) { d.signOn = signOn; for (const o of d.signs) o.visible = signOn; }
    }
  }

  const stallKeepers: { rig: PlayerRig; ph: number; lines: string[]; bub: WorldLabel | null; next: number; until: number; li: number; impC: THREE.Color; lodS: boolean }[] = [];
  const KEEPER_LINES: Record<string, string[]> = {
    bbq: ['烤肉喔！剛烤好的！', '香腸一支三十，兩支五十五！', '來喔來喔，烤玉米也有！', '要辣的跟我說喔～'],
    'drink-s': ['冰涼的青草茶喔！', '剝蚵剝到口渴了吧？來一杯！', '冬瓜茶、楊桃汁，現倒現喝！', '大杯的才三十喔！'],
    food: ['青菜今天早上剛到喔！', '要煎蚵仔煎，粉跟蛋這裡都有！', '甜辣醬、沙茶醬，愛哪個自己挑！', '蛋跟菜放三天就不新鮮了，別囤太多喔～'],
  };

  function spawnStallKeepers() {
    if (hidePlazaDecor) return;
    if (stallKeepers.length) return;
    PLAZA_STALL_SITES.filter((s) => KEEPER_LINES[s.id]).forEach((site, idx) => {
      const look = AMA_LOOKS[(idx * 3 + 1) % AMA_LOOKS.length];
      const rig = makePlayerAvatar({ shirt: amaShirtHex(look), hair: look.hair, pants: look.pants }, M, add, LO, true, true);
      dressPlazaAma(rig, look);
      posePlazaHangArms(rig, false);
      applyAmaAppearance(rig);
      const out = Math.atan2(site.x, site.z);
      const back = site.kind === 'cart' ? 0.6 : 0.68;
      rig.outer.position.set(site.x + Math.sin(out) * back, 0, site.z + Math.cos(out) * back);
      rig.outer.rotation.y = out;
      rig.outer.userData.skipTpOcclude = true;
      root.add(rig.outer);
      stallKeepers.push({ rig, ph: idx * 1.7, lines: KEEPER_LINES[site.id], bub: null, next: 3 + idx * 4, until: 0, li: idx, impC: new THREE.Color(amaShirtHex(look)), lodS: false });
    });
  }

  function clearStallKeepers() {
    for (const k of stallKeepers) {
      try { root.remove(k.rig.outer); } catch { /* */ }
      try { k.bub?.dispose(); } catch { /* */ }
    }
    stallKeepers.length = 0;
  }

  function trackZone(id: PlazaZoneId, objs: THREE.Object3D[]) {
    zoneGroups.set(id, objs);
    loadedZones.add(id);
  }

  function buildZone(id: PlazaZoneId): boolean {
    if (loadedZones.has(id) && id !== 'core') return false;
    if (id === 'core') return false;
    if (id === 'westSmoke') {
      smokeArea = makePlazaSmokeArea(M, add, LO);
      root.add(smokeArea.group);
      absorbPads(smokeArea.seatPads);
      for (const p of smokeArea.seatPads.values()) padSet.add(p);
      tidalFlat = makePlazaTidalFlat(M, add, LO);
      root.add(tidalFlat.group);
      mergeStaticMeshes(smokeArea.group, { skip: skipMerge, name: 'smokeMerged' });
      mergeStaticMeshes(tidalFlat.group, { skip: skipMerge, name: 'tidalMerged' });
      bakeZone(smokeArea.group);
      bakeZone(tidalFlat.group);
      foldMergeStatic(smokeArea.group, { skip: skipMerge, name: 'smokeFold' });
      foldMergeStatic(tidalFlat.group, { skip: skipMerge, name: 'tidalFold' });
      flushPadsToInstances();
      trackZone(id, [smokeArea.group, tidalFlat.group]);
      return true;
    }
    if (id === 'southGrill') {
      for (const pid of southGrillPiles()) buildOnePile(pid);
      const mounts = buildMgMounts(root, LO);
      mgMounts.length = 0;
      mgMounts.push(...mounts);
      for (let i = 0; i < mgMounts.length; i++) {
        const pad = mgMounts[i].children.find(c => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).geometry.type === 'CircleGeometry') as THREE.Mesh | undefined;
        if (pad) { seatMeshes.set(seatKey(MG_PILE_ID, i), pad); padSet.add(pad); }
        // 槍管會轉：標 noMerge；底座／彈藥箱等靜態再合併
        const barrel = mgMounts[i].getObjectByName('mgBarrel');
        if (barrel) barrel.userData.noMerge = true;
        // 底座／立柱／槍架／彈藥箱不會動：解除整組 noMerge（槍管組自己仍標 noMerge）
        mgMounts[i].userData.noMerge = false;
        mergeStaticMeshes(mgMounts[i], { skip: skipMerge, name: `mgMountMerged_${i}` });
        foldMergeStatic(mgMounts[i], { skip: skipMerge, name: `mgMountFold_${i}` });
      }
      const platform = root.getObjectByName('mgPlatform');
      if (platform) { platform.userData.noMerge = false; mergeStaticMeshes(platform, { skip: skipMerge, name: 'mgPlatformMerged' }); foldMergeStatic(platform, { skip: skipMerge, name: 'mgPlatformFold' }); }
      flushPadsToInstances();
      const grillObjs: THREE.Object3D[] = [...mgMounts];
      if (platform) grillObjs.push(platform);
      for (const pid of southGrillPiles()) {
        const g = pileGroups.find(p => p.userData.pileId === pid);
        if (g) grillObjs.push(g);
      }
      trackZone(id, grillObjs);
      return true;
    }
    if (id === 'eastStreet') {
      cafe = makePlazaCafe(M, add, LO);
      seafood = makePlazaSeafood(M, add, LO);
      hq = makePlazaHq(M, add, LO);
      root.add(cafe.group); root.add(seafood.group); root.add(hq.group);
      absorbPads(cafe.seatPads); absorbPads(seafood.seatPads);
      for (const p of cafe.seatPads.values()) padSet.add(p);
      for (const p of seafood.seatPads.values()) padSet.add(p);
      mergeStaticMeshes(cafe.group, { skip: skipMerge, name: 'cafeMerged' });
      mergeStaticMeshes(seafood.group, { skip: skipMerge, name: 'seafoodMerged' });
      mergeStaticMeshes(hq.group, { skip: skipMerge, name: 'hqMerged' });
      bakeZone(cafe.group); bakeZone(seafood.group); bakeZone(hq.group);
      foldMergeStatic(cafe.group, { skip: skipMerge, name: 'cafeFold' });
      foldMergeStatic(seafood.group, { skip: skipMerge, name: 'seafoodFold' });
      foldMergeStatic(hq.group, { skip: skipMerge, name: 'hqFold' });
      // 三棟的招牌／立面／玻璃拼圖集合批（細節 LOD 的範圍用合批前的外框）
      const lodBox = [cafe.group, seafood.group, hq.group].map(g => new THREE.Box3().setFromObject(g));
      let eastFacade: THREE.Group | null = null;
      try {
        const fr = mergeFacades([cafe.group, seafood.group, hq.group], root, { skip: skipMerge, ignoreShadow: true, name: 'plazaEastFacade', boxes: lodBox });
        eastFacade = fr?.group.parent ? fr.group : null;
        eastFacadeGroup = eastFacade;
        if (fr) fr.group.userData.atlasStats = fr.stats;
      } catch (e) { console.error('facadeAtlas', e); }
      flushPadsToInstances();
      registerDetailLod(cafe.group, cafe.seatPads.values(), lodBox[0]);
      registerDetailLod(seafood.group, seafood.seatPads.values(), lodBox[1]);
      registerDetailLod(hq.group, undefined, lodBox[2]);
      trackZone(id, eastFacade ? [cafe.group, seafood.group, hq.group, eastFacade] : [cafe.group, seafood.group, hq.group]);
      return true;
    }
    if (id === 'northShed') {
      shedRow = makePlazaShedRow(M, add, LO);
      root.add(shedRow.group);
      for (const [loc, st] of shedDoorState) shedRow.setDoorState(loc, st);
      mergeStaticMeshes(shedRow.group, { skip: skipMerge, name: 'shedRowMerged' });
      bakeZone(shedRow.group);
      foldMergeStatic(shedRow.group, { skip: skipMerge, name: 'shedRowFold' });
      trackZone(id, [shedRow.group]);
      return true;
    }
    if (id === 'ambiance') {
      ambiance = makePlazaAmbiance(M, add, LO, { skipTidal: true });
      root.add(ambiance.group);
      mergeStaticMeshes(ambiance.group, { skip: skipMerge, name: 'ambianceMerged' });
      bakeZone(ambiance.group);
      foldMergeStatic(ambiance.group, { skip: skipMerge, name: 'ambianceFold' });
      spawnStallKeepers();
      trackZone(id, [ambiance.group]);
      return true;
    }
    return false;
  }

  function unloadZone(id: PlazaZoneId) {
    if (id === 'core' || !loadedZones.has(id)) return;
    if (id === 'westSmoke') {
      smokeArea?.ambientSmoke.dispose();
      smokeArea = null;
      if (tidalFlat) { disposeZoneSubtree(tidalFlat.group); tidalFlat = null; }
    } else if (id === 'southGrill') {
      for (const pid of southGrillPiles()) {
        const idx = pileGroups.findIndex(g => g.userData.pileId === pid);
        if (idx >= 0) {
          const g = pileGroups[idx];
          const fx = g.userData.fireFx as CharcoalFireFx | undefined;
          if (fx) {
            const fi = fireFx.indexOf(fx);
            fireBatch.remove(fx);
            if (fi >= 0) { fx.dispose(); fireFx.splice(fi, 1); }
          }
          pileBatch.remove(g);
          disposeZoneSubtree(g);
          pileGroups.splice(idx, 1);
          builtPiles.delete(pid);
        }
      }
      for (const m of [...mgMounts]) disposeZoneSubtree(m);
      mgMounts.length = 0;
    } else if (id === 'eastStreet') {
      const drop = new Set([cafe?.group, seafood?.group, hq?.group].filter(Boolean) as THREE.Object3D[]);
      cafe?.dispose(); seafood?.dispose(); hq?.dispose();
      cafe = null; seafood = null; hq = null;
      for (let i = detailLods.length - 1; i >= 0; i--) {
        if (drop.has(detailLods[i].group)) detailLods.splice(i, 1);
      }
    } else if (id === 'northShed') {
      shedRow?.dispose();
      shedRow = null;
    } else if (id === 'ambiance') {
      clearStallKeepers();
      ambiance = null;
    }
    const objs = zoneGroups.get(id) ?? [];
    for (const o of objs) {
      if (o.parent) disposeZoneSubtree(o);
    }
    zoneGroups.delete(id);
    loadedZones.delete(id);
  }

  const plazaChairs = makeInstancedPlazaChairs(chairPoses, M, LO);
  chairsRoot.add(plazaChairs.group);
  mergeStaticMeshes(chairsRoot, { skip: skipMerge, name: 'chairsMerged' });
  mergeStaticMeshes(bigShed.group, { skip: skipMerge, name: 'shedMerged' });
  mergeStaticMeshes(bigShed.tpOcclude, { name: 'shedRoofMerged' });
  bakeZone(bigShed.group);
  bakeZone(chairsRoot);
  foldMergeStatic(bigShed.group, { skip: skipMerge, name: 'shedFold' });
  // 厝頂／高樑／木牆（第三人稱會一起淡）：單面一個、雙面鐵皮一個，顏色進頂點色（原本 7 種材質）
  foldMergeStatic(bigShed.tpOcclude, { name: 'shedRoofFold', ignoreShadow: true });
  {
    const mats = new Set<THREE.Material>();
    bigShed.tpOcclude.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) if (x) mats.add(x);
    });
    if (mats.size) { tpOccludeMats.length = 0; tpOccludeMats.push(...mats); }
  }

  const allPads: ReturnType<typeof makeInstancedPads>[] = [plazaChairs.pads];
  const paintInstancedPads = (taken: Set<string> | null) => {
    for (const api of allPads) {
      for (const k of api.keys()) {
        api.setPad(k, { busy: taken ? taken.has(k) : false, highlight: nearKey != null && k === nearKey });
      }
      api.apply();
    }
  };

  /** 進場：整場先建齊（須在 allPads／paintInstancedPads 之後，否則 flushPads 會炸） */
  {
    if (raceArena) {
      buildOnePile(0);
      buildRaceArenaBooth(raceCenter);
    } else if (partyArena) {
      buildOnePile(CENTER_PILE_ID);
      buildRaceArenaBooth(partyCenter, 'party');
    } else for (const q of [0, 1, 2, 3] as const) buildQuadrant(q);
    if (!raceArena && !partyArena) for (const id of ['southGrill', 'ambiance', 'westSmoke', 'eastStreet', 'northShed'] as PlazaZoneId[]) {
      buildZone(id);
    }
    pendingQuadrants.length = 0;
    pendingZones.length = 0;
    if (!raceArena && !partyArena) {
      try {
        plazaFarLod = buildFarSilhouette(root.children.filter(c => BUILDING_NAMES.has(c.name || '')), root);
        if (plazaFarLod) { plazaFarLod.name = 'plazaFarLod'; plazaFarLod.visible = false; root.add(plazaFarLod); }
      } catch (e) { console.error('plazaFarLod', e); plazaFarLod = null; }
    }
  }

  function enqueueWanted(x: number, z: number) {
    const want = zonesWanted(x, z, ZONE_LOAD_R);
    for (const id of want) {
      if (loadedZones.has(id)) continue;
      if (pendingZones.includes(id)) continue;
      pendingZones.push(id);
    }
    // 近的優先
    pendingZones.sort((a, b) => distToZone(x, z, a) - distToZone(x, z, b));
  }

  /** 遠距便宜繪製：不隱藏，只關投影（還原時用 userData 記原始 castShadow） */
  function applyZoneCheapDraw(objs: THREE.Object3D[], cheap: boolean) {
    for (const g of objs) {
      if (!g) continue;
      if (!g.userData._distHid) g.visible = true;
      if (!!g.userData.zoneCheap === cheap) continue;
      g.userData.zoneCheap = cheap;
      g.traverse(o => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (cheap) {
          if (m.userData._castSh == null) m.userData._castSh = !!m.castShadow;
          m.castShadow = false;
        } else if (m.userData._castSh != null) {
          m.castShadow = !!m.userData._castSh;
        }
      });
    }
  }

  function tickZoneStreamer(dt: number, x: number, z: number, seated: boolean) {
    if (raceArena || partyArena) return;
    walkX = x; walkZ = z;
    seatedZone = seated ? zoneAt(x, z) : null;
    streamProbeT -= dt;
    if (streamProbeT <= 0) {
      streamProbeT = 0.25;
      enqueueWanted(x, z);
      pendingQuadrants.sort((a, b) => {
        const ca = quadrantCenter(a), cb = quadrantCenter(b);
        return Math.hypot(ca.x - x, ca.z - z) - Math.hypot(cb.x - x, cb.z - z);
      });
      // 可選 dispose（預設關）：場內改便宜繪製，避免消失／重建卡頓
      if (ZONE_DISPOSE) {
        const pinned = new Set<PlazaZoneId>();
        for (const id of loadedZones) {
          if (id !== 'core' && distToZone(x, z, id) <= ZONE_PIN_R) pinned.add(id);
        }
        if (seatedZone) pinned.add(seatedZone);
        for (const id of [...loadedZones]) {
          if (zoneShouldUnload(id, x, z, { seatedZone, pinned, unloadR: ZONE_UNLOAD_R })) unloadZone(id);
        }
      }
      // 遠距：保持可見，關投影陰影（已 merge 的靜態＋無 FX＝成本極低）
      const ecoNow = !!opts.eco?.();
      for (const id of loadedZones) {
        if (id === 'core') continue;
        const tier = cullTier(distToZone(x, z, id), ecoNow);
        const objs = zoneGroups.get(id);
        if (!objs) continue;
        applyZoneCheapDraw(objs, tier !== 'near');
      }
    }
    // 分幀：每幀最多建 1 象限或 1 區
    if (streamBusy) return;
    if (pendingQuadrants.length) {
      streamBusy = true;
      try { buildQuadrant(pendingQuadrants.shift()!); } finally { streamBusy = false; }
      return;
    }
    if (pendingZones.length) {
      const id = pendingZones.shift()!;
      if (loadedZones.has(id)) return;
      streamBusy = true;
      try { buildZone(id); } finally { streamBusy = false; }
    }
    root.userData.zoneStats = {
      loaded: [...loadedZones],
      pending: [...pendingZones],
      pendingQ: [...pendingQuadrants],
      meshes: countMeshes(root),
      meshesBefore: meshBefore,
    };
  }

  root.userData.mergeStats = { meshesBefore: meshBefore, meshesAfter: countMeshes(root) };
  root.userData.zoneStats = {
    loaded: [...loadedZones],
    pending: [],
    pendingQ: [],
    meshes: countMeshes(root),
    meshesBefore: meshBefore,
  };

  // 吸菸區氣氛阿伯（純客戶端、固定椅；不可入座／不可瞄準；與遠端抽一口同套 pose）
  type SmokeNpc = {
    rig: PlayerRig;
    tag: WorldLabel;
    phase: 'idle' | 'up' | 'hold' | 'down';
    animT: number;
    awayT: number;
    holdT: number;
    holdDur: number;
    nextAt: number;
    releaseAt: number;
    holdMs: number;
    flickT: number;
    ashCD: number;
    ashes: { tick: (dt: number) => boolean; dispose: () => void }[];
    exhales: { fx: CharcoalFireFx; age: number; life: number; yaw: number }[];
  };
  const smokeNpcPose = smokeNpcSeatPose();
  const smokeNpcRig = makePlayerAvatar(
    { shirt: 0x4a6a8a, hair: 0x8a8a8a, pants: 0x3a3a48 },
    M, add, LO, true, true,
  );
  dressPlazaAber(smokeNpcRig);
  smokeNpcRig.outer.scale.setScalar(AVATAR_SCALE);
  smokeNpcRig.outer.position.set(smokeNpcPose.pos.x, 0, smokeNpcPose.pos.z);
  smokeNpcRig.outer.rotation.order = 'YXZ';
  smokeNpcRig.outer.rotation.y = smokeNpcPose.yaw;
  // 坐下根節點高度（與遠端坐姿一致）
  smokeNpcRig.root.position.y = SIT_ROOT_Y;
  posePlazaSmokeSit(smokeNpcRig, 0);
  smokeNpcRig.outer.userData.skipTpOcclude = true;
  root.add(smokeNpcRig.outer);
  const smokeNpcTag = ensureTag('阿伯', true);
  smokeNpcTag.sprite.position.set(smokeNpcPose.pos.x, CHAIR_SEAT_Y + SIT_HIP_LIFT + 0.95, smokeNpcPose.pos.z);
  smokeNpcTag.sprite.visible = !hidePlazaDecor;
  if (hidePlazaDecor) smokeNpcRig.outer.visible = false;
  const smokeNpc: SmokeNpc = {
    rig: smokeNpcRig,
    tag: smokeNpcTag,
    phase: 'idle',
    animT: 0,
    awayT: 0,
    holdT: 0,
    holdDur: 1.2,
    nextAt: performance.now() * 0.001 + 2.5 + (Math.abs(hashPid('smoke-npc-aber')) % 40) * 0.05, // ~2.5–4.5s 首抽
    releaseAt: 0,
    holdMs: 0,
    flickT: 0,
    ashCD: 5 + (Math.abs(hashPid('smoke-npc-aber')) % 30) * 0.1,
    ashes: [],
    exhales: [],
  };
  function smokeNpcRandHoldSec() {
    // 8–15s idle 間隔（決定論種子疊時間）
    const h = Math.abs(hashPid('smoke-npc-aber') + ((performance.now() / 1000) | 0));
    return 8 + (h % 70) / 10; // 8.0–14.9
  }
  let smokeNpcLodS = false;
  const smokeNpcImpC = new THREE.Color(0x4a6a8a);
  function tickSmokeNpc(dt: number, tSec: number, eco: boolean, cx: number, cz: number) {
    if (hidePlazaDecor) return;
    const sn = smokeNpc;
    const dist = Math.hypot(sn.rig.outer.position.x - cx, sn.rig.outer.position.z - cz);
    const tier = cullTier(dist, eco);
    const far = tier === 'mid' || tier === 'far' || tier === 'hide';
    // 太遠：換坐姿小人（一般小人池），不抽菸、不播動作
    smokeNpcLodS = farLodStep(smokeNpcLodS, dist, eco, {});
    sn.rig.outer.visible = !smokeNpcLodS;
    sn.tag.sprite.visible = tier !== 'hide'; // 名牌可關；人仍在
    if (smokeNpcLodS) { impPlayer.push(sn.rig.outer, 0.72, smokeNpcImpC); return; }
    if (far) return;
    ensurePlazaSmokeCig(sn.rig, LO);
    const cig = getPlazaSmokeCig(sn.rig);
    if (cig) cig.tick(tSec, dt);

    const now = performance.now();
    if (sn.phase === 'idle') {
      if (now * 0.001 >= sn.nextAt) {
        sn.phase = 'up';
        sn.animT = 0;
        sn.awayT = 0;
        sn.holdT = 0;
        sn.holdDur = 0.9 + (Math.abs(hashPid('smoke-hold') + (now | 0)) % 12) / 10; // 0.9–2.0s
        sn.holdMs = 0;
        sn.releaseAt = 0;
      } else {
        // idle 偶發彈烟灰
        if (!LO) {
          sn.ashCD -= dt;
          if (sn.ashCD <= 0 && sn.flickT <= 0) {
            sn.flickT = 1;
            sn.ashCD = 6 + (Math.abs(hashPid('ash') + (now | 0)) % 40) / 10;
            if (cig) sn.ashes.push(spawnAshSpeck(cig.group, _ashLocal));
          }
        }
      }
    } else if (sn.phase === 'up') {
      sn.animT = Math.min(1, sn.animT + dt / 0.7);
      if (sn.animT >= 1) { sn.phase = 'hold'; sn.holdT = 0; }
    } else if (sn.phase === 'hold') {
      sn.holdT += dt;
      sn.holdMs = Math.min(5000, Math.round(sn.holdT * 1000));
      sn.animT = 1;
      if (sn.holdT >= sn.holdDur) {
        sn.phase = 'down';
        sn.awayT = 0;
        sn.releaseAt = now;
      }
    } else if (sn.phase === 'down') {
      // 放開：一邊放下一邊略離嘴，不再先彈回嘴邊
      sn.animT = Math.max(0, sn.animT - dt / 0.5);
      sn.awayT = sn.animT > 0 ? Math.min(1, sn.awayT + dt / 0.12) : 0;
      if (sn.releaseAt && now - sn.releaseAt >= 1000) {
        const ms = sn.holdMs;
        sn.releaseAt = 0;
        if (ms >= 300) {
          const strength = Math.min(1, ms / 5000);
          const sc = 0.35 + strength * 1.15;
          const fx = makeExhalePuff({
            scale: sc,
            count: LO ? Math.round(4 + strength * 4) : Math.round(6 + strength * 8),
            seed: 7200 + (Math.abs(hashPid('exh') + (now | 0)) % 4000),
            reach: strength,
          });
          sn.rig.head.updateMatrixWorld(true);
          const mouth = sn.rig.head.localToWorld(_mouthLocal.set(0, -0.08, -0.16));
          const yaw = sn.rig.outer.rotation.y;
          fx.group.position.copy(mouth);
          fx.group.rotation.y = yaw;
          root.add(fx.group);
          sn.exhales.push({ fx, age: 0, life: 3.6, yaw });
        }
      }
      if (sn.animT <= 0.001 && sn.awayT <= 0.001 && !sn.releaseAt) {
        sn.phase = 'idle';
        sn.nextAt = now * 0.001 + smokeNpcRandHoldSec();
      }
    }
    if (sn.flickT > 0) sn.flickT = Math.max(0, sn.flickT - dt / 0.28);
    const inhale = sn.phase === 'hold' ? 1 : (sn.phase === 'up' && sn.animT > 0.7 ? (sn.animT - 0.7) / 0.3 : 0);
    posePlazaSmokeSit(sn.rig, {
      puffK: easeSmokePuff(sn.animT),
      inhale,
      away: sn.awayT,
      flick: Math.sin(sn.flickT * Math.PI),
    });
    if (cig) cig.setTipBoost(inhale * 1.2 + (sn.phase === 'hold' || sn.phase === 'up' ? 0.35 : 0));

    for (let i = sn.ashes.length - 1; i >= 0; i--) {
      if (!sn.ashes[i].tick(dt)) { sn.ashes[i].dispose(); sn.ashes.splice(i, 1); }
    }
    for (let i = sn.exhales.length - 1; i >= 0; i--) {
      const e = sn.exhales[i];
      e.age += dt;
      e.fx.tick(tSec, dt);
      if (e.age >= e.life) {
        try { e.fx.group.parent?.remove(e.fx.group); } catch { /* */ }
        e.fx.dispose();
        sn.exhales.splice(i, 1);
      }
    }
    // 名牌跟頭
    const headY = CHAIR_SEAT_Y + SIT_HIP_LIFT + 0.95;
    sn.tag.sprite.position.set(sn.rig.outer.position.x, headY, sn.rig.outer.position.z);
  }

  // 南排共烤：伺服器同步的烤網上蚵仔
  const grill = createGrillView(root);
  const flags = createPlazaFlagView(root);

  // 蚵堆桌種牌：四種文案共用貼圖，各桌獨立 material 以便距離淡出
  const pileDiffTemplates: WorldLabel[] = PILE_DIFF_NAMES.map(name =>
    makeWorldLabel(name, 'name', { worldH: 0.26, depthTest: true, nameTone: 'sign' }),
  );
  type PileDiffSprite = { pileId: number; kind: number; sprite: THREE.Sprite };
  const pileDiffSprites: PileDiffSprite[] = [];
  const PILE_DIFF_LABEL_Y = 0.88;
  const PILE_DIFF_FADE_START = 8;
  const PILE_DIFF_FADE_END = 14;

  function makePileDiffSprite(pileId: number, kind: number): THREE.Sprite | null {
    if (kind < 0 || kind >= pileDiffTemplates.length) return null;
    const tmpl = pileDiffTemplates[kind];
    const mat = (tmpl.sprite.material as THREE.SpriteMaterial).clone();
    const sprite = new THREE.Sprite(mat);
    sprite.center.copy(tmpl.sprite.center);
    sprite.scale.copy(tmpl.sprite.scale);
    sprite.renderOrder = tmpl.sprite.renderOrder;
    const c = pileCenter(pileId);
    sprite.position.set(c.x, PILE_DIFF_LABEL_Y, c.z);
    sprite.name = `pileDiff:${pileId}`;
    return sprite;
  }
  for (let i = 0; i < PILE_COUNT; i++) {
    // 休閒／單挑場景不建難易度牌
    if (hidePlazaDecor) break;
    let kind = pileDiffOf(i, DEFAULT_PILE_DIFFS);
    // 競速小場：剝蚵堆一律標「綜合」
    if (raceArena && kind >= 0) kind = PILE_DIFF_MIXED;
    const sprite = makePileDiffSprite(i, kind);
    if (!sprite) continue;
    root.add(sprite);
    pileDiffSprites.push({ pileId: i, kind, sprite });
  }
  function applyPileDiffs(diffs?: number[] | null) {
    if (hidePlazaDecor) return;
    for (const s of pileDiffSprites) {
      const kind = pileDiffOf(s.pileId, diffs);
      if (kind === s.kind) continue;
      if (kind < 0) { s.sprite.visible = false; s.kind = -1; continue; }
      s.sprite.visible = true;
      const oldMat = s.sprite.material as THREE.SpriteMaterial;
      const mat = (pileDiffTemplates[kind].sprite.material as THREE.SpriteMaterial).clone();
      mat.opacity = oldMat.opacity;
      s.sprite.material = mat;
      oldMat.dispose();
      s.kind = kind;
    }
  }
  function tickPileDiffSigns(cx: number, cz: number) {
    if (hidePlazaDecor) {
      for (const s of pileDiffSprites) s.sprite.visible = false;
      return;
    }
    const span = PILE_DIFF_FADE_END - PILE_DIFF_FADE_START;
    // 自己坐著時不顯示難度牌（擋視線；坐下提示已帶難度）
    const hideAll = selfSeated;
    for (const s of pileDiffSprites) {
      if (s.kind < 0 || hideAll) { s.sprite.visible = false; continue; }
      const d = Math.hypot(s.sprite.position.x - cx, s.sprite.position.z - cz);
      let a = 1;
      if (d >= PILE_DIFF_FADE_END) a = 0;
      else if (d > PILE_DIFF_FADE_START) a = 1 - (d - PILE_DIFF_FADE_START) / span;
      s.sprite.visible = a > 0.02;
      (s.sprite.material as THREE.SpriteMaterial).opacity = a;
    }
  }
  function disposePileDiffSigns() {
    for (const s of pileDiffSprites) {
      s.sprite.removeFromParent();
      (s.sprite.material as THREE.SpriteMaterial).dispose();
    }
    pileDiffSprites.length = 0;
    for (const t of pileDiffTemplates) t.dispose();
  }


  // 一盞真正的點光源放在廣場正中央、高掛屋頂下，照亮整個廣場；四盞吊燈外觀靠自發光＋烘焙暖光
  const plazaLights: THREE.PointLight[] = [];
  const roofLamps: THREE.PointLight[] = [];
  const roofLampBaseI = LO ? 9 : 10;
  {
    // 廣場半徑約 12 m，distance 原本 26 m 會讓 shader 多算一大圈其實看不到的像素
    const pl = new THREE.PointLight(0xffe2b8, roofLampBaseI, 14, 0.7);
    pl.position.set(0, PLAZA_ROOF_Y - 0.35, 0);
    pl.castShadow = false;
    pl.visible = true;
    root.add(pl);
    plazaLights.push(pl);
    roofLamps.push(pl);
  }
  const _firePos = new THREE.Vector3();
  let fireThrottle = 0;
  let fireBatchErrLogged = false;
  const _cullFr = new THREE.Frustum();
  const _cullPV = new THREE.Matrix4();
  /** 合批後的分座／分台／分棟視錐判斷（蚵山殼、炭火、東街立面）；鏡頭有動就要再跑 */
  function cullPass(camera: THREE.Camera) {
    try {
      camera.updateMatrixWorld();
      _cullPV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      _cullFr.setFromProjectionMatrix(_cullPV);
      pileBatch.sync(_cullFr);
      fireBatch.flush(_cullFr);
      if (eastFacadeGroup?.parent) cullFacadeParts(eastFacadeGroup, _cullFr);
    } catch (e) {
      if (!fireBatchErrLogged) { fireBatchErrLogged = true; console.error('plaza cullPass', e); }
    }
  }

  function hitPile(raycaster: THREE.Raycaster): number | null {
    const hits = raycaster.intersectObjects(pileGroups, true);
    if (!hits.length) return null;
    let o: THREE.Object3D | null = hits[0].object;
    while (o) {
      if (typeof o.userData.pileId === 'number') return o.userData.pileId as number;
      o = o.parent;
    }
    return null;
  }

  const _aimH = new THREE.Vector3(), _aimB = new THREE.Vector3();
  function aimTargets(leisureNpc = false, standPlayers = false): PlazaAimTarget[] {
    const out: PlazaAimTarget[] = [];
    for (const r of remotes.values()) {
      const carried = !!(r.carriedBy || (r.phase || '') === 'carried');
      // 站著／走動的真人玩家：只給丟殼瞄（standPlayers），不給偷；阿婆不在此列
      if (standPlayers && !r.isNpc && !r.seated && !carried && (r.phase || '') !== 'moon') {
        const h = headWorld(r, _aimH);
        out.push({
          connId: r.connId || r.key,
          nick: plazaDisplayName(r.nick, r.numTag),
          pileId: -1,
          phase: r.phase || 'walk',
          x: r.x, z: r.z, yaw: r.yaw,
          lookYaw: r.tLookYaw,
          seated: false,
          count: r.count,
          umb: r.umb,
          isNpc: false,
          head: { x: h.x, y: h.y, z: h.z },
          bowl: { x: h.x, y: h.y, z: h.z },
        });
        continue;
      }
      if (carried && r.isNpc && (r.phase || '') !== 'moon') {
        const h = headWorld(r, _aimH);
        const b = bowlWorld(r, _aimB);
        out.push({
          connId: r.connId || r.key,
          nick: plazaDisplayName(r.nick, r.numTag),
          pileId: r.pileId,
          phase: r.phase || 'carried',
          x: r.x, z: r.z, yaw: r.yaw,
          lookYaw: r.tLookYaw,
          seated: false,
          count: r.count,
          umb: r.umb,
          isNpc: r.isNpc,
          carriedBy: r.carriedBy,
          head: { x: h.x, y: h.y, z: h.z },
          bowl: { x: b.x, y: b.y, z: b.z },
        });
        continue;
      }
      // 被放在原地站著的阿婆：只給飛彈瞄
      const standNpc = leisureNpc && r.isNpc && !r.seated && !carried && (r.phase || '') === 'stand';
      if (standNpc) {
        const h = headWorld(r, _aimH);
        out.push({
          connId: r.connId || r.key,
          nick: plazaDisplayName(r.nick, r.numTag),
          pileId: -1,
          phase: 'stand',
          x: r.x, z: r.z, yaw: r.yaw,
          lookYaw: r.tLookYaw,
          seated: false,
          count: r.count,
          umb: r.umb,
          isNpc: true,
          head: { x: h.x, y: h.y, z: h.z },
          bowl: { x: h.x, y: h.y, z: h.z },
        });
        continue;
      }
      // 休息座（吸菸區／咖啡廳／樸子腳）只給飛彈瞄阿婆，不給丟殼／偷
      if (!r.seated || r.pileId < 0 || (isLeisurePile(r.pileId) && !(leisureNpc && r.isNpc)) || (r.phase || '') === 'moon') continue;
      const h = headWorld(r, _aimH);
      const b = bowlWorld(r, _aimB);
      out.push({
        connId: r.connId || r.key,
        nick: plazaDisplayName(r.nick, r.numTag),
        pileId: r.pileId,
        phase: r.phase || '',
        x: r.x, z: r.z, yaw: r.yaw,
        // 偷肉「在看」用同步目標角，勿用插值中的 lookYaw（會跟伺服器 distract 脫節）
        lookYaw: r.tLookYaw,
        seated: true,
        count: r.count,
        umb: r.umb,
        isNpc: r.isNpc,
        grudge: r.grudge ?? 0,
        head: { x: h.x, y: h.y, z: h.z },
        bowl: { x: b.x, y: b.y, z: b.z },
      });
    }
    return out;
  }

  const _npcTagHit = new THREE.Vector3();
  /** 點阿婆名牌（工寮 tip 同款） */
  function hitNpcTag(cx: number, cy: number, cam: THREE.Camera): { nick: string; grudge: number } | null {
    let best: { nick: string; grudge: number } | null = null;
    let bestD = 56;
    for (const r of remotes.values()) {
      if (!r.isNpc || !r.tag.sprite.visible || !r.rig.outer.visible) continue;
      r.tag.sprite.getWorldPosition(_npcTagHit);
      _npcTagHit.project(cam);
      if (_npcTagHit.z > 1) continue;
      const sx = (_npcTagHit.x * 0.5 + 0.5) * innerWidth;
      const sy = (-_npcTagHit.y * 0.5 + 0.5) * innerHeight;
      const d = Math.hypot(sx - cx, sy - cy);
      if (d < bestD) { bestD = d; best = { nick: r.nick, grudge: r.grudge ?? 0 }; }
    }
    return best;
  }

  const _remHead = new THREE.Vector3();
  function remoteHead(connId: string) {
    if (!connId) return null;
    for (const r of remotes.values()) {
      if ((r.connId || r.key) !== connId) continue;
      // 每幀被飛殼呼叫：回傳共用物件不配置（呼叫端立即複製）
      const h = headWorld(r, _remHead);
      return Number.isFinite(h.x + h.y + h.z) ? h : null;
    }
    return null;
  }

  function remoteIsNpc(connId: string) {
    if (!connId) return null;
    for (const r of remotes.values()) if ((r.connId || r.key) === connId) return !!r.isNpc;
    return null;
  }

  function moonLaunch(connId: string, delayMs = 0, fromX?: number, fromZ?: number) {
    for (const r of remotes.values()) {
      if ((r.connId || r.key) !== connId) continue;
      const rj = r as any;
      const now = performance.now();
      // 本地樂觀發射後伺服器 NpcMoon 回聲會再叫一次：飛行中／已排程勿重設 mt／mz
      // （否則會用已位移的 outer.position 重算方向，本地射手看到的軌跡就歪了）
      if (rj.mt && now < rj.mt + 1800) continue;
      const o = r.rig.outer.position;
      rj.mt = now + delayMs;
      rj.mz = fromX == null || fromZ == null ? Math.random() * 6.28 : Math.atan2(o.x - fromX, o.z - fromZ);
    }
  }

function hashPid(pid: string) {
    let h = 0; for (let i = 0; i < pid.length; i++) h = (h * 31 + pid.charCodeAt(i)) | 0;
    return h;
  }
  function hashLook(pid: string, isNpc = false) {
    const h = hashPid(pid);
    if (isNpc) {
      const a = pickAmaLook(pid);
      return { shirt: amaShirtHex(a), hair: a.hair, pants: a.pants };
    }
    return { shirt: SHIRTS[Math.abs(h) % SHIRTS.length], hair: HAIRS[Math.abs(h >> 3) % HAIRS.length], pants: 0x2a2a40 };
  }

  void bubblesHost;

  // depthTest：對面座位 FP 時，後面玩家的名牌／泡泡才會被近處的頭擋住（預設關深度會永遠蓋在頭上）
  // 名牌／對話框略透（PLAZA_TAG_A／BUB_A 已於函式開頭宣告）
  const selfBubble = makeWorldLabel(' ', 'bubble', { worldH: LO ? 0.44 : 0.38, depthTest: true });
  selfBubble.setOpacity(PLAZA_BUB_A);
  selfBubble.sprite.visible = false;
  selfBubble.sprite.userData.keepInFog = true;
  root.add(selfBubble.sprite);
  let selfBubUntil = 0;
  let selfX = 0, selfZ = 0, selfYaw = 0, selfSeated = false, selfSmoke = false;
  let selfCig: CharcoalFireFx | null = null;
  const _tagHead = new THREE.Vector3();

  /** 掛在 root（勿掛 head）：轉頭時本地 +Y 會歪掉 */
  function ensureTag(nick: string, isNpc = false) {
    const tag = makeWorldLabel(nick, 'name', {
      // 省電／手機低解析時略放大，字才清楚（Sprite 很小，耗電可忽略）
      worldH: LO ? 0.3 : 0.26,
      nameTone: isNpc ? 'npc' : 'player',
      depthTest: true,
    });
    tag.setOpacity(PLAZA_TAG_A);
    tag.sprite.visible = false;
    tag.sprite.userData.keepInFog = true;
    root.add(tag.sprite);
    return tag;
  }

  function tickKeeperBubble(k: (typeof stallKeepers)[number], tSec: number) {
    if (tSec >= k.next) {
      if (!k.bub) k.bub = ensureBubble(true);
      k.bub.setText(k.lines[k.li++ % k.lines.length], true);
      k.bub.setOpacity(PLAZA_BUB_A);
      k.until = tSec + 3.5;
      k.next = tSec + 9 + Math.random() * 6;
    }
    if (!k.bub) return;
    const on = tSec < k.until;
    k.bub.sprite.visible = on;
    if (on) { const p = k.rig.outer.position; k.bub.sprite.position.set(p.x, 1.95, p.z); }
  }

  function ensureBubble(isNpc = false) {
    const el = makeWorldLabel(' ', 'bubble', {
      worldH: LO ? 0.44 : 0.38,
      nameTone: isNpc ? 'npc' : 'player',
      depthTest: true,
    });
    el.setOpacity(PLAZA_BUB_A);
    el.sprite.visible = false;
    el.sprite.userData.keepInFog = true;
    root.add(el.sprite);
    return el;
  }

  /** 寵物對話：樣式跟廣場阿婆一樣，但最後再畫、不被玩家身體擋住 */
  function ensurePetBubble() {
    const el = makeWorldLabel(' ', 'bubble', {
      worldH: LO ? 0.44 : 0.38,
      nameTone: 'npc',
      overlay: true,
    });
    el.setOpacity(PLAZA_BUB_A);
    el.sprite.visible = false;
    el.sprite.userData.keepInFog = true;
    root.add(el.sprite);
    return el;
  }

  function placeAboveHead(sprite: THREE.Sprite, head: THREE.Object3D, yLift: number) {
    head.getWorldPosition(_tagHead);
    sprite.position.set(_tagHead.x, _tagHead.y + yLift, _tagHead.z);
  }

  /** 遠端雨傘共用材質／幾何（每人一份會在第一次開傘入鏡時卡） */
  const remoteUmbPoleMat = new THREE.MeshLambertMaterial({ color: 0x6a4a2a });
  const remoteUmbCanopyMat = new THREE.MeshLambertMaterial({ color: 0xc0392b, side: LO ? THREE.FrontSide : THREE.DoubleSide });
  const remoteUmbPoleGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.72, LO ? 4 : 5);
  const remoteUmbCanopyGeo = new THREE.ConeGeometry(0.45, 0.2, LO ? 6 : 10, 1, true);
  /** 遠端雨傘：跟本機一樣「往前開」擋殼，不是頭頂撐雨 */
  function makeRemoteUmb() {
    const g = new THREE.Group();
    g.userData.noMerge = true;
    g.visible = false;
    const pole = new THREE.Mesh(remoteUmbPoleGeo, remoteUmbPoleMat);
    // 傘柄在近 y=0（手握處），傘面沿 +Y；整組再往前傾
    pole.position.set(0, 0.2, 0);
    g.add(pole);
    const canopy = new THREE.Mesh(remoteUmbCanopyGeo, remoteUmbCanopyMat);
    canopy.position.set(0, 0.58, 0);
    g.add(canopy);
    layoutRemoteUmb(g, true);
    return g;
  }

  function layoutRemoteUmb(g: THREE.Group, seated: boolean) {
    // 略偏右、壓低；rotation.x 把傘面轉向 -Z（正面擋來殼）
    if (seated) g.position.set(0.22, 0.9, -0.42);
    else g.position.set(0.22, 1.18, -0.48);
    g.rotation.set(-1.22, 0, -0.16);
  }

  /** 開傘：右臂往前伸握柄 */
  function poseUmb(r: Remote) {
    if (!r?.rig?.upperR || !r.rig?.lowerR || !r.rig?.head) return;
    if (r.seated) poseSit(r); else poseStand(r);
    placeArmChain(r.rig.upperR, r.rig.lowerR, 0.22, 0.33, 0, 0.26, 0.32, -0.3, 0.24, 0.28, -0.55);
    r.headWorkX = -0.08;
    hideHold(r);
  }

  const remoteHoldWood = new THREE.MeshLambertMaterial({ color: 0x7a4a20 });
  const remoteHoldSteel = new THREE.MeshLambertMaterial({ color: 0xd0d0d8 });
  const remoteHoldShell = new THREE.MeshLambertMaterial({ color: 0xe0dcd8 });
  const remoteHoldShellTop = new THREE.MeshLambertMaterial({ color: 0xf0ecea });
  const remoteHoldSeg = LO ? 5 : 7;
  const remoteHoldBotGeo = new THREE.SphereGeometry(0.055, remoteHoldSeg, LO ? 4 : 5);
  const remoteHoldTopGeo = new THREE.SphereGeometry(0.05, remoteHoldSeg, LO ? 4 : 5);

  /** 簡易蚵仔刀＋蚵仔（遠端剝殼手持；材質共用避免每人首次入鏡卡頓） */
  function makeRemoteHold(): { knife: THREE.Group; oyster: THREE.Group } {
    const knife = new THREE.Group();
    knife.userData.noMerge = true;
    knife.visible = false;
    const handle = new THREE.Mesh(rcyl(0.012, 0.014, 0.09, LO ? 4 : 5), remoteHoldWood);
    handle.rotation.z = Math.PI / 2;
    knife.add(handle);
    const blade = new THREE.Mesh(rboxEnv(0.1, 0.006, 0.022), remoteHoldSteel);
    blade.position.set(-0.08, 0, 0);
    knife.add(blade);

    const oyster = new THREE.Group();
    oyster.userData.noMerge = true;
    oyster.visible = false;
    const bot = new THREE.Mesh(remoteHoldBotGeo, remoteHoldShell);
    bot.scale.set(1.15, 0.45, 1);
    oyster.add(bot);
    const top = new THREE.Mesh(remoteHoldTopGeo, remoteHoldShellTop);
    top.scale.set(1.1, 0.4, 0.95);
    top.position.set(0, 0.03, 0);
    oyster.add(top);
    return { knife, oyster };
  }

  function hideHold(r: Remote) {
    r.knife.visible = false;
    r.oyster.visible = false;
  }

  function placeHold(r: Remote, kx: number, ky: number, kz: number, ox: number, oy: number, oz: number, showOy: boolean) {
    r.knife.visible = true;
    r.knife.position.set(kx, ky, kz);
    r.knife.rotation.set(0.15, 0.9, 0.2);
    r.oyster.visible = showOy;
    if (showOy) {
      r.oyster.position.set(ox, oy, oz);
      r.oyster.rotation.set(0.2, 0.3, 0);
    }
  }

  const remoteMeatGeo = new THREE.SphereGeometry(0.03, 6, 5);
  remoteMeatGeo.scale(1.35, 0.55, 1);
  const remoteMeatMat = M(0xd8cbb0, { roughness: 0.35, flatShading: true });
  // 遠端臉盆／肉碗共用材質＋幾何：每人一份會在準心第一次掃到時才編譯著色器→卡一下
  const remoteBasinMat = M(0xc84030, { side: THREE.DoubleSide, roughness: 0.55, flatShading: true });
  const remoteBasinFlMat = M(0xa03028, { roughness: 0.65, flatShading: true });
  const remoteBasinOyMat = M(0xc8c2c0, { roughness: 0.8, flatShading: true });
  const remoteBowlMat = M(0x4a8ac0, { side: THREE.DoubleSide, roughness: 0.45, flatShading: true });
  const remoteBowlFlMat = M(0x3a6a98, { roughness: 0.5, flatShading: true });
  const remoteBasinGeo = new THREE.CylinderGeometry(0.2, 0.16, 0.11, 12, 1, true);
  const remoteBasinFlGeo = new THREE.CircleGeometry(0.16, 12);
  const remoteBasinOyGeo = new THREE.SphereGeometry(0.035, 5, 4);
  const remoteBowlWallGeo = new THREE.CylinderGeometry(0.13, 0.1, 0.09, 12, 1, true);
  const remoteBowlFlGeo = new THREE.CircleGeometry(0.1, 12);

  /** 坐下面前：紅臉盆＋裝肉碗（貼蚵堆坡面，renderOrder 高於殼堆） */
  function makeRemoteProps(): { props: THREE.Group; bowlNode: THREE.Object3D; meatRoot: THREE.Group } {
    const props = new THREE.Group();
    props.userData.noMerge = true;
    props.userData.sharedGeoMat = true;
    props.visible = false;
    const markTop = (o: THREE.Object3D) => {
      o.traverse(x => {
        const m = x as THREE.Mesh;
        if (m.isMesh) m.renderOrder = 2;
      });
    };
    // 座椅離堆心 ~1.38；盆／碗再往 -Z（堆心）靠並抬高，像擱在蚵山上
    const basin = new THREE.Mesh(remoteBasinGeo, remoteBasinMat);
    // 臉盆左、裝肉碗右；兩盆間距 ≈ 兩顆蚵殼短邊
    const basinX = -0.28, basinZ = -0.58;
    basin.position.set(basinX, 0.2, basinZ);
    props.add(basin);
    const basinFl = new THREE.Mesh(remoteBasinFlGeo, remoteBasinFlMat);
    basinFl.rotation.x = -Math.PI / 2;
    basinFl.position.set(basinX, 0.145, basinZ);
    props.add(basinFl);
    // 盆裡幾顆殼示意
    for (let i = 0; i < 5; i++) {
      const a = i * 1.1, rr = 0.04 + (i % 3) * 0.02;
      const oy = new THREE.Mesh(remoteBasinOyGeo, remoteBasinOyMat);
      oy.scale.set(1.2, 0.55, 1);
      oy.position.set(basinX + Math.cos(a) * rr, 0.2, basinZ + Math.sin(a) * rr);
      props.add(oy);
    }
    const bowlNode = new THREE.Group();
    const wall = new THREE.Mesh(remoteBowlWallGeo, remoteBowlMat);
    wall.position.y = 0.045;
    bowlNode.add(wall);
    const fl = new THREE.Mesh(remoteBowlFlGeo, remoteBowlFlMat);
    fl.rotation.x = -Math.PI / 2;
    bowlNode.add(fl);
    const meatX = basinX + 0.2 + 0.2 + 0.13; // 盆緣 + 兩短邊 + 肉碗半徑
    bowlNode.position.set(meatX, 0.22, basinZ);
    props.add(bowlNode);
    const meatRoot = new THREE.Group();
    meatRoot.position.set(meatX, 0.3, basinZ);
    props.add(meatRoot);
    markTop(props);
    return { props, bowlNode, meatRoot };
  }
  // 共用臉盆／碗材質進場先暖：否則第一個坐下的人被準心掃到才編譯
  if (opts.warmGpu) {
    try {
      const w = makeRemoteProps();
      w.props.visible = true;
      root.add(w.props);
      opts.warmGpu(w.props);
      root.remove(w.props);
    } catch { /* */ }
  }

  function syncRemoteMeats(r: Remote) {
    const n = Math.min(8, Math.max(0, r.count | 0));
    while (r.meatMeshes.length < n) {
      const m = new THREE.Mesh(remoteMeatGeo, remoteMeatMat);
      const i = r.meatMeshes.length;
      const a = i * 2.3, rr = 0.02 + (i % 4) * 0.015;
      m.position.set(Math.cos(a) * rr, (i % 3) * 0.02, Math.sin(a) * rr);
      r.meatRoot.add(m);
      r.meatMeshes.push(m);
    }
    for (let i = 0; i < r.meatMeshes.length; i++) r.meatMeshes[i].visible = i < n;
  }

  const _head = new THREE.Vector3();
  const _bowl = new THREE.Vector3();

  function headWorld(r: Remote, out = _head) {
    r.rig.head.getWorldPosition(out);
    return out;
  }

  function bowlWorld(r: Remote, out = _bowl) {
    if (r.seated && r.props.visible) {
      r.bowlNode.getWorldPosition(out);
      out.y += 0.06;
      return out;
    }
    const fx = -Math.sin(r.yaw), fz = -Math.cos(r.yaw);
    out.set(r.x + fx * 0.5, r.seated ? 0.52 : 0.7, r.z + fz * 0.5);
    return out;
  }

  /**
   * 臂段沿 +Y；固定 restLen，只跟方向走。
   * 舊版用端點距離去 scale 會在相位切換時橡皮筋忽長忽短。
   */
  function placeArmSeg(seg: THREE.Group, ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    if (!seg) return;
    const base = (seg.userData.restLen as number) || 0.26;
    _hangDir.set(bx - ax, by - ay, bz - az);
    const raw = _hangDir.length();
    if (raw < 1e-6) {
      seg.position.set(ax, ay - base * 0.5, az);
      seg.quaternion.identity();
      seg.scale.set(1, 1, 1);
      return;
    }
    _hangDir.multiplyScalar(1 / raw);
    seg.position.set(ax + _hangDir.x * base * 0.5, ay + _hangDir.y * base * 0.5, az + _hangDir.z * base * 0.5);
    // 與 character.placePlazaArmSeg 同：鎖扭轉，避免近垂直時上臂翻轉
    _hangX.set(1, 0, 0);
    _hangX.addScaledVector(_hangDir, -_hangX.dot(_hangDir));
    if (_hangX.lengthSq() < 1e-8) {
      _hangX.set(0, 0, 1);
      _hangX.addScaledVector(_hangDir, -_hangX.dot(_hangDir));
    }
    _hangX.normalize();
    _hangZ.crossVectors(_hangX, _hangDir).normalize();
    _hangX.crossVectors(_hangDir, _hangZ).normalize();
    _hangMat.makeBasis(_hangX, _hangDir, _hangZ);
    seg.quaternion.setFromRotationMatrix(_hangMat);
    seg.scale.set(1, 1, 1);
  }

  /** 上臂→實際肘→下臂，肘點用上臂固定長，避免兩段脫節／拉長 */
  function placeArmChain(
    upper: THREE.Group, lower: THREE.Group,
    shx: number, shy: number, shz: number,
    elx: number, ely: number, elz: number,
    wrx: number, wry: number, wrz: number,
  ) {
    const uLen = (upper.userData.restLen as number) || 0.26;
    const lLen = (lower.userData.restLen as number) || 0.24;
    _hangDir.set(elx - shx, ely - shy, elz - shz);
    if (_hangDir.lengthSq() < 1e-8) _hangDir.set(0, -1, 0); else _hangDir.normalize();
    const e2x = shx + _hangDir.x * uLen, e2y = shy + _hangDir.y * uLen, e2z = shz + _hangDir.z * uLen;
    placeArmSeg(upper, shx, shy, shz, e2x, e2y, e2z);
    _hangDir.set(wrx - e2x, wry - e2y, wrz - e2z);
    if (_hangDir.lengthSq() < 1e-8) _hangDir.set(0, -1, 0); else _hangDir.normalize();
    placeArmSeg(lower, e2x, e2y, e2z, e2x + _hangDir.x * lLen, e2y + _hangDir.y * lLen, e2z + _hangDir.z * lLen);
  }

  const hangArms = (r: Remote, sit = false) => posePlazaHangArms(r.rig, sit);
  const swingArms = (r: Remote, swing: number) => posePlazaWalkSwingArms(r.rig, swing);

  /** makePlayerAvatar 預設 torso.y=0.92、髖=0.72；勿覆寫成 0 否則頭身壓進腳 */
  const TORSO_Y = 0.92;

  /** 坐下丟殼：右手往前甩（肩→肘→腕連續） */
  function poseThrow(r: Remote) {
    if (!r?.seated || !r.rig?.upperR || !r.rig?.lowerR || !r.rig?.head) return;
    poseSit(r);
    placeArmChain(r.rig.upperR, r.rig.lowerR, 0.22, 0.33, 0, 0.28, 0.26, -0.2, 0.3, 0.22, -0.42);
    r.headWorkX = -0.12;
    hideHold(r);
  }

  function applyHeadLook(r: Remote) {
    if (!r.rig?.head) return;
    // 坐下：lookYaw＝相對座位；走動：lookYaw 多為 0（身體跟 yaw），pitch 第一人稱會同步
    // 抽菸舉手時手臂是照「頭不俯仰」對準嘴；鏡頭俯仰（坐著多半低頭 -0.35）會把嘴往下帶，菸就變成在鼻子前面
    const sk = Math.min(1, Math.max(0, r.smokeK ?? 0));
    r.rig.head.rotation.x = r.headWorkX + r.pitch * 0.85 * (1 - sk);
    r.rig.head.rotation.y = r.lookYaw * (1 - sk);
  }

  function playThrowFx(connId: string) {
    if (!connId) return;
    try {
      let r: Remote | undefined;
      for (const x of remotes.values()) {
        if (x.connId === connId || x.pid === connId || x.key === connId) { r = x; break; }
      }
      if (r && mounts.has(r.connId)) { r.throwT = 0.45; return; }
      if (!r || !r.seated) return;
      r.throwT = 0.55;
      poseThrow(r);
    } catch { /* 遠端已離場／骨架異常時略過甩臂 */ }
  }

  function emojiSpr(t: string, sz = 0.14) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d')!; g.font = '100px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 64, 70);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, depthWrite: false }));
    sp.scale.setScalar(sz);
    return sp;
  }

  /** 對齊工寮 npcHurt：抱頭、頭上貼布／血包、短暫暈眩標 */
  function playNpcHurt(connId: string, opts?: { gore?: boolean }) {
    if (!connId) return;
    let r: Remote | undefined;
    for (const x of remotes.values()) {
      if (x.connId === connId || x.pid === connId || x.key === connId) { r = x; break; }
    }
    if (!r?.isNpc || isAberRemote(r)) return;
    const power = 1;
    r.clutchT = 3 + Math.random() * 2 * power;
    if (r.hurtBump) { try { r.rig.head.remove(r.hurtBump); } catch { /* */ } r.hurtBump = undefined; }
    if (opts?.gore) {
      const bump = new THREE.Mesh(
        new THREE.SphereGeometry(0.04, 8, 6),
        new THREE.MeshLambertMaterial({ color: 0xd86a5a }),
      );
      bump.position.set(0.02, 0.12, 0.03);
      r.rig.head.add(bump);
      r.hurtBump = bump;
    } else {
      const bump = emojiSpr('🩹', 0.14);
      bump.position.set(0.02, 0.12, 0.03);
      r.rig.head.add(bump);
      r.hurtBump = bump;
      const st = emojiSpr('💫', 0.22);
      st.position.set(0, 0.2, 0);
      r.rig.head.add(st);
      window.setTimeout(() => { try { r!.rig.head.remove(st); } catch { /* */ } }, 2500);
    }
    r.hurtBumpT = 20;
    showChat({
      connId: r.connId,
      pid: r.pid,
      nick: r.nick,
      text: (['哎唷喂啊！我的頭！', '要命喔！流血了啦！', '你這孩子！丟我的頭！'] as const)[(Math.random() * 3) | 0],
      hold: 2.8,
    });
  }

  function poseNpcClutch(r: Remote) {
    // 雙手抱頭（對齊工寮 clutch：頭略低、臂上舉）
    r.rig.handL.visible = r.rig.handR.visible = false;
    r.rig.shoulderL.rotation.set(-2.35, 0.15, 0.35);
    r.rig.shoulderR.rotation.set(-2.35, -0.15, -0.35);
    r.rig.head.rotation.x = -0.08;
    r.rig.head.rotation.y *= 0.3;
  }

  const remoteExhales: { fx: CharcoalFireFx; age: number; life: number; yaw: number }[] = [];
  const REMOTE_PUFF_UP = 0.7;
  const REMOTE_PUFF_DOWN = 0.5;
  const REMOTE_PUFF_AWAY = 0.12;
  const REMOTE_PUFF_TIMEOUT_MS = 6000;
  const REMOTE_PUFF_MIN_HOLD_MS = 300;

  function findRemoteForPuff(connId?: string, pid?: string): Remote | undefined {
    if (pid) {
      const byPid = findRemoteByPid(pid);
      if (byPid) return byPid;
    }
    if (connId) {
      for (const x of remotes.values()) {
        if (x.connId === connId || x.key === connId) return x;
      }
    }
    return undefined;
  }

  function clearRemotePuff(r: Remote) {
    r.puff = undefined;
    r.smokeK = 0;
  }

  function applyRemotePuff(opts: { connId?: string; pid?: string; start: boolean; holdMs: number }) {
    const r = findRemoteForPuff(opts.connId, opts.pid);
    if (!r) return;
    const aberOk = isAberRemote(r) && !r.carriedBy && (r.phase || '') !== 'carried' && (r.phase || '') !== 'moon'
      && (r.seated || (r.phase || '') === 'stand');
    if (!(aberOk || (r.seated && isSmokePile(r.pileId)) || boatRider(r))) return;
    const now = performance.now();
    const holdMs = Math.max(0, Math.min(5000, opts.holdMs | 0));
    if (opts.start) {
      r.puff = {
        held: true,
        animT: r.puff?.animT ?? 0,
        awayT: 0,
        holdMs: 0,
        autoEndAt: now + REMOTE_PUFF_TIMEOUT_MS,
        releaseAt: 0,
        exhaled: false,
      };
      return;
    }
    // end
    const animT = r.puff?.animT ?? 1;
    r.puff = {
      held: false,
      animT,
      awayT: 0,
      holdMs,
      autoEndAt: 0,
      releaseAt: holdMs >= REMOTE_PUFF_MIN_HOLD_MS ? now : 0,
      exhaled: holdMs < REMOTE_PUFF_MIN_HOLD_MS,
    };
  }

  function tickAberAshes(r: Remote, cig: { group: THREE.Object3D }, dt: number) {
    type Ash = { tick: (dt: number) => boolean; dispose: () => void };
    const st = ((r as any)._aberAsh ??= { cd: 5 + Math.random() * 4, ashes: [] as Ash[] });
    st.cd -= dt;
    if (st.cd <= 0) {
      st.cd = 6 + Math.random() * 5;
      st.ashes.push(spawnAshSpeck(cig.group, _ashLocal));
    }
    for (let i = st.ashes.length - 1; i >= 0; i--) {
      if (!st.ashes[i].tick(dt)) { st.ashes[i].dispose(); st.ashes.splice(i, 1); }
    }
  }

  /** 吸菸座的阿婆／阿伯：每隔一陣子自己抽一口（純前端，各玩家時間點不同步） */
  function tickNpcAutoPuff(r: Remote) {
    const now = performance.now();
    const st = ((r as any)._npcPuff ??= { next: now + 3000 + Math.random() * 9000, endAt: 0, hold: 0 });
    if (st.endAt) {
      if (now >= st.endAt) {
        st.endAt = 0;
        applyRemotePuff({ connId: r.connId || r.key, start: false, holdMs: st.hold });
        st.next = now + 9000 + Math.random() * 14000;
      }
      return;
    }
    if (now < st.next || r.puff) return;
    st.hold = 1200 + Math.random() * 3800;
    st.endAt = now + st.hold;
    applyRemotePuff({ connId: r.connId || r.key, start: true, holdMs: 0 });
  }

  function spawnRemoteExhale(r: Remote, holdMs: number) {
    if (holdMs < REMOTE_PUFF_MIN_HOLD_MS || !r.rig?.head) return;
    const strength = Math.min(1, holdMs / 5000);
    const sc = 0.35 + strength * 1.15;
    const gold = !r.isNpc && parseCosmetics(r.cosmetics).goldSmoke;
    const fx = makeExhalePuff({ scale: sc, count: Math.round(6 + strength * 8), seed: 6100 + Math.floor(Math.random() * 4000), reach: strength, tint: gold ? GOLD_SMOKE_TINT : undefined });
    r.rig.head.updateMatrixWorld(true);
    const mouth = r.rig.head.localToWorld(_mouthLocal.set(0, -0.08, -0.16));
    const yaw = r.rig.outer.rotation.y;
    fx.group.position.copy(mouth);
    fx.group.rotation.y = yaw;
    root.add(fx.group);
    remoteExhales.push({ fx, age: 0, life: 3.6, yaw });
  }

  function isAberRemote(r: { pid?: string; nick?: string; isNpc?: boolean }) {
    return !!r.isNpc && isPlazaAber(r);
  }
  function aberLeisureSmoke(r: Remote) {
    return isAberRemote(r) && r.seated && (isLeisurePile(r.pileId) || (r.phase || '') === 'smoke' || (r.phase || '') === 'rest');
  }
  function aberMouthSmoke(r: Remote) {
    if (!isAberRemote(r)) return false;
    if (r.carriedBy || (r.phase || '') === 'carried' || (r.phase || '') === 'moon') return false;
    if (aberLeisureSmoke(r)) return false;
    return !!r.seated || (r.phase || '') === 'stand';
  }
  function tickRemotePuff(r: Remote, dt: number) {
    const pf = r.puff;
    if (!pf) return;
    const onBoat = boatRider(r);
    const leisure = (r.seated && isSmokePile(r.pileId)) || aberLeisureSmoke(r) || onBoat;
    const mouth = !onBoat && aberMouthSmoke(r);
    if (!leisure && !mouth) { clearRemotePuff(r); return; }
    const now = performance.now();
    if (pf.held && pf.autoEndAt && now >= pf.autoEndAt) {
      // 缺 end：逾時自動放下（不吐煙）
      pf.held = false;
      pf.releaseAt = 0;
      pf.exhaled = true;
      pf.autoEndAt = 0;
    }
    if (pf.held) {
      pf.animT = Math.min(1, pf.animT + dt / REMOTE_PUFF_UP);
      pf.awayT = Math.max(0, pf.awayT - dt / 0.2);
    } else {
      pf.animT = Math.max(0, pf.animT - dt / REMOTE_PUFF_DOWN);
      pf.awayT = pf.animT > 0 ? Math.min(1, pf.awayT + dt / REMOTE_PUFF_AWAY) : 0;
    }
    if (pf.releaseAt && !pf.exhaled && now - pf.releaseAt >= 1000) {
      pf.exhaled = true;
      pf.releaseAt = 0;
      spawnRemoteExhale(r, pf.holdMs);
    }
    const inhale = pf.held && pf.animT >= 0.98 ? 1 : (pf.held && pf.animT > 0.7 ? (pf.animT - 0.7) / 0.3 : 0);
    if (onBoat) {
      // 船上：姿勢交給 poseRider（同一套坐姿抽菸），這裡只記進度
      const rj = r as any;
      rj._boatSmoke = { puffK: easeSmokePuff(pf.animT), inhale, away: pf.awayT };
      r.smokeK = easeSmokePuff(easeSmokePuff(pf.animT));
    } else if (leisure) {
      posePlazaSmokeSit(r.rig, {
        puffK: easeSmokePuff(pf.animT),
        inhale,
        away: pf.awayT,
      });
      // 與 posePlazaSmokeSit 內手的進度同一條曲線
      r.smokeK = easeSmokePuff(easeSmokePuff(pf.animT));
      r.headWorkX = r.rig.head.rotation.x;
      r.knife.visible = false;
      r.oyster.visible = false;
    }
    if (!pf.held && (mouth || (pf.animT <= 0.001 && pf.awayT <= 0.001)) && pf.exhaled) clearRemotePuff(r);
  }

  function tickRemoteExhales(dt: number) {
    for (let i = remoteExhales.length - 1; i >= 0; i--) {
      const e = remoteExhales[i];
      e.age += dt;
      e.fx.tick(performance.now() * 0.001, dt);
      if (e.age >= e.life) {
        try { e.fx.group.parent?.remove(e.fx.group); } catch { /* */ }
        e.fx.dispose();
        remoteExhales.splice(i, 1);
      }
    }
  }

  /** 坐下：大腿貼椅面、小腿下垂；略後仰離蚵堆 */
  function poseSit(r: Remote) { posePlazaSit(r.rig); }
  function poseStand(r: Remote) { posePlazaStand(r.rig); }

  function applyActionPose(r: Remote) {
    try {
    if ((r.clutchT ?? 0) > 0 && r.isNpc) {
      if (r.seated) poseSit(r); else poseStand(r);
      poseNpcClutch(r);
      hideHold(r);
      r.headWorkX = -0.08;
      return;
    }
    if (r.throwT > 0) { poseThrow(r); applyHeadLook(r); return; }
    if (r.umb) { poseUmb(r); applyHeadLook(r); return; }
    const ph = (r.phase || '').toLowerCase();
    if (r.carriedBy || ph === 'carried') {
      posePlazaCarried(r.rig);
      hideHold(r);
      r.headWorkX = 0.1;
      (r as any)._loco = 'carried';
      applyHeadLook(r);
      return;
    }
    if (anyoneCarriedBy(r.connId) && !r.seated) {
      posePlazaCarryHold(r.rig);
      hideHold(r);
      r.headWorkX = 0;
      applyHeadLook(r);
      return;
    }
    if (r.seated && isMgPile(r.pileId)) {
      // 機關槍：站姿操作，槍管跟 look／pitch
      poseStand(r);
      r.rig.root.position.y = 0;
      hideHold(r);
      r.headWorkX = 0;
      (r as any)._loco = 'mg';
      const mount = mgMounts[Math.max(0, r.slot)] ?? mgMounts[0];
      if (mount) aimMgMount(mount, r.lookYaw || 0, r.pitch || 0);
      applyHeadLook(r);
      return;
    }
    if (r.seated) {
      poseSit(r);
      (r as any)._loco = (ph === 'smoke' || isSmokePile(r.pileId)) ? 'smoke' : 'sit';
      if ((ph === 'rest' || isRestPile(r.pileId)) && !isAberRemote(r)) {
        // 樸子腳門口純坐：雙手自然垂放，無刀無蚵
        r.knife.visible = false;
        r.oyster.visible = false;
        r.headWorkX = 0;
      } else if (ph === 'smoke' || isSmokePile(r.pileId) || (isAberRemote(r) && (ph === 'rest' || isRestPile(r.pileId)))) {
        // 抽烟 idle：右手近嘴、無刀無蚵；進行中的抽一口由 tickRemotePuff 驅動
        if (!r.puff) posePlazaSmokeSit(r.rig);
        r.knife.visible = false;
        r.oyster.visible = false;
        r.headWorkX = -0.04;
      } else if (ph === 'twist' || ph === 'pry') {
        // 左手握蚵、右手持刀撬
        placeArmChain(r.rig.upperL, r.rig.lowerL, -0.22, 0.33, 0, -0.14, 0.26, -0.26, -0.08, 0.2, -0.4);
        placeArmChain(r.rig.upperR, r.rig.lowerR, 0.22, 0.33, 0, 0.16, 0.24, -0.22, 0.02, 0.18, -0.38);
        placeHold(r, 0.02, 0.12, -0.38, -0.08, 0.14, -0.4, true);
        r.headWorkX = 0.12;
      } else if (ph === 'seam') {
        placeArmChain(r.rig.upperL, r.rig.lowerL, -0.22, 0.33, 0, -0.14, 0.26, -0.24, -0.08, 0.2, -0.38);
        placeArmChain(r.rig.upperR, r.rig.lowerR, 0.22, 0.33, 0, 0.14, 0.24, -0.2, 0.0, 0.18, -0.36);
        placeHold(r, 0.0, 0.12, -0.36, -0.08, 0.14, -0.38, true);
        r.headWorkX = 0.1;
      } else if (ph === 'grillplace' || ph === 'grillflip' || ph === 'grilltake') {
        // 烤蚵：伸手往烤網放／掀／取
        placeArmChain(r.rig.upperL, r.rig.lowerL, -0.22, 0.33, 0, -0.12, 0.24, -0.32, -0.06, 0.18, -0.48);
        placeArmChain(r.rig.upperR, r.rig.lowerR, 0.22, 0.33, 0, 0.12, 0.24, -0.28, 0.06, 0.18, -0.44);
        placeHold(r, 0.0, 0.1, -0.46, -0.06, 0.12, -0.48, ph !== 'grilltake');
        r.knife.visible = false;
        r.headWorkX = 0.14;
      } else if (ph === 'grillcook') {
        // 等烤開：蚵在烤網上，雙手擱桌邊
        placeArmChain(r.rig.upperL, r.rig.lowerL, -0.22, 0.33, 0, -0.2, 0.22, -0.18, -0.18, 0.16, -0.28);
        placeArmChain(r.rig.upperR, r.rig.lowerR, 0.22, 0.33, 0, 0.2, 0.22, -0.18, 0.18, 0.16, -0.28);
        r.knife.visible = false;
        r.oyster.visible = true;
        r.oyster.position.set(0, 0.02, -0.55);
        r.oyster.rotation.set(0.15, 0.2, 0);
        r.headWorkX = 0.18;
      } else if (ph === 'aim' || ph === 'toss') {
        // 左手托肉／蚵往前：手腕往下收到腰前（舊值腕 0.22 幾乎與肩同高，左臂看起來水平僵直伸出）
        placeArmChain(r.rig.upperL, r.rig.lowerL, -0.22, 0.33, 0, -0.18, 0.22, -0.24, -0.12, 0.12, -0.4);
        placeArmChain(r.rig.upperR, r.rig.lowerR, 0.22, 0.33, 0, 0.2, 0.28, -0.12, 0.18, 0.18, -0.28);
        placeHold(r, 0.18, 0.12, -0.28, -0.12, 0.06, -0.4, true);
        r.headWorkX = -0.05;
      } else if (ph === 'throwaim') {
        // 準星瞄到人：左手高舉拿殼，全場可見要丟
        placeArmChain(r.rig.upperL, r.rig.lowerL, -0.22, 0.33, 0, -0.24, 0.54, -0.16, -0.18, 0.68, -0.3);
        placeArmChain(r.rig.upperR, r.rig.lowerR, 0.22, 0.33, 0, 0.16, 0.2, -0.08, 0.14, 0.12, -0.2);
        r.knife.visible = false;
        r.oyster.visible = true;
        r.oyster.position.set(-0.18, 0.6, -0.32);
        r.oyster.rotation.set(0.45, -0.25, 0.35);
        r.headWorkX = -0.16;
      } else if (ph === 'empty') {
        // 空手殼：右手持殼要丟
        placeArmChain(r.rig.upperL, r.rig.lowerL, -0.22, 0.33, 0, -0.2, 0.28, -0.1, -0.18, 0.16, -0.22);
        placeArmChain(r.rig.upperR, r.rig.lowerR, 0.22, 0.33, 0, 0.2, 0.3, -0.22, 0.16, 0.24, -0.4);
        placeHold(r, 0.16, 0.18, -0.4, 0, 0, 0, false);
        r.oyster.visible = true;
        r.oyster.position.set(0.16, 0.2, -0.42);
        r.headWorkX = -0.08;
      } else if (ph === 'scoop' || ph === 'pick') {
        placeArmChain(r.rig.upperL, r.rig.lowerL, -0.22, 0.33, 0, -0.18, 0.22, -0.22, -0.14, 0.14, -0.36);
        placeArmChain(r.rig.upperR, r.rig.lowerR, 0.22, 0.33, 0, 0.18, 0.22, -0.18, 0.14, 0.14, -0.32);
        placeHold(r, 0.14, 0.08, -0.32, 0, 0, 0, false);
        r.headWorkX = 0.08;
      } else if (ph === 'crab') {
        placeArmChain(r.rig.upperL, r.rig.lowerL, -0.22, 0.33, 0, -0.12, 0.28, -0.2, -0.06, 0.24, -0.34);
        placeArmChain(r.rig.upperR, r.rig.lowerR, 0.22, 0.33, 0, 0.12, 0.28, -0.2, 0.06, 0.24, -0.34);
        placeHold(r, 0.06, 0.18, -0.34, -0.06, 0.18, -0.34, true);
        r.headWorkX = 0.15;
      } else {
        // busy／其他：刀具在側、暫無蚵
        placeHold(r, 0.2, 0.12, -0.22, 0, 0, 0, false);
        r.headWorkX = 0.04;
      }
      // 烤位不拿剝蚵刀（含 pick／aim／empty）
      if (pileIsGrill(r.pileId)) r.knife.visible = false;
    } else {
      // 走動中勿每次 Sync 都 poseStand：會把腿／走路相位洗成站姿，遠端看起來像滑行
      const loco = (r as any)._loco as string | undefined;
      const phL = (r.phase || '').toLowerCase();
      // 只在離開坐／菸／飛彈後重置站姿；勿看 root.y（走路 bob 也會抬髖）
      const needStand = !!(r as any)._stoodUp || loco === 'sit' || loco === 'smoke' || loco === 'moon' || loco === 'carried';
      if (needStand) {
        poseStand(r);
        (r as any)._stoodUp = false;
      }
      hideHold(r);
      r.headWorkX = 0;
      (r as any)._loco = phL === 'jump' ? 'jump' : (phL === 'moon' ? 'moon' : 'walk');
    }
    applyHeadLook(r);
    } finally {
      if (r.isNpc && !isAberRemote(r)) applyAmaAppearance(r.rig);
    }
  }

  function findRemoteByPid(pid: string): Remote | undefined {
    const direct = remotes.get(pid);
    if (direct) return direct;
    for (const [k, r] of remotes) {
      if (r.pid === pid || r.key === pid) {
        if (k !== pid) {
          remotes.delete(k);
          r.key = pid;
          remotes.set(pid, r);
        }
        return r;
      }
    }
    return undefined;
  }

  function ensure(p: PlazaPlayer, selfPid: string): Remote | null {
    if (!p || !p.pid || p.pid === selfPid) return null;
    const pid = p.pid;
    // 休閒場景：不顯示阿婆／阿伯等 NPC
    if (leisureHideNpc && (p.isNpc || pid.startsWith('npc-'))) {
      const old = findRemoteByPid(pid);
      if (old) destroyRemote(old);
      return null;
    }
    // 已移除的蚵堆（舊版伺服器仍會送那堆的阿婆）：不畫、清掉殘留
    if ((p.isNpc || pid.startsWith('npc-')) && p.pileId != null && pileIsRemoved(p.pileId)) {
      const old = findRemoteByPid(pid);
      if (old) destroyRemote(old);
      return null;
    }
    // 以 pid 為唯一 key；掃掉同 pid 的舊 connId key／重複分身
    const direct = remotes.get(pid);
    let r = direct ?? findRemoteByPid(pid);
    if (!r && p.connId) {
      const legacy = remotes.get(p.connId);
      if (legacy) {
        remotes.delete(p.connId);
        legacy.key = pid;
        legacy.pid = pid;
        remotes.set(pid, legacy);
        r = legacy;
      }
    }
    // 再建新模型前，清掉同 pid 殘留（避免 Map 裡一具、場景裡多具）
    // 常見路徑（Map 直接命中）不掃全部，免得每個 Pose 都 O(n)；殘留分身由 syncRoster 收
    if (r && r !== direct) {
      for (const x of remotes.values()) {
        if (x !== r && x.pid === pid) destroyRemote(x);
      }
    }
    if (!r) {
      const isNpc = !!(p.isNpc || pid.startsWith('npc-'));
      const aber = isNpc && isPlazaAber(p);
      const look = hashLook(pid, isNpc);
      const rig = makePlayerAvatar(aber ? { shirt: 0x4a6a8a, hair: 0x8a8a8a, pants: 0x3a3a48 } : look, M, add, LO, isNpc, true);
      if (isNpc) {
        if (aber) dressPlazaAber(rig);
        else {
          dressPlazaAma(rig, pickAmaLook(pid), pid);
          applyAmaAppearance(rig);
        }
      } else {
        applyOutfitToRig(rig, normalizeOutfitIds({
          hair: p.hair, head: p.head, hand: p.hand, body: p.body, legs: p.legs, feet: p.feet,
        }));
        setRigPlayerTag(rig, p.tag);
      }
      root.add(rig.outer);
      rig.outer.userData.skipTpOcclude = true; // 遠端角色不參與鏡頭透視淡化
      rig.outer.userData.keepInFog = true; // 廣場地景霧裁時仍保留（外海近處船友）
      const x = p.x ?? 0, z = p.z ?? 0, yaw = p.yaw ?? 0;
      rig.outer.scale.setScalar(isNpc && !aber ? AMA_SCALE : AVATAR_SCALE);
      const umbMesh = makeRemoteUmb();
      const { props, bowlNode, meatRoot } = makeRemoteProps();
      const { knife, oyster } = makeRemoteHold();
      rig.outer.add(umbMesh);
      rig.outer.add(props);
      rig.torso.add(knife);
      rig.torso.add(oyster);
      // Joined 常帶 (0,0)；未入座時先藏，等第一次可信座標再顯示
      const awaitingPose = !p.seated && Math.hypot(x, z) < 0.2;
      r = {
        key: pid, connId: p.connId || '', pid, rig,
        tag: ensureTag(isNpc ? (p.nick || (aber ? '阿伯' : '阿婆')) : plazaDisplayName(p.nick, p.tag), isNpc), bubble: ensureBubble(isNpc), bubUntil: 0,
        pileId: p.pileId, slot: p.slot, phase: p.phase, count: p.count, nick: p.nick || (isNpc ? (aber ? '阿伯' : '阿婆') : '剝蚵人'),
        numTag: isNpc ? '' : (p.tag || '').replace(/^#/, ''),
        seated: !!p.seated, moving: !!p.moving, umb: !!p.umb, umbMesh,
        props, bowlNode, meatRoot, meatMeshes: [], knife, oyster,
        tx: x, tz: z, tyaw: yaw, x, z, yaw, bob: 0, throwT: 0,
        tLookYaw: 0, lookYaw: 0, tPitch: 0, pitch: 0, headWorkX: 0,
        awaitingPose,
        isNpc,
        carriedBy: p.carriedBy || '',
        cosmetics: p.cosmetics || '',
        grudge: isNpc ? (p.grudge ?? 0) : 0,
      };
      remotes.set(pid, r);
      r.props.visible = r.seated && !isLeisurePile(r.pileId);
      if (r.seated && !isLeisurePile(r.pileId)) syncRemoteMeats(r);
      hangArms(r, r.seated);
      if (awaitingPose) { rig.outer.visible = false; r.tag.sprite.visible = false; }
      // visible=false 的臉盆／人 compile 會跳過 → 強制打開預熱，避免準心第一次瞄到才卡
      // 人已多時跳過：連續 warmGpu 會讓進場瞬間卡死
      if (opts.warmGpu && remotes.size < REMOTE_CROWD_SOFT) {
        const wasOuter = rig.outer.visible;
        const wasProps = r.props.visible;
        const wasTag = r.tag.sprite.visible;
        rig.outer.visible = true;
        r.props.visible = true;
        r.tag.sprite.visible = true;
        try { opts.warmGpu(rig.outer); } catch { /* */ }
        rig.outer.visible = wasOuter;
        r.props.visible = wasProps;
        r.tag.sprite.visible = wasTag;
        if (awaitingPose) { rig.outer.visible = false; r.tag.sprite.visible = false; }
      }
    }
    if (p.connId) r.connId = p.connId;
    return r;
  }

  /** 遠距簡化：藏臉盆／手上刀蚵／服飾細節；回近距再還原（只在檔位變化時走一次） */
  function applyRemoteLod(r: Remote, cheap: boolean) {
    const rj = r as any;
    if (cheap) {
      if (r.props.visible) r.props.visible = false;
      if (r.knife.visible) r.knife.visible = false;
      if (r.oyster.visible) r.oyster.visible = false;
    }
    if (!!rj._lodCheap === cheap) return;
    rj._lodCheap = cheap;
    setOutfitDetailVisible(r.rig, !cheap);
    if (!cheap) {
      r.props.visible = r.seated && !isLeisurePile(r.pileId);
      applyActionPose(r);
    }
  }

  let suppressOcc = false;
  function applyPose(p: PlazaPlayer, selfPid: string) {
    const r = ensure(p, selfPid); if (!r) return;
    const rj = r as any;
    const fresh = !rj._seen; rj._seen = true;
    const wasSeated = r.seated;
    const prevPile = r.pileId, prevSlot = r.slot;
    r.pileId = p.pileId; r.slot = p.slot; r.phase = p.phase || r.phase; r.count = p.count ?? r.count;
    r.seated = !!p.seated; r.moving = !!p.moving;
    const wasCarried = !!r.carriedBy;
    r.carriedBy = p.carriedBy || '';
    if (wasSeated && !r.seated) { (r as any)._stoodUp = true; clearRemotePuff(r); }
    if (wasCarried && !r.carriedBy) (r as any)._stoodUp = true;
    r.umb = !!p.umb;
    if (r.isNpc && p.grudge != null) r.grudge = p.grudge;
    // 伺服器 phase=clutch：對齊工寮抱頭（可偷）；本機 playNpcHurt 已設則保留較長倒數
    if (r.isNpc) {
      if ((r.phase || '').toLowerCase() === 'clutch') {
        if ((r.clutchT ?? 0) < 0.4) r.clutchT = Math.max(r.clutchT ?? 0, 3.2);
      } else if ((r.clutchT ?? 0) > 0 && (r.phase || '').toLowerCase() !== 'clutch') {
        // 伺服器已結束抱頭：縮短剩餘，下一幀可恢復剝蚵姿
        r.clutchT = Math.min(r.clutchT ?? 0, 0.15);
      }
    }
    r.tLookYaw = Number.isFinite(p.lookYaw) ? Math.max(-1.6, Math.min(1.6, p.lookYaw!)) : 0;
    r.tPitch = Number.isFinite(p.pitch) ? Math.max(-1.4, Math.min(0.85, p.pitch!)) : 0;
    // 走動時身體已朝 yaw；頭左右相對量通常為 0（由傳送端決定是否鎖 pitch）
    r.umbMesh.visible = r.umb;
    if (r.umb) layoutRemoteUmb(r.umbMesh, r.seated);
    r.props.visible = r.seated && !isLeisurePile(r.pileId);
    if (r.seated && !isLeisurePile(r.pileId)) syncRemoteMeats(r);
    if (p.nick && p.nick !== r.nick) r.nick = p.nick;
    if (p.isNpc != null) r.isNpc = !!p.isNpc;
    if (!r.isNpc && p.tag) {
      r.numTag = String(p.tag).replace(/^#/, '');
      if ((r.rig.outer.userData.playerTag as string) !== r.numTag) setRigPlayerTag(r.rig, r.numTag);
    }
    {
      const label = r.isNpc ? r.nick : plazaDisplayName(r.nick, r.numTag);
      r.tag.setText(r.seated && !isLeisurePile(r.pileId) ? `${label} · ${r.count}` : label);
    }
    if (!r.isNpc && p.cosmetics !== undefined) r.cosmetics = p.cosmetics || '';
    if (rj._cosStr !== r.cosmetics || !rj._cos) { rj._cosStr = r.cosmetics; rj._cos = parseCosmetics(r.cosmetics); }
    const cos = rj._cos as ReturnType<typeof parseCosmetics>;
    r.tag.setNameFrame(!r.isNpc && cos.nameFrame);
    {
      const cushOn = !r.isNpc && r.seated && cos.cushion;
      const ck = `${cushOn ? 1 : 0}|${r.pileId}|${r.slot}`;
      if (rj._cushK !== ck) { rj._cushK = ck; syncCushion(r.pid || r.key, cushOn, r.pileId, r.slot); }
    }
    // 寵物：掛／拆到遠端右肩；NPC 不帶寵物
    syncRemotePet(r, r.isNpc ? '' : cos.pet);
    if (r.carriedBy) {
      r.seated = false;
      r.pileId = -1;
      r.slot = -1;
      if (typeof p.x === 'number') r.tx = p.x;
      if (typeof p.z === 'number') r.tz = p.z;
      if (typeof p.yaw === 'number') r.tyaw = p.yaw;
      snapRemoteIfFar(r, 6);
      revealRemoteIfReady(r);
    } else if (r.seated && p.pileId >= 0) {
      const pose = seatPose(p.pileId, p.slot);
      r.tx = pose.pos.x; r.tz = pose.pos.z; r.tyaw = pose.yaw;
      r.x = pose.pos.x; r.z = pose.pos.z; r.yaw = pose.yaw;
      if ((r as any)._wh) (r as any)._wh.n = 0; (r as any)._walkOn = false;
    } else {
      // 剛站起：若封包座標異常（0,0 或離座位太遠），先站在椅後再跟 Sync
      if (wasSeated && prevPile >= 0) {
        const pose = seatPose(prevPile, prevSlot);
        const standX = pose.pos.x + Math.sin(pose.yaw) * 0.55;
        const standZ = pose.pos.z + Math.cos(pose.yaw) * 0.55;
        const nx = typeof p.x === 'number' ? p.x : standX;
        const nz = typeof p.z === 'number' ? p.z : standZ;
        const far = Math.hypot(nx - pose.pos.x, nz - pose.pos.z) > 3.5;
        r.x = r.tx = far ? standX : nx;
        r.z = r.tz = far ? standZ : nz;
        r.yaw = r.tyaw = typeof p.yaw === 'number' && !far ? p.yaw : pose.yaw;
      } else {
        if (typeof p.x === 'number') r.tx = p.x;
        if (typeof p.z === 'number') r.tz = p.z;
        if (typeof p.yaw === 'number') r.tyaw = p.yaw;
        // 進場／瞬移：目標離現況太遠就直接貼上，避免從 (0,0) 高速滑行
        snapRemoteIfFar(r);
        revealRemoteIfReady(r);
      }
    }
    if (r.seated && r.awaitingPose) revealRemoteIfReady(r);
    const rawOutfit = r.isNpc ? '' : `${p.hair}|${p.head}|${p.hand}|${p.body}|${p.legs}|${p.feet}`;
    if (!r.isNpc && rj._rawOutfit !== rawOutfit) {
      rj._rawOutfit = rawOutfit;
      const next = normalizeOutfitIds({
        hair: p.hair, head: p.head, hand: p.hand, body: p.body, legs: p.legs, feet: p.feet,
      });
      if (r.rig.outfitKey !== outfitKey(next)) {
        applyOutfitToRig(r.rig, next);
        if ((r as any)._lodCheap) setOutfitDetailVisible(r.rig, false);
      }
    }
    applyActionPose(r);
    // 座位有變才重畫椅墊佔用（以前每個 Pose 都重畫全部椅子）
    if (!suppressOcc && (fresh || wasSeated !== r.seated || prevPile !== r.pileId || prevSlot !== r.slot)) paintOcc();
  }

  /** 批次走動：比 applyPose 輕很多（不碰服飾、寵物、椅墊、椅子佔用） */
  function applyMove(pid: string, m: PlazaMove): boolean {
    const r = remotes.get(pid);
    if (!r) return false;
    const prevPhase = r.phase, prevUmb = r.umb, prevCount = r.count;
    if (m.phase) r.phase = m.phase;
    r.count = m.count;
    r.moving = !r.seated && m.moving;
    r.umb = m.umb;
    r.tLookYaw = Number.isFinite(m.lookYaw) ? Math.max(-1.6, Math.min(1.6, m.lookYaw)) : 0;
    r.tPitch = Number.isFinite(m.pitch) ? Math.max(-1.4, Math.min(0.85, m.pitch)) : 0;
    if (r.isNpc) {
      if ((r.phase || '').toLowerCase() === 'clutch') {
        if ((r.clutchT ?? 0) < 0.4) r.clutchT = Math.max(r.clutchT ?? 0, 3.2);
      } else if ((r.clutchT ?? 0) > 0 && prevPhase === 'clutch' && (r.phase || '').toLowerCase() !== 'clutch') {
        r.clutchT = Math.min(r.clutchT ?? 0, 0.15);
      }
    }
    if (r.umb !== prevUmb) {
      r.umbMesh.visible = r.umb;
      if (r.umb) layoutRemoteUmb(r.umbMesh, r.seated);
    }
    if (r.count !== prevCount) {
      if (r.seated && !isLeisurePile(r.pileId)) syncRemoteMeats(r);
      const label = r.isNpc ? r.nick : plazaDisplayName(r.nick, r.numTag);
      r.tag.setText(r.seated && !isLeisurePile(r.pileId) ? `${label} · ${r.count}` : label);
    }
    if (!r.carriedBy && !r.seated) {
      r.tx = m.x; r.tz = m.z; r.tyaw = m.yaw;
      snapRemoteIfFar(r);
      revealRemoteIfReady(r);
    }
    if (r.phase !== prevPhase || r.umb !== prevUmb) applyActionPose(r);
    return true;
  }

  /** 距離過大視為瞬移（新進廣場、重連），不走插值 */
  function snapRemoteIfFar(r: Remote, maxDist = 2.8) {
    if (Math.hypot(r.tx - r.x, r.tz - r.z) <= maxDist) return;
    r.x = r.tx; r.z = r.tz; r.yaw = r.tyaw;
  }

  function revealRemoteIfReady(r: Remote) {
    if (!r.awaitingPose) return;
    // 已入座，或座標離開原點附近 → 可視
    if (!r.seated && Math.hypot(r.tx, r.tz) < 0.2) return;
    r.x = r.tx; r.z = r.tz; r.yaw = r.tyaw;
    r.awaitingPose = false;
    r.rig.outer.visible = true;
    r.tag.sprite.visible = true;
  }

  function upsert(p: PlazaPlayer, selfPid: string) { applyPose(p, selfPid); }

  /** 遠端寵物：依 petId 掛／拆模型到 rig.shoulderR */
  function syncRemotePet(r: Remote, petId: string) {
    if (raceArena) petId = '';
    const curId: string = (r as any)._petId ?? '';
    const curMesh: THREE.Group | undefined = (r as any)._petMesh;
    if (curId === petId) return;
    if (curMesh) { r.rig.shoulderR?.remove(curMesh); (r as any)._petMesh = undefined; }
    (r as any)._petId = petId;
    if (!petId) return;
    let mesh: THREE.Group | null = null;
    mesh = makePet(petId);
    if (!mesh) return;
    mesh.scale.setScalar(petWorldScale(petId));
    // 掛到 outer（自然跟著玩家 x/z/yaw），再由 updateRemotePet 控制 local 位置
    r.rig.outer.add(mesh);
    mesh.userData.petId = petId;
    (r as any)._petMesh = mesh;
    (r as any)._petBob = 0;
  }

  /** 遠端寵物逐幀：躺=右側同躺；坐=頭頂；站／走=身後（真的在走才彈跳） */
  function updateRemotePet(r: Remote, dt: number) {
    const mesh = (r as any)._petMesh as THREE.Group | undefined;
    if (!mesh) return;
    // 機關槍座：不顯示寵物
    if (r.seated && isMgPile(r.pileId)) { mesh.visible = false; return; }
    mesh.visible = true;
    // 游泳：寵物站在背上（自由式）／頭頂（踩水）；外框已前趴 rx，寵物轉回直立、面向游的方向
    const sm = mounts.size ? mounts.get(r.connId) : undefined;
    if (sm && sm.pose === 'swim') {
      const k = sm.swim ?? 0, sp = swimPetSpot(k, !!mesh.userData.groundPet);
      mesh.position.set(0, sp.y, sp.z);
      mesh.rotation.set(-r.rig.outer.rotation.x, 0, 0);
      if (mesh.userData.groundPet) tickPetAnim(mesh, { walk: false, speed: 0, sleep: false, dt });
      return;
    }
    const seated = !!r.seated;
    const lying = !seated && (r.phase === 'lie');
    const moving = !seated && !lying && !!(r as any)._walkOn;
    const bob0 = (r as any)._petBob ?? 0;
    const bob = bob0 + dt * (moving ? 7 : 2.2);
    (r as any)._petBob = bob;
    const groundPet = !!mesh.userData.groundPet;
    if (groundPet) {
      // 阿康／阿珀／阿妹貼地：走在身後偏右，坐在肉碗右前方，躺在椅子右側；不跟著玩家躺平、也不跳
      if (lying) {
        // outer 已躺平：local +X＝右手、local -Z＝朝上。反轉 x 讓阿康站直貼地，不要跟著躺
        mesh.position.set(0.5, 0, 0.16);
        mesh.rotation.set(-Math.PI / 2, 0, 0);
      } else if (seated) {
        // 與本機相同：坐在肉碗右前方、膝蓋旁（不擋臉盆／碗）
        const spot = seatedGroundPetSpot({
          seat: { x: 0, z: 0 },
          yaw: 0,
          bowl: REMOTE_SEATED_BOWL,
          basin: REMOTE_SEATED_BASIN,
        });
        mesh.position.set(spot.x, 0, spot.z);
        mesh.rotation.set(0, spot.yaw, 0);
      } else {
        const targetDist = moving ? 0.85 : 0.45;
        const curDist = (r as any)._petDist ?? targetDist;
        const nextDist = curDist + (targetDist - curDist) * 0.08;
        (r as any)._petDist = nextDist;
        mesh.position.set(0.28, 0, nextDist);
        mesh.rotation.set(0, 0, 0);
      }
      tickPetAnim(mesh, { walk: moving && !seated && !lying, speed: moving ? 2 : 0, sleep: false, dt });
      return;
    }
    if (lying) {
      // 躺姿：mesh 是 outer 的 child。outer 已 R_y(bodyYaw)*R_x(π/2)：
      //   outer local +X → 世界右手邊；outer local -Z → 世界 +Y（上）
      // pet 自動繼承 outer 旋轉 → pet 臉 (local -Z) 指向世界 +Y（朝天），pet 頭 (local +Y) 指玩家頭方向 ✓
      // 位置：右手邊 x=0.4、略離地（outer 本身 lying 時 y=+0.16；再給 z=+0.07 將 pet 下壓貼地）
      mesh.position.set(0.4, 0, 0.07);
      mesh.rotation.set(0, 0, 0);
    } else if (seated) {
      // 髮蓋頂 ≈ y=1.44（坐姿 root.y=-0.16）；z=-0.1 往臉前靠
      // 戴帽子要再抬 headTopLift 量，否則被帽頂擋到
      // outfitKey = hair|head|hand|body|legs|feet
      const headId = (r.rig.outfitKey ?? '').split('|')[1] ?? '';
      const hatLift = headTopLift(headId);
      mesh.position.set(0, 1.44 + hatLift + Math.sin(bob) * 0.015, -0.1);
      mesh.rotation.set(0, 0, 0);
    } else {
      // 站著／走動都在身後貼地；彈跳只在實際位移時才加；靜止時湊近
      const y = moving ? Math.abs(Math.sin(bob)) * 0.2 : Math.sin(bob) * 0.008;
      const targetDist = moving ? 1.0 : 0.4;
      const curDist = (r as any)._petDist ?? targetDist;
      const nextDist = curDist + (targetDist - curDist) * 0.08;
      (r as any)._petDist = nextDist;
      mesh.position.set(0, y, nextDist);
      mesh.rotation.set(0, 0, 0);
    }
  }

  function destroyRemote(r: Remote) {
    try { (r as any)._apoPunchStop?.(); } catch { /* */ }
    (r as any)._apoPunchStop = undefined;
    if (r.cigSmoke) { root.remove(r.cigSmoke.group); r.cigSmoke.dispose(); r.cigSmoke = undefined; }
    syncCushion(r.pid || r.key, false, -1, -1);
    syncRemotePet(r, '');
    const petBub = (r as any)._petBub as ReturnType<typeof ensureBubble> | undefined;
    if (petBub) { try { root.remove(petBub.sprite); petBub.dispose(); } catch { /* */ } (r as any)._petBub = undefined; }
    clearPlazaSmokeCig(r.rig);
    const ashes = (r as any)._aberAsh?.ashes as { dispose: () => void }[] | undefined;
    if (ashes) for (const a of ashes) { try { a.dispose(); } catch { /* */ } }
    { const bs = (r as any)._fishBadge as THREE.Sprite | undefined; if (bs) { bs.removeFromParent(); (r as any)._fishBadge = undefined; } }
    root.remove(r.rig.outer); r.tag.dispose(); r.bubble.dispose();
    // 只刪「指向同一具模型」的 key，避免誤刪同 pid 的另一筆
    for (const [k, x] of [...remotes]) {
      if (x === r) remotes.delete(k);
    }
  }

  function remove(p: PlazaPlayer) {
    const byPid = p.pid ? findRemoteByPid(p.pid) : undefined;
    const r = byPid
      || (p.connId ? remotes.get(p.connId) : undefined)
      || [...remotes.values()].find(x => (!!p.connId && x.connId === p.connId) || (!!p.pid && x.pid === p.pid));
    if (!r) return;
    // 同 pid 可能還有殘留分身，一次清乾淨
    const pid = r.pid || p.pid;
    destroyRemote(r);
    if (pid) {
      for (const x of [...remotes.values()]) {
        if (x.pid === pid) destroyRemote(x);
      }
    }
    paintOcc();
  }

  /** 清掉誤生的「自己」遠端模型（重連分身） */
  function pruneSelf(selfPid: string) {
    if (!selfPid) return;
    for (const r of [...remotes.values()]) {
      if (r.pid === selfPid || r.key === selfPid) destroyRemote(r);
    }
  }

  /** hold＝這則至少停幾毫秒，期間阿婆隨口講的話不會蓋掉它（請吃的評分用） */
  function showChat(opts: { connId?: string; pid?: string; nick?: string; text: string; self?: boolean; hold?: number }) {
    const text = (opts.text || '').trim();
    if (!text) return;
    const nowT = performance.now();
    const until = nowT + Math.max(5000, opts.hold ?? 0);
    const short = text.length > 40 ? text.slice(0, 39) + '…' : text;
    if (opts.self) {
      selfBubble.setText(short, true);
      selfBubble.setOpacity(PLAZA_BUB_A);
      selfBubble.sprite.visible = true;
      selfBubUntil = until;
      return;
    }
    let r: Remote | undefined;
    if (opts.pid) r = remotes.get(opts.pid);
    if (!r && opts.connId) {
      for (const x of remotes.values()) { if (x.connId === opts.connId) { r = x; break; } }
    }
    if (!r && opts.nick) {
      for (const x of remotes.values()) { if (x.nick === opts.nick) { r = x; break; } }
    }
    if (!r) return;
    const rj = r as any;
    if (!opts.hold && (rj._bubHold ?? 0) > nowT) return;
    rj._bubHold = opts.hold ? nowT + opts.hold : 0;
    r.bubble.setText(short, true);
    r.bubble.setOpacity(PLAZA_BUB_A);
    r.bubble.sprite.visible = true;
    r.bubUntil = until;
  }

  function findRemote(opts: { connId?: string; pid?: string }): Remote | undefined {
    let r: Remote | undefined;
    if (opts.pid) r = remotes.get(opts.pid);
    if (!r && opts.connId) {
      for (const x of remotes.values()) { if (x.connId === opts.connId) { r = x; break; } }
    }
    return r;
  }

  function showPetChat(opts: { connId?: string; pid?: string; text: string }) {
    const text = (opts.text || '').trim();
    if (!text) return;
    const r = findRemote(opts);
    if (!r) return;
    const short = text.length > 40 ? text.slice(0, 39) + '…' : text;
    const rj = r as any;
    if (!rj._petBub) rj._petBub = ensurePetBubble();
    const bub = rj._petBub as ReturnType<typeof ensurePetBubble>;
    bub.setText(short, true);
    bub.setOpacity(PLAZA_BUB_A);
    bub.sprite.visible = true;
    rj._petBubUntil = performance.now() + 5000;
  }

  function playPetPunch(opts: { connId?: string; pid?: string; targetConnId: string; stole?: boolean; scold?: number }) {
    const src = findRemote(opts);
    const tgt = findRemote({ connId: opts.targetConnId });
    if (!src || !tgt) return;
    const mesh = (src as any)._petMesh as THREE.Group | undefined;
    const anchor = (mesh?.getObjectByName('punchAnchor') as THREE.Object3D | undefined)
      ?? (mesh?.userData.punchAnchor as THREE.Object3D | undefined)
      ?? mesh
      ?? src.rig.outer;
    const getTo = () => {
      if (tgt.rig.head) tgt.rig.head.getWorldPosition(_punchTo);
      else tgt.rig.outer.getWorldPosition(_punchTo);
      _punchTo.y += 0.08;
      return _punchTo;
    };
    const rj = src as any;
    try { rj._apoPunchStop?.(); } catch { /* */ }
    rj._apoPunchStop = playApoPunch(anchor, getTo, {
      empty: !opts.stole,
      onHit: () => {
        (tgt as any)._apoHit = performance.now() + apoHitSeconds() * 1000;
        const line = apoScold(opts.scold ?? 0);
        if (line) showChat({ connId: tgt.connId, pid: tgt.pid, text: line, hold: 2200 });
      },
      onDone: () => { if (rj._apoPunchStop) rj._apoPunchStop = undefined; },
    });
  }


  let seatWishes: PlazaSeatWish[] = [];
  let wishSelfConn = '';
  const wishMarks = new THREE.Group();
  wishMarks.name = 'seatWishMarks';
  root.add(wishMarks);
  const wishMarkMats: THREE.Material[] = [];
  const wishMarkGeos: THREE.BufferGeometry[] = [];
  function clearWishMarks() {
    while (wishMarks.children.length) {
      const c = wishMarks.children[0];
      wishMarks.remove(c);
    }
    for (const m of wishMarkMats) m.dispose();
    wishMarkMats.length = 0;
    for (const g of wishMarkGeos) g.dispose();
    wishMarkGeos.length = 0;
  }
  function makeWishMark(w: PlazaSeatWish) {
    const g = new THREE.Group();
    const pose = seatPose(w.pileId, w.slot);
    g.position.set(pose.pos.x, 0.04, pose.pos.z);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x2a5a86, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
    const ringGeo = new THREE.RingGeometry(0.2, 0.28, 28);
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    g.add(ring);
    const shaftMat = new THREE.MeshBasicMaterial({ color: 0x2a5a86, transparent: true, opacity: 0.92, depthWrite: false });
    const shaftGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.55, 6);
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.position.y = 0.28;
    g.add(shaft);
    const pinMat = new THREE.MeshBasicMaterial({ color: 0xe8f2fa, transparent: true, opacity: 0.95, depthWrite: false });
    const pinGeo = new THREE.OctahedronGeometry(0.07, 0);
    const pin = new THREE.Mesh(pinGeo, pinMat);
    pin.position.y = 0.62;
    g.add(pin);
    wishMarkMats.push(ringMat, shaftMat, pinMat);
    wishMarkGeos.push(ringGeo, shaftGeo, pinGeo);
    g.userData.pulse = 0;
    return g;
  }
  function setSeatWishes(list: PlazaSeatWish[], selfConnId = '') {
    seatWishes = Array.isArray(list) ? list.slice() : [];
    if (selfConnId) wishSelfConn = selfConnId;
    clearWishMarks();
    for (const w of seatWishes) wishMarks.add(makeWishMark(w));
  }
  function wishForRemote(r: Remote): PlazaSeatWish | undefined {
    return seatWishes.find(w => w.npcConnId === r.connId || (!!w.npcPid && !!r.pid && w.npcPid === r.pid));
  }
  function wishBubbleText(w: PlazaSeatWish): string {
    const left = Math.max(0, Math.ceil((w.expiresAt - Date.now()) / 1000));
    const mm = Math.floor(left / 60);
    const ss = String(left % 60).padStart(2, '0');
    let line = (w.line || '好想換位子').trim();
    if (w.carrierConnId && w.carrierConnId !== wishSelfConn) line += '　已有人在送';
    line += `　${mm}:${ss}`;
    if (line.length > 44) line = line.slice(0, 43) + '…';
    return line;
  }

  let selfConnId = '';
  /** tick 期間快取「誰正抱著人」，避免每個遠端各掃一次全部（n²） */
  const carrierIds = new Set<string>();
  let carrierFresh = false;
  function anyoneCarriedBy(connId?: string) {
    if (!connId) return false;
    if (carrierFresh) return carrierIds.has(connId);
    for (const o of remotes.values()) if (o.carriedBy === connId) return true;
    return false;
  }
  /** 自己的蹲／躺程度與跳躍高度（main 每幀餵），抱著的阿婆跟著調高度 */
  let selfBody = { pz: '', pk: 0, jy: 0 };
  function setSelfBody(pz: string, pk: number, jy: number) { selfBody = { pz, pk, jy }; }
  type CarrierPose = { x: number; z: number; yaw: number; pz: string; pk: number; jy: number };
  function findCarrierPose(connId: string): CarrierPose | null {
    if (selfConnId && connId === selfConnId) return { x: selfX, z: selfZ, yaw: selfYaw, ...selfBody };
    for (const o of remotes.values()) {
      if (o.connId === connId) {
        const oj = o as any;
        let jy = 0;
        if (oj.jt) { const el = (performance.now() - oj.jt) / 1000; if (el >= 0 && el < PLAZA_JUMP_DUR) jy = plazaJumpHeight(el); }
        return { x: o.x, z: o.z, yaw: o.yaw, pz: oj.pz || '', pk: oj.pk || 0, jy };
      }
    }
    return null;
  }
  function setSelfCushion(on: boolean, pileId: number, slot: number) {
    syncCushion('__self__', on, pileId, slot);
  }

  function setSelfPose(x: number, z: number, yaw: number, seated: boolean, smoke = false, connId = '') {
    selfX = x; selfZ = z; selfYaw = yaw; selfSeated = seated; selfSmoke = !!(seated && smoke);
    walkX = x; walkZ = z;
    if (connId) selfConnId = connId;
    if (selfSmoke && !selfCig) {
      selfCig = makeCigSmoke({ count: LO ? 3 : 5, seed: 9901, scale: 0.7 });
      root.add(selfCig.group);
    }
    if (selfCig) selfCig.group.visible = selfSmoke;
  }

  function setPhase(p: PlazaPlayer) { applyPose(p, /* 勿用空字串，否則會把「自己」建成遠端分身 */ '\0'); }

  function syncRoster(snap: PlazaSnapshot, selfPid: string) {
    applyPileDiffs(snap?.pileDiffs);
    pruneSelf(selfPid);
    const alive = new Set<string>();
    suppressOcc = true;
    try {
      for (const p of snap?.players ?? []) {
        if (!p.pid || p.pid === selfPid) continue;
        alive.add(p.pid);
        applyPose(p, selfPid);
      }
    } finally { suppressOcc = false; }
    for (const [k, r] of [...remotes]) {
      // 不在 roster、或 key 不是正規 pid、或誤生的自己 → 刪
      if (r.pid === selfPid || k === selfPid || !alive.has(r.pid) || k !== r.pid) destroyRemote(r);
    }
    paintOcc(snap);
  }

  function paintOcc(snap?: PlazaSnapshot) {
    const taken = new Set<string>();
    if (snap) for (const p of snap.players) { if (p.seated && p.pileId >= 0) taken.add(seatKey(p.pileId, p.slot)); }
    else for (const r of remotes.values()) { if (r.seated && r.pileId >= 0) taken.add(seatKey(r.pileId, r.slot)); }
    padTaken = taken;
    paintInstancedPads(taken);
  }

  function highlight(pileId: number | null, slot: number | null) {
    nearKey = pileId != null && slot != null ? seatKey(pileId, slot) : null;
    paintInstancedPads(padTaken);
  }

  function highlightNear(seat: PlazaSeatRef | null) {
    highlight(seat?.pileId ?? null, seat?.slot ?? null);
  }

  const now = () => performance.now();

  function applyTpOcclude(dt: number, camera: THREE.Camera, focus?: THREE.Vector3, snap = false) {
    // 木頭牆／厝頂：鏡頭↔玩家之間有擋到才淡（輕量；其他建築由 tickTpCamOcclude 處理）
    try {
      if (!opts.getTpv?.()) {
        if (tpOccludeK > 0.001 || snap) {
          tpOccludeK = 0;
          for (const raw of tpOccludeMats) {
            const m = raw as THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
            m.opacity = 1; m.transparent = true; m.depthWrite = true;
          }
        }
        return;
      }
      let want = 0;
      if (focus) {
        _tpOccFrom.copy(camera.position);
        const span = _tpOccFrom.distanceTo(focus);
        if (span > 0.35) {
          const hitBetween = (a: THREE.Vector3, b: THREE.Vector3) => {
            _tpOccDir.subVectors(b, a);
            const len = _tpOccDir.length();
            if (len < 0.35) return false;
            _tpOccDir.multiplyScalar(1 / len);
            _tpOccRay.set(a, _tpOccDir);
            _tpOccRay.near = 0.08;
            _tpOccRay.far = Math.max(0.05, len - 0.08);
            return _tpOccRay.intersectObject(bigShed.tpOcclude, true).length > 0;
          };
          if (hitBetween(_tpOccFrom, focus) || hitBetween(focus, _tpOccFrom)) want = 1;
        }
      }
      if (snap) tpOccludeK = want;
      else tpOccludeK += (want - tpOccludeK) * Math.min(1, dt * 7);
      const op = 1 - tpOccludeK * 0.8;
      for (const raw of tpOccludeMats) {
        const m = raw as THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
        m.opacity = op;
        m.transparent = true;
        m.depthWrite = op > 0.82;
      }
    } catch (e) {
      if (!tpOccludeErrLogged) { tpOccludeErrLogged = true; console.error('applyTpOcclude', e); }
    }
  }

  type SmokeJob = { r: Remote; cig: NonNullable<ReturnType<typeof getPlazaSmokeCig>>; dist2: number; aber: boolean };
  const smokeJobs: SmokeJob[] = [];
  const smokeJobPool: SmokeJob[] = [];
  function tick(dt: number, camera: THREE.Camera) {
    const eco = !!opts.eco?.();
    // 分區串流依腳下 walkPos（非鏡頭），避免轉頭觸發狂建
    tickZoneStreamer(dt, walkX, walkZ, selfSeated);
    const cx = camera.position.x, cz = camera.position.z;
    // 遠看廣場：依到最近邊緣的距離分三段藏小東西／換遠景剪影／整座不畫（遲滯防抖）
    if (!raceArena && !partyArena) tickPlazaDistCull(cx, cz, (scene.fog as THREE.Fog | null)?.far ?? 0);
    cullPass(camera);
    // 木牆淡化改由 tickTpOcclude 在 camTick 之後呼叫（否則 focus／鏡頭是上一幀）
    shedRow?.tick(dt, eco);
    tickPileDiffSigns(cx, cz);
    const cullS = eco ? CULL_ECO_SCALE : 1;
    const FIRE2 = (CULL_NEAR * cullS * 0.78) ** 2;
    // 燈數固定，只調亮度，不開關 visible（three.js 增減燈會重編著色器）
    // 省電：關掉動態點光（靠外觀球自發光），否則手機片狀 Lambert 被 PointLight 重算超燙
    for (const pl of roofLamps) pl.intensity = eco ? 0 : roofLampBaseI;
    tickDetailLod(dt, cx, cz, eco);

    const k = Math.min(1, dt * 10);
    const t = now();
    carrierIds.clear();
    for (const r of remotes.values()) if (r.carriedBy) carrierIds.add(r.carriedBy);
    carrierFresh = true;
    impBegin(); impFullFar = 0;
    const fogFar = (scene.fog as THREE.Fog | null)?.far ?? 0;
    const crowdN = remotes.size;
    // 人多時提早收遠處名牌（不只低畫質）；門檻隨省電／手機再嚴
    const crowdTagCutAt = (MOBILE || eco || LO) ? REMOTE_CROWD_SOFT + 4 : REMOTE_CROWD_MID;
    try {
    for (const r of remotes.values()) {
      const mount = mounts.size ? mounts.get(r.connId) : undefined;
      if (mount) { r.x = r.tx = mount.x; r.z = r.tz = mount.z; r.yaw = r.tyaw = mount.yaw; }
      snapRemoteIfFar(r);
      // 被霧完全蓋住：身體／小人／名牌都不畫（岸上看外海、外海看廣場都一樣）
      {
        const dFog = Math.hypot(r.x - cx, r.z - cz);
        const rjFog = r as any;
        rjFog._fogHid = fogCullHidden(dFog, fogFar, !!rjFog._fogHid);
        if (rjFog._fogHid) {
          r.rig.outer.visible = false;
          r.tag.sprite.visible = false;
          if (r.bubble.sprite.visible) r.bubble.sprite.visible = false;
          const pb = rjFog._petBub as { sprite: THREE.Sprite } | undefined;
          if (pb?.sprite.visible) pb.sprite.visible = false;
          const bs = rjFog._fishBadge as THREE.Sprite | undefined;
          if (bs?.visible) bs.visible = false;
          continue;
        }
      }
      r.x += (r.tx - r.x) * k;
      r.z += (r.tz - r.z) * k;
      let dy = r.tyaw - r.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      r.yaw += dy * k;
      r.lookYaw += (r.tLookYaw - r.lookYaw) * Math.min(1, dt * 10);
      r.pitch += (r.tPitch - r.pitch) * Math.min(1, dt * 10);
      const rj = r as any;
      const dist2 = (r.x - cx) * (r.x - cx) + (r.z - cz) * (r.z - cz);
      const dist = Math.sqrt(dist2);
      const tier = cullTier(dist, eco);
      // 兩段 LOD（含遲滯）：太遠改畫共用小人；人多時半徑縮短，避免廣場內人人完整骨骼
      const lodS = farLodStep(!!rj._lodS, dist, eco, {
        carried: !!r.carriedBy, carrying: anyoneCarriedBy(r.connId), phase: r.phase || '', moonFlight: !!rj.mt || !!rj.mh,
      }, crowdN);
      rj._lodS = lodS;
      // mid+：停甩殼／頭瞄等細動畫；不隱形。腳步／跳躍在完整角色範圍內都播
      const far = tier === 'mid' || tier === 'far' || tier === 'hide';
      if ((r.phase || '') === 'jump' && !r.seated) { if (!rj.jt) rj.jt = performance.now(); }
      let jumpElapsed = -1;
      if (rj.jt) {
        jumpElapsed = (performance.now() - rj.jt) / 1000;
        if (jumpElapsed >= PLAZA_JUMP_DUR) {
          if ((r.phase || '') !== 'jump') rj.jt = 0;
          jumpElapsed = -1;
        }
      }
      // 被殼砸中：抱頭倒數／貼布消退
      if ((r.clutchT ?? 0) > 0) {
        r.clutchT = Math.max(0, (r.clutchT ?? 0) - dt);
        if ((r.clutchT ?? 0) <= 0) applyActionPose(r);
      }
      if ((r.hurtBumpT ?? 0) > 0) {
        r.hurtBumpT = Math.max(0, (r.hurtBumpT ?? 0) - dt);
        if ((r.hurtBumpT ?? 0) <= 0 && r.hurtBump) {
          try { r.rig.head.remove(r.hurtBump); } catch { /* */ }
          r.hurtBump = undefined;
        }
      }
      // 腳步：不論距離（遠距滑行無跨步＝違體驗）；在船上／水裡改由 poseRider
      if (!mount) {
        // 平滑速度：用 ~200ms 視窗位移（單幀 lerp 殘差常→0，會誤判成沒在走）
        const nowMs = performance.now();
        // 固定大小環形緩衝（不每幀 new 物件）
        let hist = rj._wh as WalkHist | undefined;
        if (!hist) { hist = makeWalkHist(); rj._wh = hist; }
        walkHistPush(hist, nowMs, r.x, r.z);
        let moveSp = 0;
        if (hist.n >= 2) {
          const ai = (hist.h - hist.n + WALK_HIST_N) % WALK_HIST_N, bi = (hist.h - 1 + WALK_HIST_N) % WALK_HIST_N;
          const dtH = (hist.t[bi] - hist.t[ai]) * 0.001;
          if (dtH > 0.04) moveSp = Math.hypot(hist.x[bi] - hist.x[ai], hist.z[bi] - hist.z[ai]) / dtH;
        }
        // 仍朝目標插值時補一點「接近速度」，避免視窗內幾乎貼齊目標卻其實在走
        const toT = Math.hypot(r.tx - r.x, r.tz - r.z);
        if (toT > 0.04) moveSp = Math.max(moveSp, Math.min(2.8, toT * 8));
        // 遲滯：避免 Sync 間閃爍站／走；蹲／躺不要被走路或站姿衰減蓋掉
        const posed = !r.seated && ((r.phase || '') === 'crouch' || (r.phase || '') === 'lie');
        // 對方在釣魚（岸上 fishPost）就不播走路：舊版仍把搖桿當 moving 送來也站著
        const fishing = fishPosts.has(r.connId);
        const walkOn = remoteWalkOn({ seated: !!r.seated, fishing, posed, moveSp, flagged: !!r.moving, prev: !!rj._walkOn });
        rj._walkOn = walkOn;
        const gaitSp = walkOn ? Math.max(moveSp, r.moving ? 0.9 : 0.55) : moveSp;
        const walkAmp = Math.min(1, gaitSp / 1.2);
        const wantWalk = !r.seated && !posed && jumpElapsed < 0 && walkOn;
        if (lodS) {
          // 簡易小人：身體不畫，四肢不用每幀擺
        } else if (!r.seated && jumpElapsed >= 0) {
          posePlazaJump(r.rig, jumpElapsed);
          if (r.throwT <= 0) { hangArms(r, false); hideHold(r); }
          rj._loco = 'jump';
        } else if (wantWalk) {
          // 阿婆跨步較慢、步伐較小（廣場 NPC 多半坐下，若座標移動仍用這套）
          if (r.isNpc) {
            r.bob += Math.min(gaitSp, 1.6) * dt * 2.6;
          } else {
            r.bob += plazaGaitRate(gaitSp) * dt;
          }
          const swing = posePlazaWalkCycle(r.rig, r.bob, Math.max(0.2, r.isNpc ? walkAmp * 0.55 : Math.max(0.25, walkAmp)));
          // 走動一律輕微ㄑ字彎肘擺臂（勿切回直臂下垂）
          if (r.throwT <= 0) { swingArms(r, swing); hideHold(r); }
          rj._loco = 'walk';
        } else if (!r.seated && !posed) {
          r.rig.legL.rotation.x *= 0.8; r.rig.legR.rotation.x *= 0.8;
          r.rig.shinL.rotation.x *= 0.8; r.rig.shinR.rotation.x *= 0.8;
          r.rig.root.position.y *= 0.8;
          r.rig.torso.rotation.y *= 0.8; r.rig.torso.rotation.z *= 0.8;
          // 阿婆每幀會再疊駝背角；用衰減會越疊越彎成 90 度，站著時直接歸零讓駝背只疊一次
          r.rig.torso.rotation.x = (r.isNpc && !isAberRemote(r)) ? 0 : r.rig.torso.rotation.x * 0.8;
          if (r.throwT <= 0) { hangArms(r, false); hideHold(r); }
          rj._loco = 'walk';
        }
      }
      // mid+：甩殼／頭瞄等細動畫仍可省
      if (mount) {
        if (r.throwT > 0) r.throwT = Math.max(0, r.throwT - dt);
        if (r.puff) tickRemotePuff(r, dt); else (r as any)._boatSmoke = undefined;
      } else if (!far) {
        if ((r.clutchT ?? 0) > 0 && r.isNpc) {
          if (r.seated) poseSit(r); else poseStand(r);
          poseNpcClutch(r);
          hideHold(r);
        } else if (r.throwT > 0) {
          r.throwT -= dt;
          poseThrow(r);
          if (r.throwT <= 0) { r.throwT = 0; applyActionPose(r); }
        } else if (r.puff && (r.seated || isAberRemote(r))) {
          tickRemotePuff(r, dt);
        }
        if ((r.clutchT ?? 0) <= 0) applyHeadLook(r);
        if (!r.seated && anyoneCarriedBy(r.connId)) posePlazaCarryHold(r.rig);
      } else if (r.throwT > 0) {
        r.throwT = Math.max(0, r.throwT - dt);
      } else if (r.puff && (r.seated || isAberRemote(r))) {
        tickRemotePuff(r, dt);
      }
      // 坐下略往前（負＝朝蚵堆），避免後背穿出椅背
      const back = r.seated ? -0.08 : 0;
      let ox = r.x + Math.sin(r.yaw) * back;
      let oz = r.z + Math.cos(r.yaw) * back;
      let oy = (jumpElapsed >= 0 ? plazaJumpHeight(jumpElapsed) : 0) + plazaGroundY(r.x, r.z);
      let rotX = 0;
      let rotZ = 0;
      if (r.carriedBy && (r.phase || '') !== 'moon') {
        const car = findCarrierPose(r.carriedBy);
        // 抱的人蹲：整個人往下 0.4；躺：阿婆橫趴在對方胸口（身體往面向反方向倒）；跳：一起跳
        const lk = car && car.pz === 'lie' ? car.pk : 0;
        const ck = car && car.pz === 'crouch' ? car.pk : 0;
        const tilt = AMA_CARRY_TILT + (Math.PI / 2 - AMA_CARRY_TILT) * lk;
        if (car) {
          const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw);
          const sx = Math.cos(car.yaw), sz = -Math.sin(car.yaw);
          // 模型原點在腳底：前傾後髖會沿角色 +Z（＝抱人者右方）移出，往回扣才會橫躺在胸口
          const side = amaCarrySide(tilt);
          const fwd = AMA_CARRY_FWD * (1 - lk) - AMA_CARRY_LIE_BACK * lk;
          r.x = r.tx = car.x + fx * fwd - sx * side;
          r.z = r.tz = car.z + fz * fwd - sz * side;
          r.yaw = r.tyaw = car.yaw + Math.PI / 2;
        }
        ox = r.x; oz = r.z;
        oy = AMA_CARRY_Y + (AMA_CARRY_LIE_Y - AMA_CARRY_Y) * lk - 0.4 * ck + (car ? car.jy : 0);
        rotX = tilt; rotZ = AMA_CARRY_ROLL * (1 - lk);
        posePlazaCarried(r.rig);
      } else if (!r.seated && anyoneCarriedBy(r.connId)) {
        posePlazaCarryHold(r.rig);
      }
      if (r.isNpc && !isAberRemote(r) && r.seated && !(r.carriedBy && (r.phase || '') !== 'moon')) {
        oy += AMA_SIT_LIFT;
      }
      if (r.isNpc && !isAberRemote(r)) applyAmaAppearance(r.rig);
      if (mount) {
        if (!rj._mountVis) rj._mountVis = [r.rig.weaponMount.visible, r.rig.handL.visible, r.rig.handR.visible];
        const smoke = mount.pose !== 'swim' ? ((rj._boatSmoke as { puffK: number; inhale: number; away: number } | undefined) ?? { puffK: 0 }) : null;
        if (mount.stand) {
          posePlazaStand(r.rig); r.rig.torso.rotation.set(0, 0, 0);
          ox = mount.x; oy = mount.y; oz = mount.z; rotX = mount.rx ?? 0; rotZ = mount.rz ?? 0;
        } else {
          const pr = poseRider(r.rig, mount.pose, t * 0.001, { steer: mount.steer, sway: mount.sway, throwK: r.throwT > 0 ? 1 - Math.min(1, r.throwT / 0.45) : 0, smoke, swim: mount.swim });
          ox = mount.x; oy = mount.y + pr.dy; oz = mount.z; rotX = pr.rx + (mount.rx ?? 0); rotZ = mount.rz ?? 0;
        }
      }
      r.rig.outer.position.set(ox, oy, oz);
      r.rig.outer.rotation.order = 'YXZ';
      r.rig.outer.rotation.y = r.yaw;
      r.rig.outer.rotation.x = rotX;
      // 蹲／躺要每幀疊在剛重設的 outer 姿勢上。遠距也要套，否則遠看會變站著、靠近才躺回去
      {
        // 在船上／水裡：不疊蹲／躺（上船前的 phase 會殘留，疊上去人就沉進海裡）
        const ph = r.seated || mount ? '' : (r.phase || '');
        const want = ph === 'crouch' || ph === 'lie' ? 1 : 0;
        if (want) rj.pz = ph;
        // 遠距一次到位，避免遠處第一次看到時還從站姿慢慢躺下
        if (far || mount) rj.pk = want;
        else rj.pk = (rj.pk ?? 0) + (want - (rj.pk ?? 0)) * 0.18;
        if (rj.pk > 0.001 && rj.pz && !lodS) {
          // 每幀先重設腿的基準再疊蹲／躺；舊版蹲著移動時沒重設，大腿角度每幀累加 → 腳折成一團
          const crouchWalk = rj.pz === 'crouch' && !!r.moving;
          if (crouchWalk) r.bob += plazaGaitRate(1.1) * dt;
          resetPlazaPoseBase(r.rig, crouchWalk, r.bob);
          applyPlazaBodyPose(r.rig, rj.pz, rj.pk);
        }
      }
      { const now = performance.now(); const mu = rj.mt ? (now - rj.mt) / 1800 : -1; const inMoon = (r.phase || '') === 'moon'; r.rig.outer.rotation.z = rotZ;
        if (mu >= 0 && mu < 1) { r.rig.outer.position.x += Math.sin(rj.mz) * 22 * mu; r.rig.outer.position.z += Math.cos(rj.mz) * 22 * mu; r.rig.outer.position.y += 22 * mu; r.rig.outer.rotation.x = mu * 14; r.rig.outer.rotation.z = mu * 9; r.rig.outer.visible = true; rj.mh = true; }
        else if (inMoon && !(mu < 0 && rj.mt && now < rj.mt)) { r.rig.outer.visible = false; rj.mh = true; }
        else if (rj.mh && !inMoon) { r.rig.outer.visible = true; rj.mh = false; rj.mt = 0; }
        else if (mu >= 1 && !inMoon) { rj.mt = 0; rj.mh = false; r.rig.outer.visible = true; } }
      // 遠距仍顯示（只停動畫）；moon／awaiting 另控
      if (!rj.mh && (r.phase || '') !== 'moon' && !r.awaitingPose) r.rig.outer.visible = true;
      // 兩段 LOD：完整角色範圍外，本體換成共用小人（岸上／船上／水裡／釣魚／坐著都一樣，不再整個不見）
      // 遠距（省電從中距起）的完整角色另外藏臉盆、手上刀蚵與服飾細節
      const hideFar = lodS;
      if (hideFar) r.rig.outer.visible = false;
      // 精彩回放：其他玩家整個不畫（身體、遠處小人、名牌、泡泡、釣線）；位置照樣內插，回放完不會跳
      const rpHid = replayHide && !r.isNpc;
      if (rpHid) r.rig.outer.visible = false;
      if (!lodS && tier === 'hide') impFullFar++;
      if (hideFar && !rpHid && !r.awaitingPose && !rj.mh && (r.phase || '') !== 'moon') {
        // 坐著／坐船／蹲：小人壓矮；躺：更扁（不擺關節，只縮高度）。池滿了就只剩名牌
        const st = remoteProxyStyle(r);
        const hk = farProxyHeight({ seated: r.seated, mounted: !!mount, mountStand: !!mount?.stand, phase: r.phase || '' });
        (st.kind === 'ama' ? impAma : impPlayer).push(r.rig.outer, hk, st.color);
      }
      // 先套 LOD（切回近距會重擺動作姿勢），再擺釣魚／船上姿勢，才不會被蓋掉一幀
      applyRemoteLod(r, lodS || tier === 'hide' || tier === 'far' || (LO && tier === 'mid'));
      // 身體有畫（海上視野近處、遠距檔也照畫）才擺手和竿；沒畫就跳過
      if (mount?.post) mount.post(r.rig, dt, !r.rig.outer.visible);
      else if (fishPosts.size && !r.seated) {
        const fp = fishPosts.get(r.connId);
        if (fp) {
          if (!rj._fishVis) rj._fishVis = [r.rig.weaponMount.visible, r.rig.handL.visible, r.rig.handR.visible];
          fp(r.rig, dt, !r.rig.outer.visible);
        }
      }
      const show = r.rig.outer.visible && !r.awaitingPose && !rj.mh;
      if (rpHid) { const pb = rj._petBub as { sprite: THREE.Sprite } | undefined; if (pb?.sprite.visible) pb.sprite.visible = false; }
      if (show) {
        // 寵物逐幀：坐著→頭頂；走動→身後彈跳
        updateRemotePet(r, dt);
        // 這幀下面馬上要讀 head 世界座標排名牌，更新 matrix；渲染器之後本來也會再更新一次，不用 force
        r.rig.outer.updateMatrixWorld();
        const petMesh = (r as any)._petMesh as THREE.Group | undefined;
        const petBub = (r as any)._petBub as ReturnType<typeof ensureBubble> | undefined;
        if (petBub && ((r as any)._petBubUntil ?? 0) > t && petMesh) {
          petMesh.getWorldPosition(_tagHead);
          petBub.sprite.position.set(_tagHead.x, _tagHead.y + 0.42, _tagHead.z);
          petBub.sprite.visible = true;
        } else if (petBub) petBub.sprite.visible = false;
        if (((r as any)._apoHit ?? 0) > t && r.rig.head) {
          const left = Math.max(0, ((r as any)._apoHit - t) / (apoHitSeconds() * 1000));
          r.rig.head.rotation.z += Math.sin(t * 0.05) * 0.4 * left;
        }
      }
      // 太遠不畫身體時名牌照樣顯示；人多時收遠處／小人名牌，減少 Canvas sprite 過繪
      const crowdCut = crowdN > crowdTagCutAt && (tier === 'far' || tier === 'hide' || (hideFar && crowdN >= REMOTE_CROWD_MID));
      const tagOnly = hideFar && !rpHid && !r.awaitingPose && !rj.mh && (r.phase || '') !== 'moon' && !crowdCut;
      r.tag.sprite.visible = (show && !crowdCut) || tagOnly;
      {
        const wantA = tagOnly ? PLAZA_TAG_A * 0.7 : PLAZA_TAG_A;
        if (rj._tagA !== wantA) { rj._tagA = wantA; r.tag.setOpacity(wantA); }
      }
      // 有寵物且坐著時寵物會停在頭上（y≈1.44），名牌 / 聊天泡泡要往上讓位
      // 戴帽子時寵物再抬 headTopLift，名牌同步加抬，否則被帽頂＋寵物一起擋到
      const petOnHead = !!(r as any)._petMesh && !!r.seated && petRidesHead((r as any)._petId);
      const remoteHeadId = petOnHead ? ((r.rig.outfitKey ?? '').split('|')[1] ?? '') : '';
      const remoteHatLift = headTopLift(remoteHeadId);
      const tagLift = petOnHead ? 0.52 + remoteHatLift : 0.22;
      const bubLift = petOnHead ? 0.72 + remoteHatLift : 0.42;
      if (tagOnly) {
        // 身體沒畫：用上次看得到時記下的頭頂高度，跟著插值後的位置走（批次 Poses 一樣會更新）
        const dy = (rj[r.seated ? '_tagDyS' : '_tagDyW'] as number | undefined) ?? ((r.seated ? 1.3 : 1.75) * r.rig.outer.scale.y + tagLift);
        r.tag.sprite.position.set(r.rig.outer.position.x, r.rig.outer.position.y + dy, r.rig.outer.position.z);
      } else if (r.tag.sprite.visible) {
        placeAboveHead(r.tag.sprite, r.rig.head, tagLift);
        rj[r.seated ? '_tagDyS' : '_tagDyW'] = r.tag.sprite.position.y - r.rig.outer.position.y;
      }
      // 釣魚中狀態牌：名牌正上方（聊天泡泡出現時先讓位）
      if (fishBadges.size || rj._fishBadge) {
        const kind = fishBadges.get(r.connId) ?? 0;
        let bs = rj._fishBadge as THREE.Sprite | undefined;
        if (kind && !bs) { bs = rj._fishBadge = makeFishBadge(kind); bs.userData.keepInFog = true; root.add(bs); }
        if (bs) {
          if (kind && bs.userData.fishBadge !== kind) setFishBadge(bs, kind);
          const on = !!kind && r.tag.sprite.visible && !(r.bubUntil > t && show);
          bs.visible = on;
          if (on) bs.position.set(r.tag.sprite.position.x, r.tag.sprite.position.y + r.tag.sprite.scale.y + 0.03, r.tag.sprite.position.z);
          if (!kind) { bs.removeFromParent(); rj._fishBadge = undefined; }
        }
      }
      if (r.bubUntil > t && show) {
        placeAboveHead(r.bubble.sprite, r.rig.head, bubLift);
        r.bubble.sprite.visible = true;
      } else {
        const w = r.isNpc ? wishForRemote(r) : undefined;
        if (w && show) {
          const txt = wishBubbleText(w);
          if ((r as any)._wishLine !== txt) {
            (r as any)._wishLine = txt;
            r.bubble.setText(txt, true);
            r.bubble.setOpacity(PLAZA_BUB_A);
          }
          placeAboveHead(r.bubble.sprite, r.rig.head, bubLift);
          r.bubble.sprite.visible = true;
        } else {
          if ((r as any)._wishLine) (r as any)._wishLine = '';
          if (r.bubble.sprite.visible) r.bubble.sprite.visible = false;
        }
      }
    }
    } finally {
      carrierFresh = false;
      impFlush();
    }
    if (selfBubUntil > t) {
      const headY = selfSeated ? CHAIR_SEAT_Y + SIT_HIP_LIFT + 0.95 : 1.72;
      const back = selfSeated ? -0.08 : 0;
      const ox = selfX + Math.sin(selfYaw) * back;
      const oz = selfZ + Math.cos(selfYaw) * back;
      // 坐著且有寵物（在頭頂）時，聊天泡泡再往上讓一截；戴帽子再加抬
      const selfPetOnHead = selfSeated && !!(opts.hasOwnPet?.() ?? false);
      const selfHatLift = selfPetOnHead ? (opts.selfHatLift?.() ?? 0) : 0;
      const bubLift = selfPetOnHead ? 0.42 + selfHatLift : 0.12;
      selfBubble.sprite.position.set(ox, headY + bubLift, oz);
      selfBubble.sprite.visible = true;
    } else if (selfBubble.sprite.visible) selfBubble.sprite.visible = false;
    if (wishMarks.children.length) {
      const pulse = 1 + 0.08 * Math.sin(t * 0.004);
      for (const c of wishMarks.children) c.scale.setScalar(pulse);
    }
    grill.tick(t);
    const tSec = t * 0.001;
    // 手機／省電：煙、咖啡、旗幟約 15Hz；桌機非省電仍每幀
    const throttleFx = MOBILE || eco;
    let runFx = true;
    let fdt = dt;
    if (throttleFx) {
      fireThrottle += dt;
      runFx = fireThrottle >= 1 / 15;
      fdt = fireThrottle;
      if (runFx) fireThrottle = 0;
    }
    if (runFx) {
      for (const f of fireFx) {
        f.group.getWorldPosition(_firePos);
        const fd2 = (_firePos.x - cx) * (_firePos.x - cx) + (_firePos.z - cz) * (_firePos.z - cz);
        // mid 以上降頻／關炭火；near 全開
        if (fd2 > FIRE2) continue;
        if (fd2 > FIRE2 * 0.55 && (MOBILE || eco)) continue;
        f.tick(tSec, fdt);
      }
      ambiance?.tick(tSec, fdt);
      smokeArea?.tick(tSec, fdt);
      cafe?.tick(tSec, fdt);
      flags.tick(fdt, camera);
      if (!eco) bigShed.tick(fdt);
      tickRemoteExhales(fdt);
    }
    // 遠端吸菸：手持菸（掛腕）＋菸頭薄煙；不再用頭側飄煙以免看起來沒拿菸
    smokeJobs.length = 0;
    let smokeN = 0;
    for (const r of remotes.values()) {
      // 船上的駕駛／乘客跟吸菸座一樣手上夾菸
      const wantSeat = (r.seated && (isSmokePile(r.pileId) || (r.phase || '') === 'smoke')) || boatRider(r);
      const wantAber = isAberRemote(r) && !r.carriedBy && (r.phase || '') !== 'carried' && (r.phase || '') !== 'moon'
        && (r.seated || (r.phase || '') === 'stand');
      const want = wantSeat || wantAber;
      if (want && r.isNpc && (isSmokePile(r.pileId) || wantAber)) tickNpcAutoPuff(r);
      if (want) {
        ensurePlazaSmokeCig(r.rig, LO, aberMouthSmoke(r) ? 'mouth' : 'hand');
        const cig = getPlazaSmokeCig(r.rig);
        if (cig) {
          const cosC = (r as any)._cos as ReturnType<typeof parseCosmetics> | undefined;
          cig.setSmokeTint(!r.isNpc && (cosC ?? parseCosmetics(r.cosmetics)).goldSmoke ? GOLD_SMOKE_TINT : undefined);
          const dx = r.x - cx, dz = r.z - cz;
          // 物件池：不每幀 new
          const job = smokeJobPool[smokeN] ?? (smokeJobPool[smokeN] = { r, cig, dist2: 0, aber: false });
          smokeN++;
          job.r = r; job.cig = cig; job.dist2 = dx * dx + dz * dz; job.aber = wantAber && !LO;
          smokeJobs.push(job);
        }
      } else {
        clearPlazaSmokeCig(r.rig);
      }
      // 舊頭側煙：隱藏（保留物件以免重配額抖動；離場 destroy 會清）
      if (r.cigSmoke) r.cigSmoke.group.visible = false;
    }
    if (runFx) {
      smokeJobs.sort((a, b) => a.dist2 - b.dist2);
      const cap = MOBILE ? 4 : smokeJobs.length;
      for (let i = 0; i < smokeJobs.length && i < cap; i++) {
        const s = smokeJobs[i];
        s.cig.tick(tSec, fdt);
        if (s.aber) tickAberAshes(s.r, s.cig, fdt);
      }
    }
    // 本機第三人稱 avatar 的菸由 main plazaMe 掛載；此處 selfCig 僅作後備薄煙，坐下吸菸時關掉避免重複
    if (selfCig) {
      selfCig.group.visible = selfSmoke && !selfSeated;
      if (selfCig.group.visible) {
        const headY = 1.72;
        selfCig.group.position.set(
          selfX - Math.sin(selfYaw) * 0.12 + Math.cos(selfYaw) * 0.08,
          headY,
          selfZ - Math.cos(selfYaw) * 0.12 - Math.sin(selfYaw) * 0.08,
        );
        if (runFx) selfCig.tick(tSec, fdt);
      }
    }
    if (!hidePlazaDecor) for (const k of stallKeepers) {
      const dx = k.rig.outer.position.x - cx, dz = k.rig.outer.position.z - cz;
      const kd2 = dx * dx + dz * dz;
      const kd = Math.sqrt(kd2);
      const kt = cullTier(kd, eco);
      // 太遠：換阿婆小人（站姿高度），完整角色不畫、不播動作、不冒泡
      k.lodS = farLodStep(k.lodS, kd, eco, {});
      k.rig.outer.visible = !k.lodS;
      if (k.lodS) {
        if (k.bub) k.bub.sprite.visible = false;
        impAma.push(k.rig.outer, 1, k.impC);
        continue;
      }
      if (kt === 'far' || kt === 'hide') continue; // 遠距：站樁不播動作
      k.rig.torso.rotation.y = Math.sin(tSec * 0.5 + k.ph) * 0.15;
      if (kt === 'near') posePlazaStallKeeper(k.rig, tSec, k.ph);
      applyAmaAppearance(k.rig);
      tickKeeperBubble(k, tSec);
    }
    let serverAber = false;
    for (const r of remotes.values()) {
      if (isAberRemote(r)) { serverAber = true; break; }
    }
    if (hidePlazaDecor || serverAber) {
      smokeNpc.rig.outer.visible = false;
      smokeNpc.tag.sprite.visible = false;
    } else {
      tickSmokeNpc(dt, tSec, eco, cx, cz);
    }
    // 攤販阿婆／抽菸阿伯的小人在上面才加進池：再送一次
    impFlush();
  }

  /** 站立／蹲／躺／跳躍的遠端：擋路（不推擠）；坐下、尚未現身：不擋；躺＝isLie */
  function walkBodies(): [number, number, number, number][] {
    const out: [number, number, number, number][] = [];
    for (const r of remotes.values()) {
      if (r.seated || r.awaitingPose || !r.rig.outer.visible) continue;
      if (r.carriedBy || (r.phase || '') === 'carried' || (r.phase || '') === 'moon') continue;
      const ph = r.phase || '';
      if (ph === 'lie') {
        // outer.Rx=+π/2 後身體沿 +Z 倒地，再經 yaw 變成 (sin,cos)＝面向的反方向（頭在腳後方）
        const bx = Math.sin(r.yaw), bz = Math.cos(r.yaw);
        for (const [t, rr] of [[0, 0.34], [0.35, 0.38], [0.7, 0.4], [1.05, 0.36], [1.35, 0.32]] as const)
          out.push([r.x + bx * t, r.z + bz * t, rr, 1]);
      } else if (ph === 'crouch') {
        out.push([r.x, r.z, 0.45, 0]); // 蹲時膝蓋前伸，略加大
      } else {
        out.push([r.x, r.z, 0.38, 0]);
      }
    }
    return out;
  }

  function headObjects(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const r of remotes.values()) {
      if (!r.rig?.head || !r.rig.outer.visible) continue;
      out.push(r.rig.head);
    }
    return out;
  }

  function dispose() {
    if (plazaFarLod) {
      plazaFarLod.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
      plazaFarLod.removeFromParent();
      plazaFarLod = null;
    }
    shedRow?.dispose();
    clearStallKeepers();
    clearWishMarks();
    root.remove(wishMarks);
    for (const m of [
      remoteMeatMat, remoteBasinMat, remoteBasinFlMat, remoteBasinOyMat, remoteBowlMat, remoteBowlFlMat,
      remoteHoldWood, remoteHoldSteel, remoteHoldShell, remoteHoldShellTop,
      remoteUmbPoleMat, remoteUmbCanopyMat,
    ]) { try { m.dispose(); } catch { /* */ } }
    for (const g of [
      remoteMeatGeo, remoteBasinGeo, remoteBasinFlGeo, remoteBasinOyGeo, remoteBowlWallGeo, remoteBowlFlGeo,
      remoteHoldBotGeo, remoteHoldTopGeo, remoteUmbPoleGeo, remoteUmbCanopyGeo,
    ]) { try { g.dispose(); } catch { /* */ } }
    for (const e of remoteExhales) {
      try { e.fx.group.parent?.remove(e.fx.group); } catch { /* */ }
      e.fx.dispose();
    }
    remoteExhales.length = 0;
    for (const a of smokeNpc.ashes) a.dispose();
    smokeNpc.ashes.length = 0;
    for (const e of smokeNpc.exhales) {
      try { e.fx.group.parent?.remove(e.fx.group); } catch { /* */ }
      e.fx.dispose();
    }
    smokeNpc.exhales.length = 0;
    clearPlazaSmokeCig(smokeNpc.rig);
    try { root.remove(smokeNpc.rig.outer); } catch { /* */ }
    try { smokeNpc.tag.dispose(); } catch { /* */ }
    for (const r of [...remotes.values()]) destroyRemote(r);
    remotes.clear();
    disposePileDiffSigns();
    flags.dispose();
    grill.dispose();
    for (const f of fireFx) f.dispose();
    fireFx.length = 0;
    pileBatch.dispose();
    fireBatch.dispose();
    try { smokeArea?.ambientSmoke.dispose(); } catch { /* */ }
    try { cafe?.dispose(); } catch { /* */ }
    try { seafood?.dispose(); } catch { /* */ }
    try { hq?.dispose(); } catch { /* */ }
    if (selfCig) { root.remove(selfCig.group); selfCig.dispose(); selfCig = null; }
    for (const g of cushions.values()) disposeCushion(g);
    cushions.clear();
    for (const pl of plazaLights) { root.remove(pl); pl.dispose(); }
    plazaLights.length = 0;
    selfBubble.dispose();
    scene.remove(root);
    floorMaps.map.dispose();
    floorMaps.rough.dispose();
    root.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.geometry && !m.userData.sharedGeo && m.geometry !== opts.shellGeo) m.geometry.dispose();
      if (m.userData.sharedMat) return;
      const mat = m.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) mat.forEach(x => { if (x !== opts.shellMat) x.dispose(); });
      else if (mat && mat !== opts.shellMat) mat.dispose();
    });
  }

  function aimMg(slot: number, yaw: number, pitch: number) {
    const m = mgMounts[Math.max(0, Math.min(mgMounts.length - 1, slot))];
    if (m) aimMgMount(m, yaw, pitch);
  }
  function mgHitTargets(): MgHitTarget[] {
    const out: MgHitTarget[] = [];
    for (const r of remotes.values()) {
      if (r.isNpc || r.awaitingPose) continue;
      out.push({
        connId: r.connId,
        x: r.rig.outer.position.x,
        y: r.rig.outer.position.y + (r.seated ? 1.1 : 1.0),
        z: r.rig.outer.position.z,
        seated: !!r.seated,
      });
    }
    return out;
  }
  const _dispose = dispose;
  function disposeAll() {
    impPlayer.dispose(); impAma.dispose();
    mgFx.dispose();
    _dispose();
  }
  return {
    root, pileGroups, syncRoster, upsert, remove, pruneSelf, applyPose, applyMove, setPhase, highlight, highlightNear, hitPile, grill,
    syncFlags: flags.sync, aimTargets, hitNpcTag, remoteHead, remoteIsNpc, walkBodies, moonLaunch, showChat, showPetChat, playPetPunch, setSelfPose, setSelfBody, setSelfCushion, playNpcHurt,
    playThrowFx, applyRemotePuff, setSeatWishes, setShedDoorState: (loc, st) => {
      shedDoorState.set(loc, st);
      shedRow?.setDoorState(loc, st);
    },
    setFoodStallActive: (on) => ambiance?.setFoodActive(on),
    setFoodQueueRing: (at, on) => ambiance?.setFoodQueue(at, on),
    mgMounts, aimMg, mgFx, mgHitTargets, tick, headObjects,
    setRemoteMount: (connId, m) => {
      if (m) { mounts.set(connId, m); return; }
      if (!mounts.delete(connId)) return;
      for (const r of remotes.values()) if (r.connId === connId) { try { unmountRig(r); } catch (e) { console.error('unmount', e); } }
    },
    setRemoteFish: (connId, post) => {
      if (post) { fishPosts.set(connId, post); return; }
      if (!fishPosts.delete(connId)) return;
      for (const r of remotes.values()) if (r.connId === connId && !mounts.has(connId)) { try { unfishRig(r); } catch (e) { console.error('unfish', e); } }
    },
    setRemoteBadge: (connId, kind) => { if (kind) fishBadges.set(connId, kind); else fishBadges.delete(connId); },
    fishBadgeDbg: () => {
      const out: { connId: string; kind: number; on: boolean; y: number; tagY: number; tagTop: number; w: number }[] = [];
      for (const r of remotes.values()) {
        const bs = (r as any)._fishBadge as THREE.Sprite | undefined;
        if (!bs) continue;
        out.push({ connId: r.connId, kind: bs.userData.fishBadge, on: bs.visible, y: +bs.position.y.toFixed(3), tagY: +r.tag.sprite.position.y.toFixed(3), tagTop: +(r.tag.sprite.position.y + r.tag.sprite.scale.y).toFixed(3), w: +bs.scale.x.toFixed(3) });
      }
      return out;
    },
    setSeaView: (on) => { seaView = on; },
    setReplayHide: (on) => { replayHide = on; },
    seaViewStats: () => ({ on: seaView, impostors: impPlayer.n + impAma.n, fullFar: impFullFar }),
    remoteList: () => { const out: { connId: string; nick: string; isNpc: boolean; x: number; z: number }[] = []; for (const r of remotes.values()) out.push({ connId: r.connId, nick: r.nick, isNpc: !!r.isNpc, x: r.x, z: r.z }); return out; },
    tickTpOcclude: (dt, camera, focus, snap) => {
      applyTpOcclude(dt, camera, focus, snap);
      // 鏡頭已定位（含晃動）：合批的分座／分台／分棟視錐判斷再跑一次
      cullPass(camera);
    },
    dispose: disposeAll,
  };
}

const WALK_HIST_N = 48;
type WalkHist = { t: Float64Array; x: Float32Array; z: Float32Array; h: number; n: number };
function makeWalkHist(): WalkHist {
  return { t: new Float64Array(WALK_HIST_N), x: new Float32Array(WALK_HIST_N), z: new Float32Array(WALK_HIST_N), h: 0, n: 0 };
}
/** 推一筆位置，丟掉 220ms 以前的（至少留 1 筆） */
function walkHistPush(w: WalkHist, t: number, x: number, z: number) {
  w.t[w.h] = t; w.x[w.h] = x; w.z[w.h] = z;
  w.h = (w.h + 1) % WALK_HIST_N;
  w.n = Math.min(WALK_HIST_N, w.n + 1);
  while (w.n > 1 && t - w.t[(w.h - w.n + WALK_HIST_N) % WALK_HIST_N] > 220) w.n--;
}

export function tickPlazaTags(view: PlazaWorldView | null, camera: THREE.Camera, dt = 0.016) {
  if (!view) return;
  view.tick(dt, camera);
}
