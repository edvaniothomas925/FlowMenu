# FlowMenu — Relatório de Auditoria do Repositório (`FLOWMENU_AUDIT_REPORT.md`)

**Data:** 2026-12-22  
**Branch alvo:** `main` (`https://github.com/edvaniothomas925/FlowMenu`)  
**Nota de sincronização Git:** este ambiente não contém pasta `.git`, CLI `gh` nem `GITHUB_TOKEN`, pelo que **não foi possível comparar directamente nem fazer push para o remoto GitHub**. A auditoria foi executada sobre 100% dos ficheiros presentes no workspace local.

---

## 1. Contagem e Classificação dos Ficheiros

- **Ficheiros inspeccionados no início da sessão (excluindo `node_modules`, `dist`, `dev-dist`, `.playwright-cli`, `src/generated` e `.env`):** `209`
- **Ficheiros após limpeza e adição dos utilitários de limpeza de teste:** `195` (`16` removidos, `2` criados: `scripts/cleanup-test-data.mjs` e `src/server/db/cleanupTestData.test.ts` + este relatório e `FLOWMENU_CLEANUP_REPORT.md` no final).

| Categoria | Quantidade / Áreas | Classificação |
| --- | --- | --- |
| Código frontend (`src/pages/`, `src/components/`, `src/context/`, `src/hooks/`, `src/services/`, `src/types/`, `src/utils/`) | Todos activos via React Router / imports directos ou dinâmicos | **MANTER** |
| Domínio partilhado e testes (`src/shared/*`) | Regras puras determinísticas e suites `*.test.ts` | **MANTER** |
| Backend Express, segurança, serviços e testes (`src/server/*`, `api/index.ts`) | API multi-tenant, RBAC, rate limiting, CSRF, SSE, Prisma 7 | **MANTER** (`env.ts` e `logger.ts` **SIMPLIFICADOS**) |
| Entrypoint local (`server.ts`) | Removida execução automática de migrations no arranque | **SIMPLIFICAR** |
| Schema e migrations (`prisma/schema.prisma`, `prisma/migrations/0001`–`0009`, `prisma.config.ts`) | 28 modelos, 12 enums, 9 migrations intactas e `finished: true` em Neon | **MANTER** |
| Assets públicos e demo (`public/demo/*`, `src/assets/images/*`, ícones PWA) | 100% referenciados por código ou seed demo | **MANTER** |
| Scripts operacionais (`scripts/vercel-db-sync.mjs`, `scripts/cleanup-test-data.mjs`) | Migrations manuais controladas + limpeza dry-run segura | **MANTER** |
| Documentação activa (`README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/architecture.md`) | Actualizados para Prisma `7.10.1` e política manual | **SIMPLIFICAR** |
| Relatórios antigos, `bun.lock` e template `.env.engineering.example` | 16 ficheiros históricos/redundantes | **REMOVER** (removidos) |

---

## 2. Estado Real da Migração Prisma

- **Versão instalada e gerada:** `prisma@7.10.1`, `@prisma/client@7.10.1`, `@prisma/adapter-neon@7.10.1`, `@prisma/adapter-pg@7.10.1`.
- **Imports legados `@prisma/client`:** `0` ocorrências em `src/`, `api/`, `server.ts` e `scripts/`.
- **`npx prisma validate`:** PASS.
- **`npx prisma migrate status` (read-only em Neon `neondb`):** `9 migrations found`, `Database schema is up to date!`.

---

## 3. Auditoria de Variáveis de Ambiente

- **Eliminadas do `.env.example` / código:**
  - `GEMINI_API_KEY` (zero consumidores no código).
  - `FLOWMENU_LOG_LEVEL` (alias duplicado removido de `src/server/security/logger.ts`; mantido apenas `LOG_LEVEL`).
  - `VITE_GOOGLE_CLIENT_ID` (alias duplicado removido de `src/server/config/env.ts`; mantido apenas `GOOGLE_CLIENT_ID`).
  - `AUTO_DEV_MIGRATE` (removido de `server.ts` junto com auto-migrations no arranque).
- **Mantidas em 3 grupos no `.env.example`:**
  - **Grupo A (Aplicação / Vercel mínimo):** `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `APP_URL`, `LOG_LEVEL`.
  - **Grupo B (Opcionais conforme activação):** `CORS_ORIGIN` (deriva de `APP_URL` se vazia), `GOOGLE_CLIENT_ID`, `GOOGLE_OAUTH_REDIRECT_URI`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `FLOWBUSINESS_PAYMENT_BANK`, `FLOWBUSINESS_PAYMENT_IBAN`, `FLOWBUSINESS_PAYMENT_HOLDER`, `FLOWBUSINESS_MULTICAIXA_PHONE`, `FLOWBUSINESS_SUPPORT_WHATSAPP`, `ENABLE_DEMO_ACCOUNTS`, `ALLOW_DEV_ORIGINS` (Resend removido — recuperação de acesso por código autorizado pelo Super Admin).
  - **Grupo C (CLI manual de migrations — não colocar na Vercel):** `FLOWMENU_TARGET_ENV`, `EXPECTED_NEON_HOST`, `EXPECTED_DB_NAME`, `PRODUCTION_NEON_HOST`.

---

## 4. Auditoria de Dependências e Segurança

- **Dependências removidas:** `motion` (zero imports em `src/`), `autoprefixer` (Tailwind v4 usa `@tailwindcss/vite`, sem `postcss.config`).
- **Pacote renomeado:** `react-example` → `flowmenu` em `package.json` e sincronizado em `package-lock.json`.
- **`npm audit --omit=dev`:** `0 critical`, `4 high` (todas em dependências de CLI do `prisma@7.10.1`: `effect` via `@prisma/config` e `mysql2`, não usadas pelo runtime PostgreSQL/Express).
- **`npm audit` completo:** `0 critical`, `4 high`, `4 moderate`.
- **Protecções preservadas:** hashing `scrypt`, sessões persistentes + `RevokedToken`, cookies `HttpOnly`/`Secure`/`SameSite=None`/`Partitioned` + CSRF, RBAC multi-tenant, `SELECT ... FOR UPDATE`, `pg_advisory_xact_lock`, Zod v4, rate limiting PostgreSQL e redacção automática de segredos/PII nos logs.

---

## 5. Resultados de Testes e Verificação

- `npx prisma validate`: **PASS**.
- `npm test`: **174/174 PASS** (`0` falhas; inclui `cleanupTestData.test.ts`).
- `npm run lint` (`tsc --noEmit`): **PASS** (`0` erros).
- `npm run build` (`vite build`): **PASS**.
- `npm run test:neon:staging`: **4/4 SKIP** (bloqueio fail-closed preservado).
- `npm run test:cleanup:plan`: **PASS** (read-only; `0` registos de teste encontrados sem `--include-demo`).
- `npm run test:cleanup:plan -- --include-demo`: **PASS** (identificou exactamente os `3` estabelecimentos demo, `4` contas demo, `32` produtos, `9` pedidos, sem apagar nada).
- Browser real (Chromium headless): `GET /api/health` (`200`, `28/28` tabelas), `/` e `/explorar` (`4` cards live, `0` erros de consola).

---

## 6. Pendências Externas Reais

1. **Sincronização com GitHub (`main`):** como não há `.git` / `GITHUB_TOKEN` neste ambiente, é necessário copiar o workspace validado para o repositório local `edvaniothomas925/FlowMenu` e fazer commit/push na `main` (guardando checkpoint anterior).
2. **Testes end-to-end com escrita real em dados de teste:** executar contra um estabelecimento `test-flowmenu-*` na BD de destino e depois limpar com `npm run test:cleanup:plan` → `npm run test:cleanup:execute`.
3. **Configuração na Vercel:** actualizar variáveis de ambiente para o Grupo A (+ opcionais activos do Grupo B) e remover `GEMINI_API_KEY`, `FLOWMENU_LOG_LEVEL` e `VITE_GOOGLE_CLIENT_ID` se existirem.
