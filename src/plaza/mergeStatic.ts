import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type MergeStats = { considered: number; merged: number; created: number };

export function countMeshes(root: THREE.Object3D): number {
  let n = 0;
  root.traverse(o => { if ((o as THREE.Mesh).isMesh) n++; });
  return n;
}

function matKey(mat: THREE.Material): string | null {
  if ((mat as THREE.MeshBasicMaterial).visible === false) return null;
  if (mat instanceof THREE.MeshStandardMaterial) {
    return [
      'std', mat.color.getHex(), mat.roughness, mat.metalness,
      mat.transparent ? 1 : 0, mat.opacity, mat.side,
      mat.map?.id ?? 0, mat.emissive.getHex(), mat.emissiveIntensity,
      mat.flatShading ? 1 : 0,
    ].join(':');
  }
  if (mat instanceof THREE.MeshLambertMaterial) {
    return [
      'lam', mat.color.getHex(),
      mat.transparent ? 1 : 0, mat.opacity, mat.side,
      mat.map?.id ?? 0, mat.emissive.getHex(), mat.emissiveIntensity,
    ].join(':');
  }
  if (mat instanceof THREE.MeshBasicMaterial) {
    return [
      'bas', mat.color.getHex(),
      mat.transparent ? 1 : 0, mat.opacity, mat.side,
      mat.map?.id ?? 0, mat.blending, mat.depthWrite ? 1 : 0,
    ].join(':');
  }
  return null;
}

function underNoMerge(o: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = o;
  while (p) {
    if (p.userData.noMerge || p.userData.noLod) return true;
    p = p.parent;
  }
  return false;
}

/**
 * 不會動的背景建築／地形：同材質 mesh 用 mergeGeometries 合成單一 Mesh，少 draw call。
 * 略過 InstancedMesh、多材質、動畫（userData.noMerge／noLod）、以及 skip()。
 */
export function mergeStaticMeshes(
  root: THREE.Object3D,
  opts?: { skip?: (mesh: THREE.Mesh) => boolean; name?: string },
): MergeStats {
  root.updateMatrixWorld(true);
  const skip = opts?.skip;
  const collected: THREE.Mesh[] = [];
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    if ((m as THREE.InstancedMesh).isInstancedMesh) return;
    if (Array.isArray(m.material)) return;
    if (underNoMerge(m)) return;
    const mat = m.material as THREE.Material;
    if (!mat || mat.visible === false) return;
    if (!matKey(mat)) return;
    if (skip?.(m)) return;
    collected.push(m);
  });

  type Bucket = { meshes: THREE.Mesh[]; mat: THREE.Material; cast: boolean; recv: boolean };
  const buckets = new Map<string, Bucket>();
  for (const m of collected) {
    const mat = m.material as THREE.Material;
    const key = `${matKey(mat)}|c${m.castShadow ? 1 : 0}|r${m.receiveShadow ? 1 : 0}`;
    let b = buckets.get(key);
    if (!b) {
      b = { meshes: [], mat, cast: m.castShadow, recv: m.receiveShadow };
      buckets.set(key, b);
    }
    b.meshes.push(m);
  }

  const dest = new THREE.Group();
  dest.name = opts?.name ?? 'mergedStatic';
  dest.userData.mergedStatic = true;
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const _xf = new THREE.Matrix4();
  let merged = 0;
  let created = 0;

  for (const b of buckets.values()) {
    if (b.meshes.length < 2) continue;
    const geos: THREE.BufferGeometry[] = [];
    for (const m of b.meshes) {
      const src = m.geometry;
      const g = src.index ? src.toNonIndexed() : src.clone();
      g.applyMatrix4(_xf.multiplyMatrices(invRoot, m.matrixWorld));
      geos.push(g);
    }
    let combined: THREE.BufferGeometry | null = null;
    try {
      combined = mergeGeometries(geos, false);
    } catch {
      combined = null;
    }
    geos.forEach(g => g.dispose());
    if (!combined) continue;
    const mesh = new THREE.Mesh(combined, b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.recv;
    mesh.name = 'merged';
    dest.add(mesh);
    created++;
    merged += b.meshes.length;
    for (const m of b.meshes) {
      const mat = m.material as THREE.Material;
      m.parent?.remove(m);
      // sharedGeo：幾何可能仍被 InstancedMesh／他處共用，只丟自己 clone 出來的那份
      if (!m.userData.sharedGeo) m.geometry.dispose();
      if (mat !== b.mat && !m.userData.sharedMat) mat.dispose();
    }
  }

  if (created) root.add(dest);
  return { considered: collected.length, merged, created };
}

const _fc = new THREE.Color();

function hasCustomShader(mat: THREE.Material) {
  return mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
}

/** 合併後顏色寫進頂點色時，同一桶可以共用的 Lambert 參數（不含 color） */
function foldKey(m: THREE.Mesh, ignoreShadow = false): string | null {
  const mat = m.material as THREE.Material;
  if (!(mat instanceof THREE.MeshLambertMaterial)) return null;
  if (mat.visible === false || mat.map || mat.alphaMap || mat.emissiveMap || mat.lightMap || mat.aoMap || mat.specularMap || mat.envMap) return null;
  if (hasCustomShader(mat) || mat.userData.noFold) return null;
  return [
    'lamF', mat.side, mat.transparent ? 1 : 0, mat.transparent ? mat.opacity : 1,
    mat.emissive.getHex(), mat.emissiveIntensity, mat.flatShading ? 1 : 0, mat.fog ? 1 : 0,
    mat.depthWrite ? 1 : 0, mat.depthTest ? 1 : 0, mat.alphaTest, mat.polygonOffset ? 1 : 0,
    mat.wireframe ? 1 : 0, ignoreShadow ? 0 : m.castShadow ? 1 : 0, ignoreShadow ? 0 : m.receiveShadow ? 1 : 0, m.renderOrder,
  ].join(':');
}

/** 轉成只有 position／normal／color 的非索引幾何，材質色乘進頂點色，並移到 root 座標 */
function foldedGeo(m: THREE.Mesh, toRoot: THREE.Matrix4): THREE.BufferGeometry | null {
  const src = m.geometry;
  if (!src.getAttribute('position')) return null;
  const g = src.index ? src.toNonIndexed() : src.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
  g.morphAttributes = {};
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const mat = m.material as THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;
  const n = g.getAttribute('position').count;
  const old = mat.vertexColors ? g.getAttribute('color') as THREE.BufferAttribute | undefined : undefined;
  const out = new Float32Array(n * 3);
  _fc.copy(mat.color ?? _fc.setRGB(1, 1, 1));
  for (let i = 0; i < n; i++) {
    const r = old ? old.getX(i) : 1, gg = old ? old.getY(i) : 1, b = old ? old.getZ(i) : 1;
    out[i * 3] = r * _fc.r; out[i * 3 + 1] = gg * _fc.g; out[i * 3 + 2] = b * _fc.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  g.groups = [];
  g.applyMatrix4(toRoot.clone().multiply(m.matrixWorld));
  return g;
}

/**
 * 烘焙之後的第二輪合併：同一種 Lambert 設定（不管顏色）全部併成一個 mesh，
 * 顏色乘進頂點色（Lambert 的 color×vertexColor 與原本完全相同）。
 * 只處理沒有貼圖、沒有自訂 shader 的 Lambert；InstancedMesh／noMerge／noLod／skip() 一律略過。
 */
export function foldMergeStatic(
  root: THREE.Object3D,
  opts?: {
    skip?: (mesh: THREE.Mesh) => boolean;
    name?: string;
    /** 廣場不開陰影（bakedScene）：投影／受影旗標不同也可以併 */
    ignoreShadow?: boolean;
    /** 收集新建的合併 mesh */
    out?: THREE.Mesh[];
  },
): MergeStats {
  root.updateMatrixWorld(true);
  const buckets = new Map<string, THREE.Mesh[]>();
  let considered = 0;
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry || (m as THREE.InstancedMesh).isInstancedMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (Array.isArray(m.material) || underNoMerge(m) || opts?.skip?.(m)) return;
    if (m.morphTargetInfluences?.length) return;
    // 被藏起來的（例如細節 LOD 已關）不要併進常駐的 mesh
    for (let p: THREE.Object3D | null = m; p && p !== root.parent; p = p.parent) if (!p.visible) return;
    const key = foldKey(m, !!opts?.ignoreShadow);
    if (!key) return;
    considered++;
    let b = buckets.get(key);
    if (!b) { b = []; buckets.set(key, b); }
    b.push(m);
  });
  const dest = new THREE.Group();
  dest.name = opts?.name ?? 'foldMerged';
  dest.userData.mergedStatic = true;
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  let merged = 0, created = 0;
  for (const meshes of buckets.values()) {
    if (meshes.length < 2) continue;
    const geos: THREE.BufferGeometry[] = [];
    for (const m of meshes) { const g = foldedGeo(m, toRoot); if (g) geos.push(g); }
    let combined: THREE.BufferGeometry | null = null;
    try { combined = geos.length === meshes.length ? mergeGeometries(geos, false) : null; } catch { combined = null; }
    geos.forEach(g => g.dispose());
    if (!combined) continue;
    const first = meshes[0];
    const mat = (first.material as THREE.MeshLambertMaterial).clone();
    mat.color.setRGB(1, 1, 1);
    mat.vertexColors = true;
    const mesh = new THREE.Mesh(combined, mat);
    mesh.castShadow = meshes.some(m => m.castShadow);
    mesh.receiveShadow = meshes.some(m => m.receiveShadow);
    mesh.renderOrder = first.renderOrder;
    mesh.name = 'foldMerged';
    mesh.userData.lightingBaked = true;
    if (meshes.every(m => m.userData.tpOcclude)) mesh.userData.tpOcclude = true;
    opts?.out?.push(mesh);
    dest.add(mesh);
    created++;
    merged += meshes.length;
    for (const m of meshes) {
      m.parent?.remove(m);
      if (!m.userData.sharedGeo) m.geometry.dispose();
    }
  }
  if (created) root.add(dest);
  return { considered, merged, created };
}

/** 非索引幾何的幾段頂點 → position／normal／color(rgb) 幾何（移到 root 座標） */
function rangesGeo(m: THREE.Mesh, toRoot: THREE.Matrix4, ranges: [number, number][]): THREE.BufferGeometry | null {
  const src = m.geometry;
  if (src.index) return null;
  const pos = src.getAttribute('position') as THREE.BufferAttribute;
  const nrm = src.getAttribute('normal') as THREE.BufferAttribute;
  const col = src.getAttribute('color') as THREE.BufferAttribute;
  if (!pos || !nrm || !col) return null;
  const n = ranges.reduce((a, r) => a + r[1], 0);
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3);
  let o = 0;
  for (const [st, c] of ranges) {
    for (let i = st; i < st + c; i++, o++) {
      P[o * 3] = pos.getX(i); P[o * 3 + 1] = pos.getY(i); P[o * 3 + 2] = pos.getZ(i);
      N[o * 3] = nrm.getX(i); N[o * 3 + 1] = nrm.getY(i); N[o * 3 + 2] = nrm.getZ(i);
      C[o * 3] = col.getX(i); C[o * 3 + 1] = col.getY(i); C[o * 3 + 2] = col.getZ(i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.applyMatrix4(toRoot.clone().multiply(m.matrixWorld));
  return g;
}

const FAR_SKIP_NAMES = new Set(['shedRing', 'charcoalFire', 'cigSmoke', 'seatCushion', 'seatPadsIM']);

/**
 * 遠景剪影：把建築群（已合併、已烘焙）的不透明幾何再併成一個頂點色 mesh（1 個 draw call）。
 * 丟掉面積很小的三角形（圓角、小零件），遠看輪廓不變、三角形少一截。
 */
export function buildFarSilhouette(groups: THREE.Object3D[], root: THREE.Object3D, minTriArea = 0.004): THREE.Group | null {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const lit: THREE.BufferGeometry[] = [], unlit: THREE.BufferGeometry[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const grp of groups) {
    grp.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry || (m as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material)) return;
      for (let p: THREE.Object3D | null = m; p && p !== grp.parent; p = p.parent) {
        if (!p.visible && p.userData._distHid === undefined) return;
        if (FAR_SKIP_NAMES.has(p.name || '')) return;
      }
      const mat = m.material as THREE.Material & { color?: THREE.Color; map?: THREE.Texture | null };
      if (!mat || mat.visible === false || !mat.color) return;
      let g: THREE.BufferGeometry | null;
      if (m.userData.facadeAtlas) {
        // 圖集合併的立面：只收原本會收的那幾段（沒貼圖、不是很透明；userData.silRanges）
        const sr = m.userData.silRanges as [number, number][] | undefined;
        if (!sr?.length) return;
        g = rangesGeo(m, toRoot, sr);
      } else {
        if (mat.map) return;
        if (mat.transparent && mat.opacity < 0.5 && !m.userData.tpOcclude) return;
        g = foldedGeo(m, toRoot);
      }
      if (!g) return;
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
      const col = g.getAttribute('color') as THREE.BufferAttribute;
      const tri = pos.count / 3;
      const keep: number[] = [];
      for (let t = 0; t < tri; t++) {
        a.fromBufferAttribute(pos, t * 3); b.fromBufferAttribute(pos, t * 3 + 1); c.fromBufferAttribute(pos, t * 3 + 2);
        const area = b.sub(a).cross(c.sub(a)).length() * 0.5;
        if (area >= minTriArea) keep.push(t);
      }
      if (!keep.length) { g.dispose(); return; }
      const P = new Float32Array(keep.length * 9), N = new Float32Array(keep.length * 9), C = new Float32Array(keep.length * 9);
      keep.forEach((t, k) => {
        for (let v = 0; v < 3; v++) {
          const si = t * 3 + v, di = (k * 3 + v) * 3;
          P[di] = pos.getX(si); P[di + 1] = pos.getY(si); P[di + 2] = pos.getZ(si);
          N[di] = nrm.getX(si); N[di + 1] = nrm.getY(si); N[di + 2] = nrm.getZ(si);
          C[di] = col.getX(si); C[di + 1] = col.getY(si); C[di + 2] = col.getZ(si);
        }
      });
      g.dispose();
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(P, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      out.setAttribute('color', new THREE.BufferAttribute(C, 3));
      ((mat as THREE.MeshBasicMaterial).isMeshBasicMaterial ? unlit : lit).push(out);
    });
  }
  const out = new THREE.Group();
  out.userData.plazaFarLod = true;
  // 有光照的（Lambert）一個、自發光的（Basic：燈泡、招牌底）一個，夜裡亮的東西遠看仍亮
  for (const [list, unl] of [[lit, false], [unlit, true]] as const) {
    if (!list.length) continue;
    const combined = mergeGeometries(list as THREE.BufferGeometry[], false);
    list.forEach(g => g.dispose());
    if (!combined) continue;
    combined.computeBoundingSphere();
    const mat = unl ? new THREE.MeshBasicMaterial({ vertexColors: true }) : new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(combined, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.name = unl ? 'farLodUnlit' : 'farLodLit';
    out.add(mesh);
  }
  return out.children.length ? out : null;
}
