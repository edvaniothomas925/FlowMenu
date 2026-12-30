export type DatabaseState = 'connected' | 'unconfigured' | 'error';

export interface DatabaseProbe {
  configured: boolean;
  state: DatabaseState;
  latencyMs: number | null;
  schemaReady: boolean;
  tableCount: number;
  expectedTableCount?: number;
  message: string;
}

export interface HealthReport {
  service: string;
  phase: number;
  apiReady: boolean;
  timestamp: string;
  runtime: {
    nodeVersion: string;
    environment: string;
  };
  database: DatabaseProbe;
}

export interface SchemaModelSummary {
  name: string;
  table: string;
  tenantScoped: boolean;
  purpose: string;
}

export interface CommercialPlanSpec {
  id: 'START' | 'PRO' | 'PREMIUM';
  name: string;
  audience: string;
  setupFeeKz: number;
  monthlyFeeKz: number;
  features: readonly string[];
}

export const PHASE1_MODELS: readonly SchemaModelSummary[] = [
  { name: 'User', table: 'users', tenantScoped: false, purpose: 'Contas de utilizador e papel global (USER / SUPER_ADMIN).' },
  { name: 'Restaurant', table: 'restaurants', tenantScoped: false, purpose: 'Entidade principal do estabelecimento com slug público único.' },
  { name: 'Membership', table: 'memberships', tenantScoped: true, purpose: 'Associação multi-tenant entre utilizador e restaurante (ADMIN / STAFF).' },
  { name: 'Menu', table: 'menus', tenantScoped: true, purpose: 'Cardápios do restaurante com controlo de publicação.' },
  { name: 'Category', table: 'categories', tenantScoped: true, purpose: 'Secções ordenadas do cardápio (Entradas, Pratos, Bebidas).' },
  { name: 'Product', table: 'products', tenantScoped: true, purpose: 'Itens do cardápio com preço decimal em Kz, destaque e disponibilidade.' },
  { name: 'Order', table: 'orders', tenantScoped: true, purpose: 'Registo de pedidos confirmados e encaminhados para WhatsApp.' },
  { name: 'OrderItem', table: 'order_items', tenantScoped: false, purpose: 'Snapshot imutável de nome e preço unitário no momento do pedido.' },
  { name: 'Subscription', table: 'subscriptions', tenantScoped: true, purpose: 'Plano contratado (START, PRO, PREMIUM), vigência e estado.' },
  { name: 'Payment', table: 'payments', tenantScoped: true, purpose: 'Histórico de pagamentos manuais registados pela FlowBusiness.' },
  { name: 'Theme', table: 'themes', tenantScoped: true, purpose: 'Identidade visual configurável por restaurante.' },
  { name: 'RestaurantSettings', table: 'restaurant_settings', tenantScoped: true, purpose: 'WhatsApp, morada, horários e regras operacionais.' },
] as const;

export const COMMERCIAL_PLANS: readonly CommercialPlanSpec[] = [
  {
    id: 'START',
    name: 'Start',
    audience: 'Para cafés e casas locais a digitalizar o primeiro cardápio',
    setupFeeKz: 15000,
    monthlyFeeKz: 3000,
    features: [
      'Cardápio digital público consultivo',
      'App instalável (PWA) e consulta offline de cardápios já carregados',
      'Categorias e produtos ilimitados',
      'QR Code geral e filtro por localização',
      '1 administrador do estabelecimento',
    ],
  },
  {
    id: 'PRO',
    name: 'Pro',
    audience: 'Para restaurantes e pastelarias com pedidos directos no WhatsApp',
    setupFeeKz: 30000,
    monthlyFeeKz: 5000,
    features: [
      'Tudo do plano Start',
      'Cardápios modelo angolanos em 1 clique',
      'Fotografias nos produtos, logótipo e capa',
      'Dados Express / IBAN visíveis ao cliente',
      'Promoções, opções, Cartaz 9:16 e pedidos WhatsApp',
      'Equipa até 3 utilizadores (Admin + Staff)',
    ],
  },
  {
    id: 'PREMIUM',
    name: 'Premium',
    audience: 'Para operações com mesas, cozinha/balcão e fidelização',
    setupFeeKz: 50000,
    monthlyFeeKz: 10000,
    features: [
      'Tudo do plano Pro',
      'Modo Cozinha / Balcão (KDS) e talão térmico',
      'Tema avançado e QR em lote (mesas 1–24)',
      'Chamadas de mesa em tempo real',
      'Resumo financeiro, fecho diário e fidelidade',
      'Equipa ilimitada e suporte prioritário FlowBusiness',
    ],
  },
] as const;

export function evaluateSystemStatus(probe: DatabaseProbe): {
  overallReady: boolean;
  headline: string;
  nextAction: string;
} {
  if (!probe.configured) {
    return {
      overallReady: false,
      headline: 'API Express activa; base de dados PostgreSQL por configurar',
      nextAction: 'Defina DATABASE_URL e DIRECT_URL (Neon PostgreSQL) nas variáveis de ambiente e execute npm run db:migrate.',
    };
  }

  if (probe.state === 'error') {
    return {
      overallReady: false,
      headline: 'API Express activa; falha ao ligar ao PostgreSQL',
      nextAction: 'Verifique a ligação de rede, o parâmetro sslmode=require e as credenciais no ambiente do servidor.',
    };
  }

  if (!probe.schemaReady) {
    return {
      overallReady: false,
      headline: 'PostgreSQL ligado; tabelas Prisma ainda não aplicadas',
      nextAction: `Execute npm run db:migrate para aplicar os ${probe.expectedTableCount ?? 28} modelos do FlowMenu na base de dados.`,
    };
  }

  return {
    overallReady: true,
    headline: 'Frontend, Express API e PostgreSQL operacionais',
    nextAction: 'Fundação da Fase 1 validada e pronta para avançar para a Fase 2.',
  };
}

export function formatKz(amount: number): string {
  if (!Number.isFinite(amount)) {
    return '0 Kz';
  }
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? '-' : '';
  const digits = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${digits} Kz`;
}

export function formatLatencyMs(latencyMs: number | null): string {
  if (latencyMs === null || !Number.isFinite(latencyMs) || latencyMs < 0) {
    return '—';
  }
  return `${Math.round(latencyMs)} ms`;
}

export type PlanTierId = 'START' | 'PRO' | 'PREMIUM';
export type SubscriptionStatusId = 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED';
export type PaymentMethodId =
  | 'TRANSFERENCIA'
  | 'MULTICAIXA_EXPRESS'
  | 'TPA'
  | 'NUMERARIO'
  | 'OUTRO';

export const PLAN_LABELS: Record<PlanTierId, string> = {
  START: 'Start',
  PRO: 'Pro',
  PREMIUM: 'Premium',
};

export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatusId, string> = {
  ACTIVE: 'Activa',
  PAST_DUE: 'Em Atraso',
  SUSPENDED: 'Suspensa',
  CANCELLED: 'Cancelada',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodId, string> = {
  TRANSFERENCIA: 'Transferência Bancária (IBAN)',
  MULTICAIXA_EXPRESS: 'Multicaixa Express',
  TPA: 'TPA / Cartão',
  NUMERARIO: 'Numerário',
  OUTRO: 'Outro',
};

export function getCommercialPlanSpec(plan: PlanTierId): CommercialPlanSpec {
  return COMMERCIAL_PLANS.find((item) => item.id === plan) ?? COMMERCIAL_PLANS[0];
}

export function summarizePaymentsKz(payments: ReadonlyArray<{ amountKz: number }>): number {
  let total = 0;
  for (const item of payments) {
    if (Number.isFinite(item.amountKz) && item.amountKz > 0) {
      total += item.amountKz;
    }
  }
  return Math.round(total * 100) / 100;
}

export const FREE_TRIAL_DAYS = 14;

export type BillingCycleId = 'MONTHLY' | 'QUARTERLY' | 'SEMIANNUAL';

export interface BillingCycleSpec {
  id: BillingCycleId;
  label: string;
  shortLabel: string;
  days: number;
  chargedMonths: number;
  bonusDays: number;
  badgeText: string | null;
}

export const BILLING_CYCLES: readonly BillingCycleSpec[] = [
  {
    id: 'MONTHLY',
    label: 'Mensal (30 dias)',
    shortLabel: 'Mensal',
    days: 30,
    chargedMonths: 1,
    bonusDays: 0,
    badgeText: null,
  },
  {
    id: 'QUARTERLY',
    label: 'Trimestral (90 + 15 dias bónus)',
    shortLabel: 'Trimestral',
    days: 105,
    chargedMonths: 3,
    bonusDays: 15,
    badgeText: '+15 dias bónus',
  },
  {
    id: 'SEMIANNUAL',
    label: 'Semestral (Pague 5, leve 6 meses)',
    shortLabel: 'Semestral',
    days: 180,
    chargedMonths: 5,
    bonusDays: 30,
    badgeText: '1 mês grátis',
  },
] as const;

export function getBillingCycleSpec(cycle: BillingCycleId): BillingCycleSpec {
  return BILLING_CYCLES.find((c) => c.id === cycle) ?? BILLING_CYCLES[0];
}

export function computeBillingCyclePricing(monthlyFeeKz: number, cycle: BillingCycleId): {
  cycle: BillingCycleId;
  label: string;
  days: number;
  chargedMonths: number;
  bonusDays: number;
  totalAmountKz: number;
  standardAmountKz: number;
  savingsKz: number;
} {
  const spec = getBillingCycleSpec(cycle);
  const safeMonthly = Number.isFinite(monthlyFeeKz) && monthlyFeeKz >= 0 ? monthlyFeeKz : 0;
  const totalAmountKz = Math.round(safeMonthly * spec.chargedMonths * 100) / 100;
  const equivalentMonths = spec.days / 30;
  const standardAmountKz = Math.round(safeMonthly * equivalentMonths * 100) / 100;
  const savingsKz = Math.max(0, Math.round((standardAmountKz - totalAmountKz) * 100) / 100);
  return {
    cycle: spec.id,
    label: spec.label,
    days: spec.days,
    chargedMonths: spec.chargedMonths,
    bonusDays: spec.bonusDays,
    totalAmountKz,
    standardAmountKz,
    savingsKz,
  };
}

