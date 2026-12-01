import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { FISH, LURE_KEYS, TROLL_LURES, ITEM_NAME, castRange } from './fishLogic';
import { FISH_SPECIES, FISH_DESC, buildFishGeometry, makeFishMesh, fishModelIds } from './fishModel';
import { FISH_REQ, FISH_TAGS, fishClue, fishReqLine, fishRecLine, fishBestLures, fishBestBaits, itemHintLine, LURE_FAV, BIG_LURES } from './fishHints';
import { LURE_GOOD, fishShopRows } from '../../shop/fishShop';
import { directionOf, BAIT_SECTIONS } from './baitCatalog';
import { fishSeen, fishSeenMerge, fishSeenResetForTest } from './fishDex';
import { fishCastV, FISH_CLIENT_V, fishDbg } from './plazaFish';

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  g.requestAnimationFrame ??= () => 0;
  g.cancelAnimationFrame ??= () => {};
  if (!g.localStorage) {
    const m = new Map<string, string>();
    g.localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() };
  }
});

const NEW15 = ['tsubame', 'kurohoshi', 'gomafuedai', 'hamo', 'nodoguro', 'barramundi', 'karasumi', 'kihada', 'wahoo', 'gusoku', 'itachizame', 'nitari', 'shirokajiki', 'mekajiki', 'megamouth'];

describe('2026-11-30 新魚 15 種', () => {
  it('接在後面（第 37～51 號）、稀有度 2／3／5／5、名字', () => {
    expect(FISH_SPECIES.length).toBeGreaterThanOrEqual(52);
    expect(FISH_SPECIES.slice(37, 52).map(s => s.id)).toEqual(NEW15);
    const cnt = [0, 0, 0, 0];
    for (const s of FISH_SPECIES.slice(37, 52)) cnt[s.tier]++;
    expect(cnt).toEqual([2, 3, 5, 5]);
    expect(FISH_SPECIES.find(s => s.id === 'karasumi')!.name).toBe('烏金');
    expect(FISH_SPECIES.find(s => s.id === 'megamouth')!.name).toBe('巨口鯊');
  });
  it('每種都有外觀說明、模型、標籤、出沒條件；說明不寫季節／餌／地點', () => {
    for (const id of NEW15) {
      expect(FISH_DESC[id]?.length, id).toBeGreaterThan(8);
      expect(FISH_DESC[id]).not.toMatch(/冬|夏|季|北風|餌|碼頭|拖釣|晚上|白天/);
      expect(fishModelIds()).toContain(id);
      expect(FISH_TAGS[id]?.length, id).toBeGreaterThan(0);
      expect(FISH_REQ[id], id).toBeTruthy();
    }
    expect(Object.keys(FISH_REQ)).toEqual(expect.arrayContaining(NEW15));
  });
  it('烏金不限月份：線索、條件都不提冬至／北風／月份', () => {
    const r = FISH_REQ.karasumi;
    expect(`${r.hint}${r.when}`).not.toMatch(/冬|北風|月/);
    expect(r.when).toMatch(/05–07/); expect(r.when).toMatch(/17–19/);
  });
  it('三段提示：沒去過只一句線索、到過多一行條件、釣過顯示條件與推薦；都不洩露魚名', () => {
    for (const id of NEW15) {
      const name = FISH_SPECIES.find(s => s.id === id)!.name;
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
    expect(fishRecLine('megamouth')).toContain('只吃這些');
    expect(fishReqLine('kurodai')).toBeNull();
  });
  it('模型：每種一個 mesh、頂點數合理；不認得的魚 id 用預設模型，不丟例外', () => {
    for (const id of NEW15) {
      const g = buildFishGeometry(id)!;
      expect(g.getAttribute('position').count).toBeGreaterThan(900);
      g.computeBoundingBox(); expect(g.boundingBox!.max.x - g.boundingBox!.min.x).toBeCloseTo(1, 1);
      g.dispose();
    }
    expect(() => makeFishMesh('future_fish_xyz')).not.toThrow();
    expect(makeFishMesh('future_fish_xyz')).toBeTruthy();
    for (const id of NEW15) expect(() => fishDbg.fakeCatch(id, 2)).not.toThrow();
  }, 30_000);
});

describe('新道具：夜光鐵板、飛魚假餌、整尾鯖魚餌', () => {
  it('名單、價格、拋竿距離、拖釣', () => {
    const l = Object.fromEntries(FISH.lures.map(x => [x.k, x]));
    expect([l.glowjig.id, l.glowjig.n, l.glowjig.price]).toEqual(['fishLureGlowJig', '夜光鐵板', 6_500]);
    expect([l.flyfish.id, l.flyfish.n, l.flyfish.price]).toEqual(['fishLureFlyFish', '飛魚假餌', 7_500]);
    const m = FISH.baits.find(b => b.k === 'mackerel')!;
    expect([m.id, m.n, m.price]).toEqual(['fishBaitMackerel', '整尾鯖魚餌', 900]);
    expect(LURE_KEYS.slice(12, 14)).toEqual(['glowjig', 'flyfish']);
    expect(castRange('glowjig').max).toBe(42); expect(castRange('flyfish').max).toBe(30);
    expect(TROLL_LURES).toContain('flyfish'); expect(TROLL_LURES).not.toContain('glowjig');
    expect(BIG_LURES).toContain('glowjig'); expect(BIG_LURES).toContain('flyfish');
    expect(LURE_FAV.glowjig).toContain('megamouth'); expect(LURE_FAV.flyfish).toContain('kihada');
  });
});

describe('圖鑑 seen（到過對的時段地點）', () => {
  beforeEach(() => { localStorage.removeItem('oysterFishSeen1'); fishSeenResetForTest(); });
  it('合併伺服器的 seen：只收認得的魚、存本機、重讀還在', () => {
    expect(fishSeen('kihada')).toBe(false);
    expect(fishSeenMerge(['kihada', 'nope_fish'])).toBe(true);
    expect(fishSeenMerge(['kihada'])).toBe(false);
    fishSeenResetForTest();
    expect(fishSeen('kihada')).toBe(true); expect(fishSeen('nope_fish')).toBe(false);
  });
});

describe('拋竿：FishCast2 帶版本，舊伺服器退回 FishCast', () => {
  it('新伺服器：只叫 FishCast2，帶 v=2', async () => {
    const calls: unknown[][] = [];
    const n = { fish: async (...a: unknown[]) => { calls.push(a); return { ok: true }; } };
    const st = { old: false };
    expect(await fishCastV(n as never, st, 'lure', 'glowjig', 0.5, 1)).toEqual({ ok: true });
    expect(calls).toEqual([['FishCast2', 'lure', 'glowjig', 0.5, 1, FISH_CLIENT_V]]);
    expect(FISH_CLIENT_V).toBeGreaterThanOrEqual(2); expect(st.old).toBe(false);
  });
  it('舊伺服器（沒有 FishCast2）：退回 FishCast，之後直接用舊的', async () => {
    const calls: string[] = [];
    const n = { fish: async (m: string) => { calls.push(m); return m === 'FishCast2' ? { ok: false, err: 'old_server' } : { ok: true }; } };
    const st = { old: false };
    expect(await fishCastV(n as never, st, 'float', 'shrimp', 0.5, 0)).toEqual({ ok: true });
    expect(await fishCastV(n as never, st, 'float', 'shrimp', 0.5, 0)).toEqual({ ok: true });
    expect(calls).toEqual(['FishCast2', 'FishCast', 'FishCast']);
    expect(st.old).toBe(true);
  });
});

describe('線索關鍵詞對得到雜貨店說明（t2190u）', () => {
  const shop = (k: string) => `${fishShopRows().find(r => r.tk === k)?.good ?? ''}${itemHintLine(k as never)}`;
  it('第 1 段線索的關鍵詞，在指定道具的說明裡找得到', () => {
    const pairs: [string, string, string][] = [
      ['kurohoshi', '蚵', 'oyster'], ['itachizame', '血', 'mackerel'], ['gomafuedai', '大塊魚肉', 'mackerel'],
      ['megamouth', '發光', 'glowjig'], ['mekajiki', '發光', 'glowjig'], ['gusoku', '光', 'glowjig'],
      ['kihada', '飛魚', 'flyfish'], ['shirokajiki', '飛魚', 'flyfish'], ['wahoo', '逃命', 'flyfish'],
      ['nitari', 'S 形', 'stickbait'], ['barramundi', '追小魚', 'minnow'],
    ];
    for (const [id, kw, item] of pairs) { expect(FISH_REQ[id].hint, id).toContain(kw); expect(shop(item), item).toContain(kw === '追小魚' ? '會游' : kw === '大塊魚肉' ? '整條魚' : kw); }
    expect(shop('deepcrank')).toContain('會游'); expect(shop('popper')).toContain('晚上沒用');
  });
  it('圖鑑線索用「表層」，不再寫「水面系」', () => {
    expect(fishClue('suzuki')).toContain('表層'); expect(fishClue('suzuki')).not.toContain('水面系');
  });
  it('自動推薦：整尾鯖魚餌只給稀有以上、夜光鐵板只給夜釣的魚；普通魚仍是「什麼餌都行」', () => {
    for (const id of ['isaki', 'hata', 'fugu', 'kurodai', 'madai']) expect(fishBestBaits(id), id).not.toContain('mackerel');
    for (const id of ['tamakai', 'kajiki', 'manbou', 'gt']) expect(fishBestLures(id), id).not.toContain('glowjig');
    expect(fishBestLures('ryugu')).toContain('glowjig');
    expect(fishRecLine('kurodai')).toBe('推薦：垂釣什麼餌都行');
    expect(fishBestBaits('torahata')).toContain('mackerel');
    expect(LURE_GOOD.flyfish).toContain('船開越快');
  });
});
