# 12 — IMPLEMENTATION ROADMAP (`IMPLEMENTATION_ROADMAP.md`)

> **Regra de Execução:** Cada fase só avança após validação dos critérios de aceitação da fase anterior e aprovação humana explícita sempre que houver instalação de dependências, criação de recursos cloud ou alterações de permissões.

---

## Visão Geral das Fases

```
[Fase 0: Preparação & Infra] ─▶ [Fase 1: Núcleo BD + Protocolo] ─▶ [Fase 2: Orchestrator + GitHub + Segurança]
                                                                                   │
[Fase 4: Escala Multi-Produto & Dashboard] ◀─ [Fase 3: Especialistas, Skills & CI/Promptfoo] ◀─┘
```

---

## Fase 0 — Acesso, Repositório e Autorizações (Pré-Requisito Imediato)
- **Objectivo**: Preparar acessos mínimos e criar repositório dedicado ao sistema multiagente (separado do código de produto do FlowMenu).
- **Entregáveis**:
  - Repositório Git privado criado (ex.: `edvaniothomas925/FlowBusiness-Engineering`) com `git`, branches `main` e `dev`.
  - Projecto Neon dedicado (`flowbusiness-eng`) com 3 branches (`main`, `staging`, `qa-test`).
  - Confirmação do tier Paid na Google AI Studio API Key para habilitar `gemini-4-neon`/`4-carbon` sem treino nos dados.
  - Aprovação explícita para instalar dependências iniciais (`@google/adk`, `@google/genai`, `drizzle-orm`, `@neondatabase/serverless`, `zod`, `vitest`, `promptfoo`).
- **Critério de Aceitação**: `git remote`, `DATABASE_URL` (QA) e `GEMINI_API_KEY` validados sem erros em ambiente local isolado.

## Fase 1 — Fundação de Dados, Protocolo e Segurança Base (P0)
- **Objectivo**: Construir a espinha dorsal determinística sem gastar tokens em workflows complexos ainda.
- **Entregáveis**:
  - Schema Drizzle + migrações aplicadas na branch `qa-test` para as 12 tabelas (`DATABASE_DESIGN.md`).
  - Validador Zod do protocolo de mensagens (`AGENT_COMMUNICATION_PROTOCOL.md`).
  - Motor de permissões RBAC (`tool_permissions`), redactor de segredos em logs e disjuntor de orçamento (`model_usage`).
  - Testes unitários Vitest a 100% para RBAC, schema de mensagens, detecção de loops e limites de custo.
- **Critério de Aceitação**: Testes determinísticos aprovados em `qa-test`; tentativa simulada de acesso proibido registada em `audit_logs` e bloqueada a 100%.

## Fase 2 — Orchestrator + GitHub Issues + Human-in-the-Loop (P0/P1)
- **Objectivo**: Ligar o `@google/adk` ao modelo de routing (`gemini-decision-1` + `4-hydrogen`/`4-neon`) e ao ciclo real de Issues do GitHub.
- **Entregáveis**:
  - Agente `orchestrator` funcional recebendo uma Issue e gerando plano + sub-tarefas `tasks` no Neon.
  - Integração GitHub App / MCP (com escopo restrito) actualizando estados (`BACKLOG → READY → IN_PROGRESS → BLOCKED`).
  - Sistema de aprovação humana (endpoint/CLI de aprovação para acções sensíveis).
  - Rasto OpenTelemetry gravando `executions` e `model_usage`.
- **Critério de Aceitação**: Issue de teste criada no GitHub de sandbox é triada, decomposta, persistida em Neon e aguarda aprovação antes de qualquer escrita.

## Fase 3 — Agentes Especialistas, Dynamic Skills e Qualidade Contínua (P1)
- **Objectivo**: Activar a equipa completa em fluxos controlados sobre um projecto piloto real (ex.: repositório de staging do FlowMenu).
- **Entregáveis**:
  - Implementação dos 10 especialistas com escopos isolados de leitura/escrita.
  - Dynamic Skill Loader lendo Skills internas versionadas e `anthropics/skills` auditadas.
  - Workflows GitHub Actions rodando `tsc`, Vitest, Playwright, Opengrep e `npm audit` em cada PR gerado por agente.
  - Suite Promptfoo validando resistência a Prompt Injection e precisão de delegação.
- **Critério de Aceitação**: PR autónomo de ponta-a-ponta (Feature simples + Bug fix) passa em revisão cruzada (`Code Reviewer` + `Security Engineer` + CI verde), sendo aceite por humano sem intervenção manual no código.

## Fase 4 — Escala Multi-Produto FlowBusiness e Dashboard Admin (P2)
- **Objectivo**: Generalizar para FlowTailor, FlowSell, FlowBook, etc. e construir interface visual de supervisão.
- **Entregáveis**:
  - Onboarding de múltiplos projectos com isolamento estrito por `project_id` e orçamentos independentes.
  - Dashboard web leve (React + Tailwind) consumindo os endpoints descritos em `OBSERVABILITY_PLAN.md` e fila de aprovações humanas.
  - Opcional: Cloudflare Workers AI para tarefas auxiliares de baixíssimo custo após medição real de consumo.
- **Critério de Aceitação**: Pelo menos 2 produtos distintos da FlowBusiness operam simultaneamente com zero cruzamento de dados/memória e custo mensal dentro do orçamento definido.
