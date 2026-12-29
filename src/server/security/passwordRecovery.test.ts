import assert from 'node:assert/strict';
import test from 'node:test';
import { redactSensitiveData } from './logger.ts';
import {
  evaluateRecoveryRequestThrottle,
  generateRecoveryCode,
  hashRecoveryCode,
  hashRecoveryIp,
  isValidRecoveryCodeFormat,
  RECOVERY_CODE_LENGTH,
  RECOVERY_PURPOSE,
  verifyRecoveryCodeHash,
} from './passwordRecovery.ts';

test('generateRecoveryCode gera códigos numéricos CSPRNG de exactamente 8 dígitos', () => {
  const samples = new Set<string>();
  for (let i = 0; i < 50; i += 1) {
    const code = generateRecoveryCode();
    assert.equal(code.length, RECOVERY_CODE_LENGTH);
    assert.equal(isValidRecoveryCodeFormat(code), true);
    samples.add(code);
  }
  assert.ok(samples.size >= 45, 'os códigos devem ter elevada entropia e não repetir constantemente');
});

test('hashRecoveryCode e verifyRecoveryCodeHash vinculam estritamente código, utilizador e finalidade', () => {
  const secret = 'segredo-teste-com-mais-de-32-caracteres-xyz';
  const code = '04829173';
  const storedHash = hashRecoveryCode({
    code,
    userId: 'user-a',
    purpose: RECOVERY_PURPOSE,
    secret,
  });

  assert.notEqual(storedHash, code);
  assert.equal(storedHash.includes(code), false);
  assert.equal(storedHash.length, 64);

  // Válido para mesma conta e finalidade
  assert.equal(
    verifyRecoveryCodeHash({
      code: '0482 9173',
      userId: 'user-a',
      purpose: RECOVERY_PURPOSE,
      secret,
      storedHash,
    }),
    true,
  );

  // Inválido para outra conta
  assert.equal(
    verifyRecoveryCodeHash({
      code,
      userId: 'user-b',
      purpose: RECOVERY_PURPOSE,
      secret,
      storedHash,
    }),
    false,
  );

  // Inválido para outra finalidade (ex.: LOGIN ou ADMIN_ACCESS)
  assert.equal(
    verifyRecoveryCodeHash({
      code,
      userId: 'user-a',
      purpose: 'LOGIN_BYPASS',
      secret,
      storedHash,
    }),
    false,
  );

  // Inválido com outro segredo ou código errado
  assert.equal(
    verifyRecoveryCodeHash({
      code,
      userId: 'user-a',
      purpose: RECOVERY_PURPOSE,
      secret: 'outro-segredo-com-mais-de-32-caracteres-abc',
      storedHash,
    }),
    false,
  );
  assert.equal(
    verifyRecoveryCodeHash({
      code: '04829174',
      userId: 'user-a',
      purpose: RECOVERY_PURPOSE,
      secret,
      storedHash,
    }),
    false,
  );
  assert.equal(
    verifyRecoveryCodeHash({
      code: '1234',
      userId: 'user-a',
      purpose: RECOVERY_PURPOSE,
      secret,
      storedHash,
    }),
    false,
  );
});

test('evaluateRecoveryRequestThrottle aplica intervalo mínimo de 60s e limite de 3 pedidos por hora', () => {
  const now = new Date('2026-12-23T12:00:00.000Z');

  assert.deepEqual(
    evaluateRecoveryRequestThrottle({ recentRequestTimestamps: [], now }),
    { allowed: true },
  );

  // 30s atrás -> bloqueado por COOLDOWN
  assert.deepEqual(
    evaluateRecoveryRequestThrottle({
      recentRequestTimestamps: [new Date(now.getTime() - 30 * 1000)],
      now,
    }),
    { allowed: false, reason: 'COOLDOWN' },
  );

  // 2 pedidos dentro da hora, último há 10 min -> permitido
  assert.deepEqual(
    evaluateRecoveryRequestThrottle({
      recentRequestTimestamps: [
        new Date(now.getTime() - 10 * 60 * 1000),
        new Date(now.getTime() - 25 * 60 * 1000),
      ],
      now,
    }),
    { allowed: true },
  );

  // 3 pedidos na última hora -> bloqueado por HOURLY_LIMIT
  assert.deepEqual(
    evaluateRecoveryRequestThrottle({
      recentRequestTimestamps: [
        new Date(now.getTime() - 10 * 60 * 1000),
        new Date(now.getTime() - 25 * 60 * 1000),
        new Date(now.getTime() - 50 * 60 * 1000),
      ],
      now,
    }),
    { allowed: false, reason: 'HOURLY_LIMIT' },
  );
});

test('hashRecoveryIp devolve hash SHA-256 determinístico e logger redige recoveryCode', () => {
  const h1 = hashRecoveryIp('197.216.10.25');
  assert.ok(h1 && h1.length === 64 && !h1.includes('197.216'));
  assert.equal(hashRecoveryIp('   '), null);

  const redacted = redactSensitiveData({
    recoveryCode: '84729103',
    recovery_code: '12345678',
    status: 'APPROVED',
  }) as Record<string, unknown>;
  assert.equal(redacted.recoveryCode, '[REDACTED]');
  assert.equal(redacted.recovery_code, '[REDACTED]');
  assert.equal(redacted.status, 'APPROVED');
});
