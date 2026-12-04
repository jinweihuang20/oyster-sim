import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../style.css', import.meta.url), 'utf8');
const fish = readFileSync(new URL('./plazaFish.ts', import.meta.url), 'utf8');
const boats = readFileSync(new URL('./plazaBoats.ts', import.meta.url), 'utf8');

describe('拋竿與收線共用位置', () => {
  it('兩顆主按鈕同一套大小，不會同時出現', () => {
    expect(css).toMatch(/#boatUi #fishCast,#boatUi #fishReel\{padding:15px 22px!important;font-size:18px/);
    const castOn = fish.match(/ui\.cast\.classList\.toggle\('on',\s*([^)]+)\)/);
    const reelOn = fish.match(/const reelOn = ([^;]+);/);
    expect(castOn?.[1]).toContain("ph === 'idle'");
    expect(castOn?.[1]).toContain("ph === 'charge'");
    expect(castOn?.[1]).toContain("ph === 'cast'");
    expect(reelOn?.[1]).toContain("ph === 'wait'");
    expect(reelOn?.[1]).toContain("ph === 'fight'");
    // 拋竿階段與收線階段沒有交集
    const castPh = ['idle', 'charge', 'cast'];
    const reelPh = ['wait', 'nibble', 'sink', 'fight', 'hook', 'fly'];
    expect(castPh.filter(p => reelPh.includes(p))).toEqual([]);
  });

  it('預留抽竿那一格：中魚／拋竿只隱藏抽竿、不改 display，主按鈕不會因重排跳位', () => {
    expect(css).toMatch(/#boatUi #fishBar #fishJerk\{display:flex;visibility:hidden;pointer-events:none\}/);
    expect(css).toMatch(/#boatUi #fishBar #fishJerk\.on\{visibility:visible;pointer-events:auto\}/);
    // 隱藏時不能改成 display:none，否則 #fishBar 會收掉那一格、收線／拋竿往下跳
    const hide = css.match(/#boatUi #fishBar #fishJerk\{([^}]+)\}/)?.[1] ?? '';
    expect(hide).toContain('display:flex');
    expect(hide).not.toContain('display:none');
    expect(fish).toMatch(/ui\.jerk\.classList\.toggle\('on'/);
  });
});

describe('開船提示併進船速框', () => {
  it('駕駛提示不再寫進 #boatNote，游泳提示仍用 #boatNote', () => {
    expect(boats).toContain('boatDriveTip');
    expect(boats).toContain("tip: ui.spdTip");
    expect(boats).toMatch(/if \(mode === 'swim'\) note\('游回碼頭或岸邊，或游到慢下來的船旁邊'\)/);
    expect(boats).not.toMatch(/note\([^)]*TROLL_DRIVE_TIP/);
    expect(boats).not.toMatch(/note\([^)]*撞到有人的船/);
  });
});

describe('駕駛中魚關自動駕駛', () => {
  it('hooked 時座位 0 會 boatApStop；openFish 有接 stopAutopilot', () => {
    expect(fish).toMatch(/mySeat\(\) === 0\) C\.boatApStop\?/);
    expect(boats).toMatch(/boatApStop:\s*msg\s*=>\s*stopAutopilot\(msg\)/);
  });
});
