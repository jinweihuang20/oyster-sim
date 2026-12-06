import { describe, it, expect } from 'vitest';
import { OY_KINDS } from './oyKinds';
import { buildOyGeometry, oyMaterials } from './oyModel';
import { FISH_SEG } from '../plaza/boats/fishModel';
import { applyCloudData, cloudInit } from '../core/cloudSync';
import { OY_DEX_KEY } from './oyDex';

describe('蚵仔 3D 模型', () => {
  it('36 種都做得出來：置中、最長邊 1、面數至少跟魚身一樣細', () => {
    const fishBody = FISH_SEG.along * FISH_SEG.around * 2;
    for (const k of OY_KINDS) {
      const g = buildOyGeometry(k.id)!;
      expect(g, k.id).toBeTruthy();
      const tris = g.attributes.position.count / 3;
      expect(tris, k.id).toBeGreaterThan(fishBody * 2);
      expect(g.attributes.color.count).toBe(g.attributes.position.count);
      const bb = g.boundingBox!;
      expect(Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z)).toBeCloseTo(1, 3);
      expect(Math.abs(bb.max.x + bb.min.x)).toBeLessThan(1e-3);
      expect((g.attributes.position.array as Float32Array).every(Number.isFinite)).toBe(true);
      expect(g.groups.length).toBeGreaterThanOrEqual(1);
      g.dispose();
    }
  });
  it('有表情的品種會多出五官（第 2 組幾何）；手機省電版面數比較少', () => {
    const face = buildOyGeometry('grumpy')!, plain = buildOyGeometry('plain')!, lo = buildOyGeometry('grumpy', true)!;
    expect(face.groups.length).toBe(2);
    expect(plain.groups.length).toBe(1);
    expect(lo.attributes.position.count).toBeLessThan(face.attributes.position.count * 0.6);
  });
  it('剪影形狀各不同：愛心、台灣、方塊、夾腳拖的長寬比不一樣', () => {
    const ar = (id: string) => { const b = buildOyGeometry(id)!.boundingBox!; return (b.max.z - b.min.z) / (b.max.x - b.min.x); };
    expect(ar('taiwan')).toBeGreaterThan(1.6);
    expect(ar('flipflop')).toBeGreaterThan(1.6);
    expect(ar('square')).toBeGreaterThan(0.8); expect(ar('square')).toBeLessThan(1.1);
    expect(ar('plain')).toBeLessThan(0.8);
  });
  it('材質：霓虹不吃光、玻璃半透明', () => {
    expect(oyMaterials('neon')[0].type).toBe('MeshBasicMaterial');
    const g = oyMaterials('glass')[0];
    expect(g.transparent).toBe(true); expect(g.opacity).toBeLessThan(1);
  });
});

describe('雲端存檔：蚵仔圖鑑合併不覆蓋', () => {
  it('套用雲端時，本機有、雲端沒有的品種留著；次數取大', () => {
    const raw: Record<string, string> = { [OY_DEX_KEY]: JSON.stringify({ plain: { n: 9, g: 20, at: 100 }, heart: { n: 1, g: 14, at: 50 } }) };
    const ls = { getItem: (k: string) => raw[k] ?? null, setItem: (k: string, v: string) => { raw[k] = v; } };
    cloudInit('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', ls);
    applyCloudData({ [OY_DEX_KEY]: JSON.stringify({ plain: { n: 3, g: 30, at: 200 }, king: { n: 1, g: 70, at: 10 } }) }, 5, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    const d = JSON.parse(raw[OY_DEX_KEY]);
    expect(d.plain).toEqual({ n: 9, g: 30, at: 100 });
    expect(d.heart.n).toBe(1); expect(d.king.n).toBe(1);
  });
});
