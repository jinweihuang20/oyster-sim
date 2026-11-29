import * as THREE from 'three';

/**
 * 人物蒙皮用的小圖集：把一個人身上用到的服飾貼圖（都是 canvas）拼成一張，
 * 再留一格白色給純色部位，整個人就能用同一個材質一次畫完。
 * 同一組貼圖共用同一張圖集（引用計數，沒人用就釋放）。
 */
const CONTENT = 128;
const GUT = 8;
const CELL = CONTENT + GUT * 2;

export type AtlasRect = [number, number, number, number];
export type AvatarAtlas = {
  key: string;
  tex: THREE.CanvasTexture;
  mat: THREE.MeshStandardMaterial;
  rects: Map<number, AtlasRect>;
  white: AtlasRect;
  refs: number;
};

const cache = new Map<string, AvatarAtlas>();

/** 能進圖集：canvas／已載入圖片、sRGB、尺寸合理 */
export function atlasable(t: THREE.Texture | null | undefined): boolean {
  if (!t) return false;
  const img = t.image as (HTMLCanvasElement | HTMLImageElement | ImageBitmap | undefined);
  if (!img || !(img as HTMLCanvasElement).width || !(img as HTMLCanvasElement).height) return false;
  if ((img as HTMLImageElement).complete === false) return false;
  if (typeof HTMLCanvasElement === 'undefined') return false;
  if (t.colorSpace !== THREE.SRGBColorSpace) return false;
  if (t.flipY !== true) return false;
  return true;
}

function patchMaterial(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 aRM;
attribute vec3 aEm;
attribute vec4 aRect;
varying vec2 vRM;
varying vec3 vEm;
varying vec4 vRect;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
vRM = aRM; vEm = aEm; vRect = aRect;`)
      // 每頂點只跟一根骨頭（權重 1）：只抓一個骨頭矩陣，省掉另外三次貼圖讀取
      .replace('#include <skinbase_vertex>', `#ifdef USE_SKINNING
  mat4 boneMatX = getBoneMatrix( skinIndex.x );
  mat4 boneMatY = boneMatX;
  mat4 boneMatZ = boneMatX;
  mat4 boneMatW = boneMatX;
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vRM;
varying vec3 vEm;
varying vec4 vRect;`)
      .replace('#include <map_fragment>', `#ifdef USE_MAP
  vec2 aUv = vRect.xy + fract(vMapUv) * vRect.zw;
  vec4 sampledDiffuseColor = textureGrad(map, aUv, dFdx(vMapUv) * vRect.zw, dFdy(vMapUv) * vRect.zw);
  diffuseColor *= sampledDiffuseColor;
#endif`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRM.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRM.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vEm;');
  };
  m.customProgramCacheKey = () => 'avatarAtlasV2';
}

export function acquireAtlas(maps: THREE.Texture[]): AvatarAtlas {
  const uniq = [...new Map(maps.map(t => [t.id, t])).values()].sort((a, b) => a.id - b.id);
  const key = uniq.map(t => `${t.id}:${t.version}`).join(',');
  let a = cache.get(key);
  if (a) { a.refs++; return a; }
  const n = uniq.length + 1;
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  const rows = Math.ceil(n / cols);
  const W = cols * CELL, H = rows * CELL;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d')!;
  x.imageSmoothingEnabled = true;
  const rects = new Map<number, AtlasRect>();
  const rectAt = (i: number): AtlasRect => {
    const cx = (i % cols) * CELL + GUT, cy = Math.floor(i / cols) * CELL + GUT;
    return [cx / W, 1 - (cy + CONTENT) / H, CONTENT / W, CONTENT / H];
  };
  uniq.forEach((t, i) => {
    const cx = (i % cols) * CELL + GUT, cy = Math.floor(i / cols) * CELL + GUT;
    const img = t.image as CanvasImageSource;
    x.save();
    x.beginPath(); x.rect(cx - GUT, cy - GUT, CELL, CELL); x.clip();
    // 四周補上環繞的邊，重複貼圖在格子邊緣取樣不會滲到隔壁格
    for (const dy of [-CONTENT, 0, CONTENT]) for (const dx of [-CONTENT, 0, CONTENT]) x.drawImage(img, cx + dx, cy + dy, CONTENT, CONTENT);
    x.restore();
    rects.set(t.id, rectAt(i));
  });
  const wi = uniq.length;
  { const cx = (wi % cols) * CELL, cy = Math.floor(wi / cols) * CELL; x.fillStyle = '#ffffff'; x.fillRect(cx, cy, CELL, CELL); }
  const white = rectAt(wi);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 1;
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, map: tex, roughness: 1, metalness: 0, flatShading: false });
  patchMaterial(mat);
  a = { key, tex, mat, rects, white, refs: 1 };
  cache.set(key, a);
  return a;
}

export function releaseAtlas(a: AvatarAtlas | undefined) {
  if (!a) return;
  a.refs--;
  if (a.refs > 0) return;
  cache.delete(a.key);
  a.tex.dispose();
  a.mat.dispose();
}

export function atlasStats() {
  return { atlases: cache.size };
}
