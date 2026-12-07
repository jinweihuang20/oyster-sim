import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { plazaTopStackKind, TOP_STACK_WIDE_MIN } from './topStack';

const css = readFileSync(new URL('../../style.css', import.meta.url), 'utf8');
const boats = readFileSync(new URL('./plazaBoats.ts', import.meta.url), 'utf8');
const fish = readFileSync(new URL('./plazaFish.ts', import.meta.url), 'utf8');
const stack = readFileSync(new URL('./topStack.ts', import.meta.url), 'utf8');

type Kind = 'up' | 'upEnd' | 'down';
/** 實際看得見的頂列元件 → 堆疊位置（不是只看「在船上」） */
const CASES: { name: string; fishActs: boolean; cargo: boolean; wide: boolean; want: Kind }[] = [
  { name: '走路（岸上閒逛）', fishActs: false, cargo: false, wide: true, want: 'up' },
  { name: '游泳', fishActs: false, cargo: false, wide: true, want: 'up' },
  { name: '乘客未釣魚、沒船貨', fishActs: false, cargo: false, wide: true, want: 'up' },
  { name: '乘客未釣魚、有船貨、寬螢幕', fishActs: false, cargo: true, wide: true, want: 'upEnd' },
  { name: '乘客未釣魚、有船貨、窄螢幕', fishActs: false, cargo: true, wide: false, want: 'down' },
  { name: '岸上釣魚', fishActs: true, cargo: false, wide: true, want: 'down' },
  { name: '自己開船未釣魚、沒船貨（自駕關）', fishActs: false, cargo: false, wide: true, want: 'up' },
  { name: '自己開船未釣魚、沒船貨（自駕開）', fishActs: false, cargo: false, wide: true, want: 'up' },
  { name: '自己開船未釣魚、沒船貨、窄螢幕', fishActs: false, cargo: false, wide: false, want: 'up' },
  { name: '自己開船未釣魚、有船貨、寬螢幕（自駕關）', fishActs: false, cargo: true, wide: true, want: 'upEnd' },
  { name: '自己開船未釣魚、有船貨、寬螢幕（自駕開）', fishActs: false, cargo: true, wide: true, want: 'upEnd' },
  { name: '自己開船未釣魚、有船貨、窄螢幕', fishActs: false, cargo: true, wide: false, want: 'down' },
  { name: '自己開船且釣魚', fishActs: true, cargo: false, wide: true, want: 'down' },
  { name: '自己開船且釣魚（船貨旗標仍開也要讓開釣魚列）', fishActs: true, cargo: true, wide: true, want: 'down' },
  { name: '乘客釣魚', fishActs: true, cargo: false, wide: true, want: 'down' },
];

describe('頂端堆疊位置（魚群細條＋自駕列）', () => {
  it('依看得見的釣魚列／船貨決定位置，船上未釣魚不再預留釣魚列空白', () => {
    for (const c of CASES) {
      expect(plazaTopStackKind({ fishActs: c.fishActs, cargo: c.cargo, wide: c.wide }), c.name).toBe(c.want);
    }
  });
  it(`有船貨時靠右的寬度門檻是 ${TOP_STACK_WIDE_MIN}px（與窄螢幕船速讓位同一界）`, () => {
    expect(TOP_STACK_WIDE_MIN).toBe(900);
  });
  it('開船／釣魚切換時讀實際可見的 HUD 元件，不輪詢、不只看在船上', () => {
    expect(boats).toContain('refreshTopStackPos()');
    expect(boats).toContain('plazaTopHudFlags()');
    expect(boats).toContain('applyPlazaTopStackKind(plazaTopStackKind(plazaTopHudFlags()))');
    expect(boats).not.toContain("driving: mode === 'boat' && mySeat === 0");
    expect(stack).toContain("document.getElementById('fishActs')");
    expect(stack).toContain("document.getElementById('boatCargo')");
    expect(stack).toContain('offsetWidth > 0 && el.offsetHeight > 0');
    expect(boats).toContain('topStackSync: refreshTopStackPos');
    expect(fish).toContain('C.topStackSync?.()');
  });
  it('CSS：預設（釣魚列看得見）維持原 top；.stkUp 上移到 --pz-fabs-top；.stkEnd 同一列靠右；有短 transition、沒有持續動畫與毛玻璃', () => {
    const stackCss = css.match(/\n#pzTopStack\{[^}]+\}/)?.[0] ?? '';
    expect(stackCss).toContain('top:calc(var(--pz-fabs-top, calc(var(--sa-top,0px) + 58px)) + 46px)');
    expect(stackCss).toContain('transition:top .18s ease');
    expect(stackCss).not.toMatch(/backdrop-filter|animation:/);
    expect(css).toContain('#pzTopStack.stkUp{top:var(--pz-fabs-top, calc(var(--sa-top,0px) + 58px))');
    expect(css).toContain('#pzTopStack.stkUp.stkEnd{padding-left:0;padding-right:10px;align-items:flex-end;left:max(calc(var(--sa-left,0px) + 96px),50%)');
    expect(css).toContain('@media (prefers-reduced-motion:reduce){#pzTopStack{transition:none}}');
    expect(css).toContain('#pzTopStack.stkUp{top:var(--pz-fabs-top, calc(var(--sa-top,0px) + 52px))');
    expect(css).toContain('#pzTopStack.stkUp.stkEnd{padding-left:0;padding-right:8px;left:max(calc(var(--sa-left,0px) + 88px),50%)}');
  });
});
