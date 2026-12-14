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
  SKY_DROP, SKY_SHORE_HINT, applySkyEvt, skyClaimErrText, skyClaimPick, skyCountdown, skyEndMsg, skyExpire, skyFallU, skyFallY,
  skyHudSeg, skyPhaseAt, skyRadarDrops, skyRingOn, skyStartMsg, skyWarnMsg, type SkyDropState, type SkyRadarDrop,
} from './skyDrop';

export type SkyBoat = { id: number; x: number; z: number; h: number };
type Ctx = {
  scene: THREE.Scene;
  net: () => BoatNet | null;
  /** 自己坐的船（沒坐船＝null） */
  myBoat: () => SkyBoat | null;
  splash?: (x: number, z: number, k: number) => void;
};
type Ring = { g: THREE.Group; cv: HTMLCanvasElement | null; tex: THREE.CanvasTexture | null; n: number };

let C: Ctx | null = null;
let cur: SkyDropState | null = null;
let allowed = false;
const rings = new Map<number, Ring>();
const falls = new Map<number, THREE.Object3D>();
/** 已經送過接魚的那幾條（一條只送一次） */
const sent = new Set<number>();

function disposeObj(o: THREE.Object3D) {
  o.removeFromParent();
  o.traverse(x => {
    const m = x as THREE.Mesh;
    // 魚的幾何／材質是共用快取，不能丟；只丟圈自己建的
    if (m.userData?.own) {
      m.geometry?.dispose();
      const mat = m.material as THREE.Material & { map?: THREE.Texture | null };
      mat?.map?.dispose(); mat?.dispose();
    }
  });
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
  const g = new THREE.Group(); g.name = 'skyDropRing';
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(ringR, 40), new THREE.MeshBasicMaterial({ color: 0x0b1620, transparent: true, opacity: 0.32, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = PB.waterY + 0.05; shadow.renderOrder = 3; shadow.userData.own = true;
  const edge = new THREE.Mesh(new THREE.RingGeometry(Math.max(0.1, ringR - 0.2), ringR, 48), new THREE.MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
  edge.rotation.x = -Math.PI / 2; edge.position.y = PB.waterY + 0.06; edge.renderOrder = 4; edge.userData.own = true;
  g.add(shadow, edge);
  let cv: HTMLCanvasElement | null = null, tex: THREE.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    cv = document.createElement('canvas'); cv.width = cv.height = 64;
    tex = new THREE.CanvasTexture(cv);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.scale.set(2.4, 2.4, 1); sp.position.y = PB.waterY + 2.6; sp.userData.own = true;
    g.add(sp);
  }
  g.position.set(x, 0, z);
  return { g, cv, tex, n: -1 };
}

function clearAll() {
  for (const r of rings.values()) disposeObj(r.g);
  rings.clear();
  for (const f of falls.values()) disposeObj(f);
  falls.clear();
}

export function openSkyDropView(ctx: Ctx) {
  closeSkyDropView();
  C = ctx; cur = null; allowed = false; sent.clear();
}
export function closeSkyDropView() {
  clearAll();
  C = null; cur = null; allowed = false; sent.clear();
}

/** 進場／重連：只更新畫面，不放公告 */
export function onSkyDropState(d: SkyDropState | null, ok: boolean) {
  allowed = ok;
  if (!d || cur?.id !== d.id) { clearAll(); sent.clear(); }
  cur = d;
}
export function onSkyDropEvt(e: SkyDropEvt) {
  if (!C) return;
  const before = cur?.id;
  cur = applySkyEvt(cur, e.type, e.drop, e.fishId, e.by);
  if (cur?.id !== before) { clearAll(); sent.clear(); }
  if (e.type === 'warn' && e.drop) toastTop(skyWarnMsg(e.drop), 5);
  else if (e.type === 'start' && e.drop) toastTop(skyStartMsg(e.drop, !!C.myBoat()), 4);
  else if (e.type === 'end') { clearAll(); toastTop(skyEndMsg(e.reason), 3); }
  else if (e.type === 'caught') {
    // 被接走：圈和空中的魚立刻收掉
    const r = rings.get(e.fishId); if (r) { disposeObj(r.g); rings.delete(e.fishId); }
    const f = falls.get(e.fishId); if (f) { disposeObj(f); falls.delete(e.fishId); }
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
      if (!on) { disposeObj(r.g); rings.delete(f.id); }
      else paintCount(r, Math.max(1, skyCountdown(f, now)));
    }
    // 空中掉下來的魚
    const u = f.state === 'wait' ? skyFallU(f, now) : -1;
    let m = falls.get(f.id);
    if (u >= 0 && !m) {
      const mesh = makeFishMesh(f.sp);
      if (mesh) {
        const holder = new THREE.Group(); holder.name = 'skyDropFish';
        mesh.scale.setScalar(2.2); mesh.rotation.z = Math.PI / 2;
        holder.add(mesh); holder.position.set(f.x, skyFallY(0), f.z);
        C.scene.add(holder); falls.set(f.id, holder); m = holder;
      }
    }
    if (m) {
      if (u < 0) {
        disposeObj(m); falls.delete(f.id);
        if (f.state !== 'caught') C.splash?.(f.x, f.z, 1.2);
      } else m.position.y = skyFallY(u);
    }
  }
  // 接魚：船身碰到圈就送一次
  const pick = skyClaimPick(d, now, b, sent);
  if (pick && b) { sent.add(pick.id); void claim(pick.id, b); }
  // 岸上的人：圈出現時提示開船（30 秒最多一次）
  if (!b && rings.size && now - shoreHintAt > 30_000) { shoreHintAt = now; toast(SKY_SHORE_HINT, '#ffd27a', 2); }
}

/** 頂端細條那一段（給 surgeView）；沒有＝null */
export function skyHudNow(now = Date.now()) { return skyHudSeg(cur, now); }
/** 雷達要標的落點（給 plazaRacks）：下一條一定標，15 秒內的全部標；被接走／落海的立刻不見 */
export function skyRadarNow(now = Date.now()): SkyRadarDrop[] {
  if (cur) skyExpire(cur, now);
  return skyRadarDrops(cur, now);
}
export const skyDropAllowed = () => allowed;
export const skyDropNow = () => cur;
export const SKY_DROP_RING_MS = SKY_DROP.ringShowMs;
