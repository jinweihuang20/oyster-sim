import { test, expect } from 'vitest';
import * as THREE from 'three';
import { makeAma, dressYardNpc } from './npc';
const ctx: any = new Proxy({}, { get: (_t, k) => k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => {}, set: () => true });
(globalThis as any).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
test('CR-46：工寮 NPC 低面數，每位（含板凳）不超過約 2k 面，烘焙後仍可換裝', () => {
  const D = { skin: 0xe8bc98, mat: (c: number, o?: any) => new THREE.MeshLambertMaterial({ color: c, ...(o || {}) }), mesh: (g: THREE.BufferGeometry, m: THREE.Material, p?: [number, number, number], parent?: THREE.Object3D) => { const x = new THREE.Mesh(g, m); if (p) x.position.set(...p); parent?.add(x); return x; } };
  const tris = (o: THREE.Object3D) => { let t = 0; const per: Record<string, number> = {}; o.traverseVisible(m => { const mm = m as THREE.Mesh; if (!mm.isMesh || !mm.layers.mask) return; const g = mm.geometry; const c = (g.index ? g.index.count : g.attributes.position.count) / 3; t += c; per[mm.name || '?'] = (per[mm.name || '?'] || 0) + c; }); return [t, per]; };
  for (const look of ['ama', 'ama2', 'agong', 'dajie', 'fisher'] as const) {
    const n = makeAma(0x3a9a6a, 0x444444, D as any);
    dressYardNpc(n, look, 0x444444, [0xc84a5a, 0x4a8ac8, 0xe8c050], D as any);
    const [t] = tris(n.g) as [number, unknown];
    expect(t, look).toBeGreaterThan(500);
    expect(t, look).toBeLessThan(2000);
  }
});
