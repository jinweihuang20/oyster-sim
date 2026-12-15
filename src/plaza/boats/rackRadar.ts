/**
 * 自己的蚵棚：高空識別標記狀態、開船海面小雷達的座標換算（純邏輯，不碰 three／DOM）。
 * 雷達採「船頭朝上」：前方＝畫面 -y、右方＝+x、後方＝+y。
 */
import { isMine, isPrivate, rackNow, type RackDto } from './rackLogic';
import { skyRadarStyle, type SkyRadarDrop } from './skyDrop';

/** 自己蚵棚的高空光柱：只給主人看、最遠約 200 m，InstancedMesh 容量 8（私人最多 4 座） */
export const RACK_BEACON = {
  viewR: 200,
  cap: 8,
  /** 生長中／空棚：亮青 */
  grow: 0x38bdf8,
  /** 有串可收／長滿：暖金 */
  ripe: 0xfacc15,
} as const;

/** 海面小雷達：顯示半徑、自己棚超出時貼邊的距離、範圍圈、重繪間隔 */
export const RACK_RADAR = {
  range: 100,
  clampR: 95,
  rings: [50, 100] as const,
  /** 約 11 Hz，不要每幀重畫以免手機發熱 */
  interval: 0.09,
  /**
   * 其他玩家紅點半徑（相對 canvas 邊長）。
   * canvas 已含 DPR，96–120 CSS px 的雷達上直徑約 3.2–4.0 CSS px，不會太大。
   */
  playerR: 0.0165,
} as const;

export type RackBeaconState = 'none' | 'grow' | 'ripe';
/** 只有自己的蚵棚才有高空標記；有串可收（或已長滿）用金色，否則青色 */
export function rackBeaconState(r: RackDto, me: string, serverNow: number): RackBeaconState {
  if (!isMine(r, me)) return 'none';
  return rackNow(r, serverNow) > 0 ? 'ripe' : 'grow';
}

/**
 * 世界相對位移 → 船頭朝上的雷達座標（公尺）。
 * 船頭方向 h 與膠筏相同：前進 = (-sin h, -cos h)。
 */
export function rackWorldToRadar(dx: number, dz: number, h: number): { x: number; y: number } {
  const fwdX = -Math.sin(h), fwdZ = -Math.cos(h);
  const rightX = -fwdZ, rightZ = fwdX;
  const ahead = dx * fwdX + dz * fwdZ;
  const right = dx * rightX + dz * rightZ;
  return { x: right, y: -ahead };
}

/** 超出 clampR 就縮到圓邊內側，方向不變（自己的蚵棚、碼頭出範圍時仍看得到方位） */
export function radarClamp(x: number, y: number, clampR: number): { x: number; y: number; dist: number; clamped: boolean } {
  const dist = Math.hypot(x, y);
  if (dist <= clampR || dist < 1e-9) return { x, y, dist, clamped: false };
  const k = clampR / dist;
  return { x: x * k, y: y * k, dist, clamped: true };
}

/** 拉魚戰鬥、全螢幕面板、釣魚 HUD 打開時，小雷達要藏起來避免打架 */
const RADAR_COVER = ['fishFight', 'rackPanelOpen', 'fishPanelOpen', 'fishReplayOn', 'plazaFishing', 'fishMode', 'uiCovered'] as const;
export function rackRadarCovered(cls: { contains(c: string): boolean } | string): boolean {
  const has = typeof cls === 'string' ? (c: string) => cls.split(/\s+/).includes(c) : (c: string) => cls.contains(c);
  return RADAR_COVER.some(has);
}

export type RadarMarkKind = 'pier' | 'public' | 'other' | 'mineGrow' | 'mineRipe' | 'player' | 'surge' | 'skyDrop';
export type RadarMark = {
  kind: RadarMarkKind;
  x: number; y: number;
  dist: number;
  clamped: boolean;
  /** 雷達平面上的旋轉（碼頭木板朝向） */
  rot?: number;
  /** 魚群湧現：範圍半徑（公尺）、還在預告中 */
  r?: number;
  warn?: boolean;
  /** 巨物天降落點：離落地幾秒、是不是下一條 */
  secs?: number;
  next?: boolean;
  /** 搶巨物標記種類：drop／fish／carrier／goal */
  sub?: string;
};

/** 開船雷達上的其他玩家（用本機已同步的位置，不另向伺服器要資料） */
export type RadarPlayer = { x: number; z: number; isNpc?: boolean };

export function buildRadarMarks(o: {
  boat: { x: number; z: number; h: number };
  racks: readonly RackDto[];
  me: string;
  now: number;
  pier: { x: number; z: number };
  range?: number;
  clampR?: number;
  /** 其他玩家；NPC 不畫；超出 range 就不畫（不貼邊） */
  players?: readonly RadarPlayer[];
  /** 魚群湧現（範圍外也貼邊顯示方向）；surges＝可並存的多場，沒有就看單一 surge */
  surge?: { x: number; z: number; r: number; warn: boolean } | null;
  surges?: { x: number; z: number; r: number; warn: boolean }[] | null;
  /** 巨物天降接下來的落點（skyRadarDrops）；只畫雷達範圍內的 */
  skyDrops?: readonly SkyRadarDrop[] | null;
}): RadarMark[] {
  const range = o.range ?? RACK_RADAR.range, clampR = o.clampR ?? RACK_RADAR.clampR;
  const { boat } = o;
  const marks: RadarMark[] = [];
  const pierLoc = rackWorldToRadar(o.pier.x - boat.x, o.pier.z - boat.z, boat.h);
  const pier = radarClamp(pierLoc.x, pierLoc.y, clampR);
  const axis = rackWorldToRadar(1, 0, boat.h);
  marks.push({ kind: 'pier', ...pier, rot: Math.atan2(axis.y, axis.x) });
  for (const r of o.racks) {
    const loc = rackWorldToRadar(r.x - boat.x, r.z - boat.z, boat.h);
    const st = rackBeaconState(r, o.me, o.now);
    if (st !== 'none') {
      marks.push({ kind: st === 'ripe' ? 'mineRipe' : 'mineGrow', ...radarClamp(loc.x, loc.y, clampR) });
    } else if (Math.hypot(loc.x, loc.y) <= range) {
      marks.push({ kind: isPrivate(r) ? 'other' : 'public', x: loc.x, y: loc.y, dist: Math.hypot(loc.x, loc.y), clamped: false });
    }
  }
  const surgeList = o.surges?.length ? o.surges : o.surge ? [o.surge] : [];
  for (const sg of surgeList) {
    const loc = rackWorldToRadar(sg.x - boat.x, sg.z - boat.z, boat.h);
    marks.push({ kind: 'surge', ...radarClamp(loc.x, loc.y, clampR), r: sg.r, warn: sg.warn });
  }
  for (const d of o.skyDrops ?? []) {
    const loc = rackWorldToRadar(d.x - boat.x, d.z - boat.z, boat.h);
    // 搶巨物：不受雷達範圍限制，超出範圍貼在雷達邊緣指方向
    marks.push({ kind: 'skyDrop', ...radarClamp(loc.x, loc.y, clampR), secs: d.secs, sub: d.kind });
  }
  if (o.players) {
    for (const p of o.players) {
      if (p.isNpc) continue;
      const loc = rackWorldToRadar(p.x - boat.x, p.z - boat.z, boat.h);
      const dist = Math.hypot(loc.x, loc.y);
      // 超出顯示半徑就不畫，不貼邊（跟別人的蚵棚一樣）
      if (dist > range) continue;
      marks.push({ kind: 'player', x: loc.x, y: loc.y, dist, clamped: false });
    }
  }
  return marks;
}

/** 世界航跡 → 船頭朝上雷達座標（公尺）；超出 range 的後段裁掉 */
export function worldPathToRadar(
  boat: { x: number; z: number; h: number },
  path: readonly { x: number; z: number }[],
  range = RACK_RADAR.range,
): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const p of path) {
    const loc = rackWorldToRadar(p.x - boat.x, p.z - boat.z, boat.h);
    if (Math.hypot(loc.x, loc.y) > range && out.length > 0) break;
    out.push(loc);
  }
  return out;
}

/** 把標記畫到正方形 canvas（呼叫端已依 DPR 設好寬高）；path＝自勘預計航跡（雷達座標） */
export function paintRackRadar(
  ctx: CanvasRenderingContext2D,
  size: number,
  marks: readonly RadarMark[],
  range = RACK_RADAR.range,
  path?: readonly { x: number; y: number }[],
) {
  ctx.clearRect(0, 0, size, size);
  const cx = size / 2, cy = size / 2;
  const pad = Math.max(6, size * 0.07);
  const sc = (cx - pad) / Math.max(1, range);
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, cx - 0.5, 0, Math.PI * 2); ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = Math.max(1, size * 0.01);
  for (const r of RACK_RADAR.rings) {
    ctx.beginPath(); ctx.arc(cx, cy, r * sc, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath(); ctx.moveTo(cx, pad); ctx.lineTo(cx, size - pad); ctx.moveTo(pad, cy); ctx.lineTo(size - pad, cy); ctx.stroke();

  const px = (m: { x: number; y: number }) => cx + m.x * sc;
  const py = (m: { x: number; y: number }) => cy + m.y * sc;

  // 自勘預計航跡：淡青虛線，越遠越淡；畫在標記下面、船箭頭上面
  if (path && path.length >= 2) {
    ctx.beginPath();
    ctx.moveTo(px(path[0]), py(path[0]));
    for (let i = 1; i < path.length; i++) ctx.lineTo(px(path[i]), py(path[i]));
    ctx.strokeStyle = 'rgba(120, 210, 255, 0.55)';
    ctx.lineWidth = Math.max(1.4, size * 0.018);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([Math.max(3, size * 0.04), Math.max(2.5, size * 0.032)]);
    ctx.stroke();
    ctx.setLineDash([]);
    // 末端小點＝約 horizon 秒後位置
    const tip = path[path.length - 1];
    const tr = Math.max(1.8, size * 0.022);
    ctx.beginPath(); ctx.arc(px(tip), py(tip), tr, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(150, 230, 255, 0.85)';
    ctx.fill();
  }

  for (const m of marks) {
    if (m.kind !== 'public' && m.kind !== 'other') continue;
    const x = px(m), y = py(m), r = Math.max(1.6, size * 0.018);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = m.kind === 'public' ? 'rgba(230,236,242,0.55)' : 'rgba(196,150,120,0.55)';
    ctx.fill();
  }

  const pier = marks.find(m => m.kind === 'pier');
  if (pier) {
    const x = px(pier), y = py(pier);
    const w = Math.max(9, size * 0.1), h = Math.max(4, size * 0.042);
    ctx.save();
    ctx.translate(x, y); ctx.rotate(pier.rot ?? 0);
    ctx.fillStyle = '#d4b896';
    ctx.strokeStyle = 'rgba(40,28,16,0.7)';
    ctx.lineWidth = Math.max(1, size * 0.012);
    rounded(ctx, -w / 2, -h / 2, w, h, 1.5); ctx.fill(); ctx.stroke();
    ctx.restore();
    if (pier.clamped) {
      ctx.font = `800 ${Math.max(8, Math.round(size * 0.09))}px system-ui,sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(2, size * 0.03);
      ctx.strokeStyle = 'rgba(12,22,36,0.85)'; ctx.fillStyle = '#f3e6d0';
      const ox = Math.hypot(pier.x, pier.y) > 1e-6 ? (-pier.x / Math.hypot(pier.x, pier.y)) * (h + size * 0.07) : 0;
      const oy = Math.hypot(pier.x, pier.y) > 1e-6 ? (-pier.y / Math.hypot(pier.x, pier.y)) * (h + size * 0.07) : -h - size * 0.07;
      ctx.strokeText('碼', x + ox, y + oy); ctx.fillText('碼', x + ox, y + oy);
    }
  }

  // 魚群湧現：範圍內＝淡青色圓（預告中是虛線）；太遠＝貼在邊上的小菱形指方向。不閃爍
  for (const m of marks) {
    if (m.kind !== 'surge') continue;
    const x = px(m), y = py(m);
    ctx.lineWidth = Math.max(1.4, size * 0.016);
    ctx.strokeStyle = 'rgba(150, 240, 230, 0.95)';
    if (!m.clamped) {
      ctx.beginPath(); ctx.arc(x, y, Math.max(4, (m.r ?? 12) * sc), 0, Math.PI * 2);
      ctx.fillStyle = m.warn ? 'rgba(150, 240, 230, 0.08)' : 'rgba(150, 240, 230, 0.22)';
      ctx.fill();
      if (m.warn) ctx.setLineDash([Math.max(3, size * 0.035), Math.max(2.5, size * 0.03)]);
      ctx.stroke(); ctx.setLineDash([]);
    } else {
      const d = Math.max(4, size * 0.05);
      ctx.beginPath(); ctx.moveTo(x, y - d); ctx.lineTo(x + d, y); ctx.lineTo(x, y + d); ctx.lineTo(x - d, y); ctx.closePath();
      ctx.fillStyle = m.warn ? 'rgba(20, 60, 70, 0.9)' : 'rgba(150, 240, 230, 0.95)';
      ctx.fill(); ctx.stroke();
    }
  }

  // 巨物天降落點：橘色實心點，越接近落地越大、越不透明（只隨剩餘整數秒變，不閃爍）；下一條加白框。後落地的先畫，下一條在最上面
  const sky = marks.filter(m => m.kind === 'skyDrop').sort((a, b) => (b.secs ?? 0) - (a.secs ?? 0));
  for (const m of sky) {
    const st = skyRadarStyle(m.secs ?? 0);
    const x = px(m), y = py(m), r = Math.max(2.4, size * st.size);
    // 搶巨物：交貨點＝橘黃色小旗（桿子＋三角旗），不畫橘色點，才不會被當成浮著的魚
    if (m.sub === 'goal') {
      const f = Math.max(4, size * 0.06);
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1.4, size * 0.016);
      ctx.strokeStyle = 'rgba(12,22,36,0.9)';
      ctx.fillStyle = '#ffa21a';
      ctx.beginPath(); ctx.moveTo(x - f * 0.45, y + f); ctx.lineTo(x - f * 0.45, y - f); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - f * 0.45, y - f);
      ctx.lineTo(x + f * 0.95, y - f * 0.5);
      ctx.lineTo(x - f * 0.45, y);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      continue;
    }
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 140, 50, ' + st.alpha + ')';
    ctx.fill();
    ctx.lineWidth = Math.max(1, size * 0.012);
    ctx.strokeStyle = m.next ? 'rgba(255,255,255,0.95)' : 'rgba(12,22,36,0.8)';
    ctx.stroke();
    // 搶巨物：載魚船＝紅色方框、浮著的魚＝橘色點加白框
    if (m.sub === 'carrier') {
      const q = Math.max(3.5, size * 0.045);
      ctx.lineWidth = Math.max(1.5, size * 0.018); ctx.strokeStyle = 'rgba(255, 70, 70, 0.98)';
      ctx.strokeRect(x - q, y - q, q * 2, q * 2);
    } else if (m.sub === 'fish') {
      ctx.lineWidth = Math.max(1.2, size * 0.014); ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath(); ctx.arc(x, y, r + 1.5, 0, Math.PI * 2); ctx.stroke();
    }
  }

  for (const m of marks) {
    if (m.kind !== 'mineGrow' && m.kind !== 'mineRipe') continue;
    const x = px(m), y = py(m), r = Math.max(3.6, size * 0.042);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = m.kind === 'mineRipe' ? '#fbbf24' : '#38bdf8';
    ctx.fill();
    ctx.lineWidth = Math.max(1.4, size * 0.016);
    ctx.strokeStyle = '#0c1624'; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1, size * 0.01);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.stroke();
  }

  // 其他玩家：小紅點，畫在自己箭頭下面；不閃爍
  for (const m of marks) {
    if (m.kind !== 'player') continue;
    const x = px(m), y = py(m), r = Math.max(1.6, size * RACK_RADAR.playerR);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#e11d2e';
    ctx.fill();
    ctx.lineWidth = Math.max(0.8, size * 0.008);
    ctx.strokeStyle = 'rgba(12,22,36,0.9)';
    ctx.stroke();
  }

  // 船頭永遠朝上：中心小箭頭（自己／本船的標記，不加紅點以免疊在一起）
  const ah = Math.max(6, size * 0.07), aw = Math.max(4, size * 0.038);
  ctx.beginPath();
  ctx.moveTo(cx, cy - ah); ctx.lineTo(cx + aw, cy + ah * 0.55); ctx.lineTo(cx, cy + ah * 0.18); ctx.lineTo(cx - aw, cy + ah * 0.55);
  ctx.closePath();
  ctx.fillStyle = '#e8f2ff';
  ctx.strokeStyle = 'rgba(12,22,36,0.9)';
  ctx.lineWidth = Math.max(1.2, size * 0.014);
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
