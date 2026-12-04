/**
 * 無人機燈光秀畫面：InstancedMesh 發光點，段與段之間 smoothstep 插值，LED 呼吸／色相掃。
 * 遠距沿視線拉近（同煙火），避免霧裁掉。
 */
import * as THREE from 'three';
import {
  DRONE_FLEET, DRONE_WATER_Y, fillDroneFormation, droneHueRgb, type DroneShow,
} from './droneShow';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _q = new THREE.Quaternion();
const _c = new THREE.Color();
const _rel = new THREE.Vector3();

export type DroneView = {
  play(show: DroneShow, startSec: number): void;
  halt(nowSec: number): void;
  tick(nowSec: number, cam: THREE.Camera, viewH: number): boolean;
  active(): boolean;
  stop(): void;
  dispose(): void;
};

function smooth(u: number) {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
}

export function makeDroneView(scene: THREE.Scene): DroneView {
  let mesh: THREE.InstancedMesh | null = null;
  let mat: THREE.MeshBasicMaterial | null = null;
  let geo: THREE.SphereGeometry | null = null;
  let show: DroneShow | null = null;
  let start = 0;
  let on = false;
  let haltAt = Infinity;
  let n = DRONE_FLEET;
  const a = new Float32Array(DRONE_FLEET * 3);
  const b = new Float32Array(DRONE_FLEET * 3);
  const cur = new Float32Array(DRONE_FLEET * 3);
  let stepI = 0;
  let colors: THREE.InstancedBufferAttribute | null = null;

  function ensure() {
    if (mesh) return;
    // 遠距看點陣：球要小，否則 2m 間距＋additive 會糊成一片
    geo = new THREE.SphereGeometry(0.18, 6, 5);
    mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
    });
    mesh = new THREE.InstancedMesh(geo, mat, DRONE_FLEET);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    mesh.visible = false;
    mesh.name = 'plazaDrones';
    const colArr = new Float32Array(DRONE_FLEET * 3);
    colors = new THREE.InstancedBufferAttribute(colArr, 3);
    colors.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = colors;
    scene.add(mesh);
  }

  function pullNear(wp: THREE.Vector3, cam: THREE.Camera, maxD: number) {
    _rel.copy(wp).sub(cam.position);
    const d = Math.max(1, _rel.length());
    if (d <= maxD) return wp;
    return _p.copy(cam.position).addScaledVector(_rel, maxD / d);
  }

  function evalForm(form: number, out: Float32Array, animT: number) {
    fillDroneFormation(form, n, out, animT);
  }

  return {
    play(s, startSec) {
      ensure();
      show = s;
      start = startSec;
      haltAt = Infinity;
      n = Math.min(DRONE_FLEET, Math.max(1, s.count | 0));
      stepI = 0;
      on = true;
      mesh!.count = n;
      mesh!.visible = true;
      const steps = s.steps;
      evalForm(steps[0].form, a, 0);
      evalForm(steps[Math.min(1, steps.length - 1)].form, b, 0);
      cur.set(a);
    },
    halt(nowSec) {
      haltAt = Math.min(haltAt, nowSec - start);
    },
    tick(nowSec, cam, viewH) {
      if (!on || !mesh || !show || !colors) return false;
      let sec = nowSec - start;
      if (sec > haltAt) {
        // 提前停：快速降到 land 高度再結束
        const over = sec - haltAt;
        if (over > 3.2) {
          on = false; mesh.visible = false; show = null; return false;
        }
      }
      if (sec > show.durationMs / 1000 + 2.5) {
        on = false; mesh.visible = false; show = null; return false;
      }

      const steps = show.steps;
      const ms = sec * 1000;
      while (stepI + 1 < steps.length && ms >= steps[stepI + 1].t) stepI++;
      const s0 = steps[stepI];
      const s1 = steps[Math.min(stepI + 1, steps.length - 1)];
      const span = Math.max(1, s1.t - s0.t);
      const u = stepI + 1 < steps.length ? smooth((ms - s0.t) / span) : 1;
      const anim0 = (ms - s0.t) * 0.001;
      const anim1 = (ms - s1.t) * 0.001;
      evalForm(s0.form, a, Math.max(0, anim0));
      evalForm(s1.form, b, Math.max(0, anim1));
      for (let i = 0; i < n * 3; i++) cur[i] = a[i] + (b[i] - a[i]) * u;

      const hue = s0.hue + (s1.hue - s0.hue) * u;
      const far = (cam as THREE.PerspectiveCamera).far || 90;
      const maxD = Math.max(30, far * 0.78);
      // 螢幕越高略放大一點，但仍維持點狀；有效半徑約 0.12–0.22 m
      const size = Math.max(0.65, Math.min(1.15, (viewH || 800) / 1000));
      _s.setScalar(size);

      for (let i = 0; i < n; i++) {
        const o = i * 3;
        _p.set(cur[o], cur[o + 1], cur[o + 2]);
        if (sec > haltAt) {
          const k = Math.min(1, (sec - haltAt) / 3);
          _p.y += (DRONE_WATER_Y + 1.2 - _p.y) * k;
        }
        const wp = pullNear(_p, cam, maxD);
        _m.compose(wp, _q, _s);
        mesh.setMatrixAt(i, _m);
        const pulse = 0.82 + 0.18 * Math.sin(sec * 3.1 + i * 0.37);
        const [r, g, bcol] = droneHueRgb(hue + Math.sin(sec * 0.4 + i * 0.05) * 8, 0.95, 0.48 * pulse);
        colors.setXYZ(i, r, g, bcol);
      }
      mesh.instanceMatrix.needsUpdate = true;
      colors.needsUpdate = true;
      return true;
    },
    active: () => on,
    stop() { on = false; show = null; if (mesh) mesh.visible = false; },
    dispose() {
      on = false; show = null;
      if (mesh) scene.remove(mesh);
      geo?.dispose(); mat?.dispose();
      mesh = null; geo = null; mat = null; colors = null;
    },
  };
}
