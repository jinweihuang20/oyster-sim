import * as THREE from 'three';

/**
 * 蚵山殼堆合批：每座蚵山原本各自一個 InstancedMesh，改成全部共用一個 InstancedMesh（1 個 draw call）。
 * - 每座仍各自判斷：被藏（遠距 A 段、卸載）或整座不在視錐裡，就不抄進共用包（三角形數不會變多）；
 *   看得到的那幾座有變才重寫（轉頭時偶爾一次），平常不動 GPU 資料。
 * - 原本的 InstancedMesh 留在蚵山 group 裡只當點擊碰撞（visible=false，射線照樣打得到），
 *   殼的位置／顏色（含烘焙）都從它抄，數量照原本每座各自的 count。
 */
type Slot = {
  pile: THREE.Group;
  src: THREE.InstancedMesh;
  /** 蚵山本地的外接球（含所有殼） */
  sphere: THREE.Sphere;
};

const _m = new THREE.Matrix4();
const _rel = new THREE.Matrix4();
const _inv = new THREE.Matrix4();
const _c = new THREE.Color();
const _sph = new THREE.Sphere();

export class PileShellBatch {
  readonly group = new THREE.Group();
  private slots: Slot[] = [];
  private mat: THREE.Material | null = null;
  private geo: THREE.BufferGeometry | null = null;
  private im: THREE.InstancedMesh | null = null;
  private shownKey = '';

  constructor(private root: THREE.Object3D) {
    this.group.name = 'plazaPileShells';
    this.group.userData.noMerge = true;
    this.group.userData.lightingBaked = true;
    root.add(this.group);
  }

  /** 蚵山建好（已烘焙）後呼叫：殼堆搬進共用包 */
  add(pile: THREE.Group) {
    let src: THREE.InstancedMesh | null = null;
    for (const c of pile.children) {
      if ((c as THREE.InstancedMesh).isInstancedMesh && c.visible) { src = c as THREE.InstancedMesh; break; }
    }
    if (!src || this.slots.some(s => s.pile === pile)) return;
    if (!this.geo) { this.geo = src.geometry; this.mat = (src.material as THREE.Material).clone(); }
    else if (src.geometry !== this.geo) return;
    src.computeBoundingSphere();
    src.updateMatrix();
    const sphere = src.boundingSphere!.clone().applyMatrix4(src.matrix);
    this.slots.push({ pile, src, sphere });
    // 原本那份不畫，只留給點擊射線
    src.visible = false;
    src.userData.batched = true;
    this.rebuild();
  }

  remove(pile: THREE.Group) {
    const i = this.slots.findIndex(s => s.pile === pile);
    if (i < 0) return;
    this.slots.splice(i, 1);
    this.rebuild();
  }

  private rebuild() {
    if (this.im) { this.im.removeFromParent(); this.im.dispose(); this.im = null; }
    this.shownKey = '\u0000';
    const total = this.slots.reduce((n, s) => n + s.src.count, 0);
    if (!total || !this.geo || !this.mat) return;
    const im = new THREE.InstancedMesh(this.geo, this.mat, total);
    im.name = 'pileShellBatch';
    im.castShadow = false;
    im.renderOrder = 0;
    im.userData.sharedGeo = true;
    im.userData.lightingBaked = true;
    im.setColorAt(0, _c.setRGB(1, 1, 1));
    im.count = 0;
    im.visible = false;
    // 每座自己做視錐判斷，共用包不再整包裁剪
    im.frustumCulled = false;
    this.im = im;
    this.group.add(im);
  }

  private shownNow(s: Slot) {
    for (let p: THREE.Object3D | null = s.pile; p && p !== this.root; p = p.parent) if (!p.visible) return false;
    return !!s.pile.parent;
  }

  /** 每幀：看得到的蚵山組合有變才重寫 */
  sync(frustum: THREE.Frustum | null) {
    const im = this.im;
    if (!im) return;
    let key = '';
    const shown: Slot[] = [];
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!this.shownNow(s)) continue;
      if (frustum) {
        s.pile.updateWorldMatrix(true, false);
        _sph.copy(s.sphere).applyMatrix4(s.pile.matrixWorld);
        if (!frustum.intersectsSphere(_sph)) continue;
      }
      shown.push(s);
      key += i + ',';
    }
    if (key === this.shownKey) return;
    this.shownKey = key;
    this.root.updateWorldMatrix(true, false);
    _inv.copy(this.root.matrixWorld).invert();
    let n = 0;
    for (const s of shown) {
      s.pile.updateWorldMatrix(true, false);
      s.src.updateMatrix();
      _rel.multiplyMatrices(_inv, s.pile.matrixWorld).multiply(s.src.matrix);
      for (let k = 0; k < s.src.count; k++) {
        s.src.getMatrixAt(k, _m);
        im.setMatrixAt(n, _m.premultiply(_rel));
        if (s.src.instanceColor) s.src.getColorAt(k, _c); else _c.setRGB(1, 1, 1);
        im.setColorAt(n, _c);
        n++;
      }
    }
    im.count = n;
    im.visible = n > 0;
    if (!n) return;
    im.instanceMatrix.clearUpdateRanges();
    im.instanceMatrix.addUpdateRange(0, n * 16);
    im.instanceMatrix.needsUpdate = true;
    im.instanceColor!.clearUpdateRanges();
    im.instanceColor!.addUpdateRange(0, n * 3);
    im.instanceColor!.needsUpdate = true;
  }

  dispose() {
    if (this.im) { this.im.removeFromParent(); this.im.dispose(); this.im = null; }
    this.slots.length = 0;
    this.mat?.dispose();
    this.mat = null;
    this.group.removeFromParent();
  }
}
