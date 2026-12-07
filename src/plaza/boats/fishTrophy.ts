/**
 * 廣場漁獲展示架：
 * - 碼頭入口南側（固定一座「全服最強看板」）：比玩家展示板大約兩倍高、兩倍寬，掛全服大物榜前三名；
 *   資料來自既有 GET /s/fish/lb 的 big.rows[0..2]，進廣場抓一次。位置不變，只放大外觀。
 * - 步道東側沙地（t2265u）：玩家自己決定要不要擺，每人一座，掛自己目前的最大漁獲；狀態由伺服器廣播（trophyBoards.ts），
 *   這裡只負責把每一座板畫出來、隨擺／撤增減。玩家的板尺寸與外觀不變。
 * 舊伺服器或失敗當成沒有紀錄，看板仍立著，寫「虛位以待」，不報錯。魚靜止掛著，不新增持續動畫、不加大量即時光源。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { parseFishLb, fmtKg, type FishLb, type FishLbRow } from '../../meta/fishBoard';
import { socialGet, socialId, socialTest } from '../../meta/social';
import { PB } from './boatLogic';
import { trophyList, onTrophyChange, trophyLines, trophyBoardObstacles, trophyMyKey, type TrophyBoard } from '../trophyBoards';
import { goldIsMine } from './fishGold';
import { fishLenM } from './fishHoist';
import { makeFishMesh, FISH_FALLBACK_MODEL } from './fishModel';

/** 碼頭全服最強看板的尺寸（約一般玩家展示板兩倍高、兩倍寬；深度略小於兩倍，免得右前角碰到岸線） */
export const DOCK_CHAMP = { w: 2.36, d: 1.00, h: 3.72, r: 1.50 } as const;

/** 碼頭那座：岸上、棧橋入口南側，位置不變；放大後仍不擋棧橋走路、不擋兩側船位與路燈 */
export const FISH_TROPHY_DOCK = {
  x: -22.35,
  z: 3.85,
  /** 牌子朝向棧橋入口，從廣場走向碼頭會看到正面 */
  yaw: Math.atan2(-24 - (-22.35), 0 - 3.85),
  r: DOCK_CHAMP.r,
} as const;

/** gold＝掛的是我自己釣到的那條金色魚（排行榜不記金色，只有自己的板能對得上本機的金色紀錄；別人的板顯示一般色） */
export type TrophyCatch = { nick: string; sp: string; name: string; kg: number; gold?: boolean; at?: number };
export type DockTrophyShow = {
  first: TrophyCatch | null;
  second: TrophyCatch | null;
  third: TrophyCatch | null;
  mine: { name: string; kg: number } | null;
};

const catchOf = (r: FishLbRow | null | undefined): TrophyCatch | null => {
  if (!r) return null;
  const name = (r.name || '').trim(), sp = (r.sp || '').trim();
  const kg = Number(r.kg);
  if (!(Number.isFinite(kg) && kg > 0) && !name && !sp) return null;
  const kk = Number.isFinite(kg) && kg > 0 ? kg : 0;
  const at = r.at && Number.isFinite(r.at) && r.at > 0 ? r.at : undefined;
  return { nick: (r.nick || '').trim() || '剝蚵人', sp, name: name || '魚', kg: kk, ...(r.me && sp && goldIsMine(sp, kk) ? { gold: true } : {}), ...(at ? { at } : {}) };
};

const samePerson = (first: FishLbRow, mine: FishLbRow | null) => {
  if (first.me) return true;
  if (!mine) return false;
  if (mine.rank === 1) return true;
  if (first.k && mine.k && first.k === mine.k) return true;
  return false;
};

/** 自己是否已在全服前三（第一名、或名次、或同一把鍵） */
function inTop3(rows: FishLbRow[], mine: FishLbRow | null) {
  if (!mine) return false;
  return rows.slice(0, 3).some(r => r && samePerson(r, mine));
}

/** 碼頭看板：全服前三名；自己的最大不在前三才附「你的最大」 */
export function dockTrophyFromLb(lb: FishLb | null): DockTrophyShow {
  const rows = lb?.big.rows ?? [];
  const first = catchOf(rows[0]), second = catchOf(rows[1]), third = catchOf(rows[2]);
  const mineRow = lb?.big.mine ?? null;
  const mineCatch = catchOf(mineRow);
  if (!first || !mineCatch || inTop3(rows, mineRow)) return { first, second, third, mine: null };
  return { first, second, third, mine: { name: mineCatch.name, kg: mineCatch.kg } };
}

/** 釣到日期（台北時間）；沒有有效時間就省略，不猜 */
export function formatTrophyDate(at: number | undefined | null): string | null {
  const n = Number(at);
  if (!Number.isFinite(n) || n <= 0) return null;
  const ms = n < 1e12 ? n * 1000 : n;
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime()) || d.getTime() < 8.64e7) return null;
  const parts = new Intl.DateTimeFormat('zh-Hant-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(d);
  const y = parts.find(p => p.type === 'year')?.value;
  const m = parts.find(p => p.type === 'month')?.value;
  const day = parts.find(p => p.type === 'day')?.value;
  if (!y || !m || !day) return null;
  return `${y}年${m}月${day}日`;
}

/** 主牌：第一名暱稱、魚名、公斤、日期（有才寫）；沒有紀錄寫「虛位以待」 */
export function dockPlaqueLines(show: DockTrophyShow): string[] {
  if (!show.first) return ['虛位以待'];
  const lines = [show.first.nick, `${show.first.name}  ${fmtKg(show.first.kg)} kg`];
  const date = formatTrophyDate(show.first.at);
  if (date) lines.push(date);
  if (show.mine) lines.push(`你的最大：${show.mine.name}  ${fmtKg(show.mine.kg)} kg`);
  return lines;
}

/** 底座兩側較小的牌子：名次、暱稱、魚名、公斤；空位寫「虛位以待」 */
export function dockSidePlaqueLines(rank: 2 | 3, c: TrophyCatch | null): string[] {
  if (!c) return [`第${rank}名`, '虛位以待'];
  return [`第${rank}名`, c.nick, `${c.name}  ${fmtKg(c.kg)} kg`];
}

/** 架子上的魚長（公尺）：巨物縮到背板內，小魚也看得出。玩家展示板用，不要改。 */
export function trophyFishLen(kg: number) {
  return Math.min(1, Math.max(0.38, fishLenM(kg) * 0.5));
}

const SLOT = { w: 1.0, h: 0.42, d: 0.22 };

export function trophyFitScale(len: number, size: { x: number; y: number; z: number }, slot = SLOT) {
  const s0 = Math.max(0.05, len);
  const sx = size.x * s0, sy = size.y * s0, sz = size.z * s0;
  const k = Math.min(1, slot.w / Math.max(1e-4, sx), slot.h / Math.max(1e-4, sy), slot.d / Math.max(1e-4, sz));
  return s0 * k;
}

/** 魚在看板上的展示姿態（略為側對並俯看，魟類翼展才看得見）。不要改數字，縮放依旋轉後包圍盒計算。 */
export const DOCK_FISH_ROT = { x: -0.55, y: 0.4, z: 0 } as const;
/** 魚錨點（看板本地座標）；實際放置會再依包圍盒中心對齊內框。 */
export const DOCK_FISH_ANCHOR = { x: 0, y: 2.32, z: 0.12 } as const;
/**
 * 看板內框（看板本地座標，公尺）：左右立柱內側金邊之間、主牌上緣金邊之上、橫額／橫梁下緣金邊之下。
 * 與 makeChampStand 的立柱、金邊、主牌、橫梁數字對齊。
 */
export const DOCK_FISH_FRAME = { x0: -0.875, x1: 0.875, y0: 1.555, y1: 3.24 } as const;
/** 四周邊距佔內框的比例（8–10% 取上限，旋轉後在透視下也不碰到金邊） */
export const DOCK_FISH_MARGIN = 0.10;

export type DockFishFit = { scale: number; x: number; y: number; z: number };

const _v = new THREE.Vector3();
const _eul = new THREE.Euler(DOCK_FISH_ROT.x, DOCK_FISH_ROT.y, DOCK_FISH_ROT.z, 'XYZ');
const _quat = new THREE.Quaternion();
const _mat = new THREE.Matrix4();
const _scl = new THREE.Vector3();
const _pos = new THREE.Vector3();

/** 旋轉＋縮放＋位移後，幾何頂點在看板本地座標的軸對齊包圍盒（含尾鰭、翼展，不是旋轉前的盒子） */
export function dockFishPlacedBox(geo: THREE.BufferGeometry, fit: DockFishFit): THREE.Box3 {
  _quat.setFromEuler(_eul);
  _scl.set(fit.scale, fit.scale, fit.scale);
  _pos.set(fit.x, fit.y, fit.z);
  _mat.compose(_pos, _quat, _scl);
  const attr = geo.getAttribute('position');
  const box = new THREE.Box3();
  for (let i = 0; i < attr.count; i++) {
    _v.fromBufferAttribute(attr, i).applyMatrix4(_mat);
    box.expandByPoint(_v);
  }
  return box;
}

/**
 * 依魚模型旋轉後的實際包圍盒，算出讓魚完整落在內框、四周留邊距的等比縮放與位置（看板本地座標）。
 * 會對齊內框中心，所以原點不在幾何中心的魚（長尾、觸腕）也不會單邊超出。
 */
export function dockFishFit(geo: THREE.BufferGeometry): DockFishFit {
  const unit = dockFishPlacedBox(geo, { scale: 1, x: 0, y: 0, z: 0 });
  const size = unit.getSize(_v);
  const sx = Math.max(1e-4, size.x), sy = Math.max(1e-4, size.y);
  const c0x = (unit.min.x + unit.max.x) / 2;
  const c0y = (unit.min.y + unit.max.y) / 2;
  const c0z = (unit.min.z + unit.max.z) / 2;
  const fw = DOCK_FISH_FRAME.x1 - DOCK_FISH_FRAME.x0;
  const fh = DOCK_FISH_FRAME.y1 - DOCK_FISH_FRAME.y0;
  const usable = 1 - 2 * DOCK_FISH_MARGIN;
  const scale = Math.min((fw * usable) / sx, (fh * usable) / sy);
  const cx = (DOCK_FISH_FRAME.x0 + DOCK_FISH_FRAME.x1) / 2;
  const cy = (DOCK_FISH_FRAME.y0 + DOCK_FISH_FRAME.y1) / 2;
  const cz = DOCK_FISH_ANCHOR.z;
  return { scale, x: cx - scale * c0x, y: cy - scale * c0y, z: cz - scale * c0z };
}

export function fishTrophyObstacles(): [number, number, number][] {
  return [[FISH_TROPHY_DOCK.x, FISH_TROPHY_DOCK.z, FISH_TROPHY_DOCK.r], ...trophyBoardObstacles()];
}

/**
 * 看板底座四角的世界座標（用來確認放大後仍在岸上、沒踩進棧橋）。
 * 本地 +Z 是正面（rotation.y = yaw 之後朝棧橋入口）。
 */
export function dockChampCorners() {
  const { x, z, yaw } = FISH_TROPHY_DOCK;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const hw = DOCK_CHAMP.w / 2, hd = DOCK_CHAMP.d / 2;
  const pt = (lx: number, lz: number) => ({ x: x + rx * lx + fx * lz, z: z + rz * lx + fz * lz });
  return { fl: pt(-hw, hd), fr: pt(hw, hd), bl: pt(-hw, -hd), br: pt(hw, -hd) };
}

/** 給測試用：碼頭架在岸上、不擋棧橋 */
export function fishTrophyPlacement() {
  return {
    dockOnLand: FISH_TROPHY_DOCK.x > PB.shoreX,
    dockSouthOfPier: FISH_TROPHY_DOCK.z > PB.pierHalfW + 1.2,
  };
}

// ---------- 3D ----------
const WOOD = 0x8a6a48, WOOD_D = 0x6e5236, POST = 0x4a3a2a, ROOF = 0x7a5636, PEG = 0x5a5e64;

const tint = (g: THREE.BufferGeometry, hex: number) => {
  const gg = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(gg.attributes)) if (k !== 'position' && k !== 'normal') gg.deleteAttribute(k);
  const c = new THREE.Color(hex), n = gg.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  gg.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return gg;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, ry = 0, rz = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return tint(g, hex);
};
const cyl = (r: number, h: number, x: number, y: number, z: number, hex: number, rx = 0) => {
  const g = new THREE.CylinderGeometry(r, r, h, 8);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return tint(g, hex);
};

function paintPlaque(lines: string[]) {
  const W = 640, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#c4a06a';
  c.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) {
    const y = (i / 40) * H;
    c.fillStyle = i % 2 ? 'rgba(90,60,30,0.07)' : 'rgba(255,230,180,0.08)';
    c.fillRect(0, y, W, H / 40 + 1);
  }
  c.strokeStyle = '#4a3018';
  c.lineWidth = 14;
  c.strokeRect(8, 8, W - 16, H - 16);
  c.strokeStyle = '#e8d2a8';
  c.lineWidth = 3;
  c.strokeRect(22, 22, W - 44, H - 44);
  c.fillStyle = '#2a1c10';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `700 ${lines.length <= 1 ? 54 : 48}px "Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif`;
  const mid = H / 2;
  if (lines.length === 1) {
    c.fillText(lines[0], W / 2, mid, W - 80);
  } else {
    c.fillText(lines[0], W / 2, mid - (lines.length === 3 ? 58 : 36), W - 80);
    c.font = `600 40px "Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif`;
    c.fillText(lines[1], W / 2, mid + (lines.length === 3 ? 4 : 40), W - 80);
    if (lines[2]) {
      c.fillStyle = '#4a3824';
      c.font = `600 30px "Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif`;
      c.fillText(lines[2], W / 2, mid + 62, W - 80);
    }
  }
  return cv;
}

type Stand = {
  root: THREE.Group;
  setCatch: (c: TrophyCatch | null, lines: string[]) => void;
  dispose: () => void;
};

function makeStand(pos: { x: number; z: number; yaw: number }, name: string): Stand {
  const root = new THREE.Group();
  root.name = name;
  root.position.set(pos.x, 0, pos.z);
  root.rotation.y = pos.yaw;

  const parts: THREE.BufferGeometry[] = [
    box(1.18, 0.09, 0.58, 0, 0.045, 0, WOOD_D),
    box(0.1, 1.52, 0.1, -0.48, 0.85, -0.04, POST),
    box(0.1, 1.52, 0.1, 0.48, 0.85, -0.04, POST),
    box(1.22, 0.08, 0.12, 0, 1.58, -0.04, WOOD_D),
    box(1.08, 0.52, 0.045, 0, 1.18, -0.12, WOOD),
    box(1.0, 0.36, 0.04, 0, 0.5, 0.16, WOOD_D),
    box(0.72, 0.04, 0.52, -0.34, 1.73, -0.02, ROOF, 0, 0.22),
    box(0.72, 0.04, 0.52, 0.34, 1.73, -0.02, ROOF, 0, -0.22),
    box(1.36, 0.03, 0.08, 0, 1.86, -0.02, WOOD_D),
    cyl(0.018, 0.1, -0.16, 1.22, -0.06, PEG, Math.PI / 2),
    cyl(0.018, 0.1, 0.16, 1.22, -0.06, PEG, Math.PI / 2),
  ];
  const wood = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshLambertMaterial({ vertexColors: true }));
  parts.forEach(p => p.dispose());
  wood.castShadow = false;
  root.add(wood);

  const plaqueMat = new THREE.MeshBasicMaterial({ transparent: false, side: THREE.DoubleSide });
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.28), plaqueMat);
  plaque.position.set(0, 0.5, 0.185);
  plaque.name = 'trophyPlaque';
  root.add(plaque);

  const fishAnchor = new THREE.Group();
  fishAnchor.position.set(0, 1.18, 0.06);
  root.add(fishAnchor);

  let fish: THREE.Mesh | null = null;
  let tex: THREE.CanvasTexture | null = null;

  const setLines = (lines: string[]) => {
    const cv = paintPlaque(lines);
    const next = new THREE.CanvasTexture(cv);
    next.colorSpace = THREE.SRGBColorSpace;
    next.needsUpdate = true;
    plaqueMat.map = next;
    plaqueMat.needsUpdate = true;
    tex?.dispose();
    tex = next;
  };
  setLines(['還沒有紀錄']);

  const dropFish = () => {
    if (!fish) return;
    fish.removeFromParent();
    fish = null;
  };

  return {
    root,
    setCatch(c, lines) {
      setLines(lines);
      dropFish();
      if (!c) return;
      const m = makeFishMesh(c.sp || FISH_FALLBACK_MODEL, !!c.gold);
      if (!m) return;
      m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox;
      const size = bb ? bb.getSize(new THREE.Vector3()) : new THREE.Vector3(1, 0.25, 0.18);
      const s = trophyFitScale(trophyFishLen(c.kg), size);
      m.scale.setScalar(s);
      m.rotation.set(0, 0, 0);
      m.position.set(0, 0, 0);
      fishAnchor.add(m);
      fish = m;
    },
    dispose() {
      dropFish();
      tex?.dispose();
      tex = null;
      plaque.geometry.dispose();
      plaqueMat.map = null;
      plaqueMat.dispose();
      wood.geometry.dispose();
      (wood.material as THREE.Material).dispose();
      root.removeFromParent();
    },
  };
}


const STONE = 0x3a3c44, STONE_D = 0x24262c, STONE_L = 0x4a4d56;
const GOLD = 0xd4b44a, GOLD_D = 0x8a6e22, GOLD_L = 0xf0d878;
const FONT = '"Noto Sans CJK TC","Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif';

function paintChampBanner() {
  const W = 1024, H = 192;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#1a1814'; c.fillRect(0, 0, W, H);
  c.strokeStyle = '#f0d878'; c.lineWidth = 14; c.strokeRect(10, 10, W - 20, H - 20);
  c.strokeStyle = '#8a6e22'; c.lineWidth = 4; c.strokeRect(22, 22, W - 44, H - 44);
  c.fillStyle = '#f3e0a0';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `800 118px ${FONT}`;
  c.fillText('全服最大', W / 2, H / 2 + 4, W - 80);
  return cv;
}

function paintChampMain(lines: string[]) {
  const W = 1024, H = 448;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#1c1a16'; c.fillRect(0, 0, W, H);
  for (let i = 0; i < 28; i++) {
    c.fillStyle = i % 2 ? 'rgba(80,70,40,0.08)' : 'rgba(240,210,130,0.05)';
    c.fillRect(0, (i / 28) * H, W, H / 28 + 1);
  }
  c.strokeStyle = '#f0d878'; c.lineWidth = 16; c.strokeRect(10, 10, W - 20, H - 20);
  c.strokeStyle = '#8a6e22'; c.lineWidth = 4; c.strokeRect(26, 26, W - 52, H - 52);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const mid = H / 2;
  if (lines.length <= 1) {
    c.fillStyle = '#f3e0a0';
    c.font = `800 96px ${FONT}`;
    c.fillText(lines[0] || '虛位以待', W / 2, mid, W - 80);
    return cv;
  }
  const n = lines.length;
  const gap = n >= 4 ? 78 : n === 3 ? 92 : 100;
  const y0 = mid - gap * (n - 1) / 2;
  lines.forEach((s, i) => {
    if (i === 0) { c.fillStyle = '#f3e0a0'; c.font = `800 72px ${FONT}`; }
    else if (s.startsWith('你的最大')) { c.fillStyle = '#d8c89a'; c.font = `600 40px ${FONT}`; }
    else if (/^\d+年/.test(s)) { c.fillStyle = '#c8b88a'; c.font = `600 40px ${FONT}`; }
    else { c.fillStyle = '#efe4c4'; c.font = `700 56px ${FONT}`; }
    c.fillText(s, W / 2, y0 + i * gap, W - 90);
  });
  return cv;
}

function paintChampSide(lines: string[], kind: 'silver' | 'bronze') {
  const W = 640, H = 400;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#1a1916'; c.fillRect(0, 0, W, H);
  const edge = kind === 'silver' ? '#c5cdd4' : '#c4844a';
  const inner = kind === 'silver' ? '#7a848c' : '#7a4a28';
  c.strokeStyle = edge; c.lineWidth = 14; c.strokeRect(8, 8, W - 16, H - 16);
  c.strokeStyle = inner; c.lineWidth = 4; c.strokeRect(22, 22, W - 44, H - 44);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const mid = H / 2;
  if (lines.length <= 2) {
    c.fillStyle = edge;
    c.font = `800 52px ${FONT}`;
    c.fillText(lines[0] || '', W / 2, mid - 48, W - 70);
    c.fillStyle = '#efe4c4';
    c.font = `700 56px ${FONT}`;
    c.fillText(lines[1] || '虛位以待', W / 2, mid + 44, W - 70);
    return cv;
  }
  c.fillStyle = edge;
  c.font = `800 44px ${FONT}`;
  c.fillText(lines[0], W / 2, mid - 86, W - 70);
  c.fillStyle = '#f3e0a0';
  c.font = `800 52px ${FONT}`;
  c.fillText(lines[1], W / 2, mid - 8, W - 70);
  c.fillStyle = '#efe4c4';
  c.font = `700 42px ${FONT}`;
  c.fillText(lines[2], W / 2, mid + 72, W - 70);
  return cv;
}

const texOf = (cv: HTMLCanvasElement) => {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
};

type ChampStand = {
  root: THREE.Group;
  setShow: (s: DockTrophyShow) => void;
  dispose: () => void;
};

/** 碼頭全服最強看板：深色石材、金色鑲邊、底座兩側固定向上照明（自發光／光暈貼片，不是即時光源） */
function makeChampStand(pos: { x: number; z: number; yaw: number }, name: string): ChampStand {
  const root = new THREE.Group();
  root.name = name;
  root.position.set(pos.x, 0, pos.z);
  root.rotation.y = pos.yaw;

  const W = DOCK_CHAMP.w, D = DOCK_CHAMP.d, H = DOCK_CHAMP.h;
  const baseH = 0.32, pillW = 0.22, pillZ = 0.22;
  const pillX = W / 2 - 0.18;
  const lintelY = H - 0.38;
  const pillH = lintelY - baseH;
  const parts: THREE.BufferGeometry[] = [
    // 兩層石座
    box(W + 0.16, 0.12, D + 0.16, 0, 0.06, 0, STONE_D),
    box(W, baseH - 0.12, D, 0, 0.12 + (baseH - 0.12) / 2, 0, STONE),
    // 立柱
    box(pillW, pillH, pillZ, -pillX, baseH + pillH / 2, -0.04, STONE_D),
    box(pillW, pillH, pillZ, pillX, baseH + pillH / 2, -0.04, STONE_D),
    // 橫梁
    box(W - 0.08, 0.16, 0.28, 0, lintelY + 0.02, -0.02, STONE),
    // 中央背板
    box(W - 0.52, 1.55, 0.08, 0, 2.28, -0.14, STONE_L),
    // 主牌石托
    box(1.78, 0.82, 0.08, 0, 1.12, 0.42, STONE_D),
    // 側牌石托
    box(0.78, 0.52, 0.07, -0.98, 0.62, 0.50, STONE_D),
    box(0.78, 0.52, 0.07, 0.98, 0.62, 0.50, STONE_D),
    // 燈座
    box(0.12, 0.08, 0.12, -0.92, baseH + 0.04, 0.38, STONE_D),
    box(0.12, 0.08, 0.12, 0.92, baseH + 0.04, 0.38, STONE_D),
  ];
  const stone = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshLambertMaterial({ vertexColors: true }));
  parts.forEach(p => p.dispose());
  stone.castShadow = false;
  root.add(stone);

  const trimParts: THREE.BufferGeometry[] = [
    // 座沿金邊
    box(W + 0.18, 0.03, 0.03, 0, 0.13, D / 2 + 0.08, GOLD),
    box(W + 0.18, 0.03, 0.03, 0, 0.13, -D / 2 - 0.08, GOLD),
    box(0.03, 0.03, D + 0.16, -W / 2 - 0.08, 0.13, 0, GOLD),
    box(0.03, 0.03, D + 0.16, W / 2 + 0.08, 0.13, 0, GOLD),
    // 柱緣
    box(0.03, pillH + 0.02, 0.03, -pillX - pillW / 2, baseH + pillH / 2, 0.08, GOLD_D),
    box(0.03, pillH + 0.02, 0.03, -pillX + pillW / 2, baseH + pillH / 2, 0.08, GOLD_D),
    box(0.03, pillH + 0.02, 0.03, pillX - pillW / 2, baseH + pillH / 2, 0.08, GOLD_D),
    box(0.03, pillH + 0.02, 0.03, pillX + pillW / 2, baseH + pillH / 2, 0.08, GOLD_D),
    // 橫梁金邊
    box(W - 0.04, 0.04, 0.04, 0, lintelY + 0.12, 0.13, GOLD),
    box(W - 0.04, 0.04, 0.04, 0, lintelY - 0.08, 0.13, GOLD),
    // 主牌金框
    box(1.84, 0.03, 0.03, 0, 1.12 + 0.42, 0.47, GOLD_L),
    box(1.84, 0.03, 0.03, 0, 1.12 - 0.42, 0.47, GOLD_L),
    box(0.03, 0.86, 0.03, -0.91, 1.12, 0.47, GOLD_L),
    box(0.03, 0.86, 0.03, 0.91, 1.12, 0.47, GOLD_L),
  ];
  const trim = new THREE.Mesh(mergeGeometries(trimParts)!, new THREE.MeshBasicMaterial({ vertexColors: true }));
  trimParts.forEach(p => p.dispose());
  root.add(trim);

  const mkPlaque = (w: number, h: number, x: number, y: number, z: number, pname: string) => {
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z);
    mesh.name = pname;
    root.add(mesh);
    return { mesh, mat, tex: null as THREE.CanvasTexture | null };
  };
  const banner = mkPlaque(2.05, 0.38, 0, lintelY + 0.02, 0.14, 'champBanner');
  const main = mkPlaque(1.70, 0.74, 0, 1.12, 0.475, 'champMain');
  const side2 = mkPlaque(0.72, 0.44, -0.98, 0.62, 0.545, 'champSecond');
  const side3 = mkPlaque(0.72, 0.44, 0.98, 0.62, 0.545, 'champThird');
  const setPlaque = (slot: { mat: THREE.MeshBasicMaterial; tex: THREE.CanvasTexture | null }, cv: HTMLCanvasElement) => {
    const next = texOf(cv);
    slot.mat.map = next;
    slot.mat.needsUpdate = true;
    slot.tex?.dispose();
    slot.tex = next;
  };
  setPlaque(banner, paintChampBanner());
  setPlaque(main, paintChampMain(['虛位以待']));
  setPlaque(side2, paintChampSide(['第2名', '虛位以待'], 'silver'));
  setPlaque(side3, paintChampSide(['第3名', '虛位以待'], 'bronze'));

  // 底座兩側向上照明：燈頭自發光＋垂直光暈貼片（固定不閃）
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe7b0 });
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xffd890, transparent: true, opacity: 0.52, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const washMat = new THREE.MeshBasicMaterial({
    color: 0xffe2a0, transparent: true, opacity: 0.32, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const backGlowMat = new THREE.MeshBasicMaterial({
    color: 0xffe4b0, transparent: true, opacity: 0.4, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  for (const sx of [-1, 1]) {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), lampMat);
    bulb.position.set(sx * 0.92, baseH + 0.10, 0.38);
    root.add(bulb);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 2.25), glowMat);
    glow.position.set(sx * 0.92, baseH + 1.25, 0.28);
    glow.rotation.x = -0.08;
    root.add(glow);
    const wash = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.55), washMat);
    wash.position.set(sx * 0.92, baseH + 0.02, 0.22);
    wash.rotation.x = -Math.PI / 2;
    root.add(wash);
  }
  const backGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.95, 1.55), backGlowMat);
  backGlow.position.set(0, 2.28, -0.08);
  root.add(backGlow);

  const fishAnchor = new THREE.Group();
  fishAnchor.position.set(0, 2.32, 0.12);
  root.add(fishAnchor);
  let fish: THREE.Mesh | null = null;
  const dropFish = () => { if (!fish) return; fish.removeFromParent(); fish = null; };

  return {
    root,
    setShow(s) {
      setPlaque(main, paintChampMain(dockPlaqueLines(s)));
      setPlaque(side2, paintChampSide(dockSidePlaqueLines(2, s.second), 'silver'));
      setPlaque(side3, paintChampSide(dockSidePlaqueLines(3, s.third), 'bronze'));
      dropFish();
      const c = s.first;
      if (!c) return;
      const m = makeFishMesh(c.sp || FISH_FALLBACK_MODEL, !!c.gold);
      if (!m) return;
      const fit = dockFishFit(m.geometry);
      m.scale.setScalar(fit.scale);
      m.rotation.set(DOCK_FISH_ROT.x, DOCK_FISH_ROT.y, DOCK_FISH_ROT.z);
      m.position.set(fit.x - DOCK_FISH_ANCHOR.x, fit.y - DOCK_FISH_ANCHOR.y, fit.z - DOCK_FISH_ANCHOR.z);
      fishAnchor.add(m);
      fish = m;
    },
    dispose() {
      dropFish();
      const glowMats = new Set([lampMat, glowMat, washMat, backGlowMat]);
      root.traverse(o => {
        const m = o as THREE.Mesh;
        if (m.isMesh && glowMats.has(m.material as THREE.MeshBasicMaterial)) m.geometry.dispose();
      });
      for (const s of [banner, main, side2, side3]) {
        s.tex?.dispose(); s.tex = null;
        s.mesh.geometry.dispose();
        s.mat.map = null; s.mat.dispose();
      }
      stone.geometry.dispose(); (stone.material as THREE.Material).dispose();
      trim.geometry.dispose(); (trim.material as THREE.Material).dispose();
      lampMat.dispose(); glowMat.dispose(); washMat.dispose(); backGlowMat.dispose();
      root.removeFromParent();
    },
  };
}

let dock: ChampStand | null = null;
const placed = new Map<string, { stand: Stand; sig: string }>();
let sceneRef: THREE.Object3D | null = null;
let offChange: (() => void) | null = null;
let loadGen = 0;

const catchOfBoard = (b: TrophyBoard): TrophyCatch | null =>
  b.sp || b.name || b.kg > 0 ? { nick: b.nick, sp: b.sp, name: b.name || '魚', kg: b.kg, ...(b.sp && b.k === trophyMyKey() && goldIsMine(b.sp, b.kg) ? { gold: true } : {}) } : null;
const sigOf = (b: TrophyBoard) => `${b.sp}|${b.kg}|${b.nick}|${b.x}|${b.z}|${b.yaw}|${b.sp && b.k === trophyMyKey() && goldIsMine(b.sp, b.kg) ? 'g' : ''}`;

/** 把玩家擺的展示板跟狀態對齊：新的蓋、撤掉的拆、魚或暱稱變了就換 */
function syncPlaced() {
  const scene = sceneRef;
  if (!scene) return;
  const list = trophyList();
  const keep = new Set(list.map(b => b.k));
  for (const [k, v] of placed) if (!keep.has(k)) { v.stand.dispose(); placed.delete(k); }
  for (const b of list) {
    const sig = sigOf(b);
    const cur = placed.get(b.k);
    if (cur && cur.sig === sig) continue;
    cur?.stand.dispose();
    try {
      const st = makeStand({ x: b.x, z: b.z, yaw: b.yaw }, `fishTrophy:${b.k}`);
      st.setCatch(catchOfBoard(b), trophyLines(b));
      scene.add(st.root);
      placed.set(b.k, { stand: st, sig });
    } catch { placed.delete(b.k); }
  }
}

/** 給測試用：目前畫出幾座玩家的板 */
export function placedTrophyCount() { return placed.size; }

export function closeFishTrophy() {
  loadGen++;
  offChange?.(); offChange = null;
  dock?.dispose(); dock = null;
  for (const v of placed.values()) v.stand.dispose();
  placed.clear();
  sceneRef = null;
}

export function openFishTrophy(scene: THREE.Object3D) {
  closeFishTrophy();
  try {
    dock = makeChampStand(FISH_TROPHY_DOCK, 'fishTrophyDock');
    scene.add(dock.root);
    sceneRef = scene;
    offChange = onTrophyChange(syncPlaced);
    syncPlaced();
  } catch {
    closeFishTrophy();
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
    try {
      dock?.setShow(dockTrophyFromLb(lb));
    } catch {
      dock?.setShow({ first: null, second: null, third: null, mine: null });
    }
  })();
}
