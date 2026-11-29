import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FW_ICON_IDS, FW_TYPES, fwIcon } from './fwShow';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const iconsCss = read('../../icons.css');
const picker = read('./plazaFireworks.ts');

describe('煙火圖示', () => {
  it('每個圖示 id 都在 icons.css 註冊成遮罩線條圖示', () => {
    for (const id of Object.values(FW_ICON_IDS)) {
      const m = iconsCss.match(new RegExp(`\\.ic-${id}\\{--i:url\\("data:image/svg\\+xml,([^"]+)"\\)\\}`));
      expect(m, id).toBeTruthy();
      const svg = decodeURIComponent(m![1]);
      // 線條圖示：不填色、黑色筆畫（遮罩用）
      expect(svg).toContain("fill='none'");
      expect(svg).toContain("stroke='black'");
    }
  });

  it('每種煙火、隨機、關閉、按鈕、大秀／編排／停止都有圖示', () => {
    for (const t of FW_TYPES) expect(FW_ICON_IDS[t]).toBeTruthy();
    for (const k of ['btn', 'random', 'close', 'show', 'choreo', 'stop'] as const) expect(FW_ICON_IDS[k]).toBeTruthy();
    expect(new Set(Object.values(FW_ICON_IDS)).size).toBe(Object.values(FW_ICON_IDS).length);
    expect(fwIcon('heart')).toBe('<i class="ic ic-fwHeart" aria-hidden="true"></i>');
  });

  it('選單不再放 <svg class="ic">（全站 .ic 是 background＋mask，會變實心方塊）', () => {
    expect(picker).not.toMatch(/<svg[^>]*class="ic"/);
  });
});
