import test from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { attachAdminAndEnsureActiveDemoPlan, shouldRunDemoSeed } from './seedDemoPlans.ts';

const params = {
  restaurantSlug: 'cafe-baia-marginal',
  adminEmail: 'demo.cafebaia@flowmenu.ao',
  adminName: 'Demo Owner',
  adminPhone: '+244900000000',
  adminPassword: 'not-used-in-this-test',
  plan: 'START' as const,
  setupFeeKz: '15000.00',
  monthlyFeeKz: '3000.00',
  now: new Date('2026-12-30T00:00:00.000Z'),
  expiresAt: new Date('2027-01-29T23:59:59.999Z'),
};

test('demo seed never attaches an administrator to an existing restaurant', async () => {
  const calls: string[] = [];
  const prisma = {
    restaurant: {
      findUnique: async (args: { where: { slug: string } }) => {
        calls.push(`restaurant.findUnique:${args.where.slug}`);
        return { id: 'existing-restaurant-id' };
      },
    },
    user: {
      findUnique: async () => {
        calls.push('user.findUnique');
        return null;
      },
      create: async () => {
        calls.push('user.create');
        throw new Error('must not create a demo owner for an existing restaurant');
      },
    },
    membership: {
      upsert: async () => {
        calls.push('membership.upsert');
        throw new Error('must not create or promote a membership');
      },
    },
    subscription: {
      update: async () => {
        calls.push('subscription.update');
        throw new Error('must not rewrite an existing subscription');
      },
      create: async () => {
        calls.push('subscription.create');
        throw new Error('must not create a subscription for an existing restaurant');
      },
    },
  } as unknown as PrismaClient;

  const occupied = await attachAdminAndEnsureActiveDemoPlan(prisma, params);

  assert.equal(occupied, true);
  assert.deepEqual(calls, ['restaurant.findUnique:cafe-baia-marginal']);
});

test('demo seed allows the caller to create a demo restaurant when the slug is free', async () => {
  const prisma = {
    restaurant: {
      findUnique: async () => null,
    },
  } as unknown as PrismaClient;

  const occupied = await attachAdminAndEnsureActiveDemoPlan(prisma, params);

  assert.equal(occupied, false);
});


test('demo fixture is aborted if any well-known demo restaurant slug already exists', () => {
  assert.equal(shouldRunDemoSeed([]), true);
  assert.equal(shouldRunDemoSeed(['cafe-baia-marginal']), false);
  assert.equal(shouldRunDemoSeed(['palacio-do-mar']), false);
  assert.equal(shouldRunDemoSeed(['unrelated-live-restaurant']), true);
});
