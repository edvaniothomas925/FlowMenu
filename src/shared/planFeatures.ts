import type { PlanTierId, SubscriptionStatusId } from './health.ts';
import { PLAN_LABELS } from './health.ts';

export type PlanFeatureKey =
  | 'productImages'
  | 'brandImages'
  | 'themeBasicColors'
  | 'themeAdvanced'
  | 'whatsappCartOrders'
  | 'promoPricing'
  | 'productOptions'
  | 'storyPoster9x16'
  | 'menuTemplates'
  | 'paymentCoordinates'
  | 'tableQrIndividual'
  | 'tableQrBatch'
  | 'tableCalls'
  | 'kitchenBoardKds'
  | 'financialAnalytics'
  | 'loyaltyProgram'
  | 'prioritySupport';

export interface PlanEntitlements {
  plan: PlanTierId;
  maxTeamMembers: number | null;
  maxRestaurants: number;
  productImages: boolean;
  brandImages: boolean;
  themeBasicColors: boolean;
  themeAdvanced: boolean;
  whatsappCartOrders: boolean;
  promoPricing: boolean;
  productOptions: boolean;
  storyPoster9x16: boolean;
  menuTemplates: boolean;
  paymentCoordinates: boolean;
  tableQrIndividual: boolean;
  tableQrBatch: boolean;
  tableCalls: boolean;
  kitchenBoardKds: boolean;
  financialAnalytics: boolean;
  loyaltyProgram: boolean;
  prioritySupport: boolean;
}

export interface PlanFeatureMetadata {
  key: PlanFeatureKey;
  title: string;
  description: string;
  requiredPlan: PlanTierId;
}

export const DEFAULT_THEME_VALUES = {
  primaryColor: '#0B3B2B',
  accentColor: '#16A34A',
  surfaceColor: '#FFFFFF',
  fontPreset: 'jakarta',
  showCoverImage: true,
} as const;

export const PLAN_FEATURE_META: Record<PlanFeatureKey, PlanFeatureMetadata> = {
  productImages: {
    key: 'productImages',
    title: 'Fotografias nos Produtos',
    description: 'Carregue fotos reais dos seus pratos e bebidas para aumentar o apetite dos clientes.',
    requiredPlan: 'PRO',
  },
  brandImages: {
    key: 'brandImages',
    title: 'Logótipo e Foto de Capa',
    description: 'Destaque o logótipo do restaurante e uma capa profissional no cardápio digital.',
    requiredPlan: 'PRO',
  },
  themeBasicColors: {
    key: 'themeBasicColors',
    title: 'Cores da Marca no Cardápio',
    description: 'Escolha paletas e cores principais e de destaque alinhadas com o seu restaurante.',
    requiredPlan: 'PRO',
  },
  themeAdvanced: {
    key: 'themeAdvanced',
    title: 'Personalização Avançada de Tema',
    description: 'Controle a cor de fundo, estilo tipográfico e exibição da imagem de capa.',
    requiredPlan: 'PREMIUM',
  },
  whatsappCartOrders: {
    key: 'whatsappCartOrders',
    title: 'Carrinho e Pedidos no WhatsApp',
    description: 'Permita que o cliente monte o pedido no cardápio e envie formatado para o WhatsApp.',
    requiredPlan: 'PRO',
  },
  promoPricing: {
    key: 'promoPricing',
    title: 'Preços Promocionais e Ofertas',
    description: 'Mostre preço anterior riscado e etiquetas de promoção (ex: Happy Hour, Promo do Dia).',
    requiredPlan: 'PRO',
  },
  productOptions: {
    key: 'productOptions',
    title: 'Opções e Adicionais nos Produtos',
    description: 'Configure tamanhos, pontos de confecção e extras pagos em cada item do menu.',
    requiredPlan: 'PRO',
  },
  storyPoster9x16: {
    key: 'storyPoster9x16',
    title: 'Gerador de Cartaz 9:16 (Status)',
    description: 'Crie imagens prontas em alta resolução para publicar promoções no WhatsApp Status e Instagram.',
    requiredPlan: 'PRO',
  },
  menuTemplates: {
    key: 'menuTemplates',
    title: 'Cardápios Modelo Angolanos (1 Clique)',
    description: 'Importe categorias e pratos típicos já estruturados em Kwanzas em segundos para começar mais rápido.',
    requiredPlan: 'PRO',
  },
  paymentCoordinates: {
    key: 'paymentCoordinates',
    title: 'Dados de Pagamento Express e IBAN no Cardápio',
    description: 'Mostre o seu número Multicaixa Express e IBAN directamente ao cliente após o pedido ou pedido de conta.',
    requiredPlan: 'PRO',
  },
  tableQrIndividual: {
    key: 'tableQrIndividual',
    title: 'QR Code por Mesa (?mesa=)',
    description: 'Identifique automaticamente de que mesa chegou cada pedido sem o cliente ter de digitar.',
    requiredPlan: 'PRO',
  },
  tableQrBatch: {
    key: 'tableQrBatch',
    title: 'Folha A4 de QR Codes em Lote',
    description: 'Gere e imprima de uma só vez QR Codes numerados das mesas 1 a 24 para plastificar.',
    requiredPlan: 'PREMIUM',
  },
  tableCalls: {
    key: 'tableCalls',
    title: 'Chamadas de Mesa em Tempo Real',
    description: 'Receba alertas instantâneos de clientes a chamar o empregado ou a pedir a conta.',
    requiredPlan: 'PREMIUM',
  },
  kitchenBoardKds: {
    key: 'kitchenBoardKds',
    title: 'Modo Cozinha / Balcão (KDS) & Talão Térmico',
    description: 'Painel de preparação em tempo real por colunas com cronómetro de atraso e impressão térmica 80mm/58mm.',
    requiredPlan: 'PREMIUM',
  },
  financialAnalytics: {
    key: 'financialAnalytics',
    title: 'Resumo Financeiro e Fecho Diário',
    description: 'Acompanhe facturação, ticket médio, pratos mais pedidos e envie o fecho diário pelo WhatsApp.',
    requiredPlan: 'PREMIUM',
  },
  loyaltyProgram: {
    key: 'loyaltyProgram',
    title: 'Cartão de Fidelidade Digital',
    description: 'Fidelize clientes habituais com carimbos digitais por cada compra e recompensas no WhatsApp.',
    requiredPlan: 'PREMIUM',
  },
  prioritySupport: {
    key: 'prioritySupport',
    title: 'Suporte Prioritário FlowBusiness',
    description: 'Acompanhamento dedicado da nossa equipa em Luanda para escalar a operação.',
    requiredPlan: 'PREMIUM',
  },
};

export const PLAN_ENTITLEMENTS_MAP: Record<PlanTierId, PlanEntitlements> = {
  START: {
    plan: 'START',
    maxTeamMembers: 1,
    maxRestaurants: 1,
    productImages: false,
    brandImages: false,
    themeBasicColors: false,
    themeAdvanced: false,
    whatsappCartOrders: false,
    promoPricing: false,
    productOptions: false,
    storyPoster9x16: false,
    menuTemplates: false,
    paymentCoordinates: false,
    tableQrIndividual: false,
    tableQrBatch: false,
    tableCalls: false,
    kitchenBoardKds: false,
    financialAnalytics: false,
    loyaltyProgram: false,
    prioritySupport: false,
  },
  PRO: {
    plan: 'PRO',
    maxTeamMembers: 3,
    maxRestaurants: 3,
    productImages: true,
    brandImages: true,
    themeBasicColors: true,
    themeAdvanced: false,
    whatsappCartOrders: true,
    promoPricing: true,
    productOptions: true,
    storyPoster9x16: true,
    menuTemplates: true,
    paymentCoordinates: true,
    tableQrIndividual: true,
    tableQrBatch: false,
    tableCalls: false,
    kitchenBoardKds: false,
    financialAnalytics: false,
    loyaltyProgram: false,
    prioritySupport: false,
  },
  PREMIUM: {
    plan: 'PREMIUM',
    maxTeamMembers: null,
    maxRestaurants: 10,
    productImages: true,
    brandImages: true,
    themeBasicColors: true,
    themeAdvanced: true,
    whatsappCartOrders: true,
    promoPricing: true,
    productOptions: true,
    storyPoster9x16: true,
    menuTemplates: true,
    paymentCoordinates: true,
    tableQrIndividual: true,
    tableQrBatch: true,
    tableCalls: true,
    kitchenBoardKds: true,
    financialAnalytics: true,
    loyaltyProgram: true,
    prioritySupport: true,
  },
};

export function resolveEffectivePlan(
  subscription: { plan: PlanTierId; status: SubscriptionStatusId } | null | undefined,
): PlanTierId {
  if (!subscription || subscription.status === 'CANCELLED') {
    return 'START';
  }
  if (subscription.plan === 'PRO' || subscription.plan === 'PREMIUM' || subscription.plan === 'START') {
    return subscription.plan;
  }
  return 'START';
}

export function getPlanEntitlements(plan: PlanTierId): PlanEntitlements {
  return PLAN_ENTITLEMENTS_MAP[plan] ?? PLAN_ENTITLEMENTS_MAP.START;
}

export function hasPlanFeature(plan: PlanTierId, feature: PlanFeatureKey): boolean {
  return Boolean(getPlanEntitlements(plan)[feature]);
}

export function getRequiredPlanForFeature(feature: PlanFeatureKey): PlanTierId {
  return PLAN_FEATURE_META[feature].requiredPlan;
}

export function buildPlanUpgradeMessage(feature: PlanFeatureKey, currentPlan: PlanTierId): string {
  const meta = PLAN_FEATURE_META[feature];
  const requiredLabel = PLAN_LABELS[meta.requiredPlan];
  const currentLabel = PLAN_LABELS[currentPlan];
  return `${meta.title} requer o plano ${requiredLabel} (plano actual: ${currentLabel}). Actualize o seu plano para desbloquear esta funcionalidade.`;
}
