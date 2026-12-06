/**
 * 廣場漁獲展示架：
 * - 碼頭入口南側（固定一座）：掛全服大物榜第一名，所有人看到同一尾；資料來自既有 GET /s/fish/lb，進廣場抓一次。
 * - 步道東側沙地（t2265u）：玩家自己決定要不要擺，每人一座，掛自己目前的最大漁獲；狀態由伺服器廣播（trophyBoards.ts），
 *   這裡只負責把每一座板畫出來、隨擺／撤增減。
 * 舊伺服器或失敗當成沒有紀錄，不報錯。魚靜止掛著，不新增持續動畫。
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

/** 碼頭那座：岸上、棧橋入口南側，不擋棧橋走路、不擋兩側船位與路燈 */
export const FISH_TROPHY_DOCK = {
  x: -22.35,
  z: 3.85,
  /** 牌子朝向棧橋入口，從廣場走向碼頭會看到正面 */
  yaw: Math.atan2(-24 - (-22.35), 0 - 3.85),
  r: 0.78,
} as const;

/** gold＝掛的是我自己釣到的那條金色魚（排行榜不記金色，只有自己的板能對得上本機的金色紀錄；別人的板顯示一般色） */
export type TrophyCatch = { nick: string; sp: string; name: string; kg: number; gold?: boolean };
export type DockTrophyShow = { first: TrophyCatch | null; mine: { name: string; kg: number } | null };

const catchOf = (r: FishLbRow | null | undefined): TrophyCatch | null => {
  if (!r) return null;
  const name = (r.name || '').trim(), sp = (r.sp || '').trim();
  const kg = Number(r.kg);
  if (!(Number.isFinite(kg) && kg > 0) && !name && !sp) return null;
  const kk = Number.isFinite(kg) && kg > 0 ? kg : 0;
  return { nick: (r.nick || '').trim() || '剝蚵人', sp, name: name || '魚', kg: kk, ...(r.me && sp && goldIsMine(sp, kk) ? { gold: true } : {}) };
};

const samePerson = (first: FishLbRow, mine: FishLbRow | null) => {
  if (first.me) return true;
  if (!mine) return false;
  if (mine.rank === 1) return true;
  if (first.k && mine.k && first.k === mine.k) return true;
  return false;
};

/** 碼頭架：全服第一名；自己不是第一名才附「你的最大」 */
export function dockTrophyFromLb(lb: FishLb | null): DockTrophyShow {
  const firstRow = lb?.big.rows[0] ?? null;
  const first = catchOf(firstRow);
  const mineRow = lb?.big.mine ?? null;
  const mineCatch = catchOf(mineRow);
  if (!first || !mineCatch || !firstRow || samePerson(firstRow, mineRow)) return { first, mine: null };
  return { first, mine: { name: mineCatch.name, kg: mineCatch.kg } };
}

export function dockPlaqueLines(show: DockTrophyShow): string[] {
  if (!show.first) return ['還沒有紀錄'];
  const lines = [show.first.nick, `${show.first.name}  ${fmtKg(show.first.kg)} kg`];
  if (show.mine) lines.push(`你的最大：${show.mine.name}  ${fmtKg(show.mine.kg)} kg`);
  return lines;
}

/** 架子上的魚長（公尺）：巨物縮到背板內，小魚也看得出 */
export function trophyFishLen(kg: number) {
  return Math.min(1, Math.max(0.38, fishLenM(kg) * 0.5));
}

const SLOT = { w: 1.0, h: 0.42, d: 0.22 };

export function trophyFitScale(len: number, size: { x: number; y: number; z: number }) {
  const s0 = Math.max(0.05, len);
  const sx = size.x * s0, sy = size.y * s0, sz = size.z * s0;
  const k = Math.min(1, SLOT.w / Math.max(1e-4, sx), SLOT.h / Math.max(1e-4, sy), SLOT.d / Math.max(1e-4, sz));
  return s0 * k;
}

export function fishTrophyObstacles(): [number, number, number][] {
  return [[FISH_TROPHY_DOCK.x, FISH_TROPHY_DOCK.z, FISH_TROPHY_DOCK.r], ...trophyBoardObstacles()];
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

let dock: Stand | null = null;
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
    dock = makeStand(FISH_TROPHY_DOCK, 'fishTrophyDock');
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
      const d = dockTrophyFromLb(lb);
      dock?.setCatch(d.first, dockPlaqueLines(d));
    } catch {
      dock?.setCatch(null, dockPlaqueLines({ first: null, mine: null }));
    }
  })();
}
