/**
 * 搶巨物的畫面（skyDrop.ts 是純邏輯）：
 * - 落下：沿用原本的落下畫面（約 60 m 高、3 秒、翻滾、柔邊橢圓陰影）
 * - 浮在海面：魚浮在水面；掙扎預兆時魚身變亮、水花變大（一次性提示，不做循環動畫）
 * - 護送：魚放在載魚船的甲板上
 * - 交貨圈：海面上的靜態圈
 * - HUD：自己的進度條、「拉」按鈕（按住；鍵盤 B 也可以）；附近其他拉魚的人的進度條在他們船上方
 * 物件都重複使用；離開廣場才釋放。
 */
import * as THREE from 'three';
import { toast, toastTop } from '../../ui/dom';
import { PB } from './boatLogic';
import type { BoatNet, SkyDropEvt } from './boatNet';
import { fishGeometry, isPhotoFish, makeFishMesh } from './fishModel';
import { fishSkyCatch, skyFightActive, skyFightBegin, skyFightBusy, skyFightEnd, skyFightFish, skyFightInput, skyFightSync, skyFightNoteRtt, skyReelKey } from './plazaFish';
import {
  SKY_DROP, SKY_SHORE_HINT, SKY_FAR_HINT, SKY_FAST_HINT, applySkyEvt, skyCanPull, skyPullBlock, skyFightOn, skyMyPull, skySharedRun, skyFishRunPose, skyInputDue, skyFightEndMsg, skyDeliveredMsg, skyEndMsg, skyFallFishOf, skyFallPose, skyFishAirborne, skyFishScale,
  skyHudSeg, skyIsFar, skyMyProgress, skyOtherPulls, skyPhaseAt, skyPullBtnVisible, skyPullErrText, skyRadarMarks, skyShadow, skyShadowInView, skyShadowSize,
  skyStartMsg, skyStruggleText, skyUpdMsg, skyWarnMsg, type SkyDropState, type SkyPull, type SkyFallFish, type SkyRadarMark,
} from './skyDrop';

export type SkyBoat = { id: number; x: number; z: number; h: number; v?: number };
type Ctx = {
  scene: THREE.Scene;
  net: () => BoatNet | null;
  myBoat: () => SkyBoat | null;
  splash?: (x: number, z: number, k: number) => void;
  lo?: () => boolean;
  pos?: () => { x: number; z: number } | null;
  root?: () => HTMLElement | null;
  myConn?: () => string;
  boats?: () => readonly { id: number; x: number; z: number; h: number; y?: number }[];
  camera?: () => THREE.Camera | null;
  /** 撞到時震一下 */
  shake?: () => void;
  /** 開始拉之前先把最新船位送給伺服器（駕駛才有用，跟撿漂流箱一樣） */
  syncPos?: () => void;
};
type Fall = { holder: THREE.Group; tumble: THREE.Group; mesh: THREE.Mesh; trail: THREE.Mesh; sp: string; far: boolean; photo: boolean; mat0: THREE.Material | THREE.Material[] };

let C: Ctx | null = null;
let cur: SkyDropState | null = null;
let allowed = false;
let shadow: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial } | null = null;
let fall: Fall | null = null;
let floatFish: { holder: THREE.Group; mesh: THREE.Mesh; sp: string } | null = null;
let deckFish: { holder: THREE.Group; mesh: THREE.Mesh; sp: string } | null = null;
let goal: THREE.Mesh | null = null;
let splashedLand = -1;
let shadowGeo: THREE.PlaneGeometry | null = null;
let shadowTex: THREE.DataTexture | null = null;
let goalGeo: THREE.RingGeometry | null = null;
let farMat: THREE.MeshBasicMaterial | null = null;
let trailGeo: THREE.BoxGeometry | null = null;
let trailMat: THREE.MeshBasicMaterial | null = null;
const lenCache = new Map<string, number>();

// HUD
let hud: HTMLDivElement | null = null;
let barWrap: HTMLDivElement | null = null;
let barFill: HTMLDivElement | null = null;
let hintEl: HTMLDivElement | null = null;
let pullBtn: HTMLButtonElement | null = null;
let held = false;
let lastHoldSend = 0;
const otherBars = new Map<number, HTMLDivElement>();

const lo = () => !!C?.lo?.();
const me = () => C?.myConn?.() ?? '';

function softShadowTex(): THREE.DataTexture {
  if (shadowTex) return shadowTex;
  const N = 64, data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (x + 0.5) / N * 2 - 1, dy = (y + 0.5) / N * 2 - 1;
    const r = Math.min(1, Math.hypot(dx, dy));
    const a = Math.pow(1 - r * r, 1.6) * (r < 1 ? 1 : 0);
    const i = (y * N + x) * 4;
    data[i] = 11; data[i + 1] = 22; data[i + 2] = 32; data[i + 3] = Math.round(255 * a);
  }
  shadowTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  shadowTex.magFilter = THREE.LinearFilter; shadowTex.minFilter = THREE.LinearFilter;
  shadowTex.needsUpdate = true;
  return shadowTex;
}
function fishLenOf(sp: string, scale: number): number {
  let l = lenCache.get(sp);
  if (l === undefined) {
    const g = fishGeometry(sp);
    if (g && !g.boundingBox) g.computeBoundingBox();
    const bb = g?.boundingBox;
    l = bb ? Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) : 1;
    if (!(l > 0)) l = 1;
    lenCache.set(sp, l);
  }
  return l * scale;
}
function makeFall(sp: string): Fall | null {
  const mesh = makeFishMesh(sp);
  if (!mesh) return null;
  trailGeo ??= new THREE.BoxGeometry(0.35, 1, 0.35);
  trailMat ??= new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false });
  mesh.rotation.z = Math.PI / 2;
  const tumble = new THREE.Group(); tumble.add(mesh);
  const trail = new THREE.Mesh(trailGeo, trailMat); trail.renderOrder = 4;
  const holder = new THREE.Group(); holder.name = 'skyDropFish';
  holder.add(tumble, trail);
  return { holder, tumble, mesh, trail, sp, far: false, photo: isPhotoFish(sp), mat0: mesh.material };
}
function makeFlat(sp: string): { holder: THREE.Group; mesh: THREE.Mesh; sp: string } | null {
  const mesh = makeFishMesh(sp);
  if (!mesh) return null;
  // 材質是共用的：複製一份，掙扎時變亮才不會影響其他魚
  if (!Array.isArray(mesh.material)) mesh.material = mesh.material.clone();
  const holder = new THREE.Group(); holder.add(mesh); holder.name = 'skyCtfFish';
  floatOffZ = 0;
  return { holder, mesh, sp };
}
/**
 * 浮在海面的巨物：有人在拉時，跟著整輪共用的魚衝方向轉頭、往那邊偏一點（照伺服器先排好的換方向時間切換，跟拉扯畫面同步）；
 * 沒人拉就慢慢回正。只在方向改變或回正時移動，不是一直循環的動畫。
 */
let floatRun: { run: number; nextRun: number; switchAt: number } = { run: 0, nextRun: 0, switchAt: 0 };
/** 目前往旁邊偏了多少（公尺）；模型重建時歸零 */
let floatOffZ = 0;
function poseFloatFish(d: SkyDropState, now: number, dt: number) {
  const h = floatFish!.holder;
  const sh = skySharedRun(d);
  if (sh.active) {
    floatRun.run = sh.run; floatRun.nextRun = sh.nextRun;
    floatRun.switchAt = sh.runIn > 0 ? d.at + sh.runIn - 60 : 0;
  } else { floatRun.run = 0; floatRun.switchAt = 0; }
  if (floatRun.switchAt > 0 && now >= floatRun.switchAt) { floatRun.run = floatRun.nextRun; floatRun.switchAt = 0; }
  const want = skyFishRunPose(floatRun.run, sh.active);
  const k = 1 - Math.exp(-Math.max(0, Math.min(0.2, dt)) / 0.18);
  h.rotation.y += (want.yaw - h.rotation.y) * k;
  floatOffZ += (want.dz - floatOffZ) * k;
  h.position.set(d.x, PB.waterY + 0.25, d.z + floatOffZ);
  if (!sh.active && Math.abs(h.rotation.y) < 1e-3 && Math.abs(floatOffZ) < 1e-3) { h.rotation.y = 0; floatOffZ = 0; h.position.z = d.z; }
}
function clearObjs() {
  shadow?.m.removeFromParent();
  fall?.holder.removeFromParent(); fall = null;
  floatFish?.holder.removeFromParent(); floatFish = null;
  deckFish?.holder.removeFromParent(); deckFish = null;
  goal?.removeFromParent();
  goalMark?.removeFromParent();
}
function ensureShadow(): { m: THREE.Mesh; mat: THREE.MeshBasicMaterial } {
  if (shadow) return shadow;
  shadowGeo ??= new THREE.PlaneGeometry(2, 2);
  const mat = new THREE.MeshBasicMaterial({ map: softShadowTex(), transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const m = new THREE.Mesh(shadowGeo, mat);
  m.rotation.x = -Math.PI / 2; m.position.y = PB.waterY + 0.04; m.renderOrder = 3;
  shadow = { m, mat };
  return shadow;
}
/** 交貨點標記：橘黃色圈＋中央浮標＋「交貨點」文字，全部靜態；只有有人載著魚時才顯示 */
let goalMark: THREE.Group | null = null;
let goalLabelTex: THREE.CanvasTexture | null = null;
let goalPoleGeo: THREE.CylinderGeometry | null = null;
let goalBuoyGeo: THREE.SphereGeometry | null = null;
let goalFlagGeo: THREE.PlaneGeometry | null = null;
let goalPoleMat: THREE.MeshBasicMaterial | null = null;
let goalBuoyMat: THREE.MeshBasicMaterial | null = null;
let goalFlagMat: THREE.MeshBasicMaterial | null = null;
let goalLabelMat: THREE.SpriteMaterial | null = null;
const GOAL_COLOR = 0xffa21a;
function goalLabel(): THREE.CanvasTexture | null {
  if (goalLabelTex) return goalLabelTex;
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 96;
  const g = cv.getContext('2d'); if (!g) return null;
  g.fillStyle = 'rgba(40, 22, 4, 0.82)';
  g.beginPath(); g.roundRect(4, 4, 248, 88, 18); g.fill();
  g.lineWidth = 6; g.strokeStyle = '#ffb43a'; g.stroke();
  g.fillStyle = '#ffd27a'; g.font = 'bold 56px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('交貨點', 128, 50);
  goalLabelTex = new THREE.CanvasTexture(cv);
  return goalLabelTex;
}
function ensureGoal(d: SkyDropState) {
  if (!goal) {
    // 圈比原本粗一點，橘黃色，跟魚群的顏色區分開
    goalGeo ??= new THREE.RingGeometry(0.78, 1, 48);
    const mat = new THREE.MeshBasicMaterial({ color: GOAL_COLOR, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    goal = new THREE.Mesh(goalGeo, mat);
    goal.rotation.x = -Math.PI / 2; goal.position.y = PB.waterY + 0.05; goal.renderOrder = 3;
    goalMark = new THREE.Group(); goalMark.name = 'skyGoalMark';
    goalPoleGeo ??= new THREE.CylinderGeometry(0.08, 0.08, 3.2, 8);
    goalBuoyGeo ??= new THREE.SphereGeometry(0.55, 12, 8);
    goalFlagGeo ??= new THREE.PlaneGeometry(1.3, 0.8);
    goalPoleMat ??= new THREE.MeshBasicMaterial({ color: 0xeeeeee });
    goalBuoyMat ??= new THREE.MeshBasicMaterial({ color: GOAL_COLOR });
    goalFlagMat ??= new THREE.MeshBasicMaterial({ color: 0xff8a00, side: THREE.DoubleSide });
    const pole = new THREE.Mesh(goalPoleGeo, goalPoleMat); pole.position.y = 1.6;
    const buoy = new THREE.Mesh(goalBuoyGeo, goalBuoyMat); buoy.position.y = 0.3;
    const flag = new THREE.Mesh(goalFlagGeo, goalFlagMat); flag.position.set(0.65, 2.75, 0);
    goalMark.add(pole, buoy, flag);
    const tex = goalLabel();
    if (tex) {
      goalLabelMat ??= new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
      const label = new THREE.Sprite(goalLabelMat!); label.scale.set(3.2, 1.2, 1); label.position.y = 4.2;
      goalMark.add(label);
    }
  }
  goal.position.x = d.goalX; goal.position.z = d.goalZ; goal.scale.set(d.goalR, d.goalR, 1);
  if (goalMark) { goalMark.position.set(d.goalX, PB.waterY, d.goalZ); if (!goalMark.parent && goal.parent) goal.parent.add(goalMark); }
}

// ---- HUD ----
function ensureHud() {
  if (hud || typeof document === 'undefined') return;
  const root = C?.root?.() ?? document.body;
  hud = document.createElement('div'); hud.id = 'skyCtfHud';
  hud.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);bottom:calc(var(--sa-bottom,0px) + 150px);display:none;flex-direction:column;align-items:center;gap:6px;pointer-events:none;z-index:6;font:600 14px sans-serif;color:#fff';
  hintEl = document.createElement('div'); hintEl.style.cssText = 'padding:3px 10px;border-radius:10px;background:rgba(12,22,36,.72);display:none';
  barWrap = document.createElement('div'); barWrap.style.cssText = 'width:180px;height:14px;border-radius:7px;background:rgba(12,22,36,.72);border:2px solid rgba(255,255,255,.8);overflow:hidden;display:none';
  barFill = document.createElement('div'); barFill.style.cssText = 'height:100%;width:0%;background:#ffb13b';
  barWrap.appendChild(barFill);
  pullBtn = document.createElement('button'); pullBtn.type = 'button'; pullBtn.id = 'skyPullBtn';
  pullBtn.innerHTML = '<span>拉</span><span class="key"> (B)</span>';
  pullBtn.style.cssText = 'pointer-events:auto;min-width:var(--pz-act-w,102px);height:var(--pz-act-h,50px);border-radius:16px;border:2px solid #fff;background:#e8832a;color:#fff;font:700 20px sans-serif;display:none;touch-action:none';
  pullBtn.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); pressPull(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) pullBtn.addEventListener(ev, () => { if (!skyFightOn(cur)) setHeld(false); });
  pullBtn.addEventListener('contextmenu', e => e.preventDefault());
  hud.append(hintEl, barWrap, pullBtn);
  root.appendChild(hud);
}
function removeHud() {
  hud?.remove(); hud = null; barWrap = null; barFill = null; hintEl = null; pullBtn = null;
  for (const b of otherBars.values()) b.remove();
  otherBars.clear();
}
function sendPull(on: boolean) {
  const n = C?.net(); if (!n) return;
  void n.skyDropPull(on, SKY_DROP.ver).then(r => { if (!r.ok && on) { const m = skyPullErrText(r.err); if (m) toast(m, '#ffb08a', 1.8); held = false; } });
}
/** 按「拉」前的本機檢查（比伺服器嚴一點）：不能拉就提示原因，回 false */
function pullPreCheck(): boolean {
  const b = C?.myBoat() ?? null;
  if (!b) { if (cur?.stage === 'float') toast(SKY_SHORE_HINT, '#ffd27a', 1.8); return false; }
  const why = skyPullBlock(cur, b);
  if (why === 'far') { toast(SKY_FAR_HINT, '#ffb08a', 1.6); return false; }
  if (why === 'fast') { toast(SKY_FAST_HINT, '#ffb08a', 1.6); return false; }
  return why === '';
}
function setHeld(on: boolean) {
  if (on === held) return;
  if (on && !pullPreCheck()) return;
  held = on; lastHoldSend = Date.now();
  if (on) C?.syncPos?.();
  sendPull(on);
}

// ---- 拉扯模式（伺服器 v8）：跟一般釣魚同一套 ----
let fighting = false, fightBusy = false;
let lastIn: { reel: boolean; dir: number; at: number } | null = null;
/** 按「拉」：甩線掛上魚，開始拉扯（一般釣魚的畫面與操作） */
function startFight() {
  if (fighting || fightBusy || !C || !cur) return;
  if (skyFightBusy()) { toast(skyPullErrText('busy'), '#ffb08a', 1.6); return; }
  if (!pullPreCheck()) return;
  const n = C.net(); if (!n) return;
  C.syncPos?.();
  fightBusy = true;
  const d = cur;
  const t0 = performance.now();
  void n.skyDropPull(true, SKY_DROP.ver).then(r => {
    skyFightNoteRtt(performance.now() - t0);
    fightBusy = false;
    if (!C || !cur || cur.id !== d.id || cur.stage !== 'float') return;
    if (!r.ok) { const m = skyPullErrText(r.err); if (m) toast(m, '#ffb08a', 1.8); return; }
    const ok = skyFightBegin({ power: cur.power || 1, fightMs: cur.fightMs || 5500, graceMs: cur.runGraceMs, fishX: cur.x, fishZ: cur.z }, why => {
      // 一般釣魚那邊收竿／離開：放開
      if (fighting) { fighting = false; lastIn = null; void C?.net()?.skyDropPull(false, SKY_DROP.ver); }
      void why;
    });
    if (!ok) { void n.skyDropPull(false, SKY_DROP.ver); toast(skyPullErrText('busy'), '#ffb08a', 1.6); return; }
    fighting = true; lastIn = null;
    const mine = skyMyPull(cur, me());
    if (mine?.holding) skyFightSync(sharedFight(cur, mine), Date.now());
  });
}
/** 拉扯結束（本機）：kind＝伺服器說的原因；tellServer＝要不要送放開 */
function stopFight(kind: 'landed' | 'snap' | 'unhook' | 'off' | 'far' | 'fast', tellServer: boolean) {
  if (!fighting) return;
  fighting = false; lastIn = null;
  if (tellServer) void C?.net()?.skyDropPull(false, SKY_DROP.ver);
  skyFightEnd(kind === 'far' || kind === 'fast' ? 'off' : kind, skyFightEndMsg(kind));
}
function tickFight(d: SkyDropState, b: SkyBoat | null, now: number) {
  if (!fighting) return;
  if (!skyFightActive()) { fighting = false; lastIn = null; return; }
  if (d.stage !== 'float') { stopFight(d.carryConn && d.carryConn === me() ? 'landed' : 'off', false); return; }
  const why = skyPullBlock(d, b, true);
  if (why === 'far' || why === 'fast' || why === 'none') { stopFight(why === 'none' ? 'off' : why, true); return; }
  skyFightFish(d.x, d.z);
  const inp = skyFightInput();
  if (skyInputDue(lastIn, inp, now)) {
    lastIn = { ...inp, at: now };
    const n = C?.net();
    if (n) {
      const t0 = performance.now();
      void n.skyDropReel(inp.reel, inp.dir, SKY_DROP.ver).then(r => {
        skyFightNoteRtt(performance.now() - t0);
        if (!r.ok && (r.err === 'not_hooked' || r.err === 'gone') && fighting) stopFight('off', false);
      });
    }
  }
}
/** 收到伺服器狀態：自己的拉扯資料拿來對帳；線不掛著了就結束 */
function syncFight(e: { kind: string; connId: string } | null) {
  if (!fighting || !cur) return;
  if (e && e.connId === me() && (e.kind === 'snap' || e.kind === 'unhook' || e.kind === 'far' || e.kind === 'fast')) { stopFight(e.kind as 'snap', false); return; }
  if (cur.stage !== 'float') { stopFight(cur.carryConn && cur.carryConn === me() ? 'landed' : 'off', false); return; }
  const mine = skyMyPull(cur, me());
  if (!mine || !mine.holding) { stopFight('off', false); return; }
  skyFightSync(sharedFight(cur, mine), Date.now());
}
/** 自己的進度／張力＋整輪共用的魚衝方向（所有拉的人同一串） */
function sharedFight(d: SkyDropState, mine: SkyPull) {
  const sh = skySharedRun(d, me());
  return sh.active ? { prog: mine.prog, ten: mine.ten, run: sh.run, runIn: sh.runIn, nextRun: sh.nextRun } : mine;
}
function pressPull() {
  if (skyFightOn(cur)) startFight();
  else setHeld(true);
}
/** 鍵盤 B 按下／放開（plazaBoats 轉過來）：拉扯中當作收線鍵 */
export function skyPullKey(down: boolean): boolean {
  if (!C || !cur || cur.stage !== 'float') return false;
  if (fighting) { skyReelKey(down); return true; }
  if (!down) { if (held) setHeld(false); return held || true; }
  if (!skyPullBtnVisible(cur, C.myBoat())) return false;
  pressPull();
  return true;
}

const _e = new THREE.Euler(), _v = new THREE.Vector3();
function shadowDir(f: SkyFallFish, now: number): number {
  const p = skyFallPose(f, now);
  _e.set(p.pitch, p.yaw, p.roll, 'XYZ');
  _v.set(0, 1, 0).applyEuler(_e);
  if (Math.hypot(_v.x, _v.z) < 0.25) return p.yaw;
  return Math.atan2(-_v.z, _v.x);
}

export function openSkyDropView(ctx: Ctx) {
  closeSkyDropView();
  C = ctx; cur = null; allowed = false; held = false;
}
export function closeSkyDropView() {
  if (held) sendPull(false);
  if (fighting) stopFight('off', true);
  fightBusy = false;
  clearObjs();
  shadow?.mat.dispose(); shadow = null;
  if (goal) (goal.material as THREE.Material).dispose();
  goal = null;
  goalMark?.removeFromParent(); goalMark = null;
  goalPoleGeo?.dispose(); goalPoleGeo = null; goalBuoyGeo?.dispose(); goalBuoyGeo = null; goalFlagGeo?.dispose(); goalFlagGeo = null; 
  goalPoleMat?.dispose(); goalPoleMat = null; goalBuoyMat?.dispose(); goalBuoyMat = null; goalFlagMat?.dispose(); goalFlagMat = null; goalLabelMat?.dispose(); goalLabelMat = null;
  goalLabelTex?.dispose(); goalLabelTex = null;
  shadowGeo?.dispose(); shadowGeo = null; shadowTex?.dispose(); shadowTex = null;
  goalGeo?.dispose(); goalGeo = null;
  farMat?.dispose(); farMat = null; trailGeo?.dispose(); trailGeo = null; trailMat?.dispose(); trailMat = null;
  lenCache.clear();
  removeHud();
  C = null; cur = null; allowed = false; held = false;
}

export function onSkyDropState(d: SkyDropState | null, ok: boolean) {
  allowed = ok;
  if (!d || cur?.id !== d.id) clearObjs();
  cur = d;
  syncFight(null);
}
export function onSkyDropEvt(e: SkyDropEvt) {
  if (!C) return;
  const before = cur?.id;
  cur = applySkyEvt(cur, e.type, e.drop);
  if (cur?.id !== before) clearObjs();
  const onBoat = !!C.myBoat();
  if (e.type === 'warn' && e.drop) toastTop(skyWarnMsg(e.drop, onBoat), 5);
  else if (e.type === 'start' && e.drop) toastTop(skyStartMsg(e.drop, onBoat), 4);
  else if (e.type === 'end') { clearObjs(); if (held) { held = false; } if (fighting) stopFight('off', false); toastTop(skyEndMsg(e.reason), 3); }
  else if (e.type === 'upd') {
    const m = skyUpdMsg(e.kind, e.by, onBoat, !!e.connId && e.connId === me());
    if (m) toastTop(m, 3);
    if (e.kind === 'land') { splashedLand = cur?.fishId ?? -1; if (!C.pos || Math.hypot((cur?.x ?? 0) - (C.pos()?.x ?? 0), (cur?.z ?? 0) - (C.pos()?.z ?? 0)) < 200) C.splash?.(cur?.x ?? 0, cur?.z ?? 0, 1.6); }
    if (e.kind === 'strugglewarn' && cur) C.splash?.(cur.x, cur.z, 1.2);
    if (e.kind === 'struggle' && cur) C.splash?.(cur.x, cur.z, 2.2);
    if (e.kind !== 'sync' && held && cur?.stage !== 'float') held = false;
    syncFight(e);
  } else if (e.type === 'hit') {
    C.splash?.(e.x, e.z, 1.8);
    const b = C.myBoat();
    if (b && (b.id === e.boatA || b.id === e.boatB)) { C.shake?.(); toast(e.kind === 'carrier' ? '被撞了！巨物掉回海裡' : '被撞了！進度歸零', '#ffb08a', 2); }
  }
}
/** 交貨成功（SkyDropDelivered）：全場公告；自己交貨的話走一般釣獲提示 */
export function onSkyDelivered(x: { connId: string; by: string; name: string; raw: any }) {
  if (!C) return;
  toastTop(skyDeliveredMsg(x.by, x.name), 4);
  if (x.connId && x.connId === me()) fishSkyCatch(x.raw);
  // 保險：就算 delivered 的狀態更新還沒到（或舊伺服器的 delivered 狀態仍寫著載魚），也先把載魚狀態清掉
  if (cur && cur.stage === 'carry') { cur = { ...cur, stage: 'idle', carryConn: '', carryBoat: -1, carryNick: '' }; deckFish?.holder.removeFromParent(); }
}

let shoreHintAt = 0;
export function tickSkyDropView(_dt: number, now = Date.now()) {
  if (!C) return;
  const d = cur;
  ensureHud();
  if (!d || skyPhaseAt(d, now) === 'over') {
    if (d) cur = null;
    clearObjs();
    if (hud) hud.style.display = 'none';
    for (const b of otherBars.values()) b.style.display = 'none';
    return;
  }
  const b = C.myBoat();
  const pos = C.pos?.() ?? null;
  const on = skyPhaseAt(d, now) === 'on';

  // 交貨圈
  // 只有有人載著魚（護送中）才顯示交貨圈與標記
  if (on && d.stage === 'carry') { ensureGoal(d); if (goal && !goal.parent) C.scene.add(goal); if (goalMark && !goalMark.parent) C.scene.add(goalMark); }
  else { goal?.removeFromParent(); goalMark?.removeFromParent(); }

  // 落下
  const ff = skyFallFishOf(d);
  if (ff) {
    const sd = skyShadow(ff, now);
    if (sd.on && skyShadowInView(ff, pos)) {
      const sh = ensureShadow();
      if (!sh.m.parent) C.scene.add(sh.m);
      sh.m.position.x = ff.x; sh.m.position.z = ff.z;
      const dist = pos ? Math.hypot(ff.x - pos.x, ff.z - pos.z) : 0;
      const sz = skyShadowSize(fishLenOf(ff.sp, skyFishScale(dist)), sd.size);
      sh.m.scale.set(sz.halfLong, sz.halfShort, 1);
      sh.mat.opacity = sd.alpha;
      sh.m.rotation.z = shadowDir(ff, now);
    } else shadow?.m.removeFromParent();
    if (skyFishAirborne(ff, now)) {
      if (!fall || fall.sp !== ff.sp) { fall?.holder.removeFromParent(); fall = makeFall(ff.sp); }
      if (fall && !fall.holder.parent) C.scene.add(fall.holder);
      if (fall) {
        const pose = skyFallPose(ff, now);
        const dist = pos ? Math.hypot(ff.x - pos.x, ff.z - pos.z) : 0;
        fall.holder.position.set(ff.x, pose.y, ff.z);
        fall.tumble.rotation.set(pose.pitch, pose.yaw, pose.roll);
        fall.tumble.scale.setScalar(skyFishScale(dist));
        const wantFar = !fall.photo && (lo() || skyIsFar(dist));
        if (wantFar !== fall.far) { farMat ??= new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }); fall.mesh.material = wantFar ? farMat : fall.mat0; fall.far = wantFar; }
        fall.trail.visible = !lo();
        if (!lo()) { fall.trail.scale.y = pose.trail; fall.trail.position.y = pose.trail / 2 + 0.8; }
      }
    } else fall?.holder.removeFromParent();
  } else { shadow?.m.removeFromParent(); fall?.holder.removeFromParent(); }

  // 浮在海面
  if (d.stage === 'float') {
    if (!floatFish || floatFish.sp !== d.sp) { floatFish?.holder.removeFromParent(); floatFish = makeFlat(d.sp); }
    // 之前離開場景（例如被撈上船）的模型要重新加回場景，不然魚掉回海裡會看不到
    if (floatFish && !floatFish.holder.parent) C.scene.add(floatFish.holder);
    if (floatFish) {
      poseFloatFish(d, now, _dt);
      floatFish.holder.scale.setScalar(2.2);
      // 掙扎預兆／掙扎：魚身變亮（換顏色，不做循環動畫）
      const m = floatFish.mesh.material as THREE.MeshLambertMaterial;
      if ('emissive' in m && m.emissive) m.emissive.setHex(d.struggle === 'on' ? 0xaa5500 : d.struggle === 'warn' ? 0x553300 : 0x000000);
    }
  } else floatFish?.holder.removeFromParent();

  // 護送：魚在載魚船甲板上
  if (d.stage === 'carry') {
    const cb = C.boats?.().find(q => q.id === d.carryBoat) ?? null;
    if (cb) {
      if (!deckFish || deckFish.sp !== d.sp) { deckFish?.holder.removeFromParent(); deckFish = makeFlat(d.sp); }
      if (deckFish && !deckFish.holder.parent) C.scene.add(deckFish.holder);
      if (deckFish) { deckFish.holder.position.set(cb.x, PB.waterY + 0.9, cb.z); deckFish.holder.rotation.y = -cb.h; deckFish.holder.scale.setScalar(1.6); }
    }
  } else deckFish?.holder.removeFromParent();

  // 按住保持（舊伺服器的按住拉）
  if (held) {
    if (!skyCanPull(d, b, true)) { held = false; sendPull(false); }
    else if (now - lastHoldSend >= SKY_DROP.holdSendMs) { lastHoldSend = now; sendPull(true); }
  }
  // 拉扯（v8）
  tickFight(d, b, now);

  // HUD
  if (hud && pullBtn && barWrap && barFill && hintEl) {
    const showBtn = skyPullBtnVisible(d, b);
    const myP = skyMyProgress(d, me());
    hud.style.display = on && d.stage === 'float' && (showBtn || myP > 0) ? 'flex' : 'none';
    // 拉扯中用一般釣魚的收線鈕，「拉」先藏起來；太遠或太快時變淡（按了會提示原因）
    pullBtn.style.display = showBtn && !fighting ? 'block' : 'none';
    pullBtn.style.opacity = held || fightBusy || skyPullBlock(d, b) !== '' ? '0.6' : '1';
    barWrap.style.display = showBtn || myP > 0 ? 'block' : 'none';
    barFill.style.width = Math.round(myP * 100) + '%';
    const st = skyStruggleText(d);
    hintEl.style.display = st && (showBtn || myP > 0) ? 'block' : 'none';
    hintEl.textContent = st;
    hintEl.style.background = d.struggle === 'none' ? 'rgba(12,22,36,.72)' : 'rgba(200,60,20,.85)';
  }
  // 附近其他人的進度條
  updateOtherBars(d, pos);
  // 岸上的人：提示開船
  if (on && !b && d.stage !== 'idle' && now - shoreHintAt > 30_000) { shoreHintAt = now; toast(SKY_SHORE_HINT, '#ffd27a', 2); }
}

const _p = new THREE.Vector3();
function updateOtherBars(d: SkyDropState, pos: { x: number; z: number } | null) {
  const root = C?.root?.(); const cam = C?.camera?.();
  const list = root && cam ? skyOtherPulls(d, me(), C?.boats?.() ?? [], pos) : [];
  const seen = new Set<number>();
  for (const o of list) {
    const boat = C!.boats!().find(q => q.id === o.boat); if (!boat || !root || !cam) continue;
    let el = otherBars.get(o.boat);
    if (!el) {
      el = document.createElement('div');
      el.style.cssText = 'position:absolute;width:56px;height:8px;border-radius:4px;background:rgba(12,22,36,.7);border:1px solid #fff;overflow:hidden;pointer-events:none;z-index:5;transform:translate(-50%,-100%)';
      el.appendChild(document.createElement('div'));
      (el.firstChild as HTMLDivElement).style.cssText = 'height:100%;background:#5ad1ff';
      root.appendChild(el); otherBars.set(o.boat, el);
    }
    _p.set(boat.x, PB.waterY + 4.2, boat.z).project(cam);
    if (_p.z > 1) { el.style.display = 'none'; continue; }
    const r = root.getBoundingClientRect();
    el.style.display = 'block';
    el.style.left = ((_p.x + 1) / 2 * r.width) + 'px';
    el.style.top = ((1 - _p.y) / 2 * r.height) + 'px';
    (el.firstChild as HTMLDivElement).style.width = Math.round(o.p * 100) + '%';
    seen.add(o.boat);
  }
  for (const [id, el] of otherBars) if (!seen.has(id)) el.style.display = 'none';
}

export function skyHudNow(now = Date.now()) { return skyHudSeg(cur, now); }
export function skyRadarNow(_boat: { x: number; z: number }, _range: number, now = Date.now()): SkyRadarMark[] {
  const cb = cur && cur.stage === 'carry' ? C?.boats?.().find(q => q.id === cur!.carryBoat) ?? null : null;
  return skyRadarMarks(cur, now, cb);
}
/** 自己載著魚時船速乘 0.8 */
export function skyCarrySlowK(boatId: number): number {
  return cur && cur.stage === 'carry' && cur.carryBoat === boatId && cur.carryConn === me() ? 0.8 : 1;
}
export const skyDropAllowed = () => allowed;
export const skyDropNow = () => cur;
export const skyDropDbg = () => ({ stage: cur?.stage ?? '', held, fighting, fishYaw: floatFish?.holder.rotation.y ?? 0, fishDz: floatFish ? floatOffZ : 0, goal: !!goal?.parent, float: !!floatFish?.holder.parent, fall: !!fall?.holder.parent });
void splashedLand;
