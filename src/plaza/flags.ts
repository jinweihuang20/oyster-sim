/** 廣場旗幟：價格、文案檢查、伺服器通訊（所有權在本機，旗的位置／字／升級在伺服器） */

export type FlagTrack = 'color' | 'size' | 'fx';

export type PlazaFlagState = {
  k: string;
  nick: string;
  tag: string;
  x: number;
  z: number;
  yaw: number;
  text: string;
  color: number;
  size: number;
  fx: number;
  colorSel: number;
  sizeSel: number;
  fxSel: number;
  planted: boolean;
};

export type FlagColorSpec = {
  lv: number;
  n: string;
  price: number;
  cloth: number;
  text: number;
  style: 'flat' | 'foil' | 'gradient';
};

export type FlagSizeSpec = { lv: number; n: string; price: number; scale: number; radius: number };
export type FlagFxSpec = { lv: number; n: string; price: number };

/** 顏色：0 附贈，之後分開買；含旗面色與字色 */
export const FLAG_COLORS: FlagColorSpec[] = [
  { lv: 0, n: '赤紅白字', price: 0, cloth: 0x8a1820, text: 0xf4f0e8, style: 'flat' },
  { lv: 1, n: '藏青白字', price: 40000, cloth: 0x1e3a5f, text: 0xf4f0e8, style: 'flat' },
  { lv: 2, n: '牙白墨字', price: 55000, cloth: 0xf2efe4, text: 0x1f2a35, style: 'flat' },
  { lv: 3, n: '金箔墨字', price: 150000, cloth: 0xd4af37, text: 0x1f2a35, style: 'foil' },
  { lv: 4, n: '金紅漸層', price: 220000, cloth: 0xc9a227, text: 0xffe9a0, style: 'gradient' },
];

/** 尺寸三級；scale 是 3D 大小。和其他旗的間距只看旗桿占地，不再依 radius／旗面尺寸 */
export const FLAG_SIZES: FlagSizeSpec[] = [
  { lv: 0, n: '小旗', price: 0, scale: 1, radius: 0.8 },
  { lv: 1, n: '中旗', price: 80000, scale: 1.35, radius: 1.05 },
  { lv: 2, n: '大旗', price: 180000, scale: 1.75, radius: 1.35 },
];

/** 插旗位置：從玩家目前座標沿面向水平前移的距離（公尺） */
export const FLAG_PLANT_FORWARD = 0.6;
/** 旗桿占地半徑（與旗面大小無關） */
export const FLAG_POLE_RADIUS = 0.11;
/** 兩支旗桿半徑相加後再加一點點，重疊才算太近 */
export const FLAG_POLE_OVERLAP_EPS = 0.02;

/** 玩家所在位置 + 面向水平前 0.6 公尺（與伺服器 PlazaFlags.PlantPosFrom 相同） */
export function flagPlantPos(x: number, z: number, yaw: number) {
  return {
    x: x - Math.sin(yaw) * FLAG_PLANT_FORWARD,
    z: z - Math.cos(yaw) * FLAG_PLANT_FORWARD,
  };
}

export const FLAG_FX: FlagFxSpec[] = [
  { lv: 0, n: '無特效', price: 0 },
  { lv: 1, n: '隨風擺動', price: 50000 },
  { lv: 2, n: '金光微閃', price: 90000 },
  { lv: 3, n: '光柱煙火', price: 200000 },
];

/** 雜貨店本體＋各升級檔（catalog / 後台改價都看這張表） */
export const FLAG_PRICE_ITEMS = [
  { id: 'plazaFlag', n: '廣場旗幟', price: 500000 },
  { id: 'flagColor1', n: '旗幟顏色：藏青白字', price: 40000 },
  { id: 'flagColor2', n: '旗幟顏色：牙白墨字', price: 55000 },
  { id: 'flagColor3', n: '旗幟顏色：金箔墨字', price: 150000 },
  { id: 'flagColor4', n: '旗幟顏色：金紅漸層', price: 220000 },
  { id: 'flagSize1', n: '旗幟尺寸：中旗', price: 80000 },
  { id: 'flagSize2', n: '旗幟尺寸：大旗', price: 180000 },
  { id: 'flagFx1', n: '旗幟特效：隨風擺動', price: 50000 },
  { id: 'flagFx2', n: '旗幟特效：金光微閃', price: 90000 },
  { id: 'flagFx3', n: '旗幟特效：光柱煙火', price: 200000 },
];

export const FLAG_ITEM = FLAG_PRICE_ITEMS[0];
export const FLAG_TEXT_MAX = 12;
export const FLAG_RENDER_CAP = 48;

export const FLAG_ERR_ZH: Record<string, string> = {
  bounds: '這裡超出廣場範圍',
  pile: '蚵堆旁邊不能插旗，換個地方吧',
  seat: '不能插在座位上',
  stall: '不能插在攤位上',
  walkway: '不能插在主要走道上',
  no_flag_zone: '店家前這一帶不能插旗，換個地方吧',
  too_close: '離別人的旗太近了',
  stale: '等級剛更新過，這次沒有扣錢，請看清楚再買',
  blocked: '這裡太擠，換個地方插',
  far: '走到要插的地方再按',
  seated: '站著才能插旗',
  bad_text: '這句話不能寫在旗上',
  url: '旗上不能寫網址',
  control: '旗上不能有奇怪的符號',
  too_long: '旗上最多寫 12 個字',
  slow: '慢一點再試',
  not_joined: '要先進入廣場',
  nosup: '這台伺服器還沒開放插旗',
  max: '這一項已經升到頂了',
  grow: '旗變大後會跟隔壁的旗太近，先換個地方再升級',
  locked: '這個選項還沒解鎖',
  cafe_door: '咖啡店門口不能插旗',
  seafood_door: '樸子腳門口不能插旗',
  no_flag: '還沒有自己的旗幟',
  offline: '現在連不上伺服器，請稍後再試',
  no_conn: '還沒連上廣場',
  no_pid: '找不到你的存檔編號',
};

export function flagErrText(err?: string) {
  if (!err) return '沒成功';
  return FLAG_ERR_ZH[err] || err;
}

/** 伺服器回 slow 且帶 waitMs 時，顯示還要等幾秒（無條件進位）；沒帶就用原本的「慢一點再試」。 */
export function flagSlowText(err?: string, waitMs?: number, kind: 'plant' | 'remove' | 'edit' = 'plant') {
  if (err !== 'slow') return flagErrText(err);
  const ms = Number(waitMs);
  if (!Number.isFinite(ms) || ms <= 0) return flagErrText('slow');
  const n = Math.max(1, Math.ceil(ms / 1000));
  if (kind === 'remove') return `收太快了，${n} 秒後再試`;
  if (kind === 'plant') return `插太快了，${n} 秒後再試`;
  return `太快了，${n} 秒後再試`;
}

function flagWaitMs(n: unknown) {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? v : undefined;
}

/** 儲存旗上文字時的說明（和插旗的 nosup 用詞不同） */
export function flagTextErr(err?: string, waitMs?: number) {
  if (err === 'slow') return flagSlowText(err, waitMs, 'edit');
  const extra: Record<string, string> = {
    too_long: '旗上最多寫 12 個字',
    url: '旗上不能寫網址',
    bad_text: '這句話有不適當的字，換一句吧',
    control: '旗上不能有奇怪的符號',
    no_flag: '還沒有自己的旗幟',
    nosup: '這台伺服器還沒更新，暫時不能改旗上的字',
    offline: '現在連不上伺服器，請稍後再試',
    no_conn: '現在連不上伺服器，請稍後再試',
    not_joined: '要先進入廣場',
    slow: '慢一點再試',
    no_pid: '找不到你的存檔編號',
  };
  if (err && extra[err]) return extra[err];
  return flagErrText(err);
}

/** 伺服器有修剪或截斷時，回給玩家看的補充說明 */
export function flagTextSaveNote(sent: string, got: string) {
  if (sent === got) return '';
  const trimmed = (sent ?? '').trim();
  if (trimmed === got && sent !== trimmed) return '已幫你去掉頭尾空白';
  if (trimmed.length > got.length) return '已幫你縮成 12 個字';
  if (sent !== got) return '已幫你調整內容';
  return '';
}

export function flagColorOf(lv: number) {
  return FLAG_COLORS[Math.max(0, Math.min(FLAG_COLORS.length - 1, lv | 0))] ?? FLAG_COLORS[0];
}
export function flagSizeOf(lv: number) {
  return FLAG_SIZES[Math.max(0, Math.min(FLAG_SIZES.length - 1, lv | 0))] ?? FLAG_SIZES[0];
}
export function flagFxOf(lv: number) {
  return FLAG_FX[Math.max(0, Math.min(FLAG_FX.length - 1, lv | 0))] ?? FLAG_FX[0];
}

export function nextFlagItem(track: FlagTrack, lv: number) {
  const id = track === 'color' ? `flagColor${lv + 1}` : track === 'size' ? `flagSize${lv + 1}` : `flagFx${lv + 1}`;
  return FLAG_PRICE_ITEMS.find(x => x.id === id) ?? null;
}

export function clipFlagText(raw: string) {
  return Array.from((raw ?? '').trim()).slice(0, FLAG_TEXT_MAX).join('');
}

function fin(n: unknown, fallback = 0) {
  const v = Number(n);
  return Number.isFinite(v) ? v : fallback;
}

export function normFlagDto(e: any): PlazaFlagState {
  const color = Math.max(0, fin(e?.color ?? e?.Color, 0) | 0);
  const size = Math.max(0, fin(e?.size ?? e?.Size, 0) | 0);
  const fx = Math.max(0, fin(e?.fx ?? e?.Fx, 0) | 0);
  const colorSelRaw = e?.colorSel ?? e?.ColorSel;
  const sizeSelRaw = e?.sizeSel ?? e?.SizeSel;
  const fxSelRaw = e?.fxSel ?? e?.FxSel;
  const colorSel = colorSelRaw == null ? color : Math.min(color, Math.max(0, fin(colorSelRaw, color) | 0));
  const sizeSel = sizeSelRaw == null ? size : Math.min(size, Math.max(0, fin(sizeSelRaw, size) | 0));
  const fxSel = fxSelRaw == null ? fx : Math.min(fx, Math.max(0, fin(fxSelRaw, fx) | 0));
  return {
    k: String(e?.k ?? e?.K ?? ''),
    nick: String(e?.nick ?? e?.Nick ?? ''),
    tag: String(e?.tag ?? e?.Tag ?? ''),
    x: fin(e?.x ?? e?.X),
    z: fin(e?.z ?? e?.Z),
    yaw: fin(e?.yaw ?? e?.Yaw),
    text: String(e?.text ?? e?.Text ?? ''),
    color, size, fx, colorSel, sizeSel, fxSel,
    planted: !!(e?.planted ?? e?.Planted),
  };
}

function flagApiBase() {
  try {
    const u = new URLSearchParams(location.search).get('plazaHub');
    if (u && u.includes('/hubs/plaza')) return u.replace(/\/hubs\/plaza.*$/, '/s');
  } catch { /* ignore */ }
  if (import.meta.env.DEV) return 'http://127.0.0.1:8787/s';
  return 'https://game-status.gwtech.org/s';
}

export async function fetchFlagSnapshot(pid: string, ms = 2500): Promise<{ flags: PlazaFlagState[]; mine: PlazaFlagState | null; ok: boolean }> {
  const empty = { flags: [] as PlazaFlagState[], mine: null as PlazaFlagState | null, ok: false };
  if (!pid) return empty;
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(`${flagApiBase()}/plaza/flags?me=${encodeURIComponent(pid)}`, { mode: 'cors', cache: 'no-store', signal: c.signal });
    if (r.status === 404) return empty;
    if (!r.ok) return empty;
    const j = await r.json();
    const flags = Array.isArray(j?.flags) ? j.flags.map(normFlagDto) : [];
    const mine = j?.mine ? normFlagDto(j.mine) : null;
    return { flags, mine, ok: true };
  } catch {
    return empty;
  } finally {
    clearTimeout(t);
  }
}

export async function postFlagText(pid: string, text: string): Promise<{ ok: boolean; err?: string; mine?: PlazaFlagState | null; waitMs?: number }> {
  if (!pid) return { ok: false, err: 'no_pid' };
  try {
    const r = await fetch(`${flagApiBase()}/plaza/flag/text`, {
      method: 'POST', mode: 'cors', cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pid, text }),
    });
    if (r.status === 404) return { ok: false, err: 'nosup' };
    const j = await r.json().catch(() => null);
    if (!j) return { ok: false, err: r.status >= 500 ? 'offline' : 'nosup' };
    return { ok: !!j.ok, err: j.err, mine: j.mine ? normFlagDto(j.mine) : null, waitMs: flagWaitMs(j.waitMs) };
  } catch {
    return { ok: false, err: 'offline' };
  }
}

export async function postFlagUpgrade(pid: string, track: FlagTrack, from?: number): Promise<{ ok: boolean; err?: string; mine?: PlazaFlagState | null; waitMs?: number }> {
  if (!pid) return { ok: false, err: 'no_pid' };
  try {
    const r = await fetch(`${flagApiBase()}/plaza/flag/upgrade`, {
      method: 'POST', mode: 'cors', cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(from == null ? { pid, track } : { pid, track, from }),
    });
    if (r.status === 404) return { ok: false, err: 'nosup' };
    const j = await r.json().catch(() => null);
    if (!j) return { ok: false, err: 'nosup' };
    return { ok: !!j.ok, err: j.err, mine: j.mine ? normFlagDto(j.mine) : null, waitMs: flagWaitMs(j.waitMs) };
  } catch {
    return { ok: false, err: 'offline' };
  }
}

export async function postFlagSelect(pid: string, track: FlagTrack, level: number): Promise<{ ok: boolean; err?: string; mine?: PlazaFlagState | null; waitMs?: number }> {
  if (!pid) return { ok: false, err: 'no_pid' };
  try {
    const r = await fetch(`${flagApiBase()}/plaza/flag/select`, {
      method: 'POST', mode: 'cors', cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pid, track, level }),
    });
    if (r.status === 404) return { ok: false, err: 'nosup' };
    const j = await r.json().catch(() => null);
    if (!j) return { ok: false, err: r.status >= 500 ? 'offline' : 'nosup' };
    return { ok: !!j.ok, err: j.err, mine: j.mine ? normFlagDto(j.mine) : null, waitMs: flagWaitMs(j.waitMs) };
  } catch {
    return { ok: false, err: 'offline' };
  }
}
