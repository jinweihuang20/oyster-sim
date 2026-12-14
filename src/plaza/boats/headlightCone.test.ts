import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { coneAlpha, coneHalfWidth, coneRowD } from './headlightCone';

/** 跟 boatScene 一樣的光錐平面：回傳每個頂點的 z 與 UV v */
function coneVerts() {
  const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); g.translate(0, 0, -0.5);
  const p = g.attributes.position, uv = g.attributes.uv;
  return Array.from({ length: p.count }, (_, i) => ({ z: p.getZ(i), v: uv.getY(i) }));
}

/** 某個幾何 z 實際取樣到的貼圖列（CanvasTexture 預設 flipY＝true：UV v＝1 是畫布最上列） */
function rowAtZ(z: number, height = 128) {
  const vert = coneVerts().find(q => Math.abs(q.z - z) < 1e-6)!;
  return Math.round((1 - vert.v) * (height - 1));
}

describe('船頭燈光錐：船頭附近窄而亮，越往前越寬、越淡', () => {
  it('幾何：z＝0 是船頭（UV v＝0），z＝-1 是最遠端（UV v＝1）', () => {
    const vs = coneVerts();
    expect(vs.filter(q => Math.abs(q.z) < 1e-6).every(q => q.v === 0)).toBe(true);
    expect(vs.filter(q => Math.abs(q.z + 1) < 1e-6).every(q => q.v === 1)).toBe(true);
  });
  it('貼到船頭的那一列比貼到最遠端的那一列窄', () => {
    const bow = coneRowD(rowAtZ(0)), far = coneRowD(rowAtZ(-1));
    expect(bow).toBeCloseTo(0);
    expect(far).toBeCloseTo(1);
    expect(coneHalfWidth(bow)).toBeLessThan(coneHalfWidth(far));
  });
  it('船頭附近比最遠端亮，船頭那一點有淡入不會是硬邊', () => {
    const nearBow = coneAlpha(coneRowD(rowAtZ(0)) + 0.15);
    const nearFar = coneAlpha(0.85);
    expect(nearBow).toBeGreaterThan(nearFar);
    expect(coneAlpha(0)).toBe(0);
    expect(coneAlpha(1)).toBe(0);
  });
  it('亮度往前遞減（略過船頭淡入段）', () => {
    let prev = coneAlpha(0.2);
    for (let d = 0.3; d <= 1.0001; d += 0.1) { const a = coneAlpha(d); expect(a).toBeLessThanOrEqual(prev + 1e-9); prev = a; }
  });
});
