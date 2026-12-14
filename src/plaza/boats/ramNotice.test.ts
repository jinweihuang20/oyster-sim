import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ramNotice } from './ramNotice';

describe('撞船提示：同一次撞船自己只看到一則', () => {
  it('被別人撞下水', () => {
    expect(ramNotice('b', '阿明', ['me', 'x'], 'me')?.text).toBe('被 阿明 撞下水了！游回岸邊或等人救');
    expect(ramNotice('b', '', ['me'], 'me')?.text).toBe('被 別人 撞下水了！游回岸邊或等人救');
  });
  it('自己撞人、對方落水', () => {
    expect(ramNotice('me', '我', ['x', 'y'], 'me')?.text).toBe('撞翻了！2 人落水');
  });
  it('自己撞人又自己掉下去：合成一則，兩邊資訊都在（以前兩則會互相蓋掉）', () => {
    expect(ramNotice('me', '我', ['me'], 'me')?.text).toBe('撞太猛，自己也掉下去了！');
    expect(ramNotice('me', '我', ['me', 'x'], 'me')?.text).toBe('撞翻了！1 人落水，撞太猛自己也掉下去了！');
  });
  it('跟自己無關不提示', () => {
    expect(ramNotice('b', '阿明', ['x'], 'me')).toBeNull();
    expect(ramNotice('me', '我', [], 'me')).toBeNull();
  });
  it('plazaBoats 的 onRam 只呼叫一次 toast（經過 ramNotice）', () => {
    const src = readFileSync(new URL('./plazaBoats.ts', import.meta.url), 'utf8');
    const fn = src.slice(src.indexOf('function onRam('), src.indexOf('function onRescued('));
    expect(fn.match(/\btoast\(/g) ?? []).toHaveLength(1);
    expect(fn).toContain('ramNotice(');
  });
});
