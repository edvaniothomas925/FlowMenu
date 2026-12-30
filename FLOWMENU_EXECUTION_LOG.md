# FlowMenu — Registo Cronológico de Execução (`FLOWMENU_EXECUTION_LOG.md`)

**Data:** 2026-12-10  
**Missão:** `# FLOWMENU — AUTONOMOUS ENGINEERING MISSION` (Fases A–K)  
**Workspace:** `/app/applet`

---

## Fase A — Discovery, Inventário e Estado Real
- **Verificação de ferramentas:** `git` (`/usr/bin/git`), `bun`, `npm`, `npx` disponíveis; `gh`, `vercel`, `neonctl` ausentes.
- **Verificação Git:** `git status` → `fatal: not a git repository (or any of the parent directories): .git`.
- **Verificação Env (booleana, sem segredos):** `DATABASE_URL` e `DIRECT_URL` presentes apenas em `.env`; `FLOWMENU_TARGET_ENV`, `RUN_NEON_STAGING_TESTS`, `EXPECTED_NEON_HOST`, `EXPECTED_DB_NAME`, `PRODUCTION_NEON_HOST`, `NEON_API_KEY`, `NEON_PROJECT_ID`, `EXPECTED_NEON_BRANCH_NAME`, `EXPECTED_NEON_BRANCH_ID`, `VERCEL`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_TOKEN`, `GITHUB_TOKEN`, `GH_TOKEN` todos `false`.
- **Inventário:** identificados ficheiros da migração Prisma `7.10.1`, `bun.lock` recriado e resíduo `docs/engineering-system/templates/.env.engineering.example`.
- **Entregável criado:** `FLOWMENU_RECOVERY_REPORT.md`.

## Fase B — Manifesto e Guia de Transferência Git
- Como não há `.git` nem credenciais GitHub localmente, foram criados:
  - `FLOWMENU_PRISMA7_FILE_MANIFEST.md`
  - `FLOWMENU_PRISMA7_TRANSFER_GUIDE.md`

## Fase C — Migração Prisma 7.10.1 e Validação Local
- Confirmado `prisma: 7.10.1`, `@prisma/client: 7.10.1`, `Query Compiler: enabled`, `28` modelos, `12` enums e `9` migrations preservadas.
- Confirmados ajustes de compatibilidade ESM/Prisma 7 (`globalThis.__dirname` em `server.ts` e `src/server/db/prisma.ts`, casts `::text` para colunas `name`/`sql_identifier`, e `vercel.json` `includeFiles`).

## Fase D — Auditoria de Segurança e Dependências
- Executado `npm audit fix --dry-run` e `npm audit fix` (sem `--force`): `cross-spawn` actualizado `7.0.6` → `7.1.2` em `package-lock.json`, eliminando a única vulnerabilidade crítica (`1 critical` → `0 critical`).
- Auditado estado final real: `npm audit --omit=dev` = `3 high` (apenas CLI `effect` via `@prisma/config` → `prisma@7.10.1`; `0` no runtime); `npm audit` completo = `7` (`3 high`, `4 moderate`).
- **Entregável criado:** `FLOWMENU_SECURITY_AUDIT.md`.

## Fase E–G — Auditoria de Testes Reais e Bloqueio Neon Staging
- Auditado e endurecido `src/server/db/prisma7.neon.integration.test.ts`:
  - `ensureStagingGate()` exige explicitamente `PRODUCTION_NEON_HOST`, `EXPECTED_NEON_HOST` e `EXPECTED_DB_NAME`, e bloqueia `VERCEL === '1'` / `VERCEL_ENV === 'production'`.
  - Adicionado teste real de isolamento multi-tenant (`findFirst` nulo + `updateMany` `count: 0` entre tenants distintos).
- Testado bloqueio anti-bypass (`RUN_NEON_STAGING_TESTS=true FLOWMENU_TARGET_ENV=staging npm run test:neon:staging` sem variáveis de host/DB): **`4/4 SKIP`** confirmado.
- Nenhuma operação de escrita, `migrate status`, `migrate deploy` ou `db push` foi executada contra base de dados não confirmada.
- **Entregáveis criados:** `FLOWMENU_NEON_SETUP_REQUIRED.md`, `FLOWMENU_NEON_STAGING_REPORT.md`.

## Fase H — Auditoria de Vercel Preview
- Auditados `vercel.json`, `api/index.ts`, `scripts/vercel-db-sync.mjs`, `src/server/db/prisma.ts`, `src/server/config/env.ts`, `src/server/events/sseStream.ts` e `vite.config.ts`.
- Documentada indisponibilidade local de CLI/token/deployments Vercel e checklist completo de deploy e smoke tests em Preview.
- **Entregável criado:** `FLOWMENU_VERCEL_PREVIEW_REPORT.md`.

## Fase I — Avaliação de Riscos Arquitecturais
- Avaliados os 7 eixos exigidos sobre o código real (`public.routes.ts`, `sseStream.ts`, `prisma.ts`, `restaurantQuota.ts`, `rateLimit.ts`, `env.ts`, `app.ts`).
- **Entregável criado:** `FLOWMENU_ARCHITECTURE_RISK_REPORT.md`.

## Fase J — Relatório Git
- Documentado estado real sem `.git` nem `gh` e procedimento manual para `feat/prisma-7-migration` sem tocar na `main`.
- **Entregável criado:** `FLOWMENU_GIT_REPORT.md`.

## Fase K — Consolidação Final e Revalidação
- Actualizado `FLOWMENU_FINAL_STAGING_AUDIT.md` com o veredicto honesto **`NOT READY FOR STAGING`**.
- Executada bateria final de validação técnica após todas as alterações e relatórios: `npx prisma validate`, `npx prisma generate`, `npm test`, `npm run lint` (`lint_applet`), `npm run build` (`compile_applet`) e `npm run test:neon:staging`.

---

## Sessão 2026-12-22 — Missão de Migração e Recuperação Completa

### 1. Inspecção e Sondagens Read-Only (Sem Escrita na BD)
- Confirmada ausência total de imports legados `@prisma/client` em `src/`, `api/`, `server.ts` e `scripts/` (uso exclusivo de `src/generated/prisma/client.ts` / Prisma `7.10.1`).
- Confirmado `.env` válido (`DATABASE_URL` pooler Neon + `DIRECT_URL` directo Neon, ambos com `sslmode=require`, mesmo endpoint e base de dados). Variáveis de identidade de Staging (`FLOWMENU_TARGET_ENV`, `EXPECTED_NEON_HOST`, `EXPECTED_DB_NAME`, `PRODUCTION_NEON_HOST`, `NEON_API_KEY`, `NEON_PROJECT_ID`, `VERCEL_TOKEN`, `GITHUB_TOKEN`) continuam ausentes; nenhuma operação de escrita, `db push`, `migrate deploy` ou reset foi executada.
- Sondagens read-only contra Neon PostgreSQL (`neondb`, endpoint `ep-rapid-silence-be6p08hf.c-9.us-east-2.aws.neon.tech`):
  - `GET /api/health` e `GET /api/health/db` → `200 OK`, `database.state: "connected"`, `schemaReady: true`, `28/28` tabelas.
  - `npx prisma migrate status` → `9 migrations found in prisma/migrations`, `Database schema is up to date!`.
  - Contagem read-only: `users: 11`, `restaurants: 7`, `products: 35`, `orders: 12`, `subscriptions: 7`; todas as `9` migrations marcadas `finished: true`.
  - Compatibilidade Query Compiler Prisma 7 validada em leitura: `rate_limit_buckets` (`ANY(text[])`), casts de timestamp com `Date`, `revoked_tokens`, `hashtext()`, `Decimal`, `Json`, e queries aninhadas em `restaurants`.
- Observação de dados na BD (não alterada por falta de confirmação de Staging): em `GET /api/public/menus`, `cafe-baia-marginal` e `saboresbenguela` devolvem `coverUrl: null` e `logoUrl: null` (os ficheiros `cafe-baia-cover.jpg` e `cafe-baia-logo.jpg` existem localmente em `public/demo/`).

### 2. Auditoria de Backend e Correcções Aplicadas
- Auditados `src/server/routes/orders.routes.ts` (`$transaction`, `updateMany` atómico para evitar duplicação de carimbos de fidelidade, conversões `Number()` para `Decimal`), `src/server/routes/public.routes.ts` (`pg_advisory_xact_lock`, deduplicação, `totalKz` em `.toFixed(2)`), `src/server/db/prisma.ts`, `src/server/middleware/auth.ts`, `src/shared/health.ts` e `src/components/SetupGuideSection.tsx`.
- Corrigidas referências obsoletas a `npm run db:push` e `"12 modelos"` para `npm run db:migrate` e `28 modelos`:
  - `src/shared/health.ts` (`evaluateSystemStatus`)
  - `src/server/middleware/auth.ts` (`requireDatabaseConfigured` HTTP `503`)
  - `src/components/SetupGuideSection.tsx` (passo `02` do guia de configuração)
  - `src/shared/health.test.ts` (adicionadas asserções que validam `npm run db:migrate`, `28 modelos` e ausência de `db:push`)
- Preservado o catálogo `PHASE1_MODELS` (12 itens) exigido por `meta/architecture` e `health.test.ts`, bem como todo o código funcional já migrado.

### 3. Validações Executadas Após as Alterações
- `npx prisma validate` → PASS.
- `npm test` → **171/171 PASS** (`0` falhas).
- `npm run test:neon:staging` → **4/4 SKIP** (bloqueio fail-closed preservado).
- `npm run lint` (`tsc --noEmit`) → PASS (`0` erros).
- `npm run build` (`vite build`) → PASS.
- Reinício do servidor (`restart_dev_server`) + sondagem real a `GET /api/health` (`200`, `28/28`) e `GET /api/public/menus` (`200`).
- Verificação em browser real (`playwright-cli`, Chromium headless):
  - Rotas verificadas sem erros de consola nem falhas de rede: `/` (desktop), `/explorar` (desktop), `/menu/palacio-do-mar` (desktop e mobile `390x844` sem overflow horizontal) e `/entrar` (desktop).
  - Fluxo interactivo de carrinho em `/menu/palacio-do-mar`: abertura do modal de opções (`Lagosta Grelhada na Brasa`), validação de opção obrigatória, selecção de `Arroz de coco e coentros`, adição ao pedido (`Pedido (1)`), abertura da gaveta e confirmação de cálculo (`31 000 Kz` + taxa de entrega `2 500 Kz` = `33 500 Kz`). Nenhum `POST` de pedido foi submetido à base de dados.

### 4. Bloqueios Externos Pendentes
1. Ausência de repositório `.git`, CLI `gh` e `GITHUB_TOKEN` (impede commit/push na branch `feat/prisma-7-migration`).
2. Ausência de variáveis explícitas de identidade Staging Neon (`FLOWMENU_TARGET_ENV`, `EXPECTED_NEON_HOST`, `EXPECTED_DB_NAME`, `PRODUCTION_NEON_HOST`) para executar os `4/4` testes reais de escrita em Staging com segurança.
3. Ausência de CLI `vercel` / `VERCEL_TOKEN` para deploy e validação de Preview.

### 5. Estado Final
- **Aplicação local e migração Prisma 7.10.1:** íntegras, estáveis e verificadas em runtime e browser.
- **Prontidão formal para Staging:** **`NOT READY FOR STAGING`** até conclusão dos 3 bloqueios externos acima.

---

## Sessão 2026-12-22 (Parte 2) — Auditoria Total, Limpeza e Simplificação (`main`)

- **GitHub remoto:** não existe `.git`, `gh` nem `GITHUB_TOKEN` neste ambiente; não foi possível comparar nem fazer push directo para `edvaniothomas925/FlowMenu` (`main`).
- **Limpeza executada:** removidos `16` ficheiros obsoletos (`14` relatórios históricos, `bun.lock` e `.env.engineering.example`).
- **Simplificação de `package.json`:** renomeado `react-example` → `flowmenu`, removidas dependências não utilizadas (`motion`, `autoprefixer`), sincronizado `package-lock.json`, simplificado `vercel-build` para `prisma generate && vite build`, e adicionados `test:cleanup:plan` / `test:cleanup:execute`.
- **Simplificação de migrations:** removidas auto-migrations no arranque (`server.ts` / `AUTO_DEV_MIGRATE`) e no build Vercel; migrations ficam estritamente manuais via `npm run db:migrate:controlled` ou `npm run db:migrate`.
- **Simplificação de env vars:** removidos `GEMINI_API_KEY` (sem uso), `VITE_GOOGLE_CLIENT_ID` (alias) e `FLOWMENU_LOG_LEVEL` (alias); `.env.example` reorganizado nos grupos A (Aplicação), B (Opcionais) e C (Operações administrativas).
- **Limpeza segura de dados de teste:** criado `scripts/cleanup-test-data.mjs` + `src/server/db/cleanupTestData.test.ts` (dry-run por omissão, checksum de IDs, confirmação de backup e BD alvo, sem `TRUNCATE`). Nenhum dado real ou demo foi apagado.
- **Documentação actualizada:** `README.md`, `docs/architecture.md`, `FLOWMENU_AUDIT_REPORT.md` e `FLOWMENU_CLEANUP_REPORT.md`.
- **Validações finais:** `npx prisma validate` (PASS), `npm test` (`174/174` PASS), `npm run lint` (PASS), `npm run build` (PASS), `npm run test:neon:staging` (`4/4` SKIP), `npm run test:cleanup:plan` (PASS read-only), `GET /api/health` (`200`, `28/28`), browser `/` e `/explorar` (`0` erros de consola).

---

## Sessão 2026-12-23 — Remoção Total do Resend e Recuperação por Código Autorizado pelo Super Admin

- **Remoção de email externo:** removidas todas as referências a `RESEND_API_KEY`, `EMAIL_FROM` e `https://api.resend.com/emails` de `src/server/routes/auth.routes.ts`, `.env.example`, `README.md` e `FLOWMENU_AUDIT_REPORT.md`.
- **Schema e Migration (`0010_admin_password_recovery`):** adicionado `enum PasswordRecoveryStatus` e campos de controlo em `PasswordResetToken` (`tokenHash` opcional, `purpose`, `status`, `attemptsCount`, `maxAttempts`, `requestIpHash`, `reviewedByUserId`, `reviewedAt`, `rejectionReason`, `issuedAt`, `updatedAt`). `npx prisma generate` e `npx prisma validate` concluídos com sucesso. **Migration `0010` NÃO foi aplicada ao Neon.**
- **Backend e segurança:**
  - `src/server/security/passwordRecovery.ts`: código CSPRNG de 8 dígitos, TTL de 10 min, HMAC-SHA256 vinculado a `(userId, 'PASSWORD_RECOVERY')`, `timingSafeEqual`, hash SHA-256 de IP e throttling (60s cooldown / 3 pedidos por hora).
  - `src/server/services/passwordRecoveryService.ts`: lógica transaccional partilhada entre rotas (resposta neutra sem enumeração, revogação de sessões, invalidação de códigos antigos, bloqueio após 5 tentativas inválidas, logs de auditoria sem código em texto simples).
  - `src/server/security/logger.ts`: adicionados `recoverycode` e `recovery_code` à lista de redacção automática.
  - `src/server/routes/auth.routes.ts`: `/forgot-password` e `/reset-password` reescritos sem envio externo de emails.
  - `src/server/routes/admin.routes.ts`: endpoints protegidos por `SUPER_ADMIN` (`GET /api/admin/password-recovery`, `POST /api/admin/password-recovery/:id/approve` com `Cache-Control: no-store`, `POST /api/admin/password-recovery/:id/reject`).
- **Interface Web:**
  - `src/pages/AuthPage.tsx`: recuperação por email + código numérico de 8 dígitos + nova palavra-passe, sem menções a envio automático de emails.
  - `src/components/admin/SuperAdminRecoveryPanel.tsx` (montado em `src/pages/DashboardPage.tsx` apenas para `SUPER_ADMIN`): gestão de pedidos, confirmação obrigatória de identidade antes da emissão, rejeição com motivo opcional e exibição única do código com botão de cópia.
- **Testes e validação:**
  - Novos testes: `src/server/security/passwordRecovery.test.ts` e `src/server/routes/passwordRecovery.integration.test.ts` (cobrindo os 15 cenários de segurança obrigatórios).
  - `npm test` → **180/180 PASS** (`0` falhas); reexecução isolada após ajuste de tipos (`passwordRecovery.test.ts` + `passwordRecovery.integration.test.ts`) → **6/6 PASS**.
  - `npm run lint` (`tsc --noEmit`) → PASS (`0` erros).
  - `npm run build` (`vite build`) → PASS.
  - Verificação browser (`playwright-cli`, Chromium headless) em `/entrar?modo=recuperar` (desktop `1440×900`) e `/entrar?modo=recuperar&etapa=codigo` (mobile `390×844`): sem texto `Resend`, sem overflow horizontal e `0` erros/avisos na consola. Nenhuma escrita foi submetida à BD Neon.
- **Pendência para activar na BD Neon:** aplicar `prisma/migrations/0010_admin_password_recovery/migration.sql` de forma controlada (`npm run db:migrate:controlled`) após confirmar o ambiente alvo.
