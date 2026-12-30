# Arquitectura Técnica — FlowMenu

Este documento resume a arquitectura actual do **FlowMenu** tal como implementada no código-fonte.

---

## 1. Visão de Camadas

| Camada | Localização | Responsabilidade |
| --- | --- | --- |
| **Interface Web (SPA + PWA)** | `src/pages/`, `src/components/`, `src/context/`, `src/hooks/` | Navegação React Router, landing page, descoberta local, cardápio público, área do cliente, painel do restaurante e consola Super Admin. |
| **Serviços Cliente & Offline** | `src/services/` | Cliente HTTP (`api.ts`) com renovação automática de sessão e cabeçalhos CSRF; cofre offline encriptado (`offlineAuthVault.ts`) e cache de media (`offlineMediaCache.ts`). |
| **Domínio Partilhado** | `src/shared/` | Regras puras determinísticas partilhadas entre frontend e backend: planos (`planFeatures.ts`), quotas de estabelecimentos (`restaurantQuota.ts`), subscrições (`subscription.ts`), validações Zod (`validation.ts`), pedidos (`order.ts`), opções (`productOptions.ts`), geo (`geo.ts`) e modelos angolanos (`menuTemplates.ts`). |
| **Backend Express** | `src/server/` | API REST modular (`/api/*`), middlewares de autenticação, autorização e plano, rate limiting distribuído, redacção de logs e streams SSE. |
| **Entrypoints de Runtime** | `server.ts`, `api/index.ts` | `server.ts` para desenvolvimento local (Vite middleware) e servidor Node; `api/index.ts` para execução serverless na Vercel. |
| **Persistência** | `prisma/schema.prisma`, `prisma/migrations/` | Schema PostgreSQL gerido por Prisma ORM (`7.10.1`, Query Compiler + driver adapters) com 10 migrations versionadas (`0010_admin_password_recovery` pendente de aplicação controlada no Neon). |

---

## 2. Modelo Multi-Tenant e Dados (28 Modelos)

O modelo de dados no `prisma/schema.prisma` organiza-se em cinco domínios principais:

1. **Identidade e Acesso:** `User`, `UserSession`, `RevokedToken`, `PasswordResetToken`, `Membership` (`ADMIN` / `STAFF` por restaurante).
2. **Catálogo e Estabelecimentos:** `Restaurant`, `RestaurantSettings`, `Theme`, `Menu`, `Category`, `Product`.
3. **Operação e Experiência do Cliente:** `Order`, `OrderItem`, `TableCall`, `LoyaltyCard`, `Review`, `FavoriteRestaurant`, `FavoriteProduct`, `CustomerAddress`.
4. **Facturação e Planos:** `Subscription`, `Payment`, `RenewalRequest`.
5. **Notificações, Auditoria e Infra-estrutura:** `OrderNotification`, `SystemNotification`, `RateLimitBucket`, `AuditLog`, `SystemConfig`, `CommercialDiagnosticLead`.

O isolamento multi-tenant garante que um utilizador autenticado apenas acede ou altera recursos de restaurantes onde possui `Membership` activa (ou privilégio `SUPER_ADMIN` nos endpoints administrativos).

---

## 3. Autenticação, Sessão e Protecção CSRF

- **Login / Registo / Google OAuth:** emite par `accessToken` + `refreshToken` assinados com HMAC (`src/server/security/jwt.ts`) e associados a um registo persistente em `UserSession`.
- **Cookies e Modo Bearer:** em contextos web padrão, a sessão utiliza cookies `HttpOnly; Secure; SameSite=None; Partitioned` em HTTPS com validação de token CSRF double-submit em operações mutáveis; em chamadas programáticas com `Authorization: Bearer`, o token é validado directamente com verificação de revogação (`RevokedToken`).
- **Segredo JWT em Produção:** `resolveJwtSecret` exige `JWT_SECRET` forte (>= 32 caracteres) ou fallback persistente seguro em `SystemConfig` quando aplicável, falhando fechado se não existir configuração válida em produção.
- **Recuperação de Palavra-Passe (sem Resend/SMTP):** o utilizador cria um pedido `PENDING` com resposta neutra (`POST /api/auth/forgot-password`), limitado a 1 pedido por 60s e 3 por hora. O `SUPER_ADMIN` valida a identidade e emite manualmente um código numérico CSPRNG de 8 dígitos válido por 10 minutos (`POST /api/admin/password-recovery/:id/approve`), guardado apenas como hash HMAC-SHA256 vinculado a `(userId, 'PASSWORD_RECOVERY')`. O utilizador redefine a palavra-passe em `POST /api/auth/reset-password` (uso único, máx. 5 tentativas, revogação automática das sessões activas).

---

## 4. Planos, Quotas e Controlo Transaccional

Os três planos comerciais (`START`, `PRO`, `PREMIUM`) estão definidos de forma única em `src/shared/health.ts` e `src/shared/planFeatures.ts`:

- **`START`:** até **1** estabelecimento, **1** administrador, cardápio digital consultivo e QR Code geral.
- **`PRO`:** até **3** estabelecimentos, até **3** membros na equipa, fotos, logótipo/capa, modelos angolanos, carrinho WhatsApp, promoções, opções de produto, Cartaz 9:16, dados Express/IBAN e QR Code por mesa.
- **`PREMIUM`:** até **10** estabelecimentos, equipa ilimitada, tema avançado, QR em lote A4 (mesas 1–24), chamadas de mesa em tempo real, KDS + talão térmico, resumo financeiro/fecho diário e cartão de fidelidade.

A criação de novos estabelecimentos em `POST /api/restaurants` utiliza uma transacção Prisma com lock de linha sobre o utilizador (`SELECT "id" FROM "users" ... FOR UPDATE`) para impedir ultrapassagens concorrentes dos limites definidos em `evaluateAccountRestaurantQuota`.

---

## 5. Deployment na Vercel e PWA

- **Build (`npm run vercel-build`):** executa apenas `prisma generate && vite build`. Nenhuma migration corre automaticamente durante o arranque do servidor ou builds da Vercel.
- **Migrations manuais:** aplicar apenas de forma explícita com `npm run db:migrate:controlled` (via `scripts/vercel-db-sync.mjs --controlled` com validação de host, base de dados, SSL e protecção anti-produção) ou `npm run db:migrate`.
- **Workbox / PWA (`vite.config.ts`):** faz cache `NetworkFirst` apenas de respostas públicas `GET /api/public/menus*` sem cabeçalho `Authorization` e sem `Cache-Control: no-store/private`, preservando a privacidade de rotas autenticadas e do painel.
