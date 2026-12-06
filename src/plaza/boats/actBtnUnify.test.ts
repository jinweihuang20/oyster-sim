import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../style.css', import.meta.url), 'utf8');

function rule(src: string, start: string): string {
  const i = src.indexOf(start);
  if (i < 0) return '';
  const j = src.indexOf('}', i);
  return j < 0 ? src.slice(i) : src.slice(i, j + 1);
}

function cssVar(name: string): string {
  const m = css.match(new RegExp(`${name}:([^;}\\n]+)`));
  return (m?.[1] ?? '').trim();
}

type Box = { l: number; r: number; b: number; t: number };
const overlap = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.b < b.t && a.t > b.b;

const W = 136;
const H = 48;
const RIGHT = 12;
const COL = { left: (vw: number) => vw - RIGHT - W, right: (vw: number) => vw - RIGHT };

describe('廣場右欄操作鈕統一寬度與邊框', () => {
  it('共用規格：寬 136、高 48、圓角 16、邊框 2', () => {
    expect(cssVar('--pz-act-w')).toBe('136px');
    expect(cssVar('--pz-act-h')).toBe('48px');
    expect(cssVar('--pz-act-r')).toBe('16px');
    expect(cssVar('--pz-act-bd')).toBe('2px');
    expect(cssVar('--pz-act-gap')).toBe('8px');
    expect(cssVar('--pz-act-pad-x')).toBe('12px');
    expect(cssVar('--pz-act-ic')).toBe('18px');
    expect(cssVar('--pz-act-right')).toBe('12px');
  });

  it('藍鈕（釣魚／丟殼／跳水／上船開／下船／蚵棚欄）用同一組變數；不加 backdrop-filter', () => {
    const boat = rule(css, '#boatUi .boatBtn{');
    expect(boat).toContain('width:var(--pz-act-w)');
    expect(boat).toContain('height:var(--pz-act-h)');
    expect(boat).toContain('border-radius:var(--pz-act-r)');
    expect(boat).toContain('border:var(--pz-act-bd) solid #fff');
    expect(boat).toContain('background:#2a5a86');
    expect(boat).not.toMatch(/backdrop-filter/);
    expect(css).toContain('#boatUi #boatRackBar .boatBtn.steal{width:auto!important;min-width:var(--pz-act-w)!important}');
  });

  it('釣魚操作列（拋竿／收線／抽竿）不套固定寬高', () => {
    expect(css).toContain('#boatUi #fishBar .boatBtn{width:auto!important;min-width:0!important;height:auto!important;min-height:0!important;padding:12px 18px!important}');
    expect(css).toContain('#boatUi #fishCast,#boatUi #fishReel{padding:15px 22px!important;font-size:18px;border-radius:18px!important}');
  });

  it('深色鈕（動作／藥品／抽一口等）同一寬高圓角與邊框粗細，顏色仍是深底', () => {
    expect(css).toMatch(/body\.plazaRoam :is\(#poseBtn,#jumpBtn,#crouchBtn,#lieBtn,#medBtn,#puffBtn/);
    const block = css.slice(css.indexOf('廣場右欄深色鈕'));
    expect(block).toContain('width:var(--pz-act-w)');
    expect(block).toContain('height:var(--pz-act-h)');
    expect(block).toContain('border-radius:var(--pz-act-r)');
    expect(block).toContain('border-width:var(--pz-act-bd)');
    expect(block).toContain('border-color:rgba(255,255,255,.4)');
    expect(block).toContain('#fwBtn');
    expect(block).toContain('#flagBtn');
    expect(block.slice(0, 800)).not.toMatch(/backdrop-filter/);
  });

  it('直式窄螢幕把「上船開」放到搖桿上方，避免跟右欄重疊', () => {
    expect(css).toContain('@media (pointer:coarse) and (max-width:500px)');
    expect(css).toContain('#boatAct{left:calc(var(--sa-left,0px) + 16px);transform:none;bottom:calc(var(--sa-bottom,0px) + 154px)}');
  });
});

describe('右欄與上船開在常見手機尺寸不重疊搖桿／右欄', () => {
  const portraits = [360, 390, 430];
  const lands = [568, 667, 844];

  it('直式 360／390／430：上船開在搖桿上方，不碰到右欄或搖桿', () => {
    for (const vw of portraits) {
      const act: Box = { l: 16, r: 16 + W, b: 154, t: 154 + H };
      const joy: Box = { l: 16, r: 16 + 130, b: 14, t: 14 + 130 };
      const stack: Box = { l: COL.left(vw), r: COL.right(vw), b: 16, t: 16 + 6 * H + 5 * 8 };
      expect(overlap(act, joy), `${vw} act×joy`).toBe(false);
      expect(overlap(act, stack), `${vw} act×stack`).toBe(false);
      expect(overlap(joy, stack), `${vw} joy×stack`).toBe(false);
      expect(stack.l).toBeGreaterThan(joy.r);
      expect(act.r).toBeLessThan(stack.l);
      expect(act.t).toBeLessThanOrEqual(640);
    }
  });

  it('橫式 568／667／844：上船開置中，不碰到右欄或搖桿', () => {
    for (const vw of lands) {
      const actW = W;
      const bottom = 96; // 矮螢幕規則
      const act: Box = { l: vw / 2 - actW / 2, r: vw / 2 + actW / 2, b: bottom, t: bottom + H };
      const joy: Box = { l: 12, r: 12 + 130, b: 12, t: 12 + 130 };
      const stack: Box = { l: COL.left(vw), r: COL.right(vw), b: 10, t: 10 + 5 * H + 4 * 8 };
      expect(overlap(act, joy), `${vw} act×joy`).toBe(false);
      expect(overlap(act, stack), `${vw} act×stack`).toBe(false);
      expect(overlap(joy, stack), `${vw} joy×stack`).toBe(false);
    }
  });
});
