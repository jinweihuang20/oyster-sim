import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 全站 .ic 是「底色＋遮罩」圖示（background:currentColor; mask:var(--i)）：
 * 直接放 <svg class="ic"> 沒有 --i，整格會被塗成實心方塊（插旗／收旗、煙火都中過）。
 * 圖示一律在 icons.css 註冊 .ic-名稱，用 <i class="ic ic-名稱">。
 */
const SRC = fileURLToPath(new URL('..', import.meta.url));
const ROOT = join(SRC, '..');
const files: string[] = [];
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|html)$/.test(f) && !/\.test\.ts$/.test(f)) files.push(p);
  }
};
walk(SRC);
files.push(join(ROOT, 'index.html'));
const css = readFileSync(join(SRC, 'icons.css'), 'utf8') + readFileSync(join(SRC, 'style.css'), 'utf8');
const defined = new Set([...css.matchAll(/\.ic-([A-Za-z0-9_-]+)\s*\{/g)].map(m => m[1]));

describe('遮罩圖示', () => {
  it('整個客戶端沒有 <svg class="ic">（會變實心方塊）', () => {
    const bad: string[] = [];
    const re = /<svg\b[^>]*\bclass\s*=\s*\\?["'](?:[^"']*\s)?ic(?:\s[^"']*)?\\?["']/;
    for (const f of files) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => { if (re.test(line)) bad.push(`${f.slice(ROOT.length + 1)}:${i + 1}`); });
    }
    expect(bad).toEqual([]);
  });

  it('寫死的 <i class="ic ic-名稱"> 每一個都在 icons.css／style.css 註冊過', () => {
    const missing: string[] = [];
    for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/class="ic ic-([A-Za-z0-9_-]+)"/g)) if (!defined.has(m[1])) missing.push(`${m[1]} @ ${f.slice(ROOT.length + 1)}`);
    expect(missing).toEqual([]);
  });

  it('插旗／收旗用註冊過的線條圖示', () => {
    const s = readFileSync(join(SRC, 'plaza/session.ts'), 'utf8');
    expect(s).toContain('<i class="ic ic-flagPlant" aria-hidden="true"></i><span>插旗</span>');
    expect(s).toContain('<i class="ic ic-flagPull" aria-hidden="true"></i><span>收旗</span>');
    for (const id of ['flagPlant', 'flagPull']) {
      const m = css.match(new RegExp(`\\.ic-${id}\\{--i:url\\("data:image/svg\\+xml,([^"]+)"\\)\\}`));
      expect(m, id).toBeTruthy();
      const svg = decodeURIComponent(m![1]);
      expect(svg).toContain("fill='none'");
      expect(svg).toContain("stroke='black'");
    }
  });
});
