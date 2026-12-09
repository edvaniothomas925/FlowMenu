# Security Summary

**Reviewed Files**: 50
**Issues Resolved**: 7

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| CORS Origin Allowlist | `src/server/app.ts` | 91 | When `ALLOW_DEV_ORIGINS` was enabled (default in development and Vercel preview), any arbitrary browser `Origin` was accepted with `credentials: true`. | High | Fixed | Replaced the boolean bypass with `isAllowedCorsOrigin`, restricting origins to explicit `CORS_ORIGIN`, deployment hosts, `localhost`, `127.0.0.1`, and verified preview hosts, returning `403 CORS_FORBIDDEN` otherwise. |
| Production Static Security Headers | `vercel.json` | 12 | Static HTML and asset responses served directly from the Vercel edge lacked hardening headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-DNS-Prefetch-Control`, `Permissions-Policy`, `Strict-Transport-Security`). | Medium | Fixed | Added a global `/(.*)` security header block in `vercel.json` aligned with the Express API middleware. |
| Production Runtime Schema Changes | `src/server/db/*.ts`, `src/server/services/notifications.ts`, `prisma/migrations/0009_*` | 34 | Schema helper functions could attempt `ALTER` or `CREATE` statements at runtime during serverless requests instead of relying exclusively on database migrations. | High | Fixed | Blocked runtime schema modifications whenever `NODE_ENV === 'production' || NODE_ENV === 'test' || VERCEL === '1'` across all four helpers, added migration `0009` so `prisma migrate deploy` owns the complete schema, and verified `9/9` migrations on Neon dev branch `br-nameless-sound-beicn4h7`. |
| Staff Access to Billing & Renewal Proofs | `src/server/routes/restaurants.routes.ts`, `src/pages/DashboardPage.tsx`, `src/components/dashboard/SubscriptionStatusPanel.tsx` | 1236 | Restaurant `STAFF` accounts could query renewal request proofs/references and receive subscription payment notes and settlement account coordinates. | High | Fixed | Restricted `GET /api/restaurants/:id/renewal-requests` to `RESTAURANT_ADMIN`, redacted `notes`, `payments`, and `billingInfo` for `STAFF` on `GET /api/restaurants/:id/subscription`, and hid billing tabs/actions in the UI for non-admins. |
| Concurrent Team & Address Quota Bypass | `src/server/routes/restaurants.routes.ts`, `src/server/routes/customer.routes.ts` | 844 | Concurrent `POST /memberships` or `POST /customer/addresses` requests could read identical counts in parallel and exceed plan team limits or the 10-address cap. | Medium | Fixed | Serialized membership additions (`FOR UPDATE` on the restaurant row) and address creations (`FOR UPDATE` on the user row) inside database transactions. |
| Concurrent Order Status & Loyalty Double-Credit | `src/server/routes/orders.routes.ts` | 677 | Order status updates did not guard the row update against concurrent state changes or cancellations, risking stale overwrites or duplicate loyalty stamps. | Medium | Fixed | Used a conditional `updateMany` matching the expected status and `loyaltyAwarded: false` inside `$transaction`, returning `409 ORDER_STATUS_CONFLICT` without awarding loyalty or sending notifications on conflict. |
| Duplicate Public Orders & Onboarding Trial Guard | `src/server/routes/public.routes.ts`, `src/server/routes/auth.routes.ts` | 1575 | Rapid double-clicks/retries on public checkout could create duplicate orders and stale `isOpenNow` reads; onboarding also lacked a membership guard before creating a trial restaurant. | Medium | Fixed | Added `X-Idempotency-Key` support, transactional advisory locks, in-transaction `isOpenNow` checks (`409 RESTAURANT_PAUSED`), short-window duplicate detection, and `current.memberships.length === 0` check on onboarding. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Multi-Tenant Isolation | `src/server/middleware/auth.ts`, `src/server/middleware/planGate.ts` | Enforces membership and role checks (`RESTAURANT_ADMIN`, `STAFF`, `SUPER_ADMIN`) on every restaurant, menu, category, product, order, and upload endpoint; `restaurantId` is resolved server-side from validated tenant params/resources. |
| Authentication, Sessions & PIN Lockout | `src/server/routes/auth.routes.ts`, `src/server/security/session.ts`, `src/server/security/jwt.ts` | Passwords and PINs use `scrypt` per-user salted hashes with timing-safe comparison; refresh cookies are `HttpOnly`, `SameSite=None`, `Secure`, and `Partitioned` with SHA-256 token hashing; failed logins and PIN checks trigger PostgreSQL-backed exponential lockouts and double-submit CSRF checks. |
| Database & Query Safety | `src/server/routes/*.ts`, `prisma/schema.prisma` | All application queries use typed Prisma ORM selectors or parameterized `$queryRaw` / `$executeRaw` tagged templates; row locks and conditional atomic updates guard concurrent quota, loyalty, renewal, and order state transitions. |
| Input Validation & XSS Protection | `src/shared/validation.ts`, `src/pages/*.tsx`, `src/components/**/*.tsx` | All payloads are validated with strict Zod schemas; React renders text safely without raw HTML injection; external links and map URLs are gated by `isSafeHttpUrl` and WhatsApp numbers are sanitized. |
| Upload & External Media Controls | `src/server/routes/uploads.routes.ts`, `src/server/security/cloudinary.ts` | Upload signatures require authenticated `RESTAURANT_ADMIN` tenant authorization, enforce server-side folder scoping (`flowmenu/<restaurantId>/<assetType>`), restrict formats (`jpg,jpeg,png,webp`), and apply per-type byte limits and rate limiting. |
| Dependency Audit (`npm audit --omit=dev`) | `package.json` | `@prisma/client` and runtime libraries have zero advisories; 4 high-severity advisories inside the `prisma` CLI (`@prisma/config` transitive packages `deepmerge-ts` and `effect`) remain isolated to build/migration time and are tracked in `ISSUES.md` (`ISSUE-008`) for major Prisma 7 evaluation. |

---

## PoC Verification

### Unconstrained Cross-Origin Requests in Preview / Development CORS Policy

#### Summary
| Field | Value |
|---|---|
| Issue Type | Permissive Cross-Origin Resource Sharing Allowlist |
| Impact | High |
| Affected File | `src/server/app.ts:91` |
| Test Scenario | Cross-origin request to `/api/health` with `Origin: https://evil-cors-site.example.com` and `Origin: https://evil-attacker.run.app` while `NODE_ENV=development` and `ALLOW_DEV_ORIGINS=true` |

#### How It Was Fixed
Implemented `isAllowedCorsOrigin` in `src/server/security/session.ts` and wired it into `src/server/app.ts` so `allowDevOrigins` only permits `localhost`, `127.0.0.1`, and `https://ais-(dev|pre)-*.run.app` origins in addition to explicit `allowedOrigins`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Browser sends request with untrusted `Origin: https://evil-cors-site.example.com` to `createApiApp()` while `ALLOW_DEV_ORIGINS=true` | Enters Express `cors` origin callback (`src/server/app.ts:91`) |
| 2 | `isAllowedCorsOrigin` delegates to `isAllowedSessionOrigin` (`src/server/security/session.ts:153-168`) | Origin is not in `allowedOrigins`, not `localhost`/`127.0.0.1`, and does not match the preview regex |
| 3 | Callback invokes `new CorsForbiddenError(...)` handled by error middleware (`src/server/app.ts:163`) | **Blocked with `403 CORS_FORBIDDEN`** (verified by automated integration test) |

#### Conclusion
**Fix Verified** — Untrusted origins are rejected with `403 CORS_FORBIDDEN` across production, preview, and development environments while legitimate local and preview origins remain permitted.

### Missing Security Headers on Vercel Static HTML and Asset Responses

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing HTTP Hardening Headers on Static Edge Responses |
| Impact | Medium |
| Affected File | `vercel.json:12` |
| Test Scenario | Static asset or SPA HTML document served directly from `dist/` via Vercel edge routing (`/`, `/index.html`, `/assets/*`) |

#### How It Was Fixed
Added a catch-all `"source": "/(.*)"` header block in `vercel.json` delivering `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`, `Permissions-Policy`, and `Strict-Transport-Security`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client requests `/`, `/explorar`, or `/assets/*.js` on Vercel deployment | Vercel matches `"source": "/(.*)"` in `vercel.json:12` |
| 2 | Edge response attaches hardening headers alongside asset/HTML cache policies (`vercel.json:13-39`) | Browser receives `nosniff`, HSTS, strict referrer policy, and locked device permissions |
| 3 | API routes continue inheriting matching headers from Express (`src/server/app.ts:75-86`) | **Consistent Hardening Across Edge and API** |

#### Conclusion
**Fix Verified** — Both static frontend routes and Express API routes enforce consistent browser security headers without interfering with preview embedding.

### Staff Access to Renewal Proofs & Subscription Financial Notes

#### Summary
| Field | Value |
|---|---|
| Issue Type | Overly Broad Role Access on Billing Endpoints |
| Impact | High |
| Affected File | `src/server/routes/restaurants.routes.ts:1182`, `src/server/routes/restaurants.routes.ts:1236` |
| Test Scenario | Authenticated `STAFF` member sends `GET /api/restaurants/:id/renewal-requests` and `GET /api/restaurants/:id/subscription` |

#### How It Was Fixed
Changed `GET /api/restaurants/:id/renewal-requests` to require `['RESTAURANT_ADMIN']`, redacted `notes`, `payments`, and `billingInfo` from `GET /api/restaurants/:id/subscription` when the caller is `STAFF`, and hid the billing section for non-admins in `DashboardPage.tsx` and `SubscriptionStatusPanel.tsx`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `STAFF` token calls `GET /api/restaurants/:id/renewal-requests` | Enters `requireRestaurantAccess(['RESTAURANT_ADMIN'])` (`src/server/routes/restaurants.routes.ts:1237`) |
| 2 | Membership check sees `role === 'STAFF'` | **Rejected with `403 TENANT_ACCESS_DENIED`** |
| 3 | `STAFF` token calls `GET /api/restaurants/:id/subscription` | `isBillingAdmin` evaluates to `false` (`src/server/routes/restaurants.routes.ts:1182`), stripping `notes`, `payments`, and `billingInfo` |

#### Conclusion
**Fix Verified** — Verified in `src/server/routes/hardening.test.ts`: `STAFF` receives `403` on renewal history and zero financial notes, payment references, or settlement details on subscription reads.

### Concurrent Quota Oversubscription & Order Status / Loyalty Race Conditions

#### Summary
| Field | Value |
|---|---|
| Issue Type | Race Condition on Plan Team Limits, Address Cap, and Order Transitions |
| Impact | Medium |
| Affected File | `src/server/routes/restaurants.routes.ts:844`, `src/server/routes/customer.routes.ts:820`, `src/server/routes/orders.routes.ts:673` |
| Test Scenario | Parallel `POST /memberships` at `2/3` PRO limit, parallel `POST /customer/addresses` at `9/10` cap, and `PATCH /api/orders/:id/status` racing against concurrent cancellation |

#### How It Was Fixed
Added transactional `SELECT ... FOR UPDATE` locks before membership and address count checks, and switched order status updates to a conditional `updateMany` inside `$transaction` checking both expected status and `loyaltyAwarded: false`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Three concurrent `POST /memberships` requests arrive at `2/3` capacity | Serialized inside `$transaction` via `acquireRestaurantRowLock` (`src/server/routes/restaurants.routes.ts:845`) |
| 2 | First transaction creates slot `3/3`; remaining two read `currentCount === 3 >= maxTeam` | **One `201` created; two rejected with `403 PLAN_UPGRADE_REQUIRED`** |
| 3 | Concurrent `PATCH /api/orders/:id/status` tries completing an order cancelled in parallel | `tx.order.updateMany` returns `{ count: 0 }` (`src/server/routes/orders.routes.ts:690`) and aborts loyalty/notification writes with **`409 ORDER_STATUS_CONFLICT`** |

#### Conclusion
**Fix Verified** — Concurrent quota races, address limit races, duplicate checkout submits, and stale order transitions are blocked cleanly as verified by `src/server/routes/hardening.test.ts`.
