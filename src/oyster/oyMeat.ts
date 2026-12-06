/**
 * 蚵仔圖鑑 3D（圖鑑詳情、縮圖、反應卡、分享卡）：剝出來的蚵仔肉，程式產生、頂點色、平面著色（同魚類模型的做法）。
 * 座標：肉平躺在 XZ 平面，Y 朝上；鏡頭從 +Z 斜上方看。窄的一頭（蚵仔頭／鉸合那側）在 -X，臉的上方＝ -Z。
 * 一顆肉由這些部分組成：
 * - 外套膜裙邊：最外一圈薄薄的柔順邊（少數低頻圓弧起伏，沒有尖角或鋸齒），邊緣一圈深色但圓潤，往內漸層成灰；
 *   往上往內捲（害羞）、被曬得捲起（曬傷）都靠捲曲參數。邊緣半徑也跟著波浪一起鋸齒狀起伏。
 * - 身體：乳白到灰的圓丘，窄的那頭較厚；內臟區（消化腺）是靠頭那側一塊顏色較深的斑；
 *   鰓是身體靠外側幾道同心的細脊；閉殼肌是一塊比較白、比較硬、凸起的圓柱（單獨一塊幾何）；
 *   窄的一頭還有兩片唇瓣。
 * - 每種的個性靠輪廓（愛心、台灣、方塊、夾腳拖…）、顏色、紋理（斑點、沙粒、石頭顆粒、皺紋、坑洞）、
 *   配件（青菜葉帽、金皇冠、細絲鬍子、法官假髮、人字帶）與表情（凸起的白眼、瞳孔、眉毛、嘴線）表現。
 * 幾何分兩組材質：0＝肉（濕潤高光／霧面／亮面／玻璃／霓虹），1＝閉殼肌、五官、配件、透明肉裡的內臟（霧面）。
 * 正規化：最長邊＝1、置中。
 */
import * as THREE from 'three';
import { OY_BY_ID, type OyMeatSpec, type OyMeatMat, type OyModelSpec, type OyShape } from './oyKinds';
import { Buf, mix, hash, outline, radiusTable, surfAt, cone, blob, tube, face, type V3, type Shell, type Ctx } from './oyModel';

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const sm = (e0: number, e1: number, x: number) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };


/** 閉合輪廓平滑：尖角收成圓弧（愛心凹點、台灣海岸、方塊角） */
function smoothLoop(pts: [number, number][], passes: number): [number, number][] {
  let p = pts;
  for (let s = 0; s < passes; s++) {
    const n = p.length, q: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
      q.push([(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4]);
    }
    p = q;
  }
  return p;
}
/** 肉專用輪廓：方塊改較圓的超橢圓，特殊形再多做幾次平滑，看起來仍認得出來 */
function meatOutline(shape: OyShape): [number, number][] {
  if (shape === 'square') {
    const out: [number, number][] = [];
    const N = 480;
    for (let i = 0; i < N; i++) {
      const t = (i / N) * TAU, c = Math.cos(t), s = Math.sin(t);
      out.push([0.5 * Math.sign(c) * Math.pow(Math.abs(c), 0.52), 0.45 * Math.sign(s) * Math.pow(Math.abs(s), 0.52)]);
    }
    return smoothLoop(out, 3);
  }
  const pts = outline(shape);
  if (shape === 'heart') return smoothLoop(pts, 6);
  if (shape === 'taiwan') return smoothLoop(pts, 10);
  if (shape === 'flipflop') return smoothLoop(pts, 3);
  return pts;
}
/** 半徑表再做加權平滑，去掉還留著的小鋸齒 */
function smoothR(R: Float64Array, passes: number, span = 3): Float64Array {
  let A = R;
  for (let p = 0; p < passes; p++) {
    const B = new Float64Array(A.length);
    for (let i = 0; i < A.length; i++) {
      let s = 0, w = 0;
      for (let k = -span; k <= span; k++) {
        const wk = span + 1 - Math.abs(k);
        s += A[(i + k + A.length) % A.length] * wk;
        w += wk;
      }
      B[i] = s / w;
    }
    A = B;
  }
  return A;
}

/** 肉的高度場：以輪廓中心為原點的極座標（u＝0 中心、1 裙邊最外緣；a＝角度） */
function makeMeat(m: OyMeatSpec) {
  const K = 360;
  const feat = new Set(m.feat ?? []);
  const keep = m.shape === 'taiwan' || m.shape === 'heart' || m.shape === 'square' || m.shape === 'flipflop';
  const { R: R0 } = radiusTable(meatOutline(m.shape), K);
  const R = smoothR(R0, keep ? 5 : 4, 3);
  // 只留低頻、小幅度的自然起伏，不要高頻鋸齒（那會看起來像殼緣）
  const irr = (keep ? 0.006 : 0.016) * (feat.has('lopsided') ? 2 : 1);
  const ph = [1, 2, 3, 4, 5, 6].map(k => hash(m.seed, k) * TAU);
  const wob = (a: number) => 1 + irr * (Math.sin(2 * a + ph[0]) * 0.7 + Math.sin(3 * a + ph[1]) * 0.3);
  const rAt = (a: number) => {
    let t = ((a % TAU) + TAU) % TAU / TAU * K;
    const i = Math.floor(t) % K; t -= Math.floor(t);
    return (R[i] * (1 - t) + R[(i + 1) % K] * t) * wob(a);
  };
  const puff = m.puff ?? 1, ruf = m.ruffle ?? 1, curl = m.curl ?? 0;
  const nW = 3 + Math.floor(hash(m.seed, 9) * 2); // 3～4 道平滑起伏
  /** 裙邊柔順起伏（−1～1），只有少數低頻圓弧 */
  const wave = (a: number) => 0.85 * Math.sin(nW * a + ph[0]) + 0.15 * Math.sin(2 * a + ph[2]);
  /** 整塊肉的大弧度（更慢） */
  const fold = (a: number) => Math.sin(2 * a + ph[1]) * 0.55 + Math.sin(3 * a + ph[3]) * 0.3;
  const Tb = 0.17 * puff;
  const mw = (u: number) => sm(0.5, 0.94, u);
  /** 起伏只長在最外圈薄裙邊，身體圓丘保持飽滿光滑 */
  const fw = (u: number) => sm(0.72, 0.98, u);
  const Lx = rAt(0) + rAt(Math.PI), Lz = rAt(Math.PI / 2) + rAt(-Math.PI / 2);
  const bodyH = (u: number, x: number) => { const v = Math.max(0, 1 - Math.pow(u / 0.82, 2.0)); return Tb * Math.pow(v, 0.65) * (1 + 0.16 * clamp(-x / (0.4 * Lx), -1, 1)); };
  const radial = (u: number, a: number) => { const w = mw(u), f = fw(u); return rAt(a) * u * (1 + 0.01 * ruf * f * f * wave(a)) * (1 - 0.22 * curl * w * w); };
  const sheet = (u: number, a: number) => { const w = mw(u), f = fw(u); return 0.008 * ruf * f * f * wave(a) + 0.012 * ruf * f * fold(a) + 0.1 * curl * Math.pow(w, 2.5); };
  const thick = (u: number) => { const w = mw(u); return 0.014 * (1 - w) + 0.01 * w; };
  const noise = (x: number, z: number) => Math.sin(x * 37 + ph[2]) * Math.sin(z * 31 + ph[3]) + 0.5 * Math.sin(x * 83 + z * 61 + ph[4]);
  // 閉殼肌（在靠外側、遠離頭的那邊）與內臟區位置
  const adx = 0.19 * Lx, adz = 0.09 * Lz;
  const gutX = -0.17 * Lx, gutZ = 0;
  // 月亮蚵的坑
  const craters = feat.has('craters') ? [0, 1, 2, 3].map(k => {
    const a = hash(m.seed, k, 11) * TAU, u = 0.18 + hash(m.seed, k, 12) * 0.3;
    return { x: Math.cos(a) * rAt(a) * u * 0.9, z: Math.sin(a) * rAt(a) * u * 0.9, r: 0.035 + hash(m.seed, k, 13) * 0.025 };
  }) : [];
  const gillZone = (u: number, a: number, x: number, z: number) =>
    sm(0.30, 0.36, u) * (1 - sm(0.56, 0.62, u)) * sm(-0.5, 0.2, Math.cos(a)) * (1 - Math.exp(-(((x - adx) / 0.08) ** 2 + ((z - adz) / 0.07) ** 2)));
  const ridge = (u: number, a: number) => 0.5 + 0.5 * Math.sin(u * 64 + 0.7 * Math.sin(2 * a));
  const detail = (u: number, a: number, x: number, z: number) => {
    const w = mw(u);
    let y = 0.0035 * gillZone(u, a, x, z) * ridge(u, a);
    if (feat.has('pebble')) y += 0.011 * noise(x, z) * (1 - w * 0.7);
    if (feat.has('wrinkles')) y += 0.0045 * Math.sin(z * 62 + 4 * Math.sin(x * 11 + ph[0])) * (1 - w) * sm(0.05, 0.2, u);
    for (const c of craters) y -= 0.012 * Math.exp(-(((x - c.x) ** 2 + (z - c.z) ** 2) / (c.r * c.r)));
    return y;
  };
  const xz = (u: number, a: number): [number, number] => { const r = radial(u, a); return [Math.cos(a) * r, Math.sin(a) * r]; };
  const top = (u: number, a: number) => { const [x, z] = xz(u, a); return sheet(u, a) + thick(u) + bodyH(u, x) + detail(u, a, x, z); };
  const bot = (u: number, a: number) => { const [x] = xz(u, a); return sheet(u, a) - thick(u) - 0.55 * bodyH(u, x); };
  const sh: Shell = { rAt, seam: () => 0, top, bot, inner: top, H: Tb, Hb: Tb * 0.55 };
  return { rAt, radial, xz, top, bot, sh, wave, Lx, Lz, adx, adz, gutX, gutZ, gillZone, ridge, craters, noise, mw, Tb, feat };
}

function build(b: Buf, m: OyMeatSpec) {
  const M = makeMeat(m);
  const { rAt, radial, xz, top, bot, sh, wave, Lx, Lz, adx, adz, gutX, gutZ, gillZone, ridge, craters, noise, mw, feat } = M;
  const ph0 = hash(m.seed, 1) * TAU;
  const NT = 192, NU = 28;
  const neon = m.mat === 'neon', glass = m.mat === 'glass', stone = feat.has('pebble');
  const { body, mantle, edge, gut } = m;
  const P = (u: number, a: number, y: (u: number, a: number) => number): V3 => { const r = radial(u, a); return [Math.cos(a) * r, y(u, a), Math.sin(a) * r]; };
  const L = (u: number) => u; // 環與環等距（邊緣的皺褶已由 144 段角度分辨）

  const topCol = (i: number, j: number, u: number, a: number) => {
    const [x, z] = xz(u, a), w = mw(u), h = hash(i * 131 + m.seed, j);
    if (neon) {
      if (u > 0.9) return edge;
      if (u > 0.55) return (i + Math.floor(j / 6)) % 2 ? mantle : mix(mantle, 0xffffff, 0.4);
      return i % 2 ? body : mix(body, 0xffffff, 0.45);
    }
    const n = 0.5 + 0.5 * Math.sin(x * 21 + 1) * Math.sin(z * 17 + 2);
    let col = mix(body, 0xffffff, 0.06 + 0.1 * n);
    col = mix(col, mix(body, gut, 0.25), 0.22 * (1 - n));
    const gz = gillZone(u, a, x, z);
    if (gz > 0.01) { const rid = ridge(u, a) > 0.55; col = mix(col, rid ? 0xffffff : mix(body, gut, 0.5), gz * (rid ? 0.16 : 0.26)); }
    const g = Math.exp(-((((x - gutX) / (0.2 * Lx)) ** 2) + (((z - gutZ) / (0.17 * Lz)) ** 2)) * 1.0);
    col = mix(col, gut, Math.min(0.95, g * 1.0) * (0.78 + 0.22 * h));
    // 裙邊顏色：柔順漸層到深色邊緣，不用高峰／低谷分色（那會畫出鋸齒）
    const vein = Math.sin(8 * a + 2 * u + m.seed) > 0.55;
    let mc = vein ? mix(mantle, edge, 0.08) : mix(mantle, 0xffffff, 0.04 * n);
    col = mix(col, mc, sm(0.55, 0.75, u));
    col = mix(col, edge, sm(0.78, 0.98, u) * 0.88);
    if (stone) col = mix(col, [0x7c776c, 0xa09a8c, 0x666258, 0xb0aa9a][Math.floor(h * 4)], 0.45 * (1 - w));
    if (feat.has('moonRim') && u > 0.56 && u < 0.7) col = mix(col, 0xfffbe2, 0.75 * (1 - Math.abs(u - 0.63) / 0.07));
    for (const c of craters) { const d = Math.hypot(x - c.x, z - c.z); if (d < c.r) col = mix(col, 0xcdbf90, 0.55); else if (d < c.r * 1.25) col = mix(col, 0xfffbe8, 0.6); }
    if (feat.has('wrinkles') && Math.sin(z * 62 + 4 * Math.sin(x * 11 + ph0)) < -0.75 && w < 0.3) col = mix(col, edge, 0.3);
    return col;
  };
  const botCol = (i: number, j: number, u: number) => {
    if (neon) return u > 0.9 ? edge : mix(mantle, 0x2a1030, 0.4);
    const h = hash(i * 71 + m.seed, j, 9);
    let col = mix(body, 0xb8b2a2, 0.35 + 0.2 * h);
    col = mix(col, mix(mantle, edge, 0.3), sm(0.5, 0.95, u));
    col = mix(col, edge, sm(0.86, 0.99, u));
    return col;
  };
  // 上面
  b.g = 0;
  for (let i = 0; i < NU; i++) for (let j = 0; j < NT; j++) {
    const u0 = L(i / NU), u1 = L((i + 1) / NU), a0 = (j / NT) * TAU, a1 = ((j + 1) / NT) * TAU;
    b.quad(P(u0, a0, top), P(u0, a1, top), P(u1, a1, top), P(u1, a0, top), topCol(i, j, (u0 + u1) / 2, (a0 + a1) / 2));
  }
  // 下面
  for (let i = 0; i < NU; i++) for (let j = 0; j < NT; j++) {
    const u0 = L(i / NU), u1 = L((i + 1) / NU), a0 = (j / NT) * TAU, a1 = ((j + 1) / NT) * TAU;
    b.quad(P(u0, a0, bot), P(u1, a0, bot), P(u1, a1, bot), P(u0, a1, bot), botCol(i, j, (u0 + u1) / 2));
  }
  // 裙邊最外圈的薄邊（把上下兩面接起來）
  for (let j = 0; j < NT; j++) {
    const a0 = (j / NT) * TAU, a1 = ((j + 1) / NT) * TAU;
    b.quad(P(1, a0, top), P(1, a1, top), P(1, a1, bot), P(1, a0, bot), edge);
  }

  // ---------- 第 1 組：閉殼肌、唇瓣、五官、配件 ----------
  b.g = 1;
  const c: Ctx = { b, sh, sp: { shape: m.shape, col: [mantle, edge, body], face: m.face, feat: feat.has('blush') ? ['blush'] : [], seed: m.seed } as OyModelSpec,
    lo: false, up: feat.has('standing') ? [1, 0] : [0, -1], right: feat.has('standing') ? [0, 1] : [1, 0] };
  const topAt = (x: number, z: number) => surfAt(sh, x, z, 'top');
  const ellip = (p: V3, rx: number, ry: number, rz: number, colAt: (ny: number, k: number) => number, detail = 2) => {
    const g = new THREE.IcosahedronGeometry(1, detail); const at = g.attributes.position;
    for (let k = 0; k < at.count; k += 3) {
      const v = (q: number): V3 => [p[0] + at.getX(q) * rx, p[1] + at.getY(q) * ry, p[2] + at.getZ(q) * rz];
      const ny = (at.getY(k) + at.getY(k + 1) + at.getY(k + 2)) / 3;
      b.tri(v(k), v(k + 1), v(k + 2), colAt(ny, k / 3));
    }
    g.dispose();
  };
  // 閉殼肌：比身體白、比較硬、凸起的一小塊圓柱，邊緣一圈比較深
  {
    const s = topAt(adx, adz);
    const top0 = neon ? 0xfff4a0 : mix(body, 0xfff4dc, 0.55), mid = neon ? 0xffc040 : 0xf0e2c4, low = neon ? 0xff4fa8 : 0xb8a888;
    ellip([s.p[0], s.p[1] + 0.004, s.p[2]], 0.062 * Math.min(1.3, Lx / 0.95 + 0.1), 0.05, 0.05 * Math.min(1.3, Lz / 0.66 + 0.1), (ny, k) => (ny > 0.55 ? top0 : ny > 0.1 ? (k % 5 ? mid : mix(mid, 0xffffff, 0.3)) : low));
  }
  // 唇瓣：窄的那頭兩片小葉子
  for (const sg of [-1, 1]) {
    const s = topAt(-0.4 * Lx, sg * 0.05 * Lz);
    ellip([s.p[0], s.p[1] + 0.006, s.p[2]], 0.045, 0.012, 0.024, (ny, k) => mix(mantle, 0xffffff, ny > 0 ? 0.25 : 0.0) + 0 * k, 1);
  }
  // 玻璃蚵：透明的肉裡看得見內臟（不透明、霧面的第 1 組）
  if (feat.has('seeThrough')) {
    ellip([gutX, 0.02, gutZ], 0.13 * Lx, 0.05, 0.1 * Lz, (ny, k) => (k % 3 ? 0x6fb092 : 0x86c4a4), 2);
    ellip([gutX + 0.1, 0.03, gutZ - 0.05], 0.045, 0.03, 0.04, k => (k > 0.2 ? 0xe2707e : 0xc2505e) as number, 1);
    for (let r = 0; r < 3; r++) {
      const pts: V3[] = [];
      for (let t = 0; t <= 12; t++) { const a = -1.15 + (t / 12) * 2.3, rr = (0.38 + r * 0.045) * 0.5 * Lx; pts.push([Math.cos(a) * rr * 1.0 + 0.02, 0.04 - r * 0.004, Math.sin(a) * rr * 0.8 * Lz / 0.66]); }
      tube(b, pts, () => 0.005, () => 0xa8d4e2, 5);
    }
  }
  // 臉：畫在身體的圓丘上
  const standing = feat.has('standing');
  const faceScale = Math.min(1.7, Math.max(0.9, Math.min(rAt(Math.PI / 2), rAt(-Math.PI / 2)) / 0.22));
  if (m.face && m.face !== 'none') face(c, standing ? 0.04 : -0.05 * Lx, standing ? 0 : 0.0, faceScale, 'top');
  else if (feat.has('blush')) face(c, -0.05, 0, faceScale, 'top');

  // 雀斑：滿身深色小斑點
  if (feat.has('dots')) {
    for (let k = 0; k < 46; k++) {
      const a = hash(m.seed, k, 1) * TAU, u = 0.08 + Math.sqrt(hash(m.seed, k, 2)) * 0.82, [x, z] = xz(u, a);
      const s = topAt(x, z), sz = 0.011 + hash(m.seed, k, 3) * 0.012;
      cone(b, s.p, s.n, sz, sz * 0.65, sz * 0.55, k % 3 ? 0x7a5a40 : 0x9a7a56, 0x5e4430, 0x3e2c20, 7);
    }
  }
  // 沙粒
  if (feat.has('sand')) {
    for (let k = 0; k < 150; k++) {
      const a = hash(m.seed, k, 7) * TAU, u = Math.sqrt(hash(m.seed, k, 8)) * 0.95, [x, z] = xz(u, a);
      const s = topAt(x, z), sz = 0.004 + hash(m.seed, k, 9) * 0.006;
      const col = [0xead6a2, 0xc8aa70, 0x9a8058, 0xf4e6c0][k % 4];
      b.tri([s.p[0] - sz, s.p[1], s.p[2] - sz], [s.p[0] + sz, s.p[1], s.p[2] - sz * 0.3], [s.p[0], s.p[1] + sz * 1.4, s.p[2]], col);
      b.tri([s.p[0] + sz, s.p[1], s.p[2] - sz * 0.3], [s.p[0] - sz * 0.2, s.p[1], s.p[2] + sz], [s.p[0], s.p[1] + sz * 1.4, s.p[2]], mix(col, 0x000000, 0.15));
    }
  }
  // 青菜葉帽
  if (feat.has('leafHat')) {
    const s = topAt(-0.03, -0.17 * faceScale), n: V3 = [s.n[0] + 0.25, s.n[1], s.n[2] - 0.2], q: V3 = [s.p[0], s.p[1] + 0.004, s.p[2]];
    cone(b, q, n, 0.16, 0.15, 0.012, 0x62b04a, 0x58a043, 0x6cbc52, 18);
    cone(b, [q[0], q[1] + 0.008, q[2]], n, 0.09, 0.062, 0.1, 0x6cbc52, 0x5aa445, 0x86d066, 12);
    cone(b, [q[0], q[1] + 0.012, q[2]], n, 0.093, 0.09, 0.022, 0xe8f2c8, 0xdfeab8, 0xe8f2c8, 12);
  }
  // 皇冠：裙邊一圈金色鋸齒，還鑲寶石
  if (feat.has('crown')) {
    const N = 18;
    for (let k = 0; k < N; k++) {
      const a0 = (k / N) * TAU, a1 = ((k + 1) / N) * TAU, am = (a0 + a1) / 2;
      const p = (a: number, u: number, dy: number): V3 => { const [x, z] = xz(u, a); return [x, top(u, a) + dy, z]; };
      const tip = p(am, 0.99, 0.085), gold = k % 2 ? 0xf0c030 : 0xd8a420;
      b.tri(p(a0, 0.95, 0.002), p(a1, 0.95, 0.002), tip, gold);
      b.tri(p(a1, 0.84, 0.004), p(a0, 0.84, 0.004), tip, mix(gold, 0x7a5a10, 0.35));
      b.tri(p(a0, 0.84, 0.004), p(a0, 0.95, 0.002), tip, mix(gold, 0xffffff, 0.15));
      b.tri(p(a1, 0.95, 0.002), p(a1, 0.84, 0.004), tip, mix(gold, 0x7a5a10, 0.2));
      if (k % 3 === 0) blob(b, p(am, 0.9, 0.014), 0.014, 0.014, 0.014, () => (k % 6 ? 0x2a6ad8 : 0xd8303a), 0);
    }
  }
  // 細絲鬍子：前面裙邊垂下來一小撮，中間長兩邊短，像山羊鬍
  if (feat.has('beard')) {
    const N = 23;
    for (let k = 0; k < N; k++) {
      const f = k / (N - 1) - 0.5, a = Math.PI / 2 + f * 1.9, [ex, ez] = xz(0.96, a), ey = top(0.96, a);
      const len = 0.06 + 0.2 * Math.pow(Math.cos(f * Math.PI * 0.95), 1.6) * (0.8 + 0.4 * hash(m.seed, k, 5)), pts: V3[] = [];
      for (let i = 0; i <= 7; i++) { const t = i / 7; pts.push([ex * (1 + t * 0.06) + Math.sin(t * 4 + k) * 0.012 + f * t * 0.05, ey - t * len, ez * (1 + t * 0.06) + t * len * 0.25]); }
      const col = k % 2 ? 0xeceae0 : 0xc8c4b6;
      tube(b, pts, t => 0.0125 * (1 - t * 0.7), () => col, 5);
    }
  }
  // 人字帶（夾腳拖）
  if (feat.has('strap')) {
    const post = topAt(0, -0.27);
    for (const s of [-1, 1]) {
      const end = topAt(s * 0.15 * 0.95, 0.02), pts: V3[] = [];
      for (let i = 0; i <= 8; i++) { const t = i / 8, x = post.p[0] + (end.p[0] - post.p[0]) * t, z = post.p[2] + (end.p[2] - post.p[2]) * t; pts.push([x, topAt(x, z).p[1] + 0.012 + Math.sin(t * Math.PI) * 0.05, z]); }
      tube(b, pts, () => 0.016, k => (k % 2 ? 0x2a6ad8 : 0x2560c4), 6);
    }
    blob(b, [post.p[0], post.p[1] + 0.012, post.p[2]], 0.022, 0.014, 0.022, () => 0x1f4fa0, 0);
  }
  // 法官假髮：兩旁各三捲、額頭上一排
  if (feat.has('wig')) {
    const W = 0xf6f4ee, W2 = 0xdedad0;
    for (const sg of [-1, 1]) for (let r = 0; r < 3; r++) {
      const s = topAt(-0.05 + sg * 0.27 * Lx, (-0.05 + r * 0.085) * Lz);
      blob(b, [s.p[0] + sg * 0.012, s.p[1] + 0.012 + (r === 1 ? 0.012 : 0), s.p[2]], 0.04, 0.034, 0.04, k => (k % 4 ? W : W2), 1);
    }
    for (let k = 0; k < 6; k++) {
      const t = -0.2 + (k / 5) * 0.4, s = topAt(-0.05 + t * Lx * 0.9, -0.2 * Lz - Math.abs(t) * 0.05);
      blob(b, [s.p[0], s.p[1] + 0.014, s.p[2]], 0.034, 0.03, 0.034, q => (q % 4 ? W : W2), 1);
    }
  }
  return { sh, M };
}

export function buildMeatGeometry(id: string): THREE.BufferGeometry | null {
  const k = OY_BY_ID[id]; if (!k) return null;
  const m = k.meat;
  const b = new Buf();
  if (m.feat?.includes('double')) {
    // 雙層樓：下面一塊、上面再疊一塊小一點的
    const { M } = build(b, { ...m, feat: [], face: 'meh' });
    b.xf = new THREE.Matrix4().makeTranslation(0.06, M.Tb + 0.055, -0.03).multiply(new THREE.Matrix4().makeRotationY(0.6)).multiply(new THREE.Matrix4().makeScale(0.75, 0.75, 0.75));
    build(b, { ...m, feat: [], face: 'meh', seed: m.seed + 100 });
    b.xf = null;
  } else build(b, m);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...b.pos[0], ...b.pos[1]], 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute([...b.col[0], ...b.col[1]], 3));
  const n0 = b.pos[0].length / 3, n1 = b.pos[1].length / 3;
  g.addGroup(0, n0, 0); if (n1) g.addGroup(n0, n1, 1);
  if (m.feat?.includes('standing')) { g.rotateZ(Math.PI / 2); g.rotateY(Math.PI / 2); }
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const len = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) || 1;
  g.translate(-(bb.max.x + bb.min.x) / 2, -(bb.max.y + bb.min.y) / 2, -(bb.max.z + bb.min.z) / 2);
  g.scale(1 / len, 1 / len, 1 / len);
  g.computeVertexNormals();
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

const cache = new Map<string, THREE.BufferGeometry>();
export function oyMeatGeometry(id: string): THREE.BufferGeometry | null {
  let g = cache.get(id);
  if (!g) { const ng = buildMeatGeometry(id); if (!ng) return null; g = ng; cache.set(id, g); }
  return g;
}
export function disposeMeatGeometries() { for (const g of cache.values()) g.dispose(); cache.clear(); }

// ---------- 材質 ----------
const mats = new Map<string, THREE.Material>();
/** [肉, 閉殼肌／五官／配件]；濕潤的肉有柔柔的高光，石蚵霧面，反光蚵很亮，玻璃半透明，霓虹不吃光 */
export function oyMeatMaterials(kind: OyMeatMat | undefined): THREE.Material[] {
  const m = kind ?? 'wet';
  let body = mats.get('b:' + m);
  if (!body) {
    const base = { vertexColors: true, side: THREE.DoubleSide, flatShading: true } as const;
    if (m === 'neon') body = new THREE.MeshBasicMaterial({ ...base, color: 0xffffff });
    else if (m === 'matte') body = new THREE.MeshLambertMaterial({ ...base });
    else if (m === 'shiny') body = new THREE.MeshPhongMaterial({ ...base, shininess: 140, specular: 0xffffff });
    else if (m === 'glass') body = new THREE.MeshPhongMaterial({ ...base, color: 0xffffff, shininess: 90, specular: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false });
    else body = new THREE.MeshPhongMaterial({ ...base, shininess: 36, specular: 0x3a3a36 });
    mats.set('b:' + m, body);
  }
  let feat = mats.get('feat');
  if (!feat) { feat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true }); mats.set('feat', feat); }
  return [body, feat];
}
