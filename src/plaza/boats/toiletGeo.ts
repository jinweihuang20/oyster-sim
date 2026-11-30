/**
 * 壽島馬桶外觀（座標見 ../toiletMark.ts）：舊水泥塊（邊角缺口、下面一圈碎石墊在水裡）＋白色蹲式馬桶（橢圓便盆＋前端圓罩）。
 * 頂點色、不加貼圖。回兩組：水泥（霧面，跟碼頭同材質）、瓷（亮面），各合成一個 mesh。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TOILET_MARK as T } from '../toiletMark';
import { tint } from './isletGeo';

const CON = 0x8d8b86, CON_D = 0x6f6d68, CON_L = 0xa5a29b, RUB = 0x5e5c58, RUB_D = 0x4a4844;
const WHITE = 0xf6f6f2, WHITE_S = 0xd9dcdc, HOLE = 0x3a3c3e;

/** 邊角缺一塊的水泥塊：不規則多邊形擠出 */
function chippedSlab(w: number, d: number, y0: number, y1: number, hex: number) {
  const hw = w / 2, hd = d / 2;
  const pts: [number, number][] = [
    [-hw + 0.18, -hd], [hw - 0.32, -hd], [hw - 0.2, -hd + 0.06], [hw, -hd + 0.22], [hw, hd - 0.1], [hw - 0.12, hd],
    [-hw + 0.5, hd], [-hw + 0.38, hd - 0.1], [-hw + 0.2, hd - 0.04], [-hw, hd - 0.26], [-hw, -hd + 0.12], [-hw + 0.06, -hd + 0.04],
  ];
  const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false });
  // Shape 在 XY、擠出沿 +Z → 轉成 XZ 平面、往上擠
  g.rotateX(Math.PI / 2); g.translate(0, y1, 0);
  return tint(g, hex);
}

function oval(rx: number, rz: number, h: number, y: number, z: number, hex: number, seg: number) {
  const g = new THREE.CylinderGeometry(1, 1, h, seg); g.scale(rx, 1, rz); g.translate(0, y, z); return tint(g, hex);
}

/** 世界座標的兩組零件；lo＝手機省電（段數少一點） */
export function toiletParts(lo = false): { concrete: THREE.BufferGeometry; porcelain: THREE.BufferGeometry } {
  const seg = lo ? 10 : 16;
  const con: THREE.BufferGeometry[] = [], por: THREE.BufferGeometry[] = [];
  const top = 0.6, bot = 0;
  // 水泥塊本體＋頂面一圈淺色（風化）＋側面暗色水痕
  con.push(chippedSlab(2.5, 1.5, bot, top, CON));
  con.push(chippedSlab(2.3, 1.3, top, top + 0.015, CON_L));
  con.push(chippedSlab(2.52, 1.52, bot, 0.18, CON_D));
  // 墊在水裡的碎石（水面在塊底附近，看起來立在岸邊淺水）
  const rocks: [number, number, number, number, number][] = [
    [-1.3, -0.7, 0.55, 0.32, 0.5], [1.25, 0.65, 0.6, 0.3, 0.45], [0.9, -0.85, 0.4, 0.26, 0.35], [-1.0, 0.8, 0.45, 0.24, 0.4], [1.45, -0.2, 0.35, 0.22, 0.4],
  ];
  rocks.forEach(([x, z, sx, sy, sz], i) => {
    const g = new THREE.BoxGeometry(sx, sy, sz); g.rotateY(i * 0.9 + 0.3); g.translate(x, bot - 0.05 + sy * 0.3, z); con.push(tint(g, i % 2 ? RUB : RUB_D));
  });
  { const g = new THREE.CylinderGeometry(1.75, 1.95, 0.9, lo ? 7 : 9); g.scale(1, 1, 0.72); g.translate(0, bot - 0.5, 0); con.push(tint(g, RUB_D)); }
  // 一塊掉在旁邊的小碎塊
  { const g = new THREE.BoxGeometry(0.28, 0.16, 0.22); g.rotateY(0.6); g.rotateZ(0.2); g.translate(-0.9, top + 0.08, -0.48); con.push(tint(g, CON)); }

  // 蹲式馬桶（實物約 0.6 × 0.42 m；地標本體，再放大 TS 倍才從碼頭看得到）：長邊轉成沿水泥塊長邊（x），從碼頭看是側面
  const y0 = top + 0.015, TS = 1.7;
  const pp: THREE.BufferGeometry[] = [];
  pp.push(oval(0.2, 0.34, 0.06, 0.03, 0, WHITE, seg));                 // 外緣
  pp.push(oval(0.145, 0.24, 0.02, 0.052, -0.06, WHITE_S, seg));          // 便盆內凹（淺灰顯得往下凹）
  pp.push(oval(0.045, 0.055, 0.01, 0.064, -0.22, HOLE, lo ? 6 : 8));    // 排水口
  {
    // 前端圓罩：上半、+z 半邊的球（開口朝便盆）
    const g = new THREE.SphereGeometry(1, seg, lo ? 4 : 6, 0, Math.PI, 0, Math.PI / 2);
    g.scale(0.16, 0.14, 0.13); g.translate(0, 0.055, 0.19); pp.push(tint(g, WHITE));
    // 罩口：半圓內壁（淺灰），看起來是往裡凹的開口
    const m = new THREE.CircleGeometry(1, seg, 0, Math.PI); m.rotateY(Math.PI); m.scale(0.14, 0.12, 1); m.translate(0, 0.056, 0.195); pp.push(tint(m, WHITE_S));
  }
  { const g = mergeGeometries(pp); pp.forEach(p => p.dispose()); g.scale(TS, TS, TS); g.rotateY(Math.PI / 2); g.translate(0.06, y0, 0); por.push(g); }

  const place = (list: THREE.BufferGeometry[]) => {
    const g = mergeGeometries(list); list.forEach(p => p.dispose());
    g.scale(T.scale, T.scale, T.scale);
    // 塊頂放大後的高度對齊 topY；塊底大約在水面附近
    g.translate(0, T.topY - top * T.scale, 0);
    g.rotateY(T.yaw); g.translate(T.x, 0, T.z);
    g.computeBoundingSphere();
    return g;
  };
  // 馬桶要跟水泥塊一起縮放、旋轉
  return { concrete: place(con), porcelain: place(por) };
}
