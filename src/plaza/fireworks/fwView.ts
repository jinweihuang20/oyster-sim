/**
 * 外海煙火的畫面：一個 Points（粒子池 FW.pool 顆，第一次放才建立），位置全在 shader 算。
 * 每一發升空前一刻才寫進池子（環狀配置，只上傳那一段），之後每幀只更新時間 uniform；
 * 大秀放幾分鐘也只用同一個池子。沒在放的時候整個藏起來、tick 直接 return。
 * 煙火在 150 m 外：shader 沿視線把它「拉近」到 maxD 公尺內（方向、看起來的大小不變），
 * 不用拉長鏡頭遠平面，也不吃霧。
 */
import * as THREE from 'three';
import { FW, newFwBuffers, clearFwBuffers, fillFwBurst, fwBurstCount, fwBurstSeed, makeFwAlloc, makeFwStream, type FwShow, type FwBuffers } from './fwShow';

const VERT = /* glsl */`
attribute vec3 aP0;
attribute vec3 aP1;
attribute vec4 aTm;
attribute vec3 aCol;
attribute float aSize;
attribute vec4 aFx;
uniform float uTime;
uniform float uMaxD;
uniform float uViewH;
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
    // aFx＝(重力, 閃爍 Hz, 落後秒, 相位)：落後＝拖尾那幾顆走同一條路、晚一點
    float age = uTime - aTm.x - aFx.z;
    if (age < 0.0 || age > aTm.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
    float k = aTm.w;
    wp = aP0 + aP1 * (1.0 - exp(-k * age)) / k;
    wp.y -= 0.5 * aFx.x * age * age;
    float f = 1.0 - age / aTm.y;
    a = pow(f, 1.4);
    // 剛炸開亮一下
    a *= 1.0 + 1.6 * max(0.0, 1.0 - age * 6.0);
    // 閃光：硬閃；負值＝尾段微閃（柳樹、金冠）
    if (aFx.y > 0.5) a *= step(0.55, fract(age * aFx.y + aFx.w)) * 1.8;
    else if (aFx.y < -0.5 && f < 0.45) a *= 0.6 + 0.4 * sin(age * -aFx.y * 2.9 + aFx.w * 6.283);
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
  /** 提前結束：還沒升空的不放，空中的放完 */
  halt(nowSec: number): void;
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
  let attrs: { at: THREE.BufferAttribute; n: number }[] = [];
  let start = 0, on = false;
  /** 這一幀已經要整段上傳（換場清空）：不要再加小段，不然 three 只會傳小段 */
  let fullDirty = false;
  let show: FwShow | null = null;
  let stream: ReturnType<typeof makeFwStream> | null = null;
  const alloc = makeFwAlloc(FW.pool);

  function ensure() {
    if (points) return;
    buf = newFwBuffers(FW.pool);
    geo = new THREE.BufferGeometry();
    const mk = (name: string, arr: Float32Array, n: number) => {
      const at = new THREE.BufferAttribute(arr, n);
      at.setUsage(THREE.DynamicDrawUsage);
      geo!.setAttribute(name, at);
      if (name !== 'position') attrs.push({ at, n });
      return at;
    };
    // three 需要 position 才知道畫幾顆；實際位置在 shader 算（跟 aP0 共用陣列）
    mk('position', buf.p0, 3);
    mk('aP0', buf.p0, 3);
    mk('aP1', buf.p1, 3);
    mk('aTm', buf.tm, 4);
    mk('aCol', buf.col, 3);
    mk('aSize', buf.size, 1);
    mk('aFx', buf.fx, 4);
    geo.setDrawRange(0, FW.pool);
    mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { uTime: { value: 0 }, uMaxD: { value: 70 }, uViewH: { value: 800 } },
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

  function uploadAll() {
    for (const { at } of attrs) { at.clearUpdateRanges(); at.needsUpdate = true; }
  }
  function uploadRange(s0: number, cnt: number) {
    if (fullDirty) return;
    for (const { at, n } of attrs) { at.addUpdateRange(s0 * n, cnt * n); at.needsUpdate = true; }
  }

  /** 把該升空的發寫進池子 */
  function feed(sec: number) {
    if (!stream || !show || !buf) return;
    const low = opts.low();
    for (const o of stream.due(sec)) {
      const cnt = fwBurstCount(o.b, low);
      const at = alloc.alloc(cnt, sec, o.end);
      if (at < 0) continue; // 池子滿了：這發不放（伺服器已經控預算，正常不會發生）
      const n = fillFwBurst(buf, at, o.b, fwBurstSeed(show.id, o.bi, o.b), low);
      // 寫不滿的尾端設成熄滅
      for (let i = at + n; i < at + cnt; i++) { buf.tm[i * 4] = -1e6; buf.tm[i * 4 + 1] = 0; }
      uploadRange(at, cnt);
    }
  }

  return {
    play(s, startSec) {
      ensure();
      clearFwBuffers(buf!);
      alloc.reset();
      uploadAll();
      show = s; start = startSec; fullDirty = true;
      stream = makeFwStream(s);
      on = true;
      points!.visible = true;
    },
    halt(nowSec) { stream?.stop(nowSec - start); },
    tick(nowSec, cam, viewH) {
      if (!on || !points || !mat) return false;
      const sec = nowSec - start;
      feed(sec);
      fullDirty = false;
      if (!stream!.pending() && (alloc.live(sec) === 0 || sec > show!.durationMs / 1000 + 8)) {
        on = false; points.visible = false; show = null; stream = null; return false;
      }
      mat.uniforms.uTime.value = sec;
      mat.uniforms.uViewH.value = viewH;
      // 拉近距離：留在鏡頭遠平面內（廣場岸上 90／120 m）
      const far = (cam as THREE.PerspectiveCamera).far || 90;
      mat.uniforms.uMaxD.value = Math.max(30, far * 0.78);
      return true;
    },
    active: () => on,
    stop() { on = false; show = null; stream = null; if (points) points.visible = false; },
    dispose() {
      on = false;
      if (points) scene.remove(points);
      geo?.dispose(); mat?.dispose();
      points = null; geo = null; mat = null; buf = null; attrs = []; show = null; stream = null;
    },
  };
}
