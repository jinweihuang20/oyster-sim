/**
 * 漁港過磅吊架：廣場和碼頭之間的泥地，吊著全服大物榜前三名的魚。
 * - 第一名在中間、掛得最高，二、三名在左右；每條魚下方釘一塊木牌（名次、暱稱、魚名、公斤）。
 * - 旁邊一台老式吊秤（簡單幾何）。魚用鐵鉤掛著，靜止不動，不加燈、不加光暈、不加持續動畫。
 * - 資料：進廣場時抓一次 GET /s/fish/lb 的 big.rows 前三；舊伺服器或失敗寫「虛位以待」，不報錯。
 * - 魚依旋轉後的實際包圍盒等比縮放、置中，完整落在各自的格子裡（見 hoistLayout 的 HOIST_SLOTS）。
 * - 幾何、材質、貼圖都在這裡建、離開廣場（closeWeighHoist）時全部釋放；魚模型是共用快取，不在這裡釋放。
 */
import * as THREE from 'three';
import { releaseTpCamOccludeTree } from '../../world/tpCamOcclude';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { parseFishLb, fmtKg, type FishLb, type FishLbRow } from '../../meta/fishBoard';
import { socialGet, socialId, socialTest } from '../../meta/social';
import { makeFishMesh, FISH_FALLBACK_MODEL } from './fishModel';
import { isTrophyGold, type TrophyCatch } from './fishTrophy';
import {
  HOIST, HOIST_DIM, HOIST_SLOTS, HOIST_FISH_Z, HOIST_MARGIN, HOIST_BEAM_BOTTOM,
  HOIST_BANNER_TEX, hoistBannerFaces, hoistBannerRankOrder, hoistChainHang,
  HOIST_HOOK_R, HOIST_HOOK_TUBE, type HoistSlot, type HoistBannerSide,
} from '../hoistLayout';

// ---------- 資料：全服前三名 ----------
export type HoistShow = {
  first: TrophyCatch | null;
  second: TrophyCatch | null;
  third: TrophyCatch | null;
  /** 自己的最大不在前三才有 */
  mine: { name: string; kg: number } | null;
};
export const EMPTY_HOIST_SHOW: HoistShow = { first: null, second: null, third: null, mine: null };

const catchOf = (r: FishLbRow | null | undefined): TrophyCatch | null => {
  if (!r) return null;
  const name = (r.name || '').trim(), sp = (r.sp || '').trim();
  const kg = Number(r.kg);
  if (!(Number.isFinite(kg) && kg > 0) && !name && !sp) return null;
  const kk = Number.isFinite(kg) && kg > 0 ? kg : 0;
  return { nick: (r.nick || '').trim() || '剝蚵人', sp, name: name || '魚', kg: kk, ...(isTrophyGold(sp, kk, !!r.me) ? { gold: true } : {}) };
};

const samePerson = (first: FishLbRow, mine: FishLbRow | null) => {
  if (first.me) return true;
  if (!mine) return false;
  if (mine.rank === 1) return true;
  if (first.k && mine.k && first.k === mine.k) return true;
  return false;
};
const inTop3 = (rows: FishLbRow[], mine: FishLbRow | null) => !!mine && rows.slice(0, 3).some(r => r && samePerson(r, mine));

/** 全服大物榜前三名；自己的最大不在前三才附「你的最大」 */
export function hoistShowFromLb(lb: FishLb | null): HoistShow {
  const rows = lb?.big.rows ?? [];
  const first = catchOf(rows[0]), second = catchOf(rows[1]), third = catchOf(rows[2]);
  const mineRow = lb?.big.mine ?? null;
  const mineCatch = catchOf(mineRow);
  if (!first || !mineCatch || inTop3(rows, mineRow)) return { first, second, third, mine: null };
  return { first, second, third, mine: { name: mineCatch.name, kg: mineCatch.kg } };
}

/** 木牌文字：名次、暱稱、魚名與公斤；第一名的牌子另有「你的最大」；沒有紀錄寫虛位以待 */
export function hoistPlaqueLines(rank: 1 | 2 | 3, c: TrophyCatch | null, mine: HoistShow['mine'] = null): string[] {
  if (!c) return [`第${rank}名`, '虛位以待'];
  const lines = [`第${rank}名`, c.nick, `${c.name}  ${fmtKg(c.kg)} 公斤`];
  if (rank === 1 && mine) lines.push(`你的最大：${mine.name}  ${fmtKg(mine.kg)} 公斤`);
  return lines;
}

/** 某一面橫額從觀看者左邊到右邊的三格文字；中間是第一名，「你的最大」跟著第一名那格 */
export function hoistBannerCells(show: HoistShow, side: HoistBannerSide): string[][] {
  const byRank: Record<1 | 2 | 3, string[]> = {
    1: hoistPlaqueLines(1, show.first, show.mine),
    2: hoistPlaqueLines(2, show.second, show.mine),
    3: hoistPlaqueLines(3, show.third, show.mine),
  };
  return hoistBannerRankOrder(side).map(rank => byRank[rank]);
}

// ---------- 魚的姿勢與縮放 ----------
const SIDE_YAW = 0.35;
const _qz = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2));
const _v = new THREE.Vector3();

/**
 * 魚用鐵鉤掛著、頭朝上：先繞 Z 轉 90 度（魚頭 +X 變向上），再繞垂直軸轉 yaw。
 * 一般魚略為側對（看得到側面）；扁平寬型（魟類、比目魚：Z 向展幅明顯大於厚度）轉到背面朝外，翼展才看得見。
 */
export function hoistFishQuat(geo: THREE.BufferGeometry): THREE.Quaternion {
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const flat = (bb.max.z - bb.min.z) > (bb.max.y - bb.min.y) * 1.6;
  const qy = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, flat ? Math.PI / 2 : SIDE_YAW, 0));
  return qy.multiply(_qz);
}

export type HoistFit = { scale: number; x: number; y: number; z: number };

/** 旋轉＋縮放＋位移後，所有頂點在吊架本地座標的軸對齊包圍盒（含尾鰭、翼展） */
export function hoistFishBox(geo: THREE.BufferGeometry, fit: HoistFit, quat = hoistFishQuat(geo)): THREE.Box3 {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(fit.x, fit.y, fit.z), quat, new THREE.Vector3(fit.scale, fit.scale, fit.scale));
  const attr = geo.getAttribute('position');
  const box = new THREE.Box3();
  for (let i = 0; i < attr.count; i++) {
    _v.fromBufferAttribute(attr, i).applyMatrix4(m);
    box.expandByPoint(_v);
  }
  return box;
}

/** 依旋轉後的包圍盒，算出讓魚完整落在格子內、四周留 HOIST_MARGIN 的等比縮放與位置，並對齊格子中心 */
export function hoistFit(geo: THREE.BufferGeometry, slot: HoistSlot): HoistFit {
  const unit = hoistFishBox(geo, { scale: 1, x: 0, y: 0, z: 0 });
  const size = unit.getSize(new THREE.Vector3());
  const usable = 1 - 2 * HOIST_MARGIN;
  const scale = Math.min(
    (2 * slot.hw * usable) / Math.max(1e-4, size.x),
    ((slot.y1 - slot.y0) * usable) / Math.max(1e-4, size.y),
    (2 * slot.hd * usable) / Math.max(1e-4, size.z),
  );
  const c0 = unit.getCenter(new THREE.Vector3());
  return { scale, x: slot.cx - scale * c0.x, y: (slot.y0 + slot.y1) / 2 - scale * c0.y, z: HOIST_FISH_Z - scale * c0.z };
}

// ---------- 3D ----------
const WOOD = 0x8a6a48, WOOD_D = 0x6e5236, POST = 0x5a4430, IRON = 0x3c4046, BRASS = 0xb59a4a, FACE = 0xe8e0c8, TICK = 0x2a2a2a, NEEDLE = 0x8a2a20;
const FONT = '"Noto Sans CJK TC","Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif';

const tint = (g: THREE.BufferGeometry, hex: number) => {
  const gg = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(gg.attributes)) if (k !== 'position' && k !== 'normal') gg.deleteAttribute(k);
  const c = new THREE.Color(hex), n = gg.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  gg.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return gg;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number) => {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return tint(g, hex);
};
/** 兩點之間一根方木（斜撐用） */
const strut = (p0: THREE.Vector3, p1: THREE.Vector3, t: number, hex: number) => {
  const len = p0.distanceTo(p1);
  const g = new THREE.BoxGeometry(t, t, len);
  const m = new THREE.Matrix4().lookAt(p0, p1, new THREE.Vector3(0, 1, 0));
  m.setPosition(p0.clone().add(p1).multiplyScalar(0.5));
  g.applyMatrix4(m);
  return tint(g, hex);
};
const disc = (r: number, h: number, x: number, y: number, z: number, hex: number) => {
  const g = new THREE.CylinderGeometry(r, r, h, 20);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return tint(g, hex);
};
const ring = (r: number, tube: number, x: number, y: number, z: number, hex: number, arc = Math.PI * 2, rotZ = 0) => {
  const g = new THREE.TorusGeometry(r, tube, 6, 14, arc);
  if (rotZ) g.rotateZ(rotZ);
  g.translate(x, y, z);
  return tint(g, hex);
};

/** 門樓本體＋橫額木框＋外側吊秤：全部合併成一個幾何（頂點色），一個材質。靠欄杆擺，不橫跨步道。 */
function buildFrameGeometry(): THREE.BufferGeometry {
  const D = HOIST_DIM, px = D.postX, pH = D.postH, pT = D.postT;
  const parts: THREE.BufferGeometry[] = [];
  // 兩根立柱＋柱頂小帽＋頂樑
  for (const s of [-1, 1]) {
    parts.push(box(pT, pH, pT, s * px, pH / 2, 0, POST));
    parts.push(box(pT + 0.12, 0.12, pT + 0.12, s * px, pH + 0.04, 0, WOOD_D));
  }
  parts.push(box(px * 2 + 0.7, D.beamT, 0.34, 0, D.beamY, 0, WOOD_D));
  // 立柱頂內側斜撐（只在柱子旁邊、人頭頂以上，不伸進通道地面）
  for (const s of [-1, 1]) {
    parts.push(strut(new THREE.Vector3(s * px, D.beamY - 0.2, 0.0), new THREE.Vector3(s * (px - 0.75), D.beamY - 0.2 - 0.7, 0.0), 0.12, WOOD));
  }
  // 頂樑下方大橫額的木板＋外框＋三格分隔，兩頭用吊桿掛在頂樑上
  const by = D.bannerY0 + D.bannerH / 2;
  parts.push(box(D.bannerW, D.bannerH, D.bannerT, 0, by, 0, WOOD));
  parts.push(box(D.bannerW + 0.12, 0.07, D.bannerT + 0.02, 0, D.bannerY0 + D.bannerH + 0.02, 0, WOOD_D));
  parts.push(box(D.bannerW + 0.12, 0.07, D.bannerT + 0.02, 0, D.bannerY0 - 0.02, 0, WOOD_D));
  for (const s of [-1, 1]) {
    parts.push(box(0.07, D.bannerH + 0.14, D.bannerT + 0.02, s * (D.bannerW / 2 + 0.02), by, 0, WOOD_D));
    parts.push(box(0.05, HOIST_BEAM_BOTTOM - (D.bannerY0 + D.bannerH), 0.05, s * (D.bannerW / 2 - 0.12), (HOIST_BEAM_BOTTOM + D.bannerY0 + D.bannerH) / 2, 0, POST));
  }
  for (const s of [-0.5, 0.5]) {
    parts.push(box(0.05, D.bannerH, D.bannerT + 0.02, s * (D.bannerW / 3), by, 0, WOOD_D));
  }
  // 老式吊秤：在遠離入口那一側的柱外，手臂往外伸，不伸進門洞、不擋入口
  const sx = D.scaleX, armLen = 1.05, topY = 3.2, out = Math.sign(sx) || 1;
  parts.push(box(0.16, topY, 0.16, sx, topY / 2, 0, POST));
  parts.push(box(armLen, 0.12, 0.12, sx + out * armLen / 2, topY - 0.06, 0, WOOD_D));
  parts.push(strut(new THREE.Vector3(sx, topY - 0.7, 0), new THREE.Vector3(sx + out * 0.55, topY - 0.12, 0), 0.08, WOOD));
  const ax = sx + out * (armLen - 0.08), dy = 2.35;
  parts.push(ring(0.06, 0.016, ax, topY - 0.2, 0, IRON));
  parts.push(box(0.03, 0.34, 0.03, ax, topY - 0.38, 0, IRON));
  parts.push(disc(0.34, 0.12, ax, dy, 0, BRASS));
  parts.push(disc(0.28, 0.02, ax, dy, 0.065, FACE));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const g = new THREE.BoxGeometry(0.02, i % 3 === 0 ? 0.07 : 0.045, 0.015);
    g.rotateZ(a);
    g.translate(ax + Math.sin(a) * 0.22, dy + Math.cos(a) * 0.22, 0.082);
    parts.push(tint(g, TICK));
  }
  { const g = new THREE.BoxGeometry(0.02, 0.2, 0.015); g.translate(0, 0.08, 0); g.rotateZ(-0.9); g.translate(ax, dy, 0.09); parts.push(tint(g, NEEDLE)); }
  parts.push(box(0.03, 0.18, 0.03, ax, dy - 0.43, 0, IRON));
  parts.push(ring(0.07, 0.016, ax, dy - 0.58, 0, IRON, Math.PI * 1.5, Math.PI * 0.75));
  const merged = mergeGeometries(parts)!;
  parts.forEach(p => p.dispose());
  return merged;
}

/** 一條大橫額、三格；解析度與字級都加大，幾步外也看得清 */
function paintBanner(cells: string[][]) {
  const W = HOIST_BANNER_TEX.w, H = HOIST_BANNER_TEX.h;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#c4a06a';
  c.fillRect(0, 0, W, H);
  for (let i = 0; i < 28; i++) {
    c.fillStyle = i % 2 ? 'rgba(90,60,30,0.07)' : 'rgba(255,230,180,0.08)';
    c.fillRect(0, (i / 28) * H, W, H / 28 + 1);
  }
  const cellW = W / 3;
  c.strokeStyle = '#4a3018'; c.lineWidth = 10;
  for (let i = 1; i < 3; i++) {
    c.beginPath(); c.moveTo(cellW * i, 16); c.lineTo(cellW * i, H - 16); c.stroke();
  }
  c.textAlign = 'center'; c.textBaseline = 'middle';
  cells.forEach((lines, i) => {
    const cx = cellW * (i + 0.5);
    const maxW = cellW - 80;
    const n = lines.length;
    if (n <= 2) {
      c.fillStyle = '#4a3824'; c.font = `700 92px ${FONT}`;
      c.fillText(lines[0], cx, H / 2 - 90, maxW);
      c.fillStyle = '#2a1c10'; c.font = `800 140px ${FONT}`;
      c.fillText(lines[1] ?? '虛位以待', cx, H / 2 + 70, maxW);
      return;
    }
    const ys = n >= 4 ? [70, 175, 300, 425] : [90, 230, 385];
    lines.forEach((s, li) => {
      if (li === 0) { c.fillStyle = '#4a3824'; c.font = `700 ${n >= 4 ? 72 : 84}px ${FONT}`; }
      else if (li === 1) { c.fillStyle = '#2a1c10'; c.font = `800 ${n >= 4 ? 110 : 128}px ${FONT}`; }
      else if (s.startsWith('你的最大')) { c.fillStyle = '#5a4428'; c.font = `600 58px ${FONT}`; }
      else { c.fillStyle = '#2a1c10'; c.font = `700 ${n >= 4 ? 78 : 92}px ${FONT}`; }
      c.fillText(s, cx, ys[li], maxW);
    });
  });
  return cv;
}

export type WeighHoist = {
  root: THREE.Group;
  setShow: (s: HoistShow) => void;
  dispose: () => void;
};

export function makeWeighHoist(): WeighHoist {
  const root = new THREE.Group();
  root.name = 'weighHoist';
  root.position.set(HOIST.x, HOIST.y, HOIST.z);
  root.rotation.y = HOIST.yaw;

  const frameGeo = buildFrameGeometry();
  const frameMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const frame = new THREE.Mesh(frameGeo, frameMat);
  frame.name = 'weighHoistFrame';
  frame.castShadow = false;
  root.add(frame);

  // 橫額貼圖：兩片正面朝外的面，各用一張貼圖（左右順序不同，文字都不鏡像）
  const bannerGeo = new THREE.PlaneGeometry(HOIST_DIM.bannerW - 0.16, HOIST_DIM.bannerH - 0.12);
  const bannerY = HOIST_DIM.bannerY0 + HOIST_DIM.bannerH / 2;
  const faces = hoistBannerFaces();
  const mkFace = (side: HoistBannerSide, pose: { z: number; rotY: number }) => {
    const mat = new THREE.MeshBasicMaterial({ transparent: false, side: THREE.FrontSide });
    const mesh = new THREE.Mesh(bannerGeo, mat);
    mesh.name = side === 'plaza' ? 'weighHoistBannerPlaza' : 'weighHoistBannerDock';
    mesh.position.set(0, bannerY, pose.z);
    mesh.rotation.y = pose.rotY;
    root.add(mesh);
    return { mat, mesh, tex: null as THREE.CanvasTexture | null };
  };
  const bannerPlaza = mkFace('plaza', faces.plaza);
  const bannerDock = mkFace('dock', faces.dock);
  // 鐵鍊（一根圓柱，高度用縮放）與鐵鉤（共用幾何、共用材質）
  const chainGeo = new THREE.CylinderGeometry(0.02, 0.02, 1, 5);
  chainGeo.translate(0, -0.5, 0);
  const hookGeo = new THREE.TorusGeometry(HOIST_HOOK_R, HOIST_HOOK_TUBE, 6, 14, Math.PI * 1.4);
  hookGeo.rotateZ(Math.PI * 0.8);
  const ironMat = new THREE.MeshLambertMaterial({ color: IRON });

  type SlotView = { slot: HoistSlot; chain: THREE.Mesh; hook: THREE.Mesh; fish: THREE.Mesh | null; fishOrigMat?: THREE.Material | THREE.Material[] };
  const views: SlotView[] = HOIST_SLOTS.map(slot => {
    const chain = new THREE.Mesh(chainGeo, ironMat);
    const hook = new THREE.Mesh(hookGeo, ironMat);
    chain.name = `weighHoistChain${slot.rank}`;
    hook.name = `weighHoistHook${slot.rank}`;
    chain.position.set(slot.cx, HOIST_BEAM_BOTTOM, HOIST_FISH_Z);
    root.add(chain, hook);
    return { slot, chain, hook, fish: null };
  });

  const setBannerFace = (face: { mat: THREE.MeshBasicMaterial; mesh: THREE.Mesh; tex: THREE.CanvasTexture | null }, cells: string[][]) => {
    const next = new THREE.CanvasTexture(paintBanner(cells));
    next.colorSpace = THREE.SRGBColorSpace;
    next.minFilter = THREE.LinearFilter; next.magFilter = THREE.LinearFilter; next.generateMipmaps = false;
    next.needsUpdate = true;
    const mat = face.mesh.material as THREE.MeshBasicMaterial;
    mat.map = next;
    mat.needsUpdate = true;
    face.tex?.dispose();
    face.tex = next;
  };
  const dropFish = (v: SlotView) => {
    if (!v.fish) return;
    const cur = v.fish.material;
    v.fish.removeFromParent();
    // 透視淡化會 clone 材質；只丟掉複本，共用的 fishMaterial／照片材質留給水族箱、展示板
    if (v.fishOrigMat && cur !== v.fishOrigMat) {
      for (const x of Array.isArray(cur) ? cur : [cur]) x.dispose();
    }
    v.fish = null; v.fishOrigMat = undefined;
  };
  /** 鐵鍊從頂樑下緣垂到 topY，鐵鉤掛在鍊尾 */
  const hang = (v: SlotView, topY: number) => {
    const h = hoistChainHang(topY);
    v.chain.scale.set(1, h.len, 1);
    v.hook.position.set(v.slot.cx, h.hookY, HOIST_FISH_Z);
  };

  const placeFish = (v: SlotView, c: TrophyCatch | null) => {
    dropFish(v);
    if (!c) { hang(v, v.slot.y1); return; }
    const m = makeFishMesh(c.sp || FISH_FALLBACK_MODEL, !!c.gold);
    if (!m) { hang(v, v.slot.y1); return; }
    const quat = hoistFishQuat(m.geometry);
    const fit = hoistFit(m.geometry, v.slot);
    m.scale.setScalar(fit.scale);
    m.quaternion.copy(quat);
    m.position.set(fit.x, fit.y, fit.z);
    m.name = `weighHoistFish${v.slot.rank}`;
    v.fishOrigMat = m.material;
    root.add(m);
    v.fish = m;
    const top = hoistFishBox(m.geometry, fit, quat).max.y;
    hang(v, top);
  };

  const dead: { done: boolean } = { done: false };
  const api: WeighHoist = {
    root,
    setShow(s) {
      if (dead.done) return;
      const picks = [s.first, s.second, s.third] as const;
      setBannerFace(bannerPlaza, hoistBannerCells(s, 'plaza'));
      setBannerFace(bannerDock, hoistBannerCells(s, 'dock'));
      views.forEach((v, i) => placeFish(v, picks[i]));
    },
    dispose() {
      if (dead.done) return;
      dead.done = true;
      releaseTpCamOccludeTree(root);
      for (const v of views) dropFish(v);
      const dropMat = (m: THREE.Material | THREE.Material[]) => {
        for (const x of Array.isArray(m) ? m : [m]) {
          if ('map' in x) (x as THREE.MeshBasicMaterial).map = null;
          x.dispose();
        }
      };
      for (const f of [bannerPlaza, bannerDock]) {
        const cur = f.mesh.material;
        dropMat(cur);
        if (f.mat !== cur) dropMat(f.mat);
        f.tex?.dispose(); f.tex = null;
      }
      dropMat(frame.material);
      if (frameMat !== frame.material) frameMat.dispose();
      const ironSeen = new Set<THREE.Material>();
      for (const v of views) {
        for (const mesh of [v.chain, v.hook]) {
          const m = mesh.material as THREE.Material;
          if (!ironSeen.has(m)) { ironSeen.add(m); m.dispose(); }
        }
      }
      if (!ironSeen.has(ironMat)) ironMat.dispose();
      bannerGeo.dispose(); chainGeo.dispose(); hookGeo.dispose();
      frameGeo.dispose();
      root.removeFromParent();
    },
  };
  // 先掛上空位（資料回來前、舊伺服器都一樣）
  api.setShow(EMPTY_HOIST_SHOW);
  return api;
}

let hoist: WeighHoist | null = null;
let loadGen = 0;

export function closeWeighHoist() {
  loadGen++;
  hoist?.dispose(); hoist = null;
}

/**
 * 吊架要掛在 plazaWorld 底下，第三人稱鏡頭透視（tickTpCamOcclude）才掃得到。
 * 那個機制在廣場開著時只掃 plazaWorld 與 plazaSea，掛在 scene 根下會被略過。
 */
export function hoistAttachRoot(scene: THREE.Object3D): THREE.Object3D {
  if (scene.name === 'plazaWorld') return scene;
  return scene.getObjectByName('plazaWorld') ?? scene;
}

/** 進廣場時呼叫：蓋起吊架，抓一次全服大物榜前三名；離開廣場呼叫 closeWeighHoist 釋放 */
export function openWeighHoist(scene: THREE.Object3D) {
  closeWeighHoist();
  try {
    hoist = makeWeighHoist();
    hoistAttachRoot(scene).add(hoist.root);
  } catch {
    closeWeighHoist();
    return;
  }
  const gen = loadGen;
  void (async () => {
    let lb: FishLb | null = null;
    try {
      const id = socialId();
      const q = `/fish/lb?n=5${id ? `&pid=${encodeURIComponent(id)}` : ''}${socialTest() ? '&test=1' : ''}`;
      lb = parseFishLb(await socialGet(q));
    } catch { lb = null; }
    if (gen !== loadGen) return;
    try { hoist?.setShow(hoistShowFromLb(lb)); } catch { hoist?.setShow(EMPTY_HOIST_SHOW); }
  })();
}
