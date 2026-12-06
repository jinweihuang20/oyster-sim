/**
 * 蚵仔圖鑑 3D：每一種蚵都是程式產生的一個 mesh（頂點色、平面著色，同魚類模型的做法）。
 * 座標：殼平躺在 XZ 平面，Y 朝上；鏡頭從 +Z 斜上方看，所以「臉的上方」＝ -Z、右邊＝ +X。
 * 組成：
 * - 外形：每種形狀先畫一圈輪廓（橢圓、愛心、台灣、方塊、夾腳拖…），換成以中心為原點的極座標半徑表。
 * - 上殼／下殼：極座標網格（一圈一圈），有放射肋、一層一層的生長紋、殼緣波浪，頂點色分帶、斑點。
 * - 表情與特徵：眼睛（凸起的白眼＋瞳孔）、眉毛、嘴巴是貼著殼面、微微凸起的線條；藤壺、帽子、海草鬍子、
 *   皇冠鋸齒、第二顆殼、擠出來的肉、打開的殼、夾腳拖帶子、沙粒…都用小幾何組起來。
 * 幾何分兩組材質：0＝殼（一般／亮面／玻璃／霓虹），1＝五官與配件（一般霧面）。
 * 正規化：最長邊＝1、置中。
 */
import * as THREE from 'three';
import { OY_BY_ID, type OyFace, type OyModelSpec, type OyShape } from './oyKinds';

export type V3 = [number, number, number];
const _c = new THREE.Color(), _c2 = new THREE.Color();
export function mix(a: number, b: number, k: number) { _c.setHex(a); _c2.setHex(b); _c.lerp(_c2, Math.max(0, Math.min(1, k))); return _c.getHex(); }
export function hash(a: number, b: number, c = 0) { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const TAU = Math.PI * 2;

/** 兩組三角形（殼／配件）；可套一個變換矩陣（第二顆殼、打開的上蓋用） */
export class Buf {
  pos: number[][] = [[], []]; col: number[][] = [[], []];
  g = 0; xf: THREE.Matrix4 | null = null;
  private v = new THREE.Vector3();
  private put(p: V3) {
    if (this.xf) { this.v.set(p[0], p[1], p[2]).applyMatrix4(this.xf); this.pos[this.g].push(this.v.x, this.v.y, this.v.z); }
    else this.pos[this.g].push(p[0], p[1], p[2]);
  }
  tri(a: V3, b: V3, c: V3, hex: number) {
    this.put(a); this.put(b); this.put(c);
    _c.setHex(hex);
    for (let i = 0; i < 3; i++) this.col[this.g].push(_c.r, _c.g, _c.b);
  }
  quad(a: V3, b: V3, c: V3, d: V3, hex: number) { this.tri(a, b, c, hex); this.tri(a, c, d, hex); }
}

// ---------- 外形輪廓 ----------
/** 台灣本島輪廓（經度, 緯度），順時針；粗略但看得出來 */
const TAIWAN: [number, number][] = [
  [121.56, 25.3], [121.75, 25.15], [121.93, 25.02], [121.85, 24.75], [121.86, 24.45], [121.7, 24.2], [121.62, 24.0],
  [121.48, 23.6], [121.38, 23.25], [121.18, 22.82], [121.0, 22.55], [120.9, 22.25], [120.85, 21.92], [120.72, 21.95],
  [120.62, 22.3], [120.4, 22.5], [120.28, 22.62], [120.15, 22.9], [120.08, 23.1], [120.12, 23.45], [120.2, 23.8],
  [120.32, 24.08], [120.5, 24.35], [120.7, 24.6], [120.9, 24.8], [121.05, 25.03], [121.25, 25.13], [121.42, 25.22],
];
export function outline(shape: OyShape): [number, number][] {
  const out: [number, number][] = [];
  const N = 480;
  if (shape === 'taiwan') {
    for (const [lo, la] of TAIWAN) out.push([(lo - 121) * 1.1, -(la - 23.6)]);
    return out;
  }
  for (let i = 0; i < N; i++) {
    const t = (i / N) * TAU, c = Math.cos(t), s = Math.sin(t);
    switch (shape) {
      case 'oval': out.push([0.5 * c, 0.34 * s * (0.7 + 0.3 * (1 + c) / 2)]); break;
      case 'thin': out.push([0.5 * c, 0.24 * s * (0.68 + 0.32 * (1 + c) / 2)]); break;
      case 'long': out.push([0.5 * c, 0.2 * s * (0.6 + 0.4 * (1 + c) / 2)]); break;
      case 'round': out.push([0.5 * c, 0.47 * s]); break;
      case 'square': out.push([0.5 * Math.sign(c) * Math.pow(Math.abs(c), 0.32), 0.45 * Math.sign(s) * Math.pow(Math.abs(s), 0.32)]); break;
      case 'heart': {
        const hx = 16 * Math.pow(s, 3), hy = 13 * c - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
        out.push([hx / 34, -hy / 34]); break;
      }
      case 'flipflop': {
        // 腳尖在上（-Z）、腳跟在下，中間腰身縮一點
        const L = -c, hw = (0.19 + 0.07 * (L + 1) / 2) * (1 - 0.24 * Math.exp(-((L + 0.05) ** 2) / 0.08));
        out.push([hw * s, -0.5 * L]); break;
      }
    }
  }
  return out;
}
/** 輪廓 → 以外框中心為原點、每個角度的半徑（射線打輪廓，取最遠交點） */
export function radiusTable(pts: [number, number][], K: number): { R: Float64Array; cx: number; cz: number } {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const R = new Float64Array(K);
  for (let k = 0; k < K; k++) {
    const a = (k / K) * TAU, dx = Math.cos(a), dz = Math.sin(a);
    let best = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      const ex = q[0] - p[0], ez = q[1] - p[1], px = p[0] - cx, pz = p[1] - cz;
      const den = dx * ez - dz * ex; if (Math.abs(den) < 1e-12) continue;
      const t = (px * ez - pz * ex) / den, s = (px * dz - pz * dx) / den;
      if (t > 0 && s >= 0 && s <= 1 && t > best) best = t;
    }
    R[k] = best || 0.3;
  }
  // 輕微平滑（避免台灣、方塊的尖角太碎）
  const S = new Float64Array(K);
  for (let k = 0; k < K; k++) S[k] = (R[(k + K - 1) % K] + 2 * R[k] + R[(k + 1) % K]) / 4;
  return { R: S, cx, cz };
}

// ---------- 殼面 ----------
export type Shell = {
  /** 角度 → 輪廓半徑 */
  rAt: (a: number) => number;
  seam: (a: number) => number;
  top: (u: number, a: number) => number;
  bot: (u: number, a: number) => number;
  /** 打開的殼：下殼內面 */
  inner: (u: number, a: number) => number;
  H: number; Hb: number;
};
function makeShell(sp: OyModelSpec): Shell {
  const K = 360;
  const { R, cx, cz } = radiusTable(outline(sp.shape), K);
  // 外形不規則（天然蚵仔的殼緣歪歪的；台灣、愛心、方塊、夾腳拖保持好認）
  const keep = sp.shape === 'taiwan' || sp.shape === 'heart' || sp.shape === 'square' || sp.shape === 'flipflop';
  const irr = keep ? 0.012 : 0.05;
  const ph = [hash(sp.seed, 1), hash(sp.seed, 2), hash(sp.seed, 3), hash(sp.seed, 4)].map(h => h * TAU);
  const wob = (a: number) => 1 + irr * (Math.sin(2 * a + ph[0]) * 0.6 + Math.sin(3 * a + ph[1]) * 0.8 + Math.sin(5 * a + ph[2]) * 0.4 + Math.sin(9 * a + ph[3]) * 0.25);
  void cx; void cz;
  const rAt = (a: number) => {
    let t = ((a % TAU) + TAU) % TAU / TAU * K;
    const i = Math.floor(t) % K; t -= Math.floor(t);
    return (R[i] * (1 - t) + R[(i + 1) % K] * t) * wob(a);
  };
  const puff = sp.puff ?? 1, ribs = sp.ribs ?? 14, rings = sp.rings ?? 6, frill = sp.frill ?? 1;
  const big = sp.feat?.includes('bigRings') ? 2 : 1;
  const rock = sp.feat?.includes('rock');
  const H = 0.12 * puff, Hb = 0.15 * puff;
  const seam = (a: number) => 0.016 * frill * (Math.sin(ribs > 0 ? ribs * a : 11 * a) * 0.7 + Math.sin(5 * a + ph[1]) * 0.5);
  const ribP = (a: number) => (ribs > 0 ? 0.5 + 0.5 * Math.sin(ribs * a + 0.6 * Math.sin(3 * a + ph[0])) : 0.5);
  const noise = (u: number, a: number) => Math.sin(u * 23 + a * 7 + ph[2]) * Math.sin(u * 11 - a * 13 + ph[3]) + 0.5 * Math.sin(u * 41 + a * 19);
  const top = (u: number, a: number) => {
    const fr = (u * rings + 0.25 * Math.sin(2 * a + ph[2])) % 1;
    const lam = 0.008 * big * u * fr * (1 - Math.pow(u, 6));
    let y = seam(a) * u * u * u + H * Math.pow(Math.max(0, 1 - u * u), 0.55) + 0.012 * Math.pow(u, 1.3) * (1 - Math.pow(u, 6)) * ribP(a) - lam;
    if (rock) y += 0.012 * noise(u, a) * u * (1 - Math.pow(u, 4));
    return y;
  };
  const bot = (u: number, a: number) => {
    let y = seam(a) * u * u * u - Hb * Math.pow(Math.max(0, 1 - u * u), 0.7) - 0.01 * Math.pow(u, 1.4) * (1 - Math.pow(u, 6)) * ribP(a + 0.3);
    if (rock) y -= 0.01 * noise(u + 0.3, a) * u * (1 - Math.pow(u, 4));
    return y;
  };
  const inner = (u: number, a: number) => seam(a) * u * u * u - Hb * 0.72 * Math.pow(Math.max(0, 1 - u * u), 0.7) + 0.004;
  return { rAt, seam, top, bot, inner, H, Hb };
}

type Surf = 'top' | 'inner';
export type Ctx = { b: Buf; sh: Shell; sp: OyModelSpec; lo: boolean;
  /** 臉的上方（XZ 平面上的方向）與右方 */
  up: [number, number]; right: [number, number] };

/** 殼面上一點（x,z）→ 位置與法線 */
export function surfAt(sh: Shell, x: number, z: number, which: Surf): { p: V3; n: V3 } {
  const f = (xx: number, zz: number) => {
    const a = Math.atan2(zz, xx), r = Math.hypot(xx, zz), u = clamp(r / sh.rAt(a), 0, 0.985);
    return which === 'top' ? sh.top(u, a) : sh.inner(u, a);
  };
  const y = f(x, z), e = 0.004;
  const dx = (f(x + e, z) - f(x - e, z)) / (2 * e), dz = (f(x, z + e) - f(x, z - e)) / (2 * e);
  const n = new THREE.Vector3(-dx, 1, -dz).normalize();
  return { p: [x, y, z], n: [n.x, n.y, n.z] };
}

// ---------- 殼 ----------
function buildValves(c: Ctx, opts: { openTop?: boolean } = {}) {
  const { b, sh, sp, lo } = c;
  const NT = lo ? 40 : 72, NU = lo ? 9 : 16;
  const [cL, cD, cR] = sp.col;
  const neon = sp.mat === 'neon', glass = sp.mat === 'glass';
  const rock = sp.feat?.includes('rock'), sand = sp.feat?.includes('sand'), moon = sp.feat?.includes('moonRim');
  const rings = sp.rings ?? 6;
  const P = (u: number, a: number, y: (u: number, a: number) => number): V3 => { const r = sh.rAt(a) * u; return [Math.cos(a) * r, y(u, a), Math.sin(a) * r]; };
  const us = (i: number) => Math.pow(i / NU, 0.85);
  // 上殼
  const topCol = (i: number, j: number, u: number, a: number) => {
    if (neon) return [cL, cD, cR][(i + Math.floor(j / (NT / 6))) % 3];
    const band = Math.floor(u * rings + 0.25 * Math.sin(2 * a + sp.seed)) % 2;
    let col = mix(cL, cD, band ? 0.42 : 0.12);
    if (u < 0.2) col = mix(col, cD, 0.5);
    if (i === NU - 1) col = mix(cR, cD, 0.15);
    const h = hash(i * 131 + sp.seed, j);
    if (!glass && h < 0.035) col = mix(col, cD, 0.45);
    else if (h > 0.96) col = mix(col, cR, 0.35);
    if (rock) col = mix(col, [0x7c776c, 0x9a958a, 0x666258, 0xaaa59a][Math.floor(h * 4)], 0.55);
    if (sand) col = mix(col, 0xe2cc98, h * 0.5);
    if (moon && u > 0.7 && u < 0.84) col = mix(col, 0xfffbe2, 0.8);
    return col;
  };
  const botCol = (i: number, j: number) => {
    if (neon) return [cR, cL, cD][(i + j) % 3];
    const h = hash(i * 71 + sp.seed, j, 9);
    let col = mix(cD, cL, 0.3 + 0.25 * (i % 2));
    if (i === NU - 1) col = mix(cR, 0x8a6a86, 0.35);
    if (h < 0.1) col = mix(col, 0x3a3430, 0.4);
    if (rock) col = mix(col, 0x6a665e, 0.5);
    return col;
  };
  const nacre = (i: number, j: number) => mix(0xf4f0f6, 0xc9b8da, hash(i, j, 3) * 0.55 + (i === NU - 1 ? 0.4 : 0));
  // 打開的上蓋：繞殼頂（-X 端）的軸往上掀
  const hingeX = -sh.rAt(Math.PI) * 0.92;
  const openXf = opts.openTop ? new THREE.Matrix4().makeTranslation(hingeX, sh.seam(Math.PI), 0)
    .multiply(new THREE.Matrix4().makeRotationZ(1.15)).multiply(new THREE.Matrix4().makeTranslation(-hingeX, -sh.seam(Math.PI), 0)) : null;
  const prevXf = b.xf;
  const xf = (m: THREE.Matrix4 | null) => { b.xf = m ? (prevXf ? prevXf.clone().multiply(m) : m) : prevXf; };
  b.g = 0;
  xf(openXf);
  for (let i = 0; i < NU; i++) for (let j = 0; j < NT; j++) {
    const u0 = us(i), u1 = us(i + 1), a0 = (j / NT) * TAU, a1 = ((j + 1) / NT) * TAU;
    const col = topCol(i, j, (u0 + u1) / 2, (a0 + a1) / 2);
    b.quad(P(u0, a0, sh.top), P(u0, a1, sh.top), P(u1, a1, sh.top), P(u1, a0, sh.top), col);
    if (opts.openTop) {
      const inT = (u: number, a: number) => sh.top(u, a) - 0.006 - 0.02 * (1 - u * u);
      b.quad(P(u0, a0, inT), P(u1, a0, inT), P(u1, a1, inT), P(u0, a1, inT), nacre(i, j));
    }
  }
  xf(null);
  // 下殼（外面）
  for (let i = 0; i < NU; i++) for (let j = 0; j < NT; j++) {
    const u0 = us(i), u1 = us(i + 1), a0 = (j / NT) * TAU, a1 = ((j + 1) / NT) * TAU;
    b.quad(P(u0, a0, sh.bot), P(u1, a0, sh.bot), P(u1, a1, sh.bot), P(u0, a1, sh.bot), botCol(i, j));
    if (opts.openTop) {
      // 下殼內面：珍珠層＋閉殼肌痕（深紫色一塊）
      const um = (u0 + u1) / 2, am = (a0 + a1) / 2;
      const scar = Math.hypot(Math.cos(am) * um - 0.15, Math.sin(am) * um + 0.1) < 0.12;
      b.quad(P(u0, a0, sh.inner), P(u0, a1, sh.inner), P(u1, a1, sh.inner), P(u1, a0, sh.inner), scar ? 0x7a5a86 : nacre(i, j));
    }
  }
  // 殼緣：上殼邊和下殼邊之間的一圈薄邊（看得出兩片殼）
  for (let j = 0; j < NT; j++) {
    const a0 = (j / NT) * TAU, a1 = ((j + 1) / NT) * TAU;
    const r0 = sh.rAt(a0), r1 = sh.rAt(a1), s0 = sh.seam(a0), s1 = sh.seam(a1);
    const e: V3[] = [[Math.cos(a0) * r0, s0 + 0.004, Math.sin(a0) * r0], [Math.cos(a1) * r1, s1 + 0.004, Math.sin(a1) * r1],
      [Math.cos(a1) * r1 * 1.01, s1 - 0.004, Math.sin(a1) * r1 * 1.01], [Math.cos(a0) * r0 * 1.01, s0 - 0.004, Math.sin(a0) * r0 * 1.01]];
    if (!opts.openTop) b.quad(e[0], e[1], e[2], e[3], neon ? cR : mix(cD, 0x4a3a48, 0.5));
  }
  b.g = 1;
}

// ---------- 小幾何 ----------
export function cone(b: Buf, p: V3, n: V3, r0: number, r1: number, h: number, colA: number, colB: number, top: number, seg = 8) {
  const N = new THREE.Vector3(...n).normalize();
  const T = new THREE.Vector3(1, 0, 0); if (Math.abs(N.x) > 0.9) T.set(0, 0, 1);
  const U = new THREE.Vector3().crossVectors(N, T).normalize(); T.crossVectors(U, N).normalize();
  const at = (r: number, a: number, y: number): V3 => [p[0] + (T.x * Math.cos(a) + U.x * Math.sin(a)) * r + N.x * y, p[1] + (T.y * Math.cos(a) + U.y * Math.sin(a)) * r + N.y * y, p[2] + (T.z * Math.cos(a) + U.z * Math.sin(a)) * r + N.z * y];
  const c: V3 = [p[0] + N.x * h * 0.7, p[1] + N.y * h * 0.7, p[2] + N.z * h * 0.7];
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * TAU, a1 = ((k + 1) / seg) * TAU;
    b.quad(at(r0, a0, -0.003), at(r0, a1, -0.003), at(r1, a1, h), at(r1, a0, h), k % 2 ? colA : colB);
    b.tri(at(r1, a0, h), at(r1, a1, h), c, top);
  }
}
export function blob(b: Buf, p: V3, rx: number, ry: number, rz: number, col: (k: number) => number, detail = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const a = g.attributes.position;
  for (let i = 0; i < a.count; i += 3) {
    const v = (k: number): V3 => [p[0] + a.getX(k) * rx, p[1] + a.getY(k) * ry, p[2] + a.getZ(k) * rz];
    b.tri(v(i), v(i + 1), v(i + 2), col(i / 3));
  }
  g.dispose();
}
/** 管子（沿 3D 點），截面 6 邊 */
export function tube(b: Buf, pts: V3[], rad: (t: number) => number, col: (k: number) => number, seg = 6) {
  const V = pts.map(p => new THREE.Vector3(...p));
  const rings: V3[][] = [];
  let prevN = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < V.length; i++) {
    const t = new THREE.Vector3().subVectors(V[Math.min(V.length - 1, i + 1)], V[Math.max(0, i - 1)]).normalize();
    let n = prevN.clone().sub(t.clone().multiplyScalar(prevN.dot(t))); if (n.lengthSq() < 1e-6) n = new THREE.Vector3(1, 0, 0); n.normalize(); prevN = n;
    const bb = new THREE.Vector3().crossVectors(t, n);
    const r = rad(i / (V.length - 1)), ring: V3[] = [];
    for (let k = 0; k < seg; k++) { const a = (k / seg) * TAU; const q = V[i].clone().addScaledVector(n, Math.cos(a) * r).addScaledVector(bb, Math.sin(a) * r); ring.push([q.x, q.y, q.z]); }
    rings.push(ring);
  }
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < seg; k++) {
    const k2 = (k + 1) % seg; b.quad(rings[i][k], rings[i + 1][k], rings[i + 1][k2], rings[i][k2], col(i * seg + k));
  }
  // 兩端封口
  for (const [ri, flip] of [[0, true], [rings.length - 1, false]] as const) {
    const c = V[ri]; for (let k = 0; k < seg; k++) { const k2 = (k + 1) % seg; const a = rings[ri][k], d = rings[ri][k2]; if (flip) b.tri([c.x, c.y, c.z], d, a, col(0)); else b.tri([c.x, c.y, c.z], a, d, col(0)); }
  }
}

// ---------- 五官（畫在殼面上、微微凸起） ----------
export function face(c: Ctx, cx: number, cz: number, sc: number, which: Surf) {
  const { b, sh } = c;
  const toW = (fx: number, fy: number) => [cx + (fx * c.right[0] + fy * c.up[0]) * sc, cz + (fx * c.right[1] + fy * c.up[1]) * sc] as [number, number];
  const on = (fx: number, fy: number, lift: number): V3 => { const [x, z] = toW(fx, fy); const s = surfAt(sh, x, z, which); return [s.p[0] + s.n[0] * lift, s.p[1] + s.n[1] * lift, s.p[2] + s.n[2] * lift]; };
  /** 凸起的圓（中心較高）；rx／ry 是臉座標 */
  const dome = (fx: number, fy: number, rx: number, ry: number, hex: number, lift: number, bulge: number, seg = 14, a0 = 0, a1 = TAU) => {
    const ctr = on(fx, fy, lift + bulge);
    for (let k = 0; k < seg; k++) {
      const t0 = a0 + (a1 - a0) * (k / seg), t1 = a0 + (a1 - a0) * ((k + 1) / seg);
      const m0 = on(fx + Math.cos(t0) * rx * 0.6, fy + Math.sin(t0) * ry * 0.6, lift + bulge * 0.7);
      const m1 = on(fx + Math.cos(t1) * rx * 0.6, fy + Math.sin(t1) * ry * 0.6, lift + bulge * 0.7);
      const o0 = on(fx + Math.cos(t0) * rx, fy + Math.sin(t0) * ry, lift);
      const o1 = on(fx + Math.cos(t1) * rx, fy + Math.sin(t1) * ry, lift);
      b.tri(ctr, m0, m1, hex); b.quad(m0, o0, o1, m1, hex);
    }
  };
  /** 凸起的線條（眉毛、嘴巴、黑線）：上面一條帶子＋兩側斜面 */
  const stroke = (pts: [number, number][], w: number, hex: number, h = 0.006) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      const L = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / L * w / 2, ny = (x1 - x0) / L * w / 2;
      const tA = on(x0 + nx * 0.6, y0 + ny * 0.6, h), tB = on(x1 + nx * 0.6, y1 + ny * 0.6, h), tC = on(x1 - nx * 0.6, y1 - ny * 0.6, h), tD = on(x0 - nx * 0.6, y0 - ny * 0.6, h);
      const bA = on(x0 + nx, y0 + ny, 0.001), bB = on(x1 + nx, y1 + ny, 0.001), bC = on(x1 - nx, y1 - ny, 0.001), bD = on(x0 - nx, y0 - ny, 0.001);
      b.quad(tA, tB, tC, tD, hex); b.quad(bA, bB, tB, tA, hex); b.quad(tD, tC, bC, bD, hex);
      if (i === 0) b.quad(bD, tD, tA, bA, hex);
      if (i === pts.length - 2) b.quad(bB, bC, tC, tB, hex);
    }
  };
  const arc = (fx: number, fy: number, rx: number, ry: number, a0: number, a1: number, n = 10): [number, number][] =>
    Array.from({ length: n + 1 }, (_, i) => { const t = a0 + (a1 - a0) * (i / n); return [fx + Math.cos(t) * rx, fy + Math.sin(t) * ry]; });
  const INK = 0x1c1816, WHITE = 0xfbfaf6, LID = mix(c.sp.col[0], c.sp.col[1], 0.3);
  const eyeY = 0.05, eyeX = 0.1;
  const whites = (r = 0.048) => { for (const s of [-1, 1]) dome(s * eyeX, eyeY, r, r, WHITE, 0.002, 0.012); };
  const pupils = (dx: number, dy: number, r = 0.022) => { for (const s of [-1, 1]) dome(s * eyeX + dx, eyeY + dy, r, r, INK, 0.012, 0.008, 10); };
  const dots = (r = 0.026) => { for (const s of [-1, 1]) dome(s * eyeX, eyeY, r, r * 1.1, INK, 0.002, 0.01, 10); };
  const happyEyes = () => { for (const s of [-1, 1]) stroke(arc(s * eyeX, eyeY - 0.015, 0.04, 0.035, 0.15, Math.PI - 0.15, 8), 0.018, INK); };
  const mouthY = -0.08;
  const f: OyFace = c.sp.face ?? 'none';
  switch (f) {
    case 'none': break;
    case 'meh': dots(); stroke([[-0.05, mouthY], [0.05, mouthY]], 0.016, INK); break;
    case 'crooked': dots(); stroke([[-0.08, mouthY + 0.02], [-0.03, mouthY - 0.005], [0.01, mouthY + 0.005], [0.06, mouthY - 0.02], [0.09, mouthY - 0.035]], 0.017, INK); break;
    case 'frownLines':
      whites(0.04); pupils(0, -0.012, 0.02);
      for (let k = 0; k < 4; k++) stroke([[-0.09 + k * 0.06, 0.2], [-0.09 + k * 0.06 + 0.004, 0.12]], 0.014, 0x0a0908, 0.008);
      stroke(arc(0, mouthY - 0.05, 0.06, 0.03, 0.3, Math.PI - 0.3, 8), 0.016, INK); break;
    case 'eyeRoll':
      whites(0.058); pupils(0, 0.034, 0.018);
      stroke([[-0.05, mouthY], [0.05, mouthY - 0.006]], 0.015, INK); break;
    case 'sleepy':
      whites(0.045);
      for (const s of [-1, 1]) { dome(s * eyeX, eyeY + 0.006, 0.05, 0.03, LID, 0.004, 0.016, 12, 0, Math.PI); dome(s * eyeX, eyeY - 0.022, 0.016, 0.014, INK, 0.012, 0.006, 8); }
      for (const s of [-1, 1]) stroke([[s * eyeX - 0.05, eyeY + 0.004], [s * eyeX + 0.05, eyeY + 0.004]], 0.012, INK, 0.02);
      dome(0, mouthY, 0.018, 0.012, INK, 0.002, 0.004, 8); break;
    case 'grumpy':
      dots(0.022);
      for (const s of [-1, 1]) stroke([[s * 0.16, eyeY + 0.07], [s * 0.05, eyeY + 0.035]], 0.022, INK);
      stroke(arc(0, mouthY - 0.06, 0.08, 0.05, 0.35, Math.PI - 0.35, 10), 0.018, INK); break;
    case 'smile':
      happyEyes();
      stroke(arc(0, mouthY + 0.03, 0.09, 0.07, Math.PI + 0.25, TAU - 0.25, 12), 0.02, INK);
      break;
    case 'surprised':
      whites(0.055); pupils(0, 0, 0.016);
      for (const s of [-1, 1]) stroke(arc(s * eyeX, eyeY + 0.06, 0.05, 0.025, 0.3, Math.PI - 0.3, 6), 0.014, INK);
      stroke(arc(0, mouthY - 0.01, 0.032, 0.04, 0, TAU, 14), 0.016, INK); dome(0, mouthY - 0.01, 0.024, 0.032, 0x4a2a2a, 0.001, 0.002, 10); break;
    case 'browRaise':
      whites(0.042); pupils(0.012, 0, 0.02);
      stroke(arc(-eyeX, eyeY + 0.07, 0.06, 0.05, 0.2, Math.PI - 0.2, 8), 0.03, INK, 0.01);
      stroke([[eyeX - 0.06, eyeY + 0.055], [eyeX + 0.06, eyeY + 0.06]], 0.03, INK, 0.01);
      stroke([[-0.04, mouthY], [0.03, mouthY], [0.07, mouthY + 0.02]], 0.016, INK); break;
    case 'shy':
      whites(0.04); pupils(0.012, -0.018, 0.018);
      stroke([[-0.04, mouthY], [-0.02, mouthY + 0.01], [0, mouthY], [0.02, mouthY + 0.01], [0.04, mouthY]], 0.012, INK); break;
    case 'stern':
      for (const s of [-1, 1]) { dome(s * eyeX, eyeY - 0.01, 0.045, 0.024, WHITE, 0.002, 0.008, 12); dome(s * eyeX, eyeY - 0.012, 0.016, 0.016, INK, 0.01, 0.005, 8); }
      for (const s of [-1, 1]) stroke([[s * 0.16, eyeY + 0.04], [s * 0.04, eyeY + 0.015]], 0.03, INK, 0.01);
      stroke([[-0.06, mouthY], [0.06, mouthY]], 0.02, INK); break;
    case 'dizzy':
      whites(0.05);
      for (const s of [-1, 1]) { for (let k = 0; k < 3; k++) stroke(arc(s * eyeX, eyeY, 0.012 + k * 0.012, 0.012 + k * 0.012, k * 0.6, k * 0.6 + TAU * 0.85, 10), 0.007, 0x2a5a2a, 0.014); }
      stroke([[-0.07, mouthY], [-0.035, mouthY + 0.015], [0, mouthY], [0.035, mouthY + 0.015], [0.07, mouthY]], 0.014, INK); break;
    case 'proud':
      for (const s of [-1, 1]) stroke(arc(s * eyeX, eyeY - 0.03, 0.04, 0.03, 0.2, Math.PI - 0.2, 8), 0.016, INK);
      stroke(arc(0.01, mouthY + 0.02, 0.07, 0.04, Math.PI + 0.35, TAU - 0.1, 10), 0.017, INK); break;
  }
  if (c.sp.feat?.includes('blush')) for (const s of [-1, 1]) dome(s * 0.17, -0.02, 0.04, 0.025, 0xf08a96, 0.002, 0.004, 12);
  return { on, dome, stroke };
}

// ---------- 組一顆 ----------
function buildInto(b: Buf, sp: OyModelSpec, lo: boolean, opts: { face?: boolean } = {}) {
  const sh = makeShell(sp);
  const feat = new Set(sp.feat ?? []);
  const standing = feat.has('standing');
  const c: Ctx = { b, sh, sp, lo, up: standing ? [1, 0] : [0, -1], right: standing ? [0, 1] : [1, 0] };
  const open = feat.has('open');
  buildValves(c, { openTop: open });
  b.g = 1;
  const topAt = (x: number, z: number) => surfAt(sh, x, z, 'top');
  const R = (a: number) => sh.rAt(a);
  const faceScale = Math.min(1.2, Math.max(0.7, Math.min(R(Math.PI / 2), R(-Math.PI / 2)) / 0.3));
  if (open) {
    // 空殼：臉在下殼裡面瞪著你
    if (opts.face !== false) face(c, 0.1, 0.02, faceScale * 0.9, 'inner');
  } else if (opts.face !== false) {
    face(c, standing ? 0.04 : 0, standing ? 0 : 0.01, faceScale, 'top');
  }
  // 藤壺
  if (feat.has('barnacles')) {
    const n = sp.basin && sp.basin > 1.5 ? 10 : sp.face ? 6 : 9;
    for (let k = 0; k < n; k++) {
      const a = hash(sp.seed, k, 1) * TAU, u = sp.face ? 0.68 + hash(sp.seed, k, 2) * 0.22 : 0.25 + hash(sp.seed, k, 2) * 0.6;
      const r = R(a) * u, s = topAt(Math.cos(a) * r, Math.sin(a) * r), sz = 0.028 + hash(sp.seed, k, 3) * 0.022;
      cone(b, s.p, s.n, sz, sz * 0.55, sz * 0.9, 0xe6e1d6, 0xc9c2b4, 0x3a3230, lo ? 6 : 8);
    }
  }
  // 帽子：頭上一片藤壺＋帽沿
  if (feat.has('hat')) {
    const s = topAt(0.02, -0.17 * faceScale);
    const n: V3 = [s.n[0] + 0.25, s.n[1], s.n[2] - 0.2];
    cone(b, [s.p[0], s.p[1] + 0.004, s.p[2]], n, 0.15, 0.14, 0.01, 0xe4ded0, 0xd6cfc0, 0xe4ded0, 16);
    cone(b, [s.p[0], s.p[1] + 0.012, s.p[2]], n, 0.09, 0.06, 0.1, 0xece6da, 0xcfc8ba, 0x2e2826, 12);
    cone(b, [s.p[0], s.p[1] + 0.014, s.p[2]], n, 0.093, 0.09, 0.025, 0x2a6ad8, 0x2560c4, 0x2a6ad8, 12);
  }
  // 皇冠：殼緣一圈金色鋸齒，還鑲寶石
  if (feat.has('crown')) {
    const N = 16;
    for (let k = 0; k < N; k++) {
      const a0 = (k / N) * TAU, a1 = ((k + 1) / N) * TAU, am = (a0 + a1) / 2;
      const p = (a: number, u: number, dy: number): V3 => { const r = R(a) * u; return [Math.cos(a) * r, sh.top(Math.min(0.985, u), a) + dy, Math.sin(a) * r]; };
      const tip: V3 = (() => { const r = R(am) * 0.99; return [Math.cos(am) * r, sh.top(0.95, am) + 0.075, Math.sin(am) * r]; })();
      const gold = k % 2 ? 0xf0c030 : 0xd8a420;
      b.tri(p(a0, 0.95, 0.002), p(a1, 0.95, 0.002), tip, gold);
      b.tri(p(a1, 0.86, 0.004), p(a0, 0.86, 0.004), tip, mix(gold, 0x7a5a10, 0.35));
      b.tri(p(a0, 0.86, 0.004), p(a0, 0.95, 0.002), tip, mix(gold, 0xffffff, 0.15));
      b.tri(p(a1, 0.95, 0.002), p(a1, 0.86, 0.004), tip, mix(gold, 0x7a5a10, 0.2));
      if (k % 4 === 0) blob(b, p(am, 0.9, 0.012), 0.014, 0.014, 0.014, () => (k % 8 ? 0x2a6ad8 : 0xd8303a), 0);
    }
  }
  // 海草鬍子：前面殼緣垂下來
  if (feat.has('beard')) {
    const N = lo ? 7 : 11;
    for (let k = 0; k < N; k++) {
      const a = Math.PI / 2 + (k / (N - 1) - 0.5) * 2.2, r = R(a);
      const len = 0.12 + hash(sp.seed, k, 5) * 0.1, pts: V3[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6, w = Math.sin(t * 5 + k) * 0.015;
        pts.push([Math.cos(a) * (r * 0.97 + t * len * 0.5) + w, sh.seam(a) - t * len * 0.7, Math.sin(a) * (r * 0.97 + t * len * 0.5)]);
      }
      const col = k % 2 ? 0x3c7a3a : 0x5c9a48;
      tube(b, pts, t => 0.011 * (1 - t * 0.6), () => col, 5);
    }
  }
  // 胖到擠出殼：殼縫一圈鼓出來的蚵肉
  if (feat.has('fatMeat')) {
    const pts: V3[] = [];
    for (let i = 0; i <= 30; i++) { const a = -Math.PI * 0.82 + (i / 30) * Math.PI * 1.64; const r = R(a) * 1.0; pts.push([Math.cos(a) * r, sh.seam(a) + 0.01, Math.sin(a) * r]); }
    tube(b, pts, t => 0.05 + 0.015 * Math.sin(t * 31) - 0.03 * Math.pow(Math.abs(t - 0.5) * 2, 4), k => (k % 6 === 2 ? 0x6e6456 : k % 3 ? 0xeee2c8 : 0xe2d2b4), 8);
  }
  // 夾腳拖：人字帶
  if (feat.has('strap')) {
    const post = topAt(0, -0.27);
    for (const s of [-1, 1]) {
      const end = topAt(s * 0.15 * 0.95, 0.02), pts: V3[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8, x = post.p[0] + (end.p[0] - post.p[0]) * t, z = post.p[2] + (end.p[2] - post.p[2]) * t;
        pts.push([x, topAt(x, z).p[1] + 0.012 + Math.sin(t * Math.PI) * 0.05, z]);
      }
      tube(b, pts, () => 0.016, k => (k % 2 ? 0x2a6ad8 : 0x2560c4), 6);
    }
    blob(b, [post.p[0], post.p[1] + 0.012, post.p[2]], 0.022, 0.014, 0.022, () => 0x1f4fa0, 0);
  }
  // 沙粒
  if (feat.has('sand')) {
    for (let k = 0; k < (lo ? 50 : 140); k++) {
      const a = hash(sp.seed, k, 7) * TAU, u = Math.sqrt(hash(sp.seed, k, 8)) * 0.95, r = R(a) * u;
      const s = topAt(Math.cos(a) * r, Math.sin(a) * r), sz = 0.004 + hash(sp.seed, k, 9) * 0.006;
      const col = [0xead6a2, 0xc8aa70, 0x9a8058, 0xf4e6c0][k % 4];
      b.tri([s.p[0] - sz, s.p[1], s.p[2] - sz], [s.p[0] + sz, s.p[1], s.p[2] - sz * 0.3], [s.p[0], s.p[1] + sz * 1.4, s.p[2]], col);
      b.tri([s.p[0] + sz, s.p[1], s.p[2] - sz * 0.3], [s.p[0] - sz * 0.2, s.p[1], s.p[2] + sz], [s.p[0], s.p[1] + sz * 1.4, s.p[2]], mix(col, 0x000000, 0.15));
    }
  }
  // 月亮蚵：幾個淡淡的坑
  if (feat.has('moonRim')) {
    for (let k = 0; k < 4; k++) {
      const a = hash(sp.seed, k, 11) * TAU, u = 0.25 + hash(sp.seed, k, 12) * 0.35, r = R(a) * u;
      const s = topAt(Math.cos(a) * r, Math.sin(a) * r);
      cone(b, s.p, s.n, 0.03, 0.022, 0.006, 0xe8dcb0, 0xe0d4a4, 0xd4c690, 10);
    }
  }
  // 玻璃蚵：看得見裡面的蚵肉
  if (sp.mat === 'glass') {
    blob(b, [0.02, -0.015, 0], 0.3, 0.06, 0.2, () => 0xe6dcc6, lo ? 1 : 2);
    blob(b, [0.06, 0.0, 0.03], 0.08, 0.03, 0.06, () => 0x8a8478, 1);
  }
  return sh;
}

export type OyBuilt = { geo: THREE.BufferGeometry; mat: NonNullable<OyModelSpec['mat']> };
/** 產生一種蚵的幾何（兩組：0 殼、1 五官配件）；不認得的 id 回 null */
export function buildOyGeometry(id: string, lo = false): THREE.BufferGeometry | null {
  const k = OY_BY_ID[id]; if (!k) return null;
  const sp = k.model;
  const b = new Buf();
  if (sp.feat?.includes('double')) {
    // 雙層樓：下面一顆、上面再疊一顆小一點的
    const sh = buildInto(b, { ...sp, face: 'meh' }, lo);
    const m = new THREE.Matrix4().makeTranslation(0.07, sh.H + 0.12 * 0.75 * 0.85, -0.03)
      .multiply(new THREE.Matrix4().makeRotationY(0.6)).multiply(new THREE.Matrix4().makeScale(0.75, 0.75, 0.75));
    b.xf = m;
    buildInto(b, { ...sp, face: 'meh', seed: sp.seed + 100 }, lo);
    b.xf = null;
  } else buildInto(b, sp, lo);
  const g = new THREE.BufferGeometry();
  const pos = [...b.pos[0], ...b.pos[1]], col = [...b.col[0], ...b.col[1]];
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const n0 = b.pos[0].length / 3, n1 = b.pos[1].length / 3;
  g.addGroup(0, n0, 0); if (n1) g.addGroup(n0, n1, 1);
  if (sp.feat?.includes('standing')) { g.rotateZ(Math.PI / 2); g.rotateY(Math.PI / 2); }
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const len = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) || 1;
  g.translate(-(bb.max.x + bb.min.x) / 2, -(bb.max.y + bb.min.y) / 2, -(bb.max.z + bb.min.z) / 2);
  g.scale(1 / len, 1 / len, 1 / len);
  g.computeVertexNormals();
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

const cache = new Map<string, THREE.BufferGeometry>();
export function oyGeometry(id: string, lo = false): THREE.BufferGeometry | null {
  const key = id + (lo ? ':lo' : '');
  let g = cache.get(key);
  if (!g) { const ng = buildOyGeometry(id, lo); if (!ng) return null; g = ng; cache.set(key, g); }
  return g;
}
export function disposeOyGeometries(keepLo = true) {
  for (const [k, g] of cache) { if (keepLo && k.endsWith(':lo')) continue; g.dispose(); cache.delete(k); }
}

// ---------- 材質 ----------
const mats = new Map<string, THREE.Material>();
const tintOf = (tint: number) => new THREE.Color(tint);
/** [殼, 五官配件]；tint＝臉盆依難度的殼色（乘在頂點色上） */
export function oyMaterials(kind: NonNullable<OyModelSpec['mat']> | undefined, tint = 0xffffff): THREE.Material[] {
  const m = kind ?? 'std';
  const key = m + ':' + tint.toString(16);
  let shell = mats.get(key) as THREE.Material | undefined;
  if (!shell) {
    if (m === 'neon') shell = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, color: 0xffffff });
    else if (m === 'shiny') shell = new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true, color: tintOf(tint), shininess: 120, specular: 0xffffff });
    else if (m === 'glass') shell = new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true, color: 0xffffff, shininess: 90, specular: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false });
    else shell = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true, color: tintOf(tint) });
    mats.set(key, shell);
  }
  const fk = 'feat:' + tint.toString(16);
  let feat = mats.get(fk);
  if (!feat) { feat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true, color: tintOf(tint) }); mats.set(fk, feat); }
  return [shell, feat];
}
let sil: THREE.MeshBasicMaterial | null = null;
/** 剪影（還沒收集） */
export function oySilMaterials(): THREE.Material[] { sil ??= new THREE.MeshBasicMaterial({ color: 0x55606b, side: THREE.DoubleSide }); return [sil, sil]; }

/** 臉盆／手上用的 mesh（大小＝一般蚵的長度 × 品種倍率） */
export function makeOyMesh(id: string, tint = 0xffffff, lo = false): THREE.Mesh | null {
  const k = OY_BY_ID[id]; if (!k) return null;
  const g = oyGeometry(id, lo); if (!g) return null;
  const m = new THREE.Mesh(g, oyMaterials(k.model.mat, tint));
  if (k.model.mat === 'glass') m.renderOrder = 3;
  return m;
}
