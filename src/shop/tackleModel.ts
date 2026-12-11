/**
 * 雜貨店「釣具」商品的 3D 模型：餌（蝦仔、沙蟲、魷魚條、蚵仔肉、整尾鯖魚）和 16 種路亞假魚。
 * 參考實物照片做低面數造型：一個商品＝一個 BufferGeometry（頂點色、平面著色、一次 draw call），
 * 頭朝 +x、上方 +y，建好後置中、最長邊縮成 1，縮圖鏡頭直接看 +z 側面。
 * 只用 three，不碰 DOM，可以直接在 vitest 裡建。
 */
import * as THREE from 'three';
import type { BaitKey, LureKey } from '../plaza/boats/fishLogic';

export type TackleKey = BaitKey | LureKey;
export const TACKLE_KEYS: readonly TackleKey[] = ['oyster', 'shrimp', 'worm', 'squid', 'minnow', 'jig', 'soft', 'popper', 'stickbait', 'trollskirt', 'slowjig', 'egi', 'vib', 'tairubber', 'deepcrank', 'squidjig', 'mackerel', 'glowjig', 'flyfish', 'sunjig', 'swimbait'];

type V = [number, number, number];

class Tris {
  pos: number[] = []; col: number[] = [];
  private c = new THREE.Color();
  tri(a: V, b: V, c: V, hex: number) {
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.c.setHex(hex);
    for (let i = 0; i < 3; i++) this.col.push(this.c.r, this.c.g, this.c.b);
  }
  quad(a: V, b: V, c: V, d: V, hex: number) { this.tri(a, b, c, hex); this.tri(a, c, d, hex); }
  /** 凸多邊形（扇形三角化） */
  poly(p: V[], hex: number) { for (let i = 1; i < p.length - 1; i++) this.tri(p[0], p[i], p[i + 1], hex); }
}

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const hash = (i: number, j: number) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };

type Paint = (t: number, vm: number, i: number, j: number) => number;
/**
 * 沿著折線拉一條管子：rad(t)＝[上下半徑, 左右半徑]；上下方向用 up 投影後平行傳遞（彎曲的鉤子、蟲身也不會扭）。
 * paint 的 vm＝這一格在圈上的高度（+1 最上、-1 最下）。
 */
function tube(T: Tris, pts: V[], rad: (t: number) => [number, number], M: number, paint: Paint | number, caps = true, up: V = [0, 1, 0]) {
  const n = pts.length; if (n < 2) return;
  const P = typeof paint === 'number' ? (() => paint) as Paint : paint;
  const tan: V[] = pts.map((_, i) => norm(sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let N = sub(up, [tan[0][0] * dot(up, tan[0]), tan[0][1] * dot(up, tan[0]), tan[0][2] * dot(up, tan[0])]);
  if (Math.hypot(N[0], N[1], N[2]) < 1e-4) N = cross(tan[0], [0, 0, 1]);
  N = norm(N);
  const rings: V[][] = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) { const t = tan[i]; N = norm(sub(N, [t[0] * dot(N, t), t[1] * dot(N, t), t[2] * dot(N, t)])); }
    const B = norm(cross(tan[i], N));
    const [h, w] = rad(i / (n - 1));
    const r: V[] = [];
    for (let j = 0; j < M; j++) { const a = (j / M) * Math.PI * 2; r.push(add(add(pts[i], N, h * Math.sin(a)), B, w * Math.cos(a))); }
    rings.push(r);
  }
  for (let i = 1; i < n; i++) for (let j = 0; j < M; j++) {
    const j2 = (j + 1) % M, vm = Math.sin(((j + 0.5) / M) * Math.PI * 2);
    T.quad(rings[i - 1][j], rings[i][j], rings[i][j2], rings[i - 1][j2], P((i - 0.5) / (n - 1), vm, i, j));
  }
  if (caps) for (const [i, c] of [[0, pts[0]], [n - 1, pts[n - 1]]] as [number, V][]) {
    const [h, w] = rad(i / (n - 1)); if (h < 1e-5 && w < 1e-5) continue;
    for (let j = 0; j < M; j++) { const vm = Math.sin(((j + 0.5) / M) * Math.PI * 2); T.tri(c, rings[i][j], rings[i][(j + 1) % M], P(i / (n - 1), vm, i, j)); }
  }
}
/** 直線身體：x 從 x0（尾）到 x1（頭），中線高度 yc(t)（t＝0 頭、1 尾） */
function body(T: Tris, x1: number, x0: number, N: number, M: number, rad: (t: number) => [number, number], paint: Paint, yc: (t: number) => number = () => 0) {
  const pts: V[] = []; for (let i = 0; i <= N; i++) { const t = i / N; pts.push([x1 + (x0 - x1) * t, yc(t), 0]); }
  tube(T, pts, rad, M, paint);
}
const lerpProf = (p: number[][], t: number) => {
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1];
    if (t <= b[0] || i === p.length - 2) { const k = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0] || 1))); const e = k * k * (3 - 2 * k); return [a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e] as [number, number]; }
  }
  return [0, 0] as [number, number];
};
/** 球（眼睛、鉛頭） */
function ball(T: Tris, c: V, r: number, hex: number | Paint, seg = 6) {
  const pts: V[] = []; for (let i = 0; i <= seg; i++) pts.push([c[0] + r * Math.cos(Math.PI * (1 - i / seg)), c[1], c[2]]);
  tube(T, pts, t => { const s = Math.sin(Math.PI * t); return [r * s, r * s]; }, seg + 2, hex, false);
}
/** 眼睛：兩側各一顆（外圈＋瞳孔） */
function eyes(T: Tris, x: number, y: number, z: number, r: number, iris = 0xf2d24a) {
  for (const s of [1, -1]) { ball(T, [x, y, z * s], r, iris, 6); ball(T, [x + r * 0.15, y, (z + r * 0.75) * s], r * 0.55, 0x101418, 5); }
}
/** 局部座標點 (u,v,w) → 世界：o＋u·U＋v·Vv＋w·W */
const at = (o: V, U: V, Vv: V, W: V) => (u: number, v: number, w = 0): V => [o[0] + U[0] * u + Vv[0] * v + W[0] * w, o[1] + U[1] * u + Vv[1] * v + W[1] * w, o[2] + U[2] * u + Vv[2] * v + W[2] * w];
const STEEL = 0x8b939c, STEEL_D = 0x5f6770, GOLD = 0xc9a23a;
/** 單鉤：從 top 往 down 方向是鉤柄，鉤彎往 side 方向開口，尖端朝回 up */
function hook(T: Tris, top: V, down: V, side: V, L: number, r: number, hex = STEEL) {
  const D = norm(down), S = norm(side), W = norm(cross(D, S)), f = at(top, D, S, W);
  const g = L * 0.32, pts: V[] = [f(-L * 0.06, 0)];
  for (let i = 0; i <= 3; i++) pts.push(f((L - g) * (i / 3), 0));
  for (let i = 1; i <= 7; i++) { const a = Math.PI * (i / 7); pts.push(f(L - g + Math.sin(a) * g, g - Math.cos(a) * g)); }
  pts.push(f(L - g - g * 0.9, g * 2.05), f(L - g - g * 1.35, g * 2.1));
  tube(T, pts, t => { const k = t > 0.88 ? (1 - t) / 0.12 : 1; return [r * Math.max(0.2, k), r * Math.max(0.2, k)]; }, 5, hex, true, W);
  // 倒鉤
  const tip = pts[pts.length - 1];
  T.tri(tip, f(L - g - g * 1.0, g * 1.6), f(L - g - g * 1.05, g * 1.9, r), hex);
  // 鉤眼
  ring(T, f(-L * 0.06 - r * 2, 0), W, r * 2, r * 0.7, hex);
}
/** 小圓環（鉤眼、開口環） */
function ring(T: Tris, c: V, axis: V, R: number, r: number, hex: number) {
  const A = norm(axis), up: V = Math.abs(A[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const U = norm(cross(A, up)), Vv = cross(A, U), pts: V[] = [];
  for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI * 2; pts.push(add(add(c, U, Math.cos(a) * R), Vv, Math.sin(a) * R)); }
  tube(T, pts, () => [r, r], 4, hex, false, A);
}
/** 三本鉤：鉤柄往 -y 掛在 top，三支鉤繞柄 120° */
function treble(T: Tris, top: V, L: number, r: number, rot = 0.4, hex = STEEL) {
  ring(T, add(top, [0, r * 1.5, 0]), [0, 0, 1], r * 2.6, r * 0.7, STEEL_D);
  for (let k = 0; k < 3; k++) { const a = rot + (k / 3) * Math.PI * 2; hook(T, top, [0, -1, 0], [Math.cos(a), 0, Math.sin(a)], L, r, hex); }
}
/** 線（輔助鉤的 PE 繩、子線） */
function line(T: Tris, pts: V[], r: number, hex: number) { tube(T, pts, () => [r, r], 4, hex, false); }

/** 魚形假魚的漆：背色、側面、腹色＋細鱗反光 */
const fishPaint = (back: number, side: number, belly: number, flash = side, cut = 0.35): Paint => (t, vm, i, j) =>
  vm > cut ? back : vm > -0.45 ? (hash(i, j) > 0.8 ? flash : side) : belly;

function buildOyster(T: Tris) {
  // 去殼蚵仔肉：灰白肉身、深色外膜一圈
  body(T, 0.5, -0.5, 14, 14, t => { const s = Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 0.6; return [0.2 * s, 0.32 * s]; },
    (t, vm, i, j) => (Math.abs(vm) < 0.3 ? (hash(i, j) > 0.75 ? 0x55504a : 0x47433f) : vm > 0 ? (hash(i, j) > 0.85 ? 0xd9d2c4 : 0xcfc7b8) : 0xbcb2a1), t => 0.05 * Math.sin(t * 6));
}
function buildShrimp(T: Tris) {
  // 白蝦：身體往下彎、一節一節，尾扇、長觸鬚、細腳
  const pts: V[] = []; const N = 16;
  for (let i = 0; i <= N; i++) { const t = i / N, a = -0.25 + t * 2.3; pts.push([0.42 - Math.sin(a) * 0.3 - t * 0.25, 0.15 * Math.cos(a) - 0.05, 0]); }
  const R = (t: number) => { const h = 0.1 * (1 - t * 0.62) * Math.min(1, (t + 0.08) / 0.12); return [h, h * 0.78] as [number, number]; };
  tube(T, pts, R, 12, (t, vm, i) => (vm > 0.6 ? 0xc77962 : (i % 2 ? (vm > -0.2 ? 0xe9a68c : 0xf3c9b4) : (vm > -0.2 ? 0xdd8f74 : 0xeab49f))), true, [0, 1, 0]);
  const head = pts[0], tail = pts[N];
  // 頭角
  T.tri(add(head, [0.02, 0.06, 0]), add(head, [0.22, 0.09, 0]), add(head, [0.02, 0.0, 0]), 0xc9705a);
  eyes(T, head[0] + 0.01, head[1] + 0.04, 0.05, 0.018, 0x1a1a1a);
  // 觸鬚
  for (const s of [1, -1]) {
    const a: V[] = []; for (let i = 0; i <= 10; i++) { const t = i / 10; a.push([head[0] + 0.04 + t * 0.52, head[1] + 0.03 + Math.sin(t * 2.4) * 0.16 - t * 0.1, s * (0.03 + t * 0.12)]); }
    line(T, a, 0.005, 0xc76a52);
  }
  // 腳
  for (let k = 0; k < 7; k++) {
    const p = pts[2 + k]; for (const s of [1, -1]) line(T, [add(p, [0, -0.05, s * 0.03]), add(p, [0.04, -0.15, s * 0.07]), add(p, [0.08, -0.2, s * 0.07])], 0.006, 0xe59a80);
  }
  // 尾扇
  const d = norm(sub(pts[N], pts[N - 1]));
  for (const s of [-1, 0, 1]) T.poly([add(tail, [0, 0.01, s * 0.03]), add(add(tail, d, 0.15), [s * 0.02, 0.05, s * 0.07]), add(add(tail, d, 0.2), [0, 0, s * 0.03]), add(add(tail, d, 0.15), [-s * 0.02, -0.05, s * 0.07])], s ? 0xd9785e : 0xc8604a);
}
function buildWorm(T: Tris) {
  // 沙蟲：紅褐色、一環一環的長蟲，扭成 S 形，兩側小疣足
  const pts: V[] = []; const N = 40;
  for (let i = 0; i <= N; i++) { const t = i / N; pts.push([0.5 - t, 0.13 * Math.sin(t * Math.PI * 2.2 + 0.4), 0.06 * Math.cos(t * Math.PI * 1.6)]); }
  const R = (t: number) => { const h = 0.042 * Math.min(1, (t + 0.03) / 0.08) * (1 - 0.6 * t * t); return [h, h * 1.05] as [number, number]; };
  tube(T, pts, R, 10, (t, vm, i, j) => i % 2 ? (vm > 0.3 ? 0x96473a : vm > -0.5 ? 0xb15e49 : 0xd08668) : (vm > 0.3 ? 0x8a4334 : vm > -0.5 ? 0xa55843 : 0xc47c60), true);
  // 疣足
  for (let i = 3; i < N - 2; i += 2) {
    const p = pts[i], tg = norm(sub(pts[i + 1], pts[i - 1])), sd = norm(cross(tg, [0, 1, 0])), w = R(i / N)[0];
    for (const s of [1, -1]) T.tri(add(p, sd, s * w * 0.6), add(add(p, sd, s * (w + 0.03)), tg, -0.012), add(p, tg, 0.02), 0xc47458);
  }
  // 頭和顎
  const h = pts[0]; T.tri(add(h, [0.01, 0.01, 0.012]), add(h, [0.06, 0.02, 0.02]), add(h, [0.02, -0.01, 0]), 0x3a2620); T.tri(add(h, [0.01, 0.01, -0.012]), add(h, [0.06, 0.02, -0.02]), add(h, [0.02, -0.01, 0]), 0x3a2620);
}
function buildSquidStrip(T: Tris) {
  // 魷魚條：扁長、乳白，上面帶淡紫紅斑，尾端剪成兩叉、微微波浪
  body(T, 0.5, -0.2, 20, 10, t => { const k = Math.min(1, (t + 0.04) / 0.1); return [0.035 * k, 0.12 * k * (1 - 0.25 * t)]; },
    (t, vm, i, j) => (vm > 0.2 ? (hash(i, j) > 0.82 ? 0xd3a0a4 : 0xeedfd5) : 0xf6ede3), t => 0.04 * Math.sin(t * 7));
  for (const s of [1, -1]) {
    const pts: V[] = []; for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([-0.19 - t * 0.3, 0.04 * Math.sin(7 + t * 2.2), s * (0.045 * Math.min(1, t * 4) + t * 0.04)]); }
    tube(T, pts, t => [0.026 * (1 - t * 0.7), 0.05 * (1 - t * 0.8)], 8, (t, vm, i, j) => (vm > 0.2 ? (hash(i, j + s) > 0.82 ? 0xd3a0a4 : 0xeedfd5) : 0xf6ede3), true);
  }
}
function buildMinnow(T: Tris) {
  // 米諾：細長魚形、藍背銀身，頭下透明舌板，兩組三本鉤
  const prof = [[0, 0.005, 0.004], [0.06, 0.07, 0.05], [0.22, 0.105, 0.07], [0.6, 0.095, 0.06], [0.88, 0.05, 0.032], [1, 0.02, 0.014]];
  body(T, 0.42, -0.42, 24, 14, t => lerpProf(prof, t), fishPaint(0x2f5e8c, 0xd5dfe8, 0xf4f6f8, 0xe8eff5));
  // 腮紅、眼
  for (const s of [1, -1]) T.tri([0.3, 0.06, s * 0.068], [0.27, -0.06, s * 0.068], [0.25, 0.0, s * 0.072], 0xc8401a);
  eyes(T, 0.35, 0.025, 0.05, 0.026);
  // 透明舌板（往前下斜）
  T.poly([[0.4, -0.03, 0.045], [0.53, -0.15, 0.07], [0.56, -0.2, 0], [0.53, -0.15, -0.07], [0.4, -0.03, -0.045]], 0x9fcde6);
  ring(T, [0.49, -0.12, 0], [0, 0, 1], 0.012, 0.004, STEEL_D);
  treble(T, [0.12, -0.11, 0], 0.13, 0.007);
  treble(T, [-0.43, -0.02, 0], 0.13, 0.007, 1.0);
}
function buildJig(T: Tris) {
  // 鐵板：細長扁平金屬片，藍背銀身、亮面一格一格反光，頭上輔助鉤
  const prof = [[0, 0.012, 0.01], [0.07, 0.06, 0.028], [0.5, 0.075, 0.03], [0.85, 0.055, 0.024], [1, 0.012, 0.01]];
  body(T, 0.5, -0.5, 26, 8, t => lerpProf(prof, t), (t, vm, i, j) => (vm > 0.55 ? 0x2c66b0 : vm > 0.05 ? (hash(i, j) > 0.85 ? 0xcfe2f4 : 0xeaf0f5) : vm > -0.6 ? 0xb3c1ce : 0xe9cf4a));
  eyes(T, 0.4, 0.015, 0.024, 0.02);
  ring(T, [0.53, 0, 0], [0, 0, 1], 0.018, 0.005, STEEL_D);
  line(T, [[0.55, 0, 0], [0.5, -0.07, 0.01], [0.43, -0.14, 0.02]], 0.006, 0xe8e2d0);
  hook(T, [0.43, -0.12, 0.02], [-0.6, -1, 0], [-1, 0.2, 0], 0.11, 0.008);
}
function buildSoft(T: Tris) {
  // 軟蟲：鉛頭鉤（紅色圓頭＋眼）套一條綠褐色捲尾蟲，鉤尖從背上穿出
  ball(T, [0.38, 0, 0], 0.085, (t, vm, i, j) => (vm > -0.6 ? (hash(i, j) > 0.85 ? 0xe06a3a : 0xc8401a) : 0xa93315), 8);
  eyes(T, 0.43, 0.025, 0.06, 0.024, 0xf6f2e8);
  ring(T, [0.38, 0.1, 0], [0, 0, 1], 0.02, 0.006, STEEL_D);
  const prof = [[0, 0.05, 0.05], [0.12, 0.055, 0.055], [0.6, 0.045, 0.045], [1, 0.025, 0.025]];
  body(T, 0.31, -0.2, 16, 10, t => lerpProf(prof, t), (t, vm, i, j) => (hash(i, j) > 0.88 ? 0xe9d064 : i % 2 ? 0x6f8a3a : 0x617c31), t => -0.005 * t);
  // 捲尾
  const pts: V[] = []; for (let i = 0; i <= 18; i++) { const t = i / 18, a = t * Math.PI * 1.6; pts.push([-0.2 - Math.sin(a) * 0.13 - t * 0.12, -0.13 + Math.cos(a) * 0.13, 0]); }
  tube(T, pts, t => [0.028 * (1 - t * 0.6), 0.008 + 0.022 * (1 - t)], 6, (t, vm, i, j) => (hash(i, j) > 0.85 ? 0xe9d064 : 0x6a8536), true, [0, 0, 1]);
  // 鉤：從鉛頭沿蟲身裡面，到背上穿出
  line(T, [[0.33, 0, 0], [0.05, 0.01, 0]], 0.007, STEEL);
  hook(T, [0.02, 0.07, 0.0], [0, 1, 0], [1, 0, 0], 0.08, 0.007);
}
function buildPopper(T: Tris) {
  // 波趴：胖短身、頭前面凹杯狀嘴、喉部紅，兩組三本鉤，尾鉤帶白羽毛
  const prof = [[0, 0.1, 0.09], [0.08, 0.12, 0.11], [0.35, 0.13, 0.115], [0.8, 0.08, 0.07], [1, 0.03, 0.026]];
  body(T, 0.4, -0.4, 22, 14, t => lerpProf(prof, t), (t, vm, i, j) => (vm > 0.4 ? 0x4f8f3a : t < 0.22 && vm < -0.3 ? 0xd8322a : vm > -0.5 ? (hash(i, j) > 0.88 ? 0xf7efb4 : 0xf1e68e) : 0xfbf8ee));
  // 杯狀嘴：往內縮的凹面
  const cup: V[] = []; for (let i = 0; i <= 4; i++) { const t = i / 4; cup.push([0.4 - t * 0.07, -0.01, 0]); }
  tube(T, cup, t => [0.1 * (1 - t * 0.75), 0.09 * (1 - t * 0.75)], 14, (t, vm) => (vm < -0.2 ? 0xb52722 : 0xd8322a), false);
  eyes(T, 0.32, 0.04, 0.095, 0.03);
  ring(T, [0.36, 0.06, 0], [0, 0, 1], 0.014, 0.005, STEEL_D);
  treble(T, [0.05, -0.13, 0], 0.13, 0.007);
  treble(T, [-0.41, -0.02, 0], 0.13, 0.007, 0.9);
  for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2; line(T, [[-0.42, -0.08, 0], [-0.5, -0.12 + Math.sin(a) * 0.03, Math.cos(a) * 0.03], [-0.58, -0.13 + Math.sin(a) * 0.05, Math.cos(a) * 0.05]], 0.008, k % 2 ? 0xffffff : 0xe4e8ec); }
}
function buildStickbait(T: Tris) {
  // 大鉛筆餌：很長、沒有舌板，藍背銀身，兩組粗三本鉤
  const prof = [[0, 0.01, 0.01], [0.06, 0.055, 0.045], [0.3, 0.075, 0.058], [0.72, 0.062, 0.05], [0.94, 0.03, 0.024], [1, 0.012, 0.01]];
  body(T, 0.5, -0.5, 28, 14, t => lerpProf(prof, t), fishPaint(0x1f4f8e, 0xcdd9e4, 0xf5f7f9, 0xe4ecf3, 0.3), t => -0.01 * Math.sin(t * Math.PI));
  for (const s of [1, -1]) T.tri([0.4, 0.045, s * 0.05], [0.37, -0.045, s * 0.05], [0.35, 0, s * 0.055], 0x7da8d8);
  eyes(T, 0.43, 0.012, 0.04, 0.022);
  ring(T, [0.52, 0, 0], [0, 0, 1], 0.014, 0.005, STEEL_D);
  treble(T, [0.12, -0.075, 0], 0.15, 0.008);
  treble(T, [-0.25, -0.065, 0], 0.15, 0.008, 1.0);
}
function buildTrollSkirt(T: Tris) {
  // 船拖裙尾假餌：鍍鉻子彈頭（前面凹面眼）＋往後拖的長條彩色裙尾，裡面藏大單鉤
  const prof = [[0, 0.06, 0.06], [0.1, 0.085, 0.085], [0.6, 0.095, 0.095], [1, 0.08, 0.08]];
  body(T, 0.5, 0.22, 10, 14, t => lerpProf(prof, t), (t, vm) => (t < 0.18 ? 0x2a5a86 : vm > 0.5 ? 0xf2f6fa : vm > -0.3 ? 0xc3cfda : 0x8e9cab));
  eyes(T, 0.46, 0.02, 0.07, 0.024);
  // 裙尾：一圈 14 條，粉紅／藍／銀亮片交錯，往後散開
  const C = [0xff5fa2, 0x2a7fd8, 0xd9e4ee, 0xff5fa2, 0x2a7fd8, 0x9a3fd0, 0xffffff];
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2, pts: V[] = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8, r = 0.075 + t * 0.05; pts.push([0.24 - t * 0.7, Math.sin(a) * r - t * t * 0.04 + Math.sin(t * 5 + k) * 0.01, Math.cos(a) * r]); }
    tube(T, pts, t => [0.004 + 0.01 * (1 - t), 0.02 * (1 - t * 0.6)], 4, C[k % C.length], false, [Math.cos(a), 0, -Math.sin(a)]);
  }
  line(T, [[0.56, 0, 0], [0.62, 0.01, 0]], 0.008, 0xdde4ea);
  hook(T, [-0.2, 0, 0], [-1, 0, 0], [0, -1, 0], 0.22, 0.011);
}
function buildSlowJig(T: Tris) {
  // 慢搖鐵板：寬葉片形、扁平，斑馬紋金／紅，頭上兩支輔助鉤
  const prof = [[0, 0.02, 0.012], [0.12, 0.11, 0.026], [0.45, 0.16, 0.03], [0.75, 0.15, 0.028], [0.95, 0.06, 0.016], [1, 0.02, 0.01]];
  body(T, 0.5, -0.5, 22, 10, t => lerpProf(prof, t), (t, vm) => (vm > 0.75 ? 0x7a1c16 : Math.floor(t * 11) % 2 ? (vm < -0.6 ? 0xeac64e : 0xdcae38) : 0xc4301f), t => -0.03 * t * t);
  eyes(T, 0.38, 0.02, 0.03, 0.026);
  ring(T, [0.53, 0, 0], [0, 0, 1], 0.02, 0.006, STEEL_D);
  for (const s of [1, -1]) {
    line(T, [[0.55, 0, 0], [0.52, -0.06, s * 0.03], [0.46, -0.12, s * 0.05]], 0.006, 0xf0e2c0);
    hook(T, [0.46, -0.1, s * 0.05], [-0.5, -1, 0], [-1, 0.3, s * 0.4], 0.11, 0.008, GOLD);
  }
}
function buildEgi(T: Tris) {
  // 大號木蝦（木蝦／EGI）：蝦形布面身體（橘粉斜紋），下巴鉛片、兩側小鰭、尾端一圈傘形鉤
  const prof = [[0, 0.04, 0.035], [0.1, 0.085, 0.07], [0.35, 0.1, 0.08], [0.8, 0.07, 0.055], [1, 0.03, 0.03]];
  body(T, 0.36, -0.36, 22, 14, t => lerpProf(prof, t), (t, vm, i, j) => (vm > 0.55 ? (i % 3 ? 0xe86a30 : 0xd2501e) : vm > -0.4 ? ((i + j) % 4 < 2 ? 0xff8a64 : 0xff6f8f) : 0xfcd3b8), t => 0.01 * t);
  eyes(T, 0.3, 0.03, 0.065, 0.03, 0xf2c23a);
  // 下巴鉛片（龍骨）
  T.poly([[0.38, -0.03, 0], [0.33, -0.16, 0], [0.16, -0.12, 0], [0.18, -0.06, 0]], 0x6b6e72);
  for (const s of [1, -1]) T.poly([[0.37, -0.035, s * 0.006], [0.32, -0.155, s * 0.006], [0.17, -0.115, s * 0.006], [0.19, -0.06, s * 0.006]], 0x7d8085);
  ring(T, [0.4, -0.01, 0], [0, 0, 1], 0.015, 0.005, STEEL_D);
  // 胸鰭（半透明小鰭）
  for (const s of [1, -1]) T.poly([[0.22, -0.01, s * 0.07], [0.2, 0.04, s * 0.15], [0.12, 0.05, s * 0.15], [0.13, -0.02, s * 0.075]], 0xffb3a0);
  // 背上羽毛觸鬚
  for (const s of [1, -1]) line(T, [[0.26, 0.08, s * 0.02], [0.18, 0.15, s * 0.04], [0.06, 0.17, s * 0.05]], 0.007, 0xf05a7a);
  // 尾端：鉤柄＋兩層傘形針
  line(T, [[-0.36, 0, 0], [-0.47, 0, 0]], 0.01, STEEL);
  for (const [x, n, L] of [[-0.44, 10, 0.07], [-0.48, 10, 0.06]] as [number, number, number][]) for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + (x < -0.46 ? 0.3 : 0), d: V = [0.45, Math.sin(a), Math.cos(a)];
    line(T, [[x, 0, 0], add([x, 0, 0], norm(d), L)], 0.0045, 0xe9a4b8);
  }
}

function buildVib(T: Tris) {
  // 顫泳餌（VIB）：沒有舌板、側扁的菱形身體，線環在背上，肚子下兩組三本鉤；金屬藍背銀身
  const prof = [[0, 0.02, 0.012], [0.1, 0.1, 0.03], [0.4, 0.17, 0.038], [0.75, 0.12, 0.03], [1, 0.03, 0.012]];
  body(T, 0.42, -0.42, 22, 10, t => lerpProf(prof, t), (t, vm, i, j) => (vm > 0.5 ? (hash(i, j) > 0.8 ? 0x3a7ccc : 0x1e5aa8) : vm > -0.55 ? (hash(i, j) > 0.78 ? 0xf2f8fd : 0xbfd0e0) : 0xf2f5f8), t => 0.03 * Math.sin(t * Math.PI));
  eyes(T, 0.32, 0.03, 0.034, 0.024);
  // 鰓蓋亮片
  for (const s of [1, -1]) T.tri([0.25, 0.08, s * 0.04], [0.22, -0.06, s * 0.04], [0.2, 0.01, s * 0.042], 0x9fc8f0);
  // 背上的線環（VIB 的招牌）
  ring(T, [0.18, 0.205, 0], [0, 0, 1], 0.018, 0.005, STEEL_D);
  treble(T, [0.12, -0.15, 0], 0.12, 0.007);
  treble(T, [-0.25, -0.1, 0], 0.12, 0.007, 1.0);
}
function buildTaiRubber(T: Tris) {
  // 鯛魚頭（天亞）：圓圓的金屬紅橘鉛頭，後面拖一束矽膠裙和兩條捲捲的領帶尾，鉛頭下掛兩支小鉤
  ball(T, [0.3, 0, 0], 0.13, (t, vm, i, j) => (vm > 0.3 ? (hash(i, j) > 0.78 ? 0xffa060 : 0xe8502a) : vm > -0.5 ? 0xd8401e : 0xb83014), 8);
  eyes(T, 0.37, 0.05, 0.1, 0.03, 0xf6f0e0);
  ring(T, [0.44, 0.02, 0], [0, 0, 1], 0.02, 0.006, STEEL_D);
  // 矽膠裙：一圈細條往後散開
  const C = [0xff6a2a, 0xffb03a, 0xe83a2a, 0xffd060];
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2, pts: V[] = [];
    for (let i = 0; i <= 7; i++) { const t = i / 7, r = 0.04 + t * 0.05; pts.push([0.2 - t * 0.48, Math.sin(a) * r + Math.sin(t * 6 + k) * 0.012, Math.cos(a) * r]); }
    tube(T, pts, () => [0.004, 0.006], 4, C[k % C.length], false, [Math.cos(a), 0, -Math.sin(a)]);
  }
  // 領帶尾：兩條扁扁的波浪帶子
  for (const s of [1, -1]) {
    const pts: V[] = []; for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push([0.18 - t * 0.74, -0.02 + Math.sin(t * Math.PI * 3 + (s > 0 ? 0 : 1.3)) * 0.06, s * 0.03]); }
    tube(T, pts, t => [0.032 * (1 - 0.4 * t), 0.004], 4, s > 0 ? 0xff7a2a : 0xf0402a, true, [0, 1, 0]);
  }
  // 子線＋兩支小鉤
  line(T, [[0.22, -0.02, 0], [0.08, -0.06, 0.02], [-0.04, -0.08, 0.03]], 0.004, 0x302a26);
  hook(T, [-0.04, -0.08, 0.03], [-1, -0.3, 0], [0, -1, 0], 0.08, 0.006);
  hook(T, [-0.04, -0.08, -0.02], [-1, -0.3, 0], [0, -1, 0.3], 0.07, 0.006);
}
function buildDeepCrank(T: Tris) {
  // 深潛胖胖餌：圓胖的身體（螢光黃綠背、橘肚），前面一片很長、往前下斜的透明大舌板，兩組三本鉤
  const prof = [[0, 0.05, 0.045], [0.12, 0.13, 0.11], [0.4, 0.16, 0.13], [0.8, 0.09, 0.075], [1, 0.03, 0.025]];
  body(T, 0.34, -0.34, 20, 14, t => lerpProf(prof, t), (t, vm, i, j) => (vm > 0.45 ? 0x5a8a1e : vm > -0.35 ? (hash(i, j) > 0.85 ? 0xf4ff8a : 0xc8e03a) : 0xff8a2a));
  eyes(T, 0.27, 0.05, 0.09, 0.03);
  // 大舌板（上下兩片，有一點厚度）
  for (const dy of [0, -0.012]) T.poly([[0.33, -0.06 + dy, 0.07], [0.52, -0.2 + dy, 0.09], [0.58, -0.28 + dy, 0], [0.52, -0.2 + dy, -0.09], [0.33, -0.06 + dy, -0.07]], dy ? 0x8fc4dc : 0xb8e0f0);
  ring(T, [0.5, -0.2, 0], [0, 0, 1], 0.014, 0.005, STEEL_D);
  treble(T, [0.08, -0.17, 0], 0.12, 0.007);
  treble(T, [-0.35, -0.02, 0], 0.12, 0.007, 1.0);
}
function buildSquidJig(T: Tris) {
  // 小透抽軟餌（布捲）：細長的布面透抽身體（粉紅／夜光條紋），前面三角小鰭，後面短觸腳，尾端一圈傘形針
  const prof = [[0, 0.02, 0.02], [0.12, 0.055, 0.055], [0.6, 0.06, 0.06], [0.9, 0.045, 0.045], [1, 0.03, 0.03]];
  body(T, 0.44, -0.22, 22, 10, t => lerpProf(prof, t), (t, vm, i) => (i % 4 < 2 ? (vm > 0.3 ? 0xff5f9a : 0xff8ab8) : (vm > 0.3 ? 0xf6f8d8 : 0xe2ffc4)));
  for (const s of [1, -1]) T.poly([[0.42, 0, s * 0.012], [0.3, 0.01, s * 0.1], [0.2, 0, s * 0.055]], 0xff9ac4);
  eyes(T, -0.12, 0.03, 0.05, 0.02, 0x60f0c0);
  ring(T, [0.47, 0, 0], [0, 0, 1], 0.015, 0.005, STEEL_D);
  // 短觸腳
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.2;
    line(T, [[-0.2, Math.sin(a) * 0.035, Math.cos(a) * 0.035], [-0.27, Math.sin(a) * 0.055, Math.cos(a) * 0.055], [-0.33, Math.sin(a) * 0.07 - 0.01, Math.cos(a) * 0.07]], 0.006, k % 2 ? 0xffb0cc : 0xf6f8d8);
  }
  // 尾端：鉤柄＋兩層傘形針
  line(T, [[-0.22, 0, 0], [-0.44, 0, 0]], 0.009, STEEL);
  for (const [x, n, L] of [[-0.41, 10, 0.06], [-0.45, 10, 0.05]] as [number, number, number][]) for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + (x < -0.43 ? 0.3 : 0), d: V = [0.45, Math.sin(a), Math.cos(a)];
    line(T, [[x, 0, 0], add([x, 0, 0], norm(d), L)], 0.004, 0xc0c8d0);
  }
}


function buildSunJig(T: Tris) {
  // 日光鐵板：寬葉片、稜面反光；背脊金黃、側面一格格鏡面銀、腹面橙金，頭上兩支輔助鉤
  const prof = [[0, 0.018, 0.01], [0.1, 0.1, 0.022], [0.4, 0.155, 0.026], [0.72, 0.13, 0.024], [0.94, 0.05, 0.014], [1, 0.016, 0.008]];
  body(T, 0.5, -0.5, 24, 10, t => lerpProf(prof, t), (t, vm, i, j) => {
    if (vm > 0.62) return hash(i, j) > 0.7 ? 0xfff2a0 : 0xf0c430;
    if (vm < -0.55) return hash(i, j) > 0.75 ? 0xffd080 : 0xe07020;
    // 側面鏡面：交替亮銀／淺金，像切出來的反光面
    const facet = (Math.floor(t * 8) + Math.floor((vm + 1) * 3)) % 2;
    return hash(i, j) > 0.82 ? 0xffffff : (facet ? 0xf0e8c8 : 0xd0d8e0);
  }, t => -0.025 * t * t);
  // 側面各一塊略凸的菱形反光片
  for (const s of [1, -1]) T.poly([[0.15, 0.04, s * 0.03], [0.0, 0.09, s * 0.032], [-0.15, 0.04, s * 0.028], [0.0, -0.02, s * 0.03]], 0xf8f4e0);
  eyes(T, 0.38, 0.02, 0.03, 0.024, 0xfff8d0);
  ring(T, [0.53, 0, 0], [0, 0, 1], 0.02, 0.006, STEEL_D);
  for (const s of [1, -1]) {
    line(T, [[0.55, 0, 0], [0.52, -0.06, s * 0.03], [0.46, -0.12, s * 0.05]], 0.006, 0xf0d878);
    hook(T, [0.46, -0.1, s * 0.05], [-0.5, -1, 0], [-1, 0.3, s * 0.4], 0.11, 0.008, GOLD);
  }
}

function buildGlowJig(T: Tris) {
  // 夜光鐵板：慢搖鐵板一樣的寬葉片，夜光漆淡綠白底帶亮點，頭上兩支輔助鉤
  const prof = [[0, 0.02, 0.012], [0.12, 0.1, 0.026], [0.45, 0.15, 0.03], [0.75, 0.14, 0.028], [0.95, 0.055, 0.016], [1, 0.02, 0.01]];
  body(T, 0.5, -0.5, 22, 10, t => lerpProf(prof, t), (t, vm, i, j) => (vm > 0.75 ? 0x2a5a8a : hash(i, j) > 0.8 ? 0xf4fff4 : vm < -0.5 ? 0xb8f0c8 : 0x9ae8b8), t => -0.03 * t * t);
  eyes(T, 0.38, 0.02, 0.03, 0.026, 0xf4fff0);
  ring(T, [0.53, 0, 0], [0, 0, 1], 0.02, 0.006, STEEL_D);
  for (const s of [1, -1]) {
    line(T, [[0.55, 0, 0], [0.52, -0.06, s * 0.03], [0.46, -0.12, s * 0.05]], 0.006, 0xd8f4e0);
    hook(T, [0.46, -0.1, s * 0.05], [-0.5, -1, 0], [-1, 0.3, s * 0.4], 0.11, 0.008);
  }
}
function buildFlyFish(T: Tris) {
  // 飛魚假餌：魚雷形藍背銀肚，兩片大大的透明藍胸鰭（像翅膀）往後張開，尾端一支大單鉤
  const prof = [[0, 0.01, 0.01], [0.08, 0.055, 0.05], [0.3, 0.07, 0.062], [0.75, 0.05, 0.045], [1, 0.015, 0.012]];
  body(T, 0.45, -0.4, 24, 12, t => lerpProf(prof, t), fishPaint(0x1e4a8e, 0xc8d6e4, 0xf4f6f8, 0xe4ecf3, 0.3));
  for (const s of [1, -1]) T.poly([[0.22, 0.01, s * 0.06], [0.05, 0.05, s * 0.3], [-0.2, 0.02, s * 0.34], [-0.12, 0, s * 0.08]], 0x7fb4e8);
  // 叉尾（下葉長）
  T.poly([[-0.4, 0, 0], [-0.55, 0.1, 0], [-0.5, 0, 0], [-0.6, -0.14, 0]], 0x2a5a96);
  eyes(T, 0.38, 0.02, 0.045, 0.024);
  line(T, [[0.47, 0, 0], [0.54, 0.01, 0]], 0.008, 0xdde4ea);
  hook(T, [-0.3, -0.05, 0], [-1, -0.3, 0], [0, -1, 0], 0.16, 0.01);
}
function buildSwimbait(T: Tris) {
  // 仿生大軟魚：真魚比例的軟身（橄欖綠背、銀側、細點，三道軟關節），身體微微 S 形擺動，尾端一片直立的大槳形尾，肚子下一組三本鉤
  const prof = [[0, 0.012, 0.01], [0.07, 0.075, 0.055], [0.3, 0.105, 0.07], [0.62, 0.085, 0.056], [0.86, 0.04, 0.028], [1, 0.026, 0.018]];
  const N = 28, pts: V[] = [];
  for (let i = 0; i <= N; i++) { const t = i / N; pts.push([0.42 - t * 0.78, -0.01 * Math.sin(t * Math.PI), 0.045 * Math.sin(t * Math.PI * 1.4 - 0.3) * t]); }
  tube(T, pts, t => lerpProf(prof, t), 14, (t, vm, i, j) => {
    if (i === 12 || i === 19) return vm > 0.4 ? 0x4a5c32 : vm > -0.45 ? 0xaab4b8 : 0xe2e4e2;
    if (vm > 0.4) return hash(i, j) > 0.85 ? 0x3a4a26 : 0x56693a;
    if (vm > -0.45) return hash(i, j) > 0.82 ? 0xf2f6f8 : vm > 0.1 ? 0xa8b4a8 : 0xbcc8cc;
    return 0xeef0ee;
  });
  // 鰓蓋紅線、眼
  for (const s of [1, -1]) T.tri([0.31, 0.07, s * 0.06], [0.28, -0.06, s * 0.062], [0.27, 0.0, s * 0.068], 0xc4503a);
  eyes(T, 0.36, 0.02, 0.045, 0.026, 0xe8c040);
  // 胸鰭、背鰭（軟膠）
  for (const s of [1, -1]) T.poly([[0.25, -0.03, s * 0.06], [0.17, -0.05, s * 0.11], [0.14, -0.03, s * 0.065]], 0xa8b4a0);
  T.poly([[0.12, 0.095, 0], [0.04, 0.15, 0], [-0.04, 0.09, 0]], 0x4a5a32);
  // 尾柄＋大槳形尾：直立的厚片，往側邊偏一點（游動中）
  const tl = pts[N], tz = tl[2];
  const pad: V[] = []; for (let k = 0; k <= 10; k++) { const a = -Math.PI / 2 + (k / 10) * Math.PI; pad.push([tl[0] - 0.06 - Math.cos(a) * 0.045, Math.sin(a) * 0.085, tz + 0.015]); }
  for (const dz of [0.006, -0.006]) {
    const fan: V[] = [[tl[0] + 0.01, 0, tz + dz], ...pad.map(p => [p[0], p[1], p[2] + dz] as V)];
    T.poly(fan, dz > 0 ? 0x56693a : 0x4a5c32);
  }
  ring(T, [0.4, 0.065, 0], [0, 0, 1], 0.016, 0.005, STEEL_D);
  treble(T, [0.1, -0.11, 0], 0.13, 0.008);
}
function buildMackerel(T: Tris) {
  // 整尾鯖魚餌：一整條鯖魚，綠藍背上黑色波浪虎紋、銀白肚，叉尾，大鉤從頭穿出
  const prof = [[0, 0.01, 0.008], [0.08, 0.06, 0.045], [0.32, 0.085, 0.06], [0.75, 0.05, 0.035], [0.92, 0.018, 0.014], [1, 0.012, 0.01]];
  body(T, 0.45, -0.38, 26, 12, t => lerpProf(prof, t), (t, vm) => (vm > 0.15 ? (Math.sin(t * 60 + vm * 8) > 0.45 ? 0x1a2a2a : 0x2e7a78) : vm > -0.3 ? 0xc8d4dc : 0xf2f4f4));
  T.poly([[-0.37, 0, 0], [-0.5, 0.11, 0], [-0.45, 0, 0], [-0.5, -0.11, 0]], 0x3a5a60);
  eyes(T, 0.38, 0.02, 0.04, 0.02, 0xe8e8d8);
  hook(T, [0.36, 0.07, 0], [0.2, 1, 0], [1, 0, 0], 0.14, 0.011);
}

const BUILD: Record<TackleKey, (T: Tris) => void> = {
  oyster: buildOyster, shrimp: buildShrimp, worm: buildWorm, squid: buildSquidStrip,
  minnow: buildMinnow, jig: buildJig, soft: buildSoft, popper: buildPopper,
  stickbait: buildStickbait, trollskirt: buildTrollSkirt, slowjig: buildSlowJig, egi: buildEgi,
  vib: buildVib, tairubber: buildTaiRubber, deepcrank: buildDeepCrank, squidjig: buildSquidJig,
  mackerel: buildMackerel, glowjig: buildGlowJig, flyfish: buildFlyFish, sunjig: buildSunJig, swimbait: buildSwimbait,
};

/** 產生一個釣具的幾何（置中、最長邊＝1）；不認得的 key 回 null */
export function buildTackleGeometry(k: string): THREE.BufferGeometry | null {
  const fn = (BUILD as Record<string, ((T: Tris) => void) | undefined>)[k]; if (!fn) return null;
  const T = new Tris(); fn(T);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(T.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(T.col, 3));
  g.computeBoundingBox();
  const bb = g.boundingBox!, c = bb.getCenter(new THREE.Vector3()), s = bb.getSize(new THREE.Vector3());
  const m = Math.max(s.x, s.y, s.z) || 1;
  g.translate(-c.x, -c.y, -c.z); g.scale(1 / m, 1 / m, 1 / m);
  g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

const cache = new Map<string, THREE.BufferGeometry>();
export function tackleGeometry(k: string) { let g = cache.get(k); if (!g) { const n = buildTackleGeometry(k); if (!n) return null; g = n; cache.set(k, g); } return g; }
export function disposeTackleGeometries() { for (const g of cache.values()) g.dispose(); cache.clear(); }
