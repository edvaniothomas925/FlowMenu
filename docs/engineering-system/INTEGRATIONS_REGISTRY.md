# 05 — INTEGRATIONS REGISTRY (`INTEGRATIONS_REGISTRY.md`)

> **Regra:** Nenhuma integração listada abaixo está activa ou autenticada neste ambiente salvo indicação explícita de `[DISPONÍVEL LOCALMENTE]`.

---

## 1. Matriz Completa de Integrações

| Nome | Finalidade | Tipo | Documentação Oficial | Requisitos | Permissões Mínimas (Least Privilege) | Custo | Riscos | Estado Actual | Prioridade |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **GitHub + GitHub MCP** | Repositórios, Branches, Issues, PRs e CI Actions | API REST/GraphQL + MCP (`api.githubcopilot.com/mcp/` ou local) | `docs.github.com` / `github.com/github/github-mcp-server` | Conta GitHub + PAT fine-grained ou GitHub App | Leitura/escrita Issues & PRs apenas nos repos FlowBusiness; **sem** force-push/admin | $0 (Free) / Actions 2.000 min/mês | Token amplo permitir apagar branches/repos | **Pendente** (`gh` ausente, sem `.git` local) | **P0** |
| **Neon PostgreSQL + Neon MCP** | BD principal multiagente, branching Dev/QA/Prod e execução SQL segura | Serverless Postgres + `@neondatabase/mcp-server-neon` | `neon.tech/docs` | Conta Neon + `DATABASE_URL` + API Key (apenas para MCP Dev) | Branch Dev/QA para agentes; **Produção apenas leitura** ou migração aprovada | $0 Free Tier (1 GB/proj, 100 CU-h) | Suspensão ao exceder 100 CU-h; alteração acidental em Prod | **Pendente** (para novo sistema) | **P0** |
| **Google Gemini API (`@google/genai`)** | Motor de raciocínio, código, decisões e agentes | REST / SDK TypeScript | `ai.google.dev` | `GEMINI_API_KEY` server-side | Limite mensal/RPM no projecto Google AI | Free Tier limitado (treino ligado) / Paid Pay-as-you-go | Custos descontrolados em loops; privacidade no Free Tier | **`GEMINI_API_KEY` detectada no env** (tier não confirmado) | **P0** |
| **Vercel + Vercel MCP** | Hosting do Control Plane e apps FlowBusiness, previews e logs | Plataforma + MCP (`mcp.vercel.com`) | `vercel.com/docs` | Conta Vercel + OAuth / Token | Leitura logs/deployments; deploy Prod só via merge/aprovação | Hobby $0 (**só não-comercial**); Pro **$20/mês/seat** | Timeouts serverless (10s–300s); uso comercial indevido no Hobby | **Pendente** (`vercel` CLI ausente) | **P0** |
| **Playwright (`playwright-cli` + `@playwright/mcp`)** | Testes E2E, snapshots DOM acessibilidade, verificação mobile/desktop | CLI local / CI + MCP | `playwright.dev` | Chromium + Node.js | Acesso apenas a `localhost` ou URLs de Staging/Preview | $0 (Apache 2.0) | SSRF se navegar URLs arbitrárias não confiáveis | **Disponível localmente** (`/usr/local/bin/playwright-cli`) | **P1** |
| **Vitest + Testing Library + MSW** | Testes unitários, integração e mocks determinísticos | Pacotes npm | `vitest.dev` | Node 20+ | Execução local / CI | $0 (MIT) | Nenhum relevante | **Pendente instalação** (`node:test` já em uso no repo) | **P1** |
| **Semgrep CE / Opengrep** | SAST (análise estática de vulnerabilidades SQLi/XSS/segredos) | CLI local / GitHub Action | `semgrep.dev` / `opengrep.dev` | Python/binário CLI ou Docker Action | Leitura do código-fonte apenas | Engine LGPL 2.1 grátis; **Regras Semgrep Rules License v1.0** (restrição SaaS); **Opengrep** 100% OSS | Não embutir regras Semgrep num SaaS vendido a terceiros sem licença; usar **Opengrep** se comercializar | **Pendente** (`semgrep` CLI ausente) | **P1** |
| **`npm audit` / OSV-Scanner** | Auditoria de CVEs em dependências npm | CLI nativo (`npm`) | `docs.npmjs.com` | `package-lock.json` | Leitura local | $0 | Falsos positivos em devDeps | **`npm` disponível** | **P1** |
| **Promptfoo** | Avaliação automatizada de prompts, regressão e red-teaming LLM | CLI + YAML em CI | `promptfoo.dev` | Node.js | Acesso apenas a ambiente de teste/staging | Core MIT $0 (10k probes cloud/mês grátis) | Consumo de tokens durante baterias de red-teaming | **Pendente instalação** | **P1** |
| **Cloudflare Workers + Workers AI** | Gateway edge opcional / fallback barato para embeddings/classificação | Serverless Edge + API | `developers.cloudflare.com` | Conta Cloudflare + `wrangler` | Escopo restrito a Worker dedicado | Free: 100k req/dia (10ms CPU), 10k Neurons/dia; Paid $5/mês | Limite 10ms CPU no Free (`Error 1102`); fragmentação se duplicar APIs | **Pendente** (`wrangler` ausente) — **Opcional Fase 3+** | **P2** |
| **Langfuse + OpenTelemetry** | Observabilidade de traces, tokens, latência e custo por agente | SDK OTel + Cloud ou Self-Host | `langfuse.com/docs` | Chaves API Langfuse ou Docker stack (PG+ClickHouse+Redis) | Escrita de spans sanitizados (sem segredos/PII) | Cloud Hobby $0 (50k units/mês); Core $29/mês; Self-host exige infra pesada | Self-host demasiado pesado para fase inicial (ClickHouse+Redis) | **Pendente** — Começar com OTel + Neon `model_usage` | **P2** |
| **Lighthouse / axe-core** | Performance Core Web Vitals e acessibilidade WCAG 2.2 | CLI / CI / `@axe-core/playwright` | `developer.chrome.com` / `deque.com` | Chromium / Playwright | Leitura de URLs de Preview | $0 | Variância de CPU em runners partilhados | **Pendente pacote** | **P2** |

---

## 2. Gestão do Ciclo de Vida de Issues (GitHub + BD)

Fluxo obrigatório suportado via GitHub Issues + espelhamento na tabela `issues`:

```
BACKLOG ──▶ READY ──▶ IN_PROGRESS ──▶ REVIEW ──▶ TESTING ──▶ DONE
                         │              │          │
                         └──────┬───────┴──────────┘
                                ▼
                             BLOCKED
```

- **Categorias suportadas**: `FEATURE`, `BUG`, `SECURITY`, `PERFORMANCE`, `REFACTOR`, `DOCUMENTATION`, `INFRASTRUCTURE`.
- **Regras do Orchestrator**:
  - Não criar dezenas de sub-issues no GitHub para alterações triviais (< 30 min); agrupar micro-passos em `tasks` internas ligadas a 1 Issue principal.
  - Só mover para `DONE` quando existirem artefactos reais de `code_reviewer`, `security_engineer` (quando aplicável) e `qa_engineer`.
  - Modelos prontos das 7 categorias disponíveis em [templates/issue-templates.md](./templates/issue-templates.md).
