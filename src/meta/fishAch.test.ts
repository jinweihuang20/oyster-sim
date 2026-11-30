import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normFishAch, mergeFishAch, FISH_ACHS, FISH_TITLES, FISH_ACH_IDS } from './fishAch';

describe('釣魚成就', () => {
  it('讀伺服器 /s/me 的 fish；舊伺服器／壞資料回 null，不認得的 id 丟掉', () => {
    expect(normFishAch(['whale800', 'hall', 'xxx'])).toEqual(['hall', 'whale800']);
    expect(normFishAch([])).toEqual([]);
    expect(normFishAch(undefined)).toBeNull();
    expect(normFishAch({ hall: 1 })).toBeNull();
  });

  it('存檔只增不減', () => {
    expect(mergeFishAch(['dex0', 'big1'], [])).toEqual(['big1', 'dex0']);
    expect(mergeFishAch(null, ['kg300'])).toEqual(['kg300']);
    expect(mergeFishAch(['hall'], ['rev1'])).toEqual(['hall', 'rev1']);
  });

  it('十個成就各配一個同名稱號（12 字內、跟伺服器白名單一致），有紀錄才能戴', () => {
    expect(FISH_ACHS.map(a => a.id)).toEqual([...FISH_ACH_IDS]);
    expect(FISH_ACHS.map(a => a.n)).toEqual(['釣魚名人堂', '巨物之王', '漁獲最多的人', '魚市大亨', '近海常客', '稀有魚獵人', '傳說釣手', '巨物獵人', '千斤釣手', '海上傳奇']);
    for (const t of FISH_TITLES) { expect(t.n.length).toBeLessThanOrEqual(12); expect(t.ok([])).toBe(false); }
    expect(FISH_TITLES.filter(t => t.ok(['whale800', 'kg300'])).map(t => t.n)).toEqual(['千斤釣手', '海上傳奇']);
  });

  it('成就放在「釣魚」分頁；打開成就視窗、啟動時都跟伺服器要紀錄', () => {
    const src = readFileSync(fileURLToPath(new URL('./achievements.ts', import.meta.url)), 'utf8');
    expect(src).toContain("...FISH_ACHS.map(a => ({ id: 'f_' + a.id, cat: 'fish'");
    expect(src).toContain("{ id: 'fish', s: '釣魚', n: '海上釣客', ic: 'ic-fish' }");
    expect(src).toMatch(/achOpen[^\n]*H\.Social\.me\(\)[^\n]*achSetFish/);
    const main = readFileSync(fileURLToPath(new URL('../main.ts', import.meta.url)), 'utf8');
    expect(main).toContain('if (m?.fish) achSetFish(m.fish);');
    const css = readFileSync(fileURLToPath(new URL('../icons.css', import.meta.url)), 'utf8');
    expect(css).toMatch(/\.ic-fish\{--i:url\("data:image\/svg\+xml,/);
  });
});
