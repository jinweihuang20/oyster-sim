import * as THREE from 'three';
import type { SkyDome } from '../world/sky';
import { approachVisual, defaultVisual, liveWx, weatherHudText, weatherIcon, weatherVisual, type WeatherObs, type WxVisual } from '../world/weather';
import { browserWeatherDeps, createWeatherFeed, type WeatherFeed } from '../world/weatherFeed';
import { createRainFx, type RainFx } from '../world/rainFx';
import { tideHudText } from './tideClock';

/**
 * 廣場天氣：跟嘉義東石即時天氣連動（每 5 分鐘、純客戶端）。
 * 只改既有的天空穹頂／霧色／半球光／太陽強度／海面浪高／旗子；
 * 雨是一個 draw call 的雨絲；不加即時光源、不加後製。
 */
export type PlazaWeatherDeps = {
  scene: THREE.Scene;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  sky: SkyDome;
  coarse: boolean;
  eco: () => boolean;
  night: () => number;
  waterFog: (f: THREE.Fog) => void;
  waterChop: (k: number) => void;
};

const DEF_DRIFT_X = 0.018, DEF_DRIFT_Z = 0.01;

/** 顏色往灰階靠（陰天）；不配置記憶體 */
export function greyish(c: THREE.Color, k: number) {
  if (!(k > 0)) return;
  const lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  c.r += (lum * 0.8 - c.r) * k;
  c.g += (lum * 0.83 - c.g) * k;
  c.b += (lum * 0.9 - c.b) * k;
}

/** 閃電亮度：f＝閃了幾秒，兩下（第二下較弱），0.5 秒內結束 */
export function flashEnvelope(f: number): number {
  if (f < 0 || f > 0.5) return 0;
  const a = Math.max(0, 1 - f / 0.12);
  const b = f > 0.2 ? Math.max(0, 1 - (f - 0.2) / 0.15) * 0.7 : 0;
  return Math.max(a, b);
}


/** 天氣小字掛在整個畫面右下角，避開右下角既有操作鈕。 */
export const WX_HUD_SLOT = 'corner';
export const WX_HUD_GAP = 8;
export const WX_HUD_PAD = 10;

export type WxBox = { left: number; right: number; top: number; bottom: number };

/** 量測時要避開的右下／右側元件（單一按鈕，不用整塊 #btns，以免把左右旋轉鈕算進去）。 */
export const WX_HUD_OBS_IDS = [
  'poseBtn', 'jumpBtn', 'crouchBtn', 'lieBtn', 'medBtn', 'medList',
  'throwBtn', 'umbBtn', 'stealBtn', 'puffBtn', 'giveUp', 'standBtn', 'quitBtn',
  'mgFireBtn', 'mgReloadBtn', 'flagBtn', 'flagPullBtn',
  'fishBar', 'fishMeter', 'fishPanel',
  'boatMenuBtn', 'boatQuickRow', 'boatMenu', 'boatDive', 'boatShell', 'boatAct', 'boatRackBar', 'pzTopStack', 'surgeHud', 'boatAp',
  'seatCard', 'pzChat', 'pzChatPeek', 'pzChatFab',
  'rotR', 'top',
] as const;

function overlaps(a: WxBox, b: WxBox, gap: number) {
  return a.left < b.right + gap && a.right > b.left - gap && a.top < b.bottom + gap && a.bottom > b.top - gap;
}

/**
 * 從畫面底緣往上，把右下角疊在一起的按鈕當成一疊，天氣小字放在這一疊上方。
 * 半空中的旋轉鈕、上方面板不加入這一疊；若疊上去會跟它們打架或超出畫面，就藏起來。
 */
export function weatherHudCorner(
  view: { width: number; height: number; saRight: number; saBottom: number; saTop?: number },
  obstacles: readonly WxBox[],
  hud: { width: number; height: number },
  opts?: { gap?: number; pad?: number },
): { bottom: number; right: number; hide: boolean } {
  const gap = opts?.gap ?? WX_HUD_GAP;
  const pad = opts?.pad ?? WX_HUD_PAD;
  const right = Math.max(0, view.saRight) + pad;
  const base = Math.max(0, view.saBottom) + pad;
  const hudW = Math.max(1, hud.width);
  const hudH = Math.max(1, hud.height);
  const stripL = view.width - right - hudW;
  const stripR = view.width - right;
  const inStrip = (o: WxBox) => o.right > stripL - gap && o.left < stripR + gap && o.right > o.left && o.bottom > o.top;
  const cands = obstacles.filter(inStrip);

  // 從底緣往上串：只吃「腳貼著目前這一疊」的元件，避開半空中的 #rotR
  let stackTop = view.height - base;
  let changed = true;
  const used = new Set<WxBox>();
  while (changed) {
    changed = false;
    for (const o of cands) {
      if (used.has(o)) continue;
      if (o.bottom < stackTop - 24) continue;
      used.add(o);
      if (o.top < stackTop) stackTop = o.top;
      changed = true;
    }
  }
  const bottom = used.size ? Math.max(base, view.height - stackTop + gap) : base;
  const box: WxBox = { left: stripL, right: stripR, top: view.height - bottom - hudH, bottom: view.height - bottom };
  const saTop = Math.max(0, view.saTop ?? 0);
  // 被推到狀態列附近就藏，避免跟 #top 重疊
  if (box.top < saTop + 48) return { bottom: Math.round(bottom), right: Math.round(right), hide: true };
  for (const o of cands) {
    if (used.has(o)) continue;
    if (overlaps(box, o, gap)) return { bottom: Math.round(bottom), right: Math.round(right), hide: true };
  }
  return { bottom: Math.round(bottom), right: Math.round(right), hide: false };
}


export type WxHudPos = { bottom: number; right: number; hide: boolean };

/**
 * 天氣小字定位：差不到 2 px 就沿用上次，避免量測抖動每幀改 style。
 * 顯示／隱藏要連續同意幾次才換，避免跟右下鈕搶位置時一閃一閃。
 */
export function settleWxHudPos(
  prev: WxHudPos | null,
  next: WxHudPos,
  hideVotes: number,
  slop = 2,
  hideNeed = 3,
): { pos: WxHudPos; votes: number; write: boolean } {
  const curHide = prev?.hide ?? false;
  let hide = next.hide;
  let votes = hideVotes;
  if (hide !== curHide) {
    votes++;
    if (votes < hideNeed) hide = curHide;
    else votes = 0;
  } else votes = 0;
  if (prev && prev.hide === hide && Math.abs(prev.right - next.right) < slop && Math.abs(prev.bottom - next.bottom) < slop) {
    return { pos: prev, votes, write: false };
  }
  return { pos: { right: next.right, bottom: next.bottom, hide }, votes, write: true };
}


function writeWxPos(el: HTMLElement, pos: WxHudPos) {
  const r = `${pos.right}px`, b = `${pos.bottom}px`;
  // 同時寫 CSS 變數：就算 inline 被清掉，也不會跳回右下角落的預設位置
  const root = document.documentElement.style;
  if (root.getPropertyValue('--pz-wx-right') !== r) root.setProperty('--pz-wx-right', r);
  if (root.getPropertyValue('--pz-wx-bottom') !== b) root.setProperty('--pz-wx-bottom', b);
  if (el.style.right !== r) el.style.right = r;
  if (el.style.bottom !== b) el.style.bottom = b;
  if ((el.dataset.hide ?? '') !== (pos.hide ? '1' : '')) el.dataset.hide = pos.hide ? '1' : '';
  if (el.dataset.pos !== '1') el.dataset.pos = '1';
}

function clearWxPos(el: HTMLElement) {
  el.style.removeProperty('right');
  el.style.removeProperty('bottom');
  delete el.dataset.hide;
  delete el.dataset.pos;
  const root = document.documentElement.style;
  root.removeProperty('--pz-wx-right');
  root.removeProperty('--pz-wx-bottom');
}

/** 把天氣小字放進 #plazaRoot，不掛在 #top，以免把狀態列擠成兩行。 */
export function placeWeatherHud(el: HTMLElement | null, root: HTMLElement | null): HTMLElement | null {
  const host = root ?? (typeof document !== 'undefined' ? document.getElementById('plazaRoot') : null);
  const existing = (el && el.id === 'pzWx' ? el : null)
    ?? host?.querySelector('#pzWx') as HTMLElement | null
    ?? (typeof document !== 'undefined' ? document.getElementById('pzWx') : null);
  const node = existing ?? (typeof document !== 'undefined' ? document.createElement('div') : null);
  if (!node) return null;
  if (node.id !== 'pzWx') {
    node.id = 'pzWx';
    node.setAttribute('role', 'status');
    node.setAttribute('aria-label', '東石即時天氣');
  }
  if (host && node.parentElement !== host) host.appendChild(node);
  return node;
}

function readSafeArea() {
  if (typeof document === 'undefined') return { top: 0, right: 0, bottom: 0, left: 0 };
  const cs = getComputedStyle(document.documentElement);
  const n = (name: string) => {
    const v = parseFloat(cs.getPropertyValue(name));
    return Number.isFinite(v) ? v : 0;
  };
  return { top: n('--sa-top'), right: n('--sa-right'), bottom: n('--sa-bottom'), left: n('--sa-left') };
}

function visBox(el: HTMLElement | null): WxBox | null {
  if (!el) return null;
  const st = getComputedStyle(el);
  if (st.display === 'none' || st.visibility === 'hidden') return null;
  const r = el.getBoundingClientRect();
  return r.width >= 1 && r.height >= 1 ? {
    left: Math.round(r.left), right: Math.round(r.right),
    top: Math.round(r.top), bottom: Math.round(r.bottom),
  } : null;
}

export function createPlazaWeather(d: PlazaWeatherDeps) {
  const base = { bg: new THREE.Color(), fog: new THREE.Color(), hemiI: 1, sunI: 1, clouds: 0.56, ok: false };
  const target: WxVisual = defaultVisual();
  const cur = liveWx;
  let feed: WeatherFeed | null = null;
  let obs: WeatherObs | null = null;
  let on = false;
  let rain: RainFx | null = null;
  let applyAcc = 1;
  let dirty = true;
  let flashT = -1;
  let nextFlash = 8;
  let hudText = '';
  let hudEl: HTMLElement | null = null;
  /** 釣魚中：天氣小字多一行漂流潮（null＝不顯示）；每秒最多重算一次 */
  let tide: { txt: string; on: boolean } | null = null;
  let tideAcc = 1;
  let tideWant = false;
  let hudPos: WxHudPos | null = null;
  let hideVotes = 0;
  let layoutAcc = 0;

  function onObs(o: WeatherObs | null) {
    obs = o;
    weatherVisual(o, target);
    dirty = true;
    syncHud();
  }

  let hudW = 220, hudH = 24;

  function syncHud() {
    hudEl = placeWeatherHud(hudEl, document.getElementById('plazaRoot'));
    if (!hudEl) return;
    const wx = on && obs ? weatherHudText(obs) : '';
    const td = on && tide ? tide : null;
    const txt = wx || td ? `${wx}|${td?.txt ?? ''}|${td?.on ? 1 : 0}` : '';
    if (txt === hudText && hudEl.dataset.on === (txt ? '1' : '')) { layoutHud(); return; }
    hudText = txt;
    hudEl.dataset.on = txt ? '1' : '';
    if (!txt) {
      hudEl.textContent = '';
      hudEl.removeAttribute('title');
      clearWxPos(hudEl);
      hudPos = null;
      hideVotes = 0;
      return;
    }
    // 天氣一行＋（釣魚中）漂流潮一行；兩行時直排，寬度不變、不會往左擠到操作鈕
    hudEl.innerHTML = (wx ? `<span class="wxRow"><i class="ic ic-wx-${weatherIcon(obs!)}" aria-hidden="true"></i><span></span></span>` : '')
      + (td ? `<span class="wxTide"${td.on ? ' data-tide="1"' : ''}><i class="ic ic-tide" aria-hidden="true"></i><span></span></span>` : '');
    const rows = hudEl.querySelectorAll<HTMLElement>(':scope > span > span');
    if (wx) rows[0].textContent = wx;
    if (td) rows[wx ? 1 : 0].textContent = td.txt;
    hudEl.dataset.rows = wx && td ? '2' : '1';
    hudEl.title = td ? '嘉義東石即時天氣（每 5 分鐘更新）；漂流潮＝每小時整點後 20 分鐘，海上有漂流箱、有些魚只在這時候出現' : '嘉義東石即時天氣（每 5 分鐘更新）';
    layoutHud();
  }

  function layoutHud() {
    if (!hudEl || !on || (!obs && !tide)) return;
    const sa = readSafeArea();
    const w = innerWidth, h = innerHeight;
    const size = hudEl.getBoundingClientRect();
    if (size.width >= 1) hudW = size.width;
    if (size.height >= 1) hudH = size.height;
    const obstacles: WxBox[] = [];
    for (const id of WX_HUD_OBS_IDS) {
      const b = visBox(document.getElementById(id));
      if (b) obstacles.push(b);
    }
    const pos = weatherHudCorner(
      { width: w, height: h, saRight: sa.right, saBottom: sa.bottom, saTop: sa.top },
      obstacles,
      { width: hudW, height: hudH },
    );
    const settled = settleWxHudPos(hudPos, pos, hideVotes);
    hideVotes = settled.votes;
    if (!settled.write) return;
    hudPos = settled.pos;
    writeWxPos(hudEl, settled.pos);
  }

  function ensureRain(): RainFx {
    if (!rain) {
      const max = d.coarse ? 360 : 900;
      rain = createRainFx(max);
      d.scene.add(rain.obj);
    }
    return rain;
  }

  /** updSky 套完時段天色後呼叫：記下「沒天氣時」的樣子 */
  function captureBase(clouds: number) {
    const fog = d.scene.fog as THREE.Fog | null;
    const bg = d.scene.background as THREE.Color | null;
    if (bg && (bg as THREE.Color).isColor) base.bg.copy(bg);
    if (fog) base.fog.copy(fog.color);
    base.hemiI = d.hemi.intensity;
    base.sunI = d.sun.intensity;
    base.clouds = clouds;
    base.ok = true;
    if (on) apply(0);
  }

  function apply(flash: number) {
    if (!base.ok) return;
    const fog = d.scene.fog as THREE.Fog | null;
    const bg = d.scene.background as THREE.Color | null;
    const L = on ? cur.live : 0;
    const ov = cur.over * L, rn = cur.rain * L;
    const eco = d.eco();
    if (bg && bg.isColor) { bg.copy(base.bg); greyish(bg, ov * 0.6 + rn * 0.1); if (flash > 0) bg.lerp(_white, flash * 0.35); }
    if (fog) { fog.color.copy(base.fog); greyish(fog.color, ov * 0.55); if (flash > 0) fog.color.lerp(_white, flash * 0.2); }
    d.sun.intensity = base.sunI * (1 - 0.55 * ov - 0.15 * rn);
    d.hemi.intensity = base.hemiI * (1 - 0.1 * ov) + flash * (eco ? 0.4 : 0.8);
    d.sky.setOvercast(ov * (1 - flash * 0.5));
    d.sky.setClouds(eco ? 0 : base.clouds + (cur.cloud - base.clouds) * L);
    const sp = 0.006 + 0.05 * cur.wind;
    d.sky.setDrift(DEF_DRIFT_X + (cur.windX * sp - DEF_DRIFT_X) * L, DEF_DRIFT_Z + (cur.windZ * sp - DEF_DRIFT_Z) * L);
    if (fog) d.waterFog(fog);
    d.waterChop(1 + (cur.chop - 1) * L);
    if (rn > 0.01 || rain?.obj.visible) {
      const r = ensureRain();
      // 省電：雨絲再砍到三分之一
      r.set(eco ? rn * 0.35 : rn, cur.windX, cur.windZ, cur.wind * L, d.night());
    }
  }

  function setActive(v: boolean) {
    if (v === on) return;
    on = v;
    if (v) {
      feed ??= createWeatherFeed(browserWeatherDeps(), onObs);
      feed.start();
      if (feed.current() !== obs) onObs(feed.current());
    } else {
      feed?.stop();
      flashT = -1;
      if (rain) rain.obj.visible = false;
      if (hudEl) {
        clearWxPos(hudEl);
        hudPos = null;
        hideVotes = 0;
      }
      // 離開廣場：天空、光、海面回原樣
      apply(0);
      d.sky.setOvercast(0);
      d.sky.setDrift(DEF_DRIFT_X, DEF_DRIFT_Z);
    }
    syncHud();
    dirty = true;
  }

  /** 每幀（廣場中） */
  function tick(dt: number, cam: THREE.Camera, active: boolean, fishing = false, now = Date.now()) {
    setActive(active);
    if (!on) return;
    // 漂流潮小字：開始／結束釣魚馬上換，其餘每秒最多算一次（文字一分鐘才變一次）
    tideAcc += dt;
    if (fishing !== tideWant || (fishing && tideAcc >= 1)) {
      tideWant = fishing; tideAcc = 0;
      const nt = fishing ? tideHudText(now) : null;
      if (nt?.txt !== tide?.txt || nt?.on !== tide?.on) { tide = nt; syncHud(); }
    }
    const moving = approachVisual(cur, target, dt, 12);
    // 雷雨：偶爾閃一下（只是調亮既有的光和天色，不加光源）
    let flash = 0;
    if (cur.storm * cur.live > 0.5) {
      if (flashT >= 0) {
        flashT += dt;
        flash = flashEnvelope(flashT);
        if (flashT > 0.5) { flashT = -1; nextFlash = 7 + Math.random() * 13; }
      } else if ((nextFlash -= dt) <= 0) flashT = 0;
    } else flashT = -1;
    applyAcc += dt;
    if (flash > 0 || flashT >= 0 || dirty || (moving && applyAcc >= 0.1)) {
      applyAcc = 0;
      dirty = false;
      apply(flash);
    }
    rain?.tick(cam, dt);
    // 定位跟右下鈕同一節奏（0.12 秒），內容變時 syncHud 會立刻排一次
    if (!hudEl?.isConnected && (obs || tide)) syncHud();
    else {
      layoutAcc += dt;
      if (layoutAcc >= 0.12) { layoutAcc = 0; layoutHud(); }
    }
  }

  return {
    captureBase,
    tick,
    /** 除錯：塞一筆假天氣看效果，null＝回到即時 */
    debug(o: WeatherObs | null | undefined) {
      if (o === undefined) return { obs, cur: { ...cur }, target: { ...target }, lastOk: feed?.lastOk() ?? 0 };
      onObs(o ?? feed?.current() ?? null);
      return 'ok';
    },
    refresh: () => feed?.fetchNow(),
    /** 測試：目前漂流潮那一行 */
    tide: () => tide,
  };
}

const _white = new THREE.Color(0xffffff);
