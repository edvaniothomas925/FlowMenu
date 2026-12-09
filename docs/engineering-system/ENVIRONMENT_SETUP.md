# 14 — ENVIRONMENT SETUP (`ENVIRONMENT_SETUP.md`)

> **Inventário Verificado:** Todas as verificações abaixo foram executadas sem alterações destrutivas no workspace `/app/applet` (actualmente dedicado ao produto **FlowMenu**).

---

## 1. O Que Já Existe e Foi Confirmado no Ambiente Actual

| Recurso / Ferramenta | Estado Real Confirmado | Detalhes Observados |
| :--- | :--- | :--- |
| **Node.js & npm** | **[CONFIRMADO — Disponível]** | Node `v22.23.5` (>= `20.19` exigido pelo `@google/adk`), npm `10.9.9`. |
| **Execução TypeScript & Playwright** | **[CONFIRMADO — Disponível]** | `tsx` (`/usr/local/bin/tsx` e `tsx@^4.21.0`), `npx`, e `playwright-cli` (`/usr/local/bin/playwright-cli` com Chromium headless). |
| **Dependências Core no Workspace Actual** | **[CONFIRMADO — FlowMenu]** | `zod@^4.6.7`, `express@^4.21.2`, `react@^19.0.1`, `tailwindcss@^4.3.3`, `typescript@^7.0.2`, `dotenv@^17.2.3`. *(Nota: estas pertencem ao projecto FlowMenu actual.)* |
| **Variáveis de Ambiente Detectadas** | **[CONFIRMADO — Nomes Apenas]** | `GEMINI_API_KEY` e `GOOGLE_RUNTIME` presentes no ambiente (valores não lidos por segurança; tier gratuito vs pago da chave não verificado). |
| **Skills de Sistema AI Studio** | **[CONFIRMADO — Disponível no Harness]** | 24 Skills em `/skills/system_skills/` (incluindo `gemini_api`, `gemini_interactions_api`, `frontend_design`, `securecoder_persona`, `computer_use`). |

---

## 2. O Que Falta / Bloqueios e Pré-Requisitos Pendentes

| Item em Falta | Impacto | Acção Necessária (Aguarda Autorização/Acesso) |
| :--- | :--- | :--- |
| **Repositório Git Inicializado (`.git`)** | Sem controlo de versão local nem integração GitHub Issues/PRs. | Ligar/clonar repositório GitHub dedicado (ou inicializar repo próprio separado para o sistema multiagente). |
| **CLIs Externas (`gh`, `vercel`, `wrangler`, `neonctl`, `semgrep`)** | Impede automação directa via linha de comandos local neste container. | Instalar/autenticar nas máquinas de dev/CI ou usar **GitHub Actions + MCP Servers** via tokens autorizados. |
| **Pacotes do Sistema Multiagente (`@google/adk`, `@google/genai`, `drizzle-orm`, `@neondatabase/serverless`, `vitest`, `promptfoo`)** | Ainda não instalados (conforme instrução de não construir nem instalar dependências pesadas antes de aprovação). | Solicitar autorização na Fase 0 para instalar no projecto multiagente dedicado. |
| **Projecto Neon Dedicado (3 Branches)** | O Neon actual serve apenas o FlowMenu; misturar tabelas de agentes com dados de restaurantes violaria isolamento. | Criar projecto Neon separado (`flowbusiness-engineering`) com branches `main`, `staging`, `qa-test`. |
| **Chave Paid Tier no Google AI Studio** | Necessária para usar `gemini-4-neon` e `gemini-4-carbon`, Batch API, Context Caching e garantir que o código não é usado para treino. | Confirmar/seleccionar billing account via **Settings > Secrets / Paid Model Flow** quando autorizado. |
| **Credenciais / Tokens com Least Privilege** | Sem `GITHUB_TOKEN`, `NEON_API_KEY`, `VERCEL_TOKEN`. | Provisionar tokens scoped apenas após aprovar a arquitectura e matriz de permissões. |

---

## 3. Regra de Separação Estrita de Ambientes

1. **Nunca partilhar base de dados** entre o FlowMenu (produto) e o sistema multiagente (plataforma de engenharia).
2. **Três ambientes isolados obrigatórios**:
   - `development`: Branch Neon local/dev, `ENABLE_PAID_HEAVY_MODELS=false` por defeito, orçamento cap baixo.
   - `qa / staging`: Branch Neon `qa-test` + GitHub Sandbox repo para testes de integração e Promptfoo.
   - `production`: Branch Neon `main`, `GEMINI_API_KEY` Paid Tier, deploys bloqueados sem aprovação humana e CI 100% verde.
3. **Variáveis de Ambiente**: Utilizar o ficheiro modelo não sensível em [templates/.env.engineering.example](./templates/.env.engineering.example). **Nunca** fazer commit de `.env` reais.

---

## 4. Checklist Rápido Antes de Iniciar a Construção (Fase 0)

- [ ] Aprovar arquitectura (`@google/adk` TS + `@google/genai` + Neon/Drizzle + Vercel + GitHub Actions).
- [ ] Confirmar criação do repositório dedicado ao sistema multiagente (separado do FlowMenu).
- [ ] Confirmar criação do projecto Neon dedicado (`qa-test`, `staging`, `main`).
- [ ] Autorizar instalação dos pacotes npm da Fase 1 (`@google/genai`, `@google/adk`, `drizzle-orm`, `@neondatabase/serverless`, `vitest`, `promptfoo`).
- [ ] Configurar chave Gemini Paid Tier e tecto mensal de gastos na consola Google Cloud / AI Studio.
- [ ] Configurar GitHub App / Fine-grained PAT apenas para os repositórios FlowBusiness autorizados.
