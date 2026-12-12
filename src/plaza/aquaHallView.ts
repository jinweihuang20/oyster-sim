/**
 * 北側海生館的外觀與展示缸。魚用既有魚模型，只在附近的缸裡慢慢游。
 * 北側沙地的展示板由呼叫端關掉，這裡只畫館。
 */
import * as THREE from 'three';
import { makeFishMesh } from './boats/fishModel';
import { fishLenM } from './boats/fishHoist';
import { HALL, hallList, hallTank, hallTanks, onHallChange, type HallSlot } from './aquaHall';

export type AquaHallView = {
  group: THREE.Group;
  tick: (t: number, x: number, z: number) => void;
  dispose: () => void;
};

const WALL = 0xd8c7a4, ROOF = 0x3d6d78, FLOOR = 0xc9b48a, GLASS = 0x7ec8d4, FRAME = 0x2c4a52;

function labelSprite(text: string) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(18,36,44,.82)';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#f4efe2';
  g.font = 'bold 28px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text.slice(0, 8), 128, 34);
  const tex = new THREE.CanvasTexture(c);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  spr.scale.set(1.6, 0.4, 1);
  return spr;
}

export function makeAquaHall(parent: THREE.Object3D): AquaHallView {
  const group = new THREE.Group();
  group.name = 'plazaAquaHall';
  const w = HALL.x1 - HALL.x0, d = HALL.z1 - HALL.z0;
  const cx = (HALL.x0 + HALL.x1) / 2, cz = (HALL.z0 + HALL.z1) / 2;
  const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), new THREE.MeshLambertMaterial({ color: FLOOR }));
  floor.position.set(cx, 0.04, cz);
  group.add(floor);
  const wallMat = new THREE.MeshLambertMaterial({ color: WALL });
  const wallH = 3.2;
  const addWall = (x: number, z: number, sx: number, sz: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, wallH, sz), wallMat);
    m.position.set(x, wallH / 2, z);
    group.add(m);
  };
  // 東西牆；西側三個門口對準沙地缺口，南側門口朝廣場
  const doorZ = [-17, -44, -62];
  const westBits: [number, number][] = [];
  let cursor = HALL.z0;
  for (const dz of doorZ) {
    westBits.push([cursor, dz - 1.15]);
    cursor = dz + 1.15;
  }
  westBits.push([cursor, HALL.z1]);
  for (const [a, b] of westBits) if (b - a > 0.2) addWall(HALL.x0 + 0.12, (a + b) / 2, 0.24, b - a);
  addWall(HALL.x1 - 0.12, cz, 0.24, d);
  addWall(cx, HALL.z0 + 0.12, w, 0.24);
  const southGap = 1.25;
  addWall(HALL.x0 + (w / 2 - southGap) / 2, HALL.z1 - 0.12, w / 2 - southGap, 0.24);
  addWall(HALL.x1 - (w / 2 - southGap) / 2, HALL.z1 - 0.12, w / 2 - southGap, 0.24);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.18, d + 0.4), new THREE.MeshLambertMaterial({ color: ROOF }));
  roof.position.set(cx, wallH + 0.1, cz);
  group.add(roof);
  const sign = labelSprite('海生館');
  sign.position.set(cx, 2.7, HALL.z1 + 0.2);
  sign.scale.set(2.4, 0.6, 1);
  group.add(sign);

  type TankVis = { slot: number; fish: THREE.Object3D[]; label: THREE.Sprite; water: THREE.Mesh };
  const vis = new Map<number, TankVis>();
  for (const t of hallTanks()) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.35, 2.1), new THREE.MeshLambertMaterial({ color: FRAME }));
    frame.position.set(t.x, 0.78, t.z);
    group.add(frame);
    const water = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 1.05, 1.85),
      new THREE.MeshLambertMaterial({ color: GLASS, transparent: true, opacity: 0.45 }),
    );
    water.position.set(t.x, 0.82, t.z);
    group.add(water);
    const label = labelSprite('空的展示缸');
    label.position.set(t.x, 1.85, t.z);
    group.add(label);
    vis.set(t.slot, { slot: t.slot, fish: [], label, water });
  }

  const clearFish = (v: TankVis) => {
    for (const f of v.fish) f.removeFromParent();
    v.fish = [];
  };
  const paint = () => {
    const by = new Map(hallList().map(s => [s.slot, s]));
    for (const v of vis.values()) {
      const s = by.get(v.slot);
      clearFish(v);
      const text = s ? s.nick : '空的展示缸';
      v.label.removeFromParent();
      const next = labelSprite(text);
      next.position.copy(v.label.position);
      group.add(next);
      v.label = next;
      if (!s) continue;
      const show = s.fish.slice(0, 3);
      show.forEach((f, i) => {
        const mesh = makeFishMesh(f.sp, f.gold);
        if (!mesh) return;
        const len = Math.min(0.7, Math.max(0.22, fishLenM(f.kg) * 0.45));
        mesh.scale.setScalar(len);
        const tank = hallTank(v.slot);
        if (!tank) return;
        mesh.position.set(tank.x, 0.7 + i * 0.12, tank.z);
        group.add(mesh);
        v.fish.push(mesh);
      });
    }
  };
  const off = onHallChange(paint);
  paint();
  parent.add(group);

  return {
    group,
    tick(t, x, z) {
      for (const v of vis.values()) {
        const tank = hallTank(v.slot);
        if (!tank) continue;
        const near = Math.hypot(x - tank.x, z - tank.z) < 14;
        v.fish.forEach((f, i) => {
          f.visible = near;
          if (!near) return;
          f.position.z = tank.z + Math.sin(t * 0.7 + i + v.slot) * 0.45;
          f.rotation.y = Math.sin(t * 0.7 + i) * 0.4;
        });
      }
    },
    dispose() {
      off();
      group.removeFromParent();
      group.traverse(o => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const mat = m.material as THREE.Material | undefined;
        if (mat && 'map' in mat) (mat as THREE.SpriteMaterial).map?.dispose();
        mat?.dispose?.();
      });
    },
  };
}

export function hallSlotTitle(s: HallSlot | null, empty = '空的展示缸') {
  return s ? `${s.nick}的水族` : empty;
}
