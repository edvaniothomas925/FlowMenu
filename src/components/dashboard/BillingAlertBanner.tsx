import { AlertTriangle, CreditCard, ShieldAlert } from 'lucide-react';
import type { SubscriptionEvaluationResult } from '../../shared/subscription.ts';

interface BillingAlertBannerProps {
  restaurantName: string;
  billingStatus: SubscriptionEvaluationResult;
  isSuperAdmin: boolean;
  onOpenBilling: () => void;
  onOpenAdminSubscriptions?: () => void;
}

export function BillingAlertBanner({
  restaurantName,
  billingStatus,
  isSuperAdmin,
  onOpenBilling,
  onOpenAdminSubscriptions,
}: BillingAlertBannerProps) {
  if (billingStatus.warningLevel === 'NONE') {
    return null;
  }

  const isSuspended = billingStatus.isSuspended;

  return (
    <div
      role="alert"
      data-testid="billing-alert-banner"
      className={`rounded-xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
        isSuspended
          ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
      }`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div
          className={`p-2 rounded-lg shrink-0 ${
            isSuspended ? 'bg-[#FEE2E2] text-[#DC2626]' : 'bg-[#FEF3C7] text-[#D97706]'
          }`}
        >
          {isSuspended ? (
            <ShieldAlert className="w-5 h-5" />
          ) : (
            <AlertTriangle className="w-5 h-5" />
          )}
        </div>
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-bold">
              {billingStatus.headline ?? 'Aviso de renovação de mensalidade'}
            </h2>
            <span className="text-xs font-semibold opacity-80">· {restaurantName}</span>
          </div>
          <p className="text-xs sm:text-sm leading-relaxed opacity-95">
            {billingStatus.message}
          </p>
          {isSuspended && (
            <p className="text-xs opacity-85">
              Os produtos, categorias e histórico continuam guardados. Assim que a mensalidade for renovada, o cardápio público volta a ficar disponível.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenBilling}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
            isSuspended
              ? 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
              : 'bg-[#D97706] hover:bg-[#B45309] text-white'
          }`}
        >
          <CreditCard className="w-3.5 h-3.5" />
          <span>Renovar Mensalidade</span>
        </button>

        {isSuperAdmin && onOpenAdminSubscriptions && (
          <button
            type="button"
            onClick={onOpenAdminSubscriptions}
            className="px-3 py-2 text-xs font-semibold bg-white/90 hover:bg-white text-[#0F1F18] border border-black/10 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            Gerir na Consola
          </button>
        )}
      </div>
    </div>
  );
}
