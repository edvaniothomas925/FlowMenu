import { randomUUID } from 'node:crypto';

const SENSITIVE_KEY_PATTERN =
  /(password|passcode|pinhash|pin_hash|^pin$|token|authorization|cookie|secret|apikey|api_key|database_url|databaseurl|iban|proofurl|proof_url)/i;

export function resolveRequestId(rawHeader: string | string[] | undefined): string {
  const candidate = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
  if (trimmed && /^[a-zA-Z0-9._-]{8,64}$/.test(trimmed)) {
    return trimmed;
  }
  return randomUUID();
}

export function sanitizeLogMessage(raw: unknown): string {
  const message = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : 'UNKNOWN_ERROR';
  return message
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .slice(0, 320);
}

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactSensitiveData(item, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = redactSensitiveData(entryValue, depth + 1);
    }
  }
  return out;
}

export interface ApiRequestLogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  event: 'api_request';
  requestId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  userId?: string;
}

export function buildApiLogRecord(input: {
  requestId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  userId?: string;
  now?: Date;
}): ApiRequestLogEntry {
  const level: ApiRequestLogEntry['level'] =
    input.status >= 500 ? 'error' : input.status >= 400 || input.durationMs >= 2500 ? 'warn' : 'info';

  return {
    timestamp: (input.now ?? new Date()).toISOString(),
    level,
    event: 'api_request',
    requestId: input.requestId,
    method: input.method,
    path: input.path,
    status: input.status,
    durationMs: Math.max(0, Math.round(input.durationMs)),
    ...(input.userId ? { userId: input.userId } : {}),
  };
}

export function logApiRequest(input: {
  requestId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  userId?: string;
}): void {
  if (process.env.NODE_ENV === 'test') {
    return;
  }
  const entry = buildApiLogRecord(input);
  const serialized = JSON.stringify(entry);
  if (entry.level === 'error') {
    console.error(serialized);
  } else if (entry.level === 'warn') {
    console.warn(serialized);
  } else {
    console.info(serialized);
  }
}

export function logServerError(
  scope: string,
  error: unknown,
  meta?: Record<string, unknown>,
): void {
  if (process.env.NODE_ENV === 'test') {
    return;
  }
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const payload = {
    timestamp: new Date().toISOString(),
    level: 'error',
    event: 'server_error',
    scope,
    ...(code ? { code } : {}),
    message: sanitizeLogMessage(error),
    ...(meta ? { meta: redactSensitiveData(meta) } : {}),
  };
  console.error(JSON.stringify(payload));
}
