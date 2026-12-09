# 10 — OBSERVABILITY PLAN (`OBSERVABILITY_PLAN.md`)

> **Classificação:** Plano de instrumentação **[RECOMENDADO]** desenhado para suportar um dashboard futuro sem construir o dashboard nesta fase e sem introduzir infraestrutura cara prematuramente.

---

## 1. Avaliação das Ferramentas de Observabilidade

| Ferramenta | Prós | Contras para a FlowBusiness Hoje | Decisão |
| :--- | :--- | :--- | :--- |
| **OpenTelemetry (OTel JS) + Neon `executions` / `model_usage` / `audit_logs`** | Zero custos extras, standard aberto, sem vendor lock-in, funciona directo em Node/Vercel e alimenta o futuro dashboard interno. | Não tem UI visual pronta de fábrica (usa queries SQL ou consola até o dashboard existir). | **[RECOMENDADO — Fase 1 e 2]** |
| **Langfuse Cloud (Hobby Free)** | Excelente UI para traces multi-turno, tool calls e custos; aceita OTel nativo. Limitado a 50.000 units/mês e retenção 30 dias no plano Free ($29/mês Core). | Dados de trace saem para cloud terceira; requer cuidado redobrado para nunca enviar código sensível nos spans. | **[OPCIONAL — Fase 3]** (apenas se volumes couberem e código for sanitizado) |
| **Langfuse Self-Hosted** | Controlo total dos dados, licença MIT. | Exige Docker Compose com PostgreSQL + **ClickHouse** + **Redis/Valkey** + servidor app — custo e complexidade operacional excessivos para fase inicial. | **[NÃO RECOMENDADO inicialmente]** |

---

## 2. Taxonomia de Eventos e Dados Obrigatórios

Toda a execução cria um `trace_id` único propagado entre Orchestrator, sub-agentes, chamadas Gemini e jobs GitHub Actions.

### Eventos Estruturados a Registar (Sem Segredos nem PII)
1. `task.lifecycle`: `{ trace_id, project_id, issue_id, task_id, from_status, to_status, agent_id, timestamp }`
2. `agent.invocation.start` / `agent.invocation.end`: `{ trace_id, execution_id, agent_id, model, skills_loaded[], duration_ms, iterations, outcome }`
3. `llm.call.completed`: `{ trace_id, execution_id, model, thinking_level, input_tokens, cached_tokens, output_tokens, thinking_tokens, estimated_cost_usd, latency_ms, fallback_used }`
4. `tool.call`: `{ trace_id, execution_id, agent_id, tool_name, sanitized_args_summary, success, duration_ms, error_code }` *(nunca regista tokens, senhas ou bodies sensíveis)*
5. `security.gate`: `{ trace_id, project_id, gate_type: 'rbac_block' | 'human_approval' | 'security_veto' | 'budget_circuit_breaker', actor, decision, reason }`
6. `ci.verification`: `{ trace_id, issue_id, lint_ok, unit_tests_passed, e2e_ok, sast_findings_count, bundle_kb }`

---

## 3. Métricas Essenciais (KPIs Operacionais)

- **Operação em Tempo Real**: Número de tarefas em `IN_PROGRESS`, `BLOCKED` e `REVIEW`; agentes activos por projecto.
- **Fiabilidade**: Taxa de sucesso à 1.ª tentativa, taxa de retries por erro de schema/API, falhas por ferramenta MCP/CI.
- **Tempo & Latência**: Tempo médio de ciclo por Issue (`READY` → `DONE`), latência p50/p95 por modelo Gemini, tempo de espera por aprovação humana.
- **Consumo & Economia**: Tokens consumidos por modelo, taxa de *cache hit* (`cached_tokens / input_tokens`), custo diário/mensal por projecto FlowBusiness (USD e equivalente em Kz).
- **Qualidade & Segurança**: Contagem de vetos do `Security Engineer`, regressões detectadas pelo `QA Engineer`, pontuação média Promptfoo por release.

---

## 4. Contrato para o Dashboard Administrativo Futuro (Apenas Especificação)

Quando o dashboard interno for construído (futura Fase 4), consumirá exclusivamente vistas agregadas sobre as tabelas `projects`, `issues`, `tasks`, `executions`, `model_usage` e `audit_logs`:
- `GET /api/admin/overview` — KPIs globais (custo mensal, tarefas activas, bloqueios P0, saúde de orçamento).
- `GET /api/admin/projects/:id/traces` — Timeline hierárquica por `trace_id` (Orchestrator → Especialistas → Tool Calls → Verificações CI).
- `GET /api/admin/approvals/pending` — Fila de aprovações humanas pendentes (`human_approval`) com diff resumido e botão Aprovar/Rejeitar.
- `GET /api/admin/costs` — Consumo por produto FlowBusiness, por modelo (`4-carbon`, `4-neon`, `4-hydrogen`, `3.1-flash-lite`) e alertas de orçamento.
