import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { PileShellBatch } from './pileBatch';

function makePile(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, n: number) {
  const g = new THREE.Group();
  g.position.set(x, 0, 0);
  const im = new THREE.InstancedMesh(geo, mat, n);
  for (let i = 0; i < n; i++) im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 0.1, 0, 0));
  im.setColorAt(0, new THREE.Color(1, 0, 0));
  g.add(im);
  return { g, im };
}

describe('PileShellBatch', () => {
  it('合成一包、各座數量照舊，藏起來或不在視錐就不抄', () => {
    const root = new THREE.Group();
    const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const mat = new THREE.MeshLambertMaterial();
    const a = makePile(geo, mat, 0, 5), b = makePile(geo, mat, 30, 7);
    root.add(a.g, b.g);
    const batch = new PileShellBatch(root);
    batch.add(a.g); batch.add(b.g);
    // 原本那份不畫，但留著給射線
    expect(a.im.visible).toBe(false);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 5, 0), new THREE.Vector3(0, -1, 0));
    expect(ray.intersectObject(a.g, true).length).toBeGreaterThan(0);
    batch.sync(null);
    const im = batch.group.children[0] as THREE.InstancedMesh;
    expect(batch.group.children.length).toBe(1);
    expect(im.count).toBe(12);
    // 第 7 個（第二座第 2 顆）位置＝第二座原點 + 0.1
    const m = new THREE.Matrix4(); im.getMatrixAt(6, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBeCloseTo(30.1);
    b.g.visible = false;
    batch.sync(null);
    expect(im.count).toBe(5);
    b.g.visible = true;
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    cam.position.set(0, 3, 8); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    batch.sync(fr);
    expect(im.count).toBe(5);
    batch.remove(a.g);
    batch.sync(null);
    expect((batch.group.children[0] as THREE.InstancedMesh).count).toBe(7);
  });
});
