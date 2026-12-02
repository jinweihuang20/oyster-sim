import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  inviteGate, inviteShowPlan, inviteNoticeText, PLAZA_INVITE_AUTO_HIDE_MS,
} from './inviteGate';

const menu = {
  inMenu: true, inPlaza: false, inTutorial: false, inDeathmatch: false,
  inRoom: false, inParty: false, inRace: false,
  fishingBusy: false, fishingReplay: false, modalOpen: false,
};
const plaza = { ...menu, inMenu: false, inPlaza: true };

describe('休閒房邀請閘門（t2256u）：廣場也能收到，拉扯中先不秀', () => {
  it('主選單：輪詢，立刻用原本彈窗，並標成已看過', () => {
    const g = inviteGate(menu);
    expect(g).toEqual({ poll: true, scene: 'menu', showNow: true });
    expect(inviteShowPlan(g, false, false)).toBe('menu-modal');
    expect(inviteShowPlan(g, true, false)).toBe('ignore');
  });

  it('一般廣場：輪詢，用右上角通知', () => {
    const g = inviteGate(plaza);
    expect(g).toEqual({ poll: true, scene: 'plaza', showNow: true });
    expect(inviteShowPlan(g, false, false)).toBe('plaza-notice');
  });

  it('廣場釣魚拉扯或吊魚：仍輪詢，但先不秀、也不標已看過', () => {
    const fight = inviteGate({ ...plaza, fishingBusy: true });
    expect(fight.poll).toBe(true);
    expect(fight.scene).toBe('plaza');
    expect(fight.showNow).toBe(false);
    expect(inviteShowPlan(fight, false, false)).toBe('defer');
  });

  it('廣場看釣魚回放：同樣先不秀', () => {
    const g = inviteGate({ ...plaza, fishingReplay: true });
    expect(g.poll).toBe(true);
    expect(g.showNow).toBe(false);
    expect(inviteShowPlan(g, false, false)).toBe('defer');
  });

  it('廣場開著面板（商店、聊天、地圖等）：先不秀', () => {
    const g = inviteGate({ ...plaza, modalOpen: true });
    expect(g.poll).toBe(true);
    expect(g.showNow).toBe(false);
    expect(inviteShowPlan(g, false, false)).toBe('defer');
  });

  it('教學、死鬥、好友房、已在休閒房或單挑：不問邀請', () => {
    for (const block of [
      { inTutorial: true },
      { inDeathmatch: true },
      { inRoom: true },
      { inParty: true },
      { inRace: true },
    ] as const) {
      const g = inviteGate({ ...plaza, ...block });
      expect(g).toEqual({ poll: false, scene: 'blocked', showNow: false });
      expect(inviteShowPlan(g, false, false)).toBe('ignore');
    }
  });

  it('不在主選單也不在廣場（例如上工中）：不問邀請', () => {
    const g = inviteGate({ ...menu, inMenu: false });
    expect(g.poll).toBe(false);
    expect(g.scene).toBe('blocked');
  });

  it('廣場自動藏起後，同一則邀請在廣場不再跳；主選單仍可秀彈窗', () => {
    expect(inviteShowPlan(inviteGate(plaza), false, true)).toBe('ignore');
    expect(inviteShowPlan(inviteGate(menu), false, true)).toBe('menu-modal');
  });

  it('通知文案：有標籤帶 #tag，沒有就只寫暱稱', () => {
    expect(inviteNoticeText('小白', 'a1b2')).toBe('小白 #a1b2 邀你進房');
    expect(inviteNoticeText('小白', '#a1b2')).toBe('小白 #a1b2 邀你進房');
    expect(inviteNoticeText('小白', '')).toBe('小白 邀你進房');
    expect(inviteNoticeText('', '')).toBe('好友 邀你進房');
  });

  it('廣場通知約 20 秒後自動藏起，不當婉拒', () => {
    expect(PLAZA_INVITE_AUTO_HIDE_MS).toBe(20_000);
  });

  it('廣場通知樣式：沒有 backdrop-filter、沒有持續動畫', () => {
    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
    const start = css.indexOf('#partyPlazaInvite{');
    expect(start).toBeGreaterThanOrEqual(0);
    const next = css.indexOf('\n/* 1v1', start);
    const block = css.slice(start, next > start ? next : start + 1800);
    expect(block).not.toMatch(/backdrop-filter/);
    expect(block).not.toMatch(/@keyframes|animation:/);
    expect(block).toContain('#partyPlazaInvite');
    expect(block).toContain('max-height:430px');
  });
});
