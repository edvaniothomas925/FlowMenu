import { ArrowUpRight, Lock } from 'lucide-react';
import { PLAN_LABELS, formatKz, getCommercialPlanSpec } from '../../shared/health.ts';
import type { PlanTierId } from '../../shared/health.ts';
import { PLAN_FEATURE_META } from '../../shared/planFeatures.ts';
import type { PlanFeatureKey } from '../../shared/planFeatures.ts';

interface PlanUpgradeNoticeProps {
  feature?: PlanFeatureKey;
  title?: string;
  description?: string;
  currentPlan: PlanTierId;
  requiredPlan?: PlanTierId;
  compact?: boolean;
  onUpgrade: (targetPlan: PlanTierId) => void;
}

export function PlanUpgradeNotice({
  feature,
  title,
  description,
  currentPlan,
  requiredPlan,
  compact = false,
  onUpgrade,
}: PlanUpgradeNoticeProps) {
  const meta = feature ? PLAN_FEATURE_META[feature] : null;
  const resolvedRequiredPlan = requiredPlan ?? meta?.requiredPlan ?? 'PRO';
  const resolvedTitle = title ?? meta?.title ?? 'Funcionalidade de Plano Superior';
  const resolvedDescription =
    description ??
    meta?.description ??
    'Actualize a sua assinatura para desbloquear esta ferramenta operacional.';

  const requiredSpec = getCommercialPlanSpec(resolvedRequiredPlan);
  const currentLabel = PLAN_LABELS[currentPlan];
  const requiredLabel = PLAN_LABELS[resolvedRequiredPlan];

  if (compact) {
    return (
      <div className="bg-[#F8FAF9] border border-[#DDE4E0] rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Lock className="w-4 h-4 text-[#0B3B2B] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#0F1F18]">
              {resolvedTitle} · Plano {requiredLabel}
            </p>
            <p className="text-xs text-[#556960] mt-0.5">{resolvedDescription}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onUpgrade(resolvedRequiredPlan)}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>Actualizar para {requiredLabel}</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white border border-[#DDE4E0] rounded-xl p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#F4F6F5] border border-[#DDE4E0] flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5 text-[#0B3B2B]" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#556960]">
              Disponível no Plano {requiredLabel} · Plano actual: {currentLabel}
            </p>
            <h3 className="text-base font-bold text-[#0F1F18]">{resolvedTitle}</h3>
            <p className="text-sm text-[#475850] max-w-2xl leading-relaxed">
              {resolvedDescription}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onUpgrade(resolvedRequiredPlan)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>
            Passar para {requiredLabel} ({formatKz(requiredSpec.monthlyFeeKz)}/mês)
          </span>
          <ArrowUpRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
