import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BellRing,
  Check,
  Copy,
  ExternalLink,
  Flame,
  LayoutList,
  Lock,
  MapPin,
  MessageCircle,
  Printer,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  ApiError,
  fetchOrderAnalytics,
  fetchTableCalls,
  patchResolveTableCall,
  postRedeemLoyaltyCard,
} from '../../services/api.ts';
import { formatDailyClosingWhatsappReport } from '../../shared/growth.ts';
import { formatKz } from '../../shared/health.ts';
import type { PlanTierId } from '../../shared/health.ts';
import {
  buildWhatsappClickToChatUrl,
  formatCustomerStatusWhatsappMessage,
  FULFILLMENT_LABELS,
  ORDER_STATUS_META,
} from '../../shared/order.ts';
import type { OrderStatusValue } from '../../shared/order.ts';
import type { PlanEntitlements } from '../../shared/planFeatures.ts';
import { isSafeHttpUrl } from '../../shared/validation.ts';
import type {
  OrderRecord,
  RestaurantAnalyticsResponse,
  TableCallRecord,
} from '../../types/menu.ts';
import { KitchenBoardView } from './KitchenBoardView.tsx';
import { PlanUpgradeNotice } from './PlanUpgradeNotice.tsx';
import { ThermalReceiptPrint } from './ThermalReceiptPrint.tsx';

interface OrdersPanelProps {
  token: string;
  restaurantId: string;
  restaurantName: string;
  whatsappNumber?: string | null;
  entitlements: PlanEntitlements;
  orders: OrderRecord[];
  loading: boolean;
  canManageOrders: boolean;
  busyAction: boolean;
  statusFilter: OrderStatusValue | '';
  onStatusFilterChange: (next: OrderStatusValue | '') => void;
  onRefresh: () => void;
  onUpdateOrderStatus: (orderId: string, status: OrderStatusValue) => Promise<void>;
  onRequestUpgrade: (targetPlan: PlanTierId) => void;
  onNotify?: (type: 'success' | 'error', text: string) => void;
}

const ALL_STATUSES: ReadonlyArray<OrderStatusValue> = [
  'PENDING',
  'CONFIRMED',
  'PREPARING',
  'READY',
  'COMPLETED',
  'CANCELLED',
];

export function OrdersPanel({
  token,
  restaurantId,
  restaurantName,
  whatsappNumber,
  entitlements,
  orders,
  loading,
  canManageOrders,
  busyAction,
  statusFilter,
  onStatusFilterChange,
  onRefresh,
  onUpdateOrderStatus,
  onRequestUpgrade,
  onNotify,
}: OrdersPanelProps) {
  const { notifications } = useAuth();
  const [analyticsDays, setAnalyticsDays] = useState<7 | 30>(30);
  const [analyticsData, setAnalyticsData] = useState<RestaurantAnalyticsResponse | null>(null);
  const [tableCalls, setTableCalls] = useState<TableCallRecord[]>([]);
  const [loadingGrowth, setLoadingGrowth] = useState(false);
  const [growthBusyId, setGrowthBusyId] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'kds'>('list');
  const [receiptOrder, setReceiptOrder] = useState<OrderRecord | null>(null);
  const lastLiveSignalRef = useRef<string | null>(null);

  const loadGrowthPanels = useCallback(async () => {
    if (
      !token ||
      !restaurantId ||
      !canManageOrders ||
      (!entitlements.financialAnalytics && !entitlements.tableCalls)
    ) {
      setAnalyticsData(null);
      setTableCalls([]);
      return;
    }
    setLoadingGrowth(true);
    try {
      const [analyticsRes, callsRes] = await Promise.all([
        entitlements.financialAnalytics
          ? fetchOrderAnalytics(token, restaurantId, analyticsDays)
          : Promise.resolve(null),
        entitlements.tableCalls
          ? fetchTableCalls(token, restaurantId)
          : Promise.resolve(null),
      ]);
      setAnalyticsData(analyticsRes);
      setTableCalls(callsRes?.tableCalls ?? []);
    } catch {
      // Keep orders functional even if secondary analytics request fails
    } finally {
      setLoadingGrowth(false);
    }
  }, [
    token,
    restaurantId,
    canManageOrders,
    entitlements.financialAnalytics,
    entitlements.tableCalls,
    analyticsDays,
  ]);

  const safeOrders = Array.isArray(orders) ? orders : [];
  const completedOrdersCount = safeOrders.filter((o) => o.status === 'COMPLETED').length;
  const prevCompletedCountRef = useRef<number | null>(null);

  useEffect(() => {
    void loadGrowthPanels();
  }, [loadGrowthPanels]);

  useEffect(() => {
    if (prevCompletedCountRef.current === null) {
      prevCompletedCountRef.current = completedOrdersCount;
      return;
    }
    if (prevCompletedCountRef.current !== completedOrdersCount) {
      prevCompletedCountRef.current = completedOrdersCount;
      void loadGrowthPanels();
    }
  }, [completedOrdersCount, loadGrowthPanels]);

  useEffect(() => {
    const latestRelevant = notifications.find(
      (n) =>
        (n.category === 'TABLE_CALL' || n.category === 'NEW_ORDER') &&
        (!n.restaurantId || n.restaurantId === restaurantId),
    );
    if (!latestRelevant) return;
    if (lastLiveSignalRef.current === null) {
      lastLiveSignalRef.current = latestRelevant.id;
      return;
    }
    if (lastLiveSignalRef.current !== latestRelevant.id) {
      lastLiveSignalRef.current = latestRelevant.id;
      void loadGrowthPanels();
    }
  }, [notifications, restaurantId, loadGrowthPanels]);

  async function handleResolveTableCall(call: TableCallRecord): Promise<void> {
    setGrowthBusyId(call.id);
    try {
      await patchResolveTableCall(token, call.id);
      setTableCalls((prev) => prev.filter((item) => item.id !== call.id));
      onNotify?.('success', `Chamada da Mesa ${call.tableLabel} marcada como atendida.`);
    } catch (err: unknown) {
      onNotify?.(
        'error',
        err instanceof ApiError ? err.message : 'Erro ao encerrar chamada de mesa.',
      );
    } finally {
      setGrowthBusyId(null);
    }
  }

  async function handleRedeemLoyalty(cardId: string, customerName: string): Promise<void> {
    setGrowthBusyId(cardId);
    try {
      await postRedeemLoyaltyCard(token, cardId);
      await loadGrowthPanels();
      onNotify?.('success', `Prémio de fidelidade resgatado para ${customerName}.`);
    } catch (err: unknown) {
      onNotify?.(
        'error',
        err instanceof ApiError ? err.message : 'Não foi possível resgatar o prémio.',
      );
    } finally {
      setGrowthBusyId(null);
    }
  }

  const dailyClosingReportText = analyticsData
    ? formatDailyClosingWhatsappReport({
        restaurantName,
        analytics: analyticsData.analytics,
      })
    : '';
  const closingWhatsappUrl =
    dailyClosingReportText && whatsappNumber
      ? buildWhatsappClickToChatUrl(whatsappNumber, dailyClosingReportText)
      : null;

  async function handleCopyClosingReport(): Promise<void> {
    if (!dailyClosingReportText) return;
    try {
      await navigator.clipboard.writeText(dailyClosingReportText);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2200);
    } catch {
      setCopiedReport(false);
    }
  }

  if (!entitlements.whatsappCartOrders) {
    return (
      <section className="space-y-6">
        <div>
          <h2 className="text-lg font-bold text-[#0F1F18]">Pedidos, Mesas e Resumo do Dia</h2>
          <p className="text-xs text-[#556960]">
            Receba pedidos directamente pelo cardápio digital com envio formatado para o WhatsApp.
          </p>
        </div>

        <PlanUpgradeNotice
          feature="whatsappCartOrders"
          currentPlan={entitlements.plan}
          onUpgrade={onRequestUpgrade}
        />
      </section>
    );
  }

  return (
    <section className="space-y-6">
      <div className={receiptOrder ? 'print:hidden space-y-6' : 'space-y-6'}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#0F1F18]">Pedidos, Mesas e Resumo do Dia</h2>
          <p className="text-xs text-[#556960]">
            Acompanhe vendas diárias, chamadas de mesa, cozinha/balcão e talões térmicos em tempo real.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex items-center gap-1 p-1 bg-[#E7ECEA] rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                viewMode === 'list'
                  ? 'bg-white text-[#0B3B2B] shadow-2xs'
                  : 'text-[#475850] hover:text-[#0F1F18]'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" />
              <span>Vista Lista</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('kds')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                viewMode === 'kds'
                  ? 'bg-white text-[#0B3B2B] shadow-2xs'
                  : 'text-[#475850] hover:text-[#0F1F18]'
              }`}
            >
              {entitlements.kitchenBoardKds ? (
                <Flame className="w-3.5 h-3.5 text-[#D97706]" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-[#D97706]" />
              )}
              <span>
                {entitlements.kitchenBoardKds
                  ? 'Modo Cozinha / Balcão'
                  : 'Modo Cozinha · Premium'}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onRefresh();
              void loadGrowthPanels();
            }}
            disabled={loading || loadingGrowth}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#0B3B2B] bg-white border border-[#DDE4E0] hover:bg-[#F4F6F5] rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || loadingGrowth ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
        </div>
      </div>

      {(!entitlements.tableCalls || !entitlements.financialAnalytics || !entitlements.kitchenBoardKds) &&
        !(viewMode === 'kds' && !entitlements.kitchenBoardKds) && (
        <PlanUpgradeNotice
          compact
          title="Modo Cozinha (KDS), Talão Térmico, Mesas e Fidelidade"
          description="Desbloqueie o quadro de cozinha em tempo real, impressão térmica 80mm/58mm, alertas de mesa, resumo financeiro no WhatsApp e fidelidade digital."
          currentPlan={entitlements.plan}
          requiredPlan="PREMIUM"
          onUpgrade={onRequestUpgrade}
        />
      )}

      {/* Live Table Calls */}
      {canManageOrders && entitlements.tableCalls && tableCalls.length > 0 && (
        <section
          aria-label="Chamadas de Mesa em Aberto"
          className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-[#92400E] flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#D97706]" />
              <span>Chamadas de Mesa em Aberto ({tableCalls.length})</span>
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {tableCalls.map((call) => {
              const callTime = new Date(call.createdAt).toLocaleTimeString('pt-PT', {
                hour: '2-digit',
                minute: '2-digit',
              });
              const isBill = call.callType === 'PEDIR_CONTA';
              return (
                <div
                  key={call.id}
                  className="bg-white border border-[#FDE68A] rounded-lg p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-sm font-bold text-[#0F1F18]">
                      Mesa {call.tableLabel} ·{' '}
                      <span className={isBill ? 'text-[#B45309]' : 'text-[#0B3B2B]'}>
                        {isBill ? 'Pediu a Conta' : 'Chamou Empregado'}
                      </span>
                    </p>
                    <p className="text-xs text-[#556960] font-mono tabular-nums">
                      Às {callTime}
                      {call.notes ? ` · ${call.notes}` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={growthBusyId === call.id}
                    onClick={() => void handleResolveTableCall(call)}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {growthBusyId === call.id ? 'A fechar...' : 'Marcar Atendido'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Financial Analytics & Daily Closing Strip */}
      {canManageOrders && analyticsData && (
        <section
          aria-label="Resumo Financeiro e Top Pratos"
          className="bg-white border border-[#DDE4E0] rounded-xl p-5 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E9EEEC]">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#16A34A]" />
              <h3 className="text-sm font-bold text-[#0F1F18]">
                Resumo Financeiro e Pratos Mais Pedidos
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-0.5 bg-[#E7ECEA] rounded-lg">
                {([7, 30] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setAnalyticsDays(d)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                      analyticsDays === d
                        ? 'bg-white text-[#0B3B2B]'
                        : 'text-[#475850] hover:text-[#0F1F18]'
                    }`}
                  >
                    {d} dias
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => void handleCopyClosingReport()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg cursor-pointer"
              >
                {copiedReport ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span className="text-[#16A34A]">Fecho copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar Fecho</span>
                  </>
                )}
              </button>

              {closingWhatsappUrl && (
                <a
                  href={closingWhatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Enviar Fecho no WhatsApp</span>
                </a>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-lg bg-[#F8FAF9] border border-[#E9EEEC]">
              <p className="text-[11px] font-semibold text-[#556960]">Receita de Hoje</p>
              <p className="text-lg font-extrabold font-mono text-[#0B3B2B] tabular-nums mt-0.5">
                {formatKz(analyticsData.analytics.todayRevenueKz)}
              </p>
              <p className="text-[11px] font-mono text-[#556960] tabular-nums">
                {analyticsData.analytics.todayOrdersCount}{' '}
                {analyticsData.analytics.todayOrdersCount === 1 ? 'pedido' : 'pedidos'}
              </p>
            </div>

            <div className="p-3.5 rounded-lg bg-[#F8FAF9] border border-[#E9EEEC]">
              <p className="text-[11px] font-semibold text-[#556960]">
                Últimos {analyticsData.analytics.days} dias
              </p>
              <p className="text-lg font-extrabold font-mono text-[#0F1F18] tabular-nums mt-0.5">
                {formatKz(analyticsData.analytics.periodRevenueKz)}
              </p>
              <p className="text-[11px] font-mono text-[#556960] tabular-nums">
                {analyticsData.analytics.periodOrdersCount} pedidos válidos
              </p>
            </div>

            <div className="p-3.5 rounded-lg bg-[#F8FAF9] border border-[#E9EEEC]">
              <p className="text-[11px] font-semibold text-[#556960]">Ticket Médio</p>
              <p className="text-lg font-extrabold font-mono text-[#0F1F18] tabular-nums mt-0.5">
                {formatKz(analyticsData.analytics.averageTicketKz)}
              </p>
              <p className="text-[11px] text-[#556960]">por pedido concluído/activo</p>
            </div>

            <div className="p-3.5 rounded-lg bg-[#F8FAF9] border border-[#E9EEEC]">
              <p className="text-[11px] font-semibold text-[#556960]">Hora de Ponta</p>
              <p className="text-lg font-extrabold font-mono text-[#0F1F18] tabular-nums mt-0.5">
                {analyticsData.analytics.peakHourLabel ?? '—'}
              </p>
              <p className="text-[11px] text-[#556960]">
                Mesa {analyticsData.analytics.byFulfillment.MESA.count} · Entrega{' '}
                {analyticsData.analytics.byFulfillment.ENTREGA.count}
              </p>
            </div>
          </div>

          {analyticsData.analytics.topProducts.length > 0 && (
            <div className="pt-2 space-y-2">
              <p className="text-xs font-bold text-[#2A3B33]">
                Top {analyticsData.analytics.topProducts.length} Pratos Mais Vendidos
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                {analyticsData.analytics.topProducts.map((item, idx) => (
                  <div
                    key={item.productName}
                    className="p-3 rounded-lg border border-[#E9EEEC] bg-[#F8FAF9] space-y-1"
                  >
                    <p className="text-xs font-bold text-[#0F1F18] truncate">
                      {idx + 1}. {item.productName}
                    </p>
                    <p className="text-[11px] font-mono text-[#475850] tabular-nums">
                      {item.quantity} un · {formatKz(item.revenueKz)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Loyalty Cards Overview */}
      {canManageOrders && analyticsData && analyticsData.loyaltyConfig?.enabled && (
        <section
          aria-label="Programa de Fidelidade — Clientes"
          className="bg-white border border-[#DDE4E0] rounded-xl p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#16A34A]" />
              <h3 className="text-sm font-bold text-[#0F1F18]">
                Cartões de Fidelidade ({analyticsData.loyaltyCards.length} clientes)
              </h3>
            </div>
            <p className="text-xs text-[#556960]">
              Meta: <strong className="font-mono">{analyticsData.loyaltyConfig.targetOrders}</strong>{' '}
              pedidos · {analyticsData.loyaltyConfig.rewardText || 'Prémio configurado'}
            </p>
          </div>

          {analyticsData.loyaltyCards.length === 0 ? (
            <p className="text-xs text-[#556960]">
              Ainda não há clientes com carimbos acumulados. Quando marcar um pedido de um cliente com conta como &ldquo;Concluído&rdquo;, o carimbo é atribuído automaticamente.
            </p>
          ) : (
            <>
              <div className="md:hidden divide-y divide-[#EEF2F0]">
                {analyticsData.loyaltyCards.map((card) => (
                  <div key={card.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-bold text-[#0F1F18] truncate">{card.user.name}</p>
                      <p className="text-[11px] text-[#556960] truncate">
                        {card.user.phone || card.user.email}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-[#0B3B2B]">
                        {card.stampsCount}/{card.progress.targetOrders} carimbos · {card.redeemedCount}x resgates
                      </p>
                    </div>
                    <div className="shrink-0">
                      {card.progress.rewardReady ? (
                        <button
                          type="button"
                          disabled={growthBusyId === card.id}
                          onClick={() => void handleRedeemLoyalty(card.id, card.user.name)}
                          className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl cursor-pointer disabled:opacity-60"
                        >
                          {growthBusyId === card.id ? 'A resgatar...' : 'Resgatar'}
                        </button>
                      ) : (
                        <span className="text-[11px] text-[#556960]">
                          Faltam {card.progress.remainingOrders}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E9EEEC] text-[#556960]">
                      <th className="py-2 pr-4">Cliente</th>
                      <th className="py-2 pr-4">Contacto</th>
                      <th className="py-2 pr-4">Carimbos</th>
                      <th className="py-2 pr-4">Resgatados</th>
                      <th className="py-2 text-right">Acção</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF2F0]">
                    {analyticsData.loyaltyCards.map((card) => (
                      <tr key={card.id}>
                        <td className="py-2.5 pr-4 font-semibold text-[#0F1F18]">{card.user.name}</td>
                        <td className="py-2.5 pr-4 text-[#556960]">
                          {card.user.phone || card.user.email}
                        </td>
                        <td className="py-2.5 pr-4 font-mono font-bold tabular-nums text-[#0B3B2B]">
                          {card.stampsCount}/{card.progress.targetOrders}
                        </td>
                        <td className="py-2.5 pr-4 font-mono tabular-nums text-[#556960]">
                          {card.redeemedCount}x
                        </td>
                        <td className="py-2.5 text-right">
                          {card.progress.rewardReady ? (
                            <button
                              type="button"
                              disabled={growthBusyId === card.id}
                              onClick={() => void handleRedeemLoyalty(card.id, card.user.name)}
                              className="px-3 py-1 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-md cursor-pointer disabled:opacity-60"
                            >
                              {growthBusyId === card.id ? 'A resgatar...' : 'Resgatar Prémio'}
                            </button>
                          ) : (
                            <span className="text-[#556960]">
                              Faltam {card.progress.remainingOrders}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {viewMode === 'list' && (
        <div className="flex flex-nowrap sm:flex-wrap items-center gap-1 p-1 bg-[#E7ECEA] rounded-xl w-full sm:w-fit max-w-full overflow-x-auto scrollbar-none">
          <button
            type="button"
            onClick={() => onStatusFilterChange('')}
            className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              statusFilter === ''
                ? 'bg-white text-[#0B3B2B] shadow-xs'
                : 'text-[#475850] hover:text-[#0F1F18]'
            }`}
          >
            Todos
          </button>
          {ALL_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => onStatusFilterChange(st)}
              className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                statusFilter === st
                  ? 'bg-white text-[#0B3B2B] shadow-xs'
                  : 'text-[#475850] hover:text-[#0F1F18]'
              }`}
            >
              {ORDER_STATUS_META[st].label}
            </button>
          ))}
        </div>
      )}

      {!canManageOrders ? (
        <div className="bg-white border border-[#DDE4E0] rounded-xl p-8 text-center text-sm text-[#556960]">
          A sua conta de funcionário não possui permissão para consultar ou gerir pedidos.
        </div>
      ) : loading ? (
        <div className="bg-white border border-[#DDE4E0] rounded-xl p-8 text-sm text-[#556960]">
          A carregar pedidos...
        </div>
      ) : safeOrders.length === 0 ? (
        <div className="bg-white border border-[#DDE4E0] rounded-xl p-10 text-center space-y-2">
          <p className="text-base font-bold text-[#0F1F18]">Nenhum pedido registado</p>
          <p className="text-sm text-[#556960]">
            Quando os clientes finalizarem pedidos pelo cardápio público, os registos aparecem aqui.
          </p>
        </div>
      ) : viewMode === 'kds' ? (
        entitlements.kitchenBoardKds ? (
          <KitchenBoardView
            orders={safeOrders}
            restaurantName={restaurantName}
            busyAction={busyAction}
            onUpdateOrderStatus={onUpdateOrderStatus}
            onPrintReceipt={(ord) => setReceiptOrder(ord)}
          />
        ) : (
          <PlanUpgradeNotice
            feature="kitchenBoardKds"
            currentPlan={entitlements.plan}
            onUpgrade={onRequestUpgrade}
          />
        )
      ) : (
        <div className="space-y-4">
          {safeOrders.map((order) => {
            const meta = ORDER_STATUS_META[order.status];
            const createdLabel = new Date(order.createdAt).toLocaleString('pt-PT', {
              day: '2-digit',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            });
            const customerWhatsappUrl = buildWhatsappClickToChatUrl(
              order.customerPhone,
              formatCustomerStatusWhatsappMessage({
                restaurantName,
                orderNumber: order.orderNumber,
                customerName: order.customerName,
                status: order.status,
              }),
            );

            const mapPinMatch = order.deliveryAddress?.match(
              /https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=[^\s)]+/,
            );
            const safePinUrl = mapPinMatch && isSafeHttpUrl(mapPinMatch[0]) ? mapPinMatch[0] : null;
            const fulfillmentLabel = order.fulfillmentType
              ? FULFILLMENT_LABELS[order.fulfillmentType]
              : null;

            return (
              <article
                key={order.id}
                className="bg-white border border-[#DDE4E0] rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E9EEEC]">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                      <span className="font-mono text-sm font-bold text-[#0F1F18]">
                        #{order.orderNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${meta.className}`}>{meta.label}</span>
                      {fulfillmentLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#0B3B2B]">{fulfillmentLabel}</span>
                        </>
                      )}
                      {order.tableLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-bold text-[#0B3B2B]">
                            Mesa {order.tableLabel}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="text-[#556960] font-mono tabular-nums">{createdLabel}</span>
                      <span aria-hidden="true">·</span>
                      {order.hasCustomerAccount ? (
                        <span className="inline-flex items-center gap-1 font-medium text-[#166534]">
                          <Bell className="w-3 h-3" />
                          <span>Alertas na conta activos</span>
                        </span>
                      ) : (
                        <span className="font-medium text-[#D97706]">
                          Sem conta (avisar via WhatsApp)
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-[#0F1F18]">
                      {order.customerName}
                      {order.customerPhone ? (
                        <span className="font-normal text-[#556960]"> · {order.customerPhone}</span>
                      ) : null}
                      {order.deliveryFeeKz && order.deliveryFeeKz > 0 ? (
                        <span className="font-normal text-[#556960]">
                          {' '}
                          · Taxa entrega: {formatKz(order.deliveryFeeKz)}
                        </span>
                      ) : null}
                    </p>
                    {(order.deliveryAddress || order.tableLabel || order.loyaltyRewardRedeemed) && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#475850]">
                        {(order.deliveryAddress || order.tableLabel) && (
                          <span>
                            {order.fulfillmentType === 'MESA'
                              ? `Mesa: ${order.tableLabel || order.deliveryAddress || '—'}`
                              : `Entrega / Local: ${order.deliveryAddress}`}
                          </span>
                        )}
                        {order.loyaltyRewardRedeemed && (
                          <span className="font-semibold text-[#15803D]">
                            Prémio de fidelidade activado pelo cliente
                          </span>
                        )}
                        {safePinUrl && (
                          <a
                            href={safePinUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[#16A34A] hover:underline"
                          >
                            <MapPin className="w-3 h-3" />
                            <span>Ver GPS no Mapa</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-center">
                    <span className="font-mono text-base font-extrabold tabular-nums text-[#0B3B2B]">
                      {formatKz(order.totalKz)}
                    </span>

                    <select
                      aria-label={`Estado do pedido ${order.orderNumber}`}
                      disabled={busyAction}
                      value={order.status}
                      onChange={(e) =>
                        void onUpdateOrderStatus(order.id, e.target.value as OrderStatusValue)
                      }
                      className="px-3 py-1.5 text-xs font-semibold bg-[#F4F6F5] border border-[#DDE4E0] rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      {ALL_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {ORDER_STATUS_META[st].label}
                        </option>
                      ))}
                    </select>

                    {entitlements.kitchenBoardKds ? (
                      <button
                        type="button"
                        onClick={() => setReceiptOrder(order)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Talão</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onRequestUpgrade('PREMIUM')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#92400E] bg-[#FFFBEB] hover:bg-[#FEF3C7] border border-[#FDE68A] rounded-lg cursor-pointer"
                      >
                        <Lock className="w-3 h-3" />
                        <span>Talão · Premium</span>
                      </button>
                    )}

                    {customerWhatsappUrl && (
                      <a
                        href={customerWhatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#166534] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-lg"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Avisar Cliente</span>
                      </a>
                    )}
                  </div>
                </div>

                <ul className="divide-y divide-[#EEF2F0] text-sm">
                  {order.items.map((item) => (
                    <li key={item.id} className="py-2 flex items-start justify-between gap-4">
                      <div>
                        <span className="text-[#2A3B33]">
                          <span className="font-mono font-semibold tabular-nums">
                            {item.quantity}x
                          </span>{' '}
                          {item.productName}
                        </span>
                        {item.selectedOptionsSummary && (
                          <p className="text-xs text-[#556960] mt-0.5">
                            {item.selectedOptionsSummary}
                          </p>
                        )}
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#0F1F18] shrink-0">
                        {formatKz(item.subtotalKz)}
                      </span>
                    </li>
                  ))}
                </ul>

                {order.notes && (
                  <p className="text-xs text-[#475850] bg-[#F8FAF9] border border-[#E9EEEC] rounded-lg p-3">
                    Observações: {order.notes}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
      </div>

      <ThermalReceiptPrint
        order={receiptOrder}
        restaurantName={restaurantName}
        onClose={() => setReceiptOrder(null)}
      />
    </section>
  );
}
