import type { AuthUser, RestaurantSummary } from '../types/auth.ts';
import type {
  CategoryRecord,
  CustomerOrderRecord,
  MenuRecord,
  OrderRecord,
  ProductRecord,
} from '../types/menu.ts';

export const OFFLINE_VAULT_VERSION = 1 as const;
export const OFFLINE_VAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const OFFLINE_PBKDF2_ITERATIONS = 210_000;
export const OFFLINE_MAX_FAILED_ATTEMPTS = 10;
export const OFFLINE_PIN_REGEX = /^\d{4,6}$/;

const DB_NAME = 'flowmenu-offline-auth';
const DB_VERSION = 1;
const STORE_NAME = 'vaults';
const PRIMARY_VAULT_KEY = 'primary';

export interface OfflineOperationalSnapshot {
  capturedAt: string;
  restaurants?: RestaurantSummary[];
  selectedRestaurantId?: string | null;
  menus?: MenuRecord[];
  categories?: CategoryRecord[];
  products?: ProductRecord[];
  orders?: OrderRecord[];
  customerOrders?: CustomerOrderRecord[];
}

export interface OfflineVaultSecretPayload {
  version: typeof OFFLINE_VAULT_VERSION;
  userId: string;
  user: AuthUser;
  enrolledAt: string;
  lastVerifiedAt: string;
  expiresAt: string;
  snapshot?: OfflineOperationalSnapshot;
}

export interface OfflineVaultPublicMeta {
  version: typeof OFFLINE_VAULT_VERSION;
  vaultId: string;
  userId: string;
  accountHintName: string;
  maskedEmail: string;
  accountRoleLabel: string;
  enrolledAt: string;
  lastVerifiedAt: string;
  expiresAt: string;
  failedAttempts: number;
  maxAttempts: number;
  lockedUntil: string | null;
  lastUnlockedAt: string | null;
}

export interface StoredOfflineVaultRecord {
  meta: OfflineVaultPublicMeta;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  iterations: number;
}

export interface OfflineVaultSummary extends OfflineVaultPublicMeta {
  isExpired: boolean;
  isLocked: boolean;
  retryAfterSec: number;
  remainingAttempts: number;
}

export type OfflineVaultUnlockResult =
  | {
      ok: true;
      payload: OfflineVaultSecretPayload;
      key: CryptoKey;
      updatedRecord: StoredOfflineVaultRecord;
    }
  | {
      ok: false;
      reason: 'INVALID_PIN' | 'LOCKED' | 'EXPIRED' | 'WIPED_MAX_ATTEMPTS' | 'CORRUPTED';
      message: string;
      remainingAttempts: number;
      retryAfterSec: number;
      updatedRecord?: StoredOfflineVaultRecord;
    };

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API não disponível neste navegador.');
  }
  return subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function maskEmailForHint(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) return '***';
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  if (!domain) return '***';
  const visible = local.length <= 2 ? local[0] ?? '*' : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

function resolveAccountRoleLabel(user: AuthUser): string {
  if (user.globalRole === 'SUPER_ADMIN') return 'Super Admin';
  if (user.memberships.length > 0) return 'Gestão de Restaurante';
  return 'Conta de Cliente';
}

function createVaultId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToBase64(bytes);
}

export function buildVaultAad(meta: Pick<OfflineVaultPublicMeta, 'version' | 'vaultId' | 'userId' | 'enrolledAt' | 'expiresAt'>): Uint8Array {
  return new TextEncoder().encode(
    `${meta.version}|${meta.vaultId}|${meta.userId}|${meta.enrolledAt}|${meta.expiresAt}`,
  );
}

export function isVaultExpired(
  meta: Pick<OfflineVaultPublicMeta, 'expiresAt'>,
  nowMs: number = Date.now(),
): boolean {
  const expiresMs = Date.parse(meta.expiresAt);
  return !Number.isFinite(expiresMs) || expiresMs <= nowMs;
}

export function evaluateLockoutState(
  meta: Pick<OfflineVaultPublicMeta, 'lockedUntil' | 'failedAttempts' | 'maxAttempts'>,
  nowMs: number = Date.now(),
): {
  isLocked: boolean;
  retryAfterSec: number;
  remainingAttempts: number;
} {
  const remainingAttempts = Math.max(0, meta.maxAttempts - meta.failedAttempts);
  if (!meta.lockedUntil) {
    return { isLocked: false, retryAfterSec: 0, remainingAttempts };
  }
  const lockedUntilMs = Date.parse(meta.lockedUntil);
  if (!Number.isFinite(lockedUntilMs) || lockedUntilMs <= nowMs) {
    return { isLocked: false, retryAfterSec: 0, remainingAttempts };
  }
  const retryAfterSec = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000));
  return { isLocked: true, retryAfterSec, remainingAttempts };
}

export function computeProgressiveLockoutDurationMs(failedAttempts: number): number {
  if (failedAttempts >= 9) return 5 * 60 * 1000;
  if (failedAttempts >= 7) return 2 * 60 * 1000;
  if (failedAttempts >= 5) return 30 * 1000;
  return 0;
}

export function toVaultSummary(
  meta: OfflineVaultPublicMeta,
  nowMs: number = Date.now(),
): OfflineVaultSummary {
  const expired = isVaultExpired(meta, nowMs);
  const lock = evaluateLockoutState(meta, nowMs);
  return {
    ...meta,
    isExpired: expired,
    isLocked: lock.isLocked,
    retryAfterSec: lock.retryAfterSec,
    remainingAttempts: lock.remainingAttempts,
  };
}

export async function deriveVaultKey(
  pin: string,
  salt: Uint8Array,
  iterations: number = OFFLINE_PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  if (!OFFLINE_PIN_REGEX.test(pin)) {
    throw new Error('O PIN offline deve conter entre 4 e 6 dígitos numéricos.');
  }
  const subtle = getSubtleCrypto();
  const pinKeyMaterial = await subtle.importKey(
    'raw',
    toArrayBuffer(new TextEncoder().encode(pin)),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    pinKeyMaterial,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function createEncryptedVaultEnvelope(params: {
  pin: string;
  user: AuthUser;
  snapshot?: OfflineOperationalSnapshot;
  nowMs?: number;
  ttlMs?: number;
  iterations?: number;
}): Promise<{ record: StoredOfflineVaultRecord; key: CryptoKey }> {
  const cleanPin = params.pin.trim();
  if (!OFFLINE_PIN_REGEX.test(cleanPin)) {
    throw new Error('O PIN offline deve conter entre 4 e 6 dígitos numéricos.');
  }

  const nowMs = params.nowMs ?? Date.now();
  const ttlMs = params.ttlMs ?? OFFLINE_VAULT_TTL_MS;
  const iterations = params.iterations ?? OFFLINE_PBKDF2_ITERATIONS;

  const enrolledAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttlMs).toISOString();
  const vaultId = createVaultId();

  const meta: OfflineVaultPublicMeta = {
    version: OFFLINE_VAULT_VERSION,
    vaultId,
    userId: params.user.id,
    accountHintName: params.user.name.trim() || 'Utilizador FlowMenu',
    maskedEmail: maskEmailForHint(params.user.email),
    accountRoleLabel: resolveAccountRoleLabel(params.user),
    enrolledAt,
    lastVerifiedAt: enrolledAt,
    expiresAt,
    failedAttempts: 0,
    maxAttempts: OFFLINE_MAX_FAILED_ATTEMPTS,
    lockedUntil: null,
    lastUnlockedAt: null,
  };

  const payload: OfflineVaultSecretPayload = {
    version: OFFLINE_VAULT_VERSION,
    userId: params.user.id,
    user: params.user,
    enrolledAt,
    lastVerifiedAt: enrolledAt,
    expiresAt,
    ...(params.snapshot ? { snapshot: params.snapshot } : {}),
  };

  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveVaultKey(cleanPin, salt, iterations);
  const subtle = getSubtleCrypto();
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertextBuffer = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(buildVaultAad(meta)),
    },
    key,
    toArrayBuffer(plaintext),
  );

  return {
    key,
    record: {
      meta,
      saltB64: bytesToBase64(salt),
      ivB64: bytesToBase64(iv),
      ciphertextB64: bytesToBase64(new Uint8Array(ciphertextBuffer)),
      iterations,
    },
  };
}

export async function reencryptVaultEnvelopeWithKey(params: {
  existingRecord: StoredOfflineVaultRecord;
  key: CryptoKey;
  user: AuthUser;
  snapshot?: OfflineOperationalSnapshot;
  nowMs?: number;
  extendExpiry?: boolean;
}): Promise<StoredOfflineVaultRecord> {
  const nowMs = params.nowMs ?? Date.now();
  const verifiedIso = new Date(nowMs).toISOString();

  // Note: AAD binds meta.expiresAt, so when updating with an existing key without changing vaultId/enrolledAt/expiresAt,
  // we preserve the exact AAD fields so future PIN unlocks remain valid and bound to the enrolled lifetime.
  const nextMeta: OfflineVaultPublicMeta = {
    ...params.existingRecord.meta,
    accountHintName: params.user.name.trim() || params.existingRecord.meta.accountHintName,
    maskedEmail: maskEmailForHint(params.user.email),
    accountRoleLabel: resolveAccountRoleLabel(params.user),
    lastVerifiedAt: verifiedIso,
  };

  const payload: OfflineVaultSecretPayload = {
    version: OFFLINE_VAULT_VERSION,
    userId: params.user.id,
    user: params.user,
    enrolledAt: nextMeta.enrolledAt,
    lastVerifiedAt: verifiedIso,
    expiresAt: nextMeta.expiresAt,
    ...(params.snapshot ? { snapshot: params.snapshot } : {}),
  };

  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const subtle = getSubtleCrypto();
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertextBuffer = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(buildVaultAad(nextMeta)),
    },
    params.key,
    toArrayBuffer(plaintext),
  );

  return {
    ...params.existingRecord,
    meta: nextMeta,
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(ciphertextBuffer)),
  };
}

export async function unlockEncryptedVaultEnvelope(params: {
  record: StoredOfflineVaultRecord;
  pin: string;
  nowMs?: number;
}): Promise<OfflineVaultUnlockResult> {
  const nowMs = params.nowMs ?? Date.now();
  const { record } = params;
  const { meta } = record;

  if (isVaultExpired(meta, nowMs)) {
    return {
      ok: false,
      reason: 'EXPIRED',
      message:
        'O acesso rápido offline expirou (limite de 7 dias). Ligue-se à internet e inicie sessão novamente.',
      remainingAttempts: 0,
      retryAfterSec: 0,
    };
  }

  const lockState = evaluateLockoutState(meta, nowMs);
  if (lockState.isLocked) {
    return {
      ok: false,
      reason: 'LOCKED',
      message: `Demasiadas tentativas falhadas. Aguarde ${lockState.retryAfterSec}s antes de tentar novamente.`,
      remainingAttempts: lockState.remainingAttempts,
      retryAfterSec: lockState.retryAfterSec,
    };
  }

  const cleanPin = params.pin.trim();
  if (!OFFLINE_PIN_REGEX.test(cleanPin)) {
    return {
      ok: false,
      reason: 'INVALID_PIN',
      message: 'Introduza um PIN numérico válido de 4 a 6 dígitos.',
      remainingAttempts: lockState.remainingAttempts,
      retryAfterSec: 0,
      updatedRecord: record,
    };
  }

  try {
    const salt = base64ToBytes(record.saltB64);
    const iv = base64ToBytes(record.ivB64);
    const ciphertext = base64ToBytes(record.ciphertextB64);
    const key = await deriveVaultKey(cleanPin, salt, record.iterations);
    const subtle = getSubtleCrypto();

    const plaintextBuffer = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(buildVaultAad(meta)),
      },
      key,
      toArrayBuffer(ciphertext),
    );

    const parsed = JSON.parse(
      new TextDecoder().decode(plaintextBuffer),
    ) as OfflineVaultSecretPayload;

    if (
      !parsed ||
      parsed.version !== OFFLINE_VAULT_VERSION ||
      parsed.userId !== meta.userId ||
      !parsed.user?.id ||
      Date.parse(parsed.expiresAt) <= nowMs
    ) {
      return {
        ok: false,
        reason: 'EXPIRED',
        message: 'Os dados offline expiraram ou são inválidos. Inicie sessão online.',
        remainingAttempts: 0,
        retryAfterSec: 0,
      };
    }

    const updatedRecord: StoredOfflineVaultRecord = {
      ...record,
      meta: {
        ...meta,
        failedAttempts: 0,
        lockedUntil: null,
        lastUnlockedAt: new Date(nowMs).toISOString(),
      },
    };

    return {
      ok: true,
      payload: parsed,
      key,
      updatedRecord,
    };
  } catch {
    const nextFailedAttempts = meta.failedAttempts + 1;
    if (nextFailedAttempts >= meta.maxAttempts) {
      return {
        ok: false,
        reason: 'WIPED_MAX_ATTEMPTS',
        message:
          'Limite de tentativas atingido. Por segurança, o acesso offline deste dispositivo foi apagado.',
        remainingAttempts: 0,
        retryAfterSec: 0,
      };
    }

    const lockDurationMs = computeProgressiveLockoutDurationMs(nextFailedAttempts);
    const lockedUntil = lockDurationMs > 0 ? new Date(nowMs + lockDurationMs).toISOString() : null;
    const retryAfterSec = lockDurationMs > 0 ? Math.ceil(lockDurationMs / 1000) : 0;
    const remainingAttempts = Math.max(0, meta.maxAttempts - nextFailedAttempts);

    const updatedRecord: StoredOfflineVaultRecord = {
      ...record,
      meta: {
        ...meta,
        failedAttempts: nextFailedAttempts,
        lockedUntil,
      },
    };

    const message =
      retryAfterSec > 0
        ? `PIN incorrecto. Bloqueio temporário de ${retryAfterSec}s activado (${remainingAttempts} ${
            remainingAttempts === 1 ? 'tentativa restante' : 'tentativas restantes'
          } antes de apagar o cofre).`
        : remainingAttempts === 1
          ? 'PIN incorrecto. Resta apenas 1 tentativa antes de apagar o acesso offline.'
          : `PIN incorrecto. Restam ${remainingAttempts} tentativas.`;

    return {
      ok: false,
      reason: 'INVALID_PIN',
      message,
      remainingAttempts,
      retryAfterSec,
      updatedRecord,
    };
  }
}

function openVaultDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste navegador.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Erro ao abrir cofre offline.'));
  });
}

async function idbGetRecord(): Promise<StoredOfflineVaultRecord | null> {
  if (typeof indexedDB === 'undefined') return null;
  const db = await openVaultDatabase();
  try {
    return await new Promise<StoredOfflineVaultRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(PRIMARY_VAULT_KEY);
      req.onsuccess = () => resolve((req.result as StoredOfflineVaultRecord | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Erro ao ler cofre offline.'));
    });
  } finally {
    db.close();
  }
}

async function idbPutRecord(record: StoredOfflineVaultRecord): Promise<void> {
  const db = await openVaultDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record, PRIMARY_VAULT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Erro ao guardar cofre offline.'));
    });
  } finally {
    db.close();
  }
}

async function idbDeleteRecord(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openVaultDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(PRIMARY_VAULT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Erro ao apagar cofre offline.'));
    });
  } finally {
    db.close();
  }
}

export async function getOfflineVaultSummary(): Promise<OfflineVaultSummary | null> {
  try {
    const record = await idbGetRecord();
    if (!record?.meta) return null;
    return toVaultSummary(record.meta);
  } catch {
    return null;
  }
}

export async function enrollOfflineVault(params: {
  pin: string;
  user: AuthUser;
  snapshot?: OfflineOperationalSnapshot;
}): Promise<{ summary: OfflineVaultSummary; key: CryptoKey }> {
  const { record, key } = await createEncryptedVaultEnvelope(params);
  await idbPutRecord(record);
  return {
    summary: toVaultSummary(record.meta),
    key,
  };
}

export async function unlockOfflineVault(pin: string): Promise<{
  result: OfflineVaultUnlockResult;
  summary: OfflineVaultSummary | null;
}> {
  const record = await idbGetRecord();
  if (!record) {
    return {
      result: {
        ok: false,
        reason: 'CORRUPTED',
        message: 'Nenhum acesso offline configurado neste dispositivo.',
        remainingAttempts: 0,
        retryAfterSec: 0,
      },
      summary: null,
    };
  }

  const result = await unlockEncryptedVaultEnvelope({ record, pin });
  if (result.ok) {
    await idbPutRecord(result.updatedRecord);
    return {
      result,
      summary: toVaultSummary(result.updatedRecord.meta),
    };
  }

  if (result.reason === 'WIPED_MAX_ATTEMPTS' || result.reason === 'EXPIRED') {
    await idbDeleteRecord().catch(() => {});
    return { result, summary: null };
  }

  if (result.updatedRecord) {
    await idbPutRecord(result.updatedRecord).catch(() => {});
    return {
      result,
      summary: toVaultSummary(result.updatedRecord.meta),
    };
  }

  return {
    result,
    summary: toVaultSummary(record.meta),
  };
}

export async function updateOfflineVaultSnapshot(params: {
  key: CryptoKey;
  user: AuthUser;
  snapshot: OfflineOperationalSnapshot;
}): Promise<OfflineVaultSummary | null> {
  try {
    const existing = await idbGetRecord();
    if (!existing || existing.meta.userId !== params.user.id) {
      return null;
    }
    const updated = await reencryptVaultEnvelopeWithKey({
      existingRecord: existing,
      key: params.key,
      user: params.user,
      snapshot: params.snapshot,
    });
    await idbPutRecord(updated);
    return toVaultSummary(updated.meta);
  } catch {
    return null;
  }
}

export async function clearOfflineVault(): Promise<void> {
  await idbDeleteRecord().catch(() => {});
}
