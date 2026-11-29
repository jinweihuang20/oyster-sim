import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BufferGeometry } from 'three';
import * as THREE from 'three';

/** 手機／省電：方塊取代圓角、圓柱少段，降面數 */
let geoLo = false;
export function setGeoLowDetail(on: boolean) { geoLo = !!on; }
export function geoLowDetail() { return geoLo; }

/**
 * 圓角方塊（本機／遠端玩家）：一律保留圓角。
 * segments 低以保持 low-poly 體量、不重算骨架。
 */
/** CR-46：遠端角色建模時把圓角段數壓到 1（每塊 300→108 面）；本機角色與商店縮圖不受影響 */
let segCap = 99;
export function rboxSegCap() { return segCap; }
export function withRboxSegCap<T>(cap: number, fn: () => T): T {
  const prev = segCap; segCap = Math.min(prev, cap);
  try { return fn(); } finally { segCap = prev; }
}
/** 遠端低面數：最小邊小於此值的小零件（耳、眼、嘴、鞋底、細帶）改純方塊 12 面 */
export const LOW_PLAIN_MIN = 0.06;
export function rbox(w: number, h: number, d: number, segments = 2, radiusRatio = 0.14): BufferGeometry {
  const m = Math.min(w, h, d);
  const radius = Math.min(m * radiusRatio, m * 0.42);
  if (segCap <= 1) {
    if (m < LOW_PLAIN_MIN || radius < 0.004) return new THREE.BoxGeometry(w, h, d).toNonIndexed();
    return chamferBox(w, h, d, radius);
  }
  return toCreasedNormals(new RoundedBoxGeometry(w, h, d, Math.max(1, segments), radius));
}

/**
 * 斜角方塊（44 面）：6 面＋12 條斜邊＋8 個角三角。外形近似 1 段圓角（108 面），
 * 斜邊與面夾角 45° < 60° 會被 crease 平滑，看起來仍是圓角；UV 沿用 BoxGeometry 各面投影。
 */
export function chamferBox(w: number, h: number, d: number, r: number): BufferGeometry {
  const X = w / 2, Y = h / 2, Z = d / 2, x = X - r, y = Y - r, z = Z - r;
  const pos: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => { pos.push(...a, ...b, ...c); };
  const quad = (a: number[], b: number[], c: number[], e: number[]) => { tri(a, b, c); tri(a, c, e); };
  for (const s of [-1, 1]) {
    // 主面（逆時針朝外）
    if (s > 0) {
      quad([X, -y, z], [X, -y, -z], [X, y, -z], [X, y, z]);
      quad([-x, Y, z], [x, Y, z], [x, Y, -z], [-x, Y, -z]);
      quad([-x, -y, Z], [x, -y, Z], [x, y, Z], [-x, y, Z]);
    } else {
      quad([-X, -y, -z], [-X, -y, z], [-X, y, z], [-X, y, -z]);
      quad([-x, -Y, -z], [x, -Y, -z], [x, -Y, z], [-x, -Y, z]);
      quad([x, -y, -Z], [-x, -y, -Z], [-x, y, -Z], [x, y, -Z]);
    }
  }
  // 斜邊與角：依外向法線自動修正繞序
  const P: number[][] = [];
  const edge = (a: number[], b: number[], c: number[], e: number[]) => { P.push(a, b, c, a, c, e); };
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    edge([sx * X, sy * y, -z], [sx * X, sy * y, z], [sx * x, sy * Y, z], [sx * x, sy * Y, -z]);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    edge([sx * X, -y, sz * z], [sx * X, y, sz * z], [sx * x, y, sz * Z], [sx * x, -y, sz * Z]);
  }
  for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    edge([-x, sy * Y, sz * z], [x, sy * Y, sz * z], [x, sy * y, sz * Z], [-x, sy * y, sz * Z]);
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    P.push([sx * X, sy * y, sz * z], [sx * x, sy * Y, sz * z], [sx * x, sy * y, sz * Z]);
  }
  for (let i = 0; i < P.length; i += 3) {
    const [a, b, c] = [P[i], P[i + 1], P[i + 2]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const cx = a[0] + b[0] + c[0], cy = a[1] + b[1] + c[1], cz = a[2] + b[2] + c[2];
    if (nx * cx + ny * cy + nz * cz >= 0) tri(a, b, c); else tri(a, c, b);
  }
  // 主面也統一檢查繞序（上面手寫若有誤也會被修正）
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 9) {
    const a = pos.slice(i, i + 3), b = pos.slice(i + 3, i + 6), c = pos.slice(i + 6, i + 9);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const ok = nx * (a[0] + b[0] + c[0]) + ny * (a[1] + b[1] + c[1]) + nz * (a[2] + b[2] + c[2]) >= 0;
    out.set(a, i); out.set(ok ? b : c, i + 3); out.set(ok ? c : b, i + 6);
  }
  const uv = new Float32Array((out.length / 3) * 2);
  for (let t = 0; t < out.length; t += 9) {
    // 以三角形法線的主軸決定投影面（與 BoxGeometry 各面 UV 方向一致）
    const ax = out[t + 3] - out[t], ay = out[t + 4] - out[t + 1], az = out[t + 5] - out[t + 2];
    const bx = out[t + 6] - out[t], by = out[t + 7] - out[t + 1], bz = out[t + 8] - out[t + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const anx = Math.abs(nx), any = Math.abs(ny), anz = Math.abs(nz);
    for (let k = 0; k < 3; k++) {
      const px = out[t + k * 3], py = out[t + k * 3 + 1], pz = out[t + k * 3 + 2];
      let u: number, v: number;
      if (anx >= any && anx >= anz) { u = nx > 0 ? 0.5 - pz / d : 0.5 + pz / d; v = 0.5 + py / h; }
      else if (any >= anz) { u = 0.5 + px / w; v = ny > 0 ? 0.5 - pz / d : 0.5 + pz / d; }
      else { u = nz > 0 ? 0.5 + px / w : 0.5 - px / w; v = 0.5 + py / h; }
      const o = (t / 3 + k) * 2;
      uv[o] = u; uv[o + 1] = v;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(out, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return toCreasedNormals(g, Math.PI / 3);
}

/**
 * NPC 人物（工寮剝蚵阿婆、廣場攤販、單挑對手等）：低面數，與遠端玩家同一套（CR-46）——
 * 大塊 44 面斜角方塊、小零件（最小邊 < 0.06：眼嘴耳、鞋帶、腳趾、鞋底、椅腳）純方塊 12 面。
 */
export function rboxNpc(w: number, h: number, d: number): BufferGeometry {
  return withRboxSegCap(1, () => rbox(w, h, d));
}

/** 場景道具：一般 1 段圓角；手機／省電改純方塊降面（人物請用 rbox／rboxNpc） */
export function rboxEnv(w: number, h: number, d: number, radiusRatio = 0.13): BufferGeometry {
  if (geoLo) return new THREE.BoxGeometry(w, h, d);
  return rbox(w, h, d, 1, radiusRatio);
}

/** 既有幾何套用折角平滑法線（不改頂點位置／縮放） */
export function crease(g: BufferGeometry, angle = Math.PI / 3): BufferGeometry {
  return toCreasedNormals(g, angle);
}

export function rcyl(
  rt: number, rb: number, h: number, seg = 8,
  openEnded = false,
): BufferGeometry {
  const s = geoLo || segCap <= 1 ? Math.min(seg, segCap <= 1 ? 6 : 5) : seg;
  return crease(new THREE.CylinderGeometry(rt, rb, h, s, 1, openEnded));
}
