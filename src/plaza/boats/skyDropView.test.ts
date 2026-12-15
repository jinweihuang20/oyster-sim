import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { normSkyDrop } from './skyDrop';
import { closeSkyDropView, onSkyDropEvt, onSkyDropState, openSkyDropView, skyCarrySlowK, skyDropDbg, skyRadarNow, tickSkyDropView } from './skyDropView';

const base = (stage: string, extra: Record<string, unknown> = {}, now = 5_000_000) =>
  normSkyDrop({ id: 1, stage, startIn: -1000, endIn: 600_000, x: -100, z: 20, sp: 'jinbei', fishId: 5, landIn: stage === 'drop' ? 4_000 : 0, goalX: -54, goalZ: 0, goalR: 4, carryBoat: 2, carryConn: 'c', ...extra }, now)!;

describe('搶巨物畫面：狀態對應', () => {
  it('落下中畫陰影，浮著畫浮魚，護送畫甲板上的魚，交貨圈在進行中出現', () => {
    const scene = new THREE.Scene();
    openSkyDropView({ scene, net: () => null, myBoat: () => null, pos: () => ({ x: -100, z: 20 }), boats: () => [{ id: 2, x: -70, z: 5, h: 0 }] });
    onSkyDropState(base('drop'), true);
    tickSkyDropView(0.016, 5_000_000 + 500);
    expect(skyDropDbg().goal).toBe(true);
    onSkyDropEvt({ type: 'upd', drop: base('float'), kind: 'land' } as never);
    tickSkyDropView(0.016, 5_000_001);
    expect(skyDropDbg().float).toBe(true);
    expect(skyRadarNow({ x: 0, z: 0 }, 100, 5_000_001).map(m => m.kind)).toEqual(['fish', 'goal']);
    onSkyDropEvt({ type: 'upd', drop: base('carry'), kind: 'caught' } as never);
    tickSkyDropView(0.016, 5_000_002);
    expect(skyDropDbg().float).toBe(false);
    expect(skyRadarNow({ x: 0, z: 0 }, 100, 5_000_002).map(m => m.kind)).toEqual(['carrier', 'goal']);
    onSkyDropEvt({ type: 'end', drop: null, reason: 'time' } as never);
    tickSkyDropView(0.016, 5_000_003);
    expect(scene.children.length).toBe(0);
    closeSkyDropView();
  });
  it('載魚船速：只有自己載魚時是 0.8', () => {
    const scene = new THREE.Scene();
    openSkyDropView({ scene, net: () => null, myBoat: () => null, myConn: () => 'c' });
    onSkyDropState(base('carry'), true);
    expect(skyCarrySlowK(2)).toBe(0.8);
    expect(skyCarrySlowK(3)).toBe(1);
    closeSkyDropView();
    expect(skyCarrySlowK(2)).toBe(1);
  });
  it('長時間多輪切換不會累積場景物件', () => {
    const scene = new THREE.Scene();
    openSkyDropView({ scene, net: () => null, myBoat: () => null, pos: () => ({ x: -90, z: 0 }), boats: () => [{ id: 2, x: -70, z: 5, h: 0 }] });
    onSkyDropState(base('idle'), true);
    let max = 0;
    const stages = ['idle', 'drop', 'float', 'carry'];
    for (let i = 0; i < 400; i++) {
      const now = 5_000_000 + i * 1000;
      onSkyDropEvt({ type: 'upd', drop: base(stages[i % 4], {}, now), kind: 'sync' } as never);
      tickSkyDropView(0.016, now);
      max = Math.max(max, scene.children.length);
    }
    expect(max).toBeLessThanOrEqual(4);
    closeSkyDropView();
    expect(scene.children.length).toBe(0);
  });
});
