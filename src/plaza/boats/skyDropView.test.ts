import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { normSkyDrop } from './skyDrop';
import { skyPullKey, closeSkyDropView, onSkyDelivered, onSkyDropEvt, onSkyDropState, openSkyDropView, skyCarrySlowK, skyDropDbg, skyRadarNow, tickSkyDropView } from './skyDropView';

const base = (stage: string, extra: Record<string, unknown> = {}, now = 5_000_000) =>
  normSkyDrop({ id: 1, stage, startIn: -1000, endIn: 600_000, x: -100, z: 20, sp: 'jinbei', fishId: 5, landIn: stage === 'drop' ? 4_000 : 0, goalX: -54, goalZ: 0, goalR: 4, carryBoat: 2, carryConn: 'c', ...extra }, now)!;

describe('搶巨物畫面：狀態對應', () => {
  it('落下中畫陰影，浮著畫浮魚，護送畫甲板上的魚，交貨圈在進行中出現', () => {
    const scene = new THREE.Scene();
    openSkyDropView({ scene, net: () => null, myBoat: () => null, pos: () => ({ x: -100, z: 20 }), boats: () => [{ id: 2, x: -70, z: 5, h: 0 }] });
    onSkyDropState(base('drop'), true);
    tickSkyDropView(0.016, 5_000_000 + 500);
    // 交貨圈只在有人護送（carry）時顯示，落下中不顯示
    expect(skyDropDbg().goal).toBe(false);
    onSkyDropEvt({ type: 'upd', drop: base('float'), kind: 'land' } as never);
    tickSkyDropView(0.016, 5_000_001);
    expect(skyDropDbg().float).toBe(true);
    expect(skyDropDbg().goal).toBe(false);
    expect(skyRadarNow({ x: 0, z: 0 }, 100, 5_000_001).map(m => m.kind)).toEqual(['fish']);
    onSkyDropEvt({ type: 'upd', drop: base('carry'), kind: 'caught' } as never);
    tickSkyDropView(0.016, 5_000_002);
    expect(skyDropDbg().float).toBe(false);
    expect(skyDropDbg().goal).toBe(true);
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

describe('搶巨物：交貨後甲板魚、雷達載魚標記、船速都要清掉', () => {
  const boats = () => [{ id: 2, x: -70, z: 5, h: 0 }];
  const deckCount = (scene: THREE.Scene) => scene.children.filter(o => o.name === 'skyCtfFish' && o.position.y > 0.2).length;
  function setup() {
    const scene = new THREE.Scene();
    openSkyDropView({ scene, net: () => null, myBoat: () => ({ id: 2, x: -70, z: 5, h: 0 }), myConn: () => 'c', boats });
    onSkyDropState(base('carry'), true);
    tickSkyDropView(0.016, 5_000_000);
    expect(deckCount(scene)).toBe(1);
    expect(skyRadarNow({ x: 0, z: 0 }, 100, 5_000_000).some(m => m.kind === 'carrier')).toBe(true);
    expect(skyCarrySlowK(2)).toBe(0.8);
    return scene;
  }
  function checkClean(scene: THREE.Scene) {
    tickSkyDropView(0.016, 5_000_100);
    expect(deckCount(scene)).toBe(0);
    expect(skyRadarNow({ x: 0, z: 0 }, 100, 5_000_100).some(m => m.kind === 'carrier')).toBe(false);
    expect(skyCarrySlowK(2)).toBe(1);
  }
  const idle = () => base('idle', { carryBoat: -1, carryConn: '' });
  const delivered = () => ({ connId: 'c', by: 'C', name: '鯨鯊', raw: null });

  it('新伺服器：upd(delivered, idle) 之後 SkyDropDelivered', () => {
    const scene = setup();
    onSkyDropEvt({ type: 'upd', drop: idle(), kind: 'delivered' } as never);
    onSkyDelivered(delivered());
    checkClean(scene); closeSkyDropView();
  });
  it('舊伺服器：upd(delivered) 的狀態仍是 carry，靠 SkyDropDelivered 清掉', () => {
    const scene = setup();
    onSkyDropEvt({ type: 'upd', drop: base('carry'), kind: 'delivered' } as never);
    onSkyDelivered(delivered());
    checkClean(scene); closeSkyDropView();
  });
  it('順序相反：先 SkyDropDelivered，再收到舊的 carry 狀態？不會，之後的 idle 狀態即可', () => {
    const scene = setup();
    onSkyDelivered(delivered());
    checkClean(scene);
    onSkyDropState(idle(), true);
    checkClean(scene); closeSkyDropView();
  });
  it('只收到下一個 state（重連）：idle 就清掉', () => {
    const scene = setup();
    onSkyDropState(idle(), true);
    checkClean(scene); closeSkyDropView();
  });
  it('撞掉魚（dropfish）：回到 float，甲板魚與載魚標記清掉', () => {
    const scene = setup();
    onSkyDropEvt({ type: 'upd', drop: base('float', { carryBoat: -1, carryConn: '' }), kind: 'dropfish' } as never);
    checkClean(scene); closeSkyDropView();
  });
  it('活動結束：全部清掉', () => {
    const scene = setup();
    onSkyDropEvt({ type: 'end', drop: null, reason: 'time' } as never);
    tickSkyDropView(0.016, 5_000_100);
    expect(deckCount(scene)).toBe(0);
    expect(skyCarrySlowK(2)).toBe(1);
    expect(skyRadarNow({ x: 0, z: 0 }, 100, 5_000_100)).toEqual([]);
    closeSkyDropView();
  });

  const fishIn = (scene: THREE.Scene) => scene.children.filter(o => o.name === 'skyCtfFish');
  it('巨物從船上掉回海裡後，浮魚模型要重新出現在掉落位置', () => {
    const scene = new THREE.Scene();
    openSkyDropView({ scene, net: () => null, myBoat: () => null, pos: () => ({ x: -100, z: 20 }), boats: () => [{ id: 2, x: -70, z: 5, h: 0 }] });
    onSkyDropState(base('float'), true);
    tickSkyDropView(0.016, 5_000_000);
    expect(fishIn(scene).length).toBe(1);
    onSkyDropEvt({ type: 'upd', drop: base('carry'), kind: 'caught' } as never);
    tickSkyDropView(0.016, 5_000_001);
    // 被撈上船後，海面上沒有浮魚，只有甲板上的魚
    expect(fishIn(scene).filter(o => o.position.y <= 0.2).length).toBe(0);
    // 載魚船被撞／斷線，伺服器把魚放回掉落點 (x=-90, z=8)，狀態回到 float
    onSkyDropEvt({ type: 'upd', drop: base('float', { x: -90, z: 8, carryBoat: -1, carryConn: '' }), kind: 'dropfish' } as never);
    tickSkyDropView(0.016, 5_000_002);
    tickSkyDropView(0.016, 5_000_003);
    const floating = fishIn(scene).filter(o => o.position.y <= 0.2);
    expect(floating.length).toBe(1);
    expect(floating[0].position.x).toBeCloseTo(-90);
    expect(floating[0].position.z).toBeCloseTo(8);
    // 再撈一次、再掉一次，也一樣要看得到
    onSkyDropEvt({ type: 'upd', drop: base('carry'), kind: 'caught' } as never);
    tickSkyDropView(0.016, 5_000_004);
    onSkyDropEvt({ type: 'upd', drop: base('float', { x: -80, z: 3, carryBoat: -1, carryConn: '' }), kind: 'dropfish' } as never);
    tickSkyDropView(0.016, 5_000_005);
    expect(fishIn(scene).filter(o => o.position.y <= 0.2).length).toBe(1);
    closeSkyDropView();
  });
  it('交貨點只在護送中顯示：橘色圓圈加「交貨點」標記，其他階段隱藏', () => {
    const scene = new THREE.Scene();
    openSkyDropView({ scene, net: () => null, myBoat: () => null, pos: () => ({ x: -100, z: 20 }), boats: () => [{ id: 2, x: -70, z: 5, h: 0 }] });
    const hasRing = () => scene.children.some(o => (o as THREE.Mesh).isMesh && o.name !== '' && (o as THREE.Mesh).geometry instanceof THREE.RingGeometry) || scene.children.some(o => (o as THREE.Mesh).geometry instanceof THREE.RingGeometry);
    for (const st of ['drop', 'float']) {
      onSkyDropState(base(st), true);
      tickSkyDropView(0.016, 5_000_000);
      expect(hasRing()).toBe(false);
      expect(scene.getObjectByName('skyGoalMark')).toBeUndefined();
    }
    onSkyDropState(base('carry'), true);
    tickSkyDropView(0.016, 5_000_001);
    expect(hasRing()).toBe(true);
    const mark = scene.getObjectByName('skyGoalMark')!;
    expect(mark).toBeTruthy();
    expect(mark.position.x).toBeCloseTo(-54);
    expect(mark.position.z).toBeCloseTo(0);
    const ring = scene.children.find(o => (o as THREE.Mesh).geometry instanceof THREE.RingGeometry) as THREE.Mesh;
    const col = (ring.material as THREE.MeshBasicMaterial).color;
    expect(col.r).toBeGreaterThan(col.g);
    expect(col.b).toBeLessThan(col.g);
    let sprites = 0; mark.traverse(o => { if ((o as THREE.Sprite).isSprite) sprites++; });
    // node 測試環境沒有 document（畫不出文字貼圖），瀏覽器才會有文字標記
    expect(sprites).toBe(typeof document === 'undefined' ? 0 : 1);
    onSkyDropState(base('float', { carryBoat: -1, carryConn: '' }), true);
    tickSkyDropView(0.016, 5_000_002);
    expect(hasRing()).toBe(false);
    expect(scene.getObjectByName('skyGoalMark')).toBeUndefined();
    onSkyDropEvt({ type: 'end', drop: null, reason: 'time' } as never);
    tickSkyDropView(0.016, 5_000_003);
    expect(scene.children.length).toBe(0);
    closeSkyDropView();
  });
});

describe('搶巨物：按「拉」的距離判定與協定退回', () => {
  function net() {
    const calls: string[] = [];
    const n = {
      skyDropPull: async (on: boolean, v: number) => { calls.push('pull:' + on + ':' + v); return { ok: true }; },
      skyDropReel: async (reel: boolean, dir: number, v: number) => { calls.push('reel:' + reel + ':' + dir + ':' + v); return { ok: true }; },
    };
    return { calls, n };
  }
  const flush = () => new Promise(r => setTimeout(r, 0));
  function open(boatX: number, ver: number) {
    const scene = new THREE.Scene();
    const { calls, n } = net();
    let synced = 0;
    openSkyDropView({ scene, net: () => n as never, myBoat: () => ({ id: 2, x: boatX, z: 20, h: 0, v: 0 }), myConn: () => 'c', boats: () => [{ id: 2, x: boatX, z: 20, h: 0 }], syncPos: () => { synced++; } });
    onSkyDropState(base('float', { ver, carryBoat: -1, carryConn: '' }), true);
    tickSkyDropView(0.016, 5_000_000);
    return { calls, scene, synced: () => synced };
  }
  it('v8：船軸離魚 7 m（以前客戶端會送、伺服器邊緣才擋）現在本機就提示太遠，不送', async () => {
    const o = open(-93, 8); // 魚在 x=-100
    expect(skyPullKey(true)).toBe(true);
    await flush();
    expect(o.calls).toEqual([]);
    closeSkyDropView();
  });
  it('v8：5 m 內按「拉」先送最新船位再甩線（協定 8）；拉扯畫面開不起來就馬上放開', async () => {
    const o = open(-95, 8);
    expect(skyPullKey(true)).toBe(true);
    await flush(); await flush();
    expect(o.synced()).toBe(1);
    expect(o.calls[0]).toBe('pull:true:8');
    // 測試環境沒有釣魚畫面（plazaFish 沒初始化）＝開不起來 → 送放開，不會卡在拉扯中
    expect(o.calls).toContain('pull:false:8');
    expect(skyDropDbg().fighting).toBe(false);
    closeSkyDropView();
  });
  it('舊伺服器（v7）：照舊按住拉、放開送放開', async () => {
    const o = open(-95, 7);
    expect(skyPullKey(true)).toBe(true);
    expect(skyDropDbg().held).toBe(true);
    skyPullKey(false);
    await flush();
    expect(o.calls).toEqual(['pull:true:8', 'pull:false:8']);
    closeSkyDropView();
  });
});

describe('搶巨物：浮在海面的巨物跟著共用的魚衝方向轉', () => {
  const holder = (scene: THREE.Scene) => scene.children.find(o => o.name === 'skyCtfFish')!;
  it('有人拉、魚往右衝：魚頭轉向右邊並往右偏；都放開後回到原本方向', () => {
    const scene = new THREE.Scene();
    openSkyDropView({ scene, net: () => null, myBoat: () => ({ id: 2, x: -95, z: 20, h: 0 }), myConn: () => 'x', boats: () => [] });
    const pull = (run: number, holding = true) => ({ connId: 'a', boat: 1, nick: 'A', p: 0.3, holding, prog: 0.3, ten: 0.5, run, runIn: 60_000, nextRun: 0, reel: true });
    onSkyDropState(base('float', { ver: 8, carryBoat: -1, carryConn: '', pulls: [pull(1)] }), true);
    for (let i = 0; i < 60; i++) tickSkyDropView(0.05, 5_000_000 + i * 50);
    const h = holder(scene);
    expect(h.position.z).toBeGreaterThan(20.5);
    expect(-Math.sin(h.rotation.y)).toBeGreaterThan(0.3);
    onSkyDropState(base('float', { ver: 8, carryBoat: -1, carryConn: '', pulls: [pull(-1)] }), true);
    for (let i = 0; i < 60; i++) tickSkyDropView(0.05, 5_004_000 + i * 50);
    expect(h.position.z).toBeLessThan(19.5);
    expect(-Math.sin(h.rotation.y)).toBeLessThan(-0.3);
    onSkyDropState(base('float', { ver: 8, carryBoat: -1, carryConn: '', pulls: [pull(-1, false)] }), true);
    for (let i = 0; i < 80; i++) tickSkyDropView(0.05, 5_008_000 + i * 50);
    expect(Math.abs(h.position.z - 20)).toBeLessThan(0.01);
    expect(Math.abs(h.rotation.y)).toBeLessThan(0.01);
    closeSkyDropView();
  });
  it('照伺服器先排好的時間換方向（runIn 之後換成 nextRun）', () => {
    const scene = new THREE.Scene();
    openSkyDropView({ scene, net: () => null, myBoat: () => ({ id: 2, x: -95, z: 20, h: 0 }), myConn: () => 'x', boats: () => [] });
    const now = 5_000_000;
    onSkyDropState(base('float', { ver: 8, carryBoat: -1, carryConn: '', pulls: [{ connId: 'a', boat: 1, nick: 'A', p: 0.3, holding: true, prog: 0.3, ten: 0.5, run: 0, runIn: 500, nextRun: 1, reel: true }] }, now), true);
    for (let i = 0; i < 6; i++) tickSkyDropView(0.05, now + i * 50);
    const h = holder(scene);
    expect(Math.abs(h.position.z - 20)).toBeLessThan(0.05);
    for (let i = 0; i < 40; i++) tickSkyDropView(0.05, now + 600 + i * 50);
    expect(h.position.z).toBeGreaterThan(20.5);
    closeSkyDropView();
  });
});
