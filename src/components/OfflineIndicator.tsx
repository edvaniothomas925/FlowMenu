import { useState } from 'react';
import { WifiOff, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useOnlineStatus } from '../hooks/usePWAInstall.ts';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const { isOfflineSession } = useAuth();
  const [dismissed, setDismissed] = useState(false);

  if (isOnline || isOfflineSession || dismissed) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-md z-50 bg-[#0F1F18] text-white border border-[#2A3B33] rounded-xl px-4 py-3 shadow-xl flex items-start gap-3"
    >
      <div className="w-8 h-8 rounded-lg bg-[#92400E] text-[#FEF3C7] flex items-center justify-center shrink-0 mt-0.5">
        <WifiOff className="w-4 h-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-white">Sem ligação à internet</p>
        <p className="text-[11px] text-[#CBD5D0] leading-snug">
          Está em modo offline. Os cardápios visitados continuam visíveis; ligue os dados móveis ou Wi-Fi para enviar novos pedidos ou abrir o WhatsApp.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Ocultar aviso offline"
        className="p-1 text-[#CBD5D0] hover:text-white rounded-md cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
