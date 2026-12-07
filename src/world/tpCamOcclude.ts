/**
 * 第三人稱透視：僅當物件位在「鏡頭 → 玩家」之間時半透明。
 * 射線掃描節流（約 12Hz），透明度每幀插值；避免坐下環視時每幀全場 raycast 卡頓。
 */
import * as THREE from 'three';

const FADE_SPEED = 7;
const FADE_DEPTH = 0.82;
const MAX_HITS = 16;
const SCAN_GAP = 1 / 12;
const WORLD_UP = new THREE.Vector3(0, 1, 0);

type MatSnap = {
  mat: THREE.Material & {
    opacity: number;
    transparent: boolean;
    depthWrite: boolean;
    side: THREE.Side;
    needsUpdate: boolean;
  };
  depthWrite: boolean;
  side: THREE.Side;
  primed: boolean;
};

type FadeRec = { mesh: THREE.Mesh; snaps: MatSnap[]; k: number };

const ray = new THREE.Raycaster();
const from = new THREE.Vector3();
const to = new THREE.Vector3();
const dir = new THREE.Vector3();
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const aim = new THREE.Vector3();
const faded = new Map<THREE.Mesh, FadeRec>();
const want = new Set<THREE.Mesh>();
const ignoreRoots: THREE.Object3D[] = [];
let scanAcc = SCAN_GAP;
/** 連續失敗時冷卻，避免每幀 console.error 刷爆主控台 */
let errCooldown = 0;
let errLogged = false;

const SKIP_NAME = new Set([
  'skyDome', 'sky', 'cigSmoke', 'charcoalFire', 'avatarCigarette', 'seatCushion',
  'shedRing', 'shedLock', 'shedWheel', 'mgFx', 'mgBullet', 'mgCasing', 'mgFlash',
  'plazaPad', 'worldLabel', 'handRig', 'petAnchor', 'plazaTpOcclude', 'plazaFloor',
  // 海面／燈光特效：透視只淡實心場景（碼頭、步道、觀景台），不要把水面弄成半透明
  'plazaSeaWater', 'plazaSeaGlows', 'plazaSeaPools', 'plazaBoatCones',
]);

export function setTpCamOccludeIgnore(roots: THREE.Object3D[]) {
  ignoreRoots.length = 0;
  for (const r of roots) if (r) ignoreRoots.push(r);
}

function underIgnored(o: THREE.Object3D): boolean {
  for (const root of ignoreRoots) {
    let p: THREE.Object3D | null = o;
    while (p) {
      if (p === root) return true;
      p = p.parent;
    }
  }
  return false;
}

function skipObject(o: THREE.Object3D): boolean {
  if (underIgnored(o)) return true;
  if (o.userData?.skipTpOcclude || o.userData?.tpOcclude) return true;
  if ((o as THREE.Light).isLight) return true;
  if ((o as THREE.Sprite).isSprite) return true;
  // 合批的靜態零件（例如吊扇轉子）原本是一般 mesh、會淡；標了 tpFadeOk 的照舊淡
  if ((o as THREE.InstancedMesh).isInstancedMesh && !o.userData?.tpFadeOk) return true;
  let p: THREE.Object3D | null = o;
  while (p) {
    if (p.userData?.skipTpOcclude || p.userData?.tpOcclude) return true;
    const n = p.name || '';
    if (SKIP_NAME.has(n)) return true;
    p = p.parent;
  }
  return false;
}

/** 幾何已 dispose／缺 position 時 raycast 會丟例外 */
function meshRaycastable(mesh: THREE.Mesh): boolean {
  const g = mesh.geometry as THREE.BufferGeometry | undefined;
  if (!g || (g as { disposed?: boolean }).disposed) return false;
  const pos = g.attributes?.position;
  return !!(pos && pos.array && pos.count > 0);
}

function prepareSnaps(mesh: THREE.Mesh): MatSnap[] | null {
  const cached = mesh.userData._tpOccSnaps as MatSnap[] | undefined;
  if (cached) {
    // 材質被換裝／合併換掉後快取失效，避免對已脫離的 mat 設 opacity
    const raw = mesh.material;
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    if (cached.length === list.length && cached.every((s, i) => s.mat === list[i])) return cached;
    delete mesh.userData._tpOccSnaps;
  }
  const raw = mesh.material;
  if (!raw) return null;
  const list = Array.isArray(raw) ? raw : [raw];
  const snaps: MatSnap[] = [];
  const cloned: THREE.Material[] = [];
  for (const m of list) {
    if (!m || !('opacity' in m)) return null;
    let c: MatSnap['mat'];
    try {
      c = m.clone() as MatSnap['mat'];
    } catch {
      return null;
    }
    c.transparent = true;
    c.opacity = 1;
    c.side = THREE.DoubleSide;
    // 延後 needsUpdate：第一次真的淡化時才重編著色器，避免掃到新牆整批卡頓
    snaps.push({ mat: c, depthWrite: m.depthWrite !== false, side: m.side, primed: false });
    cloned.push(c);
  }
  mesh.material = Array.isArray(raw) ? cloned : cloned[0]!;
  mesh.userData._tpOccSnaps = snaps;
  return snaps;
}

function applyWallStyle(rec: FadeRec) {
  const op = 1 - rec.k * 0.8;
  for (const s of rec.snaps) {
    if (!s.mat) continue;
    if (!s.primed && rec.k > 0.02) {
      s.mat.needsUpdate = true;
      s.primed = true;
    }
    s.mat.opacity = op;
    s.mat.transparent = true;
    s.mat.depthWrite = op > FADE_DEPTH;
    s.mat.side = THREE.DoubleSide;
  }
}

function restoreRec(rec: FadeRec) {
  for (const s of rec.snaps) {
    if (!s.mat) continue;
    s.mat.opacity = 1;
    s.mat.transparent = true;
    s.mat.depthWrite = s.depthWrite;
    s.mat.side = s.side;
  }
}

export function clearTpCamOcclude() {
  for (const rec of faded.values()) {
    try { restoreRec(rec); } catch { /* */ }
  }
  faded.clear();
  want.clear();
  scanAcc = SCAN_GAP;
  cand.length = 0;
  candAge = CAND_REFRESH;
}

/** 這棵樹上的網格若正在半透明，先還原並移出透視清單（拆除／離開場景時呼叫） */
export function releaseTpCamOccludeTree(root: THREE.Object3D) {
  root.traverse(o => {
    if (!(o as THREE.Mesh).isMesh) return;
    const mesh = o as THREE.Mesh;
    const rec = faded.get(mesh);
    if (rec) {
      try { restoreRec(rec); } catch { /* */ }
      faded.delete(mesh);
    }
    want.delete(mesh);
    delete mesh.userData._tpOccSnaps;
    delete mesh.userData._tpOccChunks;
  });
  candAge = CAND_REFRESH;
}

/** 測試用：重建並回傳目前會參與第三人稱透視射線的網格 */
export function listTpCamOccludeMeshes(scene: THREE.Scene, camera: THREE.Camera): THREE.Mesh[] {
  refreshCand(collectRoots(scene, camera));
  return cand.slice();
}

export function tickTpCamOcclude(
  dt: number,
  scene: THREE.Scene,
  camera: THREE.Camera,
  focus: THREE.Vector3,
  enabled: boolean,
  snap = false,
) {
  if (errCooldown > 0) {
    errCooldown -= dt;
    return;
  }
  try {
    tickInner(dt, scene, camera, focus, enabled, snap);
  } catch (e) {
    if (!errLogged) {
      errLogged = true;
      console.error('tpCamOcclude', e);
    }
    clearTpCamOcclude();
    // 短暫冷卻，避免每幀刷錯
    errCooldown = 1.5;
  }
}

function collectRoots(scene: THREE.Scene, camera: THREE.Camera): THREE.Object3D[] {
  // plazaSea 掛在 scene 下、與 plazaWorld 同層（碼頭／護岸／步道／沙洲）；只掃 plazaWorld 會讓釣魚第三人稱穿不過這些場景
  const plaza = scene.getObjectByName('plazaWorld');
  const sea = scene.getObjectByName('plazaSea');
  if (plaza || sea) {
    const roots: THREE.Object3D[] = [];
    if (plaza) roots.push(plaza);
    if (sea) roots.push(sea);
    return roots;
  }
  const roots: THREE.Object3D[] = [];
  for (const c of scene.children) {
    if (c === camera || underIgnored(c)) continue;
    if ((c as THREE.Camera).isCamera) continue;
    roots.push(c);
  }
  return roots;
}

/**
 * 候選物件（CR-46 降溫）：以前每次掃描都對整個 plazaWorld 遞迴 raycast，
 * 隱藏物件、遠端角色（SkinnedMesh 要逐頂點 CPU 蒙皮）、InstancedMesh 都先算完三角形才被 skipObject 丟掉，
 * 在 24 人廣場吃掉主執行緒約一半。改成走訪時就剪枝，結果相同（被剪掉的本來就不會淡化）。
 */
const cand: THREE.Mesh[] = [];
let candAge = 99;
const CAND_REFRESH = 0.5;
function prunable(o: THREE.Object3D): boolean {
  if (!o.visible) return true;
  if (o.userData?.skipTpOcclude || o.userData?.tpOcclude) return true;
  if (o.name && SKIP_NAME.has(o.name)) return true;
  if ((o as THREE.Light).isLight || (o as THREE.Camera).isCamera) return true;
  if ((o as THREE.Sprite).isSprite || (o as THREE.SkinnedMesh).isSkinnedMesh) return true;
  // 合批的靜態零件（吊扇轉子等）標了 tpFadeOk 的照舊參與
  if ((o as THREE.InstancedMesh).isInstancedMesh && !o.userData?.tpFadeOk) return true;
  if ((o as THREE.Points).isPoints || (o as THREE.Line).isLine) return true;
  for (const r of ignoreRoots) if (o === r) return true;
  return false;
}
function collectCand(o: THREE.Object3D) {
  if (prunable(o)) return;
  if ((o as THREE.Mesh).isMesh && meshRaycastable(o as THREE.Mesh)) cand.push(o as THREE.Mesh);
  for (const c of o.children) collectCand(c);
}
function refreshCand(roots: THREE.Object3D[]) {
  cand.length = 0;
  for (const r of roots) {
    // 根節點的祖先若被藏／標記略過，整棵都不用掃
    let p: THREE.Object3D | null = r.parent, skip = false;
    while (p) { if (!p.visible || p.userData?.skipTpOcclude || (p.name && SKIP_NAME.has(p.name))) { skip = true; break; } p = p.parent; }
    if (!skip) collectCand(r);
  }
  candAge = 0;
}

/** 大型合併網格（碼頭、海堤等上萬面）：分塊包圍盒，只測射線經過的那幾塊三角形 */
const CHUNK = 96;
const BIG_TRIS = 1200;
type Chunks = { geo: THREE.BufferGeometry; ver: number; boxes: THREE.Box3[] };
const _inv = new THREE.Matrix4();
const _lray = new THREE.Ray();
const _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _vc = new THREE.Vector3(), _hit = new THREE.Vector3(), _nrm = new THREE.Vector3();
const _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3();
const _sph = new THREE.Sphere();
function triCount(g: THREE.BufferGeometry) {
  const n = g.index ? g.index.count : g.attributes.position.count;
  return Math.floor(n / 3);
}
function vidx(g: THREE.BufferGeometry, i: number) { return g.index ? g.index.getX(i) : i; }
function chunksOf(mesh: THREE.Mesh): Chunks {
  const g = mesh.geometry as THREE.BufferGeometry;
  const pos = g.attributes.position;
  const ver = (pos as THREE.BufferAttribute).version ?? 0;
  const c = mesh.userData._tpOccChunks as Chunks | undefined;
  if (c && c.geo === g && c.ver === ver) return c;
  // 分塊涵蓋整份幾何；drawRange（例如分棟裁剪）在射線時才套用
  const tris = triCount(g);
  const boxes: THREE.Box3[] = [];
  for (let t0 = 0; t0 < tris; t0 += CHUNK) {
    const b = new THREE.Box3();
    const t1 = Math.min(tris, t0 + CHUNK);
    for (let t = t0; t < t1; t++) for (let k = 0; k < 3; k++) { _va.fromBufferAttribute(pos, vidx(g, t * 3 + k)); b.expandByPoint(_va); }
    boxes.push(b);
  }
  const out = { geo: g, ver, boxes };
  mesh.userData._tpOccChunks = out;
  return out;
}
type Hit = { object: THREE.Mesh; distance: number; py: number; ny: number };
const hitBuf: Hit[] = [];
function raycastBig(mesh: THREE.Mesh, out: Hit[]) {
  const g = mesh.geometry as THREE.BufferGeometry;
  const pos = g.attributes.position;
  const ch = chunksOf(mesh);
  _inv.copy(mesh.matrixWorld).invert();
  _lray.copy(ray.ray).applyMatrix4(_inv);
  const mat = Array.isArray(mesh.material) ? null : mesh.material;
  const cull = !!mat && mat.side === THREE.FrontSide;
  const all = triCount(g);
  const dr0 = Math.max(0, Math.floor(g.drawRange.start / 3));
  const dr1 = Math.min(all, Math.floor((g.drawRange.start + Math.min(g.drawRange.count, all * 3)) / 3));
  for (let ci = 0; ci < ch.boxes.length; ci++) {
    if ((ci + 1) * CHUNK <= dr0 || ci * CHUNK >= dr1) continue;
    if (!_lray.intersectsBox(ch.boxes[ci]!)) continue;
    const t1 = Math.min(dr1, (ci + 1) * CHUNK);
    for (let t = Math.max(dr0, ci * CHUNK); t < t1; t++) {
      const i = t * 3;
      _va.fromBufferAttribute(pos, vidx(g, i));
      _vb.fromBufferAttribute(pos, vidx(g, i + 1));
      _vc.fromBufferAttribute(pos, vidx(g, i + 2));
      if (!_lray.intersectTriangle(_va, _vb, _vc, cull, _hit)) continue;
      _hit.applyMatrix4(mesh.matrixWorld);
      const d = ray.ray.origin.distanceTo(_hit);
      if (d < ray.near || d > ray.far) continue;
      _e1.subVectors(_vc, _vb); _e2.subVectors(_va, _vb);
      _nrm.crossVectors(_e1, _e2).normalize().transformDirection(mesh.matrixWorld);
      out.push({ object: mesh, distance: d, py: _hit.y, ny: _nrm.y });
    }
  }
}
const _ints: THREE.Intersection[] = [];
/** 射線段的包圍球粗篩：鏡頭到玩家只有幾公尺，大部分物件可直接跳過 */
function segNear(mesh: THREE.Mesh): boolean {
  const g = mesh.geometry as THREE.BufferGeometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  _sph.copy(g.boundingSphere!).applyMatrix4(mesh.matrixWorld);
  const o = ray.ray.origin, dv = ray.ray.direction;
  _va.subVectors(_sph.center, o);
  const t = Math.max(ray.near, Math.min(ray.far, _va.dot(dv)));
  _vb.copy(o).addScaledVector(dv, t);
  return _vb.distanceToSquared(_sph.center) <= _sph.radius * _sph.radius;
}

function addHits(_roots: THREE.Object3D[], maxAdd: number) {
  if (maxAdd <= 0) return 0;
  hitBuf.length = 0;
  for (const mesh of cand) {
    if (!mesh.parent) continue;
    try {
      const inst = (mesh as THREE.InstancedMesh).isInstancedMesh;
      if (!inst && !segNear(mesh)) continue;
      if (!inst && triCount(mesh.geometry as THREE.BufferGeometry) > BIG_TRIS && !(mesh.geometry as THREE.BufferGeometry).morphAttributes.position) { raycastBig(mesh, hitBuf); continue; }
      _ints.length = 0;
      mesh.raycast(ray, _ints);
      for (const h of _ints) {
        if (h.distance < ray.near || h.distance > ray.far) continue;
        const ny = h.normal ? h.normal.y : (h.face ? h.face.normal.y : 0);
        hitBuf.push({ object: mesh, distance: h.distance, py: h.point.y, ny });
      }
    } catch { /* 幾何剛被 dispose：略過 */ }
  }
  hitBuf.sort((a, b) => a.distance - b.distance);
  let n = 0;
  for (const h of hitBuf) {
    if (n >= maxAdd) break;
    const mesh = h.object;
    if (want.has(mesh)) continue;
    if (skipObject(mesh)) continue;
    if (h.py < 0.28 || (h.ny > 0.55 && h.py < 0.55)) continue;
    if (!prepareSnaps(mesh)) continue;
    want.add(mesh);
    n++;
  }
  return n;
}

function castBundle(roots: THREE.Object3D[], a: THREE.Vector3, b: THREE.Vector3, left: number): number {
  dir.subVectors(b, a);
  const len = dir.length();
  if (!Number.isFinite(len) || len < 0.35) return left;
  dir.multiplyScalar(1 / len);
  right.crossVectors(dir, WORLD_UP);
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
  else right.normalize();
  up.crossVectors(right, dir).normalize();
  const offsets: [number, number][] = [
    [0, 0],
    [0.4, 0], [-0.4, 0],
    [0, 0.35],
  ];
  for (const [ox, oy] of offsets) {
    if (left <= 0) break;
    aim.copy(b).addScaledVector(right, ox).addScaledVector(up, oy);
    dir.subVectors(aim, a);
    const dlen = dir.length();
    if (!Number.isFinite(dlen) || dlen < 0.35) continue;
    dir.multiplyScalar(1 / dlen);
    ray.set(a, dir);
    ray.near = 0.08;
    ray.far = Math.max(0.05, dlen - 0.08);
    left -= addHits(roots, left);
  }
  return left;
}

function scanWant(scene: THREE.Scene, camera: THREE.Camera, focus: THREE.Vector3) {
  want.clear();
  from.copy(camera.position);
  to.copy(focus);
  if (![from.x, from.y, from.z, to.x, to.y, to.z].every(Number.isFinite)) return;
  if (from.distanceTo(to) < 0.35) return;
  // Sprite.raycast 需要 Raycaster.camera，否則會丟例外刷 console
  ray.camera = camera;
  // 依名稱找根節點要走整棵場景：只在重建候選清單時做
  if (candAge >= CAND_REFRESH) refreshCand(collectRoots(scene, camera));
  const roots = cand as THREE.Object3D[];
  let left = MAX_HITS;
  left = castBundle(roots, from, to, left);
  if (left > 0) castBundle(roots, to, from, left);
}

function tickInner(
  dt: number,
  scene: THREE.Scene,
  camera: THREE.Camera,
  focus: THREE.Vector3,
  enabled: boolean,
  snap = false,
) {
  const kk = snap ? 1 : Math.min(1, dt * FADE_SPEED);
  if (!enabled) {
    want.clear();
    scanAcc = SCAN_GAP;
    if (snap) { clearTpCamOcclude(); return; }
    if (!faded.size) return;
    for (const [mesh, rec] of [...faded]) {
      rec.k = Math.max(0, rec.k - kk);
      if (rec.k <= 0.001) { restoreRec(rec); faded.delete(mesh); }
      else applyWallStyle(rec);
    }
    return;
  }

  if (snap) { scanAcc = SCAN_GAP; candAge = CAND_REFRESH; }
  scanAcc += dt;
  candAge += dt;
  if (scanAcc >= SCAN_GAP) {
    scanAcc = 0;
    scanWant(scene, camera, focus);
  }

  for (const mesh of want) {
    if (!meshRaycastable(mesh) || !mesh.parent) {
      want.delete(mesh);
      const old = faded.get(mesh);
      if (old) { try { restoreRec(old); } catch { /* */ } faded.delete(mesh); }
      continue;
    }
    let rec = faded.get(mesh);
    if (!rec) {
      const snaps = mesh.userData._tpOccSnaps as MatSnap[] | undefined;
      if (!snaps) continue;
      rec = { mesh, snaps, k: 0 };
      faded.set(mesh, rec);
    }
    rec.k = Math.min(1, rec.k + kk);
    applyWallStyle(rec);
  }
  for (const [mesh, rec] of [...faded]) {
    if (want.has(mesh)) continue;
    rec.k = Math.max(0, rec.k - kk);
    if (rec.k <= 0.001) { restoreRec(rec); faded.delete(mesh); }
    else applyWallStyle(rec);
  }
}
