import test from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import {
  consumeOneTimeNoncePersisted,
  revokeTokenId,
  signAccessToken,
  verifyAccessToken,
} from './jwt.ts';

const TEST_SECRET = 'test-signing-secret-with-sufficient-entropy-12345';

test('signAccessToken and verifyAccessToken round-trip valid claims', () => {
  const now = 1_700_000_000;
  const token = signAccessToken(
    { userId: '11111111-1111-4111-8111-111111111111', email: 'admin@flowmenu.ao', role: 'SUPER_ADMIN' },
    TEST_SECRET,
    3600,
    now,
  );

  const decoded = verifyAccessToken(token, TEST_SECRET, now + 60);
  assert.ok(decoded);
  assert.equal(decoded.email, 'admin@flowmenu.ao');
  assert.equal(decoded.role, 'SUPER_ADMIN');
});

test('verifyAccessToken rejects tampered, expired, and revoked tokens', () => {
  const now = 1_700_000_000;
  const token = signAccessToken(
    { userId: '11111111-1111-4111-8111-111111111111', email: 'chef@kandengue.ao', role: 'USER' },
    TEST_SECRET,
    600,
    now,
  );

  const tampered = `${token.slice(0, -3)}xxx`;
  assert.equal(verifyAccessToken(tampered, TEST_SECRET, now + 10), null);
  assert.equal(verifyAccessToken(token, 'wrong-secret', now + 10), null);
  assert.equal(verifyAccessToken(token, TEST_SECRET, now + 601), null);

  const decoded = verifyAccessToken(token, TEST_SECRET, now + 10);
  assert.ok(decoded);
  revokeTokenId(decoded.jti, decoded.exp);
  assert.equal(verifyAccessToken(token, TEST_SECRET, now + 10), null);
});

test('consumeOneTimeNoncePersisted allows first consumption and blocks replays and expired nonces', async () => {
  const now = Math.floor(Date.now() / 1000);
  const futureExp = now + 600;
  const key = `oauth-nonce:test-${now}-mem`;

  assert.equal(await consumeOneTimeNoncePersisted(key, now - 1, undefined, now), false);
  assert.equal(await consumeOneTimeNoncePersisted(key, futureExp, undefined, now), true);
  assert.equal(await consumeOneTimeNoncePersisted(key, futureExp, undefined, now + 1), false);

  const seen = new Set<string>();
  const dbKey = `oauth-nonce:test-${now}-db`;
  const mockPrisma = {
    $executeRaw: async () => 0,
    $queryRaw: async (_strings: TemplateStringsArray, value: string) => {
      if (seen.has(value)) {
        return [];
      }
      seen.add(value);
      return [{ jti: value }];
    },
  } as unknown as PrismaClient;

  assert.equal(await consumeOneTimeNoncePersisted(dbKey, futureExp, mockPrisma, now), true);
  assert.equal(await consumeOneTimeNoncePersisted(dbKey, futureExp, mockPrisma, now + 1), false);
});
