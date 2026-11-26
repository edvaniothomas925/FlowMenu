import { formatKz } from './health.ts';
import type { FulfillmentType, OrderStatusValue } from './order.ts';

export type CustomerPreferredPaymentMethod =
  | 'MULTICAIXA_EXPRESS'
  | 'TPA'
  | 'TRANSFERENCIA'
  | 'NUMERARIO';

export const CUSTOMER_PAYMENT_LABELS: Record<CustomerPreferredPaymentMethod, string> = {
  MULTICAIXA_EXPRESS: 'Multicaixa Express',
  TPA: 'TPA / Cartão',
  TRANSFERENCIA: 'Transferência IBAN',
  NUMERARIO: 'Numerário (Dinheiro)',
};

export interface CustomerOrderStats {
  activeOrdersCount: number;
  completedOrdersCount: number;
  cancelledOrdersCount: number;
  monthSpentKz: number;
  uniqueRestaurantsCount: number;
}

export function canCustomerCancelOrder(status: OrderStatusValue | string): boolean {
  return status === 'PENDING';
}

export function isOrderActiveStatus(status: OrderStatusValue | string): boolean {
  return (
    status === 'PENDING' ||
    status === 'CONFIRMED' ||
    status === 'PREPARING' ||
    status === 'READY'
  );
}

export function parseStoredOptionIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 60 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= 30) break;
  }
  return out;
}

export function computeCustomerOrderStats(
  orders: ReadonlyArray<{
    restaurantId?: string;
    status: OrderStatusValue | string;
    totalKz: number;
    createdAt: string | Date;
  }>,
  now: Date = new Date(),
): CustomerOrderStats {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();

  let activeOrdersCount = 0;
  let completedOrdersCount = 0;
  let cancelledOrdersCount = 0;
  let monthSpentKz = 0;
  const restaurantSet = new Set<string>();

  for (const order of orders) {
    if (order.restaurantId) {
      restaurantSet.add(order.restaurantId);
    }

    if (isOrderActiveStatus(order.status)) {
      activeOrdersCount += 1;
    } else if (order.status === 'COMPLETED') {
      completedOrdersCount += 1;
    } else if (order.status === 'CANCELLED') {
      cancelledOrdersCount += 1;
    }

    if (order.status !== 'CANCELLED') {
      const dt = order.createdAt instanceof Date ? order.createdAt : new Date(order.createdAt);
      if (
        !Number.isNaN(dt.getTime()) &&
        dt.getUTCFullYear() === year &&
        dt.getUTCMonth() === month
      ) {
        const val = Number.isFinite(order.totalKz) && order.totalKz >= 0 ? order.totalKz : 0;
        monthSpentKz = Math.round((monthSpentKz + val) * 100) / 100;
      }
    }
  }

  return {
    activeOrdersCount,
    completedOrdersCount,
    cancelledOrdersCount,
    monthSpentKz,
    uniqueRestaurantsCount: restaurantSet.size,
  };
}

export interface TableTabOrderInput {
  id: string;
  orderNumber: string;
  tableLabel?: string | null;
  fulfillmentType?: FulfillmentType | string;
  status: OrderStatusValue | string;
  totalKz: number;
  createdAt: string | Date;
  items: ReadonlyArray<{
    productName: string;
    quantity: number;
    subtotalKz: number;
  }>;
}

export interface OpenTableTabSummary {
  tableLabel: string | null;
  ordersCount: number;
  itemsCount: number;
  totalKz: number;
  orders: TableTabOrderInput[];
}

export function computeOpenTableTabSummary(
  orders: readonly TableTabOrderInput[],
  now: Date = new Date(),
  windowHours = 12,
): OpenTableTabSummary | null {
  const cutoffMs = now.getTime() - windowHours * 60 * 60 * 1000;
  const recentTableOrders = orders.filter((order) => {
    if (order.fulfillmentType !== 'MESA' || order.status === 'CANCELLED') return false;
    const dt = order.createdAt instanceof Date ? order.createdAt : new Date(order.createdAt);
    return !Number.isNaN(dt.getTime()) && dt.getTime() >= cutoffMs;
  });

  if (recentTableOrders.length === 0) return null;

  let totalKz = 0;
  let itemsCount = 0;
  let latestTableLabel: string | null = null;

  for (const order of recentTableOrders) {
    if (!latestTableLabel && order.tableLabel?.trim()) {
      latestTableLabel = order.tableLabel.trim();
    }
    const amt = Number.isFinite(order.totalKz) && order.totalKz >= 0 ? order.totalKz : 0;
    totalKz = Math.round((totalKz + amt) * 100) / 100;
    for (const item of order.items) {
      itemsCount += Math.max(0, item.quantity);
    }
  }

  return {
    tableLabel: latestTableLabel,
    ordersCount: recentTableOrders.length,
    itemsCount,
    totalKz,
    orders: recentTableOrders,
  };
}

export function formatSplitBillShareMessage(input: {
  restaurantName: string;
  tableLabel?: string | null;
  orders: ReadonlyArray<{
    orderNumber: string;
    totalKz: number;
    items: ReadonlyArray<{ productName: string; quantity: number; subtotalKz: number }>;
  }>;
  totalKz: number;
  splitCount?: number;
  paymentExpressPhone?: string | null;
  paymentIban?: string | null;
  paymentAccountHolder?: string | null;
}): string {
  const safeSplit =
    input.splitCount && Number.isFinite(input.splitCount) && input.splitCount > 1
      ? Math.min(20, Math.round(input.splitCount))
      : 1;

  const lines: string[] = [
    `*Resumo da Conta — ${input.restaurantName}*`,
    ...(input.tableLabel?.trim() ? [`Mesa: ${input.tableLabel.trim()}`] : []),
    `Pedidos incluídos: ${input.orders.map((o) => `#${o.orderNumber}`).join(', ')}`,
    '',
  ];

  for (const order of input.orders) {
    for (const item of order.items) {
      lines.push(`- ${item.quantity}x ${item.productName} (${formatKz(item.subtotalKz)})`);
    }
  }

  lines.push('', `*Total Geral: ${formatKz(input.totalKz)}*`);

  if (safeSplit > 1) {
    const perPerson = Math.round((input.totalKz / safeSplit) * 100) / 100;
    lines.push(`*Divisão (${safeSplit} pessoas): ${formatKz(perPerson)} cada*`);
  }

  if (input.paymentExpressPhone?.trim() || input.paymentIban?.trim()) {
    lines.push('', '*Dados para Pagamento:*');
    if (input.paymentExpressPhone?.trim()) {
      lines.push(`Multicaixa Express: ${input.paymentExpressPhone.trim()}`);
    }
    if (input.paymentIban?.trim()) {
      lines.push(`IBAN: ${input.paymentIban.trim()}`);
    }
    if (input.paymentAccountHolder?.trim()) {
      lines.push(`Titular: ${input.paymentAccountHolder.trim()}`);
    }
  }

  return lines.join('\n');
}

export function extractHabitualProductIds(
  orders: ReadonlyArray<{
    status: OrderStatusValue | string;
    items: ReadonlyArray<{ productId: string | null; quantity: number }>;
  }>,
  availableProductIds: ReadonlySet<string>,
  limit = 4,
): string[] {
  const counts = new Map<string, number>();
  for (const order of orders) {
    if (order.status === 'CANCELLED') continue;
    for (const item of order.items) {
      if (!item.productId || !availableProductIds.has(item.productId)) continue;
      counts.set(item.productId, (counts.get(item.productId) ?? 0) + Math.max(1, item.quantity));
    }
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([productId]) => productId);
}
