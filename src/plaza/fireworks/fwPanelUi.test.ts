import { describe, it, expect } from 'vitest';
import {
  splitSecs, loadSurgePick, loadSkyMin, loadLastShot, isFwTab, fwEntryLabel, fwPanelTitle, skyShowStatusText,
  surgeStatusLines, surgeStopTarget, surgeStopLabel, surgeGoLabel, skyStatusLine, confirmTap, confirmActive, CONFIRM_TEXT,
} from './fwPanelUi';
import { surgeWarnMsg, surgeWarnLeadText, type SurgeState } from '../boats/fishSurge';
import { isFwType, isFwColor } from './fwShow';

const SECS = [30, 60, 120, 180, 300] as const;
const sg = (o: Partial<SurgeState> = {}): SurgeState => ({ id: 1, kind: 2, phase: 'on', x: 0, z: 0, r: 12, left: 12, max: 25, mul: 1, startAt: -1000, endAt: 200_000, place: '南側外海', near: false, manual: false, ...o });

describe('天空表演與魚群面板：選擇記憶', () => {
  it('舊資料只有 sec：大秀、無人機都沿用；新資料各自獨立', () => {
    expect(splitSecs({ sec: 120 }, SECS)).toEqual({ showSec: 120, droneSec: 120 });
    expect(splitSecs({ sec: 120, showSec: 30, droneSec: 300 }, SECS)).toEqual({ showSec: 30, droneSec: 300 });
    expect(splitSecs({}, SECS)).toEqual({ showSec: 60, droneSec: 60 });
    expect(splitSecs({ sec: 45, showSec: 'x' }, SECS)).toEqual({ showSec: 60, droneSec: 60 });
  });
  it('魚群湧現種類／地點、搶巨物時長：合法才用，否則預設', () => {
    expect(loadSurgePick({})).toEqual({ kind: 0, near: -1 });
    expect(loadSurgePick({ surgeKind: 3, surgeNear: 0 })).toEqual({ kind: 3, near: 0 });
    expect(loadSurgePick({ surgeKind: 9, surgeNear: 5 })).toEqual({ kind: 0, near: -1 });
    expect(loadSkyMin({})).toBe(8);
    expect(loadSkyMin({ skyMin: 15 })).toBe(15);
    expect(loadSkyMin({ skyMin: 7 })).toBe(8);
  });
  it('上一次單發：種類與顏色都認得才算', () => {
    expect(loadLastShot({ last: { type: 'heart', color: 'red' } }, isFwType, isFwColor)).toEqual({ type: 'heart', color: 'red' });
    expect(loadLastShot({ last: { type: 'nope', color: 'red' } }, isFwType, isFwColor)).toBeNull();
    expect(loadLastShot({}, isFwType, isFwColor)).toBeNull();
  });
  it('分頁多了搶巨物', () => {
    expect(isFwTab('sky')).toBe(true); expect(isFwTab('surge')).toBe(true); expect(isFwTab('x')).toBe(false);
  });
});

describe('入口名稱與狀態文字', () => {
  it('#5636 看得到魚群，其他人只有煙火／無人機', () => {
    expect(fwEntryLabel(true)).toBe('表演／魚群'); expect(fwPanelTitle(true)).toBe('天空表演與魚群');
    expect(fwEntryLabel(false)).toBe('煙火／無人機'); expect(fwPanelTitle(false)).toBe('天空表演');
  });
  it('天空表演狀態：冷卻每秒倒數', () => {
    expect(skyShowStatusText({ bigShow: false, drone: false, single: false, cdLeftMs: 0 })).toBe('閒置，可以施放');
    expect(skyShowStatusText({ bigShow: false, drone: false, single: false, cdLeftMs: 7400 })).toBe('準備中，8 秒後可放');
    expect(skyShowStatusText({ bigShow: true, drone: false, single: false, cdLeftMs: 0 })).toBe('煙火大秀進行中');
    expect(skyShowStatusText({ bigShow: false, drone: true, single: false, cdLeftMs: 0 })).toBe('無人機進行中');
  });
  it('湧現狀態：手動／排程、魚數、倒數；沒有時顯示下一波', () => {
    const lines = surgeStatusLines([sg(), sg({ id: 2, manual: true, kind: 1, phase: 'warn', startAt: 5000, endAt: 485_000 })], null, 0);
    expect(lines[0]).toBe('排程｜大魚覓食・南側外海｜魚群 12／25｜剩 3:20');
    expect(lines[1]).toBe('手動｜小魚群・南側外海｜0:05 後開始');
    expect(surgeStatusLines([], null, 0)).toEqual(['目前沒有湧現']);
    const at = new Date(2026, 11, 17, 22, 0).getTime();
    expect(surgeStatusLines([], { at, kind: 3 }, at - 3_600_000)[0]).toBe('目前沒有湧現｜下一波 22:00 巨物出沒');
  });
  it('結束鈕：有手動場停手動場，沒有才停排程場，都沒有就不能按', () => {
    expect(surgeStopTarget([], 0)).toBeNull();
    expect(surgeStopTarget([sg()], 0)).toBe('scheduled');
    expect(surgeStopTarget([sg(), sg({ id: 2, manual: true })], 0)).toBe('manual');
    expect(surgeStopTarget([sg({ endAt: -1 })], 0)).toBeNull();
    expect(surgeStopLabel('manual')).toBe('結束手動湧現');
    expect(surgeStopLabel('scheduled')).toBe('結束排程湧現');
    expect(surgeStopLabel(null)).toBe('目前無湧現');
  });
  it('叫出鈕顯示目前選擇', () => {
    expect(surgeGoLabel(2, 1)).toBe('叫出：大魚覓食・靠岸');
    expect(surgeGoLabel(0, -1)).toBe('叫出：隨機・隨機');
  });
  it('搶巨物狀態', () => {
    expect(skyStatusLine(null, 0)).toBe('搶巨物：目前沒有');
  });
});

describe('結束鈕兩段確認', () => {
  it('第一次按進入確認，4 秒內再按才結束', () => {
    const a = confirmTap({ key: null, until: 0 }, 'surge', 1000);
    expect(a.fire).toBe(false); expect(a.next).toEqual({ key: 'surge', until: 5000 });
    expect(confirmActive(a.next, 'surge', 3000)).toBe(true);
    const b = confirmTap(a.next, 'surge', 3000);
    expect(b.fire).toBe(true); expect(b.next.key).toBeNull();
    expect(CONFIRM_TEXT).toBe('再按一次確認結束');
  });
  it('超過 4 秒或換另一顆結束鈕：重新算第一次', () => {
    const a = confirmTap({ key: null, until: 0 }, 'surge', 0);
    expect(confirmTap(a.next, 'surge', 4000).fire).toBe(false);
    expect(confirmActive(a.next, 'surge', 4000)).toBe(false);
    const c = confirmTap(a.next, 'sky', 1000);
    expect(c.fire).toBe(false); expect(c.next.key).toBe('sky');
  });
});

describe('魚群湧現預告：照實際預告時間', () => {
  it('排程 1 分鐘仍寫約 1 分鐘後；手動 5 秒寫約 5 秒後', () => {
    expect(surgeWarnLeadText(60_000)).toBe('約 1 分鐘後');
    expect(surgeWarnLeadText(58_000)).toBe('約 1 分鐘後');
    expect(surgeWarnLeadText(5000)).toBe('約 5 秒後');
    expect(surgeWarnLeadText(12_000)).toBe('約 12 秒後');
    expect(surgeWarnLeadText(1500)).toBe('即將開始');
    const manual = sg({ phase: 'warn', startAt: 5000, manual: true });
    expect(surgeWarnMsg(manual, 0)).toContain('約 5 秒後在'); expect(surgeWarnMsg(manual, 0)).not.toContain('1 分鐘');
    expect(surgeWarnMsg(sg({ phase: 'warn', startAt: 60_000 }), 0)).toContain('約 1 分鐘後在');
  });
});

describe('導演台：一鍵卡與一行狀態', () => {
  it('魚群一鍵卡四張，參數同伺服器（種類 0／地點 -1＝隨機）', async () => {
    const { SURGE_PRESETS, surgePresetLabel, surgeCalledText, SURGE_NOTE } = await import('./fwPanelUi');
    expect(SURGE_PRESETS.map(surgePresetLabel)).toEqual(['小魚群・靠岸', '大魚覓食・靠岸', '巨物出沒・外海', '隨機湧現']);
    expect(SURGE_PRESETS.map(p => [p.kind, p.near])).toEqual([[1, 1], [2, 1], [3, 0], [0, -1]]);
    expect(surgeCalledText('大魚覓食', '靠岸', 4.6)).toBe('已叫出：大魚覓食・靠岸，5 秒後開始');
    expect(surgeCalledText('小魚群', '外海', 0.2)).toBe('已叫出：小魚群・外海，1 秒後開始');
    expect(SURGE_NOTE).toBe('5 秒後開始，持續 8 分鐘；只換手動場，不動排程');
  });
  it('一行狀態：天空表演、湧現（手動優先）、搶巨物（沒有就不顯示）', async () => {
    const { skyShowShort, surgeShort, skyDropShort, dockStatusLine } = await import('./fwPanelUi');
    expect(skyShowShort({ bigShow: false, drone: false, single: false, cdLeftMs: 7200 })).toBe('冷卻 8 秒');
    expect(skyShowShort({ bigShow: true, drone: false, single: false, cdLeftMs: 0 })).toBe('煙火大秀中');
    expect(skyShowShort({ bigShow: false, drone: false, single: false, cdLeftMs: 0 })).toBe('煙火可施放');
    expect(surgeShort([], null, 0)).toBe('湧現：無');
    const two = [sg({ id: 1, manual: false }), sg({ id: 2, kind: 1, manual: true, left: 3, max: 10, endAt: 65_000 })];
    expect(surgeShort(two, null, 5_000)).toBe('湧現：手動小魚群 3/10 剩 1:00（另 1 場）');
    expect(surgeShort([sg({ phase: 'warn', startAt: 5_000, endAt: 485_000 })], null, 0)).toMatch(/^湧現：排程大魚覓食 0:05 後開始$/);
    expect(skyDropShort(null, 0)).toBe('');
    expect(dockStatusLine(['冷卻 8 秒', '湧現：無', ''])).toBe('冷卻 8 秒 · 湧現：無');
  });
});

