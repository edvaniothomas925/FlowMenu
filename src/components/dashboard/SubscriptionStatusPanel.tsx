import { useCallback, useEffect, useId, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  AlertTriangle,
  Building,
  Check,
  Copy,
  CreditCard,
  Image as ImageIcon,
  MessageCircle,
  Send,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  ApiError,
  fetchRestaurantRenewalRequests,
  fetchUploadStatus,
  postCreateRenewalRequest,
  uploadImageToCloudinary,
} from '../../services/api.ts';
import { compressImageToDataUrl } from '../../utils/compressImage.ts';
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
import {
  buildRenewalRequestMessage,
  evaluateSubscriptionAccess,
  formatDatePtUtc,
} from '../../shared/subscription.ts';
import type { SubscriptionEvaluationResult } from '../../shared/subscription.ts';
import { createRenewalRequestSchema } from '../../shared/validation.ts';
import { buildWhatsappClickToChatUrl } from '../../shared/order.ts';
import type {
  RenewalRequestRecord,
  RenewalRequestStatus,
  RestaurantSubscriptionSummary,
} from '../../types/admin.ts';
import type { PilotBillingInfo, RestaurantStatus } from '../../types/auth.ts';

interface SubscriptionStatusPanelProps {
  token: string;
  restaurantId: string;
  restaurantName: string;
  restaurantSlug: string;
  restaurantStatus: RestaurantStatus;
  subscription: RestaurantSubscriptionSummary | null;
  billingStatus?: SubscriptionEvaluationResult;
  preferredPlan?: PlanTierId | null;
  billingInfo?: PilotBillingInfo | null;
  canAdmin?: boolean;
  loading: boolean;
  onNotify?: (type: 'success' | 'error', text: string) => void;
}

const SUB_STATUS_TEXT_COLOR: Record<SubscriptionStatusId, string> = {
  ACTIVE: 'text-[#16A34A]',
  PAST_DUE: 'text-[#D97706]',
  SUSPENDED: 'text-[#DC2626]',
  CANCELLED: 'text-[#64748B]',
};

const RENEWAL_STATUS_META: Record<RenewalRequestStatus, { label: string; className: string }> = {
  PENDING: { label: 'Em análise', className: 'text-[#D97706]' },
  APPROVED: { label: 'Aprovado e renovado', className: 'text-[#16A34A]' },
  REJECTED: { label: 'Rejeitado', className: 'text-[#DC2626]' },
};

export function SubscriptionStatusPanel({
  token,
  restaurantId,
  restaurantName,
  restaurantSlug,
  restaurantStatus,
  subscription,
  billingStatus,
  preferredPlan,
  billingInfo,
  canAdmin = true,
  loading,
  onNotify,
}: SubscriptionStatusPanelProps) {
  const [copiedRenewal, setCopiedRenewal] = useState(false);
  const [copiedField, setCopiedField] = useState<'iban' | 'mcx' | null>(null);

  const [selectedPlan, setSelectedPlan] = useState<PlanTierId>(
    preferredPlan ?? subscription?.plan ?? 'PRO',
  );
  const [selectedCycle, setSelectedCycle] = useState<BillingCycleId>(
    subscription?.billingCycle ?? 'QUARTERLY',
  );
  const proofFileId = useId();
  const [payMethod, setPayMethod] = useState<PaymentMethodId>('MULTICAIXA_EXPRESS');
  const [payReference, setPayReference] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [uploadingProof, setUploadingProof] = useState(false);
  const [payNotes, setPayNotes] = useState('');
  const [submittingProof, setSubmittingProof] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);

  const [renewalRequests, setRenewalRequests] = useState<RenewalRequestRecord[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);

  useEffect(() => {
    if (preferredPlan) {
      setSelectedPlan(preferredPlan);
    } else if (subscription?.plan) {
      setSelectedPlan(subscription.plan);
    }
    if (subscription?.billingCycle) {
      setSelectedCycle(subscription.billingCycle);
    }
  }, [preferredPlan, subscription?.plan, subscription?.billingCycle]);

  const loadRequests = useCallback(async () => {
    if (!token || !restaurantId || !canAdmin) return;
    setLoadingRequests(true);
    try {
      const res = await fetchRestaurantRenewalRequests(token, restaurantId);
      setRenewalRequests(res.renewalRequests);
    } catch {
      // Keep panel usable even if history fetch fails
    } finally {
      setLoadingRequests(false);
    }
  }, [token, restaurantId, canAdmin]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  if (loading) {
    return (
      <div className="bg-white border border-[#DDE4E0] rounded-xl p-8 text-sm text-[#556960]">
        A carregar informações do plano comercial...
      </div>
    );
  }

  const effectiveBilling =
    billingStatus ??
    evaluateSubscriptionAccess({
      restaurantStatus,
      subscription,
    });

  const planSpec = getCommercialPlanSpec(selectedPlan);
  const cyclePricing = computeBillingCyclePricing(planSpec.monthlyFeeKz, selectedCycle);

  async function handleCopyRenewalRequest(): Promise<void> {
    const message = buildRenewalRequestMessage({
      restaurantName,
      restaurantSlug,
      plan: selectedPlan,
      monthlyFeeKz: planSpec.monthlyFeeKz,
      expiresAt: subscription?.expiresAt ?? null,
      cycleLabel: cyclePricing.label,
      totalAmountKz: cyclePricing.totalAmountKz,
    });
    try {
      await navigator.clipboard.writeText(message);
      setCopiedRenewal(true);
      window.setTimeout(() => setCopiedRenewal(false), 2400);
    } catch {
      setCopiedRenewal(false);
    }
  }

  async function handleCopyCoordinate(field: 'iban' | 'mcx', value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setCopiedField(null);
    }
  }

  async function handleProofFileSelect(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setProofError(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setProofError('Formato inválido para o comprovativo. Utilize JPG, PNG ou WebP.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setProofError('A foto excede o limite de 6 MB.');
      return;
    }

    setUploadingProof(true);
    try {
      let resolvedUrl = '';
      try {
        const uploadStatus = await fetchUploadStatus(token);
        if (uploadStatus.configured) {
          resolvedUrl = await uploadImageToCloudinary(token, restaurantId, 'proof', file);
        }
      } catch {
        resolvedUrl = '';
      }

      if (!resolvedUrl) {
        resolvedUrl = await compressImageToDataUrl(file, 960, 0.76);
      }

      setProofUrl(resolvedUrl);
      onNotify?.('success', 'Comprovativo anexado. Confirme os dados e clique em Submeter.');
    } catch (err: unknown) {
      setProofError(
        err instanceof Error ? err.message : 'Não foi possível preparar a imagem do comprovativo.',
      );
    } finally {
      setUploadingProof(false);
    }
  }

  async function handleSubmitRenewalProof(event: FormEvent): Promise<void> {
    event.preventDefault();
    setProofError(null);

    const parsed = createRenewalRequestSchema.safeParse({
      plan: selectedPlan,
      billingCycle: selectedCycle,
      method: payMethod,
      reference: payReference,
      proofUrl: proofUrl.trim() || null,
      notes: payNotes.trim() || null,
    });

    if (!parsed.success) {
      setProofError(parsed.error.issues[0]?.message ?? 'Verifique os dados do comprovativo.');
      return;
    }

    setSubmittingProof(true);
    try {
      await postCreateRenewalRequest(token, restaurantId, {
        plan: parsed.data.plan,
        billingCycle: parsed.data.billingCycle,
        method: parsed.data.method,
        reference: parsed.data.reference,
        proofUrl: parsed.data.proofUrl ?? null,
        notes: parsed.data.notes ?? null,
      });
      setPayReference('');
      setProofUrl('');
      setPayNotes('');
      await loadRequests();
      onNotify?.(
        'success',
        'Comprovativo enviado! A equipa FlowBusiness irá validar e reactivar a assinatura em breve.',
      );
    } catch (err: unknown) {
      const msg =
        err instanceof ApiError ? err.message : 'Não foi possível enviar o comprovativo.';
      setProofError(msg);
      onNotify?.('error', msg);
    } finally {
      setSubmittingProof(false);
    }
  }

  return (
    <section className="space-y-6">
      <div className="bg-white border border-[#DDE4E0] rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E9EEEC] pb-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#16A34A]">
              Assinatura FlowBusiness
            </p>
            <h2 className="text-xl font-extrabold text-[#0F1F18]">{restaurantName}</h2>
          </div>

          {subscription ? (
            <div className="text-left sm:text-right">
              <p className="text-sm font-bold text-[#0B3B2B]">
                Plano {PLAN_LABELS[subscription.plan]} ·{' '}
                <span className={SUB_STATUS_TEXT_COLOR[subscription.status]}>
                  {SUBSCRIPTION_STATUS_LABELS[subscription.status]}
                </span>
              </p>
              <p className="text-xs font-mono text-[#556960] tabular-nums">
                Mensalidade base: {formatKz(subscription.monthlyFeeKz)}/mês
              </p>
            </div>
          ) : (
            <span className="text-xs font-semibold text-[#D97706]">
              Período de teste ou pendente de activação comercial
            </span>
          )}
        </div>

        {effectiveBilling.warningLevel !== 'NONE' && (
          <div
            data-testid="billing-renewal-card"
            className={`rounded-xl border p-4 sm:p-5 space-y-3 ${
              effectiveBilling.isSuspended
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
            }`}
          >
            <div className="flex items-start gap-3">
              {effectiveBilling.isSuspended ? (
                <ShieldAlert className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <h3 className="text-sm font-bold">{effectiveBilling.headline}</h3>
                <p className="text-xs sm:text-sm leading-relaxed">{effectiveBilling.message}</p>
              </div>
            </div>

            {subscription && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-black/10">
                <p className="text-xs">
                  Envie abaixo a referência do Multicaixa Express ou Transferência Bancária para renovação rápida mesmo com a conta suspensa.
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyRenewalRequest()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white hover:bg-[#F8FAF9] text-[#0F1F18] border border-black/15 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedRenewal ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span>Pedido copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar Dados para WhatsApp</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {subscription ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <div className="p-4 rounded-lg bg-[#F8FAF9] border border-[#E9EEEC]">
              <p className="text-xs text-[#556960]">Início da assinatura</p>
              <p className="font-semibold text-[#0F1F18] mt-0.5 tabular-nums">
                {formatDatePtUtc(new Date(subscription.startsAt))}
              </p>
            </div>
            <div
              className={`p-4 rounded-lg border ${
                effectiveBilling.isExpired || effectiveBilling.isSuspended
                  ? 'bg-[#FEF2F2] border-[#FECACA]'
                  : effectiveBilling.isExpiringSoon
                    ? 'bg-[#FFFBEB] border-[#FDE68A]'
                    : 'bg-[#F8FAF9] border-[#E9EEEC]'
              }`}
            >
              <p className="text-xs text-[#556960]">Próxima renovação / validade</p>
              <p
                className={`font-semibold mt-0.5 tabular-nums ${
                  effectiveBilling.isExpired || effectiveBilling.isSuspended
                    ? 'text-[#DC2626]'
                    : 'text-[#0F1F18]'
                }`}
              >
                {subscription.expiresAt
                  ? formatDatePtUtc(new Date(subscription.expiresAt))
                  : 'Renovação contínua'}
                {effectiveBilling.isExpired && effectiveBilling.daysOverdue
                  ? ` (Expirou há ${effectiveBilling.daysOverdue}d)`
                  : effectiveBilling.isExpiringSoon && effectiveBilling.daysUntilExpiration !== null
                    ? ` (Faltam ${effectiveBilling.daysUntilExpiration}d)`
                    : ''}
              </p>
            </div>
            <div className="p-4 rounded-lg bg-[#F8FAF9] border border-[#E9EEEC]">
              <p className="text-xs text-[#556960]">Taxa de implantação</p>
              <p className="font-mono font-bold text-[#0F1F18] mt-0.5 tabular-nums">
                {formatKz(subscription.setupFeeKz)}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-[#475850]">
            O seu estabelecimento está no período experimental ou aguarda activação comercial. Escolha abaixo o plano e ciclo para enviar o comprovativo de pagamento.
          </p>
        )}

        {/* FlowBusiness Angola Payment Coordinates & Proof Form (RESTAURANT_ADMIN / SUPER_ADMIN only) */}
        {!canAdmin ? (
          <div className="rounded-xl border border-[#DDE4E0] bg-[#F8FAF9] p-4 text-xs text-[#556960]">
            A gestão financeira, coordenadas de pagamento e submissão de comprovativos são reservadas ao administrador do estabelecimento.
          </div>
        ) : (
        <>
        <div className="bg-[#F8FAF9] border border-[#E9EEEC] rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building className="w-4 h-4 text-[#0B3B2B]" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B3B2B]">
                Coordenadas de Pagamento FlowBusiness (Angola)
              </h3>
            </div>
            {billingInfo?.supportWhatsapp && (
              <a
                href={
                  buildWhatsappClickToChatUrl(
                    billingInfo.supportWhatsapp,
                    `Olá equipa FlowBusiness, envio o comprovativo do restaurante "${restaurantName}" (/menu/${restaurantSlug}) para o plano ${PLAN_LABELS[selectedPlan]}.`,
                  ) ?? undefined
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Suporte WhatsApp</span>
              </a>
            )}
          </div>

          {billingInfo?.configured ? (
            <div className="space-y-2.5">
              <div
                className={`grid grid-cols-1 sm:grid-cols-2 ${
                  billingInfo.iban && billingInfo.multicaixaPhone && (billingInfo.bankName || billingInfo.accountHolder)
                    ? 'lg:grid-cols-3'
                    : ''
                } gap-3 text-xs`}
              >
                {billingInfo.multicaixaPhone && (
                  <div className="bg-white border border-[#DDE4E0] rounded-lg p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-[#556960]">Multicaixa Express</p>
                      <p className="font-mono font-bold text-[#0F1F18] truncate">
                        {billingInfo.multicaixaPhone}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyCoordinate('mcx', billingInfo.multicaixaPhone!)}
                      className="px-2.5 py-1 text-[11px] font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded border border-[#DDE4E0] shrink-0 cursor-pointer"
                    >
                      {copiedField === 'mcx' ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>
                )}

                {billingInfo.iban && (
                  <div className="bg-white border border-[#DDE4E0] rounded-lg p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-[#556960]">IBAN Transferência</p>
                      <p className="font-mono font-bold text-[#0F1F18] truncate">{billingInfo.iban}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyCoordinate('iban', billingInfo.iban!)}
                      className="px-2.5 py-1 text-[11px] font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded border border-[#DDE4E0] shrink-0 cursor-pointer"
                    >
                      {copiedField === 'iban' ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>
                )}

                {(billingInfo.bankName || billingInfo.accountHolder) && (
                  <div className="bg-white border border-[#DDE4E0] rounded-lg p-3 space-y-0.5">
                    <p className="text-[11px] font-semibold text-[#556960]">
                      {billingInfo.bankName ? 'Banco / Titular' : 'Titular (Multicaixa Express)'}
                    </p>
                    {billingInfo.bankName && (
                      <p className="font-bold text-[#0F1F18]">{billingInfo.bankName}</p>
                    )}
                    {billingInfo.accountHolder && (
                      <p className="font-semibold text-[#0F1F18]">{billingInfo.accountHolder}</p>
                    )}
                  </div>
                )}
              </div>

              {billingInfo.multicaixaPhone && !billingInfo.iban && billingInfo.accountHolder && (
                <p className="text-[11px] text-[#475850]">
                  Ao transferir pelo Multicaixa Express, confirme no ecrã que o titular apresentado é{' '}
                  <strong className="text-[#0F1F18]">{billingInfo.accountHolder}</strong> antes de submeter o comprovativo abaixo.
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#475850] leading-relaxed">
              Efectue o pagamento por Multicaixa Express ou Transferência Bancária junto do seu gestor FlowBusiness e submeta abaixo o número da referência para activação imediata do plano escolhido.
            </p>
          )}
        </div>

        {/* Multi-Month Renewal Proof Form */}
        <form
          onSubmit={(e) => void handleSubmitRenewalProof(e)}
          className="pt-4 border-t border-[#E9EEEC] space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0F1F18] flex items-center gap-2">
                <Send className="w-4 h-4 text-[#16A34A]" />
                <span>Enviar Comprovativo de Renovação</span>
              </h3>
              <p className="text-xs text-[#556960]">
                Poupe com ciclos trimestrais (+15 dias bónus) ou semestrais (pague 5 meses, leve 6).
              </p>
            </div>

            <div className="text-left sm:text-right">
              <p className="text-sm font-extrabold font-mono text-[#0B3B2B] tabular-nums">
                Total a pagar: {formatKz(cyclePricing.totalAmountKz)}
              </p>
              {cyclePricing.savingsKz > 0 && (
                <p className="text-xs font-semibold text-[#16A34A]">
                  Poupa {formatKz(cyclePricing.savingsKz)} ({cyclePricing.days} dias de acesso)
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {BILLING_CYCLES.map((cycle) => {
              const info = computeBillingCyclePricing(planSpec.monthlyFeeKz, cycle.id);
              const active = selectedCycle === cycle.id;
              return (
                <button
                  key={cycle.id}
                  type="button"
                  onClick={() => setSelectedCycle(cycle.id)}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#F0FDF4] border-[#16A34A] text-[#0B3B2B]'
                      : 'bg-[#F8FAF9] border-[#DDE4E0] text-[#2A3B33] hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">{cycle.shortLabel}</span>
                    {cycle.badgeText && (
                      <span className="text-[11px] font-bold text-[#16A34A]">
                        {cycle.badgeText}
                      </span>
                    )}
                  </div>
                  <p className="font-mono text-sm font-extrabold tabular-nums mt-1">
                    {formatKz(info.totalAmountKz)}
                  </p>
                  <p className="text-[11px] text-[#556960] tabular-nums">{info.days} dias</p>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="space-y-1">
              <label htmlFor="renewal-plan" className="block text-xs font-semibold text-[#2A3B33]">
                Plano escolhido
              </label>
              <select
                id="renewal-plan"
                value={selectedPlan}
                onChange={(e) => setSelectedPlan(e.target.value as PlanTierId)}
                className="w-full px-3 py-2 text-xs font-semibold bg-white border border-[#DDE4E0] rounded-lg"
              >
                {COMMERCIAL_PLANS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatKz(p.monthlyFeeKz)}/mês)
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="renewal-method" className="block text-xs font-semibold text-[#2A3B33]">
                Método de pagamento
              </label>
              <select
                id="renewal-method"
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as PaymentMethodId)}
                className="w-full px-3 py-2 text-xs bg-white border border-[#DDE4E0] rounded-lg"
              >
                {Object.entries(PAYMENT_METHOD_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="renewal-ref" className="block text-xs font-semibold text-[#2A3B33]">
                Referência / N.º do comprovativo
              </label>
              <input
                id="renewal-ref"
                type="text"
                required
                value={payReference}
                onChange={(e) => setPayReference(e.target.value)}
                placeholder="Ex.: MCX-2026-8412"
                className="w-full px-3 py-2 text-xs font-mono border border-[#DDE4E0] rounded-lg"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor={proofFileId} className="block text-xs font-semibold text-[#2A3B33]">
                Foto / Print do comprovativo
              </label>
              <div className="flex items-center gap-2">
                <label
                  htmlFor={proofFileId}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                    uploadingProof
                      ? 'bg-[#F8FAF9] text-[#86978E] border-[#E9EEEC] cursor-not-allowed'
                      : 'bg-[#F4F6F5] hover:bg-[#E7ECEA] text-[#0B3B2B] border-[#DDE4E0] cursor-pointer'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingProof ? 'A preparar...' : proofUrl ? 'Trocar foto' : 'Anexar foto'}</span>
                </label>
                <input
                  id={proofFileId}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={uploadingProof}
                  onChange={(e) => void handleProofFileSelect(e)}
                  className="sr-only"
                />

                {proofUrl.startsWith('data:image/') ? (
                  <div className="flex items-center gap-2 flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0]">
                    <img
                      src={proofUrl}
                      alt="Pré-visualização do comprovativo"
                      className="w-6 h-6 rounded object-cover shrink-0 border border-[#DDE4E0]"
                    />
                    <span className="text-[11px] font-semibold text-[#166534] truncate">
                      Imagem anexada
                    </span>
                    <button
                      type="button"
                      onClick={() => setProofUrl('')}
                      aria-label="Remover imagem do comprovativo"
                      className="p-0.5 text-[#166534] hover:text-[#DC2626] shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <input
                    id="renewal-proof-url"
                    type="url"
                    aria-label="Ou cole o link do comprovativo (opcional)"
                    value={proofUrl}
                    onChange={(e) => setProofUrl(e.target.value)}
                    placeholder="Ou link https://..."
                    className="w-full min-w-0 px-2.5 py-2 text-xs border border-[#DDE4E0] rounded-lg"
                  />
                )}
              </div>
              {proofUrl && !proofUrl.startsWith('data:image/') && (
                <p className="text-[11px] text-[#16A34A] inline-flex items-center gap-1">
                  <ImageIcon className="w-3 h-3" />
                  <span>Comprovativo pronto para envio</span>
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <input
              type="text"
              aria-label="Observações do pagamento"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              placeholder="Observação opcional (ex.: transferido via BAI ou Express)"
              className="flex-1 px-3.5 py-2 text-xs border border-[#DDE4E0] rounded-lg"
            />
            <button
              type="submit"
              disabled={submittingProof}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submittingProof ? 'A enviar...' : 'Submeter Comprovativo'}</span>
            </button>
          </div>

          {proofError && (
            <p role="alert" className="text-xs font-semibold text-[#DC2626]">
              {proofError}
            </p>
          )}
        </form>

        {/* Submitted Renewal Requests */}
        {!loadingRequests && renewalRequests.length > 0 && (
          <div className="pt-4 border-t border-[#E9EEEC] space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#556960]">
              Pedidos de Renovação Submetidos
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E9EEEC] text-[#556960]">
                    <th className="py-2 pr-4">Data</th>
                    <th className="py-2 pr-4">Plano / Ciclo</th>
                    <th className="py-2 pr-4">Referência</th>
                    <th className="py-2 pr-4 text-right">Valor</th>
                    <th className="py-2 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F0]">
                  {renewalRequests.map((req) => {
                    const statusMeta = RENEWAL_STATUS_META[req.status];
                    return (
                      <tr key={req.id}>
                        <td className="py-2 pr-4 text-[#556960] tabular-nums">
                          {new Date(req.createdAt).toLocaleDateString('pt-PT')}
                        </td>
                        <td className="py-2 pr-4 font-semibold text-[#0F1F18]">
                          {PLAN_LABELS[req.plan]} · {req.billingCycle}
                        </td>
                        <td className="py-2 pr-4 font-mono text-[#556960]">{req.reference}</td>
                        <td className="py-2 pr-4 text-right font-mono font-bold tabular-nums text-[#0F1F18]">
                          {formatKz(req.amountKz)}
                        </td>
                        <td className={`py-2 text-right font-semibold ${statusMeta.className}`}>
                          {statusMeta.label}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
        </>
        )}

        {subscription && Array.isArray(subscription.payments) && subscription.payments.length > 0 && (
          <div className="pt-2 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#556960] flex items-center gap-1.5">
              <CreditCard className="w-3.5 h-3.5" />
              <span>Pagamentos Confirmados</span>
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E9EEEC] text-[#556960]">
                    <th className="py-2 pr-4">Data</th>
                    <th className="py-2 pr-4">Método</th>
                    <th className="py-2 pr-4">Referência</th>
                    <th className="py-2 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F0]">
                  {subscription.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 pr-4 text-[#556960] tabular-nums">
                        {new Date(p.paidAt).toLocaleDateString('pt-PT')}
                      </td>
                      <td className="py-2 pr-4 text-[#2A3B33]">
                        {PAYMENT_METHOD_LABELS[p.method as PaymentMethodId] ?? p.method}
                      </td>
                      <td className="py-2 pr-4 font-mono text-[#556960]">
                        {p.reference || '—'}
                      </td>
                      <td className="py-2 text-right font-mono font-bold tabular-nums text-[#0F1F18]">
                        {formatKz(p.amountKz)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
          <h3 className="text-sm font-bold text-[#0F1F18]">
            Planos Comerciais FlowMenu em Angola
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {COMMERCIAL_PLANS.map((plan) => {
            const isCurrent = subscription?.plan === plan.id;
            return (
              <div
                key={plan.id}
                className={`bg-white rounded-xl p-5 border flex flex-col justify-between space-y-4 ${
                  isCurrent ? 'border-[#16A34A] ring-1 ring-[#16A34A]' : 'border-[#DDE4E0]'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-base font-bold text-[#0F1F18]">Plano {plan.name}</h4>
                    {isCurrent && (
                      <span className="text-[11px] font-bold text-[#16A34A]">Actual</span>
                    )}
                  </div>
                  <p className="text-xs text-[#556960]">{plan.audience}</p>
                  <div className="pt-1">
                    <p className="text-xl font-extrabold font-mono text-[#0B3B2B] tabular-nums">
                      {formatKz(plan.monthlyFeeKz)}
                      <span className="text-xs font-sans font-normal text-[#556960]">/mês</span>
                    </p>
                    <p className="text-xs text-[#556960] font-mono tabular-nums">
                      0 Kz em autogestão · {formatKz(plan.setupFeeKz)} chave-na-mão
                    </p>
                  </div>
                </div>

                <ul className="space-y-1.5 text-xs text-[#2A3B33]">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="w-3.5 h-3.5 text-[#16A34A] shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
