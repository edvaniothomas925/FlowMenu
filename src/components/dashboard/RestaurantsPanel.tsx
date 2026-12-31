import { Building2, Plus, Search, ShieldAlert } from 'lucide-react';
import { PLAN_LABELS } from '../../shared/health.ts';
import type { PlanTierId } from '../../shared/health.ts';
import type {
  AccountRestaurantQuotaSummary,
  GlobalRole,
  RestaurantStatus,
  RestaurantSummary,
} from '../../types/auth.ts';
import { PlanUpgradeNotice } from './PlanUpgradeNotice.tsx';

const STATUS_LABELS: Record<RestaurantStatus, { label: string; className: string }> = {
  ACTIVE: { label: 'Activo', className: 'text-[#16A34A]' },
  DRAFT: { label: 'Rascunho', className: 'text-[#D97706]' },
  SUSPENDED: { label: 'Suspenso', className: 'text-[#DC2626]' },
};

interface RestaurantsPanelProps {
  restaurants: RestaurantSummary[];
  accountQuota: AccountRestaurantQuotaSummary | null;
  selectedRestaurantId: string | null;
  loading: boolean;
  userGlobalRole: GlobalRole;
  canManageAccount: boolean;
  canCreateRestaurant: boolean;
  searchQuery: string;
  statusFilter: RestaurantStatus | '';
  onSearchQueryChange: (value: string) => void;
  onStatusFilterChange: (value: RestaurantStatus | '') => void;
  onOpenCreateForm: () => void;
  onSelectRestaurant: (restaurantId: string) => void;
  onRequestToggleStatus: (restaurant: RestaurantSummary, nextStatus: RestaurantStatus) => void;
  onRequestUpgrade: (targetPlan: PlanTierId) => void;
  onOpenBilling: () => void;
}

export function RestaurantsPanel({
  restaurants,
  accountQuota,
  selectedRestaurantId,
  loading,
  userGlobalRole,
  canManageAccount,
  canCreateRestaurant,
  searchQuery,
  statusFilter,
  onSearchQueryChange,
  onStatusFilterChange,
  onOpenCreateForm,
  onSelectRestaurant,
  onRequestToggleStatus,
  onRequestUpgrade,
  onOpenBilling,
}: RestaurantsPanelProps) {
  const isSuperAdmin = userGlobalRole === 'SUPER_ADMIN';
  const canCreate = canCreateRestaurant;
  const hasActiveFilters = Boolean(searchQuery.trim() || statusFilter);

  const planLabel = accountQuota?.effectivePlan
    ? `Plano ${PLAN_LABELS[accountQuota.effectivePlan]}`
    : isSuperAdmin
      ? 'Acesso Global FlowBusiness'
      : 'Todos os planos permitem o 1.º estabelecimento';

  return (
    <section className="space-y-4">
      {canManageAccount && (
        <div
          data-testid="restaurant-quota-summary"
        className="bg-white border border-[#DDE4E0] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#556960]">
              Estabelecimentos da Conta
            </span>
            <span className="text-xs font-semibold text-[#0B3B2B]">· {planLabel}</span>
          </div>

          {isSuperAdmin ? (
            <p className="text-sm sm:text-base font-bold text-[#0F1F18] font-mono tabular-nums">
              {restaurants.length} {restaurants.length === 1 ? 'estabelecimento listado' : 'estabelecimentos listados'}
            </p>
          ) : accountQuota && accountQuota.limit !== null ? (
            <p className="text-sm sm:text-base font-bold text-[#0F1F18] font-mono tabular-nums">
              {accountQuota.used} / {accountQuota.limit}{' '}
              <span className="font-sans text-xs sm:text-sm font-medium text-[#556960]">
                {accountQuota.limit === 1
                  ? 'estabelecimento utilizado'
                  : 'estabelecimentos utilizados'}
              </span>
            </p>
          ) : (
            <p className="text-sm sm:text-base font-bold text-[#0F1F18]">
              0 estabelecimentos registados
              <span className="block sm:inline sm:ml-2 text-xs font-medium text-[#556960]">
                · Crie o seu primeiro restaurante em qualquer plano.
              </span>
            </p>
          )}
        </div>

        <div className="shrink-0">
          {canCreate ? (
            <button
              type="button"
              data-testid="restaurants-panel-create-button"
              onClick={onOpenCreateForm}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-xl sm:rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>
                {!isSuperAdmin && (accountQuota?.used ?? restaurants.length) === 0
                  ? 'Criar Primeiro Restaurante'
                  : 'Novo Restaurante'}
              </span>
            </button>
          ) : (
            <span className="inline-flex items-center text-xs font-semibold text-[#556960]">
              {accountQuota?.reason === 'SUBSCRIPTION_SUSPENDED'
                ? 'Subscrição por regularizar'
                : 'Limite do plano atingido'}
            </span>
          )}
        </div>
        </div>
      )}

      {canManageAccount && !isSuperAdmin && accountQuota && !accountQuota.canCreate && (
        <div data-testid="restaurant-quota-blocked">
          {accountQuota.reason === 'SUBSCRIPTION_SUSPENDED' ? (
            <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-sm font-bold">
                    {accountQuota.headline ?? 'Subscrição por regularizar'}
                  </h3>
                  <p className="text-xs sm:text-sm leading-relaxed">
                    {accountQuota.message ??
                      'A subscrição da sua conta encontra-se expirada ou suspensa. Regularize a mensalidade antes de adicionar novos estabelecimentos.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenBilling}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-bold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ir para Plano Mensal
              </button>
            </div>
          ) : accountQuota.requiredPlan ? (
            <PlanUpgradeNotice
              title={accountQuota.headline ?? 'Limite de estabelecimentos do plano atingido'}
              description={
                accountQuota.message ??
                'Actualize o seu plano para adicionar mais estabelecimentos nesta conta.'
              }
              currentPlan={accountQuota.effectivePlan ?? 'START'}
              requiredPlan={accountQuota.requiredPlan}
              onUpgrade={onRequestUpgrade}
            />
          ) : (
            <div className="bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl p-4 sm:p-5 flex items-start gap-3">
              <Building2 className="w-5 h-5 text-[#0B3B2B] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#0F1F18]">
                  {accountQuota.headline ?? 'Limite máximo de estabelecimentos atingido'}
                </h3>
                <p className="text-xs sm:text-sm text-[#475850] leading-relaxed">
                  {accountQuota.message}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative">
          <label htmlFor="restaurant-search" className="sr-only">
            Pesquisar restaurantes
          </label>
          <Search className="w-4 h-4 text-[#556960] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="restaurant-search"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="Pesquisar por nome ou slug..."
            className="w-full sm:w-72 pl-9 pr-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
          />
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-[#E7ECEA] rounded-lg overflow-x-auto max-w-full">
          {(['', 'ACTIVE', 'DRAFT', 'SUSPENDED'] as const).map((statusVal) => (
            <button
              key={statusVal || 'ALL'}
              type="button"
              onClick={() => onStatusFilterChange(statusVal)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === statusVal
                  ? 'bg-white text-[#0B3B2B] shadow-xs'
                  : 'text-[#475850] hover:text-[#0F1F18]'
              }`}
            >
              {statusVal === '' ? 'Todos' : STATUS_LABELS[statusVal].label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-[#556960]">A carregar estabelecimentos...</div>
        ) : restaurants.length === 0 ? (
          hasActiveFilters ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-base font-bold text-[#0F1F18]">
                Nenhum estabelecimento corresponde aos filtros
              </p>
              <p className="text-sm text-[#556960]">
                Limpe a pesquisa ou o filtro de estado para voltar a ver os seus estabelecimentos.
              </p>
            </div>
          ) : (
            <div className="p-10 text-center space-y-3">
              <p className="text-base font-bold text-[#0F1F18]">Nenhum estabelecimento registado</p>
              <p className="text-sm text-[#556960]">
                Todos os planos permitem criar o primeiro restaurante para configurar o cardápio digital e a equipa.
              </p>
              {canCreate && (
                <button
                  type="button"
                  onClick={onOpenCreateForm}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer"
                >
                  Criar Primeiro Restaurante
                </button>
              )}
            </div>
          )
        ) : (
          <>
            <div className="md:hidden divide-y divide-[#EEF2F0]">
              {restaurants.map((rest) => {
                const isSelected = selectedRestaurantId === rest.id;
                const statusMeta = STATUS_LABELS[rest.status];
                return (
                  <article
                    key={rest.id}
                    className={`p-4 space-y-3 ${isSelected ? 'bg-[#F2F7F4]' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <h3 className="text-sm font-bold text-[#0F1F18] truncate">{rest.name}</h3>
                        <p className="font-mono text-xs text-[#475850] truncate">
                          /menu/{rest.slug}
                        </p>
                      </div>
                      <span className={`text-xs font-semibold shrink-0 ${statusMeta.className}`}>
                        {statusMeta.label}
                      </span>
                    </div>

                    {rest.billingStatus?.isSuspended ? (
                      <p className="text-xs font-medium text-[#DC2626]">
                        {rest.billingStatus.isExpired
                          ? 'Mensalidade expirada'
                          : 'Renovação pendente'}
                      </p>
                    ) : rest.billingStatus?.needsRenewal ? (
                      <p className="text-xs font-medium text-[#D97706]">
                        {rest.billingStatus.isExpiringSoon &&
                        rest.billingStatus.daysUntilExpiration !== null
                          ? `Expira em ${rest.billingStatus.daysUntilExpiration}d`
                          : 'Pagamento em atraso'}
                      </p>
                    ) : null}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <p className="text-xs text-[#556960] font-mono tabular-nums">
                        {rest._count?.products ?? 0} prod · {rest._count?.memberships ?? 0} equipa
                      </p>
                      <div className="flex items-center gap-2">
                        {isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() =>
                              onRequestToggleStatus(
                                rest,
                                rest.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED',
                              )
                            }
                            className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-[#475850] bg-[#F4F6F5] rounded-xl cursor-pointer"
                          >
                            {rest.status === 'SUSPENDED' ? 'Reactivar' : 'Suspender'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectRestaurant(rest.id)}
                          className="min-h-[40px] px-4 py-1.5 text-xs font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-xl cursor-pointer"
                        >
                          Gerir
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E9EEEC] bg-[#F8FAF9] text-xs font-semibold text-[#475850]">
                    <th className="py-3 px-6">Restaurante</th>
                    <th className="py-3 px-6">Slug</th>
                    <th className="py-3 px-6">Estado</th>
                    <th className="py-3 px-6 text-right">Produtos</th>
                    <th className="py-3 px-6 text-right">Equipa</th>
                    <th className="py-3 px-6 text-right">Acções</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F0] text-sm">
                  {restaurants.map((rest) => {
                    const isSelected = selectedRestaurantId === rest.id;
                    const statusMeta = STATUS_LABELS[rest.status];
                    return (
                      <tr
                        key={rest.id}
                        className={isSelected ? 'bg-[#F2F7F4]' : 'hover:bg-[#F8FAF9]'}
                      >
                        <td className="py-3.5 px-6 font-semibold text-[#0F1F18]">{rest.name}</td>
                        <td className="py-3.5 px-6 font-mono text-xs text-[#475850]">
                          /menu/{rest.slug}
                        </td>
                        <td className={`py-3.5 px-6 text-xs font-semibold ${statusMeta.className}`}>
                          <span>{statusMeta.label}</span>
                          {rest.billingStatus?.isSuspended && (
                            <p className="text-[11px] font-medium text-[#DC2626] mt-0.5">
                              {rest.billingStatus.isExpired
                                ? 'Mensalidade expirada'
                                : 'Renovação pendente'}
                            </p>
                          )}
                          {!rest.billingStatus?.isSuspended && rest.billingStatus?.needsRenewal && (
                            <p className="text-[11px] font-medium text-[#D97706] mt-0.5">
                              {rest.billingStatus.isExpiringSoon &&
                              rest.billingStatus.daysUntilExpiration !== null
                                ? `Expira em ${rest.billingStatus.daysUntilExpiration}d`
                                : 'Pagamento em atraso'}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-6 text-right font-mono tabular-nums text-[#2A3B33]">
                          {rest._count?.products ?? 0}
                        </td>
                        <td className="py-3.5 px-6 text-right font-mono tabular-nums text-[#2A3B33]">
                          {rest._count?.memberships ?? 0}
                        </td>
                        <td className="py-3.5 px-6 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onSelectRestaurant(rest.id)}
                            className="px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-md cursor-pointer"
                          >
                            Gerir
                          </button>
                          {isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() =>
                                onRequestToggleStatus(
                                  rest,
                                  rest.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED',
                                )
                              }
                              className="px-3 py-1.5 text-xs font-semibold text-[#475850] hover:text-[#0F1F18] cursor-pointer"
                            >
                              {rest.status === 'SUSPENDED' ? 'Reactivar' : 'Suspender'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
