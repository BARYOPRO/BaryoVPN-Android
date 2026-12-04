const REDACTED = "[redacted]";

/** Hide profile URLs, credentials and network addresses before logs are displayed or copied. */
export function sanitizeDiagnosticMessage(message: string): string {
  return message
    .replace(/\bssconf:\/\/[^\s"'<>]+/gi, "ssconf://[redacted]")
    .replace(/\bss:\/\/[^\s"'<>]+/gi, "ss://[redacted]")
    .replace(
      /\b(password|secret|token|privatekey|publickey|uuid|authorization)\s*[=:]\s*[^,\s;]+/gi,
      (_match, key: string) => `${key}=${REDACTED}`,
    )
    .replace(/\bhttps?:\/\/[^\s"'<>]+/gi, "[URL redacted]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[IP redacted]")
    .replace(
      /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\b/gi,
      "[host redacted]",
    )
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      "[UUID redacted]",
    )
    .slice(0, 1000);
}

/** Convert common connection messages into concise, user-facing language. */
export function describeDiagnosticForUser(
  message: string,
  level: "info" | "warn" | "error",
): string {
  const value = message.toLowerCase();
  if (/(permission|consent|vpn approval|not granted)/.test(value))
    return "Approve Baryo VPN’s connection request in Android.";
  if (/(certificate|tls|ssl|handshake|secure connection)/.test(value))
    return "The secure connection could not be completed. Check your network and try again.";
  if (/(dns|resolver|lookup|nxdomain)/.test(value))
    return "The server address could not be found. Check your internet connection.";
  if (/(network changed|network restored|network recovery|rebind)/.test(value))
    return "Your internet connection changed. Checking the route again.";
  if (/(reconnect|recovery|retry|trying again)/.test(value))
    return "Trying to restore your connection.";
  if (
    /(timed? out|timeout|unreachable|refused|reset|no response|connect.*failed)/.test(
      value,
    )
  )
    return "The server did not respond. Check your internet or try again.";
  if (
    /(connection established|connected successfully|vpn connected)/.test(value)
  )
    return "Your connection is ready.";
  if (/(disconnected|connection stopped|vpn stopped)/.test(value))
    return "The connection has stopped.";
  if (/(traffic counters|traffic sample|data activity)/.test(value))
    return "Connected. Waiting for data activity.";
  if (/(profile|configuration|config|unsupported|invalid settings)/.test(value))
    return level === "error"
      ? "This profile needs attention. Check the imported connection details."
      : "Checking your connection settings.";
  if (level === "error")
    return "This step could not be completed. Try reconnecting.";
  if (level === "warn")
    return "This may affect the connection. Baryo VPN is checking.";
  return "Connection activity updated.";
}

export function formatDiagnosticTimestamp(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "--:--:--";
  try {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "--:--:--";
  }
}
