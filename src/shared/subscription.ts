import { PLAN_LABELS, formatKz } from './health.ts';
import type { PlanTierId, SubscriptionStatusId } from './health.ts';
import type { RestaurantStatus } from '../types/auth.ts';

export type BillingWarningLevel = 'NONE' | 'EXPIRING_SOON' | 'PAST_DUE' | 'SUSPENDED';

export type SuspensionReason =
  | 'EXPIRED'
  | 'SUBSCRIPTION_SUSPENDED'
  | 'SUBSCRIPTION_CANCELLED'
  | 'MANUAL_SUSPENSION'
  | null;

export interface SubscriptionEvaluationInput {
  restaurantStatus: RestaurantStatus;
  subscription: {
    id: string;
    plan: PlanTierId;
    status: SubscriptionStatusId;
    monthlyFeeKz: number;
    startsAt: string | Date;
    expiresAt: string | Date | null;
  } | null;
  now?: Date;
}

export interface SubscriptionEvaluationResult {
  warningLevel: BillingWarningLevel;
  isSuspended: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
  needsRenewal: boolean;
  suspensionReason: SuspensionReason;
  daysUntilExpiration: number | null;
  daysOverdue: number | null;
  expiresAtIso: string | null;
  headline: string | null;
  message: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function formatDatePtUtc(date: Date): string {
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = date.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

export function parseExpirationDateInput(value: string | null | undefined): Date | null {
  if (!value || !value.trim()) return null;
  const trimmed = value.trim();
  if (DATE_ONLY_REGEX.test(trimmed)) {
    const endOfDay = new Date(`${trimmed}T23:59:59.999Z`);
    return Number.isNaN(endOfDay.getTime()) ? null : endOfDay;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function parseStartDateInput(value: string | null | undefined): Date | null {
  if (!value || !value.trim()) return null;
  const trimmed = value.trim();
  if (DATE_ONLY_REGEX.test(trimmed)) {
    const startOfDay = new Date(`${trimmed}T00:00:00.000Z`);
    return Number.isNaN(startOfDay.getTime()) ? null : startOfDay;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function computeRenewedExpirationDate(
  currentExpiresAt: string | Date | null | undefined,
  now: Date = new Date(),
  days = 30,
): Date {
  const safeDays = Number.isFinite(days) && days > 0 ? Math.round(days) : 30;
  let baseMs = now.getTime();
  if (currentExpiresAt) {
    const parsed = currentExpiresAt instanceof Date ? currentExpiresAt : new Date(currentExpiresAt);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > baseMs) {
      baseMs = parsed.getTime();
    }
  }
  const target = new Date(baseMs + safeDays * DAY_MS);
  target.setUTCHours(23, 59, 59, 999);
  return target;
}

export function evaluateSubscriptionAccess(
  input: SubscriptionEvaluationInput,
): SubscriptionEvaluationResult {
  const now = input.now ?? new Date();
  const sub = input.subscription;

  if (!sub) {
    if (input.restaurantStatus === 'SUSPENDED') {
      return {
        warningLevel: 'SUSPENDED',
        isSuspended: true,
        isExpired: false,
        isExpiringSoon: false,
        needsRenewal: true,
        suspensionReason: 'MANUAL_SUSPENSION',
        daysUntilExpiration: null,
        daysOverdue: null,
        expiresAtIso: null,
        headline: 'Conta de restaurante suspensa',
        message:
          'Este estabelecimento está temporariamente suspenso. Regularize a assinatura junto da FlowBusiness para reactivar o cardápio público.',
      };
    }

    return {
      warningLevel: 'NONE',
      isSuspended: false,
      isExpired: false,
      isExpiringSoon: false,
      needsRenewal: false,
      suspensionReason: null,
      daysUntilExpiration: null,
      daysOverdue: null,
      expiresAtIso: null,
      headline: null,
      message: null,
    };
  }

  let expiresAtDate: Date | null = null;
  if (sub.expiresAt) {
    const parsed = sub.expiresAt instanceof Date ? sub.expiresAt : new Date(sub.expiresAt);
    if (!Number.isNaN(parsed.getTime())) {
      expiresAtDate = parsed;
    }
  }

  const expiresAtIso = expiresAtDate ? expiresAtDate.toISOString() : null;
  const isExpired = Boolean(expiresAtDate && expiresAtDate.getTime() < now.getTime());

  let daysUntilExpiration: number | null = null;
  let daysOverdue: number | null = null;

  if (expiresAtDate) {
    const diffMs = expiresAtDate.getTime() - now.getTime();
    if (diffMs < 0) {
      daysUntilExpiration = 0;
      daysOverdue = Math.max(1, Math.floor(Math.abs(diffMs) / DAY_MS) || 1);
    } else {
      daysUntilExpiration = Math.max(0, Math.ceil(diffMs / DAY_MS));
    }
  }

  const planLabel = PLAN_LABELS[sub.plan] ?? sub.plan;
  const feeLabel = formatKz(sub.monthlyFeeKz);

  if (sub.status === 'CANCELLED') {
    return {
      warningLevel: 'SUSPENDED',
      isSuspended: true,
      isExpired,
      isExpiringSoon: false,
      needsRenewal: true,
      suspensionReason: 'SUBSCRIPTION_CANCELLED',
      daysUntilExpiration,
      daysOverdue,
      expiresAtIso,
      headline: 'Assinatura cancelada — conta suspensa',
      message: `A assinatura do plano ${planLabel} (${feeLabel}/mês) foi cancelada. Renove a mensalidade para reactivar a conta e publicar novamente o cardápio.`,
    };
  }

  if (isExpired || sub.status === 'SUSPENDED' || input.restaurantStatus === 'SUSPENDED') {
    const suspensionReason: SuspensionReason = isExpired
      ? 'EXPIRED'
      : sub.status === 'SUSPENDED'
        ? 'SUBSCRIPTION_SUSPENDED'
        : 'MANUAL_SUSPENSION';

    const expiredDateText = expiresAtDate ? ` em ${formatDatePtUtc(expiresAtDate)}` : '';

    return {
      warningLevel: 'SUSPENDED',
      isSuspended: true,
      isExpired,
      isExpiringSoon: false,
      needsRenewal: true,
      suspensionReason,
      daysUntilExpiration,
      daysOverdue,
      expiresAtIso,
      headline: isExpired
        ? 'Conta suspensa — mensalidade expirada'
        : 'Conta suspensa — renove a mensalidade',
      message: isExpired
        ? `A mensalidade do plano ${planLabel} (${feeLabel}/mês) expirou${expiredDateText}. Renove a mensalidade para reactivar o cardápio público e voltar a receber pedidos.`
        : `A assinatura do plano ${planLabel} (${feeLabel}/mês) está suspensa por falta de renovação. Regularize a mensalidade para reactivar o estabelecimento.`,
    };
  }

  if (sub.status === 'PAST_DUE') {
    return {
      warningLevel: 'PAST_DUE',
      isSuspended: false,
      isExpired: false,
      isExpiringSoon: false,
      needsRenewal: true,
      suspensionReason: null,
      daysUntilExpiration,
      daysOverdue: null,
      expiresAtIso,
      headline: 'Mensalidade em atraso — renove para evitar suspensão',
      message: `O pagamento do plano ${planLabel} (${feeLabel}/mês) encontra-se em atraso. Renove a mensalidade para evitar a suspensão automática do cardápio.`,
    };
  }

  if (sub.status === 'ACTIVE' && daysUntilExpiration !== null && daysUntilExpiration <= 5) {
    const expiryDateText = expiresAtDate ? formatDatePtUtc(expiresAtDate) : '';
    const duePhrase =
      daysUntilExpiration <= 1
        ? 'A sua mensalidade vence hoje — renove agora'
        : `A sua mensalidade expira em ${daysUntilExpiration} dias`;

    return {
      warningLevel: 'EXPIRING_SOON',
      isSuspended: false,
      isExpired: false,
      isExpiringSoon: true,
      needsRenewal: true,
      suspensionReason: null,
      daysUntilExpiration,
      daysOverdue: null,
      expiresAtIso,
      headline: duePhrase,
      message: `O plano ${planLabel} (${feeLabel}/mês) é válido até ${expiryDateText}. Renove a mensalidade atempadamente para manter o cardápio activo sem interrupções.`,
    };
  }

  return {
    warningLevel: 'NONE',
    isSuspended: false,
    isExpired: false,
    isExpiringSoon: false,
    needsRenewal: false,
    suspensionReason: null,
    daysUntilExpiration,
    daysOverdue: null,
    expiresAtIso,
    headline: null,
    message: null,
  };
}

export function buildRenewalRequestMessage(params: {
  restaurantName: string;
  restaurantSlug: string;
  plan: PlanTierId;
  monthlyFeeKz: number;
  expiresAt: string | Date | null;
  cycleLabel?: string;
  totalAmountKz?: number;
}): string {
  const planName = PLAN_LABELS[params.plan] ?? params.plan;
  const expiryNote = params.expiresAt
    ? (() => {
        const d = params.expiresAt instanceof Date ? params.expiresAt : new Date(params.expiresAt);
        return Number.isNaN(d.getTime()) ? '' : ` (validade: ${formatDatePtUtc(d)})`;
      })()
    : '';
  const cycleLine =
    params.cycleLabel && params.totalAmountKz !== undefined
      ? `Plano: ${planName} · ${params.cycleLabel} — Total: ${formatKz(params.totalAmountKz)}${expiryNote}.`
      : `Plano: ${planName} — ${formatKz(params.monthlyFeeKz)}/mês${expiryNote}.`;

  return [
    `Olá equipa FlowBusiness,`,
    `Solicito a renovação da mensalidade do restaurante *${params.restaurantName}* (/menu/${params.restaurantSlug}).`,
    cycleLine,
    `Aguardo os dados de pagamento (IBAN / Multicaixa Express) para envio do comprovativo.`,
  ].join('\n');
}
