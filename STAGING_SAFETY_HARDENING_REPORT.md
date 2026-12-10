# FlowMenu — Relatório de Hardening para Staging (`STAGING_SAFETY_HARDENING_REPORT.md`)

**Data:** 2026-12-10  
**Âmbito:** Preparação de segurança, isolamento de dados, OAuth e resiliência Serverless antes do primeiro deployment de **Staging** na infraestrutura **Vercel + Neon PostgreSQL + Prisma `6.16.2`**.  
**Estado de Base de Dados de Produção:** Intacto (nenhuma migração, escrita ou alteração foi executada na branch Neon `production`).

---

## Nota Metodológica e de Ambiente

1. **Referência ao `PRE_PRODUCTION_FINAL_AUDIT.md`:** O ficheiro `PRE_PRODUCTION_FINAL_AUDIT.md` foi removido anteriormente durante a tarefa de higienização do repositório (`REPOSITORY CLEANUP & PROFESSIONAL README`). Por esse motivo, todos os riscos das Fases 1 a 5 foram auditados directamente sobre o código-fonte, scripts, configurações e testes reais existentes no workspace.
2. **Controlo de Versões Git Local:** O directório de trabalho actual (`/app/applet`) não possui repositório `.git` inicializado (`git status` devolveu `fatal: not a git repository`). A criação de uma branch Git isolada para estas alterações encontra-se **BLOQUEADA** neste ambiente local e deve ser executada explicitamente antes de enviar o código para o GitHub (`edvaniothomas925/FlowMenu`).
3. **Política de Segredos:** Nenhuma credencial, string de ligação PostgreSQL (`DATABASE_URL` / `DIRECT_URL`), segredo JWT ou identificador de produção foi exposto neste relatório ou nos logs do sistema.

---

## Resumo Executivo & Veredicto Final

**Veredicto:** **`STAGING SAFE TO DEPLOY`** *(condicionado ao aprovisionamento correcto das variáveis de Staging na Vercel, criação da branch Neon dedicada de Staging, registo do domínio fixo no Google Cloud Console e criação da branch Git dedicada no push).*

Todas as protecções *fail-closed* de base de dados, restrição de CORS/OAuth para domínio fixo de Staging, blindagem de idempotência de pedidos públicos e validação de fallback SSE em ambiente serverless foram implementadas e verificadas através de **168 testes automatizados**, typecheck estrito e build de produção.

---

## Fase 1 — Protecção Fail-Closed das Bases de Dados (Vercel + Neon + Prisma)

### Problemas Identificados na Auditoria
1. **Excepção perigosa em Preview Deployments:** `scripts/vercel-db-sync.mjs` permitia contornar o bloqueio de Preview caso `VERCEL_GIT_COMMIT_REF` fosse `qa/client-simulation`.
2. **Fallback automático de `prisma db push`:** Existia suporte opcional para `ALLOW_DB_PUSH_FALLBACK="true"` em caso de erro `P3005`, criando risco de alteração destrutiva de schema fora de migrations versionadas.
3. **Ausência de verificação forte de identidade da base/branch Neon:** O script não validava se `DATABASE_URL` e `DIRECT_URL` apontavam para o mesmo endpoint Neon/base de dados (risco de *split-brain*), não exigia `EXPECTED_NEON_HOST` / `EXPECTED_DB_NAME`, nem bloqueava explicitamente o apontamento acidental de Staging para `PRODUCTION_NEON_HOST` ou para a branch `default` do Neon.
4. **Auto-sync implícito no arranque (`server.ts`):** Embora condicionado a `NODE_ENV === 'development'`, faltavam guardas explícitas contra execução em contexto Vercel/Preview.

### Alterações Implementadas
- **`scripts/vercel-db-sync.mjs`**:
  - Removido completamente o fallback `prisma db push`. Qualquer tentativa com `ALLOW_DB_PUSH_FALLBACK="true"` resulta agora em **aborto imediato (`exit 1`)**.
  - Removido o bypass por nome de branch Git (`qa/client-simulation`). Builds com `VERCEL_ENV="preview"` **nunca** executam `prisma migrate deploy` nem `db push` (mesmo que `ALLOW_EXPLICIT_DB_MIGRATE="true"` ou `--controlled` seja passado).
  - Adicionada função `evaluateMigrationExecutionPolicy()`: no build padrão da Vercel (`npm run vercel-build`), a sincronização fica **desactivada por omissão** (*fail-closed*), exigindo execução explícita controlada (`npm run db:migrate:controlled`) ou opt-in explícito `ALLOW_EXPLICIT_DB_MIGRATE="true"` fora de Preview, com validação obrigatória de `FLOWMENU_TARGET_ENV` (`development | staging | production`) e verificação de conflito contra `VERCEL_ENV`.
  - Adicionada função `verifyDatabaseTargetIdentity()`:
    - Valida formato PostgreSQL válido e obrigatoriedade de `sslmode=require` (ou `verify-ca`/`verify-full`) para hosts remotos.
    - Detecta *split-brain* comparando `databaseName` e `endpointKey` entre `DATABASE_URL` e `DIRECT_URL`.
    - Exige correspondência exacta com `EXPECTED_NEON_HOST` e `EXPECTED_DB_NAME` (aborta caso contrário).
    - Bloqueia explicitamente qualquer execução não-produção (`staging` / `development`) caso `DATABASE_URL` ou `DIRECT_URL` corresponda a `PRODUCTION_NEON_HOST`.
    - Suporta validação opcional via API Neon (`NEON_API_KEY`, `NEON_PROJECT_ID`, `EXPECTED_NEON_BRANCH_NAME`/`ID`), recusando executar `staging` contra uma branch marcada como `default: true`.
    - Executa sonda SQL read-only (`SELECT current_database()`) e verifica eventual marcador `flowmenu_db_env` em `system_configs` (bloqueando se a base estiver marcada internamente como `"production"`).
  - Adicionada função `sanitizeDatabaseDiagnostics()` para redigir automaticamente URLs PostgreSQL, senhas e tokens em mensagens de erro.
- **`server.ts`**: Restringido o sync automático no arranque estritamente a desenvolvimento local (`NODE_ENV === 'development'`, `VERCEL !== '1'`, `VERCEL_ENV !== 'preview'`, `AUTO_DEV_MIGRATE !== 'false'`).
- **`package.json`**: Adicionado script explícito `"db:migrate:controlled": "node scripts/vercel-db-sync.mjs --controlled"`.
- **`.env.example` & `README.md`**: Removida a variável `ALLOW_DB_PUSH_FALLBACK` e documentadas `FLOWMENU_TARGET_ENV`, `ALLOW_EXPLICIT_DB_MIGRATE`, `EXPECTED_NEON_HOST`, `EXPECTED_DB_NAME`, `PRODUCTION_NEON_HOST` e o fluxo controlado `npm run db:migrate:controlled`.

---

## Fase 2 — Google OAuth com Domínio Fixo de Staging

### Problemas Identificados na Auditoria
1. **Confiança implícita em URLs efémeros da Vercel:** `parseServerEnv()` adicionava `VERCEL_URL` e `VERCEL_BRANCH_URL` ao `corsOrigin` por omissão mesmo quando `APP_URL` estava configurado ou em contexto `VERCEL_ENV="preview"`.
2. **`redirect_uri` com fallback dinâmico:** `resolveGoogleRedirectUri()` podia derivar o callback a partir de `requestOrigin` quando `APP_URL` era omisso ou não verificado, permitindo incompatibilidade com a whitelist do Google Cloud Console.
3. **Permissividade no bridge de popup e callback:**
   - `isAllowedOpenerOrigin()` caía silenciosamente para `allowedOrigins[0]` mesmo quando um Preview desconhecido ou origem estrangeira era enviada em `GET /api/auth/google/url?origin=...`.
   - `renderGoogleFragmentBridgeHtml()` não validava estritamente a origem de destino quando `targetOrigin` era desconhecido e o cliente (`AuthPage.tsx`) não validava `event.source === popupRef.current`.

### Alterações Implementadas
- **`src/server/config/env.ts`**:
  - Adicionada propriedade `googleRedirectUri` (`GOOGLE_OAUTH_REDIRECT_URI`).
  - Quando `APP_URL` está configurado ou `VERCEL_ENV === 'preview'`, `VERCEL_URL` e `VERCEL_BRANCH_URL` **não** são adicionados à lista automática de origens confiáveis; em `VERCEL_ENV === 'preview'`, `appUrl` também não recua para `VERCEL_URL`.
  - `allowDevOrigins` permanece `false` por omissão em `production` e `preview` (só `true` em `development` local fora da Vercel ou com opt-in explícito).
  - Exportada a função única `resolveAllowedOrigins()` para unificar a allowlist normalizada entre CORS, CSRF e Google OAuth.
- **`src/server/security/googleOAuth.ts`**:
  - `resolveGoogleRedirectUri()` suporta `GOOGLE_OAUTH_REDIRECT_URI` explícito e proíbe fallback para `requestOrigin` quando `allowDevOrigins === false`.
  - Adicionadas funções `isTrustedGoogleOrigin()` e `resolveStrictGoogleOAuthContext()`: exigem que tanto a origem do `redirect_uri` como a origem do pedido/opener estejam na allowlist autorizada e **sejam idênticas** em modo não-dev (Staging/Produção), devolvendo `null` (*fail-closed*) caso contrário.
  - `renderGoogleFragmentBridgeHtml()` agora exige que o `openerOrigin` descodificado do `state` passe em `isAuthorizedOrigin()` e recusa executar `window.opener.postMessage` quando `targetOrigin` é `null`.
- **`src/server/app.ts` & `src/server/routes/auth.routes.ts`**:
  - Unificação da allowlist via `resolveAllowedOrigins()`.
  - `GET /api/auth/google/url` devolve **`403 OAUTH_ORIGIN_MISMATCH`** para qualquer Preview URL desconhecido ou origem divergente do domínio fixo configurado.
  - `GET /api/auth/google/callback` valida o host/origem do pedido via `isTrustedGoogleOrigin()`, devolvendo **`403 OAUTH_CALLBACK_ORIGIN_FORBIDDEN`** se acedido através de domínio Preview não autorizado.
  - `POST /api/auth/google/verify` valida `isTrustedGoogleOrigin(statePayload.openerOrigin, ...)` antes de aceitar o token.
- **`src/pages/AuthPage.tsx`**:
  - Adicionada verificação `if (!popupRef.current || event.source !== popupRef.current) return;` no listener `message`, além de verificação estrita de `event.origin === window.location.origin`.

---

## Fase 3 — Idempotência de Pedidos Públicos (`POST /api/public/orders/:slug`)

### Análise Realizada
- O endpoint `POST /api/public/orders/:slug` (`src/server/routes/public.routes.ts`) possui actualmente duas camadas:
  1. **Cache em memória por instância (`publicOrderIdempotencyCache`):** `Map` com TTL de 2 minutos e limite de 500 registos indexada por `${restaurantId}:${idempotencyKey}`. Em Vercel Serverless (múltiplas instâncias frias/paralelas), esta cache não é partilhada entre instâncias.
  2. **Deduplicação transaccional distribuída em PostgreSQL:** Antes de criar o pedido, o servidor executa `pg_advisory_xact_lock(hashtext(lockToken))` dentro da transacção Prisma e pesquisa `recentCandidates` numa janela de **12 segundos** comparando `restaurantId`, `customerName`, `customerPhone`, `fulfillmentType`, `deliveryAddress`, `tableLabel`, `totalKz`, `loyaltyRewardRedeemed` e a composição exacta de produtos/opções/quantidades.

### Melhorias Implementadas
- **`src/server/routes/public.routes.ts`**: Quando uma `X-Idempotency-Key` ainda activa na cache é reutilizada com uma assinatura de pedido diferente (`orderFingerprint !== cached.orderFingerprint`), o backend agora devolve **`409 IDEMPOTENCY_KEY_REUSE`** em vez de devolver silenciosamente o pedido anterior.
- **`src/pages/PublicMenuPage.tsx`**: Expandida a limpeza automática de `orderAttemptKeyRef` sempre que o cliente altera dados do formulário (`customerName`, `customerPhone`, `customerLocation`, `notes`, `slug`) além de carrinho, tipo de entrega e fidelidade — evitando colisões de chave entre submissões distintas.

### Decisão Arquitectural & Plano Futuro
- **Decisão para Staging:** **Não alterar `prisma/schema.prisma` nem criar uma 10ª migração neste momento.** Para o volume esperado em Staging e piloto inicial, o `pg_advisory_xact_lock` + verificação transaccional em PostgreSQL já garante protecção distribuída entre múltiplas instâncias Vercel contra duplo clique, retries rápidos (<12s) e condições de corrida, sem risco de bloqueios ou conflitos de schema no lançamento.
- **Limitação conhecida:** Retries com a mesma `X-Idempotency-Key` que ocorram **após 12 segundos** e caiam numa instância serverless fria diferente não encontrarão a cache em memória e criarão um novo pedido (comportamento aceitável para evitar falsos bloqueios caso um cliente repita exactamente o mesmo pedido minutos depois).
- **Migração futura (Produção de alta escala):** Quando necessário, adicionar ao modelo `Order` duas colunas nullable (`idempotencyKey String? @map("idempotency_key")` e `idempotencyFingerprint String? @map("idempotency_fingerprint")`) com índice único `@@unique([restaurantId, idempotencyKey])` (em PostgreSQL múltiplos `NULL` são permitidos, preservando 100% dos pedidos legados e clientes sem cabeçalho).

---

## Fase 4 — Eventos em Ambiente Serverless (`EventEmitter` & SSE)

### Análise Realizada
- **`src/server/events/sseStream.ts` & `src/server/events/orderEvents.ts`**:
  - `resolveSseStreamConfig()` detecta explicitamente `process.env.VERCEL === '1' || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME)`.
  - Em runtime Vercel Serverless, o endpoint SSE (`/api/orders/stream`, `/api/customer/notifications/stream`, `/api/public/menus/:slug/table-call/stream`) emite imediatamente `event: stream_end` com `{"reason":"serverless_polling_mode","mode":"serverless"}` e encerra o stream sem subscrever ao `EventEmitter` em memória nem prender ligações Lambda.
- **`src/context/AuthContext.tsx` & `src/pages/PublicMenuPage.tsx`**:
  - Ao receber `stream_end` em modo serverless, o frontend activa `pollingOnlyMode = true` e executa polling REST adaptativo autenticado (12s para painel de operador, 18s para notificações de cliente, 8s para chamadas de mesa), pausando automaticamente quando o separador está oculto (`document.visibilityState === 'hidden'`).
- **Decisão Arquitectural:** O fallback REST adaptativo existente é **suficiente, estável e sem custos adicionais** para Staging e lançamento comercial inicial, não sendo necessário introduzir Redis, Upstash ou brokers externos nesta fase.
- **Limitação documentada:** A latência máxima de actualização de novos pedidos/notificações na Vercel será a janela do polling (12–18 segundos), mantendo entrega instantânea via SSE apenas em execução Node contínua (desenvolvimento local ou servidor dedicado).

---

## Fase 5 — Resultados Reais de Testes, Lint e Build

Todos os comandos abaixo foram executados após as últimas alterações de código (sem qualquer ligação ou alteração à base de produção):

| Verificação | Comando Executado | Resultado Real | Detalhes |
| --- | --- | --- | --- |
| Suite de Testes | `npm test` | **PASS (168 / 168)** | 0 falhas, 0 ignorados (`7.44s`), incluindo novos testes de `vercel-db-sync`, Neon branch guard, CORS Preview/Staging, OAuth estrito e `409 IDEMPOTENCY_KEY_REUSE`. |
| Typecheck | `npm run lint` | **PASS (0 erros)** | `tsc --noEmit` concluído sem erros de tipagem. |
| Build Produção | `npm run build` | **PASS (`808ms`)** | `vite build` + `vite-plugin-pwa` (`72` entradas precache). |
| Validação Prisma | `npx prisma validate` | **PASS** | `prisma/schema.prisma` válido (9 migrations preservadas). |
| CLI Guard Preview | `VERCEL_ENV=preview ALLOW_EXPLICIT_DB_MIGRATE=true FLOWMENU_TARGET_ENV=staging node scripts/vercel-db-sync.mjs --controlled` | **PASS (bloqueado)** | Sai com mensagem segura sem executar migrações ou ler base de dados. |
| CLI Guard `db push` | `ALLOW_DB_PUSH_FALLBACK=true FLOWMENU_TARGET_ENV=staging node scripts/vercel-db-sync.mjs --controlled` | **PASS (abortado `exit != 0`)** | Recusa política `ALLOW_DB_PUSH_FALLBACK`. |
| CLI Guard Build padrão | `VERCEL_ENV=production FLOWMENU_TARGET_ENV=production node scripts/vercel-db-sync.mjs` | **PASS (ignorado)** | Não executa migrations automaticamente durante builds sem opt-in explícito. |
| CLI Guard sem identidade | `FLOWMENU_TARGET_ENV=staging DATABASE_URL=... DIRECT_URL=... node scripts/vercel-db-sync.mjs --controlled` | **PASS (abortado `exit != 0`)** | Aborta por falta de `EXPECTED_NEON_HOST` e `EXPECTED_DB_NAME` sem vazar URLs. |

---

## Ficheiros Modificados / Criados

- `scripts/vercel-db-sync.mjs` — Hardening *fail-closed* de migrations, remoção de `db push` e bypass QA, verificação de identidade Neon/SQL e redacção de diagnósticos.
- `server.ts` — Bloqueio de auto-sync em Preview/Vercel.
- `package.json` — Novo script `db:migrate:controlled`.
- `.env.example` & `README.md` — Actualização das variáveis de ambiente e procedimentos de migração/deploy.
- `src/server/config/env.ts` — `GOOGLE_OAUTH_REDIRECT_URI`, exclusão de `VERCEL_URL`/`VERCEL_BRANCH_URL` em Preview/APP_URL fixo, e `resolveAllowedOrigins()`.
- `src/server/security/googleOAuth.ts` — `isTrustedGoogleOrigin()`, `resolveStrictGoogleOAuthContext()`, `resolveGoogleRedirectUri()` estrito e bridge HTML com verificação rigorosa de origem.
- `src/server/app.ts` & `src/server/routes/auth.routes.ts` — Enforçamento de domínio fixo de Staging no CORS, `/google/url`, `/google/callback` e `/google/verify`.
- `src/pages/AuthPage.tsx` — Validação de `event.source === popupRef.current` no fluxo OAuth popup.
- `src/server/routes/public.routes.ts` & `src/pages/PublicMenuPage.tsx` — Rejeição `409 IDEMPOTENCY_KEY_REUSE` e reset completo da chave de tentativa ao editar campos/carrinho.
- `src/server/config/env.test.ts`, `src/server/security/googleOAuth.test.ts`, `src/server/routes/hardening.test.ts`, `src/server/routes/api.integration.test.ts` — Cobertura unitária e de integração para todos os controlos implementados.
- `STAGING_SAFETY_HARDENING_REPORT.md` — Este relatório.

---

## Checklist Obrigatória de Configuração Manual Antes do Deploy de Staging

### 1. Neon PostgreSQL (Branch Dedicada de Staging)
1. Confirmar na consola Neon a existência de uma branch separada da `production` (ex.: `staging`), com base de dados própria (ex.: `flowmenu_staging`).
2. Copiar as duas strings da branch **Staging** (nunca da branch `production`):
   - `DATABASE_URL` (com `-pooler` e `?sslmode=require`)
   - `DIRECT_URL` (sem `-pooler` e `?sslmode=require`)
3. *(Opcional recomendado)* Na tabela `system_configs` da branch Staging, registar `key = 'flowmenu_db_env'`, `value = 'staging'` (e na base de produção, `value = 'production'`), activando a dupla confirmação SQL interna.

### 2. Vercel (Ambiente **Preview** / Branch de Staging com Domínio Fixo)
1. Associar um domínio fixo de Staging (ex.: `staging.flowmenu.ao` ou domínio customizado da Vercel apontado exclusivamente para a branch `staging`) nas definições de **Domains** do projecto na Vercel.
2. Configurar as variáveis de ambiente **apenas para o scope `Preview` (ou branch `staging`)**, separadas de `Production`:
   - `APP_URL="https://staging.flowmenu.ao"`
   - `CORS_ORIGIN="https://staging.flowmenu.ao"`
   - `GOOGLE_OAUTH_REDIRECT_URI="https://staging.flowmenu.ao/api/auth/google/callback"`
   - `GOOGLE_CLIENT_ID="<Client ID Web OAuth>"`
   - `DATABASE_URL="<String pooler da branch Neon staging com sslmode=require>"`
   - `DIRECT_URL="<String directa da branch Neon staging com sslmode=require>"`
   - `FLOWMENU_TARGET_ENV="staging"`
   - `ALLOW_EXPLICIT_DB_MIGRATE="false"` *(manter `false` nos builds normais)*
   - `EXPECTED_NEON_HOST="<host directo ou endpoint id ep-... da branch staging>"`
   - `EXPECTED_DB_NAME="<nome exacto da BD de staging>"`
   - `PRODUCTION_NEON_HOST="<host ou endpoint id ep-... da branch production para bloqueio cruzado>"`
   - `ALLOW_DEV_ORIGINS="false"`
   - `ENABLE_DEMO_ACCOUNTS="false"` *(ou `"true"` apenas se pretender testar contas demo em Staging)*
   - `JWT_SECRET="<Segredo aleatório >= 32 caracteres exclusivo de Staging, diferente de Produção>"`

> **Atenção:** Aceda ao Staging **sempre** pelo domínio fixo (`https://staging.flowmenu.ao`). URLs efémeros `*.vercel.app` gerados automaticamente para commits serão recusados pelo CORS (`403 CORS_FORBIDDEN`) e pelo Google OAuth (`403 OAUTH_ORIGIN_MISMATCH`) por desenho de segurança.

### 3. Google Cloud Console (OAuth 2.0)
1. Abrir **APIs & Services > Credentials** do OAuth Client ID usado em Staging.
2. Em **Authorized JavaScript origins**, adicionar exactamente:
   - `https://staging.flowmenu.ao`
3. Em **Authorized redirect URIs**, adicionar exactamente:
   - `https://staging.flowmenu.ao/api/auth/google/callback`

### 4. Execução Controlada de Migrações em Staging
Antes de iniciar testes manuais após um deploy que inclua novas migrações Prisma, executar a partir de um terminal autorizado (com as variáveis da branch Staging carregadas):
```bash
FLOWMENU_TARGET_ENV=staging npm run db:migrate:controlled
```
Opcionalmente, adicionar `NEON_API_KEY`, `NEON_PROJECT_ID` e `EXPECTED_NEON_BRANCH_NAME` para validação cruzada directamente contra a API Neon.

---

## Riscos Residuais & Pendências

1. **Branch Git local ausente (`BLOQUEADO` localmente):** Criar e trabalhar numa branch dedicada no repositório remoto (`git checkout -b hardening/staging-safety`) antes de fazer push para o GitHub.
2. **Idempotência acima de 12s entre instâncias serverless frias:** Documentada e aceite para Staging/piloto; planeada evolução para índice único `@@unique([restaurantId, idempotencyKey])` quando o tráfego de produção justificar uma nova migração.
3. **Latência de 12–18s em actualizações em tempo real na Vercel:** Comportamento esperado do fallback REST adaptativo em ambiente serverless sem Redis.
