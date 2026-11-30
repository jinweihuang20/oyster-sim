import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { syncAdminBtn, ADMIN_PLAYER_TAG } from './adminTools';

const g = globalThis as any;
const realDoc = g.document;
afterEach(() => { g.document = realDoc; });
const fakeBtn = () => { const b = { hidden: true, style: { display: 'none' } }; g.document = { getElementById: (id: string) => (id === 'oAdmin' ? b : null) }; return b; };

describe('主畫面後台鈕（t2172u）：非管理者整顆不顯示，管理者正常顯示', () => {
  it('非管理者：hidden＋display:none', () => {
    const b = fakeBtn(); b.hidden = false; b.style.display = '';
    syncAdminBtn('#1234');
    expect(b.hidden).toBe(true); expect(b.style.display).toBe('none');
  });
  it('管理者（身分晚一點才拿到也一樣）：顯示', () => {
    const b = fakeBtn();
    syncAdminBtn('#9999'); expect(b.hidden).toBe(true);
    syncAdminBtn('#' + ADMIN_PLAYER_TAG);
    expect(b.hidden).toBe(false); expect(b.style.display).toBe('');
  });
  it('一開始就藏著；功能列的 display:flex!important 不會蓋過 hidden（不留空格）', () => {
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(html).toMatch(/<button id="oAdmin"[^>]*\bhidden\b/);
    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.gDock>#oAdmin\[hidden\][^{]*\{display:none!important\}/);
  });
});
