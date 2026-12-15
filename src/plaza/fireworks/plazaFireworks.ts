/**
 * 廣場外海高空煙火＋無人機表演：連線（狀態／施放／廣播）、選單、每幀推進。
 * 白名單同 Plaza:FireworksTags；煙火與無人機互斥、共用冷卻。
 */
import * as signalR from '@microsoft/signalr';
import type * as THREE from 'three';
import type { PlazaClient } from '../hubClient';
import { toast } from '../../ui/dom';
import { surgeAllowed } from '../boats/surgeView';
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

type Pick = { tab: 'single' | 'show' | 'drone' | 'surge'; type: FwType; color: FwColor; mode: FwShowMode; droneMode: DroneMode; sec: number };
let pick: Pick = loadPick();

function loadPick(): Pick {
  const d: Pick = { tab: 'single', type: 'peony', color: 'random', mode: 'choreo', droneMode: 'shapes', sec: 60 };
  try {
    const o = JSON.parse(localStorage.getItem(PICK_KEY) || '{}');
    return {
      tab: o?.tab === 'show' || o?.tab === 'drone' || o?.tab === 'surge' ? o.tab : 'single',
      type: isFwType(o?.type) ? o.type : d.type,
      color: isFwColor(o?.color) ? o.color : d.color,
      mode: isFwShowMode(o?.mode) ? o.mode : d.mode,
      droneMode: isDroneMode(o?.droneMode) ? o.droneMode : d.droneMode,
      sec: (FW_SHOW_SECS as readonly number[]).includes(o?.sec) ? o.sec : d.sec,
    };
  } catch { return d; }
}
function savePick() { try { localStorage.setItem(PICK_KEY, JSON.stringify(pick)); } catch { /* */ } }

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
    const r = await call('FireworksLaunch', pick.type, pick.color);
    if (!r?.ok) {
      pendingMine = false;
      if (r?.err === 'forbidden') setAllowed(false);
      if (r?.err === 'cooldown') setCooldown(Number(r.waitMs) || 3000);
      toast(fwErrText(r?.err, Number(r?.waitMs) || 0), '#ffb08a');
      return;
    }
    setCooldown(Number(r.waitMs) || 0);
    closePick();
  } finally { launchBusy = false; syncPick(); }
}

async function startBigShow() {
  if (!allowed || launchBusy) return;
  const left = cdUntil - Date.now();
  if (left > 0) { toast(fwErrText('cooldown', left), '#ffb08a'); return; }
  launchBusy = true; syncPick();
  try {
    pendingMine = true;
    const r = await call('FireworksShowStart', pick.mode, Math.min(pick.sec, showMaxSec));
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
    const r = await call('DroneShowStart', pick.droneMode, Math.min(pick.sec, showMaxSec));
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

function ensureBtn() {
  if (document.getElementById('fwBtn')) return;
  const b = document.createElement('button');
  b.id = 'fwBtn'; b.type = 'button';
  b.innerHTML = `${fwIcon('btn')}<span>煙火</span>`;
  b.addEventListener('click', e => { e.stopPropagation(); togglePick(); });
  (document.getElementById('btns') || document.body).appendChild(b);
}

const secsHtml = () => FW_SHOW_SECS.filter(x => x <= showMaxSec)
  .map(x => `<button type="button" class="fwSec" data-s="${x}" aria-pressed="false">${fwSecLabel(x)}</button>`).join('');
function rebuildSecs() {
  const box = document.querySelector('#fwPick .fwSecs');
  if (box) box.innerHTML = secsHtml();
  const dbox = document.querySelector('#fwPick .fwDroneSecs');
  if (dbox) {
    dbox.innerHTML = FW_SHOW_SECS.filter(x => x <= showMaxSec)
      .map(x => `<button type="button" class="fwDroneSec" data-ds="${x}" aria-pressed="false">${fwSecLabel(x)}</button>`).join('');
  }
  syncPick();
}

function ensurePick(): HTMLElement {
  let el = document.getElementById('fwPick');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'fwPick';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', '外海煙火');
  const types = FW_TYPES.map(t => `<button type="button" class="fwType" data-t="${t}" aria-pressed="false">${fwIcon(t)}<span>${FW_TYPE_LABEL[t]}</span></button>`).join('');
  const colors = FW_COLORS.map(c => {
    const inner = c === 'random'
      ? fwIcon('random')
      : (() => { const [r, g, b] = hsl(FW_COLOR_HUE[c], 0.85, 0.58); return `<i class="fwSw" style="background:rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})"></i>`; })();
    return `<button type="button" class="fwCol" data-c="${c}" aria-pressed="false" title="${FW_COLOR_LABEL[c]}">${inner}<span>${FW_COLOR_LABEL[c]}</span></button>`;
  }).join('');
  const modes = FW_SHOW_MODES.map(m => `<button type="button" class="fwMode" data-m="${m}" aria-pressed="false">${fwIcon(m === 'random' ? 'random' : 'choreo')}<span>${FW_SHOW_MODE_LABEL[m]}</span></button>`).join('');
  const droneModes = DRONE_MODES.map(m => `<button type="button" class="fwDroneMode" data-dm="${m}" aria-pressed="false">${fwIcon(m === 'orbit' ? 'choreo' : 'drone')}<span>${DRONE_MODE_LABEL[m]}</span></button>`).join('');
  const droneSecs = () => FW_SHOW_SECS.filter(x => x <= showMaxSec)
    .map(x => `<button type="button" class="fwDroneSec" data-ds="${x}" aria-pressed="false">${fwSecLabel(x)}</button>`).join('');
  el.innerHTML = `<div class="fwHd"><b>外海煙火</b><button type="button" class="fwX" aria-label="關閉">${fwIcon('close')}</button></div>`
    + `<div class="fwTabs" role="tablist">`
    + `<button type="button" class="fwTab" data-tab="single" role="tab">${fwIcon('btn')}<span>單發</span></button>`
    + `<button type="button" class="fwTab" data-tab="show" role="tab">${fwIcon('show')}<span>煙火大秀</span></button>`
    + `<button type="button" class="fwTab" data-tab="drone" role="tab">${fwIcon('drone')}<span>無人機</span></button>`
    + `<button type="button" class="fwTab" data-tab="surge" role="tab"><i class="ic ic-fish" aria-hidden="true"></i><span>魚群湧現</span></button>`
    + `</div>`
    + `<div class="fwPane" data-pane="single">`
    + `<div class="fwLbl">種類</div><div class="fwTypes">${types}</div>`
    + `<div class="fwLbl">顏色</div><div class="fwCols">${colors}</div>`
    + `<button type="button" class="fwGo" data-key="primary">${fwIcon('btn')}<span>施放</span></button>`
    + `</div>`
    + `<div class="fwPane" data-pane="show">`
    + `<div class="fwLbl">長度</div><div class="fwSecs">${secsHtml()}</div>`
    + `<div class="fwLbl">內容</div><div class="fwModes">${modes}</div>`
    + `<div class="fwDesc"></div>`
    + `<button type="button" class="fwShowGo" data-key="primary">${fwIcon('show')}<span>開始大秀</span></button>`
    + `<button type="button" class="fwStop">${fwIcon('stop')}<span>停止大秀</span></button>`
    + `</div>`
    + `<div class="fwPane" data-pane="drone">`
    + `<div class="fwLbl">長度</div><div class="fwDroneSecs">${droneSecs()}</div>`
    + `<div class="fwLbl">內容</div><div class="fwDroneModes">${droneModes}</div>`
    + `<div class="fwDroneDesc"></div>`
    + `<button type="button" class="fwDroneGo" data-key="primary">${fwIcon('drone')}<span>開始表演</span></button>`
    + `<button type="button" class="fwDroneStop">${fwIcon('stop')}<span>停止表演</span></button>`
    + `</div>`
    + `<div class="fwPane" data-pane="surge">`
    + `<div class="fwLbl">種類</div><div class="fwSurgeKs">${SURGE_KINDS.map(([k, n]) => `<button type="button" class="fwSurgeK" data-sk="${k}" aria-pressed="false"><span>${n}</span></button>`).join('')}</div>`
    + `<div class="fwLbl">地點</div><div class="fwSurgeNs">${SURGE_NEARS.map(([k, n]) => `<button type="button" class="fwSurgeN" data-sn="${k}" aria-pressed="false"><span>${n}</span></button>`).join('')}</div>`
    + `<div class="fwSurgeDesc">測試用：5 秒後開始、持續 8 分鐘或釣完為止；正在進行的那一場會先結束。</div>`
    + `<button type="button" class="fwSurgeGo" data-key="primary"><span>叫出魚群</span></button>`
    + `<button type="button" class="fwSurgeStop">${fwIcon('stop')}<span>結束目前的湧現</span></button>`
    + `<div class="fwLbl fwSkyLbl">搶巨物</div>`
    + `<label class="fwSkyRow"><span>時長</span><input type="number" class="fwSkyMin" min="${SKY_MIN}" max="${SKY_MAX}" step="1" value="${skyMin}" inputmode="numeric" aria-label="搶巨物時長（分鐘）"><span>分鐘（${SKY_MIN}～${SKY_MAX}）</span></label>`
    + `<div class="fwSurgeDesc">1 分鐘預告後開始，一次一隻巨物從天上落下浮在海面，靠近按住「拉」把牠撈上船，再護送回碼頭交貨圈才算釣到；其他船可以撞載魚船把魚撞回海裡。時間到或按結束才停。</div>`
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
    if (t.classList.contains('fwShowGo')) { void startBigShow(); return; }
    if (t.classList.contains('fwStop')) { void stopBigShow(); return; }
    if (t.classList.contains('fwDroneGo')) { void startDroneShowAct(); return; }
    if (t.classList.contains('fwDroneStop')) { void stopDroneShowAct(); return; }
    if (t.classList.contains('fwSkyGo')) { void skyAct(false); return; }
    if (t.classList.contains('fwSkyStop')) { void skyAct(true); return; }
    if (t.classList.contains('fwSurgeGo')) { void surgeAct(false); return; }
    if (t.classList.contains('fwSurgeStop')) { void surgeAct(true); return; }
    const sk = t.getAttribute('data-sk'); if (sk != null) { surgePick.kind = Number(sk); syncPick(); return; }
    const sn = t.getAttribute('data-sn'); if (sn != null) { surgePick.near = Number(sn); syncPick(); return; }
    const tab = t.getAttribute('data-tab'); if (tab === 'single' || tab === 'show' || tab === 'drone' || tab === 'surge') { pick.tab = tab; savePick(); syncPick(); return; }
    const ty = t.getAttribute('data-t'); if (isFwType(ty)) { pick.type = ty; savePick(); syncPick(); return; }
    const co = t.getAttribute('data-c'); if (isFwColor(co)) { pick.color = co; savePick(); syncPick(); return; }
    const m = t.getAttribute('data-m'); if (isFwShowMode(m)) { pick.mode = m; savePick(); syncPick(); return; }
    const dm = t.getAttribute('data-dm'); if (isDroneMode(dm)) { pick.droneMode = dm; savePick(); syncPick(); return; }
    const sc = Number(t.getAttribute('data-s')); if (sc > 0) { pick.sec = sc; savePick(); syncPick(); return; }
    const ds = Number(t.getAttribute('data-ds')); if (ds > 0) { pick.sec = ds; savePick(); syncPick(); }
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

// ---- 魚群湧現（測試用，只有 #5636：伺服器 FishSurgeState 的 allowed 才會是真；FishSurgeTrigger／Stop 伺服器會再檢查一次，煙火白名單的其他人不行） ----
const SURGE_KINDS: readonly [number, string][] = [[0, '隨機'], [1, '小魚群'], [2, '大魚覓食'], [3, '巨物出沒']];
const SURGE_NEARS: readonly [number, string][] = [[-1, '隨機'], [1, '靠岸'], [0, '外海']];
const surgePick = { kind: 0, near: -1 };
let surgeBusy = false;
async function surgeAct(stop: boolean) {
  if (!allowed || !surgeAllowed() || surgeBusy) return;
  surgeBusy = true; syncPick();
  try {
    const r = stop ? await call('FishSurgeStop') : await call('FishSurgeTrigger', surgePick.kind, -1, surgePick.near);
    if (r?.ok) { if (stop && !r.had) toast('目前沒有魚群湧現', '#ffd27a', 2, 'top'); return; }
    const err = String(r?.err ?? '');
    toast(err === 'old_server' ? '伺服器還沒更新，沒有魚群湧現' : err === 'forbidden' ? '沒有權限' : err === 'slow' ? '按太快了，等幾秒再試' : '連線不穩，等一下再試', '#ffb08a', 2.4, 'top');
  } finally { surgeBusy = false; syncPick(); }
}

// ---- 搶巨物（只有 #5636；伺服器 SkyDropTrigger／Stop 會再檢查權限與時長） ----
const SKY_MIN = 1, SKY_MAX = 30;
let skyMin = 8;
/** 輸入框的分鐘數：不是 1～30 的整數＝null */
export function skyMinutesOf(v: unknown): number | null {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= SKY_MIN && n <= SKY_MAX ? n : null;
}
async function skyAct(stop: boolean) {
  if (!allowed || !surgeAllowed() || surgeBusy) return;
  let min = skyMin;
  if (!stop) {
    const inp = document.querySelector('#fwPick .fwSkyMin') as HTMLInputElement | null;
    const m = skyMinutesOf(inp?.value ?? skyMin);
    if (m == null) { toast('時長要 ' + SKY_MIN + '～' + SKY_MAX + ' 分鐘', '#ffb08a', 2.4, 'top'); return; }
    min = skyMin = m;
  }
  surgeBusy = true; syncPick();
  try {
    const r = stop ? await call('SkyDropStop') : await call('SkyDropTrigger', min);
    if (r?.ok) { if (stop && !r.had) toast('目前沒有搶巨物', '#ffd27a', 2, 'top'); return; }
    const err = String(r?.err ?? '');
    toast(err === 'old_server' ? '伺服器還沒更新，沒有搶巨物' : err === 'forbidden' ? '沒有權限' : err === 'bad_minutes' ? '時長要 ' + SKY_MIN + '～' + SKY_MAX + ' 分鐘' : err === 'slow' ? '按太快了，等幾秒再試' : '連線不穩，等一下再試', '#ffb08a', 2.4, 'top');
  } finally { surgeBusy = false; syncPick(); }
}

function syncPick() {
  const el = document.getElementById('fwPick');
  if (!el) return;
  const sel = (q: string, on: (b: HTMLElement) => boolean) => el.querySelectorAll<HTMLElement>(q).forEach(b => { const v = on(b); b.classList.toggle('sel', v); b.setAttribute('aria-pressed', String(v)); });
  if (pick.sec > showMaxSec) pick.sec = FW_SHOW_SECS.filter(x => x <= showMaxSec).pop() ?? 30;
  // 魚群湧現分頁只給 #5636（伺服器講了算）；其他人看不到分頁，也不會停在這一頁
  const surgeOk = surgeAllowed();
  if (!surgeOk && pick.tab === 'surge') pick.tab = 'single';
  el.querySelectorAll<HTMLElement>('.fwTab[data-tab="surge"]').forEach(b => { b.hidden = !surgeOk; b.style.display = surgeOk ? '' : 'none'; });
  sel('.fwTab', b => b.dataset.tab === pick.tab);
  el.querySelectorAll<HTMLElement>('.fwTab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === pick.tab)));
  el.querySelectorAll<HTMLElement>('.fwPane').forEach(p => { p.hidden = p.dataset.pane !== pick.tab; });
  sel('.fwType', b => b.dataset.t === pick.type);
  sel('.fwCol', b => b.dataset.c === pick.color);
  sel('.fwMode', b => b.dataset.m === pick.mode);
  sel('.fwDroneMode', b => b.dataset.dm === pick.droneMode);
  sel('.fwSec', b => Number(b.dataset.s) === pick.sec);
  sel('.fwDroneSec', b => Number(b.dataset.ds) === pick.sec);
  sel('.fwSurgeK', b => Number(b.dataset.sk) === surgePick.kind);
  sel('.fwSurgeN', b => Number(b.dataset.sn) === surgePick.near);
  const sgo = el.querySelector('.fwSurgeGo') as HTMLButtonElement | null, sst = el.querySelector('.fwSurgeStop') as HTMLButtonElement | null;
  if (sgo) sgo.disabled = surgeBusy;
  if (sst) sst.disabled = surgeBusy;
  el.querySelectorAll<HTMLButtonElement>('.fwSkyGo,.fwSkyStop').forEach(b => { b.disabled = surgeBusy; });
  const desc = el.querySelector('.fwDesc');
  if (desc) desc.textContent = MODE_DESC[pick.mode];
  const ddesc = el.querySelector('.fwDroneDesc');
  if (ddesc) ddesc.textContent = DRONE_DESC[pick.droneMode];
  const left = cdUntil - Date.now();
  const wait = left > 0;
  const running = bigShowOn();
  const dRunning = droneOn();
  const busy = skyBusy();
  const go = el.querySelector('.fwGo') as HTMLButtonElement | null;
  if (go) {
    go.disabled = launchBusy || wait || busy;
    const lbl = go.querySelector('span');
    if (lbl) lbl.textContent = launchBusy ? '施放中' : busy ? '天空秀進行中' : wait ? `準備中（約 ${Math.ceil(left / 1000)} 秒）` : '施放';
  }
  const sg = el.querySelector('.fwShowGo') as HTMLButtonElement | null;
  const st = el.querySelector('.fwStop') as HTMLButtonElement | null;
  if (sg) {
    sg.hidden = running;
    sg.disabled = launchBusy || wait || dRunning;
    const lbl = sg.querySelector('span');
    if (lbl) lbl.textContent = launchBusy ? '準備中' : wait ? `準備中（約 ${Math.ceil(left / 1000)} 秒）` : dRunning ? '無人機進行中' : `開始大秀（${fwSecLabel(pick.sec)}）`;
  }
  if (st) { st.hidden = !running; st.disabled = launchBusy; }
  const dg = el.querySelector('.fwDroneGo') as HTMLButtonElement | null;
  const dst = el.querySelector('.fwDroneStop') as HTMLButtonElement | null;
  if (dg) {
    dg.hidden = dRunning;
    dg.disabled = launchBusy || wait || running;
    const lbl = dg.querySelector('span');
    if (lbl) lbl.textContent = launchBusy ? '準備中' : wait ? `準備中（約 ${Math.ceil(left / 1000)} 秒）` : running ? '煙火進行中' : `開始表演（${fwSecLabel(pick.sec)}）`;
  }
  if (dst) { dst.hidden = !dRunning; dst.disabled = launchBusy; }
}

function togglePick() {
  const el = document.getElementById('fwPick');
  if (el?.classList.contains('open')) { closePick(); return; }
  if (!allowed || closed) return;
  const p = ensurePick();
  p.classList.add('open');
  syncPick();
}
function closePick() { document.getElementById('fwPick')?.classList.remove('open'); }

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
  syncShow(false);
  D = null;
}

/** 每幀：煙火／無人機；都沒在放就關掉 DPR boost */
export function tickPlazaFireworks(cam: THREE.Camera, viewH: number) {
  if (closed) { syncShow(false); return; }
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
