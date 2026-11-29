import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bindTap } from './tapBtn';

/** Node 的 EventTarget：dispatchEvent 發的事件 isTrusted＝false（＝程式 el.click()）；真的滑鼠點擊用 trusted 旗標模擬 */
const ev = (type: string, o: Record<string, unknown> = {}) => Object.assign(new Event(type), o);
const trusted = (type: string) => { const e = new Event(type); Object.defineProperty(e, 'isTrusted', { value: true }); return e; };

describe('遊戲按鈕：電腦版', () => {
  it('程式呼叫 el.click()（右上選單轉按「成就」）也會觸發', () => {
    const el = new EventTarget(); let n = 0;
    bindTap(el, () => n++, { coarse: false });
    el.dispatchEvent(ev('click'));
    expect(n).toBe(1);
  });
  it('滑鼠：按下就觸發，接著那次 click 不重複；鍵盤空白鍵（trusted click）不誤觸', () => {
    const el = new EventTarget(); let n = 0;
    bindTap(el, () => n++, { coarse: false });
    el.dispatchEvent(ev('pointerdown'));
    expect(n).toBe(1);
    el.dispatchEvent(trusted('pointerup'));
    el.dispatchEvent(trusted('click'));
    expect(n).toBe(1);
  });
  it('按住型（雨傘、方向）：按下開始、放開結束，不接 click', () => {
    const el = new EventTarget(); let d = 0, u = 0;
    bindTap(el, () => d++, { coarse: false, up: () => u++ });
    el.dispatchEvent(ev('pointerdown')); el.dispatchEvent(ev('pointerup')); el.dispatchEvent(ev('click'));
    expect([d, u]).toEqual([1, 1]);
  });
});

describe('遊戲按鈕：手機版', () => {
  it('放開才觸發、滑動不算；click 備援 700ms 內不重複；程式 click 也會觸發', () => {
    let t = 0; const now = () => t;
    const el = new EventTarget(); let n = 0;
    bindTap(el, () => n++, { coarse: true, now });
    el.dispatchEvent(ev('pointerdown', { clientX: 0, clientY: 0 }));
    expect(n).toBe(0);
    t = 100; el.dispatchEvent(ev('pointerup'));
    expect(n).toBe(1);
    t = 150; el.dispatchEvent(ev('click'));
    expect(n).toBe(1);
    // 滑動超過 12px 不算
    t = 2000; el.dispatchEvent(ev('pointerdown', { clientX: 0, clientY: 0 }));
    el.dispatchEvent(ev('pointermove', { clientX: 30, clientY: 0 }));
    t = 2100; el.dispatchEvent(ev('pointerup'));
    expect(n).toBe(1);
    // 選單轉按（只有 click）
    t = 5000; el.dispatchEvent(ev('click'));
    expect(n).toBe(2);
  });
});

describe('右上選單轉按的主畫面按鈕', () => {
  it('成就鈕用 bindTap（電腦版也吃 .click()），main.ts 的 btn() 也是', () => {
    const main = readFileSync(fileURLToPath(new URL('../main.ts', import.meta.url)), 'utf8');
    expect(main).toMatch(/const btn = \(id: string, f: \(\) => void, upF\?: \(\) => void\) => bindTap\(/);
    const hud = readFileSync(fileURLToPath(new URL('./hudMenu.ts', import.meta.url)), 'utf8');
    expect(hud).toContain("click('oAch')");
  });
});
