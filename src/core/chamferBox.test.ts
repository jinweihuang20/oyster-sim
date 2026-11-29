import { test, expect } from 'vitest';
import * as THREE from 'three';
import { chamferBox, rbox, withRboxSegCap, rboxSegCap } from './geo';

test('斜角方塊：44 面、外形尺寸正確、法線朝外、UV 在 0..1', () => {
  const g = chamferBox(0.38, 0.48, 0.22, 0.03);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  expect(p.count / 3).toBe(44);
  g.computeBoundingBox();
  const s = new THREE.Vector3(); g.boundingBox!.getSize(s);
  expect(s.x).toBeCloseTo(0.38); expect(s.y).toBeCloseTo(0.48); expect(s.z).toBeCloseTo(0.22);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    const fn = b.clone().sub(a).cross(c.clone().sub(a));
    const ctr = a.clone().add(b).add(c);
    expect(fn.dot(ctr)).toBeGreaterThan(0); // 繞序朝外
  }
  for (let i = 0; i < n.count; i++) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(n, i);
    expect(b.dot(a)).toBeGreaterThan(0);
    expect(uv.getX(i)).toBeGreaterThanOrEqual(-1e-6); expect(uv.getX(i)).toBeLessThanOrEqual(1 + 1e-6);
    expect(uv.getY(i)).toBeGreaterThanOrEqual(-1e-6); expect(uv.getY(i)).toBeLessThanOrEqual(1 + 1e-6);
  }
});

test('rbox 低段數模式：大塊斜角 44 面、小零件純方塊 12 面；離開後恢復圓角', () => {
  const tri = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  withRboxSegCap(1, () => {
    expect(tri(rbox(0.38, 0.48, 0.22))).toBe(44);
    expect(tri(rbox(0.145, 0.03, 0.24))).toBe(12); // 鞋底
    expect(tri(rbox(0.05, 0.05, 0.006))).toBe(12); // 眼睛
  });
  expect(rboxSegCap()).toBe(99);
  expect(tri(rbox(0.38, 0.48, 0.22))).toBe(300);
});
