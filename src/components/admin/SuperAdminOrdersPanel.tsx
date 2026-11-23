import { RefreshCw } from 'lucide-react';
import { formatKz } from '../../shared/health.ts';
import { ORDER_STATUS_META } from '../../shared/order.ts';
import type { OrderStatusValue } from '../../shared/order.ts';
import type { AdminOrderRecord } from '../../types/admin.ts';

interface SuperAdminOrdersPanelProps {
  orders: AdminOrderRecord[];
  loading: boolean;
  statusFilter: OrderStatusValue | '';
  onStatusFilterChange: (status: OrderStatusValue | '') => void;
  onRefresh: () => void;
}

const FILTER_OPTIONS: Array<{ value: OrderStatusValue | ''; label: string }> = [
  { value: '', label: 'Todos' },
  { value: 'PENDING', label: 'Pendentes' },
  { value: 'CONFIRMED', label: 'Confirmados' },
  { value: 'PREPARING', label: 'Em Preparação' },
  { value: 'READY', label: 'Prontos' },
  { value: 'COMPLETED', label: 'Concluídos' },
  { value: 'CANCELLED', label: 'Cancelados' },
];

export function SuperAdminOrdersPanel({
  orders,
  loading,
  statusFilter,
  onStatusFilterChange,
  onRefresh,
}: SuperAdminOrdersPanelProps) {
  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#E7ECEA] rounded-lg">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value || 'ALL'}
              type="button"
              onClick={() => onStatusFilterChange(opt.value)}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === opt.value
                  ? 'bg-white text-[#0B3B2B] shadow-xs'
                  : 'text-[#475850] hover:text-[#0F1F18]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B3B2B] bg-white border border-[#DDE4E0] hover:bg-[#F4F6F5] rounded-lg cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualizar</span>
        </button>
      </div>

      <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-[#556960]">A carregar pedidos globais...</div>
        ) : orders.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#556960]">
            Nenhum pedido registado com este filtro.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9EEEC] bg-[#F8FAF9] text-xs font-semibold text-[#475850]">
                  <th className="py-3 px-6">Pedido</th>
                  <th className="py-3 px-6">Restaurante</th>
                  <th className="py-3 px-6">Cliente</th>
                  <th className="py-3 px-6">Estado</th>
                  <th className="py-3 px-6 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0] text-sm">
                {orders.map((order) => {
                  const statusMeta = ORDER_STATUS_META[order.status];
                  return (
                    <tr key={order.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3.5 px-6">
                        <p className="font-mono font-bold text-xs text-[#0B3B2B]">{order.orderNumber}</p>
                        <p className="text-xs text-[#556960]">
                          {new Date(order.createdAt).toLocaleString('pt-PT', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </td>
                      <td className="py-3.5 px-6 font-semibold text-[#0F1F18]">
                        {order.restaurant.name}
                      </td>
                      <td className="py-3.5 px-6">
                        <p className="font-medium text-[#0F1F18]">{order.customerName}</p>
                        <p className="text-xs text-[#556960]">
                          {order.items.length} {order.items.length === 1 ? 'item' : 'itens'} · {order.fulfillmentType}
                        </p>
                      </td>
                      <td className="py-3.5 px-6">
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded border ${statusMeta.className}`}>
                          {statusMeta.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-right font-mono font-bold tabular-nums text-[#0F1F18]">
                        {formatKz(order.totalKz)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
