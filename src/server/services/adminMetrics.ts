export interface RestaurantStatusGroupRow {
  status: string;
  _count: { id: number };
}

export interface MenuPublishedGroupRow {
  isPublished: boolean;
  _count: { id: number };
}

export interface UserActiveGroupRow {
  isActive: boolean;
  _count: { id: number };
}

export interface SubscriptionPlanStatusGroupRow {
  status: string;
  plan: string;
  _count: { id: number };
}

export interface PaymentBySubscriptionGroupRow {
  subscriptionId: string;
  _count: { id: number };
  _sum: { amountKz: { toString(): string } | number | null };
}

export interface AggregatedAdminOverviewMetrics {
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
  pendingRenewalRequestsCount: number;
  sponsoredRestaurantsCount: number;
  totalPaymentsCount: number;
  totalRevenueKz: number;
  planDistribution: {
    START: number;
    PRO: number;
    PREMIUM: number;
  };
}

export function aggregateAdminOverviewMetrics(input: {
  restaurantGroups: readonly RestaurantStatusGroupRow[];
  menuGroups: readonly MenuPublishedGroupRow[];
  userGroups: readonly UserActiveGroupRow[];
  subscriptionGroups: readonly SubscriptionPlanStatusGroupRow[];
  totalOrders: number;
  pendingRenewalRequestsCount: number;
  sponsoredRestaurantsCount: number;
  totalPaymentsCount: number;
  totalRevenueKz: number;
}): AggregatedAdminOverviewMetrics {
  let totalRestaurants = 0;
  let activeRestaurants = 0;
  let draftRestaurants = 0;
  let suspendedRestaurants = 0;

  for (const row of input.restaurantGroups) {
    const count = row._count.id;
    totalRestaurants += count;
    if (row.status === 'ACTIVE') activeRestaurants += count;
    else if (row.status === 'DRAFT') draftRestaurants += count;
    else if (row.status === 'SUSPENDED') suspendedRestaurants += count;
  }

  let totalMenus = 0;
  let publishedMenus = 0;
  for (const row of input.menuGroups) {
    const count = row._count.id;
    totalMenus += count;
    if (row.isPublished) publishedMenus += count;
  }

  let totalUsers = 0;
  let activeUsers = 0;
  for (const row of input.userGroups) {
    const count = row._count.id;
    totalUsers += count;
    if (row.isActive) activeUsers += count;
  }

  let activeSubscriptions = 0;
  let pastDueSubscriptions = 0;
  const planDistribution = {
    START: 0,
    PRO: 0,
    PREMIUM: 0,
  };

  for (const row of input.subscriptionGroups) {
    const count = row._count.id;
    if (row.status === 'ACTIVE') {
      activeSubscriptions += count;
      if (row.plan === 'START' || row.plan === 'PRO' || row.plan === 'PREMIUM') {
        planDistribution[row.plan] += count;
      }
    } else if (row.status === 'PAST_DUE') {
      pastDueSubscriptions += count;
    }
  }

  return {
    totalRestaurants,
    activeRestaurants,
    draftRestaurants,
    suspendedRestaurants,
    totalMenus,
    publishedMenus,
    totalUsers,
    activeUsers,
    totalOrders: input.totalOrders,
    activeSubscriptions,
    pastDueSubscriptions,
    pendingRenewalRequestsCount: input.pendingRenewalRequestsCount,
    sponsoredRestaurantsCount: input.sponsoredRestaurantsCount,
    totalPaymentsCount: input.totalPaymentsCount,
    totalRevenueKz: input.totalRevenueKz,
    planDistribution,
  };
}

export function buildSubscriptionPaymentTotalsMap(
  rows: readonly PaymentBySubscriptionGroupRow[],
): Map<string, { paymentsCount: number; totalPaidKz: number }> {
  const map = new Map<string, { paymentsCount: number; totalPaidKz: number }>();
  for (const row of rows) {
    map.set(row.subscriptionId, {
      paymentsCount: row._count.id,
      totalPaidKz: row._sum.amountKz !== null ? Number(row._sum.amountKz) : 0,
    });
  }
  return map;
}
