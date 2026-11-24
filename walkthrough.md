# Security Summary

## Scope & Reviewed Surfaces
- **Authentication, Session & Token Lifecycle**: `src/server/config/env.ts`, `src/server/security/jwt.ts`, `src/server/middleware/auth.ts`, `src/server/routes/auth.routes.ts`, `src/context/AuthContext.tsx`, `src/services/api.ts`.
- **API Edge, Headers & Rate Limiting**: `src/server/app.ts`, `src/server/security/rateLimit.ts`, `src/server/routes/public.routes.ts`, `src/server/routes/restaurants.routes.ts`, `src/server/routes/customer.routes.ts`, `src/server/routes/uploads.routes.ts`, `src/server/routes/admin.routes.ts`.
- **Database Schema & Serverless Sync**: `prisma/schema.prisma`, `prisma/migrations/0005_security_session_and_indexes/migration.sql`, `scripts/vercel-db-sync.mjs`.
- **Client PWA & Caching**: `vite.config.ts`, `src/pages/CustomerOrdersPage.tsx`, `src/components/dashboard/ProductsPanel.tsx`.

## Resolved Findings
1. **Cross-Instance Session Invalidation ("Sessão inválida ou expirada")**:
   - **Cause**: When `JWT_SECRET` was omitted or shorter than 16 characters, `getJwtSecret()` generated an ephemeral per-process secret in memory (`globalThis._flowmenuJwtSecret`). On Vercel Serverless, login and subsequent requests run across independent function containers, causing valid tokens to fail verification (`401 INVALID_TOKEN`).
   - **Fix**: Added deterministic HMAC-SHA256 key derivation (`deriveJwtSecretFromEnv`) for short configured secrets and `resolveJwtSecret(prisma)`, which atomically provisions and shares a single 256-bit signing key in PostgreSQL (`system_configs`) with automatic table creation (`CREATE TABLE IF NOT EXISTS`) if a remote database has not been manually pushed yet.
   - **Client Recovery**: Registered an unauthorized-session callback in `src/services/api.ts` and `src/context/AuthContext.tsx` so any confirmed `401` (`INVALID_TOKEN`, `ACCOUNT_DISABLED`, `UNAUTHORIZED`) clears stale client auth state and stops SSE reconnection loops immediately.

2. **Distributed Logout / Token Revocation**:
   - **Cause**: Revoked JWT identifiers (`jti`) were stored only in local process memory and lost across serverless invocations or container restarts.
   - **Fix**: Added the `RevokedToken` (`revoked_tokens`) table plus `revokeTokenPersisted` / `isTokenRevokedPersisted` checks in `requireAuth`, `public.routes.ts`, and `POST /api/auth/logout`, paired with bounded in-memory caching (`MAX_REVOKED_CACHE = 5000`).

3. **Security Response Headers, Private Route Caching & Error Hygiene**:
   - Added baseline HTTP hardening headers across all responses (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`, `Cross-Origin-Resource-Policy: same-origin`, restrictive `Permissions-Policy`, production `Strict-Transport-Security`, and `Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'` on `/api`).
   - Enforced `Cache-Control: no-store, private` and `Pragma: no-cache` on all private `/api/*` endpoints while narrowing Workbox PWA runtime caching to `/api/public/menus` list requests only so personalized `/api/public/menus/:slug` responses are never cached across sessions.
   - Added explicit `403 CORS_FORBIDDEN` and `400 INVALID_JSON` JSON handlers and reduced the Express JSON body limit from `1mb` to `512kb`.

4. **Abuse Prevention, Multi-Tenant Quotas & Entropy**:
   - Added a global `/api` rate limiter (`240 req / 1 min` per IP) plus targeted limiters on restaurant creation (`15 / 15 min`), renewal requests (`12 / 15 min`), upload signing (`40 / 15 min`), reviews (`20 / 15 min`), and favorites (`60 / 5 min`), with bounded rate-bucket memory (`MAX_RATE_BUCKETS = 10000`) and standard `X-RateLimit-*` / `Retry-After` headers.
   - Capped standard user accounts at 10 owned restaurants (`403 TENANT_LIMIT_REACHED`).
   - Replaced `Math.random()` fallback usage in slug suffixes (`auth.routes.ts`) and UI ID generation (`ProductsPanel.tsx`) with `node:crypto` / `window.crypto.getRandomValues`, and raised public order number entropy to 24 bits (`randomBytes(3)`).

5. **Database Performance & Runtime Efficiency**:
   - Replaced full `Review` row scanning on `GET /api/public/menus` with SQL `groupBy` aggregation (`_avg`, `_count`) and switched facet extraction to `distinct: ['city', 'neighborhood']`.
   - Added composite index `subscriptions_status_expires_at_idx` (`status, expiresAt`) and `take: 200` query limits on admin lists (`users`, `menus`, `subscriptions`).
   - Added visibility-aware pausing and exponential backoff (`5s -> 15s -> 30s -> 60s`) for customer SSE alerts and eliminated a duplicate initial fetch on `CustomerOrdersPage`.

## Residual Notes & Recommendations
- **Vercel Environment Variable**: The system now stays session-consistent even without `JWT_SECRET` set, though configuring a dedicated 32+ character `JWT_SECRET` in Vercel Environment Variables remains good operational hygiene.
- **Dev/Build Tooling Advisories**: A dependency audit identified 5 transitive advisories limited strictly to development/build CLI dependencies (`deepmerge-ts` / `effect` under `prisma` CLI and `glob` / `minimatch` under `vite-plugin-pwa > workbox-build`), with zero direct production Express/React runtime exposure.

---

## PoC Verification

### 1. Security Headers & Cache Isolation (`GET /api/health` vs `GET /api/public/menus`)
Verified against the live running server (`http://localhost:3000`):
- `GET /api/health` returned `HTTP/1.1 200 OK` with:
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `X-DNS-Prefetch-Control: off`
  - `X-Permitted-Cross-Domain-Policies: none`
  - `Cross-Origin-Resource-Policy: same-origin`
  - `Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'`
  - `Cache-Control: no-store, private` and `Pragma: no-cache`
  - `X-RateLimit-Limit: 240`
- `GET /api/public/menus?limit=1` returned `Cache-Control: public, max-age=15, stale-while-revalidate=30`, and `GET /api/public/menus/tasca-da-ilha` returned `Cache-Control: public, max-age=10, stale-while-revalidate=20`.

### 2. Malformed Payload & Invalid Bearer Rejection
- `POST /api/auth/login` with malformed JSON `{bad-json` returned `HTTP/1.1 400 Bad Request` (`INVALID_JSON`) instead of an unhandled `500`.
- `GET /api/restaurants` with `Authorization: Bearer invalid.token.here` returned `HTTP/1.1 401 Unauthorized` with `Cache-Control: no-store, private`.

### 3. Multi-Container Session Persistence & Rate Limiter Unit Verification
- `src/server/config/env.test.ts` verified deterministic KDF stretching (`deriveJwtSecretFromEnv`) and confirmed `resolveJwtSecret` persists and retrieves the exact same signing key across simulated cold instances (`globalThis._flowmenuJwtSecret = undefined`), including automatic `CREATE TABLE IF NOT EXISTS "system_configs"` recovery when the table is missing.
- `src/server/security/rateLimit.test.ts` verified `429 RATE_LIMITED` enforcement, `Retry-After` / `X-RateLimit-*` response headers, and `keyPrefix` isolation across endpoints.

### 4. Browser Smoke & Responsive Verification
- Verified `/`, `/entrar`, `/menu/tasca-da-ilha` (at `390x844` mobile viewport), and `/planos` in headless Chromium (`playwright-cli`) with `0` console errors and `0` page errors.
