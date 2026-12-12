/**
 * 廣場西側海面：5 艘膠筏的控制器（上下船、開船、載人、撞船、游泳、救人、船上丟殼）。
 * 座位／落水／救人由伺服器判定；位置由駕駛回報（10Hz）。伺服器還沒更新時＝只有自己看得到（本機模式）。
 */
import * as THREE from 'three';
import { makePlayerAvatar, posePlazaStand, posePlazaWalkCycle, plazaGaitRate, ensurePlazaSmokeCig, getPlazaSmokeCig, clearPlazaSmokeCig, type PlayerRig, type SmokeSitPoseOpts } from '../../dm/character';
import { makeMeshHelpers } from '../../dm/mesh';
import { toast, toastTop } from '../../ui/dom';
import { rewardToast, clearRewardToasts } from '../../ui/rewardToast';
import { walkKeys, joy, plazaWalkSpeedNow } from '../../world/walkSeat';
import { walkAmpOf } from '../../world/walkSpeed';
import type { PlazaClient } from '../hubClient';
import type { PlazaWorldView } from '../worldView';
import type { Raft } from '../../sea/seaModels';
import {
  PB, SEATS, dockSlot, BIG, isBig, seatsOf, emptySeats, distToBoat, boatLandPt, hullHalfOf, stepPlazaBoat, pushStatic, pushFromBoat, isHardRam, stepSwim, freePassengerSeat, boatEmpty,
  distToLand, landSpot, hullPts, knockSpot, ramKnockSeats, boatBob, pierNearest, dockEdge, avoidBoxes, nearestDrift, type ScreenBox, DRIFT, type Hull,
  stackActs, ACT_STACK_IDS, actStackSkipLeft,
} from './boatLogic';
import { onIsletWalk, isletDiveSpot, isletFogDist } from '../islet';
import { TOILET_MARK, toiletFogDist, toiletNear, onToiletWalk, toiletDiveSpot } from '../toiletMark';
import { fogCullHidden, beyondFogFar, fogDrawRange } from '../fogCull';
import { plazaSfxAudible } from '../sfxHear';
import { poseRider, swimPetSpot } from './boatPose';
import { makePlazaSea, type PlazaSea } from './boatScene';
import { openRacks, closeRacks, onRackSnap, onRackUpd, onRackGone, onRackStolen, onCargo, onLoad, rackSpill, rackSlow, rackPush, rackBeforeLeave, rackKey, tickRacks, rackDbg, rackNavPoints } from './plazaRacks';
import {
  loadBoatAp, saveBoatAp, stepBoatAutopilot, boatApManualInterrupt,
  boatStaticNavObs, boatPeerNavObs, boatRackNavObs, newBoatApRuntime,
  BOAT_AP_ROUTE_LABEL, BOAT_AP_SPEED_LABEL,
  type BoatApSettings, type BoatApRuntime, type BoatApRoute, type BoatApSpeed,
} from './boatAutopilot';
import type { RadarPlayer } from './rackRadar';
import { openFish, closeFish, tickFish, fishKey, fishHoldsInput, fishActive, fishApNeedsTrollSpeed, fishInviteBusy, onFishBig, fishDbg, fishFaceYaw, fishCanWalk, fishPostPose, fishRejoined, fishSyncFill, fishBodyVerts, fishFpOn, fishFpVm, fishPoseNow, fishPhaseNow, fishLureOut } from './plazaFish';
import { TOP_STACK_ID, syncTopStackVars, clearTopStackVars, plazaTopStackKind, applyPlazaTopStackKind, plazaTopHudFlags } from './topStack';
import { DECK, deckOf, FISH, chargePower, castFlyPoint, castFlyDur, deckStart, deckClamp, stepDeck, yawOf, standCam, standWantYaw, applyBoatSpdHud, BOAT_SPD_UNIT, isLure, keyboardTrollThr, lureWaitSt, anyPassengerLureWait, TROLL_DRIVE_TIP, trollChipVisible, apPanelCat, apPanelShown, type ApPanelCat, type ItemKey } from './fishLogic';
import { makeRod, makeFishLineMat, type Rod } from './fishRod';
import { CAST_RELEASE_S } from './castArc';
import { newFishPose, stepFishPose, applyFishPose, fishPoseDecodeInto, rodTipWorld, jerkFromSync, fishingBusySt, type FishPoseSt, type FishPoseIn } from './fishPose';
import { FISH_SYNC, newFishSync, copyFishSync, fishSyncDue, fishSyncLost, fishBadgeOf, fishLineOut, fishLineEnd, remoteFightSide, remoteReelSide, type FishSyncMsg } from './fishSync';
import { makeFishMesh, fishMaterial } from './fishModel';
import { tackleGeometry } from '../../shop/tackleModel';
import { hangLineEnd, hangTackleScale, lineTackleScale, tackleTieLocal } from './lineTackle';
import { decodeTackleTn } from './fishTackleSync';
import { openFishTrophy, closeFishTrophy } from './fishTrophy';
import { openWeighHoist, closeWeighHoist } from './weighHoist';
import { openSurgeView, closeSurgeView, onSurgeState, onSurgeEvt, onSurgeNext, tickSurgeView, surgeRadars } from './surgeView';
import { HOIST_S, HOIST_TIP_DROP, fishLenM, newHoist, startHoist, stopHoist, stepHoist, hoistDone, hoistMouth, hoistPitch, hoistYaw, fishCenterFromMouth, type Hoist } from './fishHoist';
import { newVisStash, visHide, visRestore } from './fishReplayStage';
import { clampBoatLook, tiltLook, newBoatYaw, stepBoatYaw, wrapYaw } from './boatLook';
import { makeBoatNet, type BoatNet, type BoatDto, type SwimDto, type ChuteDto, type RamDto, type BoatPosesDto, type BoatsSnap, type DriftBox, type DriftSnap, type DriftClaimed, type DriftShare, type DriftTide, type DriftPull } from './boatNet';
import { CHUTE, chuteLanded, chuteOffshore, newChute, planeAt, stepChute, wrapHeading, type ChuteSt } from './chuteLogic';
import { makeChuteView, type ChuteView } from './chuteView';

/** 沒有遠端名單時重用空陣列，避免雷達每次重畫都配一個新物件 */
const EMPTY_RADAR_PLAYERS: readonly RadarPlayer[] = [];

export type BoatSfx = 'splash' | 'bump' | 'hit' | 'dock' | 'launch' | 'warn';
export type PlazaBoatDeps = {
  scene: THREE.Scene;
  coarse: boolean;
  fog: () => THREE.Fog | null;
  /** 廣場吊燈位置（夜晚地面光池） */
  plazaLamps?: readonly (readonly [number, number])[];
  client: () => PlazaClient | null;
  myConn: () => string;
  myNick: () => string;
  view: () => PlazaWorldView | null;
  /** 自己的廣場 avatar（第三人稱同一個） */
  me: () => PlayerRig | null;
  walkPos: THREE.Vector3;
  setYaw: (y: number) => void;
  /** 目前鏡頭朝向（玩家拖曳轉的那個 yaw，世界座標）；船上站著釣魚時鏡頭繞人轉用 */
  getYaw?: () => number;
  /** 可以互動（在廣場走動、沒坐著、沒開選單） */
  canAct: () => boolean;
  sfx: (k: BoatSfx) => void;
  /** 釣魚收線棘輪音：接到遊戲 sfx 總線（音量／靜音跟設定走） */
  sfxBus?: () => { ac: AudioContext; dest: AudioNode } | null;
  /** 船上丟殼：target＝要丟的人（null＝丟進海裡）；回 false＝節流中沒丟 */
  throwShell: (from: THREE.Vector3, target: { connId: string; nick: string } | null, to: THREE.Vector3) => boolean;
  /** 船上抽菸：吸菸區同一套「抽一口」的目前進度（null＝沒在抽／不能抽） */
  smoke?: () => SmokeSitPoseOpts | null;
  /** 伺服器發的獎金入帳（跟其他廣場獎勵同一條路） */
  grantMoney?: (amount: number, via: string) => void;
  /** 蚵棚：本機錢包（升級扣錢、偷拉罰款）與雜貨店買的蚵棚組合包 */
  getMoney?: () => number;
  spendMoney?: (n: number, via: string) => boolean;
  fineMoney?: (n: number, via: string) => number;
  rackKits?: () => number;
  addRackKits?: (d: number) => void;
  /** 釣具（雜貨店買的竿／餌／假魚，存檔）；蚵仔肉當餌：今天還能帶幾塊、用掉一塊 */
  fishGear?: (id: string) => number;
  addFishGear?: (id: string, d: number) => void;
  fishOyster?: () => number;
  useFishOyster?: () => void;
  /** 是否擁有並啟用自動舵機（雜貨店廣場外觀／gearOn） */
  hasAutoHelm?: () => boolean;
};

type Mode = 'walk' | 'boat' | 'swim' | 'chute';
type BoatSt = Hull & { id: number; seats: string[]; tx: number; tz: number; th: number; tv: number; netT: number; sway: number; steer: number; wakeT: number; bumpT: number; y: number; rx: number; rz: number; fake?: { t: number; r: number; cx: number; cz: number } };
type SwimSt = { connId: string; x: number; z: number; h: number; tx: number; tz: number; th: number; fake?: boolean; /** 0～1：在游（自由式）／踩水，平滑 */ k?: number };
type Prompt = { kind: 'board' | 'ride' | 'leave' | 'rescue' | 'climb' | 'out' | 'full' | 'dive'; label: string; boat?: number; conn?: string };

const ICON = {
  boat: '<svg viewBox="0 0 24 24"><path d="M3 15h18l-3 4H6z"/><path d="M12 15V5l5 7h-5"/></svg>',
  seat: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2.2"/><path d="M8 21v-6h8M12 8v7"/><path d="M3 18h18"/></svg>',
  dock: '<svg viewBox="0 0 24 24"><path d="M3 12h18M6 12v8M12 12v8M18 12v8"/><path d="M8 8l4-4 4 4"/></svg>',
  rescue: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M6.3 6.3l3.2 3.2M14.5 14.5l3.2 3.2M17.7 6.3l-3.2 3.2M9.5 14.5l-3.2 3.2"/></svg>',
  dive: '<svg viewBox="0 0 24 24"><path d="M12 3v9M8 8l4 4 4-4"/><path d="M3 17c2 0 2-1.5 4.5-1.5S10 17 12 17s2-1.5 4.5-1.5S19 17 21 17M3 21c2 0 2-1.5 4.5-1.5S10 21 12 21s2-1.5 4.5-1.5S19 21 21 21"/></svg>',
  chute: '<svg viewBox="0 0 24 24"><path d="M4 11a8 8 0 0 1 16 0"/><path d="M4 11c2 0 2 2 4 2s2-2 4-2 2 2 4 2 2-2 4-2"/><path d="M8 13l4 7 4-7"/></svg>',
  shell: '<svg viewBox="0 0 24 24"><path d="M4 14c0-5 4-9 8-9s8 4 8 9c-3 2-13 2-16 0z"/><path d="M12 5v10M8 7l2 8M16 7l-2 8"/></svg>',
  climb: '<svg viewBox="0 0 24 24"><path d="M6 21V9M18 21V9M6 12h12M6 17h12"/><path d="M9 6l3-3 3 3"/></svg>',
};

let D: PlazaBoatDeps | null = null;
let sea: PlazaSea | null = null;
let net: BoatNet | null = null;
let boats: BoatSt[] = [];
const swimmers = new Map<string, SwimSt>();
type ChutePeer = ChuteSt & { connId: string; tx: number; ty: number; tz: number; th: number };
const chutes = new Map<string, ChutePeer>();
let mode: Mode = 'walk';
let myBoat = -1, mySeat = -1;
const mySwim = { x: 0, z: 0, h: 0 };
let myChute: ChuteSt | null = null;
let chuteView: ChuteView | null = null;
let chuteAcc = 0, chuteLandBusy = false;
/** 伺服器時間 − 本機 performance.now()，飛機與風對齊 */
let serverSkew = 0;
const serverNow = () => performance.now() + serverSkew;
let mySwimK = 0;
let own: Raft | null = null;
/** 自己坐的船模：膠筏／大船各建一次，上哪艘就用哪個（own 指向目前那個） */
let ownRaft: Raft | null = null, ownBig: Raft | null = null, ownRaftAnchors: THREE.Object3D[] = [], ownBigAnchors: THREE.Object3D[] = [];
/** 精彩回放（CR-32）：現場的船／其他玩家藏起來（rpHide）；替身船（第一次回放才建，之後重複用） */
let rpHide = false, rpRaft: Raft | null = null;
const rpVis = newVisStash();
let ownAnchors: THREE.Object3D[] = [];
let localOnly = false, localNoticed = false;
let driveAcc = 0, swimAcc = 0, ramCd = 0, throwCd = 0, throwAnim = 0, mySway = 0, busy = false, splashT = 0, t = 0;
let prompt: Prompt | null = null;
let ui: {
  root: HTMLDivElement; act: HTMLButtonElement; shell: HTMLButtonElement; dive: HTMLButtonElement; chute: HTMLButtonElement; note: HTMLDivElement;
  dock: HTMLDivElement; dockArrow: HTMLElement; dockLbl: HTMLSpanElement;
  spd: HTMLDivElement; spdV: HTMLElement; spdZ: HTMLElement; spdTip: HTMLElement;
  ap: HTMLDivElement;
} | null = null;
let ap: BoatApSettings = loadBoatAp();
let apRt: BoatApRuntime = newBoatApRuntime();
const staticNavObs = boatStaticNavObs();
let resyncT = 0;
// 漂流箱（伺服器給位置；撈到由伺服器判定）
let drifts: DriftBox[] = [];
/** 漂流箱金額（伺服器會送；2026-11-28 $2,500～$5,000；進場前先用這個顯示） */
let driftPay = { min: 2500, max: 5000 };
/** 最新一包漂流箱設定（漂流潮、金箱、今日加碼） */
let driftCfg: DriftSnap | null = null;
/** 金箱子：上次提示「要幾個人一起拉」的時間（別一直跳） */
let goldNoteT = -99;
let driftBusy = false, driftCd = 0, driftCapNoted = false;
/** 每次開網頁只提示一次 */
let driftHinted = false;
const mounted = new Set<string>();
const fakeRigs = new Map<string, PlayerRig>();
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), _cp = { x: 0, y: 0, z: 0 }, _cl = { x: 0, y: 0, z: 0 };
let camSnap = true;
/** 沙洲被霧蓋住時不畫（獨立 mesh） */
let isletFogHid = false;
let toiletFogHid = false, toiletHinted = false;
const _o = new THREE.Object3D(), _v = new THREE.Vector3(), _e = new THREE.Euler();

const fwd = (h: number) => [-Math.sin(h), -Math.cos(h)] as const;
const myId = () => D?.myConn() || 'me';
const isMe = (c: string) => !!c && c === myId();

function newBoat(i: number): BoatSt {
  const d = dockSlot(i);
  return { id: i, x: d.x, z: d.z, h: d.h, v: 0, seats: emptySeats(i), tx: d.x, tz: d.z, th: d.h, tv: 0, netT: 0, sway: 0, steer: 0, wakeT: 0, bumpT: 0, y: PB.waterY, rx: 0, rz: 0 };
}

// ---------------- UI ----------------
function buildUi() {
  if (ui) return;
  const root = document.createElement('div'); root.id = 'boatUi';
  const mk = (id: string, ic: string, label: string, key: string) => {
    const b = document.createElement('button'); b.id = id; b.type = 'button'; b.className = 'boatBtn';
    b.innerHTML = `<i class="boatIc">${ic}</i><span class="lbl">${label}</span><span class="key"> (${key})</span>`;
    root.appendChild(b); return b;
  };
  const act = mk('boatAct', ICON.boat, '上船', 'E');
  const shell = mk('boatShell', ICON.shell, '丟殼', 'F');
  const dive = mk('boatDive', ICON.dive, '跳水', 'X');
  const chute = mk('boatChute', ICON.chute, '跳傘', 'C');
  const note = document.createElement('div'); note.id = 'boatNote'; root.appendChild(note);
  const spd = document.createElement('div'); spd.id = 'boatSpd'; spd.setAttribute('role', 'status'); spd.setAttribute('aria-live', 'polite'); spd.setAttribute('aria-label', '船速');
  const spdRow = document.createElement('div'); spdRow.className = 'bspRow';
  const spdV = document.createElement('span'); spdV.className = 'bspV';
  const spdU = document.createElement('span'); spdU.className = 'bspU'; spdU.textContent = BOAT_SPD_UNIT;
  const spdZ = document.createElement('span'); spdZ.className = 'bspZ';
  spdRow.append(spdV, spdU, spdZ);
  const spdTip = document.createElement('div'); spdTip.className = 'bspTip';
  spd.append(spdRow, spdTip); root.appendChild(spd);
  const apEl = document.createElement('div'); apEl.id = 'boatAp'; apEl.setAttribute('role', 'group'); apEl.setAttribute('aria-label', '自動駕駛');
  apEl.dataset.st = 'full';
  // 一整列：開關、路線、船速；釣魚中縮成最左邊那顆小鈕（.bapOpen，點了展開）。沒有說明小字
  apEl.innerHTML = `<button type="button" class="bapOpen" data-ap="open" aria-label="自動駕駛設定">自駕：關</button>`
    + `<button type="button" class="bapToggle" data-ap="tog" aria-label="自動駕駛開關">自駕：關</button>`
    + `<span class="bapGrp bapRt" role="group" aria-label="路線">`
    + `<button type="button" class="bapChip" data-ap="route" data-v="wander">${BOAT_AP_ROUTE_LABEL.wander}</button>`
    + `<button type="button" class="bapChip" data-ap="route" data-v="loop">${BOAT_AP_ROUTE_LABEL.loop}</button></span>`
    + `<span class="bapGrp bapSp" role="group" aria-label="船速">`
    + `<button type="button" class="bapChip" data-ap="spd" data-v="slow" aria-label="船速慢">${BOAT_AP_SPEED_LABEL.slow}</button>`
    + `<button type="button" class="bapChip" data-ap="spd" data-v="mid" aria-label="船速中">${BOAT_AP_SPEED_LABEL.mid}</button>`
    + `<button type="button" class="bapChip" data-ap="spd" data-v="fast" aria-label="船速快">${BOAT_AP_SPEED_LABEL.fast}</button></span>`;
  apEl.addEventListener('pointerdown', e => e.stopPropagation());
  apEl.addEventListener('click', e => {
    e.stopPropagation();
    const t = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!t) return;
    const kind = t.dataset.ap;
    if (kind === 'open') { apOpen = !apOpen; syncApUi(); return; }
    if (kind === 'tog') {
      ap.on = !ap.on;
      if (ap.on) {
        const b = boats[myBoat];
        if (b) { apRt.wander.wx = b.x; apRt.wander.wz = b.z; }
        apRt.via.until = 0;
        apRt.path = []; apRt.pathI = 0; apRt.pathAge = 99;
        apRt.loopRing = []; apRt.loopRingHash = 0; apRt.loopWpI = -1; apRt.loopFailI = -1;
        apRt.spinAcc = 0; apRt.orbAcc = 0; apRt.blockedGoalT = 0;
        apRt.spinX = b?.x ?? 0; apRt.spinZ = b?.z ?? 0; apRt.prevH = b?.h ?? 0;
        toast('自動駕駛開啟', '#9fe0ff', 1.6);
      } else toast('自動駕駛關閉', '#9fe0ff', 1.4);
      saveBoatAp(ap); syncApUi(); return;
    }
    if (kind === 'route') {
      const v = t.dataset.v as BoatApRoute;
      if (v === 'wander' || v === 'loop') { ap.route = v; saveBoatAp(ap); syncApUi(); }
      return;
    }
    if (kind === 'spd') {
      const v = t.dataset.v as BoatApSpeed;
      if (v === 'slow' || v === 'mid' || v === 'fast') { ap.speed = v; saveBoatAp(ap); syncApUi(); }
    }
  });
  // 頂端堆疊：魚群湧現細條、自動駕駛列都放在這一欄，不會互相蓋（魚群細條由 surgeView 掛進來）
  const stack = document.createElement('div'); stack.id = TOP_STACK_ID;
  stack.appendChild(apEl); root.appendChild(stack);
  // 碼頭方向指示：碼頭不在畫面內（或很遠）時，貼在畫面邊緣指向碼頭
  const dock = document.createElement('div'); dock.id = 'boatDockInd'; dock.setAttribute('aria-hidden', 'true');
  dock.innerHTML = `<i class="dockArrow"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M8 12h8M13 8.5l3.5 3.5-3.5 3.5"/></svg></i><span class="dockLbl"></span>`;
  root.appendChild(dock);
  const tap = (b: HTMLButtonElement, f: () => void) => b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); f(); });
  tap(act, () => doPrompt()); tap(shell, () => throwFromBoat()); tap(dive, () => { if (mode === 'walk') void diveFromIslet(); else void jumpIn(); });
  tap(chute, () => { void startChute(); });
  for (const b of [act, shell, dive, chute]) b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); });
  document.body.appendChild(root);
  ui = { root, act, shell, dive, chute, note, dock, dockArrow: dock.querySelector('.dockArrow') as HTMLElement, dockLbl: dock.querySelector('.dockLbl') as HTMLSpanElement, spd, spdV, spdZ, spdTip, ap: apEl };
  syncApUi();
}
function stopAutopilot(msg?: string) {
  if (!ap.on) return;
  ap.on = false;
  syncApUi();
  if (msg) toast(msg, '#9fe0ff', 1.6);
}
/** 自動駕駛列目前被點開（釣魚等魚時縮成小鈕，點了才展開）；換釣魚階段類別就收回去 */
let apOpen = false;
let apCat: ApPanelCat = 'full';
function syncApUi() {
  if (!ui) return;
  const own = !!D?.hasAutoHelm?.();
  const drive = mode === 'boat' && mySeat === 0;
  ui.ap.classList.toggle('on', own && drive);
  document.body.classList.toggle('plazaApOn', ap.on && drive);
  const cat = apPanelCat(fishPhaseNow());
  if (cat !== apCat) { apCat = cat; apOpen = false; }
  const st = apPanelShown(cat, apOpen);
  if (ui.ap.dataset.st !== st) { ui.ap.dataset.st = st; syncTopStackVars(); }
  const label = ap.on ? '自駕：開' : '自駕：關';
  for (const sel of ['.bapToggle', '.bapOpen']) {
    const b = ui.ap.querySelector(sel) as HTMLButtonElement | null;
    if (!b) continue;
    if (b.textContent !== label) b.textContent = label;
    b.classList.toggle('sel', ap.on);
    b.setAttribute('aria-pressed', ap.on ? 'true' : 'false');
  }
  ui.ap.querySelectorAll<HTMLButtonElement>('.bapChip[data-ap="route"]').forEach(b => {
    const on = b.dataset.v === ap.route;
    b.classList.toggle('sel', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  ui.ap.querySelectorAll<HTMLButtonElement>('.bapChip[data-ap="spd"]').forEach(b => {
    const on = b.dataset.v === ap.speed;
    b.classList.toggle('sel', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}
function syncUi() {
  if (!ui) return;
  const p = prompt;
  ui.act.classList.toggle('on', !!p);
  if (p) {
    const ic = p.kind === 'leave' || p.kind === 'out' ? ICON.dock : p.kind === 'dive' ? ICON.dive : p.kind === 'rescue' ? ICON.rescue : p.kind === 'climb' ? ICON.climb : p.kind === 'ride' ? ICON.seat : ICON.boat;
    const lbl = ui.act.querySelector('.lbl')!;
    if (lbl.textContent !== p.label) { lbl.textContent = p.label; (ui.act.querySelector('.boatIc') as HTMLElement).innerHTML = ic; }
    ui.act.classList.toggle('dis', p.kind === 'full' || busy);
  }
  ui.shell.classList.toggle('on', mode === 'boat');
  const landDive = mode === 'walk' && !!D && (onIsletWalk(D.walkPos.x, D.walkPos.z) || onToiletWalk(D.walkPos.x, D.walkPos.z));
  ui.dive.classList.toggle('on', (mode === 'boat' || landDive) && mode !== 'chute');
  const boatNow = mode === 'boat' && myBoat >= 0 ? boats[myBoat] : null;
  ui.chute.classList.toggle('on', !!boatNow && !fishActive() && chuteOffshore(boatNow.x, boatNow.z));
  ui.chute.classList.toggle('dis', busy || (!localOnly && net?.supported() === false));
  // 站在沙洲／水泥塊上：跳水排進右下那一疊（藥品上面），蚵棚／釣魚那一欄再往上
  document.body.classList.toggle('plazaLandDive', landDive);
  { const n = performance.now(); if (n - actStackT > 120) { actStackT = n; layoutActStack(); } }
  document.body.classList.toggle('plazaBoating', mode !== 'walk');
  document.body.classList.toggle('plazaSwimming', mode === 'swim');
  document.body.classList.toggle('plazaChuting', mode === 'chute');
  refreshTopStackPos();
}
/** 魚群細條與自駕列共用：依畫面上看得見的釣魚列／船貨決定位置，不只看「在船上」。 */
export function refreshTopStackPos() {
  applyPlazaTopStackKind(plazaTopStackKind(plazaTopHudFlags()));
}
let actStackT = 0;
/** 右下所有操作鈕排成同一欄（由下往上：動作、藥品…跳水、丟殼、抽一口、釣魚操作、釣魚／蚵棚欄），一顆接一顆不會疊 */
function layoutActStack() {
  const els = ACT_STACK_IDS.map(id => document.getElementById(id));
  // 動作選單展開、橫放矮螢幕：照原本 CSS（情境鈕會讓開／改排一列）
  const off = !D || document.body.classList.contains('poseOpen') || innerHeight < 430;
  if (off) { clearActStack(); return; }
  const sa = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sa-bottom')) || 0;
  const roam = document.body.classList.contains('plazaRoam');
  const hs = els.map(e => {
    if (!e) return 0;
    if (actStackSkipLeft(e.id, e.parentElement?.id, roam)) return 0;
    const r = e.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return 0;
    const cs = getComputedStyle(e); return cs.display === 'none' || cs.visibility === 'hidden' ? 0 : Math.round(r.height);
  });
  const bs = stackActs(hs, sa + 16, 8);
  els.forEach((e, i) => {
    if (!e) return;
    if (bs[i] >= 0) {
      const v = bs[i] + 'px';
      if (e.style.getPropertyValue('bottom') !== v) e.style.setProperty('bottom', v, 'important');
    } else if (e.style.getPropertyValue('bottom')) e.style.removeProperty('bottom');
  });
}
function clearActStack() { for (const id of ACT_STACK_IDS) document.getElementById(id)?.style.removeProperty('bottom'); }
function note(s: string) { if (ui) { ui.note.textContent = s; ui.note.classList.toggle('on', !!s); } }
/** 駕駛開船時的提醒（拖釣／撞船／本機預覽）併進船速框第二行，不再另開一塊提示 */
function boatDriveTip(): string {
  if (mode !== 'boat' || mySeat !== 0 || myBoat < 0) return '';
  if (ap.on) return `自動駕駛・${BOAT_AP_ROUTE_LABEL[ap.route]}・${BOAT_AP_SPEED_LABEL[ap.speed]}`;
  if (localOnly) return '只有你看得到（伺服器未更新）';
  if (boatTrollingNow()) return TROLL_DRIVE_TIP;
  return '';
}
/** 駕駛看本機船速、乘客看同步過來的船速（b.v 已由 tv 內插）；只在數值或區間變了才改文字 */
function syncBoatSpd() {
  if (!ui) return;
  const b = mode === 'boat' && myBoat >= 0 ? boats[myBoat] : null;
  // 船速框只在拖釣時顯示：路亞假魚放出去、而且船在動（或開著自動駕駛）
  const show = !!b && trollChipVisible({ onBoat: true, lureOut: fishLureOut(), v: b.v, apOn: ap.on && mySeat === 0 });
  ui.spd.classList.toggle('on', show);
  if (b && show) applyBoatSpdHud({ root: ui.spd, v: ui.spdV, z: ui.spdZ, tip: ui.spdTip }, b.v, boatDriveTip());
}

// ---------------- 開／關 ----------------
export function openPlazaBoats(deps: PlazaBoatDeps) {
  closePlazaBoats();
  D = deps;
  sea = makePlazaSea(deps.scene, { coarse: deps.coarse, fog: deps.fog(), plazaLamps: deps.plazaLamps });
  chuteView = makeChuteView(deps.scene);
  boats = Array.from({ length: PB.count }, (_, i) => newBoat(i));
  drifts = []; driftBusy = false; driftCd = 0; isletFogHid = false; toiletFogHid = false; toiletHinted = false;
  swimmers.clear(); chutes.clear(); myChute = null; chuteLandBusy = false; mode = 'walk'; myBoat = mySeat = -1; localOnly = false; localNoticed = false; prompt = null; busy = false; camSnap = true;
  ap = loadBoatAp(); apRt = newBoatApRuntime();
  buildUi();
  const c = deps.client();
  if (c) {
    net = makeBoatNet(c, {
      seats: onSeats, poses: onPoses, ram: onRam, swimStart: s => upsertSwim(s, true), swimEnd: endSwim, chuteStart: onChuteStart, chuteEnd: endChute, chutePoses: onChutePoses, rescued: onRescued, state: onState,
      drift: onDrift, driftClaimed: onDriftClaimed, driftShare: onDriftShare, driftTide: onDriftTide, driftPull: onDriftPull,
      racks: onRackSnap, rackUpd: onRackUpd, rackGone: onRackGone, rackStolen: onRackStolen, cargo: onCargo, load: onLoad,
      fishBig: onFishBig, fishPose: onFishPose, fishSync: onFishSync, surgeState: onSurgeState, surge: onSurgeEvt, surgeNext: onSurgeNext, rejoined: () => { fishRejoined(); fishSyncRejoined(); },
    });
  } else localOnly = true;
  openSurgeView(deps.scene, ui!.root);
  openRacks({
    net: () => net, sea: () => sea, fogFar: () => D?.fog()?.far ?? 0,
    myBoat: () => (mode === 'boat' ? boats[myBoat] ?? null : null), mySeat: () => mySeat, localOnly: () => localOnly || !net,
    splash: (x, z, k) => splash(x, z, k), sfx: k => D?.sfx(k),
    grantMoney: (n, via) => D?.grantMoney?.(n, via), getMoney: () => D?.getMoney?.() ?? 0, spendMoney: (n, via) => D?.spendMoney?.(n, via) ?? false,
    fineMoney: (n, via) => D?.fineMoney?.(n, via) ?? 0, kits: () => D?.rackKits?.() ?? 0, addKits: d => D?.addRackKits?.(d),
    players: () => D?.view()?.remoteList() ?? EMPTY_RADAR_PLAYERS,
    boats: () => boats,
    surge: () => surgeRadars(),
  }, ui!.root);
  openFish({
    net: () => net, scene: deps.scene, mode: () => mode,
    myBoat: () => (mode === 'boat' ? boats[myBoat] ?? null : null), mySeat: () => (mode === 'boat' ? mySeat : -1),
    walkPos: () => D?.walkPos ?? { x: 0, z: 0 }, walkYaw: () => D?.getYaw?.(), canAct: () => !!D?.canAct(), me: () => D?.me() ?? null, localOnly: () => localOnly || !net,
    splash: (x, z, k) => splash(x, z, k), sfx: k => D?.sfx(k), sfxBus: () => D?.sfxBus?.() ?? null, grantMoney: (n, via) => D?.grantMoney?.(n, via),
    gear: id => D?.fishGear?.(id) ?? 0, addGear: (id, d) => D?.addFishGear?.(id, d), oyster: () => D?.fishOyster?.() ?? 0, useOyster: () => D?.useFishOyster?.(),
    replayStage: setReplayStage, replayBoat, lo: () => !!D?.coarse, boatApOn: () => ap.on && mode === 'boat' && mySeat === 0,
    boatApStop: msg => stopAutopilot(msg), topStackSync: refreshTopStackPos,
  }, ui!.root);
  try { openFishTrophy(deps.scene); } catch { /* 展示架失敗不影響海面玩法 */ }
  try { openWeighHoist(deps.scene); } catch { /* 過磅吊架失敗不影響海面玩法 */ }
  syncUi();
}
/** 精彩回放：藏起現場的船（instanced 船、自己開的那艘、船頭燈）與其他玩家；false＝照原樣還原 */
function setReplayStage(on: boolean) {
  if (on === rpHide) return;
  rpHide = on;
  D?.view()?.setReplayHide?.(on);
  if (on) {
    if (sea) { visHide(rpVis, sea.near); visHide(rpVis, sea.far); }
    for (const r of fakeRigs.values()) visHide(rpVis, r.outer);
    if (own) own.g.visible = false;
  } else {
    visRestore(rpVis);
    if (rpRaft) rpRaft.g.visible = false;
    if (own) own.g.visible = mode === 'boat';
  }
}
/** 回放替身船：跟自己開的那艘同一個模型，平常藏著 */
function replayBoat() {
  if (!rpRaft && sea) { rpRaft = sea.makeOwnRaft(); rpRaft.g.name = 'fishReplayBoat'; rpRaft.g.visible = false; }
  return rpRaft?.g ?? null;
}
export function closePlazaBoats() {
  if (!D) return;
  // 還在船上／水裡就離開廣場：下次進場站在碼頭口
  if (mode !== 'walk') { D.walkPos.x = PB.shoreX + 1.2; D.walkPos.z = 0; restoreMe(); }
  clearRewardToasts();
  for (const c of mounted) D.view()?.setRemoteMount(c, null);
  mounted.clear();
  D.view()?.setSeaView(false);
  for (const r of fakeRigs.values()) r.outer.removeFromParent();
  fakeRigs.clear();
  closeRacks();
  closeSurgeView();
  clearTopStackVars();
  closeFish();
  closeFishTrophy();
  closeWeighHoist();
  setReplayStage(false);
  for (const c of [...fishers.keys()]) dropFisher(c);
  stand.on = false;
  net?.close(); net = null;
  chuteView?.dispose(); chuteView = null;
  sea?.dispose(); sea = null; own = null; ownAnchors = []; ownRaft = ownBig = null; ownRaftAnchors = []; ownBigAnchors = []; rpRaft = null;
  ui?.root.remove(); ui = null;
  document.body.classList.remove('plazaBoating', 'plazaSwimming', 'plazaLandDive', 'plazaChuting'); clearActStack();
  mode = 'walk'; myBoat = mySeat = -1; boats = []; swimmers.clear(); chutes.clear(); myChute = null; drifts = [];
  D = null;
}
export const plazaBoatsActive = () => !!D && mode !== 'walk';
/** main.ts：人物都擺好之後（camTick 之後）套釣魚動作／釣竿／釣線 */
export function plazaFishPostPose(dt: number) { if (D) fishPostPose(Math.min(dt, 0.1)); }
export { fishActive as plazaFishing, fishInviteBusy };
/** 第一人稱釣魚中（鏡頭在頭上、藏自己、畫前景手＋竿）；前景給 main 最後一趟畫 */
export const plazaFishFp = () => !!D && fishFpOn();
export const plazaFishFpVm = () => (D ? fishFpVm() : null);
/** 釣魚中：岸上不能走（搖桿拿去拉魚／瞄準） */
export const plazaFishBlocksWalk = () => !!D && fishActive() && fishHoldsInput();
/** 游泳時寵物站在背上：回背上那一點的世界座標＋朝向（不在游泳＝null） */
const _back = new THREE.Vector3();
export function plazaSwimBack(groundPet = false): { x: number; y: number; z: number; yaw: number } | null {
  if (!D || mode !== 'swim') return null;
  const rig = D.me(); if (!rig) return null;
  const sp = swimPetSpot(swimForce ?? mySwimK, groundPet);
  _back.set(0, sp.y, sp.z).applyEuler(rig.outer.rotation).add(rig.outer.position);
  return { x: _back.x, y: _back.y, z: _back.z, yaw: mySwim.h };
}
export const plazaBoatsMode = () => mode;
export const plazaBoatsOpen = () => !!D;

// ---------------- 伺服器事件 ----------------
function onState(s: BoatsSnap | null, soft = false) {
  if (!s) {
    localOnly = true;
    if (!localNoticed) { localNoticed = true; toastTop('海上同步還沒開放（伺服器未更新）：先只有你看得到自己的船'); }
    return;
  }
  localOnly = false;
  const wasBoat = myBoat, wasMode = mode;
  // 定期對帳：自己正在上下船時不要拿舊快照蓋掉
  if (soft && busy) return;
  for (const b of s.boats) onSeats(b, !soft);
  for (const k of [...swimmers.keys()]) if (!swimmers.get(k)!.fake) swimmers.delete(k);
  for (const w of s.swimmers) upsertSwim(w, !soft);
  if (s.t) serverSkew = s.t - performance.now();
  for (const k of [...chutes.keys()]) chutes.delete(k);
  for (const c of s.chutes) upsertChute(c, true);
  if (soft) return;
  // 重連後：伺服器沒有我的座位／泳者紀錄（重開或斷線太久）＝回岸上
  const me = myId();
  const stillOn = s.boats.some(b => b.seats.includes(me)), stillSwim = s.swimmers.some(w => w.connId === me), stillChute = s.chutes.some(c => c.connId === me);
  if (wasMode === 'boat' && !stillOn) {
    const b = boats[wasBoat];
    if (b && mySeat === 0 && boatEmpty(b.seats)) {
      // 船還在原地等：坐回駕駛座
      void net?.board(b.id, 0).then(r => { if (!r.ok) forceAshore('連線重新整理了，先回到碼頭'); else if (r.boat) onSeats(r.boat); });
    } else forceAshore('連線重新整理了，先回到碼頭');
  } else if (wasMode === 'swim' && !stillSwim) forceAshore('連線重新整理了，先回到碼頭');
  else if (wasMode === 'chute' && !stillChute) {
    if (stillSwim) { const w = s.swimmers.find(q => q.connId === me); if (w) { myChute = null; becomeSwimmer(w.x, w.z, w.h); } }
    else forceAshore('連線重新整理了，先回到碼頭');
  } else if (wasMode === 'chute' && stillChute && myChute) {
    const c = s.chutes.find(q => q.connId === me)!;
    myChute.x = c.x; myChute.y = c.y; myChute.z = c.z; myChute.h = wrapHeading(c.h); myChute.open = c.open;
  }
}
function onDrift(s: DriftSnap) {
  drifts = s.boxes.slice(0, 14);
  driftPay = { min: s.minPay, max: s.maxPay };
  // 整包廣播不帶我的 bonusLeft：沿用進場時拿到的
  const left = driftCfg?.bonusLeft ?? s.bonusLeft;
  driftCfg = { ...s, bonusLeft: s.bonusLeft || left };
}
/** 漂流潮開始（台北整點）：大字提示，不說在哪 */
function onDriftTide(e: DriftTide) {
  if (!D) return;
  // 岸上的人只看字、不播海上音效（反之船上才聽到）
  if (mode !== 'walk') D.sfx('launch');
  toastTop(`漂流潮來了！接下來 20 分鐘海上多了 ${e.n} 個漂流箱${e.gold ? '，還有一個金色大箱子（要 2 個人以上一起拉）' : ''}`, 4);
}
/** 有人在拉金箱子：附近的人看得到，叫人來幫忙 */
function onDriftPull(e: DriftPull) {
  const b = drifts.find(d => d.key === e.key); if (!b || !D || mode === 'walk') return;
  const me = mode === 'boat' ? boats[myBoat] : mySwim; if (!me) return;
  if (Math.hypot(b.x - me.x, b.z - me.z) > 60) return;
  if (t - goldNoteT < 2) return; goldNoteT = t;
  toast(`${e.nick || '有人'} 在拉金色大箱子（${e.n}／${e.need} 人），快來一起拉！`, '#ffd76a', 2);
}
/** 獎勵提示文字：分錢、今天第一次加碼 */
function driftLabel(head: string, n: number, bonus: number, gold: boolean) {
  const parts = [head];
  if (n > 1) parts.push(gold ? `${n} 人平分` : `全船 ${n} 人平分`);
  if (bonus > 0) parts.push(`今日第一次 +${money(bonus)}`);
  return parts.join('・');
}
function onDriftClaimed(e: DriftClaimed) {
  const b = drifts.find(d => d.key === e.key);
  drifts = drifts.filter(d => d.key !== e.key);
  if (b) splash(b.x, b.z, 1.2);
  // 自己撈到的入帳在 DriftClaim 的回應裡處理（只入一次）；別人撈到：小公告
  // 同船分錢的人另外收到 DriftShare（自己的獎勵提示），這裡就不再放公告
  if (!isMe(e.connId) && e.pay > 0 && !sharedKeys.has(e.key)) rewardToast(`${e.nick || '有人'} ${e.gold ? '一起拉上金色大箱子' : '撈到漂流箱'}${e.n > 1 ? `（${e.n} 人平分）` : ''}`, money(e.pay), 'feed', `drift:${e.key}`);
}
const sharedKeys = new Set<number>();
/** 同船有人撈到：我分到的錢（伺服器已記 income），入帳＋自己的獎勵提示 */
function onDriftShare(e: DriftShare) {
  if (e.pay <= 0) return;
  sharedKeys.add(e.key); if (sharedKeys.size > 40) sharedKeys.delete(sharedKeys.values().next().value!);
  D?.grantMoney?.(e.pay + e.bonus, 'drift-share');
  D?.sfx('launch');
  if (e.bonus > 0 && driftCfg) driftCfg.bonusLeft = false;
  rewardToast(driftLabel(e.gold ? '拉上金色大箱子！' : `${e.by || '同船的人'} 撈到漂流箱`, e.n, e.bonus, e.gold), `+${money(e.pay + e.bonus)}`, 'mine', `drift:${e.key}`);
}
const money = (n: number) => `$${n.toLocaleString('zh-TW')}`;
function driftHint() {
  if (driftHinted || localOnly) return;
  driftHinted = true;
  // 只說有這回事，不說在哪（要自己出海找）
  later(1.8, () => toastTop(`海上藏著漂流箱（${money(driftPay.min)}～${money(driftPay.max)}），位置會換，要自己找；每個整點有 20 分鐘「漂流潮」。西邊海上的公共蚵棚熟了會亮燈，靠近可以拉蚵串回碼頭賣`));
}
/** 靠近漂流箱：請伺服器判定（伺服器用自己知道的船／泳者位置），成功才入帳 */
function tickDrift(dt: number, fogFar: number, cx: number, cz: number) {
  driftCd = Math.max(0, driftCd - dt);
  if (!D || !sea) return;
  for (const d of drifts) {
    if (beyondFogFar(Math.hypot(d.x - cx, d.z - cz), fogFar)) continue;
    const ph = t * DRIFT.bobHz + d.key * 1.3;
    sea.crate(d.x, PB.waterY + 0.02 + Math.sin(ph) * 0.07, d.z, d.key * 0.7 + Math.sin(ph * 0.4) * 0.3, Math.sin(ph * 0.8) * 0.08, Math.cos(ph * 0.9) * 0.08, !!d.gold);
  }
  if (mode === 'walk' || localOnly || driftBusy || driftCd > 0 || !net) return;
  const b = mode === 'boat' ? boats[myBoat] : null;
  const x = b ? b.x : mySwim.x, z = b ? b.z : mySwim.z;
  const n = nearestDrift(x, z, drifts);
  if (!n || n.dist > (n.box.gold ? (b ? DRIFT.goldBoatR : DRIFT.goldSwimR) : (b ? DRIFT.boatR : DRIFT.swimR))) return;
  const key = n.box.key;
  // 駕駛：先把最新位置送上去，伺服器才看得到我已經到了
  if (b && mySeat === 0) net.drive(b.id, b.x, b.z, b.h, b.v); else if (!b) net.swim(mySwim.x, mySwim.z, mySwim.h);
  driftBusy = true;
  void net.driftClaim(key).then(r => {
    driftBusy = false;
    if (r.ok && r.pay) {
      drifts = drifts.filter(d => d.key !== key);
      const bonus = r.bonus ?? 0;
      D?.grantMoney?.(r.pay + bonus, 'drift-box');
      if (bonus > 0 && driftCfg) driftCfg.bonusLeft = false;
      splash(n.box.x, n.box.z, r.gold ? 2.4 : 1.6); D?.sfx('launch');
      rewardToast(driftLabel(r.gold ? '拉上金色大箱子！' : '撈到漂流箱！', r.n ?? 1, bonus, !!r.gold), `+${money(r.pay + bonus)}`, 'mine', `drift:${key}`);
      driftCd = 1;
      return;
    }
    // 金箱子：一個人拉不動，要等別人一起拉（8 秒內）；每 1.5 秒再拉一次
    if (r.err === 'pull_more') {
      if (t - goldNoteT >= 2.5) { goldNoteT = t; toast(`金色大箱子太重了，要 ${r.need || 2} 個人一起拉（現在 ${r.n ?? 1} 人）`, '#ffd76a', 2); }
      driftCd = 1.5; return;
    }
    if (r.err === 'gold_cap') { toast('今天拉金色大箱子的次數用完了', '#ffb08a'); driftCd = 30; return; }
    if (r.err === 'gone') { drifts = drifts.filter(d => d.key !== key); return; }
    if (r.err === 'daily_cap') { if (!driftCapNoted) { driftCapNoted = true; toast('今天撈太多漂流箱了，明天再來', '#ffb08a'); } driftCd = 60; return; }
    // far／slow：位置還沒同步到，等一下再試
    driftCd = r.err === 'slow' ? 2 : 0.6;
  });
}
function forceAshore(msg: string) {
  if (!D) return;
  const b = boats[myBoat];
  if (b) b.seats = b.seats.map(c => (isMe(c) ? '' : c));
  restoreMe();
  D.walkPos.x = PB.shoreX + 1.2; D.walkPos.z = 0; D.setYaw(-Math.PI / 2);
  mode = 'walk'; myBoat = mySeat = -1; toast(msg, '#9fe0ff', 2);
  syncUi();
}
function onSeats(b: BoatDto, snap = false) {
  // 大船：伺服器有報才加進來（舊伺服器只有 10 艘膠筏，客戶端就不畫、不撞、不能上）
  if (!boats[b.id] && isBig(b.id) && boats.length === b.id) boats.push(newBoat(b.id));
  const s = boats[b.id]; if (!s) return;
  const me = myId();
  const before = s.seats.indexOf(me), after = b.seats.indexOf(me);
  s.seats = b.seats.slice();
  // 坐在船上的人一定不在水裡（從水裡爬上船時舊伺服器不會送 SwimEnd → 別人畫面上他一直泡在海底）
  for (const c of b.seats) if (c && !isMe(c) && swimmers.has(c) && !swimmers.get(c)!.fake) swimmers.delete(c);
  // 同一個人只會在一艘船上：別艘船上的舊座位清掉
  for (const o of boats) if (o !== s) for (let k = 0; k < o.seats.length; k++) if (o.seats[k] && b.seats.includes(o.seats[k]) && !isMe(o.seats[k])) o.seats[k] = '';
  const iDrive = mode === 'boat' && myBoat === b.id && mySeat === 0;
  if (!iDrive) {
    s.tx = b.x; s.tz = b.z; s.th = b.h; s.tv = b.v;
    if (snap || Math.hypot(s.x - b.x, s.z - b.z) > 8) { s.x = b.x; s.z = b.z; s.h = b.h; s.v = b.v; }
  }
  // 我被移出這艘（撞船由 BoatRam 處理；這裡處理伺服器主動清座位）
  if (before >= 0 && after < 0 && mode === 'boat' && myBoat === b.id && !busy) {
    if (!swimmers.has(me)) forceAshore('你已經不在船上了');
  }
}
function onPoses(p: BoatPosesDto) {
  const now = performance.now();
  for (const r of p.b) {
    const id = Number(r[0]); const s = boats[id]; if (!s || s.fake) continue;
    if (mode === 'boat' && myBoat === id && mySeat === 0) continue;
    s.tx = Number(r[1]); s.tz = Number(r[2]); s.th = Number(r[3]); s.tv = Number(r[4]); s.netT = now;
    if (Math.hypot(s.x - s.tx, s.z - s.tz) > 12) { s.x = s.tx; s.z = s.tz; s.h = s.th; }
  }
  for (const r of p.s) {
    const c = String(r[0]); if (isMe(c)) continue;
    const w = swimmers.get(c);
    if (w) { w.tx = Number(r[1]); w.tz = Number(r[2]); w.th = Number(r[3]); } else upsertSwim({ connId: c, x: Number(r[1]), z: Number(r[2]), h: Number(r[3]) }, true);
  }
}
function upsertSwim(s: SwimDto, snap: boolean) {
  if (isMe(s.connId)) return;
  // 在水裡就不在任何船上（落水／跳水的 BoatSeats 晚到也一樣）
  for (const b of boats) for (let k = 0; k < b.seats.length; k++) if (b.seats[k] === s.connId) b.seats[k] = '';
  const w = swimmers.get(s.connId);
  if (w) { w.tx = s.x; w.tz = s.z; w.th = s.h; if (snap) { w.x = s.x; w.z = s.z; w.h = s.h; } return; }
  swimmers.set(s.connId, { connId: s.connId, x: s.x, z: s.z, h: s.h, tx: s.x, tz: s.z, th: s.h });
  splash(s.x, s.z, 1);
}
function endSwim(connId: string) {
  if (isMe(connId)) return;
  swimmers.delete(connId);
}
function upsertChute(c: ChuteDto, snap: boolean) {
  if (isMe(c.connId)) return;
  for (const b of boats) for (let k = 0; k < b.seats.length; k++) if (b.seats[k] === c.connId) b.seats[k] = '';
  swimmers.delete(c.connId);
  const w = chutes.get(c.connId);
  if (w) {
    w.tx = c.x; w.ty = c.y; w.tz = c.z; w.th = c.h; w.open = c.open;
    if (snap) { w.x = c.x; w.y = c.y; w.z = c.z; w.h = c.h; }
    return;
  }
  const s = newChute(c.x, c.y, c.z, c.h); s.open = c.open;
  chutes.set(c.connId, { ...s, connId: c.connId, tx: c.x, ty: c.y, tz: c.z, th: c.h });
}
function onChuteStart(c: ChuteDto) { upsertChute(c, true); }
function endChute(connId: string) { if (!isMe(connId)) chutes.delete(connId); }
function onChutePoses(rows: [string, number, number, number, number, number][]) {
  for (const r of rows) {
    const id = String(r[0]); if (isMe(id)) continue;
    const w = chutes.get(id);
    if (w) { w.tx = Number(r[1]); w.ty = Number(r[2]); w.tz = Number(r[3]); w.th = Number(r[4]); w.open = Number(r[5]) !== 0; }
    else upsertChute({ connId: id, x: Number(r[1]), y: Number(r[2]), z: Number(r[3]), h: Number(r[4]), open: Number(r[5]) !== 0 }, true);
  }
}
function beginChute(x: number, y: number, z: number, h: number) {
  if (!D) return;
  const b = boats[myBoat];
  if (b) b.seats = b.seats.map(c => (isMe(c) ? '' : c));
  restoreMe();
  stopAutopilot();
  mode = 'chute'; myBoat = mySeat = -1; myChute = newChute(x, y, z, wrapHeading(h)); camSnap = true; chuteAcc = 0; chuteLandBusy = false;
  syncUi();
  toast('開傘後左右轉、前後調速度', '#9fe0ff', 2.2);
}
async function startChute() {
  if (mode !== 'boat' || !D || busy || fishActive()) return;
  const b = boats[myBoat]; if (!b) return;
  if (!chuteOffshore(b.x, b.z)) { toast('開到外海再跳傘', '#ffb08a'); return; }
  if (localOnly || b.fake || !net?.chuteStart) {
    const p = planeAt(serverNow());
    beginChute(p.x, p.y, p.z, p.h);
    return;
  }
  if (net.supported() === false) { toast('伺服器還沒更新，暫時不能跳傘', '#ffb08a'); return; }
  busy = true;
  const r = await net.chuteStart().finally(() => { busy = false; });
  if (!r.ok) { toast(r.err === 'old_server' ? '伺服器還沒更新，暫時不能跳傘' : (ERR[r.err ?? ''] ?? '跳不了'), '#ffb08a'); return; }
  if (r.boat) onSeats(r.boat);
  rackSpill(r);
  const c = r.chute; const p = c ?? planeAt(serverNow());
  beginChute(p.x, p.y, p.z, p.h);
}
async function finishChute() {
  if (!myChute || chuteLandBusy) return;
  const x = myChute.x, z = myChute.z, h = myChute.h;
  if (localOnly || !net) { myChute = null; becomeSwimmer(x, z, h); return; }
  chuteLandBusy = true;
  const r = await net.chuteLand().finally(() => { chuteLandBusy = false; });
  if (!r.ok) { if (r.err !== 'too_high' && r.err !== 'slow') toast(ERR[r.err ?? ''] ?? '落不下去', '#ffb08a'); return; }
  myChute = null;
  const s = r.swim; becomeSwimmer(s?.x ?? x, s?.z ?? z, s?.h ?? h);
}
function onRam(r: RamDto) {
  const tb = boats[r.target]; if (!D || !tb) return;
  const me = myId();
  const involvesMe = r.by === me || r.knocked.some(k => k.connId === me);
  // 跟自己無關且聽不見：不噴水花／不播撞船音（岸上不聽外海互撞）
  if (involvesMe || canHearSea(r.x, r.z)) {
    splash(r.x, r.z, 2);
    D.sfx('hit');
  }
  tb.v = tb.tv = 0; tb.sway = 1;
  // 對方船被撞得往外推一點（只是畫面，下一筆位置會校正）
  tb.x += r.ix * 0.8; tb.z += r.iz * 0.8;
  for (const k of r.knocked) {
    if (k.connId === me) {
      becomeSwimmer(k.x, k.z, k.h);
      toast(r.by === me ? '撞太猛，自己也掉下去了！' : `被 ${r.byNick || '別人'} 撞下水了！游回岸邊或等人救`, '#9fe0ff', 2.4);
    } else upsertSwim(k, true);
  }
  tb.seats = tb.seats.map(c => (r.knocked.some(k => k.connId === c) ? '' : c));
  if (r.by === me && r.knocked.length) toast(`撞翻了！${r.knocked.length} 人落水`, '#ffd23a', 1.6);
}
function onRescued(e: { boatId: number; seat: number; by: string }) {
  const b = boats[e.boatId]; if (!b || !D) return;
  b.seats[e.seat] = myId();
  mountMe(e.boatId, e.seat);
  toast(e.by ? `${e.by} 把你拉上船了` : '被拉上船了', '#9fe0ff', 1.6);
}

// ---------------- 自己上下船 ----------------
function ensureOwn(id = myBoat) {
  if (!sea) return own;
  const big = isBig(id);
  if (big && !ownBig) {
    ownBig = sea.makeOwnBig();
    ownBigAnchors = seatsOf(id).map(s => { const a = new THREE.Object3D(); a.position.set(s.x, s.y, s.z); ownBig!.body.add(a); return a; });
    ownBig.g.visible = false;
  } else if (!big && !ownRaft) {
    ownRaft = sea.makeOwnRaft();
    ownRaftAnchors = SEATS.map(s => { const a = new THREE.Object3D(); a.position.set(s.x, s.y, s.z); ownRaft!.body.add(a); return a; });
    ownRaft.g.visible = false;
  }
  const next = big ? ownBig : ownRaft;
  if (own && own !== next) own.g.visible = false;
  own = next; ownAnchors = big ? ownBigAnchors : ownRaftAnchors;
  return own;
}
function mountMe(id: number, seat: number) {
  if (!D) return;
  const rig = D.me(); const rf = ensureOwn(id); if (!rf) return;
  swimmers.delete(myId());
  mode = 'boat'; myBoat = id; mySeat = seat; camSnap = true;
  if (rig && ownAnchors[seat]) {
    ownAnchors[seat].add(rig.outer);
    rig.outer.position.set(0, 0, 0); rig.outer.rotation.set(0, 0, 0); rig.outer.visible = true;
  }
  D.sfx('dock');
  syncUi();
  driftHint();
}
function restoreMe() {
  const rig = D?.me();
  if (rig && D) {
    D.scene.attach(rig.outer);
    rig.outer.rotation.set(0, rig.outer.rotation.y, 0);
    posePlazaStand(rig);
    rig.handL.visible = rig.handR.visible = true;
  }
  if (own) own.g.visible = false;
}
function becomeSwimmer(x: number, z: number, h: number) {
  if (!D) return;
  const b = boats[myBoat];
  if (b) b.seats = b.seats.map(c => (isMe(c) ? '' : c));
  restoreMe();
  mode = 'swim'; myBoat = mySeat = -1; mySwim.x = x; mySwim.z = z; mySwim.h = wrapHeading(h); camSnap = true;
  splash(x, z, 1.4); D.sfx('splash');
  syncUi();
}
function landAt(x: number, z: number, yaw: number) {
  if (!D) return;
  restoreMe();
  mode = 'walk'; myBoat = mySeat = -1;
  D.walkPos.x = x; D.walkPos.z = z; D.setYaw(yaw);
  D.sfx('dock');
  syncUi();
}

async function board(id: number, seat: number) {
  const b = boats[id]; if (!b || busy || !D) return;
  if (localOnly || b.fake) {
    if (seat === 0 && b.seats[0]) return;
    b.seats[seat] = myId(); mountMe(id, seat);
    if (localOnly && !localNoticed) { localNoticed = true; toastTop('海上同步還沒開放（伺服器未更新）：先只有你看得到自己的船'); }
    return;
  }
  busy = true; syncUi();
  const r = await net!.board(id, seat).finally(() => { busy = false; });
  if (!r.ok) {
    if (r.err === 'old_server') { localOnly = true; busy = false; return board(id, seat); }
    console.debug('boat board fail', r.err, JSON.stringify(r.boat), D.walkPos.x.toFixed(2), D.walkPos.z.toFixed(2));
    toast(ERR[r.err ?? ''] ?? '上不了船', '#ffb08a'); if (r.boat) onSeats(r.boat); syncUi(); return;
  }
  if (r.boat) onSeats(r.boat, true);
  mountMe(id, r.seat ?? seat);
  ap.on = false; syncApUi();
  toast(mySeat === 0 ? '上船了！W／S 油門、A／D 轉向' : '上船了！坐穩了', '#9fe0ff', 1.6);
  if (mySeat === 0 && D?.hasAutoHelm?.()) toast('有自動舵機：畫面上方可開自動駕駛', '#9fe0ff', 2.2);
}
const ERR: Record<string, string> = {
  timeout: '連線卡住了，正在重新連線，等一下再試', not_joined: '重新連線中，等一下再試', offline: '還沒連上線，等一下再試',
  far: '離船太遠了', taken: '這艘已經有人在開了', full: '船上坐滿了', on_boat: '你已經在船上了', seated: '先站起來再上船', carrying: '抱著人不能上船',
  fast: '船開太快，等它慢下來', far_shore: '離岸太遠，靠近碼頭、岸邊或沙洲再下船', not_near_land: '離岸太遠，靠近碼頭、岸邊或沙洲再下船', bad_spot: '這裡站不住，換個位置下船', slow: '慢一點', no_seat: '船上沒有空位了',
  not_offshore: '開到外海再跳傘', not_on_boat: '先上船再跳傘', chuting: '已經在跳了', too_high: '還沒落到水面', not_chuting: '現在沒在跳傘',
};
async function leaveBoat() {
  const b = boats[myBoat]; if (!b || !D || busy) return;
  const lp = boatLandPt(b);
  const spot = landSpot(lp.x, lp.z); if (!spot) { toast('靠近碼頭、岸邊或沙洲再下船', '#ffb08a'); return; }
  const yaw = Math.atan2(-(spot.x - b.x), -(spot.z - b.z));
  stopAutopilot();
  if (mySeat === 0) { b.v = 0; b.tv = 0; }
  // 身上有蚵串：下船前先在碼頭賣掉
  if (!localOnly && !b.fake) await rackBeforeLeave();
  if (!boats[myBoat] || mode !== 'boat') return;
  if (localOnly || b.fake) { b.seats[mySeat] = ''; landAt(spot.x, spot.z, yaw); return; }
  // 駕駛下船前先把最後位置送上去（船就停在這裡）
  if (mySeat === 0) net!.drive(b.id, b.x, b.z, b.h, 0);
  busy = true;
  const r = await net!.leave(spot.x, spot.z).finally(() => { busy = false; });
  if (!r.ok) { toast(ERR[r.err ?? ''] ?? '下不了船', '#ffb08a'); return; }
  if (r.boat) onSeats(r.boat);
  landAt(spot.x, spot.z, yaw);
}
async function jumpIn() {
  if (mode !== 'boat' || !D || busy) return;
  const b = boats[myBoat]; if (!b) return;
  stopAutopilot();
  const [fx, fz] = fwd(b.h), sx = -fz, sz = fx;
  const side = mySeat % 2 ? 1 : -1;
  const x = b.x + sx * 2.2 * side, z = b.z + sz * 2.2 * side;
  if (localOnly || b.fake) { becomeSwimmer(x, z, b.h); return; }
  busy = true;
  const r = await net!.jump().finally(() => { busy = false; });
  if (!r.ok) { toast(ERR[r.err ?? ''] ?? '跳不下去', '#ffb08a'); return; }
  if (r.boat) onSeats(r.boat);
  rackSpill(r);
  const s = r.swim; becomeSwimmer(s?.x ?? x, s?.z ?? z, s?.h ?? b.h);
}

async function diveFromIslet() {
  if (mode !== 'walk' || !D || busy) return;
  const p = D.walkPos;
  const onT = onToiletWalk(p.x, p.z);
  const spot = onT ? toiletDiveSpot(p.x, p.z) : isletDiveSpot(p.x, p.z); if (!spot) { toast(onT ? '走到水泥塊邊上再下水' : '走到沙洲邊上再下水', '#ffb08a'); return; }
  const h = Math.atan2(-(spot.x - p.x), -(spot.z - p.z));
  if (localOnly) { becomeSwimmer(spot.x, spot.z, h); return; }
  if (!net?.swimDive) { toast(onT ? '伺服器還沒更新，暫時不能從這裡下水' : '伺服器還沒更新，暫時不能從沙洲下水', '#ffb08a'); return; }
  busy = true;
  const r = await net.swimDive(spot.x, spot.z).finally(() => { busy = false; });
  if (!r.ok) { toast(ERR[r.err ?? ''] ?? '跳不下去', '#ffb08a'); return; }
  const s = r.swim; becomeSwimmer(s?.x ?? spot.x, s?.z ?? spot.z, s?.h ?? h);
}
async function swimOut() {
  if (!D || busy) return;
  const spot = landSpot(mySwim.x, mySwim.z, 2.4); if (!spot) return;
  const yaw = Math.atan2(-(spot.x - mySwim.x), -(spot.z - mySwim.z));
  if (localOnly) { landAt(spot.x, spot.z, yaw); toast('上岸了，全身濕透', '#9fe0ff'); return; }
  busy = true;
  const r = await net!.swimOut(spot.x, spot.z).finally(() => { busy = false; });
  if (!r.ok) { toast(ERR[r.err ?? ''] ?? '爬不上去，再靠近一點', '#ffb08a'); return; }
  landAt(spot.x, spot.z, yaw); toast('上岸了，全身濕透', '#9fe0ff');
}
async function climbBoat(id: number) {
  const b = boats[id]; if (!b || busy) return;
  const seat = b.seats[0] ? freePassengerSeat(b.seats) : 0;
  if (seat < 0) return;
  if (localOnly || b.fake) { b.seats[seat] = myId(); mountMe(id, seat); return; }
  busy = true;
  const r = await net!.board(id, seat).finally(() => { busy = false; });
  if (!r.ok) { toast(ERR[r.err ?? ''] ?? '爬不上去', '#ffb08a'); return; }
  if (r.boat) onSeats(r.boat, true);
  mountMe(id, r.seat ?? seat);
}
async function rescue(connId: string) {
  const b = boats[myBoat]; if (!b || busy) return;
  const w = swimmers.get(connId); if (!w) return;
  const seat = freePassengerSeat(b.seats); if (seat < 0) { toast('船上沒有空位了', '#ffb08a'); return; }
  if (localOnly || w.fake) {
    swimmers.delete(connId); b.seats[seat] = connId; splash(w.x, w.z, 0.8); toast('拉上船了！', '#9fe0ff'); return;
  }
  busy = true;
  const r = await net!.rescue(connId).finally(() => { busy = false; });
  if (!r.ok) { toast(ERR[r.err ?? ''] ?? '拉不上來', '#ffb08a'); return; }
  swimmers.delete(connId);
  if (r.boat) onSeats(r.boat);
  toast('拉上船了！', '#9fe0ff');
}

function doPrompt() {
  const p = prompt; if (!p || busy || !D) return;
  if (p.kind === 'board') void board(p.boat!, 0);
  else if (p.kind === 'ride') void board(p.boat!, -1);
  else if (p.kind === 'leave') void leaveBoat();
  else if (p.kind === 'rescue') void rescue(p.conn!);
  else if (p.kind === 'climb') void climbBoat(p.boat!);
  else if (p.kind === 'out') void swimOut();
  else if (p.kind === 'dive') void diveFromIslet();
}

/** 鍵盤：回 true＝吃掉這個鍵。E＝上船／下船／救人／上岸、F＝丟殼、X＝跳水；在船上／水裡擋掉跳／蹲／躺 */
export function plazaBoatsKey(code: string): boolean {
  if (!D) return false;
  if (fishKey(code)) return true;
  if (code === 'KeyE' && prompt && D.canAct()) { doPrompt(); return true; }
  if (code === 'KeyX' && mode === 'walk' && (onIsletWalk(D.walkPos.x, D.walkPos.z) || onToiletWalk(D.walkPos.x, D.walkPos.z))) { void diveFromIslet(); return true; }
  if (mode === 'walk') return false;
  if (code === 'KeyF' && mode === 'boat') { throwFromBoat(); return true; }
  if (code === 'KeyX' && mode === 'boat') { void jumpIn(); return true; }
  if (code === 'KeyC' && mode === 'boat') { void startChute(); return true; }
  if (mode === 'chute') return code === 'Space' || code === 'KeyC' || code === 'KeyX' || code === 'KeyG' || code === 'KeyE' || code === 'KeyF';
  if (code === 'KeyR' && mode === 'boat') { rackKey(code); return true; }
  // T＝抽一口：在船上交給吸菸模組（游泳時吞掉）
  if (code === 'KeyT') return mode === 'swim';
  return code === 'Space' || code === 'KeyC' || code === 'KeyZ' || code === 'KeyG' || code === 'KeyE' || code === 'KeyR';
}

// ---------------- 丟殼 ----------------
function myHead(out: THREE.Vector3) {
  const rig = D?.me();
  if (rig) { rig.head.getWorldPosition(out); return out; }
  const b = boats[myBoat]; return out.set(b?.x ?? 0, PB.waterY + 1.6, b?.z ?? 0);
}
const _throwFrom = new THREE.Vector3(), _throwTo = new THREE.Vector3(), _throwBest = new THREE.Vector3();
function throwFromBoat() {
  if (!D || mode !== 'boat' || throwCd > 0) return;
  const b = boats[myBoat]; if (!b) return;
  const from = myHead(_throwFrom); from.y += 0.15;
  // 瞄準：鏡頭前方 ±40°、18 m 內最近的人（船上、水裡、岸上都算）
  const [fx, fz] = fwd(b.h);
  let best: { connId: string; nick: string } | null = null, bestD = 18;
  for (const r of D.view()?.remoteList() ?? []) {
    if (r.isNpc) continue;
    const h = D.view()?.remoteHead(r.connId); if (!h) continue;
    const dx = h.x - from.x, dz = h.z - from.z, d = Math.hypot(dx, dz);
    if (d < 1 || d > bestD) continue;
    if ((dx * fx + dz * fz) / d < Math.cos(0.7)) continue;
    _throwBest.set(h.x, h.y, h.z); best = { connId: r.connId, nick: r.nick }; bestD = d;
  }
  const to = best ? _throwTo.copy(_throwBest) : _throwTo.set(b.x + fx * 9, PB.waterY + 0.1, b.z + fz * 9);
  if (!D.throwShell(from, best ? { connId: best.connId, nick: best.nick } : null, to)) return;
  throwCd = 0.45; throwAnim = 0.45;
  if (!best) { const sx = to.x, sz = to.z; later(0.6, () => splash(sx, sz, 0.5)); }
}
const timers: { t: number; f: () => void }[] = [];
function later(s: number, f: () => void) { timers.push({ t: s, f }); }

/** 被殼打中（本機或遠端）：那個人和他的船晃一下 */
export function plazaBoatsSway(connId: string) {
  if (!D) return;
  if (isMe(connId) && mode === 'boat') { mySway = 1; const b = boats[myBoat]; if (b) b.sway = Math.max(b.sway, 0.6); return; }
  for (const b of boats) if (b.seats.includes(connId)) { b.sway = Math.max(b.sway, 0.6); swayConn.set(connId, 1); }
}
const swayConn = new Map<string, number>();

// ---------------- 水花 ----------------
/** 手機少噴幾顆；物件池已無 GC，仍降每幀寫入量 */
function splash(x: number, z: number, k: number) {
  const fx = sea?.fx; if (!fx) return;
  const base = D?.coarse ? 3 : 6;
  const n = Math.round(base + base * k);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    fx.spawn(x, z, {
      vx: Math.cos(a) * 2.4 * k, vz: Math.sin(a) * 2.4 * k, vy: 3 + Math.random() * 2.5 * k,
      y: PB.waterY + 0.2, life: 0.8, s0: 0.35, s1: 1.1, a: 0.7,
    });
  }
  fx.spawn(x, z, { life: 1.1, s0: 0.8, s1: 2.6 * k + 1, a: 0.5 });
}
function wake(b: BoatSt) {
  const fx = sea?.fx; if (!fx || Math.abs(b.v) < 0.8) return;
  const [ffx, ffz] = fwd(b.h), sx = Math.cos(b.h), sz = -Math.sin(b.h), k = Math.min(1, Math.abs(b.v) / PB.maxSpd);
  const hl = hullHalfOf(b.id) - PB.hullHalf;
  fx.spawn(b.x - ffx * (2.6 + hl), b.z - ffz * (2.6 + hl), { vx: -ffx * 1.2, vz: -ffz * 1.2, life: 1.6, s0: 0.7, s1: 2.4 + k, a: 0.32 * k + 0.1 });
  for (const sg of [1, -1]) fx.spawn(b.x + ffx * (1.6 + hl) + sx * sg * 0.9, b.z + ffz * 1.6 + sz * sg * 0.9, { vx: sx * sg * 1.6, vz: sz * sg * 1.6, life: 1.2, s0: 0.4, s1: 1.6, a: 0.22 * k });
}

// ---------------- 每幀 ----------------
function boatTrollingNow() {
  if (mode !== 'boat' || mySeat !== 0) return false;
  const b = boats[myBoat];
  if (!b) return false;
  return anyPassengerLureWait(b.seats, myId(), c => {
    const f = fishers.get(c);
    return f && f.boat ? f.st : undefined;
  });
}
/** 自己駕駛用可拖假魚釣魚中（給自勘鎖拖釣船速） */
function selfTrollingNow() {
  return mode === 'boat' && mySeat === 0 && fishApNeedsTrollSpeed();
}

function input() {
  // 自動駕駛：釣魚／站起時仍可開（自助拖釣）；站著時 WASD 給甲板走，不當手動介入
  if (ap.on && mode === 'boat' && mySeat === 0) {
    const fishing = fishHoldsInput() || stand.on;
    if (!fishing) {
      const k = (c: string) => (walkKeys.has(c) ? 1 : 0);
      let thr = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown');
      let steer = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft');
      const joyActive = Math.abs(joy.y) > 0.15;
      if (joyActive) thr = -joy.y;
      if (Math.abs(joy.x) > 0.12) steer = joy.x;
      thr = Math.max(-1, Math.min(1, thr));
      steer = Math.max(-1, Math.min(1, steer));
      if (boatApManualInterrupt(thr, steer)) {
        stopAutopilot('已改手動駕駛');
        return { thr, steer };
      }
    }
    const b = boats[myBoat];
    if (!b) return { thr: 0, steer: 0 };
    const obs = [
      ...staticNavObs,
      ...boatPeerNavObs(b.id, boats),
      ...boatRackNavObs(rackNavPoints()),
    ];
    // 自己在拖釣等魚：油門鎖在拖釣船速檔，避免自勘開太快沒魚咬
    return stepBoatAutopilot(b, ap, apRt, obs, frameDt, { troll: selfTrollingNow() });
  }
  // 站起來釣魚：搖桿拿去在甲板上走（沒開自勘時駕駛站著不能開船）
  if (fishHoldsInput() || stand.on) return { thr: 0, steer: 0 };
  const k = (c: string) => (walkKeys.has(c) ? 1 : 0);
  let thr = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown');
  let steer = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft');
  const joyActive = Math.abs(joy.y) > 0.15;
  if (joyActive) thr = -joy.y;
  if (Math.abs(joy.x) > 0.12) steer = joy.x;
  thr = Math.max(-1, Math.min(1, thr));
  thr = keyboardTrollThr(thr, {
    joyActive,
    trolling: boatTrollingNow(),
    shift: walkKeys.has('ShiftLeft') || walkKeys.has('ShiftRight'),
    maxSpd: PB.maxSpd,
  });
  steer = Math.max(-1, Math.min(1, steer));
  return { thr, steer };
}

let lastCam: THREE.Camera | null = null;
/** 遠端海上事件音效：聽者＝鏡頭；外海／廣場互不串音 */
function canHearSea(x: number, z: number) {
  const cam = lastCam;
  const lx = cam?.position.x ?? D?.walkPos.x ?? 0;
  const lz = cam?.position.z ?? D?.walkPos.z ?? 0;
  return plazaSfxAudible(x, z, lx, lz, D?.fog()?.far ?? 0);
}
/** 主迴圈每幀呼叫（在廣場、不論在不在船上）；cam＝目前畫面用的相機（判斷遠近 LOD） */
export function tickPlazaBoats(dt: number, cam: THREE.Camera) {
  if (!D || !sea) return;
  lastCam = cam;
  dt = Math.min(dt, 0.1); t += dt; frameDt = dt;
  tickSurgeView(dt);
  for (let i = timers.length - 1; i >= 0; i--) { timers[i].t -= dt; if (timers[i].t <= 0) { const f = timers[i].f; timers.splice(i, 1); f(); } }
  ramCd = Math.max(0, ramCd - dt); throwCd = Math.max(0, throwCd - dt); throwAnim = Math.max(0, throwAnim - dt); mySway = Math.max(0, mySway - dt / PB.swayT);
  const me = myId();
  const { thr, steer } = mode !== 'walk' ? input() : { thr: 0, steer: 0 };

  // 1) 船的位置：我開的＝本機物理；別人的＝內插＋航位推算；假船＝繞圈
  const kk = 1 - Math.exp(-8 * dt);
  const fogFarEarly = D.fog()?.far ?? 0;
  const cx0 = cam.position.x, cz0 = cam.position.z;
  for (const b of boats) {
    b.sway = Math.max(0, b.sway - dt / PB.swayT); b.bumpT = Math.max(0, b.bumpT - dt);
    const mine = mode === 'boat' && b.id === myBoat;
    if (mine && mySeat === 0) {
      const v0 = b.v;
      stepPlazaBoat(b, thr, steer, dt, rackSlow(b.id));
      b.steer += (steer - b.steer) * Math.min(1, dt * 6);
      if ((pushStatic(b) || rackPush(b)) && Math.abs(v0) > 1.5 && b.bumpT <= 0) { b.bumpT = 0.4; D.sfx('bump'); const [fx, fz] = fwd(b.h); splash(b.x + fx * 2, b.z + fz * 2, 0.6); }
      for (const o of boats) {
        if (o === b) continue;
        if (Math.abs(o.x - b.x) > 7 || Math.abs(o.z - b.z) > 7) continue;
        const hit = pushFromBoat(b, o);
        if (!hit) continue;
        if (b.bumpT <= 0) {
          b.bumpT = 0.45; o.sway = Math.max(o.sway, 0.5);
          const [p] = hullPts(b); splash((p[0] + o.x) / 2, (p[1] + o.z) / 2, Math.min(1.6, 0.5 + Math.abs(v0) / 4));
          D.sfx('bump');
          // 撞得夠猛、對方船上有人：請伺服器處理撞擊（船上的人不再落水）
          if (isHardRam(v0) && ramCd <= 0 && !boatEmpty(o.seats)) {
            ramCd = PB.ramCd;
            if (localOnly || o.fake) fakeRam(b, o, hit.ux, hit.uz);
            else void net!.ram(b.id, o.id).then(r => { if (!r.ok && r.err !== 'slow') console.debug('ram', r.err); else rackSpill(r); });
          }
        }
        b.v *= PB.bump;
      }
      driveAcc += dt;
      if (driveAcc >= 1 / PB.driveHz && !localOnly) { driveAcc = 0; net?.drive(b.id, b.x, b.z, b.h, b.v); }
    } else if (b.fake) {
      const f = b.fake; f.t += dt;
      const a = f.t * 0.22;
      b.x = f.cx + Math.cos(a) * f.r; b.z = f.cz + Math.sin(a) * f.r; b.h = Math.PI - a; b.v = 0.22 * f.r;
      b.steer = 0.4;
    } else {
      // 航位推算：目標跟著回報速度往前走（最多 0.6 秒）
      const age = Math.min(0.6, (performance.now() - b.netT) / 1000);
      const [fx, fz] = fwd(b.th);
      const gx = b.tx + fx * b.tv * (b.netT ? age : 0), gz = b.tz + fz * b.tv * (b.netT ? age : 0);
      b.x += (gx - b.x) * kk; b.z += (gz - b.z) * kk;
      let dh = b.th - b.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      b.steer += (Math.max(-1, Math.min(1, -dh * 3)) - b.steer) * Math.min(1, dt * 4);
      b.h += dh * kk; b.v += (b.tv - b.v) * kk;
    }
    // 霧外遠船：位置仍更新（進視野才準），跳過 bob／尾浪省 CPU
    if (!mine && beyondFogFar(Math.hypot(b.x - cx0, b.z - cz0), fogFarEarly)) {
      b.y = PB.waterY; b.rx = b.rz = 0; continue;
    }
    const bob = boatBob(b.x, b.z, t, b.v, b.sway);
    b.y = bob.y; b.rx = bob.rx; b.rz = bob.rz;
    b.wakeT -= dt;
    if (b.wakeT <= 0) { b.wakeT = 0.07; if (Math.abs(b.v) > 0.8 && Math.hypot(b.x - cam.position.x, b.z - cam.position.z) < 60) wake(b); }
  }
  // 別人互撞：畫面上兩艘靠得很近、相對速度快就噴水花（每個人都看得到）
  splashT -= dt;
  if (splashT <= 0) {
    splashT = 0.2;
    for (let i = 0; i < boats.length; i++) for (let j = i + 1; j < boats.length; j++) {
      const a = boats[i], c = boats[j];
      if ((mode === 'boat' && mySeat === 0 && (a.id === myBoat || c.id === myBoat))) continue;
      if (Math.abs(a.x - c.x) > 4.2 || Math.abs(a.z - c.z) > 4.2) continue;
      if (Math.abs(a.v) + Math.abs(c.v) < 2.5 || Math.hypot(a.x - c.x, a.z - c.z) > 3.4) continue;
      if (a.bumpT > 0 || c.bumpT > 0) continue;
      a.bumpT = c.bumpT = 0.8; a.sway = Math.max(a.sway, 0.5); c.sway = Math.max(c.sway, 0.5);
      splash((a.x + c.x) / 2, (a.z + c.z) / 2, 1);
    }
  }

  // 1b) 跳傘
  if (mode === 'chute' && myChute) {
    stepChute(myChute, thr, steer, dt, serverNow());
    chuteAcc += dt;
    if (chuteAcc >= 1 / CHUTE.syncHz && !localOnly) { chuteAcc = 0; net?.chute(myChute.x, myChute.y, myChute.z, myChute.h, myChute.open); }
    if (chuteLanded(myChute)) void finishChute();
  }
  for (const c of chutes.values()) {
    c.x += (c.tx - c.x) * kk; c.y += (c.ty - c.y) * kk; c.z += (c.tz - c.z) * kk;
    let dh = c.th - c.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); c.h += dh * kk;
  }

  // 2) 游泳
  if (mode === 'swim') {
    stepSwim(mySwim, thr, steer, dt);
    mySwimK += ((Math.abs(thr) > 0.05 ? 1 : 0) - mySwimK) * Math.min(1, dt * 3);
    for (const b of boats) { const dx = mySwim.x - b.x, dz = mySwim.z - b.z, d = Math.hypot(dx, dz); if (d < 1.5 && d > 1e-3) { mySwim.x = b.x + dx / d * 1.5; mySwim.z = b.z + dz / d * 1.5; } }
    swimAcc += dt;
    if (swimAcc >= 1 / PB.swimHz && !localOnly) { swimAcc = 0; net?.swim(mySwim.x, mySwim.z, mySwim.h); }
    if ((thr || steer) && Math.random() < dt * 6) { const [fx, fz] = fwd(mySwim.h); sea.fx.spawn(mySwim.x - fx * 0.6, mySwim.z - fz * 0.6, { life: 0.9, s0: 0.3, s1: 1.1, a: 0.3 }); }
  }
  for (const w of swimmers.values()) {
    if (w.fake) continue;
    const ox = w.x, oz = w.z;
    w.x += (w.tx - w.x) * kk; w.z += (w.tz - w.z) * kk;
    const mv = dt > 0 ? Math.hypot(w.x - ox, w.z - oz) / dt : 0;
    w.k = (w.k ?? 0) + ((mv > 0.35 ? 1 : 0) - (w.k ?? 0)) * Math.min(1, dt * 3);
    let dh = w.th - w.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); w.h += dh * kk;
  }

  // 3) 畫：5 艘 instanced（我在的那艘用完整模型）＋船頭燈；霧遠平面外不畫
  const fogFar = D.fog()?.far ?? 0;
  const cx = cam.position.x, cz = cam.position.z;
  sea.setPerf({ eco: !!D.coarse, x: cx, z: cz, fogFar });
  isletFogHid = fogCullHidden(isletFogDist(cx, cz), fogFar, isletFogHid);
  if (sea.islet.visible === isletFogHid) sea.islet.visible = !isletFogHid;
  toiletFogHid = fogCullHidden(toiletFogDist(cx, cz), fogFar, toiletFogHid);
  if (sea.toilet.visible === toiletFogHid) sea.toilet.visible = !toiletFogHid;
  // 開船／游泳靠近地標：提示一次名字（每次進廣場一次）
  if (!toiletHinted && mode !== 'walk' && toiletNear(cx, cz)) { toiletHinted = true; toast(`東石壽島地標：${TOILET_MARK.name}`, '#e8f2ff'); }
  sea.begin();
  for (const b of boats) {
    const mine = mode === 'boat' && b.id === myBoat;
    // 精彩回放中：現場的船都不畫（回放有自己的替身船）
    if (rpHide) { if (mine && own) own.g.visible = false; continue; }
    const dCam = Math.hypot(b.x - cx, b.z - cz);
    if (!mine && beyondFogFar(dCam, fogFar)) continue;
    if (mine && own) {
      own.g.visible = true;
      own.g.position.set(b.x, b.y, b.z); own.g.rotation.set(b.rx, b.h, b.rz + mySway * Math.sin(t * 14) * 0.08);
      own.prop.rotation.z += b.v * 0.12;
      own.motor.rotation.y += (b.steer * 0.4 - own.motor.rotation.y) * 0.2;
    } else {
      const far = dCam > PB.lodFar;
      if (isBig(b.id)) sea.putBig(b.x, b.y, b.z, b.h, b.rx, b.rz, far);
      else sea.put(b.x, b.y, b.z, b.h, b.rx, b.rz, far);
    }
    if (b.seats[0] && !beyondFogFar(dCam, fogFar)) sea.headlight(b.x, b.z, b.h, 2.4 + hullHalfOf(b.id) - PB.hullHalf);
  }
  if (own && (mode !== 'boat' || rpHide)) own.g.visible = false;
  tickDrift(dt, fogFar, cx, cz);
  tickRacks(dt, cam);
  sea.end();
  tickFish(dt, cam);
  sea.tick(t, dt);

  // 4) 人：遠端坐船／游泳交給 worldView；自己在船上用 poseRider
  const view = D.view();
  // 在船上／水裡：遠處的人和船都不隱形（回岸上恢復一般視距裁剪）
  view?.setSeaView(seaViewForce ?? mode !== 'walk');
  const now = new Set<string>();
  for (const b of boats) {
    const st = seatsOf(b.id);
    for (let s = 0; s < Math.min(b.seats.length, st.length); s++) {
      const c = b.seats[s]; if (!c || c === me) continue;
      seatWorld(b, s, _v);
      const sw = swayConn.get(c) ?? 0;
      const m: RemoteMountLike = { x: _v.x, y: _v.y, z: _v.z, yaw: b.h, pose: st[s].pose, steer: s === 0 ? b.steer : 0, sway: sw, rx: b.rx, rz: b.rz };
      const f = fishers.get(c);
      if (f && f.boat && t - f.at < FISH_SYNC.stale) {
        // 站在甲板上釣魚：位置內插、面向、手和竿交給 post
        const kf = 1 - Math.exp(-6 * dt);
        const mvd = Math.hypot(f.tx - f.x, f.tz - f.z);
        f.x += (f.tx - f.x) * kf; f.z += (f.tz - f.z) * kf;
        let dy = f.tyaw - f.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); f.yaw += dy * kf;
        f.moving = mvd > 0.04;
        deckWorld(b, f.x, f.z, _v);
        m.x = _v.x; m.y = _v.y; m.z = _v.z; m.yaw = b.h + f.yaw; m.stand = true; m.post = f.post; f.boatH = b.h; f.seenT = t;
      } else if (f && f.boat) dropFisher(c);
      if (fakeRigs.has(c)) placeFake(c, m);
      else if (view) { view.setRemoteMount(c, m); now.add(c); }
    }
  }
  // 下船／離開的釣客：收竿
  for (const [c, f] of fishers) {
    if (f.boat ? f.seenT !== t && t - f.at > 0.5 : t - f.at > FISH_SYNC.stale) dropFisher(c);
    // 這個人這陣子沒被畫（不在視野名單裡）：線先藏起來，免得留在原地
    else if (t - f.postT > 0.3) { if (f.line?.visible) f.line.visible = false; if (f.bob?.visible) f.bob.visible = false; if (f.fish) { f.fish.removeFromParent(); f.fish = null; f.fishSp = ''; } }
  }
  const chuteBodies: { id: string; s: ChuteSt }[] = [];
  if (mode === 'chute' && myChute) chuteBodies.push({ id: myId(), s: myChute });
  for (const c of chutes.values()) chuteBodies.push({ id: c.connId, s: c });
  chuteView?.tick(serverNow(), chuteBodies);
  for (const c of chutes.values()) {
    const m = { x: c.x, y: c.y, z: c.z, yaw: c.h, pose: 'chute' as const, swim: c.open ? 1 : 0 };
    if (fakeRigs.has(c.connId)) placeFake(c.connId, m);
    else if (view) { view.setRemoteMount(c.connId, m); now.add(c.connId); }
  }
  for (const w of swimmers.values()) {
    const m = { x: w.x, y: PB.waterY, z: w.z, yaw: w.h, pose: 'swim' as const, swim: swimForce ?? (w.fake ? 0 : w.k ?? 0) };
    if (fakeRigs.has(w.connId)) placeFake(w.connId, m);
    else if (view) { view.setRemoteMount(w.connId, m); now.add(w.connId); }
  }
  for (const [c, v] of swayConn) { const n = v - dt / PB.swayT; if (n <= 0) swayConn.delete(c); else swayConn.set(c, n); }
  for (const c of mounted) if (!now.has(c)) view?.setRemoteMount(c, null);
  mounted.clear(); for (const c of now) mounted.add(c);
  for (const [c, r] of fakeRigs) if (!boats.some(b => b.seats.includes(c)) && !swimmers.has(c)) { r.outer.removeFromParent(); fakeRigs.delete(c); }

  const rig = D.me();
  if (rig && mode === 'boat') {
    const b = boats[myBoat];
    tickStand(dt, cam, b);
    if (stand.on) {
      // 站在甲板上（座位錨點的相對位置）
      const S = seatsOf(myBoat)[mySeat];
      // 甲板走路：速度、步頻、擺腿幅度都跟廣場走路一樣
      if (stand.moving) { stand.ph += plazaGaitRate(stand.spd) * dt; posePlazaStand(rig); posePlazaWalkCycle(rig, stand.ph, walkAmpOf(stand.spd)); }
      else { posePlazaStand(rig); rig.legL.rotation.z = 0.06; rig.legR.rotation.z = -0.06; }
      rig.torso.rotation.set(0, 0, 0);
      rig.outer.position.set(stand.x - S.x, deckOf(myBoat).y - S.y, stand.z - S.z); rig.outer.rotation.set(0, stand.yaw, 0); rig.outer.visible = true;
    } else {
      const pr = poseRider(rig, seatsOf(myBoat)[mySeat]?.pose ?? 'sit', t, { steer: mySeat === 0 ? b.steer : 0, sway: mySway, throwK: throwAnim > 0 ? 1 - throwAnim / 0.45 : 0, smoke: D.smoke?.() ?? null });
      rig.outer.position.set(0, pr.dy, 0); rig.outer.rotation.set(pr.rx, 0, 0); rig.outer.visible = true;
    }
    D.walkPos.set(b.x, 1.55, b.z);
  } else if (stand.on) standDown();
  if (rig && mode === 'chute' && myChute) {
    const pr = poseRider(rig, 'chute', t, { swim: myChute.open ? 1 : 0 });
    rig.outer.position.set(myChute.x, myChute.y + pr.dy, myChute.z); rig.outer.rotation.order = 'YXZ'; rig.outer.rotation.set(pr.rx, myChute.h, 0); rig.outer.visible = true;
    D.walkPos.set(myChute.x, myChute.y + 1.2, myChute.z);
  }
  if (rig && mode === 'swim') {
    const pr = poseRider(rig, 'swim', t, { swim: swimForce ?? mySwimK });
    rig.outer.position.set(mySwim.x, PB.waterY + pr.dy, mySwim.z); rig.outer.rotation.order = 'YXZ'; rig.outer.rotation.set(pr.rx, mySwim.h, 0); rig.outer.visible = true;
    D.walkPos.set(mySwim.x, 1.55, mySwim.z);
  }

  tickFishSync(dt);
  // 定期對帳（每 15 秒，便宜）：修掉漏收事件造成的「人還在海底／船上沒人」
  resyncT += dt;
  if (resyncT >= 15) { resyncT = 0; if (!localOnly) void net?.resync(); }
  tickDockInd(cam);

  // 5) 提示按鈕
  prompt = D.canAct() || mode !== 'walk' ? findPrompt() : null;
  syncUi();
  syncApUi();
  // 開船提示改放船速框第二行；#boatNote 只留給游泳
  if (mode === 'swim') note('游回碼頭或岸邊，或游到慢下來的船旁邊');
  else if (mode === 'chute') note(myChute?.open ? '左右轉，往前飄' : '準備開傘');
  else note('');
  syncBoatSpd();
}
const _dp = new THREE.Vector3();
let dockShown = false;
/** 畫面上看得到的按鈕框（碼頭指示要避開）；每 0.3 秒量一次就好，不要每格都排版 */
let btnBoxes: ScreenBox[] = [], btnBoxT = -99;
function measureBtns() {
  if (t - btnBoxT < 0.3) return btnBoxes;
  btnBoxT = t; btnBoxes = [];
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('#boatUi .boatBtn, #puffBtn, #boatCargo'))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) btnBoxes.push({ l: r.left, t: r.top, r: r.right, b: r.bottom });
  }
  return btnBoxes;
}
/** 碼頭指示：在船上／水裡、碼頭不在畫面內或還很遠 → 畫面邊緣箭頭＋距離 */
function tickDockInd(cam: THREE.Camera) {
  if (!ui) return;
  let show = false;
  if (mode !== 'walk') {
    const me = mode === 'boat' ? boats[myBoat] : mySwim;
    if (me) {
      const p = pierNearest(me.x, me.z);
      const dist = Math.hypot(me.x - p.x, me.z - p.z);
      _dp.set(p.x, 0.4, p.z).project(cam);
      const W = window.innerWidth, H = window.innerHeight;
      const e = dockEdge(_dp.x, _dp.y, _dp.z > 1, W, H, dist, dockInsets(W, H));
      if (e) {
        show = true;
        const p2 = avoidBoxes(e.x, e.y, W, H, measureBtns());
        ui.dock.style.transform = `translate(${p2.x.toFixed(0)}px,${p2.y.toFixed(0)}px)`;
        ui.dockArrow.style.transform = `rotate(${e.deg.toFixed(0)}deg)`;
        const lbl = `${Math.round(dist)} m`;
        if (ui.dockLbl.textContent !== lbl) ui.dockLbl.textContent = lbl;
      }
    }
  }
  if (show !== dockShown) { dockShown = show; ui.dock.classList.toggle('on', show); }
}
/** 指示器要避開的邊（px）：手機橫放時下緣左邊搖桿、右邊按鈕都很高 */
function dockInsets(W: number, H: number) {
  const short = H <= 500;
  // 下緣中間只有「下船」鈕（碼頭附近才出現，那時指示已收起），可以壓低；左下搖桿、右下按鈕欄另外避開
  return { l: 40, r: 40, t: short ? 92 : 110, b: short ? 64 : 90, bl: [short ? 190 : 230, short ? 150 : 200] as const, br: [short ? 150 : 170, short ? 258 : 310] as const };
}
// ---------------- 船上站著釣魚 ----------------
type RemoteMountLike = Parameters<NonNullable<ReturnType<PlazaBoatDeps['view']>>['setRemoteMount']>[1] & object;
/** 自己：站在甲板上的位置（船身座標）、面向、走路相位 */
const stand = { on: false, x: 0, z: 0, yaw: 0, ph: 0, moving: false, hinted: false, spd: DECK.walkSpd };
function standUp() {
  const S = seatsOf(myBoat)[mySeat]; if (!S) return;
  const p = deckStart(S.x, S.z, deckOf(myBoat));
  stand.on = true; stand.x = p.x; stand.z = p.z; stand.yaw = 0; stand.moving = false; justStood = true;
  if (!stand.hinted) {
    stand.hinted = true;
    const driveHint = ap.on
      ? '站起來釣魚了：自動駕駛繼續開船，可自助拖釣'
      : '站起來釣魚了：搖桿可在船上走；開著自動駕駛就能邊釣邊開';
    toastTop(mySeat === 0 ? driveHint : '站起來釣魚了：搖桿可以在船上走動', 3);
  }
}
function standDown() {
  if (!stand.on) return;
  stand.on = false; stand.moving = false;
  const rig = D?.me(); if (rig) { posePlazaStand(rig); rig.torso.rotation.set(0, 0, 0); }
}
const _stp = { x: 0, z: 0, yaw: 0 };
let justStood = false, standH = 0;
/** 船上站著時的鏡頭朝向（世界）：玩家拖曳的 yaw；沒有就用鏡頭實際方向 */
function standCamYaw(cam: THREE.Camera) {
  const y = D?.getYaw?.();
  if (y != null && Number.isFinite(y)) return y;
  cam.getWorldDirection(_v); return yawOf(_v.x, _v.z);
}
function tickStand(dt: number, cam: THREE.Camera, b: BoatSt) {
  const fishing = fishActive();
  if (fishing && !stand.on) standUp();
  else if (!fishing && stand.on) { standDown(); return; }
  if (!stand.on) return;
  // 走動：WASD／搖桿（鏡頭方向為前）
  const k = (c: string) => (walkKeys.has(c) ? 1 : 0);
  let mx = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft'), mz = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown');
  if (Math.hypot(joy.x, joy.y) > 0.15) { mx = joy.x; mz = -joy.y; }
  // 鏡頭跟著船轉（船轉彎時人和鏡頭的相對角度不變）；剛站起來＝鏡頭在人身後、看船頭
  if (justStood) { justStood = false; D?.setYaw(b.h + stand.yaw); }
  else if (b.h !== standH) D?.setYaw(standCamYaw(cam) + (b.h - standH));
  standH = b.h;
  const cy = standCamYaw(cam);
  _stp.x = stand.x; _stp.z = stand.z; _stp.yaw = stand.yaw;
  stand.spd = plazaWalkSpeedNow();
  stand.moving = fishCanWalk() && stepDeck(_stp, mx, mz, cy, b.h, dt, stand.spd, deckOf(b.id));
  if (stand.moving) { stand.x = _stp.x; stand.z = _stp.z; }
  // 面向：船上釣魚且沒在走＝跟著鏡頭轉（不管有沒有按收線）；走路＝走的方向
  const want = standWantYaw(fishFaceYaw(), stand.moving, _stp.yaw, cy, b.h, { followCam: true });
  let d = want - stand.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
  stand.yaw += d * (1 - Math.exp(-10 * dt));
}
function deckWorld(b: BoatSt, x: number, z: number, out: THREE.Vector3) {
  _o.position.set(b.x, b.y, b.z); _e.set(b.rx, b.h, b.rz); _o.quaternion.setFromEuler(_e); _o.updateMatrix();
  return out.set(x, deckOf(b.id).y, z).applyMatrix4(_o.matrix);
}
// ---------------- 釣魚動作同步：自己送出去 ----------------
const syncCur = newFishSync(), syncLast = newFishSync();
let syncSent = false, syncSince = 0;
/** 每幀：自己的釣魚狀態（船上站位／岸上面向＋姿勢、拋竿方向、線長、張力、秀漁獲）有變才送 */
function tickFishSync(dt: number) {
  syncSince += dt;
  fishSyncFill(syncCur);
  const b = mode === 'boat' ? boats[myBoat] : null;
  if (syncCur.st && b && stand.on) {
    syncCur.boat = true; syncCur.dx = +stand.x.toFixed(2); syncCur.dz = +stand.z.toFixed(2); syncCur.yaw = +stand.yaw.toFixed(2);
    syncCur.ch = +Math.atan2(Math.sin(syncCur.ch - b.h), Math.cos(syncCur.ch - b.h)).toFixed(2);
  } else if (syncCur.st && mode === 'walk') {
    const fy = fishFaceYaw();
    syncCur.boat = false; syncCur.dx = 0; syncCur.dz = 0; syncCur.yaw = +(fy ?? D?.me()?.outer.rotation.y ?? 0).toFixed(2);
  } else { syncCur.st = 0; syncCur.boat = false; syncCur.dx = syncCur.dz = syncCur.yaw = syncCur.ch = syncCur.cd = syncCur.tn = syncCur.kg = 0; syncCur.sp = ''; syncCur.gold = false; }
  if (!net || localOnly || !fishSyncDue(syncLast, syncCur, syncSent, syncSince)) return;
  if (!net.fishSync(syncCur, onFishSyncLost)) return;
  copyFishSync(syncCur, syncLast); syncSince = 0;
  syncSent = syncCur.st !== 0;
}
/** 上一筆被伺服器限速／送失敗：退避一下再重送目前狀態（含「不釣了」） */
function onFishSyncLost() {
  syncSince = fishSyncLost(syncLast);
  syncSent = true;
}
/** 重新連上（新的 connId）：馬上再送一次，別人才看得到 */
function fishSyncRejoined() { syncSent = false; syncSince = FISH_SYNC.keepAlive; }

// ---------------- 釣魚動作同步：別人 ----------------
/** 別人在釣魚：船上（甲板站位）或岸上（走路的遠端套釣魚動作）；6 秒沒更新就收竿 */
type Fisher = { rigRef?: PlayerRig;
  c: string; boat: boolean; seenT: number; postT: number; x: number; z: number; yaw: number; tx: number; tz: number; tyaw: number;
  st: number; stT: number; ch: number; cd: number; cdS: number; tn: number; tnS: number; sp: string; kg: number;
  /** 看到對方抽竿幾下（路亞等待時 tn 換了） */
  jerkN: number;
  /** 對方餌／假魚（從 tn 解碼；舊客戶端沒送就空） */
  tackle: ItemKey | '';
  /** 線頭 mesh 目前用的 key（浮標／銀球／h:餌） */
  bobKey: string;
  at: number; moving: boolean; ph: number; boatH: number; splT: number;
  pose: FishPoseSt; inp: FishPoseIn; rod: Rod | null; line: THREE.LineSegments | null; bob: THREE.Mesh | null; fish: THREE.Mesh | null; fishSp: string; fishGold: boolean; gold: boolean;
  /** 秀漁獲：魚從最後拉魚的線頭水面（lfx, lfz；lfT＝最後一次拉魚的時間）吊到竿尖，之後掛著晃 */
  hoist: Hoist; lfx: number; lfz: number; lfT: number; hangT: number; hangYaw: number;
  post: (rig: PlayerRig, dt: number, hidden: boolean) => void;
};
const fishers = new Map<string, Fisher>();
const _ft = new THREE.Vector3(), _fAim = new THREE.Vector3(), _fe = { x: 0, z: 0 }, _fly = { x: 0, y: 0, z: 0 }, _fm = { x: 0, y: 0, z: 0 }, _fc = { x: 0, y: 0, z: 0 };
const _fEnd = new THREE.Vector3(), _fTie = new THREE.Vector3();
let fisherLineMat: THREE.LineBasicMaterial | null = null, fisherBobGeo: THREE.SphereGeometry | null = null, fisherFloatMat: THREE.MeshLambertMaterial | null = null, fisherLureMat: THREE.MeshLambertMaterial | null = null, frameDt = 0.016;
/** 舊版客戶端（只有船上、沒有線長）：當成拋 7 m */
function onFishPose(e: { connId: string; dx: number; dz: number; yaw: number; st: number }) {
  onFishSync({ connId: e.connId, st: e.st, boat: true, dx: e.dx, dz: e.dz, yaw: e.yaw, ch: e.yaw, cd: 7, tn: 0.5, sp: '', kg: 0 });
}
function onFishSync(e: FishSyncMsg & { connId: string }) {
  if (!e.connId || isMe(e.connId)) return;
  if (e.st <= 0) { dropFisher(e.connId); return; }
  let f = fishers.get(e.connId);
  if (f && f.boat !== e.boat) { dropFisher(e.connId); f = undefined; }
  const fb = e.boat ? boats.find(b => b.seats.includes(e.connId)) : undefined;
  const p = e.boat ? deckClamp(e.dx, e.dz, undefined, deckOf(fb?.id)) : { x: 0, z: 0 };
  if (!f) {
    const nf: Fisher = {
      c: e.connId, boat: e.boat, seenT: t, postT: t, x: p.x, z: p.z, yaw: e.yaw, tx: p.x, tz: p.z, tyaw: e.yaw,
      st: 0, stT: t, ch: e.ch, cd: e.cd, cdS: e.cd, tn: e.tn, tnS: e.tn, sp: '', kg: 0, jerkN: 0, tackle: '', bobKey: '',
      at: t, moving: false, ph: 0, boatH: 0, splT: 0,
      pose: newFishPose(), inp: { phase: 'off', power: 0, reel: false, tension: 0, lure: false, twitch: 0, jerk: 0 }, rod: null, line: null, bob: null, fish: null, fishSp: '', fishGold: false, gold: false,
      hoist: newHoist(), lfx: 0, lfz: 0, lfT: -1e9, hangT: 0, hangYaw: 0,
      post: () => {},
    };
    nf.post = (rig, dt, hidden) => poseFisher(nf, rig, dt, hidden);
    fishers.set(e.connId, f = nf);
    if (!e.boat) D?.view()?.setRemoteFish(e.connId, nf.post);
  }
  // 對方抽竿：tn 在路亞等待／捲線時是抽竿計數，換了就抽一下
  if (jerkFromSync(f.st, f.tn, e.st, e.tn)) f.jerkN++;
  const synced = decodeTackleTn(e.tn); if (synced) f.tackle = synced;
  if (f.st !== e.st) {
    // 剛甩竿：線從竿尖飛出去（顯示的線長從 1 m 長到實際距離）
    if ((e.st & 15) === 3 || ((f.st & 15) !== 3 && fishLineOut(e.st) && !fishLineOut(f.st))) f.cdS = 1;
    f.st = e.st; f.stT = t;
  }
  f.tx = p.x; f.tz = p.z; f.tyaw = e.yaw; f.ch = e.ch; f.cd = e.cd; f.tn = e.tn; f.sp = e.sp; f.kg = e.kg; f.gold = !!e.gold; f.at = t;
  D?.view()?.setRemoteBadge(e.connId, fishBadgeOf(e.st));
}
function poseFisher(f: Fisher, rig: PlayerRig, dt: number, hidden: boolean) {
  f.postT = t; f.rigRef = rig;
  const inp = fishPoseDecodeInto(f.st, f.inp);
  inp.jerk = f.jerkN;
  // 張力平滑（約 0.3 秒一筆）；蓄力條照甩竿開始後的時間自己長
  f.tnS += (f.tn - f.tnS) * (1 - Math.exp(-6 * dt));
  inp.tension = f.tnS;
  // 蓄力條：跟自己畫面同一條（來回擺盪的）曲線，照開始蓄力後的時間算
  if (inp.phase === 'charge') inp.power = chargePower(t - f.stT);
  const gear = inp.lure ? 'lure' : 'float';
  if (!f.rod || f.rod.kind !== gear) { f.rod?.dispose(); f.rod = makeRod(gear); }
  // 釣魚中不播走路（本地甲板仍可在等魚時走；別人看到的是釣魚姿勢，腳站著）
  if (!f.boat) {
    // 岸上：面向拋竿方向（走路的遠端位置照舊）
    let dy = f.tyaw - f.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); f.yaw += dy * (1 - Math.exp(-10 * dt));
    rig.outer.rotation.y = f.yaw;
  }
  stepFishPose(f.pose, inp, dt);
  // 竿子往線頭彎：用上一幀畫好的線頭（線還沒畫過／沒在畫＝預設彎向）
  let aim: THREE.Vector3 | null = null;
  if (f.line && f.line.visible) { const la = (f.line.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array; aim = _fAim.set(la[3], la[4], la[5]); }
  applyFishPose(rig, f.pose, f.rod, inp, 0, aim, dt);
  // 線＋浮標／假魚：拋多遠、往哪拋就落在哪；持竿／蓄力也垂一小段（跟自己畫面一樣）
  const phase = f.st & 15;
  const hangOn = phase === 1 || phase === 2;
  const lineOn = !hidden && (fishLineOut(f.st) || (phase === 3 && f.cd > 0) || hangOn);
  const show = !hidden && phase === 7 && !!f.sp;
  if ((lineOn || show) && !f.line && D) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    f.line = new THREE.LineSegments(g, fisherLineMat ??= makeFishLineMat()); f.line.frustumCulled = false; D.scene.add(f.line);
  }
  if (lineOn && !f.bob && D) {
    f.bob = new THREE.Mesh(fisherBobGeo ??= new THREE.SphereGeometry(0.07, 8, 6), fisherFloatMat ??= new THREE.MeshLambertMaterial({ color: 0xe8432e }));
    f.bob.rotation.order = 'YXZ';
    D.scene.add(f.bob);
  }
  if (f.bob) f.bob.visible = lineOn && phase !== 5;
  updateFisherCatch(f, show, rig);
  if (!f.line) return;
  f.line.visible = lineOn || show;
  if (!lineOn && !show) return;
  rodTipWorld(f.rod, _ft);
  const a = (f.line.geometry.getAttribute('position') as THREE.BufferAttribute);
  const arr = a.array as Float32Array;
  arr[0] = _ft.x; arr[1] = _ft.y; arr[2] = _ft.z;
  if (show) {
    const L = f.fish ? f.fish.scale.x : 0.4;
    if (f.fish && f.hoist.on) {
      // 秀漁獲剛開始：魚從水面破水、沿弧線吊到竿尖下（跟對方自己畫面一樣），線接在竿尖→魚嘴
      const h = f.hoist, u = stepHoist(h, dt);
      hoistMouth(h.wx, h.wy, h.wz, _ft.x, _ft.y, _ft.z, u, _fm);
      const yaw = hoistYaw(h.yaw, u, t), pitch = hoistPitch(u, t);
      fishCenterFromMouth(_fm, yaw, pitch, L, _fc);
      f.fish.position.set(_fc.x, _fc.y, _fc.z); f.fish.rotation.set(0, yaw, pitch);
      arr[3] = _fm.x; arr[4] = _fm.y; arr[5] = _fm.z;
      if (hoistDone(h)) { f.hangYaw = yaw; f.hangT = 0; stopHoist(h); }
    } else {
      // 吊上來了：魚掛在竿尖下面晃
      f.hangT += dt;
      arr[3] = _ft.x; arr[4] = _ft.y - HOIST_TIP_DROP; arr[5] = _ft.z;
      if (f.fish) { f.fish.position.set(_ft.x + Math.sin(t * 3.1) * 0.04, _ft.y - HOIST_TIP_DROP - L * 0.5, _ft.z); f.fish.rotation.set(0, f.hangYaw + f.hangT * 1.6, Math.PI / 2 + Math.sin(t * 7) * 0.12); }
    }
  } else if (hangOn) {
    hangLineEnd(_ft.x, _ft.y, _ft.z, t, phase === 2 ? chargePower(t - f.stT) : 0, _fly);
    arr[3] = _fly.x; arr[4] = _fly.y; arr[5] = _fly.z;
    if (f.bob?.visible) placeFisherBob(f, true, f.boat ? f.boatH + f.ch : f.ch, _fEnd.set(_fly.x, _fly.y, _fly.z));
  } else {
    // 甩竿中：落點＝送來的拋竿距離（線頭沿拋物線飛過去）；之後線長跟著收線慢慢變
    if (phase === 3 && f.cd > 0) f.cdS = f.cd;
    else f.cdS += (f.cd - f.cdS) * (1 - Math.exp(-3 * dt));
    const heading = f.boat ? f.boatH + f.ch : f.ch;
    fishLineEnd(rig.outer.position.x, rig.outer.position.z, heading, Math.max(0.8, f.cdS), _fe);
    let ex = _fe.x, ez = _fe.z;
    if (phase === 5) {
      // 拉魚：魚左右衝、偶爾濺水花；路亞往左右拉＝魚在另一邊衝（跟對方自己畫面一樣），線頭平順偏過去
      const side = remoteFightSide(f.pose.steer, (f.st & 16) !== 0, Math.sin(t * 1.3 + f.stT), f.tnS);
      ex += Math.cos(heading) * side; ez -= Math.sin(heading) * side;
      f.splT -= dt;
      // 遠端拉魚水花降頻：避免多人同場時 makeFx 寫爆
      if (f.splT <= 0) { f.splT = 1.0 + Math.random() * 0.5; splash(ex, ez, 0.12 + 0.22 * f.tnS); }
      // 記住最後拉魚的水面點：釣上來時魚從這裡破水被吊起來
      f.lfx = ex; f.lfz = ez; f.lfT = t;
    } else if (phase === 6 || phase === 4) {
      // 收線左右帶竿：假魚跟著竿子輕輕偏過去（比拉魚的 2.2 m 小很多，看起來是在控線不是在搏鬥）；放開收線就跟著慢慢回正
      const side = remoteReelSide(f.pose.steer, (f.st & 16) !== 0, f.cdS);
      ex += Math.cos(heading) * side; ez -= Math.sin(heading) * side;
    }
    let wy = PB.waterY + 0.03 + Math.sin(t * 2.2 + f.stT) * 0.015;
    if (phase === 3) {
      // 甩竿：線頭跟自己畫面一樣，竿子甩到放手點才出去，沿拋物線飛到落點（飛行時間看拋多遠）
      castFlyPoint(_ft.x, _ft.y, _ft.z, ex, PB.waterY + 0.04, ez, (t - f.stT - CAST_RELEASE_S) / castFlyDur(f.cd), _fly);
      ex = _fly.x; wy = _fly.y; ez = _fly.z;
    }
    arr[3] = ex; arr[4] = wy; arr[5] = ez;
    if (f.bob?.visible) placeFisherBob(f, false, heading, _fEnd.set(ex, wy, ez));
  }
  a.needsUpdate = true;
}

/** 別人線頭：有同步到的餌／假魚就掛模型，否則浮標／銀球；線接線眼 */
function placeFisherBob(f: Fisher, hang: boolean, heading: number, end: THREE.Vector3) {
  const bob = f.bob; if (!bob) return;
  const item = f.tackle;
  const key = item || '';
  const want = key ? (hang ? `h:${key}` : key) : ((f.st & 16) ? 'lureball' : 'float');
  if (want !== f.bobKey) {
    f.bobKey = want;
    if (key) {
      const geo = tackleGeometry(key);
      if (geo) {
        bob.geometry = geo;
        bob.material = fishMaterial();
      } else { f.bobKey = ''; }
    }
    if (!f.bobKey || f.bobKey === 'lureball' || f.bobKey === 'float') {
      f.bobKey = (f.st & 16) ? 'lureball' : 'float';
      bob.geometry = fisherBobGeo ??= new THREE.SphereGeometry(0.07, 8, 6);
      bob.material = f.bobKey === 'lureball'
        ? (fisherLureMat ??= new THREE.MeshLambertMaterial({ color: 0xd8e0e8 }))
        : (fisherFloatMat ??= new THREE.MeshLambertMaterial({ color: 0xe8432e }));
      bob.scale.setScalar(f.bobKey === 'lureball' ? 0.75 : 1);
      bob.rotation.set(0, 0, 0);
      bob.position.copy(end);
      return;
    }
  }
  if (key && f.bobKey && f.bobKey !== 'lureball' && f.bobKey !== 'float') {
    if (hang) {
      bob.rotation.y = Math.sin(t * 0.95) * 0.4;
      bob.rotation.x = Math.sin(t * 1.35) * 0.05;
      bob.rotation.z = Math.PI / 2 + Math.sin(t * 1.65) * 0.1;
      bob.scale.setScalar(hangTackleScale(key));
    } else {
      const fly = (f.st & 15) === 3;
      bob.rotation.y = fly ? heading + Math.PI / 2 : heading - Math.PI / 2;
      bob.rotation.x = -0.06 + Math.sin(t * 2.4) * 0.04;
      bob.rotation.z = Math.sin(t * 2.2 + f.stT) * 0.08;
      bob.scale.setScalar(isLure(key) ? lineTackleScale(key) : hangTackleScale(key));
    }
    const tie = tackleTieLocal(key);
    _fTie.set(tie.x, tie.y, tie.z).multiplyScalar(bob.scale.x);
    _fTie.applyEuler(bob.rotation);
    bob.position.copy(end).sub(_fTie);
  } else bob.position.copy(end);
}
/**
 * 秀漁獲的魚（魚種模型共用、材質共用；換魚種才換幾何）。
 * 剛釣上來：從最後拉魚的線頭水面破水吊上來（沒看到拉魚＝面前 1.8 m 的水面）；
 * 已經秀了一陣子才進視野：直接掛在竿尖（不重播吊魚）。
 */
function updateFisherCatch(f: Fisher, show: boolean, rig: PlayerRig) {
  if (!show) { if (f.fish) { f.fish.removeFromParent(); f.fish = null; f.fishSp = ''; } stopHoist(f.hoist); return; }
  if (f.fish && f.fishSp === f.sp && f.fishGold === f.gold) return;
  const mesh = makeFishMesh(f.sp, f.gold); if (!mesh || !D) return;
  f.fish?.removeFromParent();
  f.fish = mesh;
  f.fish.scale.setScalar(fishLenM(f.kg || 0.5));
  f.fishSp = f.sp; f.fishGold = f.gold;
  D.scene.add(f.fish);
  const heading = f.boat ? f.boatH + f.ch : f.ch;
  const fresh = t - f.lfT < 2.5;
  f.hangT = 0;
  if (fresh || t - f.stT < HOIST_S) {
    let wx = f.lfx, wz = f.lfz;
    if (!fresh) { fishLineEnd(rig.outer.position.x, rig.outer.position.z, heading, 1.8, _fe); wx = _fe.x; wz = _fe.z; }
    const tx = rig.outer.position.x - wx, tz = rig.outer.position.z - wz;
    startHoist(f.hoist, wx, PB.waterY + 0.02, wz, Math.atan2(-tz, tx));
    f.lfT = -1e9;
    splash(wx, wz, 0.4);
  } else { stopHoist(f.hoist); f.hangYaw = heading; }
}
function dropFisher(c: string) {
  const f = fishers.get(c); if (!f) return;
  fishers.delete(c);
  f.rod?.dispose();
  if (f.line) { f.line.removeFromParent(); f.line.geometry.dispose(); }
  f.bob?.removeFromParent();
  f.fish?.removeFromParent();
  const v = D?.view();
  if (!f.boat) v?.setRemoteFish(c, null);
  v?.setRemoteBadge(c, 0);
}

function seatWorld(b: BoatSt, s: number, out: THREE.Vector3) {
  _o.position.set(b.x, b.y, b.z); _e.set(b.rx, b.h, b.rz); _o.quaternion.setFromEuler(_e); _o.updateMatrix();
  const S = seatsOf(b.id)[s] ?? SEATS[0];
  return out.set(S.x, S.y, S.z).applyMatrix4(_o.matrix);
}
function findPrompt(): Prompt | null {
  if (!D) return null;
  if (mode === 'chute') return null;
  if (mode === 'walk') {
    const p = D.walkPos; let best: BoatSt | null = null, bd: number = PB.boardR;
    // 伺服器量船中心（4.6 m）；這裡略嚴，免得按了被拒
    for (const b of boats) { const d = distToBoat(b, p.x, p.z); if (d < bd) { bd = d; best = b; } }
    // 沙洲／水泥塊上下水只用右下那一顆「跳水」（X），不另外在畫面中間冒一顆「下水」
    if (!best) return null;
    if (!best.seats[0]) return { kind: 'board', label: '上船開', boat: best.id };
    if (freePassengerSeat(best.seats) >= 0) return { kind: 'ride', label: '搭這艘', boat: best.id };
    return { kind: 'full', label: '船上坐滿了', boat: best.id };
  }
  if (mode === 'boat') {
    const b = boats[myBoat]; if (!b) return null;
    if (Math.abs(b.v) <= PB.rescueMaxV && freePassengerSeat(b.seats) >= 0) {
      let bw: SwimSt | null = null, bd: number = PB.rescueR;
      for (const w of swimmers.values()) { const d = distToBoat(b, w.x, w.z); if (d < bd) { bd = d; bw = w; } }
      if (bw) return { kind: 'rescue', label: '拉人上船', conn: bw.connId };
    }
    const lp = boatLandPt(b);
    if (distToLand(lp.x, lp.z) <= PB.landR - 1.2 && Math.abs(b.v) < 2.5) return { kind: 'leave', label: '下船', boat: b.id };
    return null;
  }
  // 游泳
  if (distToLand(mySwim.x, mySwim.z) <= PB.climbR) return { kind: 'out', label: '爬上岸' };
  for (const b of boats) {
    if (Math.abs(b.v) > PB.rescueMaxV) continue;
    if (distToBoat(b, mySwim.x, mySwim.z) > PB.rescueR) continue;
    if (b.seats[0] && freePassengerSeat(b.seats) < 0) continue;
    return { kind: 'climb', label: '爬上船', boat: b.id };
  }
  return null;
}

/** 在船上／水裡：追船鏡頭（取代第三人稱走路鏡頭） */
export function plazaBoatsCam(cam: THREE.PerspectiveCamera, dt: number) {
  if (!D || mode === 'walk') return false;
  // 上船／落水／站起來釣魚：仰角回正
  const lm = mode + (stand.on ? ':stand' : '');
  if (lm !== lookMode) { lookMode = lm; lookPitch = 0; lookYaw.off = 0; lookYaw.idle = 0; }
  if (mode === 'chute' && myChute) {
    const [fx, fz] = fwd(myChute.h);
    const tx = myChute.x - fx * 7.2, tz = myChute.z - fz * 7.2, ty = myChute.y + 2.6;
    const k = camSnap ? 1 : 1 - Math.exp(-4.2 * dt);
    camPos.x += (tx - camPos.x) * k; camPos.z += (tz - camPos.z) * k; camPos.y += (ty - camPos.y) * k;
    if (camPos.y < PB.waterY + 1.4) camPos.y = PB.waterY + 1.4;
    const lx = myChute.x + fx * 4, lz = myChute.z + fz * 4, ly = myChute.y + 0.4;
    if (camSnap) camLook.set(lx, ly, lz); else camLook.lerp(_v.set(lx, ly, lz), k);
    camSnap = false;
    cam.position.copy(camPos); cam.lookAt(camLook);
    if (cam.fov !== 62) { cam.fov = 62; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    return true;
  }
  const b = mode === 'boat' ? boats[myBoat] : null;
  if (b && stand.on && D.getYaw) {
    // 站在甲板上釣魚：跟岸上一樣的第三人稱，鏡頭繞著人（拖曳轉向），看哪就往哪拋
    deckWorld(b, stand.x, stand.z, _v);
    standCam(_v.x, _v.y, _v.z, D.getYaw(), _cp, _cl);
    const k = camSnap ? 1 : 1 - Math.exp(-9 * dt);
    camPos.x += (_cp.x - camPos.x) * k; camPos.y += (_cp.y - camPos.y) * k; camPos.z += (_cp.z - camPos.z) * k;
    if (camSnap) camLook.set(_cl.x, _cl.y, _cl.z); else camLook.lerp(_v.set(_cl.x, _cl.y, _cl.z), k);
    camSnap = false;
    cam.position.copy(camPos); cam.lookAt(lookPitch ? tiltLook(camPos, camLook, lookPitch, _lookT) as THREE.Vector3 : camLook);
    if (cam.fov !== 58) { cam.fov = 58; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    return true;
  }
  const x = b ? b.x : mySwim.x, z = b ? b.z : mySwim.z;
  // 左右滑轉鏡頭：繞著船／人轉 off；船在跑（或在游）放開一下就慢慢轉回後面，停著就留著
  const spd = b ? b.v : (dt > 0 ? Math.hypot(x - lookLast.x, z - lookLast.z) / dt : 0);
  lookLast.x = x; lookLast.z = z;
  const h = (b ? b.h : mySwim.h) + stepBoatYaw(lookYaw, dt, lookYawHeld, spd);
  const [fx, fz] = fwd(h);
  // 大船比較長、船身比較高：鏡頭再往後上一點，才看得到整艘和前方
  const bigK = b && isBig(b.id) ? 1 : 0;
  const back = (b ? 7.6 + bigK * 1.4 : 4.6) * camFront, up = (b ? 4.4 + bigK * 0.6 : 2.6) * Math.abs(camFront);
  const tx = x - fx * back, tz = z - fz * back, ty = up + (b ? Math.sin(t * 2.1) * 0.05 : 0);
  const k = camSnap ? 1 : 1 - Math.exp(-4.5 * dt);
  camPos.x += (tx - camPos.x) * k; camPos.z += (tz - camPos.z) * k; camPos.y += (ty - camPos.y) * k;
  // 鏡頭不要穿進碼頭木板底下
  if (camPos.y < 0.8) camPos.y = 0.8;
  const lx = x + fx * (b ? 5 : 3) * Math.sign(camFront), lz = z + fz * (b ? 5 : 3) * Math.sign(camFront), ly = PB.waterY + (b ? 0.9 : 0.4);
  if (camSnap) camLook.set(lx, ly, lz); else camLook.lerp(_v.set(lx, ly, lz), k);
  camSnap = false;
  cam.position.copy(camPos); cam.lookAt(lookPitch ? tiltLook(camPos, camLook, lookPitch, _lookT) as THREE.Vector3 : camLook);
  if (cam.fov !== 58) { cam.fov = 58; cam.updateProjectionMatrix(); }
  cam.updateMatrixWorld();
  return true;
}

/**
 * 第一人稱釣魚（船上）：鏡頭放在自己頭上的眼睛（跟著船晃、船開動），看拋竿方向。
 * 站在甲板＝拖曳轉的 yaw；坐著＝追船鏡頭的方向。俯仰＝船上上下看的 lookPitch。先呼叫 plazaBoatsCam 再呼叫這個。
 */
const _fpH = new THREE.Vector3();
export function plazaBoatsFpCam(cam: THREE.PerspectiveCamera, pitchOf: (look: number) => number, eyeFwd: number, fov: number) {
  if (!D || mode !== 'boat') return false;
  const rig = D.me(); if (!rig) return false;
  const b = boats[myBoat];
  const yaw = stand.on && D.getYaw ? D.getYaw() : Math.atan2(-(camLook.x - camPos.x), -(camLook.z - camPos.z));
  rig.outer.updateMatrixWorld(true);
  rig.head.getWorldPosition(_fpH);
  cam.position.set(_fpH.x - Math.sin(yaw) * eyeFwd, _fpH.y + 0.04, _fpH.z - Math.cos(yaw) * eyeFwd);
  cam.rotation.order = 'YXZ';
  // 船身左右搖：鏡頭跟著歪一點
  cam.rotation.set(pitchOf(lookPitch), yaw, b ? rig.outer.rotation.z * 0.6 : 0);
  if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
  cam.updateMatrixWorld();
  return true;
}

/** 船上／水裡上下看：額外仰角（弧度）；給值＝設定（自動夾範圍），回傳目前值 */
let lookPitch = 0, lookMode = '';
const _lookT = new THREE.Vector3();
const lookYaw = newBoatYaw(), lookLast = { x: 0, z: 0 };
let lookYawHeld = false;
/** 追船鏡頭左右轉（相對船頭／游的方向）：v＝新的偏角；held＝手指／滑鼠正在轉（放開才會轉回）。站起來釣魚不用這個（用自己的第三人稱 yaw） */
export function plazaBoatsLookYaw(v?: number, held?: boolean) {
  if (v !== undefined) lookYaw.off = wrapYaw(v);
  if (held !== undefined) { lookYawHeld = held; if (held) lookYaw.idle = 0; }
  return lookYaw.off;
}
/** 現在是追船鏡頭（開船、坐船、游泳；不是站起來釣魚） */
export function plazaBoatsChaseCam() { return !!D && mode !== 'walk' && !(mode === 'boat' && stand.on); }
export function plazaBoatsLook(v?: number) {
  if (v !== undefined) lookPitch = clampBoatLook(v);
  return lookPitch;
}

/** 夜晚：海面月光、碼頭燈、船頭燈、夜光藻航跡 */
export function plazaBoatsNight(k: number, sky: THREE.Color) { sea?.setNight(k, sky); }
export function plazaBoatsFog(f: THREE.Fog) { sea?.setFog(f); }
/** 天氣：海面風浪倍率 */
export function plazaBoatsChop(k: number) { sea?.setChop(k); }

// ---------------- 測試／除錯 ----------------
function placeFake(c: string, m: RemoteMountLike) {
  const r = fakeRigs.get(c); if (!r) return;
  if (m.stand) {
    posePlazaStand(r); r.torso.rotation.set(0, 0, 0);
    r.outer.position.set(m.x, m.y, m.z); r.outer.rotation.order = 'YXZ'; r.outer.rotation.set(m.rx ?? 0, m.yaw, m.rz ?? 0);
    m.post?.(r, frameDt, false);
    return;
  }
  // 除錯：假乘客抽菸（每 6 秒抽一口），看船上抽菸姿勢用
  const smoke = fakeSmoke && m.pose !== 'swim' ? { puffK: Math.max(0, Math.sin(t * 1.05)) ** 2 } : null;
  const pr = poseRider(r, m.pose, t, { steer: m.steer, sway: m.sway, smoke, swim: m.swim });
  if (smoke) ensurePlazaSmokeCig(r, true); else if (getPlazaSmokeCig(r)) clearPlazaSmokeCig(r);
  r.outer.position.set(m.x, m.y + pr.dy, m.z); r.outer.rotation.order = 'YXZ'; r.outer.rotation.set(pr.rx + (m.rx ?? 0), m.yaw, m.rz ?? 0);
}
function fakeRig(c: string) {
  if (!D || fakeRigs.has(c)) return;
  const { M, add } = makeMeshHelpers(D.scene, D.coarse);
  const rig = makePlayerAvatar({ shirt: 0x3a7ab8, hair: 0x222222, pants: 0x2a2a40 }, M, add, false);
  D.scene.add(rig.outer); fakeRigs.set(c, rig);
}
function ramFishing(c: string) {
  return fishingBusySt(isMe(c) ? fishPoseNow() : (fishers.get(c)?.st ?? 0));
}
function fakeRam(b: BoatSt, o: BoatSt, ux: number, uz: number) {
  const knocked = ramKnockSeats(o.seats, o, ux, uz, ramFishing);
  for (const k of knocked) if (fakeRigs.has(k.connId) || isMe(k.connId)) { /* 假人／自己 */ }
  onRam({ by: myId(), byNick: D?.myNick() ?? '', fromBoat: b.id, target: o.id, x: (b.x + o.x) / 2, z: (b.z + o.z) / 2, ix: ux, iz: uz, knocked });
  for (const k of knocked) { const w = swimmers.get(k.connId); if (w && fakeRigs.has(k.connId)) w.fake = true; }
  if (o.fake) o.fake = undefined;
}
let fakeN = 0, fakeSmoke = false;
/** 除錯：強制游泳姿勢（0＝踩水、1＝自由式；null＝照實際速度） */
let swimForce: number | null = null;
/** 量效能用：強制海上視野開／關（null＝照規則） */
let seaViewForce: boolean | null = null;
/** 除錯：追船鏡頭倍率（負＝從船頭往回看，看自己／乘客的姿勢） */
let camFront = 1;
export const plazaBoatsDbg = {
  /** 船上站著釣魚的狀態 */
  stand() { return { on: stand.on, x: +stand.x.toFixed(2), z: +stand.z.toFixed(2), yaw: +stand.yaw.toFixed(2), moving: stand.moving, seat: mySeat }; },
  /** 測試：甲板上走到（船身座標） */
  standAt(x: number, z: number) { if (!stand.on) return 'not standing'; const p = deckClamp(x, z); stand.x = p.x; stand.z = p.z; return p; },
  /** 測試：假乘客（或任何 connId）在船上站著釣魚；st＝姿勢代碼（fishPose.ts） */
  fakeFish(st = 4 + 16, dx = 0.3, dz = -0.5, yaw = 0.6, connId?: string) {
    const c = connId ?? [...fakeRigs.keys()].find(k => boats.some(b => b.seats.includes(k)));
    if (!c) return 'no fake rider';
    onFishPose({ connId: c, dx, dz, yaw, st }); return c;
  },
  fishers() {
    return [...fishers].map(([c, f]) => {
      const a = f.line ? (f.line.geometry.getAttribute('position').array as Float32Array) : null;
      return {
        c, boat: f.boat, x: +f.x.toFixed(2), z: +f.z.toFixed(2), yaw: +f.yaw.toFixed(2), st: f.st, phase: f.inp.phase, rod: f.rod?.kind ?? null,
        ch: f.ch, cd: f.cd, cdS: +f.cdS.toFixed(2), tn: f.tn, line: !!f.line?.visible, bob: !!f.bob?.visible, fish: f.fish ? f.fishSp : null,
        tip: a ? [+a[0].toFixed(2), +a[1].toFixed(2), +a[2].toFixed(2)] : null, end: a ? [+a[3].toFixed(2), +a[4].toFixed(2), +a[5].toFixed(2)] : null,
        pose: { pitch: +f.pose.pitch.toFixed(2), bend: +f.pose.bend.toFixed(2), lean: +f.pose.lean.toFixed(2), crank: +f.pose.crank.toFixed(2), castT: +f.pose.castT.toFixed(2), steer: +f.pose.steer.toFixed(2) },
        torso: f.rigRef ? { ry: +f.rigRef.torso.rotation.y.toFixed(2), rz: +f.rigRef.torso.rotation.z.toFixed(2) } : null,
        rodTip: f.rod?.g.parent ? (() => { const v = rodTipWorld(f.rod!, new THREE.Vector3()); const o = f.rigRef!.outer; o.worldToLocal(v); return [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)]; })() : null,
        gap: a && f.rod && f.line?.visible ? +rodTipWorld(f.rod, new THREE.Vector3()).distanceTo(new THREE.Vector3(a[0], a[1], a[2])).toFixed(3) : null,
        rods: f.rod?.g.parent ? f.rod.g.parent.children.filter(o => o.name === 'fishRod').length : 0,
        rodVis: f.rod ? f.rod.g.children.every(c => c.visible) : null,
        bodyVerts: f.rigRef ? fishBodyVerts(f.rigRef.torso) : 0,
        age: +(t - f.at).toFixed(2), postAge: +(t - f.postT).toFixed(2), seenAge: +(t - f.seenT).toFixed(2),
      };
    });
  },
  /** 測試：鏡頭位置／方向；轉向看某一點（世界座標） */
  camInfo() { if (!lastCam) return null; lastCam.getWorldDirection(_v); return { x: +lastCam.position.x.toFixed(2), y: +lastCam.position.y.toFixed(2), z: +lastCam.position.z.toFixed(2), dx: +_v.x.toFixed(2), dz: +_v.z.toFixed(2) }; },
  lookAt(x: number, z: number) { if (!lastCam || !D) return null; const y = yawOf(x - lastCam.position.x, z - lastCam.position.z); D.setYaw(y); return +y.toFixed(2); },
  /** 別人頭上的釣魚狀態牌（位置、名牌位置） */
  badges() { return D?.view()?.fishBadgeDbg() ?? null; },
  /** 自己最後送出去的釣魚同步 */
  sync() { return { sent: syncSent, since: +syncSince.toFixed(2), last: { ...syncLast }, cur: { ...syncCur } }; },
  /** 測試：直接餵一筆別人的釣魚同步（岸上／船上） */
  fakeSync(m: Partial<FishSyncMsg> & { connId: string }) { onFishSync({ ...newFishSync(), ...m }); return fishers.has(m.connId); },
  /** 測試：把船開到外海並跳傘（本機模式直接飛；線上要伺服器已更新） */
  chuteGo() {
    if (mode !== 'boat' || myBoat < 0) return 'not on boat';
    const b = boats[myBoat];
    b.x = -90; b.z = 0; b.v = 0;
    // 伺服器還沒更新時，測試用本機跳（正式按鈕仍會提示伺服器未更新）
    const p = planeAt(serverNow());
    if (!localOnly && net?.supported() !== false) { void startChute(); return 'net'; }
    beginChute(p.x, p.y, p.z, p.h);
    return mode;
  },
  chute() { return myChute ? { x: +myChute.x.toFixed(2), y: +myChute.y.toFixed(2), z: +myChute.z.toFixed(2), h: +myChute.h.toFixed(3), open: myChute.open, t: +myChute.t.toFixed(2), mode } : { mode }; },
  plane() { const p = planeAt(serverNow()); return { x: +p.x.toFixed(1), y: p.y, z: +p.z.toFixed(1), h: +p.h.toFixed(3) }; },
  /** 傳送到碼頭口（站在碼頭上，旁邊就是船） */
  tpDock() {
    if (!D) return 'closed';
    if (mode !== 'walk') forceAshore('傳送到碼頭');
    // 站到最靠碼頭口、還沒人開的那艘旁邊（碼頭上）
    let best: BoatSt | null = null, bd = 1e9;
    for (const b of boats) { if (b.seats[0] || Math.abs(b.z) > 6 || b.x < PB.pierX1 || b.x > PB.pierX0) continue; const d = PB.pierX0 - b.x; if (d < bd) { bd = d; best = b; } }
    D.walkPos.x = best ? best.x : -28; D.walkPos.z = best ? Math.sign(best.z) * 0.7 : 0;
    D.setYaw(best ? (best.z < 0 ? 0 : Math.PI) : Math.PI / 2);
    return best ? `boat ${best.id}` : 'ok';
  },
  /** 直接坐上第 i 艘（預設 0）駕駛座 */
  board(i = 0) { void board(i, 0); return 'ok'; },
  /** 生一艘假的遠端船（有假駕駛＋乘客，在碼頭外繞圈） */
  spawnBoat(i = PB.count - 1, riders = 2) {
    const b = boats[i]; if (!b || !D) return 'no boat';
    const cx = -60, cz = 14 - (fakeN % 3) * 14;
    b.fake = { t: 0, r: 12, cx, cz }; b.seats = emptySeats(i);
    for (let s = 0; s < Math.min(b.seats.length, riders); s++) { const c = `dbg-${++fakeN}`; fakeRig(c); b.seats[s] = c; }
    return `boat ${i} @ (${cx},${cz})`;
  },
  /** 測試：轉鏡頭（岸上） */
  yaw(v: number) { D?.setYaw(v); return v; },
  /** 測試：把假船停在自己前方（dx／dz 世界座標偏移） */
  parkFake(dx = -7, dz = 0) {
    const b = boats.find(x => x.fake); const m = boats[myBoat] ?? null; if (!b || !b.fake) return 'no fake';
    const ox = m ? m.x : D?.walkPos.x ?? 0, oz = m ? m.z : D?.walkPos.z ?? 0;
    b.fake.cx = ox + dx; b.fake.cz = oz + dz; b.fake.r = 0.01; return 'ok';
  },
  /** 在自己附近生一個假的落水者（可練習拉人上船） */
  spawnSwimmer() {
    if (!D) return 'closed';
    const p = mode === 'boat' ? boats[myBoat] : mode === 'swim' ? mySwim : { x: -32, z: 6, h: 0 };
    const c = `dbg-${++fakeN}`; fakeRig(c);
    swimmers.set(c, { connId: c, x: p.x + 2.2, z: p.z + 1.2, h: 0, tx: p.x + 2.2, tz: p.z + 1.2, th: 0, fake: true });
    splash(p.x + 2.2, p.z + 1.2, 1);
    return c;
  },
  /** 強制撞船：自己在船上＝假裝被撞下水；不然撞翻最近一艘有假人的船 */
  ram() {
    if (!D) return 'closed';
    if (mode === 'boat') {
      const b = boats[myBoat];
      const [fx, fz] = fwd(b.h);
      if (localOnly) { fakeRam({ ...b, id: -1 } as BoatSt, b, -fz, fx); return 'local ram'; }
      // 線上：真的跳水（伺服器知道），畫面上演撞船
      splash(b.x, b.z, 2); D.sfx('hit');
      void jumpIn().then(() => toast('被撞下水了！（測試）', '#9fe0ff', 2));
      return 'jump';
    }
    const o = boats.find(b => b.fake && !boatEmpty(b.seats)); if (!o) return 'no fake boat';
    fakeRam({ ...o, id: -1 } as BoatSt, o, 1, 0);
    return 'ok';
  },
  state() {
    return { mode, myBoat, mySeat, localOnly, supported: net?.supported() ?? null, boats: boats.map(b => ({ id: b.id, x: +b.x.toFixed(1), z: +b.z.toFixed(1), v: +b.v.toFixed(1), seats: b.seats.filter(Boolean).length })), swimmers: [...swimmers.keys()], prompt: prompt?.label ?? null, sea: sea?.stats() };
  },
  /** 漂流箱：目前位置；把最近一個拉到自己旁邊（只改畫面，伺服器判定照舊） */
  drift() { return { boxes: drifts.map(d => ({ key: d.key, x: +d.x.toFixed(1), z: +d.z.toFixed(1), gold: !!d.gold, tide: !!d.tide })), pay: driftPay, hinted: driftHinted, tideUntil: driftCfg?.tideUntil ?? 0, nextTideAt: driftCfg?.nextTideAt ?? 0, bonusLeft: driftCfg?.bonusLeft ?? null }; },
  /** 假乘客／假駕駛抽菸（看姿勢用） */
  smoke(on = true) { fakeSmoke = on; return 'ok'; },
  swimK(k: number | null = null) { swimForce = k; return 'ok'; },
  /** 海上視野：遠處小人數、遠距仍畫本體數 */
  cam(k = 1) { camFront = k || 1; return 'ok'; },
  seaView(force?: boolean | null) { if (force !== undefined) seaViewForce = force; return D?.view()?.seaViewStats() ?? null; },
  night(k: number) { sea?.setNight(k, new THREE.Color(0x1d3557)); return 'ok'; },
  /** 蚵棚：racks.list()／cargo()／near()／haul()／sell()／place()／panel()／up(line)／ui() */
  racks: rackDbg,
  fish: fishDbg,
  /** 自己開的船分段開到某座蚵棚旁（伺服器一次最多跳 14 m，所以每 0.15 秒跳 12 m） */
  tpRack(id: number, side = 2.9) {
    const b = boats[myBoat]; if (!b || mode !== 'boat' || mySeat !== 0) return 'not driving';
    const r = rackDbg.list().find(x => x.id === id); if (!r) return 'no rack';
    const raw = (rackDbg as any)._raw?.(id) as { h: number } | undefined;
    const h = raw?.h ?? 0;
    // 架子長邊沿 (cos h, −sin h)；停在寬邊外 side 公尺，船頭跟架子平行
    const tx = r.x + Math.sin(h) * side, tz = r.z + Math.cos(h) * side;
    const go = () => {
      const bb = boats[myBoat]; if (!bb || mode !== 'boat') return;
      const dx = tx - bb.x, dz = tz - bb.z, d = Math.hypot(dx, dz), k = Math.min(1, 12 / Math.max(d, 1e-6));
      bb.x += dx * k; bb.z += dz * k; bb.h = h + Math.PI / 2; bb.v = 0; bb.tv = 0;
      if (!localOnly) net?.drive(bb.id, bb.x, bb.z, bb.h, 0);
      if (k < 1) later(0.15, go);
    };
    go();
    return `→ (${tx.toFixed(1)},${tz.toFixed(1)})`;
  },
  /** 走路時傳送到某點（碼頭上） */
  tp(x: number, z: number, yaw?: number) { if (!D || mode !== 'walk') return 'not walking'; D.walkPos.x = x; D.walkPos.z = z; if (yaw != null) D.setYaw(yaw); return 'ok'; },
  /** 自己開的船直接擺到某處（測試撞船／救人；伺服器一次最多跳 14 m） */
  place(x: number, z: number, h: number, v = 0) {
    const b = boats[myBoat]; if (!b || mode !== 'boat' || mySeat !== 0) return 'not driving';
    b.x = x; b.z = z; b.h = h; b.v = v; if (!localOnly) net?.drive(b.id, x, z, h, v); return 'ok';
  },
  /** 自己的位置（船／游泳／走路） */
  me() { const b = boats[myBoat]; return mode === 'boat' && b ? { mode, x: b.x, z: b.z, h: b.h, v: b.v, seat: mySeat, id: b.id } : mode === 'swim' ? { mode, ...mySwim } : { mode, x: D?.walkPos.x, z: D?.walkPos.z }; },
  /** 量效能用：整片海（含夜燈）先藏起來 */
  hide(on = true) { if (sea) sea.group.visible = !on; if (own) own.g.visible = !on && mode === 'boat'; return 'ok'; },
  /** 量效能用：整片海的夜燈（光池／光暈／光錐）開關 */
  lights(on = true) { if (sea) for (const n of ['plazaSeaGlows', 'plazaSeaPools', 'plazaBoatCones']) { const o = sea.group.getObjectByName(n); if (o) o.visible = on; } return 'ok'; },
};
