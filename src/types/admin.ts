import type {
  BillingCycleId,
  PaymentMethodId,
  PlanTierId,
  SubscriptionStatusId,
} from '../shared/health.ts';
import type { FulfillmentType, OrderStatusValue } from '../shared/order.ts';
import type { GlobalRole, RestaurantStatus } from './auth.ts';

export interface AdminOverviewMetrics {
  totalRestaurants: number;
  activeRestaurants: number;
  draftRestaurants: number;
  suspendedRestaurants: number;
  totalMenus: number;
  publishedMenus: number;
  totalUsers: number;
  activeUsers: number;
  totalOrders: number;
  activeSubscriptions: number;
  pastDueSubscriptions: number;
  pendingRenewalRequestsCount?: number;
  sponsoredRestaurantsCount?: number;
  totalPaymentsCount: number;
  totalRevenueKz: number;
  planDistribution: {
    START: number;
    PRO: number;
    PREMIUM: number;
  };
}

export interface AdminRecentPayment {
  id: string;
  amountKz: number;
  method: string;
  reference: string | null;
  paidAt: string;
  restaurant: {
    id: string;
    name: string;
    slug: string;
  };
  subscription: {
    id: string;
    plan: PlanTierId;
  };
}

export interface AdminOverviewResponse {
  metrics: AdminOverviewMetrics;
  recentPayments: AdminRecentPayment[];
}

export interface AdminUserRecord {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  globalRole: GlobalRole;
  isActive: boolean;
  createdAt: string;
  _count: {
    memberships: number;
    customerOrders: number;
  };
}

export interface AdminMenuRecord {
  id: string;
  title: string;
  isPublished: boolean;
  publishedAt: string | null;
  updatedAt: string;
  _count: {
    categories: number;
  };
  restaurant: {
    id: string;
    name: string;
    slug: string;
    status: RestaurantStatus;
    isSponsoredFeature?: boolean;
    sponsoredUntil?: string | null;
    _count: {
      products: number;
    };
    subscriptions: Array<{
      id: string;
      plan: PlanTierId;
      status: SubscriptionStatusId;
    }>;
  };
}

export interface AdminSubscriptionRecord {
  id: string;
  restaurantId: string;
  plan: PlanTierId;
  status: SubscriptionStatusId;
  billingCycle?: BillingCycleId;
  setupFeeKz: number;
  monthlyFeeKz: number;
  startsAt: string;
  expiresAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  restaurant: {
    id: string;
    name: string;
    slug: string;
    status: RestaurantStatus;
    isSponsoredFeature?: boolean;
    sponsoredUntil?: string | null;
  };
  paymentsCount?: number;
  totalPaidKz?: number;
}

export interface AdminPaymentRecord {
  id: string;
  restaurantId: string;
  subscriptionId: string;
  amountKz: number;
  method: PaymentMethodId | string;
  reference: string | null;
  notes: string | null;
  paidAt: string;
  createdAt: string;
  restaurant: {
    id: string;
    name: string;
    slug: string;
  };
  subscription: {
    id: string;
    plan: PlanTierId;
    status: SubscriptionStatusId;
  };
}

export interface AdminOrderRecord {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  fulfillmentType: FulfillmentType | string;
  deliveryFeeKz: number;
  totalKz: number;
  status: OrderStatusValue;
  createdAt: string;
  restaurant: {
    id: string;
    name: string;
    slug: string;
  };
  items: Array<{
    id: string;
    productName: string;
    selectedOptionsSummary?: string | null;
    quantity: number;
    subtotalKz: number;
  }>;
}

export interface RestaurantSubscriptionSummary {
  id: string;
  plan: PlanTierId;
  status: SubscriptionStatusId;
  billingCycle?: BillingCycleId;
  setupFeeKz: number;
  monthlyFeeKz: number;
  startsAt: string;
  expiresAt: string | null;
  notes: string | null;
  createdAt: string;
  payments: Array<{
    id: string;
    amountKz: number;
    method: string;
    reference: string | null;
    paidAt: string;
  }>;
}

export type RenewalRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface RenewalRequestRecord {
  id: string;
  restaurantId?: string;
  subscriptionId?: string | null;
  plan: PlanTierId;
  billingCycle: BillingCycleId;
  amountKz: number;
  method: PaymentMethodId | string;
  reference: string;
  proofUrl: string | null;
  notes: string | null;
  status: RenewalRequestStatus;
  reviewedAt: string | null;
  createdAt: string;
  restaurant?: {
    id: string;
    name: string;
    slug: string;
    status: RestaurantStatus;
  };
}

export interface AdminAuditLogRecord {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  restaurantId: string | null;
  metadata: unknown;
  createdAt: string;
}

export interface CommercialDiagnosticLeadRecord {
  id: string;
  businessType: string;
  orderChannel: string;
  dailyOrdersBucket: string;
  hasDigitalMenu: string;
  painPointsJson: string[];
  recommendedPlan: PlanTierId;
  contactName: string | null;
  contactPhone: string | null;
  restaurantName: string | null;
  city: string | null;
  sourcePage: string | null;
  status: string;
  createdAt: string;
}

export type AdminPasswordRecoveryStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'USED'
  | 'INVALIDATED'
  | 'EXPIRED';

export interface AdminPasswordRecoveryRecord {
  id: string;
  status: AdminPasswordRecoveryStatus;
  purpose: string;
  attemptsCount: number;
  maxAttempts: number;
  expiresAt: string;
  issuedAt: string | null;
  reviewedAt: string | null;
  reviewedByUserId: string | null;
  rejectionReason: string | null;
  usedAt: string | null;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    isActive: boolean;
  };
}

export interface ApprovePasswordRecoveryResponse {
  requestId: string;
  userId: string;
  email: string;
  status: 'APPROVED';
  issuedAt: string;
  expiresAt: string;
  recoveryCode: string;
  message: string;
}

