# Implementation status

This first scaffold establishes the runnable monorepo and core development loop. It intentionally does not claim the entire v3.0 engineering acceptance contract is complete.

## Implemented foundation
- Vite React client with mobile-first responsive styling and basic route navigation.
- Express API with health, public listing search/detail and create-listing route.
- Prisma/MySQL schema foundation for users, roles, gazetteer, categories, listings, media metadata, verification, favourites, contact events, reports, moderation cases, settings and audit records.
- Seed data for common Liberian locations and example listings.
- Local MySQL via Docker Compose and environment template.

## Next engineering milestones
1. Complete the full source schema and migration indexes from the Engineering tab, including FULLTEXT and spatial indexes.
2. Implement phone OTP lifecycle exactly to REQ-AUTH-001: request limits, hashed codes, attempt lockout, expiry, delivery provider and tests.
3. Implement role/permission middleware and ownership checks for every endpoint.
4. Implement lister wizard with draft/submit, 3–5 photo validation, signed Cloudinary uploads, metadata stripping and perceptual duplicate checks.
5. Implement moderation transitions, required rejection reasons and audit logging.
6. Implement freshness tokens, 14-day confirmation, reminder jobs and stale listing state transitions.
7. Implement verification ladder: call + ownership proof for Verified; GPS site visit for Certified; expiry and evidence access logging.
8. Complete search filters, MySQL FULLTEXT ranking and cursor pagination.
9. Implement contact reveal limits and call/WhatsApp tap event tracking.
10. Add admin TOTP, immutable audit grants, rate limiting, OpenAPI 3.1, integration/e2e tests and CI gates.

## Source-aligned constraints
- Listing publication requires 3–5 photos.
- Verified requires photos, one walkthrough video, completed admin call and accepted ownership proof; Certified requires a site visit with GPS within 50m.
- Seekers never pay; the first 12 months of listings are free per the product/business documents.
- Paid/promoted placements, when enabled, are labelled and do not displace fresher verified rooms.
- In-app messaging, payments, booking, reviews, AI search, agent portal, promoted listings, bulk upload, offline mode and disputes remain feature-switched off until ready.
