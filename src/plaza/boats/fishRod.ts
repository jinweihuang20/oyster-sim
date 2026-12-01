/**
 * 釣竿模型（拿在手上）：垂釣竿＝長竹竿（竹節、手把纏線、木頭線輪）；路亞竿＝短碳纖維竿（EVA／軟木握把、捲線器在竿下、5 個導線環由大到小）。
 * 一支竿＝一個合併好的 mesh（頂點色）＋路亞竿的捲線器搖把（會轉）。竿子彎曲在 CPU 改頂點（只有彎度變了才改，沿弧線、竿長不變；握把那段不彎），竿尖位置跟著彎。
 * 竿子座標：握把底＝原點、竿身沿 +Y、彎曲預設往 -Z（掛線的那一邊）；setAim 會把彎的那個面繞竿身轉向線拉的方向（見 fishBendDir）。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Gear } from './fishLogic';
import { NO_MERGE } from '../../dm/avatarMerge';
import { bendAimFrom, stepBendDir, bendDirUnit, bendPhi, newBendAim, newBendDir } from './fishBendDir';

/** 竿長（公尺）：人物約 1.5 公尺高，垂釣竿比人長一倍、路亞竿比較短 */
export const ROD_LEN: Record<Gear, number> = { float: 3.0, lure: 1.95 };
/** 握把在竿上的位置（手握的點離竿底多遠） */
export const ROD_GRIP: Record<Gear, number> = { float: 0.32, lure: 0.3 };

/**
 * 彎曲＝真的弧線（竿長不變）。握把、捲線座、前握（竿底到 ROD_RIGID）完全是直的、不彎；
 * 從那裡往竿尖：切線角 θ(u)＝Θ·u^2.5（u＝硬段結束 0 → 竿尖 1），中段開始慢慢彎、越靠竿尖彎越多（快調性）。
 * Θ＝bend × 最大彎角（垂釣竿 1.75 rad≈100°、路亞竿 1.5 rad）。中魚拉滿時竿尖會彎到往下指。
 * 負的 bend＝往反方向（蓄力往後甩）。
 */
export const ROD_MAX_ARC: Record<Gear, number> = { float: 1.75, lure: 1.5 };
/** 竿底到這裡都不彎（握把＋線輪／捲線座＋前手握的地方；約竿長的 27～28%） */
export const ROD_RIGID: Record<Gear, number> = { float: 0.84, lure: 0.54 };
export const ARC_P = 2.5;
const arcTheta = (u: number, T: number) => T * Math.pow(Math.max(0, Math.min(1, u)), ARC_P);
const gearOf = (L: number): Gear => (L >= 2.5 ? 'float' : 'lure');
/**
 * 竿身中心線在竿上 y（沿竿長）那一點的位移：dz（往 -Z＝掛線那面）、dy（往下縮）。數值積分 24 步，不配置。
 * rigid＝不彎的硬段長度（預設照竿種）。
 */
export function rodBend(y: number, L: number, bend: number, rigid = ROD_RIGID[gearOf(L)]) {
  if (y <= rigid || bend === 0) return { dz: 0, dy: 0 };
  const span = Math.max(0.01, L - rigid), T = Math.max(-1, Math.min(1, bend)) * ROD_MAX_ARC[gearOf(L)];
  const s = Math.min(y, L) - rigid, n = 24, h = s / n;
  let cy = 0, cz = 0;
  for (let i = 0; i < n; i++) { const th = arcTheta(((i + 0.5) * h) / span, T); cy += Math.cos(th) * h; cz -= Math.sin(th) * h; }
  return { dz: cz, dy: cy - s };
}
/** 竿上 y 那一點的切線角（弧度）；彎曲後掛在竿上的東西要跟著轉 */
export function rodBendAngle(y: number, L: number, bend: number, rigid = ROD_RIGID[gearOf(L)]) {
  return y <= rigid ? 0 : arcTheta((Math.min(y, L) - rigid) / Math.max(0.01, L - rigid), Math.max(-1, Math.min(1, bend)) * ROD_MAX_ARC[gearOf(L)]);
}

/**
 * 釣魚線材質：細細一條（半透明深灰藍，看起來比實心線細），海面、天空前面都還看得到。
 * 本機每人一份（closeFish 會 dispose）；別人的線共用一份。
 */
export const FISH_LINE = { color: 0x1a232d, opacity: 0.6 };
export function makeFishLineMat() {
  return new THREE.LineBasicMaterial({ color: FISH_LINE.color, transparent: true, opacity: FISH_LINE.opacity, depthWrite: false });
}

const COL = new THREE.Color();
const _aimV = new THREE.Vector3(), _aimM = new THREE.Matrix4();
function paint(g: THREE.BufferGeometry, hex: number) {
  const n = g.getAttribute('position').count; const a = new Float32Array(n * 3); COL.setHex(hex);
  for (let i = 0; i < n; i++) { a[i * 3] = COL.r; a[i * 3 + 1] = COL.g; a[i * 3 + 2] = COL.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const ni = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
/** 會彎的那段竿身每隔多遠切一圈（切太少彎起來會一段一段折） */
const SEG_STEP = 0.07;
/** 一段竿身（圓錐柱），y0→y1、半徑 r0→r1；高過硬段的部分沿長度切多圈，彎曲才是平滑弧線 */
function seg(y0: number, y1: number, r0: number, r1: number, hex: number, sides = 6, rigid = 0) {
  const hs = y1 <= rigid ? 1 : Math.max(1, Math.ceil((y1 - Math.max(y0, rigid)) / SEG_STEP));
  const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, sides, hs, false); g.translate(0, (y0 + y1) / 2, 0); return paint(ni(g), hex);
}
function box(w: number, h: number, d: number, x: number, y: number, z: number, hex: number) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return paint(ni(g), hex); }
function ring(r: number, y: number, z: number, hex: number) {
  const g = new THREE.TorusGeometry(r, 0.0035, 3, 8); g.rotateX(Math.PI / 2); g.rotateY(Math.PI / 2); g.translate(0, y, z); return paint(ni(g), hex);
}

export type Rod = {
  kind: Gear;
  g: THREE.Group;
  /** 設定彎度（-1～1）；跟上次差不多就不改頂點 */
  setBend(b: number): void;
  /** 捲線器搖把轉到幾度（路亞竿） */
  setCrank(a: number): void;
  /**
   * 竿子往線頭（世界座標；null＝沒有線）的方向彎：用上一幀的竿子矩陣換算，每幀呼叫一次（在 setBend 之前）。
   * 彎向平滑跟隨；只有彎向變了、而且竿子真的有彎時才會重算頂點。
   */
  setAim(p: { x: number; y: number; z: number } | null, dt: number): void;
  /** 竿尖（竿子座標） */
  tipLocal(out: THREE.Vector3): THREE.Vector3;
  /** 搖把握把（竿子座標；左手要握的地方）；垂釣竿＝竿上前手的位置 */
  handLLocal(out: THREE.Vector3): THREE.Vector3;
  /** 搖把轉的圓心和半徑（竿子座標；路亞竿）；沒有捲線器＝null */
  crankHub(out: THREE.Vector3): number | null;
  dispose(): void;
};

/** 搖把轉的半徑（左手握的地方離圓心） */
const CRANK_R = 0.07;
/** 頂點色、平面著色的共用材質 */
let mat: THREE.MeshLambertMaterial | null = null;
const rodMat = () => (mat ??= new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));

/** 做一支釣竿（每個人一支；用完 dispose） */
export function makeRod(kind: Gear): Rod {
  const L = ROD_LEN[kind], rigid = ROD_RIGID[kind];
  const parts: THREE.BufferGeometry[] = [];
  let crank: THREE.Mesh | null = null;
  const crankAt = new THREE.Vector3(), handL = new THREE.Vector3();
  if (kind === 'float') {
    // 竹竿：五節，越上面越細；節處深一點的竹節環；底部手把纏暗紅色線
    const nodes = 6;
    for (let i = 0; i < nodes; i++) {
      const y0 = (L * i) / nodes, y1 = (L * (i + 1)) / nodes;
      const r0 = 0.019 - 0.0145 * (i / nodes), r1 = 0.019 - 0.0145 * ((i + 1) / nodes);
      parts.push(seg(y0, y1, r0, r1, i % 2 ? 0xc9a85f : 0xbf9c52, 6, rigid));
      if (i > 0) parts.push(seg(y0 - 0.012, y0 + 0.012, r0 + 0.0035, r0 + 0.0035, 0x8a6a34));
    }
    parts.push(seg(0, 0.42, 0.024, 0.022, 0x7a2a22, 8));
    parts.push(seg(0.0, 0.03, 0.027, 0.027, 0x3a2a1a, 8));
    // 木頭線輪（握把上方、竿子下面）
    const drum = new THREE.CylinderGeometry(0.045, 0.045, 0.03, 10); drum.rotateZ(Math.PI / 2); drum.translate(0, 0.5, 0.05); parts.push(paint(ni(drum), 0x6a4a2a));
    parts.push(box(0.012, 0.02, 0.05, 0, 0.5, 0.025, 0x4a3420));
    handL.set(0, ROD_GRIP.float + 0.38, 0);
  } else {
    // 路亞竿：碳纖維竿身（深藍黑）、#2a5a86 纏線、EVA 握把（後）＋軟木（前）、捲線座
    parts.push(seg(0, 0.22, 0.02, 0.019, 0x2a2a2a, 8)); // 後握 EVA
    parts.push(seg(0.22, 0.27, 0.017, 0.017, 0x2a5a86, 8)); // 捲線座
    parts.push(seg(0.27, 0.42, 0.019, 0.017, 0xb08a5a, 8)); // 前握 軟木
    parts.push(seg(0.42, L, 0.012, 0.0028, 0x1c2430, 6, rigid));
    for (const y of [0.44, 0.9, 1.4]) parts.push(seg(y, y + 0.02, 0.0125 - y * 0.004, 0.0122 - y * 0.004, 0x2a5a86, 6));
    // 導線環：從捲線器往竿尖由大到小（在竿子下面，-Z 是掛線那面＝竿腹）
    const guides = [[0.62, 0.032], [0.92, 0.022], [1.2, 0.016], [1.45, 0.012], [1.7, 0.009]];
    for (const [y, r] of guides) { parts.push(ring(r, y, -r - 0.012, 0xb8c0c8)); parts.push(box(0.004, 0.004, r + 0.012, 0, y, -(r + 0.012) / 2, 0x8a9098)); }
    parts.push(ring(0.005, L - 0.004, -0.006, 0xb8c0c8));
    // 紡車式捲線器：腳＋本體＋線杯（往前）＋線臂
    parts.push(box(0.012, 0.012, 0.07, 0, 0.245, -0.035, 0x3a3e44));
    const body = new THREE.CylinderGeometry(0.03, 0.034, 0.06, 8); body.rotateX(Math.PI / 2); body.translate(0, 0.245, -0.09); parts.push(paint(ni(body), 0x2a2e34));
    const spool = new THREE.CylinderGeometry(0.028, 0.028, 0.04, 10); spool.translate(0, 0.295, -0.09); parts.push(paint(ni(spool), 0xc0c6cc));
    const lineG = new THREE.CylinderGeometry(0.024, 0.024, 0.03, 10); lineG.translate(0, 0.297, -0.09); parts.push(paint(ni(lineG), 0x2a5a86));
    parts.push(box(0.06, 0.004, 0.004, 0, 0.32, -0.09, 0x9aa0a6));
    crankAt.set(-0.036, 0.245, -0.09);
    // 搖把：臂＋握把（另一個 mesh，會轉）
    const cg = mergeGeometries([box(0.008, 0.07, 0.01, -0.006, -0.035, 0, 0x3a3e44), box(0.026, 0.018, 0.018, -0.02, -0.07, 0, 0x2a5a86)])!;
    crank = new THREE.Mesh(cg, rodMat()); crank.position.copy(crankAt);
    handL.set(-0.05, 0.245 - 0.07, -0.09);
  }
  const geo = mergeGeometries(parts)!; parts.forEach(p => p.dispose());
  const base = (geo.getAttribute('position').array as Float32Array).slice();
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const mesh = new THREE.Mesh(geo, rodMat()); mesh.frustumCulled = false; mesh.castShadow = false;
  const g = new THREE.Group(); g.name = 'fishRod'; g.add(mesh); if (crank) g.add(crank);
  // 掛在人物 torso 底下，但不能被換裝／切視角時的「合併人物網格」烤進身體（會留下一支不會動的竿、真的竿被藏起來）
  g.userData[NO_MERGE] = true;
  let bendNow = 0;
  // 彎向：平滑向量、套用中的單位方向 (dx, dz) 和轉角 phi；aimReady＝竿子矩陣已經算過一次（第一幀的矩陣還是單位矩陣，不能用）
  const dsm = newBendDir(), ba = newBendAim(), du = { x: 0, z: -1 };
  let dx = 0, dz = -1, phi = 0, dirDirty = false, aimReady = false;
  const tS = new Float32Array(41), tC = new Float32Array(41).fill(1);
  // 中心線取樣表（硬段結束到竿尖 N 段）：彎度變了才重算一次，再把每個頂點沿著弧線擺回去（截面跟著轉）；硬段的頂點完全不動
  const N = 40, span = Math.max(0.01, L - rigid), T1 = ROD_MAX_ARC[kind];
  const cY = new Float32Array(N + 1), cZ = new Float32Array(N + 1), cS = new Float32Array(N + 1), cC = new Float32Array(N + 1);
  const apply = (b: number) => {
    const T = b * T1, h = span / N;
    cY[0] = rigid; cZ[0] = 0; cS[0] = 0; cC[0] = 1;
    for (let i = 1; i <= N; i++) {
      const thm = arcTheta((i - 0.5) / N, T), th = arcTheta(i / N, T);
      cY[i] = cY[i - 1] + Math.cos(thm) * h; cZ[i] = cZ[i - 1] - Math.sin(thm) * h;
      cS[i] = Math.sin(th); cC[i] = Math.cos(th);
    }
    // 彎的那個面繞竿身轉 phi（預設 0＝往 -Z）：竿身中心線往 (dx, dz) 方向位移，截面偏移（導線環、半徑）從硬段往竿尖漸漸跟著轉，導線環才會面向線
    const TW = 0.3; // 硬段結束後這麼長（公尺）內轉完
    for (let i = 0; i <= N; i++) {
      const t = Math.min(1, ((i / N) * span) / TW), tw = phi === 0 ? 0 : t * t * (3 - 2 * t);
      tS[i] = Math.sin(tw * phi); tC[i] = Math.cos(tw * phi);
    }
    const a = pos.array as Float32Array;
    for (let i = 0; i < a.length; i += 3) {
      const y = base[i + 1], x0 = base[i], z0 = base[i + 2];
      if (y <= rigid) { a[i] = x0; a[i + 1] = y; a[i + 2] = z0; continue; }
      const f = Math.min(N, ((y - rigid) / span) * N), k = Math.min(N - 1, Math.floor(f)), w = f - k;
      const yy = cY[k] + (cY[k + 1] - cY[k]) * w + (y > L ? y - L : 0), sd = -(cZ[k] + (cZ[k + 1] - cZ[k]) * w);
      const sn = cS[k] + (cS[k + 1] - cS[k]) * w, cs = cC[k] + (cC[k + 1] - cC[k]) * w;
      const ts = tS[k] + (tS[k + 1] - tS[k]) * w, tc = tC[k] + (tC[k + 1] - tC[k]) * w;
      const ox = x0 * tc + z0 * ts, oz = -x0 * ts + z0 * tc;
      // 截面偏移拆成「沿彎向 ou」和「垂直彎向（不受彎曲影響）」；沿彎向的跟著切線轉：法線＝(沿彎向 cosθ、y sinθ)
      const ou = ox * dx + oz * dz, mv = sd + ou * cs;
      a[i] = ox - ou * dx + dx * mv; a[i + 2] = oz - ou * dz + dz * mv; a[i + 1] = yy - ou * sn;
    }
    pos.needsUpdate = true; // 平面著色：法線在 shader 裡算，不用重算頂點法線
  };
  return {
    kind, g,
    setBend(b) {
      b = Math.max(-1, Math.min(1, b));
      if (Math.abs(b - bendNow) < 0.012 && !(dirDirty && Math.abs(b) > 0.02)) return;
      bendNow = b; dirDirty = false; apply(b);
    },
    setAim(p, dt) {
      if (p && aimReady) {
        // 竿尖（沒彎）到線頭，換到竿子座標
        _aimV.set(p.x, p.y, p.z).applyMatrix4(_aimM.copy(g.matrixWorld).invert());
        bendAimFrom(_aimV.x, _aimV.y - L, _aimV.z, ba);
      } else { ba.x = 0; ba.z = -1; ba.w = 0; }
      aimReady = true;
      stepBendDir(dsm, ba, dt);
      bendDirUnit(dsm, du);
      const ph = bendPhi(du.x, du.z);
      if (Math.abs(ph - phi) > 0.012) { phi = ph; dx = du.x; dz = du.z; dirDirty = true; }
    },
    setCrank(a) { if (crank) crank.rotation.x = a; },
    tipLocal(out) { if (bendNow === 0) return out.set(0, L, 0); return out.set(-cZ[N] * dx, cY[N], -cZ[N] * dz); },
    handLLocal(out) {
      if (kind === 'lure' && crank) { const a = crank.rotation.x; return out.set(crankAt.x - 0.02, crankAt.y - Math.cos(a) * CRANK_R, crankAt.z - Math.sin(a) * CRANK_R); }
      if (bendNow === 0 || handL.y <= rigid) return out.copy(handL);
      const f = ((handL.y - rigid) / span) * N, k = Math.min(N - 1, Math.floor(f)), w = f - k;
      { const sd = -(cZ[k] + (cZ[k + 1] - cZ[k]) * w); return out.set(handL.x + sd * dx, cY[k] + (cY[k + 1] - cY[k]) * w, handL.z + sd * dz); }
    },
    crankHub(out) { if (kind !== 'lure' || !crank) return null; out.set(crankAt.x - 0.02, crankAt.y, crankAt.z); return CRANK_R; },
    dispose() { g.removeFromParent(); geo.dispose(); crank?.geometry.dispose(); },
  };
}
