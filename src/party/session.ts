import { loadFriends, type FriendRow } from '../meta/friends';
import {
  partyAcceptInvite, partyDeclineInvite, partyInviteFriend, partyListInvites,
} from './hubClient';
import {
  PARTY_CAPACITY, PARTY_MAX_NPCS, partyInviteUrl, partyZhErr, normPartySnap,
  type PartyInvite, type PartySnap,
} from './types';
import { inviteShowPlan, PLAZA_INVITE_AUTO_HIDE_MS, type InviteGate } from './inviteGate';

export type PartyHooks = {
  id: string;
  nick: () => string;
  toast: (t: string, c?: string, sec?: number, place?: 'mid' | 'top') => void;
  audio: () => void;
  canEnter: () => boolean;
  /** 已在廣場／對局中時 deep link 提示 */
  busyToast?: () => void;
  /** 廣場／選單都能問邀請；拉扯中會回 showNow:false */
  inviteGate?: () => InviteGate;
  /** 從廣場接受邀請：先離開廣場再進房 */
  leavePlazaThenEnter?: (code: string) => void;
  /** 秀廣場通知時放開滑鼠鎖定，才點得到按鈕 */
  releasePointerLock?: () => void;
  enterParty: (opts: { code?: string; create?: boolean }) => void;
  leaveParty: () => void;
  /** 房主增刪阿婆 0–4 */
  setNpcCount?: (n: number) => Promise<{ ok: boolean; err?: string }>;
};

let hooks: PartyHooks | null = null;
let modal: HTMLElement | null = null;
let hud: HTMLElement | null = null;
let partySnap: PartySnap | null = null;
let invitePollTimer = 0;
let seenInviteIds = new Set<string>();
let plazaSnoozedIds = new Set<string>();
let pendingInvite: PartyInvite | null = null;
let plazaInviteEl: HTMLElement | null = null;
let plazaInviteInv: PartyInvite | null = null;
let plazaInviteTimer = 0;
let plazaInviteKeys = false;
let hudPlaceObs: ResizeObserver | null = null;
let hudPlaceKey = '';
let hudPlaceWinBound = false;
let hudRenderKey = '';

function onPartyHudWin() { placePartyHud(); }

export function bindParty(h: PartyHooks) { hooks = h; }
export function currentPartySnap() { return partySnap; }
export function currentPartyCode() { return partySnap?.code || ''; }

export function openPartyMenu() {
  if (!hooks?.canEnter()) {
    hooks?.toast('現在沒辦法開休閒房', '#ff8a7a', 3, 'top');
    return;
  }
  showMenu();
}

export function setPartySnap(s: PartySnap | null) {
  partySnap = s;
  if (!s) {
    clearPartyHud();
    return;
  }
  // 已離開／清 UI 後忽略晚到的 State，避免 HUD 又被畫回來
  if (!document.body.classList.contains('partyMode')) {
    clearPartyHud();
    return;
  }
  renderPartyHud(s);
}

export function clearPartyUi() {
  partySnap = null;
  clearPartyHud();
  hideModal();
  hidePartyPlazaInvite();
  try { document.body.classList.remove('partyMode'); } catch { /* */ }
}

function ensureModal() {
  if (modal) return modal;
  modal = document.createElement('div');
  modal.id = 'partyModal';
  document.body.appendChild(modal);
  return modal;
}

function hideModal() {
  if (!modal) return;
  modal.classList.remove('show');
  modal.innerHTML = '';
}

function ensureHud() {
  if (hud) return hud;
  hud = document.createElement('div');
  hud.id = 'partyHud';
  document.body.appendChild(hud);
  return hud;
}

function clearPartyHud() {
  stopPartyHudPlace();
  hudRenderKey = '';
  if (hud) { hud.classList.remove('on'); hud.innerHTML = ''; }
  try {
    document.documentElement.style.removeProperty('--party-hud-top');
    document.documentElement.style.removeProperty('--plaza-toast-top');
  } catch { /* */ }
}

/** 休閒房列緊貼狀態選單列（#top）底緣，不再為已隱藏的 #stats 留空 */
function placePartyHud() {
  if (!hud?.classList.contains('on')) return;
  const top = document.getElementById('top');
  const gap = 8;
  let y = Math.round((parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sa-top')) || 0) + 52);
  if (top) {
    const r = top.getBoundingClientRect();
    if (r.height >= 1) y = Math.round(r.bottom + gap);
  }
  const hudH = hud.getBoundingClientRect().height || 36;
  const toastY = Math.round(y + hudH + gap);
  const key = `${y}|${toastY}`;
  if (key === hudPlaceKey) return;
  hudPlaceKey = key;
  const st = document.documentElement.style;
  st.setProperty('--party-hud-top', `${y}px`);
  st.setProperty('--plaza-toast-top', `${toastY}px`);
}

function ensurePartyHudPlace() {
  const top = document.getElementById('top');
  if (!hudPlaceObs) {
    hudPlaceObs = new ResizeObserver(() => placePartyHud());
  }
  if (top) hudPlaceObs.observe(top);
  if (hud) hudPlaceObs.observe(hud);
  if (!hudPlaceWinBound) {
    hudPlaceWinBound = true;
    window.addEventListener('resize', onPartyHudWin);
    window.addEventListener('orientationchange', onPartyHudWin);
    try { window.visualViewport?.addEventListener('resize', onPartyHudWin); } catch { /* */ }
  }
  placePartyHud();
  requestAnimationFrame(() => placePartyHud());
}

function stopPartyHudPlace() {
  hudPlaceObs?.disconnect();
  hudPlaceObs = null;
  hudPlaceKey = '';
  if (hudPlaceWinBound) {
    hudPlaceWinBound = false;
    window.removeEventListener('resize', onPartyHudWin);
    window.removeEventListener('orientationchange', onPartyHudWin);
    try { window.visualViewport?.removeEventListener('resize', onPartyHudWin); } catch { /* */ }
  }
}

function showMenu() {
  const el = ensureModal();
  el.innerHTML = `<div class="ptCard">
    <h3>多人休閒房</h3>
    <p>中央八座・可換位走動，無倒數勝負</p>
    <div class="ptModes">
      <button type="button" class="ptPri" id="ptCreate">開一間房</button>
      <div class="ptJoinRow">
        <input id="ptCode" maxlength="6" placeholder="房間代碼" autocomplete="off" spellcheck="false"/>
        <button type="button" id="ptJoin">加入</button>
      </div>
    </div>
    <div class="ptActs"><button type="button" id="ptCancel">取消</button></div>
  </div>`;
  el.classList.add('show');
  el.querySelector('#ptCancel')!.addEventListener('click', () => hideModal());
  el.querySelector('#ptCreate')!.addEventListener('click', () => {
    hooks?.audio();
    hideModal();
    hooks?.enterParty({ create: true });
  });
  const join = () => {
    const code = String((el.querySelector('#ptCode') as HTMLInputElement)?.value || '').trim().toUpperCase();
    if (code.length !== 6) {
      hooks?.toast('請輸入 6 碼房間代碼', '#ffb08a', 2, 'top');
      return;
    }
    hooks?.audio();
    hideModal();
    hooks?.enterParty({ code });
  };
  el.querySelector('#ptJoin')!.addEventListener('click', join);
  el.querySelector('#ptCode')!.addEventListener('keydown', (ev) => {
    if ((ev as KeyboardEvent).key === 'Enter') join();
  });
}

function renderPartyHud(s: PartySnap) {
  const el = ensureHud();
  const humans = s.players.filter((p) => !p.isNpc);
  const n = typeof s.occupied === 'number' ? s.occupied : humans.length;
  const cap = s.capacity || PARTY_CAPACITY;
  const npcN = s.npcCount ?? s.players.filter((p) => p.isNpc).length;
  const host = !!hooks?.id && s.hostPid === hooks.id;
  const rk = `${s.code}|${n}|${cap}|${npcN}|${host ? 1 : 0}|${s.hostPid}`;
  if (rk === hudRenderKey && el.classList.contains('on')) return;
  hudRenderKey = rk;
  const npcCtrl = host
    ? `<div class="ptNpc" title="阿婆（比照工寮：剝蚵／可偷／會丟殼）">
        <span class="ptNpcLab">阿婆</span>
        <button type="button" id="ptNpcDec" ${npcN <= 0 ? 'disabled' : ''} aria-label="減少阿婆">−</button>
        <span class="ptNpcN">${npcN}</span>
        <button type="button" id="ptNpcInc" ${npcN >= PARTY_MAX_NPCS ? 'disabled' : ''} aria-label="增加阿婆">+</button>
      </div>`
    : (npcN > 0 ? `<span class="ptNpcReadonly">阿婆 ${npcN}</span>` : '');
  el.innerHTML = `<div class="ptHudIn">
    <div class="ptMeta">
      <span class="ptBadge">休閒房</span>
      <span class="ptCode">${esc(s.code)}</span>
      <span class="ptCount">${n}/${cap}</span>
      ${npcCtrl}
    </div>
    <div class="ptActsHud">
      <button type="button" id="ptCopy" title="複製邀請網址">網址</button>
      <button type="button" id="ptInvite" title="邀請好友">邀請</button>
      <button type="button" id="ptLeave" class="ptLeave">離開</button>
    </div>
  </div>`;
  el.classList.add('on');
  ensurePartyHudPlace();
  el.querySelector('#ptCopy')?.addEventListener('click', () => { void copyInvite(s.code); });
  el.querySelector('#ptInvite')?.addEventListener('click', () => { void showInviteFriends(s.code); });
  el.querySelector('#ptLeave')?.addEventListener('click', () => {
    hooks?.audio();
    hooks?.leaveParty();
  });
  const bump = (delta: number) => {
    const next = Math.max(0, Math.min(PARTY_MAX_NPCS, npcN + delta));
    if (next === npcN) return;
    hooks?.audio();
    void (async () => {
      const r = await hooks?.setNpcCount?.(next);
      if (!r?.ok) hooks?.toast(partyZhErr(r?.err), '#ff8a7a', 2, 'top');
    })();
  };
  el.querySelector('#ptNpcDec')?.addEventListener('click', () => bump(-1));
  el.querySelector('#ptNpcInc')?.addEventListener('click', () => bump(1));
}

async function copyInvite(code: string) {
  const url = partyInviteUrl(code);
  try {
    await navigator.clipboard.writeText(url);
    hooks?.toast('已複製邀請網址', '#9be37a', 2, 'top');
  } catch {
    hooks?.toast(url, '#ffd76a', 4, 'top');
  }
}

async function showInviteFriends(code: string) {
  if (!hooks) return;
  const el = ensureModal();
  el.innerHTML = `<div class="ptCard">
    <h3>邀請好友</h3>
    <p>線上好友可直接收邀請；離線請複製網址</p>
    <div class="ptList" id="ptFrList">載入中…</div>
    <div class="ptActs">
      <button type="button" id="ptCopy2">複製網址</button>
      <button type="button" id="ptCloseInv">關閉</button>
    </div>
  </div>`;
  el.classList.add('show');
  el.querySelector('#ptCloseInv')!.addEventListener('click', () => hideModal());
  el.querySelector('#ptCopy2')!.addEventListener('click', () => { void copyInvite(code); });
  let friends: FriendRow[] = [];
  try {
    const data = await loadFriends(true);
    friends = data?.friends ?? [];
  } catch { friends = []; }
  const list = el.querySelector('#ptFrList')!;
  const online = friends.filter(f => f.online);
  if (!online.length) {
    list.innerHTML = `<div class="ptEmpty">目前沒有線上好友，可複製網址分享</div>`;
    return;
  }
  list.innerHTML = online.map(f => `<div class="ptFrRow">
    <span>${esc(f.nick)}${f.tag ? ` #${esc(String(f.tag).replace(/^#/, ''))}` : ''}</span>
    <button type="button" data-k="${esc(f.k)}">邀請</button>
  </div>`).join('');
  list.querySelectorAll<HTMLButtonElement>('button[data-k]').forEach(b => {
    b.onclick = async () => {
      const to = b.dataset.k || '';
      b.disabled = true;
      const r = await partyInviteFriend(hooks!.id, to, code);
      if (r.ok) hooks?.toast('已送出邀請', '#9be37a', 2, 'top');
      else {
        hooks?.toast(partyZhErr(r.err), '#ff8a7a', 3, 'top');
        b.disabled = false;
      }
    };
  });
}

function esc(v: unknown) {
  return String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
}

/** 主選單輪詢好友邀請（廣場也會問，拉扯中先不秀） */
export function startPartyInvitePoll() {
  stopPartyInvitePoll();
  void pollInvites();
  invitePollTimer = window.setInterval(() => { void pollInvites(); }, 12_000);
}

export function stopPartyInvitePoll() {
  if (invitePollTimer) { clearInterval(invitePollTimer); invitePollTimer = 0; }
}

function currentInviteGate(): InviteGate {
  if (hooks?.inviteGate) return hooks.inviteGate();
  const ok = !!hooks?.canEnter();
  return { poll: ok, scene: ok ? 'menu' : 'blocked', showNow: ok };
}

function presentInvite(inv: PartyInvite, plan: 'menu-modal' | 'plaza-notice') {
  pendingInvite = null;
  seenInviteIds.add(inv.id);
  if (plan === 'plaza-notice') showPlazaInvite(inv);
  else showIncomingInvite(inv);
}

async function pollInvites() {
  if (!hooks) return;
  const g = currentInviteGate();
  if (!g.poll) return;
  const raw = await partyListInvites(hooks.id);
  const invites: PartyInvite[] = raw.map((x: any) => ({
    id: String(x?.id ?? ''),
    from: String(x?.from ?? ''),
    nick: String(x?.nick ?? '好友'),
    tag: String(x?.tag ?? '').replace(/^#/, ''),
    code: String(x?.code ?? '').toUpperCase(),
    at: Number(x?.at ?? 0) || 0,
  })).filter((x: PartyInvite) => x.id && x.code.length === 6);

  for (const inv of invites) {
    const plan = inviteShowPlan(g, seenInviteIds.has(inv.id), plazaSnoozedIds.has(inv.id));
    if (plan === 'ignore') continue;
    if (plan === 'defer') { pendingInvite = inv; return; }
    presentInvite(inv, plan);
    break;
  }
}

/** 廣場拉扯結束後立刻把先前暫緩的邀請秀出來 */
export function tickPartyInvites() {
  if (!hooks) return;
  if (!pendingInvite && !plazaInviteInv) return;
  const g = currentInviteGate();
  if (plazaInviteInv && g.scene === 'plaza' && !g.showNow) {
    const inv = plazaInviteInv;
    hidePartyPlazaInvite();
    seenInviteIds.delete(inv.id);
    pendingInvite = inv;
    return;
  }
  if (plazaInviteInv && g.scene !== 'plaza') {
    const inv = plazaInviteInv;
    hidePartyPlazaInvite();
    seenInviteIds.delete(inv.id);
    pendingInvite = inv;
    return;
  }
  if (!pendingInvite || !g.poll) return;
  const plan = inviteShowPlan(g, seenInviteIds.has(pendingInvite.id), plazaSnoozedIds.has(pendingInvite.id));
  if (plan === 'menu-modal' || plan === 'plaza-notice') presentInvite(pendingInvite, plan);
}

export function partyPlazaInviteIsOpen() {
  return !!plazaInviteEl?.classList.contains('on');
}

export function hidePartyPlazaInvite(opts?: { snooze?: boolean }) {
  if (opts?.snooze && plazaInviteInv) {
    plazaSnoozedIds.add(plazaInviteInv.id);
    seenInviteIds.delete(plazaInviteInv.id);
  }
  if (plazaInviteTimer) { clearTimeout(plazaInviteTimer); plazaInviteTimer = 0; }
  unbindPlazaInviteKeys();
  plazaInviteInv = null;
  if (plazaInviteEl) plazaInviteEl.classList.remove('on');
}

function snoozePlazaInvite(inv: PartyInvite | null) {
  if (inv && plazaInviteInv?.id === inv.id) hidePartyPlazaInvite({ snooze: true });
  else hidePartyPlazaInvite();
}

function ensurePlazaInvite() {
  if (plazaInviteEl) return plazaInviteEl;
  const el = document.createElement('div');
  el.id = 'partyPlazaInvite';
  el.setAttribute('role', 'status');
  document.body.appendChild(el);
  plazaInviteEl = el;
  return el;
}

function bindPlazaInviteKeys() {
  if (plazaInviteKeys) return;
  plazaInviteKeys = true;
  window.addEventListener('keydown', onPlazaInviteKey, true);
}

function unbindPlazaInviteKeys() {
  if (!plazaInviteKeys) return;
  plazaInviteKeys = false;
  window.removeEventListener('keydown', onPlazaInviteKey, true);
}

function onPlazaInviteKey(e: KeyboardEvent) {
  if (!partyPlazaInviteIsOpen() || !plazaInviteInv) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  if (e.code === 'KeyY' || e.code === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    void acceptPlazaInvite(plazaInviteInv);
    return;
  }
  if (e.code === 'KeyN') {
    e.preventDefault();
    e.stopPropagation();
    declinePlazaInvite(plazaInviteInv);
  }
}

function showPlazaInvite(inv: PartyInvite) {
  if (!hooks) return;
  const el = ensurePlazaInvite();
  const tag = inv.tag ? ` #${esc(inv.tag)}` : '';
  el.innerHTML = `<p class="ptPzMsg"><b>${esc(inv.nick)}</b>${tag} 邀你進房</p>
    <div class="ptPzActs">
      <button type="button" class="ptPri" id="ptPzAcc">接受</button>
      <button type="button" id="ptPzDec">婉拒</button>
    </div>
    <div class="ptPzKeys">Y 接受　N 婉拒</div>`;
  el.classList.add('on');
  plazaInviteInv = inv;
  hooks.releasePointerLock?.();
  if (plazaInviteTimer) clearTimeout(plazaInviteTimer);
  plazaInviteTimer = window.setTimeout(() => {
    plazaInviteTimer = 0;
    if (plazaInviteInv?.id === inv.id) snoozePlazaInvite(inv);
  }, PLAZA_INVITE_AUTO_HIDE_MS);
  bindPlazaInviteKeys();
  el.querySelector('#ptPzAcc')!.addEventListener('click', ev => {
    ev.preventDefault();
    ev.stopPropagation();
    void acceptPlazaInvite(inv);
  });
  el.querySelector('#ptPzDec')!.addEventListener('click', ev => {
    ev.preventDefault();
    ev.stopPropagation();
    declinePlazaInvite(inv);
  });
}

async function acceptPlazaInvite(inv: PartyInvite) {
  if (!hooks) return;
  const acc = plazaInviteEl?.querySelector('#ptPzAcc') as HTMLButtonElement | null;
  const dec = plazaInviteEl?.querySelector('#ptPzDec') as HTMLButtonElement | null;
  if (acc) acc.disabled = true;
  if (dec) dec.disabled = true;
  hooks.audio();
  hidePartyPlazaInvite();
  const r = await partyAcceptInvite(hooks.id, inv.id);
  if (!r.ok || !r.code) {
    hooks.toast(partyZhErr(r.err), '#ff8a7a', 3, 'top');
    return;
  }
  if (hooks.leavePlazaThenEnter) hooks.leavePlazaThenEnter(r.code);
  else hooks.enterParty({ code: r.code });
}

function declinePlazaInvite(inv: PartyInvite) {
  hooks?.audio();
  void partyDeclineInvite(hooks!.id, inv.id);
  hidePartyPlazaInvite();
}


function showIncomingInvite(inv: PartyInvite) {
  if (!hooks) return;
  const el = ensureModal();
  const tag = inv.tag ? ` #${esc(inv.tag)}` : '';
  el.innerHTML = `<div class="ptCard">
    <h3>休閒房邀請</h3>
    <p><b>${esc(inv.nick)}</b>${tag} 邀你進房 <b>${esc(inv.code)}</b></p>
    <div class="ptActs">
      <button type="button" class="ptPri" id="ptAcc">接受</button>
      <button type="button" id="ptDec">婉拒</button>
    </div>
  </div>`;
  el.classList.add('show');
  el.querySelector('#ptAcc')!.addEventListener('click', async () => {
    hooks?.audio();
    const r = await partyAcceptInvite(hooks!.id, inv.id);
    hideModal();
    if (!r.ok || !r.code) {
      hooks?.toast(partyZhErr(r.err), '#ff8a7a', 3, 'top');
      return;
    }
    if (!hooks?.canEnter()) {
      hooks?.busyToast?.();
      return;
    }
    hooks?.enterParty({ code: r.code });
  });
  el.querySelector('#ptDec')!.addEventListener('click', () => {
    void partyDeclineInvite(hooks!.id, inv.id);
    hideModal();
  });
}

/** 啟動時讀 ?party= 直進 */
export function consumePartyDeepLink(): string | null {
  try {
    const u = new URL(location.href);
    const code = (u.searchParams.get('party') || '').trim().toUpperCase();
    if (code.length !== 6) return null;
    u.searchParams.delete('party');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
    return code;
  } catch {
    return null;
  }
}

export function applyPartyState(raw: any) {
  setPartySnap(normPartySnap(raw));
}
