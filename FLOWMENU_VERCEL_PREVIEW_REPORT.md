# FlowMenu — Relatório de Configuração e Prontidão Vercel Preview (`FLOWMENU_VERCEL_PREVIEW_REPORT.md`)

**Data:** 2026-12-10  
**Estado do Deployment Remoto:** **`BLOCKED / NOT VERIFIED`** *(CLI `vercel`, `VERCEL_TOKEN` e ambiente de Preview não disponíveis localmente)*  
**Estado da Configuração Estática no Código:** **COMPLETA E VERIFICADA**

---

## 1. Declaração Honesta de Âmbito

- Não existe `vercel` CLI instalado nem variáveis `VERCEL`, `VERCEL_ENV`, `VERCEL_URL` ou `VERCEL_TOKEN` neste container.
- Por este motivo, **nenhum deployment Preview na Vercel foi executado ou testado por HTTP neste ambiente**. Este relatório audita todos os ficheiros e comportamentos de runtime configurados no projecto e fornece o protocolo exacto de deploy e verificação pós-deploy.

---

## 2. Auditoria da Configuração Serverless no Código

| Componente | Ficheiro | Verificação Real no Código |
| --- | --- | --- |
| **Build & Functions** | `vercel.json` | `buildCommand: "npm run vercel-build"`, `outputDirectory: "dist"`, `functions["api/index.ts"].includeFiles: "{prisma/**,src/generated/prisma/**,node_modules/@prisma/client/runtime/query_compiler_fast_bg.postgresql.*}"`. Garante empacotamento do cliente ESM Prisma 7 e do WASM query compiler (`query_compiler_fast_bg.postgresql.mjs` + `.wasm-base64.mjs`). |
| **Entrypoint Serverless** | `api/index.ts` | Exporta directamente `const app = createApiApp(); export default app;`, sem servidor `http.listen` bloqueante. |
| **Guarda de Build / Migrations** | `package.json` + `scripts/vercel-db-sync.mjs` | `vercel-build` corre `prisma generate && node scripts/vercel-db-sync.mjs && vite build`. Em `VERCEL_ENV=preview`, `evaluateMigrationExecutionPolicy()` bloqueia **sempre** `prisma migrate deploy` e `prisma db push` (fail-closed, sem erro de build). |
| **Driver Neon em Serverless** | `src/server/db/prisma.ts` | Usa `PrismaNeon` com `neonConfig.webSocketConstructor = ws`. Em `VERCEL === '1'` ou `AWS_LAMBDA_FUNCTION_NAME`, limita pool por instância a `max: 5`, `connectionTimeoutMillis: 15_000`, `idleTimeoutMillis: 10_000`, `allowExitOnIdle: true`, e injecta `connection_limit=5` na URL pooled. |
| **CORS & Google OAuth Preview** | `src/server/config/env.ts` + `src/server/app.ts` + `src/server/security/googleOAuth.ts` | Em `VERCEL_ENV === 'preview'` ou quando `APP_URL` está definido, `VERCEL_URL` e `VERCEL_BRANCH_URL` efémeros **não** são adicionados à allowlist CORS/OAuth. A aplicação exige acesso pelo domínio fixo de Staging configurado em `APP_URL` / `CORS_ORIGIN`. |
| **SSE vs Polling Serverless** | `src/server/events/sseStream.ts` | Detecta `VERCEL === '1' || AWS_LAMBDA_FUNCTION_NAME`, envia `event: stream_end` (`serverless_polling_mode`) e fecha a ligação imediatamente, evitando lambdas presas até timeout de 300s; cliente activa polling REST adaptativo (8–18s). |
| **PWA & Headers HTTP** | `vite.config.ts` + `vercel.json` | Workbox exclui `/api/` de `navigateFallback` (`navigateFallbackDenylist: [/^\/api\//]`) e recusa cachear respostas autenticadas ou `no-store`/`private`. `vercel.json` aplica rewrites `/api/(.*) -> /api`, SPA fallback e headers de segurança (`HSTS`, `nosniff`, `Referrer-Policy`, `no-cache` para `sw.js`/`index.html`). |

---

## 3. Variáveis Obrigatórias no Scope `Preview` (Staging) da Vercel

Configurar no painel **Vercel → Project Settings → Environment Variables** seleccionando **apenas `Preview`** (ou branch dedicada `feat/prisma-7-migration` / `staging`), **nunca** apontando para a branch Neon de Produção:

| Variável | Valor Esperado em Preview / Staging |
| --- | --- |
| `DATABASE_URL` | String **pooled** (`-pooler`) da branch Neon **Staging** (`?sslmode=require`) |
| `DIRECT_URL` | String **directa** da branch Neon **Staging** (`?sslmode=require`) |
| `FLOWMENU_TARGET_ENV` | `staging` |
| `ALLOW_EXPLICIT_DB_MIGRATE` | `false` *(manter desactivado nos builds automáticos)* |
| `EXPECTED_NEON_HOST` | Host/Endpoint ID da branch Neon **Staging** |
| `EXPECTED_DB_NAME` | Nome exacto da BD de **Staging** |
| `PRODUCTION_NEON_HOST` | Host/Endpoint ID da branch **Produção** *(protecção negativa)* |
| `APP_URL` | Domínio fixo de Staging (ex.: `https://staging.flowmenu.ao`) |
| `CORS_ORIGIN` | Domínio fixo de Staging (idêntico a `APP_URL`) |
| `JWT_SECRET` | Segredo aleatório exclusivo de Staging (`>= 32` caracteres, diferente de Produção) |
| `ALLOW_DEV_ORIGINS` | `false` |
| `GOOGLE_CLIENT_ID` | Client ID OAuth Web para Staging *(se OAuth activo)* |
| `GOOGLE_OAUTH_REDIRECT_URI` | `https://<dominio-fixo-staging>/api/auth/google/callback` |
| `ENABLE_DEMO_ACCOUNTS` | `false` *(ou `true` apenas se pretende contas demo visíveis em Staging)* |

---

## 4. Procedimento Manual de Deploy Preview & Checklist Pós-Deploy

### Passo 1 — Deploy da Branch Isolada
1. Garantir que o código foi sincronizado para a branch **`feat/prisma-7-migration`** no GitHub (`edvaniothomas925/FlowMenu`).
2. Associar o **domínio fixo de Staging** a essa branch/preview na Vercel (e registar o mesmo domínio no Google Cloud Console se OAuth estiver activo).
3. Executar deploy Preview via GitHub integration ou CLI (`vercel deploy` sobre `feat/prisma-7-migration`).
4. Confirmar nos **Build Logs** da Vercel:
   - `prisma generate` gerou Prisma `7.10.1`.
   - `[FlowMenu DB Guard] Ambiente Preview detectado (VERCEL_ENV=preview): execução automática de migrations ou db push bloqueada.`
   - `vite build` concluído sem erro e inclusão de `query_compiler_fast_bg.postgresql.*` no bundle de `api/index.ts`.

### Passo 2 — Smoke Tests Obrigatórios Após Deploy (Domínio Fixo de Staging)
- [ ] `GET https://<dominio-staging>/api/health/db` retorna **`200 OK`** com `database.state: "connected"`, `schemaReady: true`, `tableCount: 28`, `expectedTableCount: 28`.
- [ ] **Autenticação:** Login e registo funcionam (`POST /api/auth/login`, `GET /api/auth/me`, refresh/logout e revogação).
- [ ] **Multi-tenancy & Criação:** Criar restaurante + categorias + produtos no painel; confirmar que utilizador de outro tenant recebe `403` ao tentar aceder/alterar recursos alheios.
- [ ] **Fluxo Público & Pedidos:** Abrir cardápio público `/menu/:slug`, criar pedido (`POST /api/public/orders/:slug`) e validar confirmação/KDS no painel (verificando polling REST após `stream_end`).
- [ ] **CORS Estrito:** Pedido com `Origin: https://evil.example` (ou URL Preview efémero diferente de `APP_URL`) devolve **`403 CORS_FORBIDDEN`**.
- [ ] **Logs & Reconexão:** Zero erros `ERR_MODULE_NOT_FOUND` (WASM query compiler), zero erros `__dirname` e zero falhas de pool/WebSocket nos Function Logs da Vercel.
