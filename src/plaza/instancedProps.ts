import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rboxEnv, rcyl } from '../core/geo';
import type { MatFn } from '../dm/weapons';
import { CHAIR_SEAT_Y } from './props';

export type ChairPose = { x: number; z: number; yaw: number; key: string; /** 預設地面；機關槍高台等要抬高 */ y?: number };

const _d = new THREE.Object3D();
const _c = new THREE.Color();

function instMat(src: THREE.Material) {
  const m = src.clone();
  m.userData.sharedMat = true;
  return m;
}

/** 選位墊：一個 InstancedMesh，用 instanceColor／instanceOpacity 對應佔用與高亮 */
export function makeInstancedPads(poses: ChairPose[], M: MatFn, lo: boolean) {
  const geo = new THREE.CylinderGeometry(0.28, 0.28, 0.025, 16);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthWrite: false });
  void lo;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float instanceOpacity;\nvarying float vInstOp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInstOp = instanceOpacity;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vInstOp;')
      .replace('#include <dithering_fragment>', 'gl_FragColor.a *= vInstOp;\n#include <dithering_fragment>');
  };
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, poses.length));
  im.name = 'seatPadsIM';
  im.count = poses.length;
  im.castShadow = false;
  im.receiveShadow = false;
  im.renderOrder = 2;
  const opacity = new Float32Array(Math.max(1, poses.length));
  im.geometry.setAttribute('instanceOpacity', new THREE.InstancedBufferAttribute(opacity, 1));
  const index = new Map<string, number>();
  const busy = new Uint8Array(poses.length);
  const hi = new Uint8Array(poses.length);
  const dummy = _d;
  for (let i = 0; i < poses.length; i++) {
    const p = poses[i];
    index.set(p.key, i);
    dummy.position.set(p.x, p.y ?? 0.015, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    im.setMatrixAt(i, dummy.matrix);
    opacity[i] = 0.28;
    _c.setHex(0x5a9ad0);
    im.setColorAt(i, _c);
  }
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  (im.geometry.getAttribute('instanceOpacity') as THREE.InstancedBufferAttribute).needsUpdate = true;
  // 位置固定：用所有 instance 算外接球，就能正常視錐裁剪（不在鏡頭裡就不畫）
  im.computeBoundingSphere();
  im.computeBoundingBox();

  function flush(i: number) {
    if (hi[i]) {
      _c.setHex(0x7ec85a);
      opacity[i] = 0.75;
    } else if (busy[i]) {
      _c.setHex(0xc45c26);
      opacity[i] = 0.55;
    } else {
      _c.setHex(0x5a9ad0);
      opacity[i] = 0.28;
    }
    im.setColorAt(i, _c);
  }

  function setPad(key: string, state: { busy?: boolean; highlight?: boolean }) {
    const i = index.get(key);
    if (i == null) return;
    if (state.busy != null) busy[i] = state.busy ? 1 : 0;
    if (state.highlight != null) hi[i] = state.highlight ? 1 : 0;
    flush(i);
  }

  function apply() {
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    (im.geometry.getAttribute('instanceOpacity') as THREE.InstancedBufferAttribute).needsUpdate = true;
  }

  return { mesh: im, index, setPad, apply, keys: () => index.keys() };
}

type Part = {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  /** 每椅一個；或提供 offsets 變成每椅多個（椅腳） */
  offsets: [number, number, number][];
  rotX?: number;
  cast?: boolean;
};

/** 一張椅子的零件烘成一個頂點色幾何（零件顏色寫進頂點色） */
function chairGeo(parts: Part[]) {
  const geos: THREE.BufferGeometry[] = [];
  const local = new THREE.Object3D();
  for (const part of parts) {
    const col = (part.mat as THREE.MeshLambertMaterial).color ?? new THREE.Color(0xffffff);
    for (const off of part.offsets) {
      local.position.set(off[0], off[1], off[2]);
      local.rotation.set(part.rotX ?? 0, 0, 0);
      local.scale.set(1, 1, 1);
      local.updateMatrix();
      const g0 = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
      for (const k of Object.keys(g0.attributes)) if (k !== 'position' && k !== 'normal') g0.deleteAttribute(k);
      if (!g0.getAttribute('normal')) g0.computeVertexNormals();
      g0.applyMatrix4(local.matrix);
      const n = g0.getAttribute('position').count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
      g0.setAttribute('color', new THREE.BufferAttribute(a, 3));
      geos.push(g0);
    }
  }
  const out = mergeGeometries(geos, false)!;
  geos.forEach(g => g.dispose());
  return out;
}

/** 依 x、z 中位數切成 4 包，鏡頭只看到一部分廣場時其餘幾包可被視錐裁掉 */
function splitPoses(poses: ChairPose[]): ChairPose[][] {
  if (poses.length < 16) return [poses];
  const med = (arr: number[]) => { const s = [...arr].sort((a, b) => a - b); return s[s.length >> 1]; };
  const mx = med(poses.map(p => p.x));
  const halves = [poses.filter(p => p.x < mx), poses.filter(p => p.x >= mx)];
  const out: ChairPose[][] = [];
  for (const h of halves) {
    if (!h.length) continue;
    const mz = med(h.map(p => p.z));
    const a = h.filter(p => p.z < mz), b = h.filter(p => p.z >= mz);
    if (a.length) out.push(a);
    if (b.length) out.push(b);
  }
  return out;
}

/**
 * 塑膠圓椅：整張椅子烘成一個頂點色幾何，依位置分 4 包 InstancedMesh（最多 4 個 draw call）。
 * 每包算好外接球、打開視錐裁剪；坐墊高亮墊另見 makeInstancedPads。
 */
export function makeInstancedPlazaChairs(poses: ChairPose[], M: MatFn, lo: boolean) {
  const group = new THREE.Group();
  group.name = 'plazaChairsIM';
  const seatMat = M(0x3a7ac0, { roughness: 0.55 });
  const ringMat = M(0x2f6aaf);
  const legMat = M(0x2a5a90, { roughness: 0.7 });
  const backMat = M(0x3480c8, { roughness: 0.55 });
  const parts: Part[] = [
    { geo: rcyl(0.2, 0.21, 0.05, 14), mat: seatMat, offsets: [[0, CHAIR_SEAT_Y, 0]], cast: !lo },
    { geo: rcyl(0.18, 0.19, 0.03, 12), mat: ringMat, offsets: [[0, CHAIR_SEAT_Y - 0.04, 0]] },
    { geo: rcyl(0.022, 0.028, CHAIR_SEAT_Y - 0.02, 6), mat: legMat, offsets: [[0.12, (CHAIR_SEAT_Y - 0.02) / 2, 0.12], [-0.12, (CHAIR_SEAT_Y - 0.02) / 2, 0.12], [0.12, (CHAIR_SEAT_Y - 0.02) / 2, -0.12], [-0.12, (CHAIR_SEAT_Y - 0.02) / 2, -0.12]] },
    { geo: new THREE.TorusGeometry(0.13, 0.012, 6, 16), mat: legMat, offsets: [[0, 0.14, 0]], rotX: Math.PI / 2 },
    { geo: rboxEnv(0.34, 0.08, 0.04), mat: backMat, offsets: [[0, CHAIR_SEAT_Y + 0.22, 0.16]], cast: !lo },
    { geo: rboxEnv(0.04, 0.28, 0.04), mat: backMat, offsets: [[-0.12, CHAIR_SEAT_Y + 0.12, 0.16], [0.12, CHAIR_SEAT_Y + 0.12, 0.16]] },
  ];
  const geo = chairGeo(parts);
  for (const p of parts) p.geo.dispose();
  [seatMat, ringMat, legMat, backMat].forEach(m => m.dispose());
  const mat = instMat(M(0xffffff, { roughness: 0.6 }));
  (mat as THREE.MeshLambertMaterial).vertexColors = true;
  const dummy = _d;
  for (const chunk of splitPoses(poses)) {
    const im = new THREE.InstancedMesh(geo, mat, Math.max(1, chunk.length));
    im.count = chunk.length;
    im.castShadow = !lo;
    im.receiveShadow = !lo;
    im.userData.sharedGeo = true;
    chunk.forEach((p, k) => {
      dummy.position.set(p.x, 0, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(k, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.computeBoundingBox();
    group.add(im);
  }
  const pads = makeInstancedPads(poses, M, lo);
  group.add(pads.mesh);
  return { group, pads };
}
