# 04 — SKILLS REGISTRY (`SKILLS_REGISTRY.md`)

> **Classificação:** Especificação baseada no padrão aberto **Agent Skills (`agentskills.io`)** **[CONFIRMADO]** + mecanismo de governação e selecção dinâmica **[RECOMENDADO]**.

---

## 1. Descoberta e Padrão de Skills

### Fontes Verificadas
1. **Padrão Aberto Agent Skills (`agentskills.io`)** **[CONFIRMADO]**:
   - Cada Skill é uma pasta contendo obrigatoriamente `SKILL.md` (frontmatter YAML com `name`, `description` + instruções procedurais em Markdown) e subpastas opcionais `references/`, `scripts/`, `templates/`.
   - **Progressive Disclosure**: Os agentes carregam inicialmente apenas o índice (`name` + `description`), lendo o corpo completo da Skill apenas quando a tarefa exige.
2. **Repositório Oficial Anthropic (`github.com/anthropics/skills`)** **[CONFIRMADO]**:
   - Referência oficial mantida pela Anthropic para padrões de UI/UX (`frontend-design`), criação de servidores MCP, automação documental e boas práticas de engenharia.
3. **Skills Nativas do Ambiente AI Studio Build (`/skills/system_skills/`)** **[CONFIRMADO — 24 Skills Locais]**:
   - Já disponíveis neste ambiente para operação assistida no AI Studio, incluindo `frontend_design`, `gemini_api`, `gemini_interactions_api`, `securecoder_persona`, `computer_use`, `ultra_mode`, `pwa_integration`, `realtime_guidelines`, `cloudsql-setup`, `applet_seo`, entre outras.
4. **Skills Internas FlowBusiness (A Criar no Repositório)** **[RECOMENDADO]**:
   - Versionadas em Git junto do código, auditadas internamente e sem dependência externa não confiável.

> **Nota Importante:** No runtime de produção próprio da FlowBusiness (Vercel/Node.js com `@google/adk`), não existe carregamento automático mágico das Skills do AI Studio — o nosso sistema implementará um **Skill Loader** explícito que lê os ficheiros `SKILL.md` versionados e injecta apenas os seleccionados no contexto do agente autorizado.

---

## 2. Catálogo Estruturado de Skills

| ID / Nome | Especialidade | Origem | Versão | Ferramentas Requeridas | Dependências | Compatibilidade | Estado de Validação |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `gemini-api` | IA / `@google/genai` | Sistema AI Studio | 1.0 | Leitura | `@google/genai >= 2.29.1` | Runtime Node/TS | **[CONFIRMADO / VALIDADO]** |
| `gemini-interactions-api` | Agentes & Decisions API | Sistema AI Studio | 1.0 | Leitura | `@google/genai >= 3.2.0` | Runtime Node/TS | **[CONFIRMADO / VALIDADO]** |
| `frontend-design` | UI/UX & Design | Sistema AI Studio / `anthropics/skills` | 1.0 | Leitura | React + Tailwind | Frontend Web | **[CONFIRMADO / VALIDADO]** |
| `securecoder-persona` | Segurança Aplicacional | Sistema AI Studio | 1.0 | Leitura | Zod / Auth | Full-Stack | **[CONFIRMADO / VALIDADO]** |
| `pwa-integration` | PWA / Offline-First | Sistema AI Studio | 1.0 | Leitura | `vite-plugin-pwa` | Vite / React | **[CONFIRMADO / VALIDADO]** |
| `computer-use` | E2E / Browser CLI | Sistema AI Studio | 1.0 | `playwright-cli` | Chromium headless | Local / CI | **[CONFIRMADO / VALIDADO]** |
| `flowbusiness-angola-context` | Negócio & Kz & Redes Móveis | Interna FlowBusiness | 0.1 (Draft) | Leitura | — | Todos os Agentes | **[PENDENTE DE CRIAÇÃO]** |
| `neon-drizzle-safe-db` | BD PostgreSQL / Neon | Interna FlowBusiness | 0.1 (Draft) | Neon MCP (Dev/QA) | `drizzle-orm`, `@neondatabase/serverless` | Database Eng. | **[PENDENTE DE CRIAÇÃO]** |
| `vercel-serverless-ops` | Deploy & Serverless | Interna FlowBusiness | 0.1 (Draft) | Vercel CLI/MCP | `vercel.json` | DevOps Eng. | **[PENDENTE DE CRIAÇÃO]** |
| `owasp-llm-agent-audit` | Auditoria IA & MCP | Interna FlowBusiness | 0.1 (Draft) | Semgrep / Promptfoo | — | Security Eng. | **[PENDENTE DE CRIAÇÃO]** |
| `multi-tenant-isolation` | Segurança SaaS B2B | Interna FlowBusiness | 0.1 (Draft) | Leitura + Vitest | Drizzle/Prisma | Backend & Security | **[PENDENTE DE CRIAÇÃO]** |
| `vitest-playwright-tdd` | Testes Automatizados | Interna FlowBusiness | 0.1 (Draft) | Vitest + Playwright | Node 22+ | QA Eng. | **[PENDENTE DE CRIAÇÃO]** |

---

## 3. Política de Segurança para Skills (Conteúdo Não Confiável)

Nenhuma Skill externa (GitHub, blogs, registos comunitários) pode ser activada sem passar pelo protocolo de 5 passos:

1. **Inspecção Humana + Security Engineer**: Ler 100% do `SKILL.md` e quaisquer scripts em `scripts/`.
2. **Proibição de Auto-Execução**: Scripts contidos numa Skill nunca são executados automaticamente pelo agente.
3. **Verificação de Política**: Rejeitar qualquer Skill que instrua a:
   - Ler/enviar `.env`, chaves, tokens ou URLs externos não listados.
   - Ignorar validações Zod, RLS, permissões ou aprovações humanas.
   - Desactivar scanners, testes ou logs de auditoria.
4. **Fixação por Hash / Tag**: Skills externas aprovadas são copiadas (vendored) para o repositório FlowBusiness com hash SHA-256 registado na tabela `skills` (sem puxar alterações remotas silenciosas em runtime).
5. **Isolamento de Escopo**: O `frontend_engineer` nunca carrega Skills de migração de BD; o `database_engineer` só acede a Skills de BD.

---

## 4. Mecanismo de Selecção Dinâmica de Skills **[RECOMENDADO]**

Para evitar enviar todas as Skills em todos os prompts (poupança de ~60–80% de tokens de sistema):

1. **Passo 1 — Filtro por Papel (Determinístico)**: A tabela `skills` filtra apenas Skills compatíveis com o `agent_id` alvo e com `validation_status = 'APPROVED'`.
2. **Passo 2 — Matching Rápido**:
   - Se a categoria da Issue (`SECURITY`, `BUG`, `FEATURE`, etc.) e as tags de ficheiros (`*.tsx`, `src/db/**`, `.github/**`) determinarem exactamente 1–3 Skills, o router determinístico selecciona-as a **custo zero de IA**.
   - Em tarefas ambíguas, `gemini-decision-1` (`choice`) ou `gemini-3.1-flash-lite` escolhe até **3 Skills** a partir apenas do título e `description` curta (~50 tokens/skill).
3. **Passo 3 — Registo Obrigatório**: Os IDs e versões das Skills carregadas são gravados em `executions.skills_used` e `messages.context.skills_loaded` para auditoria e correlação de qualidade.
