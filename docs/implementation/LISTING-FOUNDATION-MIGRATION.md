# MonKpa Listing Foundation Migration

Status: implemented on `main`; local migration execution and build verification are still required.

## Migration

`apps/api/prisma/migrations/20261208230000_listing_foundation/migration.sql`

This is an additive migration after the immutable `20261208225453_init` baseline. It does not drop, rename, rewrite or backfill existing columns or rows.

### Listing additions

- `priceAmountMinor BIGINT NULL`: canonical minor-unit price field for new/converted records. It is deliberately nullable during transition.
- `confirmDueAt` and `expiresAt`: timestamps for the availability/freshness workflow.
- `slug`: nullable unique public identifier.
- `attributes JSON`: category-specific listing attributes, to be validated by the API.
- `version INT NOT NULL DEFAULT 1`: optimistic concurrency version.
- `deletedAt`: soft-delete timestamp.
- Supporting indexes for minor-unit price filtering and soft-delete/status filtering.

### Listing status history

New `ListingStatusHistory` table records each status transition with:

- listing ID;
- previous and new status;
- optional actor ID;
- reason code and note;
- request ID;
- UTC event timestamp.

The listing foreign key is restrictive so a hard delete cannot silently erase its history. The optional actor foreign key becomes NULL if an actor account is removed, preserving the event.

## Important transition rules

1. Existing `Listing.priceAmount` is retained unchanged. Do not multiply, divide, copy or reinterpret legacy values until their intended displayed values have been established.
2. `priceAmountMinor` is nullable only during migration. Before enabling new listing publication, API validation and UI display must require/use this field and must not silently fall back to ambiguous legacy values.
3. Existing listing locations remain normalized through `communityId -> districtId -> countyId`. No duplicate county/district columns were added. Public listing validation must verify the selected community belongs to the selected district and county.
4. Existing listings are not automatically inserted into status history because the original actor, transition time and request ID are not known. New status transitions must write the history row and listing update in one database transaction.
5. The original init migration is unchanged. Do not run `prisma migrate reset`, delete the MySQL volume, or use `db push` as a substitute for this migration.

## Local verification

From the repository root:

```bash
npm run db:generate
npm run build
```

Review the generated Prisma client and build output. Then apply the committed migration to the existing local database using the repository's migration workflow (the package currently exposes `db:migrate`, which runs `prisma migrate dev --name init`; if Prisma reports that this creates an unintended new migration, stop and use `prisma migrate deploy` through the API workspace instead).

Apply the committed migration from the API workspace with `npx prisma migrate deploy` (not `migrate dev --name init`). The API workspace Prisma config loads the repository-root `.env` and points to `prisma/migrations`.

After applying, verify:

- all existing Listing rows remain present;
- all old `priceAmount` values remain byte-for-byte/numerically unchanged;
- `priceAmountMinor` is NULL for legacy rows until an approved backfill;
- each existing listing's community still resolves to its district and county;
- a new status history row can reference a listing and optional actor.

No local build or migration execution has been performed by the remote repository commit operation.
