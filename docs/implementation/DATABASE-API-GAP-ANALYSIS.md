# MonKpa Database and API Foundation Gap Analysis
Baseline: Product & Engineering Specification v3.0, Engineering section
Repository baseline: `main` at `099f6fafbbb878fef312c2b8a2421612cfb9511e`
Related: `docs/implementation/UI-SPEC-ALIGNMENT.md`

## 1. Executive finding

The current Prisma schema and Express server are a useful starter foundation, not yet the Phase 1 contract described by Specification v3.0. The existing schema contains several core entities, but omits important lifecycle, security, operational and audit data. The API is concentrated in one `server.ts` file and exposes only a small subset of the required endpoints.

**No additional UI workflow should be connected until the relevant API is authenticated, permission-checked, owner-scoped, validated and covered by tests.**

## 2. Current schema compared with the specification

| Area | Current repository | Specification requirement | Gap / planned treatment |
|---|---|---|---|
| Users | User, Profile, Role, UserRole | Soft deletion, risk score, login state, permissions and profile fields | Add deletedAt, riskScore, lastLoginAt; add Permission and RolePermission; align avatar Cloudinary ID naming. |
| OTP/auth | No OTP challenge or session models | OTP hash, attempts, expiry, single-use, refresh-token family and revocation | Add OtpChallenge and Session models; enforce throttles and token rotation with Redis/database coordination. |
| Locations | County, District, Community with integer IDs; no aliases/coordinates | 15 counties; district/community aliases and coordinates; spatial validation | Add aliases and coordinates; decide safe ID migration strategy; seed/validate complete gazetteer. |
| Categories | key, label, enabled | slug, group, isEnabled, dynamic field schema, sort order, freshnessDays | Add category group/field schema/freshness metadata and data-driven category validation. |
| Listings | ownerId, categoryId, optional communityId, title/description, price, basic amenities and status | lister, county/district/community, slug, attributes, exact/approximate geo, freshness dates, closed reason, risk/quality scores, version, soft deletion | Add missing fields and relations using additive migration; do not break seeded rows. |
| Listing lifecycle | Status enum only; no status history | Append-only status history with actor, reason and request ID | Add ListingStatusHistory and enforce all transitions in a domain service/transaction. |
| Media | ListingMedia has kind, Cloudinary IDs/URL, sort order | Photo/video metadata, perceptual hash, signed upload policy | Add dimensions, duration and pHash; implement signed Cloudinary uploads and private evidence separation. |
| Availability | Listing.lastConfirmedAt only | Confirm due date, one-use hashed 128-bit tokens, availability requests and scheduled status transitions | Add confirmDueAt/expiresAt, ConfirmToken, AvailabilityRequest and freshness jobs. |
| Verification | Verification with level/status/evidence | Officer, decision history/events, expiry, private evidence, call/site-visit process | Add officerId, VerificationEvent and explicit evidence access audit. |
| Favourites | Favorite exists | Idempotent self-service endpoints | Preserve model; add authenticated endpoints and tests. |
| Contact | ContactEvent exists | Reveal/call/WhatsApp events; reveal limits; phone not in public DTO | Preserve model; add event semantics, server-side reveal policy and response DTOs. |
| Analytics | No ListingView | One view per session per day; bot exclusion | Add ListingView and privacy-preserving session hash. |
| Reports | Report with reporter/listing/reason/note | One open report per user/listing, auto-hide scam, case linkage | Add openKey/caseId and transactional case creation/auto-hide. |
| Moderation | ModerationCase with status/claim only | Priority, claim lease, action history and reason codes | Add priority/claimedUntil/ModerationAction; transactional decisions. |
| Settings | SystemSetting key/value/version | updatedBy, reasoned change and feature/threshold settings | Add updatedBy and enforce super-admin permission; every change audit logged. |
| Exchange rates | Absent | USD/LRD pair, rate, source, effective date, setter | Add ExchangeRate and stale-rate warning. |
| Audit | Basic AuditLog | Actor role, IP, before/after, request ID, hash chain; append-only database grants | Add metadata/hash chain and separate migration/application DB privileges. |
| Reliability | Absent | Idempotency keys, outbox and notifications | Add IdempotencyKey, Outbox and Notification; worker/retry lifecycle. |
| Permissions | Role/UserRole only | Permission/RolePermission and default-deny route authorization | Add permission registry and explicit route declarations. |

## 3. Current API compared with the required API

### Present routes

- `GET /api/v1/health`
- `GET /api/v1/categories`
- `GET /api/v1/locations/counties`
- `GET /api/v1/listings`
- `GET /api/v1/listings/:id`
- `POST /api/v1/listings` (unsafe starter endpoint; see security finding)

### Required route groups not yet implemented

- Auth: OTP request/verify, refresh, logout, current user.
- Users: self profile read/update/delete.
- Locations: counties, county districts, district communities; admin maintenance and aliases.
- Listings: owner create/edit/submit, media signing, close and soft delete.
- Availability: owner confirmation, seeker request, public one-use confirmation links.
- Search: listing search, map, suggestions.
- Contact: contact reveal and call/WhatsApp tap events.
- Favourites: list, idempotent add/remove.
- Verification: request/status/evidence signing.
- Reports: create and retrieve own report.
- Dashboard: owner-only overview and per-listing statistics.
- Admin: moderation queue/actions, listing approve/reject, verification decisions, users, settings, exchange rates and audit logs.

## 4. Critical security finding

The current `POST /api/v1/listings` accepts an `ownerId` supplied in the request body and creates a listing without authentication or ownership checks. The specification explicitly requires ownership to be derived from the authenticated session, never trusted from the request body.

**Do not connect the public create-listing form to this endpoint.** Before listing writes are exposed:
1. Implement OTP authentication and secure session middleware.
2. Resolve the current user from the session on the server.
3. Remove caller-controlled ownerId from write schemas.
4. Enforce `listing:create` and owner/resource checks in the service layer.
5. Validate category-specific fields and location relationships server-side.
6. Add integration tests proving anonymous and cross-owner requests are rejected.

Other security gaps to address include default-deny route permissions, CSRF protection, endpoint rate limits, request IDs, idempotency, cursor pagination, ETags/If-Match for edits, stable problem+json errors, strict response DTOs, contact reveal limits and audit-log write protection.

## 5. API contract requirements to implement

- REST + JSON under `/api/v1`; OpenAPI 3.1 at `docs/api/openapi.yaml`.
- Zod validation at every write boundary; trim strings and reject unknown fields.
- Stable problem+json error shape with requestId and stable error codes.
- Cursor pagination: default 20, maximum 50.
- Money returned as `{ amountMinor: string, currency }`; never serialize unsafe JavaScript numbers for money.
- ISO 8601 UTC timestamps.
- Idempotency-Key on listing submit, verification requests, reports and contact reveal.
- ETag / If-Match for listing updates; stale writes return 412.
- Rate limits and RateLimit headers as specified.
- Feature-gated endpoints return 404 when the switch is off.
- Every response carries X-Request-Id; the same ID is used in logs and audit rows.
- Browser writes use CSRF double-submit token and Origin checks.

## 6. Proposed modular API structure

Refactor incrementally into the specification's modular monolith. Keep the existing Express app entry point and Prisma client configuration, but move domain logic out of `server.ts`.

```text
apps/api/src/
  app.ts
  server.ts
  config/
  middleware/
    authenticate.ts
    authorize.ts
    csrf.ts
    rate-limit.ts
    request-id.ts
    error-handler.ts
  modules/
    auth/
    users/
    locations/
    categories/
    listings/
    media/
    search/
    availability/
    contact/
    favorites/
    verification/
    reports/
    moderation/
    notifications/
    settings/
    audit/
    dashboard/
  jobs/
    freshness/
    reminders/
    outbox/
    retention/
```

Each module should own routes, Zod schemas, controller, service, repository and domain rules. Modules communicate through exported service interfaces rather than importing each other's repositories.

## 7. Safe migration sequence

Do not replace `schema.prisma` or reset the database. Preserve the existing init migration and seeded data.

1. Add missing nullable columns/tables and indexes in forward-only migrations.
2. Deploy compatible code that can read/write the old and new fields where needed.
3. Backfill existing rows (including owner/listing location and category metadata) in bounded batches.
4. Validate counts, constraints and referential integrity.
5. Switch application reads to the new model.
6. Add stricter constraints or remove obsolete fields only in a later migration after verification.

Any hand-written MySQL FULLTEXT, spatial, grant or append-only audit SQL must be reviewed and tested against MySQL 8. Do not run destructive migration commands such as `db push`, `migrate reset` or volume deletion against user data.

## 8. Stage 2 implementation sequence

| Order | Work package | Exit condition |
|---:|---|---|
| 1 | Schema reconciliation and ERD | Every specification entity/field mapped to current or planned migration; no destructive reset. |
| 2 | Shared API foundation | Request ID, error format, Zod conventions, pagination, DTOs and OpenAPI baseline. |
| 3 | Auth and permissions | OTP/session tests, default-deny permissions, CSRF and owner-scoped authorization. |
| 4 | Location and category services | Gazetteer hierarchy/aliases and category field schemas loaded and validated. |
| 5 | Listing domain and lifecycle | Create/edit/submit, status transitions/history, concurrency and owner permissions tested. |
| 6 | Media, availability and verification | Signed uploads, confirmation tokens, freshness scheduler and verification workflow. |
| 7 | Search, contact and reports | Search filters/sort, safe reveal, contact events and report auto-hide. |
| 8 | Admin, settings and audit | Moderation decisions, settings switches, exchange rate and append-only audit. |
| 9 | P1 modules and background processing | Notifications, favourites/history, analytics, dashboard, SEO and outbox. |

## 9. Stage 2 exit criteria

- Prisma schema matches the approved data model or has a documented, approved deviation.
- Migrations run against a copy of the current database without data loss.
- API is modular and follows the documented endpoint/permission matrix.
- No write endpoint trusts owner IDs or role claims from the client.
- OpenAPI contract and generated client types are checked in.
- Automated unit/integration tests cover every acceptance criterion and permission/ownership boundary.
- Seed data is realistic, repeatable and contains no real personal data.
- No frontend feature is marked complete while its backend dependency is missing.
