import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const s = readFileSync(new URL('./fishDex.ts', import.meta.url), 'utf8');

describe('魚類圖鑑：返回圖鑑回到原本捲動位置（t2187u）', () => {
  it('點卡片前先記住捲動位置，按返回圖鑑後還原', () => {
    expect(s).toMatch(/saveList\(\); detail = c\.dataset\.sp!/);
    expect(s).toMatch(/detail = null; opts\.onOpenDetail\?\.\(null\); render\(\); restoreList\(\);/);
  });
  it('記的是實際在捲的那一層（host 或外層面板）', () => {
    expect(s).toMatch(/overflowY/);
    expect(s).toMatch(/sv\.el\.scrollTop = sv\.top/);
  });
});
