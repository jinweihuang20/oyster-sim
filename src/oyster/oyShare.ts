/**
 * 蚵仔分享卡：1080×1350 的圖（3D 蚵仔＋名字＋一句介紹＋玩家名字＋日期＋正式版網址）。
 * 不放任何帳號 id／標籤。整張同步畫完，馬上在同一次點擊裡叫系統分享；不能分享就下載圖檔。
 */
import { OY_BY_ID, OY_TIER } from './oyKinds';
import { oyRenderBig } from './oy3d';
import { oyGramText } from './oyRoll';

export const OY_SHARE_URL = 'https://jinweihuang20.github.io/oyster-sim/';
export const OY_SHARE_W = 1080, OY_SHARE_H = 1350;
const FONT = '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif';
const TIER_COL = ['#7a8a96', '#3f8a5a', '#2a6ab0', '#b0751a'];

export type OyShareInfo = { id: string; player: string; date: string; grams?: number; special?: boolean };

/** 依寬度換行（中文一個字一個字斷） */
export function wrapText(measure: (s: string) => number, text: string, maxW: number, maxLines = 3): string[] {
  const out: string[] = []; let cur = '';
  for (const ch of text) {
    if (measure(cur + ch) > maxW && cur) { out.push(cur); cur = ch; if (out.length >= maxLines) break; }
    else cur += ch;
  }
  if (out.length < maxLines && cur) out.push(cur);
  if (out.length === maxLines && out.join('').length < [...text].length) out[maxLines - 1] = out[maxLines - 1].replace(/.$/, '…');
  return out;
}

export function drawOyCard(info: OyShareInfo): HTMLCanvasElement | null {
  const k = OY_BY_ID[info.id]; if (!k) return null;
  const cv = document.createElement('canvas'); cv.width = OY_SHARE_W; cv.height = OY_SHARE_H;
  const c = cv.getContext('2d'); if (!c) return null;
  const W = OY_SHARE_W, H = OY_SHARE_H;
  // 底色：紙＋外框
  c.fillStyle = '#1b2a3a'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#f6efe2'; c.fillRect(28, 28, W - 56, H - 56);
  c.fillStyle = '#e8dcc4'; c.fillRect(28, 28, W - 56, 150);
  c.fillStyle = '#1b2a3a'; c.font = `bold 64px ${FONT}`; c.textBaseline = 'middle'; c.textAlign = 'left';
  c.fillText('蚵仔圖鑑', 80, 103);
  // 稀有度章
  const tc = TIER_COL[k.tier] ?? TIER_COL[0];
  c.font = `bold 44px ${FONT}`;
  const tl = OY_TIER[k.tier], tw = c.measureText(tl).width + 56;
  c.fillStyle = tc; c.fillRect(W - 80 - tw, 70, tw, 66);
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText(tl, W - 80 - tw / 2, 104);
  // 3D 蚵
  c.fillStyle = '#efe5d2'; c.fillRect(70, 210, W - 140, 640);
  const big = oyRenderBig(k.id, W - 140, 640);
  if (big) c.drawImage(big, 70, 210, W - 140, 640);
  if (info.special) {
    c.fillStyle = '#d8a420'; c.fillRect(W - 220, 230, 130, 70);
    c.fillStyle = '#fff'; c.font = `bold 42px ${FONT}`; c.fillText('特級', W - 155, 266);
  }
  // 名字、介紹
  c.textAlign = 'center'; c.fillStyle = '#1b2a3a'; c.font = `bold 84px ${FONT}`;
  c.fillText(k.name, W / 2, 935);
  c.font = `40px ${FONT}`; c.fillStyle = '#3c4a58';
  const lines = wrapText(s => c.measureText(s).width, k.desc, W - 200, 3);
  lines.forEach((ln, i) => c.fillText(ln, W / 2, 1020 + i * 56));
  // 紀錄
  const rec = [info.grams ? oyGramText(info.grams) : '', info.date].filter(Boolean).join('・');
  c.font = `36px ${FONT}`; c.fillStyle = '#6a5a40';
  c.fillText(`${info.player || '剝蚵人'} 收集到了${rec ? '・' + rec : ''}`, W / 2, 1200);
  // 底部網址
  c.fillStyle = '#1b2a3a'; c.fillRect(28, H - 120, W - 56, 92);
  c.fillStyle = '#ffe9b0'; c.font = `bold 34px ${FONT}`;
  c.fillText('剝蚵仔模擬器', W / 2, H - 92);
  c.fillStyle = '#d8e4ee'; c.font = `28px ${FONT}`;
  c.fillText(OY_SHARE_URL.replace('https://', ''), W / 2, H - 52);
  return cv;
}

function dataUrlToBlob(url: string): Blob {
  const [head, b64] = url.split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] || 'image/png';
  const bin = atob(b64); const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

/** 在點擊裡呼叫：系統分享（有支援檔案的話），不然下載 PNG。回傳 'share' | 'download' | 'fail' */
export async function shareOyCard(info: OyShareInfo): Promise<'share' | 'download' | 'fail'> {
  const cv = drawOyCard(info); if (!cv) return 'fail';
  let url = '';
  try { url = cv.toDataURL('image/png'); } catch { return 'fail'; }
  const k = OY_BY_ID[info.id]!;
  const fname = `oyster-${k.id}.png`;
  try {
    const file = new File([dataUrlToBlob(url)], fname, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: `蚵仔圖鑑：${k.name}`, text: `我收集到了「${k.name}」！ ${OY_SHARE_URL}` });
      return 'share';
    }
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') return 'share';
  }
  try {
    const a = document.createElement('a'); a.href = url; a.download = fname;
    document.body.appendChild(a); a.click(); a.remove();
    return 'download';
  } catch { return 'fail'; }
}
