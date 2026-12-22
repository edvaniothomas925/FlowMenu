import test from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { Request, Response } from 'express';
import type { PlanTierId } from '../../shared/health.ts';
import { getPlanEntitlements } from '../../shared/planFeatures.ts';
import { evaluateSubscriptionAccess } from '../../shared/subscription.ts';
import type { AuthenticatedRequest, AuthContext } from './auth.ts';
import {
  requirePlanFeature,
  requirePlanTeamQuota,
  requirePublicSlugPlanAccess,
  requireResourcePlanContext,
  requireRestaurantPlanContext,
  type PublicSlugRequest,
} from './planGate.ts';

const RESTAURANT_ID = '11111111-1111-4111-8111-111111111111';
const RESOURCE_ID = '22222222-2222-4222-8222-222222222222';

function makeAuth(overrides?: Partial<AuthContext>): AuthContext {
  return {
    userId: 'user-1',
    name: 'Gestor Teste',
    email: 'gestor@restaurante.ao',
    phone: '+244923000111',
    globalRole: 'USER',
    tokenJti: 'jti-1',
    tokenExp: Math.floor(Date.now() / 1000) + 3600,
    memberships: [
      {
        id: 'mem-1',
        restaurantId: RESTAURANT_ID,
        role: 'RESTAURANT_ADMIN',
        canManageOrders: true,
        canManageAvailability: true,
      },
    ],
    ...overrides,
  };
}

function makeRes() {
  const state: { statusCode: number; body: unknown } = { statusCode: 200, body: null };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      state.body = payload;
      return res;
    },
  } as unknown as Response;
  return { res, state };
}

function makeBillingStub(plan: PlanTierId, suspended = false) {
  return async () => ({
    allowed: !suspended,
    restaurantStatus: suspended ? ('SUSPENDED' as const) : ('ACTIVE' as const),
    effectivePlan: plan,
    entitlements: getPlanEntitlements(plan),
    evaluation: evaluateSubscriptionAccess({
      restaurantStatus: suspended ? 'SUSPENDED' : 'ACTIVE',
      subscription: {
        id: 'sub-1',
        plan,
        status: suspended ? 'SUSPENDED' : 'ACTIVE',
        monthlyFeeKz: plan === 'START' ? 3000 : plan === 'PRO' ? 5000 : 10000,
        startsAt: new Date(Date.now() - 86400000),
        expiresAt: new Date(Date.now() + 10 * 86400000),
      },
    }),
  });
}

const dummyPrisma = {} as PrismaClient;

test('requireRestaurantPlanContext blocks START restaurant from whatsappCartOrders with 403 PLAN_UPGRADE_REQUIRED', async () => {
  const middleware = requireRestaurantPlanContext({
    source: 'query',
    allowedRoles: ['RESTAURANT_ADMIN', 'STAFF'],
    requiredFeatures: ['whatsappCartOrders'],
    deps: {
      getPrisma: () => dummyPrisma,
      checkBilling: makeBillingStub('START'),
    },
  });

  const req = {
    auth: makeAuth(),
    query: { restaurantId: RESTAURANT_ID },
  } as unknown as AuthenticatedRequest;
  const { res, state } = makeRes();
  let nextCalled = false;

  await middleware(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(state.statusCode, 403);
  assert.deepEqual((state.body as Record<string, unknown>).error, 'PLAN_UPGRADE_REQUIRED');
  assert.equal((state.body as Record<string, unknown>).requiredPlan, 'PRO');
  assert.equal((state.body as Record<string, unknown>).currentPlan, 'START');
});

test('requireRestaurantPlanContext + requirePlanFeature allows PRO for whatsappCartOrders and blocks PREMIUM financialAnalytics', async () => {
  const contextMw = requireRestaurantPlanContext({
    source: 'query',
    allowedRoles: ['RESTAURANT_ADMIN', 'STAFF'],
    deps: {
      getPrisma: () => dummyPrisma,
      checkBilling: makeBillingStub('PRO'),
    },
  });
  const ordersGate = requirePlanFeature('whatsappCartOrders');
  const analyticsGate = requirePlanFeature('financialAnalytics');

  const req = {
    auth: makeAuth(),
    query: { restaurantId: RESTAURANT_ID },
  } as unknown as AuthenticatedRequest;
  const { res, state } = makeRes();

  let ctxPassed = false;
  await contextMw(req, res, () => {
    ctxPassed = true;
  });
  assert.equal(ctxPassed, true);
  assert.equal(req.restaurantBilling?.effectivePlan, 'PRO');

  let ordersPassed = false;
  await ordersGate(req, res, () => {
    ordersPassed = true;
  });
  assert.equal(ordersPassed, true);

  let analyticsPassed = false;
  await analyticsGate(req, res, () => {
    analyticsPassed = true;
  });
  assert.equal(analyticsPassed, false);
  assert.equal(state.statusCode, 403);
  assert.equal((state.body as Record<string, unknown>).requiredPlan, 'PREMIUM');
  assert.equal((state.body as Record<string, unknown>).feature, 'financialAnalytics');
});

test('requireRestaurantPlanContext blocks suspended accounts on active mutations with 403 SUBSCRIPTION_SUSPENDED', async () => {
  const middleware = requireRestaurantPlanContext({
    source: 'params',
    paramName: 'restaurantId',
    allowedRoles: ['RESTAURANT_ADMIN'],
    requireActiveBilling: true,
    deps: {
      getPrisma: () => dummyPrisma,
      checkBilling: makeBillingStub('PREMIUM', true),
    },
  });

  const req = {
    auth: makeAuth(),
    params: { restaurantId: RESTAURANT_ID },
  } as unknown as AuthenticatedRequest;
  const { res, state } = makeRes();
  let nextCalled = false;

  await middleware(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(state.statusCode, 403);
  assert.equal((state.body as Record<string, unknown>).error, 'SUBSCRIPTION_SUSPENDED');
});

test('requirePlanTeamQuota enforces 1 member on START, 3 on PRO, unlimited on PREMIUM', async () => {
  const quotaStartMw = requirePlanTeamQuota({
    getPrisma: () => dummyPrisma,
    countMembers: async () => 1,
  });

  const reqStart = {
    restaurantBilling: {
      restaurantId: RESTAURANT_ID,
      allowed: true,
      restaurantStatus: 'ACTIVE',
      effectivePlan: 'START',
      entitlements: getPlanEntitlements('START'),
      evaluation: evaluateSubscriptionAccess({ restaurantStatus: 'ACTIVE', subscription: null }),
    },
  } as unknown as AuthenticatedRequest;
  const resStart = makeRes();
  let startPassed = false;
  await quotaStartMw(reqStart, resStart.res, () => {
    startPassed = true;
  });
  assert.equal(startPassed, false);
  assert.equal(resStart.state.statusCode, 403);
  assert.equal((resStart.state.body as Record<string, unknown>).requiredPlan, 'PRO');

  const quotaProAtLimitMw = requirePlanTeamQuota({
    getPrisma: () => dummyPrisma,
    countMembers: async () => 3,
  });
  const reqPro = {
    ...reqStart,
    restaurantBilling: {
      ...reqStart.restaurantBilling!,
      effectivePlan: 'PRO' as const,
      entitlements: getPlanEntitlements('PRO'),
    },
  } as unknown as AuthenticatedRequest;
  const resPro = makeRes();
  let proPassed = false;
  await quotaProAtLimitMw(reqPro, resPro.res, () => {
    proPassed = true;
  });
  assert.equal(proPassed, false);
  assert.equal(resPro.state.statusCode, 403);
  assert.equal((resPro.state.body as Record<string, unknown>).requiredPlan, 'PREMIUM');

  const reqPremium = {
    ...reqStart,
    restaurantBilling: {
      ...reqStart.restaurantBilling!,
      effectivePlan: 'PREMIUM' as const,
      entitlements: getPlanEntitlements('PREMIUM'),
    },
  } as unknown as AuthenticatedRequest;
  const resPremium = makeRes();
  let premiumPassed = false;
  await quotaProAtLimitMw(reqPremium, resPremium.res, () => {
    premiumPassed = true;
  });
  assert.equal(premiumPassed, true);
});

test('requireResourcePlanContext enforces tenant, staff permissions, and plan feature on child resources', async () => {
  const middleware = requireResourcePlanContext({
    resolveResource: async () => ({ id: RESOURCE_ID, restaurantId: RESTAURANT_ID }),
    allowedRoles: ['RESTAURANT_ADMIN', 'STAFF'],
    staffPermission: 'canManageOrders',
    requireActiveBilling: true,
    requiredFeatures: ['loyaltyProgram'],
    deps: {
      getPrisma: () => dummyPrisma,
      checkBilling: makeBillingStub('PRO'),
    },
  });

  // Staff without canManageOrders blocked before plan check
  const reqStaffDenied = {
    auth: makeAuth({
      memberships: [
        {
          id: 'mem-staff',
          restaurantId: RESTAURANT_ID,
          role: 'STAFF',
          canManageOrders: false,
          canManageAvailability: true,
        },
      ],
    }),
    params: { id: RESOURCE_ID },
  } as unknown as AuthenticatedRequest;
  const resStaff = makeRes();
  await middleware(reqStaffDenied, resStaff.res, () => {});
  assert.equal(resStaff.state.statusCode, 403);
  assert.equal((resStaff.state.body as Record<string, unknown>).error, 'STAFF_PERMISSION_DENIED');

  // Admin on PRO blocked because loyaltyProgram requires PREMIUM
  const reqAdminPro = {
    auth: makeAuth(),
    params: { id: RESOURCE_ID },
  } as unknown as AuthenticatedRequest;
  const resAdminPro = makeRes();
  await middleware(reqAdminPro, resAdminPro.res, () => {});
  assert.equal(resAdminPro.state.statusCode, 403);
  assert.equal((resAdminPro.state.body as Record<string, unknown>).error, 'PLAN_UPGRADE_REQUIRED');
  assert.equal((resAdminPro.state.body as Record<string, unknown>).requiredPlan, 'PREMIUM');
});

test('requirePublicSlugPlanAccess blocks START online orders and unlocks PRO online orders', async () => {
  const publicRestaurant = {
    id: RESTAURANT_ID,
    name: 'Tasca Teste',
    status: 'ACTIVE' as const,
    menuId: 'menu-1',
    settings: {
      whatsappNumber: '+244923000111',
      acceptsDelivery: true,
      deliveryFeeKz: 1000,
      isOpenNow: true,
    },
  };

  const mwStart = requirePublicSlugPlanAccess({
    requiredFeature: 'whatsappCartOrders',
    resolvePublicRestaurant: async () => publicRestaurant,
    deps: {
      isDatabaseConfigured: () => true,
      getPrisma: () => dummyPrisma,
      checkBilling: makeBillingStub('START'),
    },
  });

  const reqStart = { params: { slug: 'tasca-teste' } } as unknown as PublicSlugRequest;
  const resStart = makeRes();
  let startPassed = false;
  await mwStart(reqStart, resStart.res, () => {
    startPassed = true;
  });
  assert.equal(startPassed, false);
  assert.equal(resStart.state.statusCode, 403);
  assert.equal((resStart.state.body as Record<string, unknown>).error, 'PLAN_UPGRADE_REQUIRED');
  assert.equal((resStart.state.body as Record<string, unknown>).requiredPlan, 'PRO');

  const mwPro = requirePublicSlugPlanAccess({
    requiredFeature: 'whatsappCartOrders',
    resolvePublicRestaurant: async () => publicRestaurant,
    deps: {
      isDatabaseConfigured: () => true,
      getPrisma: () => dummyPrisma,
      checkBilling: makeBillingStub('PRO'),
    },
  });

  const reqPro = { params: { slug: 'tasca-teste' } } as unknown as PublicSlugRequest;
  const resPro = makeRes();
  let proPassed = false;
  await mwPro(reqPro, resPro.res, () => {
    proPassed = true;
  });
  assert.equal(proPassed, true);
  assert.equal(reqPro.publicRestaurantAccess?.restaurant.id, RESTAURANT_ID);
  assert.equal(reqPro.publicRestaurantAccess?.billing.effectivePlan, 'PRO');
});

test('requirePlanFeature supports dynamic feature selection for uploads (productImages vs brandImages)', async () => {
  const uploadFeatureMw = requirePlanFeature(
    (req: Request) =>
      (req.body as { assetType?: string } | undefined)?.assetType === 'product'
        ? 'productImages'
        : 'brandImages',
    {
      source: 'body',
      deps: {
        getPrisma: () => dummyPrisma,
        checkBilling: makeBillingStub('START'),
      },
    },
  );

  const req = {
    body: { restaurantId: RESTAURANT_ID, assetType: 'logo' },
  } as unknown as AuthenticatedRequest;
  const { res, state } = makeRes();
  let passed = false;

  await uploadFeatureMw(req, res, () => {
    passed = true;
  });

  assert.equal(passed, false);
  assert.equal(state.statusCode, 403);
  assert.equal((state.body as Record<string, unknown>).feature, 'brandImages');
  assert.equal((state.body as Record<string, unknown>).requiredPlan, 'PRO');
});

test('requirePlanFeature enforces PRO for menuTemplates/paymentCoordinates and PREMIUM for kitchenBoardKds', async () => {
  const templatesGate = requirePlanFeature('menuTemplates');
  const kdsGate = requirePlanFeature('kitchenBoardKds');
  const paymentGate = requirePlanFeature('paymentCoordinates');

  const reqStart = {
    restaurantBilling: {
      restaurantId: RESTAURANT_ID,
      allowed: true,
      restaurantStatus: 'ACTIVE',
      effectivePlan: 'START',
      entitlements: getPlanEntitlements('START'),
      evaluation: evaluateSubscriptionAccess({ restaurantStatus: 'ACTIVE', subscription: null }),
    },
  } as unknown as AuthenticatedRequest;

  const resStartTpl = makeRes();
  let startTplPassed = false;
  await templatesGate(reqStart, resStartTpl.res, () => {
    startTplPassed = true;
  });
  assert.equal(startTplPassed, false);
  assert.equal(resStartTpl.state.statusCode, 403);
  assert.equal((resStartTpl.state.body as Record<string, unknown>).requiredPlan, 'PRO');

  const resStartPay = makeRes();
  let startPayPassed = false;
  await paymentGate(reqStart, resStartPay.res, () => {
    startPayPassed = true;
  });
  assert.equal(startPayPassed, false);
  assert.equal(resStartPay.state.statusCode, 403);
  assert.equal((resStartPay.state.body as Record<string, unknown>).requiredPlan, 'PRO');

  const reqPro = {
    restaurantBilling: {
      ...reqStart.restaurantBilling!,
      effectivePlan: 'PRO' as const,
      entitlements: getPlanEntitlements('PRO'),
    },
  } as unknown as AuthenticatedRequest;

  const resProTpl = makeRes();
  let proTplPassed = false;
  await templatesGate(reqPro, resProTpl.res, () => {
    proTplPassed = true;
  });
  assert.equal(proTplPassed, true);

  const resProKds = makeRes();
  let proKdsPassed = false;
  await kdsGate(reqPro, resProKds.res, () => {
    proKdsPassed = true;
  });
  assert.equal(proKdsPassed, false);
  assert.equal(resProKds.state.statusCode, 403);
  assert.equal((resProKds.state.body as Record<string, unknown>).requiredPlan, 'PREMIUM');

  const reqPremium = {
    restaurantBilling: {
      ...reqStart.restaurantBilling!,
      effectivePlan: 'PREMIUM' as const,
      entitlements: getPlanEntitlements('PREMIUM'),
    },
  } as unknown as AuthenticatedRequest;
  const resPremiumKds = makeRes();
  let premiumKdsPassed = false;
  await kdsGate(reqPremium, resPremiumKds.res, () => {
    premiumKdsPassed = true;
  });
  assert.equal(premiumKdsPassed, true);
});

