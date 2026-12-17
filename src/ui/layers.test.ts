import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 全遊戲層級表（style.css 的 :root --z-*）的守門測試：
 * - 表本身由低到高排序，HUD 全部低於背板與面板，面板低於對話框，對話框低於提示條，載入與開機最上面。
 * - 每個 HUD／面板／對話框元件實際用的層級落在對的區段（成就視窗被蚵串條、自駕列、動作鈕、「暫停中」壓住的那類錯誤）。
 * - 程式碼裡不准再出現 20 以上的裸數字 z-index；用到的 var(--z-…) 一定要在表裡。
 */
const SRC = join(__dirname, '..');
const css = readFileSync(join(SRC, 'style.css'), 'utf8');

function readTable(): Array<[string, number]> {
  const m = css.match(/:root\{\s*(--z-[\s\S]*?)\n\}/);
  expect(m, ':root 層級表').toBeTruthy();
  const out: Array<[string, number]> = [];
  for (const x of m![1].matchAll(/--z-([a-z0-9-]+):\s*(\d+)\s*;/g)) out.push([x[1], Number(x[2])]);
  return out;
}
const table = readTable();
const Z = new Map(table);
const z = (name: string) => {
  const v = Z.get(name);
  expect(v, `--z-${name} 要在層級表裡`).toBeTypeOf('number');
  return v as number;
};

/** 最內層的 selector{decls}：規則裡的 z-index → var 名稱（沿用 !important 以外的字面值也一併回報） */
function zRules(): Array<{ sels: string[]; z: string }> {
  const out: Array<{ sels: string[]; z: string }> = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const zi = m[2].match(/(?:^|;)\s*z-index:\s*([^;!}]+)/);
    if (!zi) continue;
    out.push({ sels: m[1].split(',').map(s => s.replace(/\/\*[\s\S]*?\*\//g, '').trim()).filter(Boolean), z: zi[1].trim() });
  }
  return out;
}
const rules = zRules();

/** 某個 id 在所有規則裡（以最後一段 compound selector 判斷）用到的層級數值 */
function levelsOf(id: string): number[] {
  const res: number[] = [];
  const re = new RegExp(`#${id}(?![\\w-])`);
  for (const r of rules) {
    for (const sel of r.sels) {
      const last = sel.split(/[\s>+~]+/).filter(Boolean).pop() ?? '';
      if (!re.test(last)) continue;
      const m = r.z.match(/^var\(--z-([a-z0-9-]+)\)$/);
      if (m) res.push(z(m[1]));
      else if (/^\d+$/.test(r.z)) res.push(Number(r.z));
    }
  }
  return res;
}

describe('層級表', () => {
  it('由低到高、沒有重複數值', () => {
    expect(table.length).toBeGreaterThan(30);
    for (let i = 1; i < table.length; i++) {
      expect(table[i][1], `--z-${table[i][0]} 要高於 --z-${table[i - 1][0]}`).toBeGreaterThan(table[i - 1][1]);
    }
  });

  it('大區段順序：世界 < 主畫面 < HUD < 背板 < 面板 < 對話框 < 確認 < 提示條 < 載入 < 開機', () => {
    const chain = ['world', 'screen', 'hud-panel', 'backdrop', 'panel', 'dialog', 'confirm', 'toast', 'loading', 'badge', 'boot'];
    for (let i = 1; i < chain.length; i++) expect(z(chain[i]), `${chain[i]} > ${chain[i - 1]}`).toBeGreaterThan(z(chain[i - 1]));
  });

  it('所有 HUD 層級都低於背板與面板', () => {
    const hud = table.filter(([n]) => n.startsWith('hud'));
    expect(hud.length).toBeGreaterThan(15);
    for (const [n, v] of hud) {
      expect(v, `--z-${n} 要低於 --z-backdrop`).toBeLessThan(z('backdrop'));
      expect(v, `--z-${n} 要高於主畫面`).toBeGreaterThan(z('screen'));
    }
    // 住在 #boatUi 裡的釣具／蚵架面板抬高時，仍低於背板：從它開出去的面板與對話框才蓋得住
    expect(z('hud-panel')).toBe(Math.max(...hud.map(([, v]) => v)));
  });

  it('背板在面板正下方，各級對話框的背板在自己的對話框正下方', () => {
    expect(z('backdrop')).toBeLessThan(z('panel'));
    expect(z('dialog-backdrop')).toBeLessThan(z('dialog'));
    expect(z('dialog-over-backdrop')).toBeLessThan(z('dialog-over'));
    expect(z('dialog-top-backdrop')).toBeLessThan(z('dialog-top'));
    expect(z('dialog-backdrop')).toBeGreaterThan(z('popover-top'));
    expect(z('dialog-over-backdrop')).toBeGreaterThan(z('dialog-lobby'));
    expect(z('dialog-top-backdrop')).toBeGreaterThan(z('dialog-over'));
  });

  it('對話框之間：設定 < 大廳 < 兌換碼（設定上再開）< 進度衝突 < 預覽 < 確認；提示條在全部對話框之上', () => {
    const c = ['dialog', 'dialog-lobby', 'dialog-over', 'dialog-top', 'viewer', 'confirm'];
    for (let i = 1; i < c.length; i++) expect(z(c[i])).toBeGreaterThan(z(c[i - 1]));
    expect(z('toast')).toBeGreaterThan(z('confirm'));
    expect(z('toast-top')).toBeGreaterThan(z('toast'));
    // 選單／橫幅／特效都在面板之上、對話框之下
    for (const n of ['panel-over', 'takeover', 'fx', 'popover', 'popover-top', 'banner']) {
      expect(z(n), n).toBeGreaterThan(z('panel'));
      expect(z(n), n).toBeLessThan(z('dialog-backdrop'));
    }
  });
});

describe('元件實際用的層級', () => {
  it('HUD 元件（成就視窗被它們壓住的那批）全在背板之下', () => {
    const hud = ['top', 'stats', 'boatUi', 'puffBtn', 'joy', 'pauseTag', 'feed', 'medList', 'medAct', 'medBtn',
      'stealBtn', 'throwBtn', 'poseBtn', 'jumpBtn', 'crouchBtn', 'lieBtn', 'flagBtn', 'flagPullBtn', 'fwPick', 'tidePill',
      'seatCard', 'plazaTags', 'pzPlayersDrop', 'mgHud', 'raceHud', 'partyHud', 'roomLayer', 'raceCount', 'shedDoor', 'tut',
      'calTip', 'rotTip', 'lookTip', 'moonAim', 'hurt'];
    for (const id of hud) {
      const ls = levelsOf(id);
      expect(ls.length, `#${id} 要有層級規則`).toBeGreaterThan(0);
      for (const v of ls) expect(v, `#${id} 的層級要低於背板`).toBeLessThan(z('backdrop'));
    }
  });

  it('面板、sheet、煎台、食材攤、提示卡都在背板之上', () => {
    for (const id of ['food', 'foodStall', 'cook', 'nameAsk', 'sv', 'npcTip', 'shop', 'dex']) {
      const ls = levelsOf(id);
      expect(ls.length, `#${id}`).toBeGreaterThan(0);
      for (const v of ls) expect(v, `#${id}`).toBeGreaterThanOrEqual(z('panel'));
    }
    expect(css).toMatch(/\.panel\{[^}]*z-index:var\(--z-panel\)/);
    expect(css).toMatch(/\.panel\.sheet\{z-index:var\(--z-panel\)!important\}/);
    expect(levelsOf('pbd')).toContain(z('backdrop'));
  });

  it('設定／兌換碼／衝突／大廳這些對話框都比一般面板高', () => {
    for (const id of ['settings', 'redeem', 'authConflict', 'authSafariHint', 'roomModal', 'partyModal', 'raceModal']) {
      const ls = levelsOf(id);
      expect(ls.length, `#${id}`).toBeGreaterThan(0);
      for (const v of ls) expect(v, `#${id}`).toBeGreaterThanOrEqual(z('dialog'));
    }
    expect(Math.min(...levelsOf('redeem'))).toBeGreaterThan(Math.max(...levelsOf('settings')));
    expect(Math.min(...levelsOf('authConflict'))).toBeGreaterThan(Math.max(...levelsOf('redeem')));
  });

  it('提示條、獎勵、釣獲卡都在對話框之上；轉場載入在最上面', () => {
    for (const id of ['toast', 'petToasts', 'bcBanner', 'rewardToasts', 'fishCatchCard']) {
      for (const v of levelsOf(id)) expect(v, `#${id}`).toBeGreaterThanOrEqual(z('toast'));
    }
    for (const id of ['plazaLoad', 'shedLoad', 'menuLoad']) {
      for (const v of levelsOf(id)) expect(v, `#${id}`).toBeGreaterThanOrEqual(z('loading'));
    }
  });

  it('釣具／蚵架面板住在 #boatUi 裡：開著時整個 #boatUi 只抬到 --z-hud-panel，不能蓋過背板與其他面板', () => {
    const open = rules.filter(r => r.sels.some(s => /^body\.(rackPanelOpen|fishPanelOpen) #boatUi$/.test(s)));
    expect(open.length).toBe(2);
    for (const r of open) expect(r.z).toBe('var(--z-hud-panel)');
  });

  it('面板開著（uiCovered）時 #boatUi 整串子孫不吃點擊，補上沒有背板的面板（取名、回主選單、結算、問卷）點穿的洞', () => {
    expect(css).toContain('body.uiCovered:is(.plazaMode,.plazaRoam) :is(#boatUi,#boatUi *){pointer-events:none!important}');
  });

  it('不再有舊的「在廣場把面板抬到 9600」或「煎台／食材攤專用背板」補丁', () => {
    expect(css).not.toMatch(/#shop,#dex,#equip,#lb\)\.show\{z-index/);
    expect(css).not.toMatch(/body:has\(#(cook|foodStall)\.show\) #pbd\.show\{z-index/);
  });
});

/** 掃所有會出貨的原始碼 */
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    const st = statSync(p);
    if (st.isDirectory()) { if (n !== 'fixtures' && n !== 'assets') walk(p, out); continue; }
    if (/\.(ts|css|html)$/.test(n) && !/\.test\.ts$/.test(n)) out.push(p);
  }
  return out;
}

describe('原始碼規範', () => {
  const files = [...walk(SRC), join(SRC, '..', 'index.html')];

  it('沒有 20 以上的裸數字 z-index（元件內部排序只能用 1–19）', () => {
    const bad: string[] = [];
    for (const f of files) {
      const s = readFileSync(f, 'utf8');
      for (const m of s.matchAll(/z-index:\s*(-?\d+)/g)) if (Number(m[1]) >= 20) bad.push(`${relative(SRC, f)}: z-index:${m[1]}`);
      for (const m of s.matchAll(/zIndex\s*=\s*['"`]?(\d+)/g)) if (Number(m[1]) >= 20) bad.push(`${relative(SRC, f)}: zIndex=${m[1]}`);
    }
    expect(bad).toEqual([]);
  });

  it('用到的 var(--z-…) 都在層級表裡', () => {
    const unknown: string[] = [];
    for (const f of files) {
      const s = readFileSync(f, 'utf8');
      for (const m of s.matchAll(/var\(--z-([a-z0-9-]+)/g)) if (!Z.has(m[1])) unknown.push(`${relative(SRC, f)}: --z-${m[1]}`);
    }
    expect(unknown).toEqual([]);
  });

  it('預覽紅標、開機畫面、各種全螢幕預覽／確認框都走層級表', () => {
    const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
    expect(read('main.ts')).toContain('z-index:var(--z-badge)');
    expect(read('shop/petPreview.ts')).toContain('z-index:var(--z-viewer)');
    expect(read('core/update.ts')).toContain('z-index:var(--z-confirm)');
    expect(read('core/inapp.ts')).toContain('z-index:var(--z-confirm)');
    expect(read('dm/weaponPreview.ts')).toContain('z-index:var(--z-panel-over)');
    expect(read('dm/session.ts')).toContain('#dmRoot{position:fixed;inset:0;z-index:var(--z-hud-root)');
    expect(read('plaza/session.ts')).toContain('#plazaRoot{position:fixed;inset:0;z-index:var(--z-hud-root)');
    expect(readFileSync(join(SRC, '..', 'index.html'), 'utf8')).toContain('z-index:var(--z-boot,1000)');
  });
});

describe('天空表演導演台', () => {
  it('#fwPick 用 --z-hud-dock：高於頂列 #top（收合鈕不被蓋），仍低於背板', () => {
    expect(z('hud-dock')).toBeGreaterThan(z('hud-bar'));
    expect(z('hud-dock')).toBeLessThan(z('backdrop'));
    expect(levelsOf('fwPick')).toEqual([z('hud-dock')]);
    for (const v of levelsOf('top')) expect(z('hud-dock')).toBeGreaterThan(v);
  });
});


describe('天空表演入口 #fwBtn 住在頂列 #top 裡', () => {
  it('#fwBtn 放進 #top 右側圓鈕組、排在 ≡ 選單左邊，跟著頂列的層級（低於背板）', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const fw = readFileSync(join(SRC, 'plaza/fireworks/plazaFireworks.ts'), 'utf8');
    expect(fw).toContain("document.getElementById('pzCamCluster')");
    expect(fw).toContain("host.insertBefore(b, before)");
    expect(fw).not.toContain('document.body.appendChild(b)');
    // 不再是浮在右上的 fixed 鈕，也不自己設層級
    const fwRules = rules.filter(r => r.sels.some(s => /#fwBtn(?![\w-])/.test(s)));
    expect(fwRules).toEqual([]);
    expect(css).not.toMatch(/#fwBtn[^{]*\{[^}]*position:\s*fixed/);
    for (const v of levelsOf('top')) expect(v).toBeLessThan(z('backdrop'));
  });
});
