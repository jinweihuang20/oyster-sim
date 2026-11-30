import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const upd = readFileSync(new URL('./update.ts', import.meta.url), 'utf8');
const vite = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');

describe('新版上線通知（t2173u）：不顯示 commit 訊息，只說「有更新優化」', () => {
  it('通知內文是固定一句，不讀 version.json 的 title', () => {
    expect(upd).toMatch(/export const UPDATE_LINE = '有更新優化';/);
    expect(upd).toMatch(/\.textContent = UPDATE_LINE;/);
    expect(upd).not.toMatch(/\.title\b/);
  });
  it('重新整理／晚點再說照舊', () => {
    expect(upd).toMatch(/btn\(d\.querySelector\('\.pri'\) as HTMLElement, \(\) => location\.reload\(\)\)/);
    expect(upd).toMatch(/<button class="pri">重新整理<\/button><button class="sec">晚點再說<\/button>/);
  });
  it('version.json 不帶 commit 訊息（玩家打開也看不到）', () => {
    expect(vite).not.toMatch(/git log -1 --pretty=%s/);
    expect(vite).toMatch(/JSON\.stringify\(\{ version: VER \}\)/);
  });
});
