import { formatKz } from './health.ts';
import type { FulfillmentType, OrderStatusValue } from './order.ts';

export const REVIEW_QUICK_TAGS: readonly string[] = [
  'Comida deliciosa',
  'Entrega rápida',
  'Bom atendimento',
  'Óptima relação qualidade/preço',
  'Embalagem cuidada',
] as const;

export interface LoyaltyProgressEvaluation {
  enabled: boolean;
  stampsCount: number;
  targetOrders: number;
  remainingOrders: number;
  rewardReady: boolean;
  progressPercent: number;
  rewardText: string;
}

export function evaluateLoyaltyProgress(params: {
  enabled: boolean;
  stampsCount: number;
  targetOrders: number;
  rewardText?: string | null;
}): LoyaltyProgressEvaluation {
  const safeTarget = Number.isFinite(params.targetOrders) && params.targetOrders >= 2
    ? Math.min(30, Math.round(params.targetOrders))
    : 8;
  const safeStamps = Number.isFinite(params.stampsCount) && params.stampsCount > 0
    ? Math.floor(params.stampsCount)
    : 0;
  const clamped = Math.min(safeStamps, safeTarget);
  const remainingOrders = Math.max(0, safeTarget - safeStamps);
  const rewardReady = params.enabled && safeStamps >= safeTarget;
  const progressPercent = Math.round((clamped / safeTarget) * 100);
  const rewardText =
    params.rewardText?.trim() || 'Prato ou bebida de oferta no próximo pedido';

  return {
    enabled: params.enabled,
    stampsCount: safeStamps,
    targetOrders: safeTarget,
    remainingOrders,
    rewardReady,
    progressPercent,
    rewardText,
  };
}

export function isSponsorActive(
  isSponsoredFeature: boolean,
  sponsoredUntil: string | Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!isSponsoredFeature) return false;
  if (!sponsoredUntil) return true;
  const d = sponsoredUntil instanceof Date ? sponsoredUntil : new Date(sponsoredUntil);
  if (Number.isNaN(d.getTime())) return false;
  return d.getTime() >= now.getTime();
}

export interface AnalyticsOrderInput {
  id: string;
  status: OrderStatusValue | string;
  fulfillmentType: FulfillmentType | string;
  totalKz: number;
  createdAt: string | Date;
  items: ReadonlyArray<{
    productName: string;
    quantity: number;
    subtotalKz: number;
  }>;
}

export interface TopProductMetric {
  productName: string;
  quantity: number;
  revenueKz: number;
}

export interface RestaurantAnalyticsSummary {
  days: number;
  todayOrdersCount: number;
  todayRevenueKz: number;
  periodOrdersCount: number;
  periodRevenueKz: number;
  cancelledOrdersCount: number;
  averageTicketKz: number;
  peakHourLabel: string | null;
  byFulfillment: {
    ENTREGA: { count: number; revenueKz: number };
    RETIRADA: { count: number; revenueKz: number };
    MESA: { count: number; revenueKz: number };
  };
  topProducts: TopProductMetric[];
}

export function computeRestaurantAnalytics(
  orders: readonly AnalyticsOrderInput[],
  days = 30,
  now: Date = new Date(),
): RestaurantAnalyticsSummary {
  const safeDays = Number.isFinite(days) && days > 0 ? Math.min(365, Math.round(days)) : 30;
  const periodStartMs = now.getTime() - safeDays * 24 * 60 * 60 * 1000;

  const todayY = now.getUTCFullYear();
  const todayM = now.getUTCMonth();
  const todayD = now.getUTCDate();

  let todayOrdersCount = 0;
  let todayRevenueKz = 0;
  let periodOrdersCount = 0;
  let periodRevenueKz = 0;
  let cancelledOrdersCount = 0;

  const byFulfillment = {
    ENTREGA: { count: 0, revenueKz: 0 },
    RETIRADA: { count: 0, revenueKz: 0 },
    MESA: { count: 0, revenueKz: 0 },
  };

  const hourBuckets = new Map<number, number>();
  const productTotals = new Map<string, { quantity: number; revenueKz: number }>();

  for (const order of orders) {
    const dt = order.createdAt instanceof Date ? order.createdAt : new Date(order.createdAt);
    if (Number.isNaN(dt.getTime())) continue;
    if (dt.getTime() < periodStartMs) continue;

    if (order.status === 'CANCELLED') {
      cancelledOrdersCount += 1;
      continue;
    }

    const totalKz = Number.isFinite(order.totalKz) && order.totalKz >= 0 ? order.totalKz : 0;
    periodOrdersCount += 1;
    periodRevenueKz += totalKz;

    if (
      dt.getUTCFullYear() === todayY &&
      dt.getUTCMonth() === todayM &&
      dt.getUTCDate() === todayD
    ) {
      todayOrdersCount += 1;
      todayRevenueKz += totalKz;
    }

    const fKey =
      order.fulfillmentType === 'MESA' || order.fulfillmentType === 'RETIRADA'
        ? order.fulfillmentType
        : 'ENTREGA';
    byFulfillment[fKey].count += 1;
    byFulfillment[fKey].revenueKz =
      Math.round((byFulfillment[fKey].revenueKz + totalKz) * 100) / 100;

    const hour = dt.getUTCHours();
    hourBuckets.set(hour, (hourBuckets.get(hour) ?? 0) + 1);

    for (const item of order.items) {
      const key = item.productName.trim() || 'Produto';
      const prev = productTotals.get(key) ?? { quantity: 0, revenueKz: 0 };
      const qty = Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 0;
      const sub = Number.isFinite(item.subtotalKz) && item.subtotalKz >= 0 ? item.subtotalKz : 0;
      productTotals.set(key, {
        quantity: prev.quantity + qty,
        revenueKz: Math.round((prev.revenueKz + sub) * 100) / 100,
      });
    }
  }

  let peakHour: number | null = null;
  let peakCount = 0;
  for (const [hr, cnt] of hourBuckets.entries()) {
    if (cnt > peakCount) {
      peakCount = cnt;
      peakHour = hr;
    }
  }

  const topProducts = Array.from(productTotals.entries())
    .map(([productName, stats]) => ({
      productName,
      quantity: stats.quantity,
      revenueKz: stats.revenueKz,
    }))
    .sort((a, b) => b.quantity - a.quantity || b.revenueKz - a.revenueKz)
    .slice(0, 5);

  const averageTicketKz =
    periodOrdersCount > 0 ? Math.round((periodRevenueKz / periodOrdersCount) * 100) / 100 : 0;

  return {
    days: safeDays,
    todayOrdersCount,
    todayRevenueKz: Math.round(todayRevenueKz * 100) / 100,
    periodOrdersCount,
    periodRevenueKz: Math.round(periodRevenueKz * 100) / 100,
    cancelledOrdersCount,
    averageTicketKz,
    peakHourLabel:
      peakHour !== null
        ? `${String(peakHour).padStart(2, '0')}:00–${String((peakHour + 1) % 24).padStart(2, '0')}:00`
        : null,
    byFulfillment,
    topProducts,
  };
}

export function formatDailyClosingWhatsappReport(params: {
  restaurantName: string;
  dateLabel?: string;
  analytics: RestaurantAnalyticsSummary;
}): string {
  const dateStr =
    params.dateLabel ??
    new Date().toLocaleDateString('pt-PT', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });

  const a = params.analytics;
  const lines: string[] = [
    `*Fecho do Dia — ${params.restaurantName}*`,
    `Data: ${dateStr}`,
    '',
    `*Hoje:* ${a.todayOrdersCount} ${a.todayOrdersCount === 1 ? 'pedido' : 'pedidos'} · ${formatKz(a.todayRevenueKz)}`,
    `*Últimos ${a.days} dias:* ${a.periodOrdersCount} pedidos · ${formatKz(a.periodRevenueKz)}`,
    `*Ticket médio:* ${formatKz(a.averageTicketKz)}`,
  ];

  if (a.peakHourLabel) {
    lines.push(`*Hora de ponta:* ${a.peakHourLabel}`);
  }

  lines.push(
    '',
    '*Por modalidade:*',
    `- Mesa: ${a.byFulfillment.MESA.count} (${formatKz(a.byFulfillment.MESA.revenueKz)})`,
    `- Levantamento: ${a.byFulfillment.RETIRADA.count} (${formatKz(a.byFulfillment.RETIRADA.revenueKz)})`,
    `- Entrega: ${a.byFulfillment.ENTREGA.count} (${formatKz(a.byFulfillment.ENTREGA.revenueKz)})`,
  );

  if (a.topProducts.length > 0) {
    lines.push('', '*Pratos mais pedidos:*');
    for (const item of a.topProducts) {
      lines.push(`- ${item.quantity}x ${item.productName} (${formatKz(item.revenueKz)})`);
    }
  }

  return lines.join('\n');
}
