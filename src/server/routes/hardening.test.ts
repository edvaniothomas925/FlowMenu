import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import type { RequestHandler } from 'express';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { createAuthRouter } from './auth.routes.ts';
import { createCustomerRouter } from './customer.routes.ts';
import { createOrdersRouter } from './orders.routes.ts';
import { createPublicRouter } from './public.routes.ts';
import { createRestaurantsRouter } from './restaurants.routes.ts';
import { ensureAuthSchemaOnce } from '../db/authSchemaSync.ts';
import { ensureCustomerExperienceSchemaOnce } from '../db/customerSchemaSync.ts';
import { ensureRestaurantPaymentColumnsOnce } from '../db/paymentSchemaSync.ts';
import type { GlobalRole, RestaurantRole, RestaurantStatus } from '../../types/auth.ts';
import type { BillingCycleId, PlanTierId, SubscriptionStatusId } from '../../shared/health.ts';

function createAsyncRowLockManager() {
  const locks = new Map<string, Promise<void>>();
  const acquiredKeys: string[] = [];

  async function acquire(key: string): Promise<() => void> {
    while (locks.has(key)) {
      await locks.get(key);
    }
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    locks.set(key, gate);
    acquiredKeys.push(key);
    return () => {
      locks.delete(key);
      release();
    };
  }

  return { acquire, acquiredKeys };
}

test('Runtime schema DDL helpers skip raw SQL in production, test, and Vercel environments', async () => {
  let rawCalls = 0;
  const mockPrisma = {
    $queryRaw: async () => {
      rawCalls += 1;
      return [];
    },
    $executeRawUnsafe: async () => {
      rawCalls += 1;
      return 0;
    },
  } as unknown as PrismaClient;

  const prevNodeEnv = process.env.NODE_ENV;
  const prevVercel = process.env.VERCEL;

  try {
    process.env.NODE_ENV = 'test';
    delete process.env.VERCEL;
    await ensureAuthSchemaOnce(mockPrisma);
    await ensureCustomerExperienceSchemaOnce(mockPrisma);
    await ensureRestaurantPaymentColumnsOnce(mockPrisma);

    process.env.NODE_ENV = 'production';
    await ensureAuthSchemaOnce(mockPrisma);
    await ensureCustomerExperienceSchemaOnce(mockPrisma);
    await ensureRestaurantPaymentColumnsOnce(mockPrisma);

    process.env.NODE_ENV = 'development';
    process.env.VERCEL = '1';
    await ensureAuthSchemaOnce(mockPrisma);
    await ensureCustomerExperienceSchemaOnce(mockPrisma);
    await ensureRestaurantPaymentColumnsOnce(mockPrisma);

    assert.equal(rawCalls, 0);
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;

    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
  }
});

test('PATCH /api/orders/:id/status returns 409 ORDER_STATUS_CONFLICT on concurrent status change or cancellation without awarding loyalty twice', async () => {
  const ORDER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const REST_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const ADMIN_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const CUST_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

  let orderStatus = 'CONFIRMED';
  let loyaltyAwarded = false;
  let loyaltyStamps = 0;
  let simulateCancelDuringTx = true;
  const notifications: Array<{ status: string; title: string }> = [];

  const mockPrisma = {
    restaurant: {
      findUnique: async () => ({
        id: REST_ID,
        status: 'ACTIVE',
        subscriptions: [
          {
            id: 'sub-1',
            plan: 'PRO' as PlanTierId,
            status: 'ACTIVE' as SubscriptionStatusId,
            monthlyFeeKz: '25000.00',
            startsAt: new Date('2026-12-01T00:00:00Z'),
            expiresAt: new Date('2026-12-30T23:59:59Z'),
          },
        ],
      }),
    },
    subscription: {
      findFirst: async () => ({
        id: 'sub-1',
        plan: 'PRO' as PlanTierId,
        status: 'ACTIVE' as SubscriptionStatusId,
        billingCycle: 'MONTHLY' as BillingCycleId,
        startsAt: new Date('2026-12-01T00:00:00Z'),
        expiresAt: new Date('2026-12-30T23:59:59Z'),
      }),
      updateMany: async () => ({ count: 0 }),
    },
    order: {
      findUnique: async () => ({
        id: ORDER_ID,
        restaurantId: REST_ID,
        customerUserId: CUST_ID,
        orderNumber: 'FM-20261209-RACE01',
        status: orderStatus,
        loyaltyAwarded,
        restaurant: {
          name: 'Tasca Luanda',
          slug: 'tasca-luanda',
          settings: {
            loyaltyEnabled: true,
            loyaltyTargetOrders: 8,
            loyaltyRewardText: 'Sumo grátis',
          },
        },
      }),
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      if (simulateCancelDuringTx) {
        orderStatus = 'CANCELLED';
        simulateCancelDuringTx = false;
      }
      const tx = {
        order: {
          updateMany: async ({
            where,
            data,
          }: {
            where: { status?: string; loyaltyAwarded?: boolean };
            data: { status?: string; loyaltyAwarded?: boolean };
          }) => {
            if (where.status && where.status !== orderStatus) return { count: 0 };
            if (where.loyaltyAwarded !== undefined && where.loyaltyAwarded !== loyaltyAwarded) {
              return { count: 0 };
            }
            if (data.status) orderStatus = data.status;
            if (data.loyaltyAwarded !== undefined) loyaltyAwarded = data.loyaltyAwarded;
            return { count: 1 };
          },
          findUniqueOrThrow: async () => ({
            id: ORDER_ID,
            restaurantId: REST_ID,
            customerUserId: CUST_ID,
            orderNumber: 'FM-20261209-RACE01',
            customerName: 'Cliente Teste',
            customerPhone: null,
            deliveryAddress: null,
            tableLabel: 'Mesa 2',
            fulfillmentType: 'MESA',
            deliveryFeeKz: '0.00',
            notes: null,
            totalKz: '5000.00',
            status: orderStatus,
            sentViaWhatsapp: true,
            loyaltyAwarded,
            loyaltyRewardRedeemed: false,
            createdAt: new Date(),
            updatedAt: new Date(),
            items: [],
          }),
        },
        loyaltyCard: {
          upsert: async () => {
            loyaltyStamps += 1;
            return { stampsCount: loyaltyStamps };
          },
        },
        orderNotification: {
          create: async ({ data }: { data: { status: string; title: string } }) => {
            notifications.push(data);
            return {
              id: 'notif-1',
              userId: CUST_ID,
              orderId: ORDER_ID,
              restaurantId: REST_ID,
              status: data.status,
              title: data.title,
              message: 'msg',
              isRead: false,
              createdAt: new Date(),
            };
          },
        },
      };
      return fn(tx);
    },
  } as unknown as PrismaClient;

  const authMw: RequestHandler = (req, _res, next) => {
    (req as unknown as { auth: unknown }).auth = {
      userId: ADMIN_ID,
      name: 'Admin',
      email: 'admin@flowmenu.ao',
      phone: null,
      globalRole: 'USER',
      authProvider: 'LOCAL',
      onboardingCompleted: true,
      hasPin: true,
      tokenJti: 'jti-1',
      tokenExp: Math.floor(Date.now() / 1000) + 3600,
      memberships: [
        {
          id: 'mem-1',
          restaurantId: REST_ID,
          role: 'RESTAURANT_ADMIN',
          canManageOrders: true,
          canManageAvailability: true,
        },
      ],
    };
    next();
  };

  const app = express();
  app.use(express.json());
  app.use('/api/orders', createOrdersRouter({ getPrisma: () => mockPrisma, authMiddleware: authMw }));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Race against concurrent cancellation -> 409 conflict, 0 loyalty stamps awarded
    const conflictRes = await fetch(`${baseUrl}/api/orders/${ORDER_ID}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'COMPLETED' }),
    });
    assert.equal(conflictRes.status, 409);
    const conflictBody = (await conflictRes.json()) as { error: string };
    assert.equal(conflictBody.error, 'ORDER_STATUS_CONFLICT');
    assert.equal(orderStatus, 'CANCELLED');
    assert.equal(loyaltyStamps, 0);
    assert.equal(notifications.length, 0);

    // 2. Normal CONFIRMED -> COMPLETED succeeds once and awards 1 stamp
    orderStatus = 'CONFIRMED';
    const okRes = await fetch(`${baseUrl}/api/orders/${ORDER_ID}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'COMPLETED' }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(orderStatus, 'COMPLETED');
    assert.equal(loyaltyStamps, 1);
    assert.equal(notifications.length, 1);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('POST /api/restaurants/:id/memberships serializes concurrency via row lock and restricts billing/renewal history from STAFF', async () => {
  const REST_ID = '11111111-1111-4111-8111-111111111111';
  const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
  const STAFF_ID = '33333333-3333-4333-8333-333333333333';
  const CANDIDATE_A = '44444444-4444-4444-8444-444444444444';
  const CANDIDATE_B = '55555555-5555-4555-8555-555555555555';
  const CANDIDATE_C = '66666666-6666-4666-8666-666666666666';

  const rowLockMgr = createAsyncRowLockManager();
  const users = new Map<
    string,
    { id: string; name: string; email: string; globalRole: GlobalRole; isActive: boolean }
  >([
    [ADMIN_ID, { id: ADMIN_ID, name: 'Admin', email: 'admin@flowmenu.ao', globalRole: 'USER', isActive: true }],
    [STAFF_ID, { id: STAFF_ID, name: 'Staff', email: 'staff@flowmenu.ao', globalRole: 'USER', isActive: true }],
    [CANDIDATE_A, { id: CANDIDATE_A, name: 'A', email: 'a@flowmenu.ao', globalRole: 'USER', isActive: true }],
    [CANDIDATE_B, { id: CANDIDATE_B, name: 'B', email: 'b@flowmenu.ao', globalRole: 'USER', isActive: true }],
    [CANDIDATE_C, { id: CANDIDATE_C, name: 'C', email: 'c@flowmenu.ao', globalRole: 'USER', isActive: true }],
  ]);

  // PRO allows maxTeamMembers = 3; seed 2 existing members so only 1 slot remains
  const memberships: Array<{
    id: string;
    userId: string;
    restaurantId: string;
    role: RestaurantRole;
    canManageOrders: boolean;
    canManageAvailability: boolean;
    createdAt: Date;
  }> = [
    {
      id: 'm-1',
      userId: ADMIN_ID,
      restaurantId: REST_ID,
      role: 'RESTAURANT_ADMIN',
      canManageOrders: true,
      canManageAvailability: true,
      createdAt: new Date(),
    },
    {
      id: 'm-2',
      userId: STAFF_ID,
      restaurantId: REST_ID,
      role: 'STAFF',
      canManageOrders: true,
      canManageAvailability: true,
      createdAt: new Date(),
    },
  ];

  const mockPrisma = {
    user: {
      findUnique: async ({ where }: { where: { email?: string; id?: string } }) => {
        if (where.id) return users.get(where.id) ?? null;
        if (where.email) {
          return Array.from(users.values()).find((u) => u.email === where.email) ?? null;
        }
        return null;
      },
    },
    restaurant: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === REST_ID
          ? {
              id: REST_ID,
              name: 'Rest Pro',
              slug: 'rest-pro',
              status: 'ACTIVE' as RestaurantStatus,
              subscriptions: [
                {
                  id: 'sub-pro',
                  plan: 'PRO' as PlanTierId,
                  status: 'ACTIVE' as SubscriptionStatusId,
                  monthlyFeeKz: '25000.00',
                  startsAt: new Date('2026-12-01T00:00:00Z'),
                  expiresAt: new Date('2026-12-30T23:59:59Z'),
                },
              ],
            }
          : null,
    },
    subscription: {
      findFirst: async () => ({
        id: 'sub-pro',
        plan: 'PRO' as PlanTierId,
        status: 'ACTIVE' as SubscriptionStatusId,
        billingCycle: 'MONTHLY' as BillingCycleId,
        setupFeeKz: '0.00',
        monthlyFeeKz: '25000.00',
        startsAt: new Date('2026-12-01T00:00:00Z'),
        expiresAt: new Date('2026-12-30T23:59:59Z'),
        notes: 'Nota privada admin',
        createdAt: new Date(),
        payments: [
          {
            id: 'pay-1',
            amountKz: '25000.00',
            method: 'MULTICAIXA_EXPRESS',
            reference: 'MCX-SECRET-999',
            paidAt: new Date(),
          },
        ],
      }),
      updateMany: async () => ({ count: 0 }),
    },
    renewalRequest: {
      findMany: async () => [
        {
          id: 'rr-1',
          plan: 'PRO',
          billingCycle: 'MONTHLY',
          amountKz: '25000.00',
          method: 'MULTICAIXA_EXPRESS',
          reference: 'MCX-PROOF-123',
          proofUrl: 'https://res.cloudinary.com/demo/image/upload/proof.jpg',
          notes: null,
          status: 'PENDING',
          reviewedAt: null,
          createdAt: new Date(),
        },
      ],
    },
    membership: {
      count: async () => memberships.length,
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      let release: (() => void) | undefined;
      const tx = {
        $queryRaw: async (_strings: TemplateStringsArray, ...vals: unknown[]) => {
          release = await rowLockMgr.acquire(String(vals[0] ?? REST_ID));
          return [{ id: REST_ID }];
        },
        membership: {
          findUnique: async ({
            where,
          }: {
            where: { userId_restaurantId: { userId: string; restaurantId: string } };
          }) =>
            memberships.find(
              (m) =>
                m.userId === where.userId_restaurantId.userId &&
                m.restaurantId === where.userId_restaurantId.restaurantId,
            ) ?? null,
          count: async () => {
            await new Promise((r) => setTimeout(r, 10));
            return memberships.length;
          },
          create: async ({
            data,
          }: {
            data: {
              userId: string;
              restaurantId: string;
              role: RestaurantRole;
              canManageOrders: boolean;
              canManageAvailability: boolean;
            };
          }) => {
            const rec = {
              id: `m-${memberships.length + 1}`,
              ...data,
              createdAt: new Date(),
            };
            memberships.push(rec);
            const u = users.get(data.userId)!;
            return { ...rec, user: u };
          },
        },
        restaurant: {
          findUnique: async () => ({ name: 'Rest Pro', slug: 'rest-pro' }),
        },
      };
      try {
        return await fn(tx);
      } finally {
        release?.();
      }
    },
  } as unknown as PrismaClient;

  const authMw: RequestHandler = (req, res, next) => {
    const uid = String(req.headers['x-test-user-id'] ?? '');
    const u = users.get(uid);
    if (!u) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    (req as unknown as { auth: unknown }).auth = {
      userId: u.id,
      name: u.name,
      email: u.email,
      phone: null,
      globalRole: u.globalRole,
      authProvider: 'LOCAL',
      onboardingCompleted: true,
      hasPin: true,
      tokenJti: `jti-${u.id}`,
      tokenExp: Math.floor(Date.now() / 1000) + 3600,
      memberships: memberships.filter((m) => m.userId === u.id),
    };
    next();
  };

  const app = express();
  app.use(express.json());
  app.use(
    '/api/restaurants',
    createRestaurantsRouter({
      getPrisma: () => mockPrisma,
      authMiddleware: authMw,
      syncExpired: async () => 0,
      ensurePaymentCols: async () => {},
      disableCreateLimiter: true,
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. STAFF cannot view renewal requests (proofs/references)
    const staffRenewals = await fetch(`${baseUrl}/api/restaurants/${REST_ID}/renewal-requests`, {
      headers: { 'x-test-user-id': STAFF_ID },
    });
    assert.equal(staffRenewals.status, 403);

    // 2. RESTAURANT_ADMIN can view renewal requests
    const adminRenewals = await fetch(`${baseUrl}/api/restaurants/${REST_ID}/renewal-requests`, {
      headers: { 'x-test-user-id': ADMIN_ID },
    });
    assert.equal(adminRenewals.status, 200);

    // 3. STAFF receives redacted subscription payments/notes/billingInfo
    const staffSubRes = await fetch(`${baseUrl}/api/restaurants/${REST_ID}/subscription`, {
      headers: { 'x-test-user-id': STAFF_ID },
    });
    assert.equal(staffSubRes.status, 200);
    const staffSubBody = (await staffSubRes.json()) as {
      subscription: { notes: string | null; payments: unknown[] };
      billingInfo: { configured: boolean };
    };
    assert.equal(staffSubBody.subscription.notes, null);
    assert.equal(staffSubBody.subscription.payments.length, 0);
    assert.equal(staffSubBody.billingInfo.configured, false);

    // 4. ADMIN receives full payment history
    const adminSubRes = await fetch(`${baseUrl}/api/restaurants/${REST_ID}/subscription`, {
      headers: { 'x-test-user-id': ADMIN_ID },
    });
    assert.equal(adminSubRes.status, 200);
    const adminSubBody = (await adminSubRes.json()) as {
      subscription: { notes: string | null; payments: unknown[] };
    };
    assert.equal(adminSubBody.subscription.notes, 'Nota privada admin');
    assert.equal(adminSubBody.subscription.payments.length, 1);

    // 5. Concurrent POST /memberships at 2/3 used allows strictly 1 creation
    const results = await Promise.all([
      fetch(`${baseUrl}/api/restaurants/${REST_ID}/memberships`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user-id': ADMIN_ID },
        body: JSON.stringify({ email: 'a@flowmenu.ao', role: 'STAFF' }),
      }),
      fetch(`${baseUrl}/api/restaurants/${REST_ID}/memberships`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user-id': ADMIN_ID },
        body: JSON.stringify({ email: 'b@flowmenu.ao', role: 'STAFF' }),
      }),
      fetch(`${baseUrl}/api/restaurants/${REST_ID}/memberships`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user-id': ADMIN_ID },
        body: JSON.stringify({ email: 'c@flowmenu.ao', role: 'STAFF' }),
      }),
    ]);

    const statuses = results.map((r) => r.status).sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 403, 403]);
    assert.equal(memberships.length, 3);
    assert.equal(rowLockMgr.acquiredKeys.filter((k) => k === REST_ID).length, 3);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('POST /api/public/orders/:slug prevents duplicate orders on retries/double-submit and checks paused state inside transaction', async () => {
  const REST_ID = '77777777-7777-4777-8777-777777777777';
  const PROD_ID = '88888888-8888-4888-8888-888888888888';

  const rowLockMgr = createAsyncRowLockManager();
  let isOpenNow = true;
  const createdOrders: Array<{
    id: string;
    restaurantId: string;
    customerUserId: string | null;
    orderNumber: string;
    customerName: string;
    customerPhone: string | null;
    fulfillmentType: string;
    tableLabel: string | null;
    deliveryFeeKz: string;
    deliveryAddress: string | null;
    notes: string | null;
    totalKz: string;
    status: string;
    sentViaWhatsapp: boolean;
    loyaltyRewardRedeemed: boolean;
    createdAt: Date;
    items: Array<{
      id: string;
      productId: string;
      productName: string;
      selectedOptionsSummary: string | null;
      selectedOptionIds: unknown;
      unitPriceKz: string;
      quantity: number;
      subtotalKz: string;
    }>;
  }> = [];

  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  const mockPrisma = {
    restaurant: {
      findUnique: async () => ({
        id: REST_ID,
        name: 'Tasca Luanda',
        status: 'ACTIVE',
        settings: {
          whatsappNumber: '+244923000000',
          acceptsDelivery: true,
          deliveryFeeKz: '1000.00',
          isOpenNow,
        },
        menus: [{ id: 'menu-1' }],
        subscriptions: [
          {
            id: 'sub-1',
            plan: 'PRO' as PlanTierId,
            status: 'ACTIVE' as SubscriptionStatusId,
            monthlyFeeKz: '25000.00',
            startsAt: new Date('2026-12-01T00:00:00Z'),
            expiresAt: new Date('2026-12-30T23:59:59Z'),
          },
        ],
      }),
    },
    subscription: {
      findFirst: async () => ({
        id: 'sub-1',
        plan: 'PRO' as PlanTierId,
        status: 'ACTIVE' as SubscriptionStatusId,
        billingCycle: 'MONTHLY' as BillingCycleId,
        startsAt: new Date('2026-12-01T00:00:00Z'),
        expiresAt: new Date('2026-12-30T23:59:59Z'),
      }),
      updateMany: async () => ({ count: 0 }),
    },
    product: {
      findMany: async () => [
        {
          id: PROD_ID,
          name: 'Mufete Especial',
          priceKz: '8500.00',
          promoPriceKz: null,
          optionsJson: null,
        },
      ],
    },
    membership: {
      findMany: async () => [],
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      let release: (() => void) | undefined;
      const tx = {
        $executeRaw: async (_strings: TemplateStringsArray, ...vals: unknown[]) => {
          release = await rowLockMgr.acquire(String(vals[0] ?? 'pubord'));
          return 0;
        },
        restaurantSettings: {
          findUnique: async () => ({ isOpenNow }),
        },
        order: {
          findFirst: async ({ where }: { where: { id?: string } }) =>
            createdOrders.find((o) => o.id === where.id) ?? null,
          findMany: async ({
            where,
          }: {
            where: {
              customerName: string;
              fulfillmentType: string;
              totalKz: string;
            };
          }) =>
            createdOrders.filter(
              (o) =>
                o.customerName === where.customerName &&
                o.fulfillmentType === where.fulfillmentType &&
                o.totalKz === where.totalKz,
            ),
          create: async ({
            data,
          }: {
            data: {
              restaurantId: string;
              customerUserId: string | null;
              orderNumber: string;
              customerName: string;
              customerPhone: string | null;
              fulfillmentType: string;
              tableLabel: string | null;
              deliveryFeeKz: string;
              deliveryAddress: string | null;
              notes: string | null;
              totalKz: string;
              status: string;
              sentViaWhatsapp: boolean;
              loyaltyRewardRedeemed: boolean;
              items: {
                create: Array<{
                  productId: string;
                  productName: string;
                  selectedOptionsSummary: string | null;
                  selectedOptionIds?: string[];
                  unitPriceKz: string;
                  quantity: number;
                  subtotalKz: string;
                }>;
              };
            };
          }) => {
            await new Promise((r) => setTimeout(r, 15));
            const created = {
              id: `ord-${createdOrders.length + 1}`,
              restaurantId: data.restaurantId,
              customerUserId: data.customerUserId,
              orderNumber: data.orderNumber,
              customerName: data.customerName,
              customerPhone: data.customerPhone,
              fulfillmentType: data.fulfillmentType,
              tableLabel: data.tableLabel,
              deliveryFeeKz: data.deliveryFeeKz,
              deliveryAddress: data.deliveryAddress,
              notes: data.notes,
              totalKz: data.totalKz,
              status: data.status,
              sentViaWhatsapp: data.sentViaWhatsapp,
              loyaltyRewardRedeemed: data.loyaltyRewardRedeemed,
              createdAt: new Date(),
              items: data.items.create.map((it, idx) => ({
                id: `item-${idx + 1}`,
                productId: it.productId,
                productName: it.productName,
                selectedOptionsSummary: it.selectedOptionsSummary,
                selectedOptionIds: it.selectedOptionIds ?? null,
                unitPriceKz: it.unitPriceKz,
                quantity: it.quantity,
                subtotalKz: it.subtotalKz,
              })),
            };
            createdOrders.push(created);
            return created;
          },
        },
      };
      try {
        return await fn(tx);
      } finally {
        release?.();
      }
    },
  } as unknown as PrismaClient;

  const app = express();
  app.use(express.json());
  app.use(
    '/api/public',
    createPublicRouter({
      getPrisma: () => mockPrisma,
      isDatabaseConfigured: () => true,
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Concurrent double-submit with identical X-Idempotency-Key creates only 1 order
    const payloadA = {
      customerName: 'Ana Maria',
      customerPhone: '+244923111222',
      fulfillmentType: 'RETIRADA',
      items: [{ productId: PROD_ID, quantity: 2 }],
    };

    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/public/orders/tasca-luanda`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': 'idem-key-0001',
        },
        body: JSON.stringify(payloadA),
      }),
      fetch(`${baseUrl}/api/public/orders/tasca-luanda`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': 'idem-key-0001',
        },
        body: JSON.stringify(payloadA),
      }),
    ]);

    const b1 = (await r1.json()) as { order: { id: string }; deduplicated?: boolean };
    const b2 = (await r2.json()) as { order: { id: string }; deduplicated?: boolean };
    assert.deepEqual([r1.status, r2.status].sort((a, b) => a - b), [200, 201]);
    assert.equal(b1.order.id, b2.order.id);
    assert.equal(createdOrders.length, 1);

    // 1b. Reusing the same active X-Idempotency-Key with a DIFFERENT payload returns 409 IDEMPOTENCY_KEY_REUSE
    const reusedDifferentPayloadRes = await fetch(`${baseUrl}/api/public/orders/tasca-luanda`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Idempotency-Key': 'idem-key-0001',
      },
      body: JSON.stringify({
        ...payloadA,
        items: [{ productId: PROD_ID, quantity: 3 }],
      }),
    });
    assert.equal(reusedDifferentPayloadRes.status, 409);
    assert.equal(
      ((await reusedDifferentPayloadRes.json()) as { error: string }).error,
      'IDEMPOTENCY_KEY_REUSE',
    );
    assert.equal(createdOrders.length, 1);

    // 2. Concurrent double-tap WITHOUT header still deduplicates within short window
    const payloadB = {
      customerName: 'João Pedro',
      fulfillmentType: 'RETIRADA',
      items: [{ productId: PROD_ID, quantity: 1 }],
    };
    const [r3, r4] = await Promise.all([
      fetch(`${baseUrl}/api/public/orders/tasca-luanda`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadB),
      }),
      fetch(`${baseUrl}/api/public/orders/tasca-luanda`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadB),
      }),
    ]);
    const b3 = (await r3.json()) as { order: { id: string } };
    const b4 = (await r4.json()) as { order: { id: string } };
    assert.deepEqual([r3.status, r4.status].sort((a, b) => a - b), [200, 201]);
    assert.equal(b3.order.id, b4.order.id);
    assert.equal(createdOrders.length, 2);

    // 3. Paused restaurant rejects new orders inside transaction with 409 RESTAURANT_PAUSED
    isOpenNow = false;
    const pausedRes = await fetch(`${baseUrl}/api/public/orders/tasca-luanda`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Idempotency-Key': 'idem-key-paused',
      },
      body: JSON.stringify({
        customerName: 'Carlos',
        fulfillmentType: 'RETIRADA',
        items: [{ productId: PROD_ID, quantity: 1 }],
      }),
    });
    assert.equal(pausedRes.status, 409);
    assert.equal(((await pausedRes.json()) as { error: string }).error, 'RESTAURANT_PAUSED');
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('POST /api/customer/addresses enforces 10-address cap atomically and complete-onboarding prevents duplicate trials', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  const USER_ID = '99999999-9999-4999-8999-999999999999';
  const rowLockMgr = createAsyncRowLockManager();
  const addresses: Array<{ id: string; isDefault: boolean }> = Array.from({ length: 9 }, (_, i) => ({
    id: `addr-${i + 1}`,
    isDefault: i === 0,
  }));
  let extraRestaurantsCreated = 0;

  const mockPrisma = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      let release: (() => void) | undefined;
      const tx = {
        $queryRaw: async (_strings: TemplateStringsArray, ...vals: unknown[]) => {
          release = await rowLockMgr.acquire(String(vals[0] ?? USER_ID));
          return [{ id: USER_ID }];
        },
        customerAddress: {
          count: async () => {
            await new Promise((r) => setTimeout(r, 10));
            return addresses.length;
          },
          updateMany: async () => ({ count: 0 }),
          create: async ({ data }: { data: { id: string; isDefault: boolean } }) => {
            addresses.push({ id: data.id, isDefault: data.isDefault });
            return {
              ...data,
              createdAt: new Date(),
              updatedAt: new Date(),
            };
          },
        },
        user: {
          findUnique: async () => ({
            id: USER_ID,
            onboardingCompleted: false,
            memberships: [
              {
                id: 'existing-mem',
                restaurantId: 'existing-rest',
                role: 'RESTAURANT_ADMIN',
                canManageOrders: true,
                canManageAvailability: true,
              },
            ],
          }),
          update: async () => ({
            id: USER_ID,
            name: 'Cliente',
            email: 'cli@flowmenu.ao',
            phone: '+244923000111',
            globalRole: 'USER',
            authProvider: 'GOOGLE',
            pinHash: 'hash',
            onboardingCompleted: true,
          }),
        },
        restaurant: {
          findUnique: async () => null,
          create: async () => {
            extraRestaurantsCreated += 1;
            return { id: 'unexpected-extra-trial' };
          },
        },
        membership: {
          findMany: async () => [
            {
              id: 'existing-mem',
              restaurantId: 'existing-rest',
              role: 'RESTAURANT_ADMIN',
              canManageOrders: true,
              canManageAvailability: true,
              restaurant: {
                id: 'existing-rest',
                name: 'Existente',
                slug: 'existente',
                status: 'ACTIVE',
              },
            },
          ],
        },
      };
      try {
        return await fn(tx);
      } finally {
        release?.();
      }
    },
  } as unknown as PrismaClient;

  const authMw: RequestHandler = (req, _res, next) => {
    (req as unknown as { auth: unknown }).auth = {
      userId: USER_ID,
      name: 'Cliente',
      email: 'cli@flowmenu.ao',
      phone: null,
      globalRole: 'USER',
      authProvider: 'GOOGLE',
      onboardingCompleted: false,
      hasPin: false,
      tokenJti: 'jti-cust',
      tokenExp: Math.floor(Date.now() / 1000) + 3600,
      memberships: [],
    };
    next();
  };

  const app = express();
  app.use(express.json());
  app.use('/api/customer', createCustomerRouter({ getPrisma: () => mockPrisma, authMiddleware: authMw }));
  app.use(
    '/api/auth',
    createAuthRouter({
      getPrisma: () => mockPrisma,
      authMiddleware: authMw,
      requireDb: (_req, _res, next) => next(),
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Concurrent address creation at 9/10 allows strictly 1
    const [a1, a2] = await Promise.all([
      fetch(`${baseUrl}/api/customer/addresses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'Casa', addressLine: 'Talatona Rua 1', isDefault: false }),
      }),
      fetch(`${baseUrl}/api/customer/addresses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'Escritório', addressLine: 'Miramar Rua 2', isDefault: false }),
      }),
    ]);
    assert.deepEqual([a1.status, a2.status].sort((x, y) => x - y), [201, 400]);
    assert.equal(addresses.length, 10);

    // 2. Onboarding completion skips creating a duplicate trial restaurant if user already has memberships
    const onboardRes = await fetch(`${baseUrl}/api/auth/complete-onboarding`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Cliente',
        phone: '+244923000111',
        pin: '4829',
        accountType: 'restaurant',
        restaurantName: 'Segundo Trial Injected',
      }),
    });
    assert.equal(onboardRes.status, 200);
    assert.equal(extraRestaurantsCreated, 0);
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
