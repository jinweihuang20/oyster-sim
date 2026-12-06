/**
 * t2220u：船上 HUD 船速與圖鑑船速提示。
 * 門檻跟伺服器 FishTrollMinV／FishTrollMaxV／FishFastTrollV／FishTooFastV 同一組；
 * 圖鑑文案由 FISH_REQ.speed 自動產生，不要手寫數字。
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyBoatSpdHud, boatSpdZone, BOAT_SPD_ZONE_LABEL, BOAT_SPD_UNIT, FISH, fmtBoatSpd } from './fishLogic';
import { FISH_REQ, fishClue, fishReqLine, fishSpeedLine } from './fishHints';
import { FISH_SPECIES, FISH_DESC } from './fishModel';

const SRV_ROOT = [
  '/workspace/gss-fish-surge/StatsServer/Plaza',
  '/workspace/gss-bait-catalog/StatsServer/Plaza',
  '/workspace/game-stats-server-box/StatsServer/Plaza',
].find(d => existsSync(`${d}/PlazaWorld.Fish.cs`)) ?? '';

const FAST_IDS = ['wahoo', 'aozame'] as const;
const TROLL_IDS = ['kihada', 'hiramasa', 'shirokajiki', 'yoshikiri'] as const;
const NO_IDS = ['hamo', 'gusoku', 'nanyouhata', 'amadai', 'ishidai', 'akafude', 'kue', 'shirowani'] as const;

describe('船速區間與共用常數', () => {
  it('門檻跟拖釣範圍一致', () => {
    expect(FISH.trollMinV).toBe(0.8);
    expect(FISH.trollFastV).toBe(3.5);
    expect(FISH.trollMaxV).toBe(5.5);
    expect(FISH.tooFastV).toBe(6.5);
  });

  it('區間邊界：含下限與拖釣上限，太快不咬是嚴格大於 tooFastV', () => {
    expect(boatSpdZone(0)).toBe('slow');
    expect(boatSpdZone(0.79)).toBe('slow');
    expect(boatSpdZone(0.8)).toBe('troll');
    expect(boatSpdZone(3.49)).toBe('troll');
    expect(boatSpdZone(3.5)).toBe('fast');
    expect(boatSpdZone(5.5)).toBe('fast');
    expect(boatSpdZone(5.51)).toBe('toofast');
    expect(boatSpdZone(6.5)).toBe('toofast');
    expect(boatSpdZone(6.51)).toBe('nobite');
    expect(boatSpdZone(-4.8)).toBe('fast');
    expect(BOAT_SPD_ZONE_LABEL.slow).toBe('太慢');
    expect(BOAT_SPD_ZONE_LABEL.troll).toBe('拖釣');
    expect(BOAT_SPD_ZONE_LABEL.fast).toBe('快拖');
    expect(BOAT_SPD_ZONE_LABEL.toofast).toBe('太快');
    expect(BOAT_SPD_ZONE_LABEL.nobite).toBe('不咬餌');
  });

  it('顯示到小數一位', () => {
    expect(fmtBoatSpd(3.2)).toBe('3.2');
    expect(fmtBoatSpd(0)).toBe('0.0');
    expect(fmtBoatSpd(-1.54)).toBe('1.5');
    expect(fmtBoatSpd(1.55)).toBe('1.6');
  });
});

describe('HUD 只在數值或區間變了才改文字', () => {
  it('同一小數一位不重寫 textContent；換區間才改標籤；不用 innerHTML', () => {
    const root = { zone: '', setAttribute(k: string, v: string) { if (k === 'data-zone') this.zone = v; }, getAttribute(k: string) { return k === 'data-zone' ? this.zone || null : null; } };
    const v = { textContent: '' as string | null };
    const z = { textContent: '' as string | null };
    const el = { root: root as unknown as HTMLElement, v: v as unknown as HTMLElement, z: z as unknown as HTMLElement };
    const vWrites: string[] = [];
    const zWrites: string[] = [];
    Object.defineProperty(v, 'textContent', {
      get() { return this._t ?? ''; },
      set(n: string) { this._t = n; vWrites.push(n); },
    });
    Object.defineProperty(z, 'textContent', {
      get() { return this._t ?? ''; },
      set(n: string) { this._t = n; zWrites.push(n); },
    });

    applyBoatSpdHud(el, 4.81);
    applyBoatSpdHud(el, 4.84);
    applyBoatSpdHud(el, 4.8);
    expect(vWrites).toEqual(['4.8']);
    expect(zWrites).toEqual(['快拖']);
    applyBoatSpdHud(el, 5.6);
    expect(vWrites).toEqual(['4.8', '5.6']);
    expect(zWrites).toEqual(['快拖', '太快']);
    expect(root.zone).toBe('toofast');
  });
});

describe('船速文案格式與開船提示', () => {
  it('單位是「公尺／秒」，區間標籤不含前導空白或間隔點（間隔交給 CSS）', () => {
    expect(BOAT_SPD_UNIT).toBe('公尺／秒');
    expect(BOAT_SPD_UNIT).toContain('／');
    expect(BOAT_SPD_UNIT).not.toMatch(/^\s|\s$/);
    expect(fmtBoatSpd(7.3) + ' ' + BOAT_SPD_UNIT + ' · ' + BOAT_SPD_ZONE_LABEL.nobite).toBe('7.3 公尺／秒 · 不咬餌');
  });

  it('提示只在文字變了才寫入，沒有提示就拿掉 hasTip', () => {
    const root = {
      zone: '',
      cls: new Set<string>(),
      setAttribute(k: string, v: string) { if (k === 'data-zone') this.zone = v; },
      getAttribute(k: string) { return k === 'data-zone' ? this.zone || null : null; },
      classList: {
        toggle(name: string, on: boolean) { if (on) this.parent.cls.add(name); else this.parent.cls.delete(name); },
        has(name: string) { return this.parent.cls.has(name); },
        parent: null as unknown as { cls: Set<string> },
      },
    };
    root.classList.parent = root;
    const v = { textContent: '' as string | null };
    const z = { textContent: '' as string | null };
    const tip = { _t: '' as string };
    const tipWrites: string[] = [];
    Object.defineProperty(tip, 'textContent', {
      get() { return this._t ?? ''; },
      set(n: string) { this._t = n; tipWrites.push(n); },
    });
    const el = { root: root as unknown as HTMLElement, v: v as unknown as HTMLElement, z: z as unknown as HTMLElement, tip: tip as unknown as HTMLElement };
    applyBoatSpdHud(el, 7.3, '全速：撞到有人的船會把人撞下水');
    applyBoatSpdHud(el, 7.3, '全速：撞到有人的船會把人撞下水');
    expect(tipWrites).toEqual(['全速：撞到有人的船會把人撞下水']);
    expect(root.classList.has('hasTip')).toBe(true);
    applyBoatSpdHud(el, 7.3, '');
    expect(tipWrites).toEqual(['全速：撞到有人的船會把人撞下水', '']);
    expect(root.classList.has('hasTip')).toBe(false);
  });
});

describe('圖鑑船速提示由 FISH_REQ 自動產生', () => {
  it('快拖／拖釣／不拖釣名單與文案用共用常數', () => {
    for (const id of FAST_IDS) {
      expect(FISH_REQ[id].speed, id).toBe('fast');
      expect(fishSpeedLine(id)).toBe(`船速：維持快拖 ${FISH.trollFastV.toFixed(1)}–${FISH.trollMaxV.toFixed(1)} 公尺／秒`);
    }
    for (const id of TROLL_IDS) {
      expect(FISH_REQ[id].speed, id).toBe('troll');
      expect(fishSpeedLine(id)).toBe(`船速：維持拖釣 ${FISH.trollMinV.toFixed(1)}–${FISH.trollMaxV.toFixed(1)} 公尺／秒`);
    }
    for (const id of NO_IDS) {
      expect(FISH_REQ[id].speed, id).toBe('no');
      expect(fishSpeedLine(id)).toBe(`船速：不要拖釣，停船或保持在 ${FISH.trollMinV.toFixed(1)} 公尺／秒以下`);
    }
    expect(fishSpeedLine('kurodai')).toBeNull();
    expect(fishSpeedLine('nodoguro')).toBeNull();
  });

  it('還沒解鎖（沒釣過也沒到過）只給線索，不含船速；到過或釣過才出現範圍', () => {
    for (const id of [...FAST_IDS, ...TROLL_IDS, ...NO_IDS]) {
      const locked = fishClue(id, false);
      const seen = fishClue(id, true);
      const caught = fishReqLine(id)!;
      const line = fishSpeedLine(id)!;
      expect(locked, id).not.toContain('船速：');
      expect(locked, id).not.toContain('公尺／秒');
      expect(seen, id).toContain(line);
      expect(caught, id).toContain(line);
      expect(caught, id).toContain(`出沒：${FISH_REQ[id].when}`);
    }
  });

  it('FISH_DESC 不寫季節、餌、地點或船速範圍', () => {
    for (const s of FISH_SPECIES) {
      const d = FISH_DESC[s.id] ?? '';
      expect(d, s.id).not.toMatch(/公尺／秒|清晨|黃昏|晚上|白天|深水|蚵棚|拖釣|假餌|垂釣/);
    }
  });
});

describe.skipIf(!SRV_ROOT)('圖鑑船速標籤跟伺服器 FishReq 一致', () => {
  it('c.Troll／!c.Troll／FishFastTrollV 對到 FISH_REQ.speed，常數同值', () => {
    const fish = readFileSync(`${SRV_ROOT}/PlazaWorld.Fish.cs`, 'utf8');
    const req = readFileSync(`${SRV_ROOT}/PlazaWorld.FishReq.cs`, 'utf8');
    const num = (src: string, name: string) => Number(src.match(new RegExp(`${name} = (-?[\\d.]+)f?`))![1]);
    expect(num(fish, 'FishTrollMinV')).toBe(FISH.trollMinV);
    expect(num(fish, 'FishTrollMaxV')).toBe(FISH.trollMaxV);
    expect(num(req, 'FishFastTrollV')).toBe(FISH.trollFastV);
    expect(num(fish, 'FishTooFastV')).toBe(FISH.tooFastV);
    expect(fish).toMatch(/w\.v > FishTooFastV/);

    const whereOf = (id: string) => {
      const m = req.match(new RegExp(`\\["${id}"\\] = new\\(c => ([^,]+),`));
      expect(m, id).toBeTruthy();
      return m![1];
    };
    for (const id of Object.keys(FISH_REQ)) {
      const w = whereOf(id);
      const want = FISH_REQ[id].speed ?? null;
      const got = w.includes('c.V >= FishFastTrollV') ? 'fast'
        : /(?<!\!)c\.Troll/.test(w) && !w.includes('!c.Troll') ? 'troll'
        : w.includes('!c.Troll') ? 'no'
        : null;
      expect(got, `${id}: ${w}`).toBe(want);
    }
  });
});

describe('HUD 樣式：位置避開右欄／天氣／聊天，釣魚中仍顯示', () => {
  const css = readFileSync(new URL('../../style.css', import.meta.url), 'utf8');
  const block = (() => {
    const i = css.indexOf('\n#boatSpd{');
    expect(i).toBeGreaterThan(0);
    return css.slice(i, css.indexOf('\n@media (pointer:coarse){#boatUi .key'));
  })();

  it('不用 backdrop-filter、emoji、連續動畫', () => {
    expect(block).toContain('#boatSpd{');
    expect(block).not.toMatch(/backdrop-filter/);
    expect(block).not.toMatch(/animation:/);
    expect(block).toContain('transition:none');
    expect(block).toMatch(/left:calc\(var\(--sa-left,0px\) \+ 10px\)/);
    expect(block).toMatch(/top:calc\(var\(--pz-fabs-top/);
    expect(block).not.toMatch(/z-index:4/);
    expect(block).toMatch(/z-index:2/);
  });

  it('釣魚中不藏船速；選單／圖鑑／回放才藏', () => {
    const fishHide = css.slice(css.indexOf('body.plazaFishing #boatShell'), css.indexOf('body.plazaFishing #boatShell') + 400);
    expect(fishHide).not.toContain('#boatSpd');
    expect(css).toMatch(/body\.uiCovered[^{]+#boatSpd/);
    expect(css).toMatch(/body\.fishReplayOn[^{]+#boatSpd/);
    expect(css).toContain('body.fishPanelOpen #boatSpd');
    expect(css).toContain('body.plazaFishing #boatRadar');
  });
  it('字距用 gap 與間隔點，開船提示在第二行；小螢幕雷達縮小', () => {
    expect(block).toMatch(/#boatSpd \.bspRow\{[^}]*gap:0\.35em/);
    expect(block).toContain('#boatSpd .bspZ::before{content:"·"');
    expect(block).toContain('#boatSpd.hasTip .bspTip');
    expect(block).toContain('max-width:min(240px,calc(50vw - 24px))');
    expect(css).toMatch(/@media \(pointer:coarse\) and \(orientation:portrait\) and \(max-width:430px\)\{#boatRadar\{width:88px;height:88px\}\}/);
    expect(block).toMatch(/body\.plazaBoating #boatRadar\{top:calc\(var\(--pz-fabs-top/);
  });
});
