import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { ACT_STACK_IDS } from './boats/boatLogic';

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('抽煙座位右欄對齊（聊天鈕不再跑版）', () => {
  it('坐下且閒逛標記還在時，藥品不掛進左下格線', () => {
    const main = src('../main.ts');
    expect(main).toMatch(/function shuckKeepMedRight\(\) \{[\s\S]*?plazaRoam/);
    expect(main).toMatch(/if \(!shuckKeepMedRight\(\)\) corner\.appendChild\(med\)/);
  });

  it('右欄抽煙／機槍鈕與藥品同一 right、position:fixed，藥品靠底、抽一口在上面', () => {
    const css = src('../style.css');
    expect(css).toMatch(/body\.plazaRoam\.plazaSmokeSit:not\(\.plazaBoating\) #puffBtn\.on/);
    expect(css).toMatch(/body\.plazaRoam\.plazaMgSit:not\(\.plazaBoating\) #mgFireBtn/);
    const i = css.indexOf('body.plazaRoam.plazaSmokeSit:not(.plazaBoating) #medBtn.on,');
    expect(i).toBeGreaterThan(0);
    const block = css.slice(i, i + 1600);
    expect(block).toContain('position:fixed');
    expect(block).toContain('--sa-right,0px) + 12px');
    expect(block).toMatch(/#medBtn\.on\{bottom:calc\(var\(--sa-bottom,0px\) \+ 16px\)/);
    expect(block).toMatch(/#puffBtn\.on\{bottom:calc\(var\(--sa-bottom,0px\) \+ 72px\)/);
    expect(block).toMatch(/#mgFireBtn\{bottom:calc\(var\(--sa-bottom,0px\) \+ 72px\)/);
    expect(block).toMatch(/#mgReloadBtn\{bottom:calc\(var\(--sa-bottom,0px\) \+ 128px\)/);
  });

  it('聊天在右欄座位改貼齊整欄上緣右緣，並把抽一口／機槍鈕當障礙物', () => {
    const sess = src('./session.ts');
    expect(sess).toMatch(/const rightColSit = !walking && \(/);
    expect(sess).toMatch(/align = 'end'/);
    expect(sess).toMatch(/applyChatDock\(fab, mode, dock, obstacles, align\)/);
    expect(sess).toContain("'puffBtn', 'mgFireBtn', 'mgReloadBtn'");
  });

  it('右欄堆疊含抽一口與機槍鈕', () => {
    expect(ACT_STACK_IDS).toContain('puffBtn');
    expect(ACT_STACK_IDS).toContain('mgFireBtn');
    expect(ACT_STACK_IDS).toContain('mgReloadBtn');
  });
});
