# FlowMenu — Avaliação Técnica e de Segurança: Prisma 6 vs Prisma 7 (`PRISMA_MIGRATION_ASSESSMENT.md`)

**Data da Auditoria:** 2026-12-10  
**Âmbito:** Diagnóstico técnico, auditoria de segurança de dependências (`npm audit`), compatibilidade com Prisma 7, impacto arquitectural em Neon PostgreSQL + Vercel Serverless, e recomendação estratégica para o FlowMenu (FlowBusiness).  
**Modo de Execução:** Auditoria **apenas de leitura** — nenhum ficheiro de código, `package.json`, `prisma/schema.prisma`, migração ou base de dados foi modificado.

---

## Recomendação Final (Conclusão Executiva)

**Decisão:** **`UPDATE WITHIN PRISMA 6`** *(actualizar controladamente de `6.16.2` para `6.19.3` dentro da linha Prisma 6 em branch isolada, mantendo rejeitada a migração para Prisma 7 nesta fase pré-comercial).*

**Síntese da Justificação:**
1. O runtime de produção do FlowMenu (`@prisma/client@6.16.2`) apresenta **0 vulnerabilidades reportadas** pelo `npm audit`. Os 4 avisos `high` associados ao Prisma provêm exclusivamente de dependências transitivas de CLI (`@prisma/config` → `deepmerge-ts` e `effect`), **não carregadas pela API Serverless em produção**.
2. Mesmo a linha **Prisma 7** (`7.10.1`) introduz rupturas arquitecturais profundas (remoção de `url`/`directUrl` do `schema.prisma`, obrigatoriedade de `prisma.config.ts`, remoção do gerador `prisma-client-js`, obrigatoriedade de *Driver Adapters* como `@prisma/adapter-neon` / `@prisma/adapter-pg`, alteração de `datasourceUrl` em `src/server/db/prisma.ts` e `scripts/vercel-db-sync.mjs`, e reescrita de imports em 26 ficheiros) e ainda mantém `effect@3.20.0` (ainda abrangido por `GHSA-7589-6fvf-x4pw` `<=3.22.0`).
3. Actualizar dentro da linha **Prisma 6 (`6.16.2` → `6.19.3`)** corrige 1 dos 2 avisos de `effect` (`GHSA-38f7-945m-qr2g`), incorpora correcções finais de bugs da linha 6.x com **zero breaking changes**, preserva integralmente as 9 migrations, os locks `FOR UPDATE`, `pg_advisory_xact_lock` e o pooling Neon, e evita introduzir risco de regressão antes do lançamento comercial.

---

## 1. Estado Actual Confirmado no Repositório

Verificação directa sobre o workspace actual (sem assumir relatórios anteriores):

| Métrica / Componente | Valor Reportado Anteriormente | Valor Verificado no Código Actual | Fonte / Evidência |
| --- | --- | --- | --- |
| `prisma` instalado | `6.16.2` | **`6.16.2`** (listado em `dependencies` no `package.json`) | `package.json`, `package-lock.json`, `npx prisma -v` |
| `@prisma/client` instalado | `6.16.2` | **`6.16.2`** (`dependencies`) | `package.json`, `npx prisma -v` |
| Node.js / npm / TypeScript | — | Node **`v22.23.5`**, npm **`10.9.9`**, TypeScript **`7.0.2`** | `node -v`, `npm -v`, `npx tsc -v` |
| Engines Prisma 6 | — | `libquery_engine-debian-openssl-3.0.x.so.node` + `schema-engine-cli` (`6.16.0-7`) | `npx prisma -v` |
| Modelos Prisma (`schema.prisma`) | 28 modelos | **28 modelos** e **12 enums** | `prisma/schema.prisma` |
| Índices e Uniques | 84 índices | **38 `@@index`**, **4 `@@unique`**, **12 `@unique`** no schema; **28 `CREATE TABLE`** e **50 `CREATE [UNIQUE] INDEX`** nas migrations (+ 28 PKs = 78 índices em SQL) | `prisma/schema.prisma`, `prisma/migrations/*/migration.sql` |
| Relações / FKs | 39 relações/FKs | **41 `@relation`** no `schema.prisma`; **32 constraints `FOREIGN KEY`** explícitas nas migrations SQL | `prisma/schema.prisma`, `prisma/migrations/*/migration.sql` |
| Migrations existentes | 9 migrations | **9 migrations** formais (`0001_init` a `0009_reconcile_auth_sessions_and_customer_experience`) | `prisma/migrations/` |
| Ficheiros com dependência `@prisma/client` | — | **26 ficheiros** (`21` em `src/server/*`, `4` suites `*.test.ts`, `1` em `scripts/vercel-db-sync.mjs`) | `grep` em `src`, `scripts`, `server.ts`, `api` |
| Testes automatizados | 163/163 aprovados | **168/168 aprovados** (`npm test`), incluindo 5 novos testes de hardening Staging | `npm test` (executado no ciclo anterior sem alterações posteriores) |
| Testes contra PostgreSQL/Neon real | "anteriormente aprovados" | **Não executados nesta auditoria**; as suites unitárias/integração em `npm test` usam `mockPrisma` em memória | `src/server/routes/*.test.ts`, `src/server/db/prisma.test.ts` |

### Uso Actual de Prisma no Código
- `prisma/schema.prisma`: usa `generator client { provider = "prisma-client-js" }` e `datasource db { provider = "postgresql"; url = env("DATABASE_URL"); directUrl = env("DIRECT_URL") }`.
- `src/server/db/prisma.ts`: singleton global (`globalThis._flowmenuPrisma`), `new PrismaClient({ datasourceUrl, log: [{ emit: 'event', level: 'error' }, { emit: 'event', level: 'warn' }] })`, handlers `baseClient.$on('error' | 'warn')`, extensão `$extends({ query: { $allModels: { $allOperations } } })` para auto-reconexão em encerramento transitório do socket Neon (`kind: Closed`, `P1001`, `P1017`, `P2024`), e `enhancePostgresUrlForPool` (`connect_timeout=15`, `pool_timeout=15`, `connection_limit=5` na Vercel).
- `scripts/vercel-db-sync.mjs`: importa dinamicamente `@prisma/client` para sondagem de identidade (`SELECT current_database()`, `system_configs`) usando `new PrismaClient({ datasourceUrl: directUrl })` e executa `node_modules/prisma/build/index.js migrate deploy` apenas em modo controlado (`--controlled` ou opt-in explícito fora de Preview).
- `vercel.json`: inclui `prisma/**` em `api/index.ts`.

---

## 2. Auditoria de Segurança e Vulnerabilidades Confirmadas (`npm audit`)

Foram executados `npm audit --json`, `npm audit`, `npm audit --omit=dev` e `npm ls` no workspace actual. Total reportado pelo `npm audit`: **9 vulnerabilidades** (**4 moderate, 4 high, 1 critical**), divididas claramente em **dois blocos independentes**:

### 2.1. Avisos Associados ao Prisma (`npm audit --omit=dev`: 4 `high`)

| Pacote Afectado | Versão Instalada | Cadeia de Dependência | Advisories (CVEs / GHSAs) | Severidade | Versão Corrigida | Contexto de Exploração | Impacto Concreto no FlowMenu | Solução Recomendada |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **`deepmerge-ts`** | `7.1.5` | `prisma@6.16.2` → `@prisma/config@6.16.2` | `GHSA-ggr8-5vv4-36mx` (`CWE-674`): *stack exhaustion* ao fundir grafos de objectos recursivos (`<8.0.0`) | **High** | `deepmerge-ts@8.0.2` (puxado apenas em `@prisma/config@7.10.1`) | Requer que um atacante controle objectos recursivos/profundamente aninhados passados à função de merge no CLI `@prisma/config`. | **Nulo em runtime.** `@prisma/client` **não** depende de `@prisma/config` nem de `deepmerge-ts`. O pacote só existe no tooling CLI (`prisma`) usado por programadores/CI com ficheiros locais confiáveis. | Aceitar como risco residual de tooling CLI em Prisma 6; opcionalmente mover `prisma` para `devDependencies` para reflectir o uso real apenas em build/CLI. |
| **`effect`** | `3.16.12` | `prisma@6.16.2` → `@prisma/config@6.16.2` | 1) `GHSA-38f7-945m-qr2g` (`CWE-362`, CVSS 7.4): perda/contaminação de contexto `AsyncLocalStorage` em fibras Effect sob carga concorrente com RPC (`<3.20.0`)<br>2) `GHSA-7589-6fvf-x4pw` (`CWE-1333`): ReDoS em `Schema.TemplateLiteral` (`<=3.22.0`) | **High** | 1) `effect >=3.20.0` (presente em `prisma@6.19.3` via `3.21.0` e em `prisma@7.10.1` via `3.20.0`)<br>2) `effect >3.22.0` (ainda não adoptado nem em `7.10.1`) | 1) Exige servidor RPC baseado em Effect com pedidos concorrentes.<br>2) Exige que input não confiável defina schemas `TemplateLiteral` ou execute expressões vulneráveis. | **Nulo em runtime.** O FlowMenu não usa Effect nem RPC Effect no servidor Express/Vercel; `@prisma/config` só corre no CLI local/migrations. | Actualizar `prisma` + `@prisma/client` para **`6.19.3`** corrige `GHSA-38f7-945m-qr2g` (`effect@3.21.0`). `GHSA-7589-6fvf-x4pw` permanece não explorável em CLI. |
| **`@prisma/config`** / **`prisma`** | `6.16.2` | Directa (`dependencies`) | Marcados por propagação directa de `deepmerge-ts` e `effect` (`6.13.0-dev.1 - 7.10.0`) | **High** *(propagada)* | `prisma@7.10.1` (major) para remover o aviso de `deepmerge-ts`, mas ainda usa `effect@3.20.0` | Propagação de CLI de configuração (`prisma.config`). | **Nulo no tráfego público/API.** Apenas afecta execução manual do CLI `prisma`. | Não migrar para Prisma 7 só para tentar silenciar estes avisos, pois nem `7.10.1` elimina totalmente `effect <=3.22.0`. |
| **`@prisma/client`** | `6.16.2` | Directa (`dependencies`) | **Nenhum aviso reportado** | **Nenhuma** | N/A (`6.19.3` disponível como patch) | — | Cliente usado em produção na Vercel e Express encontra-se limpo no `npm audit`. | Manter na linha 6.x (actualizar para `6.19.3`). |

### 2.2. Outros Avisos no `npm audit` (Fora do Prisma — `devDependencies`)

Para transparência total do `npm audit` (os 5 avisos restantes dos 9 totais):

| Pacote | Versão | Cadeia | Severidade | Impacto no FlowMenu | Solução |
| --- | --- | --- | --- | --- | --- |
| `cross-spawn` | `7.0.6` | `vite-plugin-pwa@2.0.0` → `workbox-build@7.4.1` → `glob` → `foreground-child` | **Critical / High** (`GHSA-ghv9-86vm-4v8m`, `GHSA-m6qr-m48x-3xhh`, `GHSA-w3gc-668g-rf8f`, todos **específicos de Windows** `<7.1.0`/`<7.1.1`) | Build-time apenas (`devDependencies`); ambiente de build Vercel/CI e servidor é Linux. | Corrigível no futuro com `overrides` ou revisão de `vite-plugin-pwa`, sem relação com Prisma. |
| `glob` / `minimatch` | `11.1.0` / `<=11.0.7` | `vite-plugin-pwa@2.0.0` → `workbox-build@7.4.1` | **Moderate** (`GHSA-3g3m-2fjr-6pw4`, `GHSA-c6wh-w8c3-cv3g`, `GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4`) | Build-time apenas (geração do Service Worker PWA no `vite build`). | Fora do âmbito Prisma; não afecta runtime serverless. |

---

## 3. Análise Detalhada da Linha Prisma 6 (`6.16.2` vs `6.19.3`)

- **Última versão estável 6.x disponível no registo npm:** **`6.19.3`** (`dist-tags.prev` = `6.19.3`; versões publicadas após `6.16.2`: `6.16.3`, `6.17.0`, `6.17.1`, `6.18.0`, `6.19.0`, `6.19.1`, `6.19.2`, `6.19.3`).
- **O que muda de `6.16.2` para `6.19.3`:**
  - `6.17.x`: melhorias em peer dependencies (`@opentelemetry/instrumentation`) e estabilidade geral.
  - `6.18.x`: suporte opcional inicial a `prisma.config.ts` (sem remover compatibilidade com `schema.prisma` clássico) e melhorias de tipagem `Bytes` / `Uint8Array`.
  - `6.19.x`: correcção de bugs em migrações ao remover modelos, alinhamento de convenções de nomes em campos/relações, comentários `biome ignore` no cliente gerado e actualização de `@prisma/config` com `effect@3.21.0` (corrigindo `GHSA-38f7-945m-qr2g`).
- **Compatibilidade com o FlowMenu actual:**
  - **100% retrocompatível** com Node `v22.23.5`, Neon pooler (`PgBouncer`) + `DIRECT_URL`, Vercel Serverless (`debian-openssl-3.0.x`), `datasourceUrl`, `$on('error' | 'warn')`, `$extends`, `$transaction`, `FOR UPDATE`, `pg_advisory_xact_lock`, e todas as 9 migrations.
  - **Zero alterações obrigatórias** em `schema.prisma`, `src/server/db/prisma.ts`, `scripts/vercel-db-sync.mjs` ou rotas.
- **Limitação da linha Prisma 6:**
  - É uma linha em **fim de ciclo funcional** (substituída por Prisma 7 como `latest`/stable anterior e Prisma 8 em `rc`). Futuro suporte de novas features ORM e eventuais patches de segurança a longo prazo exigirão planeamento para Prisma 7+ após a estabilização comercial.

---

## 4. Análise Técnica do Prisma 7 e Alterações Exigidas

Com base na documentação oficial do Prisma 7 (arquitectura *Rust-free* TypeScript-first) e no código real do FlowMenu, a migração para Prisma 7 (`7.10.1`) **exige obrigatoriamente** as seguintes alterações:

### 4.1. Alterações no `prisma/schema.prisma`
1. **Gerador:** Substituir `provider = "prisma-client-js"` pelo novo gerador `provider = "prisma-client"` com propriedade **`output` obrigatória** (ex.: `output = "../src/generated/prisma"`), porque o Prisma 7 deixa de gerar o cliente dentro de `node_modules/@prisma/client`.
2. **Remoção de URLs do `datasource`:** Remover `url = env("DATABASE_URL")` e `directUrl = env("DIRECT_URL")` do bloco `datasource db`. Manter estas propriedades no `schema.prisma` provoca erro de validação **`P1012`** no Prisma 7.

### 4.2. Novo Ficheiro Raiz `prisma.config.ts`
- Criar `prisma.config.ts` na raiz utilizando `defineConfig` e `env` de `prisma/config` + `dotenv/config`.
- Configurar `schema: 'prisma/schema.prisma'`, `migrations: { path: 'prisma/migrations' }` e mapear `datasource.url` explicitamente para `DIRECT_URL` (para que `prisma migrate deploy` continue a usar ligação directa sem pooler no Neon).
- **Atenção ao script de hardening `scripts/vercel-db-sync.mjs`:** O `prisma.config.ts` terá de respeitar a mesma disciplina *fail-closed* e garantir que a variável `DIRECT_URL` não é exposta nem resolvida de forma permissiva em Preview builds.

### 4.3. Driver Adapters Obrigatórios & Pool de Conexões Neon / Vercel Serverless
No Prisma 7, **`new PrismaClient()` sem `adapter` deixa de funcionar para PostgreSQL** e os parâmetros `datasourceUrl` / `datasources` no construtor são removidos.
- **Pacotes adicionais necessários:**
  - Opção Neon Serverless: `@prisma/adapter-neon@7` + `@neondatabase/serverless` + `ws` + `@types/ws` (e **obrigatório configurar `neonConfig.webSocketConstructor = ws`** para suportar transacções interactivas `$transaction`, pois o modo HTTP stateless não mantém estado transaccional para `FOR UPDATE` nem `pg_advisory_xact_lock`).
  - Alternativa TCP Node.js: `@prisma/adapter-pg@7` + `pg` + `@types/pg` (configurando explicitamente `max: 5` ou `max: 1` no `pg.Pool` em Vercel Serverless para evitar exaustão de ligações no Neon).
- **Impacto em `src/server/db/prisma.ts`:**
  - `enhancePostgresUrlForPool()` deixa de controlar o pool interno do motor Rust (porque o motor Rust desaparece); o controlo de `connection_limit`, `connect_timeout` e `pool_timeout` passa a ter de ser configurado na instância `Pool` do driver JS (`pg` ou `@neondatabase/serverless`).
  - A lógica de detecção `isTransientConnectionClosedError` e reconexão (`baseClient.$connect()`) terá de ser revista para os códigos/erros emitidos pelo driver JS (`pg` / Neon WebSocket) em vez dos erros do motor Rust (`kind: Closed`, `P1017`).
  - Verificar compatibilidade da assinatura de `baseClient.$on('error' | 'warn', ...)` e `baseClient.$extends(...)` com o cliente gerado pelo novo gerador `prisma-client` e TypeScript `7.0.2`.
- **Impacto em `scripts/vercel-db-sync.mjs`:**
  - A função `defaultProbeDatabaseIdentity(directUrl)` (linha 257) instancia `new PrismaClient({ datasourceUrl: directUrl })`. No Prisma 7 terá de instanciar um adapter (`PrismaPg` ou `PrismaNeon`) com `directUrl` e encerrar o `Pool` no `finally` (senão o processo CLI pode ficar pendurado com sockets abertos!).

### 4.4. Actualização de Imports, Build, Vercel, Testes e AI Studio
- **26 ficheiros de backend e testes** importam actualmente de `@prisma/client` (`PrismaClient`, `Prisma`, `PlanTier`, `GlobalRole`, `RestaurantRole`, `RestaurantStatus`, `OrderStatus`, `SubscriptionStatus`, `BillingCycle`, `TableCallType`, `TableCallStatus`, `RenewalRequestStatus`, `NotificationCategory`, `NotificationAudience`). Todos teriam de ser actualizados para importar do caminho customizado `./generated/prisma/client` (e separar `import type` de valores).
- **`tsconfig.json` & Bundling (`vite` / `tsx` / Vercel `@vercel/node`):** Confirmar resolução ESM (`"type": "module"` já está activo em `package.json`, `moduleResolution: "bundler"` em `tsconfig.json`), compatibilidade do cliente gerado com `tsx --test`, `api/index.ts` na Vercel, e inclusão do directório gerado em `vercel.json` (caso saia de `prisma/generated` vs `src/generated`).
- **Google AI Studio:** O ambiente local executa `tsx server.ts` com Vite middleware na porta 3000 e TypeScript `7.0.2`. Qualquer erro de resolução ESM do cliente gerado afectaria arranque imediato do dev server e testes.

---

## 5. Compatibilidade com a Arquitectura Actual (Riscos por Domínio)

| Área da Arquitectura | Ficheiros Principais | Risco no Prisma 6 (`6.16.2` / `6.19.3`) | Risco no Prisma 7 (`7.10.1` + Adapter) | Análise Técnica |
| --- | --- | --- | --- | --- |
| **Autenticação e Sessões** | `src/server/routes/auth.routes.ts`, `src/server/security/session.ts`, `src/server/config/env.ts` | Baixo (validado) | Médio | Usa `$transaction`, `updateMany` em `UserSession`/`PasswordResetToken` e `$queryRaw`/`$executeRaw` em `system_configs` (JWT secret). Requer validação de tipos e sessões no driver adapter. |
| **Transacções PostgreSQL (`$transaction`)** | 19 blocos `$transaction(async (tx) => ...)` em rotas e serviços | Baixo (validado) | **Alto** | Transacções interactivas falham em modo HTTP do Neon e dependem de gestão correcta de timeouts (`maxWait`, `timeout`) e leasing de ligações no `Pool` JS. |
| **Locks `FOR UPDATE` e Advisory Locks** | `restaurantQuota.ts` (`FOR UPDATE` user), `restaurants.routes.ts` (`FOR UPDATE` restaurant), `customer.routes.ts` (`FOR UPDATE` user), `public.routes.ts` (`pg_advisory_xact_lock`) | Baixo (validado) | **Alto** | Exigem execução integral dentro da mesma ligação/transacção no pooler Neon; com driver adapter novo, qualquer mudança em `$queryRaw`/`$executeRaw` ou `Pool` mal dimensionado pode causar deadlocks ou timeouts. |
| **Operações CAS (`updateMany`)** | `orders.routes.ts`, `admin.routes.ts`, `public.routes.ts`, `auth.routes.ts`, `subscriptionEnforcement.ts` | Baixo (validado) | Médio | Toda a concorrência optimista (`count === 0` → `409 Conflict`) depende do driver devolver exactamente o `count` de linhas afectadas pelo `UPDATE`. |
| **Idempotência de Pedidos** | `src/server/routes/public.routes.ts` | Baixo (validado) | **Alto** | Combina `pg_advisory_xact_lock(hashtext(...))`, leitura de candidatos e comparação de `Decimal` (`totalKz`, `deliveryFeeKz`) + `Json` (`selectedOptionIds`). Drivers JS podem serializar `Decimal`/timestamps de forma ligeiramente distinta. |
| **Subscrições, Pagamentos e Quotas** | `subscriptionEnforcement.ts`, `planGate.ts`, `restaurantQuota.ts`, `admin.routes.ts` | Baixo (validado) | Médio | Depende de consistência transaccional e filtragem por `DateTime` + enums `PlanTier` / `SubscriptionStatus`. |
| **Multi-Tenancy e Relações** | `memberships`, `restaurantId` em 28 modelos, 41 `@relation` | Baixo (validado) | Baixo-Médio | A lógica multi-tenant reside nas queries e locks; exige apenas que imports de enums e `Prisma.TransactionClient` compilem sem falhas. |
| **Migrations e Neon Pooler/Direct** | `prisma/migrations/*` (9), `scripts/vercel-db-sync.mjs` | Baixo (validado + *fail-closed*) | **Alto** | Perda de `directUrl` no `schema.prisma`, necessidade de `prisma.config.ts` e reescrita da sonda SQL em `vercel-db-sync.mjs` com fecho limpo do `Pool`. |

---

## 6. Comparação das Três Alternativas

| Critério | A. Manter Prisma `6.16.2` | B. Actualizar dentro do Prisma 6 (`6.19.3`) | C. Migrar para Prisma 7 (`7.10.1` + Adapter) |
| --- | --- | --- | --- |
| **Segurança (Runtime API)** | **Alta** (`@prisma/client` sem CVEs) | **Alta** (`@prisma/client` sem CVEs) | **Alta** (mas ainda com `effect@3.20.0` no CLI `7.10.1`) |
| **Segurança (CLI / `npm audit`)** | 4 `high` em `@prisma/config` (CLI apenas) | Corrige `GHSA-38f7-945m-qr2g` (`effect@3.21.0`); mantém 3 avisos CLI (`deepmerge-ts`, ReDoS `effect`) | Corrige `deepmerge-ts`; mantém aviso `effect <=3.22.0` (`3.20.0`) |
| **Compatibilidade Actual** | **100%** (zero mudanças) | **100%** (patch drop-in, zero breaking changes) | **Baixa sem refactoring** (quebra schema, client init, scripts, 26 imports) |
| **Estabilidade** | **Máxima** (já testado e endurecido) | **Muito Alta** (inclui bugfixes finais 6.17–6.19) | **Moderada/Baixa no curto prazo** (novo runtime JS + novo adapter + TS 7.0.2) |
| **Esforço de Implementação** | **0 horas** | **~1–2 horas** (actualizar versão, regenerar, correr testes + Staging smoke test) | **~2–4 dias** (refactoring + testes reais em Neon + debug serverless) |
| **Risco de Regressão** | **Nulo** | **Muito Baixo** | **Alto** (transacções, `FOR UPDATE`, `Pool` serverless, `Decimal`, build Vercel) |
| **Manutenção Futura** | Média (linha 6 congelada) | Média (último patamar estável da linha 6) | **Alta a longo prazo** (linha activa oficial, menor bundle serverless sem Rust engine) |
| **Compatibilidade Vercel + Neon** | **Excelente** (validada) | **Excelente** (validada) | **Boa após adaptação** (exige `PrismaNeon` WebSocket ou `PrismaPg` com `max` ajustado) |
| **Custo de Operação** | **Inalterado** (sem novos serviços) | **Inalterado** (sem novos serviços) | **Inalterado** em licenças; custo de engenharia elevado agora |

---

## 7. Riscos Técnicos

### Principais Riscos de uma Migração Prematura para Prisma 7
1. **Regressão silenciosa em concorrência e locks** (`FOR UPDATE` / `pg_advisory_xact_lock`) se o adapter Neon usar HTTP ou `pg.Pool` com parâmetros inadequados para Vercel.
2. **Falhas de bundling ou resolução ESM na Vercel / `tsx` / TypeScript 7.0.2** devido ao novo gerador `prisma-client` fora de `node_modules`.
3. **Atraso no lançamento de Staging e Piloto Comercial** sem ganho de segurança real em produção (pois `@prisma/client@6.16.2` já é seguro e os avisos do CLI também persistem parcialmente até na `7.10.1`).

---

## 8. Esforço Estimado

- **Estratégia Recomendada (`UPDATE WITHIN PRISMA 6` para `6.19.3`):** **1–2 horas** (actualização de `prisma` e `@prisma/client` para `6.19.3`, regeneração do cliente, validação da suite completa `npm test` + `npm run lint` + `npm run build` + teste de ligação real no Neon Staging).
- **Migração Futura para Prisma 7 (pós-estabilização comercial):** **16–28 horas (2–4 dias úteis)** incluindo refactoring de 26 ficheiros, criação de `prisma.config.ts`, adaptação de driver/pooler Neon e execução de testes E2E reais contra branch Neon dedicada.

---

## 9. Plano de Migração (Curto Prazo `6.19.3` e Futuro Prisma 7)

### 9.1. Plano Imediato — Actualização Segura na Linha Prisma 6 (`6.16.2` → `6.19.3`)
1. Criar branch Git isolada a partir da base validada (`git checkout -b chore/prisma-6.19.3-patch`).
2. Actualizar exclusivamente `prisma` e `@prisma/client` para `6.19.3` (e opcionalmente mover `prisma` para `devDependencies` após confirmar que `vercel-build` instala `devDependencies` no ambiente Vercel).
3. Executar `npm run db:generate`, `npx prisma validate`, `npm test`, `npm run lint` e `npm run build`.
4. Verificar `npx prisma migrate status` (read-only) e executar smoke test contra a **branch Neon de Staging** (nunca `production`).
5. Só após validar em Preview/Staging com domínio fixo, promover.

### 9.2. Plano Faseado para Futura Migração para Prisma 7 (Quando Justificado Após Lançamento)
1. **Branch isolada:** `git checkout -b feat/prisma-7-migration`, preservando tag/commit da versão Prisma 6 funcional.
2. **Dependências:** Instalar `@prisma/client@7`, `@prisma/adapter-pg@7` (ou `@prisma/adapter-neon@7` + `@neondatabase/serverless` + `ws`), `prisma@7`, `pg`, `@types/pg`.
3. **Configuração e Schema:**
   - Criar `prisma.config.ts` apontando `datasource.url` para `env('DIRECT_URL')` com validações explícitas.
   - Alterar `prisma/schema.prisma`: mudar `provider = "prisma-client"`, definir `output = "../src/generated/prisma"` e remover `url`/`directUrl` de `datasource db`.
4. **Adaptar Código:**
   - Reescrever `src/server/db/prisma.ts` para instanciar o adapter (`PrismaPg` com `max: 5` em Vercel / `PrismaNeon` WebSocket) e adaptar `isTransientConnectionClosedError`.
   - Reescrever `defaultProbeDatabaseIdentity` em `scripts/vercel-db-sync.mjs` para usar adapter explícito e fechar o `Pool` no `finally`.
   - Actualizar imports em todos os **26 ficheiros** que referenciam `@prisma/client`.
   - Verificar `vercel.json` (`includeFiles`) e `tsconfig.json`.
5. **Regenerar e Validar Migrations:** Executar `npx prisma generate` e `npx prisma migrate status` na branch Neon de desenvolvimento/staging (sem criar migrations destrutivas).
6. **Validar Testes, Concorrência e Build:** Correr suite completa, testes reais contra PostgreSQL/Neon (locks `FOR UPDATE`, `pg_advisory_xact_lock`, `$transaction`, `Decimal`), `npm run lint` e `npm run build`.
7. **Deployment Preview + Comparação:** Publicar em Vercel Preview ligado exclusivamente à branch Neon Staging, comparar latências de cold start, tempo de query e logs de erro com a baseline Prisma `6.19.3`.

---

## 10. Plano de Rollback (Sem Perda de Dados)

Como tanto a actualização `6.16.2` → `6.19.3` quanto uma futura migração para Prisma 7 **não alteram as tabelas nem as 9 migrations SQL no PostgreSQL**:
1. **Rollback em Código / Git:** Executar `git revert <commit>` ou regressar ao tag/commit anterior com `prisma` e `@prisma/client` na versão `6.16.2` (ou `6.19.3`).
2. **Rollback de Dependências:** Restaurar `package.json`, `package-lock.json`, `prisma/schema.prisma`, `src/server/db/prisma.ts` e remover `prisma.config.ts` / pasta gerada (no caso de Prisma 7), executando `npm ci` e `npx prisma generate`.
3. **Rollback na Vercel:** Promover imediatamente o *Instant Rollback* do deployment anterior na Vercel (restaurando o bundle Serverless Prisma 6 em segundos).
4. **Integridade da Base de Dados:** Nenhuma operação de schema é necessária no rollback, preservando 100% dos utilizadores, restaurantes, pedidos, subscrições e registos existentes.

---

## 11. Testes Obrigatórios (Existentes vs Em Falta)

### 11.1. Testes Já Existentes no Repositório (`npm test`: 168/168 aprovados)
- **Autenticação, JWT, Sessões e OAuth:** `jwt.test.ts`, `session.test.ts`, `password.test.ts`, `googleOAuth.test.ts`, `api.integration.test.ts` (forged JWT, CSRF refresh, OAuth origin mismatch).
- **Quotas, Planos e Permissões Multi-Tenant:** `restaurantQuota.test.ts`, `restaurants.quota.test.ts`, `planGate.test.ts`, `planFeatures.test.ts`, `subscription.test.ts`, `hardening.test.ts` (redacção de pagamentos para `STAFF`, concorrência de memberships).
- **Concorrência, Locks Simulados, CAS e Idempotência:** `hardening.test.ts` (`409 ORDER_STATUS_CONFLICT` sem duplicar selos de fidelidade, serialização de `memberships` e `customer/addresses`, deduplicação e `409 IDEMPOTENCY_KEY_REUSE` em `POST /api/public/orders/:slug`, bloqueio de trial duplicado no onboarding).
- **Cliente Prisma e Protecção DB Sync:** `prisma.test.ts` (`isTransientConnectionClosedError`, `enhancePostgresUrlForPool`, `summarizePrismaEventMessage`), `env.test.ts` (`evaluateMigrationExecutionPolicy`, `verifyDatabaseTargetIdentity`, `verifyNeonBranchViaApi`).

### 11.2. Testes Adicionais Obrigatórios (Especialmente Contra PostgreSQL / Neon Real — Ainda por Criar)
Todos os testes de rotas actuais correm com **`mockPrisma` em memória**, o que **não** testa a camada real do motor Prisma nem de um futuro Driver Adapter JS contra PostgreSQL/Neon. Antes de qualquer migração futura para Prisma 7 (e recomendado já no ciclo de Staging), devem ser criados testes de integração executados contra uma **branch Neon de teste/staging**:
1. **CRUD real dos modelos principais:** `User`, `Restaurant`, `Membership`, `Menu`, `Category`, `Product` (incluindo `Decimal(12,2)` e `optionsJson` com `Prisma.DbNull`), `Order`, `OrderItem`, `Subscription`, `Payment`.
2. **Concorrência real com PostgreSQL (`Promise.all` contra Neon Pooler):**
   - `SELECT ... FOR UPDATE` simultâneo em `createRestaurantWithQuotaCheck` (garantindo que o limite do plano nunca é ultrapassado com ligações reais).
   - `pg_advisory_xact_lock(hashtext(...))` simultâneo em `POST /api/public/orders/:slug` através do pooler Neon (`-pooler`) para confirmar compatibilidade de transaction pooling.
   - CAS real (`updateMany`) em transição concorrente `CONFIRMED` → `COMPLETED` vs `CANCELLED`.
3. **Integridade referencial e cascatas:** `onDelete: Cascade` e `onDelete: SetNull` em eliminação de utilizador, restaurante, produto (`OrderItem.productId`) e subscrição.
4. **Pagamentos, Subscrições e Aprovações Admin:** fluxo completo `RenewalRequest` → `Subscription` + `Payment` dentro de `$transaction` real.
5. **Resiliência Serverless e Cold Start (Vercel + Neon Staging):** medição real de cold start, recuperação após suspensão de compute Neon (`scale-to-zero` / `kind: Closed`), verificação de `connection_limit` sem esgotamento de conexões sob rajada HTTP, e execução de `GET /api/health/db` e `npm run db:migrate:controlled`.

---

## 12. Recomendação Final

**Conclusão:** **`UPDATE WITHIN PRISMA 6`**

- **Para o deploy imediato de Staging:** manter a base actual (Prisma `6.16.2`, já validada com **168/168** testes, `tsc --noEmit` limpo e *hardening fail-closed* concluído) — não há vulnerabilidade explorável em runtime que bloqueie Staging ou produção.
- **Acção recomendada na linha Prisma:** abrir uma branch isolada dedicada para actualizar `prisma` e `@prisma/client` de `6.16.2` para **`6.19.3`** (último patch estável da linha 6.x), validar os 168 testes + smoke tests na branch Neon de Staging e manter **Prisma 7** adiado até após a estabilização comercial e implementação da suite de integração real contra Neon PostgreSQL.
