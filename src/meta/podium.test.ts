import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normPodium, mergePodium, PODIUM_ACHS, PODIUM_TITLES, NO_PODIUM } from './podium';

describe('週榜頒獎台', () => {
  it('讀伺服器 /s/me 的 podium；舊伺服器／壞資料回 null', () => {
    expect(normPodium({ n: 3, wins: 1, best: 1 })).toEqual({ n: 3, wins: 1, best: 1 });
    expect(normPodium({ n: '2', wins: 9, best: 7 })).toEqual({ n: 2, wins: 2, best: 3 });
    expect(normPodium(null)).toBeNull();
    expect(normPodium({ tag: '1234' })).toBeNull();
  });

  it('存檔只增不減（伺服器暫時查不到不倒退），最好名次取小的', () => {
    expect(mergePodium({ n: 4, wins: 2, best: 1 }, { n: 0, wins: 0, best: 0 })).toEqual({ n: 4, wins: 2, best: 1 });
    expect(mergePodium(null, { n: 1, wins: 0, best: 3 })).toEqual({ n: 1, wins: 0, best: 3 });
    expect(mergePodium({ n: 1, wins: 0, best: 3 }, { n: 2, wins: 1, best: 1 })).toEqual({ n: 2, wins: 1, best: 1 });
  });

  it('稱號門檻同伺服器 PodiumTitleNeed：站上頒獎台 1 週前三、週榜冠軍 1 週第一、週榜霸主 10 週第一', () => {
    const ok = (n: number, wins: number) => PODIUM_TITLES.filter(t => t.ok({ n, wins, best: wins ? 1 : n ? 2 : 0 })).map(t => t.n);
    expect(ok(0, 0)).toEqual([]);
    expect(ok(1, 0)).toEqual(['站上頒獎台']);
    expect(ok(3, 1)).toEqual(['站上頒獎台', '週榜冠軍']);
    expect(ok(12, 10)).toEqual(['站上頒獎台', '週榜冠軍', '週榜霸主']);
    for (const t of PODIUM_TITLES) { expect(t.n.length).toBeLessThanOrEqual(12); expect(t.ok(NO_PODIUM)).toBe(false); }
  });

  it('成就放在「老蚵仔」，次數用伺服器的週數；稱號接在成就稱號清單', () => {
    expect(PODIUM_ACHS.map(a => [a.id, a.key, a.t])).toEqual([['podium', 'n', [1, 5, 20]], ['wchamp', 'wins', [1, 3, 10]]]);
    const src = readFileSync(fileURLToPath(new URL('./achievements.ts', import.meta.url)), 'utf8');
    expect(src).toContain("...PODIUM_ACHS.map(a => ({ id: a.id, cat: 'veteran'");
    expect(src).toContain('...PODIUM_TITLES.map(t => ({ n: t.n, d: t.d, ok: () => t.ok(podiumNow()) }))');
    // 打開成就視窗、啟動時都會跟伺服器要最新紀錄
    expect(src).toMatch(/achOpen[^\n]*H\.Social\.me\(\)[^\n]*achSetPodium/);
    const main = readFileSync(fileURLToPath(new URL('../main.ts', import.meta.url)), 'utf8');
    expect(main).toContain('if (m?.podium) achSetPodium(m.podium);');
  });
});
