/**
 * 廣場外海高空煙火：連線（狀態／施放／廣播）、施放鈕與選單、每幀推進。
 * 能不能放由伺服器決定（Plaza:FireworksTags 白名單）：FireworksState 回 allowed 才顯示按鈕；
 * 施放時伺服器再驗一次號碼、種類、顏色。廣播 Fireworks 給整個廣場，每個人看同一場。
 * 煙火大秀：選長度＋模式（隨機輪流／同步編排），伺服器排好整場一次廣播；中途進場接著看，
 * 白名單的人可以提前停（廣播 FireworksStop，之後的發都不放）。
 */
import * as signalR from '@microsoft/signalr';
import type * as THREE from 'three';
import type { PlazaClient } from '../hubClient';
import { toast } from '../../ui/dom';
import { noise, tone } from '../../audio';
import { makeFwView, type FwView } from './fwView';
import {
  normFwShow, fwLocalStart, fwErrText, fwAnnounce, isFwType, isFwColor, isFwShowMode,
  FW_TYPES, FW_TYPE_LABEL, fwIcon, FW_COLORS, FW_COLOR_LABEL, FW_COLOR_HUE, hsl,
  FW_SHOW_MODES, FW_SHOW_MODE_LABEL, FW_SHOW_SECS, fwSecLabel, FW_KIND,
  type FwShow, type FwType, type FwColor, type FwShowMode,
} from './fwShow';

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

type Pick = { tab: 'single' | 'show'; type: FwType; color: FwColor; mode: FwShowMode; sec: number };
let pick: Pick = loadPick();

function loadPick(): Pick {
  const d: Pick = { tab: 'single', type: 'peony', color: 'random', mode: 'choreo', sec: 60 };
  try {
    const o = JSON.parse(localStorage.getItem(PICK_KEY) || '{}');
    return {
      tab: o?.tab === 'show' ? 'show' : 'single',
      type: isFwType(o?.type) ? o.type : d.type,
      color: isFwColor(o?.color) ? o.color : d.color,
      mode: isFwShowMode(o?.mode) ? o.mode : d.mode,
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
  syncShow(true);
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

/** 正在放大秀（還沒被停） */
const bigShowOn = () => !!show && show.mode !== 'single' && !!view?.active() && haltSec === Infinity;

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
  if (box) { box.innerHTML = secsHtml(); syncPick(); }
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
  el.innerHTML = `<div class="fwHd"><b>外海煙火</b><button type="button" class="fwX" aria-label="關閉">${fwIcon('close')}</button></div>`
    + `<div class="fwTabs" role="tablist"><button type="button" class="fwTab" data-tab="single" role="tab">${fwIcon('btn')}<span>單發</span></button><button type="button" class="fwTab" data-tab="show" role="tab">${fwIcon('show')}<span>煙火大秀</span></button></div>`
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
    const tab = t.getAttribute('data-tab'); if (tab === 'single' || tab === 'show') { pick.tab = tab; savePick(); syncPick(); return; }
    const ty = t.getAttribute('data-t'); if (isFwType(ty)) { pick.type = ty; savePick(); syncPick(); return; }
    const co = t.getAttribute('data-c'); if (isFwColor(co)) { pick.color = co; savePick(); syncPick(); return; }
    const m = t.getAttribute('data-m'); if (isFwShowMode(m)) { pick.mode = m; savePick(); syncPick(); return; }
    const sc = Number(t.getAttribute('data-s')); if (sc > 0) { pick.sec = sc; savePick(); syncPick(); }
  });
  document.body.appendChild(el);
  return el;
}

const MODE_DESC: Record<FwShowMode, string> = {
  random: '各種樣式隨機輪流升空，偶爾左右對稱齊放，最後一波收尾。',
  choreo: '倒數開場，分段換主題與配色、左右同步齊放，越放越密，最後金冠煙火牆收尾。',
};

function syncPick() {
  const el = document.getElementById('fwPick');
  if (!el) return;
  const sel = (q: string, on: (b: HTMLElement) => boolean) => el.querySelectorAll<HTMLElement>(q).forEach(b => { const v = on(b); b.classList.toggle('sel', v); b.setAttribute('aria-pressed', String(v)); });
  if (pick.sec > showMaxSec) pick.sec = FW_SHOW_SECS.filter(x => x <= showMaxSec).pop() ?? 30;
  sel('.fwTab', b => b.dataset.tab === pick.tab);
  el.querySelectorAll<HTMLElement>('.fwTab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === pick.tab)));
  el.querySelectorAll<HTMLElement>('.fwPane').forEach(p => { p.hidden = p.dataset.pane !== pick.tab; });
  sel('.fwType', b => b.dataset.t === pick.type);
  sel('.fwCol', b => b.dataset.c === pick.color);
  sel('.fwMode', b => b.dataset.m === pick.mode);
  sel('.fwSec', b => Number(b.dataset.s) === pick.sec);
  const desc = el.querySelector('.fwDesc');
  if (desc) desc.textContent = MODE_DESC[pick.mode];
  const left = cdUntil - Date.now();
  const wait = left > 0;
  const running = bigShowOn();
  const go = el.querySelector('.fwGo') as HTMLButtonElement | null;
  if (go) {
    go.disabled = launchBusy || wait || running;
    const lbl = go.querySelector('span');
    if (lbl) lbl.textContent = launchBusy ? '施放中' : running ? '大秀進行中' : wait ? `準備中（約 ${Math.ceil(left / 1000)} 秒）` : '施放';
  }
  const sg = el.querySelector('.fwShowGo') as HTMLButtonElement | null;
  const st = el.querySelector('.fwStop') as HTMLButtonElement | null;
  if (sg) {
    sg.hidden = running;
    sg.disabled = launchBusy || wait;
    const lbl = sg.querySelector('span');
    if (lbl) lbl.textContent = launchBusy ? '準備中' : wait ? `準備中（約 ${Math.ceil(left / 1000)} 秒）` : `開始大秀（${fwSecLabel(pick.sec)}）`;
  }
  if (st) { st.hidden = !running; st.disabled = launchBusy; }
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
    });
    c.afterJoin.push(() => { if (!closed && D?.client() === c) void fetchState(); });
  }
  if (c.joined) void fetchState();
}

export function closePlazaFireworks() {
  closed = true; fetchGen++;
  allowed = false; show = null; pendingMine = false; launchBusy = false; haltSec = Infinity; showMaxSec = 300;
  if (cdTimer) { clearTimeout(cdTimer); cdTimer = null; }
  view?.dispose(); view = null;
  document.getElementById('fwBtn')?.remove();
  document.getElementById('fwPick')?.remove();
  syncShow(false);
  D = null;
}

/** 每幀：沒在放直接 return（不跑任何東西） */
export function tickPlazaFireworks(cam: THREE.Camera, viewH: number) {
  if (!view || !show || closed) { syncShow(false); return; }
  const now = nowSec();
  if (!view.tick(now, cam, viewH)) { show = null; syncShow(false); syncPick(); return; }
  const t = now - showStart - SOUND_DELAY_S;
  const bs = show.bursts;
  // 這一幀炸開的發：最多響兩聲（連發、大秀收尾同一幀可能好幾發）
  let rang = 0;
  while (soundIdx < bs.length && bs[soundIdx].t / 1000 <= t) {
    const b = bs[soundIdx++];
    if ((b.t - b.rise) / 1000 >= haltSec) continue;
    if (rang++ < 2) boom(b.kind !== FW_KIND.duo && b.kind !== FW_KIND.strobe && b.r > 20);
  }
}

export const plazaFireworksActive = () => !!view?.active();
export const plazaFireworksAllowed = () => allowed;
