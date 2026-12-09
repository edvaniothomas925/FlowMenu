# 07 — DATABASE DESIGN (`DATABASE_DESIGN.md`)

> **Classificação:** Modelo lógico proposto **[RECOMENDADO]** para o futuro sistema multiagente em **Neon PostgreSQL + Drizzle ORM** (`@neondatabase/serverless`).
> **Aviso:** Nenhuma tabela foi criada ainda nem deve ser criada na base de dados do FlowMenu. Este desenho destina-se a um projecto/branch Neon dedicado ao sistema de engenharia multiagente.

---

## 1. Avaliação da Tecnologia de Dados

- **Motor**: **Neon PostgreSQL** **[RECOMENDADO]** — Free Tier gratuito (1 GB/projecto, 100 CU-hours/mês, 10 branches para isolar Dev/QA/Prod), driver HTTP stateless (`@neondatabase/serverless`) compatível com Vercel Serverless Functions sem esgotar pools TCP em cold starts.
- **ORM**: **Drizzle ORM** (`drizzle-orm/neon-http`) **[RECOMENDADO]** para o novo sistema multiagente — bundle leve (~30–50 KB vs binário Prisma), arranque imediato em serverless/edge, SQL explícito e migrações controladas via `drizzle-kit`. *(Nota: nos projectos existentes como o FlowMenu, mantém-se o Prisma sem migrações desnecessárias.)*
- **Porquê NÃO introduzir Redis nesta fase**: O volume inicial de orquestração da FlowBusiness não justifica mais um serviço pago/gerido. Estado, locks leves por tarefa e auditoria são geridos transaccionalmente no Neon PostgreSQL; filas de execução pesada usam GitHub Actions ou `background=true` na Interactions API.

---

## 2. Avaliação Crítica das 12 Tabelas Propostas

| Tabela Proposta | Decisão | Justificação Arquitectural |
| :--- | :---: | :--- |
| 1. `projects` | **MANTER** | Isola cada produto FlowBusiness (`flowmenu`, `flowtailor`, `flowsell`, etc.), repositório GitHub, orçamento mensal e políticas. |
| 2. `agents` | **MANTER (Catálogo)** | Regista os papéis oficiais (Orchestrator + 10 especialistas), versão do prompt/contrato, modelo padrão e limites. |
| 3. `issues` | **MANTER** | Espelha Issues do GitHub (`github_issue_number`, `category`, `priority`, `status`, `acceptance_criteria`) para rastreio unificado e métricas. |
| 4. `tasks` | **MANTER** | Unidade atómica executável ligada a uma `issue_id`, com `assigned_agent_id`, `dependencies` (array/tabela junção), `write_scope` (lock de ficheiros) e `status`. |
| 5. `executions` | **MANTER** | Cada execução/tentativa de uma `task` (inclui `trace_id`, `skills_used`, `started_at`, `finished_at`, `outcome`, `error_summary`). |
| 6. `messages` | **MANTER (Com TTL/Compactação)** | Regista as mensagens JSON estruturadas do protocolo (`sender`, `recipient`, `payload_json`) para auditoria e replay. **Atenção**: não guardar ficheiros inteiros em `payload_json` (usar apenas paths/diffs curtos) para respeitar o limite de 1 GB do Free Tier Neon. |
| 7. `skills` | **MANTER** | Catálogo versionado de Skills (`slug`, `origin`, `version`, `sha256_hash`, `validation_status`, `allowed_agents`). |
| 8. `integrations` | **MANTER (Sem Segredos)** | Estado e configuração não sensível das integrações por projecto (ex.: `github_repo`, `vercel_project_id`, `enabled`, `env_scope`). **Nunca** guarda API keys/tokens em texto claro. |
| 9. `tool_permissions` | **MANTER** | Matriz explícita `(agent_id, tool_name, scope_pattern, requires_human_approval, enabled)` validada server-side antes de cada invocação de ferramenta. |
| 10. `audit_logs` | **MANTER (Append-Only)** | Rasto imutável de segurança: aprovações humanas, vetos de segurança, alterações de permissões, falhas de validação e tentativas bloqueadas. |
| 11. `project_memory` | **MANTER (Curada)** | Decisões arquitecturais aprovadas (ADRs), convenções e lições aprendidas por `project_id`, com `verified_by_issue_id` para evitar envenenamento (`LLM04`). |
| 12. `model_usage` | **MANTER** | Contabilidade rigorosa de cada chamada Gemini/Workers AI (`project_id`, `execution_id`, `model`, `input_tokens`, `cached_tokens`, `output_tokens`, `thinking_tokens`, `estimated_cost_usd`, `latency_ms`) para controlo de orçamento. |

**Conclusão sobre as 12 tabelas**: Todas as 12 têm função clara e não há redundância estrutural, desde que se imponham limites rígidos ao tamanho dos payloads em `messages` e `audit_logs` (sem armazenar blobs de código ou dumps completos de DOM).

---

## 3. Modelo Relacional Simplificado (ERD Lógico)

```
projects (1) ──< (N) issues (1) ──< (N) tasks (1) ──< (N) executions
   │                                      │                     │
   │                                      ▼                     ├──< (N) messages
   │                               agents (N)                   └──< (N) model_usage
   │                                  │
   ├──< (N) integrations              └──< (N) tool_permissions >── (N) skills (via agent/mapping)
   ├──< (N) project_memory
   └──< (N) audit_logs
```

---

## 4. Constraints, Índices, Isolamento e Retenção

- **Integridade Referencial**:
  - Chaves estrangeiras obrigatórias com `ON DELETE RESTRICT` em `projects`, `issues` e `audit_logs` (evita perda acidental de histórico).
  - Check constraints para enums de `status`, `priority` (`P0`–`P3`), `category`, `validation_status` e valores positivos de tokens/custos.
- **Índices Essenciais**:
  - `tasks (project_id, status, priority)` — leitura rápida da fila de trabalho do Orchestrator.
  - `issues (project_id, github_issue_number)` UNIQUE — sincronização idempotente com webhooks GitHub.
  - `executions (trace_id)` e `model_usage (project_id, created_at)` — apuramento diário/mensal de custos e circuit breaker.
  - `audit_logs (project_id, created_at DESC)` — consultas de auditoria.
- **Isolamento Multi-Projecto & Multi-Ambiente**:
  - Três branches Neon obrigatórias desde o dia 1: `main` (Produção), `staging` (Preview) e `qa-test` (Testes automatizados).
  - Todas as queries no backend exigem `project_id` derivado do contexto autenticado do servidor — nunca confiam em `project_id` arbitrário enviado sem verificação de posse.
- **Política de Retenção (Para caber no Free Tier 1 GB)**:
  - Compactação/expurgo programado de `messages.payload_json` detalhados após **60 dias** (mantendo apenas o resumo em `executions` e `audit_logs`).
  - `audit_logs` e `model_usage` agregados retidos por **12 meses**.
