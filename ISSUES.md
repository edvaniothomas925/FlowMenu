# FLOWMENU — REGISTO FORMAL DE ISSUES (SEGURANÇA, DESEMPENHO E QUALIDADE)

Este documento consolida as Issues identificadas na auditoria técnica integral ao **FlowMenu** (FlowBusiness), seguindo a estrutura e prioridades operacionais da FlowBusiness (`P0` Crítico a `P3` Baixo).

---

### ISSUE-001 — Política CORS permissiva em desenvolvimento e ambiente Preview
- **ID**: `ISSUE-001`
- **Título**: Política CORS aceita qualquer `Origin` com credenciais quando `allowDevOrigins` está activo
- **Descrição**: Em `src/server/app.ts:97`, o callback do middleware `cors` verifica `if (allowedOrigins.includes(origin) || env.allowDevOrigins)`. Como `env.allowDevOrigins` é verdadeiro por omissão fora de produção (incluindo `VERCEL_ENV === 'preview'`), qualquer site externo aberto pelo utilizador pode efectuar pedidos cross-origin com `credentials: true` contra uma instância Preview ou local, contornando a lista estrita de origens de desenvolvimento já definida em `isAllowedSessionOrigin`.
- **Categoria**: `SECURITY`
- **Prioridade**: `P0 — Crítico`
- **Responsável**: `Security Engineer` + `Backend Engineer`
- **Dependências**: Nenhuma
- **Critérios de Aceitação**:
  - Origens arbitrárias (ex.: `https://evil-cors-site.example.com` ou `https://evil-attacker.run.app`) são bloqueadas com `403 CORS_FORBIDDEN` mesmo quando `allowDevOrigins` está activo.
  - Origens autorizadas explícitas (`CORS_ORIGIN`, URLs Vercel do deploy, `localhost`, `127.0.0.1` e subdomínios legítimos `https://ais-(dev|pre)-*.run.app`) continuam aceites quando permitido.
  - Testes automatizados validam ambos os casos (bloqueio e permissão).
- **Plano de Implementação**:
  1. Criar helper puro `isAllowedCorsOrigin` em `src/server/security/session.ts` (reutilizando as regras estritas de `isAllowedSessionOrigin`).
  2. Substituir `allowedOrigins.includes(origin) || env.allowDevOrigins` em `src/server/app.ts` por `isAllowedCorsOrigin`.
- **Plano de Testes**:
  - Testes unitários em `src/server/security/session.test.ts` e teste de integração HTTP em `src/server/routes/api.integration.test.ts` com `ALLOW_DEV_ORIGINS=true` / ambiente não-produtivo.
- **Estado**: `DONE`

---

### ISSUE-002 — Ausência de cabeçalhos HTTP de segurança nas respostas estáticas e HTML em produção
- **ID**: `ISSUE-002`
- **Título**: Ficheiros estáticos e `index.html` na Vercel e no servidor Node de produção sem cabeçalhos de segurança HTTP
- **Descrição**: Os endpoints `/api/*` definem cabeçalhos de protecção (`X-Content-Type-Options`, `Referrer-Policy`, `X-DNS-Prefetch-Control`, `Permissions-Policy`, `Strict-Transport-Security`), mas o ficheiro `vercel.json` apenas define `Cache-Control` para `/assets/(.*)` e ficheiros PWA. Quando a CDN da Vercel ou o ramo de produção em `server.ts` serve o `index.html` e os bundles, esses cabeçalhos não são emitidos.
- **Categoria**: `SECURITY`
- **Prioridade**: `P1 — Alto`
- **Responsável**: `DevOps Engineer` + `Security Engineer`
- **Dependências**: Nenhuma
- **Critérios de Aceitação**:
  - `vercel.json` aplica cabeçalhos de segurança (`X-Content-Type-Options`, `Referrer-Policy`, `X-DNS-Prefetch-Control`, `X-Permitted-Cross-Domain-Policies`, `Permissions-Policy`, `Strict-Transport-Security`) a `/(.*)`.
  - `server.ts` emite os mesmos cabeçalhos no modo produção ao servir `dist/` e `index.html`, sem interferir com preview em iframe.
- **Plano de Implementação**:
  1. Adicionar regra de headers em `vercel.json`.
  2. Adicionar middleware de headers de segurança no ramo `else` (`production`) em `server.ts`.
- **Plano de Testes**:
  - Validação sintáctica do `vercel.json` + teste HTTP ou build verificado.
- **Estado**: `DONE`

---

### ISSUE-003 — Verificação sequencial de token revogado e utilizador no middleware de autenticação
- **ID**: `ISSUE-003`
- **Título**: `requireAuth` e rotas públicas autenticadas executam duas consultas Prisma em série em cada pedido
- **Descrição**: Em `src/server/middleware/auth.ts:112-120` (e nos verificadores opcionais em `src/server/routes/public.routes.ts:552-556` e `1226-1236`), o servidor espera pela consulta `isTokenRevokedPersisted(decoded.jti, prisma)` antes de iniciar `prisma.user.findUnique(...)`. Isto adiciona um round-trip completo (RTT) extra até ao Neon PostgreSQL em todos os pedidos autenticados.
- **Categoria**: `PERFORMANCE`
- **Prioridade**: `P1 — Alto`
- **Responsável**: `Performance Engineer` + `Backend Engineer`
- **Dependências**: Nenhuma
- **Critérios de Aceitação**:
  - A verificação de revogação de `jti` e o carregamento do utilizador/memberships correm em paralelo via `Promise.all`.
  - Semântica de segurança mantém-se idêntica: token revogado por `jti`, utilizador inexistente/inactivo ou `sessionsRevokedAt` continuam a retornar `401`.
- **Plano de Implementação**:
  1. Paralelizar `isTokenRevokedPersisted` e `prisma.user.findUnique` em `src/server/middleware/auth.ts`.
  2. Aplicar a mesma optimização em `GET /api/public/menus/:slug` e `POST /api/public/orders/:slug` quando `token` está presente.
- **Plano de Testes**:
  - Suite de integração e testes unitários existentes + novos testes garantindo rejeição `401` quando revogado.
- **Estado**: `DONE`

---

### ISSUE-004 — Fan-out de 18 consultas e sincronização global forçada em `/api/admin/overview`
- **ID**: `ISSUE-004`
- **Título**: Endpoint `/api/admin/overview` executa 18 queries separadas e força varrimento global de assinaturas em cada leitura
- **Descrição**: `GET /api/admin/overview` (`src/server/routes/admin.routes.ts:68-131`) chama `syncExpiredSubscriptions(prisma, { force: true })` e dispara 14 chamadas `.count()` independentes além de `aggregate` e `findMany`. De forma análoga, `/api/admin/menus` e `/api/admin/subscriptions` também forçam `{ force: true }` em cada leitura.
- **Categoria**: `PERFORMANCE`
- **Prioridade**: `P1 — Alto`
- **Responsável**: `Database Engineer` + `Performance Engineer`
- **Dependências**: Nenhuma
- **Critérios de Aceitação**:
  - Contagens por estado de restaurante, publicação de menu, estado de utilizador e distribuição de planos/assinaturas consolidadas com `groupBy` (reduzindo de 18 para <= 10 queries).
  - `/api/admin/overview`, `/api/admin/menus` e `/api/admin/subscriptions` usam `syncExpiredSubscriptions(prisma)` com throttle.
  - Função pura de agregação das métricas coberta por testes unitários.
- **Plano de Implementação**:
  1. Extrair `aggregateAdminOverviewMetrics` pura para mapear os grupos Prisma.
  2. Substituir `.count()` repetidos em `admin.routes.ts` por `groupBy` por modelo e remover `{ force: true }` nas listagens GET.
- **Plano de Testes**:
  - Testes unitários de `aggregateAdminOverviewMetrics` cobrindo contagens parciais/vazias e distribuição por plano.
- **Estado**: `DONE`

---

### ISSUE-005 — Transferência N+1 de pagamentos em `/api/admin/subscriptions`
- **ID**: `ISSUE-005`
- **Título**: Listagem administrativa de assinaturas carrega todas as linhas de pagamentos só para calcular o total pago
- **Descrição**: Em `src/server/routes/admin.routes.ts:793-820`, `GET /api/admin/subscriptions` inclui `payments: { select: { amountKz: true } }` dentro de até 200 assinaturas e executa `.reduce(...)` em Node.js, transferindo registos históricos desnecessários pela rede.
- **Categoria**: `PERFORMANCE`
- **Prioridade**: `P1 — Alto`
- **Responsável**: `Database Engineer` + `Backend Engineer`
- **Dependências**: Nenhuma
- **Critérios de Aceitação**:
  - Total pago e contagem de pagamentos por assinatura calculados na base de dados via `prisma.payment.groupBy({ by: ['subscriptionId'], ... })`.
  - Formato JSON de resposta (`paymentsCount`, `totalPaidKz`) mantido 100% compatível com o frontend.
- **Plano de Implementação**:
  1. Remover `payments` aninhado do `subscription.findMany` em `admin.routes.ts`.
  2. Executar `prisma.payment.groupBy` apenas quando `subscriptions.length > 0` e mapear por `subscriptionId`.
- **Plano de Testes**:
  - Teste unitário / integração simulada validando o mapeamento exacto de `totalPaidKz` e `paymentsCount`.
- **Estado**: `DONE`

---

### ISSUE-006 — Truncamento prematuro de restaurantes e frequência de sincronização no directório público `/api/public/menus`
- **ID**: `ISSUE-006`
- **Título**: Janela `take: 48` antes da ordenação por distância/patrocínio e intervalo de throttle de 15s em leitura pública
- **Descrição**: Em `src/server/routes/public.routes.ts:191-192`, `GET /api/public/menus` limita a leitura inicial a 48 restaurantes ordenados apenas por `updatedAt: desc` antes de aplicar o filtro `maxDistanceKm` e a ordenação por `isSponsored`, `distance` ou `fee`. Além disso, `GLOBAL_SYNC_INTERVAL_MS` em `src/server/services/subscriptionEnforcement.ts:29` é de 15s, gerando verificações frequentes em tráfego público intenso.
- **Categoria**: `PERFORMANCE`
- **Prioridade**: `P1 — Alto`
- **Responsável**: `Backend Engineer` + `Performance Engineer`
- **Dependências**: Nenhuma
- **Critérios de Aceitação**:
  - Candidatos do directório ordenados por `[{ isSponsoredFeature: 'desc' }, { updatedAt: 'desc' }]` com janela ampliada (`take: 150`) antes do filtro de raio e paginação (`offset`/`limit <= 48`).
  - `GLOBAL_SYNC_INTERVAL_MS` ajustado para `60_000` ms, mantendo a aplicação imediata por restaurante em `resolveLoadedRestaurantBillingAccess` e `checkRestaurantBillingAccess`.
- **Plano de Implementação**:
  1. Ajustar `orderBy` e `take` em `public.routes.ts`.
  2. Ajustar `GLOBAL_SYNC_INTERVAL_MS` em `subscriptionEnforcement.ts`.
- **Plano de Testes**:
  - Validar testes existentes de `subscriptionEnforcement` e comportamento da paginação/ordenação pública.
- **Estado**: `DONE`

---

### ISSUE-007 — Ficheiro de testes `customerExperience.test.ts` omitido do script `npm test`
- **ID**: `ISSUE-007`
- **Título**: Suite `src/shared/customerExperience.test.ts` não é executada por `npm test`
- **Descrição**: Existem 5 testes unitários em `src/shared/customerExperience.test.ts` que não constam da lista explícita de ficheiros do script `"test"` em `package.json:13`, reduzindo a cobertura real verificada em cada execução.
- **Categoria**: `BUG`
- **Prioridade**: `P2 — Médio`
- **Responsável**: `QA Engineer`
- **Dependências**: Nenhuma
- **Critérios de Aceitação**:
  - `src/shared/customerExperience.test.ts` e quaisquer novos ficheiros de teste desta auditoria incluídos no script `"test"` de `package.json`.
  - `npm test` executa toda a suite sem falhas.
- **Plano de Implementação**:
  1. Actualizar o script `"test"` em `package.json`.
- **Plano de Testes**:
  - Correr `npm test` e confirmar aumento no total de testes executados e 100% de aprovação.
- **Estado**: `DONE`

---

### ISSUE-008 — 4 avisos de severidade alta em dependências transitivas da CLI `prisma@6.16.2`
- **ID**: `ISSUE-008`
- **Título**: `npm audit --omit=dev` reporta 4 avisos altos em `@prisma/config` (`deepmerge-ts` e `effect`)
- **Descrição**: A ferramenta CLI `prisma@6.16.2` está listada em `"dependencies"` no `package.json` por ser invocada no `vercel-build` e no arranque local (`server.ts`). O `@prisma/config` puxa transitivamente `deepmerge-ts <8.0.0` e `effect <=3.22.0`. Estes módulos não são executados pelos handlers HTTP nem pelo `@prisma/client` em runtime, mas a actualização sugerida pelo `npm audit` exige migração major para `prisma@7.10.1`.
- **Categoria**: `SECURITY`
- **Prioridade**: `P2 — Médio`
- **Responsável**: `DevOps Engineer` + `Security Engineer`
- **Dependências**: Planeamento de migração de ORM (`Prisma 6 -> 7`) e validação integral contra Neon PostgreSQL
- **Critérios de Aceitação**:
  - Avaliar compatibilidade de `prisma@7` e `prisma.config.ts` sem quebrar Vercel Serverless ou `@prisma/client`, ou mover `prisma` CLI para `devDependencies` se o fluxo de build Vercel permitir.
- **Plano de Implementação**:
  1. Manter `prisma@6.16.2` nesta entrega para não introduzir quebra de compatibilidade sem base Neon de staging dedicada.
  2. Documentar mitigação e plano de migração futura.
- **Plano de Testes**:
  - Confirmar que `@prisma/client` não tem avisos e que nenhum endpoint importa `@prisma/config`.
- **Estado**: `BLOCKED` *(aguarda janela dedicada para migração major Prisma 7)*

---

### ISSUE-009 — Tamanho dos bundles iniciais de `DashboardPage` e `PublicMenuPage`
- **ID**: `ISSUE-009`
- **Título**: Reduzir código inline em `DashboardPage.tsx` para melhorar tempo de parse em dispositivos móveis low-end
- **Descrição**: Embora os sub-painéis pesados (`OrdersPanel`, `ProductsPanel`, `QrCodePanel`, `SuperAdmin*`, `QrScannerModal`) já utilizem `React.lazy`, `DashboardPage.tsx` (159,61 kB bruto / 33,27 kB gzip) ainda contém secções de definições, equipas, estabelecimentos e o modal de criação inline.
- **Categoria**: `PERFORMANCE`
- **Prioridade**: `P2 — Médio`
- **Responsável**: `Frontend Engineer` + `Performance Engineer`
- **Dependências**: Nenhuma
- **Critérios de Aceitação**:
  - Extrair separadores `settings`, `memberships` e `restaurants` (e modal de criação) de `DashboardPage.tsx` para componentes lazy dedicados.
- **Plano de Implementação**:
  1. Extraídos `SettingsPanel.tsx`, `MembershipsPanel.tsx`, `RestaurantsPanel.tsx` e `CreateRestaurantModal.tsx` em `src/components/dashboard/` e ligados via `React.lazy` + `Suspense` em `src/pages/DashboardPage.tsx`.
- **Plano de Testes**:
  - Output de `vite build`: `DashboardPage` reduziu de `159,61 kB` (`33,27 kB` gzip) para `103,36 kB` (`24,16 kB` gzip) — redução de **35,2%** no payload JS inicial do painel.
- **Estado**: `DONE`

---

### ISSUE-010 — Limite de estabelecimentos por plano sem validação da subscrição efectiva nem bloqueio de concorrência
- **ID**: `ISSUE-010`
- **Título**: Criação de estabelecimentos ignorava limites dos planos (`Start`/`Pro`/`Premium`), estado da assinatura e condições de corrida
- **Descrição**: Em `src/server/routes/restaurants.routes.ts`, `POST /api/restaurants` verificava apenas um limite fixo de `10` estabelecimentos fora de transacção (`prisma.membership.count`), ignorava o plano efectivo e a validade da subscrição da conta, e atribuía um novo período experimental gratuito de 14 dias no plano Pro mesmo quando a conta já tinha subscrição expirada/suspensa ou estava no plano `Start`. No frontend (`RestaurantsPanel.tsx` / `DashboardPage.tsx`), não era apresentada a contagem de estabelecimentos utilizados face ao limite nem indicação clara de upgrade.
- **Categoria**: `FEATURE` / `SECURITY`
- **Prioridade**: `P1 — Alto`
- **Responsável**: `Product Architect` + `Backend Engineer` + `Database Engineer` + `Security Engineer` + `Frontend Engineer` + `QA Engineer`
- **Dependências**: Nenhuma (estrutura actual `User`, `Membership`, `Restaurant`, `Subscription` em `prisma/schema.prisma` já suporta múltiplos estabelecimentos sem alterações na BD)
- **Critérios de Aceitação**:
  - Todos os planos permitem criar o 1.º estabelecimento (`ownedCount === 0`).
  - Limites por plano definidos nos entitlements oficiais sem alterar preços: `START` (`1`), `PRO` (`3`), `PREMIUM` (`10`).
  - Criação adicional (`>= 2.º`) considera a subscrição efectiva da conta, bloqueando contas expiradas/suspensas/canceladas (`403 SUBSCRIPTION_SUSPENDED`) e respeitando o período de tolerância `PAST_DUE` antes da expiração.
  - Tentativas de contorno via API (campos forjados no payload ou `ownerEmail`) bloqueadas no servidor; pedidos simultâneos serializados via bloqueio transaccional (`SELECT ... FOR UPDATE` sobre o utilizador proprietário).
  - Estabelecimentos adicionais herdam o plano e validade efectivos da conta (sem reiniciar testes gratuitos infinitos).
  - Aba **Estabelecimentos** apresenta utilização (`usados / limite`), explicação clara ao atingir o limite ou expirar, e CTA de upgrade (`PlanUpgradeNotice` para `Pro` / `Premium`) em desktop e mobile.
- **Plano de Implementação**:
  1. Adicionado `maxRestaurants` (`1` / `3` / `10`) em `src/shared/planFeatures.ts` e criado avaliador puro `evaluateAccountRestaurantQuota` em `src/shared/restaurantQuota.ts`.
  2. Criado `src/server/services/restaurantQuota.ts` com bloqueio `FOR UPDATE` em `prisma.$transaction`, validação multi-tenant e herança da subscrição activa para estabelecimentos adicionais.
  3. Actualizados `GET /api/restaurants` (retorna `accountQuota` mesmo sob filtros) e `POST /api/restaurants` em `src/server/routes/restaurants.routes.ts`.
  4. Actualizados `RestaurantsPanel.tsx`, `CreateRestaurantModal.tsx`, `DashboardPage.tsx`, `src/services/api.ts` e `src/types/auth.ts`.
- **Plano de Testes**:
  - Testes unitários em `src/shared/restaurantQuota.test.ts` e `src/shared/planFeatures.test.ts`.
  - Testes de integração HTTP e concorrência em `src/server/routes/restaurants.quota.test.ts` (1.º estabelecimento, limites Start/Pro/Premium, conta expirada, bypass via API, isolamento multi-conta, `Promise.all` concorrente).
  - Typecheck (`tsc --noEmit`), build (`npm run build`), suite completa (`npm test`) e validação visual desktop (`1440x900`) e mobile (`390x844`) em Chromium.
- **Estado**: `DONE`

---

### ISSUE-011 — Condição de corrida em transições de estado de pedido e atribuição duplicada de carimbos de fidelidade
- **ID**: `ISSUE-011`
- **Título**: `PATCH /api/orders/:id/status` executa transição e incremento de fidelidade sem guarda atómica de estado
- **Descrição**: Em `src/server/routes/orders.routes.ts`, a verificação do estado actual do pedido ocorria antes de entrar em `prisma.$transaction`, seguida de `tx.order.update({ where: { id } })`. Dois pedidos concorrentes (ex.: duas conclusões simultâneas ou conclusão concorrente com cancelamento pelo cliente) podiam sobrescrever o estado final ou incrementar carimbos de fidelidade duas vezes.
- **Categoria**: `BUG` / `SECURITY`
- **Prioridade**: `P1 — Alto`
- **Responsável**: `Backend Engineer` + `Database Engineer` + `QA Engineer`
- **Dependências**: Nenhuma
- **Critérios de Aceitação**:
  - Transição executada atomicamente dentro de `$transaction` via `updateMany` condicional ao estado actual (`status: currentStatus`) e a `loyaltyAwarded: false` quando há atribuição de carimbo.
  - Conflitos concorrentes retornam HTTP `409 ORDER_STATUS_CONFLICT` sem emitir notificações nem atribuir carimbos.
- **Plano de Implementação**:
  1. Substituir `tx.order.update` por `tx.order.updateMany` com guarda CAS (`where: { id, restaurantId, status: currentStatus, ... }`) em `src/server/routes/orders.routes.ts`.
- **Plano de Testes**:
  - Teste de integração simulando cancelamento concorrente em `src/server/routes/hardening.test.ts` (confirma `409 ORDER_STATUS_CONFLICT`, `0` carimbos e `0` notificações).
- **Estado**: `DONE`

---

### ISSUE-012 — Duplicação de pedidos públicos por duplo clique/retry e verificação de loja pausada fora da transacção
- **ID**: `ISSUE-012`
- **Título**: `POST /api/public/orders/:slug` sem chave de idempotência nem serialização transaccional contra submissões repetidas
- **Descrição**: Submissões rápidas consecutivas ou reenvios de rede podiam gerar pedidos duplicados e resgates indevidos; além disso, `isOpenNow` era verificado apenas antes da transacção.
- **Categoria**: `BUG`
- **Prioridade**: `P1 — Alto`
- **Responsável**: `Backend Engineer` + `Frontend Engineer` + `QA Engineer`
- **Dependências**: Nenhuma
- **Critérios de Aceitação**:
  - Frontend (`PublicMenuPage.tsx` + `services/api.ts`) envia `X-Idempotency-Key` estável por tentativa de pedido.
  - Backend valida o cabeçalho, aplica `pg_advisory_xact_lock` dentro de `$transaction`, revalida `isOpenNow` dentro da transacção (`409 RESTAURANT_PAUSED`), reutiliza pedido existente (por chave ou janela curta de duplicação exacta `PENDING`) devolvendo HTTP `200` com `{ deduplicated: true }`.
- **Plano de Implementação**:
  1. Adicionar suporte a `X-Idempotency-Key` em `src/server/app.ts`, `src/services/api.ts` e `src/pages/PublicMenuPage.tsx`.
  2. Adicionar lock transaccional, revalidação de `isOpenNow` e deduplicação em `src/server/routes/public.routes.ts`.
- **Plano de Testes**:
  - Testes concorrentes com e sem `X-Idempotency-Key` e transição concorrente para pausa (`409 RESTAURANT_PAUSED`) em `src/server/routes/hardening.test.ts`.
- **Estado**: `DONE`

---

### ISSUE-013 — Condição de corrida em quotas de equipa/moradas e exposição de comprovativos/notas a `STAFF`
- **ID**: `ISSUE-013`
- **Título**: Limites de equipa (`maxTeamMembers`) e moradas (`<= 10`) sem bloqueio de linha, e acesso de `STAFF` a histórico de renovação/pagamentos
- **Descrição**: `POST /api/restaurants/:id/memberships` contava membros antes e dentro da transacção sem bloqueio `FOR UPDATE` sobre o restaurante; `POST /api/customer/addresses` verificava o limite de 10 moradas fora de `$transaction`; `GET /api/restaurants/:id/renewal-requests` e `GET /api/restaurants/:id/subscription` expunham comprovativos, referências e coordenadas bancárias a utilizadores `STAFF`.
- **Categoria**: `SECURITY` / `BUG`
- **Prioridade**: `P1 — Alto`
- **Responsável**: `Security Engineer` + `Backend Engineer` + `Frontend Engineer`
- **Dependências**: Nenhuma
- **Critérios de Aceitação**:
  - `POST /api/restaurants/:id/memberships` adquire `SELECT ... FOR UPDATE` sobre `restaurants` dentro de `$transaction`.
  - `POST /api/customer/addresses` executa `SELECT ... FOR UPDATE` sobre `users`, contagem e inserção dentro de `$transaction`.
  - `GET /api/restaurants/:id/renewal-requests` restrito a `RESTAURANT_ADMIN`; `GET /api/restaurants/:id/subscription` oculta `notes`, `payments` e `billingInfo` para `STAFF`; UI alinha separador/formulário de faturação.
- **Plano de Implementação**:
  1. Endurecer `restaurants.routes.ts`, `customer.routes.ts`, `DashboardPage.tsx` e `SubscriptionStatusPanel.tsx`.
- **Plano de Testes**:
  - Cobertura de concorrência (`Promise.all`) e controlo de acesso `STAFF` vs `RESTAURANT_ADMIN` em `src/server/routes/hardening.test.ts`.
- **Estado**: `DONE`

---

### ISSUE-014 — DDL runtime em produção/Vercel e lacuna de migração entre `prisma/schema.prisma` e `prisma/migrations/`
- **ID**: `ISSUE-014`
- **Título**: Helpers `*SchemaSync` podiam executar `ALTER/CREATE` em produção/Vercel e faltava migração SQL formal para `user_sessions` e campos VIP
- **Descrição**: `ensureAuthSchemaOnce` não verificava `VERCEL === '1'`, enquanto `ensureCustomerExperienceSchemaOnce`, `ensureRestaurantPaymentColumnsOnce` e `ensureNotificationSchemaOnce` podiam tentar DDL em runtime no ambiente serverless. Além disso, as tabelas/colunas `user_sessions`, `users.google_id`, `favorite_products`, `customer_addresses`, `orders.loyalty_reward_redeemed` e `order_items.selected_option_ids` existiam em `prisma/schema.prisma`, mas não constavam das migrações `0001..0008`.
- **Categoria**: `INFRASTRUCTURE` / `DATABASE`
- **Prioridade**: `P0 — Crítico`
- **Responsável**: `Database Engineer` + `DevOps Engineer`
- **Dependências**: Execução de `npx prisma migrate deploy` com `DATABASE_URL` e `DIRECT_URL` reais da branch Neon configuradas
- **Critérios de Aceitação**:
  - Todos os helpers `*SchemaSync` e `ensureNotificationSchemaOnce` ignoram DDL quando `NODE_ENV === 'production' || NODE_ENV === 'test' || VERCEL === '1'`.
  - Migração formal `prisma/migrations/0009_reconcile_auth_sessions_and_customer_experience/migration.sql` cobre 100% das tabelas e colunas de `prisma/schema.prisma`.
  - Aplicar e validar `migrate status`/`migrate deploy` na branch Neon `flowmenu-estabelecimentos-planos` (`br-nameless-sound-beicn4h7`) quando as credenciais estiverem presentes no ambiente.
- **Plano de Implementação**:
  1. Bloquear DDL runtime nos 4 helpers e adicionar teste unitário.
  2. Criar migração idempotente `0009_reconcile_auth_sessions_and_customer_experience`.
- **Plano de Testes**:
  - Teste unitário em `hardening.test.ts` + script de consistência `prisma/schema.prisma` vs `prisma/migrations/`.
  - Validação real na branch Neon `flowmenu-estabelecimentos-planos` (`br-nameless-sound-beicn4h7`): confirmadas `9/9` migrações aplicadas (`npx prisma migrate status` -> `Database schema is up to date!`) e schema verificado via `npx prisma migrate diff`.
- **Estado**: `DONE` *(validado em `br-nameless-sound-beicn4h7`; falta apenas correr `npx prisma migrate deploy` na branch `production` no momento da promoção)*

---

### ISSUE-015 — Guard idempotente de trial no onboarding Google e observabilidade estruturada com `requestId`
- **ID**: `ISSUE-015`
- **Título**: Guard contra criação dupla de restaurante trial em `/api/auth/complete-onboarding` e logs estruturados consistentes nos handlers
- **Descrição**: `/api/auth/complete-onboarding` podia tentar criar um restaurante trial caso o utilizador já tivesse associação prévia; além disso, diversos blocos `catch` em rotas de menu, categorias, produtos, temas, clientes e administração devolviam `503` sem registo estruturado com `requestId`.
- **Categoria**: `SECURITY` / `BUG`
- **Prioridade**: `P2 — Médio`
- **Responsável**: `Backend Engineer`
- **Dependências**: Nenhuma
- **Critérios de Aceitação**:
  - Criação de restaurante no onboarding executada apenas se `current.memberships.length === 0`.
  - Todos os blocos `catch` auditados registam erro sanitizado via `logServerError(..., { requestId: res.locals.requestId })`.
- **Plano de Implementação**:
  1. Actualizar `auth.routes.ts`, `categories.routes.ts`, `menus.routes.ts`, `themes.routes.ts`, `products.routes.ts`, `admin.routes.ts`, `orders.routes.ts`, `customer.routes.ts`, `public.routes.ts` e `restaurants.routes.ts`.
- **Plano de Testes**:
  - Teste em `src/server/routes/hardening.test.ts` garantindo `extraRestaurantsCreated === 0` quando já existe membership.
- **Estado**: `DONE`

