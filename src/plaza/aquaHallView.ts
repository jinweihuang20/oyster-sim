/**
 * 北側水族館的外觀與展示缸。
 * 空缸、已有人使用、缸裡有沒有魚，在走近查看之前就分得出來。
 * 魚用既有模型，只在附近的缸裡慢慢游，當作查看前的預覽。
 */
import * as THREE from 'three';
import { makeFishMesh } from './boats/fishModel';
import { fishLenM } from './boats/fishHoist';
import { HALL, HALL_GATES, hallList, hallMyKey, hallTank, hallTanks, onHallChange, type HallSlot } from './aquaHall';

export type AquaHallView = {
  group: THREE.Group;
  tick: (t: number, x: number, z: number) => void;
  dispose: () => void;
};

const WALL = 0x4e676c, PLINTH = 0x2a3d42, FLOOR = 0xe2d5bc, RUNNER = 0x7a5c45, TRIM = 0xe4d3a8;
const FRAME = 0x1b2c31, WATER = 0x3d97a0, GLASS = 0xe7f6f7, SAND = 0xd7c49a, ROOF = 0x24363c;
const HOOD = 0x1a282c, LAMP = 0xfff6e4, POST = 0x31474c;

type PlateTone = 'empty' | 'used' | 'mine';

function plateTexture(title: string, sub: string, tone: PlateTone) {
  const c = document.createElement('canvas');
  c.width = 320; c.height = 96;
  const g = c.getContext('2d')!;
  const bg = tone === 'empty' ? '#f4efe4' : tone === 'mine' ? '#1d5a4c' : '#17343a';
  const fg = tone === 'empty' ? '#24343a' : '#f7f2e8';
  const subc = tone === 'empty' ? '#5c6870' : '#d7e6e1';
  g.fillStyle = bg;
  g.fillRect(0, 0, 320, 96);
  g.strokeStyle = tone === 'empty' ? '#cbb892' : '#e4d3a8';
  g.lineWidth = 3;
  g.strokeRect(6, 6, 308, 84);
  g.fillStyle = fg;
  g.font = 'bold 28px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(title.slice(0, 8), 160, sub ? 36 : 48);
  if (sub) {
    g.fillStyle = subc;
    g.font = '600 18px sans-serif';
    g.fillText(sub.slice(0, 14), 160, 68);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 釘在缸正面的名牌，字朝長廊，不跟著鏡頭轉。 */
function makePlate(title: string, sub: string, tone: PlateTone, face: number) {
  const plate = new THREE.Group();
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.045, 0.3, 1.22),
    mat(tone === 'empty' ? 0xf4efe4 : tone === 'mine' ? 0x1d5a4c : 0x17343a),
  );
  const faceMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.14, 0.26),
    new THREE.MeshBasicMaterial({ map: plateTexture(title, sub, tone) }),
  );
  faceMesh.rotation.y = face > 0 ? Math.PI / 2 : -Math.PI / 2;
  faceMesh.position.x = face * 0.024;
  plate.add(board, faceMesh);
  return plate;
}

function dropPlate(plate: THREE.Group) {
  plate.removeFromParent();
  plate.traverse(o => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose?.();
    const material = m.material as THREE.MeshBasicMaterial | undefined;
    material?.map?.dispose();
    material?.dispose?.();
  });
}

function signTexture(text: string, mirror = false) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  if (mirror) {
    g.translate(c.width, 0);
    g.scale(-1, 1);
  }
  g.fillStyle = '#17343a';
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#e4d3a8';
  g.lineWidth = 4;
  g.strokeRect(12, 12, 488, 104);
  g.fillStyle = '#f7f2e8';
  g.font = 'bold 64px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 門口招牌釘在門楣上，正反兩面都看得到，不跟著鏡頭轉。 */
function makeSign(text: string) {
  const sign = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.72, 0.08), mat(0x17343a));
  for (const dir of [1, -1] as const) {
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(2.42, 0.6),
      new THREE.MeshBasicMaterial({ map: signTexture(text, dir < 0) }),
    );
    if (dir < 0) face.rotation.y = Math.PI;
    face.position.z = dir * 0.042;
    sign.add(face);
  }
  sign.add(board);
  return sign;
}

function mat(color: number, extra?: THREE.MeshBasicMaterialParameters) {
  return new THREE.MeshBasicMaterial({ color, ...extra });
}

export function makeAquaHall(parent: THREE.Object3D): AquaHallView {
  const group = new THREE.Group();
  group.name = 'plazaAquaHall';
  const w = HALL.x1 - HALL.x0, d = HALL.z1 - HALL.z0;
  const cx = (HALL.x0 + HALL.x1) / 2, cz = (HALL.z0 + HALL.z1) / 2;
  const wallH = 3.35;

  const floor = new THREE.Mesh(new THREE.BoxGeometry(w - 0.16, 0.06, d - 0.16), mat(FLOOR));
  floor.position.set(cx, 0.03, cz);
  group.add(floor);
  const runner = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.02, d - 1.4), mat(RUNNER));
  runner.position.set(cx, 0.07, cz);
  group.add(runner);
  for (let z = HALL.z0 + 1.2; z < HALL.z1 - 0.6; z += 1.35) {
    const seam = new THREE.Mesh(new THREE.BoxGeometry(w - 0.5, 0.012, 0.03), mat(0xc4b496));
    seam.position.set(cx, 0.065, z);
    group.add(seam);
  }

  const addWall = (x: number, z: number, sx: number, sz: number) => {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(sx + 0.04, 0.38, sz + 0.04), mat(PLINTH));
    plinth.position.set(x, 0.19, z);
    group.add(plinth);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(sx, wallH - 0.38, sz), mat(WALL));
    wall.position.set(x, 0.38 + (wallH - 0.38) / 2, z);
    group.add(wall);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(sx + 0.02, 0.05, sz + 0.02), mat(TRIM));
    rail.position.set(x, 2.15, z);
    group.add(rail);
  };

  const addPost = (x: number, z: number) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, wallH, 0.22), mat(POST));
    post.position.set(x, wallH / 2, z);
    group.add(post);
  };

  const gates = [...HALL_GATES].sort((a, b) => a - b);
  let cursor = HALL.z0;
  for (const g of gates) {
    const end = g - HALL.doorHalf;
    if (end - cursor > 0.2) addWall(HALL.x0 + 0.16, (cursor + end) / 2, 0.28, end - cursor);
    addPost(HALL.x0 + 0.16, g - HALL.doorHalf);
    addPost(HALL.x0 + 0.16, g + HALL.doorHalf);
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, HALL.doorHalf * 2 + 0.22), mat(PLINTH));
    jamb.position.set(HALL.x0 + 0.16, 2.62, g);
    group.add(jamb);
    cursor = g + HALL.doorHalf;
  }
  if (HALL.z1 - cursor > 0.2) addWall(HALL.x0 + 0.16, (cursor + HALL.z1) / 2, 0.28, HALL.z1 - cursor);
  addWall(HALL.x1 - 0.16, cz, 0.28, d);
  addWall(cx, HALL.z0 + 0.16, w, 0.28);
  addWall(HALL.x0 + (w / 2 - HALL.southHalf) / 2, HALL.z1 - 0.16, w / 2 - HALL.southHalf, 0.28);
  addWall(HALL.x1 - (w / 2 - HALL.southHalf) / 2, HALL.z1 - 0.16, w / 2 - HALL.southHalf, 0.28);
  addPost(cx - HALL.southHalf, HALL.z1 - 0.16);
  addPost(cx + HALL.southHalf, HALL.z1 - 0.16);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.7, 0.18, d + 0.7), mat(ROOF));
  roof.position.set(cx, wallH + 0.1, cz);
  group.add(roof);
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(w - 0.45, 0.05, d - 0.45), mat(0x24363c));
  ceiling.position.set(cx, wallH - 0.04, cz);
  group.add(ceiling);
  for (let z = HALL.z0 + 3.2; z < HALL.z1 - 1.6; z += 4.4) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w - 0.7, 0.08, 0.12), mat(0x1a282c));
    beam.position.set(cx, wallH - 0.1, z);
    group.add(beam);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 1.35), mat(LAMP));
    lamp.position.set(cx, wallH - 0.16, z);
    group.add(lamp);
  }

  const lintel = new THREE.Mesh(new THREE.BoxGeometry(HALL.southHalf * 2 + 0.7, 0.32, 0.42), mat(PLINTH));
  lintel.position.set(cx, 2.62, HALL.z1 + 0.04);
  group.add(lintel);
  const sign = makeSign('水族館');
  sign.position.set(cx, 3.12, HALL.z1 + 0.22);
  group.add(sign);
  const step = new THREE.Mesh(new THREE.BoxGeometry(HALL.southHalf * 2 + 0.2, 0.08, 0.7), mat(0xcfc3a8));
  step.position.set(cx, 0.04, HALL.z1 + 0.28);
  group.add(step);

  type TankVis = {
    slot: number;
    root: THREE.Group;
    fish: THREE.Object3D[];
    plate: THREE.Group;
    face: number;
    glow: THREE.Mesh;
    water: THREE.Mesh;
    glass: THREE.Mesh;
  };
  const vis = new Map<number, TankVis>();
  for (const t of hallTanks()) {
    const root = new THREE.Group();
    root.position.set(t.x, 0, t.z);
    const face = t.side === 'west' ? 1 : -1;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.42, 2.2), mat(PLINTH));
    plinth.position.y = 0.21;
    root.add(plinth);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.22, 2.2), mat(HOOD));
    hood.position.y = 1.82;
    root.add(hood);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.32, 2.02), mat(FRAME));
    back.position.set(-face * 0.48, 1.08, 0);
    root.add(back);
    for (const sz of [-1.02, 1.02]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.98, 1.32, 0.08), mat(FRAME));
      side.position.set(0, 1.08, sz);
      root.add(side);
    }
    const sand = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.07, 1.86), mat(SAND));
    sand.position.y = 0.5;
    root.add(sand);
    const water = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, 0.98, 1.84),
      mat(WATER, { transparent: true, opacity: 0.55 }),
    );
    water.position.y = 1.02;
    root.add(water);
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, 1.22, 1.94),
      mat(GLASS, { transparent: true, opacity: 0.28 }),
    );
    glass.position.set(face * 0.5, 1.08, 0);
    root.add(glass);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 2.02), mat(TRIM));
    sill.position.set(face * 0.52, 0.48, 0);
    root.add(sill);
    const glow = new THREE.Mesh(
      new THREE.BoxGeometry(0.72, 0.035, 1.7),
      mat(LAMP),
    );
    glow.position.y = 1.68;
    root.add(glow);
    const plate = makePlate('空缸', '尚未有人使用', 'empty', face);
    plate.position.set(face * 0.58, 1.82, 0);
    root.add(plate);
    group.add(root);
    vis.set(t.slot, { slot: t.slot, root, fish: [], plate, face, glow, water, glass });
  }

  const clearFish = (v: TankVis) => {
    for (const f of v.fish) f.removeFromParent();
    v.fish = [];
  };
  const paint = () => {
    const by = new Map(hallList().map(s => [s.slot, s]));
    const me = hallMyKey();
    for (const v of vis.values()) {
      const s = by.get(v.slot);
      clearFish(v);
      dropPlate(v.plate);
      const mine = !!s && !!me && s.k === me;
      const n = s?.fishCount ?? 0;
      const next = !s
        ? makePlate('空缸', '尚未有人使用', 'empty', v.face)
        : makePlate(mine ? '我的展示缸' : s.nick, n ? `${n} 尾・走近查看` : '還沒有魚', mine ? 'mine' : 'used', v.face);
      next.position.set(v.face * 0.58, 1.82, 0);
      v.root.add(next);
      v.plate = next;
      const glowMat = v.glow.material as THREE.MeshBasicMaterial;
      glowMat.color.setHex(s ? (n ? 0xfff6e4 : 0xd9c89a) : 0x6d7c78);
      const waterMat = v.water.material as THREE.MeshBasicMaterial;
      waterMat.opacity = s ? 0.62 : 0.2;
      waterMat.color.setHex(s ? 0x3d97a0 : 0x6d8684);
      const glassMat = v.glass.material as THREE.MeshBasicMaterial;
      glassMat.opacity = s ? 0.18 : 0.48;
      if (!s) continue;
      const tank = hallTank(v.slot);
      if (!tank) continue;
      s.fish.slice(0, 4).forEach((f, i) => {
        const mesh = makeFishMesh(f.sp, f.gold);
        if (!mesh) return;
        const len = Math.min(0.48, Math.max(0.26, fishLenM(f.kg) * 0.72));
        mesh.scale.setScalar(len);
        mesh.position.set(tank.x, 0.92 + (i % 2) * 0.22, tank.z);
        mesh.renderOrder = 2;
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
        const near = Math.hypot(x - tank.x, z - tank.z) < 18;
        v.fish.forEach((f, i) => {
          f.visible = near;
          if (!near) return;
          f.position.x = tank.x + Math.sin(t * 0.55 + i) * 0.08;
          f.position.z = tank.z + Math.sin(t * 0.65 + i * 1.3 + v.slot) * 0.58;
          f.rotation.y = (tank.side === 'west' ? 0.15 : Math.PI - 0.15) + Math.sin(t * 0.65 + i) * 0.28;
        });
      }
    },
    dispose() {
      off();
      group.removeFromParent();
      group.traverse(o => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const material = m.material as THREE.Material | THREE.Material[] | undefined;
        const mats = Array.isArray(material) ? material : material ? [material] : [];
        for (const one of mats) {
          if ('map' in one) (one as THREE.MeshBasicMaterial).map?.dispose();
          one.dispose?.();
        }
      });
    },
  };
}

export function hallSlotTitle(s: HallSlot | null, empty = '空缸') {
  return s ? `${s.nick}的水族` : empty;
}
