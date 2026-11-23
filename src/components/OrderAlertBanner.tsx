import { Bell, ArrowRight, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.tsx';
import { ORDER_STATUS_META } from '../shared/order.ts';

export function OrderAlertBanner() {
  const { latestAlert, dismissLatestAlert, markNotificationsRead } = useAuth();

  if (!latestAlert) {
    return null;
  }

  const meta = ORDER_STATUS_META[latestAlert.status];

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 w-[calc(100%-2rem)] max-w-sm bg-white border-2 border-[#16A34A] rounded-2xl shadow-lg p-4 space-y-2.5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#DCFCE7] text-[#16A34A] flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#16A34A]">
              Actualização do Pedido · {meta.label}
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
          to="/meus-pedidos"
          onClick={() => void markNotificationsRead(latestAlert.id)}
          className="inline-flex items-center gap-1 text-xs font-bold text-[#0B3B2B] hover:text-[#16A34A]"
        >
          <span>Ver os meus pedidos</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    </div>
  );
}
