import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { plazaTopStackKind } from './topStack';

const css = readFileSync(new URL('../../style.css', import.meta.url), 'utf8');
const boats = readFileSync(new URL('./plazaBoats.ts', import.meta.url), 'utf8');
const fish = readFileSync(new URL('./plazaFish.ts', import.meta.url), 'utf8');

/** 狀態 → 堆疊位置：up＝與離開／地圖鈕同一列，down＝該列下方（避開釣魚小鈕／開船貨物與船速） */
const CASES: { name: string; fishing: boolean; driving: boolean; want: 'up' | 'down' }[] = [
  { name: '走路（岸上閒逛）', fishing: false, driving: false, want: 'up' },
  { name: '游泳', fishing: false, driving: false, want: 'up' },
  { name: '乘客（在船上但不是駕駛）', fishing: false, driving: false, want: 'up' },
  { name: '岸上釣魚', fishing: true, driving: false, want: 'down' },
  { name: '自己開船', fishing: false, driving: true, want: 'down' },
  { name: '自己開船且釣魚', fishing: true, driving: true, want: 'down' },
  { name: '自動駕駛進行中（自己開船）', fishing: false, driving: true, want: 'down' },
  { name: '乘客在釣魚', fishing: true, driving: false, want: 'down' },
];

describe('頂端堆疊位置（魚群細條＋自駕列）', () => {
  it('狀態對應：沒在釣魚、自己沒開船才上移，其餘維持在頂列鈕下方', () => {
    for (const c of CASES) {
      expect(plazaTopStackKind({ fishing: c.fishing, driving: c.driving }), c.name).toBe(c.want);
    }
  });
  it('開船／釣魚切換時用既有狀態呼叫，不輪詢', () => {
    expect(boats).toContain('refreshTopStackPos()');
    expect(boats).toContain("driving: mode === 'boat' && mySeat === 0");
    expect(boats).toContain("fishing: document.body.classList.contains('plazaFishing')");
    expect(boats).toContain('topStackSync: refreshTopStackPos');
    expect(fish).toContain('C.topStackSync?.()');
  });
  it('CSS：預設（釣魚／開船）維持原 top；.stkUp 上移到 --pz-fabs-top；有短 transition、沒有持續動畫與毛玻璃', () => {
    const stack = css.match(/\n#pzTopStack\{[^}]+\}/)?.[0] ?? '';
    expect(stack).toContain('top:calc(var(--pz-fabs-top, calc(var(--sa-top,0px) + 58px)) + 46px)');
    expect(stack).toContain('transition:top .18s ease');
    expect(stack).not.toMatch(/backdrop-filter|animation:/);
    expect(css).toContain('#pzTopStack.stkUp{top:var(--pz-fabs-top, calc(var(--sa-top,0px) + 58px))');
    expect(css).toContain('@media (prefers-reduced-motion:reduce){#pzTopStack{transition:none}}');
    expect(css).toContain('#pzTopStack.stkUp{top:var(--pz-fabs-top, calc(var(--sa-top,0px) + 52px))');
  });
});
