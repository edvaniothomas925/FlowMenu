import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { COMMERCIAL_PLANS, PHASE1_MODELS, formatKz } from '../shared/health.ts';
import type { CommercialPlanSpec, SchemaModelSummary } from '../shared/health.ts';

interface DatabaseSchemaSectionProps {
  models?: readonly SchemaModelSummary[];
  plans?: readonly CommercialPlanSpec[];
}

type ScopeFilter = 'all' | 'tenant' | 'global';

export function DatabaseSchemaSection({
  models = PHASE1_MODELS,
  plans = COMMERCIAL_PLANS,
}: DatabaseSchemaSectionProps) {
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const filteredModels = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return models.filter((model) => {
      if (scopeFilter === 'tenant' && !model.tenantScoped) return false;
      if (scopeFilter === 'global' && model.tenantScoped) return false;
      if (!query) return true;
      return (
        model.name.toLowerCase().includes(query) ||
        model.table.toLowerCase().includes(query) ||
        model.purpose.toLowerCase().includes(query)
      );
    });
  }, [models, scopeFilter, searchTerm]);

  return (
    <section id="modelos" aria-labelledby="heading-modelos" className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#556960]">PostgreSQL · Prisma ORM</p>
          <h2 id="heading-modelos" className="mt-1 text-2xl sm:text-3xl font-bold text-[#0F1F18] tracking-tight">
            Modelo de Dados Multi-Tenant
          </h2>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative">
            <label htmlFor="schema-search" className="sr-only">
              Pesquisar modelos Prisma
            </label>
            <Search className="w-4 h-4 text-[#556960] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="schema-search"
              type="search"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Pesquisar modelo ou tabela..."
              className="w-full sm:w-64 pl-9 pr-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#788A81] focus:outline-2 focus:outline-[#16A34A]"
            />
          </div>

          <div
            role="group"
            aria-label="Filtrar por isolamento"
            className="inline-flex items-center gap-1 p-1 bg-[#E7ECEA] rounded-lg"
          >
            <button
              type="button"
              onClick={() => setScopeFilter('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scopeFilter === 'all'
                  ? 'bg-white text-[#0B3B2B] shadow-xs'
                  : 'text-[#475850] hover:text-[#0F1F18]'
              }`}
            >
              Todos ({models.length})
            </button>
            <button
              type="button"
              onClick={() => setScopeFilter('tenant')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scopeFilter === 'tenant'
                  ? 'bg-white text-[#0B3B2B] shadow-xs'
                  : 'text-[#475850] hover:text-[#0F1F18]'
              }`}
            >
              Por restaurante
            </button>
            <button
              type="button"
              onClick={() => setScopeFilter('global')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scopeFilter === 'global'
                  ? 'bg-white text-[#0B3B2B] shadow-xs'
                  : 'text-[#475850] hover:text-[#0F1F18]'
              }`}
            >
              Globais / Linha
            </button>
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
        {filteredModels.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-semibold text-[#0F1F18]">Nenhum modelo encontrado</p>
            <p className="mt-1 text-xs text-[#556960]">
              Limpe a pesquisa ou seleccione outro filtro para visualizar os modelos Prisma.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setScopeFilter('all');
              }}
              className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B2B] rounded-lg hover:bg-[#104E3A] cursor-pointer"
            >
              Repor filtros
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9EEEC] bg-[#F8FAF9] text-xs font-semibold text-[#475850]">
                  <th className="py-3 px-6">Modelo Prisma</th>
                  <th className="py-3 px-6">Tabela PostgreSQL</th>
                  <th className="py-3 px-6">Isolamento</th>
                  <th className="py-3 px-6">Responsabilidade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0] text-sm">
                {filteredModels.map((model) => (
                  <tr key={model.name} className="hover:bg-[#F8FAF9] transition-colors">
                    <td className="py-3 px-6 font-semibold text-[#0F1F18] whitespace-nowrap">
                      {model.name}
                    </td>
                    <td className="py-3 px-6 font-mono text-xs text-[#0B3B2B] whitespace-nowrap">
                      {model.table}
                    </td>
                    <td className="py-3 px-6 text-xs text-[#475850] whitespace-nowrap">
                      {model.tenantScoped ? 'restaurant_id' : 'Global / Relacional'}
                    </td>
                    <td className="py-3 px-6 text-[#475850]">{model.purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-lg font-bold text-[#0F1F18]">Estrutura Comercial Prevista (Mercado Angolano)</h3>
          <p className="text-xs text-[#556960]">Valores de referência em Kwanzas (AOA) · Gestão de cobrança na Fase 5</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {plans.map((plan) => (
            <div key={plan.id} className="bg-white border border-[#DDE4E0] rounded-xl p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-baseline justify-between gap-4">
                  <h4 className="text-base font-bold text-[#0B3B2B]">{plan.name}</h4>
                  <span className="text-xs font-mono text-[#556960]">{plan.id}</span>
                </div>
                <p className="mt-1 text-xs text-[#475850]">{plan.audience}</p>

                <div className="mt-4 pt-4 border-t border-[#E9EEEC] space-y-1">
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="text-[#556960]">Configuração inicial</span>
                    <span className="font-mono font-semibold text-[#0F1F18] tabular-nums">
                      {formatKz(plan.setupFeeKz)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="text-[#556960]">Mensalidade</span>
                    <span className="font-mono font-bold text-[#16A34A] tabular-nums">
                      {formatKz(plan.monthlyFeeKz)}/mês
                    </span>
                  </div>
                </div>
              </div>

              <ul className="mt-4 pt-4 border-t border-[#E9EEEC] space-y-1.5 text-xs text-[#2A3B33]">
                {plan.features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
