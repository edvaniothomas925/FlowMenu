import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import type { RequestHandler } from 'express';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { createRestaurantsRouter } from './restaurants.routes.ts';
import type { GlobalRole, RestaurantRole, RestaurantStatus } from '../../types/auth.ts';
import type { BillingCycleId, PlanTierId, SubscriptionStatusId } from '../../shared/health.ts';

interface InMemoryUser {
  id: string;
  name: string;
  email: string;
  globalRole: GlobalRole;
  isActive: boolean;
}

interface InMemoryRestaurant {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
  status: RestaurantStatus;
  isSponsoredFeature: boolean;
  sponsoredUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
  settings: Record<string, unknown>;
}

interface InMemorySubscription {
  id: string;
  restaurantId: string;
  plan: PlanTierId;
  status: SubscriptionStatusId;
  billingCycle: BillingCycleId;
  setupFeeKz: string;
  monthlyFeeKz: string;
  startsAt: Date;
  expiresAt: Date | null;
  notes: string | null;
  createdAt: Date;
}

interface InMemoryMembership {
  id: string;
  userId: string;
  restaurantId: string;
  role: RestaurantRole;
  canManageOrders: boolean;
  canManageAvailability: boolean;
}

function createInMemoryQuotaHarness() {
  const users = new Map<string, InMemoryUser>();
  const restaurants = new Map<string, InMemoryRestaurant>();
  const subscriptions: InMemorySubscription[] = [];
  const memberships: InMemoryMembership[] = [];
  const rowLocks = new Map<string, Promise<void>>();
  const lockEvents: string[] = [];
  let seq = 0;

  async function acquireRowLock(userId: string): Promise<() => void> {
    while (rowLocks.has(userId)) {
      await rowLocks.get(userId);
    }
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    rowLocks.set(userId, gate);
    lockEvents.push(userId);
    return () => {
      rowLocks.delete(userId);
      release();
    };
  }

  function buildTx(txReleased: { releaseLock?: () => void }) {
    const reader = {
      $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
        const userId = String(values[0] ?? '');
        txReleased.releaseLock = await acquireRowLock(userId);
        return [{ id: userId }];
      },
      user: {
        findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
          if (where.id) return users.get(where.id) ?? null;
          if (where.email) {
            return Array.from(users.values()).find((u) => u.email === where.email) ?? null;
          }
          return null;
        },
      },
      restaurant: {
        findUnique: async ({ where }: { where: { slug?: string; id?: string } }) => {
          if (where.id) return restaurants.get(where.id) ?? null;
          if (where.slug) {
            return Array.from(restaurants.values()).find((r) => r.slug === where.slug) ?? null;
          }
          return null;
        },
        findMany: async ({
          where,
        }: {
          where: {
            memberships?: { some?: { userId?: string } };
            status?: RestaurantStatus;
            OR?: Array<{ name?: { contains?: string }; slug?: { contains?: string } }>;
          };
        }) => {
          const userIdFilter = where?.memberships?.some?.userId;
          const statusFilter = where?.status;
          const searchFilter = where?.OR?.[0]?.name?.contains?.toLowerCase();

          return Array.from(restaurants.values())
            .filter((rest) => {
              if (userIdFilter) {
                const isMember = memberships.some(
                  (m) => m.restaurantId === rest.id && m.userId === userIdFilter,
                );
                if (!isMember) return false;
              }
              if (statusFilter && rest.status !== statusFilter) return false;
              if (
                searchFilter &&
                !rest.name.toLowerCase().includes(searchFilter) &&
                !rest.slug.toLowerCase().includes(searchFilter)
              ) {
                return false;
              }
              return true;
            })
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
            .map((rest) => {
              const latestSubs = subscriptions
                .filter((s) => s.restaurantId === rest.id)
                .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
                .slice(0, 1);
              const userMemberships = userIdFilter
                ? memberships.filter(
                    (m) => m.restaurantId === rest.id && m.userId === userIdFilter,
                  )
                : [];
              return {
                ...rest,
                menus: [{ id: `menu-${rest.id}`, title: 'Cardápio Principal', isPublished: false, publishedAt: null }],
                _count: {
                  memberships: memberships.filter((m) => m.restaurantId === rest.id).length,
                  categories: 0,
                  products: 0,
                  orders: 0,
                },
                subscriptions: latestSubs,
                memberships: userMemberships,
              };
            });
        },
        create: async ({
          data,
        }: {
          data: {
            name: string;
            slug: string;
            description: string | null;
            status: RestaurantStatus;
            settings?: { create?: Record<string, unknown> };
            subscriptions?: {
              create?: {
                plan: PlanTierId;
                status: SubscriptionStatusId;
                billingCycle: BillingCycleId;
                setupFeeKz: string;
                monthlyFeeKz: string;
                startsAt: Date;
                expiresAt: Date | null;
                notes: string;
              };
            };
          };
        }) => {
          // Small async yield to intentionally exercise concurrency interleaving if locking were absent.
          await new Promise((r) => setTimeout(r, 15));
          seq += 1;
          const restId = `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
          const now = new Date();
          const rest: InMemoryRestaurant = {
            id: restId,
            name: data.name,
            slug: data.slug,
            description: data.description,
            logoUrl: null,
            coverUrl: null,
            status: data.status,
            isSponsoredFeature: false,
            sponsoredUntil: null,
            createdAt: now,
            updatedAt: now,
            settings: {
              whatsappNumber: null,
              phone: null,
              address: null,
              neighborhood: null,
              city: 'Luanda',
              deliveryFeeKz: null,
              acceptsDelivery: false,
              ...(data.settings?.create ?? {}),
            },
          };
          restaurants.set(restId, rest);

          if (data.subscriptions?.create) {
            subscriptions.push({
              id: `sub-${seq}`,
              restaurantId: restId,
              plan: data.subscriptions.create.plan,
              status: data.subscriptions.create.status,
              billingCycle: data.subscriptions.create.billingCycle,
              setupFeeKz: data.subscriptions.create.setupFeeKz,
              monthlyFeeKz: data.subscriptions.create.monthlyFeeKz,
              startsAt: data.subscriptions.create.startsAt,
              expiresAt: data.subscriptions.create.expiresAt,
              notes: data.subscriptions.create.notes,
              createdAt: now,
            });
          }

          return rest;
        },
      },
      membership: {
        findMany: async ({
          where,
        }: {
          where: { userId: string; role?: RestaurantRole };
        }) => {
          return memberships
            .filter(
              (m) => m.userId === where.userId && (!where.role || m.role === where.role),
            )
            .map((m) => {
              const rest = restaurants.get(m.restaurantId)!;
              const latestSubs = subscriptions
                .filter((s) => s.restaurantId === rest.id)
                .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
                .slice(0, 1);
              return {
                ...m,
                restaurant: {
                  ...rest,
                  subscriptions: latestSubs,
                },
              };
            });
        },
        create: async ({
          data,
        }: {
          data: Omit<InMemoryMembership, 'id'>;
        }) => {
          seq += 1;
          const mem: InMemoryMembership = {
            id: `mem-${seq}`,
            ...data,
          };
          memberships.push(mem);
          return mem;
        },
      },
    };
    return reader;
  }

  const rootPrisma = buildTx({});
  const prisma = {
    ...rootPrisma,
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const state: { releaseLock?: () => void } = {};
      const tx = buildTx(state);
      try {
        return await fn(tx);
      } finally {
        state.releaseLock?.();
      }
    },
  } as unknown as PrismaClient;

  function seedUser(user: InMemoryUser) {
    users.set(user.id, user);
  }

  function seedOwnedRestaurant(params: {
    userId: string;
    restaurantId: string;
    name: string;
    slug: string;
    plan: PlanTierId;
    subStatus?: SubscriptionStatusId;
    expiresAt?: Date | null;
    restaurantStatus?: RestaurantStatus;
    role?: RestaurantRole;
  }) {
    const now = new Date();
    restaurants.set(params.restaurantId, {
      id: params.restaurantId,
      name: params.name,
      slug: params.slug,
      description: null,
      logoUrl: null,
      coverUrl: null,
      status: params.restaurantStatus ?? 'ACTIVE',
      isSponsoredFeature: false,
      sponsoredUntil: null,
      createdAt: now,
      updatedAt: now,
      settings: {
        whatsappNumber: null,
        phone: null,
        address: null,
        neighborhood: null,
        city: 'Luanda',
        deliveryFeeKz: null,
        acceptsDelivery: false,
      },
    });
    subscriptions.push({
      id: `sub-${params.restaurantId}`,
      restaurantId: params.restaurantId,
      plan: params.plan,
      status: params.subStatus ?? 'ACTIVE',
      billingCycle: 'MONTHLY',
      setupFeeKz: '0.00',
      monthlyFeeKz: params.plan === 'START' ? '3000.00' : params.plan === 'PRO' ? '5000.00' : '10000.00',
      startsAt: new Date(now.getTime() - 5 * 86400000),
      expiresAt: params.expiresAt === undefined ? new Date(now.getTime() + 25 * 86400000) : params.expiresAt,
      notes: 'Seed test subscription',
      createdAt: now,
    });
    memberships.push({
      id: `mem-${params.userId}-${params.restaurantId}`,
      userId: params.userId,
      restaurantId: params.restaurantId,
      role: params.role ?? 'RESTAURANT_ADMIN',
      canManageOrders: true,
      canManageAvailability: true,
    });
  }

  const testAuthMiddleware: RequestHandler = (req, res, next) => {
    const userIdHeader = req.headers['x-test-user-id'];
    if (typeof userIdHeader !== 'string' || !users.has(userIdHeader)) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing test user' });
      return;
    }
    const u = users.get(userIdHeader)!;
    (req as unknown as { auth: unknown }).auth = {
      userId: u.id,
      name: u.name,
      email: u.email,
      phone: null,
      globalRole: u.globalRole,
      tokenJti: `jti-${u.id}`,
      tokenExp: Math.floor(Date.now() / 1000) + 3600,
      memberships: memberships.filter((m) => m.userId === u.id),
    };
    next();
  };

  return {
    prisma,
    users,
    restaurants,
    subscriptions,
    memberships,
    lockEvents,
    seedUser,
    seedOwnedRestaurant,
    testAuthMiddleware,
  };
}

async function withHarnessServer(
  harness: ReturnType<typeof createInMemoryQuotaHarness>,
  nowDate: Date,
  fn: (baseUrl: string) => Promise<void>,
) {
  const app = express();
  app.use(express.json());
  app.use(
    '/api/restaurants',
    createRestaurantsRouter({
      getPrisma: () => harness.prisma,
      authMiddleware: harness.testAuthMiddleware,
      syncExpired: async () => 0,
      ensurePaymentCols: async () => {},
      now: () => nowDate,
      disableCreateLimiter: true,
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const USER_EMPTY = '11111111-1111-4111-8111-111111111111';
const USER_START = '22222222-2222-4222-8222-222222222222';
const USER_PRO = '33333333-3333-4333-8333-333333333333';
const USER_EXPIRED = '44444444-4444-4444-8444-444444444444';
const USER_STAFF = '55555555-5555-4555-8555-555555555555';
const USER_PREMIUM_FULL = '66666666-6666-4666-8666-666666666666';

test('POST /api/restaurants enforces plan limits, prevents API bypass, isolates tenants, and blocks expired accounts', async () => {
  const now = new Date('2026-12-08T12:00:00.000Z');
  const harness = createInMemoryQuotaHarness();

  harness.seedUser({ id: USER_EMPTY, name: 'Nova Conta', email: 'empty@flowmenu.ao', globalRole: 'USER', isActive: true });
  harness.seedUser({ id: USER_START, name: 'Conta Start', email: 'start@flowmenu.ao', globalRole: 'USER', isActive: true });
  harness.seedUser({ id: USER_PRO, name: 'Conta Pro', email: 'pro@flowmenu.ao', globalRole: 'USER', isActive: true });
  harness.seedUser({ id: USER_EXPIRED, name: 'Conta Expirada', email: 'exp@flowmenu.ao', globalRole: 'USER', isActive: true });
  harness.seedUser({ id: USER_STAFF, name: 'Staff Outro', email: 'staff@flowmenu.ao', globalRole: 'USER', isActive: true });
  harness.seedUser({ id: USER_PREMIUM_FULL, name: 'Conta Premium', email: 'prem@flowmenu.ao', globalRole: 'USER', isActive: true });

  harness.seedOwnedRestaurant({
    userId: USER_START,
    restaurantId: 'rest-start-1',
    name: 'Café Start',
    slug: 'cafe-start',
    plan: 'START',
  });

  harness.seedOwnedRestaurant({
    userId: USER_PRO,
    restaurantId: 'rest-pro-1',
    name: 'Grill Pro 1',
    slug: 'grill-pro-1',
    plan: 'PRO',
    expiresAt: new Date('2026-12-28T23:59:59.999Z'),
  });

  harness.seedOwnedRestaurant({
    userId: USER_EXPIRED,
    restaurantId: 'rest-exp-1',
    name: 'Tasca Expirada',
    slug: 'tasca-expirada',
    plan: 'PRO',
    expiresAt: new Date('2026-12-01T23:59:59.999Z'),
  });

  // USER_STAFF only works as STAFF at another PRO restaurant, owns 0 restaurants
  harness.seedOwnedRestaurant({
    userId: USER_STAFF,
    restaurantId: 'rest-staff-employer',
    name: 'Restaurante Empregador',
    slug: 'restaurante-empregador',
    plan: 'PRO',
    role: 'STAFF',
  });

  for (let i = 1; i <= 10; i++) {
    harness.seedOwnedRestaurant({
      userId: USER_PREMIUM_FULL,
      restaurantId: `rest-prem-${i}`,
      name: `Rede Mar ${i}`,
      slug: `rede-mar-${i}`,
      plan: 'PREMIUM',
    });
  }

  await withHarnessServer(harness, now, async (baseUrl) => {
    // 1. Account with 0 owned restaurants can create 1st establishment
    const listEmpty = await fetch(`${baseUrl}/api/restaurants`, {
      headers: { 'x-test-user-id': USER_EMPTY },
    });
    assert.equal(listEmpty.status, 200);
    const listEmptyJson = (await listEmpty.json()) as { accountQuota: { used: number; canCreate: boolean } };
    assert.equal(listEmptyJson.accountQuota.used, 0);
    assert.equal(listEmptyJson.accountQuota.canCreate, true);

    const createFirst = await fetch(`${baseUrl}/api/restaurants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user-id': USER_EMPTY },
      body: JSON.stringify({ name: 'Primeiro Restaurante Angola' }),
    });
    assert.equal(createFirst.status, 201);

    // 2. STAFF member on someone else's restaurant still has ownedCount === 0 and can create their 1st establishment
    const createStaffFirst = await fetch(`${baseUrl}/api/restaurants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user-id': USER_STAFF },
      body: JSON.stringify({ name: 'Bistro do Staff' }),
    });
    assert.equal(createStaffFirst.status, 201);

    // 3. START account at 1/1 is blocked even when client tries to spoof plan: 'PREMIUM' / maxRestaurants: 99
    const startBlocked = await fetch(`${baseUrl}/api/restaurants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user-id': USER_START },
      body: JSON.stringify({
        name: 'Segundo Cafe Start',
        plan: 'PREMIUM',
        maxRestaurants: 99,
      }),
    });
    assert.equal(startBlocked.status, 403);
    const startBlockedBody = (await startBlocked.json()) as Record<string, unknown>;
    assert.equal(startBlockedBody.error, 'PLAN_UPGRADE_REQUIRED');
    assert.equal(startBlockedBody.requiredPlan, 'PRO');
    assert.equal(startBlockedBody.currentPlan, 'START');

    // 4. Direct API bypass via ownerEmail rejected for non-SUPER_ADMIN
    const ownerSpoof = await fetch(`${baseUrl}/api/restaurants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user-id': USER_START },
      body: JSON.stringify({
        name: 'Spoof Outro Tenant',
        ownerEmail: 'pro@flowmenu.ao',
      }),
    });
    assert.equal(ownerSpoof.status, 403);
    assert.equal(((await ownerSpoof.json()) as Record<string, unknown>).error, 'FORBIDDEN');

    // 5. Filtered GET /api/restaurants?search=naoexiste still preserves unfiltered accountQuota (1/1)
    const filteredList = await fetch(`${baseUrl}/api/restaurants?search=naoexiste`, {
      headers: { 'x-test-user-id': USER_START },
    });
    assert.equal(filteredList.status, 200);
    const filteredBody = (await filteredList.json()) as {
      restaurants: unknown[];
      accountQuota: { used: number; limit: number; canCreate: boolean };
    };
    assert.equal(filteredBody.restaurants.length, 0);
    assert.equal(filteredBody.accountQuota.used, 1);
    assert.equal(filteredBody.accountQuota.limit, 1);
    assert.equal(filteredBody.accountQuota.canCreate, false);

    // 6. Expired subscription account cannot create additional restaurant
    const expiredBlocked = await fetch(`${baseUrl}/api/restaurants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user-id': USER_EXPIRED },
      body: JSON.stringify({ name: 'Tentativa Trial Gratis' }),
    });
    assert.equal(expiredBlocked.status, 403);
    assert.equal(
      ((await expiredBlocked.json()) as Record<string, unknown>).error,
      'SUBSCRIPTION_SUSPENDED',
    );

    // 7. Tenant isolation: PRO user creates 2nd restaurant cleanly and inherits PRO expiration (no trial reset)
    const proSecond = await fetch(`${baseUrl}/api/restaurants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user-id': USER_PRO },
      body: JSON.stringify({ name: 'Grill Pro 2' }),
    });
    assert.equal(proSecond.status, 201);
    const proSecondBody = (await proSecond.json()) as {
      restaurant: { id: string };
      accountQuota: { used: number; limit: number; canCreate: boolean };
    };
    assert.equal(proSecondBody.accountQuota.used, 2);
    assert.equal(proSecondBody.accountQuota.limit, 3);
    assert.equal(proSecondBody.accountQuota.canCreate, true);

    const inheritedSub = harness.subscriptions.find(
      (s) => s.restaurantId === proSecondBody.restaurant.id,
    );
    assert.equal(inheritedSub?.plan, 'PRO');
    assert.equal(inheritedSub?.expiresAt?.toISOString(), '2026-12-28T23:59:59.999Z');

    // 8. PREMIUM account at 10/10 hits TENANT_LIMIT_REACHED
    const premBlocked = await fetch(`${baseUrl}/api/restaurants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user-id': USER_PREMIUM_FULL },
      body: JSON.stringify({ name: 'Rede Mar 11' }),
    });
    assert.equal(premBlocked.status, 403);
    assert.equal(
      ((await premBlocked.json()) as Record<string, unknown>).error,
      'TENANT_LIMIT_REACHED',
    );
  });
});

test('POST /api/restaurants prevents race condition bypasses under concurrent requests via row lock', async () => {
  const now = new Date('2026-12-08T12:00:00.000Z');
  const harness = createInMemoryQuotaHarness();

  harness.seedUser({ id: USER_PRO, name: 'Conta Pro', email: 'pro@flowmenu.ao', globalRole: 'USER', isActive: true });
  harness.seedOwnedRestaurant({
    userId: USER_PRO,
    restaurantId: 'rest-pro-1',
    name: 'Grill Pro 1',
    slug: 'grill-pro-1',
    plan: 'PRO',
  });
  harness.seedOwnedRestaurant({
    userId: USER_PRO,
    restaurantId: 'rest-pro-2',
    name: 'Grill Pro 2',
    slug: 'grill-pro-2',
    plan: 'PRO',
  });

  await withHarnessServer(harness, now, async (baseUrl) => {
    // Remaining capacity is strictly 1 slot (2/3 used). Fire 3 concurrent creation requests.
    const responses = await Promise.all([
      fetch(`${baseUrl}/api/restaurants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user-id': USER_PRO },
        body: JSON.stringify({ name: 'Concorrente A', slug: 'concorrente-a' }),
      }),
      fetch(`${baseUrl}/api/restaurants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user-id': USER_PRO },
        body: JSON.stringify({ name: 'Concorrente B', slug: 'concorrente-b' }),
      }),
      fetch(`${baseUrl}/api/restaurants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user-id': USER_PRO },
        body: JSON.stringify({ name: 'Concorrente C', slug: 'concorrente-c' }),
      }),
    ]);

    const statuses = responses.map((r) => r.status).sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 403, 403]);
    assert.equal(
      harness.memberships.filter((m) => m.userId === USER_PRO && m.role === 'RESTAURANT_ADMIN').length,
      3,
    );
    assert.equal(harness.lockEvents.filter((id) => id === USER_PRO).length, 3);
  });
});
