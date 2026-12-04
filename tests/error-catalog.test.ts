import { describe, expect, it } from 'vitest';
import { BaryoError, ERROR_CATALOG, formatError, toBaryoError } from '../shared/_core/errors';

describe('BaryoVPN error catalog', () => {
  it('defines 22 unique codes starting at -1001', () => {
    const entries = Object.values(ERROR_CATALOG);
    expect(entries).toHaveLength(22);
    expect(entries.map((item) => item.code)).toEqual(Array.from({ length: 22 }, (_, index) => -1001 - index));
    expect(new Set(entries.map((item) => item.code)).size).toBe(22);
  });

  it('keeps category, support code, and retry policy together', () => {
    const error = new BaryoError('DNS', 'Resolver did not respond.');
    expect(error.code).toBe(-1007);
    expect(error.supportCode).toBe('-1007');
    expect(error.userMessage).toContain('Resolver did not respond.');
  });

  it('normalizes ordinary errors into a stable category code', () => {
    expect(formatError(new Error('DNS timeout'), 'GENERAL')).toContain('[-1007]');
    expect(toBaryoError(new Error('network connection failed')).code).toBe(-1008);
  });
});
