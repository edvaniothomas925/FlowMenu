import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface SetupStep {
  id: string;
  title: string;
  description: string;
  command: string;
}

const SETUP_STEPS: readonly SetupStep[] = [
  {
    id: 'env',
    title: '01. Configurar variáveis de ambiente',
    description: 'Crie o ficheiro .env a partir de .env.example e defina DATABASE_URL com a string Neon PostgreSQL.',
    command: 'cp .env.example .env',
  },
  {
    id: 'migrate',
    title: '02. Aplicar migrations Prisma no PostgreSQL',
    description: 'Aplique os 28 modelos definidos em prisma/schema.prisma através das migrations versionadas na base de dados Neon.',
    command: 'npm run db:migrate',
  },
  {
    id: 'test',
    title: '03. Validar build, tipagem e testes unitários',
    description: 'Confirme a compilação TypeScript e a execução determinística da suíte de testes.',
    command: 'npm run lint && npm run test',
  },
] as const;

export function SetupGuideSection() {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleCopy(step: SetupStep): Promise<void> {
    try {
      await navigator.clipboard.writeText(step.command);
      setCopiedId(step.id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === step.id ? null : current));
      }, 2000);
    } catch {
      setCopiedId(null);
    }
  }

  return (
    <section id="configuracao" aria-labelledby="heading-configuracao" className="space-y-6">
      <div>
        <p className="text-xs font-medium text-[#556960]">Preparação do Ambiente</p>
        <h2 id="heading-configuracao" className="mt-1 text-2xl sm:text-3xl font-bold text-[#0F1F18] tracking-tight">
          Configuração Externa Necessária para Neon PostgreSQL
        </h2>
      </div>

      <div className="bg-white border border-[#DDE4E0] rounded-xl divide-y divide-[#EEF2F0]">
        {SETUP_STEPS.map((step) => {
          const isCopied = copiedId === step.id;
          return (
            <div
              key={step.id}
              className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1 max-w-xl">
                <h3 className="text-base font-bold text-[#0F1F18]">{step.title}</h3>
                <p className="text-sm text-[#475850]">{step.description}</p>
              </div>

              <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg bg-[#F4F6F5] border border-[#DDE4E0]">
                <code className="text-xs sm:text-sm font-mono text-[#0B3B2B] whitespace-nowrap">
                  {step.command}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void handleCopy(step);
                  }}
                  aria-label={`Copiar comando ${step.command}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#0B3B2B] bg-white hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isCopied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span className="text-[#16A34A]">Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
