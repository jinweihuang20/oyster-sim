import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { syncGiftBtn } from './gifts';

const g = globalThis as any;
const realDoc = g.document;
afterEach(() => { g.document = realDoc; });
const fakeBtn = () => { const b = { hidden: true, style: { display: 'none' } }; g.document = { getElementById: (id: string) => (id === 'oGift' ? b : null) }; return b; };

describe('主畫面禮物鈕（t2239u）：沒有待領禮物整顆不顯示，有禮物才出現', () => {
  it('沒有禮物：hidden＋display:none', () => {
    const b = fakeBtn(); b.hidden = false; b.style.display = '';
    syncGiftBtn(false);
    expect(b.hidden).toBe(true); expect(b.style.display).toBe('none');
  });
  it('有禮物（晚一點才送到也一樣）：顯示；領完再藏起來', () => {
    const b = fakeBtn();
    syncGiftBtn(false); expect(b.hidden).toBe(true);
    syncGiftBtn(true);
    expect(b.hidden).toBe(false); expect(b.style.display).toBe('');
    syncGiftBtn(false);
    expect(b.hidden).toBe(true); expect(b.style.display).toBe('none');
  });
  it('一開始就藏著；功能列的 display:flex!important 不會蓋過 hidden（不留空格）', () => {
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(html).toMatch(/<button id="oGift"[^>]*\bhidden\b/);
    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.gDock>#oGift\[hidden\][^{]*\{display:none!important\}/);
  });
});
