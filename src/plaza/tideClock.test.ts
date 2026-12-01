import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { inDriftTide, nextDriftTideAt, tideHudText, TIDE_EVERY_MS, TIDE_DUR_MS } from './tideClock';
import { FISH_REQ, fishClue } from './boats/fishHints';

// 2026-11-30 23:00:00 台北＝15:00:00 UTC
const T23 = Date.UTC(2026, 10, 30, 15, 0, 0);
const srv = (() => {
  for (const p of [
    '/workspace/gss-tide-20min/StatsServer/Plaza/PlazaWorld.Drift.cs',
    '/workspace/game-stats-server-box/StatsServer/Plaza/PlazaWorld.Drift.cs',
  ]) { try { return readFileSync(p, 'utf8'); } catch { /* next */ } }
  return '';
})();

describe('漂流潮時鐘（跟伺服器 InTide 同一份）', () => {
  it('每小時整點後 20 分鐘；界線含頭不含尾', () => {
    expect(inDriftTide(T23)).toBe(true);
    expect(inDriftTide(T23 + 15 * 60_000)).toBe(true);
    expect(inDriftTide(T23 + 19 * 60_000 + 59_999)).toBe(true);
    expect(inDriftTide(T23 + 20 * 60_000)).toBe(false);
    expect(inDriftTide(T23 + 25 * 60_000)).toBe(false);
    expect(inDriftTide(T23 - 1)).toBe(false);
    expect(nextDriftTideAt(T23 + 25 * 60_000)).toBe(T23 + 3_600_000);
    expect(nextDriftTideAt(T23)).toBe(T23 + 3_600_000);
  });
  it('小字：潮中「漂流潮」；否則「下次漂流潮 N 分」（進位，最少 1 分）', () => {
    expect(tideHudText(T23 + 3 * 60_000)).toEqual({ txt: '漂流潮', on: true });
    expect(tideHudText(T23 + 15 * 60_000)).toEqual({ txt: '漂流潮', on: true });
    expect(tideHudText(T23 + 20 * 60_000)).toEqual({ txt: '下次漂流潮 40 分', on: false });
    expect(tideHudText(T23 + 59 * 60_000 + 30_000)).toEqual({ txt: '下次漂流潮 1 分', on: false });
    expect(tideHudText(T23 + 30 * 60_000 + 1)).toEqual({ txt: '下次漂流潮 30 分', on: false });
  });
  it.skipIf(!srv)('週期、長度跟伺服器常數一樣', () => {
    const m = srv.match(/DriftTideEveryMs = ([\d_]+), DriftTideDurMs = ([\d_]+)/)!;
    expect(Number(m[1].replace(/_/g, ''))).toBe(TIDE_EVERY_MS);
    expect(Number(m[2].replace(/_/g, ''))).toBe(TIDE_DUR_MS);
    expect(srv).toContain('now % DriftTideEveryMs < DriftTideDurMs');
  });
  it('第 1 段說潮水的魚，第 2 段都寫明「漂流潮（每小時整點後 20 分鐘）」', () => {
    const ids = Object.keys(FISH_REQ).filter(id => /潮/.test(FISH_REQ[id].hint));
    expect(ids.length).toBeGreaterThanOrEqual(3);
    for (const id of ids) expect(fishClue(id, true), id).toContain('漂流潮（每小時整點後 20 分鐘）');
  });
});

describe('天氣小字的漂流潮那一行', () => {
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  const wx = readFileSync(new URL('./plazaWeather.ts', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
  const icons = readFileSync(new URL('../icons.css', import.meta.url), 'utf8');
  it('只在釣魚時顯示、每秒最多重算；圖示用 .ic-tide；不加動畫、不用 backdrop-filter', () => {
    expect(main).toContain("plazaWx.tick(rdt, viewCam(), plazaMode && isPlazaActive(), plazaMode && plazaFishing());");
    expect(wx).toContain('tideAcc >= 1');
    expect(wx).toContain('ic ic-tide');
    expect(icons).toMatch(/^\.ic-tide\{--i:url\(/m);
    const tideCss = css.slice(css.indexOf('#pzWx[data-rows="2"]'), css.indexOf('#pzWx .wxTide[data-tide="1"]') + 200);
    expect(tideCss).not.toMatch(/animation|transition|backdrop-filter/);
    // 兩行直排：寬度不增加，不會往左擠到右側操作鈕
    expect(css).toContain('#pzWx[data-rows="2"]{flex-direction:column');
  });
});
