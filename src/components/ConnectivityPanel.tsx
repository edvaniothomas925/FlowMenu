import { AlertTriangle, CheckCircle2, Database, RefreshCw, Server } from 'lucide-react';
import { formatLatencyMs } from '../shared/health.ts';
import type { HealthApiResponse } from '../types/system.ts';

interface ConnectivityPanelProps {
  health: HealthApiResponse | null;
  loading: boolean;
  errorMessage: string | null;
  lastCheckedLabel: string | null;
  onRefresh: () => void;
}

export function ConnectivityPanel({
  health,
  loading,
  errorMessage,
  lastCheckedLabel,
  onRefresh,
}: ConnectivityPanelProps) {
  const dbState = health?.database.state ?? 'unconfigured';

  const statusVisual = (() => {
    if (errorMessage) {
      return {
        label: 'API indisponível',
        tone: 'text-[#DC2626]',
        Icon: AlertTriangle,
      };
    }
    if (!health) {
      return {
        label: 'A verificar serviços',
        tone: 'text-[#475850]',
        Icon: RefreshCw,
      };
    }
    if (dbState === 'connected' && health.database.schemaReady) {
      return {
        label: 'Ligação completa operacional',
        tone: 'text-[#16A34A]',
        Icon: CheckCircle2,
      };
    }
    if (dbState === 'connected') {
      return {
        label: 'PostgreSQL ligado · migração pendente',
        tone: 'text-[#D97706]',
        Icon: AlertTriangle,
      };
    }
    if (dbState === 'unconfigured') {
      return {
        label: 'API activa · PostgreSQL por configurar',
        tone: 'text-[#D97706]',
        Icon: AlertTriangle,
      };
    }
    return {
      label: 'API activa · erro de ligação ao PostgreSQL',
      tone: 'text-[#DC2626]',
      Icon: AlertTriangle,
    };
  })();

  const StatusIcon = statusVisual.Icon;

  return (
    <section
      id="conectividade"
      aria-labelledby="heading-conectividade"
      className="bg-white border border-[#DDE4E0] rounded-xl p-6 sm:p-8"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-[#E9EEEC]">
        <div>
          <p className="text-xs font-medium text-[#556960]">Verificação em tempo real</p>
          <h2 id="heading-conectividade" className="mt-1 text-xl font-bold text-[#0F1F18]">
            Comunicação Frontend, Express e PostgreSQL
          </h2>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A34A]"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'A verificar...' : 'Executar Diagnóstico'}</span>
        </button>
      </div>

      {errorMessage ? (
        <div className="mt-6 p-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-sm text-[#991B1B]">
          <p className="font-semibold">Não foi possível contactar a API Express</p>
          <p className="mt-1">{errorMessage}</p>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className={`inline-flex items-center gap-2 text-sm font-semibold ${statusVisual.tone}`}>
              <StatusIcon className="w-4 h-4 shrink-0" />
              <span>{statusVisual.label}</span>
            </div>
            {lastCheckedLabel && (
              <p className="text-xs text-[#556960] font-mono tabular-nums">
                Última verificação: {lastCheckedLabel}
              </p>
            )}
          </div>

          {loading && !health ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4" aria-busy="true">
              <div className="h-24 rounded-lg bg-[#F4F6F5] animate-pulse" />
              <div className="h-24 rounded-lg bg-[#F4F6F5] animate-pulse" />
              <div className="h-24 rounded-lg bg-[#F4F6F5] animate-pulse" />
            </div>
          ) : health ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E9EEEC] border-y border-[#E9EEEC]">
                <div className="py-4 md:pr-6">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#556960]">
                    <Server className="w-3.5 h-3.5 text-[#0B3B2B]" />
                    <span>API Express (GET /api/health)</span>
                  </div>
                  <p className="mt-2 text-base font-bold text-[#0F1F18]">
                    {health.apiReady ? 'Operacional' : 'Inactiva'}
                  </p>
                  <p className="mt-1 text-xs text-[#556960] font-mono tabular-nums">
                    Node {health.runtime.nodeVersion} · {health.runtime.environment}
                  </p>
                </div>

                <div className="py-4 md:px-6">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#556960]">
                    <Database className="w-3.5 h-3.5 text-[#0B3B2B]" />
                    <span>Ligação PostgreSQL (Prisma)</span>
                  </div>
                  <p className="mt-2 text-base font-bold text-[#0F1F18]">
                    {health.database.state === 'connected'
                      ? 'Ligada'
                      : health.database.state === 'unconfigured'
                        ? 'Por configurar'
                        : 'Erro de ligação'}
                  </p>
                  <p className="mt-1 text-xs text-[#556960] font-mono tabular-nums">
                    Latência: {formatLatencyMs(health.database.latencyMs)}
                  </p>
                </div>

                <div className="py-4 md:pl-6">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#556960]">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#0B3B2B]" />
                    <span>Schema Multi-Tenant</span>
                  </div>
                  <p className="mt-2 text-base font-bold text-[#0F1F18] tabular-nums">
                    {health.database.tableCount} / {health.database.expectedTableCount ?? 12} tabelas
                  </p>
                  <p className="mt-1 text-xs text-[#556960]">
                    {health.database.schemaReady ? 'Schema sincronizado' : 'Migração necessária'}
                  </p>
                </div>
              </div>

              <div className="pt-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="text-sm text-[#2A3B33]">
                  <p className="font-semibold text-[#0F1F18]">{health.summary.headline}</p>
                  <p className="mt-0.5 text-[#556960]">{health.database.message}</p>
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}
    </section>
  );
}
