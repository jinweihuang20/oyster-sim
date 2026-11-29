import * as THREE from 'three';

export type SkyDome = {
  mesh: THREE.Mesh;
  /** 天頂／地平／下方（海平面下）色 */
  setColors: (zenith: number, horizon: number, nadir?: number) => void;
  /** 太陽方向（世界空間）與光暈強度 0～1 */
  setSun: (dir: THREE.Vector3, strength?: number) => void;
    /** 雲量 0～1 */
  setClouds: (amount: number) => void;
  /** 天氣：陰沉度 0～1（天空變灰、雲變厚變暗、太陽光暈變弱） */
  setOvercast: (k: number) => void;
  /** 雲往哪飄（穹頂 uv／秒）；不呼叫＝預設慢飄 */
  setDrift: (vx: number, vz: number) => void;
  /** 每幀：跟鏡頭、捲雲 */
  tick: (cam: THREE.Camera, tSec: number) => void;
};

/**
 * 半球天空穹頂：垂直漸層＋柔和程序雲＋太陽光暈。
 * 跟著鏡頭移動，不改場景縮放／模型。
 */
export function createSkyDome(opts?: { radius?: number; lo?: boolean }): SkyDome {
  const lo = !!opts?.lo;
  const radius = opts?.radius ?? (lo ? 42 : 48);
  const sunDir = new THREE.Vector3(-0.35, 0.75, -0.55).normalize();
  const u = {
    zenith: { value: new THREE.Color(0x5aa8d8) },
    horizon: { value: new THREE.Color(0xd8eaf4) },
    nadir: { value: new THREE.Color(0x8ab0c8) },
    sunDir: { value: sunDir.clone() },
    sunStr: { value: 0.85 },
    cloudAmt: { value: lo ? 0.15 : 0.55 },
    time: { value: 0 },
    uOver: { value: 0 },
    uDrift: { value: new THREE.Vector2() },
  };
  const drift = { x: 0.018, z: 0.01 };
  let lastT = -1;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: u,
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = normalize(w.xyz - cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 zenith, horizon, nadir, sunDir;
      uniform float sunStr, cloudAmt, time, uOver;
      uniform vec2 uDrift;
      varying vec3 vW;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        float a = hash(i), b = hash(i + vec2(1.,0.));
        float c = hash(i + vec2(0.,1.)), d = hash(i + vec2(1.,1.));
        vec2 u = f * f * (3. - 2. * f);
        return mix(a, b, u.x) + (c - a) * u.y * (1. - u.x) + (d - b) * u.x * u.y;
      }
      float fbm(vec2 p){
        float v = 0., a = .5;
        for (int i = 0; i < ${lo ? 3 : 5}; i++) { v += a * noise(p); p *= 2.05; a *= .5; }
        return v;
      }
      void main() {
        vec3 v = normalize(vW);
        float h = v.y;
        // 垂直漸層：下→地平→天頂（真實天空，避免一塊平板）
        vec3 col = h < 0.
          ? mix(nadir, horizon, smoothstep(-.35, 0., h))
          : mix(horizon, zenith, pow(smoothstep(0., .85, h), .85));
        // 地平線附近略加一層亮帶，減少「虛空切邊」
        col = mix(col, horizon * 1.05, exp(-abs(h) * 8.) * .35);
        // 陰天：天空去飽和、略暗
        float lum = dot(col, vec3(.299, .587, .114));
        col = mix(col, vec3(lum) * vec3(.92, .95, 1.0) * .88, uOver * .78);
        // 太陽光暈（陰天被雲遮）
        float s = max(dot(v, normalize(sunDir)), 0.);
        col += vec3(1.0, .92, .78) * (pow(s, 12.) * .35 + pow(s, 180.) * 1.1) * sunStr * (1. - uOver * .85);
        // 柔和積雲：只在中高空，低頻＋漂浮
        float band = smoothstep(.02, .22, h) * mix(smoothstep(.72, .28, h), 1., uOver * .8);
        if (cloudAmt > .01 && band > .01) {
          vec2 uv = v.xz / max(h + .35, .08);
          uv += uDrift;
          float n = fbm(uv * 2.4 + 3.1);
          float lo = .42 - .26 * uOver;
          float c = smoothstep(lo, lo + .3 - .1 * uOver, n) * cloudAmt * band;
          // 雲底略灰、頂略亮，避免平坦剪紙感；陰天整片偏暗灰；夜裡跟著地平線變暗
          vec3 cloud = mix(vec3(.86, .90, .94), vec3(1., .99, .97), smoothstep(.5, .85, n));
          cloud *= mix(1., .58 + .22 * smoothstep(.45, .85, n), uOver);
          cloud *= clamp(dot(horizon, vec3(.3333)) * 1.25, .18, 1.);
          col = mix(col, cloud, c * .88);
        }
        // 高空微弱色散，增加空氣感
        col += vec3(.02, .04, .07) * max(h, 0.) * .25;
        gl_FragColor = vec4(col, 1.);
      }
    `,
  });
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, lo ? 20 : 32, lo ? 12 : 20),
    mat,
  );
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  mesh.name = 'skyDome';

  const _dir = new THREE.Vector3();
  return {
    mesh,
    setColors(zenith, horizon, nadir) {
      u.zenith.value.setHex(zenith);
      u.horizon.value.setHex(horizon);
      u.nadir.value.setHex(nadir ?? horizon);
    },
    setSun(dir, strength = 0.85) {
      _dir.copy(dir).normalize();
      u.sunDir.value.copy(_dir);
      u.sunStr.value = Math.max(0, Math.min(1.2, strength));
    },
    setClouds(amount) {
      u.cloudAmt.value = Math.max(0, Math.min(1, amount));
    },
    setOvercast(k) {
      u.uOver.value = Math.max(0, Math.min(1, k));
    },
    setDrift(vx, vz) {
      drift.x = vx; drift.z = vz;
    },
    tick(cam, tSec) {
      mesh.position.copy(cam.position);
      u.time.value = tSec;
      // 雲的位移用累加（風向變化時不跳），超過 1000 取餘數保精度
      const dt = lastT < 0 ? 0 : Math.min(Math.max(tSec - lastT, 0), 0.25);
      lastT = tSec;
      const d = u.uDrift.value;
      d.set((d.x + drift.x * dt) % 1000, (d.y + drift.z * dt) % 1000);
    },
  };
}
