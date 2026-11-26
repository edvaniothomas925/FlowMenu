import { formatKz } from './health.ts';
import type { FulfillmentType, OrderStatusValue } from './order.ts';
import { FULFILLMENT_LABELS } from './order.ts';

export type NotificationCategory =
  | 'TABLE_CALL'
  | 'TABLE_CALL_RESOLVED'
  | 'NEW_ORDER'
  | 'ORDER_STATUS'
  | 'NEW_REVIEW'
  | 'LOYALTY_REWARD'
  | 'SUBSCRIPTION_ALERT'
  | 'RENEWAL_SUBMITTED'
  | 'TEAM_ACCESS';

export type NotificationAudience = 'CUSTOMER' | 'RESTAURANT' | 'SUPER_ADMIN';

export type NotificationTone = 'urgent' | 'success' | 'warning' | 'info';

export interface UnifiedNotificationRecord {
  id: string;
  category: NotificationCategory;
  audience: NotificationAudience;
  restaurantId: string | null;
  restaurantName: string | null;
  restaurantSlug: string | null;
  orderId?: string | null;
  orderNumber?: string | null;
  status?: OrderStatusValue | null;
  title: string;
  message: string;
  actionPath: string | null;
  referenceId?: string | null;
  isRead: boolean;
  createdAt: string;
}

export const NOTIFICATION_CATEGORY_META: Record<
  NotificationCategory,
  {
    label: string;
    tone: NotificationTone;
    defaultActionLabel: string;
    playChime: boolean;
  }
> = {
  TABLE_CALL: {
    label: 'Chamada de Mesa',
    tone: 'urgent',
    defaultActionLabel: 'Ver mesas e pedidos',
    playChime: true,
  },
  TABLE_CALL_RESOLVED: {
    label: 'Atendimento na Mesa',
    tone: 'success',
    defaultActionLabel: 'Ver cardápio',
    playChime: false,
  },
  NEW_ORDER: {
    label: 'Novo Pedido',
    tone: 'urgent',
    defaultActionLabel: 'Abrir pedidos',
    playChime: true,
  },
  ORDER_STATUS: {
    label: 'Actualização do Pedido',
    tone: 'success',
    defaultActionLabel: 'Ver os meus pedidos',
    playChime: false,
  },
  NEW_REVIEW: {
    label: 'Nova Avaliação',
    tone: 'info',
    defaultActionLabel: 'Ver visão geral',
    playChime: false,
  },
  LOYALTY_REWARD: {
    label: 'Cartão de Fidelidade',
    tone: 'success',
    defaultActionLabel: 'Ver fidelidade',
    playChime: false,
  },
  SUBSCRIPTION_ALERT: {
    label: 'Subscrição e Plano',
    tone: 'warning',
    defaultActionLabel: 'Ver plano mensal',
    playChime: false,
  },
  RENEWAL_SUBMITTED: {
    label: 'Comprovativo Recebido',
    tone: 'warning',
    defaultActionLabel: 'Rever comprovativos',
    playChime: true,
  },
  TEAM_ACCESS: {
    label: 'Acesso de Equipa',
    tone: 'info',
    defaultActionLabel: 'Abrir painel',
    playChime: false,
  },
};

export function buildTableCallNotificationCopy(input: {
  restaurantName: string;
  tableLabel: string;
  callType: 'CHAMAR_EMPREGADO' | 'PEDIR_CONTA';
  notes?: string | null;
}): { title: string; message: string } {
  const isBill = input.callType === 'PEDIR_CONTA';
  const noteSuffix = input.notes?.trim() ? ` Nota: "${input.notes.trim()}".` : '';
  if (isBill) {
    return {
      title: `Mesa ${input.tableLabel} pediu a conta`,
      message: `Um cliente na Mesa ${input.tableLabel} (${input.restaurantName}) solicitou a conta para pagamento.${noteSuffix}`,
    };
  }
  return {
    title: `Mesa ${input.tableLabel} chamou o empregado`,
    message: `Um cliente na Mesa ${input.tableLabel} (${input.restaurantName}) solicitou atendimento na mesa.${noteSuffix}`,
  };
}

export function buildTableCallResolvedCopy(input: {
  restaurantName: string;
  tableLabel: string;
  callType: 'CHAMAR_EMPREGADO' | 'PEDIR_CONTA';
}): { title: string; message: string } {
  const isBill = input.callType === 'PEDIR_CONTA';
  if (isBill) {
    return {
      title: `Conta da Mesa ${input.tableLabel} confirmada`,
      message: `A equipa de ${input.restaurantName} confirmou o pedido da conta para a Mesa ${input.tableLabel}.`,
    };
  }
  return {
    title: `Empregado a caminho da Mesa ${input.tableLabel}`,
    message: `A equipa de ${input.restaurantName} já recebeu e atendeu o chamado da Mesa ${input.tableLabel}.`,
  };
}

export function buildNewOrderRestaurantNotificationCopy(input: {
  restaurantName: string;
  orderNumber: string;
  customerName: string;
  fulfillmentType: FulfillmentType;
  tableLabel?: string | null;
  totalKz: number;
}): { title: string; message: string } {
  const modeLabel =
    input.fulfillmentType === 'MESA' && input.tableLabel?.trim()
      ? `Mesa ${input.tableLabel.trim()}`
      : FULFILLMENT_LABELS[input.fulfillmentType];
  return {
    title: `Novo pedido #${input.orderNumber} (${formatKz(input.totalKz)})`,
    message: `${input.customerName} enviou um pedido em ${input.restaurantName} · ${modeLabel}.`,
  };
}

export function buildNewReviewNotificationCopy(input: {
  restaurantName: string;
  orderNumber: string;
  customerName: string;
  rating: number;
  comment?: string | null;
}): { title: string; message: string } {
  const stars = '★'.repeat(Math.max(1, Math.min(5, Math.round(input.rating))));
  const snippet = input.comment?.trim() ? ` "${input.comment.trim().slice(0, 90)}"` : '';
  return {
    title: `Nova avaliação ${stars} (${input.rating}/5)`,
    message: `${input.customerName} avaliou o pedido #${input.orderNumber} em ${input.restaurantName}.${snippet}`,
  };
}

export function buildLoyaltyRedeemedNotificationCopy(input: {
  restaurantName: string;
  rewardText?: string | null;
}): { title: string; message: string } {
  const reward = input.rewardText?.trim() || 'Prémio de fidelidade';
  return {
    title: `Prémio resgatado em ${input.restaurantName}`,
    message: `O restaurante validou o resgate do seu cartão de fidelidade: ${reward}.`,
  };
}

export function buildLoyaltyRedeemedOnOrderCopy(input: {
  restaurantName: string;
  orderNumber: string;
  customerName: string;
  rewardText?: string | null;
}): { title: string; message: string } {
  const reward = input.rewardText?.trim() || 'Prémio de fidelidade';
  return {
    title: `Prémio activado no pedido #${input.orderNumber}`,
    message: `${input.customerName} activou o cartão de fidelidade (${reward}) no pedido #${input.orderNumber} em ${input.restaurantName}.`,
  };
}

export function buildCustomerOrderCancelledRestaurantCopy(input: {
  restaurantName: string;
  orderNumber: string;
  customerName: string;
}): { title: string; message: string } {
  return {
    title: `Pedido #${input.orderNumber} cancelado pelo cliente`,
    message: `${input.customerName} cancelou o pedido #${input.orderNumber} em ${input.restaurantName} antes da confirmação.`,
  };
}

export function buildRenewalSubmittedNotificationCopy(input: {
  restaurantName: string;
  planLabel: string;
  cycleLabel: string;
  amountKz: number;
}): { title: string; message: string } {
  return {
    title: `Novo comprovativo — ${input.restaurantName}`,
    message: `${input.restaurantName} submeteu comprovativo para o plano ${input.planLabel} (${input.cycleLabel} · ${formatKz(input.amountKz)}).`,
  };
}

export function buildSubscriptionDecisionNotificationCopy(input: {
  restaurantName: string;
  approved: boolean;
  planLabel: string;
  expiresAt?: Date | string | null;
  notes?: string | null;
}): { title: string; message: string } {
  if (input.approved) {
    const expStr = input.expiresAt
      ? new Date(input.expiresAt).toLocaleDateString('pt-PT')
      : 'data configurada';
    return {
      title: `Renovação aprovada · ${input.restaurantName}`,
      message: `O plano ${input.planLabel} de ${input.restaurantName} foi activado com validade até ${expStr}.`,
    };
  }
  const noteSuffix = input.notes?.trim() ? ` Motivo: ${input.notes.trim()}` : '';
  return {
    title: `Comprovativo não aprovado · ${input.restaurantName}`,
    message: `O pedido de renovação do plano ${input.planLabel} para ${input.restaurantName} foi rejeitado.${noteSuffix}`,
  };
}

export function buildSubscriptionUpdatedNotificationCopy(input: {
  restaurantName: string;
  planLabel: string;
  statusLabel: string;
  expiresAt?: Date | string | null;
}): { title: string; message: string } {
  const expSuffix = input.expiresAt
    ? ` Validade: ${new Date(input.expiresAt).toLocaleDateString('pt-PT')}.`
    : '';
  return {
    title: `Plano actualizado · ${input.restaurantName}`,
    message: `A subscrição de ${input.restaurantName} foi actualizada para ${input.planLabel} (${input.statusLabel}).${expSuffix}`,
  };
}

export function buildTeamAddedNotificationCopy(input: {
  restaurantName: string;
  roleLabel: string;
}): { title: string; message: string } {
  return {
    title: `Adicionado à equipa de ${input.restaurantName}`,
    message: `Agora tem acesso ao painel de ${input.restaurantName} com o perfil de ${input.roleLabel}.`,
  };
}
