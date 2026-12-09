# 01 — SYSTEM ARCHITECTURE (`SYSTEM_ARCHITECTURE.md`)

> **Classificação Geral:** Arquitectura alvo **[RECOMENDADO]**, apoiada em capacidades **[CONFIRMADO]** da documentação oficial e inventário real do ambiente.

---

## 1. Contexto Estratégico FlowBusiness

A FlowBusiness desenvolve e opera múltiplos produtos digitais orientados inicialmente ao mercado angolano (Luanda), incluindo **FlowMenu**, **FlowTailor**, **FlowSell**, **FlowPrint**, **FlowService**, **FlowReply**, **FocusFlow**, **FlowBusiness AI**, **CantinaPro**, **FlowBook** e **FlowFinance**.

Objectivos arquitecturais obrigatórios:
1. **Reutilização multi-produto**: Um único núcleo de engenharia multiagente capaz de operar sobre múltiplos repositórios e contextos isolados (`project_id`).
2. **Economia operacional**: Minimizar custos recorrentes em USD (sem Redis dedicado, sem clusters Kubernetes, sem duplicação entre serviços pagos, aproveitando Free Tiers onde comercialmente permitido e rotas de baixo custo).
3. **Execução real e verificável**: Sem simulações em produção; todo o trabalho assenta em ferramentas reais (GitHub, Neon, Vercel, Playwright, Vitest) e validação independente (Security, QA, Performance, Code Review).
4. **Stack de referência preservada**: React + TypeScript + Tailwind CSS no frontend; Vercel Serverless Functions e/ou Cloudflare Workers no backend; Neon PostgreSQL (+ Drizzle ORM para o novo sistema multiagente, preservando Prisma nos projectos existentes como o FlowMenu); Gemini (`@google/genai`) e Google AI Studio como motor principal de IA.

---

## 2. Investigação ao Google AI Studio e Ecossistema Gemini

Antes de seleccionar ferramentas, auditámos as capacidades reais disponíveis no Google AI Studio e no SDK oficial `@google/genai`:

| Capacidade | Classificação | Detalhe Técnico Verificado |
| :--- | :--- | :--- |
| **`@google/genai` (`generateContent` / `generateContentStream` / `chats`)** | **[CONFIRMADO — SDK Oficial]** | SDK unificado TypeScript/Node.js (`>= 2.29.1` recomendado; `>= 3.3.0` para `ThinkingLevel.XHIGH`). Suporta JSON estruturado (`responseSchema`), Function Calling, System Instructions e Thinking Config. |
| **Interactions API (`ai.interactions.create`)** | **[CONFIRMADO — SDK Oficial]** | Endpoint orientado a agentes com estado no servidor (`previous_interaction_id`, retenção 55 dias Paid / 1 dia Free), execução assíncrona (`background=true`) e suporte a agentes geridos (`antigravity-preview-09-2026`, `deep-research-preview-04-2026`). |
| **Decisions API (`ai.decisions.create`, `gemini-decision-1`)** | **[CONFIRMADO — SDK Oficial (`v1beta`)]** | Avaliações calibradas sim/não (`noul`), escolha múltipla (`choice`) e rubrica (`score`) sem geração de tokens de saída — ideal para roteamento barato e classificação de tarefas/Skills. |
| **Google Agent Development Kit (`@google/adk`)** | **[CONFIRMADO — SDK Open-Source]** | Framework code-first oficial da Google para TypeScript (Node >= 20.19) e Python. Integra nativamente Zod v3/v4, workflows sequenciais/paralelos/loop, MCP toolsets, A2A protocol e `@google/adk-devtools`. |
| **Agentes Geridos (`antigravity-preview-09-2026`, `deep-research-*`)** | **[EXPERIMENTAL / PAID TIER]** | Requerem chave Paid Tier (`show_aistudio_ui: paid_model_flow`) e `store=true`. Ainda em versão `-preview-` e com restrições de `response_format` estruturado. |
| **Skills Nativas do Ambiente AI Studio Build** | **[CONFIRMADO — Nativo no Harness]** | No ambiente AI Studio Build existem 24 Skills de sistema em `/skills/system_skills/` carregadas sob demanda via `SKILL.md`, mas não constituem por si só um runtime multiagente persistente fora da sessão. |
| **Memória Persistente e Orquestração Contínua no AI Studio** | **[INDISPONÍVEL NATIVAMENTE]** | O chat/ambiente AI Studio não mantém processos daemon contínuos nem estado entre sessões de projectos sem persistência externa (Neon PostgreSQL + GitHub). |
| **Execução Arbitrária em Servidores Externos (Vercel/Neon/GitHub)** | **[INDISPONÍVEL NATIVAMENTE]** | Depende de conectores OAuth/CLI/MCP ou GitHub Actions configurados com aprovação humana. |

---

## 3. Comparação de Frameworks de Agentes

| Critério | **Google ADK (`@google/adk` TS)** | **LangGraph.js** | **CrewAI** | **AutoGen / Microsoft Agent Framework** | **OpenAI Agents SDK** | **SDK `@google/genai` Puro** |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Linguagem Principal** | TypeScript, Python, Go, Java | TypeScript, Python | Python apenas | Python, .NET | TypeScript, Python | TypeScript, Python |
| **Afinidade Gemini / AI Studio** | Nativa (Gemini, Interactions, A2A, MCP) | Via adapter LangChain | Via LiteLLM | Foco Azure / OpenAI | Foco OpenAI | 100% Nativa |
| **Topologia** | Árvore hierárquica + Sequencial/Paralelo/Loop | Grafo cíclico de estados | Listas de tarefas por papel | Conversacional / Híbrido | Handoffs entre agentes | Manual |
| **Execução Paralela** | Nativa (`ParallelAgent`) | Nativa (fan-out/fan-in) | Limitada | Assíncrona | Limitada | `Promise.allSettled` |
| **Gestão de Estado / Durabilidade** | Sessões em memória + extensível para BD | Checkpoints PostgreSQL nativos | Memória de tarefa em runtime | Estado de actor Azure | Estado leve por turno | Sem estado (excepto `previous_interaction_id`) |
| **Integração MCP** | Nativa | Via wrappers | Via wrappers | Parcial | Nativa | Via adapter manual |
| **Controlo de Custos / Previsibilidade** | Alto (fluxos explícitos + budgets) | Muito Alto (determinístico) | Baixo-Médio (conversas abertas geram overhead de tokens) | Médio | Médio | Total |
| **Complexidade Operacional** | Baixa-Média | Média-Alta | Baixa (protótipo), Alta (produção) | Alta (stack Azure) | Baixa-Média | Baixa (inicial), Alta (ao escalar) |
| **Compatibilidade Stack FlowBusiness** | **Excelente (100% TypeScript + Zod v4)** | Boa (mas acopla ecossistema LangChain) | Fraca (obriga backend Python) | Fraca (Azure/.NET) | Média (vendor-lock OpenAI) | Boa como camada base |

### Recomendação Fundamentada **[RECOMENDADO]**

1. **Núcleo Principal**: **`@google/adk` (TypeScript)** sobre **`@google/genai`** + camada fina de **persistência durável em Neon PostgreSQL (Drizzle ORM)**.
   - **Porquê**: Mantém toda a engenharia da FlowBusiness numa única linguagem (**TypeScript**), evita introduzir servidores Python separados só para CrewAI/AutoGen, aproveita nativamente **Zod v4** (já validado na stack), suporta **MCP** e **A2A**, e separa orquestração determinística (`SequentialAgent`, `ParallelAgent`, `LoopAgent`) da inferência Gemini (`@google/genai`).
2. **Camada de Roteamento Ultra-Barato**: **`gemini-decision-1` (Decisions API)** ou **`gemini-3.1-flash-lite`** para triagem, selecção de Skills e classificação de Issues sem desperdiçar modelos de raciocínio caro.
3. **Alternativa de Contingência**: Caso sejam necessários grafos cíclicos complexos com *time-travel checkpointing* em longa duração que excedam os workflows do ADK, **LangGraph.js** com checkpointer Postgres é o único substituto compatível em TypeScript — mas não deve ser instalado na Fase 1 por princípio KISS.

---

## 4. Diagrama da Arquitectura Alvo **[RECOMENDADO]**

```
┌────────────────────────────────────────────────────────────────────────────┐
│                     UTILIZADOR / EQUIPA FLOWBUSINESS                       │
│            (Console Web / GitHub Issues & PRs / Aprovações)                │
└───────────────────────────────┬────────────────────────────────────────────┘
                                │ HTTPS + Auth + RBAC
                                ▼
┌────────────────────────────────────────────────────────────────────────────┐
│             CONTROL PLANE — VERCEL SERVERLESS (TypeScript)                 │
│  ┌─────────────────────┐  ┌────────────────────┐  ┌─────────────────────┐  │
│  │  API & Webhooks     │  │   ORCHESTRATOR     │  │   Security Gate &   │  │
│  │  (GitHub / UI / SSE)│─▶│  (@google/adk TS)  │◀─│   Budget Guard      │  │
│  └─────────────────────┘  └─────────┬──────────┘  └─────────────────────┘  │
└─────────────────────────────────────┼──────────────────────────────────────┘
                                      │
        ┌─────────────────────────────┼─────────────────────────────┐
        ▼                             ▼                             ▼
┌───────────────────┐     ┌───────────────────────┐     ┌───────────────────┐
│   NEON POSTGRES   │     │   CAMADA DE MODELOS   │     │  EXECUÇÃO PESADA  │
│  (Drizzle ORM)    │     │  (@google/genai SDK)  │     │  (Workers / CI)   │
│                   │     │                       │     │                   │
│ • projects        │     │ • gemini-decision-1   │     │ • GitHub Actions  │
│ • issues / tasks  │     │ • gemini-3.1-flash-   │     │   (Vitest, Lint,  │
│ • executions      │     │   lite / 4-hydrogen   │     │    Playwright,    │
│ • messages (JSON) │     │ • gemini-4-neon       │     │    Semgrep, Build)│
│ • skills / perms  │     │ • gemini-4-carbon     │     │ • MCP Servers     │
│ • audit_logs      │     │ • Workers AI (opc.)   │     │   (GitHub/Neon/   │
│ • model_usage     │     │                       │     │    Vercel/Playwr.)│
└───────────────────┘     └───────────────────────┘     └───────────────────┘
```

### Separação Clara de Responsabilidades (Sem Duplicação)
- **Vercel Serverless Functions (Node.js / Fluid Compute)**: Recebe pedidos, valida sessões/webhooks, corre passos rápidos de orquestração (`Orchestrator`, `Product Architect`, `Code Reviewer` em modo leitura/planeamento), lê/grava estado no Neon via HTTP (`@neondatabase/serverless`) e expõe SSE para progresso.
- **GitHub Actions (Execution Plane para Tarefas Pesadas)**: Corre `npm test` (Vitest), `tsc --noEmit`, `playwright`, `semgrep`/análise estática e `npm audit` em ambiente isolado de CI sem estourar os limites de CPU/timeout da Vercel e sem dar acesso de shell ao LLM em produção.
- **Cloudflare Workers (Opcional — Fase Posterior)**: Reservado apenas para gateway de edge caching/rate-limiting ou **Workers AI** (10k Neurons gratuitos/dia) para embeddings/classificações não sensíveis caso se queira aliviar chamadas à API paga. **Não** duplica APIs nem persistência.
- **Neon PostgreSQL + Drizzle ORM**: Fonte única da verdade para estado de projectos, tarefas, Issues espelhadas, mensagens validadas, consumo de tokens, auditoria e permissões.

---

## 5. Fontes Consultadas (Verificadas)
1. Google AI Studio / Gemini API Documentation (`ai.google.dev/gemini-api/docs/pricing`, `rate-limits`, `interactions`) — **[CONFIRMADO]**
2. Google Agent Development Kit for TypeScript (`github.com/google/adk-js`, `@google/adk`) — **[CONFIRMADO]**
3. Agent Skills Open Specification (`agentskills.io`, `github.com/anthropics/skills`) — **[CONFIRMADO]**
4. Model Context Protocol (`modelcontextprotocol.io`, GitHub MCP, Playwright MCP `@playwright/mcp`, Neon MCP `@neondatabase/mcp-server-neon`, Vercel MCP `mcp.vercel.com`) — **[CONFIRMADO]**
5. Vercel Limits & Pricing, Neon Pricing & Serverless Driver, Cloudflare Workers/AI Pricing, Promptfoo & Langfuse Docs, OWASP Top 10 for LLM Applications 2025 — **[CONFIRMADO]**
