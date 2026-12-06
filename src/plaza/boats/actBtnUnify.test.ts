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

describe('廣場操作鈕：維持原排版、只統一外觀', () => {
  it('尺寸對齊原藍鈕腳印：一般 102×50，矮螢幕 90×44；圓角 16、邊框 2', () => {
    expect(cssVar('--pz-act-w')).toBe('102px');
    expect(cssVar('--pz-act-h')).toBe('50px');
    expect(cssVar('--pz-act-r')).toBe('16px');
    expect(cssVar('--pz-act-bd')).toBe('2px');
    expect(cssVar('--pz-act-gap')).toBe('8px');
    expect(css).toContain(':root{--pz-act-w:90px;--pz-act-h:44px}');
  });

  it('上船開仍置中在原位置，沒有改放到搖桿上方', () => {
    expect(css).toContain('#boatAct{left:50%;transform:translateX(-50%);bottom:calc(var(--sa-bottom,0px) + 150px)}');
    expect(css).not.toContain('#boatAct{left:calc(var(--sa-left,0px) + 16px);transform:none');
    expect(css).not.toMatch(/上船開.*搖桿/);
  });

  it('右欄與容器偏移維持原值（藍鈕 right 18、動作／藥品 right 12、旗幟 116／180）', () => {
    expect(css).toContain('#boatShell{right:calc(var(--sa-right,0px) + 18px);');
    expect(css).toContain('#boatDive{right:calc(var(--sa-right,0px) + 18px);');
    expect(css).toContain('#boatRackBar{position:absolute;z-index:2;right:calc(var(--sa-right,0px) + 18px);');
    expect(css).toContain('body.plazaBoating.plazaBoatSmoke #puffBtn.on{display:block!important;visibility:visible!important;pointer-events:auto!important;position:fixed!important;right:calc(var(--sa-right,0px) + 18px);bottom:calc(var(--sa-bottom,0px) + 214px);z-index:var(--z-hud-boat-btn);width:auto!important;min-width:0!important}');
    expect(css).toContain('right:calc(var(--sa-right,0px) + 12px)!important');
    expect(css).toContain('right:calc(var(--sa-right,0px) + 116px)!important');
    expect(css).toContain('right:calc(var(--sa-right,0px) + 180px)!important');
    expect(css).toContain('#boatRackBar{flex-direction:row-reverse;align-items:center;right:calc(var(--sa-right,0px) + 132px);');
    expect(css).not.toContain('--pz-act-side');
    expect(css).not.toContain('--pz-act-right');
  });

  it('藍鈕底色、白邊與 user-select 仍在原本那條規則', () => {
    const boat = rule(css, '#boatUi .boatBtn{');
    expect(boat).toContain('background:#2a5a86');
    expect(boat).toContain('border:2px solid #fff');
    expect(boat).toContain('width:auto!important;height:auto!important;min-width:0!important');
    expect(boat).toMatch(/-webkit-user-select:\s*none/);
    expect(boat).not.toMatch(/backdrop-filter/);
  });

  it('釣魚操作列不套右欄固定高度', () => {
    expect(css).toContain('#boatUi #fishBar .boatBtn{min-width:0!important;height:auto!important;min-height:0!important}');
    expect(css).toContain('#boatUi #fishCast,#boatUi #fishReel{padding:15px 22px!important;font-size:18px;border-radius:18px!important}');
  });

  it('深色鈕只改圓角、邊框與高度，不改定位', () => {
    const i = css.indexOf('深色鈕：圓角、邊框');
    expect(i).toBeGreaterThan(0);
    const block = css.slice(i, i + 1200);
    expect(block).toContain('border-radius:var(--pz-act-r)');
    expect(block).toContain('border-width:var(--pz-act-bd)');
    expect(block).toContain('height:var(--pz-act-h)');
    expect(block).toContain('min-width:max(var(--pz-act-w),96px)');
    expect(block).toContain('border-color:rgba(255,255,255,.4)');
    expect(block).not.toMatch(/\bright\s*:/);
    expect(block).not.toMatch(/\bbottom\s*:/);
    expect(block).not.toMatch(/\bleft\s*:/);
    expect(block).not.toMatch(/max-width/);
    expect(block).not.toMatch(/backdrop-filter/);
  });
});
