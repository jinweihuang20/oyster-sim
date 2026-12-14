/**
 * 巨物天降的畫面（skyDrop.ts 是純邏輯）：
 * - 空中：落地前 3 秒，巨物從約 60 公尺高的地方掉下來（緩慢翻滾、一小條尾跡），看得到真正的魚模型；
 *   離自己遠的用便宜材質、模型放大一點才看得清；碰到水面就收掉（沒被接走就濺水花）。一次性，不是持續動畫。
 * - 水面：落地前 5 秒起一個深色陰影，大小與深淺只靠魚的高度算出（越低越小越深，落地那一刻＝落點圈半徑）；只畫離自己 120 公尺內的。沒有倒數數字。
 * - 接魚：坐在船上、落地那一刻船身碰到陰影範圍，就送 SkyDropClaim；成功走一般釣獲提示（plazaFish.fishSkyCatch），被別人先接到顯示「被搶走了」
 * - 頂端細條：跟魚群湧現同一條（surgeView 取 skyHudNow）；雷達：plazaRacks 透過 skyRadarNow() 拿接下來的落點
 * 物件池：陰影、掉落的魚（依魚種）用完收回池子重複用；離開廣場才釋放。舊伺服器沒有這些事件就什麼都不會出現。
 */
import * as THREE from 'three';
import { toast, toastTop } from '../../ui/dom';
import { PB } from './boatLogic';
import type { BoatNet, SkyDropEvt } from './boatNet';
import { isPhotoFish, makeFishMesh } from './fishModel';
import { fishSkyCatch, FISH_CLIENT_V } from './plazaFish';
import {
  SKY_DROP, SKY_SHORE_HINT, applySkyEvt, skyClaimErrText, skyClaimPicks, skyEndMsg, skyExpire, skyFallPose, skyFishAirborne, skyFishScale,
  skyHudSeg, skyIsFar, skyPhaseAt, skyPrune, skyRadarDrops, skyShadow, skyShadowInView, skyStartMsg, skyWarnMsg, type SkyDropState, type SkyRadarDrop,
} from './skyDrop';

export type SkyBoat = { id: number; x: number; z: number; h: number };
type Ctx = {
  scene: THREE.Scene;
  net: () => BoatNet | null;
  /** 自己坐的船（沒坐船＝null） */
  myBoat: () => SkyBoat | null;
  splash?: (x: number, z: number, k: number) => void;
  /** 手機／省電：空中的魚最多 8 條、一律用便宜材質、沒有尾跡（仍然畫出來） */
  lo?: () => boolean;
  /** 自己現在的位置（船上＝船、岸上＝人）；用來決定畫不畫陰影、魚用哪種材質 */
  pos?: () => { x: number; z: number } | null;
};
type Shadow = { m: THREE.Mesh; mat: THREE.MeshBasicMaterial };
type Fall = { holder: THREE.Group; tumble: THREE.Group; mesh: THREE.Mesh; trail: THREE.Mesh; sp: string; far: boolean; photo: boolean; mat0: THREE.Material | THREE.Material[] };

let C: Ctx | null = null;
let cur: SkyDropState | null = null;
let allowed = false;
const shadows = new Map<number, Shadow>();
const falls = new Map<number, Fall>();
/** 已經送過接魚的那幾條（一條只送一次） */
const sent = new Set<number>();

/**
 * 物件池：陰影、掉下來的魚（依魚種）用完收回池子重複用，不每次新建／丟掉，
 * 30 分鐘的活動（約 1200 條）也不會一直累積。池子大小只跟同時出現的數量有關。
 */
const shadowPool: Shadow[] = [];
const fishPool = new Map<string, Fall[]>();
const POOL_MAX = 24;
let shadowGeo: THREE.CircleGeometry | null = null;
let farMat: THREE.MeshBasicMaterial | null = null;
let trailGeo: THREE.BoxGeometry | null = null;
let trailMat: THREE.MeshBasicMaterial | null = null;

function detach(o: THREE.Object3D) { o.removeFromParent(); }
const lo = () => !!C?.lo?.();
const maxFalls = () => (lo() ? SKY_DROP.maxFallsLo : SKY_DROP.maxFalls);

function takeShadow(x: number, z: number): Shadow {
  const p = shadowPool.pop();
  const sh = p ?? (() => {
    shadowGeo ??= new THREE.CircleGeometry(1, 24);
    const mat = new THREE.MeshBasicMaterial({ color: 0x0b1620, transparent: true, opacity: 0.3, depthWrite: false });
    const m = new THREE.Mesh(shadowGeo, mat);
    m.rotation.x = -Math.PI / 2; m.position.y = PB.waterY + 0.05; m.renderOrder = 3;
    return { m, mat };
  })();
  sh.m.position.x = x; sh.m.position.z = z;
  return sh;
}
function releaseShadow(sh: Shadow) {
  detach(sh.m);
  if (shadowPool.length < POOL_MAX) shadowPool.push(sh);
  else sh.mat.dispose();
}
function takeFall(sp: string): Fall | null {
  const p = fishPool.get(sp)?.pop();
  if (p) return p;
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
function releaseFall(id: number, f: Fall) {
  detach(f.holder);
  falls.delete(id);
  // 收回池子前還原成原本的材質
  if (f.far) { f.mesh.material = f.mat0; f.far = false; }
  const pool = fishPool.get(f.sp) ?? [];
  if (pool.length < POOL_MAX) { pool.push(f); fishPool.set(f.sp, pool); }
}
function releaseAll() {
  for (const sh of shadows.values()) releaseShadow(sh);
  shadows.clear();
  for (const [id, f] of [...falls]) releaseFall(id, f);
}
/** 離開廣場：池子裡的東西才真的丟掉（魚的幾何／原材質是共用快取，不能丟） */
function dropPools() {
  for (const sh of shadowPool) sh.mat.dispose();
  shadowPool.length = 0;
  fishPool.clear();
  shadowGeo?.dispose(); shadowGeo = null;
  farMat?.dispose(); farMat = null;
  trailGeo?.dispose(); trailGeo = null;
  trailMat?.dispose(); trailMat = null;
}

export function openSkyDropView(ctx: Ctx) {
  closeSkyDropView();
  C = ctx; cur = null; allowed = false; sent.clear();
}
export function closeSkyDropView() {
  releaseAll();
  dropPools();
  C = null; cur = null; allowed = false; sent.clear();
}

/** 進場／重連：只更新畫面，不放公告 */
export function onSkyDropState(d: SkyDropState | null, ok: boolean) {
  allowed = ok;
  if (!d || cur?.id !== d.id) { releaseAll(); sent.clear(); }
  cur = d;
}
export function onSkyDropEvt(e: SkyDropEvt) {
  if (!C) return;
  const before = cur?.id;
  cur = applySkyEvt(cur, e.type, e.drop, e.fishId, e.by);
  if (cur?.id !== before) { releaseAll(); sent.clear(); }
  if (e.type === 'warn' && e.drop) toastTop(skyWarnMsg(e.drop), 5);
  else if (e.type === 'start' && e.drop) toastTop(skyStartMsg(e.drop, !!C.myBoat()), 4);
  else if (e.type === 'end') { releaseAll(); toastTop(skyEndMsg(e.reason), 3); }
  else if (e.type === 'caught') {
    // 被接走：陰影和空中的魚立刻收掉
    const sh = shadows.get(e.fishId); if (sh) { releaseShadow(sh); shadows.delete(e.fishId); }
    const f = falls.get(e.fishId); if (f) releaseFall(e.fishId, f);
  }
}

async function claim(fishId: number, b: SkyBoat) {
  const n = C?.net(); if (!n) return;
  const r = await n.skyDropClaim(fishId, b.x, b.z, FISH_CLIENT_V);
  if (r.ok) {
    const f = cur?.fish.find(q => q.id === fishId); if (f) f.state = 'caught';
    fishSkyCatch(r.raw);
    return;
  }
  const m = skyClaimErrText(r.err);
  if (m) toast(m, '#ffb08a', 1.8);
}

let shoreHintAt = 0;
/** 每幀：陰影／掉落的魚／接魚；時間到就全部收掉（結束事件晚到也一樣） */
export function tickSkyDropView(_dt: number, now = Date.now()) {
  if (!C) return;
  const d = cur;
  if (!d || skyPhaseAt(d, now) === 'over') { if (shadows.size || falls.size) releaseAll(); if (d) cur = null; return; }
  skyExpire(d, now);
  const b = C.myBoat();
  const me = C.pos?.() ?? null;
  const low = lo();
  const cap = maxFalls();
  for (const f of d.fish) {
    // 水面陰影：大小與深淺由高度算出
    const sd = skyShadow(f, now, d.ringR);
    let sh = shadows.get(f.id);
    if (sd.on && skyShadowInView(f, me)) {
      if (!sh) { sh = takeShadow(f.x, f.z); C.scene.add(sh.m); shadows.set(f.id, sh); }
      sh.m.scale.set(sd.radius, sd.radius, 1);
      sh.mat.opacity = sd.alpha;
    } else if (sh) { releaseShadow(sh); shadows.delete(f.id); }
    // 空中掉下來的魚
    let fl = falls.get(f.id);
    if (skyFishAirborne(f, now)) {
      if (!fl && falls.size < cap) {
        fl = takeFall(f.sp) ?? undefined;
        if (fl) { C.scene.add(fl.holder); falls.set(f.id, fl); }
      }
      if (fl) {
        const pose = skyFallPose(f, now);
        const dist = me ? Math.hypot(f.x - me.x, f.z - me.z) : 0;
        fl.holder.position.set(f.x, pose.y, f.z);
        fl.tumble.rotation.set(pose.pitch, pose.yaw, pose.roll);
        fl.tumble.scale.setScalar(skyFishScale(dist));
        // 離得遠（或省電）改用便宜的不受光材質；照片魚（只有一種）不換
        const wantFar = !fl.photo && (low || skyIsFar(dist));
        if (wantFar !== fl.far) {
          farMat ??= new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
          fl.mesh.material = wantFar ? farMat : fl.mat0; fl.far = wantFar;
        }
        fl.trail.visible = !low;
        if (!low) { fl.trail.scale.y = pose.trail; fl.trail.position.y = pose.trail / 2 + 0.8; }
      }
    } else if (fl) {
      releaseFall(f.id, fl);
      // 沒被接走：掉進海裡濺水花（離自己太遠的不濺）
      if (f.state !== 'caught' && (!me || Math.hypot(f.x - me.x, f.z - me.z) <= 150)) C.splash?.(f.x, f.z, 1.4);
    }
  }
  // 結束很久的魚清掉；清單裡沒有的陰影／魚也收掉
  if (skyPrune(d, now) > 0 || shadows.size + falls.size > d.fish.length) {
    const ids = new Set(d.fish.map(q => q.id));
    for (const [id, sh] of [...shadows]) if (!ids.has(id)) { releaseShadow(sh); shadows.delete(id); }
    for (const [id, fl] of [...falls]) if (!ids.has(id)) releaseFall(id, fl);
  }
  // 接魚：船身碰到陰影範圍就送一次（每條各自的 id）
  if (b) for (const pick of skyClaimPicks(d, now, b, sent)) { sent.add(pick.id); void claim(pick.id, b); }
  // 清掉已送過接魚、早就不在清單的 id
  if (sent.size > 64) { const ids = new Set(d.fish.map(q => q.id)); for (const id of [...sent]) if (!ids.has(id)) sent.delete(id); }
  // 岸上的人：陰影出現時提示開船（30 秒最多一次）
  if (!b && shadows.size && now - shoreHintAt > 30_000) { shoreHintAt = now; toast(SKY_SHORE_HINT, '#ffd27a', 2); }
}

/** 頂端細條那一段（給 surgeView）；沒有＝null */
export function skyHudNow(now = Date.now()) { return skyHudSeg(cur, now); }
/** 雷達要標的落點（給 plazaRacks）：落地前 15 秒內、在雷達範圍內，最多 8 個（最快落地的）；被接走／落海的立刻不見 */
export function skyRadarNow(boat: { x: number; z: number }, range: number, now = Date.now()): SkyRadarDrop[] {
  if (cur) skyExpire(cur, now);
  return skyRadarDrops(cur, now, boat, range);
}
export const skyDropAllowed = () => allowed;
export const skyDropNow = () => cur;
/** 除錯／測試：目前畫面上的陰影、空中的魚、清單裡的魚、池子裡的數量 */
export const skyDropDbg = () => ({
  shadows: shadows.size, falls: falls.size, fish: cur?.fish.length ?? 0, shadowPool: shadowPool.length,
  fishPool: [...fishPool.values()].reduce((n, a) => n + a.length, 0), sent: sent.size,
});
