/**
 * 外海煙火的畫面：一個 Points（粒子池 FW.pool 顆，第一次放才建立），位置全在 shader 算，
 * 每幀只更新時間 uniform；沒在放的時候整個藏起來、tick 直接 return。
 * 煙火在 150 m 外：shader 沿視線把它「拉近」到 maxD 公尺內（方向、看起來的大小不變），
 * 不用拉長鏡頭遠平面，也不吃霧。
 */
import * as THREE from 'three';
import { FW, newFwBuffers, fillFwBuffers, fwEndSec, sparkGrav, type FwShow, type FwBuffers } from './fwShow';

const VERT = /* glsl */`
attribute vec3 aP0;
attribute vec3 aP1;
attribute vec4 aTm;
attribute vec3 aCol;
attribute float aSize;
uniform float uTime;
uniform float uMaxD;
uniform float uViewH;
uniform float uGravS;
uniform float uGravW;
varying vec3 vCol;
varying float vA;
void main() {
  float kind = aTm.z;
  vec3 wp;
  float a = 0.0;
  if (kind < 0.5) {
    // 升空尾巴：aTm.w＝第幾顆（落後一點點）
    float lag = aTm.w * ${FW.trailLag.toFixed(3)};
    float age = uTime - aTm.x - lag;
    float u = age / aTm.y;
    if (u < 0.0 || u > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
    float e = 1.0 - (1.0 - u) * (1.0 - u);
    wp = mix(aP0, aP1, e);
    wp.x += sin(u * 19.0 + aP0.z) * 0.35;
    a = (1.0 - aTm.w / ${FW.trail.toFixed(1)}) * 0.9;
  } else {
    float age = uTime - aTm.x;
    if (age < 0.0 || age > aTm.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
    float k = aTm.w;
    float g = kind > 1.5 ? uGravW : uGravS;
    wp = aP0 + aP1 * (1.0 - exp(-k * age)) / k;
    wp.y -= 0.5 * g * age * age;
    float f = 1.0 - age / aTm.y;
    a = pow(f, 1.4);
    // 剛炸開亮一下；柳樹尾段閃爍
    a *= 1.0 + 1.6 * max(0.0, 1.0 - age * 6.0);
    if (kind > 1.5 && f < 0.45) a *= 0.6 + 0.4 * sin(age * 40.0 + aP1.x * 3.0);
  }
  vec3 rel = wp - cameraPosition;
  float d = max(1.0, length(rel));
  vec3 p = cameraPosition + rel * min(1.0, uMaxD / d);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  gl_PointSize = clamp(aSize * projectionMatrix[1][1] * uViewH * 0.5 / d, 1.5, 40.0);
  vCol = aCol;
  vA = a;
}
`;

const FRAG = /* glsl */`
varying vec3 vCol;
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  if (r > 0.5) discard;
  float core = smoothstep(0.5, 0.0, r);
  vec3 col = mix(vCol, vec3(1.0), core * core * 0.55);
  gl_FragColor = vec4(col * vA * core, 1.0);
}
`;

export type FwView = {
  /** 開始一場（本機開場秒 start）；換場直接覆蓋 */
  play(show: FwShow, startSec: number): void;
  /** 每幀；沒在放回 false（呼叫端可以不再叫） */
  tick(nowSec: number, cam: THREE.Camera, viewH: number): boolean;
  active(): boolean;
  stop(): void;
  dispose(): void;
};

export function makeFwView(scene: THREE.Scene, opts: { low: () => boolean }): FwView {
  let points: THREE.Points | null = null;
  let geo: THREE.BufferGeometry | null = null;
  let mat: THREE.ShaderMaterial | null = null;
  let buf: FwBuffers | null = null;
  let attrs: THREE.BufferAttribute[] = [];
  let start = 0, end = 0, on = false;

  function ensure() {
    if (points) return;
    buf = newFwBuffers(FW.pool);
    geo = new THREE.BufferGeometry();
    const mk = (name: string, arr: Float32Array, n: number) => {
      const at = new THREE.BufferAttribute(arr, n);
      geo!.setAttribute(name, at);
      attrs.push(at);
      return at;
    };
    // three 需要 position 才知道畫幾顆；實際位置在 shader 算
    mk('position', buf.p0, 3);
    mk('aP0', buf.p0, 3);
    mk('aP1', buf.p1, 3);
    mk('aTm', buf.tm, 4);
    mk('aCol', buf.col, 3);
    mk('aSize', buf.size, 1);
    mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 }, uMaxD: { value: 70 }, uViewH: { value: 800 },
        uGravS: { value: sparkGrav(0) }, uGravW: { value: sparkGrav(2) },
      },
      transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending, fog: false,
    });
    points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 5;
    points.visible = false;
    points.name = 'plazaFireworks';
    scene.add(points);
  }

  return {
    play(show, startSec) {
      ensure();
      const n = fillFwBuffers(show, buf!, opts.low());
      for (const at of attrs) at.needsUpdate = true;
      geo!.setDrawRange(0, n);
      start = startSec;
      end = startSec + fwEndSec(show);
      on = n > 0;
      points!.visible = on;
    },
    tick(nowSec, cam, viewH) {
      if (!on || !points || !mat) return false;
      if (nowSec >= end) { on = false; points.visible = false; return false; }
      mat.uniforms.uTime.value = nowSec - start;
      mat.uniforms.uViewH.value = viewH;
      // 拉近距離：留在鏡頭遠平面內（廣場岸上 90／120 m）
      const far = (cam as THREE.PerspectiveCamera).far || 90;
      mat.uniforms.uMaxD.value = Math.max(30, far * 0.78);
      return true;
    },
    active: () => on,
    stop() { on = false; if (points) points.visible = false; },
    dispose() {
      on = false;
      if (points) scene.remove(points);
      geo?.dispose(); mat?.dispose();
      points = null; geo = null; mat = null; buf = null; attrs = [];
    },
  };
}
