# FlowMenu — Análise de Riscos Arquitecturais (`FLOWMENU_ARCHITECTURE_RISK_REPORT.md`)

**Data:** 2026-12-10  
**Âmbito:** Avaliação técnica dos 7 eixos arquitecturais do **FlowMenu** para operação em **Vercel Serverless + Neon PostgreSQL + Prisma 7.10.1**.

---

## Matriz Resumo de Riscos

| # | Área Avaliada | Classificação | Adequado para Staging? |
| --- | --- | --- | --- |
| **1** | Idempotência de pedidos públicos `> 12s` entre instâncias frias | **Médio** | **Aceitável para Staging** *(migração futura planeada para alta escala)* |
| **2** | Eventos SSE em ambiente Serverless (`EventEmitter` + polling adaptativo) | **Baixo / Médio** | **Aceitável para Staging** *(latência controlada de 8–18s sem custos Redis)* |
| **3** | Isolamento Multi-Tenant entre restaurantes | **Baixo (Bem Mitigado)** | **Sim** *(requer confirmação final live em Neon Staging)* |
| **4** | Concorrência em pedidos, quotas e aprovações (`FOR UPDATE`, advisory lock, CAS) | **Baixo (Bem Mitigado)** | **Sim** *(requer execução 4/4 PASS em Neon Staging)* |
| **5** | Limites de ligações Neon em Serverless | **Baixo / Médio** | **Aceitável para Staging** *(com `DATABASE_URL` `-pooler` e `max: 5`)* |
| **6** | Timeouts, cold starts e reconexão após encerramento de ligação WebSocket | **Baixo** | **Aceitável para Staging** *(retry automático em `$extends` + pool timeouts)* |
| **7** | Segurança de endpoints públicos (rate limit, validação, XSS, CORS) | **Baixo (Bem Mitigado)** | **Sim** *(pendente verificação HTTP real em Preview)* |

---

## Avaliação Detalhada por Ponto

### 1. Idempotência de Pedidos Públicos `> 12s` entre Instâncias Serverless Frias — **Risco: Médio (Aceitável para Staging)**
- **Evidência no Código (`src/server/routes/public.routes.ts` linhas 1515–1668):**
  - Camada 1: cache em memória `publicOrderIdempotencyCache` (TTL 2 minutos, máximo 500 entradas por instância), que rejeita com **`409 IDEMPOTENCY_KEY_REUSE`** se a mesma `X-Idempotency-Key` for reutilizada com fingerprint distinto.
  - Camada 2: dentro de `prisma.$transaction`, executa `SELECT pg_advisory_xact_lock(hashtext(lockToken))` e verifica pedidos `PENDING` idênticos nos últimos `ORDER_DEDUPE_WINDOW_MS` (**12 segundos**).
- **Impacto:** Em redes móveis angolanas muito instáveis, se um retry automático ocorrer **após 12 segundos** e atingir uma instância Vercel diferente (fria), a cache em memória não existirá e será criado um segundo pedido.
- **Decisão:** Aceitável para Staging e piloto inicial sem introduzir uma 10ª migration precipitada. Para alta escala em Produção, recomenda-se adicionar `idempotencyKey` + `idempotencyFingerprint` nullable com índice único `@@unique([restaurantId, idempotencyKey])` no modelo `Order`.

### 2. SSE em Serverless (`EventEmitter` & Polling Adaptativo) — **Risco: Baixo / Médio (Aceitável para Staging)**
- **Evidência no Código (`src/server/events/sseStream.ts`):**
  - `resolveSseStreamConfig()` detecta `VERCEL === '1' || AWS_LAMBDA_FUNCTION_NAME`, emite `ready` + `event: stream_end` (`{"reason":"serverless_polling_mode","mode":"serverless"}`) e fecha imediatamente a resposta HTTP.
  - O frontend transita para polling REST adaptativo (8s chamadas de mesa, 12s pedidos do painel, 18s notificações do cliente), pausando quando o separador está oculto.
- **Impacto:** Não há entrega sub-segundo via push em Vercel Serverless (latência até 12–18s), nem partilha de `EventEmitter` entre lambdas — porém evita consumo desnecessário de tempo de execução Lambda e falhas por timeout.
- **Decisão:** Adequado para Staging sem custos extras de Redis/broker; evoluir para Upstash/PubSub apenas se o volume comercial exigir KDS em tempo real sub-segundo na Vercel.

### 3. Isolamento Multi-Tenant — **Risco: Baixo (Pendente Prova Live em Neon Staging)**
- **Evidência no Código:**
  - `auth.ts` valida utilizador e memberships no PostgreSQL (`RevokedToken` + `UserSession`), nunca confiando em tenant arbitrário sem verificação de `restaurantId` / `membership`.
  - Rotas protegidas (`orders`, `products`, `categories`, `menus`, `themes`, `restaurants`) aplicam `where: { ..., restaurantId }` e validação de papel (`RESTAURANT_ADMIN`, `STAFF`, `SUPER_ADMIN`).
  - `src/server/db/prisma7.neon.integration.test.ts` agora testa explicitamente isolamento real entre `restaurant` A e `isolatedTenant` B (`findFirst` nulo + `updateMany` `count: 0`).
- **Pendência:** Executar a suite real contra Neon Staging (`4/4 PASS`).

### 4. Concorrência de Pedidos, Quotas e Fidelidade/Renovações — **Risco: Baixo (Pendente Prova Live)**
- **Evidência no Código:**
  - Criação de restaurante (`src/server/services/restaurantQuota.ts`): `SELECT id FROM "users" ... FOR UPDATE` dentro de `$transaction` serializa criação contra o limite do plano.
  - Pedidos públicos (`public.routes.ts`): `pg_advisory_xact_lock(hashtext(lockToken))` + CAS `loyaltyCard.updateMany({ where: { stampsCount: { gte: loyaltyTargetOrders } } })`.
  - Cancelamento/aprovações (`customer.routes.ts`, `restaurants.routes.ts`, `admin.routes.ts`): `FOR UPDATE` e `updateMany` com condição de estado (`status: 'PENDING'`).
  - Escolha do driver em `src/server/db/prisma.ts`: **`PrismaNeon`** (WebSocket Pool) em vez de `PrismaNeonHttp`, precisamente porque transacções interactivas e locks de sessão não funcionam em HTTP stateless.

### 5. Limites de Ligações Neon em Vercel Serverless — **Risco: Baixo / Médio (Aceitável com `-pooler`)**
- **Evidência no Código (`src/server/db/prisma.ts` linhas 94–127):**
  - `resolvePoolParameters(true)` restringe o pool a **`max: 5`** ligações por função serverless, `idleTimeoutMillis: 10_000`, `allowExitOnIdle: true`, e `enhancePostgresUrlForPool()` injeta `connection_limit=5`, `connect_timeout=15` e `pool_timeout=15`.
- **Risco Residencial:** Em picos com muitas instâncias Vercel concorrentes, se `DATABASE_URL` apontasse para a URL directa sem `-pooler`, esgotaria `max_connections` do PostgreSQL.
- **Mitigação Obrigatória:** Confirmar sempre que `DATABASE_URL` na Vercel usa o endpoint **`-pooler`** da Neon (reservando `DIRECT_URL` apenas para CLI/`vercel-db-sync.mjs`).

### 6. Timeouts e Reconexão (`PrismaNeon` + `$extends`) — **Risco: Baixo (Aceitável para Staging)**
- **Evidência no Código (`src/server/db/prisma.ts` linhas 48–83 e 221–252):**
  - `connectionTimeoutMillis: 15_000` acomoda *cold starts* de compute Neon (wake-up após suspensão).
  - `$extends` intercepta erros transitórios (`P1001`, `P1017`, `P2024`, `WebSocket is not open`, `kind: Closed`, `ECONNRESET`, `ETIMEDOUT`), executa `baseClient.$connect()` e repete a query uma vez.
  - `disconnectPrismaClient()` trata `SIGINT` e `SIGTERM` em `server.ts`.
  - *Nota técnica:* Em retries sobre transacções `$transaction` interrompidas a meio, o PostgreSQL faz rollback automático e o cliente recebe erro limpo sem corromper estado.

### 7. Segurança de Endpoints Públicos — **Risco: Baixo (Bem Mitigado)**
- **Evidência no Código:**
  - **Rate limiting distribuído (`rateLimit.ts`):** tabela `rate_limit_buckets` no PostgreSQL com limitadores globais (`240/min` em `/api`) e específicos em `publicOrderLimiter`, `publicTableCallLimiter`, `diagnosticLeadLimiter`, `authLimiter`, `refreshLimiter`, `forgotPasswordLimiter`, `uploadSignatureLimiter`.
  - **Validação estrita:** `Zod` em todos os payloads + `express.json({ limit: '512kb' })`.
  - **CORS & Headers:** `resolveAllowedOrigins()` restrito em Preview/Produção, `CSP default-src 'none'` em `/api`, `nosniff`, `HSTS` em produção, e bloqueio explícito de URLs Preview efémeros no Google OAuth.

---

## Conclusão Arquitectural

**Não existem bloqueios estruturais de código** que obriguem a redesign antes de Staging. Todos os riscos conhecidos (`idempotência > 12s` e `latência polling 8–18s`) estão devidamente mitigados para a escala de Staging/piloto, restando apenas provar o comportamento em execução real contra **Neon Staging (`4/4 PASS`)** e **Vercel Preview**.
