# FlowMenu — Relatório de Migração Controlada para Prisma 7 (`PRISMA_7_MIGRATION_REPORT.md`)

**Data:** 2026-12-10  
**Versão Alvo:** Prisma `7.10.1` (`@prisma/client@7.10.1` + `@prisma/adapter-neon@7.10.1` / `@prisma/adapter-pg@7.10.1`)  
**Estado Final:** **`NOT READY FOR STAGING`** *(migração técnica e build concluídos; pendente validação ao vivo contra a branch Neon de Staging e commit na branch Git `feat/prisma-7-migration`)*

---

## 1. Resumo Executivo

A migração do código-fonte, schema, adaptador de base de dados, script de sincronização controlada, empacotamento Serverless e testes unitários do **FlowMenu** de Prisma `6.16.2` para **Prisma `7.10.1`** foi concluída preservando integralmente:
- Os **28 modelos** e **12 enums** do `prisma/schema.prisma`.
- As **9 migrations SQL formais** em `prisma/migrations/`.
- Todas as **transacções interactivas (`$transaction`)**, locks **`SELECT ... FOR UPDATE`**, **`pg_advisory_xact_lock`**, operações **CAS (`updateMany`)** e o isolamento multi-tenant por `restaurantId`.
- A protecção fail-closed de Preview/Staging/Produção em `scripts/vercel-db-sync.mjs`.

**Porque o veredicto é `NOT READY FOR STAGING` neste momento:**
1. **Testes reais contra PostgreSQL/Neon Staging ainda não executados contra uma branch Staging verificada:** embora a nova suite de integração real (`src/server/db/prisma7.neon.integration.test.ts` / `npm run test:neon:staging`) tenha sido implementada com bloqueio *fail-closed*, o ficheiro `.env` deste ambiente contém apenas `DATABASE_URL` e `DIRECT_URL` sem variáveis de identificação de Staging (`FLOWMENU_TARGET_ENV="staging"`, `EXPECTED_NEON_HOST`, `EXPECTED_DB_NAME`, `PRODUCTION_NEON_HOST`). Por segurança obrigatória, **nenhuma escrita foi executada em base de dados não confirmada**, tendo os 4 testes da suite de integração sido ignorados (`SKIP`) de forma segura. Testes unitários com mocks **não** substituem a validação real em Neon PostgreSQL.
2. **Controlo Git ausente neste workspace:** o directório `/app/applet` não possui repositório `.git` inicializado (`fatal: not a git repository`), pelo que a criação local da branch `feat/prisma-7-migration` e o registo do commit de origem têm de ser realizados no repositório Git remoto/local onde o projecto é versionado.

---

## 2. Versões e Dependências Alteradas

Nenhuma versão `RC` ou experimental foi utilizada (`8.0.0-rc.*` ignorada).

| Pacote | Versão Anterior | Versão Nova | Tipo / Função |
| --- | --- | --- | --- |
| `prisma` | `6.16.2` | **`7.10.1`** | CLI, `prisma.config.ts`, `migrate deploy` e gerador |
| `@prisma/client` | `6.16.2` | **`7.10.1`** | Runtime client (`query_compiler_fast_bg.postgresql` WASM) |
| `@prisma/adapter-neon` | *(novo)* | **`7.10.1`** | Driver Adapter oficial Neon WebSocket Pool |
| `@prisma/adapter-pg` | *(novo)* | **`7.10.1`** | Driver Adapter PostgreSQL TCP fallback (localhost / não-Neon) |
| `@neondatabase/serverless` | *(novo)* | **`^1.2.2`** | WebSocket pooling serverless da Neon |
| `ws` / `@types/ws` | *(novo)* | **`^8.23.2` / `^8.18.2`** | Implementação WebSocket para Node.js / Vercel Serverless |
| `pg` / `@types/pg` | *(novo)* | **`^8.23.1` / `^8.23.1`** | Pool driver TCP para ambientes PostgreSQL locais/não-Neon |

`package-lock.json` foi igualmente sincronizado (`npm install --package-lock-only`) para evitar divergências com `bun.lock` em pipelines `npm ci` da Vercel.

### Auditoria de Segurança (`npm audit --omit=dev`)
- **Runtime de Produção (`@prisma/client`, `@prisma/adapter-neon`, `@prisma/adapter-pg`, `@neondatabase/serverless`, `pg`, `ws`):** **0 vulnerabilidades reportadas**.
- **CLI `prisma@7.10.1` (presente em `dependencies` para `postinstall` / `vercel-build`):**
  - **Resolvidos pela migração para `7.10.1`:** `deepmerge-ts` (`GHSA-ggr8-5vv4-36mx`) e `effect` `AsyncLocalStorage` (`GHSA-38f7-945m-qr2g`).
  - **Avisos residuais apenas na árvore CLI (não executados pela API pública):** `effect` (`Schema.TemplateLiteral` ReDoS, `high`) e `prisma` -> `@prisma/dev` -> `foreground-child` -> `cross-spawn@7.0.6` (injecção de comandos em batch no Windows, `critical` — ambiente alvo é Linux/Vercel).

---

## 3. Configuração Prisma 7 & Adaptador Neon

### 3.1. `prisma/schema.prisma` e `prisma.config.ts`
- `generator client` actualizado para o novo provider do Prisma 7:
  - `provider = "prisma-client"`
  - `output = "../src/generated/prisma"`
  - `moduleFormat = "esm"`
  - `generatedFileExtension = "ts"`
  - `importFileExtension = "ts"`
- Removidas `url` e `directUrl` do bloco `datasource db` (regra obrigatória do Prisma 7).
- Criado `/prisma.config.ts` com `schema: 'prisma/schema.prisma'`, `migrations: { path: 'prisma/migrations' }` e `datasource.url` a priorizar `DIRECT_URL` com fallback para `DATABASE_URL` (permitindo que `prisma generate` execute sem exigir credenciais activas durante o build).

### 3.2. `src/server/db/prisma.ts` — Escolha `PrismaNeon` (WebSocket Pool) vs `PrismaNeonHttp`
- **Decisão arquitectural:** foi utilizado **`PrismaNeon`** (WebSocket Pool com `neonConfig.webSocketConstructor = ws`) em vez de `PrismaNeonHttp` (stateless HTTP).
  - **Motivo:** o FlowMenu depende de **19 transacções interactivas (`prisma.$transaction`)**, locks de linha **`SELECT ... FOR UPDATE`** (`restaurantQuota.ts`, `customer.routes.ts`, `restaurants.routes.ts`) e **`pg_advisory_xact_lock`** (`public.routes.ts`), que exigem ligação com estado de sessão — não suportada por `PrismaNeonHttp`.
- **Fallback automático:** `createDatabaseAdapter()` escolhe `PrismaNeon` quando o host termina em `.neon.tech` e `PrismaPg` para URLs PostgreSQL TCP locais/não-Neon.
- **Limites e timeouts de Serverless:**
  - `VERCEL === '1'` ou `AWS_LAMBDA_FUNCTION_NAME`: `max: 5`, `connectionTimeoutMillis: 15_000`, `idleTimeoutMillis: 10_000`, `allowExitOnIdle: true`.
  - Servidor Node contínuo: `max: 10`, `connectionTimeoutMillis: 15_000`, `idleTimeoutMillis: 30_000`, `allowExitOnIdle: false`.
  - Handlers `onPoolError` e `onConnectionError` filtram fechos transitórios conhecidos e registam logs sanitizados via `summarizePrismaEventMessage`.
  - Exportado `disconnectPrismaClient()`, invocado em `SIGINT` e `SIGTERM` no `server.ts`.

### 3.3. Empacotamento Vercel (`vercel.json`)
- O Prisma 7 carrega dinamicamente `@prisma/client/runtime/query_compiler_fast_bg.postgresql.mjs` e `@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs`.
- `vercel.json` foi actualizado em `functions["api/index.ts"].includeFiles` para:
  `"{prisma/**,src/generated/prisma/**,node_modules/@prisma/client/runtime/query_compiler_fast_bg.postgresql.*}"`

---

## 4. Ficheiros Criados e Modificados

- **Configuração & Schema:**
  - `prisma/schema.prisma` (generator `prisma-client` ESM/TS; remoção de `url`/`directUrl`)
  - `prisma.config.ts` *(novo)*
  - `vercel.json` (`includeFiles` atualizado para Prisma 7 WASM compiler e cliente gerado)
  - `package.json` & `package-lock.json` (dependências Prisma 7 + script `test:neon:staging`)
  - `src/generated/prisma/**` *(gerado via `npx prisma generate`)*
- **Camada de Base de Dados & Servidor:**
  - `src/server/db/prisma.ts` (adaptador `PrismaNeon`/`PrismaPg`, pool serverless, `disconnectPrismaClient`)
  - `server.ts` (`DIRECT_URL` + `DATABASE_URL` no sync e `disconnectPrismaClient` em `SIGINT`/`SIGTERM`)
  - `scripts/vercel-db-sync.mjs` (`defaultProbeDatabaseIdentity` migrado para `../src/generated/prisma/client.ts` com `PrismaNeon`/`PrismaPg` + `$disconnect()`, preservando toda a política fail-closed)
- **Actualização de 26 ficheiros com imports `@prisma/client` → `../../generated/prisma/client.ts` (e separação `import type`):**
  - `src/server/config/env.ts`, `src/server/config/env.test.ts`
  - `src/server/db/seedDemoPlans.ts`
  - `src/server/middleware/auth.ts`, `src/server/middleware/planGate.ts`, `src/server/middleware/planGate.test.ts`
  - `src/server/security/rateLimit.ts`, `src/server/security/session.ts`, `src/server/security/session.test.ts`
  - `src/server/services/auditLog.ts`, `src/server/services/notifications.ts`, `src/server/services/restaurantQuota.ts`, `src/server/services/subscriptionEnforcement.ts`
  - `src/server/routes/admin.routes.ts`, `auth.routes.ts`, `categories.routes.ts`, `customer.routes.ts`, `menus.routes.ts`, `notifications.routes.ts`, `orders.routes.ts`, `products.routes.ts`, `public.routes.ts`, `restaurants.routes.ts`, `themes.routes.ts`
  - `src/server/routes/api.integration.test.ts`, `hardening.test.ts`, `restaurants.quota.test.ts`
- **Testes & Documentação:**
  - `src/server/db/prisma.test.ts` (testes de selecção de adaptador `PrismaNeon`/`PrismaPg`, parâmetros de pool serverless, padrões WebSocket transitórios e `disconnectPrismaClient`)
  - `src/server/db/prisma7.neon.integration.test.ts` *(novo — suite real fail-closed para Neon Staging)*
  - `README.md` (referências actualizadas para Prisma `7.10.1`, `prisma.config.ts` e `npm run test:neon:staging`)

---

## 5. Resultados das Verificações Executadas

| Comando / Verificação | Estado Real | Resultado Observado |
| --- | --- | --- |
| `npx prisma validate` | **PASS** | Schema válido (`Loaded Prisma config from prisma.config.ts`). |
| `npx prisma generate` | **PASS** | Cliente `7.10.1` gerado em `./src/generated/prisma` (513ms). |
| `npx prisma -v` | **PASS** | `prisma: 7.10.1`, `@prisma/client: 7.10.1`, `Query Compiler: enabled`. |
| `npm run lint` (`tsc --noEmit`) | **PASS** | **0 erros** de TypeScript. |
| `npm test` | **PASS** | **171 / 171 testes aprovados**, 0 falhas, 0 ignorados (unitários + integração com mocks). |
| `npm run build` (`vite build`) | **PASS** | Build concluído em `1.04s` (PWA precache: 72 entradas). |
| `scripts/vercel-db-sync.mjs` (CLI fail-closed) | **PASS** | Preview bloqueado sem erro; `ALLOW_DB_PUSH_FALLBACK=true` abortou (`exit=1`); ausência de identidade abortou (`exit=1`). |
| `npm run test:neon:staging` (`prisma7.neon.integration.test.ts`) | **SKIP (4/4)** | **Não executado contra Neon ao vivo** por bloqueio fail-closed (ausência de `RUN_NEON_STAGING_TESTS="true"` e variáveis de identidade da branch Staging no `.env`). |

---

## 6. Próximos Passos Obrigatórios para Desbloquear `READY FOR STAGING`

1. **Versionar numa branch Git isolada** a partir da versão Prisma 6 funcional:
   ```bash
   git checkout -b feat/prisma-7-migration
   ```
2. **Validar a suite real contra a branch Neon Staging confirmada** (nunca apontando para `production`):
   ```bash
   RUN_NEON_STAGING_TESTS="true" \
   FLOWMENU_TARGET_ENV="staging" \
   EXPECTED_NEON_HOST="<staging-endpoint>.neon.tech" \
   EXPECTED_DB_NAME="<staging-db-name>" \
   PRODUCTION_NEON_HOST="<production-endpoint>.neon.tech" \
   DATABASE_URL="<staging-pooled-url>?sslmode=require" \
   DIRECT_URL="<staging-direct-url>?sslmode=require" \
   npm run test:neon:staging
   ```
   Esta execução valida ao vivo sobre Neon Staging:
   - Ligação e verificação das 28 tabelas (`probeDatabaseConnection`).
   - CRUD completo, `Decimal`, `Json` / `Prisma.DbNull`, `UserSession`, `RevokedToken` e `PasswordResetToken`.
   - Concorrência real com `SELECT ... FOR UPDATE` (`createRestaurantWithQuotaGuard`).
   - Concorrência real com `pg_advisory_xact_lock` na criação/deduplicação de pedidos.
   - Operações atómicas CAS (`updateMany`) em `LoyaltyCard` e aprovação de `RenewalRequest` + `Payment`.
   - Integridade referencial (`SetNull` ao apagar `Product`, `Cascade` ao apagar `Restaurant`).
   - Recuperação de ligações após `prisma.$disconnect()`.
3. Confirmar `npx prisma migrate status` (leitura) e `GET /api/health/db` no Preview/Staging fixo da Vercel após deploy da branch.

---

## 7. Plano de Rollback (Sem Perda de Dados)

As 9 migrations SQL e o schema das tabelas no PostgreSQL **não foram alterados** nesta migração. Caso surja qualquer regressão no ambiente de Staging ou Vercel Serverless:
1. Reverter os commits da branch `feat/prisma-7-migration` (ou repor `prisma@6.16.2` / `@prisma/client@6.16.2`, restaurar `url`/`directUrl` em `prisma/schema.prisma`, remover `prisma.config.ts` e `src/generated/prisma`, restaurar os imports `@prisma/client` e o `PrismaClient` padrão em `src/server/db/prisma.ts`).
2. Executar `npm install && npm run db:generate && npm test && npm run lint && npm run build`.
3. Na Vercel, activar **Instant Rollback** para o deployment anterior baseado em Prisma 6. Nenhuma alteração de dados ou rollback SQL é necessária.

---

**Conclusão Final:** **`NOT READY FOR STAGING`** — aguardando execução com sucesso de `npm run test:neon:staging` (4/4 PASS) contra a branch Neon de Staging verificada e registo em branch Git `feat/prisma-7-migration`.
