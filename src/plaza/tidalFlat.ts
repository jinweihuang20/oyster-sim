import * as THREE from 'three';
import type { MatFn } from '../dm/weapons';
import { rboxEnv, rcyl } from '../core/geo';
import { TIDAL_FLAT } from './layout';
import { hoistClearsRack } from './hoistLayout';

type AddFn = (
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  pos: [number, number, number],
  parent: THREE.Object3D,
  cast?: boolean,
) => THREE.Mesh;

export type RackPole = { x: number; y: number; z: number; h: number; rx?: number; rz?: number };

/**
 * 養殖竹架的位置：每排兩根直竿＋一根橫竿，竿上吊蚵串。
 * 廣場和碼頭之間那座「漁港過磅吊架」換掉靠碼頭那側兩排中間的一段（hoistClearsRack），其餘竹架照舊。
 */
export function tidalRackLayout(lowDetail = false) {
  const { xInner, xOuter, zMin, zMax } = TIDAL_FLAT;
  const width = Math.abs(xInner - xOuter);
  const mudW = width * 0.62;
  const rows = lowDetail ? 3 : 4;
  const polesPerRow = lowDetail ? 5 : 7;
  const rowX0 = xInner - 2.2;
  const rowGap = (mudW - 3.2) / Math.max(1, rows - 1);
  const uprights: RackPole[] = [];
  const beams: RackPole[] = [];
  const hangAt: { x: number; y: number; z: number }[] = [];
  const cleared: { row: number; z: number }[] = [];
  const rowX: number[] = [];
  for (let r = 0; r < rows; r++) {
    const rx = rowX0 - r * rowGap;
    rowX.push(rx);
    const z0 = zMin + 1.6;
    const z1 = zMax - 1.6;
    for (let i = 0; i < polesPerRow; i++) {
      const t = i / Math.max(1, polesPerRow - 1);
      const pz = z0 + (z1 - z0) * t;
      if (hoistClearsRack(rx - 0.55, pz)) { cleared.push({ row: r, z: pz }); continue; }
      const h = 1.15 + (i % 3) * 0.08;
      uprights.push({ x: rx, y: h * 0.5, z: pz, h });
      uprights.push({ x: rx - 1.1, y: h * 0.5, z: pz, h });
      beams.push({ x: rx - 0.55, y: h * 0.78, z: pz, h: 1.15, rz: Math.PI / 2 });
      if (!lowDetail || i % 2 === 0) {
        hangAt.push({ x: rx - 0.25, y: h, z: pz }, { x: rx - 0.85, y: h, z: pz });
      }
    }
  }
  return { uprights, beams, hangAt, cleared, rows, rowX };
}

/**
 * 廣場西側潮間帶：泥灘＋淺水＋養殖竹架示意（可走；互動之後再加）。
 * 座標：棚西外側往西到 WALK_BOUND_WEST。
 */
export function makePlazaTidalFlat(
  M: MatFn,
  add: AddFn,
  lowDetail = false,
): { group: THREE.Group } {
  const g = new THREE.Group();
  g.name = 'plazaTidalFlat';

  const { xInner, xOuter, zMin, zMax } = TIDAL_FLAT;
  const width = Math.abs(xInner - xOuter);
  const depth = zMax - zMin;
  const cx = (xInner + xOuter) * 0.5;
  const cz = (zMin + zMax) * 0.5;

  // 泥灘（貼棚外側大半）
  const mudW = width * 0.62;
  const mudX = xInner - mudW * 0.5;
  const mud = M(0x5a4a32, { roughness: 0.96, metalness: 0.02 });
  add(rboxEnv(mudW, 0.04, depth), mud, [mudX, -0.015, cz], g, false);
  // 濕泥斑紋
  const wet = M(0x4a3a28, { roughness: 0.92 });
  for (const [dx, dz, sx, sz] of [
    [-1.2, -3.5, 2.8, 2.2], [1.5, 2.0, 3.2, 1.8], [-0.5, 5.5, 2.4, 2.6], [2.0, -6.0, 2.6, 2.0],
  ] as const) {
    add(rboxEnv(sx, 0.02, sz), wet, [mudX + dx, -0.005, cz + dz], g, false);
  }

  // 淺水（更外側）
  const waterW = width - mudW + 0.4;
  const waterX = xOuter + waterW * 0.5;
  const water = M(0x3a6a78, {
    roughness: 0.35,
    metalness: 0.15,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  add(rboxEnv(waterW, 0.06, depth * 0.98), water, [waterX, -0.04, cz], g, false);
  // 水底泥
  add(rboxEnv(waterW * 0.98, 0.03, depth * 0.96), M(0x3a3020, { roughness: 1 }), [waterX, -0.08, cz], g, false);

  // 養殖竹架／插竿：直竿＋橫竿 InstancedMesh，少 draw call
  const bamboo = M(0x8a6a38, { roughness: 0.88 });
  const rope = M(0xc8b070, { roughness: 0.8 });
  const segs = lowDetail ? 4 : 6;
  const { uprights, beams, hangAt } = tidalRackLayout(lowDetail);
  const poleGeo = rcyl(0.037, 0.042, 1, segs);
  const beamGeo = rcyl(0.028, 0.028, 1, 4);
  const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
  const _e = new THREE.Euler();
  const poleIM = new THREE.InstancedMesh(poleGeo, bamboo, uprights.length);
  poleIM.castShadow = !lowDetail;
  uprights.forEach((u, i) => {
    _p.set(u.x, u.y, u.z);
    _q.identity();
    _s.set(1, u.h, 1);
    _m.compose(_p, _q, _s);
    poleIM.setMatrixAt(i, _m);
  });
  poleIM.instanceMatrix.needsUpdate = true;
  g.add(poleIM);
  const beamIM = new THREE.InstancedMesh(beamGeo, bamboo, beams.length);
  beams.forEach((b, i) => {
    _p.set(b.x, b.y, b.z);
    _e.set(0, 0, b.rz ?? 0);
    _q.setFromEuler(_e);
    _s.set(1, b.h, 1);
    _m.compose(_p, _q, _s);
    beamIM.setMatrixAt(i, _m);
  });
  beamIM.instanceMatrix.needsUpdate = true;
  g.add(beamIM);
  const shell = M(0xb8a888, { roughness: 0.75 });
  for (const h of hangAt) {
    add(rcyl(0.012, 0.012, 0.35, 3), rope, [h.x, h.y * 0.55, h.z], g, false);
    add(rboxEnv(0.08, 0.04, 0.06), shell, [h.x, h.y * 0.35, h.z], g, false);
  }

  // 零星浮標／石塊
  const buoy = M(0xd04040, { roughness: 0.55 });
  for (const [x, z] of [
    [xOuter + 1.8, -4.5], [xOuter + 2.4, 1.2], [xOuter + 1.5, 6.0], [xInner - 4.5, -8.0],
  ] as const) {
    add(rcyl(0.1, 0.12, 0.28, segs), buoy, [x, 0.08, z], g, false);
    add(rcyl(0.02, 0.02, 0.5, 3), M(0x333333), [x, -0.15, z], g, false);
  }
  const rock = M(0x6a6860, { roughness: 0.95 });
  for (const [x, z, s] of [
    [xInner - 1.5, -7.5, 0.35], [xInner - 3.0, 4.2, 0.28], [mudX - 1.0, 0.5, 0.4],
  ] as const) {
    add(rboxEnv(s * 1.4, s * 0.5, s), rock, [x, s * 0.15, z], g, false);
  }

  return { group: g };
}
