import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  FW, FW_KIND, FW_TYPES, FW_SHOW_MODES, FW_SHOW_SECS, fwSecLabel, normFwShow, fwCost, fwMaxN, fwPerStar, sparkLife, fwAlive,
  fwBurstCount, fillFwBurst, newFwBuffers, makeFwAlloc, makeFwStream, fwBurstSeed, fwConcurrentAt, smileyXY, fwErrText, sparksFor,
  type FwBurst, type FwShow,
} from './fwShow';

const fixture = (name: string) => normFwShow(JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8')))!;
const burst = (kind: number, n = 999, t = 2000): FwBurst => ({ t, rise: 1500, lx: -190, lz: 0, x: -188, y: 50, z: 0, kind, hue: 200, hue2: 30, n, r: 30 });

/** 走一遍整場：每 1/30 秒問排程器、配置池子；回傳掉了幾發、池子最滿多少 */
function simulate(s: FwShow, low: boolean, joinSec = -1, stopSec = Infinity) {
  const st = makeFwStream(s), al = makeFwAlloc(FW.pool), buf = newFwBuffers();
  let drops = 0, wrote = 0, maxLive = 0, lateLaunch = 0;
  for (let t = joinSec; t < s.durationMs / 1000 + 5; t += 1 / 30) {
    if (t >= stopSec) st.stop(stopSec);
    for (const o of st.due(t)) {
      const c = fwBurstCount(o.b, low);
      const at = al.alloc(c, t, o.end);
      if (at < 0) { drops++; continue; }
      expect(fillFwBurst(buf, at, o.b, fwBurstSeed(s.id, o.bi, o.b), low)).toBe(c);
      wrote++;
      if ((o.b.t - o.b.rise) / 1000 >= stopSec) lateLaunch++;
    }
    maxLive = Math.max(maxLive, al.live(t));
  }
  return { drops, wrote, maxLive, lateLaunch };
}

describe('煙火大秀：預算表跟伺服器同一張', () => {
  it('每種最多星數、每顆星粒子數、壽命（PlazaFireworks.MaxNOf／PerStar／LifeOf）', () => {
    const server: Record<number, [number, number, number]> = {
      [FW_KIND.peony]: [96, 1, 2.2], [FW_KIND.ring]: [96, 1, 2.2], [FW_KIND.willow]: [96, 1, 3.0], [FW_KIND.duo]: [96, 1, 2.2],
      [FW_KIND.heart]: [96, 1, 2.2], [FW_KIND.chrys]: [80, 2, 2.4], [FW_KIND.palm]: [14, 7, 2.8], [FW_KIND.crossette]: [28, 5, 2.0],
      [FW_KIND.kamuro]: [80, 2, 4.2], [FW_KIND.strobe]: [96, 1, 3.2], [FW_KIND.pistil]: [96, 1, 2.2], [FW_KIND.saturn]: [96, 1, 2.2], [FW_KIND.smiley]: [96, 1, 2.2],
    };
    for (const [k, [mx, per, life]] of Object.entries(server)) {
      expect(fwMaxN(+k)).toBe(mx);
      expect(fwPerStar(+k)).toBe(per);
      expect(sparkLife(+k)).toBe(life);
      expect(fwCost(+k, 999)).toBe(6 + mx * per);
    }
    expect(fwAlive(burst(FW_KIND.kamuro))).toEqual([0.5, 2 + 4.83 + 0.4]);
  });

  it('每一種樣式寫進池子的顆數剛好等於預算（不多寫、不少寫），手機版少畫', () => {
    for (let k = 0; k < 13; k++) {
      for (const low of [false, true]) {
        const b = burst(k);
        const buf = newFwBuffers(4096);
        expect(fillFwBurst(buf, 100, b, 5, low)).toBe(fwBurstCount(b, low));
      }
      expect(fwBurstCount(burst(k), true)).toBeLessThan(fwBurstCount(burst(k), false));
      expect(fwBurstCount(burst(k), false)).toBe(fwCost(k, 999));
    }
    expect(sparksFor(14, true)).toBe(10);
  });

  it('新樣式長得像名字：椰樹往上垂、十字星第二段才裂開、土星有環、笑臉朝東是平面', () => {
    const buf = newFwBuffers(4096);
    // 椰樹：同一枝 7 顆，同方向、依序落後
    fillFwBurst(buf, 0, burst(FW_KIND.palm, 10), 3, false);
    const i = FW.trail;
    expect(buf.fx[i * 4 + 2]).toBe(0);
    expect(buf.fx[(i + 6) * 4 + 2]).toBeCloseTo(0.27);
    expect(buf.p1[(i + 3) * 3 + 1]).toBe(buf.p1[i * 3 + 1]);
    expect(buf.fx[i * 4]).toBeGreaterThan(4); // 重力大 → 下垂
    // 十字星：母星 0.7 秒，子星從 0.7 秒後開始
    const c = burst(FW_KIND.crossette, 4);
    fillFwBurst(buf, 0, c, 3, false);
    expect(buf.tm[i * 4 + 1]).toBeCloseTo(0.7);
    expect(buf.tm[(i + 1) * 4]).toBeCloseTo(c.t / 1000 + 0.7);
    // 笑臉：x 幾乎不動（朝東的平面）
    const sm = burst(FW_KIND.smiley, 96);
    const n = fillFwBurst(buf, 0, sm, 3, false);
    let maxX = 0, maxZ = 0;
    for (let j = FW.trail; j < n; j++) { maxX = Math.max(maxX, Math.abs(buf.p1[j * 3])); maxZ = Math.max(maxZ, Math.abs(buf.p1[j * 3 + 2])); }
    expect(maxX).toBeLessThan(maxZ * 0.15);
    const eyes = Array.from({ length: 96 }, (_, k) => smileyXY(k, 96)).filter(([, y]) => y > 0.15 && y < 0.45);
    expect(eyes.length).toBeGreaterThan(10);
    // 閃光：每顆都有閃爍頻率
    fillFwBurst(buf, 0, burst(FW_KIND.strobe, 20), 3, false);
    expect(buf.fx[i * 4 + 1]).toBeGreaterThan(5);
  });
});

describe('煙火大秀：粒子池環狀配置', () => {
  it('熄滅的空間會重複用；空間不夠回 -1，不擠掉空中的', () => {
    const a = makeFwAlloc(100);
    expect(a.alloc(40, 0, 2)).toBe(0);
    expect(a.alloc(40, 0, 3)).toBe(40);
    expect(a.alloc(40, 0.5, 4)).toBe(-1);
    expect(a.alloc(20, 0.5, 4)).toBe(80);
    expect(a.live(1)).toBe(100);
    // 第一段熄了（end 2）：從頭重複用
    expect(a.alloc(40, 2.1, 5)).toBe(0);
    expect(a.alloc(101, 9, 10)).toBe(-1);
    a.reset();
    expect(a.live(0)).toBe(0);
  });
});

describe('煙火大秀：伺服器排好的整場（fixtures 是伺服器 BuildBigShow 60 秒的輸出）', () => {
  for (const mode of FW_SHOW_MODES) {
    it(`${mode}：整場每一發都放得出來、池子不爆、同時在空中不超過伺服器上限`, () => {
      const s = fixture(`fw60-${mode}.json`);
      expect(s.mode).toBe(mode);
      expect(s.type).toBe('show');
      expect(s.bursts.length).toBeGreaterThan(30);
      expect(new Set(s.bursts.map(b => b.kind)).size).toBeGreaterThanOrEqual(8);
      for (let t = 0; t < s.durationMs / 1000; t += 0.05) expect(fwConcurrentAt(s, t, false)).toBeLessThanOrEqual(FW.maxConcurrent);
      for (const low of [false, true]) {
        const r = simulate(s, low);
        expect(r.drops).toBe(0);
        expect(r.wrote).toBe(s.bursts.length);
        expect(r.maxLive).toBeLessThanOrEqual(FW.pool);
      }
    });
  }

  it('中途進場：已經熄滅的不放，空中的跟後面的照放', () => {
    const s = fixture('fw60-choreo.json');
    const join = 30;
    const r = simulate(s, false, join);
    const expectN = s.bursts.filter(b => fwAlive(b)[1] > join).length;
    expect(r.wrote).toBe(expectN);
    expect(r.drops).toBe(0);
  });

  it('提前停止：停之後就不再升空新的發', () => {
    const s = fixture('fw60-random.json');
    const r = simulate(s, false, -1, 20);
    expect(r.lateLaunch).toBe(0);
    expect(r.wrote).toBeLessThan(s.bursts.length);
    const st = makeFwStream(s);
    st.stop(10);
    st.due(9.5);
    expect(st.pending()).toBe(false);
  });

  it('同一場每台機器寫進池子的內容一樣', () => {
    const s = fixture('fw60-choreo.json');
    const a = newFwBuffers(), b = newFwBuffers();
    s.bursts.slice(0, 5).forEach((x, i) => { fillFwBurst(a, 0, x, fwBurstSeed(s.id, i, x), false); fillFwBurst(b, 0, x, fwBurstSeed(s.id, i, x), false); });
    expect(Array.from(a.p1)).toEqual(Array.from(b.p1));
  });
});

describe('煙火大秀：選單', () => {
  it('長度選項、模式、文字', () => {
    expect([...FW_SHOW_SECS]).toEqual([30, 60, 120, 180, 300]);
    expect(FW_SHOW_SECS.map(fwSecLabel)).toEqual(['30 秒', '1 分', '2 分', '3 分', '5 分']);
    expect([...FW_SHOW_MODES]).toEqual(['random', 'choreo']);
    expect(FW_TYPES.length).toBe(13);
    expect(fwErrText('show_running')).toContain('大秀');
    expect(fwErrText('no_show')).toContain('沒有');
    expect(fwErrText('bad_mode')).toContain('不認得');
  });
});

describe('煙火公告：不講是誰放的，只講有煙火跟大概多久', () => {
  it('單發講秒數、大秀講分鐘，時間從排程算；中途進場講剩下的', async () => {
    const { fwAnnounce, fwDurText, fwEndSec } = await import('./fwShow');
    const single = normFwShow({ id: 1, by: '某人 #5636', type: 'peony', color: 'red', startIn: 700, durationMs: 6000, bursts: [{ t: 1500, rise: 1500, lx: -190, lz: 0, x: -189, y: 50, z: 0, kind: 0, hue: 0, hue2: 0, n: 60, r: 30 }] })!;
    const msg = fwAnnounce(single, -0.7);
    expect(msg).toBe(`外海有煙火，往碼頭西邊海上看（約 ${Math.ceil(fwEndSec(single))} 秒）`);
    expect(msg).not.toContain('某人');
    expect(msg).not.toContain('5636');
    const big = fixture('fw60-choreo.json');
    expect(fwAnnounce(big, 0)).toBe('煙火大秀開始，約 1 分鐘，往碼頭西邊海上看');
    expect(fwAnnounce(big, 30, true)).toMatch(/^外海正在放煙火大秀，還有約 3\d 秒，往碼頭西邊海上看$/);
    expect(fwDurText(300)).toBe('5 分鐘');
    expect(fwDurText(45.2)).toBe('46 秒');
  });

  it('選單程式的公告／停止提示不放施放者名字', () => {
    const src = readFileSync(fileURLToPath(new URL('./plazaFireworks.ts', import.meta.url)), 'utf8');
    expect(src).not.toMatch(/toast\([^\n]*\.by\b/);
    expect(src).not.toMatch(/x\?\.by|s\.by/);
  });
});
