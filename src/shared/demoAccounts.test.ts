import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesDemoAccountMembership } from './demoAccounts.ts';

test('restaurant demo quick login only accepts its exact restaurant and admin membership', () => {
  assert.equal(
    matchesDemoAccountMembership('START', [
      { role: 'RESTAURANT_ADMIN', restaurant: { slug: 'cafe-baia-marginal' } },
    ]),
    true,
  );

  assert.equal(
    matchesDemoAccountMembership('START', [
      { role: 'RESTAURANT_ADMIN', restaurant: { slug: 'another-restaurant' } },
    ]),
    false,
  );

  assert.equal(
    matchesDemoAccountMembership('START', [
      { role: 'STAFF', restaurant: { slug: 'cafe-baia-marginal' } },
    ]),
    false,
  );

  assert.equal(
    matchesDemoAccountMembership('START', [
      { role: 'RESTAURANT_ADMIN', restaurant: { slug: 'cafe-baia-marginal' } },
      { role: 'RESTAURANT_ADMIN', restaurant: { slug: 'another-restaurant' } },
    ]),
    false,
  );
});

test('customer demo quick login accepts no restaurant memberships only', () => {
  assert.equal(matchesDemoAccountMembership('CUSTOMER', []), true);
  assert.equal(
    matchesDemoAccountMembership('CUSTOMER', [
      { role: 'RESTAURANT_ADMIN', restaurant: { slug: 'cafe-baia-marginal' } },
    ]),
    false,
  );
});
