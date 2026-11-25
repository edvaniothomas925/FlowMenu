import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  Check,
  Clock,
  CreditCard,
  ExternalLink,
  Megaphone,
  Plus,
  Receipt,
  RefreshCw,
  X,
} from 'lucide-react';
import { isSponsorActive } from '../../shared/growth.ts';
import {
  BILLING_CYCLES,
  COMMERCIAL_PLANS,
  PAYMENT_METHOD_LABELS,
  PLAN_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  computeBillingCyclePricing,
  formatKz,
  getCommercialPlanSpec,
} from '../../shared/health.ts';
import type {
  BillingCycleId,
  PaymentMethodId,
  PlanTierId,
  SubscriptionStatusId,
} from '../../shared/health.ts';
import { evaluateSubscriptionAccess, formatDatePtUtc } from '../../shared/subscription.ts';
import { isSafeHttpUrl, isSafeProofImageOrUrl } from '../../shared/validation.ts';
import type {
  AdminPaymentRecord,
  AdminSubscriptionRecord,
  RenewalRequestRecord,
} from '../../types/admin.ts';
import type { RestaurantSummary } from '../../types/auth.ts';

interface SuperAdminSubscriptionsPanelProps {
  restaurants: RestaurantSummary[];
  subscriptions: AdminSubscriptionRecord[];
  payments: AdminPaymentRecord[];
  renewalRequests?: RenewalRequestRecord[];
  loading: boolean;
  busyAction: boolean;
  onCreateSubscription: (payload: {
    restaurantId: string;
    plan: PlanTierId;
    status: SubscriptionStatusId;
    billingCycle?: BillingCycleId;
    setupFeeKz: number;
    monthlyFeeKz: number;
    startsAt?: string | null;
    expiresAt?: string | null;
    notes?: string | null;
  }) => Promise<boolean>;
  onUpdateSubscription: (
    subscriptionId: string,
    payload: {
      plan?: PlanTierId;
      status?: SubscriptionStatusId;
      billingCycle?: BillingCycleId;
      expiresAt?: string | null;
      renewDays?: number;
    },
  ) => Promise<boolean>;
  onCreatePayment: (payload: {
    restaurantId: string;
    subscriptionId: string;
    amountKz: number;
    method: PaymentMethodId;
    reference?: string | null;
    notes?: string | null;
    paidAt?: string | null;
    renewSubscription?: boolean;
    renewDays?: number;
  }) => Promise<boolean>;
  onReviewRenewalRequest?: (
    requestId: string,
    action: 'APPROVE' | 'REJECT',
  ) => Promise<boolean>;
  onToggleSponsor?: (
    restaurantId: string,
    isSponsoredFeature: boolean,
    sponsoredDays?: number,
  ) => Promise<boolean>;
}

const STATUS_STYLE: Record<SubscriptionStatusId, string> = {
  ACTIVE: 'text-[#16A34A]',
  PAST_DUE: 'text-[#D97706]',
  SUSPENDED: 'text-[#DC2626]',
  CANCELLED: 'text-[#64748B]',
};

export function SuperAdminSubscriptionsPanel({
  restaurants,
  subscriptions,
  payments,
  renewalRequests = [],
  loading,
  busyAction,
  onCreateSubscription,
  onUpdateSubscription,
  onCreatePayment,
  onReviewRenewalRequest,
  onToggleSponsor,
}: SuperAdminSubscriptionsPanelProps) {
  const [subRestaurantId, setSubRestaurantId] = useState(restaurants[0]?.id ?? '');
  const [subPlan, setSubPlan] = useState<PlanTierId>('PRO');
  const [subCycle, setSubCycle] = useState<BillingCycleId>('MONTHLY');
  const [subStatus, setSubStatus] = useState<SubscriptionStatusId>('ACTIVE');
  const [subSetupKz, setSubSetupKz] = useState('0');
  const [subMonthlyKz, setSubMonthlyKz] = useState('5000');
  const [subStartsAt, setSubStartsAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [subExpiresAt, setSubExpiresAt] = useState('');
  const [subNotes, setSubNotes] = useState('');

  const [paySubscriptionId, setPaySubscriptionId] = useState('');
  const [payAmountKz, setPayAmountKz] = useState('5000');
  const [payMethod, setPayMethod] = useState<PaymentMethodId>('TRANSFERENCIA');
  const [payReference, setPayReference] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payNotes, setPayNotes] = useState('');
  const [payRenewSubscription, setPayRenewSubscription] = useState(true);
  const [payRenewDays, setPayRenewDays] = useState(30);
  const [previewProofReq, setPreviewProofReq] = useState<RenewalRequestRecord | null>(null);

  const effectiveRestaurantId = subRestaurantId || restaurants[0]?.id || '';
  const selectedPaymentSub =
    subscriptions.find((s) => s.id === paySubscriptionId) ?? subscriptions[0] ?? null;

  const pendingRenewals = renewalRequests.filter((r) => r.status === 'PENDING');

  function handlePlanSelect(nextPlan: PlanTierId): void {
    setSubPlan(nextPlan);
    const spec = getCommercialPlanSpec(nextPlan);
    setSubMonthlyKz(String(spec.monthlyFeeKz));
    const pricing = computeBillingCyclePricing(spec.monthlyFeeKz, subCycle);
    setPayAmountKz(String(pricing.totalAmountKz));
  }

  function handleCycleSelect(nextCycle: BillingCycleId): void {
    setSubCycle(nextCycle);
    const spec = getCommercialPlanSpec(subPlan);
    const pricing = computeBillingCyclePricing(spec.monthlyFeeKz, nextCycle);
    const startMs = subStartsAt ? Date.parse(subStartsAt) : Date.now();
    const targetDate = new Date(
      (Number.isNaN(startMs) ? Date.now() : startMs) + pricing.days * 24 * 60 * 60 * 1000,
    );
    setSubExpiresAt(targetDate.toISOString().slice(0, 10));
  }

  function applyPilotProPreset(): void {
    const startDate = new Date();
    const expireDate = new Date(startDate.getTime() + 14 * 24 * 60 * 60 * 1000);
    setSubPlan('PRO');
    setSubCycle('MONTHLY');
    setSubStatus('ACTIVE');
    setSubSetupKz('0');
    setSubMonthlyKz('5000');
    setSubStartsAt(startDate.toISOString().slice(0, 10));
    setSubExpiresAt(expireDate.toISOString().slice(0, 10));
    setSubNotes('Teste piloto gratuito de 14 dias (Plano Pro · 0 Kz implantação)');
  }

  async function submitSubscription(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!effectiveRestaurantId) return;
    const ok = await onCreateSubscription({
      restaurantId: effectiveRestaurantId,
      plan: subPlan,
      status: subStatus,
      billingCycle: subCycle,
      setupFeeKz: Number(subSetupKz) || 0,
      monthlyFeeKz: Number(subMonthlyKz) || 0,
      startsAt: subStartsAt || null,
      expiresAt: subExpiresAt || null,
      notes: subNotes.trim() || null,
    });
    if (ok) {
      setSubNotes('');
    }
  }

  async function submitPayment(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!selectedPaymentSub) return;
    const ok = await onCreatePayment({
      restaurantId: selectedPaymentSub.restaurantId,
      subscriptionId: selectedPaymentSub.id,
      amountKz: Number(payAmountKz) || 0,
      method: payMethod,
      reference: payReference.trim() || null,
      notes: payNotes.trim() || null,
      paidAt: payDate || null,
      renewSubscription: payRenewSubscription,
      renewDays: payRenewSubscription ? payRenewDays : undefined,
    });
    if (ok) {
      setPayReference('');
      setPayNotes('');
    }
  }

  return (
    <section className="space-y-6">
      {/* Pending Renewal Proof Queue */}
      <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E9EEEC] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#D97706]" />
            <h2 className="text-sm font-bold text-[#0F1F18]">
              Comprovativos de Renovação Pendentes
            </h2>
          </div>
          <span className="text-xs font-mono text-[#556960] tabular-nums">
            {pendingRenewals.length} pendentes
          </span>
        </div>

        {pendingRenewals.length === 0 ? (
          <div className="p-6 text-xs text-[#556960]">
            Nenhum comprovativo de renovação aguarda aprovação neste momento.
          </div>
        ) : (
          <div className="divide-y divide-[#EEF2F0]">
            {pendingRenewals.map((req) => (
              <div
                key={req.id}
                className="p-4 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1 text-xs">
                  <p className="text-sm font-bold text-[#0F1F18]">
                    {req.restaurant?.name ?? 'Restaurante'}{' '}
                    <span className="font-mono font-normal text-[#556960]">
                      · /menu/{req.restaurant?.slug ?? ''}
                    </span>
                  </p>
                  <p className="text-[#2A3B33]">
                    Plano <strong>{PLAN_LABELS[req.plan]}</strong> · Ciclo{' '}
                    <strong>{req.billingCycle}</strong> ·{' '}
                    <strong className="font-mono text-[#0B3B2B] tabular-nums">
                      {formatKz(req.amountKz)}
                    </strong>{' '}
                    · Ref: <span className="font-mono">{req.reference}</span>
                  </p>
                  {req.notes && <p className="text-[#556960]">Nota: {req.notes}</p>}
                  {req.proofUrl && isSafeProofImageOrUrl(req.proofUrl) && (
                    <div className="flex flex-wrap items-center gap-3 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setPreviewProofReq(req)}
                        className="inline-flex items-center gap-1 font-semibold text-[#16A34A] hover:underline cursor-pointer"
                      >
                        <Receipt className="w-3 h-3" />
                        <span>Ver comprovativo anexado</span>
                      </button>
                      {isSafeHttpUrl(req.proofUrl) && (
                        <a
                          href={req.proofUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#0B3B2B] hover:underline"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Abrir link</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>

                {onReviewRenewalRequest && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void onReviewRenewalRequest(req.id, 'REJECT')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Rejeitar</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void onReviewRenewalRequest(req.id, 'APPROVE')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Aprovar e Renovar</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={(e) => void submitSubscription(e)}
          className="bg-white border border-[#DDE4E0] rounded-xl p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#16A34A]" />
              <h2 className="text-base font-bold text-[#0F1F18]">
                Atribuir Plano Comercial a Restaurante
              </h2>
            </div>

            <button
              type="button"
              onClick={applyPilotProPreset}
              className="px-2.5 py-1 text-xs font-semibold text-[#0B3B2B] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-lg cursor-pointer whitespace-nowrap"
            >
              Piloto Pro (14d · 0 Kz)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="sub-restaurant" className="block text-xs font-semibold text-[#2A3B33]">
                Restaurante
              </label>
              <select
                id="sub-restaurant"
                required
                value={effectiveRestaurantId}
                onChange={(e) => setSubRestaurantId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg"
              >
                {restaurants.length === 0 ? (
                  <option value="">Sem restaurantes disponíveis</option>
                ) : (
                  restaurants.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} (/menu/{r.slug})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="sub-plan" className="block text-xs font-semibold text-[#2A3B33]">
                Plano
              </label>
              <select
                id="sub-plan"
                value={subPlan}
                onChange={(e) => handlePlanSelect(e.target.value as PlanTierId)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg"
              >
                {COMMERCIAL_PLANS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatKz(p.monthlyFeeKz)}/mês)
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="sub-cycle" className="block text-xs font-semibold text-[#2A3B33]">
                Ciclo de Pagamento
              </label>
              <select
                id="sub-cycle"
                value={subCycle}
                onChange={(e) => handleCycleSelect(e.target.value as BillingCycleId)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg"
              >
                {BILLING_CYCLES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="sub-status" className="block text-xs font-semibold text-[#2A3B33]">
                Estado
              </label>
              <select
                id="sub-status"
                value={subStatus}
                onChange={(e) => setSubStatus(e.target.value as SubscriptionStatusId)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg"
              >
                <option value="ACTIVE">Activa</option>
                <option value="PAST_DUE">Em Atraso</option>
                <option value="SUSPENDED">Suspensa</option>
                <option value="CANCELLED">Cancelada</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="sub-setup" className="block text-xs font-semibold text-[#2A3B33]">
                Taxa Instalação (Kz · 0 autogestão)
              </label>
              <input
                id="sub-setup"
                type="number"
                min={0}
                value={subSetupKz}
                onChange={(e) => setSubSetupKz(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-[#DDE4E0] rounded-lg"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="sub-monthly" className="block text-xs font-semibold text-[#2A3B33]">
                Mensalidade (Kz)
              </label>
              <input
                id="sub-monthly"
                type="number"
                min={0}
                value={subMonthlyKz}
                onChange={(e) => setSubMonthlyKz(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-[#DDE4E0] rounded-lg"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="sub-start" className="block text-xs font-semibold text-[#2A3B33]">
                Início
              </label>
              <input
                id="sub-start"
                type="date"
                value={subStartsAt}
                onChange={(e) => setSubStartsAt(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DDE4E0] rounded-lg"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="sub-expires" className="block text-xs font-semibold text-[#2A3B33]">
                Validade / Renovação
              </label>
              <input
                id="sub-expires"
                type="date"
                value={subExpiresAt}
                onChange={(e) => setSubExpiresAt(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DDE4E0] rounded-lg"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="sub-notes" className="block text-xs font-semibold text-[#2A3B33]">
                Notas internas (opcional)
              </label>
              <input
                id="sub-notes"
                type="text"
                value={subNotes}
                onChange={(e) => setSubNotes(e.target.value)}
                placeholder="Ex.: Autogestão 14d ou Chave-na-Mão"
                className="w-full px-3 py-2 text-sm border border-[#DDE4E0] rounded-lg"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busyAction || !effectiveRestaurantId}
            className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer disabled:opacity-50"
          >
            Guardar Assinatura
          </button>
        </form>

        <form
          onSubmit={(e) => void submitPayment(e)}
          className="bg-white border border-[#DDE4E0] rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[#16A34A]" />
            <h2 className="text-base font-bold text-[#0F1F18]">
              Registar Pagamento Manual (Kz)
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="pay-sub" className="block text-xs font-semibold text-[#2A3B33]">
                Assinatura / Restaurante
              </label>
              <select
                id="pay-sub"
                required
                value={selectedPaymentSub?.id ?? ''}
                onChange={(e) => setPaySubscriptionId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg"
              >
                {subscriptions.length === 0 ? (
                  <option value="">Crie uma assinatura primeiro</option>
                ) : (
                  subscriptions.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.restaurant.name} · Plano {PLAN_LABELS[sub.plan]} (
                      {formatKz(sub.monthlyFeeKz)}/mês)
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="pay-amount" className="block text-xs font-semibold text-[#2A3B33]">
                Valor Recebido (Kz)
              </label>
              <input
                id="pay-amount"
                type="number"
                required
                min={1}
                value={payAmountKz}
                onChange={(e) => setPayAmountKz(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-[#DDE4E0] rounded-lg"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="pay-method" className="block text-xs font-semibold text-[#2A3B33]">
                Método
              </label>
              <select
                id="pay-method"
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as PaymentMethodId)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg"
              >
                {Object.entries(PAYMENT_METHOD_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="pay-ref" className="block text-xs font-semibold text-[#2A3B33]">
                Referência / Comprovativo
              </label>
              <input
                id="pay-ref"
                type="text"
                value={payReference}
                onChange={(e) => setPayReference(e.target.value)}
                placeholder="Ex.: MCX-2026-014"
                className="w-full px-3 py-2 text-sm font-mono border border-[#DDE4E0] rounded-lg"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="pay-date" className="block text-xs font-semibold text-[#2A3B33]">
                Data de Pagamento
              </label>
              <input
                id="pay-date"
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DDE4E0] rounded-lg"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="pay-renew-days" className="block text-xs font-semibold text-[#2A3B33]">
                Dias a somar na renovação
              </label>
              <select
                id="pay-renew-days"
                value={payRenewDays}
                onChange={(e) => setPayRenewDays(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg"
              >
                <option value={30}>+30 dias (Mensal)</option>
                <option value={105}>+105 dias (Trimestral +15d)</option>
                <option value={180}>+180 dias (Semestral 5=6)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="pay-notes" className="block text-xs font-semibold text-[#2A3B33]">
                Observação (opcional)
              </label>
              <input
                id="pay-notes"
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="Ex.: Renovação trimestral"
                className="w-full px-3 py-2 text-sm border border-[#DDE4E0] rounded-lg"
              />
            </div>

            <div className="sm:col-span-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#2A3B33] cursor-pointer">
                <input
                  type="checkbox"
                  checked={payRenewSubscription}
                  onChange={(e) => setPayRenewSubscription(e.target.checked)}
                  className="rounded border-[#DDE4E0]"
                />
                <span>
                  Renovar validade (+{payRenewDays} dias) e reactivar conta do restaurante ao guardar
                </span>
              </label>
            </div>
          </div>

          <button
            type="submit"
            disabled={busyAction || !selectedPaymentSub}
            className="w-full py-2.5 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg cursor-pointer disabled:opacity-50"
          >
            Registar Pagamento
          </button>
        </form>
      </div>

      {/* Sponsored Placement Control across All Restaurants */}
      {onToggleSponsor && restaurants.length > 0 && (
        <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E9EEEC] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#16A34A]" />
              <h3 className="text-sm font-bold text-[#0F1F18]">
                Destaque Patrocinado por Bairro / Cidade (Vitrine Pública)
              </h3>
            </div>
            <span className="text-xs font-mono text-[#556960] tabular-nums">
              {restaurants.filter((r) => isSponsorActive(Boolean(r.isSponsoredFeature), r.sponsoredUntil)).length} patrocinados
            </span>
          </div>

          <div className="divide-y divide-[#EEF2F0]">
            {restaurants.map((rest) => {
              const active = isSponsorActive(Boolean(rest.isSponsoredFeature), rest.sponsoredUntil);
              return (
                <div
                  key={rest.id}
                  className="px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-[#0F1F18]">{rest.name}</p>
                    <p className="text-[#556960]">
                      {rest.settings?.neighborhood ? `${rest.settings.neighborhood}, ` : ''}
                      {rest.settings?.city ?? 'Luanda'} ·{' '}
                      {active
                        ? `Destaque activo${
                            rest.sponsoredUntil
                              ? ` até ${formatDatePtUtc(new Date(rest.sponsoredUntil))}`
                              : ''
                          }`
                        : 'Listagem orgânica'}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void onToggleSponsor(rest.id, !active, active ? undefined : 30)}
                    className={`px-3.5 py-1.5 font-semibold rounded-lg cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2]'
                        : 'text-[#0B3B2B] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0]'
                    }`}
                  >
                    {active ? 'Remover Destaque' : 'Destacar (+30 dias)'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E9EEEC] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#0F1F18]">
            Assinaturas Activas e Histórico de Planos
          </h3>
          <span className="text-xs font-mono text-[#556960] tabular-nums">
            {subscriptions.length} assinaturas
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-sm text-[#556960]">A carregar assinaturas...</div>
        ) : subscriptions.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#556960]">
            Ainda não existem assinaturas criadas. Atribua um plano acima para começar.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9EEEC] bg-[#F8FAF9] text-xs font-semibold text-[#475850]">
                  <th className="py-3 px-6">Restaurante</th>
                  <th className="py-3 px-6">Plano</th>
                  <th className="py-3 px-6">Mensalidade</th>
                  <th className="py-3 px-6">Total Pago</th>
                  <th className="py-3 px-6">Validade</th>
                  <th className="py-3 px-6">Estado</th>
                  <th className="py-3 px-6 text-right">Renovação Rápida</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0] text-sm">
                {subscriptions.map((sub) => {
                  const billingEval = evaluateSubscriptionAccess({
                    restaurantStatus: sub.restaurant.status,
                    subscription: {
                      id: sub.id,
                      plan: sub.plan,
                      status: sub.status,
                      monthlyFeeKz: sub.monthlyFeeKz,
                      startsAt: sub.startsAt,
                      expiresAt: sub.expiresAt,
                    },
                  });

                  return (
                    <tr
                      key={sub.id}
                      className={
                        billingEval.isSuspended
                          ? 'bg-[#FEF2F2]/60 hover:bg-[#FEF2F2]'
                          : 'hover:bg-[#F8FAF9]'
                      }
                    >
                      <td className="py-3.5 px-6">
                        <p className="font-semibold text-[#0F1F18]">{sub.restaurant.name}</p>
                        <p className="text-xs font-mono text-[#556960]">
                          /menu/{sub.restaurant.slug}
                        </p>
                      </td>
                      <td className="py-3.5 px-6">
                        <select
                          aria-label={`Alterar plano de ${sub.restaurant.name}`}
                          disabled={busyAction}
                          value={sub.plan}
                          onChange={(e) =>
                            void onUpdateSubscription(sub.id, { plan: e.target.value as PlanTierId })
                          }
                          className="px-2.5 py-1 text-xs font-semibold bg-[#F4F6F5] border border-[#DDE4E0] rounded-md"
                        >
                          <option value="START">Start</option>
                          <option value="PRO">Pro</option>
                          <option value="PREMIUM">Premium</option>
                        </select>
                      </td>
                      <td className="py-3.5 px-6 font-mono text-xs tabular-nums text-[#0F1F18]">
                        {formatKz(sub.monthlyFeeKz)}/mês
                      </td>
                      <td className="py-3.5 px-6 font-mono text-xs font-bold tabular-nums text-[#0B3B2B]">
                        {formatKz(sub.totalPaidKz ?? 0)}
                      </td>
                      <td className="py-3.5 px-6 text-xs">
                        <p
                          className={`font-medium tabular-nums ${
                            billingEval.isExpired
                              ? 'text-[#DC2626]'
                              : billingEval.isExpiringSoon
                                ? 'text-[#D97706]'
                                : 'text-[#556960]'
                          }`}
                        >
                          {sub.expiresAt
                            ? formatDatePtUtc(new Date(sub.expiresAt))
                            : 'Sem expiração'}
                        </p>
                        {billingEval.isExpired && billingEval.daysOverdue ? (
                          <p className="text-[11px] font-semibold text-[#DC2626]">
                            Expirou há {billingEval.daysOverdue}d
                          </p>
                        ) : billingEval.isExpiringSoon && billingEval.daysUntilExpiration !== null ? (
                          <p className="text-[11px] font-semibold text-[#D97706]">
                            Vence em {billingEval.daysUntilExpiration}d
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3.5 px-6">
                        <select
                          aria-label={`Alterar estado da assinatura de ${sub.restaurant.name}`}
                          disabled={busyAction}
                          value={sub.status}
                          onChange={(e) =>
                            void onUpdateSubscription(sub.id, {
                              status: e.target.value as SubscriptionStatusId,
                            })
                          }
                          className={`px-2.5 py-1 text-xs font-semibold bg-white border border-[#DDE4E0] rounded-md ${
                            STATUS_STYLE[sub.status]
                          }`}
                        >
                          {Object.entries(SUBSCRIPTION_STATUS_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3.5 px-6 text-right space-x-1 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void onUpdateSubscription(sub.id, { renewDays: 30 })}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 rounded-md cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>+30d</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void onUpdateSubscription(sub.id, { renewDays: 105 })}
                          className="px-2.5 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] disabled:opacity-50 rounded-md cursor-pointer"
                        >
                          +105d
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void onUpdateSubscription(sub.id, { renewDays: 180 })}
                          className="px-2.5 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] disabled:opacity-50 rounded-md cursor-pointer"
                        >
                          +180d
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E9EEEC] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#0B3B2B]" />
            <h3 className="text-sm font-bold text-[#0F1F18]">
              Registo de Pagamentos Manuais
            </h3>
          </div>
          <span className="text-xs font-mono text-[#556960] tabular-nums">
            {payments.length} lançamentos
          </span>
        </div>

        {payments.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#556960]">
            Nenhum pagamento registado até ao momento.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9EEEC] bg-[#F8FAF9] text-xs font-semibold text-[#475850]">
                  <th className="py-3 px-6">Data</th>
                  <th className="py-3 px-6">Restaurante</th>
                  <th className="py-3 px-6">Plano</th>
                  <th className="py-3 px-6">Método</th>
                  <th className="py-3 px-6">Referência</th>
                  <th className="py-3 px-6 text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0] text-sm">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F8FAF9]">
                    <td className="py-3 px-6 text-xs text-[#556960] tabular-nums">
                      {new Date(p.paidAt).toLocaleDateString('pt-PT')}
                    </td>
                    <td className="py-3 px-6 font-semibold text-[#0F1F18]">
                      {p.restaurant.name}
                    </td>
                    <td className="py-3 px-6 font-mono text-xs text-[#0B3B2B]">
                      {PLAN_LABELS[p.subscription.plan]}
                    </td>
                    <td className="py-3 px-6 text-xs text-[#2A3B33]">
                      {PAYMENT_METHOD_LABELS[p.method as PaymentMethodId] ?? p.method}
                    </td>
                    <td className="py-3 px-6 font-mono text-xs text-[#556960]">
                      {p.reference || '—'}
                    </td>
                    <td className="py-3 px-6 text-right font-mono font-bold tabular-nums text-[#0F1F18]">
                      {formatKz(p.amountKz)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {previewProofReq && previewProofReq.proofUrl && isSafeProofImageOrUrl(previewProofReq.proofUrl) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pré-visualização do comprovativo de pagamento"
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-white border border-[#DDE4E0] rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-[#E9EEEC] flex items-center justify-between gap-3 bg-[#F8FAF9]">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#0F1F18] truncate">
                  Comprovativo · {previewProofReq.restaurant?.name ?? 'Restaurante'}
                </p>
                <p className="text-xs font-mono text-[#556960]">
                  Ref: {previewProofReq.reference} · {formatKz(previewProofReq.amountKz)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewProofReq(null)}
                aria-label="Fechar pré-visualização do comprovativo"
                className="p-1.5 rounded-lg text-[#556960] hover:bg-[#E7ECEA] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-[#F4F6F5] max-h-[70vh] overflow-auto flex items-center justify-center">
              <img
                src={previewProofReq.proofUrl}
                alt={`Comprovativo ${previewProofReq.reference}`}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[62vh] rounded-lg border border-[#DDE4E0] object-contain bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
