# FlowMenu — Auditoria de Segurança e Dependências (`FLOWMENU_SECURITY_AUDIT.md`)

**Data:** 2026-12-10  
**Âmbito:** Auditoria `npm audit`, classificação Runtime vs CLI/Build/Dev, aplicação segura de `npm audit fix` (sem `--force`) e revisão de exposição de segredos e controlos de segurança do FlowMenu.

---

## 1. Auditoria de Dependências (`npm audit`)

### 1.1. Estado Antes da Correcção (Pós-Migração Prisma 7.10.1)
- `npm audit --omit=dev`: **4 vulnerabilidades (`1 critical`, `3 high`)**
  - `cross-spawn@7.0.6` (`critical` — injecção de comandos em batch exclusivamente em Windows via `prisma@7.10.1` → `@prisma/dev` → `foreground-child`)
  - `effect@3.20.0` (`high` — `GHSA-7589-6fvf-x4pw`, ReDoS em `Schema.TemplateLiteral`, via `@prisma/config@7.10.1` → `prisma@7.10.1`)
- `npm audit` completo: **8 vulnerabilidades (`1 critical`, `3 high`, `4 moderate`)**

### 1.2. Intervenção Aplicada (Sem `--force` / Sem Downgrade)
Executado `npm audit fix --dry-run` seguido de `npm audit fix`:
- **Resolvido:** `cross-spawn` actualizado de `7.0.6` para **`7.1.2`** em `package-lock.json`.
- **Resultado imediato:** **Eliminada a única vulnerabilidade crítica (`1 critical` → `0 critical`).**
- **Não aplicado `--force`:** `npm audit fix --force` faria downgrade destrutivo de `prisma@7.10.1` para `prisma@6.12.0` (que reintroduz vulnerabilidades antigas e quebra a migração Prisma 7) e downgrade de `vite-plugin-pwa@2.0.0` para `1.1.0`.

### 1.3. Estado Real Pós-Correcção (Verificado em Runtime/CLI)

#### `npm audit --omit=dev` → **`3` vulnerabilidades (`0 critical`, `3 high`, `0 moderate`, `0 low`)**
| Pacote / Cadeia | Severidade | Advisory | Classificação de Execução | Impacto Real no Runtime Serverless (Vercel Linux) |
| --- | --- | --- | --- | --- |
| `effect <=3.22.0` ← `@prisma/config@7.10.1` ← `prisma@7.10.1` | `high` | `GHSA-7589-6fvf-x4pw` *(ReDoS em `Schema.TemplateLiteral`)* | **CLI apenas** *(build / `postinstall` / `migrate deploy`)* | **Nulo em runtime HTTP.** O código da API (`api/index.ts`, `src/server/**`) não importa `prisma`, `@prisma/config` nem `effect`. |
| `@prisma/client@7.10.1`, `@prisma/adapter-neon@7.10.1`, `@prisma/adapter-pg@7.10.1`, `@neondatabase/serverless`, `pg`, `ws`, `express`, `cors`, `zod` | — | **0 avisos** | **Runtime de Produção** | **0 vulnerabilidades conhecidas.** |

#### `npm audit` completo (inclui `devDependencies`) → **`7` vulnerabilidades (`0 critical`, `3 high`, `4 moderate`)**
| Pacote / Cadeia | Severidade | Advisory | Classificação de Execução | Impacto Real em Produção |
| --- | --- | --- | --- | --- |
| `effect` ← `@prisma/config` ← `prisma` | `high` | `GHSA-7589-6fvf-x4pw` | **CLI** | Zero em runtime HTTP da API. |
| `glob <=14.0.5` ← `workbox-build >=7.4.0` ← `vite-plugin-pwa@2.0.0` | `moderate` | `GHSA-3g3m-2fjr-6pw4`, `GHSA-c6wh-w8c3-cv3g` | **Build apenas** *(geração de Service Worker em `vite build`)* | Zero em runtime; actua só durante `vite build` sobre padrões locais do projecto. |
| `minimatch 7.0.0 - 11.0.7` ← `glob` ← `workbox-build` ← `vite-plugin-pwa@2.0.0` | `moderate` | `GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4` | **Build apenas** | Zero em runtime. |

### 1.4. Revalidação Pós-Fix
Após o upgrade de `cross-spawn@7.1.2`, todos os controlos locais foram reexecutados e aprovados:
- `npx prisma validate`: **PASS**
- `npx prisma generate`: **PASS** (`7.10.1`)
- `npm test`: **PASS (`171 / 171`, `0` falhas, `0` ignorados)**
- `npm run lint` (`tsc --noEmit`): **PASS (`0` erros)**
- `npm run build` (`vite build`): **PASS (`860ms`, `72` entradas PWA precache)**

---

## 2. Revisão de Segredos e Exposição no Repositório

- **`.env` local:** ignorado pelo `.gitignore`, não exposto em relatórios ou logs.
- **Código-fonte e scripts (`src/`, `api/`, `scripts/`, `prisma/`):** zero URLs PostgreSQL reais, zero `JWT_SECRET`, zero chaves API (`RESEND_API_KEY`, `NEON_API_KEY`, Cloudinary) hardcoded.
- **Sanitização de logs e diagnósticos:**
  - `scripts/vercel-db-sync.mjs`: `sanitizeDatabaseDiagnostics()` redige strings `postgresql://...`, passwords e tokens antes de qualquer log.
  - `src/server/db/prisma.ts`: `summarizePrismaEventMessage()` remove paths absolutos do servidor e em `NODE_ENV === 'production'` emite apenas `DATABASE_QUERY_ERROR (<code>)`.
  - `src/server/routes/health.routes.ts`: `/api/health` oculta versão exacta do Node (`"protected"`) em produção e `/api/meta/architecture` devolve `404` em produção.

---

## 3. Controlos de Segurança da Aplicação Verificados

| Controlo | Implementação Real Verificada | Estado |
| --- | --- | --- |
| **CORS estrito (Staging/Produção)** | `src/server/config/env.ts` (`resolveAllowedOrigins`) + `src/server/app.ts` bloqueiam `VERCEL_URL` / `VERCEL_BRANCH_URL` efémeros em `VERCEL_ENV=preview` ou com `APP_URL` explícito; devolvem `403 CORS_FORBIDDEN`. | **VERIFICADO (código + testes)** |
| **Google OAuth domínio fixo** | `src/server/security/googleOAuth.ts` + `auth.routes.ts` exigem correspondência estrita da allowlist e de `openerOrigin` no `/google/url`, `/google/callback` e `/google/verify`. | **VERIFICADO (código + testes)** |
| **JWT, sessões e revogação** | `UserSession` + `RevokedToken` (`jti`) + `resolveJwtSecret` (`>=32` chars obrigatórios em `NODE_ENV=production`). | **VERIFICADO (código + testes; pendente prova live em Neon Staging)** |
| **Isolamento Multi-Tenant** | Todas as queries autenticadas em `orders.routes.ts`, `products.routes.ts`, `categories.routes.ts`, `menus.routes.ts`, `themes.routes.ts`, `restaurants.routes.ts` filtram por `restaurantId` / `membership`. Adicionado teste real multi-tenant em `prisma7.neon.integration.test.ts`. | **VERIFICADO EM TESTES UNITÁRIOS; PENDENTE NEON STAGING AO VIVO** |
| **Rate limiting distribuído** | `createDistributedRateLimiter` via `rate_limit_buckets` aplicado globalmente (`240/min` em `/api`) e com limites específicos em `auth.routes.ts`, `public.routes.ts`, `customer.routes.ts`, `restaurants.routes.ts` e `uploads.routes.ts`. | **VERIFICADO (código + testes)** |
| **Protecção de BD Preview/Produção** | `scripts/vercel-db-sync.mjs` bloqueia *fail-closed* `VERCEL_ENV=preview`, recusa `ALLOW_DB_PUSH_FALLBACK`, exige `EXPECTED_NEON_HOST` + `EXPECTED_DB_NAME` e impede apontamento para `PRODUCTION_NEON_HOST` em Staging. | **VERIFICADO (CLI + testes unitários)** |
| **Headers HTTP de segurança** | `vercel.json` + `src/server/app.ts` definem `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Permitted-Cross-Domain-Policies: none`, `Strict-Transport-Security`, CSP `default-src 'none'` em `/api` e `Cache-Control: no-store, private` fora de `/public/menus`. | **VERIFICADO** |

---

## 4. Pendências de Segurança para Validação em Staging

1. **Confirmar `prisma7.neon.integration.test.ts` ao vivo (`4/4 PASS`)** sobre a branch Neon Staging para validar `UserSession`, `RevokedToken`, `PasswordResetToken` e isolamento multi-tenant directo em PostgreSQL.
2. **Confirmar no histórico Git remoto (`edvaniothomas925/FlowMenu`)** que nenhum segredo foi commitado no passado antes de eventuais alterações de visibilidade do repositório.
3. **Monitorizar futuras releases `prisma@7.x` (`>7.10.1`)** que actualizem `@prisma/config` → `effect > 3.22.0` para zerar os 3 avisos `high` da CLI.
