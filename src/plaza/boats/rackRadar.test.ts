import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { normRack, type RackDto } from './rackLogic';
import {
  RACK_BEACON, RACK_RADAR, rackBeaconState, paintRackRadar,   rackWorldToRadar, radarClamp, rackRadarCovered, buildRadarMarks, worldPathToRadar,
} from './rackRadar';

const now = 1_000_000;
const rack = (o: Record<string, unknown>): RackDto => normRack({
  id: 1, x: 0, z: 0, h: 0, n: 0, t: now, ok: '', owner: '', max: 12, growMs: 20_000, up: '111111', ...o,
})!;

describe('自己蚵棚的高空標記狀態', () => {
  it('只有自己的棚才有標記；公共、別人的私人都沒有', () => {
    expect(rackBeaconState(rack({ ok: '' }), 'me', now)).toBe('none');
    expect(rackBeaconState(rack({ ok: 'other', owner: '阿明' }), 'me', now)).toBe('none');
    expect(rackBeaconState(rack({ ok: 'me', n: 0 }), 'me', now)).toBe('grow');
    expect(rackBeaconState(rack({ ok: 'me', n: 0 }), '', now)).toBe('none');
  });
  it('有串可收或已長滿＝金色，空棚／還在長＝青色', () => {
    expect(rackBeaconState(rack({ ok: 'me', n: 0, t: now }), 'me', now)).toBe('grow');
    expect(rackBeaconState(rack({ ok: 'me', n: 1, t: now }), 'me', now)).toBe('ripe');
    const growing = rack({ ok: 'me', n: 0, t: now, growMs: 20_000 });
    expect(rackBeaconState(growing, 'me', now + 19_999)).toBe('grow');
    expect(rackBeaconState(growing, 'me', now + 20_000)).toBe('ripe');
    expect(rackBeaconState(rack({ ok: 'me', n: 12, max: 12, t: now }), 'me', now)).toBe('ripe');
  });
  it('光柱最遠 200 m、容量 8、顏色是青／金', () => {
    expect(RACK_BEACON.viewR).toBe(200);
    expect(RACK_BEACON.cap).toBe(8);
    expect(RACK_BEACON.grow).toBe(0x38bdf8);
    expect(RACK_BEACON.ripe).toBe(0xfacc15);
  });
});

describe('海面小雷達：船頭朝上座標', () => {
  it('h=0 時前方是 -z（畫面 -y）、右方是 +x、後方是 +y', () => {
    const a = rackWorldToRadar(0, -10, 0); expect(a.x).toBeCloseTo(0); expect(a.y).toBeCloseTo(-10);
    const r = rackWorldToRadar(10, 0, 0); expect(r.x).toBeCloseTo(10); expect(r.y).toBeCloseTo(0);
    const b = rackWorldToRadar(0, 10, 0); expect(b.x).toBeCloseTo(0); expect(b.y).toBeCloseTo(10);
    const l = rackWorldToRadar(-8, 0, 0); expect(l.x).toBeCloseTo(-8); expect(l.y).toBeCloseTo(0);
  });
  it('h=π/2 時船頭朝 -x，世界 -x 會畫在上方', () => {
    const h = Math.PI / 2;
    const ahead = rackWorldToRadar(-10, 0, h);
    expect(ahead.x).toBeCloseTo(0); expect(ahead.y).toBeCloseTo(-10);
    const right = rackWorldToRadar(0, -10, h);
    expect(right.x).toBeCloseTo(10); expect(right.y).toBeCloseTo(0);
    const behind = rackWorldToRadar(10, 0, h);
    expect(behind.x).toBeCloseTo(0); expect(behind.y).toBeCloseTo(10);
  });
  it('自己的蚵棚超出半徑時貼在內圈邊緣，方位不變', () => {
    const far = radarClamp(0, -200, RACK_RADAR.clampR);
    expect(far.clamped).toBe(true);
    expect(far.dist).toBe(200);
    expect(far.x).toBeCloseTo(0);
    expect(far.y).toBeCloseTo(-RACK_RADAR.clampR);
    const inside = radarClamp(30, -40, RACK_RADAR.clampR);
    expect(inside.clamped).toBe(false);
    expect(inside.x).toBe(30); expect(inside.y).toBe(-40);
    // 斜向：方向（角度）保持
    const a = radarClamp(120, 160, 95);
    expect(a.clamped).toBe(true);
    expect(Math.hypot(a.x, a.y)).toBeCloseTo(95);
    expect(Math.atan2(a.y, a.x)).toBeCloseTo(Math.atan2(160, 120));
  });
  it('組標記：遠處自己的棚會貼邊，別人的棚超出範圍就不畫；碼頭也會貼邊', () => {
    const boat = { x: 0, z: 0, h: 0 };
    const marks = buildRadarMarks({
      boat, me: 'me', now,
      pier: { x: 0, z: 200 },
      racks: [
        rack({ id: 1, ok: 'me', n: 3, x: 0, z: -200 }),
        rack({ id: 2, ok: 'me', n: 0, x: 50, z: 0 }),
        rack({ id: 3, ok: '', n: 5, x: 0, z: -40 }),
        rack({ id: 4, ok: 'other', n: 2, x: 0, z: 180 }),
      ],
    });
    const mineFar = marks.find(m => m.kind === 'mineRipe')!;
    expect(mineFar.clamped).toBe(true);
    expect(mineFar.y).toBeCloseTo(-RACK_RADAR.clampR);
    const mineNear = marks.find(m => m.kind === 'mineGrow')!;
    expect(mineNear.clamped).toBe(false);
    expect(mineNear.x).toBeCloseTo(50);
    expect(marks.some(m => m.kind === 'public' && m.y === -40)).toBe(true);
    expect(marks.some(m => m.kind === 'other')).toBe(false);
    const pier = marks.find(m => m.kind === 'pier')!;
    expect(pier.clamped).toBe(true);
    expect(pier.y).toBeCloseTo(RACK_RADAR.clampR);
  });
  it('拉魚、升級面板、釣魚 HUD 打開時要藏雷達', () => {
    expect(rackRadarCovered('plazaBoating')).toBe(false);
    expect(rackRadarCovered('plazaBoating fishFight')).toBe(true);
    expect(rackRadarCovered('rackPanelOpen')).toBe(true);
    expect(rackRadarCovered('fishPanelOpen')).toBe(true);
    expect(rackRadarCovered('plazaFishing')).toBe(true);
    expect(rackRadarCovered('fishMode')).toBe(true);
    expect(rackRadarCovered('fishReplayOn')).toBe(true);
  });
  it('場景用一個 InstancedMesh 畫自己棚的高空光柱（容量 8、不裁切、不受霧擋住）', () => {
    const scene = readFileSync('src/plaza/boats/boatScene.ts', 'utf8');
    const racks = readFileSync('src/plaza/boats/plazaRacks.ts', 'utf8');
    const boats = readFileSync('src/plaza/boats/plazaBoats.ts', 'utf8');
    const src = readFileSync('src/plaza/boats/rackRadar.ts', 'utf8');
    const css = readFileSync('src/style.css', 'utf8');
    expect(scene).toContain('plazaRackBeacons');
    expect(scene).toContain('RACK_BEACON.cap');
    expect(scene).toContain('fog: false');
    expect(racks).toContain('sea.beacon');
    expect(racks).toContain('isMine(r, me)');
    expect(css).toContain('#boatRadar');
    expect(css).toContain('pointer-events:none');
    expect(css).not.toMatch(/#boatRadar[^}]*backdrop-filter/);
    expect(racks).toContain('C?.players?.()');
    expect(boats).toContain('remoteList()');
    expect(boats).not.toContain('predictBoatApPath');
    expect(src).toContain("kind: 'player'");
    expect(src).toContain('#e11d2e');
    expect(src).not.toMatch(/player[\s\S]{0,400}requestAnimationFrame/);
  });

  it('世界航跡轉雷達：船頭朝上、超出 range 裁後段', () => {
    const boat = { x: 0, z: 0, h: 0 };
    const path = worldPathToRadar(boat, [
      { x: 0, z: 0 },
      { x: 0, z: -20 },
      { x: 10, z: -40 },
      { x: 0, z: -150 },
    ], 100);
    expect(path[0].x).toBeCloseTo(0);
    expect(path[0].y).toBeCloseTo(0);
    expect(path[1].y).toBeCloseTo(-20);
    expect(path[2].x).toBeCloseTo(10);
    expect(path[2].y).toBeCloseTo(-40);
    // 150 m 超出 → 該點起裁掉
    expect(path.length).toBe(3);
  });
});

describe('海面小雷達：其他玩家紅點', () => {
  const boat = { x: 10, z: 20, h: 0 };
  const base = {
    boat, me: 'me', now,
    pier: { x: 10, z: 20 },
    racks: [] as RackDto[],
  };
  it('船頭朝上：前方、右方、後方座標與蚵棚同一套換算', () => {
    const marks = buildRadarMarks({
      ...base,
      players: [
        { x: 10, z: 10 },   // 船前方 10 m（-z）
        { x: 18, z: 20 },   // 右方 8 m
        { x: 10, z: 35 },   // 後方 15 m
        { x: 2, z: 20 },    // 左方 8 m
      ],
    });
    const pts = marks.filter(m => m.kind === 'player');
    expect(pts).toHaveLength(4);
    const front = pts.find(m => Math.abs(m.y + 10) < 1e-9 && Math.abs(m.x) < 1e-9)!;
    const right = pts.find(m => Math.abs(m.x - 8) < 1e-9 && Math.abs(m.y) < 1e-9)!;
    const back = pts.find(m => Math.abs(m.y - 15) < 1e-9 && Math.abs(m.x) < 1e-9)!;
    const left = pts.find(m => Math.abs(m.x + 8) < 1e-9 && Math.abs(m.y) < 1e-9)!;
    expect(front.clamped).toBe(false);
    expect(right.dist).toBeCloseTo(8);
    expect(back.dist).toBeCloseTo(15);
    expect(left.dist).toBeCloseTo(8);
  });
  it('船轉向後，世界前方仍畫在雷達上方', () => {
    const h = Math.PI / 2;
    const marks = buildRadarMarks({
      ...base,
      boat: { x: 0, z: 0, h },
      pier: { x: 0, z: 0 },
      players: [{ x: -40, z: 0 }, { x: 0, z: -25 }],
    });
    const pts = marks.filter(m => m.kind === 'player');
    const ahead = pts.find(m => Math.abs(m.y + 40) < 1e-9)!;
    const right = pts.find(m => Math.abs(m.x - 25) < 1e-9)!;
    expect(ahead.x).toBeCloseTo(0);
    expect(right.y).toBeCloseTo(0);
  });
  it('超出顯示半徑就不畫，不會貼在圓邊；剛好在半徑內會畫', () => {
    const marks = buildRadarMarks({
      ...base,
      players: [
        { x: 10, z: 20 - 100 },          // 正好 100 m 前方：畫
        { x: 10, z: 20 - 100.01 },       // 稍稍超出：不畫
        { x: 10 + 80, z: 20 - 80 },      // 斜向 113.1 m：不畫
        { x: 10 + 60, z: 20 - 80 },      // 斜向 100 m：畫
        { x: 10, z: 20 - 200 },          // 很遠：不畫、也不 clamp
      ],
    });
    const pts = marks.filter(m => m.kind === 'player');
    expect(pts).toHaveLength(2);
    expect(pts.every(m => !m.clamped && m.dist <= RACK_RADAR.range)).toBe(true);
    expect(pts.some(m => Math.abs(m.y + 100) < 1e-9)).toBe(true);
    expect(pts.some(m => Math.abs(m.dist - 100) < 1e-6)).toBe(true);
    expect(marks.some(m => m.kind === 'player' && m.clamped)).toBe(false);
  });
  it('NPC 不畫；沒有玩家名單時標記跟原本一樣', () => {
    const withNpc = buildRadarMarks({
      ...base,
      players: [
        { x: 10, z: 10, isNpc: true },
        { x: 20, z: 20, isNpc: false },
      ],
    });
    const pts = withNpc.filter(m => m.kind === 'player');
    expect(pts).toHaveLength(1);
    expect(pts[0].x).toBeCloseTo(10);
    expect(pts[0].y).toBeCloseTo(0);

    const noList = buildRadarMarks({
      boat: { x: 0, z: 0, h: 0 }, me: 'me', now,
      pier: { x: 0, z: 200 },
      racks: [rack({ id: 3, ok: '', n: 5, x: 0, z: -40 })],
    });
    expect(noList.some(m => m.kind === 'player')).toBe(false);
    expect(noList.some(m => m.kind === 'public' && m.y === -40)).toBe(true);
    expect(noList.some(m => m.kind === 'pier')).toBe(true);
  });
  it('紅點在常見雷達尺寸下直徑約 3–4 CSS px，DPR 變了看起來一樣大', () => {
    const diam = (css: number) => 2 * Math.max(1.6, css * RACK_RADAR.playerR);
    for (const css of [96, 108, 120]) {
      expect(diam(css)).toBeGreaterThanOrEqual(3);
      expect(diam(css)).toBeLessThanOrEqual(4);
    }
    // canvas 邊長含 DPR：CSS 直徑不變
    expect(diam(108)).toBeCloseTo((2 * Math.max(1.6, 216 * RACK_RADAR.playerR)) / 2);
  });
});

describe('搶巨物：雷達上的交貨點', () => {
  type Op = { op: string; fill: string; stroke: string };
  function recorder() {
    const ops: Op[] = [];
    const ctx: Record<string, unknown> = { fillStyle: '', strokeStyle: '' };
    for (const k of ['clearRect', 'beginPath', 'arc', 'arcTo', 'clip', 'closePath', 'moveTo', 'lineTo', 'save', 'restore', 'rotate', 'translate', 'setLineDash', 'fillText', 'strokeText', 'strokeRect']) ctx[k] = () => {};
    ctx.fill = () => ops.push({ op: 'fill', fill: String(ctx.fillStyle), stroke: String(ctx.strokeStyle) });
    ctx.stroke = () => ops.push({ op: 'stroke', fill: String(ctx.fillStyle), stroke: String(ctx.strokeStyle) });
    return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
  }
  const mark = (sub: string, x = 0.2, y = -0.1) => ({ kind: 'skyDrop' as const, x, y, dist: 0, clamped: false, secs: 0, sub });
  it('交貨點畫成橘黃色小旗，不畫橘色實心點，也不畫綠色空心圈', () => {
    const { ctx, ops } = recorder();
    paintRackRadar(ctx, 120, [mark('goal')] as never);
    expect(ops.some(o => o.op === 'fill' && o.fill === '#ffa21a')).toBe(true);
    expect(ops.some(o => o.fill.startsWith('rgba(255, 140, 50'))).toBe(false);
    expect(ops.some(o => o.stroke.includes('80, 224, 160'))).toBe(false);
    expect(ops.some(o => o.op === 'stroke' && o.stroke === 'rgba(12,22,36,0.9)')).toBe(true);
  });
  it('落點與浮著的魚仍畫橘色實心點', () => {
    for (const sub of ['drop', 'fish']) {
      const { ctx, ops } = recorder();
      paintRackRadar(ctx, 120, [mark(sub)] as never);
      expect(ops.some(o => o.op === 'fill' && o.fill.startsWith('rgba(255, 140, 50'))).toBe(true);
      expect(ops.some(o => o.fill === '#ffa21a')).toBe(false);
    }
  });
});
