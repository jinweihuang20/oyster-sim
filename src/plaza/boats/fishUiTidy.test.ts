import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { apPanelCat, apPanelShown, bumpCastHintN, castHintOn, CAST_HINT_KEY, CAST_HINT_MAX, loadCastHintN, trollChipVisible } from './fishLogic';

const css = readFileSync(new URL('../../style.css', import.meta.url), 'utf8');
const fish = readFileSync(new URL('./plazaFish.ts', import.meta.url), 'utf8');
const boats = readFileSync(new URL('./plazaBoats.ts', import.meta.url), 'utf8');
const surge = readFileSync(new URL('./surgeView.ts', import.meta.url), 'utf8');

const memStore = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };

describe('船速框只在拖釣時顯示', () => {
  const base = { onBoat: true, lureOut: true, v: 2.4, apOn: false };
  it('路亞假魚放出去、船在動 → 顯示', () => expect(trollChipVisible(base)).toBe(true));
  it('倒車（負速度）也算在動', () => expect(trollChipVisible({ ...base, v: -2 })).toBe(true));
  it('開著自動駕駛、船速剛好 0 → 仍顯示（自助拖釣起步）', () => expect(trollChipVisible({ ...base, v: 0, apOn: true })).toBe(true));
  it('沒放線（只開船、準備好、垂釣竿）→ 不顯示', () => expect(trollChipVisible({ ...base, lureOut: false })).toBe(false));
  it('船停著、沒開自動駕駛 → 不顯示', () => {
    expect(trollChipVisible({ ...base, v: 0 })).toBe(false);
    expect(trollChipVisible({ ...base, v: 0.05 })).toBe(false);
  });
  it('不在船上 → 不顯示', () => expect(trollChipVisible({ ...base, onBoat: false })).toBe(false));
  it('plazaBoats 用 fishLureOut 判斷，而且拖釣才套船速文字', () => {
    expect(boats).toMatch(/trollChipVisible\(\{ onBoat: true, lureOut: fishLureOut\(\)/);
    expect(boats).toMatch(/ui\.spd\.classList\.toggle\('on', show\)/);
    expect(fish).toMatch(/export const fishLureOut = \(\) => sm\.gear === 'lure' && \(sm\.lineOut \|\| sm\.phase === 'fight'\)/);
  });
});

describe('自動駕駛列：一整列、釣魚時自動收合、之後還點得開', () => {
  it('沒在釣、準備好 → 預設收成小鈕（點了再展開）', () => {
    expect(apPanelCat('off')).toBe('chip');
    expect(apPanelCat('idle')).toBe('chip');
  });
  it('線在水裡等魚（wait／nibble／sink）→ 縮成小鈕', () => {
    for (const p of ['wait', 'nibble', 'sink']) expect(apPanelCat(p)).toBe('chip');
  });
  it('蓄力、甩竿、飛線、咬鉤、拉魚 → 藏起來', () => {
    for (const p of ['charge', 'cast', 'fly', 'hook', 'fight']) expect(apPanelCat(p)).toBe('hide');
  });
  it('小鈕點開才展開；整列和藏起來不受 open 影響', () => {
    expect(apPanelShown('chip', false)).toBe('chip');
    expect(apPanelShown('chip', true)).toBe('full');
    expect(apPanelShown('hide', true)).toBe('hide');
    expect(apPanelShown('full', false)).toBe('full');
  });
  it('markup 沒有說明小字；有整列用的開關／路線／船速，加上小鈕；換階段類別會把展開收回去', () => {
    expect(boats).not.toContain('bapHint');
    expect(boats).not.toContain('釣魚中也可開；坐著手動油門／轉向會關');
    expect(boats).toContain('class="bapOpen"');
    expect(boats).toMatch(/data-ap="route" data-v="wander"/);
    expect(boats).toMatch(/data-ap="spd" data-v="fast"/);
    expect(boats).toMatch(/if \(cat !== apCat\) \{ apCat = cat; apOpen = false; \}/);
    expect(boats).toMatch(/if \(kind === 'open'\) \{ apOpen = !apOpen;/);
  });
  it('CSS：整列單行不換行；chip 只顯示小鈕；hide 整個不畫；不用 backdrop-filter', () => {
    const rule = css.match(/\n#boatAp\{[^}]+\}/)?.[0] ?? '';
    expect(rule).toContain('flex-direction:row');
    expect(rule).not.toMatch(/backdrop-filter|animation/);
    expect(css).toContain('#boatAp[data-st="hide"]{display:none!important}');
    expect(css).toContain('#boatAp[data-st="chip"] :is(.bapToggle,.bapGrp){display:none}');
    expect(css).not.toContain('#boatAp .bapHint');
  });
});

describe('魚群湧現細條', () => {
  it('住在頂端堆疊（跟自動駕駛列同一欄），不是 position:absolute 浮在畫面中間', () => {
    expect(surge).toContain('TOP_STACK_ID');
    expect(boats).toMatch(/stack\.id = TOP_STACK_ID|id = TOP_STACK_ID/);
    const hud = css.match(/\n#surgeHud\{[^}]+\}/)?.[0] ?? '';
    expect(hud).not.toMatch(/position:absolute/);
    expect(hud).not.toMatch(/translateX/);
    expect(hud).not.toMatch(/backdrop-filter|animation/);
    const stack = css.match(/\n#pzTopStack\{[^}]+\}/)?.[0] ?? '';
    expect(stack).toContain('flex-direction:column');
    expect(stack).toContain('top:calc(var(--pz-fabs-top, calc(var(--sa-top,0px) + 58px)) + 46px)');
    expect(css).toContain('@media (max-width:540px){#surgeHud .surgeHudFx{display:none}}');
    expect(surge).toContain('surgeHudFx');
  });
  it('其他浮動提示讀 --stk-b／--stk-h 往下讓', () => {
    expect(css).toContain('body.plazaBoating #boatNote{top:max(calc(var(--pz-fabs-top, calc(var(--sa-top,0px) + 58px)) + 48px),calc(var(--stk-b,0px) + 6px))}');
    expect(css).toContain('body.plazaBoating #boatNote{margin-top:0}');
    expect(css).toMatch(/#hint\{top:max\(var\(--pz-hint-top[^;]*--stk-b/);
    expect(css).toMatch(/#rewardToasts\{position:fixed;left:50%;top:max\([^;]*--stk-b/);
    expect(fish).toContain('topStackBox().bottom');
  });
});

describe('釣竿狀態卡搬到拋竿鈕上方', () => {
  it('狀態卡掛在 #fishBar 最上面一格（order 大）、靠右，不再浮在上方', () => {
    expect(fish).toMatch(/bar\.append\(hud\);/);
    expect(fish).toMatch(/root\.append\(bar, meter, panel\)/);
    const r = css.match(/\n#fishHud\{[^}]+\}/)?.[0] ?? '';
    expect(r).toContain('position:static');
    expect(r).toContain('order:9');
    expect(r).not.toMatch(/translateX|left:50%/);
    expect(css).not.toMatch(/body\.plazaBoating #fishHud\{top:/);
  });
});

describe('「按住拋竿蓄力」只在前幾次拋竿顯示', () => {
  it('最多提示 3 次', () => expect(CAST_HINT_MAX).toBe(3));
  it('沒存過 → 0 次、要顯示', () => {
    const st = memStore();
    expect(loadCastHintN(st)).toBe(0);
    expect(castHintOn(0)).toBe(true);
  });
  it('拋 3 次以後不再顯示，而且存起來下次開網頁還是不顯示', () => {
    const st = memStore();
    let n = loadCastHintN(st);
    const seen: boolean[] = [];
    for (let i = 0; i < 5; i++) { seen.push(castHintOn(n)); n = bumpCastHintN(st, n); }
    expect(seen).toEqual([true, true, true, false, false]);
    expect(st.m.get(CAST_HINT_KEY)).toBe(String(CAST_HINT_MAX));
    expect(castHintOn(loadCastHintN(st))).toBe(false);
  });
  it('壞掉的值、不能存都不丟錯', () => {
    const bad = { getItem: () => 'abc', setItem: () => { throw new Error('quota'); } };
    expect(loadCastHintN(bad)).toBe(0);
    expect(bumpCastHintN(bad, 0)).toBe(1);
    expect(loadCastHintN(null)).toBe(0);
    expect(bumpCastHintN(undefined, 2)).toBe(3);
  });
  it('plazaFish：只有真的拋出去才算一次；idle 提示和進入釣魚的提示都受次數控制', () => {
    expect(fish).toMatch(/const p = sm\.release\(\); if \(p == null \|\| !C\) return;\n  bumpCastHint\(\);/);
    expect(fish).toContain("castHintOn(castHintN()) ? '按住「拋竿」蓄力，放開拋出去' : ''");
    expect(fish).toMatch(/if \(castHintOn\(castHintN\(\)\)\) toastTop\(rod === 'float'/);
  });
});
