import { describe, expect, it } from 'vitest';
import {
  COOK_PILE_IDS, GRILL_PILE_IDS, NPC_PILE_IDS, PILE_COUNT, PILE_SPACING,
  REMOVED_PILE_IDS, SEAT_RADIUS, NPC_SEAT_RADIUS, SIT_DIST,
} from './layout';
import {
  FLAG_NPC_PILE_KEEP_R, FLAG_PILE_KEEP_R, flagInPlaza, flagOnWalkway,
  flagPileKeepR, flagShuckPileKeeps, flagSpotErr, inShuckPileKeep, isShuckPile,
} from './flagSpot';
import { FLAG_ERR_ZH, flagPlantPos } from './flags';

function pileXZ(id: number) {
  const col = id % 4, row = Math.floor(id / 4);
  return { x: (col - 1.5) * PILE_SPACING, z: (row - 1.5) * PILE_SPACING };
}

/** 從堆心沿著西南（遠離十字走道）走 r 公尺，避開主走道來測邊界 */
function swOf(id: number, r: number) {
  const c = pileXZ(id);
  const k = Math.SQRT1_2;
  return { x: c.x - k * r, z: c.z - k * r };
}

describe('flagSpot 剝蚵堆禁插區', () => {
  it('禁插半徑是椅子離堆心加上入座距離', () => {
    expect(FLAG_PILE_KEEP_R).toBeCloseTo(SEAT_RADIUS + SIT_DIST, 6);
    expect(FLAG_NPC_PILE_KEEP_R).toBeCloseTo(NPC_SEAT_RADIUS + SIT_DIST, 6);
    expect(FLAG_PILE_KEEP_R).toBeCloseTo(2.18, 6);
    expect(FLAG_NPC_PILE_KEEP_R).toBeCloseTo(2.32, 6);
  });

  it('一般廣場的剝蚵堆是 0、1、2、6、8、9、10', () => {
    const ids = flagShuckPileKeeps().map(p => p.id);
    expect(ids).toEqual([0, 1, 2, 6, 8, 9, 10]);
    for (let i = 0; i < PILE_COUNT; i++) {
      const shuck = !REMOVED_PILE_IDS.includes(i) && !COOK_PILE_IDS.includes(i) && !GRILL_PILE_IDS.includes(i);
      expect(isShuckPile(i)).toBe(shuck);
    }
  });

  it('各地點的剝蚵堆中心都不能插', () => {
    for (const p of flagShuckPileKeeps()) {
      expect(flagSpotErr(p.x, p.z), `pile ${p.id}`).toBe('pile');
      expect(inShuckPileKeep(p.x, p.z)).toBe(true);
    }
  });

  it('禁區邊界：半徑內拒絕、剛好在半徑上或外面就不是蚵堆禁區', () => {
    for (const p of flagShuckPileKeeps()) {
      const r = flagPileKeepR(p.id);
      expect(r).toBe(NPC_PILE_IDS.includes(p.id) ? FLAG_NPC_PILE_KEEP_R : FLAG_PILE_KEEP_R);
      const inside = swOf(p.id, r - 0.01);
      const outside = swOf(p.id, r + 0.01);
      expect(inShuckPileKeep(inside.x, inside.z), `inside pile ${p.id}`).toBe(true);
      expect(flagSpotErr(inside.x, inside.z), `inside pile ${p.id}`).toBe('pile');
      // 半徑用嚴格小於；外面這一點不再算蚵堆禁區（可能仍是走道）
      expect(inShuckPileKeep(outside.x, outside.z), `outside pile ${p.id}`).toBe(false);
      expect(flagSpotErr(outside.x, outside.z), `outside pile ${p.id}`).not.toBe('pile');
    }
  });

  it('已拆除、煎台、烤蚵台不套用擴大後的禁插半徑', () => {
    const r = FLAG_PILE_KEEP_R;
    for (const id of [...REMOVED_PILE_IDS, ...COOK_PILE_IDS, ...GRILL_PILE_IDS]) {
      const mid = pileXZ(id);
      // 堆心可能還在走道或店家前禁區，但不是擴大後的蚵堆禁區
      expect(isShuckPile(id), `id ${id}`).toBe(false);
      expect(inShuckPileKeep(mid.x, mid.z), `center ${id}`).toBe(false);
      const beside = swOf(id, r - 0.01);
      expect(inShuckPileKeep(beside.x, beside.z), `beside ${id}`).toBe(false);
    }
  });

  it('有阿婆的剝蚵堆用較大的半徑，一般堆在那個距離就已經可以插', () => {
    const npc = flagShuckPileKeeps().find(p => p.id === 1)!;
    const plain = flagShuckPileKeeps().find(p => p.id === 0)!;
    expect(npc.r).toBe(FLAG_NPC_PILE_KEEP_R);
    expect(plain.r).toBe(FLAG_PILE_KEEP_R);
    const mid = swOf(1, (FLAG_PILE_KEEP_R + FLAG_NPC_PILE_KEEP_R) / 2);
    expect(inShuckPileKeep(mid.x, mid.z)).toBe(true);
    const midPlain = swOf(0, (FLAG_PILE_KEEP_R + FLAG_NPC_PILE_KEEP_R) / 2);
    expect(inShuckPileKeep(midPlain.x, midPlain.z)).toBe(false);
  });

  it('面向蚵堆站在禁區外緣時，面前半步仍會落在禁區內', () => {
    const p = flagShuckPileKeeps().find(s => s.id === 0)!;
    // 從西南外側走進來，人站在禁區外 0.05 公尺，面向堆心（東北）
    const standR = p.r + 0.05;
    const stand = swOf(0, standR);
    const yaw = Math.atan2(stand.x - p.x, stand.z - p.z); // 面向堆心
    const plant = flagPlantPos(stand.x, stand.z, yaw);
    expect(flagSpotErr(stand.x, stand.z)).not.toBe('pile');
    expect(flagSpotErr(plant.x, plant.z)).toBe('pile');
  });

  it('西邊空地仍然可以插旗', () => {
    expect(flagSpotErr(-12, 6)).toBeNull();
    expect(flagInPlaza(-12, 6)).toBe(true);
    expect(flagOnWalkway(-12, 6)).toBe(false);
  });

  it('主走道和店家前仍會拒絕', () => {
    expect(flagSpotErr(0, 8)).toBe('walkway');
    expect(flagSpotErr(10, 4)).toBe('no_flag_zone');
  });

  it('提示文字說明是蚵堆旁邊不能插', () => {
    expect(FLAG_ERR_ZH.pile).toBe('蚵堆旁邊不能插旗，換個地方吧');
  });
});
