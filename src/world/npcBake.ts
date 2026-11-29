import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * 工寮 NPC 合併：把一組會一起動的小方塊（模板，不掛場景）依各自材質色烘成
 * 一塊頂點色 mesh，掛在原本的關節 group 下。換色／換髮型時改模板再重烘即可。
 */
const _m = new THREE.Matrix4();
const _c = new THREE.Color();

function collect(o: THREE.Object3D, rel: THREE.Matrix4, out: THREE.BufferGeometry[]) {
  for (const ch of o.children) {
    if (!ch.visible) continue;
    ch.updateMatrix();
    const m = new THREE.Matrix4().multiplyMatrices(rel, ch.matrix);
    const mesh = ch as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      const keep = new THREE.BufferGeometry();
      keep.setAttribute('position', g.getAttribute('position'));
      const nrm = g.getAttribute('normal');
      if (nrm) keep.setAttribute('normal', nrm);
      g = keep;
      g.applyMatrix4(m);
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshLambertMaterial;
      _c.copy(mat?.color ?? _c.setHex(0xffffff));
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      out.push(g);
    }
    if (ch.children.length) collect(ch, m, out);
  }
}

/** 依 sources（各自相對 owner 的根，自身 transform 視為單位）重烘 owner.userData[key] */
export function bakeParts(
  owner: THREE.Object3D,
  key: string,
  sources: (THREE.Object3D | undefined)[],
  makeMat: () => THREE.Material,
) {
  const geos: THREE.BufferGeometry[] = [];
  for (const s of sources) if (s) collect(s, _m.identity().clone(), geos);
  let mesh = owner.userData[key] as THREE.Mesh | undefined;
  const merged = geos.length ? mergeGeometries(geos, false) : null;
  for (const g of geos) g.dispose();
  if (!mesh) {
    mesh = new THREE.Mesh(merged ?? new THREE.BufferGeometry(), makeMat());
    mesh.castShadow = true;
    mesh.userData.npcBaked = 1;
    owner.add(mesh);
    owner.userData[key] = mesh;
  } else {
    mesh.geometry.dispose();
    mesh.geometry = merged ?? new THREE.BufferGeometry();
  }
  mesh.visible = !!merged;
  mesh.geometry.computeBoundingSphere();
  return mesh;
}
