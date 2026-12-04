/**
 * 靜態障礙粗網格 A*（純邏輯）。
 * 圓障礙以 r＋inflatePad 佔格；inflatePad 應含船身半徑與安全距。
 */
import {
  corridorMinClear, type NavBounds, type NavCircle,
} from './autoNav';

export type GridOcc = {
  bounds: NavBounds;
  cell: number;
  cols: number;
  rows: number;
  /** row-major；1＝障礙 */
  blocked: Uint8Array;
};

export const GRID_CELL = 5;

/** 預設膨脹：船圓半徑＋安全距（呼叫端可覆寫） */
export function defaultInflatePad(hullR: number) {
  return hullR + 1.6;
}

export function worldToCell(x: number, z: number, bounds: NavBounds, cell: number) {
  const col = Math.floor((x - bounds.x0) / cell);
  const row = Math.floor((z - bounds.z0) / cell);
  return { col, row };
}

export function cellCenter(col: number, row: number, bounds: NavBounds, cell: number) {
  return {
    x: bounds.x0 + (col + 0.5) * cell,
    z: bounds.z0 + (row + 0.5) * cell,
  };
}

function inGrid(col: number, row: number, cols: number, rows: number) {
  return col >= 0 && row >= 0 && col < cols && row < rows;
}

/**
 * 建佔用格：每個障礙圓以 (r + inflatePad) 標記；出界外不走路。
 */
export function buildOccupancy(
  bounds: NavBounds,
  obs: readonly NavCircle[],
  inflatePad: number,
  cell = GRID_CELL,
): GridOcc {
  const cols = Math.max(1, Math.ceil((bounds.x1 - bounds.x0) / cell));
  const rows = Math.max(1, Math.ceil((bounds.z1 - bounds.z0) / cell));
  const blocked = new Uint8Array(cols * rows);
  const half = cell * 0.5;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const { x, z } = cellCenter(col, row, bounds, cell);
      let hit = false;
      for (const c of obs) {
        const rr = c.r + inflatePad + half * 0.35; // 略補格子半寬
        if ((x - c.x) * (x - c.x) + (z - c.z) * (z - c.z) <= rr * rr) {
          hit = true; break;
        }
      }
      if (hit) blocked[row * cols + col] = 1;
    }
  }
  return { bounds, cell, cols, rows, blocked };
}

function nearestFree(
  col: number, row: number, occ: GridOcc, maxR = 6,
): { col: number; row: number } | null {
  const { cols, rows, blocked } = occ;
  if (inGrid(col, row, cols, rows) && !blocked[row * cols + col]) return { col, row };
  for (let r = 1; r <= maxR; r++) {
    for (let dc = -r; dc <= r; dc++) for (let dr = -r; dr <= r; dr++) {
      if (Math.max(Math.abs(dc), Math.abs(dr)) !== r) continue;
      const c = col + dc, rw = row + dr;
      if (inGrid(c, rw, cols, rows) && !blocked[rw * cols + c]) return { col: c, row: rw };
    }
  }
  return null;
}

const N8: [number, number, number][] = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

/**
 * 8 向 A*；回世界座標折線（含起迄近似）。無解回 []。
 */
export function planGridPath(
  from: { x: number; z: number },
  to: { x: number; z: number },
  occ: GridOcc,
): { x: number; z: number }[] {
  const { bounds, cell, cols, rows, blocked } = occ;
  const s0 = worldToCell(from.x, from.z, bounds, cell);
  const g0 = worldToCell(to.x, to.z, bounds, cell);
  const start = nearestFree(s0.col, s0.row, occ);
  const goal = nearestFree(g0.col, g0.row, occ);
  if (!start || !goal) return [];

  const n = cols * rows;
  const gScore = new Float64Array(n); gScore.fill(Infinity);
  const came = new Int32Array(n); came.fill(-1);
  const closed = new Uint8Array(n);
  const open: { i: number; f: number }[] = [];

  const idx = (c: number, r: number) => r * cols + c;
  const heur = (c: number, r: number) => {
    const dc = c - goal.col, dr = r - goal.row;
    return Math.hypot(dc, dr);
  };

  const si = idx(start.col, start.row);
  gScore[si] = 0;
  open.push({ i: si, f: heur(start.col, start.row) });

  let found = -1;
  let guard = 0;
  const guardMax = n * 4;
  while (open.length && guard++ < guardMax) {
    // 線性取最小 f（格數少，可接受）
    let bi = 0;
    for (let k = 1; k < open.length; k++) if (open[k].f < open[bi].f) bi = k;
    const cur = open[bi];
    open[bi] = open[open.length - 1]; open.pop();
    if (closed[cur.i]) continue;
    closed[cur.i] = 1;
    if (cur.i === idx(goal.col, goal.row)) { found = cur.i; break; }
    const cc = cur.i % cols, rr = (cur.i / cols) | 0;
    for (const [dc, dr, cost] of N8) {
      const nc = cc + dc, nr = rr + dr;
      if (!inGrid(nc, nr, cols, rows)) continue;
      const ni = idx(nc, nr);
      if (blocked[ni] || closed[ni]) continue;
      // 对角：兩側正交被擋則不准穿角
      if (dc !== 0 && dr !== 0) {
        if (blocked[idx(cc + dc, rr)] || blocked[idx(cc, rr + dr)]) continue;
      }
      const tent = gScore[cur.i] + cost;
      if (tent >= gScore[ni]) continue;
      came[ni] = cur.i;
      gScore[ni] = tent;
      open.push({ i: ni, f: tent + heur(nc, nr) });
    }
  }
  if (found < 0) return [];

  const cells: { col: number; row: number }[] = [];
  for (let i = found; i >= 0; i = came[i]) {
    cells.push({ col: i % cols, row: (i / cols) | 0 });
    if (i === si) break;
  }
  cells.reverse();
  const pts = cells.map(c => cellCenter(c.col, c.row, bounds, cell));
  // 起迄貼齊真實座標
  if (pts.length) {
    pts[0] = { x: from.x, z: from.z };
    pts[pts.length - 1] = { x: to.x, z: to.z };
  }
  return pts;
}

/** 視線可直連則去掉中間點（走廊淨空 ≥ clearMin） */
export function simplifyPath(
  pts: readonly { x: number; z: number }[],
  obs: readonly NavCircle[],
  clearMin = 2.2,
): { x: number; z: number }[] {
  if (pts.length <= 2) return pts.map(p => ({ ...p }));
  const out: { x: number; z: number }[] = [{ ...pts[0] }];
  let i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    for (; j > i + 1; j--) {
      if (corridorMinClear(pts[i].x, pts[i].z, pts[j].x, pts[j].z, obs, 0, 12) >= clearMin) break;
    }
    out.push({ ...pts[j] });
    i = j;
  }
  return out;
}

/** 一次規劃：佔用 → A* → 簡化 */
export function planStaticPath(
  from: { x: number; z: number },
  to: { x: number; z: number },
  bounds: NavBounds,
  staticObs: readonly NavCircle[],
  inflatePad: number,
  cell = GRID_CELL,
): { x: number; z: number }[] {
  const occ = buildOccupancy(bounds, staticObs, inflatePad, cell);
  const raw = planGridPath(from, to, occ);
  if (raw.length < 2) return raw;
  // 簡化時用已膨脹的等效圓，避免又貼邊
  const fat = staticObs.map(c => ({ ...c, r: c.r + inflatePad * 0.55 }));
  return simplifyPath(raw, fat, 1.8);
}

/** 靜態障礙粗 hash（棚移動／增減觸發重規劃） */
export function staticObsHash(obs: readonly NavCircle[]): number {
  let h = obs.length * 374761393;
  for (const c of obs) {
    h = (h ^ (Math.round(c.x * 2) * 668265263)) | 0;
    h = (h ^ (Math.round(c.z * 2) * 2147483647)) | 0;
    h = (h ^ (Math.round(c.r * 4) * 374761393)) | 0;
  }
  return h | 0;
}

/** 動態 peer 不進 A*（有明顯速度） */
export function filterStaticNavObs(obs: readonly NavCircle[]): NavCircle[] {
  return obs.filter(c => {
    const vx = c.vx ?? 0, vz = c.vz ?? 0;
    return vx * vx + vz * vz < 0.2;
  });
}

/** 有明顯速度的 peer（局部 VO 用；靜態交給 A*） */
export function filterDynamicNavObs(obs: readonly NavCircle[]): NavCircle[] {
  return obs.filter(c => {
    const vx = c.vx ?? 0, vz = c.vz ?? 0;
    return vx * vx + vz * vz >= 0.2;
  });
}
