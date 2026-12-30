import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Eye, EyeOff, KeyRound, Lock, ShieldCheck, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { OFFLINE_PIN_REGEX } from '../services/offlineAuthVault.ts';
import type { OfflineOperationalSnapshot } from '../services/offlineAuthVault.ts';

interface OfflineAccessCardProps {
  snapshotProvider?: () => Partial<OfflineOperationalSnapshot>;
  compact?: boolean;
}

export function OfflineAccessCard({ snapshotProvider, compact = false }: OfflineAccessCardProps) {
  const navigate = useNavigate();
  const {
    token,
    isOfflineSession,
    offlineVaultSummary,
    enableOfflineAccess,
    disableOfflineAccess,
    lockOfflineSession,
  } = useAuth();

  const [formOpen, setFormOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const isEnrolled = Boolean(offlineVaultSummary && !offlineVaultSummary.isExpired);

  const expiresLabel = offlineVaultSummary
    ? new Date(offlineVaultSummary.expiresAt).toLocaleDateString('pt-PT', {
        day: '2-digit',
        month: 'short',
      })
    : null;

  async function handleSavePin(event: FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);
    setFeedback(null);

    const cleanPin = pin.trim();
    if (!OFFLINE_PIN_REGEX.test(cleanPin)) {
      setError('O PIN offline deve conter entre 4 e 6 dígitos numéricos.');
      return;
    }
    if (cleanPin !== confirmPin.trim()) {
      setError('Os dois campos do PIN não coincidem.');
      return;
    }

    setBusy(true);
    try {
      const snapshot = snapshotProvider ? snapshotProvider() : undefined;
      await enableOfflineAccess(cleanPin, snapshot);
      setPin('');
      setConfirmPin('');
      setFormOpen(false);
      setFeedback(
        'Acesso rápido offline activado neste dispositivo com cofre encriptado (válido por 7 dias).',
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível activar o acesso offline neste dispositivo.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(): Promise<void> {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await disableOfflineAccess();
      setFeedback('Acesso offline removido deste dispositivo.');
    } finally {
      setBusy(false);
    }
  }

  function handleLockNow(): void {
    lockOfflineSession();
    navigate('/entrar?offline=1', { replace: true });
  }

  return (
    <section
      aria-labelledby="heading-offline-access"
      data-testid="offline-access-card"
      className={`bg-white border border-[#DDE4E0] rounded-2xl ${compact ? 'p-5' : 'p-6'} space-y-4`}
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] text-[#0B3B2B] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="heading-offline-access" className="text-sm font-bold text-[#0F1F18]">
                Acesso Rápido Offline (PIN do Dispositivo)
              </h2>
              {isEnrolled && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Activo até {expiresLabel}</span>
                </span>
              )}
            </div>
            <p className="text-xs text-[#556960] leading-relaxed">
              Guarda um cofre encriptado localmente neste aparelho (sem guardar palavras-passe ou tokens) para desbloquear em segundos com um PIN de 4 a 6 dígitos mesmo sem internet.
            </p>
          </div>
        </div>

        {!formOpen && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isEnrolled && (
              <>
                <button
                  type="button"
                  onClick={handleLockNow}
                  data-testid="lock-offline-session-btn"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Bloquear com PIN</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRemove()}
                  data-testid="disable-offline-access-btn"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remover</span>
                </button>
              </>
            )}

            {token && !isOfflineSession && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setFeedback(null);
                  setFormOpen(true);
                }}
                data-testid="configure-offline-pin-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{isEnrolled ? 'Alterar PIN Offline' : 'Activar Acesso Offline'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className="p-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs font-semibold text-[#166534]"
        >
          {feedback}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#991B1B]"
        >
          {error}
        </div>
      )}

      {formOpen && token && !isOfflineSession && (
        <form
          onSubmit={(e) => void handleSavePin(e)}
          className="bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="offline-enroll-pin" className="block text-xs font-semibold text-[#2A3B33]">
                Novo PIN Offline (4 a 6 dígitos)
              </label>
              <div className="relative">
                <input
                  id="offline-enroll-pin"
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="[0-9]{4,6}"
                  maxLength={6}
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Ex.: 4826"
                  className="w-full px-3 pr-9 py-2 text-sm font-mono tracking-widest bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((prev) => !prev)}
                  aria-label={showPin ? 'Ocultar PIN' : 'Mostrar PIN'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#556960] hover:text-[#0F1F18] cursor-pointer"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="offline-enroll-pin-confirm"
                className="block text-xs font-semibold text-[#2A3B33]"
              >
                Confirmar PIN Offline
              </label>
              <input
                id="offline-enroll-pin-confirm"
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                pattern="[0-9]{4,6}"
                maxLength={6}
                required
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Repita o PIN"
                className="w-full px-3 py-2 text-sm font-mono tracking-widest bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
              />
            </div>
          </div>

          <p className="text-[11px] text-[#556960]">
            Após 10 tentativas erradas seguidas ou 7 dias sem ligação à internet, o cofre é apagado automaticamente por segurança.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={busy}
              data-testid="save-offline-pin-btn"
              className="px-4 py-2 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg cursor-pointer disabled:opacity-60"
            >
              {busy ? 'A encriptar...' : 'Guardar PIN Offline'}
            </button>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setPin('');
                setConfirmPin('');
                setError(null);
              }}
              className="px-3 py-2 text-xs font-semibold text-[#556960] hover:text-[#0F1F18] cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
