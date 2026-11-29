import { test, expect } from 'vitest';
import * as THREE from 'three';
import { weldSoup } from './weld';
import { rbox } from '../core/geo';

test('圓角方塊焊接：三角形與每個角的位置／法線不變，頂點大幅減少', () => {
  const soup = rbox(0.3, 0.5, 0.2);
  expect(soup.index).toBeNull();
  const w = weldSoup(soup, true);
  const n = soup.getAttribute('position').count;
  expect(w.index!.count).toBe(n);
  expect(w.getAttribute('position').count).toBeLessThan(n / 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const P = w.getAttribute('position'), N = w.getAttribute('normal'), I = w.index!;
  for (let i = 0; i < n; i++) {
    const j = I.getX(i);
    a.fromBufferAttribute(soup.getAttribute('position'), i); b.fromBufferAttribute(P, j);
    expect(a.distanceTo(b)).toBeLessThan(1e-4);
    a.fromBufferAttribute(soup.getAttribute('normal'), i); b.fromBufferAttribute(N, j);
    expect(a.distanceTo(b)).toBeLessThan(1e-4);
  }
});
