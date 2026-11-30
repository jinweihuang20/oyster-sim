import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('天氣／藥品不要閃到別的位置（t2201u）', () => {
  it('廣場閒逛不用左下格線，避免藥品在左下與右欄之間跳', () => {
    const main = src('../main.ts');
    expect(main).toMatch(/function wantShuckBtns\(\) \{[\s\S]*?if \(plazaMode\) return !walking;/);
  });

  it('不再每幀用程式把藥品鈕拉到動作鈕上面', () => {
    const main = src('../main.ts');
    expect(main).not.toContain("__mbFix = 1");
    expect(main).not.toMatch(/s\.setProperty\('position', 'fixed'/);
  });

  it('手機廣場閒逛：藥品鈕用 CSS 固定在右欄動作鈕上面', () => {
    const css = src('../style.css');
    expect(css).toMatch(/@media \(pointer:coarse\)\{[\s\S]*?body\.plazaRoam #medBtn\.on\{[\s\S]*?position:fixed/);
    const i = css.indexOf('body.plazaRoam #medBtn.on{');
    const mobile = [];
    let from = 0;
    while (true) {
      const j = css.indexOf('body.plazaRoam #medBtn.on{', from);
      if (j < 0) break;
      mobile.push(j);
      from = j + 1;
    }
    const iPhone = mobile.find(j => css.lastIndexOf('@media (pointer:coarse)', j) > css.lastIndexOf('@media (pointer:fine)', j));
    expect(iPhone).toBeGreaterThan(0);
    const rule = css.slice(iPhone, css.indexOf('}', iPhone! + 30) + 1);
    expect(rule).toContain('position:fixed');
    expect(rule).toContain('--sa-right');
    expect(rule).toContain('+ 72px');
  });
});
