import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('整頁重開進廣場清成岸上站立（t2209u）', () => {
  it('新進廣場會呼叫 ResetToShore，中途重連不會', () => {
    const sess = src('./session.ts');
    const boot = sess.slice(sess.indexOf('async function boot('), sess.indexOf('function wireClient('));
    expect(boot).toMatch(/if \(!raceMode && !partyMode\) \{[\s\S]*?resetToShore\(/);
    expect(boot).toContain('leaveSeat()');

    const rejoin = sess.slice(sess.indexOf('async function restoreAfterRejoin('), sess.indexOf('function wireClient('));
    expect(rejoin).not.toContain('resetToShore');

    const hub = src('./hubClient.ts');
    expect(hub).toMatch(/async resetToShore\(/);
    expect(hub).toContain("invoke('ResetToShore')");
    const recon = hub.slice(hub.indexOf('private async rejoinAfterReconnect('), hub.indexOf('async tryManualReconnect('));
    expect(recon).not.toContain('resetToShore');
  });
});
