import { describe, it, expect } from 'vitest';
import {
  parseOpenMeteo, weatherVisual, approachVisual, defaultVisual, rainLevel, beaufort, windDirName,
  weatherName, weatherHudText, weatherIcon, WX_URL, type WeatherObs,
} from './weather';
import { rainDrops } from './rainFx';
import { flashEnvelope, greyish } from '../plaza/plazaWeather';
import * as THREE from 'three';

const SAMPLE = {
  current: {
    time: '2026-11-29T09:15', interval: 900, temperature_2m: 22.6, is_day: 1, precipitation: 0, rain: 0, showers: 0,
    weather_code: 3, cloud_cover: 96, wind_speed_10m: 2.86, wind_direction_10m: 44, wind_gusts_10m: 7.1,
  },
};
const obs = (o: Partial<WeatherObs> = {}): WeatherObs => ({
  cloud: 0, rainMmH: 0, code: 0, wind: 2, windDir: 0, gust: 2, temp: 25, day: true, time: '', ...o,
});

describe('東石天氣：解析', () => {
  it('讀 Open-Meteo current 欄位', () => {
    const o = parseOpenMeteo(SAMPLE)!;
    expect(o).toMatchObject({ cloud: 96, code: 3, wind: 2.86, windDir: 44, gust: 7.1, temp: 22.6, day: true, rainMmH: 0 });
  });
  it('15 分鐘區間雨量換算成每小時', () => {
    const o = parseOpenMeteo({ current: { ...SAMPLE.current, precipitation: 0.5 } })!;
    expect(o.rainMmH).toBeCloseTo(2);
  });
  it('壞資料回 null', () => {
    expect(parseOpenMeteo(null)).toBeNull();
    expect(parseOpenMeteo({})).toBeNull();
    expect(parseOpenMeteo({ current: { cloud_cover: 10 } })).toBeNull();
    expect(parseOpenMeteo({ error: true })).toBeNull();
  });
  it('網址是東石座標、台北時區、免金鑰', () => {
    expect(WX_URL).toContain('latitude=23.459');
    expect(WX_URL).toContain('longitude=120.154');
    expect(WX_URL).toContain('timezone=Asia%2FTaipei');
    for (const f of ['cloud_cover', 'precipitation', 'rain', 'weather_code', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'temperature_2m', 'is_day']) expect(WX_URL).toContain(f);
  });
});

describe('東石天氣：對應到畫面', () => {
  it('沒資料＝預設天氣（live 0）', () => {
    const v = weatherVisual(null);
    expect(v).toEqual(defaultVisual());
    expect(v.live).toBe(0);
  });
  it('晴天：不陰、不下雨、雲少', () => {
    const v = weatherVisual(obs({ cloud: 5 }));
    expect(v.live).toBe(1);
    expect(v.over).toBeLessThan(0.1);
    expect(v.rain).toBe(0);
    expect(v.cloud).toBeLessThan(0.2);
  });
  it('陰天：雲多、天空偏灰', () => {
    const v = weatherVisual(obs({ cloud: 100, code: 3 }));
    expect(v.over).toBeGreaterThan(0.85);
    expect(v.cloud).toBeCloseTo(1);
    expect(v.rain).toBe(0);
  });
  it('雨量越大雨勢越大，下雨一定很陰', () => {
    const light = weatherVisual(obs({ cloud: 60, rainMmH: 0.3 }));
    const heavy = weatherVisual(obs({ cloud: 60, rainMmH: 12 }));
    expect(light.rain).toBeGreaterThan(0);
    expect(heavy.rain).toBe(1);
    expect(heavy.rain).toBeGreaterThan(light.rain);
    expect(light.over).toBeGreaterThanOrEqual(0.7);
  });
  it('代碼說下雨但區間雨量 0：照代碼給小雨', () => {
    expect(weatherVisual(obs({ code: 61 })).rain).toBeGreaterThan(0);
    expect(weatherVisual(obs({ code: 3 })).rain).toBe(0);
  });
  it('雷雨：storm 1、浪較高', () => {
    const v = weatherVisual(obs({ code: 95, cloud: 100, wind: 8 }));
    expect(v.storm).toBe(1);
    expect(v.over).toBe(1);
    expect(v.chop).toBeGreaterThan(weatherVisual(obs({ code: 3, cloud: 100, wind: 8 })).chop);
  });
  it('風：北風往南吹（+z）、東風往西吹（-x），風力有上限', () => {
    const n = weatherVisual(obs({ windDir: 0, wind: 5 }));
    expect(n.windX).toBeCloseTo(0); expect(n.windZ).toBeCloseTo(1);
    const e = weatherVisual(obs({ windDir: 90, wind: 5 }));
    expect(e.windX).toBeCloseTo(-1); expect(e.windZ).toBeCloseTo(0);
    const gale = weatherVisual(obs({ wind: 40, gust: 60 }));
    expect(gale.wind).toBe(1);
    expect(gale.chop).toBeLessThanOrEqual(1.8);
    expect(weatherVisual(obs({ wind: 0, gust: 0 })).chop).toBeGreaterThanOrEqual(0.6);
  });
  it('rainLevel 單調、夾在 0～1', () => {
    expect(rainLevel(0)).toBe(0);
    let prev = 0;
    for (const mm of [0.1, 0.5, 1, 3, 8, 20, 100]) { const r = rainLevel(mm); expect(r).toBeGreaterThanOrEqual(prev); expect(r).toBeLessThanOrEqual(1); prev = r; }
  });
});

describe('東石天氣：平滑過渡', () => {
  it('約 30～60 秒到位、不會一下跳過去', () => {
    const cur = defaultVisual();
    const tgt = weatherVisual(obs({ cloud: 100, rainMmH: 10, wind: 10, windDir: 90 }));
    approachVisual(cur, tgt, 1 / 60);
    expect(cur.rain).toBeLessThan(0.01);
    for (let i = 0; i < 60 * 30; i++) approachVisual(cur, tgt, 1 / 60);
    expect(cur.rain).toBeGreaterThan(0.85);
    for (let i = 0; i < 60 * 30; i++) approachVisual(cur, tgt, 1 / 60);
    expect(cur.rain).toBeGreaterThan(0.99);
    expect(cur.live).toBeGreaterThan(0.99);
  });
  it('逐幀變化很小（沒有跳變），風向保持單位長度', () => {
    const cur = defaultVisual();
    const tgt = weatherVisual(obs({ cloud: 100, rainMmH: 10, wind: 10, windDir: 270 }));
    for (let i = 0; i < 600; i++) {
      const before = cur.over;
      approachVisual(cur, tgt, 1 / 30);
      expect(Math.abs(cur.over - before)).toBeLessThan(0.01);
      expect(Math.hypot(cur.windX, cur.windZ)).toBeCloseTo(1, 5);
    }
  });
  it('到位後回報不再變化；dt 0 不動', () => {
    const cur = defaultVisual();
    expect(approachVisual(cur, defaultVisual(), 0.016)).toBe(false);
    const tgt = weatherVisual(obs({ cloud: 50 }));
    expect(approachVisual(cur, tgt, 0)).toBe(false);
    expect(approachVisual(cur, tgt, 0.5)).toBe(true);
  });
});

describe('東石天氣：HUD 文字與圖示', () => {
  it('「東石 陰 23°C 東北風 2 級」', () => {
    expect(weatherHudText(parseOpenMeteo(SAMPLE)!)).toBe('東石 陰 23°C 東北風 2 級');
  });
  it('蒲福風級與風向', () => {
    expect(beaufort(0.1)).toBe(0);
    expect(beaufort(2)).toBe(2);
    expect(beaufort(6)).toBe(4);
    expect(beaufort(40)).toBe(12);
    expect(windDirName(0)).toBe('北風');
    expect(windDirName(44)).toBe('東北風');
    expect(windDirName(350)).toBe('北風');
    expect(windDirName(225)).toBe('西南風');
    expect(weatherHudText(obs({ wind: 0.1 }))).toContain('無風');
  });
  it('天氣名稱', () => {
    expect(weatherName(obs({ code: 0 }))).toBe('晴');
    expect(weatherName(obs({ code: 2 }))).toBe('多雲');
    expect(weatherName(obs({ code: 63 }))).toBe('中雨');
    expect(weatherName(obs({ code: 95 }))).toBe('雷雨');
    expect(weatherName(obs({ code: 3, rainMmH: 0.4 }))).toBe('小雨');
  });
  it('圖示只用四種線條圖', () => {
    expect(weatherIcon(obs({ code: 0 }))).toBe('sun');
    expect(weatherIcon(obs({ code: 3, cloud: 90 }))).toBe('cloud');
    expect(weatherIcon(obs({ code: 61 }))).toBe('rain');
    expect(weatherIcon(obs({ code: 95 }))).toBe('storm');
  });
});

describe('雨絲與閃電', () => {
  it('沒雨不畫；雨勢越大滴數越多但不超過上限', () => {
    expect(rainDrops(0, 900)).toBe(0);
    expect(rainDrops(0.005, 900)).toBe(0);
    const a = rainDrops(0.2, 900), b = rainDrops(1, 900);
    expect(a).toBeGreaterThan(0);
    expect(b).toBe(900);
    expect(b).toBeGreaterThan(a);
    expect(rainDrops(1, 360)).toBeLessThanOrEqual(360);
  });
  it('閃電兩下、半秒內結束', () => {
    expect(flashEnvelope(0)).toBe(1);
    expect(flashEnvelope(0.15)).toBe(0);
    expect(flashEnvelope(0.2001)).toBeCloseTo(0.7, 2);
    expect(flashEnvelope(0.6)).toBe(0);
    expect(flashEnvelope(-1)).toBe(0);
  });
  it('陰天把顏色往灰靠，k=0 不變', () => {
    const c = new THREE.Color(0.3, 0.6, 0.9);
    greyish(c, 0);
    expect(c.toArray()).toEqual([0.3, 0.6, 0.9]);
    greyish(c, 1);
    expect(Math.abs(c.r - c.b)).toBeLessThan(0.1);
  });
});
