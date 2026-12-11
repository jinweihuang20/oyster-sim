import { describe, it, expect, beforeAll } from 'vitest';
import { FISH, LURE_KEYS, TROLL_LURES, ITEM_NAME, LURE_TIP, castRange, rhythmOk, newLure, stepLure } from './fishLogic';
import { FISH_SPECIES, FISH_DESC, buildFishGeometry, makeFishMesh, fishModelIds } from './fishModel';
import { FISH_REQ, FISH_TAGS, fishClue, fishReqLine, fishRecLine, itemHintLine, LURE_FAV, BIG_LURES, fishBestLures } from './fishHints';
import { LURE_GOOD, fishShopRows } from '../../shop/fishShop';
import { directionOf, BAIT_SECTIONS } from './baitCatalog';
import { TACKLE_KEYS, buildTackleGeometry } from '../../shop/tackleModel';
import { fishCastV, FISH_CLIENT_V, fishDbg } from './plazaFish';
import * as THREE from 'three';

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  g.requestAnimationFrame ??= () => 0;
  g.cancelAnimationFrame ??= () => {};
  if (!g.localStorage) {
    const m = new Map<string, string>();
    g.localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() };
  }
});

const DAY10 = ['nanyouhata', 'hiramasa', 'amadai', 'ishidai', 'akafude', 'aozame', 'yoshikiri', 'kue', 'ushizame', 'shirowani'] as const;
const NAMES: Record<(typeof DAY10)[number], string> = {
  nanyouhata: '東星斑', hiramasa: '青甘', amadai: '馬頭魚', ishidai: '石鯛', akafude: '赤筆',
  aozame: '灰鯖鯊', yoshikiri: '大青鯊', kue: '鞍帶石斑', ushizame: '公牛鯊', shirowani: '錐齒鯊',
};

describe('2026-12-01 白天傳說／巨物 10 種', () => {
  it('接在後面（第 52～61 號）、稀有度 0／0／5／5、名字不重複', () => {
    expect(FISH_SPECIES).toHaveLength(85);
    expect(FISH_SPECIES.slice(52, 62).map(s => s.id)).toEqual([...DAY10]);
    const cnt = [0, 0, 0, 0];
    for (const s of FISH_SPECIES.slice(52, 62)) cnt[s.tier]++;
    expect(cnt).toEqual([0, 0, 5, 5]);
    for (const id of DAY10) expect(FISH_SPECIES.find(s => s.id === id)!.name).toBe(NAMES[id]);
    expect(new Set(FISH_SPECIES.map(s => s.id)).size).toBe(85);
    expect(FISH_SPECIES.filter(s => s.tier === 2)).toHaveLength(25);
    expect(FISH_SPECIES.filter(s => s.tier === 3)).toHaveLength(21);
  });

  it('每種都有外觀說明、模型、標籤、出沒條件；說明不寫季節／餌／地點', () => {
    for (const id of DAY10) {
      expect(FISH_DESC[id]?.length, id).toBeGreaterThan(8);
      expect(FISH_DESC[id], id).not.toMatch(/冬|夏|季|北風|餌|碼頭|拖釣|晚上|白天|鐵板|路亞|垂釣|夜釣/);
      expect(fishModelIds()).toContain(id);
      expect(FISH_TAGS[id]?.length, id).toBeGreaterThan(0);
      expect(FISH_REQ[id], id).toBeTruthy();
      expect(FISH_REQ[id].when).toMatch(/白天/);
    }
    for (const id of DAY10) expect(Object.keys(FISH_REQ)).toContain(id);
  });

  it('三段提示：沒去過只一句線索、到過多一行條件、釣過顯示條件與推薦；都不洩露魚名', () => {
    for (const id of DAY10) {
      const name = NAMES[id];
      const a = fishClue(id), b = fishClue(id, true);
      expect(a).not.toContain(name); expect(b).not.toContain(name);
      expect(b.length).toBeGreaterThan(a.length);
      expect(b).toContain(FISH_REQ[id].when);
      expect(b).toContain('餌的方向：'); expect(a).not.toContain('餌的方向');
      const dir = b.slice(b.indexOf('餌的方向：'));
      for (const n of directionOf(FISH_REQ[id].items, FISH_REQ[id].time).secs) expect(dir, id).toContain(n);
      // 見過階段只給方向：不寫商品名（名字剛好就是分區名的「鐵板」除外）
      for (const k of FISH_REQ[id].items) if (!BAIT_SECTIONS.some(sc => sc.n.includes(ITEM_NAME[k]))) expect(dir, `${id} ${k}`).not.toContain(ITEM_NAME[k]);
      expect(fishReqLine(id)).toContain(`出沒：${FISH_REQ[id].when}`);
      for (const k of FISH_REQ[id].items) expect(fishRecLine(id)).toContain(ITEM_NAME[k]);
    }
  });

  it('模型：每種一個 mesh、頂點數合理、外觀不只換色；不認得的魚 id 用預設模型', () => {
    const sizes: Record<string, { x: number; y: number; z: number; n: number }> = {};
    for (const id of DAY10) {
      const g = buildFishGeometry(id)!;
      expect(g.getAttribute('position').count, id).toBeGreaterThan(900);
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      expect(bb.max.x - bb.min.x, id).toBeCloseTo(1, 1);
      sizes[id] = { x: bb.max.x - bb.min.x, y: bb.max.y - bb.min.y, z: bb.max.z - bb.min.z, n: g.getAttribute('position').count };
      g.dispose();
      expect(() => makeFishMesh(id)).not.toThrow();
      expect(() => fishDbg.fakeCatch(id, 2)).not.toThrow();
    }
    // 外觀差不只換色：大青鯊胸鰭更寬、鞍帶石斑比青甘更高、錐齒鯊外露的牙頂點更多、東星斑和赤筆頂點數不同
    expect(sizes.yoshikiri.z).toBeGreaterThan(sizes.aozame.z);
    expect(sizes.kue.y).toBeGreaterThan(sizes.hiramasa.y);
    expect(sizes.shirowani.n).toBeGreaterThan(sizes.ushizame.n);
    expect(sizes.nanyouhata.n).not.toBe(sizes.akafude.n);
    expect(() => makeFishMesh('future_fish_xyz')).not.toThrow();
  }, 30_000);
});

describe('日光鐵板', () => {
  it('名單、價格、拋竿距離、不能拖釣、進階大物、對味魚', () => {
    const l = FISH.lures.find(x => x.k === 'sunjig')!;
    expect([l.id, l.n, l.price]).toEqual(['fishLureSunJig', '日光鐵板', 6_800]);
    expect(LURE_KEYS).toContain('sunjig');
    expect(castRange('sunjig').max).toBe(42);
    expect(TROLL_LURES).not.toContain('sunjig');
    expect(BIG_LURES).toContain('sunjig');
    expect(LURE_FAV.sunjig).toEqual(['nanyouhata', 'akafude', 'kue', 'shirowani', 'ushizame']);
    expect(LURE_TIP.sunjig).toMatch(/白天/);
    expect(LURE_TIP.sunjig).toMatch(/反光|晚上/);
    expect(LURE_GOOD.sunjig).toMatch(/反光/);
    expect(LURE_GOOD.sunjig).toMatch(/晚上幾乎沒用/);
    expect(itemHintLine('sunjig')).toMatch(/反光/);
    expect(itemHintLine('sunjig')).toContain('大物加成');
    expect(fishShopRows().some(r => r.id === 'fishLureSunJig' && r.price === 6_800)).toBe(true);
    expect(TACKLE_KEYS).toContain('sunjig');
  });

  it('3D 模型跟夜光鐵板不一樣，有稜面反光片', () => {
    const a = buildTackleGeometry('sunjig')!;
    const b = buildTackleGeometry('glowjig')!;
    expect(a.getAttribute('position').count).toBeGreaterThan(200);
    expect(a.getAttribute('position').count).not.toBe(b.getAttribute('position').count);
    a.computeBoundingBox(); b.computeBoundingBox();
    const sa = a.boundingBox!.getSize(new THREE.Vector3());
    expect(Math.max(sa.x, sa.y, sa.z)).toBeCloseTo(1, 5);
    a.dispose(); b.dispose();
  });

  it('節奏跟慢搖／夜光鐵板一樣：沉深、輕抽停頓', () => {
    const s = newLure(20, 'sunjig');
    // 先沉到深處
    for (let i = 0; i < 180; i++) stepLure(s, 'sunjig', false, false, 1 / 30);
    expect(s.depth).toBeGreaterThan(0.45);
    // 輕抽
    for (let i = 0; i < 20; i++) stepLure(s, 'sunjig', false, i % 4 === 0, 1 / 30);
    expect(rhythmOk('sunjig', { ...s, jerk: 1, hold: 0, depth: 0.7 })).toBe(true);
    expect(rhythmOk('sunjig', { ...s, jerk: 1, hold: 0, depth: 0.1 })).toBe(false);
  });

  it('不推給夜釣標籤的魚；會推給白天新魚', () => {
    expect(fishBestLures('ryugu')).not.toContain('sunjig');
    expect(fishBestLures('megamouth')).not.toContain('sunjig');
    expect(fishBestLures('akafude')).toContain('sunjig');
    expect(fishBestLures('kue')).toContain('sunjig');
  });
});

describe('拋竿版本 v=6（2026-12-11 新魚種）', () => {
  it('新伺服器：FishCast2 帶 v=6（新魚種 20 種＋金色異色）', async () => {
    const calls: unknown[][] = [];
    const n = { fish: async (...a: unknown[]) => { calls.push(a); return { ok: true }; } };
    const st = { old: false };
    expect(FISH_CLIENT_V).toBe(6);
    expect(await fishCastV(n as never, st, 'lure', 'sunjig', 0.5, 1)).toEqual({ ok: true });
    expect(calls).toEqual([['FishCast2', 'lure', 'sunjig', 0.5, 1, 6]]);
    expect(st.old).toBe(false);
  });
});

describe('線索關鍵詞對得到雜貨店說明', () => {
  const shop = (k: string) => `${fishShopRows().find(r => r.tk === k)?.good ?? ''}${itemHintLine(k as never)}`;
  it('第 1 段線索的關鍵詞，在指定道具的說明裡找得到', () => {
    const pairs: [string, string, string][] = [
      ['nanyouhata', '反光', 'sunjig'], ['akafude', '反光', 'sunjig'], ['kue', '反光', 'sunjig'],
      ['shirowani', '反光', 'sunjig'], ['aozame', '逃命', 'flyfish'],
      ['ushizame', '血', 'mackerel'], ['amadai', '貼底', 'tairubber'],
    ];
    for (const [id, kw, item] of pairs) {
      expect(FISH_REQ[id].hint, id).toContain(kw);
      expect(shop(item), item).toContain(kw);
    }
  });
});
