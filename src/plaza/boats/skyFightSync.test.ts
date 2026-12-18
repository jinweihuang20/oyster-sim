import { describe, expect, it } from 'vitest';
import { newFight, stepFight, type Fight } from './fishLogic';
import { skyReconcile } from './skyDrop';
import {
  SKY_SYNC, skyRttMs, skyOneWayMs, skyHistPush, skyForwardSim, skyReconcileSmooth, skyCorrStep, type SkyHistSample, type SkyCorr,
} from './skyFightSync';
import { lockBoatDive, boatDiveLocked, resetBoatDiveLock, BOAT_DIVE_LOCK_MS } from './boatDiveLock';

const POWER = 1, FIGHT_MS = 5500;

type Mode = 'hold' | 'release' | 'alt';
function playerReel(mode: Mode, t: number): boolean {
  if (t < 0.5) return false; // 開頭先不按，讓伺服器跟本機從同一個狀態出發
  if (mode === 'hold') return true;
  if (mode === 'release') return false;
  return ((t - 0.5) % 0.8) < 0.45; // 按 0.45 秒、放 0.35 秒，張力維持在中段不撞到 0 或 1
}

/**
 * 模擬一次拉巨物：
 * - 本機每 1/60 秒預測一次（stepFight）
 * - 伺服器每 100 毫秒算一次；玩家操作晚半個 RTT 才到伺服器；操作有變化最快每 80 毫秒送一次
 * - 伺服器每 200 毫秒廣播一次，晚半個 RTT 才到本機；本機收到就對帳
 * 魚不左右衝（run＝0），只看延遲造成的抖動。
 * 回傳：每次對帳造成的張力跳動（平均、最大），以及最後本機與「伺服器推到現在」的差距。
 */
function simulate(rttMs: number, mode: Mode, useNew: boolean, desyncAt = -1) {
  const dt = 1 / 60, half = rttMs / 2000;
  const ref: Fight = newFight(POWER, FIGHT_MS, true);
  const cli: Fight = newFight(POWER, FIGHT_MS, true);
  const srv: Fight = newFight(POWER, FIGHT_MS, true);
  if (mode === 'release') { cli.ten = 0.95; srv.ten = 0.95; ref.ten = 0.95; }
  cli.runT = 1e9; srv.runT = 1e9;
  const hist: SkyHistSample[] = [];
  const corr: SkyCorr = { ten: 0, prog: 0 };
  const sent: { arrive: number; reel: boolean }[] = [];
  const snaps: { arrive: number; ten: number; prog: number }[] = [];
  let lastSent: { reel: boolean; at: number } | null = null;
  let srvReel = false;
  let nextSrv = 0.1, nextSnap = 0.2;
  const jumps: number[] = [];
  let prevShown = cli.ten; const frames: number[] = [];
  let desyncDone = false;
  const T = mode === 'alt' ? 8 : 1.3;
  let prevCli = cli.ten, prevRef = ref.ten;
  for (let t = 0; t < T; t += dt) {
    const reel = playerReel(mode, t);
    // 送操作
    if (!lastSent || ((lastSent.reel !== reel) && t - lastSent.at >= 0.08) || t - lastSent.at >= 0.4) {
      lastSent = { reel, at: t };
      sent.push({ arrive: t + half, reel });
    }
    // 本機預測
    skyHistPush(hist, { t: t * 1000, reel, dir: 0, run: 0, offT: cli.offT ?? 0, fightT: cli.t });
    ref.run = 0; ref.runT = 1e9;
    stepFight(ref, reel, 0, dt, () => 0.5);
    cli.run = 0; cli.runT = 1e9;
    stepFight(cli, reel, 0, dt, () => 0.5);
    if (useNew) {
      const c = skyCorrStep(corr, dt);
      cli.ten = Math.max(0, Math.min(1, cli.ten + c.ten));
      cli.prog = Math.max(-0.44, Math.min(1, cli.prog + c.prog));
    }
    if (t >= 0.9 && ref.ten > 0.06 && ref.ten < 0.97 && prevRef > 0.06 && prevRef < 0.97 && cli.ten > 0.03 && cli.ten < 0.99 && prevCli > 0.03 && prevCli < 0.99) jumps.push(Math.abs((cli.ten - prevCli) - (ref.ten - prevRef)));
    prevCli = cli.ten; prevRef = ref.ten;
    // 伺服器
    if (t >= nextSrv) {
      nextSrv += 0.1;
      while (sent.length && sent[0].arrive <= t) srvReel = sent.shift()!.reel;
      srv.run = 0; srv.runT = 1e9;
      stepFight(srv, srvReel, 0, 0.1, () => 0.5);
      if (desyncAt >= 0 && !desyncDone && t >= desyncAt) { srv.ten = Math.max(0, srv.ten - 0.5); desyncDone = true; }
    }
    if (t >= nextSnap) { nextSnap += 0.2; snaps.push({ arrive: t + half, ten: srv.ten, prog: srv.prog }); }
    while (snaps.length && snaps[0].arrive <= t) {
      const s = snaps.shift()!;
      const before = cli.ten;
      if (!useNew) {
        const b = skyReconcile({ prog: cli.prog, ten: cli.ten }, { prog: s.prog, ten: s.ten });
        cli.prog = b.prog; cli.ten = b.ten;
        
      } else {
        const est = skyForwardSim({ prog: s.prog, ten: s.ten }, hist, t * 1000, rttMs, POWER, FIGHT_MS);
        const r = skyReconcileSmooth({ prog: cli.prog, ten: cli.ten }, est, corr);
        if (r.kind === "snap") { cli.ten = Math.max(0, Math.min(1, cli.ten + r.ten)); }
      }
    }
  }
  // 每一幀畫面看到的張力變化中，扣掉正常的預測變化後… 這裡直接記每幀變化量太大的部分不需要；另記顯示值
  void prevShown; void frames;
  // 抖動：相鄰兩幀顯示值的變化，扣掉同一幀本機預測本身的變化（ref 的變化），剩下的就是對帳造成的跳動。
  // 取 1.5 秒之後（已經穩定）的平均與最大。
  const avg = jumps.length ? jumps.reduce((a, b) => a + b, 0) / jumps.length : 0;
  return { avg, max: jumps.length ? Math.max(...jumps) : 0, cliTen: cli.ten, srvTen: srv.ten };
  const _unused = jumps.length ? jumps.reduce((a, b) => a + b, 0) / jumps.length : 0;
  return { avg, max: jumps.length ? Math.max(...jumps) : 0, cliTen: cli.ten, srvTen: srv.ten };
}

describe('搶巨物對帳：延遲估計', () => {
  it('沒量到用 100 毫秒，限制在 20～500；單程＝一半，限制在 30～250', () => {
    expect(skyRttMs(null)).toBe(100);
    expect(skyRttMs(5)).toBe(20);
    expect(skyRttMs(900)).toBe(500);
    expect(skyRttMs(150)).toBe(150);
    expect(skyOneWayMs(null)).toBe(50);
    expect(skyOneWayMs(20)).toBe(30);
    expect(skyOneWayMs(150)).toBe(75);
    expect(skyOneWayMs(500)).toBe(250);
  });
});

describe('搶巨物對帳：張力抖動（修改前 vs 修改後）', () => {
  const rows: string[] = [];
  for (const rtt of [80, 150, 250]) {
    for (const mode of ['hold', 'release', 'alt'] as Mode[]) {
      it(`來回 ${rtt} 毫秒、${mode}：每次校正的張力跳動大幅下降`, () => {
        const oldR = simulate(rtt, mode, false);
        const newR = simulate(rtt, mode, true);
        rows.push(`${rtt} ${mode} old avg=${oldR.avg.toFixed(4)} max=${oldR.max.toFixed(4)} | new avg=${newR.avg.toFixed(4)} max=${newR.max.toFixed(4)}`);
        if (mode !== 'alt') {
          expect(newR.max).toBeLessThan(0.004);
        } else {
          expect(newR.max).toBeLessThan(oldR.max * 0.5);
        }
      });
    }
  }
  it('印出數字', () => { console.log(rows.join('\n')); });
});

describe('搶巨物對帳：真的不同步時仍會跟上', () => {
  it('伺服器張力突然少 0.5：直接跳到推算值', () => {
    const r = simulate(150, 'alt', true, 5);
    expect(r.max).toBeGreaterThan(0.3);
  });
  it('差距判斷：死區不動、中等差排平滑修正、大差距直接跳', () => {
    const corr: SkyCorr = { ten: 0, prog: 0 };
    expect(skyReconcileSmooth({ prog: 0.5, ten: 0.5 }, { prog: 0.505, ten: 0.51 }, corr).kind).toBe('dead');
    expect(corr).toEqual({ ten: 0, prog: 0 });
    expect(skyReconcileSmooth({ prog: 0.5, ten: 0.5 }, { prog: 0.5, ten: 0.6 }, corr).kind).toBe('smooth');
    expect(corr.ten).toBeCloseTo(0.1, 6);
    // 200 毫秒內補完大部分
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += skyCorrStep(corr, 1 / 60).ten;
    expect(sum).toBeGreaterThan(0.09);
    const r = skyReconcileSmooth({ prog: 0.5, ten: 0.5 }, { prog: 0.5, ten: 0.9 }, corr);
    expect(r.kind).toBe('snap'); expect(r.ten).toBeCloseTo(0.4, 6);
    expect(SKY_SYNC.snapTen).toBe(0.35);
  });
  it('往前推算：按住收線時，把舊的伺服器張力推回接近本機現在的值', () => {
    const hist: SkyHistSample[] = [];
    const f = newFight(POWER, FIGHT_MS, true); f.runT = 1e9;
    for (let i = 0; i < 30; i++) {
      const t = i * 1000 / 60;
      skyHistPush(hist, { t, reel: true, dir: 0, run: 0, offT: f.offT ?? 0, fightT: f.t });
      f.run = 0; f.runT = 1e9; stepFight(f, true, 0, 1 / 60, () => 0.5);
    }
    // 伺服器 150 毫秒前的張力
    const g = newFight(POWER, FIGHT_MS, true);
    for (let i = 0; i < 21; i++) { g.run = 0; g.runT = 1e9; stepFight(g, true, 0, 1 / 60, () => 0.5); }
    const est = skyForwardSim({ prog: g.prog, ten: g.ten }, hist, 500, 150, POWER, FIGHT_MS);
    expect(Math.abs(est.ten - f.ten)).toBeLessThan(0.01);
    expect(Math.abs(g.ten - f.ten)).toBeGreaterThan(0.1);
  });
});

describe('跳水鈕鎖定', () => {
  it('鎖 900 毫秒，時間到自動解除', () => {
    resetBoatDiveLock();
    expect(BOAT_DIVE_LOCK_MS).toBe(900);
    expect(boatDiveLocked(1000)).toBe(false);
    lockBoatDive(BOAT_DIVE_LOCK_MS, 1000);
    expect(boatDiveLocked(1000)).toBe(true);
    expect(boatDiveLocked(1899)).toBe(true);
    expect(boatDiveLocked(1900)).toBe(false);
  });
  it('重複鎖定取比較晚的結束時間', () => {
    resetBoatDiveLock();
    lockBoatDive(900, 0);
    lockBoatDive(900, 500);
    expect(boatDiveLocked(1200)).toBe(true);
    expect(boatDiveLocked(1400)).toBe(false);
    resetBoatDiveLock();
  });
});
