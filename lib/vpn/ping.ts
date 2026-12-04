import { BaryoError } from '../../shared/_core/errors';

const DEFAULT_TIMEOUT_MS = 8_000;

export type PingCheckResult = {
  ok: boolean;
  status: number | null;
  elapsedMs: number | null;
  error?: string;
};

export function normalizePingUrl(value: string): string {
  const url = value.trim();
  if (!/^https?:\/\//i.test(url)) throw new BaryoError('VALIDATION', 'Ping URL must start with http:// or https://.');
  const parsed = new URL(url);
  if (!parsed.hostname) throw new BaryoError('VALIDATION', 'Ping URL must include a hostname.');
  return parsed.toString();
}

export function normalizePingExpectedStatus(value: number): number {
  if (!Number.isInteger(value) || value < 100 || value > 599) throw new BaryoError('VALIDATION', 'Expected return code must be an HTTP status from 100 to 599.');
  return value;
}

export async function checkPingEndpoint(url: string, expectedStatus: number, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<PingCheckResult> {
  const target = normalizePingUrl(url);
  const expected = normalizePingExpectedStatus(expectedStatus);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  try {
    const response = await fetch(target, { method: 'GET', cache: 'no-store', signal: controller.signal });
    const elapsedMs = Date.now() - startedAt;
    return { ok: response.status === expected, status: response.status, elapsedMs, ...(response.status === expected ? {} : { error: `Expected HTTP ${expected}, received HTTP ${response.status}.` }) };
  } catch (error) {
    const elapsedMs = Date.now() - startedAt;
    return { ok: false, status: null, elapsedMs, error: error instanceof Error && error.name === 'AbortError' ? `Ping URL timed out after ${timeoutMs} ms.` : error instanceof Error ? error.message : 'Ping URL request failed.' };
  } finally {
    clearTimeout(timer);
  }
}
