import { FolderTree, Layers, ShieldCheck } from 'lucide-react';
import type { ArchitectureMetaResponse } from '../types/system.ts';

interface ArchitectureSectionProps {
  meta: ArchitectureMetaResponse | null;
}

const FOLDER_STRUCTURE = [
  { path: 'server.ts', detail: 'Ponto de entrada full-stack (Express + Vite middlewares)' },
  { path: 'prisma/schema.prisma', detail: 'Modelos PostgreSQL multi-tenant com UUID e Decimal(12,2)' },
  { path: 'src/server/app.ts', detail: 'Configuração de CORS, cabeçalhos de segurança e rotas REST' },
  { path: 'src/server/config/env.ts', detail: 'Validação segura das variáveis de ambiente no servidor' },
  { path: 'src/server/db/prisma.ts', detail: 'Singleton PrismaClient e sonda de saúde PostgreSQL' },
  { path: 'src/server/routes/health.routes.ts', detail: 'Endpoints /api/health, /api/health/db e /api/meta/architecture' },
  { path: 'src/shared/health.ts', detail: 'Lógica pura partilhada e formatação monetária em Kz' },
  { path: 'src/services/api.ts', detail: 'Cliente HTTP tipado para comunicação com a API Express' },
] as const;

export function ArchitectureSection({ meta }: ArchitectureSectionProps) {
  const stack = meta?.stack ?? {
    frontend: ['React 19', 'TypeScript', 'Vite', 'Tailwind CSS', 'React Router', 'Lucide React'],
    backend: ['Node.js', 'Express', 'TypeScript', 'Zod', 'API REST'],
    database: ['PostgreSQL (Neon)', 'Prisma ORM', 'Multi-Tenant (restaurant_id)'],
  };

  return (
    <section id="arquitectura" aria-labelledby="heading-arquitectura" className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#556960]">Fase 1 · Fundação Técnica</p>
          <h2 id="heading-arquitectura" className="mt-1 text-2xl sm:text-3xl font-bold text-[#0F1F18] tracking-tight">
            Arquitectura Modular e Estrutura do Projecto
          </h2>
        </div>
        <p className="text-sm text-[#475850] max-w-md">
          Monólito modular preparado para Vercel e Neon PostgreSQL, partilhando a mesma infraestrutura para os modelos Serviço Personalizado e SaaS.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-[#DDE4E0] rounded-xl p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0B3B2B]">
            <Layers className="w-4 h-4" />
            <span>Camada Frontend</span>
          </div>
          <p className="mt-2 text-sm text-[#475850]">
            Interface mobile-first em React e TypeScript para painel administrativo, Super Admin e cardápio público.
          </p>
          <ul className="mt-4 pt-4 border-t border-[#E9EEEC] space-y-2 text-sm text-[#2A3B33]">
            {stack.frontend.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div className="bg-white border border-[#DDE4E0] rounded-xl p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0B3B2B]">
            <ShieldCheck className="w-4 h-4" />
            <span>Camada Backend REST</span>
          </div>
          <p className="mt-2 text-sm text-[#475850]">
            API Express com validação Zod no servidor, controlo por papéis e isolamento rigoroso por estabelecimento.
          </p>
          <ul className="mt-4 pt-4 border-t border-[#E9EEEC] space-y-2 text-sm text-[#2A3B33]">
            {stack.backend.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div className="bg-white border border-[#DDE4E0] rounded-xl p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0B3B2B]">
            <FolderTree className="w-4 h-4" />
            <span>Persistência PostgreSQL</span>
          </div>
          <p className="mt-2 text-sm text-[#475850]">
            Base relacional Neon PostgreSQL gerida com Prisma ORM, chaves UUID e precisão decimal para valores em Kz.
          </p>
          <ul className="mt-4 pt-4 border-t border-[#E9EEEC] space-y-2 text-sm text-[#2A3B33]">
            {stack.database.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </div>

      <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E9EEEC] flex items-center justify-between gap-4">
          <h3 className="text-base font-bold text-[#0F1F18]">Estrutura de Ficheiros Base</h3>
          <span className="text-xs font-mono text-[#556960] tabular-nums">
            {FOLDER_STRUCTURE.length} módulos iniciais
          </span>
        </div>
        <div className="divide-y divide-[#EEF2F0]">
          {FOLDER_STRUCTURE.map((entry) => (
            <div
              key={entry.path}
              className="px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-6 hover:bg-[#F8FAF9] transition-colors"
            >
              <code className="text-xs sm:text-sm font-mono font-medium text-[#0B3B2B]">
                {entry.path}
              </code>
              <span className="text-xs sm:text-sm text-[#475850]">{entry.detail}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
