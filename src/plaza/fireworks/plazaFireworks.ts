/**
 * 廣場外海高空煙火＋無人機表演：連線（狀態／施放／廣播）、選單、每幀推進。
 * 白名單同 Plaza:FireworksTags；煙火與無人機互斥、共用冷卻。
 */
import * as signalR from '@microsoft/signalr';
import type * as THREE from 'three';
import type { PlazaClient } from '../hubClient';
import { toast } from '../../ui/dom';
import { surgeAllowed, surgeNowAll } from '../boats/surgeView';
import { getNextWave, surgeClockNow, normSurge } from '../boats/fishSurge';
import { skyDropNow } from '../boats/skyDropView';
import {
  type FwTab, isFwTab, splitSecs, loadSurgePick, loadSkyMin, loadLastShot, SKY_MIN_PRESETS, SKY_MIN_DEFAULT,
  SURGE_KIND_OPTS, SURGE_NEAR_OPTS, surgeKindOptLabel, surgeNearOptLabel,
  fwEntryLabel, fwPanelTitle, skyShowStatusText, surgeStatusLines, surgeStopTarget, surgeStopLabel, skyStatusLine, skyActive,
  surgeGoLabel, confirmTap, confirmActive, CONFIRM_TEXT, type ConfirmState,
} from './fwPanelUi';
import { noise, tone } from '../../audio';
import { makeFwView, type FwView } from './fwView';
import { makeDroneView, type DroneView } from './droneView';
import {
  normFwShow, fwLocalStart, fwErrText, fwAnnounce, isFwType, isFwColor, isFwShowMode,
  FW_TYPES, FW_TYPE_LABEL, fwIcon, FW_COLORS, FW_COLOR_LABEL, FW_COLOR_HUE, hsl,
  FW_SHOW_MODES, FW_SHOW_MODE_LABEL, FW_SHOW_SECS, fwSecLabel, FW_KIND,
  type FwShow, type FwType, type FwColor, type FwShowMode,
} from './fwShow';
import {
  normDroneShow, droneLocalStart, droneAnnounce, droneErrText, isDroneMode,
  DRONE_MODES, DRONE_MODE_LABEL, type DroneShow, type DroneMode,
} from './droneShow';

export type PlazaFireworksDeps = {
  scene: THREE.Scene;
  client: () => PlazaClient | null;
  /** 已不再降顆數；保留給舊呼叫端 */
  low: () => boolean;
  /** 煙火開始／放完或離場：暫時拉高解析度（見 setFireworksDpr） */
  onShow?: (on: boolean) => void;
};

const CALL_TIMEOUT_MS = 10_000;
/** 煙火離岸約 150 m：聲音晚一點到 */
const SOUND_DELAY_S = 0.45;
const PICK_KEY = 'oyFwPick';


let D: PlazaFireworksDeps | null = null;
let view: FwView | null = null;
let show: FwShow | null = null;
let showStart = 0;
/** 下一聲爆炸是第幾發（bursts 依 t 排好） */
let soundIdx = 0;
/** 大秀被停：之後升空的發不響（開場後秒） */
let haltSec = Infinity;
let droneView: DroneView | null = null;
let droneShow: DroneShow | null = null;
let droneStart = 0;
let droneHalt = Infinity;
let showMaxSec = 300;
let allowed = false;
let closed = true;
let launchBusy = false;
let pendingMine = false;
let cdUntil = 0;
let cdTimer: ReturnType<typeof setTimeout> | null = null;
let fetchGen = 0;
const bound = new WeakSet<PlazaClient>();
let showBoost = false;
function syncShow(on: boolean) {
  if (showBoost === on) return;
  showBoost = on;
  D?.onShow?.(on);
}
function syncSkyBoost() {
  syncShow(!!(view?.active() || droneView?.active()));
}

type Pick = {
  tab: FwTab; type: FwType; color: FwColor; mode: FwShowMode; droneMode: DroneMode;
  /** 大秀長度、無人機長度分開記 */
  showSec: number; droneSec: number;
  surgeKind: number; surgeNear: number; skyMin: number;
  /** 上一次成功施放的單發（種類＋顏色） */
  last: { type: FwType; color: FwColor } | null;
};
let pick: Pick = loadPick();

function loadPick(): Pick {
  const d: Pick = { tab: 'single', type: 'peony', color: 'random', mode: 'choreo', droneMode: 'shapes', showSec: 60, droneSec: 60, surgeKind: 0, surgeNear: -1, skyMin: SKY_MIN_DEFAULT, last: null };
  try {
    const o = JSON.parse(localStorage.getItem(PICK_KEY) || '{}');
    const sp = loadSurgePick(o);
    return {
      tab: isFwTab(o?.tab) ? o.tab : 'single',
      type: isFwType(o?.type) ? o.type : d.type,
      color: isFwColor(o?.color) ? o.color : d.color,
      mode: isFwShowMode(o?.mode) ? o.mode : d.mode,
      droneMode: isDroneMode(o?.droneMode) ? o.droneMode : d.droneMode,
      ...splitSecs(o, FW_SHOW_SECS),
      surgeKind: sp.kind, surgeNear: sp.near,
      skyMin: loadSkyMin(o),
      last: loadLastShot(o, isFwType, isFwColor),
    };
  } catch { return d; }
}
function savePick() {
  try { localStorage.setItem(PICK_KEY, JSON.stringify({ ...pick, sec: pick.showSec })); } catch { /* */ }
}

const nowSec = () => performance.now() / 1000;
const live = (c: PlazaClient | null): c is PlazaClient =>
  !!c && !!c.conn && c.conn.state === signalR.HubConnectionState.Connected && c.joined !== false;

async function call(m: string, ...a: unknown[]): Promise<any> {
  const c = D?.client() ?? null;
  if (!live(c)) return { ok: false, err: 'offline' };
  const conn = c.conn!;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const TO = Symbol('to');
  try {
    const r = await Promise.race([
      conn.invoke(m, ...a),
      new Promise<typeof TO>(res => { timer = setTimeout(() => res(TO), CALL_TIMEOUT_MS); }),
    ]);
    if (r === TO) { if (c.conn === conn) c.dropStale(); return { ok: false, err: 'timeout' }; }
    return r;
  } catch (e: any) {
    return { ok: false, err: String(e?.message ?? '').includes('does not exist') ? 'old_server' : 'fail' };
  } finally { if (timer) clearTimeout(timer); }
}

function startShow(raw: unknown, fromState: boolean) {
  if (closed || !D) return;
  const s = normFwShow(raw);
  if (!s) return;
  if (show && show.id === s.id && view?.active()) return;
  const t0 = fwLocalStart(nowSec(), s.startIn);
  // 中途進場：已經放完就不放
  if (nowSec() - t0 > s.durationMs / 1000) return;
  if (!view) view = makeFwView(D.scene, { low: D.low });
  show = s; showStart = t0; haltSec = Infinity;
  const t = nowSec() - t0 - SOUND_DELAY_S;
  soundIdx = s.bursts.findIndex(b => b.t / 1000 > t);
  if (soundIdx < 0) soundIdx = s.bursts.length;
  view.play(s, t0);
  syncSkyBoost();
  // 公告不講是誰放的：只講有煙火、大概多久（從排程算）
  const el = nowSec() - t0;
  if (pendingMine || !fromState || s.mode !== 'single') toast(fwAnnounce(s, el, fromState && el > 1), '#ffd27a', 3.2, 'top');
  pendingMine = false;
  syncPick();
}

/** 收到 FireworksStop：之後的發不放，空中的放完 */
function haltShow(x: any) {
  if (closed || !show || !view) return;
  const id = Number(x?.id ?? x?.Id);
  if (Number.isFinite(id) && id !== show.id) return;
  const now = nowSec();
  view.halt(now);
  haltSec = Math.min(haltSec, now - showStart);
  if (show.mode !== 'single') toast('煙火大秀提前結束', '#ffd27a', 2.4, 'top');
  syncPick();
}

function startDrone(raw: unknown, fromState: boolean) {
  if (closed || !D) return;
  const s = normDroneShow(raw);
  if (!s) return;
  if (droneShow && droneShow.id === s.id && droneView?.active()) return;
  const t0 = droneLocalStart(nowSec(), s.startIn);
  if (nowSec() - t0 > s.durationMs / 1000) return;
  if (!droneView) droneView = makeDroneView(D.scene);
  droneShow = s; droneStart = t0; droneHalt = Infinity;
  droneView.play(s, t0);
  syncSkyBoost();
  const el = nowSec() - t0;
  if (pendingMine || !fromState || el > 1) toast(droneAnnounce(s, el, fromState && el > 1), '#9ad7ff', 3.2, 'top');
  pendingMine = false;
  syncPick();
}

function haltDrone(x: any) {
  if (closed || !droneShow || !droneView) return;
  const id = Number(x?.id ?? x?.Id);
  if (Number.isFinite(id) && id !== droneShow.id) return;
  const now = nowSec();
  droneView.halt(now);
  droneHalt = Math.min(droneHalt, now - droneStart);
  toast('無人機表演提前結束', '#9ad7ff', 2.4, 'top');
  syncPick();
}

/** 正在放大秀（還沒被停） */
const bigShowOn = () => !!show && show.mode !== 'single' && !!view?.active() && haltSec === Infinity;
/** 正在放無人機（還沒被停） */
const droneOn = () => !!droneShow && !!droneView?.active() && droneHalt === Infinity;
const skyBusy = () => bigShowOn() || droneOn();

async function fetchState() {
  const gen = ++fetchGen;
  for (let i = 0; i < 3; i++) {
    if (closed || gen !== fetchGen) return;
    if (i > 0) { await new Promise(r => setTimeout(r, 1500)); if (closed || gen !== fetchGen) return; }
    const r = await call('FireworksState');
    if (closed || gen !== fetchGen) return;
    if (r?.err === 'old_server') { setAllowed(false); return; }
    if (r?.ok) {
      setAllowed(!!r.allowed);
      const w = Number(r.waitMs);
      if (Number.isFinite(w) && w > 0) setCooldown(w);
      const mx = Number(r.showMaxSec);
      if (Number.isFinite(mx) && mx >= 20) { showMaxSec = mx; rebuildSecs(); }
      if (r.show) startShow(r.show, true);
      if (r.drone) startDrone(r.drone, true);
      return;
    }
  }
}

function setCooldown(ms: number) {
  cdUntil = Date.now() + ms;
  if (cdTimer) clearTimeout(cdTimer);
  cdTimer = setTimeout(() => { cdTimer = null; syncPick(); }, ms + 50);
  syncPick();
}

async function launch() {
  if (!allowed || launchBusy) return;
  const left = cdUntil - Date.now();
  if (left > 0) { toast(fwErrText('cooldown', left), '#ffb08a'); return; }
  launchBusy = true; syncPick();
  try {
    pendingMine = true;
    const shot = { type: pick.type, color: pick.color };
    const r = await call('FireworksLaunch', shot.type, shot.color);
    if (!r?.ok) {
      pendingMine = false;
      if (r?.err === 'forbidden') setAllowed(false);
      if (r?.err === 'cooldown') setCooldown(Number(r.waitMs) || 3000);
      toast(fwErrText(r?.err, Number(r?.waitMs) || 0), '#ffb08a');
      return;
    }
    setCooldown(Number(r.waitMs) || 0);
    // 單發不關面板：可以連續施放
    pick.last = shot; savePick();
  } finally { launchBusy = false; syncPick(); }
}

async function startBigShow() {
  if (!allowed || launchBusy) return;
  const left = cdUntil - Date.now();
  if (left > 0) { toast(fwErrText('cooldown', left), '#ffb08a'); return; }
  launchBusy = true; syncPick();
  try {
    pendingMine = true;
    const r = await call('FireworksShowStart', pick.mode, Math.min(pick.showSec, showMaxSec));
    if (!r?.ok) {
      pendingMine = false;
      if (r?.err === 'forbidden') setAllowed(false);
      if (r?.err === 'cooldown') setCooldown(Number(r.waitMs) || 3000);
      toast(fwErrText(r?.err, Number(r?.waitMs) || 0), '#ffb08a');
      return;
    }
    closePick();
  } finally { launchBusy = false; syncPick(); }
}

async function stopBigShow() {
  if (!allowed || launchBusy) return;
  launchBusy = true; syncPick();
  try {
    const r = await call('FireworksStop');
    if (!r?.ok) {
      if (r?.err === 'forbidden') setAllowed(false);
      toast(fwErrText(r?.err), '#ffb08a');
      return;
    }
    const w = Number(r.waitMs);
    if (Number.isFinite(w) && w > 0) setCooldown(w);
  } finally { launchBusy = false; syncPick(); }
}

async function startDroneShowAct() {
  if (!allowed || launchBusy) return;
  const left = cdUntil - Date.now();
  if (left > 0) { toast(droneErrText('cooldown', left), '#ffb08a'); return; }
  launchBusy = true; syncPick();
  try {
    pendingMine = true;
    const r = await call('DroneShowStart', pick.droneMode, Math.min(pick.droneSec, showMaxSec));
    if (!r?.ok) {
      pendingMine = false;
      if (r?.err === 'forbidden') setAllowed(false);
      if (r?.err === 'cooldown') setCooldown(Number(r.waitMs) || 3000);
      toast(droneErrText(r?.err, Number(r?.waitMs) || 0), '#ffb08a');
      return;
    }
    closePick();
  } finally { launchBusy = false; syncPick(); }
}

async function stopDroneShowAct() {
  if (!allowed || launchBusy) return;
  launchBusy = true; syncPick();
  try {
    const r = await call('DroneShowStop');
    if (!r?.ok) {
      if (r?.err === 'forbidden') setAllowed(false);
      toast(droneErrText(r?.err), '#ffb08a');
      return;
    }
    const w = Number(r.waitMs);
    if (Number.isFinite(w) && w > 0) setCooldown(w);
  } finally { launchBusy = false; syncPick(); }
}

// ---------------- UI ----------------
function setAllowed(v: boolean) {
  allowed = v;
  if (v) ensureBtn();
  const b = document.getElementById('fwBtn');
  if (b) b.classList.toggle('on', v && !closed);
  if (!v) closePick();
}

function syncEntryLabel() {
  const surgeOk = surgeAllowed();
  const b = document.getElementById('fwBtn');
  if (b) {
    const lbl = fwEntryLabel(surgeOk);
    const sp = b.querySelector('span');
    if (sp && sp.textContent !== lbl) sp.textContent = lbl;
    b.setAttribute('aria-label', fwPanelTitle(surgeOk));
  }
  const h = document.querySelector('#fwPick .fwHd b');
  if (h && h.textContent !== fwPanelTitle(surgeOk)) h.textContent = fwPanelTitle(surgeOk);
}

function ensureBtn() {
  if (document.getElementById('fwBtn')) return;
  const b = document.createElement('button');
  b.id = 'fwBtn'; b.type = 'button';
  b.innerHTML = `${fwIcon('btn')}<span>${fwEntryLabel(surgeAllowed())}</span>`;
  b.addEventListener('click', e => { e.stopPropagation(); togglePick(); });
  // 獨立入口：直接掛在 body，不受右下按鈕區排列影響；岸上、船上都看得到
  document.body.appendChild(b);
}

const secsHtml = (cls: string, attr: string) => FW_SHOW_SECS.filter(x => x <= showMaxSec)
  .map(x => `<button type="button" class="${cls}" data-${attr}="${x}" aria-pressed="false">${fwSecLabel(x)}</button>`).join('');
function rebuildSecs() {
  const box = document.querySelector('#fwPick .fwSecs');
  if (box) box.innerHTML = secsHtml('fwSec', 's');
  const dbox = document.querySelector('#fwPick .fwDroneSecs');
  if (dbox) dbox.innerHTML = secsHtml('fwDroneSec', 'ds');
  syncPick();
}

let tickTimer: ReturnType<typeof setInterval> | null = null;
let confirm: ConfirmState = { key: null, until: 0 };
let confirmTimer: ReturnType<typeof setTimeout> | null = null;
function resetConfirm() {
  confirm = { key: null, until: 0 };
  if (confirmTimer) { clearTimeout(confirmTimer); confirmTimer = null; }
}
/** 結束鈕：第一次按只進入確認，4 秒內再按才真的結束 */
function stopTap(key: 'surge' | 'sky') {
  const r = confirmTap(confirm, key, Date.now());
  confirm = r.next;
  if (confirmTimer) { clearTimeout(confirmTimer); confirmTimer = null; }
  if (r.fire) { if (key === 'surge') void surgeAct(true); else void skyAct(true); return; }
  confirmTimer = setTimeout(() => { confirmTimer = null; confirm = { key: null, until: 0 }; syncPick(); }, CONFIRM_RESET_MS);
  syncPick();
}
const CONFIRM_RESET_MS = 4000;

function ensurePick(): HTMLElement {
  let el = document.getElementById('fwPick');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'fwPick';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', '天空表演與魚群');
  const types = FW_TYPES.map(t => `<button type="button" class="fwType" data-t="${t}" aria-pressed="false">${fwIcon(t)}<span>${FW_TYPE_LABEL[t]}</span></button>`).join('');
  const colors = FW_COLORS.map(c => {
    const inner = c === 'random'
      ? fwIcon('random')
      : (() => { const [r, g, b] = hsl(FW_COLOR_HUE[c], 0.85, 0.58); return `<i class="fwSw" style="background:rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})"></i>`; })();
    return `<button type="button" class="fwCol" data-c="${c}" aria-pressed="false" title="${FW_COLOR_LABEL[c]}">${inner}<span>${FW_COLOR_LABEL[c]}</span></button>`;
  }).join('');
  const modes = FW_SHOW_MODES.map(m => `<button type="button" class="fwMode" data-m="${m}" aria-pressed="false">${fwIcon(m === 'random' ? 'random' : 'choreo')}<span>${FW_SHOW_MODE_LABEL[m]}</span></button>`).join('');
  const droneModes = DRONE_MODES.map(m => `<button type="button" class="fwDroneMode" data-dm="${m}" aria-pressed="false">${fwIcon(m === 'orbit' ? 'choreo' : 'drone')}<span>${DRONE_MODE_LABEL[m]}</span></button>`).join('');
  const skyMins = SKY_MIN_PRESETS.map(m => `<button type="button" class="fwSkyMinB" data-sm="${m}" aria-pressed="false">${m} 分</button>`).join('');
  el.innerHTML = `<div class="fwHd"><b>天空表演</b><button type="button" class="fwX" aria-label="關閉">${fwIcon('close')}</button></div>`
    + `<div class="fwStat" role="status" aria-live="off"></div>`
    + `<div class="fwTabs" role="tablist">`
    + `<button type="button" class="fwTab" data-tab="single" role="tab">${fwIcon('btn')}<span>單發</span></button>`
    + `<button type="button" class="fwTab" data-tab="show" role="tab">${fwIcon('show')}<span>煙火大秀</span></button>`
    + `<button type="button" class="fwTab" data-tab="drone" role="tab">${fwIcon('drone')}<span>無人機</span></button>`
    + `<button type="button" class="fwTab fwTabSurge" data-tab="surge" role="tab"><i class="ic ic-fish" aria-hidden="true"></i><span>魚群湧現</span></button>`
    + `<button type="button" class="fwTab fwTabSurge" data-tab="sky" role="tab">${fwIcon('show')}<span>搶巨物</span></button>`
    + `</div>`
    + `<div class="fwPane" data-pane="single">`
    + `<div class="fwLbl">種類</div><div class="fwTypes">${types}</div>`
    + `<div class="fwLbl">顏色</div><div class="fwCols">${colors}</div>`
    + `<button type="button" class="fwGo" data-key="primary">${fwIcon('btn')}<span>施放</span></button>`
    + `<button type="button" class="fwAgain" hidden><span>再放一次</span></button>`
    + `</div>`
    + `<div class="fwPane" data-pane="show">`
    + `<div class="fwLbl">長度</div><div class="fwSecs">${secsHtml('fwSec', 's')}</div>`
    + `<div class="fwLbl">內容</div><div class="fwModes">${modes}</div>`
    + `<div class="fwDesc"></div>`
    + `<button type="button" class="fwShowGo" data-key="primary">${fwIcon('show')}<span>開始大秀</span></button>`
    + `<button type="button" class="fwStop">${fwIcon('stop')}<span>停止大秀</span></button>`
    + `</div>`
    + `<div class="fwPane" data-pane="drone">`
    + `<div class="fwLbl">長度</div><div class="fwDroneSecs">${secsHtml('fwDroneSec', 'ds')}</div>`
    + `<div class="fwLbl">內容</div><div class="fwDroneModes">${droneModes}</div>`
    + `<div class="fwDroneDesc"></div>`
    + `<button type="button" class="fwDroneGo" data-key="primary">${fwIcon('drone')}<span>開始表演</span></button>`
    + `<button type="button" class="fwDroneStop">${fwIcon('stop')}<span>停止表演</span></button>`
    + `</div>`
    + `<div class="fwPane" data-pane="surge">`
    + `<div class="fwCard fwSurgeCard" role="status"></div>`
    + `<div class="fwLbl">種類</div><div class="fwSurgeKs">${SURGE_KIND_OPTS.map(([k, n]) => `<button type="button" class="fwSurgeK" data-sk="${k}" aria-pressed="false"><span>${n}</span></button>`).join('')}</div>`
    + `<div class="fwLbl">地點</div><div class="fwSurgeNs">${SURGE_NEAR_OPTS.map(([k, n]) => `<button type="button" class="fwSurgeN" data-sn="${k}" aria-pressed="false"><span>${n}</span></button>`).join('')}</div>`
    + `<div class="fwSurgeDesc">5 秒後開始，持續 8 分鐘或釣完為止。只會換掉上一場手動叫出的，排程湧現不受影響。</div>`
    + `<button type="button" class="fwSurgeGo" data-key="primary"><span>叫出魚群</span></button>`
    + `<button type="button" class="fwSurgeStop fwSurgeStopB">${fwIcon('stop')}<span>結束目前的湧現</span></button>`
    + `</div>`
    + `<div class="fwPane" data-pane="sky">`
    + `<div class="fwCard fwSkyCard" role="status"></div>`
    + `<div class="fwLbl">時長</div><div class="fwSkyMins">${skyMins}</div>`
    + `<div class="fwSurgeDesc">1 分鐘預告後開始。巨物從天上落下浮在海面，靠近按住「拉」撈上船，護送回碼頭交貨圈才算釣到；其他船可以撞載魚船。時間到或按結束才停。</div>`
    + `<button type="button" class="fwSurgeGo fwSkyGo"><span>叫出搶巨物</span></button>`
    + `<button type="button" class="fwSurgeStop fwSkyStop">${fwIcon('stop')}<span>結束搶巨物</span></button>`
    + `</div>`
    + `<div class="fwNote">全廣場的人都看得到</div>`;
  el.addEventListener('pointerdown', e => e.stopPropagation());
  el.addEventListener('click', e => {
    e.stopPropagation();
    const t = (e.target as HTMLElement).closest('button');
    if (!t) return;
    if (t.classList.contains('fwX')) { closePick(); return; }
    if (t.classList.contains('fwGo')) { void launch(); return; }
    if (t.classList.contains('fwAgain')) { void launchAgain(); return; }
    if (t.classList.contains('fwShowGo')) { void startBigShow(); return; }
    if (t.classList.contains('fwStop')) { void stopBigShow(); return; }
    if (t.classList.contains('fwDroneGo')) { void startDroneShowAct(); return; }
    if (t.classList.contains('fwDroneStop')) { void stopDroneShowAct(); return; }
    if (t.classList.contains('fwSkyGo')) { void skyAct(false); return; }
    if (t.classList.contains('fwSkyStop')) { if (!t.disabled) stopTap('sky'); return; }
    if (t.classList.contains('fwSurgeStopB')) { if (!t.disabled) stopTap('surge'); return; }
    if (t.classList.contains('fwSurgeGo')) { void surgeAct(false); return; }
    const sk = t.getAttribute('data-sk'); if (sk != null) { pick.surgeKind = Number(sk); savePick(); syncPick(); return; }
    const sn = t.getAttribute('data-sn'); if (sn != null) { pick.surgeNear = Number(sn); savePick(); syncPick(); return; }
    const sm = t.getAttribute('data-sm'); if (sm != null) { const m = Number(sm); if ((SKY_MIN_PRESETS as readonly number[]).includes(m)) { pick.skyMin = m; savePick(); } syncPick(); return; }
    const tab = t.getAttribute('data-tab');
    if (isFwTab(tab)) { if (pick.tab !== tab) resetConfirm(); pick.tab = tab; savePick(); syncPick(); return; }
    const ty = t.getAttribute('data-t'); if (isFwType(ty)) { pick.type = ty; savePick(); syncPick(); return; }
    const co = t.getAttribute('data-c'); if (isFwColor(co)) { pick.color = co; savePick(); syncPick(); return; }
    const m = t.getAttribute('data-m'); if (isFwShowMode(m)) { pick.mode = m; savePick(); syncPick(); return; }
    const dm = t.getAttribute('data-dm'); if (isDroneMode(dm)) { pick.droneMode = dm; savePick(); syncPick(); return; }
    const sc = Number(t.getAttribute('data-s')); if (sc > 0) { pick.showSec = sc; savePick(); syncPick(); return; }
    const ds = Number(t.getAttribute('data-ds')); if (ds > 0) { pick.droneSec = ds; savePick(); syncPick(); }
  });
  document.body.appendChild(el);
  return el;
}

const MODE_DESC: Record<FwShowMode, string> = {
  random: '各種樣式隨機輪流升空，偶爾左右對稱齊放，最後一波收尾。',
  choreo: '倒數開場，分段換主題與配色、左右同步齊放，越放越密，最後金冠煙火牆收尾。',
};
const DRONE_DESC: Record<DroneMode, string> = {
  shapes: '升空點亮 → 環 → 愛心 → LOVE → 波浪 → 星 → HI → 收束降落；定格時燈會呼吸。',
  orbit: '螺旋升空、雙環互轉、GO 字樣、絲帶波浪，轉場本身就是表演，最後螺旋降落。',
};

/** 再放一次：用上一次成功施放的種類＋顏色 */
async function launchAgain() {
  if (!pick.last || launchBusy) return;
  pick.type = pick.last.type; pick.color = pick.last.color; savePick();
  await launch();
}

// ---- 魚群湧現（只有 #5636：伺服器 FishSurgeState 的 allowed 才會是真；FishSurgeTrigger／Stop 伺服器會再檢查一次，煙火白名單的其他人不行） ----
let surgeBusy = false;
const surgeErrText = (err: string, what: string) =>
  err === 'old_server' ? `伺服器還沒更新，沒有${what}` : err === 'forbidden' ? '沒有權限' : err === 'slow' ? '按太快了，等幾秒再試' : '連線不穩，等一下再試';
async function surgeAct(stop: boolean) {
  if (!allowed || !surgeAllowed() || surgeBusy) return;
  surgeBusy = true; syncPick();
  try {
    const r = stop ? await call('FishSurgeStop') : await call('FishSurgeTrigger', pick.surgeKind, -1, pick.surgeNear);
    if (r?.ok) {
      if (stop) toast(r.had ? '已結束魚群湧現' : '目前沒有魚群湧現', '#ffd27a', 2, 'top');
      else {
        const s = normSurge(r.surge);
        const kind = s ? surgeKindOptLabel(s.kind) : surgeKindOptLabel(pick.surgeKind);
        const near = surgeNearOptLabel(pick.surgeNear);
        const lead = s ? Math.max(1, Math.round((s.startAt - Date.now()) / 1000)) : 5;
        toast(`已叫出：${kind}・${near}，${lead} 秒後開始`, '#9fe3d8', 2.6, 'top');
      }
      return;
    }
    toast(surgeErrText(String(r?.err ?? ''), '魚群湧現'), '#ffb08a', 2.4, 'top');
  } finally { surgeBusy = false; resetConfirm(); syncPick(); }
}

// ---- 搶巨物（只有 #5636；伺服器 SkyDropTrigger／Stop 會再檢查權限與時長） ----
async function skyAct(stop: boolean) {
  if (!allowed || !surgeAllowed() || surgeBusy) return;
  const min = pick.skyMin;
  surgeBusy = true; syncPick();
  try {
    const r = stop ? await call('SkyDropStop') : await call('SkyDropTrigger', min);
    if (r?.ok) {
      if (stop) toast(r.had ? '已結束搶巨物' : '目前沒有搶巨物', '#ffd27a', 2, 'top');
      else toast(`已叫出搶巨物（${min} 分鐘），1 分鐘預告後開始`, '#9fe3d8', 2.6, 'top');
      return;
    }
    const err = String(r?.err ?? '');
    toast(err === 'bad_minutes' ? '時長不對' : surgeErrText(err, '搶巨物'), '#ffb08a', 2.4, 'top');
  } finally { surgeBusy = false; resetConfirm(); syncPick(); }
}

function fillLines(box: Element | null, lines: readonly string[]) {
  if (!box) return;
  const key = lines.join('\n');
  if (box.getAttribute('data-k') === key) return;
  box.setAttribute('data-k', key);
  box.replaceChildren(...lines.map(t => { const d = document.createElement('div'); d.textContent = t; return d; }));
}

function syncPick() {
  syncEntryLabel();
  const el = document.getElementById('fwPick');
  if (!el) return;
  const now = Date.now();
  const sel = (q: string, on: (b: HTMLElement) => boolean) => el!.querySelectorAll<HTMLElement>(q).forEach(b => { const v = on(b); b.classList.toggle('sel', v); b.setAttribute('aria-pressed', String(v)); });
  const fit = (v: number) => v <= showMaxSec ? v : (FW_SHOW_SECS.filter(x => x <= showMaxSec).pop() ?? 30);
  pick.showSec = fit(pick.showSec); pick.droneSec = fit(pick.droneSec);
  // 魚群湧現／搶巨物分頁只給 #5636（伺服器講了算）；其他人看不到分頁，也不會停在這兩頁
  const surgeOk = surgeAllowed();
  if (!surgeOk && (pick.tab === 'surge' || pick.tab === 'sky')) pick.tab = 'single';
  el.querySelectorAll<HTMLElement>('.fwTabSurge').forEach(b => { b.hidden = !surgeOk; b.style.display = surgeOk ? '' : 'none'; });
  el.classList.toggle('fwFive', surgeOk);
  sel('.fwTab', b => b.dataset.tab === pick.tab);
  el.querySelectorAll<HTMLElement>('.fwTab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === pick.tab)));
  el.querySelectorAll<HTMLElement>('.fwPane').forEach(p => { p.hidden = p.dataset.pane !== pick.tab; });
  sel('.fwType', b => b.dataset.t === pick.type);
  sel('.fwCol', b => b.dataset.c === pick.color);
  sel('.fwMode', b => b.dataset.m === pick.mode);
  sel('.fwDroneMode', b => b.dataset.dm === pick.droneMode);
  sel('.fwSec', b => Number(b.dataset.s) === pick.showSec);
  sel('.fwDroneSec', b => Number(b.dataset.ds) === pick.droneSec);
  sel('.fwSurgeK', b => Number(b.dataset.sk) === pick.surgeKind);
  sel('.fwSurgeN', b => Number(b.dataset.sn) === pick.surgeNear);
  sel('.fwSkyMinB', b => Number(b.dataset.sm) === pick.skyMin);

  const left = cdUntil - now;
  const wait = left > 0;
  const running = bigShowOn();
  const dRunning = droneOn();
  const busy = skyBusy();
  const singleOn = !!show && show.mode === 'single' && !!view?.active();

  // 頂端狀態列
  const stat: string[] = ['天空表演：' + skyShowStatusText({ bigShow: running, drone: dRunning, single: singleOn, cdLeftMs: left })];
  const surges = surgeOk ? surgeNowAll() : [];
  const sky = surgeOk ? skyDropNow() : null;
  if (surgeOk) {
    const clock = surgeClockNow(now);
    stat.push(...surgeStatusLines(surges, getNextWave(), clock).map(t => '魚群湧現：' + t));
    stat.push(skyStatusLine(sky, now));
  }
  fillLines(el.querySelector('.fwStat'), stat);
  if (surgeOk) {
    fillLines(el.querySelector('.fwSurgeCard'), surgeStatusLines(surges, getNextWave(), surgeClockNow(now)));
    fillLines(el.querySelector('.fwSkyCard'), [skyStatusLine(sky, now)]);
  }

  const cdText = (verb: string) => `準備中（${Math.ceil(left / 1000)} 秒）`;
  const go = el.querySelector('.fwGo') as HTMLButtonElement | null;
  if (go) {
    go.disabled = launchBusy || wait || busy;
    const lbl = go.querySelector('span');
    if (lbl) lbl.textContent = launchBusy ? '施放中' : busy ? '天空秀進行中' : wait ? cdText('施放') : `施放：${FW_TYPE_LABEL[pick.type]}・${FW_COLOR_LABEL[pick.color]}`;
  }
  const again = el.querySelector('.fwAgain') as HTMLButtonElement | null;
  if (again) {
    const ls = pick.last;
    again.hidden = !ls;
    if (ls) {
      again.disabled = launchBusy || wait || busy;
      const lbl = again.querySelector('span');
      if (lbl) lbl.textContent = `再放一次：${FW_TYPE_LABEL[ls.type]}・${FW_COLOR_LABEL[ls.color]}`;
    }
  }
  const sg = el.querySelector('.fwShowGo') as HTMLButtonElement | null;
  const st = el.querySelector('.fwStop') as HTMLButtonElement | null;
  if (sg) {
    sg.hidden = running;
    sg.disabled = launchBusy || wait || dRunning;
    const lbl = sg.querySelector('span');
    if (lbl) lbl.textContent = launchBusy ? '準備中' : wait ? cdText('開始') : dRunning ? '無人機進行中' : `開始大秀（${fwSecLabel(pick.showSec)}）`;
  }
  if (st) { st.hidden = !running; st.disabled = launchBusy; }
  const dg = el.querySelector('.fwDroneGo') as HTMLButtonElement | null;
  const dst = el.querySelector('.fwDroneStop') as HTMLButtonElement | null;
  if (dg) {
    dg.hidden = dRunning;
    dg.disabled = launchBusy || wait || running;
    const lbl = dg.querySelector('span');
    if (lbl) lbl.textContent = launchBusy ? '準備中' : wait ? cdText('開始') : running ? '煙火進行中' : `開始表演（${fwSecLabel(pick.droneSec)}）`;
  }
  if (dst) { dst.hidden = !dRunning; dst.disabled = launchBusy; }

  // 魚群湧現
  const sgo = el.querySelector('.fwPane[data-pane="surge"] .fwSurgeGo') as HTMLButtonElement | null;
  if (sgo) {
    sgo.disabled = surgeBusy;
    const lbl = sgo.querySelector('span');
    if (lbl) lbl.textContent = surgeGoLabel(pick.surgeKind, pick.surgeNear);
  }
  const sst = el.querySelector('.fwSurgeStopB') as HTMLButtonElement | null;
  if (sst) {
    const tgt = surgeOk ? surgeStopTarget(surges, surgeClockNow(now)) : null;
    sst.disabled = surgeBusy || !tgt;
    if (!tgt && confirm.key === 'surge') resetConfirm();
    const lbl = sst.querySelector('span');
    const txt = tgt && confirmActive(confirm, 'surge', now) ? CONFIRM_TEXT : surgeStopLabel(tgt);
    if (lbl && lbl.textContent !== txt) lbl.textContent = txt;
    sst.classList.toggle('confirm', txt === CONFIRM_TEXT);
  }
  // 搶巨物
  const kgo = el.querySelector('.fwSkyGo') as HTMLButtonElement | null;
  if (kgo) {
    kgo.disabled = surgeBusy;
    const lbl = kgo.querySelector('span');
    if (lbl) lbl.textContent = `叫出搶巨物（${pick.skyMin} 分鐘）`;
  }
  const kst = el.querySelector('.fwSkyStop') as HTMLButtonElement | null;
  if (kst) {
    const on = surgeOk && skyActive(sky, now);
    kst.disabled = surgeBusy || !on;
    if (!on && confirm.key === 'sky') resetConfirm();
    const lbl = kst.querySelector('span');
    const txt = on ? (confirmActive(confirm, 'sky', now) ? CONFIRM_TEXT : '結束搶巨物') : '目前沒有搶巨物';
    if (lbl && lbl.textContent !== txt) lbl.textContent = txt;
    kst.classList.toggle('confirm', txt === CONFIRM_TEXT);
  }
}

function togglePick() {
  const el = document.getElementById('fwPick');
  if (el?.classList.contains('open')) { closePick(); return; }
  if (!allowed || closed) return;
  const p = ensurePick();
  p.classList.add('open');
  resetConfirm();
  syncPick();
  if (tickTimer) clearInterval(tickTimer);
  // 面板開著時每秒更新狀態與冷卻倒數
  tickTimer = setInterval(() => { if (!p.classList.contains('open')) { stopTick(); return; } syncPick(); }, 1000);
  void fetchState();
}
function stopTick() { if (tickTimer) { clearInterval(tickTimer); tickTimer = null; } }
function closePick() {
  document.getElementById('fwPick')?.classList.remove('open');
  stopTick();
  resetConfirm();
}

function boom(big: boolean) {
  try {
    noise(big ? 0.9 : 0.6, big ? 120 : 160, big ? 0.22 : 0.16, 60);
    tone(58, 0.5, big ? 0.12 : 0.08, 'sine', 0.02, 40);
    noise(0.35, 2600, 0.05);
  } catch { /* 沒開音效 */ }
}

// ---------------- 開／關／每幀 ----------------
export function openPlazaFireworks(deps: PlazaFireworksDeps) {
  closePlazaFireworks();
  D = deps; closed = false;
  const c = deps.client();
  if (!c) return;
  // 同一條 PlazaClient 只掛一次事件（回工寮再回廣場可能沿用）
  if (!bound.has(c)) {
    bound.add(c);
    c.bindExtra(conn => {
      conn.on('Fireworks', (x: unknown) => { if (closed || D?.client() !== c) return; try { startShow(x, false); } catch (e) { console.error('Fireworks', e); } });
      conn.on('FireworksStop', (x: unknown) => { if (closed || D?.client() !== c) return; try { haltShow(x); } catch (e) { console.error('FireworksStop', e); } });
      conn.on('DroneShow', (x: unknown) => { if (closed || D?.client() !== c) return; try { startDrone(x, false); } catch (e) { console.error('DroneShow', e); } });
      conn.on('DroneShowStop', (x: unknown) => { if (closed || D?.client() !== c) return; try { haltDrone(x); } catch (e) { console.error('DroneShowStop', e); } });
    });
    c.afterJoin.push(() => { if (!closed && D?.client() === c) void fetchState(); });
  }
  if (c.joined) void fetchState();
}

export function closePlazaFireworks() {
  closed = true; fetchGen++;
  allowed = false; show = null; pendingMine = false; launchBusy = false; haltSec = Infinity; showMaxSec = 300;
  droneShow = null; droneHalt = Infinity;
  if (cdTimer) { clearTimeout(cdTimer); cdTimer = null; }
  view?.dispose(); view = null;
  droneView?.dispose(); droneView = null;
  document.getElementById('fwBtn')?.remove();
  document.getElementById('fwPick')?.remove();
  stopTick(); resetConfirm();
  syncShow(false);
  D = null;
}

/** 每幀：煙火／無人機；都沒在放就關掉 DPR boost */
export function tickPlazaFireworks(cam: THREE.Camera, viewH: number) {
  if (closed) { syncShow(false); return; }
  if (allowed) syncEntryLabel();
  const now = nowSec();
  let any = false;
  if (view && show) {
    if (!view.tick(now, cam, viewH)) { show = null; syncPick(); }
    else {
      any = true;
      const t = now - showStart - SOUND_DELAY_S;
      const bs = show.bursts;
      let rang = 0;
      while (soundIdx < bs.length && bs[soundIdx].t / 1000 <= t) {
        const b = bs[soundIdx++];
        if ((b.t - b.rise) / 1000 >= haltSec) continue;
        if (rang++ < 2) boom(b.kind !== FW_KIND.duo && b.kind !== FW_KIND.strobe && b.r > 20);
      }
    }
  }
  if (droneView && droneShow) {
    if (!droneView.tick(now, cam, viewH)) { droneShow = null; syncPick(); }
    else any = true;
  }
  syncSkyBoost();
  if (!any && !view?.active() && !droneView?.active()) syncShow(false);
}

export const plazaFireworksActive = () => !!(view?.active() || droneView?.active());
export const plazaFireworksAllowed = () => allowed;
