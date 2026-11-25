import { CheckCircle2, Clock, MessageCircle, Printer, Utensils } from 'lucide-react';
import { formatKz } from '../../shared/health.ts';
import {
  buildWhatsappClickToChatUrl,
  formatCustomerStatusWhatsappMessage,
  FULFILLMENT_LABELS,
} from '../../shared/order.ts';
import type { OrderStatusValue } from '../../shared/order.ts';
import type { OrderRecord } from '../../types/menu.ts';

interface KitchenBoardViewProps {
  orders: OrderRecord[];
  restaurantName: string;
  busyAction: boolean;
  onUpdateOrderStatus: (orderId: string, status: OrderStatusValue) => Promise<void>;
  onPrintReceipt: (order: OrderRecord) => void;
}

interface KdsColumnConfig {
  key: 'new' | 'preparing' | 'ready';
  title: string;
  badgeClass: string;
  emptyText: string;
  statuses: ReadonlyArray<OrderStatusValue>;
}

const KDS_COLUMNS: ReadonlyArray<KdsColumnConfig> = [
  {
    key: 'new',
    title: 'Novos',
    badgeClass: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
    emptyText: 'Sem novos pedidos em fila.',
    statuses: ['PENDING'],
  },
  {
    key: 'preparing',
    title: 'A Preparar',
    badgeClass: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
    emptyText: 'Nenhum prato em preparação.',
    statuses: ['CONFIRMED', 'PREPARING'],
  },
  {
    key: 'ready',
    title: 'Prontos',
    badgeClass: 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]',
    emptyText: 'Sem pedidos prontos para entrega/mesa.',
    statuses: ['READY'],
  },
];

function formatElapsedMinutes(createdAt: string): { label: string; isUrgent: boolean } {
  const diffMs = Math.max(0, Date.now() - new Date(createdAt).getTime());
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return { label: 'Agora', isUrgent: false };
  return { label: `há ${minutes} min`, isUrgent: minutes >= 15 };
}

function getNextKdsAction(status: OrderStatusValue): {
  nextStatus: OrderStatusValue;
  label: string;
  btnClass: string;
} | null {
  if (status === 'PENDING') {
    return {
      nextStatus: 'PREPARING',
      label: 'Iniciar Preparo',
      btnClass: 'bg-[#0B3B2B] hover:bg-[#104E3A] text-white',
    };
  }
  if (status === 'CONFIRMED' || status === 'PREPARING') {
    return {
      nextStatus: 'READY',
      label: 'Marcar Pronto',
      btnClass: 'bg-[#16A34A] hover:bg-[#15803D] text-white',
    };
  }
  if (status === 'READY') {
    return {
      nextStatus: 'COMPLETED',
      label: 'Concluir',
      btnClass: 'bg-[#0F1F18] hover:bg-[#2A3B33] text-white',
    };
  }
  return null;
}

export function KitchenBoardView({
  orders,
  restaurantName,
  busyAction,
  onUpdateOrderStatus,
  onPrintReceipt,
}: KitchenBoardViewProps) {
  return (
    <div data-testid="kds-kitchen-board" className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
      {KDS_COLUMNS.map((col) => {
        const colOrders = orders.filter((order) => col.statuses.includes(order.status));
        return (
          <div
            key={col.key}
            className="bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl p-3.5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E9EEEC]">
              <h3 className="text-sm font-extrabold text-[#0F1F18] flex items-center gap-2">
                <span>{col.title}</span>
              </h3>
              <span
                className={`text-xs font-mono font-bold tabular-nums px-2 py-0.5 rounded border ${col.badgeClass}`}
              >
                {colOrders.length}
              </span>
            </div>

            {colOrders.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#556960]">{col.emptyText}</p>
            ) : (
              <div className="space-y-3">
                {colOrders.map((order) => {
                  const elapsed = formatElapsedMinutes(order.createdAt);
                  const nextAction = getNextKdsAction(order.status);
                  const fulfillmentText = order.tableLabel
                    ? `Mesa ${order.tableLabel}`
                    : order.fulfillmentType
                      ? FULFILLMENT_LABELS[order.fulfillmentType]
                      : 'Balcão';
                  const customerWhatsappUrl = buildWhatsappClickToChatUrl(
                    order.customerPhone,
                    formatCustomerStatusWhatsappMessage({
                      restaurantName,
                      orderNumber: order.orderNumber,
                      customerName: order.customerName,
                      status: order.status,
                    }),
                  );

                  return (
                    <article
                      key={order.id}
                      className={`bg-white border rounded-xl p-4 space-y-3 shadow-2xs ${
                        elapsed.isUrgent && col.key !== 'ready'
                          ? 'border-[#F59E0B]'
                          : 'border-[#DDE4E0]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-base font-extrabold text-[#0F1F18]">
                              #{order.orderNumber}
                            </span>
                            <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-bold px-2 py-0.5 rounded bg-[#0B3B2B] text-white">
                              <Utensils className="w-3 h-3" />
                              <span>{fulfillmentText}</span>
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-[#2A3B33] truncate">
                            {order.customerName}
                            {order.customerPhone ? ` · ${order.customerPhone}` : ''}
                          </p>
                        </div>

                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-mono font-bold tabular-nums shrink-0 ${
                            elapsed.isUrgent && col.key !== 'ready'
                              ? 'text-[#B45309]'
                              : 'text-[#556960]'
                          }`}
                        >
                          <Clock className="w-3 h-3" />
                          <span>{elapsed.label}</span>
                        </span>
                      </div>

                      <ul className="divide-y divide-[#EEF2F0] border-t border-b border-[#EEF2F0] py-1">
                        {order.items.map((item) => (
                          <li key={item.id} className="py-1.5 text-sm">
                            <p className="font-bold text-[#0F1F18]">
                              <span className="font-mono text-[#0B3B2B] mr-1.5">
                                {item.quantity}x
                              </span>
                              {item.productName}
                            </p>
                            {item.selectedOptionsSummary && (
                              <p className="text-xs font-medium text-[#B45309] pl-6">
                                + {item.selectedOptionsSummary}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>

                      {order.notes && (
                        <p className="text-xs font-medium text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-2.5 py-2">
                          Obs: {order.notes}
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-2 text-xs text-[#556960]">
                        <span className="font-mono font-bold text-[#0B3B2B]">
                          {formatKz(order.totalKz)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onPrintReceipt(order)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Talão</span>
                          </button>
                          {customerWhatsappUrl && (
                            <a
                              href={customerWhatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Avisar ${order.customerName} no WhatsApp`}
                              className="inline-flex items-center justify-center p-1.5 text-[#166534] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-lg"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </div>

                      {nextAction && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void onUpdateOrderStatus(order.id, nextAction.nextStatus)}
                          className={`w-full py-2 px-3 text-xs font-bold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors ${nextAction.btnClass}`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{nextAction.label}</span>
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
