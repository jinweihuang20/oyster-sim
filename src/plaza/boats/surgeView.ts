/**
 * 魚群湧現的畫面（fishSurge.ts 是純邏輯）：
 * - 海面：一片靜態白色浪花（一張貼圖，不動）＋中間一顆標示浮球（不動）
 * - 頂列正下方的一條細條（#pzTopStack 裡）：種類（效果短語）・地點・剩餘數量・倒數（每 0.25 秒更新文字，沒有動畫、沒有毛玻璃）；直式窄螢幕隱藏效果短語，避免溢出；不在畫面中間、不蓋其他面板
 *   沒有湧現時，離下一波不到 15 分鐘才在同一條細條顯示「下一波魚群 20:40」（種類知道就「下一波 22:00 巨物出沒」），更久以前不佔畫面（圖鑑頂端有一行）
 * - 公告：預告／開始／巨物被釣到／結束用 toastTop
 * - 雷達標記：plazaRacks 透過 surgeRadar() 拿
 */
import * as THREE from 'three';
import { toastTop } from '../../ui/dom';
import { PB } from './boatLogic';
import { applySurgeEvt, nextStripSeg, setNextWave, surgeClockNow, surgeEndMsg, surgeHudManySegs, surgeListFromState, surgePhaseAt, surgeStartMsg, surgeStockMsg, surgeWarnMsg, type SurgeHudSeg, type SurgeNext, type SurgeState } from './fishSurge';
import type { SurgeEvt } from './boatNet';
import { TOP_STACK_ID, syncTopStackVars } from './topStack';
import { surgeStockCoveredByFishBig } from './fishNoticeDedupe';
import { skyHudNow } from './skyDropView';

type View = { scene: THREE.Scene; root: HTMLElement; hud: HTMLDivElement; marks: Map<number, THREE.Group>; hudT: number; text: string };
let V: View | null = null;
let curs: SurgeState[] = [];
let allowed = false;
/** 伺服器預先決定的下一波（null＝不知道或舊伺服器） */
let next: SurgeNext | null = null;
let foamTex: THREE.CanvasTexture | null = null;

/** 浪花貼圖：程式畫一次（白色碎點，外圈漸淡）；沒有 canvas（測試環境）就不用貼圖 */
function makeFoamTex(): THREE.CanvasTexture | null {
  if (foamTex) return foamTex;
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const ctx = cv.getContext('2d'); if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 128);
  // 固定亂數，每次畫出來一樣
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 260; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * 60;
    const x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d;
    const fade = 1 - d / 62;
    ctx.fillStyle = `rgba(255,255,255,${(0.25 + 0.6 * fade * rnd()).toFixed(2)})`;
    ctx.beginPath(); ctx.ellipse(x, y, 1 + rnd() * 3.2, 0.8 + rnd() * 1.6, rnd() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  foamTex = new THREE.CanvasTexture(cv);
  return foamTex;
}

function buildMarker(s: SurgeState): THREE.Group {
  const g = new THREE.Group(); g.name = 'fishSurge';
  const tex = makeFoamTex();
  const foam = new THREE.Mesh(
    new THREE.CircleGeometry(s.r, 40),
    new THREE.MeshBasicMaterial({ color: 0xffffff, map: tex, transparent: true, opacity: tex ? 0.85 : 0.18, depthWrite: false }),
  );
  foam.rotation.x = -Math.PI / 2; foam.position.y = PB.waterY + 0.04; foam.renderOrder = 2;
  g.add(foam);
  // 標示浮球：紅白相間的圓柱＋頂端小旗桿（不搖晃）
  const buoy = new THREE.Group();
  const red = new THREE.MeshLambertMaterial({ color: 0xd8442e }), white = new THREE.MeshLambertMaterial({ color: 0xf2f2ee });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 0.7, 12), red); body.position.y = 0.15;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.18, 12), white); band.position.y = 0.3;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.3, 6), white); pole.position.y = 1.1;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.32), red); flag.position.set(0.26, 1.58, 0);
  (flag.material as THREE.MeshLambertMaterial).side = THREE.DoubleSide;
  buoy.add(body, band, pole, flag); buoy.position.y = PB.waterY;
  g.add(buoy);
  g.position.set(s.x, 0, s.z);
  return g;
}

function dropGroup(g: THREE.Group) {
  g.removeFromParent();
  g.traverse(o => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | undefined;
    if (mat) mat.dispose();
  });
}
function dropMarker(id?: number) {
  if (!V) return;
  if (id != null) {
    const g = V.marks.get(id);
    if (g) { dropGroup(g); V.marks.delete(id); }
    return;
  }
  for (const g of V.marks.values()) dropGroup(g);
  V.marks.clear();
}

function liveList(now: number) {
  return curs.filter(s => surgePhaseAt(s, now) !== 'over');
}

function syncMarkers(now: number) {
  if (!V) return;
  const live = liveList(now);
  curs = live;
  const ids = new Set(live.map(s => s.id));
  for (const id of [...V.marks.keys()]) {
    if (!ids.has(id)) dropMarker(id);
  }
  for (const s of live) {
    if (!V.marks.has(s.id)) {
      const g = buildMarker(s);
      V.scene.add(g);
      V.marks.set(s.id, g);
    }
  }
}

function sync(now = Date.now()) {
  if (!V) return;
  syncMarkers(now);
  const live = liveList(now);
  const sky = skyHudNow(now);
  const segs = live.length ? surgeHudManySegs(live, now) : sky ? [] : (() => { const p = nextStripSeg(next, surgeClockNow(now)); return p ? [p] : []; })();
  // 巨物天降跟魚群湧現共用這一條（排在湧現後面）；有天降時不顯示「下一波」
  if (sky) segs.push(sky);
  const s = segs.map(p => p.time ? `${p.desc}　${p.time}` : p.desc).join(' ｜ ');
  const isNext = !live.length && !sky && !!s;
  if (s !== V.text) {
    const wasOn = !!V.text;
    V.text = s;
    fillSurgeHudSegs(V.hud, segs);
    V.hud.classList.toggle('on', !!s);
    if (wasOn !== !!s) syncTopStackVars();
  }
  const warnOnly = (live.length === 1 && !sky && surgePhaseAt(live[0], now) === 'warn') || (!live.length && !!sky && sky.desc === '巨物快掉下來了');
  V.hud.classList.toggle('warn', warnOnly && !isNext);
  V.hud.classList.toggle('nx', isNext);
}

/** 說明（.surgeHudDesc，不夠寬省略）＋倒數（.surgeHudTime，不縮小、不換行）。效果短語仍包在 .surgeHudFx，窄畫面用 CSS 藏。不用 innerHTML。 */
function appendDesc(into: HTMLElement, desc: string) {
  const el = document.createElement('span');
  el.className = 'surgeHudDesc';
  const m = desc.match(/（[^）]+）/);
  if (!m || m.index == null) el.textContent = desc;
  else {
    const fx = document.createElement('span');
    fx.className = 'surgeHudFx';
    fx.textContent = m[0];
    el.append(desc.slice(0, m.index), fx, desc.slice(m.index + m[0].length));
  }
  into.append(el);
}
function fillSurgeHudSegs(hud: HTMLDivElement, segs: SurgeHudSeg[]) {
  hud.replaceChildren();
  segs.forEach((p, i) => {
    if (i) {
      const sep = document.createElement('span');
      sep.className = 'surgeHudSep';
      sep.textContent = '｜';
      hud.append(sep);
    }
    appendDesc(hud, p.desc);
    if (p.time) {
      const tm = document.createElement('span');
      tm.className = 'surgeHudTime';
      tm.textContent = p.time;
      hud.append(tm);
    }
  });
}

export function openSurgeView(scene: THREE.Scene, root: HTMLElement) {
  closeSurgeView();
  const hud = document.createElement('div'); hud.id = 'surgeHud'; hud.setAttribute('role', 'status');
  // 掛進頂端堆疊（頂列正下方那一欄，排在自動駕駛列上面）；找不到就掛在 root
  const stack = document.getElementById(TOP_STACK_ID) ?? root;
  stack.insertBefore(hud, stack.firstChild);
  V = { scene, root, hud, marks: new Map(), hudT: 0, text: '' };
  curs = []; allowed = false; next = null; setNextWave(null);
}
export function closeSurgeView() {
  if (!V) return;
  dropMarker();
  V.hud.remove();
  V = null; curs = []; allowed = false; next = null; setNextWave(null);
}
function setNext(n: SurgeNext | null | undefined) {
  if (n === undefined) return; // 舊伺服器沒帶：不動
  next = n; setNextWave(n);
}
/** 伺服器廣播：下一波時間變了 */
export function onSurgeNext(n: SurgeNext | null) {
  setNext(n);
  sync();
}

/** 進場／重連拿到的狀態：只更新畫面，不放公告（中途進場就直接看到倒數）。all＝伺服器的 surges 陣列（可並存）。 */
export function onSurgeState(s: SurgeState | null, ok: boolean, n?: SurgeNext | null, all?: SurgeState[]) {
  allowed = ok;
  setNext(n);
  curs = surgeListFromState(s, all);
  dropMarker();
  sync();
}
export function onSurgeEvt(e: SurgeEvt) {
  if (!V) return;
  setNext(e.next);
  curs = applySurgeEvt(curs, e);
  sync();
  if (e.type === 'end') toastTop(surgeEndMsg(e.surge, e.reason), 3);
  else if (e.type === 'warn') toastTop(surgeWarnMsg(e.surge), 5);
  else if (e.type === 'start') toastTop(surgeStartMsg(e.surge), 4);
  // 湧現裡釣到巨物：全服 FishBig 公告（「○○ 釣到巨物：○○ 215.2 kg」）同一時間也會到，只留那一條，不再跳這條上方提示
  else if (e.type === 'stock') { const m = surgeStockMsg(e); if (m && !surgeStockCoveredByFishBig(e.tier)) toastTop(m, 4); }
}
/** 每幀：倒數文字 4 Hz 更新；時間到就收掉（伺服器的結束事件晚到也一樣） */
export function tickSurgeView(dt: number) {
  if (!V) return;
  V.hudT += dt;
  if (V.hudT < 0.25) return;
  V.hudT = 0;
  sync();
}
/** 雷達標記（給 plazaRacks）：全部進行中／預告中的場；沒有＝空陣列 */
export function surgeRadars(now = Date.now()): { x: number; z: number; r: number; warn: boolean }[] {
  return liveList(now).map(s => ({ x: s.x, z: s.z, r: s.r, warn: surgePhaseAt(s, now) === 'warn' }));
}
/** 舊介面：只有一場時用；兩場並存時回第一場（排程場優先，由伺服器排序） */
export function surgeRadar(now = Date.now()): { x: number; z: number; r: number; warn: boolean } | null {
  return surgeRadars(now)[0] ?? null;
}
export const surgeAllowed = () => allowed;
export const surgeNow = () => curs[0] ?? null;
export const surgeNowAll = () => curs.slice();
