# FlowMenu — Relatório de Recuperação e Inventário de Ambiente (`FLOWMENU_RECOVERY_REPORT.md`)

**Data:** 2026-12-10  
**Projecto:** FlowMenu (`edvaniothomas925/FlowMenu`)  
**Empresa:** FlowBusiness  
**Workspace Local Auditado:** `/app/applet`

---

## 1. Resumo Executivo da Fase A (Discovery)

A inspecção completa do workspace `/app/applet` confirma que o código aplicacional da migração para **Prisma `7.10.1`** está presente, compilável e coberto por **171 testes unitários e de integração com mocks (`0` falhas)**, preservando os **28 modelos**, **12 enums** e **9 migrations SQL**.

Contudo, foram detectadas **inconsistências operacionais críticas** no estado do workspace relativamente aos requisitos de entrega em Git, Neon Staging e Vercel Preview:
1. **Controlo Git ausente localmente:** `/app/applet` **não contém** o directório `.git` (`git status` → `fatal: not a git repository`), e não existem ferramentas `gh` nem variáveis `GITHUB_TOKEN`/`GH_TOKEN`.
2. **Identidade Neon Staging não confirmada:** o ficheiro `.env` define apenas `DATABASE_URL` e `DIRECT_URL` sem qualquer variável de identidade (`FLOWMENU_TARGET_ENV`, `EXPECTED_NEON_HOST`, `EXPECTED_DB_NAME`, `PRODUCTION_NEON_HOST`, `NEON_API_KEY`, `NEON_PROJECT_ID`, `EXPECTED_NEON_BRANCH_NAME`/`ID`).
3. **Ambiente Vercel remoto indisponível localmente:** `vercel` CLI não está instalada e `VERCEL`, `VERCEL_ENV`, `VERCEL_URL` e `VERCEL_TOKEN` não estão definidos.
4. **Resíduos e ficheiros divergentes do relatório de limpeza anterior:** `bun.lock` foi recriado durante a instalação de pacotes (`bun add`) e o ficheiro `docs/engineering-system/templates/.env.engineering.example` permaneceu no disco apesar de `REPOSITORY_CLEANUP_REPORT.md` ter registado a remoção da pasta `docs/engineering-system/`.

---

## 2. Estado de Ferramentas e Variáveis de Ambiente

### Ferramentas do Sistema Verificadas
| Ferramenta | Disponibilidade | Caminho / Estado |
| --- | --- | --- |
| `git` | Disponível | `/usr/bin/git` *(sem repositório `.git` inicializado em `/app/applet`)* |
| `bun` | Disponível | `/usr/local/bin/bun` |
| `npm` / `npx` | Disponível | `/usr/local/bin/npm`, `/usr/local/bin/npx` |
| `gh` (GitHub CLI) | **Não disponível** | Ausente |
| `vercel` (Vercel CLI) | **Não disponível** | Ausente |
| `neonctl` (Neon CLI) | **Não disponível** | Ausente |

### Presença de Variáveis Críticas (Booleano — Sem Exposição de Valores)
| Variável | Presente (`process.env` ou `.env`) | Localização |
| --- | --- | --- |
| `DATABASE_URL` | `true` | Apenas `.env` |
| `DIRECT_URL` | `true` | Apenas `.env` |
| `FLOWMENU_TARGET_ENV` | `false` | — |
| `RUN_NEON_STAGING_TESTS` | `false` | — |
| `EXPECTED_NEON_HOST` | `false` | — |
| `EXPECTED_DB_NAME` | `false` | — |
| `PRODUCTION_NEON_HOST` | `false` | — |
| `NEON_API_KEY` / `NEON_PROJECT_ID` | `false` / `false` | — |
| `EXPECTED_NEON_BRANCH_NAME` / `ID` | `false` / `false` | — |
| `VERCEL` / `VERCEL_ENV` / `VERCEL_URL` / `VERCEL_TOKEN` | `false` | — |
| `GITHUB_TOKEN` / `GH_TOKEN` | `false` | — |

---

## 3. Inventário de Ficheiros do Workspace

### 3.1. Estrutura na Raiz (`/`)
- **Configuração e Build:** `package.json`, `package-lock.json`, `bun.lock` *(recriado por `bun add`)*, `tsconfig.json`, `vite.config.ts`, `vercel.json`, `prisma.config.ts`, `index.html`, `metadata.json`, `.env.example`, `.gitignore`.
- **Entrypoints do Servidor:** `server.ts`, `api/index.ts`, `scripts/vercel-db-sync.mjs`.
- **Documentação Base & Relatórios Prévios:** `README.md`, `SECURITY.md`, `CONTRIBUTING.md`, `REPOSITORY_CLEANUP_REPORT.md`, `STAGING_SAFETY_HARDENING_REPORT.md`, `PRISMA_MIGRATION_ASSESSMENT.md`, `PRISMA_7_MIGRATION_REPORT.md`, `FLOWMENU_FINAL_STAGING_AUDIT.md`.
- **Novos Relatórios da Missão (Fases A–K):** `FLOWMENU_RECOVERY_REPORT.md`, `FLOWMENU_PRISMA7_FILE_MANIFEST.md`, `FLOWMENU_PRISMA7_TRANSFER_GUIDE.md`, `FLOWMENU_SECURITY_AUDIT.md`, `FLOWMENU_NEON_SETUP_REQUIRED.md`, `FLOWMENU_NEON_STAGING_REPORT.md`, `FLOWMENU_VERCEL_PREVIEW_REPORT.md`, `FLOWMENU_ARCHITECTURE_RISK_REPORT.md`, `FLOWMENU_GIT_REPORT.md`, `FLOWMENU_EXECUTION_LOG.md`.
- **Ambiente Privado Local (ignorado no `.gitignore`):** `.env`.

### 3.2. Base de Dados e Prisma (`prisma/` e `src/generated/prisma/`)
- `prisma/schema.prisma`: `28` modelos, `12` enums, `generator client` configurado para `provider = "prisma-client"` (ESM + `.ts`) e `output = "../src/generated/prisma"`.
- `prisma/migrations/`: **9 migrations SQL preservadas** (`0001_init` a `0009_reconcile_auth_sessions_and_customer_experience`) + `migration_lock.toml`.
- `prisma.config.ts`: configuração Prisma 7 apontando para `prisma/schema.prisma` e `prisma/migrations`, priorizando `DIRECT_URL` com fallback `DATABASE_URL`.
- `src/generated/prisma/**`: cliente Prisma `7.10.1` gerado localmente (`client.ts`, `browser.ts`, `enums.ts`, `commonInputTypes.ts`, `models.ts`, `internal/*`, `models/*`).

### 3.3. Aplicação (`src/` e `public/`)
- **Backend (`src/server/`):** `app.ts`, `config/env.ts` (+ teste), `db/prisma.ts`, `db/authSchemaSync.ts`, `db/customerSchemaSync.ts`, `db/paymentSchemaSync.ts`, `db/seedDemoPlans.ts`, `db/prisma.test.ts`, `db/prisma7.neon.integration.test.ts`, `events/` (`orderAlerts.ts`, `sseStream.ts`, `sseStream.test.ts`), `middleware/` (`auth.ts`, `planGate.ts`, `planGate.test.ts`), `routes/` (12 ficheiros de rotas + 3 suites de teste), `security/` (7 módulos + 7 suites de teste), `services/` (5 serviços + 1 suite de teste).
- **Frontend & Partilhado (`src/`):** `App.tsx`, `main.tsx`, `index.css`, `pages/` (6 páginas), `components/` (componentes gerais, `dashboard/*`, `admin/*`), `context/AuthContext.tsx`, `hooks/`, `services/` (`api.ts`, `offlineAuthVault.ts` + teste, `offlineMediaCache.ts` + teste), `shared/` (15 módulos + 15 suites de teste), `types/` (4 ficheiros), `utils/compressImage.ts`, `assets/images/` (3 imagens).
- **Activos Estáticos (`public/`):** ícones PWA, assets demo e manifesto estático.

---

## 4. Ficheiros Adicionados, Modificados, Divergentes e Ausentes

### Adicionados / Modificados na Migração Prisma 7 & Hardening Actual
- **Criados na migração Prisma 7:** `prisma.config.ts`, `src/generated/prisma/**`, `src/server/db/prisma7.neon.integration.test.ts`, `PRISMA_7_MIGRATION_REPORT.md`, `FLOWMENU_FINAL_STAGING_AUDIT.md`.
- **Actualizados nesta sessão (Fases C–E):**
  - `package-lock.json` — actualizado via `npm audit fix` para eliminar vulnerabilidade crítica de `cross-spawn` (`7.0.6` → `7.1.2`).
  - `src/server/db/prisma7.neon.integration.test.ts` — endurecido `ensureStagingGate()` (exigência explícita de `PRODUCTION_NEON_HOST`, `EXPECTED_NEON_HOST` e `EXPECTED_DB_NAME`, bloqueio `VERCEL === '1'`/`VERCEL_ENV === 'production'`) e adicionado teste real de isolamento multi-tenant (`findFirst` nulo e `updateMany` `count: 0` entre tenants distintos).
- **Actualizados anteriormente no ciclo Prisma 7:** `package.json`, `prisma/schema.prisma`, `vercel.json`, `server.ts`, `scripts/vercel-db-sync.mjs`, `README.md`, 26 módulos de servidor/testes com imports de `src/generated/prisma/client.ts` (além de `prisma7.neon.integration.test.ts`).

### Resíduos / Inconsistências Encontradas
1. **`bun.lock` reintroduzido:** removido anteriormente em `REPOSITORY_CLEANUP_REPORT.md`, mas recriado quando `bun add` foi executado durante a instalação de dependências Prisma 7. Deve ser removido ao sincronizar para o repositório Git oficial (`npm` + `package-lock.json`).
2. **`docs/engineering-system/templates/.env.engineering.example`:** subdirectório residual ainda existente no disco apesar de `REPOSITORY_CLEANUP_REPORT.md` indicar remoção total de `docs/engineering-system/`. Não é importado pelo código aplicacional, mas deve ser excluído do commit público de `feat/prisma-7-migration`.
3. **Ausência de `.git`:** impede execução directa de `git diff`, `git log`, criação local da branch `feat/prisma-7-migration` e commits neste ambiente — exigindo manifesto e guia de transferência manual (ver `FLOWMENU_PRISMA7_FILE_MANIFEST.md` e `FLOWMENU_PRISMA7_TRANSFER_GUIDE.md`).

---

## 5. Verificação de Segredos no Código

Pesquisa no código-fonte e configuração confirma:
- **Zero segredos reais** (`DATABASE_URL`, `DIRECT_URL`, chaves API, tokens) em ficheiros versionáveis.
- Valores em `*.test.ts` (`logger.test.ts`, `env.test.ts`, `prisma.test.ts`, `api.integration.test.ts`) e `.env.example` são estritamente placeholders ou dados sintéticos de teste.
- `.env` encontra-se protegido no `.gitignore` e **não** deve ser copiado no manifesto de transferência para o GitHub.
