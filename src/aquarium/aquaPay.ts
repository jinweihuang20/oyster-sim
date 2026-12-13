/**
 * 水族館售魚款：伺服器先記著，客戶端入帳後再確認。
 * 同一筆只入帳一次；確認失敗時下次再領，本機已入過的不會重加。
 */
import { aquaPayoutAck, aquaPayouts } from './aquaNet';

const LS = 'oysterAquaPay1';

function seen(): Set<number> {
  const out = new Set<number>();
  try {
    const raw = JSON.parse(localStorage.getItem(LS) || '[]') as unknown;
    if (Array.isArray(raw)) for (const v of raw) { const n = Number(v); if (Number.isInteger(n) && n > 0) out.add(n); }
  } catch { /* 壞掉就當還沒領過 */ }
  return out;
}
function save(ids: Set<number>) {
  try { localStorage.setItem(LS, JSON.stringify([...ids].slice(-400))); } catch { /* 滿了就算了 */ }
}

/** 領取售魚款。grant 只在這筆還沒入過帳時呼叫。回傳這次新入帳的金額。 */
export async function claimAquaPayouts(pid: string, grant: (pay: number) => void): Promise<number> {
  if (!pid) return 0;
  const r = await aquaPayouts(pid);
  if (!r.ok || !r.payouts.length) return 0;
  const got = seen();
  let sum = 0;
  const ids: number[] = [];
  for (const p of r.payouts) {
    ids.push(p.id);
    if (got.has(p.id)) continue;
    got.add(p.id);
    sum += p.pay;
  }
  if (sum > 0) {
    save(got);
    grant(sum);
  }
  await aquaPayoutAck(pid, ids);
  return sum;
}
