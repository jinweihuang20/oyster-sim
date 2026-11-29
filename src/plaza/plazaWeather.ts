import * as THREE from 'three';
import type { SkyDome } from '../world/sky';
import { approachVisual, defaultVisual, liveWx, weatherHudText, weatherIcon, weatherVisual, type WeatherObs, type WxVisual } from '../world/weather';
import { browserWeatherDeps, createWeatherFeed, type WeatherFeed } from '../world/weatherFeed';
import { createRainFx, type RainFx } from '../world/rainFx';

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


/** 天氣小字掛在廣場頂部狀態列 #top，不要絕對定位在離開／地圖鈕下方。 */
export const WX_HUD_PARENT_ID = 'top';

/** 在 #top 裡插在右側按鈕群前面：玩家鈕簇優先，否則選單鈕；都沒有就放最後。 */
export function weatherHudBeforeId(childIds: readonly string[]): string | null {
  if (childIds.includes('pzCamCluster')) return 'pzCamCluster';
  if (childIds.includes('hudMenuBtn')) return 'hudMenuBtn';
  return null;
}

/**
 * 把天氣小字放進 #top，插在右側按鈕群（玩家／視角／選單）前面。
 * 這樣會跟著狀態列的安全區和換行走，釣魚狀態列、船用雷達、聊天窗都不會被擋住。
 */
export function placeWeatherHud(el: HTMLElement | null, topBar: HTMLElement | null): HTMLElement | null {
  if (!topBar) return el && el.isConnected ? el : null;
  const existing = (el && el.id === 'pzWx' ? el : null) ?? topBar.querySelector('#pzWx') as HTMLElement | null;
  const node = existing ?? (typeof document !== 'undefined' ? document.createElement('span') : null);
  if (!node) return null;
  if (node.id !== 'pzWx') {
    node.id = 'pzWx';
    node.setAttribute('role', 'status');
    node.setAttribute('aria-label', '東石即時天氣');
  }
  if (node.parentElement !== topBar) {
    const ids = Array.from(topBar.children).map((c) => (c as HTMLElement).id || '');
    const bid = weatherHudBeforeId(ids);
    topBar.insertBefore(node, bid ? topBar.querySelector('#' + bid) : null);
  }
  return node;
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

  function onObs(o: WeatherObs | null) {
    obs = o;
    weatherVisual(o, target);
    dirty = true;
    syncHud();
  }

  function syncHud() {
    hudEl = placeWeatherHud(hudEl, document.getElementById('top'));
    if (!hudEl) return;
    const txt = on && obs ? weatherHudText(obs) : '';
    if (txt === hudText && hudEl.dataset.on === (txt ? '1' : '')) return;
    hudText = txt;
    hudEl.dataset.on = txt ? '1' : '';
    if (!txt) { hudEl.textContent = ''; hudEl.removeAttribute('title'); return; }
    const ic = weatherIcon(obs!);
    hudEl.innerHTML = `<i class="ic ic-wx-${ic}" aria-hidden="true"></i><span></span>`;
    (hudEl.lastElementChild as HTMLElement).textContent = txt;
    hudEl.title = '嘉義東石即時天氣（每 5 分鐘更新）';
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
      // 離開廣場：天空、光、海面回原樣
      apply(0);
      d.sky.setOvercast(0);
      d.sky.setDrift(DEF_DRIFT_X, DEF_DRIFT_Z);
    }
    syncHud();
    dirty = true;
  }

  /** 每幀（廣場中） */
  function tick(dt: number, cam: THREE.Camera, active: boolean) {
    setActive(active);
    if (!on) return;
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
    if (!hudEl?.isConnected && obs) syncHud();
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
  };
}

const _white = new THREE.Color(0xffffff);
