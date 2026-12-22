# FlowMenu — Manifesto de Ficheiros para Transferência (`FLOWMENU_PRISMA7_FILE_MANIFEST.md`)

**Branch de Destino no Repositório `edvaniothomas925/FlowMenu`:** `feat/prisma-7-migration`  
**Motivo:** O workspace `/app/applet` não possui directório `.git` nem credenciais GitHub (`GITHUB_TOKEN`/`GH_TOKEN`/`gh`). Este manifesto lista exactamente o que deve ser adicionado, actualizado, removido ou ignorado ao sincronizar com um clone limpo de `edvaniothomas925/FlowMenu`.

---

## 1. Ficheiros Novos a Adicionar (Migração Prisma 7 + Auditoria)

### Configuração & Runtime Prisma 7
- `prisma.config.ts`
- `src/server/db/prisma7.neon.integration.test.ts`

### Cliente Prisma Gerado (opcional no Git — gerado por `postinstall` / `vercel-build`, ou versionado para consistência imediata de `tsc`)
- `src/generated/prisma/**` *(nota: se optar por não versionar código gerado no Git, confirmar que `npm ci` executa `postinstall: prisma generate` antes de `tsc` e adicionar `src/generated/prisma/` ao `.gitignore`; no estado actual está incluído em `vercel.json` `includeFiles`)*

### Relatórios de Engenharia, Auditoria e Operação
- `FLOWMENU_RECOVERY_REPORT.md`
- `FLOWMENU_PRISMA7_FILE_MANIFEST.md`
- `FLOWMENU_PRISMA7_TRANSFER_GUIDE.md`
- `FLOWMENU_SECURITY_AUDIT.md`
- `FLOWMENU_NEON_SETUP_REQUIRED.md`
- `FLOWMENU_NEON_STAGING_REPORT.md`
- `FLOWMENU_VERCEL_PREVIEW_REPORT.md`
- `FLOWMENU_ARCHITECTURE_RISK_REPORT.md`
- `FLOWMENU_GIT_REPORT.md`
- `FLOWMENU_FINAL_STAGING_AUDIT.md`
- `FLOWMENU_EXECUTION_LOG.md`
- `PRISMA_7_MIGRATION_REPORT.md`
- `PRISMA_MIGRATION_ASSESSMENT.md` *(caso deseje manter o histórico técnico na branch; se o repo for público no futuro, rever visibilidade dos relatórios antes de merge na `main`)*

---

## 2. Ficheiros Existentes a Actualizar

### Dependências, Schema, Build e Arranque
- `package.json` (`prisma@7.10.1`, `@prisma/client@7.10.1`, `@prisma/adapter-neon@7.10.1`, `@prisma/adapter-pg@7.10.1`, `@neondatabase/serverless@^1.2.2`, `pg@^8.23.1`, `@types/pg@^8.23.1`, `ws@^8.23.2`, `@types/ws@^8.18.2`, script `test:neon:staging`)
- `package-lock.json` *(inclui `cross-spawn@7.1.2` após `npm audit fix`)*
- `prisma/schema.prisma` (`generator client` com `provider = "prisma-client"`, `output = "../src/generated/prisma"`, `moduleFormat = "esm"`, e remoção de `url`/`directUrl` em `datasource db`)
- `vercel.json` (`functions["api/index.ts"].includeFiles` com `{prisma/**,src/generated/prisma/**,node_modules/@prisma/client/runtime/query_compiler_fast_bg.postgresql.*}`)
- `server.ts` (limpeza segura de `globalThis.__dirname` em dev para compatibilidade ESM/VitePWA, `DIRECT_URL` no auto-sync local e `disconnectPrismaClient` em `SIGINT`/`SIGTERM`)
- `scripts/vercel-db-sync.mjs` (migração para `PrismaClient` gerado + `PrismaNeon`/`PrismaPg`, cast `::text` em `current_database()`, bloqueios fail-closed de Preview/Production)
- `README.md` (referências actualizadas para Prisma `7.10.1`, `prisma.config.ts` e `npm run test:neon:staging`)

### Camada de Servidor & Testes (Actualizados para Prisma 7 / `src/generated/prisma/client.ts`)
- `src/server/db/prisma.ts`
- `src/server/db/prisma.test.ts`
- `src/server/db/authSchemaSync.ts`
- `src/server/db/customerSchemaSync.ts`
- `src/server/db/paymentSchemaSync.ts`
- `src/server/db/seedDemoPlans.ts`
- `src/server/config/env.ts`
- `src/server/config/env.test.ts`
- `src/server/middleware/auth.ts`
- `src/server/middleware/planGate.ts`
- `src/server/middleware/planGate.test.ts`
- `src/server/security/jwt.ts`
- `src/server/security/jwt.test.ts`
- `src/server/security/session.ts`
- `src/server/services/auditLog.ts`
- `src/server/services/notifications.ts`
- `src/server/services/restaurantQuota.ts`
- `src/server/services/subscriptionEnforcement.ts`
- `src/server/routes/admin.routes.ts`
- `src/server/routes/auth.routes.ts`
- `src/server/routes/categories.routes.ts`
- `src/server/routes/customer.routes.ts`
- `src/server/routes/menus.routes.ts`
- `src/server/routes/notifications.routes.ts`
- `src/server/routes/orders.routes.ts`
- `src/server/routes/products.routes.ts`
- `src/server/routes/public.routes.ts`
- `src/server/routes/restaurants.routes.ts`
- `src/server/routes/themes.routes.ts`
- `src/server/routes/api.integration.test.ts`
- `src/server/routes/hardening.test.ts`
- `src/server/routes/restaurants.quota.test.ts`

---

## 3. Ficheiros a Preservar Intactos (Sem Alteração Funcional)

- `prisma/migrations/0001_init` até `0009_reconcile_auth_sessions_and_customer_experience` e `migration_lock.toml` *(9 migrations preservadas)*
- `api/index.ts`, `tsconfig.json`, `vite.config.ts`, `index.html`, `metadata.json`, `.env.example`, `.gitignore`
- `src/pages/**`, `src/components/**`, `src/context/**`, `src/hooks/**`, `src/shared/**`, `src/types/**`, `src/utils/**`, `src/assets/**`, `public/**`

---

## 4. Ficheiros que NÃO Devem Ser Transferidos / Devem Ser Removidos na Branch Git

| Item no Workspace Local | Acção Obrigatória | Motivo |
| --- | --- | --- |
| `.env` | **NUNCA transferir** | Contém credenciais locais privadas; ignorado pelo `.gitignore` |
| `node_modules/`, `dist/`, `dev-dist/` | **NUNCA transferir** | Artefactos de instalação/compilação ignorados pelo `.gitignore` |
| `bun.lock` | **Remover / Não transferir** | Projecto usa `npm` + `package-lock.json`; `bun.lock` foi recriado acidentalmente por `bun add` |
| `docs/engineering-system/` | **Remover / Não transferir** | Pasta residual interna (`.env.engineering.example`) já marcada para exclusão em `REPOSITORY_CLEANUP_REPORT.md` |
