/**
 * 我的水族箱 3D：固定的超大型展示缸（TANK），每尾魚照真實比例（fishLenM，最大 2.2 m）。
 * 全景：拖曳旋轉、滾輪／雙指縮放；點魚（或列表）＝跟拍那尾，再點一次回全景。
 * 只在面板開著時跑動畫；關掉時 dispose 自己的 renderer／缸體（魚的幾何與材質是共用快取，只移除 Mesh）。
 */
import * as THREE from 'three';
import { makeFishMesh } from '../plaza/boats/fishModel';
import { fishLenM } from '../plaza/boats/fishHoist';
import { TANK, CAM, swimTarget, swimSpeed, hungerLook, orbitCam, clampPitch, clampDist, clampFollowZoom, followCamDist, type AquaFish } from './aquaLogic';

type Swim = { f: AquaFish; obj: THREE.Object3D; mesh: THREE.Mesh | null; len: number; pos: THREE.Vector3; vel: THREE.Vector3; tgt: THREE.Vector3; yaw: number; ph: number; plate: HTMLElement };

export type AquaView = {
  setFish(fish: AquaFish[], hungry: number): void;
  follow(id: number | null): void;
  following(): number | null;
  /** true＝顯示全部名牌（重疊的會藏起來）；false＝全景不顯示，跟拍只顯示那一尾 */
  setPlatesAll(on: boolean): void;
  stop(): void;
};

export function mountAqua3d(canvas: HTMLCanvasElement, plates: HTMLElement, opt: { lo: boolean; onPick: (id: number | null) => void }): AquaView | null {
  let renderer: THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: !opt.lo, alpha: false, powerPreference: 'low-power' }); }
  catch { return null; }
  renderer.setPixelRatio(Math.min(opt.lo ? 1 : 1.5, window.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  const water = new THREE.Color(0x0d3a52);
  scene.background = water.clone();
  scene.fog = new THREE.Fog(water.getHex(), 10, 34);
  const cam = new THREE.PerspectiveCamera(48, 1, 0.05, 80);
  const hemi = new THREE.HemisphereLight(0xcfefff, 0x2a3a30, 1.25);
  const sun = new THREE.DirectionalLight(0xffffff, 1.1); sun.position.set(2, 9, 4);
  scene.add(hemi, sun);
  const own: Array<{ dispose(): void }> = [];
  const add = <T extends THREE.Object3D>(o: T) => { scene.add(o); return o; };
  // 缸體：沙底、後牆漸層、玻璃框線、幾顆石頭（靜態）
  const sandGeo = new THREE.BoxGeometry(TANK.w, TANK.sand, TANK.d), sandMat = new THREE.MeshLambertMaterial({ color: 0xc8b48a });
  own.push(sandGeo, sandMat);
  add(new THREE.Mesh(sandGeo, sandMat)).position.set(0, TANK.sand / 2, 0);
  const backGeo = new THREE.PlaneGeometry(TANK.w, TANK.h), backMat = new THREE.MeshBasicMaterial({ color: 0x1b5f7d, fog: false });
  own.push(backGeo, backMat);
  add(new THREE.Mesh(backGeo, backMat)).position.set(0, TANK.h / 2, -TANK.d / 2 - 0.01);
  const boxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(TANK.w, TANK.h, TANK.d)), lineMat = new THREE.LineBasicMaterial({ color: 0x9fd8ec, transparent: true, opacity: 0.55 });
  own.push(boxGeo, lineMat);
  add(new THREE.LineSegments(boxGeo, lineMat)).position.set(0, TANK.h / 2, 0);
  const frameGeo = new THREE.BoxGeometry(TANK.w + 0.3, TANK.wall, TANK.d + 0.3), frameMat = new THREE.MeshLambertMaterial({ color: 0x2b3238 });
  own.push(frameGeo, frameMat);
  add(new THREE.Mesh(frameGeo, frameMat)).position.set(0, -TANK.wall / 2, 0);
  add(new THREE.Mesh(frameGeo, frameMat)).position.set(0, TANK.h + TANK.wall / 2, 0);
  const rockGeo = new THREE.DodecahedronGeometry(1, 0), rockMat = new THREE.MeshLambertMaterial({ color: 0x5d6660 });
  own.push(rockGeo, rockMat);
  for (const [x, z, s] of [[-4.6, -2.2, 0.8], [-3.9, -2.5, 0.5], [4.2, -2.1, 0.95], [1.2, -2.6, 0.45], [5.2, 1.8, 0.4]]) {
    const r = add(new THREE.Mesh(rockGeo, rockMat)); r.position.set(x, TANK.sand + s * 0.35, z); r.scale.set(s, s * 0.7, s);
  }
  const weedGeo = new THREE.ConeGeometry(0.12, 1, 5), weedMat = new THREE.MeshLambertMaterial({ color: 0x3f7d4a });
  own.push(weedGeo, weedMat);
  for (let i = 0; i < 14; i++) {
    const h = 0.8 + ((i * 37) % 10) / 6, w = add(new THREE.Mesh(weedGeo, weedMat));
    w.position.set(-5.4 + ((i * 53) % 108) / 10, TANK.sand + h / 2, -2.75 + ((i * 29) % 12) / 20); w.scale.set(1, h, 1);
  }

  let rng = 0x9e3779b9;
  const rand = () => { rng = (rng * 1664525 + 1013904223) >>> 0; return rng / 4294967296; };
  let fish: Swim[] = [];
  let look = hungerLook(0);
  let followId: number | null = null;
  let platesAll = false;
  // 全景鏡頭：繞缸中心
  const orbit: { yaw: number; pitch: number; dist: number } = { yaw: 0, pitch: 0.12, dist: CAM.full };
  /** 跟拍縮放倍率（1＝followDist）；跟全景距離分開記，切換時不跳角度、也不互改距離 */
  let followZoom = 1;
  const center = new THREE.Vector3(0, TANK.h / 2, 0);
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3().copy(center);

  const clearFish = () => { for (const s of fish) { scene.remove(s.obj); s.plate.remove(); } fish = []; };
  const setFish = (list: AquaFish[], hungry: number) => {
    look = hungerLook(hungry, list.length > 0);
    const keep = new Map(fish.map(s => [s.f.id, s]));
    const next: Swim[] = [];
    for (const f of list) {
      const old = keep.get(f.id);
      if (old) { old.f = f; keep.delete(f.id); next.push(old); continue; }
      const len = fishLenM(f.kg), obj = new THREE.Group(), mesh = makeFishMesh(f.sp, f.gold);
      if (mesh) { mesh.scale.setScalar(len); obj.add(mesh); }
      const t = swimTarget(len, rand, look.hide), pos = new THREE.Vector3(t.x, t.y, t.z);
      obj.position.copy(pos); scene.add(obj);
      const plate = document.createElement('div'); plate.className = 'aqPlate' + (f.gold ? ' gold' : ''); plate.textContent = `${f.gold ? '金色 ' : ''}${f.name}・${f.kg.toFixed(f.kg < 10 ? 2 : 1)} kg`;
      plates.appendChild(plate);
      const n = swimTarget(len, rand, look.hide);
      next.push({ f, obj, mesh, len, pos, vel: new THREE.Vector3(), tgt: new THREE.Vector3(n.x, n.y, n.z), yaw: rand() * 6.28, ph: rand() * 6.28, plate });
    }
    for (const s of keep.values()) { scene.remove(s.obj); s.plate.remove(); }
    fish = next;
    if (followId != null && !fish.some(s => s.f.id === followId)) followId = null;
    hemi.intensity = 1.25 * (1 - look.dim); sun.intensity = 1.1 * (1 - look.dim);
  };

  const fit = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  };
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null; ro?.observe(canvas);
  fit();

  // 操作：拖曳轉、滾輪／雙指縮放、點一下挑魚
  const pts = new Map<number, { x: number; y: number }>();
  let downAt = { x: 0, y: 0, t: 0 }, moved = 0, pinch0 = 0, dist0: number = CAM.full, zoom0 = 1;
  const down = (e: PointerEvent) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch { /* */ }
    if (pts.size === 1) { downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; moved = 0; }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); dist0 = orbit.dist; zoom0 = followZoom; }
  };
  const move = (e: PointerEvent) => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (pts.size >= 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch0 > 0) { if (followId != null) followZoom = clampFollowZoom(zoom0 * pinch0 / Math.max(1, d)); else orbit.dist = clampDist(dist0 * pinch0 / Math.max(1, d)); } moved += 99; return; }
    moved += Math.abs(dx) + Math.abs(dy);
    orbit.yaw -= dx * CAM.sens; orbit.pitch = clampPitch(orbit.pitch + dy * CAM.sens);
  };
  const up = (e: PointerEvent) => {
    const was = pts.size; pts.delete(e.pointerId);
    if (was === 1 && moved < 8 && performance.now() - downAt.t < 450) pickAt(e.clientX, e.clientY);
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const k = Math.exp(e.deltaY * 0.0012);
    if (followId != null) followZoom = clampFollowZoom(followZoom * k);
    else orbit.dist = clampDist(orbit.dist * k);
  };
  canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.style.touchAction = 'none';
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const pickAt = (cx: number, cy: number) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, cam);
    let best: Swim | null = null, bd = Infinity;
    for (const s of fish) {
      // 用身長當半徑的球挑，小魚至少給 0.25 m，比較好點
      const rad = Math.max(0.25, s.len * 0.5), d = ray.ray.distanceSqToPoint(s.pos);
      if (d < rad * rad) { const dc = cam.position.distanceTo(s.pos); if (dc < bd) { bd = dc; best = s; } }
    }
    const id = best ? best.f.id : null;
    view.follow(id != null && id === followId ? null : id);
    opt.onPick(followId);
  };

  const v = new THREE.Vector3(), want = new THREE.Vector3(), q = new THREE.Vector3();
  let raf = 0, last = performance.now(), stopped = false;
  const step = (dt: number, t: number) => {
    for (const s of fish) {
      const sp = swimSpeed(s.len, look.speed);
      v.subVectors(s.tgt, s.pos);
      const d = v.length();
      if (d < Math.max(0.2, s.len * 0.6)) { const n = swimTarget(s.len, rand, look.hide); s.tgt.set(n.x, n.y, n.z); }
      want.copy(v).normalize().multiplyScalar(sp);
      s.vel.lerp(want, Math.min(1, dt * 0.8));
      s.pos.addScaledVector(s.vel, dt);
      const hv = Math.hypot(s.vel.x, s.vel.z);
      if (hv > 0.02) {
        const ty = Math.atan2(-s.vel.z, s.vel.x);
        let dy = ty - s.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
        s.yaw += dy * Math.min(1, dt * 2.2);
      }
      s.ph += dt * (2 + sp * 4 / Math.max(0.3, s.len));
      s.obj.position.copy(s.pos);
      s.obj.rotation.set(0, s.yaw + Math.sin(s.ph) * 0.12, Math.max(-0.4, Math.min(0.4, Math.atan2(s.vel.y, Math.max(0.05, hv)))));
    }
    // 鏡頭
    const fs = followId != null ? fish.find(s => s.f.id === followId) : null;
    const aim = fs ? fs.pos : center;
    const dist = fs ? followCamDist(fs.len, followZoom) : orbit.dist;
    const at = orbitCam(aim, orbit.yaw, orbit.pitch, dist);
    q.set(at.x, at.y, at.z);
    camPos.lerp(q, Math.min(1, dt * (fs ? 2.5 : 4)));
    camLook.lerp(aim, Math.min(1, dt * 4));
    cam.position.copy(camPos); cam.lookAt(camLook);
    // 銘牌：預設全景不顯示、跟拍只顯示那一尾；「顯示名牌」開著才全部顯示，太近的藏起來（留比較近的、跟拍那尾一定留）
    const w = canvas.clientWidth, h = canvas.clientHeight;
    type Pl = { s: Swim; x: number; y: number; d: number; keep: boolean };
    const placed: Pl[] = [];
    const tmp: Pl[] = [];
    for (const s of fish) {
      q.copy(s.pos); q.y += Math.max(0.12, s.len * 0.3); q.project(cam);
      const off = q.z > 1 || q.z < -1 || Math.abs(q.x) > 1.05 || Math.abs(q.y) > 1.05;
      const x = (q.x + 1) / 2 * w, y = (1 - q.y) / 2 * h;
      const follow = fs === s;
      const want = follow || (platesAll && !off);
      if (off || !want) { s.plate.style.display = 'none'; continue; }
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
    void t;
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
    follow(id) {
      const next = id != null && fish.some(s => s.f.id === id) ? id : null;
      if (followId == null && next != null) followZoom = 1;
      followId = next;
    },
    following: () => followId,
    setPlatesAll(on) { platesAll = !!on; },
    stop() {
      if (stopped) return; stopped = true; cancelAnimationFrame(raf); ro?.disconnect();
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up); canvas.removeEventListener('wheel', wheel);
      clearFish();
      for (const o of own) o.dispose();
      renderer.dispose(); try { renderer.forceContextLoss(); } catch { /* */ }
    },
  };
  loop();
  return view;
}
