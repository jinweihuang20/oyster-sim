/**
 * 水族箱連線：看缸／餵食／放生／擴充走 HTTP（工寮、主畫面也能用）；留下來養走廣場 hub（plazaFish 呼叫）。
 * 舊伺服器沒有 /s/aqua（404）：回 { ok:false, err:'old_server' }，畫面說明伺服器還沒開放，不會壞。
 */
import { normAqua, type Aqua } from './aquaLogic';

export const aquaApi = () => (import.meta.env?.DEV ? 'http://127.0.0.1:8787/s' : 'https://game-status.gwtech.org/s');
export type AquaRes = { ok: boolean; err?: string; aqua: Aqua | null; cost?: number; lv?: number; wait?: number };

async function parse(r: Response): Promise<AquaRes> {
  if (r.status === 404) return { ok: false, err: 'old_server', aqua: null };
  if (!r.ok) return { ok: false, err: 'fail', aqua: null };
  const j = await r.json().catch(() => null);
  if (!j || typeof j !== 'object') return { ok: false, err: 'fail', aqua: null };
  const wait = Number.isFinite(Number(j.wait)) ? Math.max(0, Math.floor(Number(j.wait))) : undefined;
  return { ok: j.ok === true, err: j.err ? String(j.err) : undefined, aqua: normAqua(j.aqua), cost: Number.isFinite(Number(j.cost)) ? Number(j.cost) : undefined, lv: Number.isFinite(Number(j.lv)) ? Number(j.lv) : undefined, wait };

}

export async function aquaGet(id: string, f: typeof fetch = fetch, base = aquaApi()): Promise<AquaRes> {
  try { return await parse(await f(`${base}/aqua?id=${encodeURIComponent(id)}`, { mode: 'cors', cache: 'no-store' })); }
  catch { return { ok: false, err: 'offline', aqua: null }; }
}
async function post(act: 'feed' | 'release' | 'expand', body: object, f: typeof fetch, base: string): Promise<AquaRes> {
  try { return await parse(await f(`${base}/aqua/${act}`, { method: 'POST', mode: 'cors', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) })); }
  catch { return { ok: false, err: 'offline', aqua: null }; }
}
export const aquaFeed = (id: string, item: 'oyster' | 'shrimp', f: typeof fetch = fetch, base = aquaApi()) => post('feed', { id, item }, f, base);
export const aquaRelease = (id: string, fish: number, f: typeof fetch = fetch, base = aquaApi()) => post('release', { id, fish }, f, base);
export const aquaExpand = (id: string, lv: number, f: typeof fetch = fetch, base = aquaApi()) => post('expand', { id, lv }, f, base);
