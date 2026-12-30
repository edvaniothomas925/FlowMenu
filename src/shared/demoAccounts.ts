import { formatKz, getCommercialPlanSpec } from './health.ts';

export const DEMO_ACCOUNT_KEYS = ['START', 'PRO', 'PREMIUM', 'CUSTOMER'] as const;

export type DemoAccountKey = (typeof DEMO_ACCOUNT_KEYS)[number];

export type DemoAccountCategory = 'RESTAURANT' | 'CUSTOMER';

export interface DemoAccountCatalogEntry {
  accountKey: DemoAccountKey;
  category: DemoAccountCategory;
  planLabel: string;
  priceLabel: string;
  title: string;
  summary: string;
  email: string;
  publicMenuSlug: string | null;
}

export const DEMO_ACCOUNT_EMAILS: Record<DemoAccountKey, string> = {
  START: 'demo.cafebaia@flowmenu.ao',
  PRO: 'demo.kwanzagrill@flowmenu.ao',
  PREMIUM: 'demo.palaciodomar@flowmenu.ao',
  CUSTOMER: 'demo.cliente@flowmenu.ao',
};

export const DEMO_QUICK_ACCESS_ACCOUNTS: readonly DemoAccountCatalogEntry[] = [
  {
    accountKey: 'START',
    category: 'RESTAURANT',
    planLabel: 'Plano Start',
    priceLabel: `${formatKz(getCommercialPlanSpec('START').monthlyFeeKz)}/mês`,
    title: 'Café Baía da Marginal',
    summary: 'Cardápio de consulta · Sem fotos ou carrinho',
    email: DEMO_ACCOUNT_EMAILS.START,
    publicMenuSlug: 'cafe-baia-marginal',
  },
  {
    accountKey: 'PRO',
    category: 'RESTAURANT',
    planLabel: 'Plano Pro',
    priceLabel: `${formatKz(getCommercialPlanSpec('PRO').monthlyFeeKz)}/mês`,
    title: 'Kwanza Grill & Sabores',
    summary: 'Fotos, opções, cartaz 9:16 e pedidos WhatsApp',
    email: DEMO_ACCOUNT_EMAILS.PRO,
    publicMenuSlug: 'kwanza-grill-sabores',
  },
  {
    accountKey: 'PREMIUM',
    category: 'RESTAURANT',
    planLabel: 'Plano Premium',
    priceLabel: `${formatKz(getCommercialPlanSpec('PREMIUM').monthlyFeeKz)}/mês`,
    title: 'Palácio do Mar — Ilha',
    summary: 'KDS cozinha, chamadas de mesa e fidelidade',
    email: DEMO_ACCOUNT_EMAILS.PREMIUM,
    publicMenuSlug: 'palacio-do-mar',
  },
  {
    accountKey: 'CUSTOMER',
    category: 'CUSTOMER',
    planLabel: 'Conta Cliente',
    priceLabel: 'Acesso gratuito',
    title: 'Mateus Domingos',
    summary: 'Pedidos activos, carimbos, endereços e favoritos',
    email: DEMO_ACCOUNT_EMAILS.CUSTOMER,
    publicMenuSlug: null,
  },
] as const;

export const DEMO_RESTAURANT_ACCOUNTS = DEMO_QUICK_ACCESS_ACCOUNTS.filter(
  (entry) => entry.category === 'RESTAURANT',
);

export const DEMO_CUSTOMER_ACCOUNTS = DEMO_QUICK_ACCESS_ACCOUNTS.filter(
  (entry) => entry.category === 'CUSTOMER',
);


export interface DemoMembershipIdentity {
  role: string;
  restaurant?: { slug: string | null } | null;
}

/**
 * A quick-access demo account must resolve to exactly its own seeded restaurant.
 * Customer demos must not have restaurant memberships.
 */
export function matchesDemoAccountMembership(
  accountKey: DemoAccountKey,
  memberships: readonly DemoMembershipIdentity[],
): boolean {
  const account = DEMO_QUICK_ACCESS_ACCOUNTS.find((entry) => entry.accountKey === accountKey);
  if (!account) return false;

  if (account.category === 'CUSTOMER') {
    return memberships.length === 0;
  }

  return (
    memberships.length === 1 &&
    memberships[0]?.role === 'RESTAURANT_ADMIN' &&
    memberships[0]?.restaurant?.slug === account.publicMenuSlug
  );
}
