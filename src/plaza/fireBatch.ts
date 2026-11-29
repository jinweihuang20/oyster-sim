import * as THREE from 'three';
import type { CharcoalFireFx, CharcoalFireParts } from './fireFx';

/**
 * 烤蚵台炭火合批：幾台烤爐的炭床／炭塊（冷＋熱）／炭光／煙，各合成一個 InstancedMesh。
 * 每台原本的 InstancedMesh 照樣由自己的 tick 更新（只是不畫），這裡每幀把看得到的那幾台抄進共用包：
 * - 每台各自的燒紅程度、炭光顏色／透明度、煙的濃淡改成每個 instance 的屬性，跟原本各台一模一樣；
 * - 每台仍用原本那顆固定外接球做視錐判斷，看不到或被藏（遠距 A 段）就不抄進去。
 */
type Member = { fx: CharcoalFireFx; p: CharcoalFireParts; lastStamp: number };

const COLD_HEX = 0x1a120e;

function emisLambert() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 iEmis;\nvarying vec3 vIEmis;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvIEmis = iEmis;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vIEmis;')
      .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive + vIEmis;');
  };
  m.customProgramCacheKey = () => 'fireBatchEmis';
  return m;
}

function alphaBasic(key: string) {
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float iAlpha;\nvarying float vIAlpha;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvIAlpha = iAlpha;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vIAlpha;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity * vIAlpha );');
  };
  m.customProgramCacheKey = () => key;
  return m;
}

const _rootInv = new THREE.Matrix4();
const _rel = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _sph = new THREE.Sphere();
const _c = new THREE.Color();
const _e = new THREE.Color();

type Pack = {
  im: THREE.InstancedMesh;
  cap: number;
  extra?: THREE.InstancedBufferAttribute;
};

export class CharcoalFireBatch {
  readonly group = new THREE.Group();
  private members: Member[] = [];
  private bed: Pack | null = null;
  private coal: Pack | null = null;
  private glow: Pack | null = null;
  private smoke: Pack | null = null;
  private bedGeo: THREE.BufferGeometry | null = null;
  private mats = {
    bed: new THREE.MeshLambertMaterial({ color: COLD_HEX }),
    coal: emisLambert(),
    glow: alphaBasic('fireBatchGlow'),
    smoke: alphaBasic('fireBatchSmoke'),
  };
  private shownKey = '';

  constructor(private root: THREE.Object3D) {
    this.group.name = 'plazaGrillFire';
    this.group.userData.noMerge = true;
    this.group.userData.lightingBaked = true;
    root.add(this.group);
  }

  /** 只收沒有火舌／火星、炭床尺寸一樣的炭火（烤蚵台） */
  add(fx: CharcoalFireFx): boolean {
    const p = fx.parts;
    if (!p || p.flameIM || p.flameTipIM || p.emberIM || this.members.some(m => m.fx === fx)) return false;
    const bg = p.bed.geometry;
    if (this.bedGeo) {
      const a = this.bedGeo.getAttribute('position'), b = bg.getAttribute('position');
      if (a.count !== b.count) return false;
      bg.computeBoundingBox(); this.bedGeo.computeBoundingBox();
      if (!bg.boundingBox!.equals(this.bedGeo.boundingBox!)) return false;
    }
    this.members.push({ fx, p, lastStamp: -1 });
    for (const o of [p.bed, p.coldIM, p.hotIM, p.glowIM, p.smokeIM]) if (o) o.visible = false;
    this.rebuild();
    return true;
  }

  remove(fx: CharcoalFireFx) {
    const i = this.members.findIndex(m => m.fx === fx);
    if (i < 0) return;
    this.members.splice(i, 1);
    this.rebuild();
  }

  private makePack(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, extra: 'iEmis' | 'iAlpha' | null, renderOrder: number, color: boolean): Pack | null {
    if (cap <= 0) return null;
    const g = geo.clone();
    let attr: THREE.InstancedBufferAttribute | undefined;
    if (extra === 'iEmis') { attr = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); g.setAttribute('iEmis', attr); }
    if (extra === 'iAlpha') { attr = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1); g.setAttribute('iAlpha', attr); }
    attr?.setUsage(THREE.DynamicDrawUsage);
    const im = new THREE.InstancedMesh(g, mat, cap);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (color) { im.setColorAt(0, _c.setRGB(1, 1, 1)); im.instanceColor!.setUsage(THREE.DynamicDrawUsage); }
    im.count = 0;
    im.visible = false;
    im.castShadow = false;
    im.renderOrder = renderOrder;
    // 每幀自己依每台的外接球挑，共用包本身不再裁剪
    im.frustumCulled = false;
    im.userData.lightingBaked = true;
    this.group.add(im);
    return { im, cap, extra: attr };
  }

  private dropPack(pk: Pack | null) {
    if (!pk) return;
    pk.im.removeFromParent();
    pk.im.geometry.dispose();
    pk.im.dispose();
  }

  private rebuild() {
    for (const k of ['bed', 'coal', 'glow', 'smoke'] as const) { this.dropPack(this[k]); this[k] = null; }
    this.shownKey = '';
    const ms = this.members;
    if (!ms.length) { this.bedGeo = null; return; }
    this.bedGeo = ms[0].p.bed.geometry;
    let nCoal = 0, nGlow = 0, nSmoke = 0;
    let coalGeo: THREE.BufferGeometry | null = null, glowGeo: THREE.BufferGeometry | null = null, smokeGeo: THREE.BufferGeometry | null = null;
    for (const { p } of ms) {
      if (p.coldIM) { nCoal += p.coldIM.count; coalGeo ??= p.coldIM.geometry; }
      if (p.hotIM) { nCoal += p.hotIM.count; coalGeo ??= p.hotIM.geometry; }
      if (p.glowIM) { nGlow += p.glowIM.count; glowGeo ??= p.glowIM.geometry; }
      if (p.smokeIM) { nSmoke += p.smokeIM.count; smokeGeo ??= p.smokeIM.geometry; }
    }
    this.bed = this.makePack(this.bedGeo, this.mats.bed, ms.length, null, 0, false);
    if (coalGeo) this.coal = this.makePack(coalGeo, this.mats.coal, nCoal, 'iEmis', 0, true);
    if (glowGeo) this.glow = this.makePack(glowGeo, this.mats.glow, nGlow, 'iAlpha', 2, true);
    if (smokeGeo) this.smoke = this.makePack(smokeGeo, this.mats.smoke, nSmoke, 'iAlpha', 1, true);
  }

  private visibleChain(m: Member) {
    for (let o: THREE.Object3D | null = m.fx.group; o && o !== this.root; o = o.parent) if (!o.visible) return false;
    return !!m.fx.group.parent;
  }

  /** 鏡頭定位之後、render 之前呼叫 */
  flush(frustum: THREE.Frustum) {
    if (!this.members.length) return;
    const groupOn = this.visibleChainOf(this.group);
    let key = '';
    let changed = false;
    const shown: Member[] = [];
    for (const m of this.members) {
      if (!groupOn || !this.visibleChain(m)) continue;
      m.fx.group.updateWorldMatrix(true, false);
      _sph.copy(m.p.sphere).applyMatrix4(m.fx.group.matrixWorld);
      if (!frustum.intersectsSphere(_sph)) continue;
      shown.push(m);
      key += this.members.indexOf(m) + ',';
      if (m.lastStamp !== m.p.stamp) changed = true;
    }
    if (key === this.shownKey && !changed) return;
    this.shownKey = key;
    this.root.updateWorldMatrix(true, false);
    _rootInv.copy(this.root.matrixWorld).invert();
    let nb = 0, nc = 0, ng = 0, ns = 0;
    const bed = this.bed, coal = this.coal, glow = this.glow, smoke = this.smoke;
    for (const m of shown) {
      m.lastStamp = m.p.stamp;
      const p = m.p;
      _rel.multiplyMatrices(_rootInv, m.fx.group.matrixWorld);
      if (bed) {
        p.bed.updateMatrix();
        bed.im.setMatrixAt(nb++, _m.multiplyMatrices(_rel, p.bed.matrix));
      }
      if (coal) {
        const ea = coal.extra!.array as Float32Array;
        if (p.coldIM) {
          _c.setHex(COLD_HEX);
          for (let i = 0; i < p.coldIM.count; i++) {
            p.coldIM.getMatrixAt(i, _m);
            coal.im.setMatrixAt(nc, _m.premultiply(_rel));
            coal.im.setColorAt(nc, _c);
            ea[nc * 3] = 0; ea[nc * 3 + 1] = 0; ea[nc * 3 + 2] = 0;
            nc++;
          }
        }
        if (p.hotIM) {
          _c.copy(p.hotMat.color);
          _e.copy(p.hotMat.emissive).multiplyScalar(p.hotMat.emissiveIntensity);
          for (let i = 0; i < p.hotIM.count; i++) {
            p.hotIM.getMatrixAt(i, _m);
            coal.im.setMatrixAt(nc, _m.premultiply(_rel));
            coal.im.setColorAt(nc, _c);
            ea[nc * 3] = _e.r; ea[nc * 3 + 1] = _e.g; ea[nc * 3 + 2] = _e.b;
            nc++;
          }
        }
      }
      if (glow && p.glowIM) {
        const aa = glow.extra!.array as Float32Array;
        for (let i = 0; i < p.glowIM.count; i++) {
          p.glowIM.getMatrixAt(i, _m);
          glow.im.setMatrixAt(ng, _m.premultiply(_rel));
          glow.im.setColorAt(ng, p.glowMat.color);
          aa[ng] = p.glowMat.opacity;
          ng++;
        }
      }
      if (smoke && p.smokeIM) {
        const aa = smoke.extra!.array as Float32Array;
        for (let i = 0; i < p.smokeIM.count; i++) {
          p.smokeIM.getMatrixAt(i, _m);
          smoke.im.setMatrixAt(ns, _m.premultiply(_rel));
          smoke.im.setColorAt(ns, p.smokeMat.color);
          aa[ns] = p.smokeMat.opacity;
          ns++;
        }
      }
    }
    for (const [pk, n] of [[bed, nb], [coal, nc], [glow, ng], [smoke, ns]] as const) {
      if (!pk) continue;
      pk.im.count = n;
      pk.im.visible = n > 0;
      if (!n) continue;
      pk.im.instanceMatrix.clearUpdateRanges();
      pk.im.instanceMatrix.addUpdateRange(0, n * 16);
      pk.im.instanceMatrix.needsUpdate = true;
      if (pk.im.instanceColor) {
        pk.im.instanceColor.clearUpdateRanges();
        pk.im.instanceColor.addUpdateRange(0, n * 3);
        pk.im.instanceColor.needsUpdate = true;
      }
      if (pk.extra) {
        pk.extra.clearUpdateRanges();
        pk.extra.addUpdateRange(0, n * pk.extra.itemSize);
        pk.extra.needsUpdate = true;
      }
    }
  }

  private visibleChainOf(o: THREE.Object3D) {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
    return true;
  }

  get drawCount() {
    let n = 0;
    for (const pk of [this.bed, this.coal, this.glow, this.smoke]) if (pk?.im.visible) n++;
    return n;
  }

  dispose() {
    for (const k of ['bed', 'coal', 'glow', 'smoke'] as const) { this.dropPack(this[k]); this[k] = null; }
    this.members.length = 0;
    for (const m of Object.values(this.mats)) m.dispose();
    this.group.removeFromParent();
  }
}
