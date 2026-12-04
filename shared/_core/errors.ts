/**
 * Centralized BaryoVPN error catalog.
 *
 * Codes are stable, negative, and safe to show in support reports. The first
 * release reserves one root code per operational category from -1001 onward.
 */
export const ERROR_CATALOG = {
  GENERAL: { code: -1001, title: 'General error', action: 'Retry the operation.' },
  VALIDATION: { code: -1002, title: 'Validation error', action: 'Check the entered values.' },
  PROFILE: { code: -1003, title: 'Profile error', action: 'Review or re-import the profile.' },
  SUBSCRIPTION: { code: -1004, title: 'Subscription error', action: 'Check the subscription URL and refresh again.' },
  PARSER: { code: -1005, title: 'Configuration parsing error', action: 'Use a supported VLESS, VMess, Trojan, Shadowsocks, SOCKS5, or HTTP configuration.' },
  PROTOCOL: { code: -1006, title: 'Protocol error', action: 'Check protocol and transport compatibility.' },
  DNS: { code: -1007, title: 'DNS error', action: 'Review DNS mode and resolver settings.' },
  NETWORK: { code: -1008, title: 'Network error', action: 'Check connectivity and try again.' },
  VPN_PERMISSION: { code: -1009, title: 'VPN permission error', action: 'Approve VPN permission in the Android dialog.' },
  VPN_RUNTIME: { code: -1010, title: 'VPN runtime error', action: 'Stop and start the VPN again.' },
  XRAY: { code: -1011, title: 'Xray engine error', action: 'Validate the profile and try another server.' },
  TLS_SECURITY: { code: -1012, title: 'TLS/security error', action: 'Review certificate, Reality, SNI, and security settings.' },
  STORAGE: { code: -1013, title: 'Local storage error', action: 'Check device storage and retry.' },
  ENCRYPTION: { code: -1014, title: 'Encryption error', action: 'Unlock secure storage or re-import the profile.' },
  BACKUP: { code: -1015, title: 'Backup error', action: 'Check the backup file and available storage.' },
  IMPORT_EXPORT: { code: -1016, title: 'Import/export error', action: 'Use a supported file or share format.' },
  SYNC: { code: -1017, title: 'Sync error', action: 'Refresh manually and verify the source.' },
  AUTH: { code: -1018, title: 'Authentication error', action: 'Sign in again if authentication is required.' },
  SERVER: { code: -1019, title: 'Server error', action: 'Try again later or use another endpoint.' },
  TIMEOUT: { code: -1020, title: 'Timeout error', action: 'Check the network or increase the timeout.' },
  RESOURCE: { code: -1021, title: 'Resource error', action: 'Close unused work and retry.' },
  UNKNOWN: { code: -1022, title: 'Unknown error', action: 'Retry and include the error code in a support report.' },
} as const;

export type ErrorCategory = keyof typeof ERROR_CATALOG;
export type BaryoErrorCode = (typeof ERROR_CATALOG)[ErrorCategory]['code'];

const CATEGORY_BY_CODE = new Map<number, ErrorCategory>(Object.entries(ERROR_CATALOG).map(([category, value]) => [value.code, category as ErrorCategory]));

export class BaryoError extends Error {
  readonly name = 'BaryoError';
  readonly code: BaryoErrorCode;
  readonly category: ErrorCategory;
  readonly causeValue?: unknown;
  readonly retryable: boolean;

  constructor(category: ErrorCategory, message: string, options?: { cause?: unknown; retryable?: boolean }) {
    super(message);
    this.category = category;
    this.code = ERROR_CATALOG[category].code;
    this.causeValue = options?.cause;
    this.retryable = options?.retryable ?? ['NETWORK', 'SERVER', 'TIMEOUT', 'SYNC'].includes(category);
  }

  get userMessage(): string { return `${ERROR_CATALOG[this.category].title}: ${this.message}`; }
  get supportCode(): string { return String(this.code); }
}

export function isBaryoError(value: unknown): value is BaryoError { return value instanceof BaryoError; }

export function toBaryoError(value: unknown, fallback: ErrorCategory = 'UNKNOWN'): BaryoError {
  if (value instanceof BaryoError) return value;
  const message = value instanceof Error ? value.message : typeof value === 'string' ? value : 'The operation failed.';
  const lower = message.toLowerCase();
  const category: ErrorCategory = lower.includes('dns') ? 'DNS' : lower.includes('timeout') || lower.includes('timed out') ? 'TIMEOUT' : lower.includes('network') || lower.includes('fetch') || lower.includes('connection') ? 'NETWORK' : lower.includes('permission') || lower.includes('vpn') ? 'VPN_PERMISSION' : lower.includes('tls') || lower.includes('certificate') || lower.includes('reality') ? 'TLS_SECURITY' : lower.includes('parse') || lower.includes('invalid') || lower.includes('unsupported') ? 'PARSER' : fallback;
  return new BaryoError(category, message, { cause: value });
}

export function formatError(value: unknown, fallback: ErrorCategory = 'UNKNOWN'): string {
  const error = toBaryoError(value, fallback);
  return `[${error.code}] ${error.userMessage}`;
}

export function categoryForCode(code: number): ErrorCategory | undefined { return CATEGORY_BY_CODE.get(code); }

/** Base HTTP error class retained for server route compatibility. */
export class HttpError extends Error {
  constructor(public statusCode: number, message: string) { super(message); this.name = 'HttpError'; }
}
export const BadRequestError = (msg: string) => new HttpError(400, msg);
export const UnauthorizedError = (msg: string) => new HttpError(401, msg);
export const ForbiddenError = (msg: string) => new HttpError(403, msg);
export const NotFoundError = (msg: string) => new HttpError(404, msg);
