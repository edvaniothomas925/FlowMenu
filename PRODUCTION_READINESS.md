# FLOWMENU — AUDITORIA DE PRONTIDÃO PARA PRODUÇÃO (VERCEL + NEON POSTGRESQL)

**Data da Auditoria**: 2026-12-09  
**Produto**: FlowMenu (FlowBusiness · Angola)  
**Infraestrutura Alvo**: Vercel Serverless + Neon PostgreSQL (`Prisma 6.16.2`)  
**Branch Neon Exclusiva de Desenvolvimento**: `flowmenu-estabelecimentos-planos` (`br-nameless-sound-beicn4h7` · Projecto `rough-dawn-44171705`)

---

## 1. CLASSIFICAÇÃO FINAL DE PRONTIDÃO

### Estado Actual: **`PRONTO PARA STAGING / PREVIEW` (`br-nameless-sound-beicn4h7` VALIDADA) — PROMOÇÃO A PRODUÇÃO SUJEITA À CHECKLIST FINAL**

O código da aplicação (frontend, API REST, validações Zod, isolamento multi-tenant, controlo de quotas/subscrições, proteções contra concorrência, testes automatizados e build) **e a base de dados Neon de desenvolvimento (`flowmenu-estabelecimentos-planos` · `br-nameless-sound-beicn4h7`)** foram auditados e validados com **163/163 testes a passar**, **`tsc --noEmit` sem erros**, **`vite build` limpo**, **9/9 migrações Prisma aplicadas**, **consistência verificada no PostgreSQL** e **4 testes reais de concorrência aprovados directamente no Neon**.

Pendências antes da promoção comercial para a branch `production` da Neon e domínio final na Vercel:

1. **Migração da Branch `production` na Vercel/Neon**: Executar `npx prisma migrate deploy` contra a branch `production` da Neon (com snapshot/backup prévio) e validar todas as variáveis de ambiente de produção na Vercel (`JWT_SECRET`, `APP_URL`, `CORS_ORIGIN`, `ALLOW_DEV_ORIGINS="false"`, `ENABLE_DEMO_ACCOUNTS="false"`, Google OAuth, Cloudinary, coordenadas FlowBusiness e Resend).
2. **Diferenças Menores Herdadas no PostgreSQL**: `prisma migrate diff` detectou 3 `DEFAULT CURRENT_TIMESTAMP` benignos nas colunas `updated_at` (`customer_addresses`, `rate_limit_buckets`, `system_configs`) e 2 tabelas externas/legadas (`conversion_funnel_events` e `conversion_leads`) não removidas para preservar dados existentes.
3. **Dependência CLI `prisma@6.16.2` (`ISSUE-008`)**: `npm audit --omit=dev` mantém 4 avisos de severidade alta em `@prisma/config` (`deepmerge-ts` e `effect`). O runtime (`@prisma/client` e rotas Express) não importa esses pacotes, mas a eliminação definitiva requer planeamento futuro de migração major para `prisma@7`.

---

## 2. ARQUITECTURA AUDITADA

| Camada | Tecnologia / Entrypoint | Responsabilidade Principal |
|---|---|---|
| Frontend SPA / PWA | React 19 + TypeScript + Vite 8 + Tailwind CSS v4 (`src/App.tsx`) | Landing comercial, exploração pública com GPS, cardápios `/menu/:slug`, painel multi-restaurante `/painel`, conta cliente `/meus-pedidos` e cache offline PWA (`vite-plugin-pwa`). |
| API Serverless | Express 4 stateless (`api/index.ts` -> `src/server/app.ts`) | Autenticação, gestão multi-tenant de cardápios/pedidos, subscrições, comprovativos, uploads Cloudinary e notificações/SSE. |
| Base de Dados & ORM | Neon PostgreSQL + `@prisma/client@6.16.2` (`prisma/schema.prisma`) | 28 modelos relacionais com isolamento por `restaurantId` / `userId`, índices compostos e migrações `0001..0009`. |
| Build & Deploy Vercel | `vercel.json` + `scripts/vercel-db-sync.mjs` | Build estático em `dist/`, serverless function `/api/index.ts` com `includeFiles: "prisma/**"`, headers de segurança e rewrites SPA/API. |

---

## 3. PROBLEMAS ENCONTRADOS E CORRIGIDOS NESTA AUDITORIA

### Críticos (P0)
- **DDL em runtime ativo em ambientes de produção/serverless (`ISSUE-014` — CORRIGIDO no código)**: `ensureAuthSchemaOnce` não verificava `VERCEL === '1'`, e `ensureCustomerExperienceSchemaOnce`, `ensureRestaurantPaymentColumnsOnce` e `ensureNotificationSchemaOnce` podiam tentar executar `ALTER TABLE` / `CREATE TABLE` durante pedidos HTTP. Todos os 4 helpers agora saem imediatamente quando `NODE_ENV === 'production' || NODE_ENV === 'test' || VERCEL === '1'`.
- **Lacuna entre `prisma/schema.prisma` e `prisma/migrations/` (`ISSUE-014` — CORRIGIDO em SQL, aplicação Neon pendente)**: `user_sessions`, `favorite_products`, `customer_addresses`, `users.google_id`, `users.auth_provider`, `users.pin_hash`, `users.onboarding_completed`, `users.default_*`, `orders.loyalty_reward_redeemed` e `order_items.selected_option_ids` não tinham migração SQL formal. Criada a migração `prisma/migrations/0009_reconcile_auth_sessions_and_customer_experience/migration.sql` com DDL idempotente; script de verificação confirmou `Missing tables: []` e `Missing columns: []`.

### Altos (P1)
- **Condição de corrida em `PATCH /api/orders/:id/status` e carimbos de fidelidade (`ISSUE-011` — CORRIGIDO)**: Actualização de estado substituída por `tx.order.updateMany` condicional a `status: currentStatus` e `loyaltyAwarded: false` dentro de `prisma.$transaction`, devolvendo `409 ORDER_STATUS_CONFLICT` em concorrência sem duplicar carimbos nem emitir alertas.
- **Duplicação de pedidos públicos e estado pausado fora da transacção (`ISSUE-012` — CORRIGIDO)**: `POST /api/public/orders/:slug` passou a suportar `X-Idempotency-Key` (enviado pelo cliente em `PublicMenuPage.tsx` e `api.ts`), lock consultivo PostgreSQL (`pg_advisory_xact_lock`), revalidação de `restaurantSettings.isOpenNow` dentro de `$transaction` (`409 RESTAURANT_PAUSED`) e janela de deduplicação exacta de `12s` para evitar duplo envio.
- **Condição de corrida em quotas de equipa/moradas e acesso de `STAFF` a dados financeiros de faturação (`ISSUE-013` — CORRIGIDO)**:
  - `POST /api/restaurants/:id/memberships` agora adquire `SELECT id FROM "restaurants" ... FOR UPDATE` em `$transaction` antes da verificação de duplicidade e contagem do plano.
  - `POST /api/customer/addresses` executa `SELECT id FROM "users" ... FOR UPDATE`, contagem (`< 10`) e inserção dentro de `$transaction`.
  - `GET /api/restaurants/:id/renewal-requests` passou a exigir `RESTAURANT_ADMIN`; `GET /api/restaurants/:id/subscription` passou a redigir `notes`, `payments` e `billingInfo` quando o utilizador é `STAFF`; UI (`DashboardPage.tsx` e `SubscriptionStatusPanel.tsx`) alinhada.

### Médios (P2)
- **Guard idempotente no onboarding Google (`ISSUE-015` — CORRIGIDO)**: `POST /api/auth/complete-onboarding` agora só cria o restaurante trial inicial se `current.memberships.length === 0`.
- **Observabilidade estruturada nos handlers (`ISSUE-015` — CORRIGIDO)**: Adicionado `logServerError(..., { requestId: res.locals.requestId })` aos blocos `catch` silenciosos em `orders`, `restaurants`, `public`, `customer`, `categories`, `menus`, `themes`, `products` e `admin`.
- **Avisos de dependências na CLI Prisma (`ISSUE-008` — BLOQUEADO / RISCO RESIDUAL ACEITÁVEL NO CURTO PRAZO)**: 4 avisos altos em `prisma@6.16.2` -> `@prisma/config` (`deepmerge-ts`, `effect`). Não afectam o bundle frontend nem os handlers Express de runtime.

---

## 4. FICHEIROS MODIFICADOS E CRIADOS

- **Backend & DB**:
  - `src/server/app.ts` (desactiva DDL runtime na Vercel e permite `X-Idempotency-Key` em CORS)
  - `src/server/db/authSchemaSync.ts`, `src/server/db/customerSchemaSync.ts`, `src/server/db/paymentSchemaSync.ts`, `src/server/services/notifications.ts` (bloqueio estrito de DDL runtime em `production`/`test`/`VERCEL=1`)
  - `src/server/routes/orders.routes.ts` (transição CAS atómica + injecção de dependências + logs com `requestId`)
  - `src/server/routes/restaurants.routes.ts` (row lock em memberships + redacção de billing para `STAFF` + injecção consistente + logs)
  - `src/server/routes/public.routes.ts` (idempotência de pedidos + advisory lock + `isOpenNow` dentro da transacção + logs)
  - `src/server/routes/customer.routes.ts` (row lock atómico no limite de 10 moradas + logs)
  - `src/server/routes/auth.routes.ts` (guard `memberships.length === 0` no onboarding + injecção)
  - `src/server/routes/categories.routes.ts`, `menus.routes.ts`, `themes.routes.ts`, `products.routes.ts`, `admin.routes.ts` (logs com `requestId`)
  - `prisma/migrations/0009_reconcile_auth_sessions_and_customer_experience/migration.sql` (nova migração formal)
- **Frontend**:
  - `src/services/api.ts`, `src/pages/PublicMenuPage.tsx` (envio de `X-Idempotency-Key` por tentativa)
  - `src/pages/DashboardPage.tsx`, `src/components/dashboard/SubscriptionStatusPanel.tsx` (ocultação de tab/acções de faturação para `STAFF`)
- **Testes & Documentação**:
  - `src/server/routes/hardening.test.ts` (nova suite de regressão, RBAC e concorrência)
  - `package.json` (`NODE_ENV=test` e registo de `hardening.test.ts` em `npm test`)
  - `ISSUES.md`, `walkthrough.md`, `PRODUCTION_READINESS.md`

---

## 5. SEGURANÇA & ISOLAMENTO MULTI-TENANT

- **Autenticação & Sessões**: JWT HMAC assinado (`resolveJwtSecret`), expiração configurável, revogação individual persistida (`revoked_tokens.jti`) e revogação global por conta (`users.sessions_revoked_at`) validadas em paralelo em `requireAuth`. Cookies de sessão persistente configurados com `HttpOnly`, `SameSite=None`, `Secure` e `Partitioned`, além de double-submit CSRF e proteção `scrypt` para passwords e PINs com bloqueio exponencial persistido em `rate_limit_buckets`.
- **RBAC e Multi-Tenancy**: Todas as rotas privadas resolvem `restaurantId` a partir de parâmetros/recursos verificados no servidor (`requireRestaurantAccess`, `requireRestaurantPlanContext`, `requireResourcePlanContext`), nunca de corpo arbitrário confiado do cliente. `STAFF` deixou de ter acesso a notas financeiras, histórico de pagamentos, coordenadas bancárias e comprovativos de renovação.
- **CORS, Headers e Validação**: `isAllowedCorsOrigin` bloqueia origens não autorizadas com `403 CORS_FORBIDDEN` mesmo fora de produção; `vercel.json` e `server.ts` emitem cabeçalhos `X-Content-Type-Options`, `Referrer-Policy`, `X-DNS-Prefetch-Control`, `Permissions-Policy` e `Strict-Transport-Security`. Todos os payloads passam por schemas Zod (`src/shared/validation.ts`) e uploads Cloudinary usam assinatura autenticada com pasta prefixada por `restaurantId`.
- **PII & Logs**: `logServerError` redige tokens/segredos; `orders/analytics` mascara email e telefone para utilizadores `STAFF`; nenhum valor de `DATABASE_URL`, `DIRECT_URL` ou segredo é registado.

---

## 6. BASE DE DADOS NEON POSTGRESQL & PRISMA

- **Identificação da Branch Confirmada (Sem Exposição de Credenciais)**:
  - `DATABASE_URL` (`-pooler`, `sslmode=require`) e `DIRECT_URL` (ligação directa sem pooler, `sslmode=require`) confirmadas como válidas para o mesmo endpoint Neon (`neondb`).
  - Identidade confirmada via `pg_settings`: `neon.branch_id = br-nameless-sound-beicn4h7` (`flowmenu-estabelecimentos-planos`) e `neon.project_id = rough-dawn-44171705`. Nenhuma operação de escrita foi executada na branch `production`.
- **Estado das Migrações (`npx prisma migrate status`)**:
  - Todas as **9 migrações** (`0001_init` até `0009_reconcile_auth_sessions_and_customer_experience`) estão aplicadas com sucesso (`finished: true`, `rolled_back_at: null`) e `Database schema is up to date!`.
- **Consistência Schema vs PostgreSQL (`npx prisma migrate diff`)**:
  - Verificados todos os **28 modelos Prisma**, **84 índices** e **39 chaves estrangeiras**.
  - Diferenças detectadas: apenas `DEFAULT CURRENT_TIMESTAMP` em `updated_at` de 3 tabelas (`customer_addresses`, `rate_limit_buckets`, `system_configs`) e 2 tabelas externas/legadas (`conversion_funnel_events`, `conversion_leads`) mantidas intactas.
- **Testes Reais de Concorrência em Neon PostgreSQL (`br-nameless-sound-beicn4h7`)**:
  - **EXECUTADO COM SUCESSO** (registos sintéticos isolados criados e removidos integralmente no `finally`):
    1. `POST /api/restaurants/:id/memberships` (`SELECT ... FOR UPDATE` sobre `restaurants` no limite 2/3 PRO): `201` + `403`, exactamente 3 membros finais.
    2. `PATCH /api/orders/:id/status` (concorrência `COMPLETED` vs `CANCELLED`): `200` + `409 ORDER_STATUS_CONFLICT`, exactamente 1 carimbo atribuído na conclusão.
    3. `POST /api/public/orders/:slug` (`pg_advisory_xact_lock` + `X-Idempotency-Key` duplicado): `201` + `200` (`deduplicated`), apenas 1 linha criada em `orders`.
    4. `POST /api/customer/addresses` (`SELECT ... FOR UPDATE` sobre `users` no limite 9/10): `201` + `400`, exactamente 10 moradas finais.

---

## 7. REGRAS COMERCIAIS, SUBSCRIÇÕES E COMPATIBILIDADE VERCEL

- **Subscrições & Quotas**: Planos `START` (1 estabelecimento, 1 utilizador), `PRO` (até 3 estabelecimentos, 3 utilizadores, pedidos WhatsApp, temas, chamadas de mesa, análise) e `PREMIUM` (até 10 estabelecimentos, equipa ilimitada, modelos, fidelidade, destaque). O 1.º estabelecimento é permitido em qualquer plano; os adicionais exigem subscrição activa ou `PAST_DUE` dentro da validade e respeitam os tetos com bloqueio transaccional `FOR UPDATE`. Contas novas de restaurante recebem 14 dias gratuitos no plano `PRO` uma única vez (`memberships.length === 0`).
- **Vercel Serverless (`api/index.ts` & `vercel.json`)**:
  - Express exportado sem `app.listen()`, compatível com execuções stateless.
  - `scripts/vercel-db-sync.mjs` protege contra execução automática de `db push` em produção (`allowPushFallback` desligado quando `VERCEL_ENV === 'production'`, salvo `ALLOW_DB_PUSH_FALLBACK=true`), aplicando apenas `prisma migrate deploy`.
  - **Nota sobre SSE em Serverless**: Streams SSE (`/api/public/table-calls/:slug/:callId/stream` e `/api/notifications/stream`) utilizam EventEmitter em memória e fecham com segurança por timeout (`sseStream.ts`), sendo complementados por polling no frontend. Em multi-instância serverless na Vercel, alertas em tempo real entre instâncias distintas dependem do fallback de polling já presente (ou de um broker pub/sub externo se no futuro se exigir entrega instantânea multi-instância).

---

## 8. RESULTADOS REAIS DE VERIFICAÇÃO

| Verificação | Comando / Ferramenta | Resultado Real Observado |
|---|---|---|
| Suite completa de testes | `npm test` (`NODE_ENV=test tsx --test ...`) | **PASSOU** — **163/163 testes** aprovados (`0` falhas), incluindo 5 novos testes de concorrência, idempotência, RBAC e bloqueio DDL em `src/server/routes/hardening.test.ts`. |
| Verificação de tipos | `tsc --noEmit` (`lint_applet`) | **PASSOU** — **0 erros** de TypeScript. |
| Build de produção | `vite build` (`compile_applet`) | **PASSOU** — build concluído sem erros. |
| Consistência Prisma migrations | Script de verificação `schema.prisma` vs `0001..0009` | **PASSOU** — `0` tabelas em falta, `0` colunas em falta. |
| Validação CLI Prisma & Neon | `npx prisma validate` & `npx prisma migrate status` | **PASSOU** — schema válido e **9/9 migrações** aplicadas em `br-nameless-sound-beicn4h7` (`Database schema is up to date!`). |
| Diff Schema vs PostgreSQL | `npx prisma migrate diff` | **PASSOU** — 28 modelos, 84 índices e 39 FKs alinhados (apenas 3 defaults `updated_at` e 2 tabelas legadas `conversion_*`). |
| Testes reais de concorrência PG | Harness `tsx` contra Neon `br-nameless-sound-beicn4h7` | **PASSOU (4/4)** — memberships `FOR UPDATE`, ordem CAS/fidelidade, pedido público advisory lock, moradas `FOR UPDATE`. |
| Auditoria de dependências | `npm audit --omit=dev --json` | **4 avisos altos** isolados na CLI `prisma@6.16.2` (`@prisma/config` -> `deepmerge-ts`, `effect`), `0` avisos no runtime da API/frontend (`ISSUE-008`). |
| Inspecção Browser (`playwright-cli`) | `http://localhost:3000/` (`1440x900`), `/explorar` (`1440x900`), `/painel` -> `/entrar` (`390x844`), `/menu/palacio-do-mar` (`390x844`) | **PASSOU** — renderização responsiva limpa, títulos dinâmicos correctos e **0 erros / 0 avisos** na consola do Chromium. |

---

## 9. CHECKLIST OBRIGATÓRIA ANTES DE PREVIEW E PRODUÇÃO

1. [x] Confirmado que `DATABASE_URL` (pooled) e `DIRECT_URL` (direct) de desenvolvimento apontam exclusivamente para a branch `flowmenu-estabelecimentos-planos` (`br-nameless-sound-beicn4h7`) e que as 9 migrações (`0001..0009`) estão aplicadas e validadas com testes reais de concorrência.
2. [ ] Garantir na Vercel que o ambiente **Preview** usa as variáveis da branch `br-nameless-sound-beicn4h7` e o ambiente **Produção** aponta exclusivamente para a branch `production` da Neon.
3. [ ] Definir na Vercel os segredos de produção obrigatórios: `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET` (forte, >= 32 caracteres), `CORS_ORIGIN`, `APP_URL`, `ALLOW_DEV_ORIGINS=false`, credenciais Cloudinary e Google OAuth (`GOOGLE_CLIENT_ID`), coordenadas `FLOWBUSINESS_*` e `RESEND_API_KEY`/`EMAIL_FROM`.
4. [ ] Desactivar contas de demonstração em produção (`ENABLE_DEMO_ACCOUNTS=false`).
5. [ ] Executar `npx prisma migrate deploy` na branch `production` da Neon (com snapshot/backup prévio) durante a promoção final e confirmar o smoke test pós-deploy.
