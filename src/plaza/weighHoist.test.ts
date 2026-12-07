import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import { FISH_SPECIES, fishGeometry } from './boats/fishModel';
import { hoistShowFromLb, hoistPlaqueLines, hoistBannerCells, hoistFit, hoistFishBox, hoistFishQuat, EMPTY_HOIST_SHOW, makeWeighHoist, openWeighHoist, closeWeighHoist, hoistAttachRoot } from './boats/weighHoist';
import { HOIST, HOIST_DIM, HOIST_SLOTS, HOIST_FISH_Z, HOIST_MARGIN, HOIST_BEAM_BOTTOM, HOIST_BANNER_TOP, HOIST_BANNER_BOTTOM, HOIST_BANNER_TEX, HOIST_RAIL_TOP, HOIST_OBS_R, HOIST_WALK_PAD, hoistToWorld, weighHoistObstacles, hoistInnerWidth, hoistBannerFaces, hoistBannerCellWorld, hoistChainHang } from './hoistLayout';
import { tidalRackLayout } from './tidalFlat';
import { PROM, PROM_M, PROM_WALK_S, PLAT, SAND, onPromenade } from './promenade';
import { parseFishLb } from '../meta/fishBoard';
import { makeFishMesh } from './boats/fishModel';
import { tickTpCamOcclude, clearTpCamOcclude, listTpCamOccludeMeshes } from '../world/tpCamOcclude';

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  g.requestAnimationFrame ??= () => 0;
  g.cancelAnimationFrame ??= () => {};
  // 節點環境沒有 canvas：換成會吞掉所有繪圖指令的假的
  const ctx = new Proxy({}, { get: () => () => ({ width: 10 }), set: () => true });
  g.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
});

const row = (o: Record<string, unknown>) => ({ rank: 1, k: 'a', nick: '阿海', sp: 'suzuki', name: '鱸魚', kg: 12.34, ...o });
const lb = (rows: unknown[], mine: unknown = null) => parseFishLb({ big: { rows, mine, count: rows.length } });

describe('過磅吊架：排名位置', () => {
  const [s1, s2, s3] = HOIST_SLOTS;
  it('第一名在中間且最高；第二名在觀看者左邊、第三名在右邊', () => {
    expect(s1.rank).toBe(1); expect(s2.rank).toBe(2); expect(s3.rank).toBe(3);
    expect(s1.cx).toBe(0);
    expect(s2.cx).toBeLessThan(0);
    expect(s3.cx).toBeGreaterThan(0);
    expect(s2.cx).toBe(-s3.cx);
    expect(s1.y1).toBeGreaterThan(s2.y1);
    expect(s1.y1).toBeGreaterThan(s3.y1);
    expect(s1.y0).toBeGreaterThan(s2.y0);
  });
  it('每個格子都在頂樑下緣與橫額上緣之間、兩根立柱之內，三格互不重疊', () => {
    for (const s of HOIST_SLOTS) {
      expect(s.y1).toBeLessThan(HOIST_BEAM_BOTTOM - 0.1);
      expect(s.y0).toBeGreaterThan(HOIST_BANNER_TOP);
      expect(Math.abs(s.cx) + s.hw).toBeLessThan(HOIST_DIM.postX - HOIST_DIM.postT / 2);
    }
    expect(s2.cx + s2.hw).toBeLessThan(s1.cx - s1.hw);
    expect(s1.cx + s1.hw).toBeLessThan(s3.cx - s3.hw);
  });
  it('橫額在頂樑下方，三格中心對準正上方那條魚', () => {
    expect(HOIST_BANNER_TOP).toBeLessThan(HOIST_BEAM_BOTTOM);
    const cell = HOIST_DIM.bannerW / 3;
    expect(HOIST_SLOTS[0].cx).toBeCloseTo(0, 5);
    expect(HOIST_SLOTS[1].cx).toBeCloseTo(-cell, 5);
    expect(HOIST_SLOTS[2].cx).toBeCloseTo(cell, 5);
  });
  it('世界座標：朝向廣場（+X）；觀看者的右邊是世界 -Z；第二名在世界 +Z 側', () => {
    const f = hoistToWorld(0, 1);
    expect(f.x).toBeCloseTo(HOIST.x + 1, 5);
    expect(f.z).toBeCloseTo(HOIST.z, 5);
    expect(hoistToWorld(s3.cx, 0).z).toBeLessThan(hoistToWorld(s1.cx, 0).z);
    expect(hoistToWorld(s2.cx, 0).z).toBeGreaterThan(hoistToWorld(s1.cx, 0).z);
  });
});

describe('過磅吊架：魚縮放與位置', () => {
  it('65 種魚都完整落在每個格子裡，四周至少留約一成邊距（含尾鰭、魟類翼展）', () => {
    expect(FISH_SPECIES.length).toBeGreaterThanOrEqual(65);
    for (const sp of FISH_SPECIES) {
      const geo = fishGeometry(sp.id);
      for (const slot of HOIST_SLOTS) {
        const fit = hoistFit(geo, slot);
        expect(fit.scale).toBeGreaterThan(0.05);
        const b = hoistFishBox(geo, fit);
        const eps = 1e-3;
        const mx = HOIST_MARGIN * 2 * slot.hw, my = HOIST_MARGIN * (slot.y1 - slot.y0), mz = HOIST_MARGIN * 2 * slot.hd;
        expect(b.min.x, sp.id).toBeGreaterThanOrEqual(slot.cx - slot.hw + mx - eps);
        expect(b.max.x, sp.id).toBeLessThanOrEqual(slot.cx + slot.hw - mx + eps);
        expect(b.min.y, sp.id).toBeGreaterThanOrEqual(slot.y0 + my - eps);
        expect(b.max.y, sp.id).toBeLessThanOrEqual(slot.y1 - my + eps);
        expect(Math.abs((b.min.z + b.max.z) / 2 - 0.02), sp.id).toBeLessThan(eps);
        expect(b.max.z - b.min.z, sp.id).toBeLessThanOrEqual(2 * slot.hd + eps);
      }
    }
  });
  it('至少有一條魚剛好貼滿格子的某一個方向（確實有放大，不是縮到很小）', () => {
    const slot = HOIST_SLOTS[0];
    const geo = fishGeometry(FISH_SPECIES[0].id);
    const b = hoistFishBox(geo, hoistFit(geo, slot));
    const fillX = (b.max.x - b.min.x) / (2 * slot.hw), fillY = (b.max.y - b.min.y) / (slot.y1 - slot.y0);
    expect(Math.max(fillX, fillY)).toBeCloseTo(1 - 2 * HOIST_MARGIN, 2);
  });
  it('魚頭朝上掛著（長軸沿 Y）', () => {
    const geo = fishGeometry('suzuki');
    const q = hoistFishQuat(geo);
    const head = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    expect(head.y).toBeGreaterThan(0.99);
  });
  it('門樓不再橫跨通道：橫額下緣高過欄杆扶手；魚和鐵鉤都在橫額上方', () => {
    expect(HOIST_BANNER_BOTTOM).toBeGreaterThan(HOIST_RAIL_TOP);
    expect(HOIST.y + HOIST_BANNER_BOTTOM).toBeGreaterThan(PROM.pathY + HOIST_RAIL_TOP);
    for (const sp of FISH_SPECIES) {
      const geo = fishGeometry(sp.id);
      for (const slot of HOIST_SLOTS) {
        const fit = hoistFit(geo, slot);
        const b = hoistFishBox(geo, fit);
        const hang = hoistChainHang(b.max.y);
        const lowest = Math.min(b.min.y, hang.hookBottom);
        expect(lowest, sp.id).toBeGreaterThan(HOIST_BANNER_TOP);
        expect(hang.hookBottom, sp.id).toBeGreaterThan(HOIST_BANNER_TOP);
      }
    }
    for (const slot of HOIST_SLOTS) {
      expect(hoistChainHang(slot.y1).hookBottom).toBeGreaterThan(HOIST_BANNER_TOP);
    }
  });
});

describe('過磅吊架：資料與木牌文字', () => {
  it('前三名依序取 big.rows；缺的是 null', () => {
    const s = hoistShowFromLb(lb([row({}), row({ rank: 2, k: 'b', nick: '小明', kg: 8 })]));
    expect(s.first?.nick).toBe('阿海');
    expect(s.second?.nick).toBe('小明');
    expect(s.third).toBeNull();
    expect(s.mine).toBeNull();
  });
  it('沒有資料（舊伺服器、失敗、空榜）：三格都是 null', () => {
    expect(hoistShowFromLb(null)).toEqual(EMPTY_HOIST_SHOW);
    expect(hoistShowFromLb(lb([]))).toEqual(EMPTY_HOIST_SHOW);
    expect(hoistShowFromLb(parseFishLb({}))).toEqual(EMPTY_HOIST_SHOW);
  });
  it('「你的最大」只在自己不在前三名時才出現', () => {
    const rows = [row({ k: 'a' }), row({ rank: 2, k: 'b', nick: 'B' }), row({ rank: 3, k: 'c', nick: 'C' })];
    const out = hoistShowFromLb(lb(rows, row({ rank: 12, k: 'me', nick: '我', sp: 'saba', name: '鯖魚', kg: 1.5, me: true })));
    expect(out.mine).toEqual({ name: '鯖魚', kg: 1.5 });
    const inTop = hoistShowFromLb(lb([row({ k: 'me', me: true }), ...rows.slice(1)], row({ rank: 1, k: 'me', me: true })));
    expect(inTop.mine).toBeNull();
    const none = hoistShowFromLb(lb(rows, null));
    expect(none.mine).toBeNull();
  });
  it('木牌文字：名次、暱稱、魚名與公斤；第一名才有「你的最大」；沒有紀錄是虛位以待', () => {
    const s = hoistShowFromLb(lb([row({})], row({ rank: 9, k: 'me', me: true, name: '鯖魚', kg: 2 })));
    expect(hoistPlaqueLines(1, s.first, s.mine)).toEqual(['第1名', '阿海', '鱸魚  12.3 公斤', '你的最大：鯖魚  2.0 公斤']);
    expect(hoistPlaqueLines(2, s.first, s.mine)).toHaveLength(3);
    expect(hoistPlaqueLines(2, null)).toEqual(['第2名', '虛位以待']);
    expect(hoistPlaqueLines(3, null, s.mine)).toEqual(['第3名', '虛位以待']);
    expect(hoistPlaqueLines(1, null, null)).toEqual(['第1名', '虛位以待']);
  });
  it('文字沒有 emoji', () => {
    const s = hoistShowFromLb(lb([row({})], row({ rank: 9, k: 'me', me: true })));
    for (const l of hoistPlaqueLines(1, s.first, s.mine)) expect(l).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe('過磅吊架：蚵串架已恢復', () => {
  it('一般畫質：四排全部在，沒有被換掉的架子（跟做吊架前一樣）', () => {
    const l = tidalRackLayout(false);
    expect(l.rows).toBe(4);
    expect(l.cleared).toEqual([]);
    expect(l.uprights.length).toBe(4 * 7 * 2);
    expect(l.beams.length).toBe(4 * 7);
    expect(l.hangAt.length).toBe(4 * 7 * 2);
  });
  it('低畫質：三排全部在，沒有被換掉的架子', () => {
    const l = tidalRackLayout(true);
    expect(l.rows).toBe(3);
    expect(l.cleared).toEqual([]);
    expect(l.uprights.length).toBe(3 * 5 * 2);
    expect(l.beams.length).toBe(3 * 5);
    // 低畫質每隔一根才吊蚵串（i % 2 === 0，每排 3 處 × 2 串）
    expect(l.hangAt.length).toBe(3 * 3 * 2);
  });
  it('蚵串架都不與門樓碰撞重疊', () => {
    for (const low of [false, true]) {
      const l = tidalRackLayout(low);
      const hit = (x: number, z: number) => weighHoistObstacles().some(([ox, oz, r]) => Math.hypot(ox - x, oz - z) < r + 0.1);
      for (const u of l.uprights) expect(hit(u.x, u.z), `${low}:${u.x},${u.z}`).toBe(false);
    }
  });
});

describe('過磅吊架：位置與碰撞', () => {
  const railX = PROM.seaX + 0.06;
  const walkWest = PROM.seaX + PROM_M;
  const armLen = 1.05;
  const discR = 0.34;
  const out = Math.sign(HOIST_DIM.scaleX) || 1;
  /** 門樓看得見的大致範圍（立柱、頂樑、橫額、吊秤手臂與秤盤） */
  const footprint = () => {
    const lxs = [
      -HOIST_DIM.postX - 0.35, HOIST_DIM.postX + 0.35,
      -HOIST_DIM.bannerW / 2, HOIST_DIM.bannerW / 2,
      HOIST_DIM.scaleX, HOIST_DIM.scaleX + out * (armLen + discR),
    ];
    const pts = lxs.flatMap(lx => [hoistToWorld(lx, 0), hoistToWorld(lx, 0.2), hoistToWorld(lx, -0.2)]);
    return pts;
  };
  const hitsWalk = (x: number, z: number, pad = 0) =>
    PROM_WALK_S.some(r => x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad);
  /** 廣場接到步道的入口地坪（apron：z 從 10.2 到 11.5）與步道起點 */
  const inEntrance = (x: number, z: number, pad = 0) => {
    const onApron = x >= PROM.seaX - pad && x <= PROM.landX + 0.42 + pad && z >= PROM.z0 - 1.3 - pad && z <= PROM.z0 + pad;
    const onStart = hitsWalk(x, z, pad) && z <= PROM.z0 + 1.2;
    return onApron || onStart;
  };
  const pushFromObs = (p: { x: number; z: number }) => {
    for (const [ox, oz, r] of weighHoistObstacles()) {
      const dx = p.x - ox, dz = p.z - oz, d = Math.hypot(dx, dz), lim = r + HOIST_WALK_PAD;
      if (d < lim) {
        if (d > 1e-4) { const k = (lim - d) / d; p.x += dx * k; p.z += dz * k; }
        else p.x = ox + lim;
      }
    }
    return p;
  };

  it('整座門樓靠在南側步道入口的海側欄杆外側，正面朝步道，吊秤在遠離入口那一側', () => {
    expect(HOIST.yaw).toBeCloseTo(Math.PI / 2, 8);
    expect(HOIST.y).toBeCloseTo(PROM.pathY, 5);
    expect(HOIST.x).toBeLessThan(railX);
    expect(HOIST.x).toBeGreaterThan(PROM.tetraX);
    expect(HOIST.z).toBeGreaterThan(PROM.z0);
    expect(HOIST.z).toBeLessThan(PLAT.z0);
    // 正面（本地 +Z）對世界 +X：走在步道上的人往海看就看到正面
    const front = hoistToWorld(0, 1);
    expect(front.x).toBeCloseTo(HOIST.x + 1, 5);
    expect(front.z).toBeCloseTo(HOIST.z, 5);
    // 吊秤在觀看者左邊（本地 −X＝世界南），遠離入口
    expect(HOIST_DIM.scaleX).toBeLessThan(-(HOIST_DIM.postX + HOIST_DIM.postT / 2));
    expect(hoistToWorld(HOIST_DIM.scaleX, 0).z).toBeGreaterThan(HOIST.z);
    expect(hoistToWorld(HOIST_DIM.scaleX, 0).z).toBeLessThan(PLAT.z0);
    const northPost = hoistToWorld(HOIST_DIM.postX, 0);
    expect(northPost.z).toBeGreaterThan(PROM.z0 + 1.2);
    for (const p of footprint()) {
      expect(p.x, `${p.x},${p.z}`).toBeLessThan(railX);
      expect(p.z, `${p.x},${p.z}`).toBeGreaterThan(PROM.z0);
      expect(p.z, `${p.x},${p.z}`).toBeLessThan(PLAT.z0);
    }
  });
  it('不擋步道入口、步道本身，也不跟欄杆、觀景台或沙地展示區重疊', () => {
    for (const p of footprint()) {
      expect(inEntrance(p.x, p.z), `入口 ${p.x},${p.z}`).toBe(false);
      expect(hitsWalk(p.x, p.z), `步道 ${p.x},${p.z}`).toBe(false);
      expect(p.x).toBeLessThan(SAND.x0);
      expect(p.z).toBeLessThan(PLAT.z0);
    }
    const obs = weighHoistObstacles();
    for (const [x, z, r] of obs) {
      expect(inEntrance(x, z, r + HOIST_WALK_PAD), `碰撞擋入口 ${x},${z}`).toBe(false);
      expect(hitsWalk(x, z, r + HOIST_WALK_PAD), `碰撞擋步道 ${x},${z}`).toBe(false);
      expect(x + r).toBeLessThan(railX);
    }
  });
  it('碰撞只在兩根立柱上：各一個小圓，吊秤沒有碰撞；立柱都在欄杆外側', () => {
    const obs = weighHoistObstacles();
    expect(obs).toHaveLength(2);
    const mid = hoistToWorld(0, 0);
    const scale = hoistToWorld(HOIST_DIM.scaleX, 0);
    for (const [x, z, r] of obs) {
      expect(r).toBe(HOIST_OBS_R);
      expect(x).toBeLessThan(railX);
      expect(z).toBeGreaterThan(PROM.z0);
      expect(z).toBeLessThan(PLAT.z0);
      expect(Math.hypot(x - mid.x, z - mid.z)).toBeGreaterThan(r + HOIST_WALK_PAD + 1);
      expect(Math.hypot(x - scale.x, z - scale.z)).toBeGreaterThan(r);
    }
    const posts = [hoistToWorld(-HOIST_DIM.postX, 0), hoistToWorld(HOIST_DIM.postX, 0)];
    for (const p of posts) {
      expect(obs.some(([x, z, r]) => Math.hypot(x - p.x, z - p.z) < 1e-6 && r === HOIST_OBS_R)).toBe(true);
    }
    // 門樓不再當通道用，但兩柱仍分開、不併在一起
    expect(hoistInnerWidth()).toBeGreaterThan(6);
  });
  it('人在步道上走，碰撞不會把人推出欄杆外或掉進水裡', () => {
    // 沿靠海可走西緣、入口與門樓旁邊取樣
    const samples: { x: number; z: number }[] = [];
    for (let z = PROM.z0; z <= 23; z += 0.25) {
      samples.push({ x: walkWest, z });
      samples.push({ x: walkWest + 0.4, z });
      samples.push({ x: PROM.landX - PROM_M, z });
    }
    for (let x = PROM.seaX; x <= PROM.landX + 0.42; x += 0.3) {
      samples.push({ x, z: PROM.z0 - 0.4 });
      samples.push({ x, z: PROM.z0 });
      samples.push({ x, z: PROM.z0 + 0.3 });
    }
    for (const s of samples) {
      if (!hitsWalk(s.x, s.z) && !inEntrance(s.x, s.z)) continue;
      const before = { ...s };
      const after = pushFromObs({ ...s });
      // 本來就在欄杆內側／步道上的人，不會被推到欄杆外（掉進水裡）
      if (before.x >= railX) {
        expect(after.x, `推出水面 ${before.x},${before.z} → ${after.x},${after.z}`).toBeGreaterThanOrEqual(railX);
      }
      expect(after.x, `推過消波塊 ${before.x},${before.z} → ${after.x}`).toBeGreaterThan(PROM.tetraX);
      const stillOk = hitsWalk(after.x, after.z) || inEntrance(after.x, after.z) || onPromenade(after.x, after.z) || after.z <= PROM.z0;
      expect(stillOk, `被推離可走範圍 ${before.x},${before.z} → ${after.x},${after.z}`).toBe(true);
    }
  });
});

describe('過磅吊架：橫額兩面', () => {
  it('碼頭那面和廣場那面都朝外，文字不是鏡像（兩片 FrontSide，各一張貼圖，不共用同一格序、不翻 UV）', () => {
    const faces = hoistBannerFaces();
    expect(faces.plaza.z).toBeGreaterThan(0);
    expect(faces.dock.z).toBeLessThan(0);
    expect(faces.plaza.rotY).toBe(0);
    expect(faces.dock.rotY).toBeCloseTo(Math.PI, 8);
    const h = makeWeighHoist();
    const plaza = h.root.getObjectByName('weighHoistBannerPlaza') as THREE.Mesh;
    const dock = h.root.getObjectByName('weighHoistBannerDock') as THREE.Mesh;
    expect(plaza).toBeTruthy();
    expect(dock).toBeTruthy();
    expect(plaza.position.z).toBeCloseTo(faces.plaza.z, 5);
    expect(dock.position.z).toBeCloseTo(faces.dock.z, 5);
    expect(plaza.rotation.y).toBeCloseTo(faces.plaza.rotY, 5);
    expect(dock.rotation.y).toBeCloseTo(faces.dock.rotY, 5);
    const pm = plaza.material as THREE.MeshBasicMaterial;
    const dm = dock.material as THREE.MeshBasicMaterial;
    expect(pm.side).toBe(THREE.FrontSide);
    expect(dm.side).toBe(THREE.FrontSide);
    expect(pm.side).not.toBe(THREE.DoubleSide);
    expect(pm.map).toBeTruthy();
    expect(dm.map).toBeTruthy();
    expect(pm.map).not.toBe(dm.map);
    expect(pm.map!.repeat.x).toBeGreaterThan(0);
    expect(dm.map!.repeat.x).toBeGreaterThan(0);
    expect(HOIST_BANNER_TEX.w).toBeGreaterThanOrEqual(2048);
    expect(HOIST_BANNER_TEX.h).toBeGreaterThanOrEqual(384);
    h.dispose();
  });
  it('用每一面的世界座標對格子中心和魚的位置，兩面都對上名次；中間那格一定是第一名', () => {
    // 面對廣場時觀看者左邊是第二名；面對碼頭時左右對調，左邊是第三名。不靠陣列寫死去對魚。
    const expected = { plaza: [2, 1, 3], dock: [3, 1, 2] } as const;
    for (const side of ['plaza', 'dock'] as const) {
      for (const i of [0, 1, 2] as const) {
        const rank = expected[side][i];
        const cell = hoistBannerCellWorld(side, i);
        const fishSlot = HOIST_SLOTS.find(s => s.rank === rank)!;
        const fish = hoistToWorld(fishSlot.cx, HOIST_FISH_Z);
        // 門樓的左右是世界 Z（吊架本地 x）；世界 X 是碼頭↔廣場，兩面橫額只差前後
        expect(cell.z, `${side} 第 ${i + 1} 格（從觀看者左邊數）對準第${rank}名的魚`).toBeCloseTo(fish.z, 5);
        expect(cell.rank, `${side} 第 ${i + 1} 格`).toBe(rank);
      }
    }
    expect(hoistBannerCellWorld('plaza', 1).rank).toBe(1);
    expect(hoistBannerCellWorld('dock', 1).rank).toBe(1);
    // 同一條第二名的魚，廣場面在觀看者左邊、碼頭面在觀看者右邊，世界座標卻是同一個
    const fish2 = hoistToWorld(HOIST_SLOTS.find(s => s.rank === 2)!.cx, HOIST_FISH_Z);
    expect(hoistBannerCellWorld('plaza', 0).z).toBeCloseTo(fish2.z, 5);
    expect(hoistBannerCellWorld('dock', 2).z).toBeCloseTo(fish2.z, 5);
  });
  it('「你的最大」跟著第一名那格；「虛位以待」寫在對應名次的格子', () => {
    const s = hoistShowFromLb(lb([row({})], row({ rank: 9, k: 'me', me: true, name: '鯖魚', kg: 2 })));
    const plaza = hoistBannerCells(s, 'plaza');
    const dock = hoistBannerCells(s, 'dock');
    expect(plaza[1][0]).toBe('第1名');
    expect(dock[1][0]).toBe('第1名');
    expect(plaza[1].some(l => l.startsWith('你的最大'))).toBe(true);
    expect(dock[1].some(l => l.startsWith('你的最大'))).toBe(true);
    expect(plaza[0].some(l => l.startsWith('你的最大'))).toBe(false);
    expect(plaza[2].some(l => l.startsWith('你的最大'))).toBe(false);
    expect(plaza[0]).toEqual(['第2名', '虛位以待']);
    expect(plaza[2]).toEqual(['第3名', '虛位以待']);
    expect(dock[0]).toEqual(['第3名', '虛位以待']);
    expect(dock[2]).toEqual(['第2名', '虛位以待']);
  });
});

describe('過磅吊架：資源釋放', () => {
  it('可以建起來、塞進資料、再釋放；釋放後不再接受資料，也不丟例外', () => {
    const h = makeWeighHoist();
    const s = hoistShowFromLb(lb([row({}), row({ rank: 2, k: 'b' }), row({ rank: 3, k: 'c' })]));
    h.setShow(s);
    const meshes = () => { const a: THREE.Mesh[] = []; h.root.traverse(o => { if ((o as THREE.Mesh).isMesh) a.push(o as THREE.Mesh); }); return a; };
    const before = meshes().length;
    expect(before).toBeGreaterThanOrEqual(1 + 2 + 3 + 3 + 3);
    h.setShow(EMPTY_HOIST_SHOW);
    expect(meshes().length).toBe(before - 3);
    h.dispose();
    h.setShow(s);
    expect(() => h.dispose()).not.toThrow();
  });
});


describe('過磅吊架：第三人稱透視', () => {
  it('掛在 plazaWorld 底下，立柱／頂樑／橫額／鐵鉤／鐵鍊都在透視清單；離開廣場後移除', () => {
    clearTpCamOcclude();
    const scene = new THREE.Scene();
    const plaza = new THREE.Group(); plaza.name = 'plazaWorld'; scene.add(plaza);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 80);
    expect(hoistAttachRoot(scene)).toBe(plaza);
    openWeighHoist(scene);
    const root = plaza.getObjectByName('weighHoist');
    expect(root).toBeTruthy();
    expect(root!.parent).toBe(plaza);
    const names = listTpCamOccludeMeshes(scene, camera).map(m => m.name);
    expect(names).toContain('weighHoistFrame');
    expect(names).toContain('weighHoistBannerPlaza');
    expect(names).toContain('weighHoistBannerDock');
    for (const r of [1, 2, 3]) {
      expect(names).toContain(`weighHoistHook${r}`);
      expect(names).toContain(`weighHoistChain${r}`);
    }
    closeWeighHoist();
    const after = listTpCamOccludeMeshes(scene, camera).map(m => m.name);
    expect(after).not.toContain('weighHoistFrame');
    expect(after).not.toContain('weighHoistBannerPlaza');
    expect(plaza.getObjectByName('weighHoist')).toBeFalsy();
    clearTpCamOcclude();
  });
  it('掛上魚之後魚也在清單裡；離開後移除，且不改其他地方的共用魚材質', () => {
    clearTpCamOcclude();
    const scene = new THREE.Scene();
    const plaza = new THREE.Group(); plaza.name = 'plazaWorld'; scene.add(plaza);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 80);
    const probe = makeFishMesh('suzuki')!;
    const shared = probe.material;
    const h = makeWeighHoist();
    hoistAttachRoot(scene).add(h.root);
    h.setShow(hoistShowFromLb(lb([
      row({ sp: 'suzuki' }),
      row({ rank: 2, k: 'b', nick: 'B', sp: 'suzuki' }),
      row({ rank: 3, k: 'c', nick: 'C', sp: 'suzuki' }),
    ])));
    const names = listTpCamOccludeMeshes(scene, camera).map(m => m.name);
    expect(names).toContain('weighHoistFish1');
    expect(names).toContain('weighHoistFish2');
    expect(names).toContain('weighHoistFish3');
    expect(probe.material).toBe(shared);
    expect((shared as THREE.Material & { opacity: number }).opacity).toBe(1);
    h.dispose();
    const after = listTpCamOccludeMeshes(scene, camera).map(m => m.name);
    expect(after.filter(n => n.startsWith('weighHoist'))).toEqual([]);
    expect(probe.material).toBe(shared);
    expect((shared as THREE.Material & { opacity: number }).opacity).toBe(1);
    clearTpCamOcclude();
  });
  it('鏡頭與玩家之間被立柱擋住時，門樓會半透明；低畫質同樣掛在 plazaWorld', () => {
    clearTpCamOcclude();
    const scene = new THREE.Scene();
    const plaza = new THREE.Group(); plaza.name = 'plazaWorld'; scene.add(plaza);
    const h = makeWeighHoist();
    hoistAttachRoot(scene).add(h.root);
    const post = hoistToWorld(-HOIST_DIM.postX, 0);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 80);
    camera.position.set(post.x, 3, post.z + 4);
    camera.updateMatrixWorld();
    const focus = new THREE.Vector3(post.x, 3, post.z - 4);
    scene.updateMatrixWorld(true);
    tickTpCamOcclude(1 / 60, scene, camera, focus, true, true);
    const frame = h.root.getObjectByName('weighHoistFrame') as THREE.Mesh;
    expect((frame.material as THREE.Material & { opacity: number }).opacity).toBeCloseTo(0.2, 5);
    h.dispose();
    clearTpCamOcclude();
  });
});
