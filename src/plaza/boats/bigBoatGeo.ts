/**
 * 12 人座大船（t2404u／t2408u）的 3D 造型：台灣漁船風的兩色船身（深紅＋金線＋白舷牆）、
 * 翹起的船頭畫一對船眼、船尾駕駛座上方的開放式遮陽架、短桅杆拉一排三角彩旗、兩側掛輪胎碰墊。
 * 全部是靜態幾何＋顏色（沒有動畫、沒有燈）。船身座標：-z＝船頭、+z＝船尾，x＝左右，y＝0 約在水面。
 * 長寬由 boatLogic 的 BIG.len 決定（寬同膠筏 2.2 m）。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Raft } from '../../sea/seaModels';
import { BIG, BIG_SEATS } from './boatLogic';

export const BIG_COL = {
  hull: 0xa3241b, stripe: 0xd9a520, wall: 0xf1ece0, cap: 0x6e5236, deck: 0x9a7a52,
  eye: 0xf8f4ea, pupil: 0x141414, post: 0xd9a520, roof: 0xb8322a, mast: 0x6e5236, fender: 0x2a2a2a, motor: 0x2a2e34, seat: 0x8a6a48,
} as const;
const FLAG_COLS = [0xb8322a, 0xd9a520, 0x24506f, 0x2c7a35, 0xf1ece0] as const;

const HL = () => BIG.len / 2;
/** 船身俯視外形（右半邊，船尾→船頭）；inset＝往內縮（做舷牆內緣） */
function outline(inset = 0): [number, number][] {
  const L = HL();
  const k = (z: number) => z * (L / 3.3); // 以 6.6 m 為基準等比縮放長度
  const pts: [number, number][] = [[1.05, k(3.3)], [1.1, k(1.0)], [1.05, k(-1.4)], [0.8, k(-2.5)], [0.35, k(-3.1)], [0, -L]];
  return pts.map(([x, z]) => [Math.max(0, x - inset), z > 0 ? z - inset : z === -L ? z + inset * 1.5 : z + inset * 0.5]);
}
function shapeOf(o: [number, number][]) {
  // shape 平面 (x, y)；之後 rotateX(-π/2)：shape y → 世界 -z，擠出深度 → 世界 y
  const s = new THREE.Shape();
  const full = [...o, ...o.slice(0, -1).reverse().map(([x, z]) => [-x, z] as [number, number])];
  full.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z)));
  s.closePath();
  return s;
}
function slab(shape: THREE.Shape, y0: number, y1: number) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2); g.translate(0, y0, 0);
  return g;
}
function ring(outer: [number, number][], inner: [number, number][], y0: number, y1: number) {
  const s = shapeOf(outer); const h = new THREE.Path();
  const full = [...inner, ...inner.slice(0, -1).reverse().map(([x, z]) => [-x, z] as [number, number])];
  full.forEach(([x, z], i) => (i ? h.lineTo(x, -z) : h.moveTo(x, -z)));
  h.closePath(); s.holes.push(h);
  return slab(s, y0, y1);
}
const lam = (hex: number) => new THREE.MeshLambertMaterial({ color: hex });
function mesh(g: THREE.BufferGeometry, hex: number) { return new THREE.Mesh(g, lam(hex)); }
function boxG(w: number, h: number, d: number, x: number, y: number, z: number) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; }
function cylG(r: number, h: number, x: number, y: number, z: number, seg = 6) { const g = new THREE.CylinderGeometry(r, r, h, seg); g.translate(x, y, z); return g; }
/** 兩點之間的細桿（彩旗繩） */
function rodG(a: THREE.Vector3, b: THREE.Vector3, r = 0.012) {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r, d.length(), 4);
  g.translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate(a.x, a.y, a.z); return g;
}
/** 掛在繩上的三角小旗（雙面） */
function pennantG(p: THREE.Vector3, along: THREE.Vector3, w = 0.2, h = 0.24) {
  const ax = along.clone().normalize().multiplyScalar(w / 2);
  const v = new Float32Array([p.x - ax.x, p.y - ax.y, p.z - ax.z, p.x + ax.x, p.y + ax.y, p.z + ax.z, p.x, p.y - h, p.z]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(v, 3));
  g.setIndex([0, 1, 2, 2, 1, 0]); g.computeVertexNormals(); return g;
}

/** 近模（自己坐的那艘也用這個）：回傳跟膠筏同一個介面，plazaBoats 可以共用 */
export function makeBigBoat(parent: THREE.Object3D): Raft {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body); parent.add(g); g.name = 'plazaBigBoat';
  const L = HL(), dy = BIG.deckY;
  const out = outline(0), inn = outline(0.1);
  // 船身：深紅下半＋金色腰線＋白色舷牆＋深色木舷緣；甲板木板
  body.add(mesh(slab(shapeOf(out), -0.18, dy - 0.06), BIG_COL.hull));
  body.add(mesh(slab(shapeOf(outline(-0.025)), dy - 0.1, dy - 0.02), BIG_COL.stripe));
  body.add(mesh(ring(out, inn, dy - 0.02, dy + 0.4), BIG_COL.wall));
  body.add(mesh(ring(outline(-0.01), inn, dy + 0.4, dy + 0.45), BIG_COL.cap));
  body.add(mesh(slab(shapeOf(inn), dy - 0.06, dy), BIG_COL.deck));
  // 翹起的船頭：船頭三角區整塊加高（白＋紅頂）
  const bowZ = -L + 0.95;
  const bow: [number, number][] = out.filter(([, z]) => z <= bowZ + 0.1).map(([x, z]) => [x, z]);
  const bowFull: [number, number][] = [[out[3][0] * 0.98, bowZ], ...bow.filter(([, z]) => z < bowZ)];
  body.add(mesh(slab(shapeOf(bowFull), dy, dy + 0.68), BIG_COL.wall));
  body.add(mesh(slab(shapeOf(bowFull.map(([x, z]) => [x + 0.02, z] as [number, number])), dy + 0.68, dy + 0.74), BIG_COL.roof));
  // 船眼：船頭兩側各一隻（白眼＋黑眼珠，貼在紅色船殼斜面上）
  const a = out[3], b = out[4];
  const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, tx = b[0] - a[0], tz = b[1] - a[1], tl = Math.hypot(tx, tz);
  for (const s of [-1, 1]) {
    // 右舷外法線＝(-tz, tx)/tl；左舷 x 鏡像
    const nx = s * (-tz / tl), nz = tx / tl;
    const ry = Math.atan2(nx, nz);
    const white = new THREE.CircleGeometry(0.17, 10); white.rotateY(ry); white.translate(s * mx + nx * 0.03, dy - 0.28, mz + nz * 0.03);
    const pupil = new THREE.CircleGeometry(0.085, 8); pupil.rotateY(ry);
    pupil.translate(s * mx + nx * 0.035 + s * (tx / tl) * 0.05, dy - 0.28, mz + nz * 0.035 + (tz / tl) * 0.05); // 眼珠偏向船頭
    body.add(mesh(white, BIG_COL.eye), mesh(pupil, BIG_COL.pupil));
  }
  // 兩側輪胎碰墊
  for (const s of [-1, 1]) for (const z of [-0.35, 0.3, 0.95].map(k => k * L)) {
    const t = new THREE.TorusGeometry(0.16, 0.065, 5, 8); t.rotateY(Math.PI / 2); t.translate(s * 1.14, dy + 0.02, z);
    body.add(mesh(t, BIG_COL.fender));
  }
  // 駕駛座木箱（船尾左邊）
  const d0 = BIG_SEATS[0];
  body.add(mesh(boxG(0.5, 0.34, 0.45, d0.x, dy + 0.17, d0.z), BIG_COL.seat));
  // 船尾開放式遮陽架：4 根金色柱＋紅色橫條（不是整片頂，從後上方看得到駕駛和乘客）
  const cz0 = d0.z - 0.55, cz1 = L - 0.12, top = dy + 1.55;
  for (const x of [-0.95, 0.95]) for (const z of [cz0, cz1]) body.add(mesh(cylG(0.04, top - dy - 0.4, x, (top + dy + 0.4) / 2, z), BIG_COL.post));
  const slats: THREE.BufferGeometry[] = [];
  for (const x of [-0.95, 0.95]) slats.push(boxG(0.08, 0.08, cz1 - cz0 + 0.1, x, top, (cz0 + cz1) / 2));
  for (let i = 0; i < 4; i++) slats.push(boxG(2.0, 0.05, 0.12, 0, top + 0.06, cz0 + ((cz1 - cz0) * i) / 3));
  body.add(mesh(mergeGeometries(slats), BIG_COL.roof)); slats.forEach(x => x.dispose());
  // 短桅杆（船頭）＋頂上紅旗
  const mz0 = -L + 0.75, mTop = dy + 2.1;
  body.add(mesh(cylG(0.05, mTop - dy - 0.6, 0, (mTop + dy + 0.6) / 2, mz0), BIG_COL.mast));
  const ball = new THREE.SphereGeometry(0.07, 6, 4); ball.translate(0, mTop + 0.04, mz0); body.add(mesh(ball, BIG_COL.post));
  body.add(mesh(boxG(0.02, 0.3, 0.48, 0, mTop - 0.2, mz0 + 0.27), BIG_COL.roof));
  // 三角彩旗：桅杆頂拉到遮陽架前兩角
  const flagsBy: THREE.BufferGeometry[][] = FLAG_COLS.map(() => []);
  const lines: THREE.BufferGeometry[] = [];
  const pA = new THREE.Vector3(0, mTop - 0.08, mz0);
  let n = 0;
  for (const x of [-0.95, 0.95]) {
    const pB = new THREE.Vector3(x, top + 0.02, cz0);
    lines.push(rodG(pA, pB));
    const along = pB.clone().sub(pA);
    for (let i = 1; i <= 9; i++) { const p = pA.clone().addScaledVector(along, i / 10); flagsBy[n++ % FLAG_COLS.length].push(pennantG(p, along)); }
  }
  body.add(mesh(mergeGeometries(lines), 0x3a3a3a)); lines.forEach(x => x.dispose());
  flagsBy.forEach((gs, i) => { if (gs.length) { const m = mesh(mergeGeometries(gs), FLAG_COLS[i]); (m.material as THREE.MeshLambertMaterial).side = THREE.DoubleSide; body.add(m); gs.forEach(x => x.dispose()); } });
  // 舷外機（比膠筏的掛得高，軸比較長）＋舵柄伸到駕駛手邊
  const motor = new THREE.Group(); motor.position.set(0, dy, L + 0.05); body.add(motor);
  const cowl = mesh(new THREE.BoxGeometry(0.46, 0.55, 0.6), BIG_COL.motor); cowl.position.y = 0.38; motor.add(cowl);
  const cowlTop = mesh(new THREE.BoxGeometry(0.42, 0.1, 0.55), BIG_COL.roof); cowlTop.position.y = 0.7; motor.add(cowlTop);
  const shaft = mesh(new THREE.BoxGeometry(0.12, 1.2, 0.16), 0x3a3e44); shaft.position.set(0, -0.5, 0.05); motor.add(shaft);
  const foot = mesh(new THREE.BoxGeometry(0.16, 0.16, 0.42), 0x3a3e44); foot.position.set(0, -1.08, 0.05); motor.add(foot);
  const prop = new THREE.Group(); prop.position.set(0, -1.08, 0.3); motor.add(prop);
  for (let i = 0; i < 3; i++) { const bl = mesh(new THREE.BoxGeometry(0.04, 0.26, 0.06), 0xb0b4b8); bl.rotation.z = i * 2.09; prop.add(bl); }
  const tl2 = L + 0.05 - d0.z - 0.2;
  const tiller = mesh(new THREE.CylinderGeometry(0.028, 0.032, tl2, 6), BIG_COL.motor); tiller.rotation.x = Math.PI / 2 + 0.03; tiller.position.set(0, 0.52, -tl2 / 2 - 0.1); motor.add(tiller);
  const grip = mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 8), 0xc0502a); grip.rotation.x = Math.PI / 2; grip.position.set(0, 0.51, -tl2 - 0.1); motor.add(grip);
  const tillerEnd = new THREE.Object3D(); tillerEnd.position.set(0, 0.51, -tl2 - 0.12); motor.add(tillerEnd);
  const seat = new THREE.Object3D(); seat.position.set(d0.x, d0.y, d0.z); body.add(seat);
  const stack = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.3, 0.5), lam(0x5a5446), 1); stack.count = 0; body.add(stack);
  return { g, body, prop, arm: null, stack, flash: lam(BIG_COL.wall), motor, tillerEnd, seat };
}

/** 遠模：十幾個方塊（船身、舷牆、遮陽架、桅杆） */
export function bigFarParts(box: (w: number, h: number, d: number, x: number, y: number, z: number, hex: number) => THREE.BufferGeometry) {
  const L = HL(), dy = BIG.deckY;
  return [
    box(2.1, dy + 0.12, 2 * L - 1.1, 0, (dy - 0.18) / 2 - 0.0, 0.5, BIG_COL.hull),
    box(1.2, dy + 0.12, 1.0, 0, (dy - 0.18) / 2, -L + 0.6, BIG_COL.hull),
    box(2.14, 0.08, 2 * L - 1.1, 0, dy - 0.06, 0.5, BIG_COL.stripe),
    box(0.1, 0.42, 2 * L - 1.4, -1.02, dy + 0.21, 0.6, BIG_COL.wall), box(0.1, 0.42, 2 * L - 1.4, 1.02, dy + 0.21, 0.6, BIG_COL.wall),
    box(1.4, 0.7, 0.9, 0, dy + 0.35, -L + 0.65, BIG_COL.wall),
    box(2.0, 0.08, 1.3, 0, dy + 1.6, L - 0.75, BIG_COL.roof),
    box(0.08, 1.15, 0.08, -0.95, dy + 1.0, L - 0.2, BIG_COL.post), box(0.08, 1.15, 0.08, 0.95, dy + 1.0, L - 0.2, BIG_COL.post),
    box(0.1, 1.5, 0.1, 0, dy + 1.35, -L + 0.75, BIG_COL.mast), box(0.02, 0.3, 0.48, 0, dy + 1.9, -L + 1.0, BIG_COL.roof),
    box(0.46, 0.55, 0.6, 0, dy + 0.38, L + 0.05, BIG_COL.motor),
  ];
}
