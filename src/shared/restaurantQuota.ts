import type { GlobalRole, RestaurantStatus } from '../types/auth.ts';
import { PLAN_LABELS } from './health.ts';
import type { BillingCycleId, PlanTierId, SubscriptionStatusId } from './health.ts';
import { getPlanEntitlements, resolveEffectivePlan } from './planFeatures.ts';
import { evaluateSubscriptionAccess } from './subscription.ts';

export interface OwnedRestaurantSubscriptionSnapshot {
  id: string;
  plan: PlanTierId;
  status: SubscriptionStatusId;
  billingCycle?: BillingCycleId;
  monthlyFeeKz: number;
  startsAt: string | Date;
  expiresAt: string | Date | null;
}

export interface OwnedRestaurantBillingSnapshot {
  restaurantId: string;
  restaurantStatus: RestaurantStatus;
  subscription: OwnedRestaurantSubscriptionSnapshot | null;
}

export type AccountRestaurantQuotaReason =
  | 'SUPER_ADMIN_UNLIMITED'
  | 'FIRST_RESTAURANT_OK'
  | 'WITHIN_PLAN_LIMIT'
  | 'PLAN_LIMIT_REACHED'
  | 'SUBSCRIPTION_SUSPENDED';

export interface AnchorAccountSubscription {
  plan: PlanTierId;
  status: SubscriptionStatusId;
  billingCycle: BillingCycleId;
  expiresAtIso: string | null;
}

export interface AccountRestaurantQuotaSummary {
  used: number;
  limit: number | null;
  canCreate: boolean;
  reason: AccountRestaurantQuotaReason;
  effectivePlan: PlanTierId | null;
  requiredPlan: PlanTierId | null;
  isSuspended: boolean;
  headline: string | null;
  message: string | null;
  anchorSubscription: AnchorAccountSubscription | null;
}

const PLAN_RANK: Record<PlanTierId, number> = {
  START: 1,
  PRO: 2,
  PREMIUM: 3,
};

export function getNextUpgradePlan(plan: PlanTierId): PlanTierId | null {
  if (plan === 'START') return 'PRO';
  if (plan === 'PRO') return 'PREMIUM';
  return null;
}

function toIsoOrNull(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function evaluateAccountRestaurantQuota(params: {
  globalRole: GlobalRole;
  ownedRestaurants: readonly OwnedRestaurantBillingSnapshot[];
  declaredPlan?: PlanTierId | null;
  now?: Date;
}): AccountRestaurantQuotaSummary {
  const used = params.ownedRestaurants.length;
  const now = params.now ?? new Date();

  if (params.globalRole === 'SUPER_ADMIN') {
    return {
      used,
      limit: null,
      canCreate: true,
      reason: 'SUPER_ADMIN_UNLIMITED',
      effectivePlan: null,
      requiredPlan: null,
      isSuspended: false,
      headline: null,
      message: null,
      anchorSubscription: null,
    };
  }

  // Rule 1: Every plan allows creating the first establishment.
  if (used === 0) {
    const declared = params.declaredPlan ?? null;
    const limit = declared ? getPlanEntitlements(declared).maxRestaurants : null;
    return {
      used: 0,
      limit,
      canCreate: true,
      reason: 'FIRST_RESTAURANT_OK',
      effectivePlan: declared,
      requiredPlan: null,
      isSuspended: false,
      headline: null,
      message: null,
      anchorSubscription: null,
    };
  }

  const evaluated = params.ownedRestaurants.map((owned) => {
    const billing = evaluateSubscriptionAccess({
      restaurantStatus: owned.restaurantStatus,
      subscription: owned.subscription,
      now,
    });
    const plan = resolveEffectivePlan(owned.subscription);
    return {
      owned,
      billing,
      plan,
    };
  });

  // Sort candidates by highest plan tier first, preferring active/grace-period subscriptions
  // and latest expiration date so additional establishments inherit the best active account tier.
  const sortedByTier = [...evaluated].sort((a, b) => {
    const activeDiff = Number(!a.billing.isSuspended) - Number(!b.billing.isSuspended);
    if (activeDiff !== 0) return activeDiff;

    const rankDiff = PLAN_RANK[b.plan] - PLAN_RANK[a.plan];
    if (rankDiff !== 0) return rankDiff;

    const expA = toIsoOrNull(a.owned.subscription?.expiresAt);
    const expB = toIsoOrNull(b.owned.subscription?.expiresAt);
    if (expA && expB) return expB.localeCompare(expA);
    if (expB) return 1;
    if (expA) return -1;
    return 0;
  });

  const primary = sortedByTier[0];
  const effectivePlan = primary.plan;
  const limit = getPlanEntitlements(effectivePlan).maxRestaurants;
  const suspendedEntry = evaluated.find((entry) => entry.billing.isSuspended) ?? null;

  const anchorSubscription: AnchorAccountSubscription | null = primary.owned.subscription
    ? {
        plan: effectivePlan,
        status: primary.owned.subscription.status,
        billingCycle: primary.owned.subscription.billingCycle ?? 'MONTHLY',
        expiresAtIso: toIsoOrNull(primary.owned.subscription.expiresAt),
      }
    : null;

  if (suspendedEntry) {
    return {
      used,
      limit,
      canCreate: false,
      reason: 'SUBSCRIPTION_SUSPENDED',
      effectivePlan,
      requiredPlan: null,
      isSuspended: true,
      headline:
        suspendedEntry.billing.headline ??
        'Regularize a subscrição para criar novos estabelecimentos',
      message:
        suspendedEntry.billing.message ??
        'A subscrição da sua conta encontra-se expirada ou suspensa. Regularize a mensalidade no separador Plano Mensal antes de adicionar novos estabelecimentos.',
      anchorSubscription,
    };
  }

  if (used >= limit) {
    const requiredPlan = getNextUpgradePlan(effectivePlan);
    const planLabel = PLAN_LABELS[effectivePlan];
    if (requiredPlan) {
      const requiredLabel = PLAN_LABELS[requiredPlan];
      const nextLimit = getPlanEntitlements(requiredPlan).maxRestaurants;
      return {
        used,
        limit,
        canCreate: false,
        reason: 'PLAN_LIMIT_REACHED',
        effectivePlan,
        requiredPlan,
        isSuspended: false,
        headline: `Limite de estabelecimentos do plano ${planLabel} atingido (${used}/${limit})`,
        message: `O plano ${planLabel} permite até ${limit} ${limit === 1 ? 'estabelecimento' : 'estabelecimentos'}. Actualize para o plano ${requiredLabel} (até ${nextLimit} estabelecimentos) para adicionar um novo restaurante.`,
        anchorSubscription,
      };
    }

    return {
      used,
      limit,
      canCreate: false,
      reason: 'PLAN_LIMIT_REACHED',
      effectivePlan,
      requiredPlan: null,
      isSuspended: false,
      headline: `Limite máximo do plano ${planLabel} atingido (${used}/${limit})`,
      message: `Atingiu o limite máximo de ${limit} estabelecimentos do plano ${planLabel}. Contacte a FlowBusiness para contas multi-rede.`,
      anchorSubscription,
    };
  }

  return {
    used,
    limit,
    canCreate: true,
    reason: 'WITHIN_PLAN_LIMIT',
    effectivePlan,
    requiredPlan: null,
    isSuspended: false,
    headline: null,
    message: null,
    anchorSubscription,
  };
}
