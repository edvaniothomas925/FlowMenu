import { randomUUID } from 'node:crypto';

export type ServerLogLevel = 'silent' | 'error' | 'warn' | 'info' | 'debug';

const LOG_LEVEL_PRIORITY: Record<ServerLogLevel, number> = {
  silent: 0,
  error: 1,
  warn: 2,
  info: 3,
  debug: 4,
};

const SENSITIVE_KEY_PATTERN =
  /(password|passcode|pinhash|pin_hash|^pin$|token|authorization|cookie|secret|apikey|api_key|database_url|databaseurl|direct_url|directurl|iban|proofurl|proof_url|email|phone|whatsapp|multicaixa|address|referencepoint|reference_point|jwt|session|jti|credential|privatekey|private_key|clientsecret|client_secret|nif|bi|otp|verificationcode|verification_code|signature|salt|hash|^ip$|reseturl|reset_url|redirecturi|redirect_uri|tokenhash|token_hash|passwordhash|password_hash|useragent|user_agent|remoteaddress|remote_address|headers|set-cookie|setcookie|x-forwarded-for|customername|customer_name|deliveryaddress|delivery_address|actoremail|actor_email|targetemail|target_email|contactname|contact_name|contactphone|contact_phone|idtoken|id_token|access_token|refresh_token|stack|sql|query)/i;

export function resolveServerLogLevel(
  rawEnv: Record<string, string | undefined> = process.env,
): ServerLogLevel {
  if (rawEnv.NODE_ENV === 'test') {
    return 'silent';
  }
  const configured = (rawEnv.FLOWMENU_LOG_LEVEL ?? rawEnv.LOG_LEVEL ?? '').trim().toLowerCase();
  if (
    configured === 'silent' ||
    configured === 'error' ||
    configured === 'warn' ||
    configured === 'info' ||
    configured === 'debug'
  ) {
    return configured;
  }
  // Por omissão, emitir apenas avisos e erros (evita inundação de logs em pedidos 2xx/3xx).
  return 'warn';
}

export function shouldLogAtLevel(
  target: Exclude<ServerLogLevel, 'silent' | 'debug'>,
  rawEnv: Record<string, string | undefined> = process.env,
): boolean {
  const active = resolveServerLogLevel(rawEnv);
  return LOG_LEVEL_PRIORITY[active] >= LOG_LEVEL_PRIORITY[target];
}

export function resolveRequestId(rawHeader: string | string[] | undefined): string {
  const candidate = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
  if (trimmed && /^[a-zA-Z0-9._-]{8,64}$/.test(trimmed)) {
    return trimmed;
  }
  return randomUUID();
}

export function sanitizeLogMessage(raw: unknown): string {
  const message =
    raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : 'UNKNOWN_ERROR';

  return message
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(
      /Invalid\s+`?prisma\.[^`]+`?\s+invocation\s+in\s+[^\s]+[\s\S]*?(?=(?:Code:\s*`?[A-Z0-9]+`?|The\s+(?:column|table|relation)|Unique constraint|Foreign key constraint|$))/gi,
      'Prisma invocation failed · ',
    )
    .replace(/\bat\s+[^\s(]+\s+\([^)]+\)/g, '')
    .replace(/(?:\/(?:app|Users|home|var|srv|opt|etc|tmp|usr)\/[^\s:'")]+|[A-Za-z]:\\[^\s:'")]+)/g, '[PATH_REDACTED]')
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]')
    .replace(/(?:mysql|mariadb|mongodb(?:\+srv)?|redis(?:s)?):\/\/[^\s'"]+/gi, 'db://[REDACTED]')
    .replace(/cloudinary:\/\/[^\s'"]+/gi, 'cloudinary://[REDACTED]')
    .replace(/(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, '$1[CREDENTIALS_REDACTED]@')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[JWT_REDACTED]')
    .replace(/\b(?:AIza[0-9A-Za-z_-]{20,}|re_[0-9A-Za-z_-]{16,}|sk-[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,}|AKIA[0-9A-Z]{16})\b/g, '[KEY_REDACTED]')
    .replace(
      /([?&](?:token|access_token|refresh_token|id_token|secret|password|pin|key|api_key|apikey|signature|sig|code)=)[^&\s'"]+/gi,
      '$1[REDACTED]',
    )
    .replace(
      /("(?:password|passcode|pin_hash|pinHash|pin|jwt_secret|secret|token|refreshToken|accessToken|idToken|authorization|cookie|api_key|apiKey|client_secret|database_url|direct_url|iban|email|phone|whatsapp|address)"\s*:\s*)"[^"]*"/gi,
      '$1"[REDACTED]"',
    )
    .replace(
      /(\b(?:password|passcode|pin_hash|pinHash|pin|jwt_secret|secret|token|authorization|cookie|api_key|apiKey|client_secret|database_url|direct_url|iban)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      '$1[REDACTED]',
    )
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL_REDACTED]')
    .replace(/\bAO\d{2}[A-Z0-9]{15,25}\b/gi, '[IBAN_REDACTED]')
    .replace(/(?<!\w)\+244[\s.-]?\d{3}[\s.-]?\d{3}[\s.-]?\d{3}\b/g, '[PHONE_REDACTED]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP_REDACTED]')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 220);
}

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return sanitizeLogMessage(value);
  }
  if (typeof value !== 'object') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeLogMessage(value),
    };
  }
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
    path: sanitizeLogMessage(input.path),
    status: input.status,
    durationMs: Math.max(0, Math.round(input.durationMs)),
    ...(input.userId ? { userId: input.userId } : {}),
  };
}

export function shouldEmitApiRequestLog(
  entry: Pick<ApiRequestLogEntry, 'level' | 'status' | 'path'>,
  rawEnv: Record<string, string | undefined> = process.env,
): boolean {
  if (!shouldLogAtLevel(entry.level, rawEnv)) {
    return false;
  }
  // Evitar ruído em verificações passivas de sessão quando o visitante ainda não iniciou sessão
  if (
    entry.level === 'warn' &&
    entry.status === 401 &&
    (entry.path === '/api/auth/me' || entry.path === '/api/auth/refresh') &&
    resolveServerLogLevel(rawEnv) !== 'debug'
  ) {
    return false;
  }
  return true;
}

export function logApiRequest(input: {
  requestId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  userId?: string;
}): void {
  const entry = buildApiLogRecord(input);
  if (!shouldEmitApiRequestLog(entry)) {
    return;
  }
  const serialized = JSON.stringify(entry);
  if (entry.level === 'error') {
    console.error(serialized);
  } else if (entry.level === 'warn') {
    console.warn(serialized);
  } else {
    console.info(serialized);
  }
}

export function logServerInfo(
  scope: string,
  message: string,
  meta?: Record<string, unknown>,
): void {
  if (!shouldLogAtLevel('info')) {
    return;
  }
  const payload = {
    timestamp: new Date().toISOString(),
    level: 'info',
    event: 'server_info',
    scope,
    message: sanitizeLogMessage(message),
    ...(meta ? { meta: redactSensitiveData(meta) } : {}),
  };
  console.info(JSON.stringify(payload));
}

export function logServerWarn(
  scope: string,
  errorOrMessage: unknown,
  meta?: Record<string, unknown>,
): void {
  if (!shouldLogAtLevel('warn')) {
    return;
  }
  const payload = {
    timestamp: new Date().toISOString(),
    level: 'warn',
    event: 'server_warn',
    scope,
    message: sanitizeLogMessage(errorOrMessage),
    ...(meta ? { meta: redactSensitiveData(meta) } : {}),
  };
  console.warn(JSON.stringify(payload));
}

export function logServerError(
  scope: string,
  error: unknown,
  meta?: Record<string, unknown>,
): void {
  if (!shouldLogAtLevel('error')) {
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
    ...(code ? { code: sanitizeLogMessage(code) } : {}),
    message: sanitizeLogMessage(error),
    ...(meta ? { meta: redactSensitiveData(meta) } : {}),
  };
  console.error(JSON.stringify(payload));
}
