import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SKY_DROP, normSkyDrop } from './skyDrop';
import { closeSkyDropView, onSkyDropEvt, openSkyDropView, skyDropDbg, skyRadarNow, tickSkyDropView } from './skyDropView';

/** 無頭模擬 30 分鐘連續掉落：每 1.5 秒一條，落地前 15 秒才加進清單（同伺服器的滾動排程）；驗證沒有東西越積越多 */
function run(lo: boolean, ms: number, step = 100) {
  const scene = new THREE.Scene();
  const me = { x: -80, z: 0 };
  openSkyDropView({ scene, net: () => null, myBoat: () => null, lo: () => lo, pos: () => me });
  const T0 = 5_000_000;
  const sp = ['kajiki', 'maguro', 'samekiri', 'suzuki'];
  let nid = 1, nextLand = T0 + 5_000, genTo = T0;
  const base = normSkyDrop({ id: 1, phase: 'run', x: -82, z: 0, r: 80, startIn: 0, endIn: ms + 60_000, place: '整片海面', minutes: 30, ringR: 4, drops: [] }, T0)!;
  onSkyDropEvt({ type: 'start', drop: base, fishId: 0, by: '' } as never);
  let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  let maxFalls = 0, maxShadows = 0, maxFish = 0, maxScene = 0, maxPool = 0, maxRadar = 0, splashes = 0;
  for (let now = T0; now <= T0 + ms; now += step) {
    if (genTo < now + 15_000) {
      const add: { id: number; landIn: number; x: number; z: number; sp: string; state: string }[] = [];
      while (nextLand < now + 15_000) {
        add.push({ id: nid++, landIn: nextLand - now, x: -140 + rnd() * 115, z: -75 + rnd() * 150, sp: sp[nid % sp.length], state: 'wait' });
        nextLand += 1_000 + rnd() * 1_000;
      }
      genTo = now + 15_000;
      const d = normSkyDrop({ id: 1, phase: 'run', x: -82, z: 0, r: 80, startIn: 0, endIn: ms + 60_000, place: '整片海面', minutes: 30, ringR: 4, drops: add }, now)!;
      onSkyDropEvt({ type: 'add', drop: d, fishId: 0, by: '' } as never);
    }
    tickSkyDropView(step / 1000, now);
    const dbg = skyDropDbg();
    maxFalls = Math.max(maxFalls, dbg.falls); maxShadows = Math.max(maxShadows, dbg.shadows); maxFish = Math.max(maxFish, dbg.fish);
    maxScene = Math.max(maxScene, scene.children.length); maxPool = Math.max(maxPool, dbg.shadowPool + dbg.fishPool);
    maxRadar = Math.max(maxRadar, skyRadarNow(me, 100, now).length);
  }
  const total = nid - 1;
  const end = skyDropDbg();
  closeSkyDropView();
  return { maxFalls, maxShadows, maxFish, maxScene, maxPool, maxRadar, total, end, splashes, left: scene.children.length };
}

describe('巨物天降畫面：30 分鐘連續掉落不會越積越多', () => {
  it('一般模式：空中最多 20 條、清單只留最近的、場景物件有上限', () => {
    const r = run(false, 30 * 60_000);
    expect(r.total).toBeGreaterThan(1000);
    expect(r.maxFalls).toBeLessThanOrEqual(SKY_DROP.maxFalls);
    expect(r.maxFalls).toBeGreaterThan(0);
    expect(r.maxShadows).toBeGreaterThan(0);
    expect(r.maxFish).toBeLessThan(40);
    expect(r.maxScene).toBeLessThan(80);
    expect(r.maxPool).toBeLessThanOrEqual(24 * 5);
    expect(r.maxRadar).toBeLessThanOrEqual(SKY_DROP.radarMax);
    expect(r.left).toBe(0);
  });
  it('省電模式：仍然畫掉下來的魚，但最多 8 條', () => {
    const r = run(true, 5 * 60_000);
    expect(r.maxFalls).toBeGreaterThan(0);
    expect(r.maxFalls).toBeLessThanOrEqual(SKY_DROP.maxFallsLo);
    expect(r.left).toBe(0);
  });
});
