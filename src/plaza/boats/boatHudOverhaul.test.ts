import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boatApChipLabel } from './boatAutopilot';
import { apPanelCat, apPanelShown } from './fishLogic';
import { ACT_STACK_IDS, actStackSkipLeft, stackActs } from './boatLogic';
import { BOAT_DIVE_LOCK_MS, boatDiveLocked, lockBoatDive, resetBoatDiveLock } from './boatDiveLock';
import { WX_HUD_OBS_IDS, weatherHudCorner } from '../plazaWeather';

const css = readFileSync(new URL('../../style.css', import.meta.url), 'utf8');
const boatsTs = readFileSync(new URL('./plazaBoats.ts', import.meta.url), 'utf8');
const racksTs = readFileSync(new URL('./plazaRacks.ts', import.meta.url), 'utf8');

describe('船上手機介面整套重整（主次分層＋自駕收合＋防重疊）', () => {
  describe('自駕收合膠囊', () => {
    it('boatApChipLabel：關閉顯示「自駕：關」，開啟顯示精簡路線與船速', () => {
      expect(boatApChipLabel({ on: false, route: 'wander', speed: 'slow' })).toBe('自駕：關');
      expect(boatApChipLabel({ on: true, route: 'wander', speed: 'slow' })).toBe('自駕：巡航・慢');
      expect(boatApChipLabel({ on: true, route: 'loop', speed: 'mid' })).toBe('自駕：繞圈・中');
      expect(boatApChipLabel({ on: true, route: 'loop', speed: 'fast' })).toBe('自駕：繞圈・快');
    });

    it('預設收合為 chip，點擊展開為 full，手忙階段藏起來', () => {
      for (const p of ['off', 'idle', 'wait', 'nibble', 'sink']) {
        expect(apPanelCat(p)).toBe('chip');
        expect(apPanelShown(apPanelCat(p), false)).toBe('chip');
        expect(apPanelShown(apPanelCat(p), true)).toBe('full');
      }
      for (const p of ['charge', 'cast', 'fly', 'hook', 'fight']) {
        expect(apPanelCat(p)).toBe('hide');
        expect(apPanelShown(apPanelCat(p), true)).toBe('hide');
      }
    });

    it('plazaBoats 支援點外面或按收合／Esc 收回自駕列', () => {
      expect(boatsTs).toContain('boatApChipLabel(ap)');
      expect(boatsTs).toContain("kind === 'close'");
      expect(boatsTs).toContain('onDocPointerDown');
      expect(boatsTs).toContain("code === 'Escape'");
    });
  });

  describe('右側主次分層與船務抽屜', () => {
    it('右欄以快捷列 #boatQuickRow 為底，抽屜與快捷列裡的按鈕不參與右欄堆疊', () => {
      expect(ACT_STACK_IDS).toContain('boatQuickRow');
      expect(actStackSkipLeft('boatMenuBtn', 'boatQuickRow', false)).toBe(true);
      expect(actStackSkipLeft('boatShell', 'boatQuickRow', false)).toBe(true);
      expect(actStackSkipLeft('puffBtn', 'boatQuickRow', false)).toBe(true);
      expect(actStackSkipLeft('boatDive', 'boatMenuGrid', false)).toBe(true);
      expect(actStackSkipLeft('boatDive', 'boatUi', false)).toBe(false);
      // [0..4]=岸上鈕, 5=boatQuickRow, ... 最後=boatRackBar
      const hs = new Array(ACT_STACK_IDS.length).fill(0);
      hs[ACT_STACK_IDS.indexOf('boatQuickRow')] = 42;
      hs[ACT_STACK_IDS.indexOf('boatRackBar')] = 50;
      const bs = stackActs(hs, 16, 8);
      expect(bs[ACT_STACK_IDS.indexOf('boatQuickRow')]).toBe(16);
      expect(bs[ACT_STACK_IDS.indexOf('boatRackBar')]).toBe(66);
    });

    it('丟殼、抽一口排在快捷列（丟殼、抽一口、船務），不在船務抽屜裡；船務只留放蚵棚與跳水', () => {
      expect(boatsTs).toContain('quick.append(shell, menuBtn)');
      expect(boatsTs).toContain('ui.quick.insertBefore(puff, ui.menuBtn)');
      expect(boatsTs).not.toContain('menuGrid.appendChild(shell)');
      expect(boatsTs).not.toContain('ui.menuGrid.appendChild(puff)');
      expect(css).toContain('#boatQuickRow{');
      expect(css).toContain('body.plazaBoating.plazaBoatSmoke #boatQuickRow #puffBtn.on{');
    });

    it('船務開著時按左搖桿不收合', () => {
      expect(boatsTs).toContain("t.closest('#joy')");
      expect(boatsTs).toContain('boatMenuOpen && !joy &&');
    });

    it('放蚵棚與放不了原因掛進 #boatMenuGrid，且 #rackPlaceWhy 在抽屜內採一般文件流不重疊', () => {
      expect(racksTs).toContain("root.querySelector('#boatMenuGrid')");
      expect(racksTs).toContain('placeWrap.append(place, placeWhy)');
      expect(css).toContain('#boatMenu #rackPlaceWhy{position:static;');
    });

    it('跳水 900ms 防誤觸鎖定在船務抽屜內照常運作', () => {
      resetBoatDiveLock();
      expect(BOAT_DIVE_LOCK_MS).toBe(900);
      lockBoatDive(900, 1000);
      expect(boatDiveLocked(1500)).toBe(true);
      expect(boatDiveLocked(1900)).toBe(false);
      expect(boatsTs).toContain("ui.dive.classList.toggle('locked', boatDiveLocked())");
      expect(css).toContain('#boatUi #boatMenu #boatDive.locked{opacity:.45!important;pointer-events:none!important}');
      resetBoatDiveLock();
    });

    it('不引入 backdrop-filter', () => {
      const idx = css.indexOf('船上操作介面主次分層');
      expect(idx).toBeGreaterThan(0);
      expect(css.slice(idx)).not.toMatch(/backdrop-filter/i);
    });
  });

  describe('天氣條避讓船務開關、抽屜與頂端堆疊', () => {
    it('WX_HUD_OBS_IDS 包含 boatMenuBtn、boatMenu、pzTopStack、surgeHud、boatAp', () => {
      for (const id of ['boatMenuBtn', 'boatQuickRow', 'boatMenu', 'pzTopStack', 'surgeHud', 'boatAp']) {
        expect(WX_HUD_OBS_IDS).toContain(id);
      }
    });

    it('抽屜打開時天氣條排在抽屜上方或自動隱藏，不重疊', () => {
      const view = { width: 390, height: 844, saRight: 0, saBottom: 0, saTop: 0 };
      const hud = { width: 180, height: 24 };
      const menuBtn = { left: 284, right: 372, top: 788, bottom: 828 };
      const rackBar = { left: 270, right: 372, top: 730, bottom: 780 };
      const boatMenu = { left: 116, right: 372, top: 560, bottom: 720 };
      const p = weatherHudCorner(view, [menuBtn, rackBar, boatMenu], hud);
      expect(p.hide).toBe(false);
      const wxBottomY = view.height - p.bottom;
      expect(wxBottomY).toBeLessThanOrEqual(boatMenu.top - 8);
    });
  });
});
