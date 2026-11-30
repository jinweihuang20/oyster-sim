import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fishFpVm } from './plazaFish';

const src = readFileSync(new URL('./plazaFish.ts', import.meta.url), 'utf8');
const main = readFileSync(new URL('../../main.ts', import.meta.url), 'utf8');

describe('第一人稱前景手和竿只在現場第一人稱畫（t2171u：回放／錄影不能飄著兩隻手和多一根竿）', () => {
  it('沒在釣魚／沒有前景：不給 main 疊畫', () => {
    expect(fishFpVm()).toBeNull();
  });
  it('回放那一幀先把前景藏起來、fpLive 歸零，才去畫回放（錄影畫的也是同一個畫面）', () => {
    const i = src.indexOf('if (rp) { fpLive = false; fpVm?.hide(); if (replayOk()) { drawReplay(dt); return; } stopReplay(); }');
    expect(i).toBeGreaterThan(0);
    // 回放之前不能有任何地方先把 fpLive 設成 true
    const tick = src.lastIndexOf('export function', i);
    expect(src.slice(tick, i)).not.toMatch(/fpLive = /);
  });
  it('給 main 疊畫的前景：要現場第一人稱、不在回放、而且看得到', () => {
    expect(src).toMatch(/export function fishFpVm\(\) \{ return fpLive && !rp && fishFpOn\(\) && fpVm\?\.root\.visible \? fpVm\.root : null; \}/);
    expect(src).toMatch(/export function fishFpOn\(\) \{ return fpPref && sm\.phase !== 'off' && !rp &&/);
    // main 疊畫只用 plazaFishFpVm（不是直接拿 viewmodel）
    expect(main).toMatch(/plazaBoatsOpen\(\) \? plazaFishFpVm\(\) : null, FP_VM_LAYER/);
  });
});
