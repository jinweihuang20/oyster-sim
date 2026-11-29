import * as THREE from 'three';

/**
 * 雨絲：一個 LineSegments、一次 draw call。每滴的位置全在 vertex shader 算
 * （鏡頭周圍一個盒子裡循環），CPU 每幀只改幾個 uniform，不配置記憶體。
 */
export type RainFx = {
  obj: THREE.LineSegments;
  /** 最多幾滴（依手機／省電決定） */
  max: number;
  /** rain 0～1、風往哪吹（windX/Z 單位向量）與風力 0～1、夜晚 0～1 */
  set: (rain: number, windX: number, windZ: number, wind: number, night: number) => void;
  tick: (cam: THREE.Camera, dt: number) => void;
  dispose: () => void;
};

/** 依雨勢算要畫幾滴（小雨也至少有一點） */
export function rainDrops(rain: number, max: number): number {
  if (!(rain > 0.01)) return 0;
  return Math.max(1, Math.round(max * Math.min(1, 0.12 + 0.88 * rain)));
}

export function createRainFx(max: number): RainFx {
  const n = Math.max(1, Math.floor(max));
  const pos = new Float32Array(n * 2 * 3);
  const end = new Float32Array(n * 2);
  // 固定亂數（可重現），兩個端點共用同一個種子
  let s = 1234567;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < n; i++) {
    const x = rnd(), y = rnd(), z = rnd();
    for (let k = 0; k < 2; k++) {
      pos[(i * 2 + k) * 3] = x; pos[(i * 2 + k) * 3 + 1] = y; pos[(i * 2 + k) * 3 + 2] = z;
      end[i * 2 + k] = k;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  g.setDrawRange(0, 0);
  const u = {
    uCam: { value: new THREE.Vector3() },
    uOff: { value: new THREE.Vector3() },
    uBox: { value: new THREE.Vector3(22, 14, 22) },
    uVel: { value: new THREE.Vector3(0, -9, 0) },
    uLen: { value: 0.05 },
    uOp: { value: 0.0 },
    uCol: { value: new THREE.Color(0xc8d4de) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      attribute float aEnd;
      uniform vec3 uCam, uBox, uVel, uOff; uniform float uLen;
      varying float vA;
      void main() {
        vec3 lo = uCam - uBox * 0.5;
        vec3 p = position * uBox + uOff;
        p = mod(p - lo, uBox) + lo;
        p -= uVel * uLen * aEnd;
        vec3 d = p - uCam;
        float r = length(d.xz) / (uBox.x * 0.5);
        vA = (1.0 - smoothstep(0.55, 1.0, r)) * (1.0 - aEnd * 0.65) * smoothstep(0.0, 1.5, p.y + 0.5);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOp; uniform vec3 uCol;
      varying float vA;
      void main() { gl_FragColor = vec4(uCol, uOp * vA); }
    `,
  });
  const obj = new THREE.LineSegments(g, mat);
  obj.frustumCulled = false;
  obj.renderOrder = 5;
  obj.visible = false;
  obj.name = 'rainFx';
  obj.matrixAutoUpdate = false;
  return {
    obj,
    max: n,
    set(rain, windX, windZ, wind, night) {
      const drops = rainDrops(rain, n);
      g.setDrawRange(0, drops * 2);
      obj.visible = drops > 0;
      const fall = 7 + 4 * rain;
      const side = 0.6 + 6.5 * wind;
      u.uVel.value.set(windX * side, -fall, windZ * side);
      u.uOp.value = (0.22 + 0.33 * rain) * (1 - 0.35 * night);
      u.uLen.value = 0.045 + 0.03 * rain;
      u.uCol.value.setHex(night > 0.5 ? 0x8a9ab0 : 0xc8d4de);
    },
    tick(cam, dt) {
      if (!obj.visible) return;
      cam.getWorldPosition(u.uCam.value);
      // 位移在 CPU 累加（風雨變化時不會整片跳），再對盒子取餘數保持精度
      const o = u.uOff.value, v = u.uVel.value, b = u.uBox.value, d = Math.min(Math.max(dt, 0), 0.1);
      o.set((o.x + v.x * d) % b.x, (o.y + v.y * d) % b.y, (o.z + v.z * d) % b.z);
    },
    dispose() { g.dispose(); mat.dispose(); obj.removeFromParent(); },
  };
}
