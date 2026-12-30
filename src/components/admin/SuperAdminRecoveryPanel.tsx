import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  ApiError,
  fetchAdminPasswordRecoveries,
  postAdminApprovePasswordRecovery,
  postAdminRejectPasswordRecovery,
} from '../../services/api.ts';
import type {
  AdminPasswordRecoveryRecord,
  AdminPasswordRecoveryStatus,
  ApprovePasswordRecoveryResponse,
} from '../../types/admin.ts';

interface SuperAdminRecoveryPanelProps {
  token: string;
}

const STATUS_LABELS: Record<AdminPasswordRecoveryStatus, string> = {
  PENDING: 'Pendente',
  APPROVED: 'Código emitido',
  REJECTED: 'Rejeitado',
  USED: 'Utilizado',
  INVALIDATED: 'Invalidado',
  EXPIRED: 'Expirado',
};

const STATUS_CLASSES: Record<AdminPasswordRecoveryStatus, string> = {
  PENDING: 'text-[#92400E] bg-[#FEF3C7]',
  APPROVED: 'text-[#166534] bg-[#DCFCE7]',
  REJECTED: 'text-[#991B1B] bg-[#FEE2E2]',
  USED: 'text-[#0B3B2B] bg-[#E7ECEA]',
  INVALIDATED: 'text-[#475850] bg-[#F1F5F9]',
  EXPIRED: 'text-[#556960] bg-[#F1F5F9]',
};

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('pt-AO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SuperAdminRecoveryPanel({ token }: SuperAdminRecoveryPanelProps) {
  const [requests, setRequests] = useState<AdminPasswordRecoveryRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<AdminPasswordRecoveryStatus | ''>('PENDING');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const [approveTarget, setApproveTarget] = useState<AdminPasswordRecoveryRecord | null>(null);
  const [identityConfirmed, setIdentityConfirmed] = useState(false);

  const [rejectTarget, setRejectTarget] = useState<AdminPasswordRecoveryRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [issuedCodeData, setIssuedCodeData] = useState<ApprovePasswordRecoveryResponse | null>(
    null,
  );
  const [copiedCode, setCopiedCode] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetchAdminPasswordRecoveries(token, statusFilter);
      setRequests(res.requests);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar os pedidos de recuperação de acesso.',
      );
    } finally {
      setLoading(false);
    }
  }, [token, statusFilter]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  async function handleConfirmApprove(): Promise<void> {
    if (!approveTarget || !identityConfirmed) return;
    setBusyId(approveTarget.id);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      const res = await postAdminApprovePasswordRecovery(token, approveTarget.id, true);
      setIssuedCodeData(res);
      setCopiedCode(false);
      setApproveTarget(null);
      setIdentityConfirmed(false);
      setFeedbackMessage(res.message);
      await loadRequests();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Erro ao emitir código de verificação.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmReject(): Promise<void> {
    if (!rejectTarget) return;
    setBusyId(rejectTarget.id);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      const res = await postAdminRejectPasswordRecovery(token, rejectTarget.id, rejectReason);
      setRejectTarget(null);
      setRejectReason('');
      setFeedbackMessage(res.message);
      await loadRequests();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Erro ao rejeitar pedido de recuperação.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleCopyCode(): Promise<void> {
    if (!issuedCodeData?.recoveryCode) return;
    try {
      await navigator.clipboard.writeText(issuedCodeData.recoveryCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      setErrorMessage('Não foi possível copiar automaticamente. Seleccione o código manualmente.');
    }
  }

  return (
    <section
      aria-labelledby="admin-recovery-heading"
      className="space-y-4 pt-6 border-t border-[#DDE4E0]"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h2
            id="admin-recovery-heading"
            className="text-base font-bold text-[#0F1F18] flex items-center gap-2"
          >
            <KeyRound className="w-4 h-4 text-[#0B3B2B]" />
            Recuperação de Acesso (Códigos Autorizados)
          </h2>
          <p className="text-xs text-[#556960] mt-1 leading-relaxed max-w-2xl">
            Confirme sempre a identidade do titular por um canal confiável antes de emitir um código temporário de 8 dígitos. O código expira em 10 minutos, só pode ser usado uma vez e é exibido apenas no momento da emissão.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadRequests()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B3B2B] bg-white hover:bg-[#F8FAF9] border border-[#DDE4E0] rounded-lg cursor-pointer self-start disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualizar</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#E7ECEA] rounded-lg w-fit max-w-full">
        {(
          [
            { id: 'PENDING', label: 'Pendentes' },
            { id: 'APPROVED', label: 'Emitidos' },
            { id: 'USED', label: 'Utilizados' },
            { id: 'REJECTED', label: 'Rejeitados' },
            { id: 'EXPIRED', label: 'Expirados' },
            { id: '', label: 'Todos' },
          ] as const
        ).map((item) => (
          <button
            key={item.id || 'ALL'}
            type="button"
            onClick={() => setStatusFilter(item.id)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              statusFilter === item.id
                ? 'bg-white text-[#0B3B2B] shadow-xs'
                : 'text-[#475850] hover:text-[#0F1F18]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="p-3.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-xs font-medium text-[#991B1B]"
        >
          {errorMessage}
        </div>
      )}

      {feedbackMessage && !issuedCodeData && (
        <div
          role="status"
          className="p-3.5 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] text-xs font-medium text-[#166534]"
        >
          {feedbackMessage}
        </div>
      )}

      {issuedCodeData && (
        <div
          role="alertdialog"
          aria-labelledby="issued-code-title"
          className="p-5 rounded-xl border-2 border-[#0B3B2B] bg-[#F0FDF4] space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 id="issued-code-title" className="text-sm font-bold text-[#0B3B2B] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
                Código temporário emitido (exibição única)
              </h3>
              <p className="text-xs text-[#166534] mt-0.5">
                Conta: <strong>{issuedCodeData.email}</strong> · Válido até{' '}
                <strong>{formatDateTime(issuedCodeData.expiresAt)}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setIssuedCodeData(null);
                setCopiedCode(false);
              }}
              className="px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-white hover:bg-[#E7ECEA] border border-[#BBF7D0] rounded-lg cursor-pointer self-start"
            >
              Fechar aviso
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <code
              data-testid="issued-recovery-code"
              className="px-4 py-2.5 text-2xl font-mono font-bold tracking-[0.28em] text-[#0F1F18] bg-white border border-[#86EFAC] rounded-lg select-all"
            >
              {issuedCodeData.recoveryCode}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer"
            >
              {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedCode ? 'Copiado' : 'Copiar código'}</span>
            </button>
          </div>

          <p className="text-[11px] font-medium text-[#166534]">
            Atenção: por segurança, este código não é armazenado em texto simples. Quando fechar este aviso não será possível recuperá-lo — se necessário, terá de emitir um novo código.
          </p>
        </div>
      )}

      {approveTarget && (
        <div className="p-4 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] space-y-3">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs text-[#92400E]">
              <p className="font-bold">
                Emitir código para {approveTarget.user.name} ({approveTarget.user.email})
              </p>
              <p>
                Telefone registado: <strong>{approveTarget.user.phone ?? 'Não indicado'}</strong>
              </p>
            </div>
          </div>

          <label className="flex items-start gap-2 text-xs text-[#0F1F18] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={identityConfirmed}
              onChange={(e) => setIdentityConfirmed(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#0B3B2B]"
            />
            <span>
              Confirmo que validei a identidade do titular através de contacto confiável antes de emitir este código temporário.
            </span>
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!identityConfirmed || busyId === approveTarget.id}
              onClick={() => void handleConfirmApprove()}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer disabled:opacity-50"
            >
              {busyId === approveTarget.id ? 'A emitir...' : 'Confirmar e emitir código'}
            </button>
            <button
              type="button"
              onClick={() => {
                setApproveTarget(null);
                setIdentityConfirmed(false);
              }}
              className="px-3 py-2 text-xs font-semibold text-[#475850] bg-white hover:bg-[#F8FAF9] border border-[#DDE4E0] rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {rejectTarget && (
        <div className="p-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] space-y-3">
          <p className="text-xs font-bold text-[#991B1B]">
            Rejeitar pedido de {rejectTarget.user.name} ({rejectTarget.user.email})
          </p>
          <div className="space-y-1">
            <label htmlFor="admin-reject-reason" className="block text-xs font-medium text-[#7F1D1D]">
              Motivo (opcional)
            </label>
            <input
              id="admin-reject-reason"
              type="text"
              maxLength={240}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Ex.: Identidade não confirmada pelo titular"
              className="w-full px-3 py-2 text-xs bg-white border border-[#FCA5A5] rounded-lg text-[#0F1F18] focus:outline-2 focus:outline-[#DC2626]"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busyId === rejectTarget.id}
              onClick={() => void handleConfirmReject()}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer disabled:opacity-50"
            >
              {busyId === rejectTarget.id ? 'A rejeitar...' : 'Confirmar rejeição'}
            </button>
            <button
              type="button"
              onClick={() => {
                setRejectTarget(null);
                setRejectReason('');
              }}
              className="px-3 py-2 text-xs font-semibold text-[#475850] bg-white hover:bg-[#F8FAF9] border border-[#DDE4E0] rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-[#556960]">A carregar pedidos de recuperação...</div>
        ) : requests.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#556960]">
            Nenhum pedido de recuperação encontrado para o filtro seleccionado.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9EEEC] bg-[#F8FAF9] text-xs font-semibold text-[#475850]">
                  <th className="py-3 px-6">Titular da Conta</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4">Tentativas</th>
                  <th className="py-3 px-4">Solicitado em</th>
                  <th className="py-3 px-4">Expira em</th>
                  <th className="py-3 px-6 text-right">Acção</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0] text-sm">
                {requests.map((item) => {
                  const canManage =
                    item.user.isActive &&
                    (item.status === 'PENDING' || item.status === 'APPROVED');
                  return (
                    <tr key={item.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3.5 px-6">
                        <p className="font-semibold text-[#0F1F18]">{item.user.name}</p>
                        <p className="text-xs text-[#556960]">
                          {item.user.email}
                          {item.user.phone ? ` · ${item.user.phone}` : ''}
                        </p>
                        {item.rejectionReason && (
                          <p className="text-[11px] text-[#991B1B] mt-0.5">
                            Motivo: {item.rejectionReason}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-xs font-semibold ${STATUS_CLASSES[item.status]}`}
                        >
                          {STATUS_LABELS[item.status]}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-[#2A3B33]">
                        {item.attemptsCount}/{item.maxAttempts}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#556960] whitespace-nowrap">
                        {formatDateTime(item.createdAt)}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#556960] whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDateTime(item.expiresAt)}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-right whitespace-nowrap">
                        {canManage ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => {
                                setApproveTarget(item);
                                setIdentityConfirmed(false);
                                setRejectTarget(null);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#166534] bg-[#F0FDF4] hover:bg-[#DCFCE7] rounded-md cursor-pointer disabled:opacity-50"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>{item.status === 'APPROVED' ? 'Reemitir' : 'Aprovar'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => {
                                setRejectTarget(item);
                                setRejectReason('');
                                setApproveTarget(null);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-md cursor-pointer disabled:opacity-50"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Rejeitar</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-[#86978E]">Encerrado</span>
                        )}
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
