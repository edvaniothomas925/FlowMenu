import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePlanChecksum,
  isTestRestaurantSlug,
  isTestUserEmail,
  parseCsvArg,
  validateExecuteConfirmations,
} from '../../../scripts/cleanup-test-data.mjs';

test('cleanup identification matches only explicit test slugs/emails and protects real data', () => {
  assert.equal(isTestRestaurantSlug('test-flowmenu-marisqueira'), true);
  assert.equal(isTestRestaurantSlug('teste-flowmenu-piloto'), true);
  assert.equal(isTestRestaurantSlug('palacio-do-mar'), false);
  assert.equal(isTestRestaurantSlug('palacio-do-mar', [], true), true);
  assert.equal(isTestRestaurantSlug('meu-restaurante-real'), false);
  assert.equal(isTestRestaurantSlug('qa-custom', ['qa-custom']), true);

  assert.equal(isTestUserEmail('cliente1@teste.flowmenu.ao'), true);
  assert.equal(isTestUserEmail('demo.cliente@flowmenu.ao'), false);
  assert.equal(isTestUserEmail('demo.cliente@flowmenu.ao', [], true), true);
  assert.equal(isTestUserEmail('dono@restaurante-real.ao'), false);
  assert.equal(isTestUserEmail('extra@exemplo.ao', ['extra@exemplo.ao']), true);
});

test('parseCsvArg normalizes comma-separated values safely', () => {
  assert.deepEqual(
    parseCsvArg(['--slugs=Test-A, test-b ,test-a'], '--slugs'),
    ['test-a', 'test-b'],
  );
  assert.deepEqual(parseCsvArg([], '--emails'), []);
});

test('validateExecuteConfirmations fails closed without backup, target DB, and exact checksum', () => {
  const restaurantIds = ['11111111-1111-4111-8111-111111111111'];
  const userIds = ['22222222-2222-4222-8222-222222222222'];
  const checksum = computePlanChecksum(restaurantIds, userIds);

  assert.equal(
    validateExecuteConfirmations({ argv: [], dbName: 'neondb', restaurantIds: [], userIds: [] }).ok,
    false,
  );
  assert.equal(
    validateExecuteConfirmations({
      argv: ['--confirm-target=neondb', `--confirm-ids=${checksum}`],
      dbName: 'neondb',
      restaurantIds,
      userIds,
    }).ok,
    false,
  );
  assert.equal(
    validateExecuteConfirmations({
      argv: ['--confirm-backup=yes', '--confirm-target=outra_bd', `--confirm-ids=${checksum}`],
      dbName: 'neondb',
      restaurantIds,
      userIds,
    }).ok,
    false,
  );
  assert.equal(
    validateExecuteConfirmations({
      argv: ['--confirm-backup=yes', '--confirm-target=neondb', '--confirm-ids=deadbeef'],
      dbName: 'neondb',
      restaurantIds,
      userIds,
    }).ok,
    false,
  );
  assert.equal(
    validateExecuteConfirmations({
      argv: ['--confirm-backup=yes', '--confirm-target=neondb', `--confirm-ids=${checksum}`],
      dbName: 'neondb',
      restaurantIds,
      userIds,
    }).ok,
    true,
  );
});
