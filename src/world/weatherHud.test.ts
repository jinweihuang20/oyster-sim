import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { weatherHudBeforeId, WX_HUD_PARENT_ID } from '../plaza/plazaWeather';

const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
const session = readFileSync(new URL('../plaza/session.ts', import.meta.url), 'utf8');
const wx = readFileSync(new URL('../plaza/plazaWeather.ts', import.meta.url), 'utf8');

function rule(src: string, start: string): string {
  const i = src.indexOf(start);
  if (i < 0) return '';
  const j = src.indexOf('}', i);
  return j < 0 ? src.slice(i) : src.slice(i, j + 1);
}

describe('天氣小字掛在 #top，不擋其他 HUD', () => {
  it('掛載位置是廣場頂部狀態列', () => {
    expect(WX_HUD_PARENT_ID).toBe('top');
    expect(wx).toMatch(/placeWeatherHud\([^)]*getElementById\('top'\)/);
    expect(wx).toMatch(/weatherHudBeforeId/);
  });

  it('插在右側按鈕群前面，避免擠到玩家／視角／選單', () => {
    expect(weatherHudBeforeId(['openHud', 'pzCamCluster', 'hudMenuBtn'])).toBe('pzCamCluster');
    expect(weatherHudBeforeId(['openHud', 'hudMenuBtn'])).toBe('hudMenuBtn');
    expect(weatherHudBeforeId(['openHud', 'countHud'])).toBeNull();
  });

  it('樣式只作用在 #top 裡，不用絕對定位、不吃離開／地圖鈕的 --pz-fabs-top', () => {
    const r = rule(css, 'body:is(.plazaMode,.plazaRoam) #top #pzWx[data-on="1"]{');
    expect(r).toMatch(/#top #pzWx/);
    expect(r).toMatch(/order:6/);
    expect(r).toMatch(/max-width:/);
    expect(r).toMatch(/text-overflow:ellipsis/);
    expect(r).not.toMatch(/position:\s*absolute/);
    expect(r).not.toMatch(/--pz-fabs-top/);
    expect(r).not.toMatch(/backdrop-filter/);
    expect(css).toMatch(/#pzWx\{display:none\}/);
    // 橫向手機再縮，避免把狀態列擠成兩行去擋釣魚列
    const land = rule(css, 'body:is(.plazaMode,.plazaRoam) #top #pzWx[data-on="1"]{max-width:min(28vw,160px)');
    expect(land).toMatch(/max-width:min\(28vw,160px\)/);
  });

  it('廣場 UI 不再把 #pzWx 絕對定位在離開／地圖鈕下面', () => {
    expect(session).not.toMatch(/#pzWx\{[^}]*position:\s*absolute/);
    expect(session).not.toMatch(/#pzWx\{[^}]*--pz-fabs-top/);
    expect(session).not.toMatch(/id="pzWx"/);
  });
});
