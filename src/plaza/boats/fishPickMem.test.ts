import { describe, it, expect } from 'vitest';
import { FISH_PICK_DEF, FISH_PICK_KEY, fishPickSnapshot, loadFishPick, parseFishPick, saveFishPick } from './fishPickMem';

function memStore(init: Record<string, string> = {}) {
  const m = { ...init };
  return {
    getItem: (k: string) => (k in m ? m[k] : null),
    setItem: (k: string, v: string) => { m[k] = v; },
    data: m,
  };
}

describe('fishPickMem：記住上次釣竿／餌', () => {
  it('預設＝垂釣竿＋蚵仔肉／米諾', () => {
    expect(loadFishPick(null)).toEqual(FISH_PICK_DEF);
    expect(loadFishPick(memStore())).toEqual(FISH_PICK_DEF);
  });

  it('存了再讀回來；float／lure 各自記，切竿不丟', () => {
    const st = memStore();
    saveFishPick(st, { rod: 'lure', float: 'worm', lure: 'stickbait' });
    expect(st.data[FISH_PICK_KEY]).toContain('stickbait');
    expect(loadFishPick(st)).toEqual({ rod: 'lure', float: 'worm', lure: 'stickbait' });
  });

  it('壞欄位用預設補；整包壞掉當沒存', () => {
    expect(parseFishPick({ rod: 'lure', float: 'nope', lure: 'jig' })).toEqual({ rod: 'lure', float: 'oyster', lure: 'jig' });
    expect(parseFishPick({ rod: 'boat', float: 'shrimp', lure: 'minnow' })).toEqual({ rod: 'float', float: 'shrimp', lure: 'minnow' });
    expect(parseFishPick(null)).toBeNull();
    expect(parseFishPick('x')).toBeNull();
    const st = memStore({ [FISH_PICK_KEY]: '{not json' });
    expect(loadFishPick(st)).toEqual(FISH_PICK_DEF);
  });

  it('snapshot 從目前選取組出可存物件', () => {
    expect(fishPickSnapshot('lure', { float: 'squid', lure: 'egi' })).toEqual({ rod: 'lure', float: 'squid', lure: 'egi' });
  });
});
