import { afterEach, describe, expect, it, vi } from 'vitest';
import { FW_DPR, onRenderDprChange, pickRenderDpr, renderDprBoost, setFireworksDpr, setRenderDprBoost } from './renderDpr';

describe('renderDpr', () => {
  afterEach(() => {
    onRenderDprChange(null);
    setRenderDprBoost(null);
    setFireworksDpr(false);
  });

  it('setRenderDprBoost 設了就讀得到，清掉回 null', () => {
    expect(renderDprBoost()).toBeNull();
    setRenderDprBoost(2);
    expect(renderDprBoost()).toBe(2);
    setRenderDprBoost(null);
    expect(renderDprBoost()).toBeNull();
  });

  it('錄影與煙火同時要時取較高的；只結束其中一個就留另一個', () => {
    setRenderDprBoost(1.25, 'record');
    setFireworksDpr(true, 3);
    expect(renderDprBoost()).toBe(FW_DPR);
    setFireworksDpr(false);
    expect(renderDprBoost()).toBe(1.25);
    setRenderDprBoost(null, 'record');
    expect(renderDprBoost()).toBeNull();
  });

  it('煙火倍率約 1.5，但不超過裝置本身的 DPR', () => {
    setFireworksDpr(true, 3);
    expect(renderDprBoost()).toBe(1.5);
    setFireworksDpr(true, 1.25);
    expect(renderDprBoost()).toBe(1.25);
    setFireworksDpr(true, 1);
    expect(renderDprBoost()).toBe(1);
    setFireworksDpr(false);
    expect(renderDprBoost()).toBeNull();
  });

  it('倍率有變才通知呼叫端，同樣的值不重跑', () => {
    const fn = vi.fn();
    onRenderDprChange(fn);
    setFireworksDpr(true, 3);
    setFireworksDpr(true, 3);
    expect(fn).toHaveBeenCalledTimes(1);
    setFireworksDpr(false);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe('pickRenderDpr', () => {
  it('沒有暫時拉高就用原本上限', () => {
    expect(pickRenderDpr(3, 1, null)).toBe(1);
    expect(pickRenderDpr(2, 2, null)).toBe(2);
  });
  it('手機／省電播放煙火升到約 1.5，但不超過裝置', () => {
    expect(pickRenderDpr(3, 1, 1.5)).toBe(1.5);
    expect(pickRenderDpr(3, 1.25, 1.5)).toBe(1.5);
    expect(pickRenderDpr(1.25, 1, 1.5)).toBe(1.25);
  });
  it('電腦原本 2 倍不會被煙火 1.5 拉低', () => {
    expect(pickRenderDpr(2, 2, 1.5)).toBe(2);
    expect(pickRenderDpr(2, 1.5, 1.5)).toBe(1.5);
  });
  it('錄影拉得比煙火更高時跟較高的走', () => {
    expect(pickRenderDpr(3, 1, 2)).toBe(2);
  });
});
