import type { ConnectionLog } from "./types";
import { sanitizeDiagnosticMessage as sanitizeDiagnosticText } from "./diagnostic-logs";

export type DiagnosticCategory =
  | "permission"
  | "dns"
  | "tls"
  | "reality"
  | "transport"
  | "core"
  | "network"
  | "unknown";
export function classifyDiagnostic(message: string): DiagnosticCategory {
  const value = message.toLowerCase();
  if (/(permission|vpn approval|not granted)/.test(value)) return "permission";
  if (/(dns|resolver|lookup|nxdomain)/.test(value)) return "dns";
  if (/(reality|public key|shortid|spider)/.test(value)) return "reality";
  if (/(certificate|tls|ssl|handshake|alpn|sni)/.test(value)) return "tls";
  if (/(grpc|websocket|xhttp|transport|udp|quic)/.test(value))
    return "transport";
  if (/(xray|core|config)/.test(value)) return "core";
  if (/(network|unreachable|timeout|offline|wifi|mobile)/.test(value))
    return "network";
  return "unknown";
}

export function sanitizeDiagnosticMessage(message: string): string {
  return sanitizeDiagnosticText(message);
}

export function prepareDiagnosticLog(entry: ConnectionLog): ConnectionLog {
  const message = sanitizeDiagnosticMessage(entry.message).trim();
  // Native runtime logs are already categorized. Keep the formatter idempotent
  // so Activity never renders noisy strings such as "[NETWORK] [NETWORK] ...".
  if (
    /^\[(permission|dns|tls|reality|transport|core|network|unknown)\]\s/i.test(
      message,
    )
  ) {
    return { ...entry, message };
  }
  const category = classifyDiagnostic(message);
  return { ...entry, message: `[${category.toUpperCase()}] ${message}` };
}
