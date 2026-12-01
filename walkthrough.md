# Security Summary

During the deep audit of **FlowMenu**, the primary stability and security bottlenecks identified and resolved were:

1. **Elimination of 300s Serverless Timeouts & Resource Exhaustion on SSE Endpoints**:
   - The three Server-Sent Events streams (`/api/notifications/stream`, `/api/customer/notifications/stream`, and `/api/public/table-calls/:slug/:callId/stream`) previously held connections open indefinitely until the client disconnected, causing Vercel serverless invocations to hit the 300-second ceiling.
   - Added `/src/server/events/sseStream.ts` (`openBoundedSseStream`), which detects serverless runtimes (`VERCEL=1` / `AWS_LAMBDA_FUNCTION_NAME`), sends the initial payload, emits `event: stream_end` (`mode: "serverless"`), and terminates the HTTP response immediately while the client (`AuthContext.tsx` and `PublicMenuPage.tsx`) seamlessly continues adaptive REST polling (`12s`/`18s`) without reconnect loops. On dedicated Node servers, streams remain bounded (`55s` max lifetime, `25s` heartbeat) with timer and listener cleanup.

2. **Cold-Start PostgreSQL Lock Prevention & Batched Subscription Sync**:
   - Runtime schema synchronization helpers (`authSchemaSync.ts`, `customerSchemaSync.ts`, `paymentSchemaSync.ts`) now run read-only `information_schema` checks before issuing any DDL (`ALTER TABLE` / `CREATE TABLE`), preventing `ACCESS EXCLUSIVE` lock contention during concurrent traffic.
   - `syncExpiredSubscriptions` in `/src/server/services/subscriptionEnforcement.ts` was converted from an N+1 per-restaurant loop inside a transaction to batched `findMany` + `updateMany` queries with explicit transaction bounds (`maxWait: 5000`, `timeout: 10000`).
   - Added `take` bounds on `/api/restaurants`, a `30s` `AbortController` timeout on external Cloudinary uploads, and `parseServerEnv(process.env).databaseConfigured` guards before DB calls in `/api/public/menus/:slug` and `requireAuth` (returning `401` before DB checks when no Bearer token is supplied).

3. **Origin Trust Hardening, PII Minimization, and Structured Redacted Logging**:
   - Removed wildcard `*.vercel.app` origin trust in `/src/server/security/session.ts` (`isAllowedSessionOrigin`) and `/src/server/security/googleOAuth.ts` (`isAllowedOpenerOrigin` and `renderGoogleFragmentBridgeHtml`). Trusted Vercel hosts are now derived strictly from server environment variables (`VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `APP_URL`, `CORS_ORIGIN`) or exact request origin matching.
   - Staff loyalty analytics (`GET /api/orders/analytics`) now mask customer email addresses when requested by `STAFF` accounts while preserving full visibility for `RESTAURANT_ADMIN` and `SUPER_ADMIN`.
   - Added `/src/server/security/logger.ts` with `X-Request-Id` request correlation and automatic redaction of PostgreSQL connection strings, Bearer tokens, passwords, PINs, cookies, IBANs, and proof URLs.
   - Fixed error handling in `admin.routes.ts` and `restaurants.routes.ts` so unexpected database errors return `503 DATABASE_ERROR` instead of misleading `404` responses (restricting `404` strictly to Prisma `P2025` not-found errors).

## PoC Verification

- **Automated Unit & HTTP Integration Suite (`npm test`)**: **115 / 115 tests passed**, covering validation schemas, multi-tenant plan/billing gates, cross-tenant denial (`403 TENANT_ACCESS_DENIED`), bounded SSE serverless immediate termination (`VERCEL=1`) and non-serverless max-duration cleanup, foreign `*.vercel.app` origin rejection, structured log redaction (`postgresql://` and Bearer token scrubbing), external JWKS fetch timeout propagation, batched `syncExpiredSubscriptions`, unauthenticated access rejection (`401`), malformed JSON handling (`400 INVALID_JSON`), missing route handling (`404`), CORS rejection (`403`), and unconfigured database degradation (`503 DATABASE_UNCONFIGURED`).
- **Build & Typecheck**: `npm run build` (`compile_applet`) and `tsc --noEmit` (`lint_applet`) completed with zero errors after all edits.
- **Live Server & Browser Verification**:
  - Verified live Express server responses on port `3000` with `X-Request-Id` headers across `/api/health` (`200`, 12 tables verified), `/api/health/db` (`200`, 187ms latency), `/api/meta/architecture` (`200`, phase 6), `/api/public/menus` (`200`), `/api/restaurants` (`401`), `/api/admin/overview` (`401`), `/api/nonexistent-audit-route` (`404`), and malformed JSON login (`400`).
  - Verified rendered pages in headless Chromium (`playwright-cli`) at desktop (`1440x900`) and mobile (`390x844`) across `/`, `/menu/saboresbenguela`, and `/entrar` with zero console errors, zero HTTP errors, and zero horizontal overflow (`scrollWidth === 390`).
