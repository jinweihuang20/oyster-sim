/**
 * 我的水族箱 3D：超大型展示缸（TANK；擴充到 lv 3／4 時寬與深變大，看別人的缸也照缸主的等級），每尾魚照真實比例（fishLenM，最大 2.2 m）。
 * 缸外是展廳深灰色、缸內是半透明水色；全景可拖曳旋轉縮放，點魚跟拍。
 * 光線、魚影、習性、餵食搶食、氣泡、水草擺動、玻璃反光只在面板開著時跑；關掉就釋放。
 * 魚的幾何與材質是共用快取，只移除 Mesh。
 */
import * as THREE from 'three';
import { makeFishMesh } from '../plaza/boats/fishModel';
import { fishLenM } from '../plaza/boats/fishHoist';
import { TANK, CAM, tankForLv, tankScaleForLv, hungerLook, orbitCam, clampPitch, clampFollowZoom, followCamDist, fitFullDist, type AquaFish } from './aquaLogic';
import {
  AIR_STONE, WATER_TOP, TANK_ROCKS, habitOf, habitSpeed, habitTurn, habitYRange, clampInTank, pushOutRocks,
  steerOffGlass, schoolSteer, sandShadow, stepFood, foodTarget, foodEaten, type Habit, type FoodBit,
} from './aquaHabit';

type Swim = {
  f: AquaFish; obj: THREE.Object3D; mesh: THREE.Mesh | null; len: number; habit: Habit;
  pos: THREE.Vector3; vel: THREE.Vector3; tgt: THREE.Vector3; yaw: number; ph: number;
  plate: HTMLElement; shadow: THREE.Mesh;
};

export type AquaView = {
  setFish(fish: AquaFish[], hungry: number): void;
  /** 依擴充等級調整缸的大小（lv 0～2 或沒有等級＝原本大小；3、4 變大）。大小沒變就不做事 */
  setLevel(lv: number | null | undefined): void;
  follow(id: number | null): void;
  following(): number | null;
  setPlatesAll(on: boolean): void;
  /** 餵食成功才播：餵料從水面沉下，魚游上去搶，幾秒後結束 */
  playFeed(): void;
  stop(): void;
};

export function mountAqua3d(canvas: HTMLCanvasElement, plates: HTMLElement, opt: { lo: boolean; onPick: (id: number | null) => void; keepPick?: boolean }): AquaView | null {
  let renderer: THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: !opt.lo, alpha: false, powerPreference: 'low-power' }); }
  catch { return null; }
  renderer.setPixelRatio(Math.min(opt.lo ? 1 : 1.5, window.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  const hall = new THREE.Color(0x1f1c19);
  scene.background = hall;
  scene.fog = new THREE.Fog(hall.getHex(), 24, 56);
  const cam = new THREE.PerspectiveCamera(48, 1, 0.05, 80);
  const hemi = new THREE.HemisphereLight(0xd8ecec, 0x2a2620, 1.15);
  const sun = new THREE.DirectionalLight(0xfff4e8, 0.7); sun.position.set(2, 9, 4);
  // 從水面往下照：上亮下暗；不開即時陰影（改用便宜圓影）
  const down = new THREE.DirectionalLight(0xd8f4f0, 0.95);
  down.position.set(0.4, TANK.h + 3, 0.2);
  down.target.position.set(0, TANK.sand, 0);
  scene.add(hemi, sun, down, down.target);
  const own: Array<{ dispose(): void }> = [];
  // 缸體（沙、玻璃、水、底座、石頭、水草、反光、打氣石、氣泡）都放在 tankRoot：變大時只把這個群組在 x、z 放大
  const tankRoot = new THREE.Group(); scene.add(tankRoot);
  const add = <T extends THREE.Object3D>(o: T) => { tankRoot.add(o); return o; };
  let TK = tankForLv(null), k = 1;
  // 缸變大時可以拉得更遠（原本最遠 22 m）
  const clampDistK = (d: number) => Math.max(CAM.min, Math.min(CAM.max * k, d));
  let rocks: ReadonlyArray<{ x: number; z: number; r: number }> = TANK_ROCKS;
  const noHit = <T extends THREE.Object3D>(o: T): T => { o.traverse(x => { if ((x as THREE.Mesh).isMesh || (x as THREE.Line).isLine) (x as THREE.Mesh).raycast = () => {}; }); return o; };

  const sandGeo = new THREE.BoxGeometry(TANK.w, TANK.sand, TANK.d), sandMat = new THREE.MeshLambertMaterial({ color: 0xc8b48a });
  own.push(sandGeo, sandMat);
  add(new THREE.Mesh(sandGeo, sandMat)).position.set(0, TANK.sand / 2, 0);
  const backGeo = new THREE.PlaneGeometry(TANK.w, TANK.h, 1, 8);
  {
    const pos = backGeo.attributes.position, col = new Float32Array(pos.count * 3);
    const top = new THREE.Color(0x1a6f72), bot = new THREE.Color(0x0a3a40), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      c.copy(bot).lerp(top, (pos.getY(i) + TANK.h / 2) / TANK.h);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    backGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const backMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  own.push(backGeo, backMat);
  add(new THREE.Mesh(backGeo, backMat)).position.set(0, TANK.h / 2, -TANK.d / 2 - 0.01);
  const boxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(TANK.w, TANK.h, TANK.d)), lineMat = new THREE.LineBasicMaterial({ color: 0x9fd8ec, transparent: true, opacity: 0.55, fog: false });
  own.push(boxGeo, lineMat);
  const glass = add(new THREE.LineSegments(boxGeo, lineMat)); glass.position.set(0, TANK.h / 2, 0); glass.renderOrder = 4;

  const waterH = Math.max(0.2, WATER_TOP - TANK.sand);
  const volGeo = new THREE.BoxGeometry(TANK.w - 0.06, waterH, TANK.d - 0.06);
  const volMat = new THREE.MeshBasicMaterial({ color: 0x2aa8a0, transparent: true, opacity: 0.16, side: THREE.BackSide, depthWrite: false, fog: false });
  own.push(volGeo, volMat);
  const vol = noHit(add(new THREE.Mesh(volGeo, volMat)));
  vol.position.set(0, TANK.sand + waterH / 2, 0); vol.renderOrder = 1;
  const surfGeo = new THREE.PlaneGeometry(TANK.w - 0.06, TANK.d - 0.06);
  const surfMat = new THREE.MeshBasicMaterial({ color: 0xb8efe8, transparent: true, opacity: 0.11, side: THREE.DoubleSide, depthWrite: false, fog: false });
  own.push(surfGeo, surfMat);
  const surf = noHit(add(new THREE.Mesh(surfGeo, surfMat)));
  surf.rotation.x = -Math.PI / 2; surf.position.set(0, WATER_TOP, 0); surf.renderOrder = 2;
  const rimGeo = new THREE.EdgesGeometry(surfGeo);
  const rimMat = new THREE.LineBasicMaterial({ color: 0xd8f7f2, transparent: true, opacity: 0.42, depthWrite: false, fog: false });
  own.push(rimGeo, rimMat);
  const rim = noHit(add(new THREE.LineSegments(rimGeo, rimMat)));
  rim.rotation.x = -Math.PI / 2; rim.position.copy(surf.position); rim.renderOrder = 3;

  const frameGeo = new THREE.BoxGeometry(TANK.w + 0.3, TANK.wall, TANK.d + 0.3), frameMat = new THREE.MeshLambertMaterial({ color: 0x2b3238 });
  own.push(frameGeo, frameMat);
  add(new THREE.Mesh(frameGeo, frameMat)).position.set(0, -TANK.wall / 2, 0);
  const rockGeo = new THREE.DodecahedronGeometry(1, 0), rockMat = new THREE.MeshLambertMaterial({ color: 0x5d6660 });
  own.push(rockGeo, rockMat);
  for (const r of TANK_ROCKS) {
    const m = add(new THREE.Mesh(rockGeo, rockMat));
    const s = r.r / 0.9;
    m.position.set(r.x, TANK.sand + s * 0.35, r.z); m.scale.set(s, s * 0.7, s);
  }
  const weedGeo = new THREE.ConeGeometry(0.12, 1, 5), weedMat = new THREE.MeshLambertMaterial({ color: 0x3f7d4a });
  own.push(weedGeo, weedMat);
  const weeds: THREE.Mesh[] = [];
  for (let i = 0; i < (opt.lo ? 8 : 14); i++) {
    const h = 0.8 + ((i * 37) % 10) / 6, w = add(new THREE.Mesh(weedGeo, weedMat));
    w.position.set(-5.4 + ((i * 53) % 108) / 10, TANK.sand + h / 2, -2.75 + ((i * 29) % 12) / 20); w.scale.set(1, h, 1);
    weeds.push(w);
  }

  // 玻璃邊緣淡淡反光（很透明、不寫深度，不擋魚、點不到）
  if (!opt.lo) {
    const hiMat = new THREE.MeshBasicMaterial({ color: 0xe8fbff, transparent: true, opacity: 0.07, depthWrite: false, fog: false, side: THREE.DoubleSide });
    own.push(hiMat);
    const front = new THREE.PlaneGeometry(TANK.w * 0.92, 0.32); own.push(front);
    const fh = noHit(add(new THREE.Mesh(front, hiMat)));
    fh.position.set(0, TANK.h - 0.28, TANK.d / 2 - 0.02); fh.renderOrder = 5;
    const side = new THREE.PlaneGeometry(TANK.d * 0.92, 0.28); own.push(side);
    for (const x of [-TANK.w / 2 + 0.02, TANK.w / 2 - 0.02]) {
      const s = noHit(add(new THREE.Mesh(side, hiMat)));
      s.position.set(x, TANK.h - 0.3, 0); s.rotation.y = Math.PI / 2; s.renderOrder = 5;
    }
  }

  // 打氣石＋小氣泡（InstancedMesh；省電時顆數減半）
  const stoneGeo = new THREE.SphereGeometry(0.08, 6, 4), stoneMat = new THREE.MeshLambertMaterial({ color: 0x3a3f42 });
  own.push(stoneGeo, stoneMat);
  add(new THREE.Mesh(stoneGeo, stoneMat)).position.set(AIR_STONE.x, AIR_STONE.y, AIR_STONE.z);
  const BUBBLE_N = opt.lo ? 12 : 24;
  const bubGeo = new THREE.SphereGeometry(1, 6, 4), bubMat = new THREE.MeshBasicMaterial({ color: 0xcfeff0, transparent: true, opacity: 0.32, depthWrite: false, fog: false });
  own.push(bubGeo, bubMat);
  const bub = noHit(add(new THREE.InstancedMesh(bubGeo, bubMat, BUBBLE_N)));
  bub.renderOrder = 2; bub.frustumCulled = false;
  const bubSt = Array.from({ length: BUBBLE_N }, (_, i) => ({
    x: AIR_STONE.x + ((i * 17) % 11 - 5) * 0.012,
    y: AIR_STONE.y + (i / BUBBLE_N) * (WATER_TOP - AIR_STONE.y),
    z: AIR_STONE.z + ((i * 13) % 9 - 4) * 0.012,
    s: 0.012 + (i % 5) * 0.004,
    vy: 0.18 + (i % 7) * 0.03,
  }));
  const dummy = new THREE.Object3D();
  const putBub = () => {
    for (let i = 0; i < BUBBLE_N; i++) {
      const b = bubSt[i];
      dummy.position.set(b.x, b.y, b.z); dummy.scale.setScalar(b.s); dummy.updateMatrix();
      bub.setMatrixAt(i, dummy.matrix);
    }
    bub.instanceMatrix.needsUpdate = true;
  };
  putBub();

  const shGeo = new THREE.CircleGeometry(0.5, 10), shMat = new THREE.MeshBasicMaterial({ color: 0x1a140c, transparent: true, opacity: 0.25, depthWrite: false, fog: false });
  own.push(shGeo, shMat);
  const mkShadow = () => {
    const m = new THREE.Mesh(shGeo, shMat.clone());
    m.rotation.x = -Math.PI / 2; m.position.y = TANK.sand + 0.015; m.renderOrder = 0;
    m.raycast = () => {}; scene.add(m); return m;
  };

  const foodGeo = new THREE.SphereGeometry(0.035, 6, 4), foodMat = new THREE.MeshLambertMaterial({ color: 0xc4a050 });
  own.push(foodGeo, foodMat);
  type FoodV = { bit: FoodBit; mesh: THREE.Mesh };
  let foods: FoodV[] = [];
  let feedLeft = 0;
  const clearFood = () => { for (const f of foods) scene.remove(f.mesh); foods = []; feedLeft = 0; };

  let rng = 0x9e3779b9;
  const rand = () => { rng = (rng * 1664525 + 1013904223) >>> 0; return rng / 4294967296; };
  let fish: Swim[] = [];
  let look = hungerLook(0);
  let followId: number | null = null;
  let platesAll = false;
  const orbit: { yaw: number; pitch: number; dist: number } = { yaw: 0, pitch: 0.12, dist: CAM.full };
  let followZoom = 1;
  const center = new THREE.Vector3(0, TANK.h / 2, 0);
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3().copy(center);

  const habitTgt = (len: number, habit: Habit, hide: boolean) => {
    const y = habitYRange(habit, len, TK), b = { hx: (TK.w / 2) - Math.max(0.12, len * 0.55), hz: (TK.d / 2) - Math.max(0.12, len * 0.3) };
    const p = hide
      ? { x: (rand() * 2 - 1) * b.hx * 0.85, y: y.y0 + (y.y1 - y.y0) * 0.15 * rand(), z: -b.hz * (0.7 + 0.25 * rand()) }
      : { x: (rand() * 2 - 1) * b.hx, y: y.y0 + (y.y1 - y.y0) * rand(), z: (rand() * 2 - 1) * b.hz };
    return clampInTank(pushOutRocks(p, len, rocks), len, habit, TK);
  };

  const clearFish = () => {
    for (const s of fish) { scene.remove(s.obj); scene.remove(s.shadow); (s.shadow.material as THREE.Material).dispose(); s.plate.remove(); }
    fish = [];
  };
  const setFish = (list: AquaFish[], hungry: number) => {
    look = hungerLook(hungry, list.length > 0);
    const keep = new Map(fish.map(s => [s.f.id, s]));
    const next: Swim[] = [];
    for (const f of list) {
      const old = keep.get(f.id);
      if (old) { old.f = f; old.habit = habitOf(f); keep.delete(f.id); next.push(old); continue; }
      const len = fishLenM(f.kg), habit = habitOf(f), obj = new THREE.Group(), mesh = makeFishMesh(f.sp, f.gold);
      if (mesh) { mesh.scale.setScalar(len); mesh.renderOrder = 0; obj.add(mesh); }
      obj.renderOrder = 0;
      const t0 = habitTgt(len, habit, look.hide), pos = new THREE.Vector3(t0.x, t0.y, t0.z);
      obj.position.copy(pos); scene.add(obj);
      const plate = document.createElement('div'); plate.className = 'aqPlate' + (f.gold ? ' gold' : '');
      plate.textContent = `${f.gold ? '金色 ' : ''}${f.name}・${f.kg.toFixed(f.kg < 10 ? 2 : 1)} kg`;
      plates.appendChild(plate);
      const n = habitTgt(len, habit, look.hide);
      next.push({ f, obj, mesh, len, habit, pos, vel: new THREE.Vector3(), tgt: new THREE.Vector3(n.x, n.y, n.z), yaw: rand() * 6.28, ph: rand() * 6.28, plate, shadow: mkShadow() });
    }
    for (const s of keep.values()) { scene.remove(s.obj); scene.remove(s.shadow); (s.shadow.material as THREE.Material).dispose(); s.plate.remove(); }
    fish = next;
    if (followId != null && !fish.some(s => s.f.id === followId)) followId = null;
    const dim = 1 - look.dim;
    hemi.intensity = 1.15 * dim; sun.intensity = 0.7 * dim; down.intensity = 0.95 * dim;
  };

  const playFeed = () => {
    clearFood();
    const n = opt.lo ? 6 : 10;
    for (let i = 0; i < n; i++) {
      const bit: FoodBit = { x: (rand() * 2 - 1) * 3.2 * k, y: WATER_TOP - 0.05, z: (rand() * 2 - 1) * 1.6 * k, vy: -(0.22 + rand() * 0.18), eaten: false };
      const mesh = new THREE.Mesh(foodGeo, foodMat);
      mesh.position.set(bit.x, bit.y, bit.z); mesh.raycast = () => {}; scene.add(mesh);
      foods.push({ bit, mesh });
    }
    feedLeft = 5.5;
  };

  // 全景預設距離依畫布比例調整，整個缸完整入鏡；玩家自己縮放過就保留「相對預設距離」的倍率
  let fitBase: number = CAM.full;
  const refit = () => {
    // 只拉近、不拉遠：直向手機扁缸會拉近讓缸填滿；電腦直長的缸維持原本距離（拉遠反而上下更空）
    // 缸變大（lv 3／4）時整個缸要完整入鏡：至少拉遠到剛好裝下整個缸的距離
    const fit = fitFullDist(cam.aspect, 48, 0.94, TK);
    const next = k > 1 ? fit : Math.min(CAM.full, fit);
    if (!(next > 0)) return;
    orbit.dist = orbit.dist * next / fitBase;
    fitBase = next;
  };
  const fit = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
    refit();
  };
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null; ro?.observe(canvas);
  fit();

  const pts = new Map<number, { x: number; y: number }>();
  let downAt = { x: 0, y: 0, t: 0 }, moved = 0, pinch0 = 0, dist0: number = CAM.full, zoom0 = 1;
  const downEv = (e: PointerEvent) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch { /* */ }
    if (pts.size === 1) { downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; moved = 0; }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); dist0 = orbit.dist; zoom0 = followZoom; }
  };
  const moveEv = (e: PointerEvent) => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (pts.size >= 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch0 > 0) { if (followId != null) followZoom = clampFollowZoom(zoom0 * pinch0 / Math.max(1, d)); else orbit.dist = clampDistK(dist0 * pinch0 / Math.max(1, d)); } moved += 99; return; }
    moved += Math.abs(dx) + Math.abs(dy);
    orbit.yaw -= dx * CAM.sens; orbit.pitch = clampPitch(orbit.pitch + dy * CAM.sens);
  };
  const upEv = (e: PointerEvent) => {
    const was = pts.size; pts.delete(e.pointerId);
    if (was === 1 && moved < 8 && performance.now() - downAt.t < 450) pickAt(e.clientX, e.clientY);
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const k = Math.exp(e.deltaY * 0.0012);
    if (followId != null) followZoom = clampFollowZoom(followZoom * k);
    else orbit.dist = clampDistK(orbit.dist * k);
  };
  canvas.addEventListener('pointerdown', downEv); canvas.addEventListener('pointermove', moveEv);
  canvas.addEventListener('pointerup', upEv); canvas.addEventListener('pointercancel', upEv);
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.style.touchAction = 'none';
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const pickAt = (cx: number, cy: number) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, cam);
    let best: Swim | null = null, bd = Infinity;
    for (const s of fish) {
      const rad = Math.max(0.25, s.len * 0.5), d = ray.ray.distanceSqToPoint(s.pos);
      if (d < rad * rad) { const dc = cam.position.distanceTo(s.pos); if (dc < bd) { bd = dc; best = s; } }
    }
    const id = best ? best.f.id : null;
    // keepPick：再點同一尾仍跟拍；點空白才回到全景
    if (opt.keepPick && id != null && id === followId) { opt.onPick(followId); return; }
    view.follow(id != null && id === followId ? null : id);
    opt.onPick(followId);
  };

  const v = new THREE.Vector3(), want = new THREE.Vector3(), q = new THREE.Vector3();
  let raf = 0, last = performance.now(), stopped = false;
  const step = (dt: number, t: number) => {
    if (feedLeft > 0) {
      feedLeft -= dt;
      for (const f of foods) {
        f.bit = stepFood(f.bit, dt);
        f.mesh.position.set(f.bit.x, f.bit.y, f.bit.z);
        f.mesh.visible = !f.bit.eaten;
      }
      if (feedLeft <= 0) clearFood();
    }
    const bits = foods.map(x => x.bit);
    const schoolers = fish.filter(s => s.habit === 'school');
    for (const s of fish) {
      const sp = habitSpeed(s.habit, s.len, look.speed);
      let aimT = s.tgt;
      if (feedLeft > 0) {
        const ft = foodTarget(s.pos, bits, 2.4);
        if (ft) aimT = new THREE.Vector3(ft.x, ft.y, ft.z);
      }
      v.subVectors(aimT, s.pos);
      const d = v.length();
      if (feedLeft <= 0 && d < Math.max(0.2, s.len * 0.6)) {
        const n = habitTgt(s.len, s.habit, look.hide); s.tgt.set(n.x, n.y, n.z);
      }
      want.copy(v).normalize().multiplyScalar(sp);
      if (s.habit === 'school' && feedLeft <= 0) {
        const mates = schoolers.filter(o => o !== s && (o.f.sp === s.f.sp || schoolers.length <= 5)).map(o => ({ x: o.pos.x, y: o.pos.y, z: o.pos.z, vx: o.vel.x, vz: o.vel.z }));
        const a = schoolSteer(s.pos, mates);
        want.x += a.x * 0.45; want.y += a.y * 0.45; want.z += a.z * 0.45;
      }
      const turn = habitTurn(s.habit);
      s.vel.lerp(want, Math.min(1, dt * (s.habit === 'giant' ? 0.35 : 0.8)));
      const off = steerOffGlass(s.pos, s.vel, s.len, s.habit, TK);
      s.vel.set(off.x, off.y, off.z);
      s.pos.addScaledVector(s.vel, dt);
      const held = clampInTank(pushOutRocks({ x: s.pos.x, y: s.pos.y, z: s.pos.z }, s.len, rocks), s.len, s.habit, TK);
      s.pos.set(held.x, held.y, held.z);
      const hv = Math.hypot(s.vel.x, s.vel.z);
      if (hv > 0.02) {
        const ty = Math.atan2(-s.vel.z, s.vel.x);
        let dy = ty - s.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
        s.yaw += dy * Math.min(1, dt * turn);
      }
      s.ph += dt * (2 + sp * 4 / Math.max(0.3, s.len));
      s.obj.position.copy(s.pos);
      const pitch = s.habit === 'benthic' ? 0 : Math.max(-0.4, Math.min(0.4, Math.atan2(s.vel.y, Math.max(0.05, hv))));
      s.obj.rotation.set(0, s.yaw + Math.sin(s.ph) * (s.habit === 'giant' ? 0.05 : 0.12), pitch);
      const sh = sandShadow(s.pos.y, s.len);
      s.shadow.position.set(s.pos.x, TANK.sand + 0.015, s.pos.z);
      s.shadow.scale.setScalar(sh.scale);
      (s.shadow.material as THREE.MeshBasicMaterial).opacity = look.hide ? 0 : sh.opacity;
      if (feedLeft > 0) {
        for (const f of foods) {
          if (foodEaten(s.pos, f.bit, Math.max(0.2, s.len * 0.35))) f.bit.eaten = true;
        }
      }
    }
    // 氣泡往上、水草輕擺（面板開著才跑；沒有另外的光影波紋）
    for (const b of bubSt) {
      b.y += b.vy * dt;
      b.x += Math.sin(t * 2 + b.y * 8) * 0.01 * dt * 8;
      if (b.y > WATER_TOP - 0.04) { b.y = AIR_STONE.y; b.x = AIR_STONE.x + (rand() - 0.5) * 0.08; b.z = AIR_STONE.z + (rand() - 0.5) * 0.08; }
    }
    putBub();
    for (let i = 0; i < weeds.length; i++) weeds[i].rotation.z = Math.sin(t * 1.15 + i * 0.9) * 0.14;

    const fs = followId != null ? fish.find(s => s.f.id === followId) : null;
    const aim = fs ? fs.pos : center;
    const dist = fs ? followCamDist(fs.len, followZoom) : orbit.dist;
    const at = orbitCam(aim, orbit.yaw, orbit.pitch, dist);
    q.set(at.x, at.y, at.z);
    camPos.lerp(q, Math.min(1, dt * (fs ? 2.5 : 4)));
    camLook.lerp(aim, Math.min(1, dt * 4));
    cam.position.copy(camPos); cam.lookAt(camLook);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    type Pl = { s: Swim; x: number; y: number; d: number; keep: boolean };
    const placed: Pl[] = [], tmp: Pl[] = [];
    for (const s of fish) {
      q.copy(s.pos); q.y += Math.max(0.12, s.len * 0.3); q.project(cam);
      const off = q.z > 1 || q.z < -1 || Math.abs(q.x) > 1.05 || Math.abs(q.y) > 1.05;
      const x = (q.x + 1) / 2 * w, y = (1 - q.y) / 2 * h;
      const follow = fs === s;
      const wantP = follow || (platesAll && !off);
      if (off || !wantP) { s.plate.style.display = 'none'; continue; }
      tmp.push({ s, x, y, d: cam.position.distanceTo(s.pos), keep: follow });
    }
    tmp.sort((a, b) => (b.keep ? 1 : 0) - (a.keep ? 1 : 0) || a.d - b.d);
    const minD = 52;
    for (const p of tmp) {
      const hit = placed.some(o => Math.hypot(p.x - o.x, p.y - o.y) < minD);
      if (hit && !p.keep) { p.s.plate.style.display = 'none'; continue; }
      placed.push(p);
      p.s.plate.style.display = '';
      p.s.plate.style.opacity = hit && p.keep ? '0.85' : '1';
      p.s.plate.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-100%)`;
      p.s.plate.classList.toggle('on', fs === p.s);
    }
  };
  const loop = () => {
    if (stopped) return;
    if (!canvas.isConnected) { view.stop(); return; }
    raf = requestAnimationFrame(loop);
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (typeof document !== 'undefined' && document.hidden) return;
    step(dt, now / 1000);
    renderer.render(scene, cam);
  };
  { const at = orbitCam(center, orbit.yaw, orbit.pitch, orbit.dist); camPos.set(at.x, at.y, at.z); }
  const view: AquaView = {
    setFish,
    setLevel(lv) {
      const kk = tankScaleForLv(lv);
      if (kk === k) return;
      k = kk; TK = tankForLv(lv);
      tankRoot.scale.set(k, 1, k);
      rocks = k === 1 ? TANK_ROCKS : TANK_ROCKS.map(r => ({ x: r.x * k, z: r.z * k, r: r.r * k }));
      // 變大的缸鏡頭要拉得更遠才裝得下；霧也跟著往後推，缸不會被霧蓋掉
      cam.far = Math.max(80, 80 * k); cam.updateProjectionMatrix();
      scene.fog = new THREE.Fog(hall.getHex(), 24 * k, 56 * k);
      for (const s of fish) { const h = clampInTank(s.pos, s.len, s.habit, TK); s.pos.set(h.x, h.y, h.z); }
      refit();
      orbit.dist = clampDistK(orbit.dist);
    },
    follow(id) {
      const next = id != null && fish.some(s => s.f.id === id) ? id : null;
      if (followId == null && next != null) followZoom = 1;
      followId = next;
    },
    following: () => followId,
    setPlatesAll(on) { platesAll = !!on; },
    playFeed,
    stop() {
      if (stopped) return; stopped = true; cancelAnimationFrame(raf); ro?.disconnect();
      canvas.removeEventListener('pointerdown', downEv); canvas.removeEventListener('pointermove', moveEv);
      canvas.removeEventListener('pointerup', upEv); canvas.removeEventListener('pointercancel', upEv); canvas.removeEventListener('wheel', wheel);
      clearFood(); clearFish();
      for (const o of own) o.dispose();
      renderer.dispose(); try { renderer.forceContextLoss(); } catch { /* */ }
    },
  };
  loop();
  return view;
}
