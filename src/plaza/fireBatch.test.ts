import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { makeCharcoalFire } from './fireFx';
import { CharcoalFireBatch } from './fireBatch';

const grillFire = (seed: number) => makeCharcoalFire({
  width: 1.05, depth: 1.05, lowDetail: true, flames: false, sparks: false, smoke: 0.6, flat: true,
  pulseSpeed: 0.32, chunks: 26, hotRatio: 0.72, withLight: false, seed,
});

function frustumAt(x: number) {
  const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
  cam.position.set(x, 2, 6); cam.lookAt(x, 0.3, 0); cam.updateMatrixWorld();
  return new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
}

describe('CharcoalFireBatch', () => {
  it('幾台烤爐合成 4 包；各台燒紅程度各自；看不到的那台不抄', () => {
    const root = new THREE.Group();
    const fires = [grillFire(1), grillFire(2)];
    fires[0].group.position.set(0, 0.3, 0);
    fires[1].group.position.set(40, 0.3, 0);
    for (const f of fires) root.add(f.group);
    root.updateMatrixWorld(true);
    const batch = new CharcoalFireBatch(root);
    for (const f of fires) expect(batch.add(f)).toBe(true);
    // 原本的零件不畫
    for (const f of fires) expect(f.parts!.bed.visible).toBe(false);
    fires[0].tick(1.0, 1 / 60);
    fires[1].tick(2.3, 1 / 60);
    const all = new THREE.Frustum(); // 預設 6 個平面都是 x ≥ 0 的半空間：兩台都算在裡面
    batch.flush(all);
    const ims = batch.group.children as THREE.InstancedMesh[];
    expect(ims.length).toBe(4);
    const bed = ims[0];
    expect(bed.count).toBe(2);
    const coal = ims[1];
    const p0 = fires[0].parts!, p1 = fires[1].parts!;
    const n0 = (p0.coldIM?.count ?? 0) + (p0.hotIM?.count ?? 0);
    expect(coal.count).toBe(n0 + (p1.coldIM?.count ?? 0) + (p1.hotIM?.count ?? 0));
    // 熱炭的自發光：每台用自己那一刻的值
    const ea = coal.geometry.getAttribute('iEmis').array as Float32Array;
    const e0 = p0.hotMat.emissive.clone().multiplyScalar(p0.hotMat.emissiveIntensity);
    const e1 = p1.hotMat.emissive.clone().multiplyScalar(p1.hotMat.emissiveIntensity);
    const lastHot0 = n0 - 1, lastHot1 = coal.count - 1;
    expect(ea[lastHot0 * 3]).toBeCloseTo(e0.r);
    expect(ea[lastHot1 * 3 + 1]).toBeCloseTo(e1.g);
    expect(e0.g).not.toBeCloseTo(e1.g);
    // 只看得到第一台
    fires[0].tick(1.1, 1 / 60);
    batch.flush(frustumAt(0));
    expect(bed.count).toBe(1);
    expect(coal.count).toBe(n0);
    // 被藏（遠距 A 段）
    fires[0].group.visible = false;
    fires[0].tick(1.2, 1 / 60);
    batch.flush(frustumAt(0));
    expect(bed.visible).toBe(false);
    batch.remove(fires[1]);
    batch.dispose();
    for (const f of fires) f.dispose();
  });
});
