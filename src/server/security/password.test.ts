import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from './password.ts';

test('hashPassword creates salted scrypt hash and verifies correctly', async () => {
  const hash1 = await hashPassword('SenhaForte2026!');
  const hash2 = await hashPassword('SenhaForte2026!');

  assert.notEqual(hash1, hash2);
  assert.ok(hash1.startsWith('scrypt:'));
  assert.equal(await verifyPassword('SenhaForte2026!', hash1), true);
  assert.equal(await verifyPassword('SenhaErrada2026!', hash1), false);
});

test('verifyPassword rejects malformed stored hashes safely', async () => {
  assert.equal(await verifyPassword('abc', 'plain-text'), false);
  assert.equal(await verifyPassword('abc', 'scrypt:onlysalt'), false);
  assert.equal(await verifyPassword('abc', 'scrypt:salt:zz'), false);
});
