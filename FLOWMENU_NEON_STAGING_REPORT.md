# FlowMenu — Relatório de Validação Neon Staging (`FLOWMENU_NEON_STAGING_REPORT.md`)

**Data:** 2026-12-10  
**Estado da Execução Live:** **`BLOCKED` (`4 / 4 SKIP`, `0 PASS`, `0 FAIL`)**  
**Referência Histórica de Branch (Não Confirmada Localmente):** `flowmenu-estabelecimentos-planos` (`br-nameless-sound-beicn4h7`)

---

## 1. Declaração Honesta de Estado

- **A suite real contra Neon Staging NÃO foi executada (`4 / 4 SKIP`).**
- Resultados `SKIP` e testes unitários com mocks (`npm test` = 171/171) **não** constituem prova de integração PostgreSQL/Neon.
- `npx prisma migrate status` e operações de escrita (`migrate deploy` / `db push`) **não** foram executados porque o `.env` local contém apenas `DATABASE_URL` e `DIRECT_URL`, sem variáveis que identifiquem a branch de destino ou que impeçam colisão com Produção.

---

## 2. Auditoria da Suite `src/server/db/prisma7.neon.integration.test.ts`

A suite dedicada de integração real foi auditada e endurecida nesta sessão:

### 2.1. Isolamento e Limpeza de Dados de Teste
- Todos os registos de teste usam prefixo único por execução: `runToken = p7_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`.
- Arrays rastreados (`createdUserIds`, `createdRestaurantIds`, `createdRevokedJtis`) garantem limpeza automática e selectiva no hook `test.after(...)` (apagando apenas os registos criados pela própria execução), seguida de `disconnectPrismaClient()`.

### 2.2. Endurecimento do Bloqueio Fail-Closed (`ensureStagingGate()`)
Para impedir qualquer execução acidental fora de uma branch Staging verificada, `ensureStagingGate()` exige cumulativamente:
1. `RUN_NEON_STAGING_TESTS === "true"`.
2. `FLOWMENU_TARGET_ENV === "staging"`.
3. Bloqueio absoluto se `VERCEL === "1"` ou `VERCEL_ENV === "production"`.
4. Presença obrigatória e não vazia de **`PRODUCTION_NEON_HOST`**, **`EXPECTED_NEON_HOST`** e **`EXPECTED_DB_NAME`** *(adicionado na auditoria actual para impedir bypass caso `verifyDatabaseTargetIdentity` seja alterado no futuro)*.
5. Chamada a `verifyDatabaseTargetIdentity(process.env)` de `scripts/vercel-db-sync.mjs` (exige `sslmode=require`, ausência de *split-brain* entre `DATABASE_URL` e `DIRECT_URL`, correspondência exacta de host/endpoint e `current_database()`, bloqueio contra `PRODUCTION_NEON_HOST`, bloqueio contra marcador interno `flowmenu_db_env = 'production'` e validação opcional via API Neon contra `branch.default === true`).

### 2.3. Verificação Real do Bloqueio Anti-Bypass
Executado propositadamente com opt-in parcial (sem `PRODUCTION_NEON_HOST`, `EXPECTED_NEON_HOST` e `EXPECTED_DB_NAME`):
```bash
RUN_NEON_STAGING_TESTS=true FLOWMENU_TARGET_ENV=staging npm run test:neon:staging
```
**Resultado real observado:**
- `tests 4`, `pass 0`, `fail 0`, **`skipped 4`**
- Motivo devolvido pelo gate: `Bloqueio fail-closed: PRODUCTION_NEON_HOST, EXPECTED_NEON_HOST e EXPECTED_DB_NAME são obrigatórios.`

---

## 3. Cobertura dos 4 Testes Reais Definidos na Suite

| # | Teste (`src/server/db/prisma7.neon.integration.test.ts`) | O Que Valida em PostgreSQL/Neon Real | Estado Actual |
| --- | --- | --- | --- |
| **1** | `probeDatabaseConnection verifies all 28 tables` | Ligação WebSocket `PrismaNeon` e presença exacta de **28/28 tabelas** (`schemaReady: true`). | **SKIP** *(aguarda credenciais Staging)* |
| **2** | `CRUD, Decimal, Json/DbNull, and auth session tables work end-to-end` | CRUD completo (`User`, `Restaurant`, `Menu`, `Category`, `Product`), `Decimal` (`priceKz`, `promoPriceKz`), `Json` / `Prisma.DbNull`, `UserSession`, `RevokedToken`, `PasswordResetToken` e **isolamento multi-tenant real** (`findFirst` nulo e `updateMany` `count: 0` entre tenants distintos — adicionado na auditoria). | **SKIP** *(aguarda credenciais Staging)* |
| **3** | `SELECT ... FOR UPDATE serializes concurrent restaurant quota creation` | Serialização concorrente real com `SELECT id FROM "users" ... FOR UPDATE` em `createRestaurantWithQuotaGuard()` (2 criações simultâneas no limite 2/3 do plano PRO: exactamente 1 sucesso e 1 bloqueio `403 PLAN_UPGRADE_REQUIRED`). | **SKIP** *(aguarda credenciais Staging)* |
| **4** | `pg_advisory_xact_lock, CAS updateMany, SetNull/Cascade, and pool reconnect` | Corrida dupla em `pg_advisory_xact_lock(hashtext(...))`, corrida CAS `updateMany` em `LoyaltyCard` (apenas 1 resgate), corrida CAS na aprovação de `RenewalRequest` + criação única de `Payment`, integridade referencial `SetNull` ao remover `Product` e recuperação após `prisma.$disconnect()`. | **SKIP** *(aguarda credenciais Staging)* |

---

## 4. Critérios de Aceitação para Remover `BLOCKED`

A transição para **APROVADO** exige execução presencial/externa contra a branch Neon Staging confirmada (ver `FLOWMENU_NEON_SETUP_REQUIRED.md`) com:
1. Confirmação na API/Consola Neon de que a branch Staging (ex.: `flowmenu-estabelecimentos-planos` ou equivalente actual) existe e possui `default: false`.
2. `npx prisma migrate status` confirmando as **9 migrations** aplicadas sem divergência (ou aplicadas via `FLOWMENU_TARGET_ENV=staging npm run db:migrate:controlled`).
3. Execução de `npm run test:neon:staging` com resultado exacto: **`4/4 PASS`, `0 FAIL`, `0 SKIP`**.
