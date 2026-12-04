import { describe, expect, it, vi } from 'vitest';
import { canRecover, recoveryDelayMs, withReliabilityTimeout } from '../lib/vpn/reliability';

describe('connection reliability boundaries', () => {
  it('fails a stalled native boundary instead of waiting forever', async () => {
    vi.useFakeTimers();
    const pending = new Promise<string>(() => undefined);
    const result = withReliabilityTimeout(pending, 1000, 'VPN start');
    const failure = expect(result).rejects.toThrow('VPN start timed out after 1 seconds.');
    await vi.advanceTimersByTimeAsync(1000);
    await failure;
    vi.useRealTimers();
  });

  it('uses bounded exponential recovery delays', () => {
    expect(recoveryDelayMs(0)).toBe(1000);
    expect(recoveryDelayMs(1)).toBe(2000);
    expect(recoveryDelayMs(5)).toBe(30000);
    expect(recoveryDelayMs(99)).toBe(30000);
  });

  it('stops recovery after the configured attempt budget', () => {
    expect(canRecover(0)).toBe(true);
    expect(canRecover(2)).toBe(true);
    expect(canRecover(3)).toBe(false);
    expect(canRecover(1, 1)).toBe(false);
  });
});
