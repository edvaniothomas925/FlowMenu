# 08 — MODEL ROUTING STRATEGY (`MODEL_ROUTING_STRATEGY.md`)

> **Classificação:** Baseado na lista de modelos activos do SDK `@google/genai` e preços oficiais consultados **[CONFIRMADO]** + heurística de roteamento e fallback FlowBusiness **[RECOMENDADO]**.

---

## 1. Catálogo Activo Verificado (Proibição de Modelos Obsoletos)

**Estritamente proibido** utilizar modelos descontinuados (`gemini-1.5-*`, `gemini-2.0-*`, `gemini-pro`, ou `gemini-4-argon` que será descontinuado/redireccionado em Dezembro de 2026).

| Tier | Modelo Oficial (`@google/genai`) | Tier de Chave Necessário | Perfil de Uso no Sistema Multiagente |
| :--- | :--- | :--- | :--- |
| **Tier 0 — Decisão / Routing** | `gemini-decision-1` (Decisions API, `v1beta`) | Standard / Paid | Classificação binária (`noul`), escolha múltipla (`choice`: que agentes/Skills activar) e rubrica (`score`) com **0 tokens de saída**. |
| **Tier 1 — Económico / Leve** | `gemini-3.1-flash-lite` (`ThinkingLevel.MINIMAL`) | Free / Paid | Extracção simples, formatação de changelogs, sumários curtos, linting de metadados e validação básica de schema. |
| **Tier 2 — Equilibrado / Rápido** | `gemini-4-hydrogen` (`ThinkingLevel.LOW` / `MEDIUM`) | Free / Paid (Paid recomendado p/ privacidade) | Copy UI/UX, documentação técnica, geração de fixtures de teste, revisão preliminar e tarefas simples do Orchestrator. |
| **Tier 3 — Engenharia & Código** | `gemini-4-neon` (`ThinkingLevel.MEDIUM` / `HIGH` / `XHIGH`) | **Paid Tier Obrigatório** | Implementação React/TS, APIs Express/Vercel, SQL Drizzle/Prisma, testes complexos e orquestração multi-passo. |
| **Tier 4 — Raciocínio Profundo & Segurança** | `gemini-4-carbon` (`ThinkingLevel.HIGH`) | **Paid Tier Obrigatório** | Arquitectura de sistemas críticos, modelação de ameaças, auditoria `Security Engineer`, root-cause debugging difícil. |
| **Opcional Edge — Workers AI** | Modelos open-weights Cloudflare Workers AI | Cloudflare Free (10k Neurons/dia) | Apenas pré-filtragem ou embeddings não sensíveis quando se quiser poupar quota Gemini em tarefas auxiliares. |

> **Aviso de Privacidade [CONFIRMADO]:** No **Free Tier** da Gemini API, a Google pode utilizar prompts e respostas para melhorar os seus produtos. Para código proprietário de clientes FlowBusiness, o ambiente de produção deve operar com **Paid Tier** (onde os dados **não** são usados para treino).

---

## 2. Matriz de Decisão por Complexidade e Agente

| Complexidade da Tarefa | Exemplos Reais | Agentes | Modelo Principal | `thinkingLevel` | Fallback Seguro |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Trivial / Roteamento** | Classificar Issue, escolher até 3 Skills, validar se falta informação | Router / `orchestrator` | `gemini-decision-1` ou `gemini-3.1-flash-lite` | `MINIMAL` (Flash-Lite) | `gemini-4-hydrogen` (`LOW`) |
| **Simples** | Resumir PR, actualizar copy PT-AO, gerar changelog, verificar acessibilidade textual | `ui_ux_designer`, docs | `gemini-4-hydrogen` | `LOW` | `gemini-3.1-flash-lite` |
| **Intermédia** | Novo componente React, endpoint Zod + Drizzle, testes unitários/E2E, code review padrão | `frontend_engineer`, `backend_engineer`, `qa_engineer`, `code_reviewer`, `devops_engineer` | `gemini-4-neon` (ou `4-hydrogen` em tarefas simples de UI/testes) | `MEDIUM` | `gemini-4-hydrogen` (`HIGH`) |
| **Complexa / Crítica** | Auditoria OWASP multi-tenant, desenho de arquitectura nova, migração SQL crítica, bug de concorrência | `security_engineer`, `product_architect`, `database_engineer` | `gemini-4-carbon` (ou `4-neon` `XHIGH`) | `HIGH` (`4-carbon`) / `XHIGH` (`4-neon`) | Escalar para revisão humana se `4-carbon` indisponível |

---

## 3. Regras Técnicas Obrigatórias de SDK (`@google/genai`)

1. **Parâmetros Proibidos nos Modelos Gemini 4**: Nunca enviar `temperature`, `topP`, `topK`, `candidateCount` ou `thinkingBudget` para `gemini-4-hydrogen`, `gemini-4-neon` ou `gemini-4-carbon` (causam erro `400`). Controlar profundidade exclusivamente via `thinkingConfig.thinkingLevel`.
2. **Atenção ao `maxOutputTokens`**: Inclui tokens de raciocínio + resposta; definir tamanho desejado na `systemInstruction` em vez de truncar agressivamente via `maxOutputTokens`.
3. **Execução Exclusiva Server-Side**: Toda chamada `@google/genai` corre no servidor com `apiKey` injectada via ambiente.
4. **Otimizações de Custo Nativas**:
   - **Context Caching**: Activar implicitamente/explicitamente para contextos repetitivos grandes (ex.: regras globais do repositório + schema Drizzle > 32k tokens).
   - **Batch API (50% desconto)**: Usar para auditorias nocturnas, revisão em massa de documentação ou baterias de avaliação offline que não exijam resposta em tempo real.

---

## 4. Controlo de Loops, Quotas e Circuit Breakers **[RECOMENDADO]**

- **Detector de Loop Semântico**: Se um agente invocar a mesma ferramenta com os mesmos argumentos **2 vezes seguidas** sem alteração de estado, ou devolver o mesmo erro de compilação **3 vezes**, a execução é abortada (`BLOCKED`) e devolvida ao `orchestrator` / humano.
- **Tectos Rígidos por Execução**:
  - Máximo de **6 turnos** por tarefa individual.
  - Máximo de **120.000 tokens de entrada** e **24.000 tokens de saída/thinking** por tarefa padrão (ajustável apenas em auditorias explícitas).
  - Se o gasto acumulado no mês atingir **80%** do orçamento do projecto, o router faz downgrade automático de `4-carbon` → `4-neon` e notifica o administrador; aos **100%**, bloqueia novas execuções não críticas.
