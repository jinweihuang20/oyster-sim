import * as THREE from 'three';

/**
 * 三角形湯（toNonIndexed／toCreasedNormals 的輸出）焊回有索引的幾何：位置＋法線（＋UV）完全相同的頂點共用一個。
 * 外觀完全不變（法線不同的折角仍分開），頂點著色器次數約降到 1/6（CR-46：每個角色 4 萬頂點 → 約 7 千）。
 * 用整數量化＋開放定址雜湊，不產生字串，手機上一個部位不到 1 ms。
 */
const Q = 1e5;
export function weldSoup(src: THREE.BufferGeometry, keepUv: boolean): THREE.BufferGeometry {
  const pos = src.getAttribute('position');
  const nrm = src.getAttribute('normal');
  const uv = keepUv ? src.getAttribute('uv') : null;
  const n = pos.count;
  const out = new THREE.BufferGeometry();
  if (!nrm || n < 3 || (uv && uv.count !== n)) {
    out.setAttribute('position', pos);
    if (nrm) out.setAttribute('normal', nrm);
    if (uv) out.setAttribute('uv', uv);
    return out;
  }
  const stride = uv ? 8 : 6;
  const keys = new Int32Array(n * stride);
  for (let i = 0; i < n; i++) {
    const o = i * stride;
    keys[o] = Math.round(pos.getX(i) * Q); keys[o + 1] = Math.round(pos.getY(i) * Q); keys[o + 2] = Math.round(pos.getZ(i) * Q);
    keys[o + 3] = Math.round(nrm.getX(i) * Q); keys[o + 4] = Math.round(nrm.getY(i) * Q); keys[o + 5] = Math.round(nrm.getZ(i) * Q);
    if (uv) { keys[o + 6] = Math.round(uv.getX(i) * Q); keys[o + 7] = Math.round(uv.getY(i) * Q); }
  }
  let cap = 1; while (cap < n * 2) cap <<= 1;
  const table = new Int32Array(cap).fill(-1);
  const remap = new Uint32Array(n);
  const firstOf: number[] = [];
  for (let i = 0; i < n; i++) {
    const o = i * stride;
    let h = 2166136261 | 0;
    for (let k = 0; k < stride; k++) h = Math.imul(h ^ keys[o + k]!, 16777619);
    let slot = h & (cap - 1);
    for (;;) {
      const u = table[slot]!;
      if (u < 0) { table[slot] = firstOf.length; remap[i] = firstOf.length; firstOf.push(i); break; }
      const f = firstOf[u]! * stride;
      let eq = true;
      for (let k = 0; k < stride; k++) if (keys[f + k] !== keys[o + k]) { eq = false; break; }
      if (eq) { remap[i] = u; break; }
      slot = (slot + 1) & (cap - 1);
    }
  }
  const m = firstOf.length;
  const P = new Float32Array(m * 3), N = new Float32Array(m * 3), U = uv ? new Float32Array(m * 2) : null;
  for (let u = 0; u < m; u++) {
    const i = firstOf[u]!;
    P[u * 3] = pos.getX(i); P[u * 3 + 1] = pos.getY(i); P[u * 3 + 2] = pos.getZ(i);
    N[u * 3] = nrm.getX(i); N[u * 3 + 1] = nrm.getY(i); N[u * 3 + 2] = nrm.getZ(i);
    if (U && uv) { U[u * 2] = uv.getX(i); U[u * 2 + 1] = uv.getY(i); }
  }
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  if (U) out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  out.setIndex(new THREE.BufferAttribute(m > 65535 ? remap : new Uint16Array(remap), 1));
  return out;
}
