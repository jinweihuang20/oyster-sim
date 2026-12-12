/** 外海跳傘的飛機與傘（視覺）。位置由 chuteLogic 算。 */
import * as THREE from 'three';
import { planeAt, type ChuteSt } from './chuteLogic';

export type ChuteView = {
  group: THREE.Group;
  tick: (nowMs: number, bodies: readonly { id: string; s: ChuteSt }[]) => void;
  dispose: () => void;
};

function canopyMesh() {
  const g = new THREE.Group();
  const cloth = new THREE.Mesh(
    new THREE.SphereGeometry(1.7, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.52),
    new THREE.MeshLambertMaterial({ color: 0xf2c14b, side: THREE.DoubleSide, flatShading: true }),
  );
  cloth.rotation.x = Math.PI;
  cloth.position.y = 2.35;
  g.add(cloth);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xf4efe2 });
  const pts: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    pts.push(Math.cos(a) * 1.35, 2.15, Math.sin(a) * 1.35, Math.cos(a) * 0.22, 0.95, Math.sin(a) * 0.22);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.add(new THREE.LineSegments(geo, lineMat));
  g.visible = false;
  return g;
}

function planeMesh() {
  const g = new THREE.Group();
  const body = new THREE.MeshLambertMaterial({ color: 0xf4f1e6, flatShading: true });
  const trim = new THREE.MeshLambertMaterial({ color: 0xc45c3e, flatShading: true });
  const fuse = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.85, 4.6), body);
  g.add(fuse);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.12, 1.15), body);
  wing.position.y = 0.15;
  g.add(wing);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 0.55), trim);
  tail.position.set(0, 0.2, 2.05);
  g.add(tail);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.85, 0.7), trim);
  fin.position.set(0, 0.55, 2.05);
  g.add(fin);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.7, 6), trim);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -2.55;
  g.add(nose);
  const prop = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.12), new THREE.MeshLambertMaterial({ color: 0x2c3338 }));
  prop.position.z = -2.95;
  g.add(prop);
  g.userData.prop = prop;
  return g;
}

export function makeChuteView(parent: THREE.Object3D): ChuteView {
  const group = new THREE.Group();
  group.name = 'plazaChute';
  const plane = planeMesh();
  group.add(plane);
  const cans = new Map<string, THREE.Group>();
  parent.add(group);
  return {
    group,
    tick(nowMs, bodies) {
      const p = planeAt(nowMs);
      plane.position.set(p.x, p.y, p.z);
      plane.rotation.y = p.h;
      const prop = plane.userData.prop as THREE.Mesh;
      prop.rotation.z = (nowMs / 1000) * 28;
      const seen = new Set<string>();
      for (const b of bodies) {
        seen.add(b.id);
        let can = cans.get(b.id);
        if (!can) { can = canopyMesh(); cans.set(b.id, can); group.add(can); }
        can.visible = b.s.open;
        can.position.set(b.s.x, b.s.y, b.s.z);
        can.rotation.y = b.s.h;
      }
      for (const [id, can] of cans) if (!seen.has(id)) { can.removeFromParent(); cans.delete(id); }
    },
    dispose() {
      group.removeFromParent();
      group.traverse(o => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach(x => x.dispose());
        else mat?.dispose?.();
      });
    },
  };
}
