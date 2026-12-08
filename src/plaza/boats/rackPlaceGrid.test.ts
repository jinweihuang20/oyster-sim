import { it, expect } from 'vitest';
import { planRackPlace } from './rackPlace';
import { distToLand, dockSlot, BIG, hullOffs } from './boatLogic';

// 伺服器 PlazaWorld.Racks.cs RackPlace 的獨立重寫（只用來對照）
const pub = [[-52, -24], [-56, 22], [-76, -52], [-72, 58], [-100, 12], [-112, 48], [-124, -40]];
function hits(r: { x: number; z: number; h: number }, o: { id: number; x: number; z: number; h: number }) {
  const c = Math.cos(r.h), s = Math.sin(r.h);
  for (const off of hullOffs(o.id)) {
    const px = o.x - Math.sin(o.h) * off, pz = o.z - Math.cos(o.h) * off;
    const dx = px - r.x, dz = pz - r.z;
    const lx = c * dx - s * dz, lz = s * dx + c * dz;
    const qx = Math.max(-2.6, Math.min(2.6, lx)), qz = Math.max(-1.2, Math.min(1.2, lz));
    if (Math.hypot(lx - qx, lz - qz) < 1.1 + 0.4) return true;
  }
  return false;
}
function srvSide(cx: number, cz: number, ch: number) {
  if (cx < -140 + 4 || cx > -25 || cz < -75 + 4 || cz > 75 - 4) return 'edge';
  if (distToLand(cx, cz) < 10) return 'near_land';
  if (Math.min(...pub.map(([x, z]) => Math.hypot(x - cx, z - cz))) < 9) return 'near_rack';
  const bd = dockSlot(BIG.id);
  if (hits({ x: cx, z: cz, h: ch }, { id: BIG.id, ...bd })) return 'near_boat';
  return null;
}
function srv(bx: number, bz: number, bh: number) {
  let first: string | null = null;
  for (const s of [1, -1]) {
    const e = srvSide(bx + Math.cos(bh) * 3.3 * s, bz - Math.sin(bh) * 3.3 * s, bh + Math.PI / 2);
    if (e === null) return null;
    first ??= e;
  }
  return first;
}
it('整片海 × 16 個船頭：客戶端預判＝伺服器判定', () => {
  const ex: string[] = [];
  let n = 0, mism = 0, oldHiddenNewOk = 0, oldShownNewNo = 0;
  const racks = pub.map(([x, z]) => ({ x, z }));
  for (let bx = -140; bx <= -25; bx += 1) for (let bz = -75; bz <= 75; bz += 1) for (let k = 0; k < 16; k++) {
    const bh = (k * Math.PI) / 8;
    const p = planRackPlace({ id: 0, x: bx, z: bz, h: bh, v: 0 }, racks, [], 0, 0);
    const s = srv(bx, bz, bh);
    n++;
    if ((p.ok ? null : p.err) !== s) { mism++; if (ex.length < 6) ex.push(`${bx},${bz},${bh.toFixed(2)} cli=${p.ok ? 'ok' : p.err} srv=${s} sides=${p.ok ? '' : p.sides.map(q => q.side + ':' + q.err + '@' + q.x.toFixed(1) + ',' + q.z.toFixed(1)).join('/')}`); }
    const old = distToLand(bx, bz) >= 10.5 && Math.min(...pub.map(([x, z]) => Math.hypot(x - bx, z - bz))) >= 9.5;
    if (!old && p.ok) oldHiddenNewOk++;
    if (old && !p.ok) oldShownNewNo++;
  }
  expect(ex.join(' | ')).toBe('');
  expect(n).toBeGreaterThan(100000);
  // 記錄：舊版藏按鈕但伺服器會接受／舊版顯示但伺服器會拒絕
  expect(oldHiddenNewOk).toBeGreaterThan(0);

});
