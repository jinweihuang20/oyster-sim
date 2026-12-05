import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import { makePlayerAvatar } from '../dm/character';
import { makeMeshHelpers } from '../dm/mesh';
import {
  setRigPlayerTag, syncLoyaltyBackTattoo,
  LOYALTY_TATTOO_TAG, IREZUMI_HALF_TAG, SPECIAL_TATTOO_TAGS,
} from './equipVisual';

/** vitest 無 DOM：刺青用 canvas，給一個能過的 stub */
beforeAll(() => {
  const g = globalThis as any;
  if (g.document?.createElement) return;
  g.document = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') return { style: {} };
      const c: any = {
        width: 0, height: 0,
        getContext: () => ({
          clearRect() {}, fillRect() {}, fillText() {}, fill() {}, beginPath() {}, arc() {}, stroke() {},
          ellipse() {}, moveTo() {}, lineTo() {}, bezierCurveTo() {}, strokeRect() {}, closePath() {},
          createLinearGradient: () => ({ addColorStop() {} }),
          createRadialGradient: () => ({ addColorStop() {} }),
          measureText: () => ({ width: 10 }),
          fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '', lineWidth: 1, lineCap: '',
          drawImage() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
        }),
      };
      return c;
    },
  };
});

const mk = () => {
  const { M, add } = makeMeshHelpers(new THREE.Scene(), true);
  return makePlayerAvatar({ shirt: 0xc45c26, hair: 0x222222, pants: 0x2a2a40 }, M, add, false);
};

describe('特殊玩家刺青', () => {
  for (const tag of SPECIAL_TATTOO_TAGS) {
    it(`#${tag}：背後精忠報國＋胸前我愛阿婆；無日式半甲`, () => {
      const rig = mk();
      setRigPlayerTag(rig, `#${tag}`);
      const back = rig.torso.getObjectByName('tattooJingzhong') as THREE.Mesh;
      const chest = rig.torso.getObjectByName('tattooAipo') as THREE.Mesh;
      expect(back).toBeTruthy();
      expect(back.position.z).toBeGreaterThan(0.1);
      // 不超出軀幹寬高（約 0.38×0.48）
      expect((back.geometry as THREE.PlaneGeometry).parameters.width).toBeLessThan(0.36);
      expect((back.geometry as THREE.PlaneGeometry).parameters.height).toBeLessThan(0.45);
      expect(chest).toBeTruthy();
      expect(chest.position.z).toBeLessThan(-0.1);
      expect((chest.geometry as THREE.PlaneGeometry).parameters.width).toBeLessThan(0.36);
      expect(rig.torso.getObjectByName('irezumiHalfShL')).toBeFalsy();
      expect(rig.upperR.children.some(c => c.name.startsWith('irezumiHalf'))).toBe(false);

      setRigPlayerTag(rig, '9999');
      expect(rig.torso.getObjectByName('tattooJingzhong')).toBeFalsy();
      expect(rig.torso.getObjectByName('tattooAipo')).toBeFalsy();
    });
  }

  it('換裝後重掛仍在', () => {
    const rig = mk();
    rig.outer.userData.playerTag = LOYALTY_TATTOO_TAG;
    syncLoyaltyBackTattoo(rig);
    expect(rig.torso.getObjectByName('tattooJingzhong')).toBeTruthy();
    expect(rig.torso.getObjectByName('tattooAipo')).toBeTruthy();
    expect(IREZUMI_HALF_TAG).toBe('89631');
  });
});
