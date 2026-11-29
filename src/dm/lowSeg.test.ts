import { test, expect } from 'vitest';
import * as THREE from 'three';
import { makePlayerAvatar } from './character';
import { makeMeshHelpers } from './mesh';
import { rboxSegCap } from '../core/geo';

const tris = (o: THREE.Object3D) => { let n = 0; o.traverse(m => { const g = (m as THREE.Mesh).geometry as THREE.BufferGeometry | undefined; if ((m as THREE.Mesh).isMesh && g) n += (g.index ? g.index.count : g.attributes.position.count) / 3; }); return n; };

test('CR-46：遠端角色低段數圓角，面數約少一半以上；本機角色不受影響', () => {
  const mk = (low: boolean) => { const { M, add } = makeMeshHelpers(new THREE.Scene(), true); return makePlayerAvatar({ shirt: 0x3a7ab8, hair: 0x222222, pants: 0x2a2a40 }, M, add, true, false, low); };
  const hi = mk(false), lo = mk(true);
  const th = tris(hi.outer), tl = tris(lo.outer);
  expect(lo.outer.userData.lowSeg).toBe(true);
  expect(tl).toBeLessThan(th * 0.55);
  expect(rboxSegCap()).toBe(99);
  const hi2 = mk(false);
  expect(tris(hi2.outer)).toBe(th);
});
