import { describe, it, expect } from 'vitest';
import { FISH_MOUSE_IDLE, fishMouseStep, fishMouseCanAct, type FishMouseCtx } from './fishMouse';

const ok: FishMouseCtx = { phase: 'idle', replay: false, panel: false, locked: true, onLockTarget: true };
const run = (evs: Array<[Parameters<typeof fishMouseStep>[1], Partial<FishMouseCtx>?]>) => {
  let s = FISH_MOUSE_IDLE; const out: Array<string | null> = [];
  for (const [e, c] of evs) { const r = fishMouseStep(s, e, { ...ok, ...c }); s = r.state; out.push(r.act); }
  return { s, out };
};

describe('fishMouse 滑鼠釣魚', () => {
  it('待機：左鍵按下蓄力、放開拋竿', () => {
    const r = run([[{ kind: 'down', button: 0 }], [{ kind: 'up', button: 0 }]]);
    expect(r.out).toEqual(['charge', 'release']);
    expect(r.s.held).toBeNull();
  });
  it('拋出去之後：左鍵按住收線、放開停', () => {
    for (const phase of ['wait', 'nibble', 'hook', 'fight']) {
      const r = run([[{ kind: 'down', button: 0 }, { phase }], [{ kind: 'up', button: 0 }, { phase }]]);
      expect(r.out).toEqual(['reelDown', 'reelUp']);
    }
  });
  it('右鍵＝抽竿，左鍵按住時也能抽；放開右鍵不影響收線', () => {
    const r = run([[{ kind: 'down', button: 0 }, { phase: 'wait' }], [{ kind: 'down', button: 2 }, { phase: 'wait' }], [{ kind: 'up', button: 2 }, { phase: 'wait' }], [{ kind: 'up', button: 0 }, { phase: 'wait' }]]);
    expect(r.out).toEqual(['reelDown', 'jerk', null, 'reelUp']);
  });
  it('按住左鍵蓄力時滑鼠移動（轉鏡頭）不影響：只看按鍵，沒有 move 事件也不取消', () => {
    // 動作只由 down／up 決定；中間不管轉了多少鏡頭，放開一定拋
    const r = run([[{ kind: 'down', button: 0 }], [{ kind: 'up', button: 0 }]]);
    expect(r.out[1]).toBe('release');
  });
  it('純轉鏡頭（沒按鍵）、中鍵、沒鎖游標、不在釣魚、回放、面板開著都不會有動作', () => {
    expect(run([[{ kind: 'up', button: 0 }]]).out).toEqual([null]);
    expect(run([[{ kind: 'down', button: 1 }]]).out).toEqual([null]);
    expect(run([[{ kind: 'down', button: 0 }, { locked: false }]]).out).toEqual([null]);
    expect(run([[{ kind: 'down', button: 2 }, { locked: false }]]).out).toEqual([null]);
    expect(run([[{ kind: 'down', button: 0 }, { phase: 'off' }]]).out).toEqual([null]);
    expect(run([[{ kind: 'down', button: 0 }, { replay: true }]]).out).toEqual([null]);
    expect(run([[{ kind: 'down', button: 2 }, { panel: true }]]).out).toEqual([null]);
    expect(run([[{ kind: 'down', button: 0 }, { onLockTarget: false }]]).out).toEqual([null]);
  });
  it('點一下鎖游標那下不算：沒鎖時按下沒動作，之後鎖上放開也不會拋', () => {
    const r = run([[{ kind: 'down', button: 0 }, { locked: false }], [{ kind: 'up', button: 0 }]]);
    expect(r.out).toEqual([null, null]);
  });
  it('蓄力中途面板開了、游標解鎖：放開仍會收尾；失焦（cancel）也會放掉', () => {
    expect(run([[{ kind: 'down', button: 0 }], [{ kind: 'up', button: 0 }, { panel: true, locked: false, phase: 'off' }]]).out).toEqual(['charge', 'release']);
    expect(run([[{ kind: 'down', button: 0 }], [{ kind: 'cancel' }]]).out).toEqual(['charge', 'release']);
    expect(run([[{ kind: 'down', button: 0 }, { phase: 'fight' }], [{ kind: 'cancel' }]]).out).toEqual(['reelDown', 'reelUp']);
  });
  it('已按住左鍵時重複按下不會再觸發（例如另一個左鍵事件）', () => {
    const r = run([[{ kind: 'down', button: 0 }], [{ kind: 'down', button: 0 }], [{ kind: 'up', button: 0 }]]);
    expect(r.out).toEqual(['charge', null, 'release']);
  });
  it('fishMouseCanAct', () => { expect(fishMouseCanAct(ok)).toBe(true); expect(fishMouseCanAct({ ...ok, phase: 'off' })).toBe(false); });
});
