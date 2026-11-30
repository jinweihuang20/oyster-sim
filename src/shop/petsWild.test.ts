import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { PETS, findPet, makePet, petWorldScale, petRidesHead, tickPetAnim, GROUND_PET_IDS } from './pets';

describe('新寵物：太陽鸚鵡、角蛙（t2195u）', () => {
  it('上架：名稱、價格、效果跟一般寵物一樣', () => {
    for (const [id, n] of [['pt_parrot', '太陽鸚鵡'], ['pt_hfrog', '角蛙']] as const) {
      const p = findPet(id)!;
      expect(p.n).toBe(n);
      expect(p.price).toBe(3000);
      expect(p.fx).toEqual({ tickSec: 10, perTick: 1, meatDiff: 0 });
    }
    expect(new Set(PETS.map(p => p.id)).size).toBe(PETS.length);
  });
  it('模型：貼地跟著走、有睡覺符號、走路／閒置／睡覺動畫都能跑', () => {
    for (const id of ['pt_parrot', 'pt_hfrog']) {
      const g = makePet(id)!;
      expect(g).toBeTruthy();
      expect(g.userData.groundPet).toBe(true);
      expect(GROUND_PET_IDS).toContain(id);
      expect(petWorldScale(id)).toBe(1);
      expect(petRidesHead(id)).toBe(false);
      for (const st of [{ walk: true, speed: 2, sleep: false, dt: 0.1 }, { walk: false, speed: 0, sleep: false, dt: 0.1 }, { walk: false, speed: 0, sleep: true, dt: 0.1 }]) tickPetAnim(g, st);
      expect((g.userData.sleep as THREE.Object3D).visible).toBe(true);
      const bb = new THREE.Box3().setFromObject(g);
      expect(bb.max.y).toBeGreaterThan(0.1);
      expect(bb.max.y).toBeLessThan(0.3);
      expect(bb.min.y).toBeGreaterThan(-0.03);
    }
  });
});
