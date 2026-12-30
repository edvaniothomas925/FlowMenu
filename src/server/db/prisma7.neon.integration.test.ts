import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Prisma } from '../../generated/prisma/client.ts';
import { disconnectPrismaClient, getPrismaClient, probeDatabaseConnection } from './prisma.ts';
import { createRestaurantWithQuotaGuard } from '../services/restaurantQuota.ts';

interface StagingGateState {
  checked: boolean;
  ready: boolean;
  reason: string;
}

const gateState: StagingGateState = {
  checked: false,
  ready: false,
  reason: 'Suite de integração Neon Staging não inicializada.',
};

async function ensureStagingGate(): Promise<StagingGateState> {
  if (gateState.checked) {
    return gateState;
  }

  gateState.checked = true;

  if ((process.env.RUN_NEON_STAGING_TESTS || '').trim().toLowerCase() !== 'true') {
    gateState.ready = false;
    gateState.reason =
      'Testes reais em Neon Staging desactivados por omissão (defina RUN_NEON_STAGING_TESTS="true" e variáveis de identidade de Staging).';
    return gateState;
  }

  if ((process.env.FLOWMENU_TARGET_ENV || '').trim().toLowerCase() !== 'staging') {
    gateState.ready = false;
    gateState.reason =
      'Bloqueio fail-closed: FLOWMENU_TARGET_ENV deve ser exactamente "staging" para executar testes de escrita.';
    return gateState;
  }

  if (
    (process.env.VERCEL_ENV || '').trim().toLowerCase() === 'production' ||
    process.env.VERCEL === '1'
  ) {
    gateState.ready = false;
    gateState.reason =
      'Bloqueio fail-closed: suite de escrita Staging não pode correr em runtime Vercel/Production.';
    return gateState;
  }

  if (
    !(process.env.PRODUCTION_NEON_HOST || '').trim() ||
    !(process.env.EXPECTED_NEON_HOST || '').trim() ||
    !(process.env.EXPECTED_DB_NAME || '').trim()
  ) {
    gateState.ready = false;
    gateState.reason =
      'Bloqueio fail-closed: PRODUCTION_NEON_HOST, EXPECTED_NEON_HOST e EXPECTED_DB_NAME são obrigatórios.';
    return gateState;
  }

  try {
    const { verifyDatabaseTargetIdentity } = await import('../../../scripts/vercel-db-sync.mjs');
    const verification = await verifyDatabaseTargetIdentity(process.env);
    if (!verification.verified || verification.targetEnv !== 'staging') {
      gateState.ready = false;
      gateState.reason =
        'Bloqueio fail-closed: identidade da base de dados de Staging não confirmada.';
      return gateState;
    }

    gateState.ready = true;
    gateState.reason = 'Identidade da branch Neon Staging verificada.';
    return gateState;
  } catch (error: unknown) {
    gateState.ready = false;
    gateState.reason =
      error instanceof Error
        ? `Bloqueio fail-closed: ${error.message}`
        : 'Bloqueio fail-closed ao verificar identidade da base de dados.';
    return gateState;
  }
}

const runToken = `p7_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
const createdUserIds: string[] = [];
const createdRestaurantIds: string[] = [];
const createdRevokedJtis: string[] = [];

test.after(async () => {
  if (!gateState.ready) {
    await disconnectPrismaClient();
    return;
  }

  try {
    const prisma = getPrismaClient();
    if (createdRevokedJtis.length > 0) {
      await prisma.revokedToken.deleteMany({
        where: { jti: { in: createdRevokedJtis } },
      });
    }
    if (createdRestaurantIds.length > 0) {
      await prisma.restaurant.deleteMany({
        where: { id: { in: createdRestaurantIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
  } finally {
    await disconnectPrismaClient();
  }
});

test('Prisma 7 + Neon Staging: probeDatabaseConnection verifies all 28 tables', async (t) => {
  const gate = await ensureStagingGate();
  if (!gate.ready) {
    t.skip(gate.reason);
    return;
  }

  const probe = await probeDatabaseConnection();
  assert.equal(probe.configured, true);
  assert.equal(probe.state, 'connected');
  assert.equal(probe.expectedTableCount, 28);
  assert.equal(probe.tableCount, 28);
  assert.equal(probe.schemaReady, true);
});

test('Prisma 7 + Neon Staging: CRUD, Decimal, Json/DbNull, and auth session tables work end-to-end', async (t) => {
  const gate = await ensureStagingGate();
  if (!gate.ready) {
    t.skip(gate.reason);
    return;
  }

  const prisma = getPrismaClient();

  const user = await prisma.user.create({
    data: {
      name: `Teste Prisma7 ${runToken}`,
      email: `${runToken}_crud@flowmenu.test`,
      globalRole: 'USER',
    },
  });
  createdUserIds.push(user.id);

  const restaurant = await prisma.restaurant.create({
    data: {
      name: `Restaurante ${runToken}`,
      slug: `${runToken}-crud`,
      status: 'ACTIVE',
      menus: {
        create: { title: 'Cardápio Principal', isPublished: true },
      },
      theme: { create: {} },
      settings: { create: { city: 'Luanda', loyaltyEnabled: true, loyaltyTargetOrders: 8 } },
    },
    include: { menus: true },
  });
  createdRestaurantIds.push(restaurant.id);

  await prisma.membership.create({
    data: {
      userId: user.id,
      restaurantId: restaurant.id,
      role: 'RESTAURANT_ADMIN',
    },
  });

  const category = await prisma.category.create({
    data: {
      restaurantId: restaurant.id,
      menuId: restaurant.menus[0].id,
      name: 'Grelhados',
    },
  });

  const product = await prisma.product.create({
    data: {
      restaurantId: restaurant.id,
      categoryId: category.id,
      name: 'Mufete Especial',
      priceKz: '8500.50',
      promoPriceKz: '7200.25',
      optionsJson: [
        {
          id: 'opt-1',
          name: 'Molho',
          choices: [{ id: 'ch-1', label: 'Gindungo', priceDeltaKz: 500 }],
        },
      ],
    },
  });

  assert.equal(Number(product.priceKz), 8500.5);
  assert.equal(Number(product.promoPriceKz), 7200.25);
  assert.ok(Array.isArray(product.optionsJson));

  const clearedProduct = await prisma.product.update({
    where: { id: product.id },
    data: { optionsJson: Prisma.DbNull },
  });
  assert.equal(clearedProduct.optionsJson, null);

  // Multi-tenant isolation check on real PostgreSQL
  const isolatedTenant = await prisma.restaurant.create({
    data: {
      name: `Tenant B ${runToken}`,
      slug: `${runToken}-tenant-b`,
      status: 'ACTIVE',
    },
  });
  createdRestaurantIds.push(isolatedTenant.id);

  const crossTenantProduct = await prisma.product.findFirst({
    where: { id: product.id, restaurantId: isolatedTenant.id },
  });
  assert.equal(crossTenantProduct, null);

  const crossTenantUpdate = await prisma.product.updateMany({
    where: { id: product.id, restaurantId: isolatedTenant.id },
    data: { name: 'Cross-Tenant Tamper' },
  });
  assert.equal(crossTenantUpdate.count, 0);

  const jti = `jti_${runToken}`;
  createdRevokedJtis.push(jti);
  await prisma.revokedToken.create({
    data: { jti, expiresAt: new Date(Date.now() + 3600_000) },
  });

  const session = await prisma.userSession.create({
    data: {
      userId: user.id,
      tokenHash: crypto.createHash('sha256').update(`sess_${runToken}`).digest('hex'),
      expiresAt: new Date(Date.now() + 3600_000),
    },
  });

  const resetToken = await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: crypto.createHash('sha256').update(`rst_${runToken}`).digest('hex'),
      expiresAt: new Date(Date.now() + 1800_000),
    },
  });

  assert.ok(session.id);
  assert.ok(resetToken.id);
});

test('Prisma 7 + Neon Staging: SELECT ... FOR UPDATE serializes concurrent restaurant quota creation', async (t) => {
  const gate = await ensureStagingGate();
  if (!gate.ready) {
    t.skip(gate.reason);
    return;
  }

  const prisma = getPrismaClient();

  const owner = await prisma.user.create({
    data: {
      name: `Quota Owner ${runToken}`,
      email: `${runToken}_quota@flowmenu.test`,
      globalRole: 'USER',
    },
  });
  createdUserIds.push(owner.id);

  // Create 2 PRO restaurants (PRO limit is 3), then race 2 concurrent creations:
  // SELECT ... FOR UPDATE on users must allow at most 1 success and block the 2nd.
  const first = await createRestaurantWithQuotaGuard({
    prisma,
    auth: { userId: owner.id, globalRole: 'USER' },
    data: { name: `Quota 1 ${runToken}`, slug: `${runToken}-q1` },
  });
  assert.equal(first.ok, true);
  if (first.ok) createdRestaurantIds.push(first.restaurant.id);

  const second = await createRestaurantWithQuotaGuard({
    prisma,
    auth: { userId: owner.id, globalRole: 'USER' },
    data: { name: `Quota 2 ${runToken}`, slug: `${runToken}-q2` },
  });
  assert.equal(second.ok, true);
  if (second.ok) createdRestaurantIds.push(second.restaurant.id);

  const [raceA, raceB] = await Promise.all([
    createRestaurantWithQuotaGuard({
      prisma,
      auth: { userId: owner.id, globalRole: 'USER' },
      data: { name: `Quota 3A ${runToken}`, slug: `${runToken}-q3a` },
    }),
    createRestaurantWithQuotaGuard({
      prisma,
      auth: { userId: owner.id, globalRole: 'USER' },
      data: { name: `Quota 3B ${runToken}`, slug: `${runToken}-q3b` },
    }),
  ]);

  if (raceA.ok) createdRestaurantIds.push(raceA.restaurant.id);
  if (raceB.ok) createdRestaurantIds.push(raceB.restaurant.id);

  const successes = [raceA, raceB].filter((item) => item.ok);
  const rejections = [raceA, raceB].filter((item) => !item.ok);

  assert.equal(successes.length, 1);
  assert.equal(rejections.length, 1);
  if (!rejections[0].ok) {
    assert.equal(rejections[0].status, 403);
    assert.equal(rejections[0].body.error, 'PLAN_UPGRADE_REQUIRED');
  }
});

test('Prisma 7 + Neon Staging: pg_advisory_xact_lock, CAS updateMany, SetNull/Cascade, and pool reconnect', async (t) => {
  const gate = await ensureStagingGate();
  if (!gate.ready) {
    t.skip(gate.reason);
    return;
  }

  const prisma = getPrismaClient();

  const customer = await prisma.user.create({
    data: {
      name: `Cliente ${runToken}`,
      email: `${runToken}_cust@flowmenu.test`,
      globalRole: 'USER',
    },
  });
  createdUserIds.push(customer.id);

  const restaurant = await prisma.restaurant.create({
    data: {
      name: `Casa ${runToken}`,
      slug: `${runToken}-cas`,
      status: 'ACTIVE',
      menus: { create: { title: 'Menu', isPublished: true } },
      subscriptions: {
        create: {
          plan: 'PRO',
          status: 'ACTIVE',
          billingCycle: 'MONTHLY',
          setupFeeKz: '0.00',
          monthlyFeeKz: '35000.00',
        },
      },
    },
    include: { menus: true, subscriptions: true },
  });
  createdRestaurantIds.push(restaurant.id);

  const category = await prisma.category.create({
    data: {
      restaurantId: restaurant.id,
      menuId: restaurant.menus[0].id,
      name: 'Bebidas',
    },
  });

  const product = await prisma.product.create({
    data: {
      restaurantId: restaurant.id,
      categoryId: category.id,
      name: 'Sumo Natural',
      priceKz: '1500.00',
    },
  });

  const lockToken = `p7-order:${restaurant.id}:${runToken}`;
  const orderNumber = `ORD-${runToken.slice(-6).toUpperCase()}`;

  const placeOrderLocked = () =>
    prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockToken}))`;
      const existing = await tx.order.findFirst({
        where: { restaurantId: restaurant.id, orderNumber },
        select: { id: true },
      });
      if (existing) {
        return { deduplicated: true, orderId: existing.id };
      }

      const created = await tx.order.create({
        data: {
          restaurantId: restaurant.id,
          customerUserId: customer.id,
          orderNumber,
          customerName: customer.name,
          totalKz: '3000.00',
          status: 'PENDING',
          items: {
            create: {
              productId: product.id,
              productName: product.name,
              unitPriceKz: '1500.00',
              quantity: 2,
              subtotalKz: '3000.00',
            },
          },
        },
        select: { id: true },
      });
      return { deduplicated: false, orderId: created.id };
    });

  const [orderRaceA, orderRaceB] = await Promise.all([placeOrderLocked(), placeOrderLocked()]);
  assert.equal(orderRaceA.orderId, orderRaceB.orderId);
  assert.equal(
    [orderRaceA.deduplicated, orderRaceB.deduplicated].filter(Boolean).length,
    1,
  );

  // Loyalty CAS updateMany race
  const loyalty = await prisma.loyaltyCard.create({
    data: {
      userId: customer.id,
      restaurantId: restaurant.id,
      stampsCount: 8,
    },
  });

  const redeemLoyalty = () =>
    prisma.$transaction((tx) =>
      tx.loyaltyCard.updateMany({
        where: { id: loyalty.id, restaurantId: restaurant.id, stampsCount: { gte: 8 } },
        data: { stampsCount: { decrement: 8 }, redeemedCount: { increment: 1 } },
      }),
    );

  const [redeemA, redeemB] = await Promise.all([redeemLoyalty(), redeemLoyalty()]);
  assert.equal(redeemA.count + redeemB.count, 1);

  // RenewalRequest approval + Payment creation race
  const sub = restaurant.subscriptions[0];
  const renewal = await prisma.renewalRequest.create({
    data: {
      restaurantId: restaurant.id,
      subscriptionId: sub.id,
      plan: 'PRO',
      billingCycle: 'MONTHLY',
      amountKz: '35000.00',
      reference: `REF-${runToken}`,
      status: 'PENDING',
    },
  });

  const approveRenewal = () =>
    prisma.$transaction(async (tx) => {
      const claim = await tx.renewalRequest.updateMany({
        where: { id: renewal.id, status: 'PENDING' },
        data: { status: 'APPROVED', reviewedAt: new Date() },
      });
      if (claim.count === 0) return false;

      await tx.payment.create({
        data: {
          restaurantId: restaurant.id,
          subscriptionId: sub.id,
          amountKz: '35000.00',
          method: 'TRANSFERENCIA',
          reference: `REF-${runToken}`,
        },
      });
      return true;
    });

  const [approveA, approveB] = await Promise.all([approveRenewal(), approveRenewal()]);
  assert.equal([approveA, approveB].filter(Boolean).length, 1);

  const paymentCount = await prisma.payment.count({
    where: { subscriptionId: sub.id },
  });
  assert.equal(paymentCount, 1);

  // Referential integrity: deleting Product sets OrderItem.productId to null (SetNull)
  await prisma.product.delete({ where: { id: product.id } });
  const survivingItems = await prisma.orderItem.findMany({
    where: { orderId: orderRaceA.orderId },
    select: { productId: true, productName: true },
  });
  assert.equal(survivingItems.length, 1);
  assert.equal(survivingItems[0].productId, null);

  // Pool disconnect + reconnect recovery
  await prisma.$disconnect();
  const reconnectedCount = await prisma.order.count({
    where: { id: orderRaceA.orderId },
  });
  assert.equal(reconnectedCount, 1);
});
