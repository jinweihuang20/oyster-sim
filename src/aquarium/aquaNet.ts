/**
 * 水族箱連線：看缸／餵食／放生／擴充走 HTTP（工寮、主畫面也能用）；留下來養走廣場 hub（plazaFish 呼叫）。
 * 舊伺服器沒有 /s/aqua（404）：回 { ok:false, err:'old_server' }，畫面說明伺服器還沒開放，不會壞。
 */
import { normAqua, normDeal, normPayout, type Aqua, type AquaDeal, type AquaPayout } from './aquaLogic';

export const aquaApi = () => (import.meta.env?.DEV ? 'http://127.0.0.1:8787/s' : 'https://game-status.gwtech.org/s');
export type AquaRes = { ok: boolean; err?: string; aqua: Aqua | null; cost?: number; lv?: number; wait?: number };
export type AquaDealRes = { ok: boolean; err?: string; deals: AquaDeal[] };
export type AquaPayoutRes = { ok: boolean; err?: string; payouts: AquaPayout[] };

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
async function post(act: 'feed' | 'release' | 'expand' | 'list' | 'unlist', body: object, f: typeof fetch, base: string): Promise<AquaRes> {
  try { return await parse(await f(`${base}/aqua/${act}`, { method: 'POST', mode: 'cors', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) })); }
  catch { return { ok: false, err: 'offline', aqua: null }; }
}
export const aquaFeed = (id: string, item: 'oyster' | 'shrimp', f: typeof fetch = fetch, base = aquaApi()) => post('feed', { id, item }, f, base);
export const aquaRelease = (id: string, fish: number, f: typeof fetch = fetch, base = aquaApi()) => post('release', { id, fish }, f, base);
export const aquaExpand = (id: string, lv: number, f: typeof fetch = fetch, base = aquaApi()) => post('expand', { id, lv }, f, base);
export const aquaList = (id: string, fish: number, price: number, f: typeof fetch = fetch, base = aquaApi()) => post('list', { id, fish, price }, f, base);
export const aquaUnlist = (id: string, fish: number, f: typeof fetch = fetch, base = aquaApi()) => post('unlist', { id, fish }, f, base);

export async function aquaDeals(sp: string, f: typeof fetch = fetch, base = aquaApi()): Promise<AquaDealRes> {
  try {
    const r = await f(`${base}/aqua/deals?sp=${encodeURIComponent(sp)}`, { mode: 'cors', cache: 'no-store' });
    if (r.status === 404) return { ok: false, err: 'old_server', deals: [] };
    if (!r.ok) return { ok: false, err: 'fail', deals: [] };
    const j = await r.json().catch(() => null);
    const raw = Array.isArray(j?.deals) ? j.deals : Array.isArray(j?.Deals) ? j.Deals : [];
    return { ok: j?.ok === true, err: j?.err ? String(j.err) : undefined, deals: raw.map(normDeal).filter((d: AquaDeal | null): d is AquaDeal => !!d) };
  } catch { return { ok: false, err: 'offline', deals: [] }; }
}

export async function aquaPayouts(id: string, f: typeof fetch = fetch, base = aquaApi()): Promise<AquaPayoutRes> {
  try {
    const r = await f(`${base}/aqua/payout?id=${encodeURIComponent(id)}`, { mode: 'cors', cache: 'no-store' });
    if (r.status === 404) return { ok: false, err: 'old_server', payouts: [] };
    if (!r.ok) return { ok: false, err: 'fail', payouts: [] };
    const j = await r.json().catch(() => null);
    const raw = Array.isArray(j?.payouts) ? j.payouts : Array.isArray(j?.Payouts) ? j.Payouts : [];
    return { ok: j?.ok === true, err: j?.err ? String(j.err) : undefined, payouts: raw.map(normPayout).filter((p: AquaPayout | null): p is AquaPayout => !!p) };
  } catch { return { ok: false, err: 'offline', payouts: [] }; }
}

export async function aquaPayoutAck(id: string, ids: number[], f: typeof fetch = fetch, base = aquaApi()): Promise<boolean> {
  try {
    const r = await f(`${base}/aqua/payoutack`, { method: 'POST', mode: 'cors', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ id, ids }) });
    if (!r.ok) return false;
    const j = await r.json().catch(() => null);
    return j?.ok === true;
  } catch { return false; }
}
