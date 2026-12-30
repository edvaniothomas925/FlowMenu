import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OFFLINE_MAX_FAILED_ATTEMPTS,
  OFFLINE_VAULT_TTL_MS,
  createEncryptedVaultEnvelope,
  maskEmailForHint,
  reencryptVaultEnvelopeWithKey,
  unlockEncryptedVaultEnvelope,
} from './offlineAuthVault.ts';
import type { AuthUser } from '../types/auth.ts';

const SAMPLE_USER: AuthUser = {
  id: 'user_kwanza_01',
  name: 'Mateus Kiala',
  email: 'demo.kwanzagrill@flowmenu.ao',
  phone: '+244 923 444 555',
  globalRole: 'USER',
  authProvider: 'LOCAL',
  onboardingCompleted: true,
  hasPin: false,
  memberships: [
    {
      id: 'mem_01',
      restaurantId: 'rest_kwanza_01',
      role: 'RESTAURANT_ADMIN',
      canManageOrders: true,
      canManageAvailability: true,
      restaurant: {
        id: 'rest_kwanza_01',
        name: 'Kwanza Grill & Sabores',
        slug: 'kwanza-grill-sabores',
        status: 'ACTIVE',
      },
    },
  ],
};

// Use lower iterations inside unit tests to keep test suite fast while testing identical AES-GCM + PBKDF2 pipeline.
const TEST_ITERATIONS = 10_000;

test('maskEmailForHint masks local part without exposing full email', () => {
  assert.equal(maskEmailForHint('demo.kwanzagrill@flowmenu.ao'), 'de***@flowmenu.ao');
  assert.equal(maskEmailForHint('a@flow.ao'), 'a***@flow.ao');
});

test('createEncryptedVaultEnvelope encrypts user & snapshot opaquely and unlocks with valid PIN', async () => {
  const nowMs = Date.parse('2026-12-02T10:00:00.000Z');
  const { record, key } = await createEncryptedVaultEnvelope({
    pin: '4826',
    user: SAMPLE_USER,
    snapshot: {
      capturedAt: '2026-12-02T10:00:00.000Z',
      selectedRestaurantId: 'rest_kwanza_01',
      restaurants: [
        {
          id: 'rest_kwanza_01',
          name: 'Kwanza Grill & Sabores',
          slug: 'kwanza-grill-sabores',
          description: 'Grelhados angolanos',
          status: 'ACTIVE',
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-02T10:00:00.000Z',
          settings: null,
          myMembership: {
            id: 'mem_01',
            role: 'RESTAURANT_ADMIN',
            canManageOrders: true,
            canManageAvailability: true,
          },
        },
      ],
    },
    nowMs,
    iterations: TEST_ITERATIONS,
  });

  // Ensure sensitive data is NOT present in plaintext inside ciphertext or metadata
  const serialized = JSON.stringify(record);
  assert.equal(serialized.includes('demo.kwanzagrill@flowmenu.ao'), false);
  assert.equal(serialized.includes('Kwanza Grill & Sabores'), false);
  assert.equal(serialized.includes('4826'), false);
  assert.equal(record.meta.maskedEmail, 'de***@flowmenu.ao');
  assert.ok(key);

  const unlocked = await unlockEncryptedVaultEnvelope({
    record,
    pin: '4826',
    nowMs: nowMs + 60_000,
  });

  assert.equal(unlocked.ok, true);
  if (unlocked.ok) {
    assert.equal(unlocked.payload.user.email, SAMPLE_USER.email);
    assert.equal(unlocked.payload.snapshot?.restaurants?.[0]?.name, 'Kwanza Grill & Sabores');
    assert.equal(unlocked.updatedRecord.meta.failedAttempts, 0);
  }
});

test('unlockEncryptedVaultEnvelope rejects wrong PIN, detects metadata tampering, enforces progressive lockout and wipes at max attempts', async () => {
  const baseNow = Date.parse('2026-12-02T10:00:00.000Z');
  const { record } = await createEncryptedVaultEnvelope({
    pin: '9051',
    user: SAMPLE_USER,
    nowMs: baseNow,
    iterations: TEST_ITERATIONS,
  });

  // Tampering with expiresAt in metadata breaks AES-GCM AAD authentication
  const tamperedRecord = {
    ...record,
    meta: {
      ...record.meta,
      expiresAt: '2099-01-01T00:00:00.000Z',
    },
  };
  const tamperedUnlock = await unlockEncryptedVaultEnvelope({
    record: tamperedRecord,
    pin: '9051',
    nowMs: baseNow + 1000,
  });
  assert.equal(tamperedUnlock.ok, false);

  // Brute-force progression across wrong PIN attempts
  let current = record;
  let now = baseNow + 1000;

  for (let attempt = 1; attempt <= OFFLINE_MAX_FAILED_ATTEMPTS; attempt += 1) {
    const res = await unlockEncryptedVaultEnvelope({
      record: current,
      pin: '0000',
      nowMs: now,
    });

    assert.equal(res.ok, false);
    if (attempt < OFFLINE_MAX_FAILED_ATTEMPTS) {
      assert.equal(res.reason, 'INVALID_PIN');
      assert.equal(res.remainingAttempts, OFFLINE_MAX_FAILED_ATTEMPTS - attempt);
      assert.ok(res.updatedRecord);
      current = res.updatedRecord;

      // On 5th failure -> 30s lockout must block immediate next try
      if (attempt === 5) {
        assert.equal(res.retryAfterSec, 30);
        const lockedAttempt = await unlockEncryptedVaultEnvelope({
          record: current,
          pin: '9051',
          nowMs: now + 5_000,
        });
        assert.equal(lockedAttempt.ok, false);
        if (!lockedAttempt.ok) {
          assert.equal(lockedAttempt.reason, 'LOCKED');
        }
      }

      // Advance past any lockout before next failure test
      now += (res.retryAfterSec + 1) * 1000;
    } else {
      assert.equal(res.reason, 'WIPED_MAX_ATTEMPTS');
      assert.equal(res.remainingAttempts, 0);
    }
  }
});

test('unlockEncryptedVaultEnvelope rejects expired vault after 7-day TTL', async () => {
  const baseNow = Date.parse('2026-12-02T10:00:00.000Z');
  const { record } = await createEncryptedVaultEnvelope({
    pin: '1357',
    user: SAMPLE_USER,
    nowMs: baseNow,
    iterations: TEST_ITERATIONS,
  });

  const expiredRes = await unlockEncryptedVaultEnvelope({
    record,
    pin: '1357',
    nowMs: baseNow + OFFLINE_VAULT_TTL_MS + 1000,
  });

  assert.equal(expiredRes.ok, false);
  if (!expiredRes.ok) {
    assert.equal(expiredRes.reason, 'EXPIRED');
  }
});

test('reencryptVaultEnvelopeWithKey refreshes encrypted snapshot without re-entering PIN', async () => {
  const baseNow = Date.parse('2026-12-02T10:00:00.000Z');
  const { record, key } = await createEncryptedVaultEnvelope({
    pin: '2468',
    user: SAMPLE_USER,
    nowMs: baseNow,
    iterations: TEST_ITERATIONS,
  });

  const updated = await reencryptVaultEnvelopeWithKey({
    existingRecord: record,
    key,
    user: { ...SAMPLE_USER, name: 'Mateus Kiala Actualizado' },
    snapshot: {
      capturedAt: '2026-12-02T11:00:00.000Z',
      customerOrders: [],
    },
    nowMs: baseNow + 3600_000,
  });

  const unlocked = await unlockEncryptedVaultEnvelope({
    record: updated,
    pin: '2468',
    nowMs: baseNow + 3605_000,
  });

  assert.equal(unlocked.ok, true);
  if (unlocked.ok) {
    assert.equal(unlocked.payload.user.name, 'Mateus Kiala Actualizado');
    assert.equal(unlocked.payload.snapshot?.capturedAt, '2026-12-02T11:00:00.000Z');
  }
});
