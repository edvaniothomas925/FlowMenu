import {
  Building2,
  ClipboardList,
  CreditCard,
  Globe,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Users,
} from 'lucide-react';
import {
  COMMERCIAL_PLANS,
  PAYMENT_METHOD_LABELS,
  PLAN_LABELS,
  formatKz,
} from '../../shared/health.ts';
import type { PaymentMethodId } from '../../shared/health.ts';
import type {
  AdminAuditLogRecord,
  AdminOverviewResponse,
  CommercialDiagnosticLeadRecord,
} from '../../types/admin.ts';

interface SuperAdminOverviewPanelProps {
  overview: AdminOverviewResponse | null;
  diagnosticLeads?: CommercialDiagnosticLeadRecord[];
  auditLogs?: AdminAuditLogRecord[];
  loading: boolean;
  onRefresh: () => void;
  onNavigateTab: (tab: 'admin_subscriptions' | 'admin_users' | 'admin_menus' | 'admin_orders' | 'restaurants') => void;
}

export function SuperAdminOverviewPanel({
  overview,
  diagnosticLeads = [],
  auditLogs = [],
  loading,
  onRefresh,
  onNavigateTab,
}: SuperAdminOverviewPanelProps) {
  if (loading && !overview) {
    return (
      <div className="bg-white border border-[#DDE4E0] rounded-xl p-8 text-sm text-[#556960]">
        A carregar visão global da plataforma FlowBusiness...
      </div>
    );
  }

  const m = overview?.metrics;

  return (
    <section className="space-y-6">
      <div className="bg-[#0B3B2B] text-white rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#A9CEC0]">
            Consola FlowBusiness · Super Admin
          </p>
          <h2 className="text-xl font-extrabold tracking-tight">
            Visão Global da Operação FlowMenu
          </h2>
          <p className="text-sm text-[#D1E3DC]">
            Acompanhamento de estabelecimentos, cardápios publicados, receitas manuais em Kz e assinaturas comerciais.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B3B2B] bg-white hover:bg-[#F4F6F5] rounded-lg transition-colors cursor-pointer self-start sm:self-auto shrink-0 disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualizar Dados</span>
        </button>
      </div>

      {m && (
        <div className="bg-white border border-[#DDE4E0] rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E9EEEC]">
          <div className="p-5 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#556960]">
              <span>Restaurantes</span>
              <Building2 className="w-4 h-4 text-[#0B3B2B]" />
            </div>
            <p className="text-3xl font-extrabold text-[#0F1F18] tabular-nums">{m.totalRestaurants}</p>
            <p className="text-xs text-[#556960] tabular-nums">
              {m.activeRestaurants} activos · {m.draftRestaurants} rascunho · {m.suspendedRestaurants} suspensos
            </p>
          </div>

          <div className="p-5 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#556960]">
              <span>Cardápios Publicados</span>
              <Globe className="w-4 h-4 text-[#16A34A]" />
            </div>
            <p className="text-3xl font-extrabold text-[#0F1F18] tabular-nums">{m.publishedMenus}</p>
            <p className="text-xs text-[#556960] tabular-nums">
              de {m.totalMenus} cardápios registados
            </p>
          </div>

          <div className="p-5 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#556960]">
              <span>Receita Registada</span>
              <CreditCard className="w-4 h-4 text-[#0B3B2B]" />
            </div>
            <p className="text-2xl font-extrabold text-[#0B3B2B] font-mono tabular-nums">
              {formatKz(m.totalRevenueKz)}
            </p>
            <p className="text-xs text-[#556960] tabular-nums">
              {m.totalPaymentsCount} pagamentos · {m.activeSubscriptions} assinaturas activas
            </p>
          </div>

          <div className="p-5 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#556960]">
              <span>Pedidos & Contas</span>
              <ShoppingBag className="w-4 h-4 text-[#0B3B2B]" />
            </div>
            <p className="text-3xl font-extrabold text-[#0F1F18] tabular-nums">{m.totalOrders}</p>
            <p className="text-xs text-[#556960] tabular-nums">
              {m.activeUsers} contas activas ({m.totalUsers} total)
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#DDE4E0] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-[#0F1F18]">
              Últimos Pagamentos Manuais
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('admin_subscriptions')}
              className="text-xs font-semibold text-[#16A34A] hover:underline cursor-pointer"
            >
              Gerir Assinaturas e Pagamentos
            </button>
          </div>

          {!overview?.recentPayments.length ? (
            <p className="text-sm text-[#556960] py-6 text-center">
              Ainda não existem pagamentos registados na plataforma.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E9EEEC] text-xs font-semibold text-[#475850]">
                    <th className="py-2.5 pr-4">Restaurante</th>
                    <th className="py-2.5 pr-4">Plano</th>
                    <th className="py-2.5 pr-4">Método</th>
                    <th className="py-2.5 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F0] text-xs">
                  {overview.recentPayments.map((payment) => (
                    <tr key={payment.id}>
                      <td className="py-2.5 pr-4 font-semibold text-[#0F1F18]">
                        {payment.restaurant.name}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-[#0B3B2B]">
                        {PLAN_LABELS[payment.subscription.plan]}
                      </td>
                      <td className="py-2.5 pr-4 text-[#556960]">
                        {PAYMENT_METHOD_LABELS[payment.method as PaymentMethodId] ?? payment.method}
                      </td>
                      <td className="py-2.5 text-right font-mono font-bold tabular-nums text-[#0F1F18]">
                        {formatKz(payment.amountKz)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-[#DDE4E0] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-[#0F1F18]">
              Planos Comerciais FlowBusiness
            </h3>
            {m && (
              <span className="text-xs font-mono text-[#556960] tabular-nums">
                {m.pastDueSubscriptions > 0 ? `${m.pastDueSubscriptions} em atraso` : 'Em dia'}
              </span>
            )}
          </div>

          <div className="space-y-3">
            {COMMERCIAL_PLANS.map((plan) => {
              const activeCount = m ? m.planDistribution[plan.id] : 0;
              return (
                <div
                  key={plan.id}
                  className="border border-[#E9EEEC] rounded-lg p-3.5 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-bold text-[#0F1F18]">
                      Plano {plan.name}
                      <span className="ml-2 text-xs font-mono font-normal text-[#556960] tabular-nums">
                        ({activeCount} activos)
                      </span>
                    </p>
                    <p className="text-xs text-[#556960] tabular-nums">
                      Setup {formatKz(plan.setupFeeKz)} · Mensalidade {formatKz(plan.monthlyFeeKz)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('admin_subscriptions')}
                    className="px-2.5 py-1 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-md cursor-pointer shrink-0"
                  >
                    Atribuir
                  </button>
                </div>
              );
            })}
          </div>

          <div className="pt-2 grid grid-cols-3 gap-2 text-center">
            <button
              type="button"
              onClick={() => onNavigateTab('restaurants')}
              className="p-2.5 rounded-lg bg-[#F8FAF9] border border-[#E9EEEC] hover:border-[#0B3B2B] text-xs font-semibold text-[#0F1F18] cursor-pointer flex flex-col items-center gap-1"
            >
              <Building2 className="w-4 h-4 text-[#0B3B2B]" />
              <span>Restaurantes</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('admin_users')}
              className="p-2.5 rounded-lg bg-[#F8FAF9] border border-[#E9EEEC] hover:border-[#0B3B2B] text-xs font-semibold text-[#0F1F18] cursor-pointer flex flex-col items-center gap-1"
            >
              <Users className="w-4 h-4 text-[#0B3B2B]" />
              <span>Utilizadores</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('admin_orders')}
              className="p-2.5 rounded-lg bg-[#F8FAF9] border border-[#E9EEEC] hover:border-[#0B3B2B] text-xs font-semibold text-[#0F1F18] cursor-pointer flex flex-col items-center gap-1"
            >
              <ShoppingBag className="w-4 h-4 text-[#0B3B2B]" />
              <span>Pedidos</span>
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-[#DDE4E0] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-[#0B3B2B]" />
              <h3 className="text-sm font-bold text-[#0F1F18]">Leads de Diagnóstico</h3>
            </div>
            <span className="text-xs font-mono text-[#556960] tabular-nums">
              {diagnosticLeads.length} recentes
            </span>
          </div>

          {!diagnosticLeads.length ? (
            <p className="text-sm text-[#556960] py-4 text-center">
              Ainda não existem diagnósticos registados.
            </p>
          ) : (
            <div className="divide-y divide-[#EEF2F0] max-h-72 overflow-y-auto pr-1">
              {diagnosticLeads.slice(0, 12).map((lead) => (
                <div key={lead.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#0F1F18]">
                      {lead.restaurantName || lead.contactName || lead.businessType}
                    </span>
                    <span className="font-mono font-semibold text-[#0B3B2B] bg-[#F0FDF4] px-2 py-0.5 rounded">
                      {PLAN_LABELS[lead.recommendedPlan] ?? lead.recommendedPlan}
                    </span>
                  </div>
                  <p className="text-xs text-[#556960]">
                    {lead.businessType} · {lead.orderChannel} · {lead.dailyOrdersBucket}
                  </p>
                  {(lead.contactPhone || lead.city) && (
                    <p className="text-[11px] font-medium text-[#166534]">
                      {[lead.contactName, lead.contactPhone, lead.city].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-white border border-[#DDE4E0] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0B3B2B]" />
              <h3 className="text-sm font-bold text-[#0F1F18]">Registo de Auditoria</h3>
            </div>
            <span className="text-xs font-mono text-[#556960] tabular-nums">
              {auditLogs.length} eventos
            </span>
          </div>

          {!auditLogs.length ? (
            <p className="text-sm text-[#556960] py-4 text-center">
              Sem eventos de auditoria registados recentemente.
            </p>
          ) : (
            <div className="divide-y divide-[#EEF2F0] max-h-72 overflow-y-auto pr-1">
              {auditLogs.slice(0, 15).map((entry) => (
                <div key={entry.id} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-[#0B3B2B]">{entry.action}</span>
                    <span className="text-[11px] text-[#556960] tabular-nums">
                      {new Date(entry.createdAt).toLocaleString('pt-PT', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#556960] truncate">
                    {entry.actorEmail ?? 'Sistema'} · {entry.entityType}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
