import type { BillingCycleId, PlanTierId, SubscriptionStatusId } from '../shared/health.ts';
import type { PlanEntitlements } from '../shared/planFeatures.ts';
import type { AccountRestaurantQuotaSummary } from '../shared/restaurantQuota.ts';
import type { SubscriptionEvaluationResult } from '../shared/subscription.ts';

export type { AccountRestaurantQuotaSummary };

export type GlobalRole = 'USER' | 'SUPER_ADMIN';
export type RestaurantRole = 'RESTAURANT_ADMIN' | 'STAFF';
export type RestaurantStatus = 'DRAFT' | 'ACTIVE' | 'SUSPENDED';

export interface AuthMembership {
  id: string;
  restaurantId: string;
  role: RestaurantRole;
  canManageOrders: boolean;
  canManageAvailability: boolean;
  restaurant?: {
    id: string;
    name: string;
    slug: string;
    status: RestaurantStatus;
  };
}

export type AuthProviderType = 'LOCAL' | 'GOOGLE' | 'HYBRID';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  globalRole: GlobalRole;
  authProvider?: AuthProviderType;
  onboardingCompleted?: boolean;
  hasPin?: boolean;
  memberships: AuthMembership[];
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export interface BootstrapStatusResponse {
  databaseConfigured: boolean;
  hasSuperAdmin: boolean;
  canBootstrapSuperAdmin: boolean;
  googleAuthEnabled?: boolean;
  demoAccountsEnabled?: boolean;
  schemaPending?: boolean;
}

export interface RestaurantSettingsSummary {
  whatsappNumber: string | null;
  phone: string | null;
  address: string | null;
  neighborhood?: string | null;
  city: string;
  latitude?: number | null;
  longitude?: number | null;
  googleMapsUrl?: string | null;
  openingHours: string | null;
  estimatedPrepMinutes?: number | null;
  deliveryFeeKz?: number | null;
  isOpenNow?: boolean;
  instagramUrl?: string | null;
  facebookUrl?: string | null;
  acceptsDelivery: boolean;
  loyaltyEnabled?: boolean;
  loyaltyTargetOrders?: number;
  loyaltyRewardText?: string | null;
  paymentBankName?: string | null;
  paymentIban?: string | null;
  paymentAccountHolder?: string | null;
  paymentExpressPhone?: string | null;
}

export interface RestaurantSubscriptionBrief {
  id: string;
  plan: PlanTierId;
  status: SubscriptionStatusId;
  billingCycle?: BillingCycleId;
  monthlyFeeKz: number;
  startsAt: string;
  expiresAt: string | null;
}

export interface PilotBillingInfo {
  configured: boolean;
  bankName: string | null;
  iban: string | null;
  accountHolder: string | null;
  multicaixaPhone: string | null;
  supportWhatsapp: string | null;
}

export interface RestaurantSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl?: string | null;
  coverUrl?: string | null;
  status: RestaurantStatus;
  isSponsoredFeature?: boolean;
  sponsoredUntil?: string | null;
  createdAt: string;
  updatedAt: string;
  settings: RestaurantSettingsSummary | null;
  currentSubscription?: RestaurantSubscriptionBrief | null;
  billingStatus?: SubscriptionEvaluationResult;
  effectivePlan?: PlanTierId;
  entitlements?: PlanEntitlements;
  menus?: Array<{
    id: string;
    title: string;
    isPublished: boolean;
    publishedAt: string | null;
  }>;
  _count?: {
    memberships: number;
    categories: number;
    products: number;
    orders?: number;
  };
  myMembership: {
    id: string;
    role: RestaurantRole;
    canManageOrders: boolean;
    canManageAvailability: boolean;
  } | null;
}

export interface TeamMembership {
  id: string;
  restaurantId: string;
  role: RestaurantRole;
  canManageOrders: boolean;
  canManageAvailability: boolean;
  createdAt: string;
  user: {
    id: string;
    name: string;
    email: string;
    globalRole: GlobalRole;
    isActive: boolean;
  };
}
