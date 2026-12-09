# FlowBusiness — Sistema Multiagente de Engenharia de Software (Documentação de Preparação)

> **Estado da Missão:** Fase de Preparação Técnica e Arquitectural concluída (sem implementação da aplicação final, sem instalação de dependências não autorizadas e sem criação de recursos pagos).

Este directório contém a arquitectura, especificações, registos, controlos de segurança, desenho de dados, plano de testes, observabilidade, custos e roadmap do **FlowBusiness Engineering Intelligence** — a infraestrutura multiagente reutilizável para todos os produtos da FlowBusiness (FlowMenu, FlowTailor, FlowSell, FlowPrint, FlowService, FlowReply, FocusFlow, FlowBusiness AI, CantinaPro, FlowBook e FlowFinance).

## Convenção de Estado Técnico

Todos os documentos distinguem explicitamente o grau de maturidade de cada afirmação:

- **[CONFIRMADO]** — Verificado directamente no ambiente local ou na documentação oficial consultada.
- **[RECOMENDADO]** — Decisão arquitectural fundamentada e alinhada com a stack e restrições de custo da FlowBusiness.
- **[EXPERIMENTAL]** — Tecnologia ou fluxo recente/preview que requer validação piloto controlada antes de produção.
- **[PENDENTE DE VALIDAÇÃO]** — Depende de credenciais, acessos externos, testes práticos ou autorização explícita do utilizador.

## Índice dos 14 Documentos Obrigatórios

| # | Documento | Âmbito |
| :--- | :--- | :--- |
| 01 | [SYSTEM_ARCHITECTURE.md](./SYSTEM_ARCHITECTURE.md) | Auditoria ao Google AI Studio/Gemini, comparação de frameworks e arquitectura global |
| 02 | [AGENT_SPECIFICATIONS.md](./AGENT_SPECIFICATIONS.md) | Especificação completa do Orchestrator e dos 10 agentes especializados |
| 03 | [AGENT_COMMUNICATION_PROTOCOL.md](./AGENT_COMMUNICATION_PROTOCOL.md) | Protocolo de mensagens JSON Schema, DAGs paralelos, revisão cruzada e recuperação |
| 04 | [SKILLS_REGISTRY.md](./SKILLS_REGISTRY.md) | Inventário, validação de segurança, versionamento e roteamento dinâmico de Skills |
| 05 | [INTEGRATIONS_REGISTRY.md](./INTEGRATIONS_REGISTRY.md) | Matriz de integrações (GitHub, Vercel, Neon, Cloudflare, MCP, Playwright, Semgrep) |
| 06 | [SECURITY_ARCHITECTURE.md](./SECURITY_ARCHITECTURE.md) | OWASP Top 10 / ASVS / LLM Top 10 2025, matriz de permissões e aprovações humanas |
| 07 | [DATABASE_DESIGN.md](./DATABASE_DESIGN.md) | Modelo lógico Neon PostgreSQL + Drizzle ORM (12 tabelas avaliadas) e retenção |
| 08 | [MODEL_ROUTING_STRATEGY.md](./MODEL_ROUTING_STRATEGY.md) | Estratégia de selecção de modelos Gemini, fallback, caching e controlo de loops |
| 09 | [TESTING_STRATEGY.md](./TESTING_STRATEGY.md) | Validação de código gerado e avaliação contínua da equipa de agentes (Promptfoo/Vitest/Playwright) |
| 10 | [OBSERVABILITY_PLAN.md](./OBSERVABILITY_PLAN.md) | OpenTelemetry, Langfuse, eventos, métricas e contrato para dashboard futuro |
| 11 | [COST_MANAGEMENT.md](./COST_MANAGEMENT.md) | Preços confirmados, estimativas em USD/Kz, tectos orçamentais e cenários FlowBusiness |
| 12 | [IMPLEMENTATION_ROADMAP.md](./IMPLEMENTATION_ROADMAP.md) | Fases ordenadas de construção, dependências e portões de autorização |
| 13 | [RISK_REGISTER.md](./RISK_REGISTER.md) | Matriz de riscos técnicos, operacionais, financeiros e de segurança |
| 14 | [ENVIRONMENT_SETUP.md](./ENVIRONMENT_SETUP.md) | Inventário real do ambiente actual, lacunas, pré-requisitos e checklist de arranque |

## Modelos e Templates de Apoio (Não Executáveis)

- [templates/agent-message.schema.json](./templates/agent-message.schema.json) — JSON Schema de validação estrita das mensagens entre agentes.
- [templates/issue-templates.md](./templates/issue-templates.md) — Modelos oficiais para os 7 tipos de Issues e fluxo `BACKLOG → DONE`.
- [templates/skill-template.md](./templates/skill-template.md) — Estrutura padrão (`SKILL.md`) e checklist de auditoria antes de activar qualquer Skill.
- [templates/.env.engineering.example](./templates/.env.engineering.example) — Modelo não sensível de variáveis de ambiente para o sistema multiagente.
