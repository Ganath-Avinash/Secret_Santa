const REDACT = new Set([
  'receiver', 'receiverid', 'giver', 'giverid', 'address', 'phone', 'body', 'message', 'text',
  'proofdataurl', 'email', 'emails', 'to', 'reason', 'titles', 'ideas', 'wanttogive', 'displayname', 'name', 'assignments', 'pairs', 'authorization',
]);

/** Replaces the value of any sensitive key, at any depth (NFR-1). */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[deep]';
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = REDACT.has(k.toLowerCase()) ? '[redacted]' : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function log(level: 'info' | 'warn' | 'error', event: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ level, event, ...(redact(fields) as object) });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}
