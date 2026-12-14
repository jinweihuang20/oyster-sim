/**
 * 巨物天降的畫面（skyDrop.ts 是純邏輯）：
 * - 水面：落地前 5 秒出現一個深色陰影圈＋白色圈邊＋上方倒數數字（數字每秒換一次，不閃爍）
 * - 空中：落地前 1.2 秒一條巨物從天上掉下來，碰到水面就收掉（濺水花）；這是一次性的，不是持續動畫
 * - 接魚：坐在船上、落地那一刻船身碰到圈，就送 SkyDropClaim；成功走一般釣獲提示（plazaFish.fishSkyCatch），被別人先接到顯示「被搶走了」
 * - 頂端細條：跟魚群湧現同一條（surgeView 取 skyHudNow）
 * - 雷達：plazaRacks 透過 skyRadarNow() 拿接下來的落點
 * 舊伺服器沒有這些事件就什麼都不會出現。
 */
import * as THREE from 'three';
import { toast, toastTop } from '../../ui/dom';
import { PB } from './boatLogic';
import type { BoatNet, SkyDropEvt } from './boatNet';
import { makeFishMesh } from './fishModel';
import { fishSkyCatch, FISH_CLIENT_V } from './plazaFish';
import {
  SKY_DROP, SKY_SHORE_HINT, applySkyEvt, skyClaimErrText, skyClaimPicks, skyCountdown, skyEndMsg, skyExpire, skyFallU, skyFallY,
  skyHudSeg, skyPhaseAt, skyRadarDrops, skyRingOn, skyStartMsg, skyWarnMsg, type SkyDropState, type SkyRadarDrop,
} from './skyDrop';

export type SkyBoat = { id: number; x: number; z: number; h: number };
type Ctx = {
  scene: THREE.Scene;
  net: () => BoatNet | null;
  /** 自己坐的船（沒坐船＝null） */
  myBoat: () => SkyBoat | null;
  splash?: (x: number, z: number, k: number) => void;
  /** 手機／省電：圈少段數；不畫空中掉下來的魚（只在落地時濺水花） */
  lo?: () => boolean;
};
/**
 * 物件池：陰影圈、倒數貼圖、掉下來的魚（依魚種）用完收回池子重複用，不每次新建／丟掉，
 * 30 分鐘的活動（約 570 條）也不會一直累積。池子大小只跟同時出現的數量有關（同時最多約 6 個圈、3 條魚）。
 */
const ringPool: Ring[] = [];
const fishPool = new Map<string, THREE.Object3D[]>();
const POOL_MAX = 12;
let ringGeo: { shadow: THREE.BufferGeometry; edge: THREE.BufferGeometry; lo: boolean; r: number } | null = null;
const ringMats: THREE.Material[] = [];
function ringGeos(lo: boolean, r: number) {
  if (ringGeo && ringGeo.lo === lo && ringGeo.r === r) return ringGeo;
  ringGeo?.shadow.dispose(); ringGeo?.edge.dispose();
  ringGeo = {
    shadow: new THREE.CircleGeometry(r, lo ? 20 : 40),
    edge: new THREE.RingGeometry(Math.max(0.1, r - 0.2), r, lo ? 24 : 48),
    lo, r,
  };
  return ringGeo;
}
type Ring = { g: THREE.Group; cv: HTMLCanvasElement | null; tex: THREE.CanvasTexture | null; n: number };

let C: Ctx | null = null;
let cur: SkyDropState | null = null;
let allowed = false;
const rings = new Map<number, Ring>();
const falls = new Map<number, THREE.Object3D>();
/** 空中那條魚的魚種（收回池子時用） */
const fallSp = new Map<number, string>();
/** 已經送過接魚的那幾條（一條只送一次） */
const sent = new Set<number>();

function detach(o: THREE.Object3D) { o.removeFromParent(); }
function releaseRing(r: Ring) {
  detach(r.g);
  if (ringPool.length < POOL_MAX) ringPool.push(r);
  else { r.tex?.dispose(); (r.g.children.find(c => (c as THREE.Sprite).isSprite) as THREE.Sprite | undefined)?.material.dispose(); }
}
function releaseFish(sp: string, o: THREE.Object3D) {
  detach(o);
  const pool = fishPool.get(sp) ?? [];
  if (pool.length < POOL_MAX) { pool.push(o); fishPool.set(sp, pool); }
}
/** 離開廣場：池子裡的東西才真的丟掉（魚的幾何／材質是共用快取，不能丟；Sprite 的幾何是 three 共用的，也不能丟） */
function dropPools() {
  for (const r of ringPool) { r.tex?.dispose(); (r.g.children.find(c => (c as THREE.Sprite).isSprite) as THREE.Sprite | undefined)?.material.dispose(); }
  ringPool.length = 0;
  fishPool.clear();
  ringGeo?.shadow.dispose(); ringGeo?.edge.dispose(); ringGeo = null;
  for (const m of ringMats) m.dispose();
  ringMats.length = 0;
}

function paintCount(r: Ring, n: number) {
  if (!r.cv || r.n === n) return;
  r.n = n;
  const ctx = r.cv.getContext('2d'); if (!ctx) return;
  ctx.clearRect(0, 0, 64, 64);
  ctx.font = '800 44px system-ui,sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(12,22,36,0.9)'; ctx.fillStyle = '#ffd27a';
  ctx.strokeText(String(n), 32, 34); ctx.fillText(String(n), 32, 34);
  if (r.tex) r.tex.needsUpdate = true;
}

function buildRing(x: number, z: number, ringR: number): Ring {
  const lo = !!C?.lo?.();
  const pooled = ringPool.pop();
  if (pooled) { pooled.g.position.set(x, 0, z); pooled.n = -1; return pooled; }
  const geo = ringGeos(lo, ringR);
  const g = new THREE.Group(); g.name = 'skyDropRing';
  const sm = new THREE.MeshBasicMaterial({ color: 0x0b1620, transparent: true, opacity: 0.32, depthWrite: false });
  const em = new THREE.MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  ringMats.push(sm, em);
  const shadow = new THREE.Mesh(geo.shadow, sm);
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = PB.waterY + 0.05; shadow.renderOrder = 3; shadow.userData.own = true;
  const edge = new THREE.Mesh(geo.edge, em);
  edge.rotation.x = -Math.PI / 2; edge.position.y = PB.waterY + 0.06; edge.renderOrder = 4; edge.userData.own = true;
  g.add(shadow, edge);
  let cv: HTMLCanvasElement | null = null, tex: THREE.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    cv = document.createElement('canvas'); cv.width = cv.height = 64;
    tex = new THREE.CanvasTexture(cv);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.scale.set(2.4, 2.4, 1); sp.position.y = PB.waterY + 2.6;
    g.add(sp);
  }
  g.position.set(x, 0, z);
  return { g, cv, tex, n: -1 };
}

function clearAll() {
  for (const r of rings.values()) releaseRing(r);
  rings.clear();
  for (const [id, f] of falls) releaseFish(fallSp.get(id) ?? '', f);
  falls.clear(); fallSp.clear();
}

export function openSkyDropView(ctx: Ctx) {
  closeSkyDropView();
  C = ctx; cur = null; allowed = false; sent.clear(); splashed.clear();
}
export function closeSkyDropView() {
  clearAll();
  dropPools();
  C = null; cur = null; allowed = false; sent.clear();
}

/** 進場／重連：只更新畫面，不放公告 */
export function onSkyDropState(d: SkyDropState | null, ok: boolean) {
  allowed = ok;
  if (!d || cur?.id !== d.id) { clearAll(); sent.clear(); splashed.clear(); }
  cur = d;
}
export function onSkyDropEvt(e: SkyDropEvt) {
  if (!C) return;
  const before = cur?.id;
  cur = applySkyEvt(cur, e.type, e.drop, e.fishId, e.by);
  if (cur?.id !== before) { clearAll(); sent.clear(); splashed.clear(); }
  if (e.type === 'warn' && e.drop) toastTop(skyWarnMsg(e.drop), 5);
  else if (e.type === 'start' && e.drop) toastTop(skyStartMsg(e.drop, !!C.myBoat()), 4);
  else if (e.type === 'end') { clearAll(); toastTop(skyEndMsg(e.reason), 3); }
  else if (e.type === 'caught') {
    // 被接走：圈和空中的魚立刻收掉
    const r = rings.get(e.fishId); if (r) { releaseRing(r); rings.delete(e.fishId); }
    const f = falls.get(e.fishId); if (f) { releaseFish(fallSp.get(e.fishId) ?? '', f); falls.delete(e.fishId); fallSp.delete(e.fishId); }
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
/** 省電模式：已經濺過水花的那幾條（不畫空中的魚，落地時補一下水花） */
const splashed = new Set<number>();
/** 每幀：圈／倒數／掉落／接魚；時間到就全部收掉（結束事件晚到也一樣） */
export function tickSkyDropView(_dt: number, now = Date.now()) {
  if (!C) return;
  const d = cur;
  if (!d || skyPhaseAt(d, now) === 'over') { if (rings.size || falls.size) clearAll(); if (d) cur = null; return; }
  skyExpire(d, now);
  const b = C.myBoat();
  for (const f of d.fish) {
    // 陰影圈＋倒數
    const on = skyRingOn(f, now);
    let r = rings.get(f.id);
    if (on && !r) { r = buildRing(f.x, f.z, d.ringR); C.scene.add(r.g); rings.set(f.id, r); }
    if (r) {
      if (!on) { releaseRing(r); rings.delete(f.id); }
      else paintCount(r, Math.max(1, skyCountdown(f, now)));
    }
    // 空中掉下來的魚
    const u = f.state === 'wait' && !C.lo?.() ? skyFallU(f, now) : -1;
    let m = falls.get(f.id);
    if (u >= 0 && !m) {
      const pooled = fishPool.get(f.sp)?.pop();
      if (pooled) m = pooled;
      else {
        const mesh = makeFishMesh(f.sp);
        if (mesh) {
          const holder = new THREE.Group(); holder.name = 'skyDropFish';
          mesh.scale.setScalar(2.2); mesh.rotation.z = Math.PI / 2;
          holder.add(mesh); m = holder;
        }
      }
      if (m) { m.position.set(f.x, skyFallY(0), f.z); C.scene.add(m); falls.set(f.id, m); fallSp.set(f.id, f.sp); }
    }
    if (m) {
      if (u < 0) {
        releaseFish(f.sp, m); falls.delete(f.id); fallSp.delete(f.id);
        if (f.state !== 'caught') C.splash?.(f.x, f.z, 1.2);
      } else m.position.y = skyFallY(u);
    } else if (C.lo?.() && u < 0 && f.state === 'wait' && now > f.landAt && now <= f.landAt + 250 && !splashed.has(f.id)) {
      splashed.add(f.id); C.splash?.(f.x, f.z, 1.2);
    }
  }
  // 接魚：船身碰到圈就送一次
  if (b) for (const pick of skyClaimPicks(d, now, b, sent)) { sent.add(pick.id); void claim(pick.id, b); }
  // 岸上的人：圈出現時提示開船（30 秒最多一次）
  if (!b && rings.size && now - shoreHintAt > 30_000) { shoreHintAt = now; toast(SKY_SHORE_HINT, '#ffd27a', 2); }
}

/** 頂端細條那一段（給 surgeView）；沒有＝null */
export function skyHudNow(now = Date.now()) { return skyHudSeg(cur, now); }
/** 雷達要標的落點（給 plazaRacks）：下一批一定標，15 秒內的全部標，最多 8 個；被接走／落海的立刻不見 */
export function skyRadarNow(now = Date.now()): SkyRadarDrop[] {
  if (cur) skyExpire(cur, now);
  return skyRadarDrops(cur, now);
}
export const skyDropAllowed = () => allowed;
export const skyDropNow = () => cur;
/** 除錯／測試：目前畫面上的圈、空中的魚、池子裡的數量 */
export const skyDropDbg = () => ({ rings: rings.size, falls: falls.size, ringPool: ringPool.length, fishPool: [...fishPool.values()].reduce((n, a) => n + a.length, 0) });
export const SKY_DROP_RING_MS = SKY_DROP.ringShowMs;
