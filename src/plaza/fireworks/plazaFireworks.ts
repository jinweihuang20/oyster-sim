/**
 * 廣場外海高空煙火：連線（狀態／施放／廣播）、施放鈕與選單、每幀推進。
 * 能不能放由伺服器決定（Plaza:FireworksTags 白名單）：FireworksState 回 allowed 才顯示按鈕；
 * 施放時伺服器再驗一次號碼、種類、顏色。廣播 Fireworks 給整個廣場，每個人看同一場。
 */
import * as signalR from '@microsoft/signalr';
import type * as THREE from 'three';
import type { PlazaClient } from '../hubClient';
import { toast } from '../../ui/dom';
import { noise, tone } from '../../audio';
import { makeFwView, type FwView } from './fwView';
import {
  normFwShow, fwLocalStart, fwBurstsBetween, fwErrText, isFwType, isFwColor,
  FW_TYPES, FW_TYPE_LABEL, FW_COLORS, FW_COLOR_LABEL, FW_COLOR_HUE, hsl,
  type FwShow, type FwType, type FwColor,
} from './fwShow';

export type PlazaFireworksDeps = {
  scene: THREE.Scene;
  client: () => PlazaClient | null;
  /** 手機／省電：火花少一點 */
  low: () => boolean;
};

const CALL_TIMEOUT_MS = 10_000;
/** 煙火離岸約 150 m：聲音晚一點到 */
const SOUND_DELAY_S = 0.45;
const PICK_KEY = 'oyFwPick';

const SVG = (body: string, size = 20) => `<svg class="ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const FW_ICON = {
  btn: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>',
  peony: '<circle cx="12" cy="12" r="2.2"/><path d="M12 3v3.5M12 17.5V21M3 12h3.5M17.5 12H21M5.6 5.6l2.4 2.4M16 16l2.4 2.4M5.6 18.4 8 16M16 8l2.4-2.4"/>',
  willow: '<path d="M12 4c-4 2-6 6-6 13M12 4c4 2 6 6 6 13M12 4c-1.6 3-2.2 7-2.2 14M12 4c1.6 3 2.2 7 2.2 14"/>',
  ring: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="1.4"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4 4 0 0 1 12 7.6 4 4 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
  salvo: '<path d="M6 20V10M12 20V5M18 20v-8"/><path d="M4.4 11.6 6 10l1.6 1.6M10.4 6.6 12 5l1.6 1.6M16.4 13.6 18 12l1.6 1.6"/>',
  random: '<path d="M4 7h3.5l9 10H20M4 17h3.5l9-10H20"/><path d="M18 5l2 2-2 2M18 15l2 2-2 2"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
} as const;

let D: PlazaFireworksDeps | null = null;
let view: FwView | null = null;
let show: FwShow | null = null;
let showStart = 0;
let lastT = -1;
let allowed = false;
let closed = true;
let launchBusy = false;
let pendingMine = false;
let cdUntil = 0;
let cdTimer: ReturnType<typeof setTimeout> | null = null;
let fetchGen = 0;
const bound = new WeakSet<PlazaClient>();
let pick: { type: FwType; color: FwColor } = loadPick();

function loadPick(): { type: FwType; color: FwColor } {
  try {
    const o = JSON.parse(localStorage.getItem(PICK_KEY) || '{}');
    return { type: isFwType(o?.type) ? o.type : 'peony', color: isFwColor(o?.color) ? o.color : 'random' };
  } catch { return { type: 'peony', color: 'random' }; }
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
  show = s; showStart = t0; lastT = nowSec() - t0 - SOUND_DELAY_S;
  view.play(s, t0);
  if (pendingMine) { pendingMine = false; toast(`${FW_TYPE_LABEL[s.type]}煙火升空了`, '#ffd27a', 2.2, 'top'); }
  else if (!fromState) toast(`${s.by || '有人'} 在外海放${FW_TYPE_LABEL[s.type]}煙火，往碼頭外的西邊海上看`, '#ffd27a', 3.2, 'top');
}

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
  b.innerHTML = `${SVG(FW_ICON.btn, 16)}<span>煙火</span>`;
  b.addEventListener('click', e => { e.stopPropagation(); togglePick(); });
  (document.getElementById('btns') || document.body).appendChild(b);
}

function ensurePick(): HTMLElement {
  let el = document.getElementById('fwPick');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'fwPick';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', '外海煙火');
  const types = FW_TYPES.map(t => `<button type="button" class="fwType" data-t="${t}" aria-pressed="false">${SVG(FW_ICON[t], 22)}<span>${FW_TYPE_LABEL[t]}</span></button>`).join('');
  const colors = FW_COLORS.map(c => {
    const inner = c === 'random'
      ? SVG(FW_ICON.random, 16)
      : (() => { const [r, g, b] = hsl(FW_COLOR_HUE[c], 0.85, 0.58); return `<i class="fwSw" style="background:rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})"></i>`; })();
    return `<button type="button" class="fwCol" data-c="${c}" aria-pressed="false" title="${FW_COLOR_LABEL[c]}">${inner}<span>${FW_COLOR_LABEL[c]}</span></button>`;
  }).join('');
  el.innerHTML = `<div class="fwHd"><b>外海煙火</b><button type="button" class="fwX" aria-label="關閉">${SVG(FW_ICON.close, 18)}</button></div>`
    + `<div class="fwLbl">種類</div><div class="fwTypes">${types}</div>`
    + `<div class="fwLbl">顏色</div><div class="fwCols">${colors}</div>`
    + `<button type="button" class="fwGo">${SVG(FW_ICON.btn, 18)}<span>施放</span></button>`
    + `<div class="fwNote">全廣場的人都看得到</div>`;
  el.addEventListener('pointerdown', e => e.stopPropagation());
  el.addEventListener('click', e => {
    e.stopPropagation();
    const t = (e.target as HTMLElement).closest('button');
    if (!t) return;
    if (t.classList.contains('fwX')) { closePick(); return; }
    if (t.classList.contains('fwGo')) { void launch(); return; }
    const ty = t.getAttribute('data-t'); if (isFwType(ty)) { pick.type = ty; savePick(); syncPick(); return; }
    const co = t.getAttribute('data-c'); if (isFwColor(co)) { pick.color = co; savePick(); syncPick(); }
  });
  document.body.appendChild(el);
  return el;
}

function syncPick() {
  const el = document.getElementById('fwPick');
  if (!el) return;
  el.querySelectorAll<HTMLElement>('.fwType').forEach(b => { const on = b.dataset.t === pick.type; b.classList.toggle('sel', on); b.setAttribute('aria-pressed', String(on)); });
  el.querySelectorAll<HTMLElement>('.fwCol').forEach(b => { const on = b.dataset.c === pick.color; b.classList.toggle('sel', on); b.setAttribute('aria-pressed', String(on)); });
  const go = el.querySelector('.fwGo') as HTMLButtonElement | null;
  if (go) {
    const left = cdUntil - Date.now();
    const wait = left > 0;
    go.disabled = launchBusy || wait;
    const lbl = go.querySelector('span');
    if (lbl) lbl.textContent = launchBusy ? '施放中' : wait ? `準備中（約 ${Math.ceil(left / 1000)} 秒）` : '施放';
  }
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
    });
    c.afterJoin.push(() => { if (!closed && D?.client() === c) void fetchState(); });
  }
  if (c.joined) void fetchState();
}

export function closePlazaFireworks() {
  closed = true; fetchGen++;
  allowed = false; show = null; pendingMine = false; launchBusy = false;
  if (cdTimer) { clearTimeout(cdTimer); cdTimer = null; }
  view?.dispose(); view = null;
  document.getElementById('fwBtn')?.remove();
  document.getElementById('fwPick')?.remove();
  D = null;
}

/** 每幀：沒在放直接 return（不跑任何東西） */
export function tickPlazaFireworks(cam: THREE.Camera, viewH: number) {
  if (!view || !show || closed) return;
  const now = nowSec();
  if (!view.tick(now, cam, viewH)) { show = null; return; }
  const t = now - showStart - SOUND_DELAY_S;
  if (t > lastT) {
    const hit = fwBurstsBetween(show, lastT, t);
    // 連發同一幀可能好幾發：最多響兩聲
    for (const b of hit.slice(0, 2)) boom(b.kind !== 3 && show.type !== 'salvo');
    lastT = t;
  }
}

export const plazaFireworksActive = () => !!view?.active();
export const plazaFireworksAllowed = () => allowed;
