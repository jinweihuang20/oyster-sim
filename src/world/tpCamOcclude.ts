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

function isGroundHit(h: THREE.Intersection): boolean {
  if (h.point.y < 0.28) return true;
  const ny = h.normal ? h.normal.y : (h.face ? h.face.normal.y : 0);
  return ny > 0.55 && h.point.y < 0.55;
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

function addHits(roots: THREE.Object3D[], maxAdd: number) {
  if (maxAdd <= 0) return 0;
  let hits: THREE.Intersection[];
  try {
    hits = ray.intersectObjects(roots, true);
  } catch {
    return 0;
  }
  let n = 0;
  for (const h of hits) {
    if (n >= maxAdd) break;
    const mesh = h.object as THREE.Mesh;
    if (!mesh.isMesh || !meshRaycastable(mesh)) continue;
    if (skipObject(mesh)) continue;
    if (isGroundHit(h)) continue;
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
  const roots = collectRoots(scene, camera);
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

  if (snap) scanAcc = SCAN_GAP;
  scanAcc += dt;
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
