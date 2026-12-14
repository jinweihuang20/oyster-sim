import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

// 遠端坐著 aim／toss（左手托肉往前）時，左腕要比肩（y=0.33）低一截，左臂才會往下斜到腰前，
// 不會像舊值（肘 0.28、腕 0.22）那樣幾乎與肩同高、水平僵直伸出。
const src = readFileSync(new URL('./worldView.ts', import.meta.url), 'utf8');

function aimLeftChain(): number[] {
  const i = src.indexOf("ph === 'aim' || ph === 'toss'");
  expect(i).toBeGreaterThan(0);
  const seg = src.slice(i, i + 900);
  const m = seg.match(/placeArmChain\(r\.rig\.upperL, r\.rig\.lowerL,([^)]*)\)/);
  expect(m).not.toBeNull();
  return m![1].split(',').map(s => Number(s.trim()));
}

describe('遠端 aim 左手托肉姿勢', () => {
  it('左肘、左腕明顯低於肩膀，左臂往下斜', () => {
    const [, shy, , , ely, , , wry] = aimLeftChain();
    expect(shy).toBeCloseTo(0.33, 5);
    expect(ely).toBeLessThanOrEqual(shy - 0.08);
    expect(wry).toBeLessThanOrEqual(ely - 0.06);
  });
  it('左手的蚵跟著左腕', () => {
    const c = aimLeftChain();
    const i = src.indexOf("ph === 'aim' || ph === 'toss'");
    const seg = src.slice(i, i + 900);
    const m = seg.match(/placeHold\(r,([^)]*)\)/)!;
    const h = m[1].split(',').map(s => Number(s.trim()));
    // placeHold(r, kx, ky, kz, ox, oy, oz, showOy)：蚵在左腕下方一點
    expect(Math.abs(h[3] - c[6])).toBeLessThan(0.05);
    expect(h[4]).toBeLessThan(c[7]);
    expect(Math.abs(h[5] - c[8])).toBeLessThan(0.05);
  });
});
