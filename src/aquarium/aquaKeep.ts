/**
 * 釣獲提示：「留下來養（放棄約 $X）」／「放進魚獲」。
 * 魚已經在魚獲裡（伺服器 FishLand 放的）；選「留下來養」才從魚獲移到魚缸。
 * 沒選：10 秒（金色／傳說／巨物 16 秒）後自動放進魚獲＝什麼都不用做，提示收掉。
 * 不能養（滿缸／沒連線／舊伺服器）：只有「放進魚獲」＋一句原因。
 */
import { keepBtnText, keepWaitS, type KeepGate } from './aquaLogic';

let el: HTMLDivElement | null = null;
let tick = 0, left = 0, busy = false;

export function hideKeepPrompt() {
  if (tick) { clearInterval(tick); tick = 0; }
  el?.remove(); el = null; busy = false;
}
export const keepPromptOn = () => !!el;

export function showKeepPrompt(f: { name: string; tier: number; gold: boolean; val: number }, gate: KeepGate, onKeep: () => Promise<boolean>) {
  hideKeepPrompt();
  left = keepWaitS(f);
  el = document.createElement('div');
  el.id = 'aquaKeep';
  el.setAttribute('role', 'group'); el.setAttribute('aria-label', '這尾要怎麼處理');
  el.innerHTML = `<p class="akT">${f.gold ? '金色 ' : ''}${esc(f.name)}</p>`
    + (gate.ok ? `<button type="button" class="akKeep">${esc(keepBtnText(f.val))}</button>` : `<p class="akWhy">${esc(gate.why)}</p>`)
    + `<button type="button" class="akHold">放進魚獲<small class="akLeft"></small></button>`;
  document.body.appendChild(el);
  const leftEl = el.querySelector<HTMLElement>('.akLeft')!;
  const upd = () => { leftEl.textContent = `（${left} 秒）`; };
  upd();
  tick = window.setInterval(() => { if (busy) return; left--; if (left <= 0) hideKeepPrompt(); else upd(); }, 1000);
  el.querySelector<HTMLButtonElement>('.akHold')!.onclick = () => hideKeepPrompt();
  const kb = el.querySelector<HTMLButtonElement>('.akKeep');
  if (kb) kb.onclick = async () => {
    if (busy) return;
    busy = true; kb.disabled = true; kb.textContent = '放進魚缸…';
    const ok = await onKeep().catch(() => false);
    busy = false;
    if (ok) hideKeepPrompt(); else if (el && kb.isConnected) { kb.remove(); }
  };
}
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
