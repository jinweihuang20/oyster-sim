import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PlayerRig } from './character';
import { weldSoup } from './weld';
import { acquireAtlas, releaseAtlas, atlasable, type AvatarAtlas } from './avatarAtlas';

const MERGED = 'mergedLimb';
const SOURCE = 'mergeSource';
export const NO_MERGE = 'noMerge';

const sharedMats = new Map<string, THREE.MeshStandardMaterial>();

function sharedSolid(opts: { metal: number; rough: number; em: number; emi: number; ro: number }) {
  const key = `s:${opts.metal.toFixed(2)}:${opts.rough.toFixed(2)}:${opts.em}:${opts.emi.toFixed(2)}:r${opts.ro}`;
  let m = sharedMats.get(key);
  if (m) return m;
  m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: opts.rough,
    metalness: opts.metal,
    emissive: opts.em,
    emissiveIntensity: opts.emi,
    flatShading: false,
  });
  if (opts.ro) m.userData.forceRenderOrder = opts.ro;
  sharedMats.set(key, m);
  return m;
}

function stdOf(mat: THREE.Material): THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | null {
  if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) return mat as THREE.MeshStandardMaterial;
  if ((mat as THREE.MeshLambertMaterial).isMeshLambertMaterial) return mat as THREE.MeshLambertMaterial;
  return null;
}

function bucketKey(mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial, renderOrder: number) {
  const mapId = (mat as THREE.MeshStandardMaterial).map?.id ?? 0;
  const metal = (mat as THREE.MeshStandardMaterial).metalness ?? 0;
  const rough = (mat as THREE.MeshStandardMaterial).roughness ?? 0.78;
  const em = mat.emissive?.getHex?.() ?? 0;
  const emi = mat.emissiveIntensity ?? 0;
  if (mapId) return `t:${mapId}:${metal.toFixed(2)}:${rough.toFixed(2)}:${em}:${emi.toFixed(2)}:r${renderOrder >= 1 ? 1 : 0}`;
  return `c:${metal.toFixed(2)}:${rough.toFixed(2)}:${em}:${emi.toFixed(2)}:r${renderOrder >= 1 ? 1 : 0}`;
}

function materialForBucket(
  key: string,
  src: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial,
  renderOrder: number,
) {
  if (key.startsWith('t:')) {
    // 同一個貼圖／表面參數共用一份材質（服飾 canvas 本來就有快取）
    let m = sharedMats.get(key);
    if (m) return m;
    m = src.clone() as THREE.MeshStandardMaterial;
    if (src.map) m.map = src.map;
    sharedMats.set(key, m);
    return m;
  }
  const metal = (src as THREE.MeshStandardMaterial).metalness ?? 0;
  const rough = (src as THREE.MeshStandardMaterial).roughness ?? 0.78;
  return sharedSolid({
    metal, rough,
    em: src.emissive?.getHex?.() ?? 0,
    emi: src.emissiveIntensity ?? 0,
    ro: renderOrder >= 1 ? 1 : 0,
  });
}

function isMesh(o: THREE.Object3D): o is THREE.Mesh {
  return (o as THREE.Mesh).isMesh === true && !(o as THREE.InstancedMesh).isInstancedMesh;
}

function underExcluded(o: THREE.Object3D, group: THREE.Object3D, exclude: Set<THREE.Object3D>) {
  let p: THREE.Object3D | null = o;
  while (p && p !== group) {
    if (exclude.has(p)) return true;
    p = p.parent;
  }
  return p !== group;
}

function hasNoMerge(o: THREE.Object3D) {
  let p: THREE.Object3D | null = o;
  while (p) {
    if (p.userData[NO_MERGE]) return true;
    p = p.parent;
  }
  return false;
}

function collect(group: THREE.Object3D, exclude: Set<THREE.Object3D>) {
  const out: THREE.Mesh[] = [];
  group.traverse(o => {
    if (!isMesh(o) || !o.geometry) return;
    if (o.userData[MERGED] || hasNoMerge(o)) return;
    if (Array.isArray(o.material)) return;
    if (underExcluded(o, group, exclude)) return;
    // 光頭會把基本髮塊藏起來。合成不看 visible，否則這層皮色蓋會被烤回頭上。
    if (o.userData.baseHair && !o.visible) return;
    out.push(o);
  });
  return out;
}

function withVertexColors(src: THREE.BufferGeometry, color: THREE.Color) {
  const g = src.index ? src.toNonIndexed() : src.clone();
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = color.r;
    col[i * 3 + 1] = color.g;
    col[i * 3 + 2] = color.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function disposeMergedIn(group: THREE.Object3D) {
  const gone: THREE.Mesh[] = [];
  group.traverse(o => {
    if (isMesh(o) && o.userData[MERGED]) gone.push(o);
  });
  for (const m of gone) {
    m.removeFromParent();
    m.geometry.dispose();
  }
}

function mergeGroup(group: THREE.Object3D, exclude: Set<THREE.Object3D>) {
  disposeMergedIn(group);
  const sources = collect(group, exclude);
  if (!sources.length) return;

  group.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();

  type Bucket = {
    key: string;
    mat: THREE.Material;
    geos: THREE.BufferGeometry[];
    toDispose: THREE.BufferGeometry[];
    sources: THREE.Mesh[];
    ro: number;
    cast: boolean;
    recv: boolean;
  };
  const buckets = new Map<string, Bucket>();

  for (const mesh of sources) {
    const srcMat = stdOf(mesh.material as THREE.Material);
    if (!srcMat || srcMat.visible === false) {
      mesh.visible = true;
      delete mesh.userData[SOURCE];
      continue;
    }
    const ro = mesh.renderOrder >= 1 ? 1 : 0;
    const key = bucketKey(srcMat, mesh.renderOrder);
    const mat = materialForBucket(key, srcMat, mesh.renderOrder);
    let b = buckets.get(key);
    if (!b) {
      b = { key, mat, geos: [], toDispose: [], sources: [], ro, cast: false, recv: false };
      buckets.set(key, b);
    }
    b.cast = b.cast || mesh.castShadow;
    b.recv = b.recv || mesh.receiveShadow;
    if (mesh.renderOrder > b.ro) b.ro = mesh.renderOrder;

    const baked = key.startsWith('c:')
      ? withVertexColors(mesh.geometry, srcMat.color)
      : (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone());
    baked.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
    b.geos.push(baked);
    b.toDispose.push(baked);
    b.sources.push(mesh);

    mesh.userData[SOURCE] = true;
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
  }

  for (const b of buckets.values()) {
    if (!b.geos.length) continue;
    let combined: THREE.BufferGeometry | null = null;
    try {
      combined = b.geos.length === 1 ? b.geos[0].clone() : mergeGeometries(b.geos, false);
    } catch {
      combined = null;
    }
    b.toDispose.forEach(g => g.dispose());
    // 合併失敗時要把來源 mesh 重新顯示，否則袖套／髮片會整組消失
    if (!combined) {
      for (const mesh of b.sources) {
        mesh.visible = true;
        delete mesh.userData[SOURCE];
      }
      continue;
    }
    const mesh = new THREE.Mesh(combined, b.mat);
    mesh.name = MERGED;
    mesh.userData[MERGED] = true;
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.recv;
    mesh.renderOrder = b.ro;
    mesh.frustumCulled = true;
    group.add(mesh);
  }
}

/** 手臂曾被 merge 藏起來的來源 mesh 全部恢復顯示，並清掉舊的合併 mesh。 */
function restoreArmMeshes(group: THREE.Object3D | undefined) {
  if (!group) return;
  disposeMergedIn(group);
  group.traverse((o) => {
    if (!isMesh(o)) return;
    if (o.userData[SOURCE] || o.visible === false) {
      // 基本髮塊不在手臂上；手臂上被 merge 藏住的一律救回
      o.visible = true;
      delete o.userData[SOURCE];
    }
  });
}

const SKINNED = 'avatarSkinned';
const SKEL_UD = 'avatarSkel';
const ATLAS_UD = 'avatarAtlas';

/**
 * 蒙皮骨架用的 Skeleton：骨頭就是原本的關節 group（Bone 不必是 THREE.Bone，只看 matrixWorld），
 * 所以既有姿勢程式照舊轉 group。關節或其上層被藏（手、槍架、頭貼臉淡出）時，
 * 那根骨頭的頂點收成一點不畫，跟原本藏 group 一樣。
 */
class VisSkeleton extends THREE.Skeleton {
  top: THREE.Object3D | null = null;
  update() {
    super.update();
    const bones = this.bones;
    const out = this.boneMatrices;
    for (let i = 0; i < bones.length; i++) {
      if (boneVisible(bones[i]!, this.top!)) continue;
      const o = i * 16;
      out.fill(0, o, o + 16);
      out[o + 15] = 1;
    }
  }
}

function disposeSkinned(rig: PlayerRig) {
  const outer = rig.outer;
  for (const c of [...outer.children]) {
    if (!c.userData[SKINNED]) continue;
    c.removeFromParent();
    const sm = c as THREE.Mesh;
    sm.geometry.dispose();
    const mm = sm.material as THREE.Material;
    if (mm?.userData?.skinOwned) mm.dispose();
  }
  const sk = outer.userData[SKEL_UD] as THREE.Skeleton | undefined;
  if (sk) { sk.dispose(); delete outer.userData[SKEL_UD]; }
  const at = outer.userData[ATLAS_UD] as AvatarAtlas | undefined;
  if (at) { releaseAtlas(at); delete outer.userData[ATLAS_UD]; }
}

/** 相對 top 的矩陣（只乘本地矩陣，不受 outer 自身縮放／位置影響） */
function relTo(o: THREE.Object3D, top: THREE.Object3D, out: THREE.Matrix4) {
  out.identity();
  const chain: THREE.Object3D[] = [];
  for (let p: THREE.Object3D | null = o; p && p !== top; p = p.parent) chain.push(p);
  for (let i = chain.length - 1; i >= 0; i--) {
    const c = chain[i]!;
    c.updateMatrix();
    out.multiply(c.matrix);
  }
  return out;
}

const SRC_LAYERS = 'skinSrcLayers';

function restoreSources(meshes: THREE.Mesh[]) {
  for (const m of meshes) delete m.userData[SOURCE];
}

/** 蒙皮來源（layers 藏）還原；舊分段合併藏的（visible＝false）也照舊救回，基本髮塊除外 */
function unhideSources(top: THREE.Object3D) {
  top.traverse(o => {
    if (!isMesh(o) || !o.userData[SOURCE]) return;
    if (o.userData[SRC_LAYERS] != null) {
      o.layers.mask = o.userData[SRC_LAYERS] as number;
      delete o.userData[SRC_LAYERS];
    } else if (!o.userData.baseHair) {
      o.visible = true;
    }
    delete o.userData[SOURCE];
  });
}

/**
 * 整個人依材質分桶，每桶一個 SkinnedMesh（每頂點只跟一根骨頭，權重 1）。
 * 成功回 true；任何一步失敗回 false，呼叫端改走舊的分段合併。
 */
function skinAvatar(rig: PlayerRig): boolean {
  const outer = rig.outer;
  const joints = [
    rig.torso, rig.head, rig.hatG,
    rig.legL, rig.legR, rig.shinL, rig.shinR,
    rig.upperL, rig.lowerL, rig.upperR, rig.lowerR,
    rig.handL, rig.handR,
  ].filter(Boolean) as THREE.Object3D[];
  if (!joints.length) return false;
  const stops = new Set<THREE.Object3D>([...joints, rig.weaponMount, rig.shoulderL, rig.shoulderR].filter(Boolean));

  type Src = { mesh: THREE.Mesh; bone: number };
  const srcs: Src[] = [];
  joints.forEach((j, bi) => {
    const ex = new Set(stops); ex.delete(j);
    for (const m of collect(j, ex)) srcs.push({ mesh: m, bone: bi });
  });
  if (!srcs.length) return false;

  const boneInv: THREE.Matrix4[] = [];
  const tmp = new THREE.Matrix4();
  for (const j of joints) {
    relTo(j, outer, tmp);
    if (Math.abs(tmp.determinant()) < 1e-10) return false;
    boneInv.push(tmp.clone().invert());
  }

  // 一般部位：全部進同一桶（圖集＋頂點色＋每頂點粗糙度／金屬度／自發光），一個人一次畫完。
  // 透明／雙面貼圖、進不了圖集的貼圖、自帶頂點色等特殊材質另外分桶（仍是蒙皮）。
  type Ent = { g: THREE.BufferGeometry; ro: number; map: THREE.Texture | null; rough: number; metal: number; em: THREE.Color; color: THREE.Color };
  type Bucket = { key: string; mat: THREE.Material; geos: THREE.BufferGeometry[]; ro: number; cast: boolean; recv: boolean };
  const main: Ent[] = [];
  let mainCast = false, mainRecv = false;
  const buckets = new Map<string, Bucket>();
  const used: THREE.Mesh[] = [];
  const baseGeo = (mesh: THREE.Mesh, bone: number, keepUv: boolean, weld = false) => {
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    if (!src.getAttribute('normal')) src.computeVertexNormals();
    // 焊回有索引（CR-46）：同一位置／法線／UV 的頂點共用，外觀不變、蒙皮頂點運算約少 6 倍
    const g = weld ? weldSoup(src, keepUv) : new THREE.BufferGeometry();
    if (!weld) {
      g.setAttribute('position', src.getAttribute('position'));
      g.setAttribute('normal', src.getAttribute('normal'));
    }
    const n = g.getAttribute('position').count;
    if (keepUv) {
      const uv = g.getAttribute('uv') ?? src.getAttribute('uv');
      g.setAttribute('uv', uv && uv.count === n ? uv : new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    const si = new Uint16Array(n * 4);
    const sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = bone; sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    g.applyMatrix4(relTo(mesh, outer, tmp));
    src.dispose();
    return g;
  };
  const fill3 = (n: number, c: THREE.Color) => {
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    return new THREE.BufferAttribute(a, 3);
  };
  try {
    for (const { mesh, bone } of srcs) {
      const srcMat = stdOf(mesh.material as THREE.Material);
      if (!srcMat || srcMat.visible === false) {
        mesh.visible = true;
        delete mesh.userData[SOURCE];
        continue;
      }
      const map = srcMat.map ?? null;
      // 純色部位跟舊合併一樣一律當不透明單面（舊版也是烤進共用純色材質）；
      // 貼圖部位若透明／雙面／進不了圖集，才另外分桶保留原材質
      const special = srcMat.vertexColors
        || (!!map && (!atlasable(map) || srcMat.transparent || srcMat.alphaTest > 0 || srcMat.side !== THREE.FrontSide));
      used.push(mesh);
      if (!special) {
        const std = srcMat as THREE.MeshStandardMaterial;
        const em = (srcMat.emissive ? srcMat.emissive.clone() : new THREE.Color(0)).multiplyScalar(srcMat.emissiveIntensity ?? 1);
        main.push({
          g: baseGeo(mesh, bone, !!map, true), ro: mesh.renderOrder, map,
          rough: std.isMeshStandardMaterial ? std.roughness : 0.78,
          metal: std.isMeshStandardMaterial ? std.metalness : 0,
          em, color: srcMat.color.clone(),
        });
        mainCast = mainCast || mesh.castShadow;
        mainRecv = mainRecv || mesh.receiveShadow;
        continue;
      }
      const key = bucketKey(srcMat, mesh.renderOrder) + `:x${srcMat.transparent ? 1 : 0}${srcMat.polygonOffset ? 1 : 0}${srcMat.side}${srcMat.vertexColors ? 1 : 0}`;
      let b = buckets.get(key);
      if (!b) {
        const m = srcMat.clone() as THREE.MeshStandardMaterial;
        if (srcMat.map) m.map = srcMat.map;
        m.userData.skinOwned = true;
        b = { key, mat: m, geos: [], ro: 0, cast: false, recv: false };
        buckets.set(key, b);
      }
      b.cast = b.cast || mesh.castShadow;
      b.recv = b.recv || mesh.receiveShadow;
      if (mesh.renderOrder > b.ro) b.ro = mesh.renderOrder;
      const g = baseGeo(mesh, bone, !!srcMat.map, !srcMat.vertexColors);
      if (!srcMat.vertexColors) {
        // 每桶材質是來源的複本，顏色留在材質上
      } else if (!mesh.geometry.getAttribute('color')) {
        g.setAttribute('color', fill3(g.getAttribute('position').count, new THREE.Color(1, 1, 1)));
      } else {
        const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
        g.setAttribute('color', src.getAttribute('color'));
      }
      b.geos.push(g);
    }
  } catch {
    for (const e of main) e.g.dispose();
    for (const b of buckets.values()) b.geos.forEach(g => g.dispose());
    restoreSources(used);
    return false;
  }

  let atlas: AvatarAtlas | undefined;
  type Built = { geo: THREE.BufferGeometry; mat: THREE.Material; ro: number; cast: boolean; recv: boolean; atlas?: AvatarAtlas };
  const built: Built[] = [];
  const fail = () => {
    for (const x of built) x.geo.dispose();
    for (const e of main) e.g.dispose();
    for (const b of buckets.values()) b.geos.forEach(g => g.dispose());
    releaseAtlas(atlas);
    restoreSources(used);
    return false;
  };
  if (main.length) {
    try {
      atlas = acquireAtlas(main.map(e => e.map).filter(Boolean) as THREE.Texture[]);
      // 依 renderOrder 排：同深度時後畫的贏，袖套／貼片照舊蓋在手臂上
      main.sort((x, y) => x.ro - y.ro);
      const geos: THREE.BufferGeometry[] = [];
      for (const e of main) {
        const g = e.g;
        const n = g.getAttribute('position').count;
        const uvOut = new Float32Array(n * 2);
        if (e.map) {
          const uv = g.getAttribute('uv');
          e.map.updateMatrix();
          const me = e.map.matrix.elements;
          for (let i = 0; i < n; i++) {
            const u = uv.getX(i), v = uv.getY(i);
            uvOut[i * 2] = me[0]! * u + me[3]! * v + me[6]!;
            uvOut[i * 2 + 1] = me[1]! * u + me[4]! * v + me[7]!;
          }
        } else uvOut.fill(0.5);
        g.setAttribute('uv', new THREE.BufferAttribute(uvOut, 2));
        g.setAttribute('color', fill3(n, e.color));
        const rm = new Float32Array(n * 2);
        for (let i = 0; i < n; i++) { rm[i * 2] = e.rough; rm[i * 2 + 1] = e.metal; }
        g.setAttribute('aRM', new THREE.BufferAttribute(rm, 2));
        g.setAttribute('aEm', fill3(n, e.em));
        const r = (e.map && atlas.rects.get(e.map.id)) || atlas.white;
        const ra = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) ra.set(r, i * 4);
        g.setAttribute('aRect', new THREE.BufferAttribute(ra, 4));
        geos.push(g);
      }
      const geo = geos.length === 1 ? geos[0]!.clone() : mergeGeometries(geos, false);
      geos.forEach(g => g.dispose());
      main.length = 0;
      if (!geo) return fail();
      built.push({ geo, mat: atlas.mat, ro: 0, cast: mainCast, recv: mainRecv, atlas });
    } catch {
      return fail();
    }
  }
  for (const b of buckets.values()) {
    let geo: THREE.BufferGeometry | null = null;
    try { geo = b.geos.length === 1 ? b.geos[0]!.clone() : mergeGeometries(b.geos, false); } catch { geo = null; }
    b.geos.forEach(g => g.dispose());
    b.geos.length = 0;
    if (!geo) return fail();
    built.push({ geo, mat: b.mat, ro: b.ro, cast: b.cast, recv: b.recv });
  }

  const skel = new VisSkeleton(joints as unknown as THREE.Bone[], boneInv);
  skel.top = outer;
  outer.userData[SKEL_UD] = skel;
  outer.userData[ATLAS_UD] = atlas;
  for (const { geo, mat, ro, cast, recv } of built) {
    const sm = new THREE.SkinnedMesh(geo, mat);
    sm.name = SKINNED;
    sm.userData[SKINNED] = true;
    sm.userData[MERGED] = true;
    sm.castShadow = cast;
    sm.receiveShadow = recv;
    sm.renderOrder = ro;
    // 頂點在 outer 座標；bindMatrix＝單位，骨頭反矩陣也取相對 outer
    sm.bind(skel, new THREE.Matrix4());
    // 可視錐：每根骨頭各自一顆小球（綁定時算好），每次裁剪依骨頭目前位置合成外框，
    // 不用一顆超大的固定球（人在畫面邊緣外也會被誤畫）
    installBoneBounds(sm, joints, boneInv, outer);
    sm.frustumCulled = true;
    outer.add(sm);
  }
  for (const m of used) {
    // 用 layers 藏（不動 visible）：visible 留給遊戲本身的開關，例如光頭藏基本髮塊，重烘時才分得出來
    m.userData[SOURCE] = true;
    m.userData[SRC_LAYERS] = m.layers.mask;
    m.layers.mask = 0;
  }
  return true;
}


const BONE_CULL = 'skinBoneCull';
// 蒙皮人物的可視錐測試改成逐骨頭小球（跟以前逐段合併時一樣準），其他物件照舊
{
  const proto = THREE.Frustum.prototype as THREE.Frustum & { __skinCull?: boolean };
  if (!proto.__skinCull) {
    const orig = proto.intersectsObject;
    proto.intersectsObject = function (this: THREE.Frustum, o: THREE.Object3D) {
      const f = o.userData?.[BONE_CULL] as ((fr: THREE.Frustum) => boolean) | undefined;
      return f ? f(this) : orig.call(this, o);
    };
    proto.__skinCull = true;
  }
}

function boneVisible(b: THREE.Object3D, top: THREE.Object3D) {
  for (let p: THREE.Object3D | null = b; p && p !== top; p = p.parent) if (!p.visible) return false;
  return true;
}

const _bb = new THREE.Box3();
const _bc = new THREE.Vector3();
const _bm = new THREE.Matrix4();
const _bi = new THREE.Matrix4();
const _bv = new THREE.Vector3();

/** 每根骨頭的頂點球（骨頭本地座標），裁剪時依骨頭現況合成 mesh 本地的包圍球 */
function installBoneBounds(sm: THREE.SkinnedMesh, joints: THREE.Object3D[], boneInv: THREE.Matrix4[], outer: THREE.Object3D) {
  const geo = sm.geometry;
  const pos = geo.getAttribute('position');
  const si = geo.getAttribute('skinIndex');
  const boxes = joints.map(() => new THREE.Box3());
  for (let i = 0; i < pos.count; i++) {
    const b = si.getX(i);
    _bv.fromBufferAttribute(pos, i).applyMatrix4(boneInv[b]!);
    boxes[b]!.expandByPoint(_bv);
  }
  const spheres: { bone: number; c: THREE.Vector3; r: number }[] = [];
  boxes.forEach((bx, bi) => {
    if (bx.isEmpty()) return;
    const sp = bx.getBoundingSphere(new THREE.Sphere());
    spheres.push({ bone: bi, c: sp.center.clone(), r: sp.radius + 0.02 });
  });
  const ws = new THREE.Sphere();
  sm.userData[BONE_CULL] = (fr: THREE.Frustum) => {
    for (const s of spheres) {
      const bone = joints[s.bone]!;
      if (!boneVisible(bone, outer)) continue;
      ws.center.copy(s.c).applyMatrix4(bone.matrixWorld);
      ws.radius = s.r * bone.matrixWorld.getMaxScaleOnAxis();
      if (fr.intersectsSphere(ws)) return true;
    }
    return false;
  };
  const out = new THREE.Sphere();
  geo.computeBoundingBox();
  geo.boundingBox!.getBoundingSphere(out);
  geo.boundingSphere = out.clone();
  Object.defineProperty(sm, 'boundingSphere', {
    configurable: true,
    get() {
      _bb.makeEmpty();
      _bi.copy(outer.matrixWorld).invert();
      for (const s of spheres) {
        const bone = joints[s.bone]!;
        if (!boneVisible(bone, outer)) continue;
        _bm.multiplyMatrices(_bi, bone.matrixWorld);
        _bc.copy(s.c).applyMatrix4(_bm);
        const r = s.r * _bm.getMaxScaleOnAxis();
        _bb.expandByPoint(_bv.set(_bc.x - r, _bc.y - r, _bc.z - r));
        _bb.expandByPoint(_bv.set(_bc.x + r, _bc.y + r, _bc.z + r));
      }
      if (_bb.isEmpty()) out.set(_bc.set(0, 0, 0), 0);
      else _bb.getBoundingSphere(out);
      return out;
    },
    set() { /* 由骨頭即時計算 */ },
  });
}

/** 舊做法：依四肢／頭／軀幹各自合併（蒙皮失敗時的備援） */
function legacyMerge(rig: PlayerRig) {
  const exclude = new Set<THREE.Object3D>([
    rig.head, rig.hatG,
    rig.upperL, rig.lowerL, rig.upperR, rig.lowerR,
    rig.handL, rig.handR, rig.weaponMount,
    rig.shoulderL, rig.shoulderR,
    rig.legL, rig.legR, rig.shinL, rig.shinR,
  ].filter(Boolean));

  mergeGroup(rig.torso, exclude);
  mergeGroup(rig.head, new Set([rig.hatG].filter(Boolean)));
  mergeGroup(rig.hatG, new Set());
  for (const g of [rig.upperL, rig.lowerL, rig.upperR, rig.lowerR, rig.handL, rig.handR]) {
    restoreArmMeshes(g);
  }
  for (const g of [rig.legL, rig.legR]) {
    if (!g) continue;
    const shins = new Set<THREE.Object3D>();
    if (g === rig.legL && rig.shinL) shins.add(rig.shinL);
    if (g === rig.legR && rig.shinR) shins.add(rig.shinR);
    mergeGroup(g, shins);
  }
  if (rig.shinL) mergeGroup(rig.shinL, new Set());
  if (rig.shinR) mergeGroup(rig.shinR, new Set());
}

/**
 * 把整個人合成少數幾個蒙皮 mesh（每種材質一個，約 2～4 次 draw call）；
 * 動畫仍轉原本的關節 group（它們就是骨頭）。換裝後請再呼叫。
 * outer 標 NO_MERGE（商店縮圖）時完全不合併。
 */
export function rebuildAvatarMerged(rig: PlayerRig | null | undefined) {
  if (!rig?.outer) return;
  disposeSkinned(rig);
  for (const g of [rig.torso, rig.head, rig.hatG, rig.legL, rig.legR, rig.shinL, rig.shinR]) if (g) disposeMergedIn(g);
  if (rig.outer.userData[NO_MERGE]) {
    // 縮圖等：全部用原始 mesh
    unhideSources(rig.outer);
    rig.outer.traverse(o => {
      if (isMesh(o) && o.userData[SOURCE]) { o.visible = true; delete o.userData[SOURCE]; }
    });
    return;
  }
  unhideSources(rig.outer);
  if (!skinAvatar(rig)) legacyMerge(rig);
}
