/**
 * 蚵仔圖鑑的 3D（剝出來的蚵仔肉，模型在 oyMeat.ts）：共用一個離屏 WebGLRenderer（要用才開、關圖鑑就 release），畫到 2D canvas／縮圖 dataURL。
 * 檢視器只跟著手指拖曳轉，放開就停（不自己轉、沒在動就不重畫）。
 */
import * as THREE from 'three';
import { OY_BY_ID } from './oyKinds';
import { oySilMaterials } from './oyModel';
import { oyMeatGeometry, oyMeatMaterials, disposeMeatGeometries } from './oyMeat';

let R3: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let cam: THREE.PerspectiveCamera | null = null;
let mesh: THREE.Mesh | null = null;
let glLost = false, glBroken = false;
const thumbs = new Map<string, string>();
const FOV = 26;

function ensure(w: number, h: number) {
  if (glBroken) throw new Error('no webgl');
  if (!R3) {
    const cv = document.createElement('canvas');
    try { R3 = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'low-power' }); }
    catch (e) { glBroken = true; throw e; }
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); if (R3?.domElement === cv) glLost = true; }, false);
    cv.addEventListener('webglcontextrestored', () => { if (R3?.domElement === cv) glLost = false; }, false);
    R3.setPixelRatio(1);
    R3.outputColorSpace = THREE.SRGBColorSpace;
    scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xfff6ea, 0x7d8896, 1.45));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(1.5, 3, 4); scene.add(sun);
    const rim = new THREE.DirectionalLight(0xdfeaff, 0.7); rim.position.set(-2, 1.5, -3); scene.add(rim);
    cam = new THREE.PerspectiveCamera(FOV, 1, 0.05, 50);
    mesh = new THREE.Mesh(); scene.add(mesh);
  }
  if (glLost || R3.getContext().isContextLost()) throw new Error('webgl lost');
  const s = R3.getSize(new THREE.Vector2());
  if (s.x !== w || s.y !== h) R3.setSize(w, h, false);
  return { R: R3, S: scene!, C: cam!, M: mesh! };
}

/** 畫一顆（yaw 繞直立軸、pitch 俯角）；sil＝還沒收集的剪影；fill＝佔畫面比例（小蚵畫小一點） */
function shoot(id: string, w: number, h: number, yaw: number, pitch: number, sil: boolean, fill = 1) {
  const k = OY_BY_ID[id]; if (!k) throw new Error('no oyster');
  const geo = oyMeatGeometry(id); if (!geo) throw new Error('no oyster');
  const { R, S, C, M } = ensure(w, h);
  M.geometry = geo; M.material = sil ? oySilMaterials() : oyMeatMaterials(k.meat.mat);
  M.rotation.set(0, yaw, 0);
  C.aspect = w / h;
  const half = Math.min((C.fov * Math.PI) / 360, Math.atan(Math.tan((C.fov * Math.PI) / 360) * C.aspect));
  const r = geo.boundingSphere!.radius;
  const d = (r * 1.04) / Math.sin(half) / Math.max(0.1, fill * (k.meat.view ?? 1));
  C.position.set(0, Math.sin(pitch) * d, Math.cos(pitch) * d); C.lookAt(0, 0, 0);
  C.near = Math.max(0.01, d - 2); C.far = d + 2; C.updateProjectionMatrix();
  R.setClearColor(0x000000, 0); R.clear();
  R.render(S, C);
  return R.domElement;
}

/** 縮圖 dataURL（記憶體快取）；WebGL 不能用就回空字串（呼叫端顯示文字） */
export function oyThumb(id: string, sil: boolean): string {
  const key = id + (sil ? ':s' : '');
  const hit = thumbs.get(key); if (hit != null) return hit;
  try { const url = shoot(id, 160, 110, 0.25, 0.75, sil).toDataURL('image/png'); thumbs.set(key, url); return url; }
  catch { return ''; }
}
export const oyThumbCached = (id: string, sil: boolean) => thumbs.get(id + (sil ? ':s' : ''));

/** 分享卡用：畫一張大圖（回傳 renderer 的 canvas，要馬上畫到別的 canvas 上） */
export function oyRenderBig(id: string, w: number, h: number): HTMLCanvasElement | null {
  try { return shoot(id, w, h, 0.3, 0.72, false, 0.92); } catch { return null; }
}

let viewers = 0;
/** 拖曳旋轉的 3D 檢視；回傳 stop()。只有拖曳時重畫；canvas 被拿掉自己停 */
export function mountOyViewer(canvas: HTMLCanvasElement, id: string, sil: boolean): () => void {
  const ctx = canvas.getContext('2d'); if (!ctx) return () => {};
  let yaw = 0.25, pitch = 0.75, drag = false, lx = 0, ly = 0, raf = 0, dirty = true, stopped = false, broke = false;
  const fit = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    const k = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.max(160, Math.min(720, Math.round(w * k))), ph = Math.max(100, Math.min(480, Math.round(h * k)));
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; dirty = true; }
  };
  const paint = () => {
    dirty = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    try { if (broke) throw new Error('broke'); ctx.drawImage(shoot(id, canvas.width, canvas.height, yaw, pitch, sil), 0, 0); }
    catch { broke = true; ctx.fillStyle = '#5a6a7a'; ctx.font = `${Math.round(canvas.height * 0.12)}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText('這台裝置看不到 3D', canvas.width / 2, canvas.height / 2); }
  };
  const schedule = () => { if (!raf && !stopped) raf = requestAnimationFrame(() => { raf = 0; if (!canvas.isConnected) { stop(); return; } if (dirty) paint(); }); };
  const down = (e: PointerEvent) => { drag = true; lx = e.clientX; ly = e.clientY; try { canvas.setPointerCapture(e.pointerId); } catch { /* */ } };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    yaw += (e.clientX - lx) * 0.012; pitch = Math.max(-0.2, Math.min(1.45, pitch + (e.clientY - ly) * 0.008));
    lx = e.clientX; ly = e.clientY; dirty = true; schedule();
  };
  const up = () => { drag = false; };
  canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.style.touchAction = 'none';
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { fit(); if (dirty) schedule(); }) : null;
  ro?.observe(canvas);
  viewers++;
  fit(); paint();
  function stop() {
    if (stopped) return;
    stopped = true; viewers--; cancelAnimationFrame(raf); ro?.disconnect();
    canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up);
  }
  return stop;
}

let job = 0;
/** 把 root 裡還沒畫的 [data-oy] 換成縮圖：每幀 2 張分批畫；畫完沒有檢視器就放掉 WebGL */
export function fillOyThumbs(root: ParentNode, fill: (el: HTMLElement, url: string) => void) {
  cancelAnimationFrame(job);
  const els = Array.from(root.querySelectorAll<HTMLElement>('[data-oy]:not([data-oyok])'));
  let i = 0;
  const step = () => {
    job = 0;
    for (let n = 0; n < 2 && i < els.length; i++) {
      const el = els[i]; if (!el.isConnected) continue;
      const id = el.dataset.oy!, sil = el.dataset.sil === '1', had = oyThumbCached(id, sil) != null;
      el.setAttribute('data-oyok', '1'); fill(el, oyThumb(id, sil));
      if (!had) n++;
    }
    if (i < els.length) { job = requestAnimationFrame(step); return; }
    if (!viewers) releaseOy3d();
  };
  if (els.length) job = requestAnimationFrame(step);
}

/** 關圖鑑：放掉 WebGL；縮圖 dataURL 留著 */
export function releaseOy3d() {
  cancelAnimationFrame(job); job = 0;
  if (!R3) return;
  try { R3.dispose(); R3.forceContextLoss(); } catch { /* */ }
  R3 = null; scene = null; cam = null; mesh = null; glLost = false;
  disposeMeatGeometries();
}
export const oy3dDbg = () => ({ live: !!R3, thumbs: thumbs.size });
