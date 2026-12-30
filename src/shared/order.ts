import { formatKz } from './health.ts';
import {
  parseProductOptionGroups,
  validateAndComputeProductSelection,
} from './productOptions.ts';

export type OrderStatusValue =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY'
  | 'COMPLETED'
  | 'CANCELLED';

export const ORDER_STATUS_META: Record<
  OrderStatusValue,
  { label: string; className: string }
> = {
  PENDING: { label: 'Pendente', className: 'text-[#D97706]' },
  CONFIRMED: { label: 'Confirmado', className: 'text-[#0B3B2B]' },
  PREPARING: { label: 'Em Preparação', className: 'text-[#2563EB]' },
  READY: { label: 'Pronto', className: 'text-[#16A34A]' },
  COMPLETED: { label: 'Concluído', className: 'text-[#166534]' },
  CANCELLED: { label: 'Cancelado', className: 'text-[#DC2626]' },
};

export const ALLOWED_ORDER_STATUS_TRANSITIONS: Record<
  OrderStatusValue,
  readonly OrderStatusValue[]
> = {
  PENDING: ['CONFIRMED', 'PREPARING', 'READY', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'READY', 'COMPLETED', 'CANCELLED'],
  PREPARING: ['READY', 'COMPLETED', 'CANCELLED'],
  READY: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export function isAllowedOrderStatusTransition(
  from: OrderStatusValue,
  to: OrderStatusValue,
): boolean {
  if (from === to) {
    return true;
  }
  return ALLOWED_ORDER_STATUS_TRANSITIONS[from].includes(to);
}

export type FulfillmentType = 'ENTREGA' | 'RETIRADA' | 'MESA';

export const FULFILLMENT_LABELS: Record<FulfillmentType, string> = {
  ENTREGA: 'Entrega ao Domicílio',
  RETIRADA: 'Levantamento no Balcão',
  MESA: 'Consumo na Mesa',
};

export interface OrderLineInput {
  productId: string;
  quantity: number;
  selectedOptionIds?: string[];
}

export interface AuthoritativeProductInfo {
  id: string;
  name: string;
  priceKz: number;
  promoPriceKz?: number | null;
  optionsJson?: unknown;
}

export interface ComputedOrderLine {
  productId: string;
  productName: string;
  unitPriceKz: number;
  quantity: number;
  subtotalKz: number;
  selectedOptionsSummary: string | null;
  selectedOptionIds: string[];
}

export function normalizeWhatsappNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (!digits) return null;

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  // Angola local 9-digit mobile format (e.g. 923000000 -> 244923000000)
  if (digits.length === 9 && digits.startsWith('9')) {
    digits = `244${digits}`;
  }

  if (digits.length < 8 || digits.length > 15) {
    return null;
  }

  return digits;
}

export function mergeOrderQuantities(items: readonly OrderLineInput[]): OrderLineInput[] {
  const grouped = new Map<
    string,
    { productId: string; quantity: number; selectedOptionIds: string[] }
  >();
  for (const item of items) {
    const normalizedOpts = Array.from(
      new Set((item.selectedOptionIds ?? []).map((s) => s.trim()).filter(Boolean)),
    ).sort();
    const key = `${item.productId}::${normalizedOpts.join(',')}`;
    const prev = grouped.get(key);
    if (prev) {
      prev.quantity += item.quantity;
    } else {
      grouped.set(key, {
        productId: item.productId,
        quantity: item.quantity,
        selectedOptionIds: normalizedOpts,
      });
    }
  }
  return Array.from(grouped.values()).map((entry) =>
    entry.selectedOptionIds.length > 0
      ? {
          productId: entry.productId,
          quantity: entry.quantity,
          selectedOptionIds: entry.selectedOptionIds,
        }
      : {
          productId: entry.productId,
          quantity: entry.quantity,
        },
  );
}

export function computeOrderSummary(
  requestedItems: readonly OrderLineInput[],
  productMap: ReadonlyMap<string, AuthoritativeProductInfo>,
): { lines: ComputedOrderLine[]; totalKz: number } {
  const merged = mergeOrderQuantities(requestedItems);
  const lines: ComputedOrderLine[] = [];
  let totalKz = 0;

  for (const reqItem of merged) {
    const product = productMap.get(reqItem.productId);
    if (!product) {
      throw new Error(`PRODUCT_UNAVAILABLE:${reqItem.productId}`);
    }
    const groups = parseProductOptionGroups(product.optionsJson);
    const selection = validateAndComputeProductSelection(
      Number(product.priceKz),
      product.promoPriceKz ?? null,
      groups,
      reqItem.selectedOptionIds,
    );
    const subtotalKz = Math.round(selection.unitPriceKz * reqItem.quantity * 100) / 100;
    totalKz = Math.round((totalKz + subtotalKz) * 100) / 100;

    lines.push({
      productId: product.id,
      productName: product.name,
      unitPriceKz: selection.unitPriceKz,
      quantity: reqItem.quantity,
      subtotalKz,
      selectedOptionsSummary: selection.summaryLabel,
      selectedOptionIds: selection.normalizedOptionIds,
    });
  }

  return { lines, totalKz };
}

export function formatWhatsappOrderMessage(input: {
  restaurantName: string;
  orderNumber: string;
  customerName: string;
  customerPhone?: string | null;
  fulfillmentType?: 'MESA' | 'RETIRADA' | 'ENTREGA';
  tableLabel?: string | null;
  deliveryAddress?: string | null;
  customerLocationUrl?: string | null;
  deliveryFeeKz?: number;
  notes?: string | null;
  loyaltyRewardText?: string | null;
  items: ReadonlyArray<{
    productName: string;
    quantity: number;
    subtotalKz: number;
    selectedOptionsSummary?: string | null;
  }>;
  totalKz: number;
}): string {
  const fulfillmentLabel =
    input.fulfillmentType === 'MESA'
      ? 'Consumo na Mesa'
      : input.fulfillmentType === 'RETIRADA'
        ? 'Levantamento no Balcão'
        : 'Entrega ao Domicílio';

  const lines: string[] = [
    `*Novo Pedido — ${input.restaurantName}*`,
    `Pedido: #${input.orderNumber}`,
    `Modalidade: ${fulfillmentLabel}`,
    `Cliente: ${input.customerName}`,
  ];

  if (input.customerPhone?.trim()) {
    lines.push(`Telefone: ${input.customerPhone.trim()}`);
  }
  if (input.fulfillmentType === 'MESA' && input.tableLabel?.trim()) {
    lines.push(`Mesa: ${input.tableLabel.trim()}`);
  } else if (input.deliveryAddress?.trim()) {
    lines.push(
      `${input.fulfillmentType === 'MESA' ? 'Mesa' : 'Entrega / Local'}: ${input.deliveryAddress.trim()}`,
    );
  }
  if (input.customerLocationUrl) {
    lines.push(`Localização GPS: ${input.customerLocationUrl}`);
  }

  lines.push('', '*Itens do Pedido:*');
  for (const item of input.items) {
    const optSuffix = item.selectedOptionsSummary?.trim()
      ? ` — _${item.selectedOptionsSummary.trim()}_`
      : '';
    lines.push(`- ${item.quantity}x ${item.productName} (${formatKz(item.subtotalKz)})${optSuffix}`);
  }

  if (input.deliveryFeeKz && input.deliveryFeeKz > 0) {
    lines.push(`- Taxa de entrega: ${formatKz(input.deliveryFeeKz)}`);
  }

  if (input.loyaltyRewardText?.trim()) {
    lines.push(`- *Fidelidade activada:* ${input.loyaltyRewardText.trim()}`);
  }

  lines.push('', `*Total: ${formatKz(input.totalKz)}*`);

  if (input.notes?.trim()) {
    lines.push(`Observações: ${input.notes.trim()}`);
  }

  return lines.join('\n');
}

export function buildWhatsappClickToChatUrl(
  whatsappNumber: string | null | undefined,
  message: string,
): string | null {
  const digits = normalizeWhatsappNumber(whatsappNumber);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function buildOrderStatusNotificationCopy(
  orderNumber: string,
  restaurantName: string,
  status: OrderStatusValue,
): { title: string; message: string } {
  switch (status) {
    case 'PENDING':
      return {
        title: `Pedido #${orderNumber} recebido`,
        message: `${restaurantName} recebeu o seu pedido e irá confirmá-lo em breve.`,
      };
    case 'CONFIRMED':
      return {
        title: `Pedido #${orderNumber} confirmado`,
        message: `${restaurantName} confirmou o seu pedido e já o encaminhou para a cozinha.`,
      };
    case 'PREPARING':
      return {
        title: `Pedido #${orderNumber} em preparação`,
        message: `O seu pedido em ${restaurantName} está a ser preparado neste momento.`,
      };
    case 'READY':
      return {
        title: `Pedido #${orderNumber} pronto`,
        message: `Boas notícias! O seu pedido em ${restaurantName} já está pronto.`,
      };
    case 'COMPLETED':
      return {
        title: `Pedido #${orderNumber} concluído`,
        message: `O seu pedido em ${restaurantName} foi concluído. Bom apetite!`,
      };
    case 'CANCELLED':
      return {
        title: `Pedido #${orderNumber} cancelado`,
        message: `O seu pedido em ${restaurantName} foi cancelado. Contacte o restaurante em caso de dúvida.`,
      };
  }
}

export function formatCustomerStatusWhatsappMessage(input: {
  restaurantName: string;
  orderNumber: string;
  customerName: string;
  status: OrderStatusValue;
}): string {
  const statusLabel = ORDER_STATUS_META[input.status].label;
  return [
    `Olá ${input.customerName},`,
    `Actualização do seu pedido *#${input.orderNumber}* em *${input.restaurantName}*:`,
    `Estado actual: *${statusLabel}*`,
  ].join('\n');
}

export function extractMenuTargetFromQrValue(
  rawValue: string | null | undefined,
): { slug: string; tableLabel: string | null } | null {
  if (!rawValue) return null;
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:')
  ) {
    return null;
  }

  const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  // Full URL (http/https)
  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      const match = parsed.pathname.match(/\/menu\/([a-z0-9-]+)\/?$/i);
      const candidate = match?.[1]?.toLowerCase() ?? '';
      if (candidate.length >= 3 && slugPattern.test(candidate)) {
        const mesa = parsed.searchParams.get('mesa')?.trim().slice(0, 40) || null;
        return { slug: candidate, tableLabel: mesa };
      }
      return null;
    } catch {
      return null;
    }
  }

  // Relative path (/menu/slug?mesa=04)
  const pathMatch = trimmed.match(/^\/?menu\/([a-z0-9-]+)(?:[?#](.*))?$/i);
  if (pathMatch?.[1]) {
    const candidate = pathMatch[1].toLowerCase();
    if (candidate.length >= 3 && slugPattern.test(candidate)) {
      let tableLabel: string | null = null;
      if (pathMatch[2]) {
        const q = new URLSearchParams(pathMatch[2].split('#')[0]);
        tableLabel = q.get('mesa')?.trim().slice(0, 40) || null;
      }
      return { slug: candidate, tableLabel };
    }
    return null;
  }

  // Bare slug
  if (lower.length >= 3 && slugPattern.test(lower)) {
    return { slug: lower, tableLabel: null };
  }

  return null;
}

export function extractMenuSlugFromQrValue(rawValue: string | null | undefined): string | null {
  return extractMenuTargetFromQrValue(rawValue)?.slug ?? null;
}

export function getContrastTextColor(hexColor: string): '#FFFFFF' | '#0F1F18' {
  const clean = hexColor.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return '#FFFFFF';
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  // Relative luminance heuristic (YIQ)
  const brightness = (r * 299 + g * 587 + b * 114) / 1000;
  return brightness >= 150 ? '#0F1F18' : '#FFFFFF';
}
