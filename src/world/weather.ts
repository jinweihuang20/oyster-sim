/**
 * 廣場天氣（東石即時天氣 → 場景參數）。純函式＋一份共用的「目前畫面天氣」。
 * 資料來源：Open-Meteo（免金鑰），每個玩家抓同一個座標，所以大家看到同一種天氣。
 */

export const WX_PLACE = '東石';
export const WX_LAT = 23.459;
export const WX_LON = 120.154;
export const WX_URL =
  `https://api.open-meteo.com/v1/forecast?latitude=${WX_LAT}&longitude=${WX_LON}`
  + '&current=temperature_2m,is_day,precipitation,rain,showers,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m'
  + '&timezone=Asia%2FTaipei&wind_speed_unit=ms';

/** 一筆觀測（已整理、夾過範圍） */
export type WeatherObs = {
  /** 雲量 0～100 */
  cloud: number;
  /** 雨量 mm/h */
  rainMmH: number;
  /** WMO weather code */
  code: number;
  /** 風速 m/s（10 m） */
  wind: number;
  /** 風向（從哪裡吹來）0＝北、90＝東 */
  windDir: number;
  /** 陣風 m/s */
  gust: number;
  /** 氣溫 °C */
  temp: number;
  day: boolean;
  /** 觀測時間（台北） */
  time: string;
};

/** 套到場景上的視覺參數（全部是數字，方便平滑過渡） */
export type WxVisual = {
  /** 0＝照原本時段天色；1＝完全用即時天氣 */
  live: number;
  /** 陰沉度 0～1：天空變灰、日光變弱 */
  over: number;
  /** 雲量（穹頂雲的濃度）0～1 */
  cloud: number;
  /** 雨勢 0～1 */
  rain: number;
  /** 雷雨 0～1 */
  storm: number;
  /** 風力 0～1（約 0～14 m/s） */
  wind: number;
  /** 風往哪吹（世界座標，+x＝東、-z＝北），單位向量 */
  windX: number;
  windZ: number;
  /** 海面浪高倍率 */
  chop: number;
};

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const num = (v: unknown, def = NaN) => (typeof v === 'number' && Number.isFinite(v) ? v : def);

/** 解析 Open-Meteo 回應；格式不對回 null */
export function parseOpenMeteo(j: unknown): WeatherObs | null {
  const c = (j as { current?: Record<string, unknown> } | null)?.current;
  if (!c || typeof c !== 'object') return null;
  const cloud = num(c.cloud_cover), wind = num(c.wind_speed_10m), code = num(c.weather_code);
  if (!Number.isFinite(cloud) || !Number.isFinite(wind) || !Number.isFinite(code)) return null;
  let interval = num(c.interval, 3600);
  if (!(interval > 0)) interval = 3600;
  const amt = Math.max(num(c.precipitation, 0), num(c.rain, 0) + num(c.showers, 0));
  const w = clamp(wind, 0, 80);
  return {
    cloud: clamp(cloud, 0, 100),
    rainMmH: clamp(amt * 3600 / interval, 0, 200),
    code: Math.round(code),
    wind: w,
    windDir: ((num(c.wind_direction_10m, 0) % 360) + 360) % 360,
    gust: clamp(num(c.wind_gusts_10m, w), 0, 100),
    temp: num(c.temperature_2m, 25),
    day: num(c.is_day, 1) >= 0.5,
    time: typeof c.time === 'string' ? c.time : '',
  };
}

/** 依天氣代碼推的最低雨量（資料區間雨量是 0 但代碼說在下雨時用） */
function codeRain(code: number): number {
  switch (code) {
    case 51: return 0.2; case 53: return 0.4; case 55: return 0.8;
    case 56: return 0.3; case 57: return 0.8;
    case 61: return 1; case 63: return 3; case 65: return 8;
    case 66: return 1; case 67: return 6;
    case 80: return 1.2; case 81: return 4; case 82: return 10;
    case 95: return 4; case 96: return 6; case 99: return 10;
    default: return 0;
  }
}

/** mm/h → 雨勢 0～1（0.2 ≈ 0.11、1 ≈ 0.36、4 ≈ 0.72、10 以上＝1） */
export function rainLevel(mmH: number): number {
  if (!(mmH > 0.02)) return 0;
  return clamp(Math.log10(1 + mmH * 2) / Math.log10(21), 0, 1);
}

/** 預設（沒有即時天氣）：維持原本時段天色、微風 */
export function defaultVisual(): WxVisual {
  return { live: 0, over: 0, cloud: 0.56, rain: 0, storm: 0, wind: 0.22, windX: 1, windZ: 0, chop: 1 };
}

/** 觀測 → 目標視覺參數；null＝預設天氣 */
export function weatherVisual(o: WeatherObs | null, out: WxVisual = defaultVisual()): WxVisual {
  if (!o) { Object.assign(out, defaultVisual()); return out; }
  const cover = clamp(o.cloud / 100, 0, 1);
  const mm = Math.max(o.rainMmH, codeRain(o.code) * 0.5);
  const rain = rainLevel(mm);
  const storm = o.code >= 95 ? 1 : 0;
  const foggy = o.code === 45 || o.code === 48;
  let over = cover * cover * 0.55 + cover * 0.35;
  if (rain > 0) over = Math.max(over, 0.7 + 0.3 * rain);
  if (foggy) over = Math.max(over, 0.6);
  if (storm) over = 1;
  const eff = o.wind + 0.3 * Math.max(0, o.gust - o.wind);
  const wind = clamp(eff / 14, 0, 1);
  const rad = (o.windDir * Math.PI) / 180;
  // 風從 windDir 吹來 → 往反方向吹；北＝-z、東＝+x
  out.live = 1;
  out.over = clamp(over, 0, 1);
  out.cloud = clamp(0.1 + 0.9 * cover, 0, 1);
  out.rain = rain;
  out.storm = storm;
  out.wind = wind;
  out.windX = -Math.sin(rad);
  out.windZ = Math.cos(rad);
  out.chop = clamp(0.75 + 0.95 * wind + 0.15 * storm, 0.6, 1.8);
  return out;
}

/**
 * 平滑靠近目標（指數趨近，tau 秒；約 3×tau 到位）。直接改 cur，不配置記憶體。
 * 回傳是否還在變。
 */
export function approachVisual(cur: WxVisual, tgt: WxVisual, dt: number, tau = 12): boolean {
  if (!(dt > 0)) return false;
  const k = 1 - Math.exp(-Math.min(dt, 1) / tau);
  let moving = false;
  const step = (a: number, b: number) => {
    const d = b - a;
    if (Math.abs(d) < 1e-4) return b;
    moving = true;
    return a + d * k;
  };
  cur.live = step(cur.live, tgt.live);
  cur.over = step(cur.over, tgt.over);
  cur.cloud = step(cur.cloud, tgt.cloud);
  cur.rain = step(cur.rain, tgt.rain);
  cur.storm = step(cur.storm, tgt.storm);
  cur.wind = step(cur.wind, tgt.wind);
  cur.chop = step(cur.chop, tgt.chop);
  const wx = step(cur.windX, tgt.windX), wz = step(cur.windZ, tgt.windZ);
  const len = Math.hypot(wx, wz);
  if (len > 1e-3) { cur.windX = wx / len; cur.windZ = wz / len; }
  else { cur.windX = tgt.windX; cur.windZ = tgt.windZ; }
  return moving;
}

/** m/s → 蒲福風級 */
export function beaufort(ms: number): number {
  const T = [0.3, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];
  let b = 0;
  while (b < T.length && ms >= T[b]) b++;
  return b;
}

/** 風向（來向）→「東北風」 */
export function windDirName(deg: number): string {
  const N = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
  const i = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return N[i] + '風';
}

/** 天氣代碼 → 中文 */
export function weatherName(o: Pick<WeatherObs, 'code' | 'cloud' | 'rainMmH'>): string {
  const c = o.code;
  if (c >= 95) return '雷雨';
  if (c >= 85) return '陣雪';
  if (c === 82) return '大陣雨';
  if (c === 81) return '陣雨';
  if (c === 80) return '短暫陣雨';
  if (c >= 71 && c <= 77) return '下雪';
  if (c === 66 || c === 67 || c === 56 || c === 57) return '凍雨';
  if (c === 65) return '大雨';
  if (c === 63) return '中雨';
  if (c === 61) return '小雨';
  if (c >= 51 && c <= 55) return '毛毛雨';
  if (c === 45 || c === 48) return '有霧';
  if (o.rainMmH >= 0.1) return o.rainMmH >= 4 ? '中雨' : '小雨';
  if (c === 3 || o.cloud >= 85) return '陰';
  if (c === 2 || o.cloud >= 45) return '多雲';
  if (c === 1 || o.cloud >= 20) return '晴時多雲';
  return '晴';
}

/** HUD 一行：「東石 陰 26°C 東北風 4 級」 */
export function weatherHudText(o: WeatherObs): string {
  const b = beaufort(o.wind);
  const wind = b === 0 ? '無風' : `${windDirName(o.windDir)} ${b} 級`;
  return `${WX_PLACE} ${weatherName(o)} ${Math.round(o.temp)}°C ${wind}`;
}

/** 用哪一個線條圖示 */
export function weatherIcon(o: WeatherObs): 'sun' | 'cloud' | 'rain' | 'storm' {
  if (o.code >= 95) return 'storm';
  if (rainLevel(Math.max(o.rainMmH, codeRain(o.code) * 0.5)) > 0) return 'rain';
  if (o.cloud >= 45 || o.code === 2 || o.code === 3 || o.code === 45 || o.code === 48) return 'cloud';
  return 'sun';
}

/** 全場共用：目前畫面上的天氣（旗子、海面等直接讀，免得互相 import） */
export const liveWx: WxVisual = defaultVisual();
