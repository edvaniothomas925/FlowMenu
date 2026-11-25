import { useState } from 'react';
import { Printer, X } from 'lucide-react';
import { formatKz } from '../../shared/health.ts';
import { FULFILLMENT_LABELS } from '../../shared/order.ts';
import type { OrderRecord } from '../../types/menu.ts';

interface ThermalReceiptPrintProps {
  order: OrderRecord | null;
  restaurantName: string;
  onClose: () => void;
}

export function ThermalReceiptPrint({
  order,
  restaurantName,
  onClose,
}: ThermalReceiptPrintProps) {
  const [paperWidth, setPaperWidth] = useState<'80mm' | '58mm'>('80mm');

  if (!order) return null;

  const createdAtLabel = new Date(order.createdAt).toLocaleString('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const fulfillmentTitle = order.tableLabel
    ? `MESA ${order.tableLabel}`
    : order.fulfillmentType
      ? FULFILLMENT_LABELS[order.fulfillmentType].toUpperCase()
      : 'BALCÃO';

  const widthClass = paperWidth === '58mm' ? 'w-[54mm] text-[10px]' : 'w-[76mm] text-[11px]';

  const receiptBody = (
    <div
      className={`${widthClass} mx-auto bg-white text-black font-mono leading-snug p-3 border border-dashed border-[#CBD5D0] print:border-0 print:p-0`}
    >
      <div className="text-center space-y-0.5 pb-2 border-b border-dashed border-black/50">
        <p className="font-bold text-xs uppercase tracking-wide">{restaurantName}</p>
        <p className="text-[10px] uppercase">Talão de Pedido</p>
      </div>

      <div className="py-2 space-y-0.5 border-b border-dashed border-black/50">
        <div className="flex items-center justify-between font-bold">
          <span>PEDIDO #{order.orderNumber}</span>
          <span>{fulfillmentTitle}</span>
        </div>
        <p>Data: {createdAtLabel}</p>
        <p>Cliente: {order.customerName}</p>
        {order.customerPhone && <p>Tel: {order.customerPhone}</p>}
        {order.deliveryAddress && order.fulfillmentType !== 'MESA' && (
          <p className="break-words">Local: {order.deliveryAddress}</p>
        )}
      </div>

      <div className="py-2 space-y-1.5 border-b border-dashed border-black/50">
        {order.items.map((item) => (
          <div key={item.id} className="space-y-0.5">
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold">
                {item.quantity}x {item.productName}
              </span>
              <span className="shrink-0 tabular-nums">{formatKz(item.subtotalKz)}</span>
            </div>
            {item.selectedOptionsSummary && (
              <p className="pl-3 text-[10px] text-black/80">+ {item.selectedOptionsSummary}</p>
            )}
          </div>
        ))}
      </div>

      <div className="py-2 space-y-1 border-b border-dashed border-black/50">
        {order.deliveryFeeKz && order.deliveryFeeKz > 0 ? (
          <div className="flex items-center justify-between">
            <span>Taxa entrega</span>
            <span className="tabular-nums">{formatKz(order.deliveryFeeKz)}</span>
          </div>
        ) : null}
        <div className="flex items-center justify-between font-bold text-xs">
          <span>TOTAL</span>
          <span className="tabular-nums">{formatKz(order.totalKz)}</span>
        </div>
      </div>

      {order.notes && (
        <div className="py-2 border-b border-dashed border-black/50">
          <p className="font-bold">OBS:</p>
          <p className="break-words">{order.notes}</p>
        </div>
      )}

      <div className="pt-2 text-center text-[10px]">
        <p>Obrigado pela preferência!</p>
        <p>FlowMenu Angola</p>
      </div>
    </div>
  );

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="thermal-receipt-title"
        className="print:hidden fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
      >
        <div className="w-full max-w-md bg-white border border-[#DDE4E0] rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[90dvh]">
          <div className="px-5 py-3.5 border-b border-[#E9EEEC] flex items-center justify-between gap-3 bg-[#F8FAF9]">
            <div>
              <h3 id="thermal-receipt-title" className="text-sm font-bold text-[#0F1F18]">
                Talão Térmico · Pedido #{order.orderNumber}
              </h3>
              <p className="text-[11px] text-[#556960]">
                Formato optimizado para impressoras térmicas 80mm e 58mm.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar pré-visualização do talão"
              className="p-1.5 rounded-lg text-[#556960] hover:bg-[#E7ECEA] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-5 py-2.5 border-b border-[#EEF2F0] flex items-center justify-between gap-2 bg-white">
            <span className="text-xs font-semibold text-[#475850]">Largura do rolo:</span>
            <div className="inline-flex items-center gap-1 p-0.5 bg-[#E7ECEA] rounded-lg">
              {(['80mm', '58mm'] as const).map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => setPaperWidth(size)}
                  className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-md cursor-pointer ${
                    paperWidth === size
                      ? 'bg-white text-[#0B3B2B]'
                      : 'text-[#475850] hover:text-[#0F1F18]'
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-5 bg-[#F4F6F5]">{receiptBody}</div>

          <div className="px-5 py-3.5 border-t border-[#E9EEEC] flex items-center justify-end gap-2.5 bg-white">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[#2A3B33] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-lg cursor-pointer"
            >
              Fechar
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimir Agora</span>
            </button>
          </div>
        </div>
      </div>

      <div className="hidden print:block">{receiptBody}</div>
    </>
  );
}
