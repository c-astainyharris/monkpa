# MonKpa Database Design and Schema Reconciliation
Baseline: Product & Engineering Specification v3.0
Repository baseline: `main` schema at `3f6cadef3aecafdcd6b9217e8ded412e68094e11`
Migration baseline: `20261208225453_init`
Related: `UI-SPEC-ALIGNMENT.md`, `DATABASE-API-GAP-ANALYSIS.md`

## 1. Purpose and scope

This document turns the Stage 2 gap analysis into an implementation-ready target data model. It records the current schema, proposed entities, relationships, migration order and decisions that must be resolved before database DDL is written.

**This is a design-only change.** It does not modify Prisma models, migrations, seed data, application code or the local database. The existing init migration is the baseline and must remain immutable.

## 2. Current database baseline

The repository currently has one MySQL 8 Prisma migration: `20261208225453_init`. It creates these 17 tables:

- Identity: `User`, `Profile`, `Role`, `UserRole`.
- Geography and taxonomy: `County`, `District`, `Community`, `Category`.
- Marketplace: `Listing`, `ListingMedia`, `Favorite`, `ContactEvent`.
- Trust and safety: `Verification`, `Report`, `ModerationCase`.
- Operations: `SystemSetting`, `AuditLog`.

The migration has foreign keys for profile, role membership, location hierarchy, listing owner/category/community, listing media, favourites and reports. `Verification`, `ModerationCase` and `AuditLog` currently have no declared foreign keys to their actor/listing references. There is no explicit migration for OTP, sessions, permissions, listing history, availability, notifications or background-job delivery.

### Important existing-data observations

1. `Listing.communityId` is nullable and is the only direct listing location reference. County and district can be derived by joining Community → District → County, but listings without a community have no county/district location. Target design should store county and district explicitly only if the specification permits listings at those broader levels; otherwise keep the normalized hierarchy and require a community for publish.
2. `Listing.priceAmount` is a MySQL BIGINT. The current seed uses `2500` for a USD sample listing, but the repository does not establish whether this means 2,500 whole dollars or 2,500 minor units. Do not convert existing values until the intended meaning is confirmed.
3. Current `ContactEvent.userId`, `Verification.listingId`, `ModerationCase.listingId`, `ModerationCase.claimedBy`, and `AuditLog.actorId` are not all protected by foreign keys. Add constraints only after checking for orphaned rows and deciding retention behaviour.
4. The current `UserStatus.deleted` enum is a status, not a deletion timestamp. Retain it for compatibility and add a nullable `deletedAt` if soft-delete timestamps are required.
5. The seed includes all 15 counties, but only a few districts/communities. A complete county list is not a complete administrative gazetteer. Do not invent missing districts or communities.

## 3. Target logical data model

The model is a modular relational design. Existing tables are retained; new tables extend them. Names below are logical names and may be adjusted to Prisma naming conventions during implementation.

### 3.1 Identity, authentication and authorization

| Entity | Key fields | Relationships / rules |
|---|---|---|
| User (extend) | id, phoneE164, phoneVerifiedAt, status, deletedAt, riskScore, lastLoginAt, createdAt, updatedAt | One Profile; many UserRoles, Sessions, OTP challenges, owned Listings, reports and contact events. |
| Profile (extend) | userId, displayName, whatsappE164, avatarPublicId, optional profile fields | One-to-one User; private contact data must never be included in public listing DTOs. |
| Role | id, key | Existing roles retained. |
| UserRole | userId, roleId | Composite key; role membership assigned only by trusted server/admin flows. |
| Permission (new) | id, key, description | Unique permission key. |
| RolePermission (new) | roleId, permissionId | Composite key; default-deny authorization. |
| OtpChallenge (new) | id, phoneE164, codeHash, purpose, expiresAt, consumedAt, attempts, request metadata | Short-lived, single-use challenge; never store plaintext OTP. |
| Session (new) | id, userId, tokenHash, familyId, expiresAt, revokedAt, replacedById, createdAt | Store refresh-token hashes only; rotate tokens and revoke a family on reuse detection. |

OTP attempts, send limits and session rotation must be enforced transactionally and supplemented by rate limiting. TOTP/admin second-factor secrets require a separate protected secret-storage decision; do not place plaintext secrets in ordinary profile columns.

### 3.2 Geography and categories

| Entity | Key fields | Relationships / rules |
|---|---|---|
| County | id, name, slug, enabled | One-to-many District. Preserve existing IDs and unique names. |
| District (extend) | id, countyId, name, slug, optional coordinates | Belongs to one County; unique normalized name/slug within county. |
| Community (extend) | id, districtId, name, slug, optional coordinates | Belongs to one District; unique normalized name/slug within district. |
| LocationAlias (new) | id, entityType, entityId, alias, normalizedAlias, source | Maps spelling/local-name variants to a canonical county/district/community. |
| Category (extend) | id, key, label, enabled, groupKey, sortOrder, freshnessDays, fieldSchema JSON | Category defines allowed listing attributes and freshness policy; keep keys stable for existing rows. |

The hierarchy remains County → District → Community. Listing search should support selecting any level, but the persisted location must resolve to canonical IDs. Alias matching is for search/input normalization and must not create duplicate geography rows.

### 3.3 Listings and marketplace content

| Entity | Key fields | Relationships / rules |
|---|---|---|
| Listing (extend) | id, ownerId, categoryId, communityId, title, slug, description, price amount/currency/period, status, verificationLevel, attributes JSON, approximate location fields, freshness fields, closedReason, risk/quality scores, version, deletedAt, timestamps | Belongs to User and Category; optional Community for draft; publish validation enforces required location/media/attributes. |
| ListingMedia (extend) | id, listingId, kind, Cloudinary public ID, secure URL, sortOrder, width, height, duration, perceptualHash, createdAt | Listing owns media; public media and private verification evidence must be stored/accessed separately. |
| ListingStatusHistory (new) | id, listingId, fromStatus, toStatus, actorId, reasonCode, note, requestId, occurredAt | Append-only transition record; every status change written in same transaction as Listing update. |
| ListingView (new) | id, listingId, sessionHash, viewedAt, dayBucket | Deduplicate views per anonymous/session identity and day; avoid storing raw IP as an analytics identifier. |
| Favorite (existing) | userId, listingId, createdAt | Composite primary key; only the authenticated user can manage their favourites. |
| ContactEvent (existing, extend) | id, userId, listingId, kind, sessionHash, createdAt | Contact reveal/call/WhatsApp event; authenticated reveal is rate-limited and logged. |

Listing attributes should be JSON validated against the selected Category.fieldSchema. Keep common search/filter fields (price, category, status, location, freshness, bedrooms/bathrooms where applicable) as typed columns rather than burying them in JSON.

### 3.4 Availability and freshness

| Entity | Key fields | Relationships / rules |
|---|---|---|
| Listing (extend) | lastConfirmedAt, confirmDueAt, expiresAt, freshness state | Derived/updated by the availability workflow and scheduled job. |
| AvailabilityConfirmToken (new) | id, listingId, tokenHash, expiresAt, consumedAt, createdAt | One-use high-entropy token; store only hash. |
| AvailabilityRequest (new) | id, listingId, requesterId, status, message, createdAt, resolvedAt | Requester and listing references; status transitions audited. |

The specification's room freshness schedule (14-day confirmation due, rank penalty after 15 days, hidden after 21 days, expiry after 45 days) must be configurable by category/system settings. A scheduled job performs transitions idempotently; it must not rely on a browser being open.

### 3.5 Verification, reporting and moderation

| Entity | Key fields | Relationships / rules |
|---|---|---|
| Verification (existing, extend) | id, listingId, level, status, officerId, evidence reference, decidedAt, expiresAt | One listing can have multiple requests over time; private evidence access is restricted and audited. |
| VerificationEvent (new) | id, verificationId, actorId, eventType, reason, metadata, occurredAt | Append-only request, review, call, visit and decision history. |
| Report (existing, extend) | id, reporterId, listingId, reason, note, openKey, moderationCaseId, createdAt | Enforce one open report per reporter/listing with a nullable unique open key or equivalent transactional constraint. |
| ModerationCase (existing, extend) | id, listingId, status, priority, claimedBy, claimedUntil, createdAt, resolvedAt | Claim leases expire; case may aggregate multiple reports. |
| ModerationAction (new) | id, caseId, actorId, action, reasonCode, note, before/after, requestId, occurredAt | Append-only action record for hide, restore, reject, suspend and resolve operations. |

Auto-hide thresholds and report aggregation must follow the specification's settings and be implemented in a transaction. Do not let a report submission directly perform arbitrary status changes from client input.

### 3.6 Settings, audit and reliability

| Entity | Key fields | Relationships / rules |
|---|---|---|
| SystemSetting (extend) | key, value, version, updatedBy, updatedAt | Changes require permission and reason; write corresponding AuditLog entry. |
| ExchangeRate (new) | id, baseCurrency, quoteCurrency, rate, source, effectiveAt, setBy, createdAt | Preserve historical rates; stale rates are visibly marked, not silently treated as current. |
| AuditLog (extend) | id, occurredAt, actorId, actorRole, action, entityType, entityId, before, after, requestId, ip metadata, previousHash, entryHash | Append-only application behaviour; hash chain is tamper-evident but not a substitute for DB privileges/backups. |
| IdempotencyKey (new) | id, userId, key, operation, requestHash, response status/body reference, expiresAt, createdAt | Unique per user/operation/key; same payload replays result, different payload returns 422. |
| OutboxEvent (new) | id, eventType, aggregateType, aggregateId, payload, status, attempts, availableAt, processedAt | Written in same transaction as domain change; worker retries safely. |
| Notification (new) | id, userId, channel, templateKey, payload, status, scheduledAt, sentAt, failureCode | Notification preferences and provider delivery state; never store provider secrets here. |

## 4. Relationship overview

```mermaid
erDiagram
  User ||--o| Profile : has
  User ||--o{ UserRole : assigned
  Role ||--o{ UserRole : includes
  Role ||--o{ RolePermission : grants
  Permission ||--o{ RolePermission : mapped
  User ||--o{ Session : owns
  User ||--o{ Listing : owns
  County ||--o{ District : contains
  District ||--o{ Community : contains
  Community ||--o{ Listing : located_at
  Category ||--o{ Listing : classifies
  Listing ||--o{ ListingMedia : contains
  Listing ||--o{ ListingStatusHistory : changes
  Listing ||--o{ ListingView : receives
  Listing ||--o{ Favorite : saved
  User ||--o{ Favorite : saves
  Listing ||--o{ ContactEvent : receives
  User ||--o{ ContactEvent : performs
  Listing ||--o{ AvailabilityRequest : receives
  Listing ||--o{ Verification : reviewed
  Verification ||--o{ VerificationEvent : records
  Listing ||--o{ Report : reported
  Listing ||--o{ ModerationCase : reviewed
  ModerationCase ||--o{ ModerationAction : records
  User ||--o{ AuditLog : acts
  User ||--o{ Notification : receives
```

The diagram is logical, not a literal statement that every relationship must use a cascading foreign key. Audit, report and moderation retention may require restrictive deletion or nullable actor references rather than cascade.

## 5. Data type and integrity conventions

- IDs: retain existing UUID `CHAR(36)` primary keys and integer geography/category IDs. Do not convert primary keys during this phase.
- Time: persist UTC `DATETIME(3)`; API serializes ISO 8601 UTC strings.
- Money: database integer minor units (BIGINT/DECIMAL strategy to be finalized) and API string `amountMinor` plus ISO currency. Never pass money through JavaScript floating point.
- JSON: use for category-defined attributes, evidence references and event payloads; validate every write against a schema. Do not use JSON for values that need frequent filtering, joins or uniqueness.
- Phone: normalize to E.164; do not expose phone numbers in public listing responses or logs.
- Deletion: use soft deletion for user/listing lifecycle where required; do not cascade-delete audit, moderation or financial history.
- Uniqueness: define normalized unique keys explicitly for slugs, aliases, role/permission keys and idempotency records.
- Concurrency: listing edits use integer version plus ETag/If-Match; stale writes return 412.
- Status: all listing status transitions go through a domain service and create history/audit/outbox records in one transaction.

## 6. Confirmed decisions and remaining design decisions

The product owner has confirmed the following:

1. **Money representation — confirmed:** persist all prices as integer minor units (100 cents per USD or LRD major unit). Never store or calculate persisted prices as floating-point values. API payloads use `{ amountMinor: string, currency }`. Example: USD 25.00 is `amountMinor: "2500"`. The current seeded `priceAmount=2500` is not automatically converted or reinterpreted; first establish its intended displayed value and then migrate/backfill explicitly.
2. **Public listing location — confirmed:** every public/published listing must have county, district and community. Drafts may be incomplete. Publish validation must verify that the selected community belongs to the selected district and that district belongs to the selected county.

The following remain design decisions to resolve as their work packages begin:

3. **Coordinates and privacy:** public location should use community centroid/approximate coordinates only, with exact owner address kept private. Never expose exact residential coordinates by default.
4. **MySQL spatial search:** decide whether launch requires spatial indexes or whether county/district/community filtering is sufficient. Do not introduce GIS complexity without a Phase 1 requirement.
5. **Search text:** decide between MySQL FULLTEXT and bounded LIKE search for launch. This affects migration SQL and index strategy.
6. **Refresh-token storage:** finalize cookie-based web session and whether mobile/USSD channels require a separate session/token model. Store only hashes.
7. **Audit immutability:** approve operational DB roles/grants and backup retention. A Prisma model alone cannot make a table immutable.
8. **Open-report uniqueness:** choose nullable `openKey` strategy compatible with MySQL unique-null semantics, or transactional locking.
9. **Category schema ownership:** category field schema is to be super-admin controlled; define how existing listings are handled when a schema changes.
10. **Gazetteer source:** identify a trusted source/approved dataset for district and community names; seed only verified records.

## 7. Safe migration plan

Do not edit or squash `20261208225453_init`. Do not run `prisma migrate reset`, delete the Docker volume, or use `db push` to replace a database that contains user data.

Recommended additive migration sequence:

1. **Foundation:** add Permission/RolePermission, OTP/session tables, User/Profile additive fields, request/audit metadata and supporting indexes.
2. **Taxonomy/geography:** add category metadata and location slugs/aliases/coordinates. Preserve current IDs and keys.
3. **Listing core:** add nullable listing fields, version, soft-delete and status-history table. Backfill from existing relations; validate before adding publish constraints.
4. **Media/trust:** add media metadata, verification officer/event records, private evidence references.
5. **Availability/analytics:** add confirmation tokens, availability requests and listing views; implement idempotent scheduled jobs.
6. **Moderation/reliability:** add report/case/action links, settings metadata, exchange rates, idempotency, outbox and notifications.
7. **Constraints:** after orphan checks and backfills, add selected foreign keys, unique keys and not-null constraints in separate reviewed migrations.

For every migration: take a database backup, run against a disposable copy of the current schema/data, inspect generated SQL, test rollback/forward recovery, run row-count and orphan checks, then apply locally. Production deployment uses `prisma migrate deploy`, not `migrate dev`.

## 8. Validation and acceptance checklist

- [ ] Existing 15 County rows, role rows, category rows, settings and sample listing survive migrations unchanged unless an approved data migration explicitly changes them.
- [ ] Every existing FK relationship remains valid; no orphaned records are introduced.
- [ ] Published listings have valid category/location/media data; drafts may be incomplete.
- [ ] A user cannot create/update another user's listing by changing request body IDs.
- [ ] Every status change has a corresponding history record and request ID.
- [ ] OTP and availability tokens are single-use, expiring and stored as hashes.
- [ ] Public DTOs never contain owner phone, exact private coordinates, OTP/session hashes or private verification evidence.
- [ ] Money is represented exactly and safely from database through API and UI.
- [ ] Duplicate idempotency keys, duplicate favourites and duplicate open reports behave deterministically.
- [ ] Audit and moderation history survive user/listing soft deletion.
- [ ] Freshness and outbox jobs can be safely rerun without duplicate effects.

## 9. Work package outcome

Schema reconciliation is now documented as a proposed target model and a forward-only migration plan. No schema implementation should begin until the money interpretation and listing location rule are confirmed. Other decisions can be finalized as their relevant work packages are implemented.
