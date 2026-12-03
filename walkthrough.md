# Security Summary

**Reviewed Files**

- Server core & configuration: `src/server/app.ts`, `src/server/config/env.ts`, `src/server/middleware/auth.ts`, `src/server/middleware/planGate.ts`
- Security & session modules: `src/server/security/jwt.ts`, `src/server/security/session.ts`, `src/server/security/googleOAuth.ts`, `src/server/security/rateLimit.ts`, `src/server/security/password.ts`, `src/server/security/cloudinary.ts`, `src/server/security/logger.ts`
- API route handlers: `src/server/routes/auth.routes.ts`, `src/server/routes/admin.routes.ts`, `src/server/routes/restaurants.routes.ts`, `src/server/routes/orders.routes.ts`, `src/server/routes/public.routes.ts`, `src/server/routes/customer.routes.ts`, `src/server/routes/menus.routes.ts`, `src/server/routes/categories.routes.ts`, `src/server/routes/products.routes.ts`, `src/server/routes/themes.routes.ts`, `src/server/routes/uploads.routes.ts`, `src/server/routes/notifications.routes.ts`
- Client vault, validation & navigation: `src/shared/validation.ts`, `src/services/offlineAuthVault.ts`, `src/services/api.ts`, `src/pages/AuthPage.tsx`, `src/pages/DashboardPage.tsx`, `src/pages/PublicMenuPage.tsx`

**Issues Resolved**

Full-system penetration-resistance audit hardening across OAuth origin trust, OAuth state replay protection, atomic concurrency guards on financial/loyalty/team quotas, one-time onboarding lock, deactivated-account filtering on optional public routes, safe client URI/navigation hygiene, plus earlier stability & multi-tenant audit protections.

### Issues Resolved

| Severity | Finding | Location | Resolution | Status |
| :--- | :--- | :--- | :--- | :--- |
| High | Wildcard `.run.app` trust in Google OAuth `postMessage` bridge and CSRF session origin check | `src/server/security/googleOAuth.ts`, `src/server/security/session.ts` | Replaced wildcard `.endsWith('.run.app')` with strict AI Studio preview hostname matching (`^ais-(?:dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$`) in TypeScript checks and the inline callback HTML bridge | Fixed |
| Medium | Google OAuth `state` + `idToken` replay within 10-minute TTL | `src/server/security/jwt.ts`, `src/server/routes/auth.routes.ts` | Added `consumeOneTimeNoncePersisted` using atomic `INSERT ... ON CONFLICT DO NOTHING` in `revoked_tokens` plus in-memory tracking on `POST /api/auth/google/verify` | Fixed |
| Medium | Concurrency race (TOCTOU) on loyalty reward redemption allowing negative stamp balances | `src/server/routes/orders.routes.ts` | Enforced `loyaltyEnabled` check, normalized `target >= 2`, and moved redemption into `$transaction` with conditional `updateMany` (`stampsCount >= target`) | Fixed |
| Medium | Concurrency race (TOCTOU) on subscription renewal approval/rejection allowing stacked extensions & duplicate payments | `src/server/routes/admin.routes.ts` | Made both `APPROVE` and `REJECT` atomically claim `status: 'PENDING'` via `updateMany` inside `$transaction`, returning `409 ALREADY_REVIEWED` on concurrent calls | Fixed |
| Medium | Post-onboarding PIN/profile overwrite via `/api/auth/complete-onboarding` | `src/server/routes/auth.routes.ts` | Verified `onboardingCompleted === false` atomically inside `$transaction` and rejected subsequent calls with `409 ALREADY_ONBOARDED` | Fixed |
| Medium | Concurrency race bypassing team member seat limits and duplicate membership/review errors returning 503 | `src/server/routes/restaurants.routes.ts`, `src/server/routes/customer.routes.ts`, `src/server/routes/auth.routes.ts` | Wrapped team membership count/create inside `$transaction` enforcing `maxTeamMembers`, and mapped unique constraint violations (`P2002`) cleanly to `409` | Fixed |
| Medium | Order completion loyalty stamp race awarding duplicate stamps under parallel updates | `src/server/routes/orders.routes.ts` | Claimed `loyaltyAwarded: false` atomically via `updateMany` inside `$transaction` before incrementing `LoyaltyCard.stampsCount` | Fixed |
| Low | Forged/tampered Bearer tokens triggered `ensureAuthSchemaOnce` before JWT signature check | `src/server/middleware/auth.ts` | Reordered `resolveJwtSecret` and `verifyAccessToken` ahead of `ensureAuthSchemaOnce` and DB user lookup | Fixed |
| Low | Deactivated user tokens still attached to optional public menu views and table calls | `src/server/routes/public.routes.ts` | Checked `prisma.user.findUnique` for `isActive === true` before attaching `viewerUserId` or `customerUserId` | Fixed |
| Low | Loose `tel:` href characters and backslash-prefixed relative redirect checks | `src/pages/PublicMenuPage.tsx`, `src/pages/AuthPage.tsx`, `src/pages/DashboardPage.tsx` | Stripped non-phone characters in `tel:` links and rejected `//` and `/\` prefixes in relative navigation helpers | Fixed |
| High | Upstream dependency advisories in `prisma` CLI (`6.16.2` transitive `@prisma/config` / `effect` / `deepmerge-ts`) | `package.json` | `@prisma/client` itself has zero advisories; upgrading `prisma` CLI requires a breaking major jump to `7.10.1` (`npm audit`) | Needs Follow-Up |

### Safeguards Verified

| Control Area | Verification Result | Key Files |
| :--- | :--- | :--- |
| Password hashing & brute-force lockout | Verified (`scrypt` + per-user random salt + `timingSafeEqual`; 5-attempt / 15-min lockout on passwords & PINs) | `src/server/security/password.ts`, `src/server/security/rateLimit.ts` |
| Access JWT & persistent refresh cookie | Verified (`HS256` + `alg/typ` pinning, DB-persisted `jti` revocation; `HttpOnly; Secure; SameSite=None; Partitioned` refresh cookie hashed with SHA-256 + CSRF header/origin checks) | `src/server/security/jwt.ts`, `src/server/security/session.ts` |
| Multi-tenant isolation & billing gates | Verified (server-side DB membership & plan checks via `requireRestaurantPlanContext` and `requireResourcePlanContext`; `SUPER_ADMIN` role enforcement) | `src/server/middleware/auth.ts`, `src/server/middleware/planGate.ts` |
| Authoritative order pricing & database queries | Verified (server computes item prices, modifier deltas, and delivery fees; parameterized Prisma queries across all routes) | `src/server/routes/public.routes.ts`, `src/shared/validation.ts` |
| Offline PIN vault encryption | Verified (PBKDF2-SHA256 with `210,000` iterations, AES-256-GCM with AAD binding, 7-day expiry, progressive lockout + wipe at 10 failures; no server JWT stored offline) | `src/services/offlineAuthVault.ts` |
| Structured logging & serverless timeouts | Verified (`X-Request-Id` correlation, credential/IBAN redaction, bounded SSE streams (`VERCEL=1`), 30s external upload timeout, read-only schema pre-checks) | `src/server/security/logger.ts`, `src/server/events/sseStream.ts` |

## PoC Verification

### 1. Wildcard Cloud Run Origin Acceptance in OAuth & Session CSRF Checks

- **Summary**: Untrusted hosts under the multi-tenant `.run.app` domain could pass `isAllowedOpenerOrigin`, the HTML OAuth callback bridge target-origin check, or `isAllowedSessionOrigin` during CSRF checks.
- **How It Was Fixed**: Restricted `.run.app` acceptance exclusively to explicit AI Studio preview hostnames (`^ais-(?:dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$`) over HTTPS across `isAllowedOpenerOrigin`, `renderGoogleFragmentBridgeHtml`, and `isAllowedSessionOrigin`.
- **Step-by-Step Trace**:
  1. Caller passes `origin=https://evil-attacker.run.app` to `GET /api/auth/google/url` or sends `Origin: https://evil-attacker.run.app` with `X-Requested-With: FlowMenu` to `POST /api/auth/refresh`.
  2. `isAllowedOpenerOrigin` and `isAllowedSessionOrigin` validate hostname against exact request/configured origins, localhost, or `AI_STUDIO_PREVIEW_HOST_REGEX`.
  3. Arbitrary `.run.app` hostnames fail validation, falling back to `requestOrigin` for OAuth `openerOrigin` and returning `403 CSRF_FORBIDDEN` on session cookie requests.
- **Conclusion**: Confirmed by automated unit tests (`googleOAuth.test.ts`, `session.test.ts`) and HTTP integration checks (`api.integration.test.ts`).

### 2. Google OAuth State Replay Protection

- **Summary**: Within the 10-minute validity window of a signed OAuth `state`, a valid `{ idToken, state }` pair could be re-submitted to `POST /api/auth/google/verify` to mint additional FlowMenu JWTs and session cookies.
- **How It Was Fixed**: Added `consumeOneTimeNoncePersisted` in `src/server/security/jwt.ts` and invoked it after `verifyGoogleIdToken` succeeds in `src/server/routes/auth.routes.ts`.
- **Step-by-Step Trace**:
  1. `POST /api/auth/google/verify` validates the HMAC signature/expiry of `state` and RSA signature/audience/nonce of `idToken`.
  2. `consumeOneTimeNoncePersisted` atomically inserts `oauth-nonce:<nonce>` into `revoked_tokens` (`ON CONFLICT DO NOTHING RETURNING "jti"`).
  3. The first submission receives a session; any duplicate or replayed submission fails with `401 INVALID_OAUTH_STATE`.
- **Conclusion**: Verified via `jwt.test.ts` covering expired nonces, memory tracking, and simulated concurrent PostgreSQL conflict behavior.

### 3. Concurrent Loyalty Stamp & Renewal Approval Race Conditions

- **Summary**: Concurrent requests could pass pre-update balance or `PENDING` checks before database writes executed in `/api/orders/loyalty/:cardId/redeem`, `/api/orders/:id/status`, and `/api/admin/renewal-requests/:id`.
- **How It Was Fixed**: Replaced read-then-write updates with atomic conditional `updateMany` claims inside `prisma.$transaction` (`stampsCount >= target`, `loyaltyAwarded: false`, `status: 'PENDING'`).
- **Step-by-Step Trace**:
  1. Concurrent requests enter `$transaction` for the same loyalty card, order, or renewal request.
  2. PostgreSQL row-level locking on `updateMany` allows only the first matching state transition (`count === 1`).
  3. Subsequent concurrent requests observe `count === 0` and abort cleanly with `400 INSUFFICIENT_STAMPS`, skipped duplicate stamp, or `409 ALREADY_REVIEWED`.
- **Conclusion**: Race paths verified in route transaction logic across `orders.routes.ts`, `admin.routes.ts`, `restaurants.routes.ts`, `customer.routes.ts`, and `auth.routes.ts`.

### 4. Post-Onboarding Account Overwrite Guard

- **Summary**: Authenticated users who had already completed onboarding could invoke `POST /api/auth/complete-onboarding` again to overwrite their name, phone, or `pinHash` without going through the PIN-change rate limiter.
- **How It Was Fixed**: Added an atomic inside-transaction check on `current.onboardingCompleted` in `src/server/routes/auth.routes.ts`.
- **Step-by-Step Trace**:
  1. Authenticated caller sends a `POST /api/auth/complete-onboarding` request.
  2. Server reads `onboardingCompleted` inside `$transaction`.
  3. Accounts already marked `onboardingCompleted: true` receive `409 ALREADY_ONBOARDED` without modifying user records or PIN hashes.
- **Conclusion**: Confirmed unauthenticated rejection (`401`) in `api.integration.test.ts` and transaction-level state enforcement in `auth.routes.ts`.

### 5. Previous Stability & Live Browser Verification Notes

- Verified `npm test` after final edits (including forged `alg: "none"` JWT rejection, CSRF/CORS rejection, `consumeOneTimeNoncePersisted` replay rejection, and strict `.run.app` origin checks).
- Verified `npm run build` and `tsc --noEmit` with zero errors after all modifications.
