import * as THREE from 'three';

/**
 * 東延街三棟（咖啡店／海產店／競選總部）合批：
 * - 所有可合的貼圖（招牌、櫥窗、立面、石材）拼進一張圖集，UV 改指向圖集；
 *   有重複鋪貼（repeat）的石材／店內假景，直接在圖集裡鋪好那幾格，取樣結果一樣；
 * - 純色零件（已摺進頂點色的整棟合併 mesh、玻璃）三棟一起併，不掛貼圖（大片牆不多取貼圖），顏色照舊走頂點色；
 * - 透明度寫進頂點色的 alpha，所以兩種玻璃（0.32／0.30）也能同一個材質；
 * - Lambert（會跟著日夜明暗）與 Basic（自發光：櫥窗暖光、燈泡）分開，夜裡亮的照樣亮。
 * 小招牌（高 ≤ 0.8 m 的貼圖平面）原本在遠處會被細節 LOD 關掉：每棟各自合成一塊，照樣由 LOD 開關。
 * 尺寸很小的純色零件（LOD 會關的）不動。
 */

type Piece = {
  mesh: THREE.Mesh;
  mat: THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;
  /** 非索引幾何中的頂點範圍 */
  start: number;
  count: number;
  /** 合到哪一包：'east' 或某棟的小招牌 */
  owner: THREE.Object3D | null;
};

type Region = { x: number; y: number; w: number; h: number; rx: number; ry: number; page: number };

export type FacadeMergeResult = {
  group: THREE.Group;
  /** 各棟的小招牌合併 mesh（交給細節 LOD） */
  signs: Map<THREE.Object3D, THREE.Mesh[]>;
  pages: THREE.Texture[];
  stats: { pieces: number; meshesRemoved: number; created: number; atlas: string };
};

const PAD = 8;
const MAX_ATLAS = 2048;
const MAX_REGION_PX = 1_200_000;

function hasCustomShader(mat: THREE.Material) {
  return mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
}

function texOk(t: THREE.Texture | null): boolean {
  if (!t) return true;
  const img = t.image as { width?: number; height?: number } | undefined;
  if (!img || !img.width || !img.height) return false;
  if ((t as THREE.CompressedTexture).isCompressedTexture || (t as THREE.VideoTexture).isVideoTexture) return false;
  if (!t.flipY || t.rotation !== 0 || t.offset.x !== 0 || t.offset.y !== 0) return false;
  if (!t.matrixAutoUpdate || t.premultiplyAlpha) return false;
  if (t.colorSpace !== THREE.SRGBColorSpace) return false;
  if (t.magFilter !== THREE.LinearFilter || t.minFilter !== THREE.LinearMipmapLinearFilter || !t.generateMipmaps) return false;
  const rx = t.repeat.x, ry = t.repeat.y;
  if (rx < 1 - 1e-6 || ry < 1 - 1e-6) return false;
  // 有 repeat 就要可以鋪（RepeatWrapping）；repeat=1 用夾邊或鋪都行
  if (rx > 1 + 1e-6 && t.wrapS !== THREE.RepeatWrapping) return false;
  if (ry > 1 + 1e-6 && t.wrapT !== THREE.RepeatWrapping) return false;
  if (t.wrapS === THREE.MirroredRepeatWrapping || t.wrapT === THREE.MirroredRepeatWrapping) return false;
  if (img.width * rx * img.height * ry > MAX_REGION_PX) return false;
  return true;
}

function matOk(mat: THREE.Material): mat is THREE.MeshLambertMaterial | THREE.MeshBasicMaterial {
  const lam = (mat as THREE.MeshLambertMaterial).isMeshLambertMaterial === true;
  const bas = (mat as THREE.MeshBasicMaterial).isMeshBasicMaterial === true;
  if (!lam && !bas) return false;
  const m = mat as THREE.MeshLambertMaterial & THREE.MeshBasicMaterial;
  if (m.visible === false || m.wireframe || hasCustomShader(m) || m.userData.noFold) return false;
  if (m.alphaMap || m.aoMap || m.envMap || m.lightMap || m.specularMap) return false;
  if (lam && (m.emissiveMap || m.normalMap || m.bumpMap || m.displacementMap)) return false;
  if (m.alphaHash || m.clippingPlanes?.length || !m.colorWrite) return false;
  return texOk(m.map);
}

function bucketKey(p: Piece, ignoreShadow: boolean): string {
  const m = p.mat as THREE.MeshLambertMaterial & THREE.MeshBasicMaterial;
  const lam = (m as THREE.MeshLambertMaterial).isMeshLambertMaterial === true;
  return [
    lam ? 'lam' : 'bas', m.transparent ? 1 : 0, m.side, m.depthWrite ? 1 : 0, m.depthTest ? 1 : 0,
    m.blending, m.alphaTest, m.polygonOffset ? `${m.polygonOffsetFactor}/${m.polygonOffsetUnits}` : 0,
    m.toneMapped ? 1 : 0, m.fog ? 1 : 0, m.premultipliedAlpha ? 1 : 0, m.alphaToCoverage ? 1 : 0, m.dithering ? 1 : 0,
    lam ? m.emissive.getHex() : 0, lam ? m.emissiveIntensity : 0, lam && m.flatShading ? 1 : 0,
    p.mesh.renderOrder,
    ignoreShadow ? 0 : `${p.mesh.castShadow ? 1 : 0}${p.mesh.receiveShadow ? 1 : 0}`,
  ].join(':');
}

const _n3 = new THREE.Matrix3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

/** 跟 registerDetailLod 一樣的判斷：小招牌（LOD 遠處關） */
function isLodSign(m: THREE.Mesh, mat: THREE.Material): boolean {
  const geo = m.geometry as THREE.PlaneGeometry;
  if (!(mat as THREE.MeshBasicMaterial).map || geo.type !== 'PlaneGeometry') return false;
  m.getWorldScale(_v);
  return geo.parameters.height * _v.y <= 0.8;
}

/** 跟 registerDetailLod 一樣的判斷：小零件（LOD 近處才開） */
function isLodSmall(m: THREE.Mesh, mat: THREE.Material): boolean {
  if ((mat as THREE.MeshBasicMaterial).map) return false;
  const geo = m.geometry;
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  m.getWorldScale(_v);
  return geo.boundingSphere!.radius * Math.max(_v.x, _v.y, _v.z) < 0.3;
}

function uvInRange(g: THREE.BufferGeometry, start: number, count: number): boolean {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv) return false;
  for (let i = start; i < start + count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    if (u < -1e-4 || u > 1 + 1e-4 || v < -1e-4 || v > 1 + 1e-4) return false;
  }
  return true;
}

export function mergeFacades(
  buildings: THREE.Object3D[],
  root: THREE.Object3D,
  opts: {
    skip?: (m: THREE.Mesh) => boolean;
    ignoreShadow?: boolean;
    name?: string;
    /** 各棟（合批前）的世界外框：合併後每棟仍各自做視錐判斷（用 drawRange 只畫看得到的那段） */
    boxes?: THREE.Box3[];
  } = {},
): FacadeMergeResult | null {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const nonIdx = new Map<THREE.Mesh, THREE.BufferGeometry>();
  const pieces: Piece[] = [];
  /** 多材質 mesh 只拿走部分群組時，剩下的群組要留著 */
  const partial = new Map<THREE.Mesh, { keep: { start: number; count: number; mi: number }[] }>();

  const under = (o: THREE.Object3D, b: THREE.Object3D) => {
    for (let p: THREE.Object3D | null = o; p && p !== b.parent; p = p.parent) {
      if (!p.visible || p.userData.noMerge || p.userData.noLod) return false;
    }
    return true;
  };

  for (const b of buildings) {
    b.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry || (m as THREE.InstancedMesh).isInstancedMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
      if (m.morphTargetInfluences?.length || opts.skip?.(m) || !under(m, b)) return;
      if (!m.geometry.getAttribute('position')) return;
      const src = m.geometry;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const g = src.index ? src.toNonIndexed() : src;
      const total = g.getAttribute('position').count;
      const ranges: { start: number; count: number; mi: number }[] = [];
      if (Array.isArray(m.material)) {
        for (const gr of src.groups) {
          const start = gr.start, count = Math.min(gr.count, total - gr.start);
          if (count > 0) ranges.push({ start, count, mi: gr.materialIndex ?? 0 });
        }
      } else {
        ranges.push({ start: 0, count: total, mi: 0 });
      }
      const take: Piece[] = [];
      const keep: { start: number; count: number; mi: number }[] = [];
      for (const r of ranges) {
        const mat = mats[r.mi];
        let ok = !!mat && matOk(mat);
        if (ok && (mat as THREE.MeshBasicMaterial).map && !uvInRange(g, r.start, r.count)) ok = false;
        if (ok && !Array.isArray(m.material) && isLodSmall(m, mat!)) ok = false;
        if (ok) {
          const owner = !Array.isArray(m.material) && isLodSign(m, mat!) ? b : null;
          // 透明小招牌與附近的煙排序有關：留著不合
          if (owner && (mat as THREE.Material).transparent) ok = false;
          else take.push({ mesh: m, mat: mat as Piece['mat'], start: r.start, count: r.count, owner });
        }
        if (!ok) keep.push(r);
      }
      if (!take.length) { if (g !== src) g.dispose(); return; }
      nonIdx.set(m, g);
      pieces.push(...take);
      if (keep.length) partial.set(m, { keep });
    });
  }
  if (!pieces.length) return null;

  // ── 圖集 ──
  const texs: THREE.Texture[] = [];
  for (const p of pieces) { const t = p.mat.map; if (t && !texs.includes(t)) texs.push(t); }
  type Item = { tex: THREE.Texture | null; w: number; h: number; rx: number; ry: number };
  const items: Item[] = texs.map(t => {
    const img = t.image as { width: number; height: number };
    return { tex: t, w: img.width, h: img.height, rx: t.repeat.x, ry: t.repeat.y };
  });
  const regionOf = new Map<THREE.Texture | null, Region>();
  const order = items.map((it, i) => i).sort((a, b) => Math.ceil(items[b].h * items[b].ry) - Math.ceil(items[a].h * items[a].ry));
  const pages: { w: number; h: number; regs: { it: Item; r: Region }[] }[] = [];
  const align = (n: number) => Math.ceil(n / 8) * 8;
  let maxW = 0;
  for (const it of items) maxW = Math.max(maxW, align(Math.ceil(it.w * it.rx) + PAD * 2));
  const pageW = Math.min(MAX_ATLAS, Math.max(512, 1 << Math.ceil(Math.log2(maxW))));
  {
    let page = -1, x = 0, y = 0, shelfH = 0;
    const newPage = () => { pages.push({ w: pageW, h: 0, regs: [] }); page = pages.length - 1; x = 0; y = 0; shelfH = 0; };
    newPage();
    for (const i of order) {
      const it = items[i];
      const rw = Math.ceil(it.w * it.rx), rh = Math.ceil(it.h * it.ry);
      const cw = align(rw + PAD * 2), ch = align(rh + PAD * 2);
      if (cw > pageW || ch > MAX_ATLAS) return null;
      if (x + cw > pageW) { y += shelfH; x = 0; shelfH = 0; }
      if (y + ch > MAX_ATLAS) { newPage(); }
      const r: Region = { x: x + PAD, y: y + PAD, w: it.w, h: it.h, rx: it.rx, ry: it.ry, page };
      pages[page].regs.push({ it, r });
      regionOf.set(it.tex, r);
      x += cw;
      shelfH = Math.max(shelfH, ch);
      pages[page].h = Math.max(pages[page].h, y + shelfH);
    }
  }
  const pageTex: (THREE.CanvasTexture | null)[] = [];
  let aniso = 1;
  for (const t of texs) aniso = Math.max(aniso, t.anisotropy);
  for (const pg of pages) {
    if (!pg.regs.length) { pageTex.push(null); continue; }
    const cv = document.createElement('canvas');
    cv.width = pg.w;
    cv.height = align(pg.h);
    const c = cv.getContext('2d')!;
    c.imageSmoothingEnabled = false;
    for (const { it, r } of pg.regs) {
      const rw = Math.ceil(it.w * it.rx), rh = Math.ceil(it.h * it.ry);
      if (!it.tex) continue;
      const img = it.tex.image as CanvasImageSource;
      const wrapS = it.tex.wrapS === THREE.RepeatWrapping, wrapT = it.tex.wrapT === THREE.RepeatWrapping;
      // 一格一格貼（含四周 PAD）：可鋪的方向照樣鋪過去，夾邊的方向拉最邊那一排
      // v=0 對齊區塊底邊（整數列），整數 v 的格線都落在整數列上
      const yBot = r.y + rh;
      const x0 = r.x - PAD, x1 = r.x + rw + PAD, y0 = r.y - PAD, y1 = r.y + rh + PAD;
      const colTiles: [number, number, number, number][] = []; // [dstX, dstW, srcX, srcW]
      const rowTiles: [number, number, number, number][] = [];
      // 欄
      if (wrapS) {
        for (let tx = r.x - Math.ceil(PAD / it.w) * it.w; tx < x1; tx += it.w) {
          const a = Math.max(tx, x0), b = Math.min(tx + it.w, x1);
          if (b > a) colTiles.push([a, b - a, a - tx, b - a]);
        }
      } else {
        colTiles.push([x0, PAD, 0, 1], [r.x, it.w, 0, it.w], [r.x + it.w, PAD, it.w - 1, 1]);
      }
      // 列
      if (wrapT) {
        for (let ty = yBot - Math.ceil((yBot - y0) / it.h) * it.h; ty < y1; ty += it.h) {
          const a = Math.max(ty, y0), b = Math.min(ty + it.h, y1);
          if (b > a) rowTiles.push([a, b - a, a - ty, b - a]);
        }
      } else {
        rowTiles.push([y0, PAD, 0, 1], [r.y, it.h, 0, it.h], [r.y + it.h, PAD, it.h - 1, 1]);
      }
      for (const [dx, dw, sx, sw] of colTiles) {
        for (const [dy, dh, sy, sh] of rowTiles) c.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
      }
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = aniso;
    t.needsUpdate = true;
    pageTex.push(t);
  }

  // ── 分桶、寫幾何 ──
  const ignoreShadow = !!opts.ignoreShadow;
  const buckets = new Map<string, { pieces: Piece[]; page: number; owner: THREE.Object3D | null }>();
  for (const p of pieces) {
    const reg = p.mat.map ? regionOf.get(p.mat.map)! : { page: 0 };
    // 沒貼圖的另成一包、不掛圖集：大片純色牆不必每個像素多取一次貼圖（手機省一點）
    const k = `${p.owner ? p.owner.uuid : 'east'}|${p.mat.map ? `M${reg.page}` : 'C'}|${bucketKey(p, ignoreShadow)}`;
    let b = buckets.get(k);
    if (!b) { b = { pieces: [], page: reg.page, owner: p.owner }; buckets.set(k, b); }
    b.pieces.push(p);
  }
  const group = new THREE.Group();
  group.name = opts.name ?? 'plazaEastFacade';
  group.userData.mergedStatic = true;
  const signs = new Map<THREE.Object3D, THREE.Mesh[]>();
  let created = 0;
  for (const b of buckets.values()) {
    const nV = b.pieces.reduce((n, p) => n + p.count, 0);
    const P = new Float32Array(nV * 3), N = new Float32Array(nV * 3), U = new Float32Array(nV * 2), C = new Float32Array(nV * 4);
    const pg = pages[b.page];
    const AW = pg.w, AH = align(pg.h);
    const sil: [number, number][] = [];
    const parts: { start: number; count: number; bi: number }[] = [];
    let at = 0;
    for (const p of b.pieces) {
      const bi = buildings.findIndex(x => { for (let q: THREE.Object3D | null = p.mesh; q; q = q.parent) if (q === x) return true; return false; });
      const last = parts[parts.length - 1];
      if (last && last.bi === bi && last.start + last.count === at) last.count += p.count;
      else parts.push({ start: at, count: p.count, bi });
      const g = nonIdx.get(p.mesh)!;
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      const nrm = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
      const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
      const col = p.mat.vertexColors ? g.getAttribute('color') as THREE.BufferAttribute | undefined : undefined;
      const M = new THREE.Matrix4().multiplyMatrices(toRoot, p.mesh.matrixWorld);
      _n3.getNormalMatrix(M);
      const flip = M.determinant() < 0;
      const reg = p.mat.map ? regionOf.get(p.mat.map)! : null;
      const mapped = !!p.mat.map;
      const cr = p.mat.color.r, cg = p.mat.color.g, cb = p.mat.color.b;
      const alpha = p.mat.transparent ? p.mat.opacity : 1;
      for (let k = 0; k < p.count; k++) {
        // 鏡像的 mesh：三角形頂點順序對調，正面方向才不會反
        const kk = flip ? (k % 3 === 1 ? k + 1 : k % 3 === 2 ? k - 1 : k) : k;
        const si = p.start + kk, di = at + k;
        _w.fromBufferAttribute(pos, si).applyMatrix4(M);
        P[di * 3] = _w.x; P[di * 3 + 1] = _w.y; P[di * 3 + 2] = _w.z;
        if (nrm) _w.fromBufferAttribute(nrm, si).applyMatrix3(_n3).normalize(); else _w.set(0, 1, 0);
        N[di * 3] = _w.x; N[di * 3 + 1] = _w.y; N[di * 3 + 2] = _w.z;
        if (reg && uv) {
          const u = uv.getX(si) * reg.rx, v = uv.getY(si) * reg.ry;
          U[di * 2] = (reg.x + u * reg.w) / AW;
          U[di * 2 + 1] = 1 - (reg.y + Math.ceil(reg.h * reg.ry) - v * reg.h) / AH;
        }
        const r0 = col ? col.getX(si) : 1, g0 = col ? col.getY(si) : 1, b0 = col ? col.getZ(si) : 1;
        C[di * 4] = r0 * cr; C[di * 4 + 1] = g0 * cg; C[di * 4 + 2] = b0 * cb; C[di * 4 + 3] = alpha;
      }
      // 遠景剪影只收原本會收的（沒貼圖、不是很透明的）
      if (!mapped && !(p.mat.transparent && p.mat.opacity < 0.5 && !p.mesh.userData.tpOcclude)) sil.push([at, p.count]);
      at += p.count;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(C, 4));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    const f = b.pieces[0];
    const src = f.mat as THREE.MeshLambertMaterial & THREE.MeshBasicMaterial;
    const lam = (src as THREE.MeshLambertMaterial).isMeshLambertMaterial === true;
    const anyMap = b.pieces.some(p => !!p.mat.map);
    if (!anyMap) geo.deleteAttribute('uv');
    const common = {
      map: anyMap ? pageTex[b.page] : null, vertexColors: true, color: 0xffffff,
      transparent: src.transparent, opacity: 1, side: src.side, depthWrite: src.depthWrite, depthTest: src.depthTest,
      blending: src.blending, alphaTest: src.alphaTest, polygonOffset: src.polygonOffset,
      polygonOffsetFactor: src.polygonOffsetFactor, polygonOffsetUnits: src.polygonOffsetUnits,
      toneMapped: src.toneMapped, fog: src.fog, premultipliedAlpha: src.premultipliedAlpha,
      alphaToCoverage: src.alphaToCoverage, dithering: src.dithering,
    };
    const mat = lam
      ? new THREE.MeshLambertMaterial({ ...common, emissive: src.emissive.clone(), emissiveIntensity: src.emissiveIntensity, flatShading: src.flatShading })
      : new THREE.MeshBasicMaterial(common);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = b.owner ? 'facadeSigns' : 'facadeMerged';
    mesh.castShadow = b.pieces.some(p => p.mesh.castShadow);
    mesh.receiveShadow = b.pieces.some(p => p.mesh.receiveShadow);
    mesh.renderOrder = f.mesh.renderOrder;
    // 立面玻璃類（正面朝外、不寫深度的一般混色）：後面只有不透明的店面，先畫最對（跟附近的煙／人排序不會反）
    if (!b.owner && src.transparent && !src.depthWrite && src.blending === THREE.NormalBlending && src.side === THREE.FrontSide) mesh.renderOrder = f.mesh.renderOrder - 1;
    mesh.userData.lightingBaked = true;
    mesh.userData.facadeAtlas = true;
    if (sil.length) mesh.userData.silRanges = sil;
    // 每棟一段、彼此相連（照棟的順序放）：視錐只碰到其中幾棟時，drawRange 縮到那幾段
    if (!b.owner && opts.boxes && parts.every((q, i) => q.bi >= 0 && (i === 0 || q.bi > parts[i - 1].bi))) {
      mesh.userData.facadeParts = parts.map(q => ({ start: q.start, count: q.count, box: opts.boxes![q.bi] }));
    }
    if (b.owner) {
      mesh.userData.detailSign = true;
      b.owner.add(mesh);
      // 放在棟的座標系：頂點已是 root 座標，套回棟的反矩陣
      const inv = new THREE.Matrix4().copy(b.owner.matrixWorld).invert().multiply(root.matrixWorld);
      geo.applyMatrix4(inv);
      let list = signs.get(b.owner);
      if (!list) { list = []; signs.set(b.owner, list); }
      list.push(mesh);
    } else {
      group.add(mesh);
    }
    created++;
  }

  // ── 拿掉原本的 ──
  const touched = new Set<THREE.Mesh>(pieces.map(p => p.mesh));
  const oldMats = new Set<THREE.Material>();
  const oldTex = new Set<THREE.Texture>(texs);
  let removed = 0;
  for (const m of touched) {
    for (const x of Array.isArray(m.material) ? m.material : [m.material]) oldMats.add(x);
    const part = partial.get(m);
    const g = nonIdx.get(m)!;
    if (part) {
      // 剩下的群組重組一個幾何（非索引），材質陣列照舊
      const keepGeo = new THREE.BufferGeometry();
      const n = part.keep.reduce((s, r) => s + r.count, 0);
      for (const name of Object.keys(g.attributes)) {
        const a = g.getAttribute(name) as THREE.BufferAttribute;
        const out = new (a.array.constructor as Float32ArrayConstructor)(n * a.itemSize);
        let o = 0;
        for (const r of part.keep) {
          out.set((a.array as Float32Array).subarray(r.start * a.itemSize, (r.start + r.count) * a.itemSize), o * a.itemSize);
          o += r.count;
        }
        keepGeo.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize, a.normalized));
      }
      let o = 0;
      for (const r of part.keep) { keepGeo.addGroup(o, r.count, r.mi); o += r.count; }
      if (!m.userData.sharedGeo) m.geometry.dispose();
      m.userData.sharedGeo = false;
      m.geometry = keepGeo;
      if (g !== keepGeo && g !== m.geometry) g.dispose();
    } else {
      m.parent?.remove(m);
      if (!m.userData.sharedGeo) m.geometry.dispose();
      if (g !== m.geometry) g.dispose();
      removed++;
    }
  }
  // 還有人在用的材質／貼圖留著
  for (const b of buildings) {
    b.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
        if (!x) continue;
        oldMats.delete(x);
        const t = (x as THREE.MeshBasicMaterial).map;
        if (t) oldTex.delete(t);
      }
    });
  }
  // 材質可能別處也在用（M() 快取），不主動 dispose；這幾棟自己的貼圖沒人用了就放掉
  void oldMats;
  for (const t of oldTex) t.dispose();
  if (group.children.length) root.add(group);
  return {
    group,
    signs,
    pages: pageTex.filter((t): t is THREE.CanvasTexture => !!t),
    stats: {
      pieces: pieces.length, meshesRemoved: removed, created,
      atlas: pages.map(p => `${p.w}x${align(p.h)}`).join('+'),
    },
  };
}

const _fb = new THREE.Box3();
/**
 * 合批立面的分棟裁剪：只畫視錐碰得到的那幾棟（連續一段；中間那棟看不到也一起畫，幾乎不會發生）。
 * 只改 drawRange，不動 GPU 資料。
 */
export function cullFacadeParts(group: THREE.Object3D, frustum: THREE.Frustum) {
  for (const o of group.children) {
    const m = o as THREE.Mesh;
    const parts = m.userData.facadeParts as { start: number; count: number; box: THREE.Box3 }[] | undefined;
    if (!m.isMesh || !parts) continue;
    let a = -1, z = -1;
    for (const q of parts) {
      _fb.copy(q.box);
      if (!frustum.intersectsBox(_fb)) continue;
      if (a < 0) a = q.start;
      z = q.start + q.count;
    }
    if (a < 0) { m.visible = false; continue; }
    m.visible = true;
    m.geometry.setDrawRange(a, z - a);
  }
}
