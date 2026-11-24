import {
  ArrowRight,
  Award,
  Bell,
  BellRing,
  CheckCircle2,
  CreditCard,
  ShoppingBag,
  Star,
  Users,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.tsx';
import { NOTIFICATION_CATEGORY_META } from '../shared/notifications.ts';
import type { NotificationCategory, NotificationTone } from '../shared/notifications.ts';
import { ORDER_STATUS_META } from '../shared/order.ts';

const TONE_CLASSES: Record<
  NotificationTone,
  { border: string; iconBox: string; kicker: string }
> = {
  urgent: {
    border: 'border-[#D97706]',
    iconBox: 'bg-[#FEF3C7] text-[#B45309]',
    kicker: 'text-[#B45309]',
  },
  warning: {
    border: 'border-[#D97706]',
    iconBox: 'bg-[#FEF3C7] text-[#B45309]',
    kicker: 'text-[#B45309]',
  },
  success: {
    border: 'border-[#16A34A]',
    iconBox: 'bg-[#DCFCE7] text-[#15803D]',
    kicker: 'text-[#15803D]',
  },
  info: {
    border: 'border-[#0B3B2B]',
    iconBox: 'bg-[#E6F4EE] text-[#0B3B2B]',
    kicker: 'text-[#0B3B2B]',
  },
};

function CategoryIcon({ category }: { category: NotificationCategory }) {
  switch (category) {
    case 'TABLE_CALL':
      return <BellRing className="w-4 h-4" />;
    case 'TABLE_CALL_RESOLVED':
      return <CheckCircle2 className="w-4 h-4" />;
    case 'NEW_ORDER':
      return <ShoppingBag className="w-4 h-4" />;
    case 'NEW_REVIEW':
      return <Star className="w-4 h-4" />;
    case 'LOYALTY_REWARD':
      return <Award className="w-4 h-4" />;
    case 'SUBSCRIPTION_ALERT':
    case 'RENEWAL_SUBMITTED':
      return <CreditCard className="w-4 h-4" />;
    case 'TEAM_ACCESS':
      return <Users className="w-4 h-4" />;
    case 'ORDER_STATUS':
    default:
      return <Bell className="w-4 h-4" />;
  }
}

export function OrderAlertBanner() {
  const { latestAlert, dismissLatestAlert, markNotificationsRead } = useAuth();

  if (!latestAlert) {
    return null;
  }

  const categoryMeta =
    NOTIFICATION_CATEGORY_META[latestAlert.category] ?? NOTIFICATION_CATEGORY_META.ORDER_STATUS;
  const toneStyle = TONE_CLASSES[categoryMeta.tone];
  const orderStatusMeta = latestAlert.status ? ORDER_STATUS_META[latestAlert.status] : null;
  const targetPath = latestAlert.actionPath || '/meus-pedidos';

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="live-notification-banner"
      className={`fixed bottom-4 right-4 z-50 w-[calc(100%-2rem)] max-w-sm bg-white border-2 ${toneStyle.border} rounded-2xl shadow-lg p-4 space-y-2.5`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl ${toneStyle.iconBox} flex items-center justify-center shrink-0`}
          >
            <CategoryIcon category={latestAlert.category} />
          </div>
          <div className="min-w-0 space-y-0.5">
            <p className={`text-xs font-semibold uppercase tracking-wide ${toneStyle.kicker}`}>
              {categoryMeta.label}
              {orderStatusMeta ? ` · ${orderStatusMeta.label}` : ''}
            </p>
            <p className="text-sm font-bold text-[#0F1F18] leading-snug">{latestAlert.title}</p>
            <p className="text-xs text-[#475850] leading-relaxed">{latestAlert.message}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={dismissLatestAlert}
          aria-label="Fechar alerta"
          className="p-1 rounded-lg text-[#556960] hover:bg-[#F4F6F5] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#EEF2F0]">
        <button
          type="button"
          onClick={() => void markNotificationsRead(latestAlert.id)}
          className="text-xs font-medium text-[#556960] hover:text-[#0F1F18] cursor-pointer"
        >
          Marcar como lida
        </button>
        <Link
          to={targetPath}
          onClick={() => void markNotificationsRead(latestAlert.id)}
          className="inline-flex items-center gap-1 text-xs font-bold text-[#0B3B2B] hover:text-[#16A34A]"
        >
          <span>{categoryMeta.defaultActionLabel}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    </div>
  );
}
