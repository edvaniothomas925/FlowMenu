import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, RefreshCw, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useOnlineStatus } from '../hooks/usePWAInstall.ts';

export function OfflineSessionBanner() {
  const navigate = useNavigate();
  const isOnline = useOnlineStatus();
  const {
    isOfflineSession,
    offlineSnapshot,
    offlineVaultSummary,
    syncOfflineToOnline,
    lockOfflineSession,
  } = useAuth();
  const [syncing, setSyncing] = useState(false);

  if (!isOfflineSession) {
    return null;
  }

  const capturedLabel = offlineSnapshot?.capturedAt
    ? new Date(offlineSnapshot.capturedAt).toLocaleString('pt-PT', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const expiresLabel = offlineVaultSummary?.expiresAt
    ? new Date(offlineVaultSummary.expiresAt).toLocaleDateString('pt-PT', {
        day: '2-digit',
        month: 'short',
      })
    : null;

  async function handleSync(): Promise<void> {
    setSyncing(true);
    try {
      const outcome = await syncOfflineToOnline();
      if (outcome === 'reauth_required') {
        navigate('/entrar', { replace: true });
      }
    } finally {
      setSyncing(false);
    }
  }

  function handleLock(): void {
    lockOfflineSession();
    navigate('/entrar?offline=1', { replace: true });
  }

  return (
    <div
      role="status"
      data-testid="offline-session-banner"
      className="bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-[#FEF3C7] text-[#B45309] flex items-center justify-center shrink-0">
          <WifiOff className="w-4 h-4" />
        </div>
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-bold text-[#78350F]">
            Sessão Offline Verificada · Modo de Consulta
          </p>
          <p className="text-xs text-[#92400E] leading-snug">
            Acedeu com PIN encriptado neste dispositivo.{' '}
            {capturedLabel ? `Última sincronização em ${capturedLabel}. ` : ''}
            {expiresLabel ? `Acesso offline válido até ${expiresLabel}. ` : ''}
            Ligue a internet para guardar alterações no servidor.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          disabled={!isOnline || syncing}
          onClick={() => void handleSync()}
          data-testid="sync-offline-session-btn"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] disabled:opacity-50 rounded-lg cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? 'A sincronizar...' : isOnline ? 'Sincronizar Online' : 'Sem rede'}</span>
        </button>
        <button
          type="button"
          onClick={handleLock}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#78350F] bg-white hover:bg-[#FEF3C7] border border-[#FDE68A] rounded-lg cursor-pointer"
        >
          <Lock className="w-3.5 h-3.5" />
          <span>Bloquear</span>
        </button>
      </div>
    </div>
  );
}
