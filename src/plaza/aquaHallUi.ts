/**
 * 水族館展示缸：只看，不能餵、不能放生。
 */
import { fmtKg, normAqua, type Aqua } from '../aquarium/aquaLogic';
import { mountAqua3d, type AquaView } from '../aquarium/aqua3d';

let box: HTMLDivElement | null = null;
let view: AquaView | null = null;

export function hallSeeOpen() { return !!box; }

export function closeHallSee() {
  view?.stop();
  view = null;
  box?.remove();
  box = null;
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
}

export function openHallSee(nick: string, aqua: Aqua | null, why = '') {
  closeHallSee();
  if (document.pointerLockElement) document.exitPointerLock();
  box = document.createElement('div');
  box.id = 'hallSee';
  box.className = 'panel sheet show';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', `${nick}的水族`);
  const fish = aqua?.fish ?? [];
  const rows = fish.length
    ? fish.map(f => `<li class="hsRow"><span>${f.gold ? '金色 ' : ''}${esc(f.name)}</span><b>${fmtKg(f.kg)} kg</b></li>`).join('')
    : `<li class="hsEmpty">${esc(why || '這座缸裡還沒有魚')}</li>`;
  box.innerHTML = `<div class="ph"><h2>${esc(nick)}的水族</h2><button type="button" class="px hsClose" aria-label="關閉">✕</button></div>
    <div class="pb hsBody">
      <div class="hsStage"><canvas class="hsCv" aria-label="展示缸，拖曳旋轉、縮放"></canvas><div class="hsPlates"></div>
        <p class="hsNo3d" hidden>這台裝置看不到 3D，名單照常可以看</p></div>
      <div class="hsSide">
        <p class="hsNote">只能看，不能餵、也不能把魚拿走。</p>
        <ul class="hsList">${rows}</ul>
      </div>
    </div>`;
  document.body.appendChild(box);
  box.querySelector('.hsClose')?.addEventListener('click', closeHallSee);
  const canvas = box.querySelector('.hsCv') as HTMLCanvasElement | null;
  const plates = box.querySelector('.hsPlates') as HTMLElement | null;
  if (canvas && plates && aqua) {
    view = mountAqua3d(canvas, plates, { lo: matchMedia('(pointer: coarse)').matches, onPick: () => { /* 只看 */ } });
    if (view) view.setFish(aqua.fish, aqua.hungry);
    else box.querySelector('.hsNo3d')?.removeAttribute('hidden');
  } else {
    box.querySelector('.hsNo3d')?.removeAttribute('hidden');
  }
}

export function hallAquaFrom(raw: unknown): Aqua | null {
  return normAqua(raw);
}
