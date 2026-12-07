import { test, expect } from 'vitest';
import * as THREE from 'three';
import { tickTpCamOcclude, clearTpCamOcclude } from './tpCamOcclude';

function setup() {
  clearTpCamOcclude();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 50);
  camera.position.set(0, 1, 5);
  camera.updateMatrixWorld();
  const focus = new THREE.Vector3(0, 1, 0);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, opacity: 1 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2, 0.2), mat);
  mesh.position.set(0, 1, 2.5);
  scene.add(mesh);
  return { scene, camera, focus, mesh };
}

function opacityOf(mesh: THREE.Mesh) {
  const m = mesh.material as THREE.MeshBasicMaterial;
  return m.opacity;
}

test('切換視角 snap 時，擋到的牆立刻半透明，不會慢慢淡', () => {
  const { scene, camera, focus, mesh } = setup();
  tickTpCamOcclude(1 / 60, scene, camera, focus, true, true);
  expect(opacityOf(mesh)).toBeCloseTo(0.2, 5);
  clearTpCamOcclude();
});

test('沒有 snap 時，第一幀只淡一點', () => {
  const { scene, camera, focus, mesh } = setup();
  tickTpCamOcclude(1 / 60, scene, camera, focus, true, false);
  expect(opacityOf(mesh)).toBeGreaterThan(0.8);
  expect(opacityOf(mesh)).toBeLessThan(1);
  clearTpCamOcclude();
});

test('snap 關閉時立刻恢復不透明', () => {
  const { scene, camera, focus, mesh } = setup();
  tickTpCamOcclude(1 / 60, scene, camera, focus, true, true);
  expect(opacityOf(mesh)).toBeCloseTo(0.2, 5);
  tickTpCamOcclude(1 / 60, scene, camera, focus, false, true);
  expect(opacityOf(mesh)).toBe(1);
  clearTpCamOcclude();
});

test('廣場開啟時也掃 plazaSea（碼頭／步道），釣魚第三人稱才透得過場景', () => {
  clearTpCamOcclude();
  const scene = new THREE.Scene();
  const plaza = new THREE.Group(); plaza.name = 'plazaWorld'; scene.add(plaza);
  const sea = new THREE.Group(); sea.name = 'plazaSea'; scene.add(sea);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 50);
  camera.position.set(0, 1.5, 5);
  camera.updateMatrixWorld();
  const focus = new THREE.Vector3(0, 1, 0);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2, 0.2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  mesh.name = 'plazaDock';
  mesh.position.set(0, 1, 2.5);
  sea.add(mesh);
  scene.updateMatrixWorld(true);
  tickTpCamOcclude(1 / 60, scene, camera, focus, true, true);
  expect(opacityOf(mesh)).toBeCloseTo(0.2, 5);
  clearTpCamOcclude();
});

test('CR-46：大型合併網格（上千面）走分塊射線，擋在中間一樣會淡化；旁邊的不會', () => {
  clearTpCamOcclude();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 50);
  camera.position.set(0, 1, 5);
  camera.updateMatrixWorld();
  const focus = new THREE.Vector3(0, 1, 0);
  const big = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2, 40, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
  big.position.set(0, 1, 2.5);
  const side = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2, 40, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
  side.position.set(6, 1, 2.5);
  scene.add(big, side);
  scene.updateMatrixWorld(true);
  tickTpCamOcclude(1 / 60, scene, camera, focus, true, true);
  expect(opacityOf(big)).toBeCloseTo(0.2, 5);
  expect(opacityOf(side)).toBe(1);
  clearTpCamOcclude();
});

test('CR-46：隱藏的、蒙皮角色、標記略過的物件不參與透視（也不做射線）', () => {
  const { scene, camera, focus, mesh } = setup();
  mesh.visible = false;
  const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(1.2, 2, 0.2), new THREE.MeshBasicMaterial());
  skinned.position.set(0, 1, 3);
  let called = 0; skinned.raycast = () => { called++; };
  scene.add(skinned);
  scene.updateMatrixWorld(true);
  tickTpCamOcclude(1 / 60, scene, camera, focus, true, true);
  expect(called).toBe(0);
  expect(opacityOf(mesh)).toBe(1);
  clearTpCamOcclude();
});

test('CR-46：大型網格只測目前 drawRange 內的三角形（分棟裁剪掉的那段不會被淡化）', () => {
  clearTpCamOcclude();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 50);
  camera.position.set(0, 1, 5);
  camera.updateMatrixWorld();
  const focus = new THREE.Vector3(0, 1, 0);
  const geo = new THREE.PlaneGeometry(1.5, 2, 40, 40);
  const big = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
  big.position.set(0, 1, 2.5);
  scene.add(big);
  scene.updateMatrixWorld(true);
  geo.setDrawRange(0, 0);
  tickTpCamOcclude(1 / 60, scene, camera, focus, true, true);
  expect(opacityOf(big)).toBe(1);
  geo.setDrawRange(0, Infinity);
  tickTpCamOcclude(1 / 60, scene, camera, focus, true, true);
  expect(opacityOf(big)).toBeCloseTo(0.2, 5);
  clearTpCamOcclude();
});

test('廣場開著時只掃 plazaWorld／plazaSea：掛在 scene 根下（旁邊）的物件不會淡', () => {
  clearTpCamOcclude();
  const scene = new THREE.Scene();
  const plaza = new THREE.Group(); plaza.name = 'plazaWorld'; scene.add(plaza);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 50);
  camera.position.set(0, 1, 5);
  camera.updateMatrixWorld();
  const focus = new THREE.Vector3(0, 1, 0);
  const inside = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2, 0.2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  inside.position.set(0, 1, 2.5);
  plaza.add(inside);
  const beside = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2, 0.2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  beside.position.set(0, 1, 2.5);
  scene.add(beside);
  scene.updateMatrixWorld(true);
  tickTpCamOcclude(1 / 60, scene, camera, focus, true, true);
  expect(opacityOf(inside)).toBeCloseTo(0.2, 5);
  expect(opacityOf(beside)).toBe(1);
  clearTpCamOcclude();
});

test('淡化會複製材質，同一個共用材質的另一個網格不會變透明', () => {
  clearTpCamOcclude();
  const scene = new THREE.Scene();
  const plaza = new THREE.Group(); plaza.name = 'plazaWorld'; scene.add(plaza);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 50);
  camera.position.set(0, 1, 5);
  camera.updateMatrixWorld();
  const focus = new THREE.Vector3(0, 1, 0);
  const shared = new THREE.MeshBasicMaterial({ color: 0xffffff, opacity: 1 });
  const hit = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2, 0.2), shared);
  hit.position.set(0, 1, 2.5);
  const other = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2, 0.2), shared);
  other.position.set(8, 1, 2.5);
  plaza.add(hit, other);
  scene.updateMatrixWorld(true);
  tickTpCamOcclude(1 / 60, scene, camera, focus, true, true);
  expect(opacityOf(hit)).toBeCloseTo(0.2, 5);
  expect(hit.material).not.toBe(shared);
  expect(other.material).toBe(shared);
  expect(shared.opacity).toBe(1);
  clearTpCamOcclude();
});
