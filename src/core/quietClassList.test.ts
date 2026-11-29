import { test, expect } from 'vitest';

test('CR-46：class 沒變就不呼叫原生 add／remove（不產生 DOM 變動）；有變照常生效', async () => {
  let writes = 0;
  class FakeList {
    s = new Set<string>(['a', 'b']);
    contains(t: string) { return this.s.has(t); }
    add(...t: string[]) { writes++; t.forEach(x => this.s.add(x)); }
    remove(...t: string[]) { writes++; t.forEach(x => this.s.delete(x)); }
  }
  (globalThis as any).DOMTokenList = FakeList;
  const { installQuietClassList } = await import('./quietClassList');
  installQuietClassList();
  const l = new FakeList();
  l.add('a'); l.remove('zz'); l.add('a', 'b');
  expect(writes).toBe(0);
  l.add('a', 'c'); l.remove('zz', 'a');
  expect(writes).toBe(2);
  expect([...l.s].sort()).toEqual(['b', 'c']);
  delete (globalThis as any).DOMTokenList;
});
