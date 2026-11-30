import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const src = readFileSync(new URL('./meds.ts', import.meta.url), 'utf8');

describe('藥品／道具按鈕不要每秒重畫（t2198u）', () => {
  it('內容沒變就不寫 innerHTML，避免圖示被拆掉重建而閃一下', () => {
    expect(src).toContain("btnHtml !== lastMedBtnHtml");
    expect(src).toContain("actHtml !== lastMedActHtml");
    expect(src).toMatch(/b\.innerHTML = btnHtml/);
    expect(src).toMatch(/el\.innerHTML = actHtml/);
  });
});
